"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { FiGitBranch, FiInfo, FiRefreshCw } from "react-icons/fi";
import { copilotApi, type GraphNode, type GraphResponse } from "@/lib/api/copilot";
import { LoadingSpinner } from "@/components";

/** Knowledge graph view — zero-dependency force-directed layout.
 *
 * A small velocity-Verlet simulation (repulsion + springs + centering)
 * computed up front, rendered as SVG. ~300 nodes stays well under a frame
 * budget; beyond that the API caps the projection server-side.
 */

interface SimNode extends GraphNode {
    x: number;
    y: number;
    vx: number;
    vy: number;
}

const NODE_STYLE: Record<string, { r: number; fill: string }> = {
    client: { r: 16, fill: "var(--accent)" },
    authority: { r: 13, fill: "var(--info)" },
    notice: { r: 8, fill: "var(--warning)" },
    document: { r: 6, fill: "var(--success)" },
    user: { r: 10, fill: "var(--danger)" },
};

const RISK_RING: Record<string, string> = {
    critical: "var(--danger)",
    high: "var(--warning)",
};

function runSimulation(data: GraphResponse, width: number, height: number): SimNode[] {
    // deterministic seeding (golden-angle spiral) — no Math.random, so the
    // same graph always lands in the same shape
    const nodes: SimNode[] = data.nodes.map((n, i) => {
        const angle = i * 2.39996;
        const radius = 24 * Math.sqrt(i + 1);
        return {
            ...n,
            x: width / 2 + radius * Math.cos(angle),
            y: height / 2 + radius * Math.sin(angle),
            vx: 0,
            vy: 0,
        };
    });
    const index = new Map(nodes.map((n) => [n.id, n]));
    const edges = data.edges
        .map((e) => ({ s: index.get(e.source), t: index.get(e.target) }))
        .filter((e): e is { s: SimNode; t: SimNode } => Boolean(e.s && e.t));

    const REPULSION = 2600;
    const SPRING = 0.025;
    const SPRING_LEN = 70;
    const CENTER = 0.012;
    const DAMPING = 0.85;

    for (let tick = 0; tick < 260; tick++) {
        for (let i = 0; i < nodes.length; i++) {
            const a = nodes[i];
            for (let j = i + 1; j < nodes.length; j++) {
                const b = nodes[j];
                let dx = a.x - b.x;
                let dy = a.y - b.y;
                let d2 = dx * dx + dy * dy;
                if (d2 < 1) {
                    // coincident nodes: deterministic nudge
                    dx = 0.5;
                    dy = 0.5;
                    d2 = 0.5;
                }
                if (d2 > 90_000) continue; // cutoff: far pairs barely interact
                const force = REPULSION / d2;
                const dist = Math.sqrt(d2);
                const fx = (dx / dist) * force;
                const fy = (dy / dist) * force;
                a.vx += fx;
                a.vy += fy;
                b.vx -= fx;
                b.vy -= fy;
            }
        }
        for (const { s, t } of edges) {
            const dx = t.x - s.x;
            const dy = t.y - s.y;
            const dist = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
            const force = SPRING * (dist - SPRING_LEN);
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            s.vx += fx;
            s.vy += fy;
            t.vx -= fx;
            t.vy -= fy;
        }
        for (const n of nodes) {
            n.vx += (width / 2 - n.x) * CENTER;
            n.vy += (height / 2 - n.y) * CENTER;
            n.vx *= DAMPING;
            n.vy *= DAMPING;
            n.x += n.vx;
            n.y += n.vy;
        }
    }
    return nodes;
}

export default function KnowledgeGraphPage() {
    const router = useRouter();
    const [selected, setSelected] = useState<SimNode | null>(null);
    const [hovered, setHovered] = useState<string | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ width: 1100, height: 640 });

    useEffect(() => {
        const measure = () => {
            const el = containerRef.current;
            if (el) setSize({ width: el.clientWidth, height: Math.max(560, window.innerHeight - 280) });
        };
        measure();
        window.addEventListener("resize", measure);
        return () => window.removeEventListener("resize", measure);
    }, []);

    const { data, isLoading, isError, refetch, isFetching } = useQuery({
        queryKey: ["knowledge-graph"],
        queryFn: () => copilotApi.graph(200).then((r) => r.data),
        staleTime: 120_000,
    });

    const nodes = useMemo(
        () => (data ? runSimulation(data, size.width, size.height) : []),
        [data, size.width, size.height],
    );
    const nodeIndex = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

    const neighborIds = useMemo(() => {
        if (!data || !hovered) return null;
        const ids = new Set<string>([hovered]);
        for (const e of data.edges) {
            if (e.source === hovered) ids.add(e.target);
            if (e.target === hovered) ids.add(e.source);
        }
        return ids;
    }, [data, hovered]);

    const openNode = (n: SimNode) => {
        if (n.type === "notice") router.push(`/dashboard/compliance/notices/${n.id.split(":")[1]}`);
        else if (n.type === "document") router.push(`/dashboard/documents/${n.id.split(":")[1]}`);
        else setSelected(n);
    };

    return (
        <div className="rise-in">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <p className="microtype">Intelligence</p>
                    <h1 className="font-display text-[28px] mt-1 flex items-center gap-2.5">
                        <FiGitBranch className="w-6 h-6 text-[var(--accent)]" />
                        Knowledge graph
                    </h1>
                    <p className="text-[13px] text-[var(--text-muted)] mt-1">
                        How your clients, notices, authorities, documents and owners connect.
                        Click a notice or document to open it.
                    </p>
                </div>
                <button
                    onClick={() => refetch()}
                    className="flex items-center gap-2 h-8 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[12.5px] text-[var(--text-muted)] hover:border-[var(--accent-edge)] transition-colors cursor-pointer"
                >
                    <FiRefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
                    Refresh
                </button>
            </div>

            {/* Legend */}
            <div className="mt-4 flex flex-wrap gap-4">
                {Object.entries(NODE_STYLE).map(([type, s]) => (
                    <span key={type} className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] capitalize">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: s.fill }} />
                        {type}
                    </span>
                ))}
            </div>

            <div ref={containerRef} className="surface-card mt-4 overflow-hidden relative">
                {isLoading && (
                    <div className="h-[560px] flex items-center justify-center">
                        <LoadingSpinner />
                    </div>
                )}
                {isError && (
                    <div className="h-[560px] flex flex-col items-center justify-center gap-2 text-[var(--text-muted)] text-[13px]">
                        <FiInfo className="w-5 h-5" />
                        Could not load the graph. Try refreshing.
                    </div>
                )}
                {data && nodes.length === 0 && !isLoading && (
                    <div className="h-[560px] flex flex-col items-center justify-center gap-2 text-[var(--text-muted)] text-[13px]">
                        <FiGitBranch className="w-5 h-5" />
                        No graph yet — create a notice or upload a document to begin.
                    </div>
                )}
                {nodes.length > 0 && (
                    <svg
                        width="100%"
                        height={size.height}
                        viewBox={`0 0 ${size.width} ${size.height}`}
                        role="img"
                        aria-label="Knowledge graph"
                    >
                        {data!.edges.map((e, i) => {
                            const s = nodeIndex.get(e.source);
                            const t = nodeIndex.get(e.target);
                            if (!s || !t) return null;
                            const dimmed = neighborIds && !(neighborIds.has(e.source) && neighborIds.has(e.target));
                            return (
                                <line
                                    key={i}
                                    x1={s.x}
                                    y1={s.y}
                                    x2={t.x}
                                    y2={t.y}
                                    stroke="var(--border-emphasis)"
                                    strokeOpacity={dimmed ? 0.15 : 0.55}
                                    strokeWidth={1}
                                />
                            );
                        })}
                        {nodes.map((n) => {
                            const style = NODE_STYLE[n.type] ?? NODE_STYLE.notice;
                            const dimmed = neighborIds && !neighborIds.has(n.id);
                            const risk = (n.meta?.risk_tier as string) || "";
                            const showLabel =
                                n.type === "client" || n.type === "authority" || n.type === "user" || hovered === n.id;
                            return (
                                <g
                                    key={n.id}
                                    transform={`translate(${n.x},${n.y})`}
                                    opacity={dimmed ? 0.25 : 1}
                                    onMouseEnter={() => setHovered(n.id)}
                                    onMouseLeave={() => setHovered(null)}
                                    onClick={() => openNode(n)}
                                    style={{ cursor: "pointer", transition: "opacity 150ms ease" }}
                                >
                                    {RISK_RING[risk] && (
                                        <circle r={style.r + 3.5} fill="none" stroke={RISK_RING[risk]} strokeWidth={1.5} strokeOpacity={0.8} />
                                    )}
                                    <circle r={style.r} fill={style.fill} fillOpacity={0.9} />
                                    {showLabel && (
                                        <text
                                            y={-style.r - 6}
                                            textAnchor="middle"
                                            fontSize={11}
                                            fill="var(--text-secondary)"
                                            style={{ fontFamily: "var(--font-sans)", pointerEvents: "none" }}
                                        >
                                            {n.label.length > 26 ? `${n.label.slice(0, 25)}…` : n.label}
                                        </text>
                                    )}
                                </g>
                            );
                        })}
                    </svg>
                )}

                {selected && (
                    <div className="absolute top-3 right-3 surface-card !bg-[var(--bg-surface)] p-3 w-60">
                        <p className="microtype">{selected.type}</p>
                        <p className="text-[13.5px] font-semibold mt-1 break-words">{selected.label}</p>
                        {Object.entries(selected.meta ?? {})
                            .filter(([, v]) => v)
                            .map(([k, v]) => (
                                <p key={k} className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                                    {k}: {String(v)}
                                </p>
                            ))}
                        <button
                            onClick={() => setSelected(null)}
                            className="mt-2 text-[11px] text-[var(--accent)] cursor-pointer"
                        >
                            Close
                        </button>
                    </div>
                )}
            </div>

            {data && (
                <p className="mt-3 text-[11.5px] text-[var(--text-subtle)]">
                    {data.counts.nodes} nodes · {data.counts.edges} edges across the {data.counts.notices} most
                    recent notices in scope. Hover to isolate a neighborhood.
                </p>
            )}
        </div>
    );
}
