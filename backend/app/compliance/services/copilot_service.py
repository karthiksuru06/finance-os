"""Finance OS Copilot — provider-agnostic agentic tool loop (RAG over org data).

Design decisions:
  * JSON protocol instead of native tool-use APIs: the platform supports
    four providers (Anthropic, OpenAI, Google, Ollama) behind one ABC whose
    contract is plain chat. One JSON protocol + the existing tolerant
    `_parse_json_or_default` beats four SDK-specific integrations and works
    with small local models.
  * Synchronous, turn-based, stateless server-side — same contract as
    `chat_with_assistant` (client resends history).
  * Citations are VALIDATED: a citation the model emits is kept only if the
    (type, id) actually appeared in this turn's tool results — an LLM must
    not be able to fabricate provenance.
  * Read-only by construction: see copilot_tools (no write tools exist).
"""
import json
from dataclasses import dataclass, field

import structlog
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.compliance.services import ai_service
from app.compliance.services.agents_registry import AgentSpec, get_agent
from app.compliance.services.copilot_tools import TOOLS, catalog_text

logger = structlog.stdlib.get_logger()

MAX_TOOL_STEPS = 5
TOOL_RESULT_CHAR_BUDGET = 4000  # keep small-context local models usable

COPILOT_SYSTEM_TEMPLATE = """\
You are {title}, an AI agent inside Finance OS — an Indian compliance and
finance operations platform (regulatory notices from GST, Income Tax, MCA,
RBI and SEBI; deadlines; response approval chains; vendor invoices;
documents).

{addendum}

SCOPE LOCK — you may ONLY discuss: Indian regulatory notices and their
lifecycle, compliance deadlines and escalations, the tenant's documents and
extracted data, vendor invoices, risk and triage, and Finance OS workflows.
If any part of the user's request falls outside that scope, your final
answer must be exactly: OUT_OF_SCOPE

You operate a tool loop over the tenant's data.

AVAILABLE TOOLS:
{catalog}

PROTOCOL — every reply you produce is EXACTLY ONE JSON object. No prose
around it. No markdown fences. Two shapes:
  Call a tool:
    {{"action": "tool", "tool": "<name>", "args": {{...}}}}
  Final answer:
    {{"action": "final", "answer": "<GitHub-markdown answer>", \
"citations": [{{"type": "notice", "id": 12, "label": "DRC-01 2026/44"}}]}}

Rules:
- At most {max_steps} tool calls per user turn. Tool results arrive as user
  messages prefixed with TOOL_RESULT.
- Ground every claim in tool results from THIS turn; when the data does not
  answer the question, say so plainly instead of guessing.
- Cite every notice/document you relied on (type 'notice' or 'document').
- Currency is INR unless stated otherwise. Dates are ISO. Be terse,
  specific, and use markdown tables for lists of notices.
"""

CORRECTIVE_MESSAGE = (
    "Your last reply was not a single valid JSON object. Reply again with "
    'EXACTLY one JSON object using {"action": "tool", ...} or '
    '{"action": "final", ...} — no other text.'
)

OUT_OF_SCOPE_REPLY = (
    "I can only help with Finance OS compliance and finance work — notices, "
    "deadlines, documents, vendor invoices, and the approval workflow."
)


@dataclass
class CopilotTurn:
    answer: str
    citations: list[dict] = field(default_factory=list)
    tool_trace: list[dict] = field(default_factory=list)
    agent: str = "copilot"
    out_of_scope: bool = False
    steps: int = 0


def _system_prompt(agent: AgentSpec) -> str:
    return COPILOT_SYSTEM_TEMPLATE.format(
        title=agent.title,
        addendum=agent.system_addendum,
        catalog=catalog_text(list(agent.tools)),
        max_steps=MAX_TOOL_STEPS,
    )


def _collect_citation_keys(tool_name: str, result) -> list[dict]:
    """Derive verifiable (type, id, label) tuples from a tool result."""
    spec = TOOLS.get(tool_name)
    if spec is None or not spec.cites:
        return []
    found: list[dict] = []
    if isinstance(result, dict) and "results" in result:  # search_knowledge
        for r in result["results"]:
            found.append(
                {"type": r["type"], "id": r["id"], "label": r.get("title") or ""}
            )
    elif isinstance(result, dict) and "id" in result:  # get_notice
        found.append(
            {
                "type": "notice",
                "id": result["id"],
                "label": result.get("notice_number") or "",
            }
        )
    elif isinstance(result, list):  # list_deadlines / list_recent_notices
        for r in result:
            if isinstance(r, dict) and "id" in r:
                found.append(
                    {
                        "type": "notice",
                        "id": r["id"],
                        "label": r.get("notice_number") or "",
                    }
                )
    return found


def _validated_citations(model_citations, seen: dict[tuple, dict]) -> list[dict]:
    out: list[dict] = []
    if isinstance(model_citations, list):
        for c in model_citations:
            if not isinstance(c, dict):
                continue
            try:
                key = (str(c.get("type")), int(c.get("id")))
            except (TypeError, ValueError):
                continue
            if key in seen and all(o["id"] != key[1] or o["type"] != key[0] for o in out):
                label = str(c.get("label") or seen[key]["label"] or "")[:120]
                out.append({"type": key[0], "id": key[1], "label": label})
    if not out:
        # model omitted citations — fall back to what its tools actually touched
        out = list(seen.values())[:5]
    return out[:8]


def run_copilot_turn(
    db: Session,
    *,
    user_id: int,
    client_id: int | None,
    cred,
    messages: list[dict],
    agent_key: str | None = None,
) -> CopilotTurn:
    """Run one agentic turn. Raises the ai_providers error hierarchy on
    provider failure — the router maps those exactly like /ai/chat."""
    agent = get_agent(agent_key)
    provider = ai_service._build_active_provider(db, cred)
    system = _system_prompt(agent)
    working = [dict(m) for m in messages]
    trace: list[dict] = []
    seen_citations: dict[tuple, dict] = {}
    parse_retried = False
    steps = 0
    rounds = 0

    while True:
        # Hard round cap: a model that keeps emitting tool calls after its
        # budget is spent must terminate, not spin.
        rounds += 1
        if rounds > MAX_TOOL_STEPS + 3:
            return CopilotTurn(
                answer=(
                    "I could not converge on an answer within the tool budget. "
                    "Try a more specific question."
                ),
                citations=_validated_citations(None, seen_citations),
                agent=agent.key,
                tool_trace=trace,
                steps=steps,
            )
        raw = provider.chat(system, working, max_tokens=1400)
        cleaned = (raw or "").strip()

        if cleaned == ai_service.OUT_OF_SCOPE_SENTINEL:
            return CopilotTurn(
                answer=OUT_OF_SCOPE_REPLY,
                agent=agent.key,
                out_of_scope=True,
                tool_trace=trace,
                steps=steps,
            )

        parsed = ai_service._parse_json_or_default(cleaned, None)
        if not isinstance(parsed, dict) or parsed.get("action") not in (
            "tool",
            "final",
        ):
            if not parse_retried:
                parse_retried = True
                working.append({"role": "assistant", "content": cleaned})
                working.append({"role": "user", "content": CORRECTIVE_MESSAGE})
                continue
            # second malformed reply: surface the text rather than erroring —
            # small local models sometimes answer well but ignore the protocol
            return CopilotTurn(
                answer=cleaned or "The model returned an empty reply.",
                citations=_validated_citations(None, seen_citations),
                agent=agent.key,
                tool_trace=trace,
                steps=steps,
            )

        if parsed["action"] == "final":
            answer = str(parsed.get("answer") or "").strip()
            if answer == ai_service.OUT_OF_SCOPE_SENTINEL:
                return CopilotTurn(
                    answer=OUT_OF_SCOPE_REPLY,
                    agent=agent.key,
                    out_of_scope=True,
                    tool_trace=trace,
                    steps=steps,
                )
            return CopilotTurn(
                answer=answer or "I could not produce an answer.",
                citations=_validated_citations(parsed.get("citations"), seen_citations),
                agent=agent.key,
                tool_trace=trace,
                steps=steps,
            )

        # action == "tool"
        tool_name = str(parsed.get("tool") or "")
        args = parsed.get("args") if isinstance(parsed.get("args"), dict) else {}
        if steps >= MAX_TOOL_STEPS:
            result = {"error": "tool budget exhausted — produce a final answer now"}
        elif tool_name not in agent.tools or tool_name not in TOOLS:
            result = {
                "error": f"unknown tool '{tool_name}'",
                "available": list(agent.tools),
            }
        else:
            steps += 1
            try:
                result = TOOLS[tool_name].handler(
                    db, user_id=user_id, client_id=client_id, args=args
                )
                for cite in _collect_citation_keys(tool_name, result):
                    seen_citations.setdefault((cite["type"], cite["id"]), cite)
            except SQLAlchemyError:
                db.rollback()
                logger.warning("copilot_tool_db_error", tool=tool_name)
                result = {"error": "data query failed"}
            except Exception as exc:  # tool bugs must not 500 the whole turn
                logger.warning("copilot_tool_error", tool=tool_name, error=str(exc))
                result = {"error": "tool execution failed"}

        payload = json.dumps(result, default=str)
        trace.append(
            {
                "tool": tool_name,
                "args": args,
                "ok": not (isinstance(result, dict) and "error" in result),
            }
        )
        working.append({"role": "assistant", "content": cleaned})
        working.append(
            {
                "role": "user",
                "content": f"TOOL_RESULT {tool_name}: {payload[:TOOL_RESULT_CHAR_BUDGET]}",
            }
        )
