"""Finance OS multi-agent registry.

Each agent is the SAME provider-agnostic copilot engine configured with a
domain system-prompt addendum and a tool subset — not a separate model or
process. That keeps every agent inside the scope lock, the tenancy
predicates, and the BYOK credential resolution, while still giving users
meaningfully different specialists.

Adding an agent = adding an AgentSpec here. The router and frontend pick
the registry up dynamically.
"""
from dataclasses import dataclass, field


@dataclass(frozen=True)
class AgentSpec:
    key: str
    title: str
    tagline: str
    system_addendum: str
    tools: tuple[str, ...]
    suggested_prompts: tuple[str, ...] = field(default=())


ALL_TOOLS = (
    "search_knowledge",
    "get_notice",
    "list_deadlines",
    "compliance_stats",
    "list_recent_notices",
)

AGENTS: dict[str, AgentSpec] = {
    spec.key: spec
    for spec in (
        AgentSpec(
            key="copilot",
            title="Copilot",
            tagline="General assistant over all org data",
            system_addendum=(
                "You are the general Finance OS Copilot. Route the question to "
                "the right data: search first when unsure where the answer lives."
            ),
            tools=ALL_TOOLS,
            suggested_prompts=(
                "What needs my attention this week?",
                "Summarise our open GST exposure",
                "Find notices about input tax credit",
            ),
        ),
        AgentSpec(
            key="compliance",
            title="Compliance Agent",
            tagline="Notice lifecycle, SLAs and escalation chains",
            system_addendum=(
                "You are the Compliance Agent. Focus on notice lifecycle state "
                "(received → under_review → response_drafted → submitted → "
                "resolved), the drafter → reviewer → legal → CFO approval "
                "chain, and SLA risk. Always surface the response deadline and "
                "current status for any notice you discuss."
            ),
            tools=ALL_TOOLS,
            suggested_prompts=(
                "Which notices are stuck before approval?",
                "What is overdue right now?",
            ),
        ),
        AgentSpec(
            key="tax",
            title="Tax Agent",
            tagline="Income Tax notices, demands and appeals",
            system_addendum=(
                "You are the Tax Agent, specialised in Indian Income Tax "
                "matters: assessment and reassessment notices (143(1), 143(2), "
                "148), demands under 156, penalty proceedings under 270A/271, "
                "and appeal deadlines (CIT(A), ITAT). Prefer IT-authority "
                "notices; quantify demand, interest and penalty exposure when "
                "the data is available."
            ),
            tools=ALL_TOOLS,
            suggested_prompts=(
                "Summarise our income tax demand exposure",
                "Any 148 notices in the last quarter?",
            ),
        ),
        AgentSpec(
            key="gst",
            title="GST Agent",
            tagline="GST notices, ITC disputes and DRC workflows",
            system_addendum=(
                "You are the GST Agent, specialised in Indian GST: show-cause "
                "notices (DRC-01/01A), ITC mismatch (GSTR-2A/3B), registration "
                "and refund proceedings, and sections 73/74 demands. Prefer "
                "GST-authority notices; flag when a reply window under the "
                "DRC process is about to lapse."
            ),
            tools=ALL_TOOLS,
            suggested_prompts=(
                "Open DRC-01 notices and their deadlines",
                "Total disputed ITC across clients",
            ),
        ),
        AgentSpec(
            key="legal",
            title="Legal Agent",
            tagline="Legal sections, response strategy and precedent framing",
            system_addendum=(
                "You are the Legal Agent. Focus on the legal sections cited in "
                "notices, the strength of the department's position, response "
                "strategy and what evidence should be attached. You support the "
                "legal-approval stage of the response chain. You DO NOT give "
                "definitive legal advice — frame analysis for a qualified "
                "professional to review."
            ),
            tools=ALL_TOOLS,
            suggested_prompts=(
                "Which sections are cited most across open notices?",
                "What should the response to notice N argue?",
            ),
        ),
        AgentSpec(
            key="audit",
            title="Audit Agent",
            tagline="Audit-trail review and evidence completeness",
            system_addendum=(
                "You are the Audit Agent. Focus on completeness and "
                "defensibility: which notices lack evidence attachments, where "
                "approval chains were skipped or rushed, and what an external "
                "auditor would flag. Treat timeline integrity as the product."
            ),
            tools=("search_knowledge", "get_notice", "compliance_stats", "list_recent_notices"),
            suggested_prompts=(
                "Which resolved notices have no attached evidence?",
                "Summarise this month's compliance activity for working papers",
            ),
        ),
        AgentSpec(
            key="knowledge",
            title="Knowledge Agent",
            tagline="Semantic recall across documents and notices",
            system_addendum=(
                "You are the Knowledge Agent. Your job is retrieval: find the "
                "documents and notices that answer the question, quote the "
                "relevant snippets, and cite every source. Prefer breadth of "
                "evidence over your own interpretation."
            ),
            tools=("search_knowledge", "get_notice"),
            suggested_prompts=(
                "What do our documents say about reverse charge?",
                "Find anything mentioning TDS on contractor payments",
            ),
        ),
        AgentSpec(
            key="workflow",
            title="Workflow Agent",
            tagline="Triage, prioritisation and automation suggestions",
            system_addendum=(
                "You are the Workflow Agent. Turn the current workload into an "
                "ordered plan: what to do today, what to delegate, what to "
                "automate. When you spot a repeating pattern (e.g. every "
                "critical GST notice needs escalation), suggest a workflow "
                "rule for it (trigger + conditions + actions) that the user "
                "can create under Dashboard → Workflows."
            ),
            tools=("list_deadlines", "compliance_stats", "list_recent_notices", "search_knowledge"),
            suggested_prompts=(
                "Plan my compliance day",
                "What should we automate first?",
            ),
        ),
    )
}

DEFAULT_AGENT = "copilot"


def get_agent(key: str | None) -> AgentSpec:
    return AGENTS.get((key or DEFAULT_AGENT).lower(), AGENTS[DEFAULT_AGENT])
