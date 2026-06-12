"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
    FiAlertTriangle,
    FiArrowUpRight,
    FiCpu,
    FiGitBranch,
    FiSearch,
    FiShield,
    FiZap,
} from "react-icons/fi";

import { Skeleton } from "@/components";
import { useAuth } from "@/context/AuthContext";
import { useCurrentClient } from "@/stores/currentClientStore";
import { useCopilot } from "@/stores/copilotStore";
import { copilotApi, type CommandCenterData, type NoticeBrief } from "@/lib/api/copilot";

/**
 * Executive Command Center — the post-login home.
 *
 * One aggregate API call renders the whole compliance posture: INR
 * exposure, deadline pressure, risk mix, lifecycle pipeline, and the most
 * urgent notices. Obsidian Ledger register: serif display, mono numerals,
 * hairline rules — a financial terminal, not a card collage.
 */

const RISK_TONE: Record<string, string> = {
    critical: "var(--danger)",
    high: "var(--warning)",
    medium: "var(--info)",
    low: "var(--success)",
};

const STAGE_LABEL: Record<string, string> = {
    received: "Received",
    under_review: "Review",
    response_drafted: "Drafted",
    submitted: "Submitted",
    resolved: "Resolved",
    dismissed: "Dismissed",
};

/** Indian-units currency: 2.40 Cr / 18.2 L / 45,000 */
function formatINR(raw: string | number | null | undefined): string {
    const v = Number(raw ?? 0);
    if (!isFinite(v) || v === 0) return "₹0";
    if (Math.abs(v) >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
    if (Math.abs(v) >= 1e5) return `₹${(v / 1e5).toFixed(1)} L`;
    return `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function deadlineTone(n: NoticeBrief): string {
    if (n.overdue) return "var(--danger)";
    if ((n.days_left ?? 99) <= 7) return "var(--warning)";
    return "var(--text-muted)";
}

function UrgentRow({ n }: { n: NoticeBrief }) {
    return (
        <Link
            href={`/dashboard/compliance/notices/${n.id}`}
            className="list-row flex items-center gap-3 px-4 py-2.5 group"
        >
            <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: RISK_TONE[n.risk_tier ?? ""] ?? "var(--text-subtle)" }}
                aria-hidden
            />
            <span className="font-mono text-[12px] text-[var(--text-secondary)] truncate min-w-0 flex-1 group-hover:text-[var(--accent)] transition-colors">
                {n.notice_number}
            </span>
            <span className="hidden sm:inline text-[10.5px] uppercase tracking-[0.08em] font-semibold text-[var(--text-subtle)] w-9">
                {n.authority}
            </span>
            {n.total_liability && Number(n.total_liability) > 0 && (
                <span className="hidden md:inline font-mono text-[11.5px] text-[var(--warning)] tabular-nums">
                    {formatINR(n.total_liability)}
                </span>
            )}
            <span
                className="font-mono text-[11.5px] tabular-nums w-16 text-right shrink-0"
                style={{ color: deadlineTone(n) }}
            >
                {n.overdue
                    ? `${Math.abs(n.days_left ?? 0)}d over`
                    : n.days_left === 0
                      ? "today"
                      : `${n.days_left}d left`}
            </span>
        </Link>
    );
}

function ExposureBand({ data }: { data: CommandCenterData }) {
    const entries = Object.entries(data.exposure.by_authority)
        .map(([a, v]) => [a, Number(v)] as const)
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1]);
    const max = entries[0]?.[1] ?? 1;
    return (
        <div className="surface-card p-5">
            <p className="microtype">Open exposure</p>
            <p className="font-mono text-[34px] leading-tight text-[var(--warning)] tabular-nums mt-1.5">
                {formatINR(data.exposure.total)}
            </p>
            <p className="text-[11.5px] text-[var(--text-subtle)]">
                disputed demand + interest + penalty across {data.open_total} open notices
            </p>
            <div className="mt-4 space-y-2">
                {entries.length === 0 && (
                    <p className="text-[12px] text-[var(--text-muted)]">
                        No quantified liability on open notices.
                    </p>
                )}
                {entries.map(([authority, value]) => (
                    <div key={authority} className="flex items-center gap-2.5">
                        <span className="text-[10.5px] uppercase tracking-[0.08em] font-semibold text-[var(--text-subtle)] w-9 shrink-0">
                            {authority}
                        </span>
                        <span className="flex-1 h-1.5 rounded-full bg-[var(--bg-muted)] overflow-hidden">
                            <span
                                className="block h-full rounded-full bg-[var(--warning)]"
                                style={{ width: `${Math.max(4, (value / max) * 100)}%`, opacity: 0.85 }}
                            />
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums w-16 text-right shrink-0">
                            {formatINR(value)}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

export default function CommandCenterPage() {
    const { user } = useAuth();
    const activeClientId = useCurrentClient((s) => s.activeClientId);
    const crossClientMode = useCurrentClient((s) => s.crossClientMode);

    const { data, isLoading, isError } = useQuery({
        queryKey: ["command-center", activeClientId, crossClientMode],
        queryFn: () => copilotApi.commandCenter().then((r) => r.data),
        enabled: Boolean(activeClientId) || crossClientMode,
        staleTime: 60_000,
    });

    const today = useMemo(
        () =>
            new Date().toLocaleDateString("en-IN", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
            }),
        [],
    );

    const noScope = !activeClientId && !crossClientMode;

    return (
        <div className="rise-in space-y-7">
            {/* ── Header — serif display, ledger rule ─────────────── */}
            <header className="pb-5 border-b border-[var(--border-default)]">
                <p className="microtype">{today}</p>
                <h1 className="font-display text-[34px] leading-[1.1] mt-1.5">
                    Command Center
                </h1>
                <p className="text-[13.5px] text-[var(--text-muted)] mt-1.5">
                    {user?.username ? `${user.username} · ` : ""}
                    {crossClientMode
                        ? "portfolio view across all clients"
                        : "the full compliance posture for the active client"}
                </p>
            </header>

            {/* ── AI command strip ─────────────────────────────────── */}
            <section aria-label="AI command strip" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                    onClick={() => window.dispatchEvent(new Event("command-palette:open"))}
                    className="tile p-4 text-left cursor-pointer"
                >
                    <span className="flex items-center justify-between">
                        <FiSearch className="w-4 h-4 text-[var(--accent)]" />
                        <kbd className="h-5 px-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-muted)] text-[10px] font-mono text-[var(--text-subtle)]">⌘K</kbd>
                    </span>
                    <span className="block mt-3 text-[13.5px] font-semibold text-[var(--text-primary)]">Search everything</span>
                    <span className="block mt-0.5 text-[11.5px] text-[var(--text-muted)]">Hybrid keyword + semantic</span>
                </button>
                <button
                    onClick={() => useCopilot.getState().openPanel()}
                    className="tile p-4 text-left cursor-pointer"
                >
                    <FiCpu className="w-4 h-4 text-[var(--accent)]" />
                    <span className="block mt-3 text-[13.5px] font-semibold text-[var(--text-primary)]">Ask the Copilot</span>
                    <span className="block mt-0.5 text-[11.5px] text-[var(--text-muted)]">8 agents, cited answers</span>
                </button>
                <Link href="/dashboard/workflows" className="tile p-4 cursor-pointer block">
                    <FiZap className="w-4 h-4 text-[var(--accent)]" />
                    <span className="block mt-3 text-[13.5px] font-semibold text-[var(--text-primary)]">Automate triage</span>
                    <span className="block mt-0.5 text-[11.5px] text-[var(--text-muted)]">Workflow rules + runs</span>
                </Link>
                <Link href="/dashboard/graph" className="tile p-4 cursor-pointer block">
                    <FiGitBranch className="w-4 h-4 text-[var(--accent)]" />
                    <span className="block mt-3 text-[13.5px] font-semibold text-[var(--text-primary)]">Knowledge graph</span>
                    <span className="block mt-0.5 text-[11.5px] text-[var(--text-muted)]">See how it all connects</span>
                </Link>
            </section>

            {noScope && (
                <div className="surface-card p-8 text-center">
                    <FiShield className="w-6 h-6 text-[var(--accent)] mx-auto" />
                    <p className="mt-3 text-[14px] font-medium">Pick a client to load the posture</p>
                    <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                        Use the client switcher, or cross-client mode for the portfolio view.
                    </p>
                </div>
            )}

            {isLoading && !noScope && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-[260px]" />
                    ))}
                </div>
            )}
            {isError && (
                <div className="surface-card p-6 text-[13px] text-[var(--text-muted)] flex items-center gap-2.5">
                    <FiAlertTriangle className="w-4 h-4 text-[var(--warning)]" />
                    Could not load the compliance posture — check the backend and retry.
                </div>
            )}

            {data && (
                <>
                    {/* ── Posture row: exposure · deadlines · risk ───── */}
                    <section className="grid grid-cols-1 lg:grid-cols-3 gap-4" aria-label="Compliance posture">
                        <ExposureBand data={data} />

                        <div className="surface-card overflow-hidden flex flex-col">
                            <div className="px-5 pt-5 pb-3 flex items-end justify-between">
                                <div>
                                    <p className="microtype">Deadline radar</p>
                                    <p className="mt-1.5 flex items-baseline gap-3 font-mono tabular-nums">
                                        <span className="text-[26px] leading-none" style={{ color: data.deadlines.overdue ? "var(--danger)" : "var(--text-primary)" }}>
                                            {data.deadlines.overdue}
                                        </span>
                                        <span className="text-[11px] text-[var(--text-subtle)]">overdue</span>
                                        <span className="text-[26px] leading-none text-[var(--warning)]">{data.deadlines.next_7}</span>
                                        <span className="text-[11px] text-[var(--text-subtle)]">≤7d</span>
                                        <span className="text-[26px] leading-none text-[var(--text-secondary)]">{data.deadlines.next_30}</span>
                                        <span className="text-[11px] text-[var(--text-subtle)]">≤30d</span>
                                    </p>
                                </div>
                            </div>
                            <div className="flex-1 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                                {data.deadlines.urgent.length === 0 && (
                                    <p className="px-5 py-6 text-[12.5px] text-[var(--text-muted)]">
                                        Nothing on the radar — no open notices with deadlines.
                                    </p>
                                )}
                                {data.deadlines.urgent.slice(0, 6).map((n) => (
                                    <UrgentRow key={n.id} n={n} />
                                ))}
                            </div>
                        </div>

                        <div className="surface-card p-5">
                            <p className="microtype">Risk mix</p>
                            <div className="mt-3 grid grid-cols-2 gap-2.5">
                                {(["critical", "high", "medium", "low"] as const).map((tier) => (
                                    <div
                                        key={tier}
                                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-3.5 py-3"
                                    >
                                        <p className="font-mono text-[24px] leading-none tabular-nums" style={{ color: RISK_TONE[tier] }}>
                                            {data.counts.by_risk_tier[tier] ?? 0}
                                        </p>
                                        <p className="mt-1 text-[10.5px] uppercase tracking-[0.08em] font-semibold text-[var(--text-subtle)]">
                                            {tier}
                                        </p>
                                    </div>
                                ))}
                            </div>
                            <p className="microtype mt-5">Pipeline</p>
                            <div className="mt-2 space-y-1.5">
                                {data.pipeline.slice(0, 4).map((stage) => {
                                    const maxCount = Math.max(...data.pipeline.map((s) => s.count), 1);
                                    return (
                                        <div key={stage.status} className="flex items-center gap-2">
                                            <span className="text-[10.5px] text-[var(--text-subtle)] w-[4.5rem] shrink-0">
                                                {STAGE_LABEL[stage.status]}
                                            </span>
                                            <span className="flex-1 h-1.5 rounded-full bg-[var(--bg-muted)] overflow-hidden">
                                                <span
                                                    className="block h-full rounded-full bg-[var(--accent)]"
                                                    style={{ width: `${Math.max(3, (stage.count / maxCount) * 100)}%`, opacity: 0.8 }}
                                                />
                                            </span>
                                            <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums w-5 text-right">
                                                {stage.count}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </section>

                    {/* ── Recent intake ───────────────────────────────── */}
                    <section className="surface-card overflow-hidden" aria-label="Recent notices">
                        <div className="px-5 py-3.5 flex items-center justify-between border-b border-[var(--border-subtle)]">
                            <p className="microtype">Recent intake</p>
                            <Link
                                href="/dashboard/compliance"
                                className="flex items-center gap-1 text-[12px] text-[var(--accent)] hover:underline"
                            >
                                All notices
                                <FiArrowUpRight className="w-3 h-3" />
                            </Link>
                        </div>
                        <div className="divide-y divide-[var(--border-subtle)]">
                            {data.recent.map((n) => (
                                <Link
                                    key={n.id}
                                    href={`/dashboard/compliance/notices/${n.id}`}
                                    className="list-row flex items-center gap-3 px-5 py-2.5 group"
                                >
                                    <span className="text-[10.5px] uppercase tracking-[0.08em] font-semibold text-[var(--text-subtle)] w-9 shrink-0">
                                        {n.authority}
                                    </span>
                                    <span className="font-mono text-[12px] text-[var(--text-secondary)] truncate flex-1 group-hover:text-[var(--accent)] transition-colors">
                                        {n.notice_number}
                                    </span>
                                    {n.risk_tier && (
                                        <span
                                            className="pill !h-5 !text-[10px] capitalize"
                                            style={{
                                                color: RISK_TONE[n.risk_tier],
                                                background: "var(--bg-muted)",
                                            }}
                                        >
                                            {n.risk_tier}
                                        </span>
                                    )}
                                    <span className="hidden sm:inline text-[11px] text-[var(--text-subtle)] capitalize w-28 text-right">
                                        {STAGE_LABEL[n.status] ?? n.status}
                                    </span>
                                </Link>
                            ))}
                        </div>
                    </section>
                </>
            )}
        </div>
    );
}
