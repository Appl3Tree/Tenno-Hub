import { PERSIST_KEY } from "./persistence";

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
