"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { FiArrowLeft, FiInfo } from "react-icons/fi";
import { complianceApi } from "@/lib/api/compliance";
import { useCurrentClient } from "@/stores/currentClientStore";
import type {
    CalendarEntry,
    Authority,
    ComplianceNotice,
} from "@/types/compliance";
import { AUTHORITY_CONFIG } from "@/components/compliance/AuthorityBadge";
import { Skeleton } from "@/components";
import { PageHeader } from "@/components/ui/PageHeader";

/** Local-only widening of the CalendarEntry shape so we can render notice
 *  response-deadlines on the same grid without touching the canonical
 *  CalendarEntry type (which mirrors the backend RegulatoryCalendar table). */
type CalendarItem = CalendarEntry & {
    notice_id?: number;
    notice_status?: string;
};

const MONTH_NAMES = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/**
 * Compliance calendar page — Phase 11 D-13.
 *
 * Month-grid view of statutory deadlines + gazetted holidays for the
 * selected year. Authority + category filters. Click a date cell to
 * see the deadline detail.
 *
 * The grid uses CSS grid, not a third-party calendar lib, to keep the
 * frontend bundle lean. Each cell is one day; deadlines render as small
 * authority-color pills inside the cell.
 */
export default function CalendarPage() {
    const today = new Date();
    const [year, setYear] = useState(today.getFullYear());
    const [month, setMonth] = useState(today.getMonth() + 1);
    const [authorityFilter, setAuthorityFilter] = useState<string>("");
    const [categoryFilter, setCategoryFilter] = useState<string>("");

    const activeClientId = useCurrentClient((s) => s.activeClientId);

    const entriesQ = useQuery({
        queryKey: ["calendar-entries", year, month, authorityFilter, categoryFilter],
        queryFn: async () => {
            const { data } = await complianceApi.listCalendarEntriesV2({
                year,
                month,
                authority: authorityFilter || undefined,
                category: categoryFilter || undefined,
            });
            return data;
        },
    });

    // Pull this tenant's notices and synthesise calendar entries for the
    // ones whose response_deadline falls in the visible month. The
    // backend calendar endpoint only returns statutory deadlines +
    // holidays; without this overlay the user's own work is invisible.
    const noticesQ = useQuery({
        queryKey: ["calendar-notices", activeClientId, year, month, authorityFilter],
        queryFn: async () => {
            const { data } = await complianceApi.listNotices({
                page: 1,
                page_size: 200,
                authority: (authorityFilter || undefined) as
                    | Authority
                    | undefined,
            });
            return data;
        },
        enabled: activeClientId !== null,
    });

    // Drive a skeleton state on the grid: the statutory feed is always
    // fetched; the notice overlay only when a client is active. Without this
    // the grid rendered a silent empty month for the whole 2-3s cold fetch,
    // reading as "no deadlines" rather than "loading".
    const loading =
        entriesQ.isLoading || (activeClientId !== null && noticesQ.isLoading);

    const entries = entriesQ.data ?? [];
    const noticeEntries: CalendarItem[] = useMemo(() => {
        const items = noticesQ.data?.items ?? [];
        const monthStr = String(month).padStart(2, "0");
        const out: CalendarItem[] = [];
        for (const n of items as ComplianceNotice[]) {
            if (!n.response_deadline) continue;
            // ISO date "YYYY-MM-DD" — exact-match the visible month.
            if (!n.response_deadline.startsWith(`${year}-${monthStr}`)) continue;
            // Hide from the calendar once the notice is in a terminal
            // state — the deadline isn't actionable any more.
            if (n.status === "resolved" || n.status === "dismissed") continue;
            // Honour the user's category filter so "Filing deadlines"
            // doesn't unexpectedly hide notice rows.
            if (
                categoryFilter &&
                categoryFilter !== "circular_extension"
            ) {
                continue;
            }
            out.push({
                id: -n.id,  // negative id avoids collision with statutory ids
                year,
                date: n.response_deadline,
                authority: n.authority,
                label: `${n.notice_number} · ${n.status.replace("_", " ")}`,
                // Reuse `circular_extension` so the existing filter chip
                // works without backend changes.
                category: "circular_extension",
                reference_url: null,
                notes: null,
                notice_id: n.id,
                notice_status: n.status,
            });
        }
        return out;
    }, [noticesQ.data, year, month, categoryFilter]);

    const entriesByDate = useMemo(() => {
        const m = new Map<string, CalendarItem[]>();
        for (const e of entries) {
            const list = m.get(e.date) ?? [];
            list.push(e);
            m.set(e.date, list);
        }
        for (const e of noticeEntries) {
            const list = m.get(e.date) ?? [];
            list.push(e);
            m.set(e.date, list);
        }
        return m;
    }, [entries, noticeEntries]);

    return (
        <div className="px-6 py-8 max-w-7xl mx-auto">
            <Link
                href="/dashboard/compliance"
                className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] mb-4"
            >
                <FiArrowLeft className="w-3.5 h-3.5" />
                Back to dashboard
            </Link>

            <PageHeader
                kicker="Compliance / Calendar"
                title="Compliance calendar"
                titleSuffix={`FY ${year - 1}-${String(year).slice(2)}`}
                subtitle="Indian statutory filing deadlines + gazetted holidays for the selected month."
                actions={
                    <>
                        <ExportIcsButton />
                        <YearMonthPicker
                            year={year} month={month}
                            onYear={setYear} onMonth={setMonth}
                        />
                    </>
                }
                className="mb-6"
            />

            {/* Filters */}
            <div className="mb-6 flex flex-wrap items-center gap-3">
                <AuthoritySelect value={authorityFilter} onChange={setAuthorityFilter} />
                <CategorySelect value={categoryFilter} onChange={setCategoryFilter} />
                <span className="ml-auto text-[12px] text-[var(--text-muted)] tabular-nums">
                    {entries.length + noticeEntries.length}{" "}
                    {entries.length + noticeEntries.length === 1
                        ? "entry"
                        : "entries"}
                    {noticeEntries.length > 0 && (
                        <span className="ml-2 text-[var(--text-subtle)]">
                            ({noticeEntries.length} notice deadline
                            {noticeEntries.length === 1 ? "" : "s"})
                        </span>
                    )}
                </span>
            </div>

            <MonthGrid year={year} month={month} entriesByDate={entriesByDate} loading={loading} />

            <Legend />
        </div>
    );
}

/** Download every live deadline as an .ics file for Google/Outlook. */
function ExportIcsButton() {
    const [busy, setBusy] = useState(false);
    const handleExport = async () => {
        setBusy(true);
        try {
            const { data } = await complianceApi.downloadCalendarFeed();
            const url = URL.createObjectURL(
                new Blob([data], { type: "text/calendar" })
            );
            const a = document.createElement("a");
            a.href = url;
            a.download = "financeos-deadlines.ics";
            a.click();
            URL.revokeObjectURL(url);
        } finally {
            setBusy(false);
        }
    };
    return (
        <button
            onClick={handleExport}
            disabled={busy}
            className="h-8 px-3 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[12px] text-[var(--text-muted)] hover:border-[var(--accent-edge)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-50 font-mono"
        >
            {busy ? "Exporting…" : "Export .ics"}
        </button>
    );
}

function YearMonthPicker({
    year,
    month,
    onYear,
    onMonth,
}: {
    year: number;
    month: number;
    onYear: (y: number) => void;
    onMonth: (m: number) => void;
}) {
    const goPrev = () => {
        if (month === 1) {
            onYear(year - 1);
            onMonth(12);
        } else onMonth(month - 1);
    };
    const goNext = () => {
        if (month === 12) {
            onYear(year + 1);
            onMonth(1);
        } else onMonth(month + 1);
    };
    return (
        <div className="inline-flex items-center gap-2 px-3 h-9 rounded bg-[var(--bg-surface)] border border-[var(--border-default)]">
            <button
                type="button"
                onClick={goPrev}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-1"
                aria-label="Previous month"
            >
                ‹
            </button>
            <span className="text-[12px] font-mono tabular-nums text-[var(--text-primary)] font-medium min-w-[80px] text-center">
                {MONTH_NAMES[month - 1]} {year}
            </span>
            <button
                type="button"
                onClick={goNext}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-1"
                aria-label="Next month"
            >
                ›
            </button>
        </div>
    );
}

function AuthoritySelect({
    value,
    onChange,
}: {
    value: string;
    onChange: (v: string) => void;
}) {
    return (
        <select
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="
                h-9 px-3 rounded bg-[var(--bg-surface)] border border-[var(--border-default)]
                text-[13px] text-[var(--text-primary)]
                focus:outline-none focus:ring-2 focus:ring-[var(--accent-edge)]
            "
            aria-label="Filter by authority"
        >
            <option value="">All authorities</option>
            <option value="GST">GST</option>
            <option value="IT">Income Tax</option>
            <option value="MCA">MCA</option>
            <option value="RBI">RBI</option>
            <option value="SEBI">SEBI</option>
        </select>
    );
}

function CategorySelect({
    value,
    onChange,
}: {
    value: string;
    onChange: (v: string) => void;
}) {
    return (
        <select
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="
                h-9 px-3 rounded bg-[var(--bg-surface)] border border-[var(--border-default)]
                text-[13px] text-[var(--text-primary)]
                focus:outline-none focus:ring-2 focus:ring-[var(--accent-edge)]
            "
            aria-label="Filter by category"
        >
            <option value="">All entries</option>
            <option value="filing_deadline">Filing deadlines</option>
            <option value="holiday">Holidays</option>
            <option value="circular_extension">Circular extensions</option>
        </select>
    );
}

function MonthGrid({
    year,
    month,
    entriesByDate,
    loading,
}: {
    year: number;
    month: number;
    entriesByDate: Map<string, CalendarItem[]>;
    loading: boolean;
}) {
    // Build the grid (Sun-Sat, padded for first week's offset)
    const firstOfMonth = new Date(year, month - 1, 1);
    const firstWeekday = firstOfMonth.getDay(); // 0 = Sunday
    const daysInMonth = new Date(year, month, 0).getDate();
    const cells: ({ day: number; iso: string } | null)[] = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        cells.push({ day: d, iso });
    }
    while (cells.length % 7 !== 0) cells.push(null);

    const todayIso = new Date().toISOString().slice(0, 10);

    return (
        <div className="ledger-panel overflow-hidden">
            <div className="grid grid-cols-7 bg-[var(--bg-muted)] border-b border-[var(--border-subtle)]">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                    <div
                        key={d}
                        className="px-2 py-2 text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-subtle)] text-center"
                    >
                        {d}
                    </div>
                ))}
            </div>
            <div className="grid grid-cols-7">
                {cells.map((c, idx) => {
                    if (c === null)
                        return (
                            <div
                                key={`empty-${idx}`}
                                className="bg-[var(--bg-muted)] min-h-[96px] border-r border-b border-[var(--border-subtle)]"
                            />
                        );
                    const dateEntries = entriesByDate.get(c.iso) ?? [];
                    const isWeekend = idx % 7 === 0; // Sundays only
                    const isToday = c.iso === todayIso;
                    return (
                        <div
                            key={c.iso}
                            className={`
                                relative border-r border-b border-[var(--border-subtle)] p-2 min-h-[96px]
                                ${isWeekend ? "bg-[var(--bg-muted)]" : "bg-[var(--bg-surface)]"}
                                ${isToday ? "ring-1 ring-inset ring-[var(--accent)]" : ""}
                            `}
                        >
                            <span
                                className={`
                                    text-[11px] font-mono tabular-nums
                                    ${isToday ? "text-[var(--accent)] font-semibold" : "text-[var(--text-secondary)]"}
                                `}
                            >
                                {c.day}
                            </span>
                            <div className="mt-1 space-y-1">
                                {loading ? (
                                    // Shimmer pills sized like real DayEntry rows.
                                    // Vary the count by date so the month reads
                                    // as "populating", not a uniform grey grid.
                                    <>
                                        <Skeleton className="h-[18px] w-full" />
                                        {c.day % 4 === 0 && (
                                            <Skeleton className="h-[18px] w-2/3" />
                                        )}
                                    </>
                                ) : (
                                    <>
                                        {dateEntries.slice(0, 3).map((e) => (
                                            <DayEntry key={e.id} entry={e} />
                                        ))}
                                        {dateEntries.length > 3 && (
                                            <span className="text-[10px] text-[var(--text-muted)]">
                                                +{dateEntries.length - 3} more
                                            </span>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

function DayEntry({ entry }: { entry: CalendarItem }) {
    if (entry.category === "holiday") {
        return (
            <div
                className="
                    text-[10px] px-1.5 py-0.5 rounded-full
                    bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-subtle)]
                    truncate
                "
                title={entry.label}
            >
                {entry.label}
            </div>
        );
    }
    const auth = entry.authority as Authority | null;
    const color = auth ? AUTHORITY_CONFIG[auth]?.color ?? "#2563eb" : "#2563eb";
    // Bright `color` tints the background + border; the AA-calibrated `text`
    // token drives the 10px label so it passes WCAG-AA on the near-white day
    // cell (the bright hue used as text fails contrast — 2.1:1 to 3.7:1).
    const textColor = auth
        ? AUTHORITY_CONFIG[auth]?.text ?? "var(--accent)"
        : "var(--accent)";

    // Notice deadlines render as a clickable Link so the calendar acts
    // as a navigation surface, not a static reference. Statutory rows
    // remain static (no detail page to navigate to).
    if (entry.notice_id) {
        return (
            <Link
                href={`/dashboard/compliance/notices/${entry.notice_id}`}
                className="block text-[10px] px-1.5 py-0.5 rounded-full truncate font-medium hover:brightness-95"
                style={{
                    backgroundColor: `color-mix(in srgb, ${color} 18%, transparent)`,
                    color: textColor,
                    border: `1px dashed color-mix(in srgb, ${color} 40%, transparent)`,
                }}
                title={entry.label}
            >
                ▸ {entry.label}
            </Link>
        );
    }

    return (
        <div
            className="text-[10px] px-1.5 py-0.5 rounded-full truncate font-medium"
            style={{
                backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
                color: textColor,
                border: `1px solid color-mix(in srgb, ${color} 25%, transparent)`,
            }}
            title={entry.label}
        >
            {entry.label}
        </div>
    );
}

function Legend() {
    return (
        <div className="ledger-panel mt-6 flex items-start gap-2 px-3 py-2">
            <FiInfo className="w-3.5 h-3.5 text-[var(--text-muted)] mt-0.5 shrink-0" />
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                Indian statutory deadlines (GSTR, TDS, Advance Tax, ITR, MCA AOC-4 / MGT-7) are
                color-coded by authority. Gazetted holidays are gray. Today is highlighted in the accent color.
                If a deadline falls on a Sunday or gazetted holiday, the system auto-shifts to
                the next working day.
            </p>
        </div>
    );
}
