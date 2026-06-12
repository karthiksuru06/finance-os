"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { useQuery } from "@tanstack/react-query";
import {
    FiActivity,
    FiBarChart2,
    FiCalendar,
    FiFileText,
    FiGitBranch,
    FiHome,
    FiSearch,
    FiShield,
    FiUploadCloud,
    FiUserCheck,
    FiZap,
} from "react-icons/fi";
import { copilotApi } from "@/lib/api/copilot";
import { useCopilot } from "@/stores/copilotStore";

/** Global ⌘K command palette: navigate, act, search (hybrid FTS+vector),
 *  and hand any free-text question to the Copilot panel. */

const NAV_COMMANDS = [
    { href: "/dashboard", label: "Command Center", icon: FiHome },
    { href: "/dashboard/compliance", label: "Notices", icon: FiShield },
    { href: "/dashboard/documents", label: "Documents", icon: FiFileText },
    { href: "/dashboard/workflows", label: "Workflows", icon: FiZap },
    { href: "/dashboard/graph", label: "Knowledge Graph", icon: FiGitBranch },
    { href: "/dashboard/compliance/calendar", label: "Calendar", icon: FiCalendar },
    { href: "/dashboard/compliance/review", label: "Review Queue", icon: FiUserCheck },
    { href: "/dashboard/compliance/reports", label: "Reports", icon: FiBarChart2 },
    { href: "/dashboard/compliance/audit", label: "Audit Log", icon: FiActivity },
    { href: "/dashboard/analytics", label: "Analytics", icon: FiBarChart2 },
];

function useDebounced<T>(value: T, ms: number): T {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const t = setTimeout(() => setDebounced(value), ms);
        return () => clearTimeout(t);
    }, [value, ms]);
    return debounced;
}

export function CommandPalette() {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const router = useRouter();
    const openCopilot = useCopilot((s) => s.openPanel);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setOpen((o) => !o);
            }
        };
        window.addEventListener("keydown", onKey);
        const onOpen = () => setOpen(true);
        window.addEventListener("command-palette:open", onOpen);
        return () => {
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("command-palette:open", onOpen);
        };
    }, []);

    useEffect(() => {
        if (!open) setQuery("");
    }, [open]);

    const debouncedQuery = useDebounced(query.trim(), 250);
    const { data: searchData, isFetching: searching } = useQuery({
        queryKey: ["palette-search", debouncedQuery],
        queryFn: () => copilotApi.searchUnified(debouncedQuery).then((r) => r.data),
        enabled: open && debouncedQuery.length >= 2,
        staleTime: 30_000,
    });

    const run = (fn: () => void) => {
        setOpen(false);
        fn();
    };

    const askLabel = useMemo(
        () => (query.trim() ? `Ask Copilot: “${query.trim()}”` : "Ask Copilot"),
        [query],
    );

    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-[90] flex items-start justify-center pt-[14vh] px-4"
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
        >
            <div
                className="absolute inset-0 bg-[var(--text-primary)]/30 backdrop-blur-[2px]"
                onClick={() => setOpen(false)}
                aria-hidden
            />
            <Command
                shouldFilter={true}
                className="cmdk-panel relative w-full max-w-xl rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-lg)] overflow-hidden rise-in"
                label="Command palette"
            >
                <div className="flex items-center gap-2.5 px-4 border-b border-[var(--border-subtle)]">
                    <FiSearch className="w-4 h-4 text-[var(--text-subtle)] shrink-0" />
                    <Command.Input
                        autoFocus
                        value={query}
                        onValueChange={setQuery}
                        placeholder="Search notices and documents, jump anywhere, or ask the Copilot…"
                        className="w-full h-12 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none"
                    />
                    <kbd className="hidden sm:inline-flex items-center h-5 px-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-muted)] text-[10px] font-mono text-[var(--text-subtle)]">
                        esc
                    </kbd>
                </div>

                <Command.List className="max-h-[46vh] overflow-y-auto p-2">
                    <Command.Empty className="px-3 py-6 text-center text-[13px] text-[var(--text-muted)]">
                        {searching ? "Searching…" : "No matches — press Enter on “Ask Copilot” instead."}
                    </Command.Empty>

                    <Command.Group
                        heading="Copilot"
                        className="cmdk-group"
                    >
                        <Command.Item
                            value={`ask-copilot ${query}`}
                            onSelect={() =>
                                run(() => openCopilot({ prompt: query.trim() || undefined }))
                            }
                            className="cmdk-item"
                        >
                            <span className="w-6 h-6 rounded-md bg-[var(--accent-soft)] flex items-center justify-center shrink-0">
                                <FiZap className="w-3.5 h-3.5 text-[var(--accent)]" />
                            </span>
                            <span className="truncate">{askLabel}</span>
                            <span className="ml-auto text-[10.5px] text-[var(--text-subtle)]">
                                AI answer with citations
                            </span>
                        </Command.Item>
                    </Command.Group>

                    {searchData && searchData.items.length > 0 && (
                        <Command.Group heading={`Results · ${searchData.mode}`} className="cmdk-group">
                            {searchData.items.map((hit) => (
                                <Command.Item
                                    key={`${hit.entity_type}:${hit.entity_id}`}
                                    value={`result ${hit.entity_type} ${hit.entity_id} ${hit.title} ${debouncedQuery}`}
                                    onSelect={() =>
                                        run(() =>
                                            router.push(
                                                hit.entity_type === "document"
                                                    ? `/dashboard/documents/${hit.entity_id}`
                                                    : `/dashboard/compliance/notices/${hit.entity_id}`,
                                            ),
                                        )
                                    }
                                    className="cmdk-item"
                                >
                                    {hit.entity_type === "document" ? (
                                        <FiFileText className="w-4 h-4 text-[var(--info)] shrink-0" />
                                    ) : (
                                        <FiShield className="w-4 h-4 text-[var(--accent)] shrink-0" />
                                    )}
                                    <span className="min-w-0">
                                        <span className="block truncate text-[var(--text-primary)]">
                                            {hit.title}
                                        </span>
                                        <span className="block truncate text-[11px] text-[var(--text-subtle)]">
                                            {hit.snippet.replace(/<[^>]+>/g, "").slice(0, 90)}
                                        </span>
                                    </span>
                                </Command.Item>
                            ))}
                        </Command.Group>
                    )}

                    <Command.Group heading="Go to" className="cmdk-group">
                        {NAV_COMMANDS.map((cmd) => (
                            <Command.Item
                                key={cmd.href}
                                value={`go ${cmd.label}`}
                                onSelect={() => run(() => router.push(cmd.href))}
                                className="cmdk-item"
                            >
                                <cmd.icon className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                                <span>{cmd.label}</span>
                            </Command.Item>
                        ))}
                    </Command.Group>

                    <Command.Group heading="Actions" className="cmdk-group">
                        <Command.Item
                            value="action upload document"
                            onSelect={() => run(() => router.push("/dashboard/upload"))}
                            className="cmdk-item"
                        >
                            <FiUploadCloud className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                            <span>Upload document</span>
                        </Command.Item>
                        <Command.Item
                            value="action new workflow rule"
                            onSelect={() => run(() => router.push("/dashboard/workflows?new=1"))}
                            className="cmdk-item"
                        >
                            <FiZap className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                            <span>New workflow rule</span>
                        </Command.Item>
                    </Command.Group>
                </Command.List>

                <div className="flex items-center gap-3 px-4 h-9 border-t border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[10.5px] text-[var(--text-subtle)]">
                    <span><kbd className="font-mono">↑↓</kbd> navigate</span>
                    <span><kbd className="font-mono">↵</kbd> select</span>
                    <span className="ml-auto font-mono">Finance OS</span>
                </div>
            </Command>
        </div>
    );
}
