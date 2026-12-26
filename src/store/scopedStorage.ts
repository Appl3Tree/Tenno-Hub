import { PERSIST_VERSION } from "./persistence";
import { migrateToUserStateV2 } from "./migrations";
import type { UserStateV2 } from "../domain/models/userState";
import { storageKey } from "./scopedStorageCore";

export { getStorageScope, scopedStorage, setStorageScope, storageKey } from "./scopedStorageCore";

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
