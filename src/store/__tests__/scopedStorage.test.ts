import { afterEach, describe, expect, it, vi } from "vitest";
import { makeDefaultState } from "../progressPack";
import { PERSIST_KEY, PERSIST_VERSION } from "../persistence";
import { getStorageScope, readScopedState, scopedStorage, setStorageScope, storageKey } from "../scopedStorage";

function installStorage() {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
        removeItem: (key: string) => { values.delete(key); },
    });
    return values;
}

afterEach(() => {
    setStorageScope(null);
    vi.unstubAllGlobals();
});

describe("account storage scopes", () => {
    it("rejects an inventory from another account when only observation identity is present", async () => {
        installStorage();
        const { useTrackerStore } = await import("../store");
        const state = makeDefaultState();
        state.accountObservations = { source: "warframe-profile", importedAt: "2026-12-16T00:00:00.000Z", accountId: "synthetic-account-a" };
        useTrackerStore.setState({ state });
        try {
            const result = useTrackerStore.getState().applyAlecaFrameInventory(state.inventory, undefined, { accountId: "synthetic-account-b" });
            expect(result.ok).toBe(false);
            expect(useTrackerStore.getState().state.accountObservations?.accountId).toBe("synthetic-account-a");
        } finally { useTrackerStore.setState({ state: makeDefaultState() }); }
    });
    it("keeps guest and account progress separate across switches and rehydration", () => {
        installStorage();
        for (const [uid, credits] of [[null, 10], ["account-a", 20], ["account-b", 30]] as const) {
            setStorageScope(uid);
            const state = makeDefaultState();
            state.inventory.credits = credits;
            scopedStorage.setItem(PERSIST_KEY, JSON.stringify({ state, version: PERSIST_VERSION }));
        }
        for (const [uid, credits] of [[null, 10], ["account-a", 20], ["account-b", 30]] as const) {
            setStorageScope(uid);
            expect(getStorageScope()).toBe(uid);
            expect(readScopedState(uid)?.inventory.credits).toBe(credits);
            expect(JSON.parse(scopedStorage.getItem(PERSIST_KEY)!).state.inventory.credits).toBe(credits);
        }
    });

    it("removes only the selected account and tolerates malformed saved state", () => {
        const values = installStorage();
        values.set(storageKey(null), "invalid");
        values.set(storageKey("account-a"), "invalid");
        values.set(storageKey("account-b"), "invalid");
        setStorageScope("account-a");
        scopedStorage.removeItem(PERSIST_KEY);
        expect(values.has(storageKey("account-a"))).toBe(false);
        expect(values.has(storageKey("account-b"))).toBe(true);
        expect(values.has(storageKey(null))).toBe(true);
        expect(readScopedState("account-b")).toBeNull();
    });
});
