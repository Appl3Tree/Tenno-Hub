import type { CodexReleaseFilter } from "./releaseVersion";

export const CODEX_HANDOFF_STORAGE_KEY = "tnh.codex.handoffContext";
export const CODEX_RETURN_RESTORE_STORAGE_KEY = "tnh.codex.returnRestorePending";

export interface CodexHandoffContext {
    codexHash: string;
    summaryLabel: string;
    query: string;
    releaseFilter: CodexReleaseFilter;
}

function parseCodexHandoffPayload(raw: unknown): CodexHandoffContext | null {
    if (!raw || typeof raw !== "object") return null;
    const parsed = raw as Partial<CodexHandoffContext>;
    if (typeof parsed.codexHash !== "string" || !parsed.codexHash.startsWith("#/codex")) return null;
    return {
        codexHash: parsed.codexHash,
        summaryLabel: typeof parsed.summaryLabel === "string" ? parsed.summaryLabel : "Codex",
        query: typeof parsed.query === "string" ? parsed.query : "",
        releaseFilter: parsed.releaseFilter && typeof parsed.releaseFilter === "object"
            ? parsed.releaseFilter
            : { mode: "any" },
    };
}

export function saveCodexHandoffContext(ctx: CodexHandoffContext | null): void {
    if (typeof window === "undefined") return;
    try {
        const current = window.history.state && typeof window.history.state === "object"
            ? (window.history.state as Record<string, unknown>)
            : {};
        window.history.replaceState(
            {
                ...current,
                tennoHubCodexHandoff: ctx,
                ...(ctx ? { tennoHubHandoffHash: ctx.codexHash } : {}),
            },
            "",
        );
    } catch {
        // Ignore history.state errors on opaque origins
    }
    try {
        if (!ctx) window.sessionStorage.removeItem(CODEX_HANDOFF_STORAGE_KEY);
        else window.sessionStorage.setItem(CODEX_HANDOFF_STORAGE_KEY, JSON.stringify(ctx));
    } catch {
        // Ignore storage errors
    }
}

export function markCodexReturnRestorePending(): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.setItem(CODEX_RETURN_RESTORE_STORAGE_KEY, "1");
    } catch {
        // Ignore storage errors
    }
}

export function isCodexReturnRestorePending(): boolean {
    if (typeof window === "undefined") return false;
    try {
        return window.sessionStorage.getItem(CODEX_RETURN_RESTORE_STORAGE_KEY) === "1";
    } catch {
        return false;
    }
}

export function clearCodexReturnRestorePending(): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.removeItem(CODEX_RETURN_RESTORE_STORAGE_KEY);
    } catch {
        // Ignore storage errors
    }
}

export function readCodexHandoffContext(historyState?: unknown): CodexHandoffContext | null {
    if (typeof window === "undefined" && historyState === undefined) return null;
    const state = historyState !== undefined ? historyState : window.history.state;
    if (state && typeof state === "object" && "tennoHubCodexHandoff" in state) {
        const fromHistory = parseCodexHandoffPayload((state as { tennoHubCodexHandoff?: unknown }).tennoHubCodexHandoff);
        if (fromHistory) return fromHistory;
    }
    if (typeof window === "undefined") return null;
    try {
        const raw = window.sessionStorage.getItem(CODEX_HANDOFF_STORAGE_KEY);
        if (!raw) return null;
        return parseCodexHandoffPayload(JSON.parse(raw));
    } catch {
        return null;
    }
}
