"use client";

import { useState } from "react";
import Link from "next/link";
import { MotionConfig, motion } from "framer-motion";
import {
    FiActivity,
    FiArrowRight,
    FiCheck,
    FiCpu,
    FiFileText,
    FiGitBranch,
    FiInbox,
    FiLock,
    FiSearch,
    FiShield,
    FiTrendingUp,
    FiZap,
} from "react-icons/fi";
import EarlyAccessModal from "@/components/landing/EarlyAccessModal";

/**
 * Finance OS marketing surface — dark "midnight ledger" register.
 * Deliberately darker than the app: the product itself opens on warm paper,
 * so signing in feels like the lights coming on.
 */

const MODULES = [
    {
        icon: FiCpu,
        name: "AI Copilot",
        blurb: "Chat over every notice, document and deadline. Answers cite the exact records they used.",
    },
    {
        icon: FiShield,
        name: "Compliance OS",
        blurb: "GST, IT, MCA, RBI and SEBI notices on one lifecycle: received to resolved, with approvals.",
    },
    {
        icon: FiTrendingUp,
        name: "Risk Intelligence",
        blurb: "ML risk scoring with explainable factors, deadline pressure and exposure quantified in INR.",
    },
    {
        icon: FiSearch,
        name: "Semantic Search",
        blurb: "Hybrid keyword + vector retrieval across the org. Ask in plain language, find by meaning.",
    },
    {
        icon: FiZap,
        name: "Workflow Engine",
        blurb: "Trigger-condition-action rules that triage, tag, assign and escalate notices automatically.",
    },
    {
        icon: FiGitBranch,
        name: "Knowledge Graph",
        blurb: "Clients, notices, authorities, documents and owners as one navigable, living graph.",
    },
    {
        icon: FiFileText,
        name: "Document Intelligence",
        blurb: "OCR, classification and LLM field extraction turn scanned notices into structured data.",
    },
    {
        icon: FiInbox,
        name: "Email Engine",
        blurb: "Multi-provider ingestion pulls notices and vendor bills out of the inbox, into the system.",
    },
];

const AGENTS = [
    { key: "compliance", title: "Compliance Agent", line: "Lifecycle, SLAs, escalation chains" },
    { key: "tax", title: "Tax Agent", line: "143(1), 148, demands and appeals" },
    { key: "gst", title: "GST Agent", line: "DRC-01, ITC mismatches, s.73/74" },
    { key: "legal", title: "Legal Agent", line: "Sections, strategy, evidence" },
    { key: "audit", title: "Audit Agent", line: "Trail review, working papers" },
    { key: "knowledge", title: "Knowledge Agent", line: "Semantic recall with citations" },
    { key: "workflow", title: "Workflow Agent", line: "Triage plans, automation ideas" },
];

const SECURITY = [
    "Row-level multi-tenancy enforced in PostgreSQL",
    "RBAC: 7 roles, 18 granular permissions",
    "TOTP MFA with brute-force lockout",
    "Append-only audit log with DB triggers",
    "BYOK AI: your keys, or fully local models",
    "Fernet-encrypted PII and credentials",
];

const fadeUp = {
    initial: { opacity: 0, y: 18 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: "-60px" },
    transition: { duration: 0.55, ease: [0.16, 1, 0.3, 1] as const },
};

function HeroMock() {
    return (
        <div className="relative mx-auto max-w-4xl">
            <motion.div
                initial={{ opacity: 0, y: 28 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="landing-card p-4 sm:p-5"
            >
                {/* window chrome */}
                <div className="flex items-center gap-2 pb-3 border-b border-[var(--ink-border)]">
                    <span className="w-2.5 h-2.5 rounded-full bg-[oklch(0.6_0.18_25)]" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[oklch(0.8_0.13_90)]" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[oklch(0.75_0.14_150)]" />
                    <span className="ml-3 text-[11.5px] font-mono text-[var(--ink-text-faint)]">
                        financeos — command center
                    </span>
                    <span className="ml-auto hidden sm:flex items-center gap-1.5 text-[11px] text-[var(--ink-text-faint)]">
                        <span className="landing-kbd">⌘K</span> search or ask
                    </span>
                </div>

                <div className="grid sm:grid-cols-5 gap-3 pt-4 text-left">
                    {/* metrics column */}
                    <div className="sm:col-span-2 space-y-3">
                        {[
                            { label: "OPEN NOTICES", value: "47", sub: "12 high risk", tone: "var(--ink-accent)" },
                            { label: "DUE THIS WEEK", value: "06", sub: "2 overdue", tone: "oklch(0.72 0.16 30)" },
                            { label: "EXPOSURE", value: "₹2.4 Cr", sub: "disputed demand", tone: "var(--ink-gold)" },
                        ].map((m) => (
                            <div
                                key={m.label}
                                className="rounded-xl border border-[var(--ink-border)] bg-[var(--ink-1)] px-4 py-3"
                            >
                                <p className="text-[10px] tracking-[0.1em] font-semibold text-[var(--ink-text-faint)]">
                                    {m.label}
                                </p>
                                <p
                                    className="font-mono text-[26px] leading-tight mt-1"
                                    style={{ color: m.tone }}
                                >
                                    {m.value}
                                </p>
                                <p className="text-[11px] text-[var(--ink-text-dim)]">{m.sub}</p>
                            </div>
                        ))}
                    </div>

                    {/* copilot column */}
                    <div className="sm:col-span-3 rounded-xl border border-[var(--ink-border)] bg-[var(--ink-1)] p-4 flex flex-col">
                        <div className="flex items-center gap-2 text-[11.5px] text-[var(--ink-text-faint)]">
                            <FiCpu className="w-3.5 h-3.5 text-[var(--ink-accent)]" />
                            GST Agent
                        </div>
                        <div className="mt-3 self-end max-w-[85%] rounded-2xl rounded-br-md bg-[oklch(0.82_0.14_168/0.14)] border border-[oklch(0.82_0.14_168/0.3)] px-3 py-2 text-[12.5px] text-[var(--ink-text)]">
                            Which DRC-01 notices lapse this month?
                        </div>
                        <div className="mt-2.5 max-w-[92%] rounded-2xl rounded-bl-md bg-[var(--ink-2)] border border-[var(--ink-border)] px-3 py-2.5 text-[12.5px] leading-relaxed text-[var(--ink-text-dim)]">
                            Two reply windows close this month:
                            <span className="block mt-1.5 text-[var(--ink-text)]">
                                1. <span className="font-mono">DRC-01/2026/0441</span> — Meridian Textiles, ₹18.2L, due
                                <span className="text-[oklch(0.72_0.16_30)]"> Jun 18</span>
                            </span>
                            <span className="block text-[var(--ink-text)]">
                                2. <span className="font-mono">DRC-01/2026/0467</span> — Kova Foods, ₹6.4L, due
                                <span className="text-[var(--ink-gold)]"> Jun 27</span>
                            </span>
                        </div>
                        <div className="mt-2.5 flex gap-1.5">
                            {["DRC-01/2026/0441", "DRC-01/2026/0467"].map((c) => (
                                <span
                                    key={c}
                                    className="inline-flex items-center gap-1 h-5.5 px-2 py-0.5 rounded-md border border-[oklch(0.82_0.14_168/0.35)] text-[10px] font-mono text-[var(--ink-accent)]"
                                >
                                    <FiShield className="w-2.5 h-2.5" />
                                    {c}
                                </span>
                            ))}
                        </div>
                        <div className="mt-auto pt-3 flex items-center gap-2 text-[10.5px] text-[var(--ink-text-faint)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--ink-accent)]" />
                            2 tool calls · answers cite their sources
                        </div>
                    </div>
                </div>
            </motion.div>

            {/* under-glow */}
            <div
                className="absolute -inset-x-8 -bottom-10 h-32 -z-10"
                style={{
                    background:
                        "radial-gradient(60% 100% at 50% 0%, oklch(0.82 0.14 168 / 0.18), transparent 70%)",
                    filter: "blur(20px)",
                }}
                aria-hidden
            />
        </div>
    );
}

export function FinanceOSLanding() {
    const [modalOpen, setModalOpen] = useState(false);
    const openModal = () => setModalOpen(true);

    return (
        // reducedMotion="user": framer-motion animations honor the OS
        // prefers-reduced-motion setting (the global CSS rule only covers
        // CSS transitions, not JS-driven springs).
        <MotionConfig reducedMotion="user">
        <div className="landing-root min-h-screen relative overflow-x-clip">
            {/* Nav */}
            <header className="fixed top-0 inset-x-0 z-50 border-b border-[oklch(0.3_0.02_160/0.5)] bg-[oklch(0.145_0.012_160/0.8)] backdrop-blur-md">
                <div className="max-w-6xl mx-auto h-16 px-5 flex items-center gap-8">
                    <Link href="/" className="flex items-center gap-2.5" aria-label="Finance OS">
                        <span className="w-8 h-8 rounded-lg bg-[var(--ink-accent)] flex items-center justify-center">
                            <span className="font-mono text-[13px] font-bold text-[oklch(0.16_0.02_168)]">F/</span>
                        </span>
                        <span className="text-[15.5px] font-semibold tracking-tight">Finance OS</span>
                    </Link>
                    <nav className="hidden md:flex items-center gap-6 text-[13.5px] text-[var(--ink-text-dim)]">
                        <a href="#platform" className="hover:text-[var(--ink-text)] transition-colors">Platform</a>
                        <a href="#agents" className="hover:text-[var(--ink-text)] transition-colors">AI Agents</a>
                        <a href="#security" className="hover:text-[var(--ink-text)] transition-colors">Security</a>
                    </nav>
                    <div className="ml-auto flex items-center gap-2.5">
                        <Link href="/login" className="landing-btn-ghost !h-9 !px-4 !text-[13px]">
                            Sign in
                        </Link>
                        <button onClick={openModal} className="landing-btn-primary !h-9 !px-4 !text-[13px] cursor-pointer">
                            Request access
                        </button>
                    </div>
                </div>
            </header>

            {/* Hero */}
            <section className="relative pt-36 pb-24 px-5">
                <div className="landing-aurora" aria-hidden />
                <div className="absolute inset-0 landing-grid-lines" aria-hidden />
                <div className="relative max-w-6xl mx-auto text-center">
                    <motion.div {...fadeUp}>
                        <span className="landing-chip">
                            <FiZap className="w-3 h-3" />
                            Now with a multi-agent AI layer
                        </span>
                    </motion.div>
                    <motion.h1
                        {...fadeUp}
                        transition={{ ...fadeUp.transition, delay: 0.06 }}
                        className="landing-display mt-6 text-[40px] sm:text-[58px] lg:text-[68px] leading-[1.04] font-medium"
                    >
                        The operating system for
                        <br />
                        <span className="landing-grad-text">compliance &amp; finance teams</span>
                    </motion.h1>
                    <motion.p
                        {...fadeUp}
                        transition={{ ...fadeUp.transition, delay: 0.12 }}
                        className="mt-6 max-w-2xl mx-auto text-[16.5px] leading-relaxed text-[var(--ink-text-dim)]"
                    >
                        Finance OS turns regulatory chaos — GST, Income Tax, MCA, RBI, SEBI —
                        into one intelligent workspace: AI agents that read every notice, a
                        workflow engine that acts on them, and an audit trail that holds up.
                    </motion.p>
                    <motion.div
                        {...fadeUp}
                        transition={{ ...fadeUp.transition, delay: 0.18 }}
                        className="mt-9 flex flex-wrap items-center justify-center gap-3"
                    >
                        <button onClick={openModal} className="landing-btn-primary cursor-pointer">
                            Request early access
                            <FiArrowRight className="w-4 h-4" />
                        </button>
                        <Link href="/login" className="landing-btn-ghost">
                            Open your workspace
                        </Link>
                    </motion.div>
                    <motion.div
                        {...fadeUp}
                        transition={{ ...fadeUp.transition, delay: 0.24 }}
                        className="mt-16"
                    >
                        <HeroMock />
                    </motion.div>
                </div>
            </section>

            {/* Metrics band */}
            <section className="border-y border-[var(--ink-border)] bg-[var(--ink-1)]/60">
                <div className="max-w-6xl mx-auto px-5 py-10 grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
                    {[
                        { value: "5", label: "regulatory authorities, one lifecycle" },
                        { value: "7+1", label: "specialist AI agents on your data" },
                        { value: "< 60s", label: "from scanned notice to structured record" },
                        { value: "100%", label: "of answers cite their sources" },
                    ].map((s) => (
                        <motion.div key={s.label} {...fadeUp}>
                            <p className="font-mono text-[30px] text-[var(--ink-accent)]">{s.value}</p>
                            <p className="mt-1 text-[12.5px] text-[var(--ink-text-faint)] leading-snug">{s.label}</p>
                        </motion.div>
                    ))}
                </div>
            </section>

            {/* Modules */}
            <section id="platform" className="max-w-6xl mx-auto px-5 py-24">
                <motion.div {...fadeUp} className="max-w-2xl">
                    <p className="microtype !text-[var(--ink-accent)]">The platform</p>
                    <h2 className="landing-display mt-3 text-[32px] sm:text-[40px] leading-tight">
                        Eight modules. One system of record.
                    </h2>
                    <p className="mt-4 text-[15px] leading-relaxed text-[var(--ink-text-dim)]">
                        Everything routes into the same tenancy, the same permissions, the
                        same audit log — so intelligence compounds instead of fragmenting.
                    </p>
                </motion.div>
                <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {MODULES.map((m, i) => (
                        <motion.div
                            key={m.name}
                            {...fadeUp}
                            transition={{ ...fadeUp.transition, delay: (i % 4) * 0.06 }}
                            className="landing-card p-5"
                        >
                            <span className="w-9 h-9 rounded-lg bg-[oklch(0.82_0.14_168/0.1)] border border-[oklch(0.82_0.14_168/0.25)] flex items-center justify-center">
                                <m.icon className="w-4 h-4 text-[var(--ink-accent)]" />
                            </span>
                            <h3 className="mt-4 text-[15px] font-semibold">{m.name}</h3>
                            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--ink-text-dim)]">
                                {m.blurb}
                            </p>
                        </motion.div>
                    ))}
                </div>
            </section>

            {/* Agents */}
            <section id="agents" className="relative py-24 border-y border-[var(--ink-border)] bg-[var(--ink-1)]/40">
                <div className="max-w-6xl mx-auto px-5">
                    <motion.div {...fadeUp} className="max-w-2xl">
                        <p className="microtype !text-[var(--ink-accent)]">Multi-agent AI</p>
                        <h2 className="landing-display mt-3 text-[32px] sm:text-[40px] leading-tight">
                            A specialist for every desk
                        </h2>
                        <p className="mt-4 text-[15px] leading-relaxed text-[var(--ink-text-dim)]">
                            Seven domain agents share one scope-locked engine over your org's
                            data. Every claim is grounded in tool calls you can inspect; every
                            citation deep-links into the record it came from.
                        </p>
                    </motion.div>
                    <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {AGENTS.map((a, i) => (
                            <motion.div
                                key={a.key}
                                {...fadeUp}
                                transition={{ ...fadeUp.transition, delay: (i % 3) * 0.05 }}
                                className="flex items-center gap-3 rounded-xl border border-[var(--ink-border)] bg-[var(--ink-1)] px-4 py-3.5 hover:border-[oklch(0.82_0.14_168/0.4)] transition-colors"
                            >
                                <span className="w-8 h-8 rounded-md bg-[oklch(0.82_0.14_168/0.1)] flex items-center justify-center shrink-0">
                                    <FiCpu className="w-3.5 h-3.5 text-[var(--ink-accent)]" />
                                </span>
                                <span className="min-w-0">
                                    <span className="block text-[13.5px] font-semibold truncate">{a.title}</span>
                                    <span className="block text-[11.5px] text-[var(--ink-text-faint)] truncate">
                                        {a.line}
                                    </span>
                                </span>
                            </motion.div>
                        ))}
                        <motion.div
                            {...fadeUp}
                            transition={{ ...fadeUp.transition, delay: 0.15 }}
                            className="flex items-center gap-3 rounded-xl border border-dashed border-[oklch(0.82_0.14_168/0.4)] px-4 py-3.5 text-[var(--ink-accent)]"
                        >
                            <FiZap className="w-4 h-4 shrink-0" />
                            <span className="text-[13px] font-medium">
                                Plus the general Copilot — ⌘K from anywhere
                            </span>
                        </motion.div>
                    </div>
                </div>
            </section>

            {/* How it works */}
            <section className="max-w-6xl mx-auto px-5 py-24">
                <div className="grid lg:grid-cols-3 gap-10">
                    {[
                        {
                            n: "01",
                            title: "Ingest everything",
                            body: "Email engines and uploads pull notices and bills in; OCR and LLM extraction turn scans into structured fields, embedded for semantic recall.",
                        },
                        {
                            n: "02",
                            title: "Understand instantly",
                            body: "Classification, risk scoring and the knowledge graph connect each notice to its client, sections, exposure and history.",
                        },
                        {
                            n: "03",
                            title: "Act with guardrails",
                            body: "Workflow rules triage and escalate; drafts move through reviewer, legal and CFO approvals; the audit log records it all, immutably.",
                        },
                    ].map((step, i) => (
                        <motion.div
                            key={step.n}
                            {...fadeUp}
                            transition={{ ...fadeUp.transition, delay: i * 0.08 }}
                        >
                            <p className="font-mono text-[13px] text-[var(--ink-accent)]">{step.n}</p>
                            <h3 className="landing-display mt-2 text-[22px]">{step.title}</h3>
                            <p className="mt-2.5 text-[13.5px] leading-relaxed text-[var(--ink-text-dim)]">
                                {step.body}
                            </p>
                        </motion.div>
                    ))}
                </div>
            </section>

            {/* Security */}
            <section id="security" className="border-y border-[var(--ink-border)] bg-[var(--ink-1)]/40 py-24">
                <div className="max-w-6xl mx-auto px-5 grid lg:grid-cols-2 gap-12 items-center">
                    <motion.div {...fadeUp}>
                        <p className="microtype !text-[var(--ink-accent)]">Enterprise-grade</p>
                        <h2 className="landing-display mt-3 text-[32px] sm:text-[40px] leading-tight">
                            Built like the audit depends on it
                        </h2>
                        <p className="mt-4 text-[15px] leading-relaxed text-[var(--ink-text-dim)] max-w-lg">
                            Multi-tenant isolation is enforced in the database, not just the
                            API. The audit trail is append-only at the trigger level. Your AI
                            keys stay yours — or keep inference fully local.
                        </p>
                        <div className="mt-6 flex items-center gap-3">
                            <FiLock className="w-4 h-4 text-[var(--ink-accent)]" />
                            <span className="text-[13px] text-[var(--ink-text-dim)]">
                                SOC 2 and GDPR readiness mapped in docs/ENTERPRISE.md
                            </span>
                        </div>
                    </motion.div>
                    <motion.ul {...fadeUp} className="space-y-3">
                        {SECURITY.map((item) => (
                            <li
                                key={item}
                                className="flex items-center gap-3 rounded-xl border border-[var(--ink-border)] bg-[var(--ink-1)] px-4 py-3 text-[13.5px] text-[var(--ink-text-dim)]"
                            >
                                <span className="w-5 h-5 rounded-full bg-[oklch(0.82_0.14_168/0.12)] flex items-center justify-center shrink-0">
                                    <FiCheck className="w-3 h-3 text-[var(--ink-accent)]" />
                                </span>
                                {item}
                            </li>
                        ))}
                    </motion.ul>
                </div>
            </section>

            {/* CTA */}
            <section className="relative max-w-6xl mx-auto px-5 py-28 text-center overflow-hidden">
                <div
                    className="absolute inset-x-0 bottom-0 h-72 -z-10"
                    style={{
                        background:
                            "radial-gradient(50% 90% at 50% 100%, oklch(0.82 0.14 168 / 0.14), transparent 70%)",
                    }}
                    aria-hidden
                />
                <motion.h2 {...fadeUp} className="landing-display text-[34px] sm:text-[46px] leading-tight">
                    Run compliance like an
                    <span className="landing-grad-text"> operating system</span>
                </motion.h2>
                <motion.p
                    {...fadeUp}
                    transition={{ ...fadeUp.transition, delay: 0.08 }}
                    className="mt-4 text-[15px] text-[var(--ink-text-dim)] max-w-xl mx-auto"
                >
                    Early access is open for CA firms and in-house finance teams in India.
                </motion.p>
                <motion.div
                    {...fadeUp}
                    transition={{ ...fadeUp.transition, delay: 0.14 }}
                    className="mt-8 flex flex-wrap items-center justify-center gap-3"
                >
                    <button onClick={openModal} className="landing-btn-primary cursor-pointer">
                        Request early access
                        <FiArrowRight className="w-4 h-4" />
                    </button>
                </motion.div>
            </section>

            {/* Footer */}
            <footer className="border-t border-[var(--ink-border)]">
                <div className="max-w-6xl mx-auto px-5 py-10 flex flex-col sm:flex-row items-center gap-4">
                    <div className="flex items-center gap-2.5">
                        <span className="w-6 h-6 rounded-md bg-[var(--ink-accent)] flex items-center justify-center">
                            <span className="font-mono text-[10px] font-bold text-[oklch(0.16_0.02_168)]">F/</span>
                        </span>
                        <span className="text-[13.5px] font-semibold">Finance OS</span>
                    </div>
                    <p className="text-[12px] text-[var(--ink-text-faint)] sm:ml-auto flex items-center gap-2">
                        <FiActivity className="w-3 h-3" />
                        Built for Indian compliance teams · AI with an audit trail
                    </p>
                </div>
            </footer>

            <EarlyAccessModal open={modalOpen} onClose={() => setModalOpen(false)} />
        </div>
        </MotionConfig>
    );
}
