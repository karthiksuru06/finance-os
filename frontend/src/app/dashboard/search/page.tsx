"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { documentsApi } from "@/lib/api";
import { ConfidenceBadge, CategoryBadge } from "@/components";
import { PageHeader } from "@/components/ui/PageHeader";
import { FiSearch, FiFileText } from "react-icons/fi";
import toast from "react-hot-toast";

const categories = ["", "bills", "upi", "tickets", "tax", "bank", "invoices"];

interface SearchResult {
    id: number;
    original_filename: string;
    category: string;
    confidence_score: number | null;
    extracted_text: string | null;
    status: string;
}

export default function SearchPage() {
    const router = useRouter();
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState("");
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");
    const [amountMin, setAmountMin] = useState("");
    const [amountMax, setAmountMax] = useState("");
    const [results, setResults] = useState<SearchResult[]>([]);
    const [searched, setSearched] = useState(false);
    const [loading, setLoading] = useState(false);

    const handleSearch = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!query.trim()) return;
        setLoading(true);
        try {
            const res = await documentsApi.search(
                query,
                category || undefined,
                dateFrom || undefined,
                dateTo || undefined,
                amountMin !== "" ? Number(amountMin) : undefined,
                amountMax !== "" ? Number(amountMax) : undefined,
            );
            setResults(res.data.documents || []);
            setSearched(true);
        } catch {
            setResults([]);
            setSearched(true);
            toast.error("Search failed");
        } finally {
            setLoading(false);
        }
    };

    const clearFilters = () => {
        setQuery("");
        setCategory("");
        setDateFrom("");
        setDateTo("");
        setAmountMin("");
        setAmountMax("");
        setResults([]);
        setSearched(false);
    };

    const inputClass =
        "w-full h-10 px-3 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-md text-sm text-[var(--text-primary)] placeholder:font-mono placeholder:text-[12px] placeholder:text-[var(--text-subtle)] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-colors";
    const labelClass = "block font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)] mb-1.5";

    return (
        <div>
            <PageHeader
                kicker="Workspace"
                title="Search"
                subtitle="Find documents by content or keywords"
                stats={searched ? [{ label: "results", value: results.length, tone: results.length > 0 ? "accent" : "default" }] : undefined}
            />

            <form onSubmit={handleSearch} className="mb-8 space-y-4">
                {/* Main search bar */}
                <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                        <label htmlFor="doc-search" className="sr-only">Search documents</label>
                        <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-subtle)] w-4 h-4" />
                        <input
                            id="doc-search"
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            className="w-full h-10 pl-9 pr-3 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-md text-sm text-[var(--text-primary)] placeholder:font-mono placeholder:text-[12px] placeholder:text-[var(--text-subtle)] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-colors"
                            placeholder="Search by content, keywords..."
                        />
                    </div>
                    <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="h-10 px-3 bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-md text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-colors cursor-pointer"
                    >
                        <option value="">All</option>
                        {categories.filter(Boolean).map((c) => (
                            <option key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</option>
                        ))}
                    </select>
                    <button
                        type="submit"
                        disabled={loading}
                        className="h-10 px-4 text-sm font-medium bg-[var(--accent)] text-[var(--accent-contrast)] rounded-md hover:bg-[var(--accent-strong)] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                        {loading ? "..." : "Search"}
                    </button>
                </div>

                {/* Filter panel */}
                <div className="ledger-panel grid grid-cols-2 md:grid-cols-4 gap-3 p-4">
                    <div>
                        <label className={labelClass}>Date from</label>
                        <input
                            type="date"
                            value={dateFrom}
                            onChange={(e) => setDateFrom(e.target.value)}
                            className={inputClass}
                        />
                    </div>
                    <div>
                        <label className={labelClass}>Date to</label>
                        <input
                            type="date"
                            value={dateTo}
                            onChange={(e) => setDateTo(e.target.value)}
                            className={inputClass}
                        />
                    </div>
                    <div>
                        <label className={labelClass}>Min amount</label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={amountMin}
                            onChange={(e) => setAmountMin(e.target.value)}
                            placeholder="0.00"
                            className={inputClass}
                        />
                    </div>
                    <div>
                        <label className={labelClass}>Max amount</label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={amountMax}
                            onChange={(e) => setAmountMax(e.target.value)}
                            placeholder="Any"
                            className={inputClass}
                        />
                    </div>
                </div>
            </form>

            {searched && (
                <div>
                    <p className="font-mono tabular-nums text-[11px] uppercase tracking-[0.08em] text-[var(--text-muted)] mb-4">
                        {results.length} result{results.length !== 1 ? "s" : ""}
                    </p>
                    {results.length > 0 ? (
                        <div className="ledger-panel divide-y divide-[var(--border-subtle)] overflow-hidden">
                            {results.map((doc) => (
                                <div
                                    key={doc.id}
                                    onClick={() => router.push(`/dashboard/documents/${doc.id}`)}
                                    className="list-row px-5 py-4 cursor-pointer"
                                >
                                    <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-1">
                                        <FiFileText className="w-4 h-4 text-[var(--text-subtle)] shrink-0" />
                                        <span className="text-sm font-medium text-[var(--text-primary)] truncate max-w-[60vw] sm:max-w-none">{doc.original_filename}</span>
                                        <CategoryBadge category={doc.category} />
                                        <span className="hidden sm:inline-flex"><ConfidenceBadge score={doc.confidence_score ?? 0} /></span>
                                    </div>
                                    <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--text-subtle)] mb-1.5 ml-7">
                                        #{doc.id} &middot; {doc.category || "uncategorized"} &middot; {doc.status}
                                    </p>
                                    {doc.extracted_text && (
                                        <p className="text-xs text-[var(--text-muted)] leading-relaxed line-clamp-2 ml-7">
                                            {doc.extracted_text.substring(0, 200)}
                                        </p>
                                    )}
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="surface-card py-14 px-6 text-center">
                            <div className="w-12 h-12 rounded-full bg-[var(--bg-hover)] border border-[var(--border-default)] flex items-center justify-center mx-auto mb-4">
                                <FiSearch className="w-5 h-5 text-[var(--text-subtle)]" />
                            </div>
                            <p className="text-[14px] font-medium text-[var(--text-primary)] mb-1">
                                No documents match your search
                            </p>
                            <p className="text-[13px] text-[var(--text-muted)] mb-5">
                                Try different keywords or widen your filters.
                            </p>
                            <button
                                type="button"
                                onClick={clearFilters}
                                className="
                                    inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md
                                    border border-[var(--border-default)]
                                    bg-[var(--bg-surface)]
                                    text-[13px] font-medium text-[var(--text-primary)]
                                    hover:bg-[var(--bg-hover)] hover:border-[var(--border-emphasis)]
                                    transition-colors duration-150 cursor-pointer
                                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]
                                "
                            >
                                Clear filters
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
