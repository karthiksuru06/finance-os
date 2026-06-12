"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
    FiChevronDown,
    FiCpu,
    FiFileText,
    FiSend,
    FiShield,
    FiTool,
    FiX,
    FiZap,
} from "react-icons/fi";
import {
    copilotApi,
    type AgentInfo,
    type CopilotChatResponse,
    type CopilotCitation,
    type CopilotMessage,
} from "@/lib/api/copilot";
import { useCopilot } from "@/stores/copilotStore";

/** Right-dock AI Copilot panel.
 *
 * Replaces the old floating chat drawer with the full agentic surface:
 * agent picker (8 specialists), markdown answers, validated citations that
 * deep-link into the app, and a visible tool trace so the user can see WHY
 * an answer says what it says. State lives at the dashboard-layout level,
 * so a conversation survives route changes within a session.
 */

interface TurnRecord {
    role: "user" | "assistant";
    content: string;
    citations?: CopilotCitation[];
    toolTrace?: CopilotChatResponse["tool_trace"];
    agentTitle?: string;
    outOfScope?: boolean;
}

const TOOL_LABELS: Record<string, string> = {
    search_knowledge: "Searched knowledge",
    get_notice: "Fetched notice",
    list_deadlines: "Checked deadlines",
    compliance_stats: "Computed stats",
    list_recent_notices: "Listed recent notices",
};

function CitationChip({ citation }: { citation: CopilotCitation }) {
    const router = useRouter();
    const close = useCopilot((s) => s.closePanel);
    const href =
        citation.type === "document"
            ? `/dashboard/documents/${citation.id}`
            : `/dashboard/compliance/notices/${citation.id}`;
    return (
        <button
            onClick={() => {
                router.push(href);
                close();
            }}
            className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md border border-[var(--accent-edge)] bg-[var(--accent-soft)] text-[11px] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)] transition-colors cursor-pointer max-w-[200px]"
            title={`Open ${citation.type} ${citation.id}`}
        >
            {citation.type === "document" ? (
                <FiFileText className="w-3 h-3 shrink-0" />
            ) : (
                <FiShield className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate">
                {citation.label || `${citation.type} #${citation.id}`}
            </span>
        </button>
    );
}

function ToolTrace({ trace }: { trace: CopilotChatResponse["tool_trace"] }) {
    const [open, setOpen] = useState(false);
    if (!trace?.length) return null;
    return (
        <div className="mt-2">
            <button
                onClick={() => setOpen((o) => !o)}
                className="inline-flex items-center gap-1 text-[10.5px] text-[var(--text-subtle)] hover:text-[var(--text-muted)] cursor-pointer"
            >
                <FiTool className="w-3 h-3" />
                {trace.length} tool call{trace.length > 1 ? "s" : ""}
                <FiChevronDown
                    className={`w-3 h-3 transition-transform ${open ? "rotate-180" : ""}`}
                />
            </button>
            {open && (
                <ul className="mt-1 space-y-0.5">
                    {trace.map((t, i) => (
                        <li
                            key={i}
                            className="flex items-center gap-1.5 text-[10.5px] font-mono text-[var(--text-subtle)]"
                        >
                            <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    t.ok ? "bg-[var(--success)]" : "bg-[var(--danger)]"
                                }`}
                            />
                            {TOOL_LABELS[t.tool] ?? t.tool}
                            {Object.keys(t.args ?? {}).length > 0 && (
                                <span className="truncate opacity-70">
                                    {JSON.stringify(t.args).slice(0, 60)}
                                </span>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function AgentPicker({
    agents,
    activeKey,
    onPick,
}: {
    agents: AgentInfo[];
    activeKey: string;
    onPick: (key: string) => void;
}) {
    return (
        <div className="flex gap-1.5 overflow-x-auto px-4 py-2 border-b border-[var(--border-subtle)] scrollbar-none">
            {agents.map((a) => (
                <button
                    key={a.key}
                    onClick={() => onPick(a.key)}
                    title={a.tagline}
                    className={`shrink-0 h-7 px-2.5 rounded-full text-[11.5px] font-medium border transition-colors cursor-pointer ${
                        a.key === activeKey
                            ? "bg-[var(--accent)] text-[var(--accent-contrast)] border-transparent"
                            : "bg-transparent text-[var(--text-muted)] border-[var(--border-default)] hover:border-[var(--accent-edge)] hover:text-[var(--text-primary)]"
                    }`}
                >
                    {a.title}
                </button>
            ))}
        </div>
    );
}

export function CopilotPanel() {
    const { open, agent, closePanel, setAgent, consumePendingPrompt } = useCopilot();
    const [history, setHistory] = useState<TurnRecord[]>([]);
    const [input, setInput] = useState("");
    const scrollRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);

    const { data: agents = [] } = useQuery({
        queryKey: ["copilot-agents"],
        queryFn: () => copilotApi.listAgents().then((r) => r.data),
        enabled: open,
        staleTime: 600_000,
    });

    const activeAgent = useMemo(
        () => agents.find((a) => a.key === agent),
        [agents, agent],
    );

    const chat = useMutation({
        mutationFn: ({ messages, agentKey }: { messages: CopilotMessage[]; agentKey: string }) =>
            copilotApi.chat(messages, agentKey).then((r) => r.data),
        onSuccess: (data) => {
            setHistory((h) => [
                ...h,
                {
                    role: "assistant",
                    content: data.answer,
                    citations: data.citations,
                    toolTrace: data.tool_trace,
                    agentTitle: agents.find((a) => a.key === data.agent)?.title,
                    outOfScope: data.out_of_scope,
                },
            ]);
        },
        onError: (err: unknown) => {
            const detail =
                (err as { response?: { data?: { detail?: string } } })?.response?.data
                    ?.detail ?? "The Copilot request failed. Try again.";
            setHistory((h) => [
                ...h,
                { role: "assistant", content: detail, outOfScope: false },
            ]);
        },
    });

    const send = (text?: string) => {
        const content = (text ?? input).trim();
        if (!content || chat.isPending) return;
        const newHistory: TurnRecord[] = [...history, { role: "user", content }];
        setHistory(newHistory);
        setInput("");
        // server contract: ≤20 messages, role/content only
        const wire: CopilotMessage[] = newHistory
            .slice(-19)
            .map(({ role, content: c }) => ({ role, content: c }));
        chat.mutate({ messages: wire, agentKey: agent });
    };

    // Palette handoff: when opened with a pending prompt, fire it.
    useEffect(() => {
        if (!open) return;
        const pending = consumePendingPrompt();
        if (pending) {
            // defer one tick so the panel mounts before the optimistic append
            setTimeout(() => send(pending), 30);
        } else {
            setTimeout(() => inputRef.current?.focus(), 80);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    useEffect(() => {
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    }, [history, chat.isPending]);

    return (
        <>
            {/* FAB — persists across dashboard routes */}
            {!open && (
                <button
                    onClick={() => useCopilot.getState().openPanel()}
                    className="fixed bottom-6 right-6 z-[70] h-12 pl-4 pr-5 rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] shadow-[var(--shadow-lg)] flex items-center gap-2 text-[13.5px] font-semibold hover:opacity-95 active:scale-[0.98] transition cursor-pointer"
                    aria-label="Open Copilot"
                >
                    <FiZap className="w-4 h-4" />
                    Copilot
                </button>
            )}

            <AnimatePresence>
                {open && (
                    <MotionConfig reducedMotion="user">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.15 }}
                            className="fixed inset-0 z-[75] bg-[var(--text-primary)]/25 backdrop-blur-[1px] lg:hidden"
                            onClick={closePanel}
                            aria-hidden
                        />
                        <motion.aside
                            initial={{ x: 480 }}
                            animate={{ x: 0 }}
                            exit={{ x: 480 }}
                            transition={{ type: "spring", stiffness: 380, damping: 36 }}
                            className="fixed right-0 top-0 bottom-0 z-[80] w-full sm:w-[440px] bg-[var(--bg-surface)] border-l border-[var(--border-default)] flex flex-col shadow-[var(--shadow-lg)]"
                            role="complementary"
                            aria-label="AI Copilot"
                        >
                            {/* Header */}
                            <div className="h-14 px-4 flex items-center gap-2.5 border-b border-[var(--border-default)] shrink-0">
                                <span className="w-8 h-8 rounded-md bg-[var(--accent-soft)] flex items-center justify-center">
                                    <FiCpu className="w-4 h-4 text-[var(--accent)]" />
                                </span>
                                <div className="min-w-0">
                                    <p className="text-[13.5px] font-semibold text-[var(--text-primary)] leading-tight">
                                        {activeAgent?.title ?? "Copilot"}
                                    </p>
                                    <p className="text-[10.5px] text-[var(--text-subtle)] truncate">
                                        {activeAgent?.tagline ?? "AI over your org's compliance data"}
                                    </p>
                                </div>
                                <div className="ml-auto flex items-center gap-1">
                                    {history.length > 0 && (
                                        <button
                                            onClick={() => setHistory([])}
                                            className="h-7 px-2 rounded-md text-[11px] text-[var(--text-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                                        >
                                            Clear
                                        </button>
                                    )}
                                    <button
                                        onClick={closePanel}
                                        className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                                        aria-label="Close Copilot"
                                    >
                                        <FiX className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            {agents.length > 0 && (
                                <AgentPicker agents={agents} activeKey={agent} onPick={setAgent} />
                            )}

                            {/* Conversation */}
                            <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
                                {history.length === 0 && (
                                    <div className="pt-6">
                                        <p className="text-[13px] text-[var(--text-muted)] leading-relaxed">
                                            Ask anything about your notices, deadlines, documents
                                            or workload. Answers come with citations into the data
                                            they used.
                                        </p>
                                        <div className="mt-4 space-y-1.5">
                                            {(activeAgent?.suggested_prompts ?? [
                                                "What needs my attention this week?",
                                                "Summarise our open GST exposure",
                                            ]).map((p) => (
                                                <button
                                                    key={p}
                                                    onClick={() => send(p)}
                                                    className="block w-full text-left px-3 py-2 rounded-lg border border-[var(--border-default)] text-[12.5px] text-[var(--text-secondary)] hover:border-[var(--accent-edge)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                                                >
                                                    {p}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {history.map((turn, i) =>
                                    turn.role === "user" ? (
                                        <div key={i} className="flex justify-end">
                                            <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[var(--accent)] text-[var(--accent-contrast)] px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap">
                                                {turn.content}
                                            </div>
                                        </div>
                                    ) : (
                                        <div key={i} className="flex flex-col items-start">
                                            {turn.agentTitle && (
                                                <span className="text-[10px] uppercase tracking-[0.08em] font-semibold text-[var(--text-subtle)] mb-1">
                                                    {turn.agentTitle}
                                                </span>
                                            )}
                                            <div
                                                className={`max-w-[95%] rounded-2xl rounded-bl-md border px-3.5 py-2.5 text-[13px] leading-relaxed copilot-markdown ${
                                                    turn.outOfScope
                                                        ? "border-[var(--warning)] bg-[var(--warning-soft)] text-[var(--text-secondary)]"
                                                        : "border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                                }`}
                                            >
                                                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                                    {turn.content}
                                                </ReactMarkdown>
                                            </div>
                                            {turn.citations && turn.citations.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5 mt-2">
                                                    {turn.citations.map((c, ci) => (
                                                        <CitationChip key={ci} citation={c} />
                                                    ))}
                                                </div>
                                            )}
                                            {turn.toolTrace && <ToolTrace trace={turn.toolTrace} />}
                                        </div>
                                    ),
                                )}

                                {chat.isPending && (
                                    <div className="flex items-center gap-2 text-[12px] text-[var(--text-subtle)]">
                                        <span className="flex gap-1">
                                            {[0, 1, 2].map((d) => (
                                                <span
                                                    key={d}
                                                    className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]"
                                                    style={{
                                                        animation: `ai-typing 1.2s ${d * 0.15}s infinite`,
                                                    }}
                                                />
                                            ))}
                                        </span>
                                        {activeAgent?.title ?? "Copilot"} is working through your data…
                                    </div>
                                )}
                            </div>

                            {/* Composer */}
                            <div className="p-3 border-t border-[var(--border-default)] shrink-0">
                                <div className="flex items-end gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] focus-within:border-[var(--accent-edge)] transition-colors px-3 py-2">
                                    <textarea
                                        ref={inputRef}
                                        value={input}
                                        onChange={(e) => setInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" && !e.shiftKey) {
                                                e.preventDefault();
                                                send();
                                            }
                                        }}
                                        rows={Math.min(4, Math.max(1, input.split("\n").length))}
                                        placeholder={`Ask the ${activeAgent?.title ?? "Copilot"}…`}
                                        className="flex-1 bg-transparent resize-none outline-none text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] leading-relaxed max-h-32"
                                    />
                                    <button
                                        onClick={() => send()}
                                        disabled={!input.trim() || chat.isPending}
                                        className="w-8 h-8 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] flex items-center justify-center disabled:opacity-40 hover:opacity-95 transition cursor-pointer shrink-0"
                                        aria-label="Send"
                                    >
                                        <FiSend className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                                <p className="mt-1.5 px-1 text-[10px] text-[var(--text-subtle)]">
                                    Scope-locked to your compliance data · answers cite their sources
                                </p>
                            </div>
                        </motion.aside>
                    </MotionConfig>
                )}
            </AnimatePresence>
        </>
    );
}
