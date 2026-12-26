import { PERSIST_KEY } from "./persistence";

type StorageScopeListener = (uid: string | null, epoch: number) => void;

let currentUid: string | null = null;
let scopeEpoch = 0;
const scopeListeners = new Set<StorageScopeListener>();

export function setStorageScope(uid: string | null) {
    if (uid === currentUid) return;
    currentUid = uid;
    invalidateProfileSession();
}

export function invalidateProfileSession(): void {
    scopeEpoch += 1;
    for (const listener of scopeListeners) listener(currentUid, scopeEpoch);
}

export function getStorageScope() { return currentUid; }
export function getStorageScopeEpoch() { return scopeEpoch; }

export function subscribeStorageScope(listener: StorageScopeListener): () => void {
    scopeListeners.add(listener);
    return () => {
        scopeListeners.delete(listener);
    };
}

export function storageKey(uid: string | null) {
    return uid ? `${PERSIST_KEY}_user_${encodeURIComponent(uid)}` : PERSIST_KEY;
}

export function scopedBackupKey(baseKey: string, uid: string | null = currentUid): string {
    return uid ? `${baseKey}_user_${encodeURIComponent(uid)}` : baseKey;
}

export function removeScopedBackupKeys(uid: string | null = currentUid): void {
    if (typeof localStorage === "undefined") return;
    const keys = [
        scopedBackupKey("wfpt_pre_reset_backup_v2", uid),
        scopedBackupKey(`${PERSIST_KEY}_premigration_backup`, uid),
    ];
    for (const key of keys) {
        try {
            localStorage.removeItem(key);
        } catch {
            // Ignore storage errors.
        }
    }
}

/**
 * Clears all Tenno-Hub persisted storage on this browser across guest and
 * signed-in scopes (progress, backups, Drive metadata, and app preferences).
 */
export function clearAllTennoHubDeviceStorage(): boolean {
    try {
        for (const storage of [localStorage, sessionStorage]) {
            for (let i = storage.length - 1; i >= 0; i--) {
                const key = storage.key(i);
                if (key && /^(wfpt_|wft_|tnh\.|tenno[_-]hub[._:-])/.test(key)) storage.removeItem(key);
            }
        }
        invalidateProfileSession();
        return true;
    } catch {
        return false;
    }
}

export const scopedStorage = {
    getItem: (name: string) => localStorage.getItem(name === PERSIST_KEY ? storageKey(currentUid) : name),
    setItem: (_name: string, value: string) => localStorage.setItem(storageKey(currentUid), value),
    removeItem: (name: string) => localStorage.removeItem(name === PERSIST_KEY ? storageKey(currentUid) : name),
};
