"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { documentsApi } from "@/lib/api";
import { ConfidenceBadge, StatusBadge, CategoryBadge, Skeleton } from "@/components";
import { PageHeader } from "@/components/ui/PageHeader";
import { FiFileText, FiTrash2, FiFilter, FiCheckSquare, FiSquare, FiX, FiMail, FiUpload, FiShare2, FiSearch, FiChevronLeft, FiChevronRight } from "react-icons/fi";
import Link from "next/link";
import toast from "react-hot-toast";

const PER_PAGE = 50;

const categories = ["all", "bills", "upi", "tickets", "tax", "bank", "invoices", "unknown"];

interface DocumentListItem {
    id: number;
    original_filename: string;
    file_size: number | null;
    file_type: string;
    category: string;
    confidence_score: number | null;
    status: string;
    created_at: string;
    source?: string;
}

const DOCS_QUERY_KEY = ["documents", "all"] as const;

interface DocumentRowProps {
    doc: DocumentListItem;
    idx: number;
    isSelected: boolean;
    isSelectMode: boolean;
    onOpen: (id: number) => void;
    onToggleSelect: (id: number, e: React.MouseEvent) => void;
    onDelete: (id: number) => void;
}

// Memoized so unrelated parent state (filter, search, pagination, the selection
// of *other* rows) doesn't re-reconcile every row. Effective because all
// callbacks are stable (useCallback in the parent) and the selection-driven
// props (isSelected/isSelectMode) only change for the affected rows.
const DocumentRow = React.memo(function DocumentRow({
    doc,
    idx,
    isSelected,
    isSelectMode,
    onOpen,
    onToggleSelect,
    onDelete,
}: DocumentRowProps) {
    return (
        <div
            key={doc.id}
            onClick={() => (isSelectMode ? onToggleSelect(doc.id, { stopPropagation: () => {} } as React.MouseEvent) : onOpen(doc.id))}
            className="list-row flex items-center gap-4 px-5 py-3.5 group cursor-pointer"
            style={{
                background: isSelected ? "var(--accent-soft)" : "transparent",
                borderTop: idx === 0 ? "none" : "1px solid var(--border-subtle)",
            }}
        >
            <div
                onClick={(e) => onToggleSelect(doc.id, e)}
                className="shrink-0 touch-target flex items-center justify-center"
            >
                {isSelected
                    ? <FiCheckSquare className="w-4 h-4" style={{ color: "var(--accent)" }} />
                    : <FiSquare
                        className="w-4 h-4 transition-colors"
                        style={{
                            color: isSelectMode ? "var(--text-muted)" : "var(--border-emphasis)",
                        }}
                    />}
            </div>

            <FiFileText className="w-4 h-4 shrink-0" style={{ color: "var(--text-muted)" }} />
            <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                    {(doc.source === "gmail" || doc.source === "gmail_body") && (
                        <FiMail
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: "var(--accent)" }}
                            title={doc.source === "gmail_body" ? "Ingested from Gmail body" : "Ingested from Gmail attachment"}
                        />
                    )}
                    <p className="text-sm truncate" style={{ color: "var(--text-primary)" }}>{doc.original_filename}</p>
                </div>
                <p className="font-mono tabular-nums text-[11px] mt-0.5" style={{ color: "var(--text-muted)" }}>
                    {doc.file_size != null ? `${(doc.file_size / 1024).toFixed(1)} KB` : "Unknown size"} &middot; {new Date(doc.created_at).toLocaleDateString()}
                </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
                <span className="hidden sm:inline-flex">
                    {doc.category && (
                        <CategoryBadge category={doc.category} />
                    )}
                </span>
                <span className="hidden md:inline-flex">
                    <ConfidenceBadge score={doc.confidence_score ?? 0} />
                </span>
                <StatusBadge status={doc.status} />
                <button
                    onClick={(e) => { e.stopPropagation(); onDelete(doc.id); }}
                    className="opacity-0 group-hover:opacity-100 transition-all cursor-pointer touch-target flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--danger)]"
                >
                    <FiTrash2 className="w-3.5 h-3.5" />
                </button>
            </div>
        </div>
    );
});

export default function DocumentsPage() {
    const router = useRouter();
    const queryClient = useQueryClient();
    const [filter, setFilter] = useState("all");
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [deleting, setDeleting] = useState(false);
    const [page, setPage] = useState(1);

    // React Query (was useState+useEffect): shares the dashboard cache so a
    // revisit inside staleTime is instant, and the sidebar's hover-prefetch
    // (same key + queryFn) lands a warm cache here on arrival. Page 1 keeps the
    // exact prefetch key/shape (array under DOCS_QUERY_KEY) so that warm cache
    // still hits; later pages append the page number to the key.
    const { data: docs = [], isLoading: loading, isError } = useQuery<DocumentListItem[]>({
        queryKey: page === 1 ? DOCS_QUERY_KEY : [...DOCS_QUERY_KEY, page],
        queryFn: () => documentsApi.getAll(page, PER_PAGE).then((r) => r.data.documents ?? []),
        placeholderData: keepPreviousData,
    });

    // The list API caps a page at PER_PAGE rows; a full page implies more exist.
    const hasNextPage = docs.length === PER_PAGE;

    useEffect(() => {
        if (isError) toast.error("Something went wrong");
    }, [isError]);

    // A background refetch (stale revisit) can drop rows that were deleted
    // elsewhere. Prune `selected` to ids still present so batch-delete never
    // targets a stale selection.
    useEffect(() => {
        setSelected((prev) => {
            const live = new Set(docs.map((d) => d.id));
            const next = new Set([...prev].filter((id) => live.has(id)));
            return next.size === prev.size ? prev : next;
        });
    }, [docs]);

    // Local mutations write through the cache so the list updates instantly
    // without a refetch round-trip to the remote DB. Targets the active page's
    // key so the row vanishes from whichever page it lives on.
    const activeKey = page === 1 ? DOCS_QUERY_KEY : ([...DOCS_QUERY_KEY, page] as const);
    const removeFromCache = useCallback((ids: Set<number>) =>
        queryClient.setQueryData<DocumentListItem[]>(activeKey as unknown as readonly unknown[], (prev) =>
            (prev ?? []).filter((d) => !ids.has(d.id)),
        ),
        [queryClient, page], // eslint-disable-line react-hooks/exhaustive-deps
    );

    const handleDelete = useCallback(async (id: number) => {
        try {
            await documentsApi.delete(id);
            removeFromCache(new Set([id]));
            setSelected((prev) => { const next = new Set(prev); next.delete(id); return next; });
        } catch { toast.error("Something went wrong"); }
    }, [removeFromCache]);

    const handleBatchDelete = async () => {
        if (selected.size === 0) return;
        setDeleting(true);
        try {
            const ids = Array.from(selected);
            await documentsApi.batchDelete(ids);
            removeFromCache(selected);
            setSelected(new Set());
        } catch { toast.error("Something went wrong"); }
        setDeleting(false);
    };

    const toggleSelect = useCallback((id: number, e: React.MouseEvent) => {
        e.stopPropagation();
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const openDoc = useCallback((id: number) => {
        router.push(`/dashboard/documents/${id}`);
    }, [router]);

    const filtered = filter === "all" ? docs : docs.filter((d) => d.category === filter);

    const toggleSelectAll = () => {
        if (selected.size === filtered.length) {
            setSelected(new Set());
        } else {
            setSelected(new Set(filtered.map((d) => d.id)));
        }
    };

    const isSelectMode = selected.size > 0;

    if (loading) {
        return (
            <div role="status" aria-busy="true" aria-live="polite">
                <span className="sr-only">Loading documents</span>
                <div className="flex items-center justify-between mb-6">
                    <div>
                        <Skeleton className="h-3 w-24" />
                        <Skeleton className="h-8 w-44 mt-2" />
                        <Skeleton className="h-4 w-56 mt-2" />
                    </div>
                </div>
                <div className="flex gap-6 border-y border-[var(--border-subtle)] py-3 mb-6">
                    <Skeleton className="h-10 w-20" />
                    <Skeleton className="h-10 w-20" />
                    <Skeleton className="h-10 w-20" />
                </div>
                <div className="space-y-2">
                    {Array.from({ length: 8 }).map((_, i) => (
                        <Skeleton key={i} className="h-14 w-full" />
                    ))}
                </div>
            </div>
        );
    }

    const secondaryAction =
        "inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-emphasis)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]";

    return (
        <div>
            <PageHeader
                kicker="Workspace"
                title="Documents"
                subtitle={`${docs.length} document${docs.length !== 1 ? "s" : ""} in your library`}
                actions={
                    <>
                        <Link href="/dashboard/shared" className={secondaryAction} aria-label="Open documents shared with you">
                            <FiShare2 className="w-3.5 h-3.5" />
                            Shared
                        </Link>
                        <Link href="/dashboard/search" className={secondaryAction} aria-label="Search across all documents">
                            <FiSearch className="w-3.5 h-3.5" />
                            Search
                        </Link>
                        <Link
                            href="/dashboard/upload"
                            aria-label="Upload a new document"
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md text-[13px] font-medium bg-[var(--accent)] text-[var(--accent-contrast)] hover:bg-[var(--accent-strong)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-page)]"
                        >
                            <FiUpload className="w-3.5 h-3.5" />
                            Upload
                        </Link>
                    </>
                }
                stats={[
                    { label: "on page", value: docs.length },
                    { label: "showing", value: filtered.length },
                    { label: "selected", value: selected.size, tone: selected.size > 0 ? "accent" : "default" },
                ]}
            />

            {/* Bulk action bar */}
            {isSelectMode && (
                <div
                    className="flex items-center gap-3 mb-4 px-4 py-3 rounded-[10px] border"
                    style={{
                        background: "var(--accent-soft)",
                        borderColor: "var(--accent-edge)",
                    }}
                >
                    <button
                        onClick={toggleSelectAll}
                        disabled={deleting}
                        className="flex items-center gap-2 text-xs transition-colors cursor-pointer touch-target disabled:opacity-50 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        style={{ color: "var(--text-secondary)" }}
                    >
                        {selected.size === filtered.length
                            ? <FiCheckSquare className="w-4 h-4" style={{ color: "var(--accent)" }} />
                            : <FiSquare className="w-4 h-4" />}
                        {selected.size === filtered.length ? "Deselect all" : "Select all"}
                    </button>
                    <span className="text-xs" style={{ color: "var(--text-disabled)" }}>|</span>
                    <span className="font-mono tabular-nums text-xs font-medium" style={{ color: "var(--text-primary)" }}>{selected.size} selected</span>
                    <div className="flex-1" />
                    <button
                        onClick={handleBatchDelete}
                        disabled={deleting}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md disabled:opacity-50 transition-colors cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        style={{
                            background: "var(--danger-soft)",
                            color: "var(--danger)",
                            borderColor: "color-mix(in srgb, var(--danger) 25%, transparent)",
                        }}
                    >
                        <FiTrash2 className="w-3.5 h-3.5" />
                        {deleting ? "Deleting..." : `Delete ${selected.size}`}
                    </button>
                    <button
                        onClick={() => setSelected(new Set())}
                        disabled={deleting}
                        className="transition-colors cursor-pointer touch-target flex items-center justify-center disabled:opacity-50 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        style={{ color: "var(--text-muted)" }}
                    >
                        <FiX className="w-4 h-4" />
                    </button>
                </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 mb-6">
                <FiFilter className="w-3.5 h-3.5 mr-1 shrink-0" style={{ color: "var(--text-muted)" }} />
                {categories.map((cat) => {
                    const isActive = filter === cat;
                    return (
                        <button
                            key={cat}
                            onClick={() => setFilter(cat)}
                            className="px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.08em] rounded-md transition-colors cursor-pointer border"
                            style={{
                                background: isActive ? "var(--bg-elevated)" : "transparent",
                                color: isActive ? "var(--text-primary)" : "var(--text-muted)",
                                borderColor: isActive ? "var(--border-emphasis)" : "transparent",
                                fontWeight: isActive ? 500 : 400,
                            }}
                        >
                            {cat}
                        </button>
                    );
                })}
            </div>

            {filtered.length > 0 ? (
                <div className="ledger-panel overflow-hidden">
                    <div className="flex items-center justify-between px-5 py-2.5 border-b border-[var(--border-default)]">
                        <span className="microtype font-mono">Document</span>
                        <span className="microtype font-mono hidden sm:inline">Category &middot; Confidence &middot; Status</span>
                    </div>
                    {filtered.map((doc, idx) => (
                        <DocumentRow
                            key={doc.id}
                            doc={doc}
                            idx={idx}
                            isSelected={selected.has(doc.id)}
                            isSelectMode={isSelectMode}
                            onOpen={openDoc}
                            onToggleSelect={toggleSelect}
                            onDelete={handleDelete}
                        />
                    ))}
                </div>
            ) : (
                <div className="ledger-panel py-16 text-center">
                    <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                        {filter === "all" ? "No documents yet" : `No ${filter} documents`}
                    </p>
                </div>
            )}

            {(page > 1 || hasNextPage) && (
                <div className="flex items-center justify-end gap-2 mt-4">
                    <span className="font-mono text-xs mr-1 tabular-nums" style={{ color: "var(--text-muted)" }}>
                        Page {page}
                    </span>
                    <button
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={page === 1}
                        className="p-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-emphasis)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                        aria-label="Previous page"
                    >
                        <FiChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                        onClick={() => setPage((p) => p + 1)}
                        disabled={!hasNextPage}
                        className="p-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-emphasis)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                        aria-label="Next page"
                    >
                        <FiChevronRight className="w-4 h-4" />
                    </button>
                </div>
            )}
        </div>
    );
}
