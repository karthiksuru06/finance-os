"use client";

import { useEffect, useState } from "react";
import { sharingApi } from "@/lib/api";
import { StatusBadge, Skeleton } from "@/components";
import { PageHeader } from "@/components/ui/PageHeader";
import Link from "next/link";
import toast from "react-hot-toast";
import { FiFile, FiChevronLeft, FiChevronRight } from "react-icons/fi";

interface SharedDocument {
    id: number;
    original_filename: string;
    file_type: string;
    file_size: number;
    category: string;
    status: string;
    created_at: string;
}

export default function SharedWithMePage() {
    const [documents, setDocuments] = useState<SharedDocument[]>([]);
    const [loading, setLoading] = useState(true);
    const [page, setPage] = useState(1);
    const [total, setTotal] = useState(0);
    const perPage = 20;

    useEffect(() => {
        setLoading(true);
        sharingApi.getSharedWithMe(page, perPage)
            .then((res) => {
                setDocuments(res.data.documents);
                setTotal(res.data.total);
            })
            .catch(() => {
                toast.error("Failed to load shared documents");
            })
            .finally(() => setLoading(false));
    }, [page]);

    if (loading) {
        return (
            <div role="status" aria-busy="true" aria-live="polite">
                <span className="sr-only">Loading shared documents</span>
                <PageHeader kicker="Workspace" title="Shared with me" />
                <div className="ledger-panel overflow-hidden">
                    <Skeleton className="h-11 w-full rounded-none" />
                    {Array.from({ length: 6 }).map((_, i) => (
                        <Skeleton key={i} className="h-14 w-full rounded-none border-b border-[var(--border-default)] last:border-0" />
                    ))}
                </div>
            </div>
        );
    }

    const totalPages = Math.ceil(total / perPage);

    return (
        <div>
            <PageHeader
                kicker="Workspace"
                title="Shared with me"
                subtitle="Documents other people have shared with your account."
                stats={[
                    { label: "shared documents", value: total },
                    { label: "page", value: `${page}/${Math.max(totalPages, 1)}` },
                ]}
            />

            {documents.length === 0 ? (
                <div className="surface-card py-14 px-6 text-center">
                    <div className="w-12 h-12 rounded-full bg-[var(--bg-hover)] border border-[var(--border-default)] flex items-center justify-center mx-auto mb-4">
                        <FiFile className="w-5 h-5 text-[var(--text-subtle)]" />
                    </div>
                    <p className="text-[14px] font-medium text-[var(--text-primary)] mb-1">
                        Nothing shared yet
                    </p>
                    <p className="text-[13px] text-[var(--text-muted)]">
                        Documents other people share with you will appear here.
                    </p>
                </div>
            ) : (
                <>
                    <div className="ledger-panel overflow-x-auto">
                        <table className="ledger-table min-w-[640px]">
                            <thead>
                                <tr>
                                    <th>Document</th>
                                    <th>Type</th>
                                    <th>Category</th>
                                    <th>Status</th>
                                    <th>Shared</th>
                                </tr>
                            </thead>
                            <tbody>
                                {documents.map((doc) => (
                                    <tr key={doc.id}>
                                        <td>
                                            <Link href={`/dashboard/documents/${doc.id}`} className="text-sm font-medium text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors">
                                                {doc.original_filename}
                                            </Link>
                                        </td>
                                        <td>
                                            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--text-muted)]">{doc.file_type}</span>
                                        </td>
                                        <td>
                                            <span className="text-xs text-[var(--text-muted)]">{doc.category}</span>
                                        </td>
                                        <td>
                                            <StatusBadge status={doc.status} />
                                        </td>
                                        <td>
                                            <span className="font-mono tabular-nums text-xs text-[var(--text-muted)]">
                                                {new Date(doc.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {totalPages > 1 && (
                        <div className="flex items-center justify-between mt-4">
                            <p className="font-mono tabular-nums text-xs text-[var(--text-muted)]">
                                {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total}
                            </p>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => setPage(p => Math.max(1, p - 1))}
                                    disabled={page === 1}
                                    className="p-1.5 rounded border border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                >
                                    <FiChevronLeft className="w-4 h-4" />
                                </button>
                                <span className="font-mono tabular-nums text-xs text-[var(--text-muted)]">{page}/{totalPages}</span>
                                <button
                                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                                    disabled={page === totalPages}
                                    className="p-1.5 rounded border border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                                >
                                    <FiChevronRight className="w-4 h-4" />
                                </button>
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
