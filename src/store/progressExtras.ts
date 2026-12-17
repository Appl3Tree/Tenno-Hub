import { useTrackerStore } from "./store";
import { getStorageScope } from "./scopedStorage";

function isProgressKey(key: string) {
    return key === "wfpt:resetChecklist" || key.startsWith("wfpt:syndicateOwned:") || key.startsWith("wfpt:syndicateRankChecklist:");
}
export function readProgressExtra(key: string): string | null {
    if (!isProgressKey(key)) return null;
    const stored = useTrackerStore.getState().state.progressExtras?.[key];
    if (stored !== undefined) return stored;
    try { return getStorageScope() ? null : localStorage.getItem(key); } catch { return null; }
}
export function writeProgressExtra(key: string, value: string) {
    if (isProgressKey(key)) useTrackerStore.getState().setProgressExtra(key, value);
}
export function collectLegacyProgressExtras(existing: Record<string, string> = {}) {
    const result = { ...existing };
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && isProgressKey(key) && result[key] === undefined) {
                const value = localStorage.getItem(key);
                if (value !== null) result[key] = value;
            }
        }
    } catch { /* Browser storage may be unavailable. */ }
    return result;
}
