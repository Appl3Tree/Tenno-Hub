import type { CodexReleaseFilter } from "./releaseVersion";

export const CODEX_HANDOFF_STORAGE_KEY = "tnh.codex.handoffContext";
export const CODEX_RETURN_RESTORE_STORAGE_KEY = "tnh.codex.returnRestorePending";

export interface CodexHandoffContext {
    codexHash: string;
    summaryLabel: string;
    query: string;
    releaseFilter: CodexReleaseFilter;
}

export function saveCodexHandoffContext(ctx: CodexHandoffContext | null): void {
    if (typeof window === "undefined") return;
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

export function readCodexHandoffContext(): CodexHandoffContext | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = window.sessionStorage.getItem(CODEX_HANDOFF_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<CodexHandoffContext>;
        if (typeof parsed.codexHash !== "string" || !parsed.codexHash.startsWith("#/codex")) return null;
        return {
            codexHash: parsed.codexHash,
            summaryLabel: typeof parsed.summaryLabel === "string" ? parsed.summaryLabel : "Codex",
            query: typeof parsed.query === "string" ? parsed.query : "",
            releaseFilter: parsed.releaseFilter && typeof parsed.releaseFilter === "object"
                ? parsed.releaseFilter
                : { mode: "any" },
        };
    } catch {
        return null;
    }
}
