"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
    FiCheck,
    FiClock,
    FiPlus,
    FiTrash2,
    FiX,
    FiZap,
} from "react-icons/fi";
import {
    copilotApi,
    type WorkflowRule,
    type WorkflowRun,
} from "@/lib/api/copilot";
import { LoadingSpinner } from "@/components";
import { PageHeader, type PageStat } from "@/components/ui/PageHeader";

/** Workflow automation — rules (trigger + conditions + actions) and the
 *  run history that proves what each rule actually did. */

const TRIGGERS = [
    { value: "notice_created", label: "Notice created", hint: "fires when a notice enters the system" },
    { value: "notice_status_changed", label: "Status changed", hint: "fires on every lifecycle transition" },
    { value: "deadline_within", label: "Deadline approaching", hint: "daily sweep over open notices" },
] as const;

const AUTHORITIES = ["GST", "IT", "MCA", "RBI", "SEBI"];
const RISK_TIERS = ["critical", "high", "medium", "low"];

const ACTION_PRESETS = [
    { type: "notify", label: "Notify on timeline", needs: "message" },
    { type: "add_tag", label: "Add tag", needs: "tag" },
    { type: "set_status", label: "Set status", needs: "status" },
    { type: "assign", label: "Assign to user", needs: "user_id" },
] as const;

const STATUS_OPTIONS = ["under_review", "response_drafted", "submitted", "resolved", "dismissed"];

type ActionDraft = { type: string; message?: string; tag?: string; status?: string; user_id?: string };

function describeConditions(c: Record<string, unknown>): string {
    const parts: string[] = [];
    if (Array.isArray(c.authority) && c.authority.length) parts.push(`authority ∈ {${(c.authority as string[]).join(", ")}}`);
    if (Array.isArray(c.risk_tier) && c.risk_tier.length) parts.push(`risk ∈ {${(c.risk_tier as string[]).join(", ")}}`);
    if (c.min_total_liability) parts.push(`liability ≥ ₹${c.min_total_liability}`);
    if (c.days_before !== undefined && c.days_before !== null) parts.push(`due within ${c.days_before}d`);
    return parts.length ? parts.join(" · ") : "always";
}

function describeAction(a: Record<string, unknown>): string {
    switch (a.type) {
        case "set_status":
            return `set status → ${a.status}`;
        case "assign":
            return `assign → user ${a.user_id}`;
        case "add_tag":
            return `tag → ${a.tag}`;
        case "notify":
            return "notify timeline";
        default:
            return String(a.type);
    }
}

function RuleForm({ onClose }: { onClose: () => void }) {
    const queryClient = useQueryClient();
    const [name, setName] = useState("");
    const [trigger, setTrigger] = useState<(typeof TRIGGERS)[number]["value"]>("notice_created");
    const [authorities, setAuthorities] = useState<string[]>([]);
    const [riskTiers, setRiskTiers] = useState<string[]>([]);
    const [minLiability, setMinLiability] = useState("");
    const [daysBefore, setDaysBefore] = useState("7");
    const [actions, setActions] = useState<ActionDraft[]>([
        { type: "notify", message: "Workflow rule matched" },
    ]);

    const create = useMutation({
        mutationFn: () => {
            const conditions: Record<string, unknown> = {};
            if (authorities.length) conditions.authority = authorities;
            if (riskTiers.length) conditions.risk_tier = riskTiers;
            if (minLiability) conditions.min_total_liability = Number(minLiability);
            if (trigger === "deadline_within") conditions.days_before = Number(daysBefore || 7);
            return copilotApi
                .createWorkflow({
                    name,
                    trigger,
                    conditions,
                    actions: actions.map((a) => {
                        const out: Record<string, unknown> = { type: a.type };
                        if (a.type === "notify") out.message = a.message || "Workflow rule matched";
                        if (a.type === "add_tag") out.tag = a.tag;
                        if (a.type === "set_status") out.status = a.status;
                        if (a.type === "assign") out.user_id = Number(a.user_id);
                        return out;
                    }),
                    enabled: true,
                })
                .then((r) => r.data);
        },
        onSuccess: () => {
            toast.success("Workflow rule created");
            queryClient.invalidateQueries({ queryKey: ["workflows"] });
            onClose();
        },
        onError: (err: unknown) => {
            const detail =
                (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
            toast.error(typeof detail === "string" ? detail : "Could not create the rule");
        },
    });

    const toggle = (list: string[], setList: (v: string[]) => void, value: string) =>
        setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

    const canSave =
        name.trim().length > 0 &&
        actions.length > 0 &&
        actions.every(
            (a) =>
                (a.type !== "add_tag" || a.tag) &&
                (a.type !== "set_status" || a.status) &&
                (a.type !== "assign" || a.user_id),
        );

    return (
        <div className="ledger-panel p-5 mt-4 rise-in">
            <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-semibold">New workflow rule</h2>
                <button onClick={onClose} className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer" aria-label="Close form">
                    <FiX className="w-4 h-4" />
                </button>
            </div>

            <div className="grid md:grid-cols-2 gap-5 mt-4">
                <div className="space-y-4">
                    <label className="block">
                        <span className="microtype">Name</span>
                        <input
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Escalate critical GST notices"
                            className="mt-1.5 w-full h-9 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[13px] outline-none focus:border-[var(--accent-edge)]"
                        />
                    </label>

                    <div>
                        <span className="microtype">Trigger</span>
                        <div className="mt-1.5 space-y-1.5">
                            {TRIGGERS.map((t) => (
                                <button
                                    key={t.value}
                                    onClick={() => setTrigger(t.value)}
                                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left text-[12.5px] transition-colors cursor-pointer ${
                                        trigger === t.value
                                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                                            : "border-[var(--border-default)] text-[var(--text-muted)] hover:border-[var(--accent-edge)]"
                                    }`}
                                >
                                    <span className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${trigger === t.value ? "border-[var(--accent)]" : "border-[var(--border-emphasis)]"}`}>
                                        {trigger === t.value && <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />}
                                    </span>
                                    <span>
                                        <span className="block font-medium">{t.label}</span>
                                        <span className="block text-[11px] text-[var(--text-subtle)]">{t.hint}</span>
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {trigger === "deadline_within" && (
                        <label className="block">
                            <span className="microtype">Within days</span>
                            <input
                                type="number"
                                min={1}
                                max={120}
                                value={daysBefore}
                                onChange={(e) => setDaysBefore(e.target.value)}
                                className="mt-1.5 w-28 h-9 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[13px] outline-none focus:border-[var(--accent-edge)] font-mono"
                            />
                        </label>
                    )}
                </div>

                <div className="space-y-4">
                    <div>
                        <span className="microtype">Conditions (optional)</span>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {AUTHORITIES.map((a) => (
                                <button
                                    key={a}
                                    onClick={() => toggle(authorities, setAuthorities, a)}
                                    className={`h-7 px-2.5 rounded-full border text-[11.5px] font-medium transition-colors cursor-pointer ${
                                        authorities.includes(a)
                                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                            : "border-[var(--border-default)] text-[var(--text-muted)]"
                                    }`}
                                >
                                    {a}
                                </button>
                            ))}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {RISK_TIERS.map((r) => (
                                <button
                                    key={r}
                                    onClick={() => toggle(riskTiers, setRiskTiers, r)}
                                    className={`h-7 px-2.5 rounded-full border text-[11.5px] capitalize transition-colors cursor-pointer ${
                                        riskTiers.includes(r)
                                            ? "border-[var(--warning)] bg-[var(--warning-soft)] text-[var(--warning)]"
                                            : "border-[var(--border-default)] text-[var(--text-muted)]"
                                    }`}
                                >
                                    {r}
                                </button>
                            ))}
                        </div>
                        <input
                            type="number"
                            value={minLiability}
                            onChange={(e) => setMinLiability(e.target.value)}
                            placeholder="Min liability (₹)"
                            className="mt-2 w-44 h-9 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[13px] outline-none focus:border-[var(--accent-edge)] font-mono"
                        />
                    </div>

                    <div>
                        <span className="microtype">Actions</span>
                        <div className="mt-1.5 space-y-2">
                            {actions.map((a, i) => (
                                <div key={i} className="flex items-center gap-2">
                                    <select
                                        value={a.type}
                                        onChange={(e) => {
                                            const next = [...actions];
                                            next[i] = { type: e.target.value };
                                            setActions(next);
                                        }}
                                        className="h-9 px-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[12.5px] outline-none cursor-pointer"
                                    >
                                        {ACTION_PRESETS.map((p) => (
                                            <option key={p.type} value={p.type}>
                                                {p.label}
                                            </option>
                                        ))}
                                    </select>
                                    {a.type === "notify" && (
                                        <input
                                            value={a.message ?? ""}
                                            onChange={(e) => {
                                                const next = [...actions];
                                                next[i] = { ...a, message: e.target.value };
                                                setActions(next);
                                            }}
                                            placeholder="Message"
                                            className="flex-1 h-9 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[12.5px] outline-none focus:border-[var(--accent-edge)]"
                                        />
                                    )}
                                    {a.type === "add_tag" && (
                                        <input
                                            value={a.tag ?? ""}
                                            onChange={(e) => {
                                                const next = [...actions];
                                                next[i] = { ...a, tag: e.target.value };
                                                setActions(next);
                                            }}
                                            placeholder="Tag"
                                            className="flex-1 h-9 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[12.5px] outline-none focus:border-[var(--accent-edge)]"
                                        />
                                    )}
                                    {a.type === "set_status" && (
                                        <select
                                            value={a.status ?? ""}
                                            onChange={(e) => {
                                                const next = [...actions];
                                                next[i] = { ...a, status: e.target.value };
                                                setActions(next);
                                            }}
                                            className="flex-1 h-9 px-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[12.5px] outline-none cursor-pointer"
                                        >
                                            <option value="">Pick status…</option>
                                            {STATUS_OPTIONS.map((s) => (
                                                <option key={s} value={s}>
                                                    {s}
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                    {a.type === "assign" && (
                                        <input
                                            type="number"
                                            value={a.user_id ?? ""}
                                            onChange={(e) => {
                                                const next = [...actions];
                                                next[i] = { ...a, user_id: e.target.value };
                                                setActions(next);
                                            }}
                                            placeholder="User ID"
                                            className="w-28 h-9 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[12.5px] outline-none focus:border-[var(--accent-edge)] font-mono"
                                        />
                                    )}
                                    <button
                                        onClick={() => setActions(actions.filter((_, j) => j !== i))}
                                        disabled={actions.length === 1}
                                        className="w-8 h-8 rounded-md flex items-center justify-center text-[var(--text-subtle)] hover:text-[var(--danger)] disabled:opacity-30 cursor-pointer shrink-0"
                                        aria-label="Remove action"
                                    >
                                        <FiTrash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            ))}
                            {actions.length < 5 && (
                                <button
                                    onClick={() => setActions([...actions, { type: "notify", message: "" }])}
                                    className="flex items-center gap-1.5 text-[12px] text-[var(--accent)] cursor-pointer"
                                >
                                    <FiPlus className="w-3.5 h-3.5" />
                                    Add action
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
                <button onClick={onClose} className="h-9 px-4 rounded-lg border border-[var(--border-default)] text-[13px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer">
                    Cancel
                </button>
                <button
                    onClick={() => create.mutate()}
                    disabled={!canSave || create.isPending}
                    className="h-9 px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[13px] font-semibold disabled:opacity-40 hover:opacity-95 cursor-pointer"
                >
                    {create.isPending ? "Creating…" : "Create rule"}
                </button>
            </div>
        </div>
    );
}

const RUN_PILL: Record<WorkflowRun["status"], string> = {
    completed: "bg-[var(--success-soft)] text-[var(--success)]",
    partial: "bg-[var(--warning-soft)] text-[var(--warning)]",
    failed: "bg-[var(--danger-soft)] text-[var(--danger)]",
};

export default function WorkflowsPage() {
    const searchParams = useSearchParams();
    const [creating, setCreating] = useState(searchParams.get("new") === "1");
    const queryClient = useQueryClient();

    const { data: rules, isLoading } = useQuery({
        queryKey: ["workflows"],
        queryFn: () => copilotApi.listWorkflows().then((r) => r.data),
    });
    const { data: runs } = useQuery({
        queryKey: ["workflow-runs"],
        queryFn: () => copilotApi.listWorkflowRuns().then((r) => r.data),
        refetchInterval: 60_000,
    });

    const toggleRule = useMutation({
        mutationFn: (rule: WorkflowRule) =>
            copilotApi.updateWorkflow(rule.id, { enabled: !rule.enabled }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["workflows"] }),
    });
    const deleteRule = useMutation({
        mutationFn: (id: number) => copilotApi.deleteWorkflow(id),
        onSuccess: () => {
            toast.success("Rule deleted");
            queryClient.invalidateQueries({ queryKey: ["workflows"] });
        },
        onError: () => toast.error("Only admins can delete rules"),
    });

    const ruleName = (id: number) => rules?.find((r) => r.id === id)?.name ?? `rule #${id}`;

    const headerStats: PageStat[] | undefined = rules
        ? [
              { label: "active rules", value: rules.filter((r) => r.enabled).length, tone: "accent" },
              { label: "total rules", value: rules.length },
              { label: "recent runs", value: runs?.length ?? 0 },
          ]
        : undefined;

    return (
        <div className="rise-in">
            <PageHeader
                kicker="Intelligence"
                title="Workflows"
                subtitle="Automation that runs through the same lifecycle, permissions and audit trail as a human would."
                actions={
                    !creating ? (
                        <button
                            onClick={() => setCreating(true)}
                            className="flex items-center gap-2 h-9 px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[13px] font-semibold hover:opacity-95 cursor-pointer"
                        >
                            <FiPlus className="w-4 h-4" />
                            New rule
                        </button>
                    ) : undefined
                }
                stats={headerStats}
            />

            {creating && <RuleForm onClose={() => setCreating(false)} />}

            <div className="grid lg:grid-cols-3 gap-6 mt-6">
                {/* Rules */}
                <div className="lg:col-span-2">
                    {isLoading && (
                        <div className="ledger-panel p-10 flex justify-center">
                            <LoadingSpinner />
                        </div>
                    )}
                    {rules && rules.length === 0 && !creating && (
                        <div className="ledger-panel p-10 text-center">
                            <FiZap className="w-6 h-6 text-[var(--accent)] mx-auto" />
                            <p className="mt-3 text-[14px] font-medium">No rules yet</p>
                            <p className="mt-1 text-[12.5px] text-[var(--text-muted)] max-w-sm mx-auto">
                                Start with something high-leverage: tag every critical GST
                                notice, or notify the timeline when a deadline is 7 days out.
                            </p>
                            <button
                                onClick={() => setCreating(true)}
                                className="mt-4 h-9 px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[13px] font-semibold cursor-pointer"
                            >
                                Create your first rule
                            </button>
                        </div>
                    )}
                    {rules && rules.length > 0 && (
                        <div className="ledger-panel">
                            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)]">
                                <span className="microtype">Rules</span>
                            </div>
                            <div className="divide-y divide-[var(--border-subtle)]">
                    {rules.map((rule) => (
                        <div key={rule.id} className="px-4 py-3.5 list-row">
                            <div className="flex items-start gap-3">
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h3 className="text-[14px] font-semibold truncate">{rule.name}</h3>
                                        <span className="pill bg-[var(--accent-soft)] text-[var(--accent)] !h-5 !text-[10.5px]">
                                            {TRIGGERS.find((t) => t.value === rule.trigger)?.label ?? rule.trigger}
                                        </span>
                                        {rule.client_id === null && (
                                            <span className="pill bg-[var(--info-soft)] text-[var(--info)] !h-5 !text-[10.5px]">
                                                firm-wide
                                            </span>
                                        )}
                                    </div>
                                    <p className="mt-1 text-[12px] text-[var(--text-muted)]">
                                        When {describeConditions(rule.conditions)} →{" "}
                                        {rule.actions.map(describeAction).join(", ")}
                                    </p>
                                    {rule.last_run_at && (
                                        <p className="mt-1 text-[11px] text-[var(--text-subtle)] flex items-center gap-1">
                                            <FiClock className="w-3 h-3" />
                                            last ran {new Date(rule.last_run_at).toLocaleString()}
                                        </p>
                                    )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        onClick={() => toggleRule.mutate(rule)}
                                        role="switch"
                                        aria-checked={rule.enabled}
                                        aria-label={`${rule.enabled ? "Disable" : "Enable"} ${rule.name}`}
                                        className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${
                                            rule.enabled ? "bg-[var(--accent)]" : "bg-[var(--border-emphasis)]"
                                        }`}
                                    >
                                        <span
                                            className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                                                rule.enabled ? "translate-x-[18px]" : "translate-x-0.5"
                                            }`}
                                        />
                                    </button>
                                    <button
                                        onClick={() => deleteRule.mutate(rule.id)}
                                        className="w-8 h-8 rounded-md flex items-center justify-center text-[var(--text-subtle)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
                                        aria-label={`Delete ${rule.name}`}
                                    >
                                        <FiTrash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Run history */}
                <div>
                    <div className="ledger-panel max-h-[560px] overflow-y-auto">
                        <div className="px-4 py-2.5 border-b border-[var(--border-subtle)]">
                            <span className="microtype">Recent runs</span>
                        </div>
                        <div className="divide-y divide-[var(--border-subtle)]">
                        {(runs ?? []).length === 0 && (
                            <p className="p-5 text-[12.5px] text-[var(--text-muted)]">
                                No runs yet — runs appear here the moment a rule fires.
                            </p>
                        )}
                        {runs?.map((run) => (
                            <div key={run.id} className="px-4 py-3 list-row">
                                <div className="flex items-center gap-2">
                                    <span className="text-[12.5px] font-medium truncate">{ruleName(run.rule_id)}</span>
                                    <span className={`pill !h-5 !text-[10px] shrink-0 ${RUN_PILL[run.status]}`}>
                                        {run.status}
                                    </span>
                                    <span className="ml-auto text-[10.5px] text-[var(--text-subtle)] font-mono shrink-0">
                                        {new Date(run.created_at).toLocaleDateString()}
                                    </span>
                                </div>
                                <p className="mt-1 text-[11px] font-mono text-[var(--text-muted)]">
                                    {run.notice_id ? `notice #${run.notice_id} · ` : ""}
                                    {(run.result?.actions ?? [])
                                        .map((a) => `${a.type}${a.ok ? " ✓" : " ✗"}`)
                                        .join("  ") || run.status}
                                </p>
                            </div>
                        ))}
                        </div>
                    </div>
                    <p className="mt-3 text-[11px] text-[var(--text-subtle)] flex items-start gap-1.5">
                        <FiCheck className="w-3 h-3 mt-0.5 shrink-0" />
                        Every automated mutation is attributed to the rule's author and lands
                        in the immutable audit log.
                    </p>
                </div>
            </div>
        </div>
    );
}
