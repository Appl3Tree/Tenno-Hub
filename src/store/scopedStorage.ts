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
        return migrateToUserStateV2(parsed.state ?? parsed);
    } catch { return null; }
}

export function writeScopedState(uid: string | null, state: UserStateV2) {
    localStorage.setItem(storageKey(uid), JSON.stringify({ state, version: PERSIST_VERSION }));
}
