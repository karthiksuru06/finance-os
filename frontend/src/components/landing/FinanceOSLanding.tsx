"use client";

import { useState } from "react";
import Link from "next/link";
import { MotionConfig, motion } from "framer-motion";
import {
    FiArrowRight,
    FiArrowUpRight,
    FiCheck,
    FiCpu,
    FiLock,
} from "react-icons/fi";
import EarlyAccessModal from "@/components/landing/EarlyAccessModal";

/**
 * Finance OS landing — "Obsidian Ledger" register.
 *
 * Editorial-terminal hybrid: serif display with italic emerald accents,
 * mono regulatory ticker, numbered index instead of card grids, grain +
 * layered glows for atmosphere. Asymmetric hero: copy left, live command
 * terminal right. The product opens in the same obsidian register, so
 * landing → login is one continuous material.
 */

const TICKER_ITEMS = [
    "GST DRC-01", "ASMT-10", "IT 143(2)", "IT 148", "MCA AOC-4", "ADT-1",
    "SEBI SCN", "RBI FEMA", "GSTR-2A↔3B", "S.73 / S.74", "CIT(A)", "ITAT",
    "DRC-01A", "270A PENALTY", "MGT-7", "TDS 26AS",
];

const MODULES = [
    { n: "01", name: "AI Copilot", blurb: "Ask anything across the org's notices, documents and deadlines. Eight specialist agents; every answer cites the records it used." },
    { n: "02", name: "Compliance OS", blurb: "GST, IT, MCA, RBI, SEBI notices on one lifecycle — received to resolved — with a drafter → reviewer → legal → CFO approval chain." },
    { n: "03", name: "Risk Intelligence", blurb: "ML risk scoring with explainable factors. Exposure quantified in INR, deadline pressure recomputed nightly." },
    { n: "04", name: "Semantic Search", blurb: "Hybrid keyword + vector retrieval. Find a Section 74 show-cause by describing it, not by remembering its number." },
    { n: "05", name: "Workflow Engine", blurb: "Trigger → conditions → actions. Automation runs through the same state machine and audit log a human would." },
    { n: "06", name: "Knowledge Graph", blurb: "Clients, notices, authorities, documents and owners as one navigable graph — risk rings included." },
    { n: "07", name: "Document Intelligence", blurb: "OCR + LLM extraction turns a scanned notice into structured fields, embedded for recall, in under a minute." },
    { n: "08", name: "Email Engine", blurb: "Gmail, Microsoft Graph and IMAP ingestion pulls notices and vendor bills out of the inbox, into the system of record." },
];

const AGENTS: Array<[string, string]> = [
    ["compliance", "lifecycle · SLAs · escalation chains"],
    ["tax", "143(1) · 148 · demands · appeals"],
    ["gst", "DRC-01 · ITC mismatch · s.73/74"],
    ["legal", "sections · strategy · evidence"],
    ["audit", "trail review · working papers"],
    ["knowledge", "semantic recall · citations"],
    ["workflow", "triage plans · automation"],
];

const SECURITY = [
    "Row-level multi-tenancy enforced in PostgreSQL",
    "RBAC: 7 roles, 18 granular permissions",
    "TOTP MFA with brute-force lockout",
    "Append-only audit log with DB triggers",
    "BYOK AI keys — or fully local models",
    "Fernet-encrypted PII and credentials",
];

const fadeUp = {
    initial: { opacity: 0, y: 16 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: "-50px" },
    transition: { duration: 0.5, ease: [0.16, 1, 0.3, 1] as const },
};

function Wordmark({ size = "md" }: { size?: "md" | "sm" }) {
    return (
        <span className={`font-mono tracking-tight ${size === "md" ? "text-[15px]" : "text-[12.5px]"}`}>
            <span className="text-[var(--ink-text)] font-semibold">FINANCE</span>
            <span className="text-[var(--ink-accent)] font-semibold">/OS</span>
        </span>
    );
}

function HeroTerminal() {
    return (
        <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="landing-card p-4 relative"
        >
            <div className="flex items-center gap-2 pb-3 border-b border-[var(--ink-border)]">
                <span className="w-2.5 h-2.5 rounded-full bg-[oklch(0.6_0.18_25)]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[oklch(0.8_0.13_90)]" />
                <span className="w-2.5 h-2.5 rounded-full bg-[oklch(0.75_0.14_150)]" />
                <span className="ml-2 text-[11px] font-mono text-[var(--ink-text-faint)]">
                    financeos — command center
                </span>
                <span className="ml-auto landing-kbd">⌘K</span>
            </div>

            <div className="grid grid-cols-5 gap-3 pt-4">
                <div className="col-span-2 space-y-3">
                    {[
                        { label: "OPEN NOTICES", value: "19", sub: "3 critical", tone: "var(--ink-accent)" },
                        { label: "DUE ≤ 7 DAYS", value: "06", sub: "radar armed", tone: "oklch(0.83 0.115 85)" },
                        { label: "EXPOSURE", value: "₹2.4 Cr", sub: "open demand", tone: "var(--ink-gold)" },
                    ].map((m) => (
                        <div key={m.label} className="rounded-lg border border-[var(--ink-border)] bg-[var(--ink-1)] px-3.5 py-2.5">
                            <p className="text-[9.5px] tracking-[0.12em] font-semibold text-[var(--ink-text-faint)]">{m.label}</p>
                            <p className="font-mono text-[22px] leading-tight mt-0.5 tabular-nums" style={{ color: m.tone }}>{m.value}</p>
                            <p className="text-[10.5px] text-[var(--ink-text-dim)]">{m.sub}</p>
                        </div>
                    ))}
                </div>

                <div className="col-span-3 rounded-lg border border-[var(--ink-border)] bg-[var(--ink-1)] p-3.5 flex flex-col text-left">
                    <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-[var(--ink-text-faint)]">
                        <FiCpu className="w-3 h-3 text-[var(--ink-accent)]" />
                        gst-agent
                        <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[var(--ink-accent)] animate-pulse" />
                    </div>
                    <div className="mt-2.5 self-end max-w-[88%] rounded-xl rounded-br-sm bg-[oklch(0.82_0.14_168/0.13)] border border-[oklch(0.82_0.14_168/0.3)] px-2.5 py-1.5 text-[11.5px] text-[var(--ink-text)]">
                        Which DRC-01 reply windows lapse this month?
                    </div>
                    <div className="mt-2 max-w-[94%] rounded-xl rounded-bl-sm bg-[var(--ink-2)] border border-[var(--ink-border)] px-2.5 py-2 text-[11.5px] leading-relaxed text-[var(--ink-text-dim)]">
                        Two close this month:
                        <span className="block mt-1 text-[var(--ink-text)] font-mono text-[10.5px]">
                            DRC-01/2026/0441 · ₹18.2L · <span className="text-[oklch(0.72_0.17_28)]">Jun 18</span>
                        </span>
                        <span className="block text-[var(--ink-text)] font-mono text-[10.5px]">
                            DRC-01/2026/0467 · ₹6.4L · <span className="text-[var(--ink-gold)]">Jun 27</span>
                        </span>
                    </div>
                    <div className="mt-2 flex gap-1.5 flex-wrap">
                        {["notice #441", "notice #467"].map((c) => (
                            <span key={c} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[oklch(0.82_0.14_168/0.35)] text-[9.5px] font-mono text-[var(--ink-accent)]">
                                {c}
                            </span>
                        ))}
                    </div>
                    <p className="mt-auto pt-2.5 text-[9.5px] font-mono text-[var(--ink-text-faint)]">
                        2 tool calls · citations verified against tool results
                    </p>
                </div>
            </div>

            <div
                className="absolute -inset-x-6 -bottom-8 h-24 -z-10"
                style={{ background: "radial-gradient(60% 100% at 50% 0%, oklch(0.82 0.14 168 / 0.16), transparent 70%)", filter: "blur(18px)" }}
                aria-hidden
            />
        </motion.div>
    );
}

export function FinanceOSLanding() {
    const [modalOpen, setModalOpen] = useState(false);
    const openModal = () => setModalOpen(true);

    return (
        <MotionConfig reducedMotion="user">
        <div className="landing-root min-h-screen relative overflow-x-clip">
            <div className="landing-noise" aria-hidden />

            {/* ── Nav ─────────────────────────────────────────────── */}
            <header className="fixed top-0 inset-x-0 z-50 border-b border-[oklch(0.3_0.02_160/0.5)] bg-[oklch(0.145_0.012_160/0.82)] backdrop-blur-md">
                <div className="max-w-6xl mx-auto h-15 px-5 flex items-center gap-8" style={{ height: "60px" }}>
                    <Link href="/" aria-label="Finance OS home" className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-md bg-[var(--ink-accent)] flex items-center justify-center">
                            <span className="font-mono text-[12px] font-bold text-[oklch(0.16_0.02_168)]">F/</span>
                        </span>
                        <Wordmark />
                    </Link>
                    <nav className="hidden md:flex items-center gap-6 text-[13px] text-[var(--ink-text-dim)]">
                        <a href="#platform" className="hover:text-[var(--ink-text)] transition-colors">Platform</a>
                        <a href="#agents" className="hover:text-[var(--ink-text)] transition-colors">Agents</a>
                        <a href="#security" className="hover:text-[var(--ink-text)] transition-colors">Security</a>
                    </nav>
                    <div className="ml-auto flex items-center gap-2.5">
                        <Link href="/login" className="landing-btn-ghost !h-9 !px-4 !text-[13px]">Sign in</Link>
                        <button onClick={openModal} className="landing-btn-primary !h-9 !px-4 !text-[13px] cursor-pointer">
                            Request access
                        </button>
                    </div>
                </div>
            </header>

            {/* ── Hero — asymmetric: copy left, terminal right ────── */}
            <section className="relative pt-32 pb-16 px-5">
                <div className="landing-aurora" aria-hidden />
                <div className="absolute inset-0 landing-grid-lines" aria-hidden />
                <div className="relative max-w-6xl mx-auto grid lg:grid-cols-12 gap-12 items-center">
                    <div className="lg:col-span-6 text-left">
                        <motion.p {...fadeUp} className="font-mono text-[11.5px] tracking-[0.14em] text-[var(--ink-accent)]">
                            THE COMPLIANCE TERMINAL FOR INDIA
                        </motion.p>
                        <motion.h1
                            {...fadeUp}
                            transition={{ ...fadeUp.transition, delay: 0.06 }}
                            className="landing-display mt-5 text-[42px] sm:text-[56px] leading-[1.04] font-medium text-[var(--ink-text)]"
                        >
                            Every notice.
                            <br />
                            Every deadline.
                            <br />
                            <em className="not-italic landing-grad-text italic">One operating system.</em>
                        </motion.h1>
                        <motion.p
                            {...fadeUp}
                            transition={{ ...fadeUp.transition, delay: 0.12 }}
                            className="mt-6 max-w-lg text-[16px] leading-relaxed text-[var(--ink-text-dim)]"
                        >
                            Finance OS reads the regulatory mail — GST, Income Tax, MCA, RBI,
                            SEBI — scores the risk in rupees, drafts the response, and keeps
                            an audit trail that survives scrutiny. AI agents do the reading;
                            your team does the deciding.
                        </motion.p>
                        <motion.div
                            {...fadeUp}
                            transition={{ ...fadeUp.transition, delay: 0.18 }}
                            className="mt-8 flex flex-wrap items-center gap-3"
                        >
                            <button onClick={openModal} className="landing-btn-primary cursor-pointer">
                                Request early access
                                <FiArrowRight className="w-4 h-4" />
                            </button>
                            <Link href="/login" className="landing-btn-ghost">
                                Open your workspace
                            </Link>
                        </motion.div>
                        <motion.p
                            {...fadeUp}
                            transition={{ ...fadeUp.transition, delay: 0.24 }}
                            className="mt-6 font-mono text-[11px] text-[var(--ink-text-faint)]"
                        >
                            self-host or cloud · local LLMs supported · audit-first
                        </motion.p>
                    </div>
                    <div className="lg:col-span-6">
                        <HeroTerminal />
                    </div>
                </div>
            </section>

            {/* ── Regulatory ticker ───────────────────────────────── */}
            <div className="border-y border-[var(--ink-border)] bg-[var(--ink-1)]/70 overflow-hidden py-2.5" aria-hidden>
                <div className="landing-ticker-track">
                    {[0, 1].map((dup) => (
                        <div key={dup} className="flex shrink-0">
                            {TICKER_ITEMS.map((t) => (
                                <span key={`${dup}-${t}`} className="px-6 font-mono text-[11px] tracking-[0.1em] text-[var(--ink-text-faint)] whitespace-nowrap">
                                    {t} <span className="text-[var(--ink-accent)] pl-5">·</span>
                                </span>
                            ))}
                        </div>
                    ))}
                </div>
            </div>

            {/* ── Metrics ─────────────────────────────────────────── */}
            <section className="max-w-6xl mx-auto px-5 py-14 grid grid-cols-2 md:grid-cols-4 gap-px bg-[var(--ink-border)] rounded-xl overflow-hidden border border-[var(--ink-border)]">
                {[
                    { value: "5", label: "authorities, one lifecycle" },
                    { value: "7+1", label: "specialist AI agents" },
                    { value: "<60s", label: "scan → structured record" },
                    { value: "100%", label: "of answers cite sources" },
                ].map((s) => (
                    <motion.div key={s.label} {...fadeUp} className="bg-[var(--ink-0)] px-6 py-7">
                        <p className="font-mono text-[30px] text-[var(--ink-accent)] tabular-nums">{s.value}</p>
                        <p className="mt-1 text-[12px] text-[var(--ink-text-faint)] leading-snug">{s.label}</p>
                    </motion.div>
                ))}
            </section>

            {/* ── Platform — editorial numbered index ─────────────── */}
            <section id="platform" className="max-w-6xl mx-auto px-5 pt-14 pb-24">
                <motion.div {...fadeUp} className="grid lg:grid-cols-12 gap-6 items-end mb-10">
                    <div className="lg:col-span-7">
                        <p className="font-mono text-[11.5px] tracking-[0.14em] text-[var(--ink-accent)]">THE PLATFORM</p>
                        <h2 className="landing-display mt-3 text-[34px] sm:text-[42px] leading-tight">
                            Eight modules, <em className="italic text-[var(--ink-accent)]">one</em> system of record
                        </h2>
                    </div>
                    <p className="lg:col-span-5 text-[14px] leading-relaxed text-[var(--ink-text-dim)]">
                        Everything routes through the same tenancy, permissions and audit
                        log — so intelligence compounds instead of fragmenting across tools.
                    </p>
                </motion.div>
                <div className="border-b border-[var(--ink-border)]">
                    {MODULES.map((m, i) => (
                        <motion.div
                            key={m.n}
                            {...fadeUp}
                            transition={{ ...fadeUp.transition, delay: (i % 4) * 0.04 }}
                            className="landing-index-row group"
                        >
                            <span className="font-mono text-[13px] text-[var(--ink-text-faint)] pt-1">{m.n}</span>
                            <div className="grid sm:grid-cols-12 gap-2 sm:gap-6">
                                <h3 className="sm:col-span-4 text-[17px] font-semibold text-[var(--ink-text)] group-hover:text-[var(--ink-accent)] transition-colors flex items-center gap-2">
                                    {m.name}
                                    <FiArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                                </h3>
                                <p className="sm:col-span-8 text-[13.5px] leading-relaxed text-[var(--ink-text-dim)]">{m.blurb}</p>
                            </div>
                        </motion.div>
                    ))}
                </div>
            </section>

            {/* ── Agents — terminal roster ────────────────────────── */}
            <section id="agents" className="border-y border-[var(--ink-border)] bg-[var(--ink-1)]/50 py-20">
                <div className="max-w-6xl mx-auto px-5 grid lg:grid-cols-12 gap-12">
                    <motion.div {...fadeUp} className="lg:col-span-5">
                        <p className="font-mono text-[11.5px] tracking-[0.14em] text-[var(--ink-accent)]">MULTI-AGENT AI</p>
                        <h2 className="landing-display mt-3 text-[34px] sm:text-[42px] leading-tight">
                            A specialist for <em className="italic">every desk</em>
                        </h2>
                        <p className="mt-4 text-[14px] leading-relaxed text-[var(--ink-text-dim)]">
                            Seven domain agents share one scope-locked engine over your data.
                            Every claim is grounded in tool calls you can inspect; every
                            citation deep-links to the record it came from. Runs on your
                            BYOK key — or a fully local model.
                        </p>
                    </motion.div>
                    <motion.div {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.1 }} className="lg:col-span-7">
                        <div className="landing-card overflow-hidden !rounded-xl">
                            <div className="px-4 py-2.5 border-b border-[var(--ink-border)] flex items-center gap-2">
                                <span className="font-mono text-[10.5px] text-[var(--ink-text-faint)]">$ financeos agents --list</span>
                            </div>
                            <div className="divide-y divide-[oklch(0.3_0.02_160/0.5)]">
                                {AGENTS.map(([key, line]) => (
                                    <div key={key} className="flex items-center gap-4 px-4 py-3 hover:bg-[oklch(0.82_0.14_168/0.05)] transition-colors">
                                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--ink-accent)] shrink-0" />
                                        <span className="font-mono text-[12.5px] text-[var(--ink-text)] w-28 shrink-0">{key}-agent</span>
                                        <span className="font-mono text-[11px] text-[var(--ink-text-faint)] truncate">{line}</span>
                                        <span className="ml-auto font-mono text-[10px] text-[var(--ink-accent)] shrink-0">ready</span>
                                    </div>
                                ))}
                                <div className="flex items-center gap-4 px-4 py-3">
                                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--ink-gold)] shrink-0" />
                                    <span className="font-mono text-[12.5px] text-[var(--ink-text)] w-28 shrink-0">copilot</span>
                                    <span className="font-mono text-[11px] text-[var(--ink-text-faint)]">general · all tools · ⌘K anywhere</span>
                                </div>
                            </div>
                        </div>
                    </motion.div>
                </div>
            </section>

            {/* ── How it works ────────────────────────────────────── */}
            <section className="max-w-6xl mx-auto px-5 py-24 grid lg:grid-cols-3 gap-10">
                {[
                    { n: "I", title: "Ingest everything", body: "Email engines and uploads pull notices and bills in. OCR + LLM extraction turn scans into structured fields, embedded for semantic recall." },
                    { n: "II", title: "Understand instantly", body: "Classification, risk scoring and the knowledge graph connect each notice to its client, sections, exposure and history." },
                    { n: "III", title: "Act with guardrails", body: "Workflow rules triage and escalate. Drafts move through reviewer, legal and CFO approval. The audit log records it all, immutably." },
                ].map((step, i) => (
                    <motion.div key={step.n} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.07 }}>
                        <p className="landing-display italic text-[26px] text-[var(--ink-accent)]">{step.n}.</p>
                        <h3 className="mt-2 text-[18px] font-semibold">{step.title}</h3>
                        <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--ink-text-dim)]">{step.body}</p>
                    </motion.div>
                ))}
            </section>

            {/* ── Terminal / CLI ──────────────────────────────────── */}
            <section className="border-t border-[var(--ink-border)] py-20">
                <div className="max-w-6xl mx-auto px-5 grid lg:grid-cols-2 gap-12 items-center">
                    <motion.div {...fadeUp}>
                        <p className="font-mono text-[11.5px] tracking-[0.14em] text-[var(--ink-accent)]">NO BROWSER REQUIRED</p>
                        <h2 className="landing-display mt-3 text-[34px] sm:text-[42px] leading-tight">
                            Lives in your <em className="italic">terminal</em>, too
                        </h2>
                        <p className="mt-4 text-[14px] leading-relaxed text-[var(--ink-text-dim)] max-w-lg">
                            A zero-dependency CLI ships in the box. Check exposure, triage
                            deadlines, search notices and ask the copilot without leaving the
                            shell — the same data, one keystroke away.
                        </p>
                        <p className="mt-5 font-mono text-[12px] text-[var(--ink-text-dim)]">
                            <span className="text-[var(--ink-accent)]">$</span> pip&nbsp;install&nbsp;nothing&nbsp;&nbsp;<span className="text-[var(--ink-text-faint)]"># stdlib only</span>
                        </p>
                    </motion.div>
                    <motion.div {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.08 }}
                        className="rounded-xl border border-[var(--ink-border)] bg-[var(--ink-1)] overflow-hidden shadow-2xl">
                        <div className="flex items-center gap-1.5 px-4 py-2.5 border-b border-[var(--ink-border)]">
                            <span className="w-2.5 h-2.5 rounded-full bg-[var(--ink-border)]" />
                            <span className="w-2.5 h-2.5 rounded-full bg-[var(--ink-border)]" />
                            <span className="w-2.5 h-2.5 rounded-full bg-[var(--ink-border)]" />
                            <span className="ml-2 font-mono text-[10.5px] text-[var(--ink-text-faint)]">financeos — bash</span>
                        </div>
                        <div className="p-4 font-mono text-[12px] leading-[1.7] space-y-1">
                            <p><span className="text-[var(--ink-accent)]">$</span> financeos status</p>
                            <p className="text-[var(--ink-text-faint)]">// COMMAND CENTER · client #1</p>
                            <p className="text-[var(--ink-text-dim)]">open notices&nbsp;&nbsp;<span className="text-[var(--ink-text)]">19</span></p>
                            <p className="text-[var(--ink-text-dim)]">exposure&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span className="text-[var(--ink-accent)]">₹2.68 Cr</span></p>
                            <p className="text-[var(--ink-text-dim)]">due ≤ 7d&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span className="text-[var(--ink-text)]">7</span></p>
                            <p className="pt-1"><span className="text-[var(--ink-accent)]">$</span> financeos ask <span className="text-[var(--ink-text-faint)]">&quot;what&apos;s due this week?&quot;</span></p>
                        </div>
                    </motion.div>
                </div>
            </section>

            {/* ── Security ────────────────────────────────────────── */}
            <section id="security" className="border-y border-[var(--ink-border)] bg-[var(--ink-1)]/50 py-20">
                <div className="max-w-6xl mx-auto px-5 grid lg:grid-cols-2 gap-12 items-center">
                    <motion.div {...fadeUp}>
                        <p className="font-mono text-[11.5px] tracking-[0.14em] text-[var(--ink-accent)]">ENTERPRISE-GRADE</p>
                        <h2 className="landing-display mt-3 text-[34px] sm:text-[42px] leading-tight">
                            Built like the <em className="italic">audit</em> depends on it
                        </h2>
                        <p className="mt-4 text-[14px] leading-relaxed text-[var(--ink-text-dim)] max-w-lg">
                            Tenant isolation is enforced in the database, not just the API.
                            The audit trail is append-only at the trigger level. Your AI keys
                            stay yours — or keep inference entirely on your hardware.
                        </p>
                        <div className="mt-6 flex items-center gap-2.5 text-[12.5px] text-[var(--ink-text-dim)]">
                            <FiLock className="w-4 h-4 text-[var(--ink-accent)]" />
                            SOC 2 / GDPR control mapping ships in docs/ENTERPRISE.md
                        </div>
                    </motion.div>
                    <motion.ul {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.08 }} className="space-y-2.5">
                        {SECURITY.map((item) => (
                            <li key={item} className="flex items-center gap-3 rounded-lg border border-[var(--ink-border)] bg-[var(--ink-1)] px-4 py-2.5 text-[13px] text-[var(--ink-text-dim)]">
                                <FiCheck className="w-3.5 h-3.5 text-[var(--ink-accent)] shrink-0" />
                                {item}
                            </li>
                        ))}
                    </motion.ul>
                </div>
            </section>

            {/* ── CTA ─────────────────────────────────────────────── */}
            <section className="relative max-w-6xl mx-auto px-5 py-28 text-center overflow-hidden">
                <div
                    className="absolute inset-x-0 bottom-0 h-72 -z-10"
                    style={{ background: "radial-gradient(50% 90% at 50% 100%, oklch(0.82 0.14 168 / 0.13), transparent 70%)" }}
                    aria-hidden
                />
                <motion.h2 {...fadeUp} className="landing-display text-[36px] sm:text-[48px] leading-tight">
                    Run compliance like an
                    <em className="italic landing-grad-text"> operating system</em>
                </motion.h2>
                <motion.p {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.07 }} className="mt-4 text-[14.5px] text-[var(--ink-text-dim)] max-w-xl mx-auto">
                    Early access is open for CA firms and in-house finance teams in India.
                </motion.p>
                <motion.div {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.13 }} className="mt-8">
                    <button onClick={openModal} className="landing-btn-primary cursor-pointer">
                        Request early access
                        <FiArrowRight className="w-4 h-4" />
                    </button>
                </motion.div>
            </section>

            {/* ── Footer ──────────────────────────────────────────── */}
            <footer className="border-t border-[var(--ink-border)]">
                <div className="max-w-6xl mx-auto px-5 py-9 flex flex-col sm:flex-row items-center gap-4">
                    <Wordmark size="sm" />
                    <p className="font-mono text-[10.5px] text-[var(--ink-text-faint)] sm:ml-auto">
                        built for Indian compliance teams · AI with an audit trail
                    </p>
                </div>
            </footer>

            <EarlyAccessModal open={modalOpen} onClose={() => setModalOpen(false)} />
        </div>
        </MotionConfig>
    );
}
