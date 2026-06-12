"use client";

import type { AxiosRequestConfig } from "axios";
import api from "@/lib/api";
import { useCurrentClient } from "@/stores/currentClientStore";

/** Copilot / agents / graph / workflows / unified-search client.
 *  Same X-Client-Id tenant convention as lib/api/ai.ts. */

function tenantHeaders(): Record<string, string> {
    const { activeClientId, crossClientMode } = useCurrentClient.getState();
    if (crossClientMode) return { "X-Client-Id": "*" };
    if (activeClientId !== null) return { "X-Client-Id": String(activeClientId) };
    return {};
}

function withTenant(extra: AxiosRequestConfig = {}): AxiosRequestConfig {
    return { ...extra, headers: { ...(extra.headers ?? {}), ...tenantHeaders() } };
}

export type CopilotRole = "user" | "assistant";

export interface CopilotMessage {
    role: CopilotRole;
    content: string;
}

export interface CopilotCitation {
    type: "notice" | "document" | string;
    id: number;
    label: string;
}

export interface CopilotToolCall {
    tool: string;
    args: Record<string, unknown>;
    ok: boolean;
}

export interface CopilotChatResponse {
    answer: string;
    citations: CopilotCitation[];
    tool_trace: CopilotToolCall[];
    agent: string;
    out_of_scope: boolean;
    steps: number;
}

export interface AgentInfo {
    key: string;
    title: string;
    tagline: string;
    tools: string[];
    suggested_prompts: string[];
}

export interface SearchHit {
    entity_type: "notice" | "document";
    entity_id: number;
    rank: number;
    title: string;
    snippet: string;
    metadata: Record<string, unknown>;
}

export interface UnifiedSearchResponse {
    items: SearchHit[];
    query: string;
    page: number;
    page_size: number;
    backend: string;
    mode: string;
}

export interface GraphNode {
    id: string;
    type: "client" | "notice" | "document" | "authority" | "user";
    label: string;
    meta: Record<string, unknown>;
}

export interface GraphEdge {
    source: string;
    target: string;
    type: string;
}

export interface GraphResponse {
    nodes: GraphNode[];
    edges: GraphEdge[];
    counts: { notices: number; nodes: number; edges: number };
}

export interface WorkflowRule {
    id: number;
    client_id: number | null;
    name: string;
    description: string | null;
    trigger: "notice_created" | "notice_status_changed" | "deadline_within";
    conditions: Record<string, unknown>;
    actions: Array<Record<string, unknown>>;
    enabled: boolean;
    created_by_user_id: number | null;
    last_run_at: string | null;
    created_at: string;
}

export interface WorkflowRun {
    id: number;
    rule_id: number;
    notice_id: number | null;
    trigger: string;
    status: "completed" | "partial" | "failed";
    result: { actions?: Array<{ type: string; ok: boolean; detail: string }> } | null;
    error: string | null;
    created_at: string;
}

export type WorkflowRuleInput = Omit<
    WorkflowRule,
    "id" | "created_by_user_id" | "last_run_at" | "created_at"
>;

export interface NoticeBrief {
    id: number;
    notice_number: string;
    authority: string;
    status: string;
    risk_tier: string | null;
    response_deadline: string | null;
    days_left: number | null;
    overdue: boolean;
    total_liability: string | null;
}

export interface CommandCenterData {
    as_of: string;
    open_total: number;
    counts: {
        by_status: Record<string, number>;
        by_risk_tier: Record<string, number>;
        by_authority: Record<string, number>;
    };
    pipeline: Array<{ status: string; count: number }>;
    deadlines: {
        overdue: number;
        next_7: number;
        next_30: number;
        urgent: NoticeBrief[];
    };
    exposure: { total: string; by_authority: Record<string, string> };
    recent: NoticeBrief[];
}

export const copilotApi = {
    commandCenter: () =>
        api.get<CommandCenterData>("/compliance/command-center", withTenant()),

    listAgents: () =>
        api.get<AgentInfo[]>("/compliance/copilot/agents", withTenant()),

    chat: (messages: CopilotMessage[], agent?: string) =>
        api.post<CopilotChatResponse>(
            "/compliance/copilot/chat",
            { messages, agent },
            withTenant(),
        ),

    searchUnified: (q: string, mode: "keyword" | "semantic" | "hybrid" = "hybrid") =>
        api.get<UnifiedSearchResponse>("/compliance/search/unified", {
            ...withTenant(),
            params: { q, mode, page_size: 8 },
        }),

    graph: (maxNotices = 200) =>
        api.get<GraphResponse>("/compliance/graph", {
            ...withTenant(),
            params: { max_notices: maxNotices },
        }),

    listWorkflows: () =>
        api.get<WorkflowRule[]>("/compliance/workflows", withTenant()),

    createWorkflow: (payload: Partial<WorkflowRuleInput>) =>
        api.post<WorkflowRule>("/compliance/workflows", payload, withTenant()),

    updateWorkflow: (id: number, payload: Partial<WorkflowRuleInput>) =>
        api.patch<WorkflowRule>(`/compliance/workflows/${id}`, payload, withTenant()),

    deleteWorkflow: (id: number) =>
        api.delete(`/compliance/workflows/${id}`, withTenant()),

    listWorkflowRuns: (ruleId?: number) =>
        api.get<WorkflowRun[]>("/compliance/workflows/runs", {
            ...withTenant(),
            params: ruleId ? { rule_id: ruleId } : {},
        }),
};
