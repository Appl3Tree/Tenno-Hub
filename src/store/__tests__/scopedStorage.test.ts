import { afterEach, describe, expect, it, vi } from "vitest";
import { PR } from "../../domain/ids/prereqIds";
import { makeDefaultState } from "../progressPack";
import { PERSIST_KEY, PERSIST_VERSION } from "../persistence";
import { getStorageScope, readScopedState, scopedStorage, setStorageScope, storageKey, writeScopedState } from "../scopedStorage";
import { clearAllTennoHubDeviceStorage, removeScopedBackupKeys, scopedBackupKey } from "../scopedStorageCore";

function installStorage() {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        get length() { return values.size; },
        key: (i: number) => Array.from(values.keys())[i] ?? null,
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
    it("reads the actual Zustand envelope without replacing guest or pending account progress", () => {
        const values = installStorage();
        const profile = makeDefaultState();
        profile.player.accountId = "synthetic-warframe-id";
        profile.player.displayName = "Tenno";
        profile.player.masteryRank = 25;
        profile.inventory.credits = 12345;
        profile.inventory.counts["items:/Lotus/Test"] = 7;
        for (const uid of [null, "account-a"]) {
            values.set(storageKey(uid), JSON.stringify({ state: { state: profile }, version: PERSIST_VERSION }));
            const restored = readScopedState(uid);
            expect(restored?.player).toMatchObject({ accountId: "synthetic-warframe-id", displayName: "Tenno", masteryRank: 25 });
            expect(restored?.inventory.credits).toBe(12345);
            expect(restored?.inventory.counts["items:/Lotus/Test"]).toBe(7);
        }
        writeScopedState("account-b", profile);
        expect(JSON.parse(values.get(storageKey("account-b"))!).state.state.player.accountId).toBe("synthetic-warframe-id");
        expect(readScopedState("account-b")?.player.masteryRank).toBe(25);
    });

    it("preserves a legacy guest save when startup navigates and cloud activation changes the storage scope", async () => {
        const values = installStorage();
        const { useTrackerStore } = await import("../store");
        const guest = makeDefaultState();
        guest.ui.activePage = "dashboard";
        guest.inventory = { ...guest.inventory, credits: 12345 };
        guest.prereqs.completed[PR.VORS_PRIZE] = true;
        const account = makeDefaultState();
        account.inventory = { ...account.inventory, credits: 67890 };
        values.set(PERSIST_KEY, JSON.stringify({ state: { state: guest }, version: PERSIST_VERSION - 1 }));
        writeScopedState("account-a", account);

        try {
            // App navigation may write immediately; cloud may switch storage scope on the same turn.
            const hydration = useTrackerStore.persist.rehydrate();
            useTrackerStore.getState().setActivePage("codex");
            expect(readScopedState(null)).toMatchObject({ ui: { activePage: "codex" }, inventory: { credits: 12345 } });
            expect(JSON.parse(values.get(PERSIST_KEY)!).state.state.prereqs.completed[PR.AWAKENING]).toBe(true);

            setStorageScope("account-a");
            useTrackerStore.setState({ state: readScopedState("account-a")! });
            await hydration;
            expect(useTrackerStore.getState().state.inventory.credits).toBe(67890);
            expect(readScopedState("account-a")?.inventory.credits).toBe(67890);
            expect(readScopedState(null)).toMatchObject({ ui: { activePage: "codex" }, inventory: { credits: 12345 } });
        } finally {
            setStorageScope(null);
            useTrackerStore.setState({ state: makeDefaultState() });
        }
    });

    it("rejects malformed profiles instead of migrating them into a blank profile", () => {
        const values = installStorage();
        values.set(storageKey(null), JSON.stringify({ state: { state: { meta: { schemaVersion: 2 } } }, version: PERSIST_VERSION }));
        expect(readScopedState(null)).toBeNull();
    });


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

    it("clears only the active backup on reset, then clears all app backups on explicit device clear", () => {
        const values = installStorage();
        vi.stubGlobal("sessionStorage", { length: 0 });
        const original = "wfpt_pre_reset_backup_v2";
        for (const uid of [null, "uid-a", "uid-b"]) values.set(scopedBackupKey(original, uid), "synthetic backup");
        values.set("another-app", "keep");
        setStorageScope("uid-a");
        removeScopedBackupKeys();
        expect(values.has(scopedBackupKey(original, "uid-a"))).toBe(false);
        expect(values.has(scopedBackupKey(original, "uid-b"))).toBe(true);
        expect(values.has(original)).toBe(true);
        setStorageScope(null);
        expect(clearAllTennoHubDeviceStorage()).toBe(true);
        expect([...values]).toEqual([["another-app", "keep"]]);
    });

    it("refuses an import if the signed-in scope changes while its parser loads", async () => {
        installStorage();
        const { useTrackerStore } = await import("../store");
        const state = makeDefaultState();
        useTrackerStore.setState({ state });
        try {
            setStorageScope("synthetic-a");
            const pending = useTrackerStore.getState().importProfileViewingDataJson(
                '{"Results":[{"DisplayName":"Other Tenno","PlayerLevel":18}]}',
                { expectedAccountId: "synthetic-id" },
            );
            setStorageScope("synthetic-b");
            expect(await pending).toMatchObject({ ok: false });
            expect(useTrackerStore.getState().state).toBe(state);
        } finally { useTrackerStore.setState({ state: makeDefaultState() }); }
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
