"use client";

import { useAuth } from "@/context/AuthContext";
import { useRouter, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
    QueryClient,
    QueryClientProvider,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { LoadingSpinner, Skeleton } from "@/components";
import { documentsApi } from "@/lib/api";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CommandPalette } from "@/components/CommandPalette";
import { CopilotPanel } from "@/components/CopilotPanel";
import { UserMenu } from "@/components/UserMenu";
import { useCurrentClient } from "@/stores/currentClientStore";
import { complianceApi } from "@/lib/api/compliance";
import { copilotApi } from "@/lib/api/copilot";
import type { ClientDetail } from "@/types/compliance";
import {
    FiHome,
    FiBarChart2,
    FiFileText,
    FiShield,
    FiMenu,
    FiX,
    FiUserCheck,
    FiCalendar,
    FiActivity,
    FiGlobe,
    FiGitBranch,
    FiSearch,
    FiZap,
} from "react-icons/fi";

/**
 * Workbench v6 shell.
 *
 * The in-app chrome is an instrument, not a website: mono wordmark,
 * a tenant SCOPE block, flat hairline nav with running two-digit
 * indexes (mirroring the landing's module index), breadcrumb topbar,
 * and a terminal statusline pinned to the bottom edge.
 */
type NavItem = {
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    roles: string[];
};

type NavGroup = {
    label: string;
    items: NavItem[];
};

// Sidebar IA: only daily-use task navigation lives in the rail. Profile
// (Account, Email center, AI assistant) and Admin (Admin panel,
// Organizations, Model eval) live in the UserMenu popover off the user
// cluster at the bottom — one click away without cluttering daily nav.
const NAV_GROUPS: NavGroup[] = [
    {
        label: "Console",
        items: [
            { href: "/dashboard", icon: FiHome, label: "Command center", roles: ["admin", "editor", "viewer"] },
        ],
    },
    {
        label: "Workspace",
        items: [
            // Documents page exposes Upload / Shared / Search as inline
            // action buttons so the four document workflows live on one page.
            { href: "/dashboard/documents", icon: FiFileText, label: "Documents", roles: ["admin", "editor", "viewer"] },
            { href: "/dashboard/analytics", icon: FiBarChart2, label: "Analytics", roles: ["admin", "editor", "viewer"] },
        ],
    },
    {
        label: "Compliance",
        items: [
            { href: "/dashboard/compliance", icon: FiShield, label: "Notices", roles: ["admin", "editor", "viewer"] },
            { href: "/dashboard/compliance/review", icon: FiUserCheck, label: "Review queue", roles: ["admin", "editor"] },
            { href: "/dashboard/compliance/calendar", icon: FiCalendar, label: "Calendar", roles: ["admin", "editor", "viewer"] },
            { href: "/dashboard/compliance/audit", icon: FiActivity, label: "Audit log", roles: ["admin", "editor", "viewer"] },
            { href: "/dashboard/compliance/reports", icon: FiBarChart2, label: "Reports", roles: ["admin", "editor", "viewer"] },
        ],
    },
    {
        label: "Intelligence",
        items: [
            { href: "/dashboard/workflows", icon: FiZap, label: "Workflows", roles: ["admin", "editor", "viewer"] },
            { href: "/dashboard/graph", icon: FiGitBranch, label: "Knowledge graph", roles: ["admin", "editor", "viewer"] },
        ],
    },
];

// Dashboard pages are all auth-gated (redirect to /login on unauthenticated
// access). They have no business being statically prerendered — the
// useQuery in the co-brand sidebar would crash at build time. force-dynamic
// is the cheapest correct knob; cascades to every nested dashboard route.
export const dynamic = "force-dynamic";

const SIDEBAR_W = "w-[236px]";
const MAIN_ML = "md:ml-[236px]";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
    // One QueryClient for the entire dashboard tree — covers the sidebar
    // active-client fetch, the AI credential lookup, every notice/invoice
    // detail query.
    const [queryClient] = useState(
        () =>
            new QueryClient({
                defaultOptions: {
                    queries: {
                        // The data source can be a remote pooler, so each
                        // refetch costs ~0.7–3s. A longer stale window makes
                        // a revisit inside 60s render cached data instantly.
                        staleTime: 60_000,
                        // Keep results for 5 min after a query goes unused so
                        // back/forward navigation restores instantly.
                        gcTime: 300_000,
                        // NOTE: deliberately NOT setting placeholderData:
                        // keepPreviousData globally. The always-mounted
                        // ["client", activeClientId] query re-keys in place on
                        // a client switch; keepPreviousData would then render
                        // the PREVIOUS tenant's name/logo for the whole
                        // refetch window — a multi-tenant identity-confusion
                        // bug. Scope keepPreviousData per-query if needed.
                        refetchOnWindowFocus: false,
                        refetchOnReconnect: true,
                        retry: 1,
                    },
                },
            }),
    );

    return (
        <QueryClientProvider client={queryClient}>
            <DashboardLayoutInner>{children}</DashboardLayoutInner>
        </QueryClientProvider>
    );
}

/** Breadcrumb trail derived from the pathname — mono, uppercase. */
function Breadcrumbs({ pathname }: { pathname: string }) {
    const segments = pathname.split("/").filter(Boolean);
    // Drop the leading "dashboard" — the wordmark already anchors home.
    const trail = segments[0] === "dashboard" ? segments.slice(1) : segments;
    const parts = trail.length === 0 ? ["command center"] : trail;

    return (
        <nav aria-label="Breadcrumb" className="min-w-0 hidden lg:block">
            <ol className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-subtle)]">
                <li className="shrink-0">
                    <Link
                        href="/dashboard"
                        className="hover:text-[var(--text-muted)] transition-colors"
                    >
                        console
                    </Link>
                </li>
                {parts.map((seg, i) => (
                    <li key={i} className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[var(--border-emphasis)]">/</span>
                        <span
                            className={`truncate ${
                                i === parts.length - 1
                                    ? "text-[var(--text-secondary)]"
                                    : ""
                            }`}
                        >
                            {/^\d+$/.test(seg) ? `#${seg}` : seg.replace(/-/g, " ")}
                        </span>
                    </li>
                ))}
            </ol>
        </nav>
    );
}

/** Statusline clock — mounted-only to avoid a hydration mismatch. */
function StatusClock() {
    const [now, setNow] = useState<string | null>(null);
    useEffect(() => {
        const fmt = () =>
            new Date()
                .toLocaleString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false,
                })
                .toUpperCase();
        setNow(fmt());
        const t = setInterval(() => setNow(fmt()), 30_000);
        return () => clearInterval(t);
    }, []);
    if (!now) return null;
    return <span suppressHydrationWarning>{now}</span>;
}

function DashboardLayoutInner({ children }: { children: React.ReactNode }) {
    const { user, isLoading, logout } = useAuth();
    const router = useRouter();
    const pathname = usePathname();
    const [sidebarOpen, setSidebarOpen] = useState(false);

    const activeClientId = useCurrentClient((s) => s.activeClientId);
    const crossClientMode = useCurrentClient((s) => s.crossClientMode);
    const queryClient = useQueryClient();

    // Data prefetch on link hover/focus. <Link> already prefetches the route
    // JS+RSC, but the page's data is what costs ~1s against the remote DB.
    // Keyed to the same queryKey + queryFn the destination page uses, so the
    // click is a cache hit, not a duplicate fetch.
    const prefetchByHref: Record<string, () => void> = {
        "/dashboard": () => {
            if (activeClientId === null && !crossClientMode) return;
            void queryClient.prefetchQuery({
                queryKey: ["command-center", activeClientId, crossClientMode],
                queryFn: () => copilotApi.commandCenter().then((r) => r.data),
            });
        },
        "/dashboard/documents": () =>
            void queryClient.prefetchQuery({
                queryKey: ["documents", "all"],
                // Must mirror DocumentsPage's queryFn exactly (same key +
                // same result shape) so the click is a cache hit.
                queryFn: () =>
                    documentsApi.getAll().then((r) => r.data.documents ?? []),
            }),
        "/dashboard/analytics": () => {
            // AnalyticsPage fires two queries; warm both.
            void queryClient.prefetchQuery({
                queryKey: ["docs", "stats"],
                queryFn: () => documentsApi.getStats().then((r) => r.data),
            });
            void queryClient.prefetchQuery({
                queryKey: ["docs", "trends", 12],
                queryFn: () => documentsApi.getTrends(12).then((r) => r.data),
            });
        },
        "/dashboard/compliance": () => {
            // Notices dashboard is scoped to the active client. Mirror the
            // page's enabled:(activeClientId !== null) guard.
            if (activeClientId === null) return;
            void queryClient.prefetchQuery({
                queryKey: ["client-dashboard", activeClientId],
                queryFn: () =>
                    complianceApi
                        .getClientDashboard(activeClientId)
                        .then((r) => r.data),
            });
        },
        "/dashboard/compliance/review": () =>
            void queryClient.prefetchQuery({
                queryKey: ["compliance-review-pending"],
                queryFn: () =>
                    complianceApi.listPendingReview(1, 200).then((r) => r.data),
            }),
    };

    // Co-brand cluster: fetch the active client's name + logo so the
    // sidebar SCOPE block can render its identity.
    const { data: activeClient } = useQuery<ClientDetail>({
        // Shared queryKey with ClientSwitcher and the clients/[id] route so
        // React Query dedups.
        queryKey: ["client", activeClientId],
        queryFn: () =>
            complianceApi.getClient(activeClientId as number).then((r) => r.data),
        enabled: Boolean(activeClientId) && !crossClientMode && !!user,
        staleTime: 60_000,
    });

    useEffect(() => {
        if (!isLoading && !user) router.push("/login");
    }, [user, isLoading, router]);

    // Soft-logout on expired-session event from the axios interceptor.
    useEffect(() => {
        const handler = () => router.push("/login");
        window.addEventListener("auth:session-expired", handler);
        return () => window.removeEventListener("auth:session-expired", handler);
    }, [router]);

    // Close sidebar on route change (mobile)
    useEffect(() => {
        setSidebarOpen(false);
    }, [pathname]);

    if (isLoading) {
        // App-shell skeleton, not a lonely centered spinner — the sidebar
        // frame + content skeleton reads as "Finance OS is booting".
        return (
            <div
                className="min-h-screen bg-[var(--bg-page)] flex"
                role="status"
                aria-busy="true"
                aria-live="polite"
            >
                <span className="sr-only">Loading Finance OS</span>
                <aside className={`hidden md:flex ${SIDEBAR_W} fixed left-0 top-0 h-full bg-[var(--bg-page)] border-r border-[var(--border-default)] flex-col z-50`}>
                    <div className="h-12 px-4 flex items-center border-b border-[var(--border-subtle)]">
                        <Skeleton className="h-3.5 w-28" />
                    </div>
                    <div className="px-3 pt-3">
                        <Skeleton className="h-14 w-full rounded-lg" />
                    </div>
                    <div className="flex-1 px-3 py-4 space-y-6">
                        {[1, 2, 5, 2].map((n, gi) => (
                            <div key={gi} className="space-y-2">
                                <Skeleton className="h-2 w-16 ml-2 mb-1" />
                                {Array.from({ length: n }).map((_, i) => (
                                    <Skeleton key={i} className="h-7 w-full rounded" />
                                ))}
                            </div>
                        ))}
                    </div>
                    <div className="px-3 py-4 border-t border-[var(--border-subtle)]">
                        <Skeleton className="h-10 w-full rounded-md" />
                    </div>
                </aside>
                <main className={`flex-1 min-w-0 ${MAIN_ML} mt-14 md:mt-0`}>
                    <div className="hidden md:flex h-12 px-6 lg:px-10 items-center justify-between border-b border-[var(--border-subtle)]">
                        <Skeleton className="h-2.5 w-48" />
                        <Skeleton className="h-7 w-64 rounded-md" />
                    </div>
                    <div className="p-6 md:p-10">
                        <div className="max-w-7xl mx-auto space-y-8">
                            <div>
                                <Skeleton className="h-2.5 w-32" />
                                <Skeleton className="h-9 w-72 mt-3" />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                {Array.from({ length: 4 }).map((_, i) => (
                                    <Skeleton key={i} className="h-[140px]" />
                                ))}
                            </div>
                            <Skeleton className="h-72 w-full" />
                        </div>
                    </div>
                </main>
            </div>
        );
    }

    if (!user) {
        // Session resolved to "no user". The redirect to /login fires from
        // the effect above; render a spinner during the hand-off.
        return (
            <div className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center">
                <LoadingSpinner />
            </div>
        );
    }

    const role = user.role || "viewer";

    /** Pixel-perfect active state — exact match for index pages,
     *  startsWith with separator for nested. */
    const isItemActive = (href: string): boolean => {
        if (pathname === href) return true;
        if (href === "/dashboard") return false;
        return pathname.startsWith(href + "/");
    };

    // Running two-digit index across the role-visible nav — the sidebar
    // mirrors the landing page's numbered module index.
    const visibleGroups = NAV_GROUPS.map((g) => ({
        ...g,
        items: g.items.filter((it) => it.roles.includes(role)),
    })).filter((g) => g.items.length > 0);
    let navIndex = 0;

    const scopeLabel = crossClientMode
        ? "ALL CLIENTS"
        : activeClient?.name?.toUpperCase() ?? "NO CLIENT";

    return (
        <div className="min-h-screen bg-[var(--bg-page)] flex">
            {/* Mobile top bar */}
            <div className="fixed top-0 left-0 right-0 h-14 bg-[var(--bg-page)]/95 backdrop-blur border-b border-[var(--border-default)] flex items-center px-4 z-50 md:hidden">
                <button
                    onClick={() => setSidebarOpen(true)}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"
                    aria-label="Open menu"
                >
                    <FiMenu className="w-5 h-5" />
                </button>
                <span className="ml-3 font-mono text-[12.5px] tracking-[0.08em] text-[var(--text-primary)]">
                    FINANCE<span className="text-[var(--accent)]">/</span>OS
                </span>
                <div className="ml-auto">
                    <ThemeToggle />
                </div>
            </div>

            {/* Mobile backdrop */}
            {sidebarOpen && (
                <div
                    className="fixed inset-0 bg-[var(--text-primary)]/40 backdrop-blur-sm z-40 md:hidden"
                    onClick={() => setSidebarOpen(false)}
                    aria-hidden
                />
            )}

            {/* Sidebar — flat, hairline, indexed */}
            <aside
                className={`
                    ${SIDEBAR_W} fixed left-0 top-0 h-full
                    bg-[var(--bg-page)] border-r border-[var(--border-default)]
                    flex flex-col z-50
                    transition-transform duration-200 ease-in-out
                    ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}
                    md:translate-x-0
                `}
            >
                {/* Wordmark */}
                <div className="h-12 px-4 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
                    <Link
                        href="/dashboard"
                        className="font-mono text-[13px] tracking-[0.08em] text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors"
                        aria-label="Finance OS home"
                    >
                        FINANCE<span className="text-[var(--accent)]">/</span>OS
                    </Link>
                    <button
                        onClick={() => setSidebarOpen(false)}
                        className="text-[var(--text-subtle)] hover:text-[var(--text-primary)] md:hidden cursor-pointer shrink-0"
                        aria-label="Close menu"
                    >
                        <FiX className="w-4 h-4" />
                    </button>
                </div>

                {/* SCOPE block — the tenant the whole workbench is pointed at */}
                <div className="px-3 pt-3 shrink-0">
                    {crossClientMode ? (
                        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 flex items-center gap-2.5">
                            <span className="w-7 h-7 rounded-md bg-[var(--accent-soft)] flex items-center justify-center shrink-0">
                                <FiGlobe className="w-3.5 h-3.5 text-[var(--accent)]" />
                            </span>
                            <div className="min-w-0">
                                <p className="kicker !text-[9px]">scope</p>
                                <p className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                                    All clients
                                </p>
                            </div>
                        </div>
                    ) : activeClient ? (
                        <Link
                            href={`/dashboard/compliance/clients/${activeClient.id}`}
                            className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 flex items-center gap-2.5 hover:border-[var(--accent-edge)] transition-colors group"
                            aria-label={`Open ${activeClient.name}`}
                        >
                            {activeClient.logo_url ? (
                                <span className="w-7 h-7 rounded-md bg-white border border-[var(--border-default)] flex items-center justify-center overflow-hidden shrink-0">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={activeClient.logo_url}
                                        alt=""
                                        className="max-w-full max-h-full object-contain p-0.5"
                                    />
                                </span>
                            ) : (
                                <span className="w-7 h-7 rounded-md bg-[var(--accent)] flex items-center justify-center font-mono text-[11px] font-semibold text-[var(--accent-contrast)] shrink-0">
                                    {activeClient.name?.[0]?.toUpperCase() || "C"}
                                </span>
                            )}
                            <div className="min-w-0">
                                <p className="kicker !text-[9px]">scope</p>
                                <p className="text-[12.5px] font-medium text-[var(--text-primary)] truncate group-hover:text-[var(--accent)] transition-colors">
                                    {activeClient.name}
                                </p>
                            </div>
                        </Link>
                    ) : (
                        <Link
                            href="/dashboard/compliance/clients"
                            className="rounded-lg border border-dashed border-[var(--border-emphasis)] px-3 py-2.5 flex items-center gap-2.5 hover:border-[var(--accent-edge)] transition-colors"
                        >
                            <span className="w-7 h-7 rounded-md bg-[var(--bg-muted)] flex items-center justify-center font-mono text-[11px] text-[var(--text-subtle)] shrink-0">
                                ?
                            </span>
                            <div className="min-w-0">
                                <p className="kicker !text-[9px]">scope</p>
                                <p className="text-[12.5px] text-[var(--text-muted)] truncate">
                                    Select a client
                                </p>
                            </div>
                        </Link>
                    )}
                </div>

                {/* Nav (scrollable when long) */}
                <nav className="flex-1 px-3 py-4 overflow-y-auto">
                    {visibleGroups.map((group, gi) => (
                        <div key={group.label} className={gi === 0 ? "" : "mt-6"}>
                            <div className="flex items-center gap-2 px-2 mb-1.5">
                                <h2 className="kicker !text-[9.5px] shrink-0">
                                    {group.label}
                                </h2>
                                <span className="h-px flex-1 bg-[var(--border-subtle)]" aria-hidden />
                            </div>
                            <ul>
                                {group.items.map((item) => {
                                    navIndex += 1;
                                    const idx = String(navIndex).padStart(2, "0");
                                    const isActive = isItemActive(item.href);
                                    const Icon = item.icon;
                                    return (
                                        <li key={item.href}>
                                            <Link
                                                href={item.href}
                                                onMouseEnter={prefetchByHref[item.href]}
                                                onFocus={prefetchByHref[item.href]}
                                                className={`
                                                    relative flex items-center gap-2.5 pl-3 pr-2 py-[7px] rounded-[4px]
                                                    text-[13px] cursor-pointer
                                                    transition-colors duration-150
                                                    ${
                                                        isActive
                                                            ? "text-[var(--accent)] bg-[var(--accent-soft)]"
                                                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                                                    }
                                                `}
                                            >
                                                {isActive && (
                                                    <span
                                                        className="absolute left-0 top-[6px] bottom-[6px] w-[2px] rounded-r bg-[var(--accent)]"
                                                        aria-hidden
                                                    />
                                                )}
                                                <Icon className="w-[15px] h-[15px] shrink-0" />
                                                <span className="truncate flex-1">{item.label}</span>
                                                <span
                                                    className={`font-mono text-[9px] tracking-[0.1em] ${
                                                        isActive
                                                            ? "text-[var(--accent)]/70"
                                                            : "text-[var(--text-disabled)]"
                                                    }`}
                                                    aria-hidden
                                                >
                                                    {idx}
                                                </span>
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    ))}
                </nav>

                {/* User cluster — popover with Profile / Admin / Sign out */}
                <div className="border-t border-[var(--border-subtle)] p-3 shrink-0">
                    <UserMenu
                        user={user}
                        onSignOut={async () => {
                            await logout();
                            router.push("/login");
                        }}
                    />
                </div>
            </aside>

            <main className={`flex-1 min-w-0 ${MAIN_ML} ml-0 mt-14 md:mt-0`}>
                {/* Desktop topbar — breadcrumbs + global search + theme */}
                <div className="hidden md:flex sticky top-0 z-30 h-12 px-6 lg:px-10 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-page)]/85 backdrop-blur">
                    <Breadcrumbs pathname={pathname} />
                    <div className="flex items-center gap-3 shrink-0 ml-auto">
                        <button
                            onClick={() => window.dispatchEvent(new Event("command-palette:open"))}
                            className="flex items-center gap-2 h-8 pl-3 pr-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[12px] text-[var(--text-subtle)] hover:border-[var(--accent-edge)] hover:text-[var(--text-muted)] transition-colors cursor-pointer w-64 justify-between"
                            aria-label="Open command palette"
                        >
                            <span className="flex items-center gap-2 min-w-0">
                                <FiSearch className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">Search or ask anything…</span>
                            </span>
                            <kbd className="h-5 px-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-muted)] text-[10px] font-mono">
                                ⌘K
                            </kbd>
                        </button>
                        <ThemeToggle />
                    </div>
                </div>
                <div className="p-6 md:p-10 md:pb-16">
                    <div className="max-w-7xl mx-auto">{children}</div>
                </div>
            </main>

            {/* Statusline — pinned bottom rail (desktop) */}
            <div
                className={`hidden md:flex statusline fixed bottom-0 ${MAIN_ML} left-0 right-0 h-7 px-6 lg:px-10 items-center justify-between gap-4 border-t border-[var(--border-subtle)] bg-[var(--bg-page)]/90 backdrop-blur z-30`}
                role="contentinfo"
            >
                <div className="flex items-center gap-4 min-w-0">
                    <span className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[var(--success)]">●</span>
                        operational
                    </span>
                    <span className="truncate">
                        scope: <span className="text-[var(--text-muted)]">{scopeLabel}</span>
                    </span>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                    <StatusClock />
                    <span>
                        finance<span className="text-[var(--accent)]">/</span>os v2
                    </span>
                </div>
            </div>

            {/* Global AI surfaces — persist across every dashboard route. */}
            <CommandPalette />
            <CopilotPanel />
        </div>
    );
}
