"use client";

import { create } from "zustand";

/** Cross-component bus: the command palette (and any page) can open the
 *  Copilot panel with a prefilled prompt and/or a specific agent. */
interface CopilotState {
    open: boolean;
    agent: string;
    pendingPrompt: string | null;
    openPanel: (opts?: { prompt?: string; agent?: string }) => void;
    closePanel: () => void;
    setAgent: (agent: string) => void;
    consumePendingPrompt: () => string | null;
}

export const useCopilot = create<CopilotState>((set, get) => ({
    open: false,
    agent: "copilot",
    pendingPrompt: null,
    openPanel: (opts) =>
        set((s) => ({
            open: true,
            agent: opts?.agent ?? s.agent,
            pendingPrompt: opts?.prompt ?? s.pendingPrompt,
        })),
    closePanel: () => set({ open: false }),
    setAgent: (agent) => set({ agent }),
    consumePendingPrompt: () => {
        const prompt = get().pendingPrompt;
        if (prompt !== null) set({ pendingPrompt: null });
        return prompt;
    },
}));
