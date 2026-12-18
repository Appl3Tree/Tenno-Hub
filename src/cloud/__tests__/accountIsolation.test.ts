import { afterEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
    callback: undefined as undefined | ((user: { uid: string } | null) => void),
    load: vi.fn(), save: vi.fn(), unsubscribe: vi.fn(),
}));
vi.mock("../cloudConfig", () => ({ cloudConfigured: true }));
vi.mock("../firebaseRuntime", () => ({
    subscribeAuth: (callback: typeof mock.callback) => { mock.callback = callback; return mock.unsubscribe; },
    loadCloud: mock.load, saveCloud: mock.save,
    CloudConflictError: class extends Error {},
}));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); mock.callback = undefined; });

describe("authenticated account isolation", () => {
    it("ignores stale cloud responses across account changes and restores the guest", async () => {
        const storage = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => { storage.set(key, value); },
            removeItem: (key: string) => { storage.delete(key); },
        });
        vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
        const { makeDefaultState } = await import("../../store/progressPack");
        const { useTrackerStore } = await import("../../store/store");
        const { getStorageScope, writeScopedState } = await import("../../store/scopedStorage");
        const guest = makeDefaultState(); guest.inventory.credits = 10;
        writeScopedState(null, guest);
        const a = makeDefaultState(); a.inventory.credits = 20;
        const b = makeDefaultState(); b.inventory.credits = 30;
        let resolveA: (value: unknown) => void = () => {};
        mock.load.mockImplementation((uid: string) => uid === "account-a"
            ? new Promise(resolve => { resolveA = resolve; }) : Promise.resolve({ revision: 2, state: b }));
        const { cloudSync } = await import("../cloudSync");
        const stop = cloudSync.start();
        try {
            await vi.waitFor(() => expect(mock.callback).toBeDefined());
            mock.callback!({ uid: "account-a" });
            mock.callback!({ uid: "account-b" });
            await vi.waitFor(() => expect(getStorageScope()).toBe("account-b"));
            expect(useTrackerStore.getState().state.inventory.credits).toBe(30);
            resolveA({ revision: 1, state: a });
            await Promise.resolve(); await Promise.resolve();
            expect(getStorageScope()).toBe("account-b");
            expect(useTrackerStore.getState().state.inventory.credits).toBe(30);
            mock.callback!(null);
            await vi.waitFor(() => expect(getStorageScope()).toBeNull());
            expect(useTrackerStore.getState().state.inventory.credits).toBe(10);
        } finally { stop(); }
    });
});
