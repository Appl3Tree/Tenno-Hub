import { PERSIST_KEY, PERSIST_VERSION } from "./persistence";
import { migrateToUserStateV2 } from "./migrations";
import type { UserStateV2 } from "../domain/models/userState";

let currentUid: string | null = null;

export function setStorageScope(uid: string | null) { currentUid = uid; }
export function getStorageScope() { return currentUid; }
export function storageKey(uid: string | null) {
    return uid ? `${PERSIST_KEY}_user_${encodeURIComponent(uid)}` : PERSIST_KEY;
}

export const scopedStorage = {
    getItem: (name: string) => localStorage.getItem(name === PERSIST_KEY ? storageKey(currentUid) : name),
    setItem: (_name: string, value: string) => localStorage.setItem(storageKey(currentUid), value),
    removeItem: (name: string) => localStorage.removeItem(name === PERSIST_KEY ? storageKey(currentUid) : name),
};

export function readScopedState(uid: string | null): UserStateV2 | null {
    try {
        const raw = localStorage.getItem(storageKey(uid));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        // Zustand persists the store as { state: { state: profile }, version }.
        // Older exports and caches may contain { state: profile } or a raw profile.
        const store = parsed?.state ?? parsed;
        const profile = store?.state ?? store;
        if (!profile || typeof profile !== "object" || !profile.meta) return null;
        if (profile.meta.schemaVersion === 2 &&
            (!profile.player || typeof profile.player.platform !== "string" ||
                typeof profile.player.displayName !== "string" ||
                !(profile.player.masteryRank === null || typeof profile.player.masteryRank === "number") ||
                typeof profile.ui?.activePage !== "string" ||
                !profile.prereqs?.completed || typeof profile.prereqs.completed !== "object")) return null;
        return migrateToUserStateV2(profile);
    } catch { return null; }
}

export function writeScopedState(uid: string | null, state: UserStateV2) {
    localStorage.setItem(storageKey(uid), JSON.stringify({ state: { state }, version: PERSIST_VERSION }));
}
