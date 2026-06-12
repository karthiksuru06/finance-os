"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
    FiArrowLeft,
    FiSave,
    FiSend,
    FiAlertCircle,
    FiCheck,
    FiX,
    FiRotateCcw,
    FiCpu,
} from "react-icons/fi";
import toast from "react-hot-toast";
import { complianceApi } from "@/lib/api/compliance";
import type { NoticeResponseDetail, ResponseStatus } from "@/types/compliance";
import { ResponseStatusBadge } from "@/components/compliance/ResponseStatusBadge";
import { ApprovalStageStrip } from "@/components/compliance/ApprovalStageStrip";
import { PageHeader } from "@/components/ui/PageHeader";

/**
 * Phase 12 v2.0 response editor page at
 * /dashboard/compliance/notices/{id}/response.
 *
 * Three-pane layout:
 *   - Header: status badge + ApprovalStageStrip + actions (save / submit /
 *     withdraw / approve / reject)
 *   - Editor: subject + body markdown textarea + recipient + response_date
 *   - Right rail: version timeline + approval log
 *
 * v2.1 will add: rendered Markdown preview, LLM-assisted draft generation,
 * inline evidence attach, response template picker.
 */
export default function ResponseEditorPage() {
    const params = useParams<{ id: string }>();
    const noticeId = Number.parseInt(params.id, 10);
    const valid = Number.isFinite(noticeId);
    const qc = useQueryClient();

    const responseQ = useQuery({
        queryKey: ["notice-response", noticeId],
        queryFn: async () => {
            try {
                const { data } = await complianceApi.getResponse(noticeId);
                return data;
            } catch (err: unknown) {
                if (
                    typeof err === "object" &&
                    err !== null &&
                    "response" in err &&
                    (err as { response?: { status?: number } }).response?.status === 404
                ) {
                    return null;
                }
                throw err;
            }
        },
        enabled: valid,
    });

    const [subject, setSubject] = useState("");
    const [body, setBody] = useState("");
    const [recipient, setRecipient] = useState("");
    const [responseDate, setResponseDate] = useState("");
    const [rejectReason, setRejectReason] = useState("");

    // Hydrate form fields from current_version
    useEffect(() => {
        const cv = responseQ.data?.current_version;
        if (cv) {
            setSubject(cv.subject ?? "");
            setBody(cv.body_markdown);
            setRecipient(cv.recipient ?? "");
            setResponseDate(cv.response_date ?? "");
        }
    }, [responseQ.data?.current_version_id]);

    const detail: NoticeResponseDetail | null | undefined = responseQ.data;
    const status: ResponseStatus | "no_response" = detail
        ? detail.status
        : "no_response";
    const isDraftEditable = status === "draft";
    const isPending = (
        ["reviewer_pending", "legal_pending", "cfo_pending"] as ResponseStatus[]
    ).includes(status as ResponseStatus);

    const upsert = useMutation({
        mutationFn: async () => {
            const payload = {
                subject: subject || undefined,
                body_markdown: body,
                recipient: recipient || undefined,
                response_date: responseDate || undefined,
            };
            if (detail) {
                const { data } = await complianceApi.patchResponse(noticeId, payload);
                return data;
            }
            const { data } = await complianceApi.createOrUpdateResponse(noticeId, payload);
            return data;
        },
        onSuccess: () => qc.invalidateQueries({ queryKey: ["notice-response", noticeId] }),
    });
    const submit = useMutation({
        mutationFn: () => complianceApi.submitResponse(noticeId),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["notice-response", noticeId] }),
    });
    const withdraw = useMutation({
        mutationFn: () => complianceApi.withdrawResponse(noticeId),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["notice-response", noticeId] }),
    });
    const approve = useMutation({
        mutationFn: () => complianceApi.approveResponse(noticeId),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["notice-response", noticeId] }),
    });
    const reject = useMutation({
        mutationFn: (reason: string) => complianceApi.rejectResponse(noticeId, reason),
        onSuccess: () => {
            setRejectReason("");
            qc.invalidateQueries({ queryKey: ["notice-response", noticeId] });
        },
    });
    const rollback = useMutation({
        mutationFn: (target_version_id: number) =>
            complianceApi.rollbackResponse(noticeId, target_version_id),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["notice-response", noticeId] }),
    });

    // Phase 18 — AI draft (BYOK). Preview-only; the user reviews + saves.
    const [aiGuidance, setAiGuidance] = useState("");
    const aiDraft = useMutation({
        mutationFn: async () => {
            const { data } = await complianceApi.aiDraftResponse(
                noticeId,
                aiGuidance.trim() || undefined,
            );
            return data;
        },
        onSuccess: (data) => {
            // Extract a "Subject:" line if the model put one at the top.
            const lines = data.draft_body_markdown.split("\n");
            const subjectLine = lines.find((l) => /^Subject:/i.test(l.trim()));
            if (subjectLine && !subject) {
                setSubject(subjectLine.replace(/^Subject:\s*/i, "").trim());
            }
            setBody(data.draft_body_markdown);
            toast.success(
                `AI draft generated (${data.tokens_out} chars, ${Math.round(data.latency_ms / 100) / 10}s)`,
            );
        },
        onError: (err: unknown) => {
            const e = err as {
                response?: {
                    status?: number;
                    data?: {
                        detail?:
                            | string
                            | {
                                  code?: string;
                                  message?: string;
                                  allowed_roles?: string[];
                              };
                    };
                };
            };
            const detail = e.response?.data?.detail;
            const stat = e.response?.status;
            if (stat === 412) {
                toast.error(
                    "Connect an AI provider in Settings to enable drafting.",
                    { duration: 6000 },
                );
                return;
            }
            if (
                stat === 403 &&
                typeof detail === "object" &&
                detail?.code === "role_lacks_permission"
            ) {
                const allowed = detail.allowed_roles?.join(", ") ?? "drafter role";
                toast.error(
                    `Your role cannot AI-draft. Switch to a client where you hold one of: ${allowed}.`,
                    { duration: 8000 },
                );
                return;
            }
            const msg =
                typeof detail === "string"
                    ? detail
                    : typeof detail === "object" && detail?.message
                    ? detail.message
                    : err instanceof Error
                    ? err.message
                    : "AI draft failed";
            toast.error(msg);
        },
    });

    if (!valid) {
        return (
            <div className="px-6 py-8 max-w-5xl mx-auto">
                <p className="text-[13px] text-[var(--danger)]">Invalid notice id.</p>
            </div>
        );
    }
    if (responseQ.isLoading) {
        return (
            <div className="px-6 py-8 max-w-5xl mx-auto">
                <div className="h-6 w-48 bg-[var(--bg-hover)] rounded animate-pulse mb-6" />
                <div className="h-64 bg-[var(--bg-hover)] rounded animate-pulse" />
            </div>
        );
    }

    return (
        <div className="px-6 py-8 max-w-7xl mx-auto">
            <Link
                href={`/dashboard/compliance/notices/${noticeId}`}
                className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] mb-4"
            >
                <FiArrowLeft className="w-3.5 h-3.5" />
                Back to notice
            </Link>

            <PageHeader
                kicker="Compliance / Notices / Response"
                title="Response"
                titleSuffix={`#${noticeId}`}
                subtitle="Drafter → Reviewer → Legal → CFO. Notice cannot be marked submitted until the response is approved."
                actions={
                    detail ? (
                        <div className="flex flex-col items-end gap-2">
                            <ResponseStatusBadge status={detail.status} size="md" />
                            <ApprovalStageStrip detail={detail} />
                        </div>
                    ) : undefined
                }
                className="mb-6"
            />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-4">
                    <DraftEditor
                        editable={isDraftEditable || !detail}
                        subject={subject}
                        body={body}
                        recipient={recipient}
                        responseDate={responseDate}
                        aiGuidance={aiGuidance}
                        onAiGuidanceChange={setAiGuidance}
                        onAiDraft={() => {
                            if (body.trim().length > 0) {
                                const ok = window.confirm(
                                    "Replace the current draft body with an AI-generated draft? This cannot be undone (but the previous body can be re-pasted).",
                                );
                                if (!ok) return;
                            }
                            aiDraft.mutate();
                        }}
                        aiDrafting={aiDraft.isPending}
                        onChange={(s, b, r, d) => {
                            setSubject(s);
                            setBody(b);
                            setRecipient(r);
                            setResponseDate(d);
                        }}
                    />

                    <ActionBar
                        status={status}
                        canEdit={isDraftEditable || !detail}
                        canSubmit={status === "draft"}
                        canWithdraw={
                            detail !== null &&
                            detail !== undefined &&
                            !["approved", "rejected", "withdrawn"].includes(detail.status)
                        }
                        canApproveReject={isPending}
                        rejectReason={rejectReason}
                        onRejectReasonChange={setRejectReason}
                        onSave={() => upsert.mutate()}
                        onSubmit={() => submit.mutate()}
                        onWithdraw={() => withdraw.mutate()}
                        onApprove={() => approve.mutate()}
                        onReject={() => reject.mutate(rejectReason)}
                        saving={upsert.isPending}
                        submitting={submit.isPending}
                        approving={approve.isPending}
                        rejecting={reject.isPending}
                    />

                    <ErrorBanner mutations={[upsert, submit, withdraw, approve, reject, rollback]} />
                </div>

                <aside className="space-y-6">
                    {detail && (
                        <>
                            <VersionTimeline
                                detail={detail}
                                canRollback={isDraftEditable}
                                onRollback={(vid) => rollback.mutate(vid)}
                            />
                            <ApprovalLog detail={detail} />
                        </>
                    )}
                    {!detail && (
                        <div className="ledger-panel px-4 py-3 text-[12px] text-[var(--text-muted)]">
                            Save your first draft to begin tracking versions and
                            approvals.
                        </div>
                    )}
                </aside>
            </div>
        </div>
    );
}

function DraftEditor({
    editable,
    subject,
    body,
    recipient,
    responseDate,
    aiGuidance,
    onAiGuidanceChange,
    onAiDraft,
    aiDrafting,
    onChange,
}: {
    editable: boolean;
    subject: string;
    body: string;
    recipient: string;
    responseDate: string;
    aiGuidance: string;
    onAiGuidanceChange: (v: string) => void;
    onAiDraft: () => void;
    aiDrafting: boolean;
    onChange: (s: string, b: string, r: string, d: string) => void;
}) {
    const inputClass =
        "w-full bg-[var(--bg-surface)] border border-[var(--border-default)] rounded px-3 h-9 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-edge)] disabled:opacity-60";
    return (
        <div className="ledger-panel p-4 space-y-3">
            <div className="flex items-center border-b border-[var(--border-subtle)] pb-2 -mx-4 px-4">
                <h2 className="kicker">Draft</h2>
            </div>
            <Field label="Subject">
                <input
                    type="text"
                    value={subject}
                    onChange={(e) => onChange(e.target.value, body, recipient, responseDate)}
                    disabled={!editable}
                    className={inputClass}
                    placeholder="Re: Notice DRC-01/2026/A1 — Reply to demand notice"
                />
            </Field>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Field label="Recipient">
                    <input
                        type="text"
                        value={recipient}
                        onChange={(e) => onChange(subject, body, e.target.value, responseDate)}
                        disabled={!editable}
                        className={inputClass}
                        placeholder="Asst. Commissioner, GST Range 5"
                    />
                </Field>
                <Field label="Response date">
                    <input
                        type="date"
                        value={responseDate}
                        onChange={(e) => onChange(subject, body, recipient, e.target.value)}
                        disabled={!editable}
                        className={inputClass}
                    />
                </Field>
            </div>
            <Field label="Body (Markdown)">
                {editable && (
                    <div className="flex flex-wrap items-center gap-2 mb-2 p-2 rounded border border-dashed border-[var(--border-default)] bg-[var(--bg-hover)]/30">
                        <FiCpu className="w-3.5 h-3.5 text-[var(--accent)]" />
                        <span className="text-[11px] text-[var(--text-muted)]">
                            Phase 18 AI draft (BYOK):
                        </span>
                        <input
                            type="text"
                            value={aiGuidance}
                            onChange={(e) => onAiGuidanceChange(e.target.value.slice(0, 800))}
                            placeholder="Optional guidance, e.g. 'be more terse' or 'cite Section 17(5)'"
                            maxLength={800}
                            className="flex-1 min-w-[200px] bg-[var(--bg-surface)] border border-[var(--border-default)] rounded px-2 h-7 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none focus:border-[var(--accent)]"
                        />
                        <button
                            type="button"
                            onClick={onAiDraft}
                            disabled={aiDrafting}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-medium hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed transition-opacity"
                        >
                            <FiCpu className="w-3 h-3" />
                            {aiDrafting ? "Drafting..." : "Draft with AI"}
                        </button>
                    </div>
                )}
                <textarea
                    value={body}
                    onChange={(e) => onChange(subject, e.target.value, recipient, responseDate)}
                    disabled={!editable}
                    rows={18}
                    className="w-full bg-[var(--bg-surface)] border border-[var(--border-default)] rounded px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] font-mono leading-relaxed focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-edge)] disabled:opacity-60"
                    placeholder="# Response\n\nWith reference to the above-cited notice..."
                />
            </Field>
            {!editable && (
                <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                    <FiAlertCircle className="w-3 h-3" />
                    Editor is read-only — response is past the draft stage. Withdraw or wait for
                    a rejection to edit again.
                </p>
            )}
        </div>
    );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <label className="block">
            <span className="kicker block mb-1.5">{label}</span>
            {children}
        </label>
    );
}

function ActionBar(props: {
    status: ResponseStatus | "no_response";
    canEdit: boolean;
    canSubmit: boolean;
    canWithdraw: boolean;
    canApproveReject: boolean;
    rejectReason: string;
    onRejectReasonChange: (s: string) => void;
    onSave: () => void;
    onSubmit: () => void;
    onWithdraw: () => void;
    onApprove: () => void;
    onReject: () => void;
    saving: boolean;
    submitting: boolean;
    approving: boolean;
    rejecting: boolean;
}) {
    return (
        <div className="ledger-panel p-4 flex flex-wrap items-center gap-3">
            {props.canEdit && (
                <ActionButton
                    onClick={props.onSave}
                    disabled={props.saving}
                    color="var(--accent)"
                    icon={FiSave}
                    label={props.saving ? "Saving…" : "Save version"}
                    primary
                />
            )}
            {props.canSubmit && (
                <ActionButton
                    onClick={props.onSubmit}
                    disabled={props.submitting}
                    color="var(--success)"
                    icon={FiSend}
                    label={props.submitting ? "Submitting…" : "Submit for review"}
                />
            )}
            {props.canWithdraw && (
                <ActionButton
                    onClick={props.onWithdraw}
                    color="var(--text-muted)"
                    icon={FiRotateCcw}
                    label="Withdraw"
                />
            )}
            {props.canApproveReject && (
                <>
                    <ActionButton
                        onClick={props.onApprove}
                        disabled={props.approving}
                        color="var(--success)"
                        icon={FiCheck}
                        label={props.approving ? "Approving…" : "Approve current stage"}
                    />
                    <input
                        type="text"
                        value={props.rejectReason}
                        onChange={(e) => props.onRejectReasonChange(e.target.value)}
                        placeholder="Reject reason (required)"
                        className="flex-1 min-w-[160px] bg-[var(--bg-surface)] border border-[var(--border-default)] rounded px-3 h-8 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] focus:outline-none focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--danger)_40%,transparent)]"
                    />
                    <ActionButton
                        onClick={props.onReject}
                        disabled={props.rejecting || !props.rejectReason.trim()}
                        color="var(--danger)"
                        icon={FiX}
                        label={props.rejecting ? "Rejecting…" : "Reject"}
                    />
                </>
            )}
        </div>
    );
}

function ActionButton({
    onClick,
    disabled = false,
    color,
    icon: Icon,
    label,
    primary = false,
}: {
    onClick: () => void;
    disabled?: boolean;
    color: string;
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    primary?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="inline-flex items-center gap-1.5 px-3 h-8 rounded border text-[12px] font-medium disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-page)]"
            style={
                primary
                    ? {
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-contrast)",
                          borderColor: "var(--accent)",
                      }
                    : {
                          backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
                          color,
                          borderColor: `color-mix(in srgb, ${color} 30%, transparent)`,
                      }
            }
        >
            <Icon className="w-3.5 h-3.5" />
            {label}
        </button>
    );
}

function VersionTimeline({
    detail,
    canRollback,
    onRollback,
}: {
    detail: NoticeResponseDetail;
    canRollback: boolean;
    onRollback: (vid: number) => void;
}) {
    return (
        <div className="ledger-panel p-4">
            <h3 className="kicker mb-3">Versions ({detail.versions.length})</h3>
            <ul className="space-y-2">
                {detail.versions.map((v) => {
                    const isCurrent = v.id === detail.current_version_id;
                    return (
                        <li
                            key={v.id}
                            className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded ${
                                isCurrent ? "bg-[var(--accent-soft)]" : ""
                            }`}
                        >
                            <span className="text-[12px] text-[var(--text-secondary)]">
                                v{v.version_no}
                                {v.rolled_back_from_version_id && (
                                    <span className="text-[10px] text-[var(--text-muted)] ml-1">
                                        (← v{v.rolled_back_from_version_id})
                                    </span>
                                )}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)] font-mono tabular-nums flex-1 text-right">
                                {new Date(v.created_at).toLocaleString()}
                            </span>
                            {!isCurrent && canRollback && (
                                <button
                                    type="button"
                                    onClick={() => onRollback(v.id)}
                                    className="text-[10px] text-[var(--accent)] hover:underline"
                                >
                                    rollback
                                </button>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

function ApprovalLog({ detail }: { detail: NoticeResponseDetail }) {
    if (detail.approvals.length === 0) {
        return (
            <div className="ledger-panel px-4 py-3">
                <h3 className="kicker mb-2">Approval log</h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                    No approvals yet. Submit the draft to trigger the workflow.
                </p>
            </div>
        );
    }
    return (
        <div className="ledger-panel p-4">
            <h3 className="kicker mb-3">Approval log ({detail.approvals.length})</h3>
            <ul className="space-y-2">
                {detail.approvals.map((a) => {
                    const color = a.decision === "approved" ? "var(--success)" : "var(--danger)";
                    return (
                        <li key={a.id} className="text-[12px] flex flex-col gap-0.5">
                            <div className="flex items-center gap-2">
                                <span
                                    className="px-1.5 py-0.5 rounded text-[10px] uppercase tracking-wider font-semibold"
                                    style={{
                                        backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
                                        color,
                                    }}
                                >
                                    {a.stage}
                                </span>
                                <span style={{ color }}>{a.decision}</span>
                                <span className="text-[10px] text-[var(--text-muted)] ml-auto font-mono tabular-nums">
                                    {new Date(a.created_at).toLocaleString()}
                                </span>
                            </div>
                            {a.reason && (
                                <p className="text-[11px] text-[var(--text-secondary)] italic ml-1">
                                    “{a.reason}”
                                </p>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

function ErrorBanner({
    mutations,
}: {
    mutations: { error: unknown; isError: boolean }[];
}) {
    const erroring = mutations.find((m) => m.isError);
    if (!erroring) return null;
    const err = erroring.error as { response?: { data?: { detail?: string } }; message?: string };
    const msg = err.response?.data?.detail ?? err.message ?? "Action failed";
    return (
        <div
            role="alert"
            className="rounded border border-[color:color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]"
        >
            {msg}
        </div>
    );
}
