"use client";

import React from "react";

/**
 * Workbench v6 page header — the in-app signature.
 *
 * Mono kicker with an accent slash, serif display title, optional
 * subtitle and a right-aligned actions slot. Optionally a stat strip
 * (mono figures over microtype captions) separated by hairlines.
 *
 * Every dashboard page renders one of these so the product reads as a
 * single instrument, not a collection of templates.
 */
export type PageStat = {
    label: string;
    value: React.ReactNode;
    tone?: "default" | "accent" | "danger" | "warning" | "success";
};

const TONE_CLASS: Record<NonNullable<PageStat["tone"]>, string> = {
    default: "text-[var(--text-primary)]",
    accent: "text-[var(--accent)]",
    danger: "text-[var(--danger)]",
    warning: "text-[var(--warning)]",
    success: "text-[var(--success)]",
};

export function PageHeader({
    kicker,
    title,
    titleSuffix,
    subtitle,
    actions,
    stats,
    className = "",
}: {
    kicker: string;
    title: React.ReactNode;
    /** Rendered after the title in muted serif italic — counts, scope names. */
    titleSuffix?: React.ReactNode;
    subtitle?: React.ReactNode;
    actions?: React.ReactNode;
    stats?: PageStat[];
    className?: string;
}) {
    return (
        <header className={`mb-8 ${className}`}>
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
                <div className="min-w-0">
                    <p className="kicker flex items-center gap-1.5">
                        <span className="text-[var(--accent)]">//</span>
                        {kicker}
                    </p>
                    <h1 className="font-display mt-2 text-[28px] md:text-[32px] leading-[1.05] tracking-tight text-[var(--text-primary)]">
                        {title}
                        {titleSuffix && (
                            <span className="italic text-[var(--text-subtle)] font-normal">
                                {" "}
                                {titleSuffix}
                            </span>
                        )}
                    </h1>
                    {subtitle && (
                        <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--text-muted)] max-w-2xl">
                            {subtitle}
                        </p>
                    )}
                </div>
                {actions && (
                    <div className="flex items-center gap-2 shrink-0">{actions}</div>
                )}
            </div>

            {stats && stats.length > 0 && (
                <dl className="mt-6 flex flex-wrap gap-x-0 gap-y-4 border-y border-[var(--border-subtle)]">
                    {stats.map((s, i) => (
                        <div
                            key={s.label}
                            className={`py-3 pr-6 ${
                                i > 0
                                    ? "pl-6 border-l border-[var(--border-subtle)]"
                                    : ""
                            }`}
                        >
                            <dd
                                className={`stat-figure ${TONE_CLASS[s.tone ?? "default"]}`}
                            >
                                {s.value}
                            </dd>
                            <dt className="kicker mt-1.5">{s.label}</dt>
                        </div>
                    ))}
                </dl>
            )}
        </header>
    );
}

export default PageHeader;
