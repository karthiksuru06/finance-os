"""Copilot loop + workflow engine unit tests.

The copilot tests drive run_copilot_turn with a scripted fake provider —
no network, no real LLM — asserting the protocol mechanics: tool dispatch,
citation validation (no fabricated provenance), out-of-scope handling,
malformed-JSON recovery, and the round cap.

Workflow tests cover the pure condition matcher.
"""
import json
from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import patch

from app.compliance.services import copilot_service
from app.compliance.services.agents_registry import AGENTS, get_agent
from app.compliance.services.workflow_engine import matches


class ScriptedProvider:
    """Returns canned replies in order; repeats the last one when exhausted."""

    def __init__(self, replies):
        self.replies = list(replies)
        self.calls = 0

    def chat(self, system, messages, max_tokens=1024):
        self.calls += 1
        idx = min(self.calls - 1, len(self.replies) - 1)
        return self.replies[idx]


def _run(replies, agent_key="copilot", tool_results=None):
    """Run one turn with a scripted provider and stubbed tool handlers."""
    provider = ScriptedProvider(replies)
    tool_results = tool_results or {}

    def fake_handler(name):
        def handler(db, *, user_id, client_id, args):
            return tool_results.get(name, {"results": []})
        return handler

    patched_tools = {
        name: SimpleNamespace(
            name=name, cites=spec.cites, handler=fake_handler(name)
        )
        for name, spec in copilot_service.TOOLS.items()
    }
    with patch.object(copilot_service.ai_service, "_build_active_provider", return_value=provider), \
         patch.object(copilot_service, "TOOLS", patched_tools):
        turn = copilot_service.run_copilot_turn(
            db=None,
            user_id=1,
            client_id=10,
            cred=object(),
            messages=[{"role": "user", "content": "what is due?"}],
            agent_key=agent_key,
        )
    return turn, provider


def test_final_answer_without_tools():
    turn, provider = _run(
        [json.dumps({"action": "final", "answer": "Nothing is due.", "citations": []})]
    )
    assert turn.answer == "Nothing is due."
    assert turn.steps == 0 and turn.tool_trace == []
    assert provider.calls == 1


def test_tool_then_final_with_validated_citation():
    search_result = {
        "results": [
            {"type": "notice", "id": 42, "title": "DRC-01/2026/42", "snippet": "..."}
        ]
    }
    turn, _ = _run(
        [
            json.dumps({"action": "tool", "tool": "search_knowledge", "args": {"query": "due"}}),
            json.dumps(
                {
                    "action": "final",
                    "answer": "Notice 42 is due.",
                    "citations": [{"type": "notice", "id": 42, "label": "DRC-01/2026/42"}],
                }
            ),
        ],
        tool_results={"search_knowledge": search_result},
    )
    assert turn.steps == 1
    assert turn.tool_trace[0]["tool"] == "search_knowledge"
    assert turn.citations == [{"type": "notice", "id": 42, "label": "DRC-01/2026/42"}]


def test_fabricated_citations_are_dropped():
    turn, _ = _run(
        [
            json.dumps(
                {
                    "action": "final",
                    "answer": "Made up.",
                    # never touched by any tool this turn -> must be dropped
                    "citations": [{"type": "notice", "id": 999, "label": "ghost"}],
                }
            )
        ]
    )
    assert turn.citations == []


def test_out_of_scope_sentinel_in_final():
    turn, _ = _run(
        [json.dumps({"action": "final", "answer": "OUT_OF_SCOPE", "citations": []})]
    )
    assert turn.out_of_scope is True
    assert "OUT_OF_SCOPE" not in turn.answer


def test_malformed_json_retries_once_then_surfaces_text():
    turn, provider = _run(["not json at all", "still not json"])
    assert provider.calls == 2  # one corrective retry
    assert turn.answer == "still not json"


def test_unknown_tool_is_reported_not_executed():
    turn, _ = _run(
        [
            json.dumps({"action": "tool", "tool": "drop_tables", "args": {}}),
            json.dumps({"action": "final", "answer": "ok", "citations": []}),
        ]
    )
    # unknown tool consumes no budget and is not traced as ok
    assert turn.steps == 0


def test_round_cap_terminates_tool_spam():
    spam = json.dumps({"action": "tool", "tool": "compliance_stats", "args": {}})
    turn, provider = _run([spam] * 20)
    assert provider.calls <= copilot_service.MAX_TOOL_STEPS + 3
    assert "could not converge" in turn.answer.lower()


def test_agent_registry_shape():
    assert set(AGENTS) == {
        "copilot", "compliance", "tax", "gst", "legal", "audit", "knowledge", "workflow",
    }
    for agent in AGENTS.values():
        assert agent.tools, f"{agent.key} has no tools"
        assert all(t in copilot_service.TOOLS for t in agent.tools)
    assert get_agent("nonsense").key == "copilot"  # safe fallback
    assert get_agent(None).key == "copilot"


# ───────────────────────── workflow matcher ─────────────────────────

def _notice(**overrides):
    base = dict(
        authority="GST",
        risk_tier="high",
        status="received",
        source="manual",
        total_liability=500000,
        response_deadline=date.today() + timedelta(days=5),
    )
    base.update(overrides)
    return SimpleNamespace(**base)


def test_matches_empty_conditions_always_true():
    assert matches({}, _notice()) is True


def test_matches_authority_and_risk_lists():
    cond = {"authority": ["GST", "IT"], "risk_tier": ["high", "critical"]}
    assert matches(cond, _notice()) is True
    assert matches(cond, _notice(authority="MCA")) is False
    assert matches(cond, _notice(risk_tier="low")) is False


def test_matches_min_liability():
    cond = {"min_total_liability": 100000}
    assert matches(cond, _notice(total_liability=200000)) is True
    assert matches(cond, _notice(total_liability=50000)) is False
    assert matches(cond, _notice(total_liability=None)) is False


def test_matches_days_before_window():
    cond = {"days_before": 7}
    today = date(2026, 6, 12)
    assert matches(cond, _notice(response_deadline=date(2026, 6, 15)), today=today) is True
    assert matches(cond, _notice(response_deadline=date(2026, 6, 30)), today=today) is False
    # already past the deadline -> outside the "approaching" window
    assert matches(cond, _notice(response_deadline=date(2026, 6, 10)), today=today) is False
    assert matches(cond, _notice(response_deadline=None), today=today) is False
