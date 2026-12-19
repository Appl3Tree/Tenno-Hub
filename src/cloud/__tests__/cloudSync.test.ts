import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CloudSync } from "../cloudSync";

type Profile = {
    meta: { schemaVersion: number };
    player: { displayName: string; masteryRank: number };
    inventory: { credits: number; counts: Record<string, number> };
    ui: { activePage: string };
};
type Snapshot = { state: Profile };
type Remote = { revision: number; state: Profile } | null;

const h = vi.hoisted(() => {
    const profile = (credits: number): Profile => ({
        meta: { schemaVersion: 2 },
        player: { displayName: "Tenno", masteryRank: 20 },
        inventory: { credits, counts: {} },
        ui: { activePage: "dashboard" },
    });
    return {
        profile,
        current: { state: profile(0) } as Snapshot,
        scope: null as string | null,
        records: new Map<string | null, Profile>(),
        storage: new Map<string, string>(),
        listeners: new Set<(next: Snapshot, previous: Snapshot) => void>(),
        auth: null as ((user: { uid: string } | null) => void) | null,
        load: vi.fn<(uid: string) => Promise<Remote>>(),
        save: vi.fn<(uid: string, state: Profile, revision: number) => Promise<number>>(),
    };
});

vi.mock("../cloudConfig", () => ({ cloudConfigured: true }));
vi.mock("../../store/store", () => ({
    useTrackerStore: {
        getState: () => h.current,
        setState: (next: Snapshot) => {
            const previous = h.current;
            h.current = next;
            h.records.set(h.scope, next.state);
            h.listeners.forEach(fn => fn(next, previous));
        },
        subscribe: (fn: (next: Snapshot, previous: Snapshot) => void) => {
            h.listeners.add(fn);
            return () => h.listeners.delete(fn);
        },
    },
}));
vi.mock("../../store/scopedStorage", () => ({
    storageKey: (uid: string | null) => uid ? "profile_" + uid : "profile",
    setStorageScope: (uid: string | null) => { h.scope = uid; },
    readScopedState: (uid: string | null) => h.records.get(uid) ?? null,
}));
vi.mock("../../store/progressPack", () => ({ makeDefaultState: () => h.profile(0) }));
vi.mock("../../store/progressExtras", () => ({ collectLegacyProgressExtras: () => ({}) }));
vi.mock("../firebaseRuntime", () => ({
    subscribeAuth: (callback: typeof h.auth) => {
        h.auth = callback;
        return () => { h.auth = null; };
    },
    loadCloud: h.load,
    saveCloud: h.save,
    CloudConflictError: class CloudConflictError extends Error {},
}));

function deferred() {
    let resolve!: (value: Remote) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<Remote>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
function editCredits(credits: number) {
    const previous = h.current;
    const next = { state: { ...previous.state, inventory: { ...previous.state.inventory, credits } } };
    h.current = next;
    h.records.set(h.scope, next.state);
    h.listeners.forEach(fn => fn(next, previous));
}
function seedAccount(uid: string, revision: number, credits: number) {
    h.records.set(uid, h.profile(credits));
    h.storage.set("profile_" + uid + "_sync", JSON.stringify({ revision, dirty: false }));
}
let stop: (() => void) | undefined;
async function startSync() {
    const sync = new CloudSync();
    stop = sync.start();
    await vi.waitFor(() => expect(h.auth).not.toBeNull());
    return sync;
}

beforeEach(() => {
    h.current = { state: h.profile(0) };
    h.scope = null;
    h.records.clear();
    h.storage.clear();
    h.listeners.clear();
    h.auth = null;
    h.load.mockReset();
    h.save.mockReset().mockImplementation(async (_uid, _state, revision) => revision + 1);
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => h.storage.get(key) ?? null,
        setItem: (key: string, value: string) => { h.storage.set(key, value); },
    });
    vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(() => {
    stop?.();
    stop = undefined;
    vi.unstubAllGlobals();
});

describe("nonblocking cloud refresh", () => {
    it("shows the cached account immediately and syncs edits only after checking the revision", async () => {
        seedAccount("a", 4, 100);
        const request = deferred();
        h.load.mockReturnValue(request.promise);
        const sync = await startSync();
        h.auth!({ uid: "a" });
        expect(sync.getSnapshot().phase).toBe("loading");
        expect(h.current.state.inventory.credits).toBe(100);
        expect(h.scope).toBe("a");
        editCredits(150);
        expect(await sync.flush()).toBe(false);
        expect(h.save).not.toHaveBeenCalled();
        request.resolve({ revision: 4, state: h.profile(100) });
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));
        expect(h.current.state.inventory.credits).toBe(150);
        expect(await sync.flush()).toBe(true);
        expect(h.save).toHaveBeenCalledWith("a", expect.objectContaining({ inventory: expect.objectContaining({ credits: 150 }) }), 4);
    });

    it("asks before replacing a newer cloud revision", async () => {
        seedAccount("a", 4, 100);
        const request = deferred();
        h.load.mockReturnValue(request.promise);
        const sync = await startSync();
        h.auth!({ uid: "a" });
        editCredits(150);
        request.resolve({ revision: 5, state: h.profile(200) });
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("choose"));
        expect(h.save).not.toHaveBeenCalled();
        sync.choose("cloud");
        expect(h.current.state.inventory.credits).toBe(200);
    });

    it("keeps cached edits through a failed load and retry", async () => {
        seedAccount("a", 4, 100);
        const request = deferred();
        h.load.mockReturnValueOnce(request.promise).mockResolvedValueOnce({ revision: 4, state: h.profile(100) });
        const sync = await startSync();
        h.auth!({ uid: "a" });
        editCredits(150);
        request.reject(new Error("offline"));
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("error"));
        expect(h.current.state.inventory.credits).toBe(150);
        sync.retry();
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));
        expect(h.current.state.inventory.credits).toBe(150);
        expect(await sync.flush()).toBe(true);
        expect(h.save).toHaveBeenCalledOnce();
    });

    it("preserves guest edits made before an account cache is available", async () => {
        const request = deferred();
        h.load.mockReturnValue(request.promise);
        const sync = await startSync();
        h.auth!({ uid: "a" });
        editCredits(25);
        request.resolve({ revision: 2, state: h.profile(200) });
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("choose"));
        expect(h.save).not.toHaveBeenCalled();
        sync.choose("local");
        expect(h.current.state.inventory.credits).toBe(25);
        expect(await sync.flush()).toBe(true);
        expect(h.save).toHaveBeenCalledWith("a", expect.objectContaining({ inventory: expect.objectContaining({ credits: 25 }) }), 2);
    });

    it("preserves guest edits made while offline and asks on reconnect", async () => {
        h.load.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ revision: 3, state: h.profile(200) });
        const sync = await startSync();
        h.auth!({ uid: "a" });
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("error"));
        editCredits(35);
        sync.retry();
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("choose"));
        expect(h.save).not.toHaveBeenCalled();
        sync.choose("local");
        expect(h.current.state.inventory.credits).toBe(35);
    });

    it("offers the cached account copy if the cloud profile is missing", async () => {
        seedAccount("a", 4, 100);
        h.load.mockResolvedValue(null);
        const sync = await startSync();
        h.auth!({ uid: "a" });
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("choose"));
        expect(h.save).not.toHaveBeenCalled();
        sync.choose("local");
        expect(h.current.state.inventory.credits).toBe(100);
        expect(await sync.flush()).toBe(true);
        expect(h.save).toHaveBeenCalledWith("a", expect.anything(), 0);
    });

    it("does not treat navigation during initial loading as a progress conflict", async () => {
        const sync = await startSync();
        const previous = h.current;
        const next = { state: { ...previous.state, ui: { activePage: "inventory" } } };
        h.current = next;
        h.listeners.forEach(fn => fn(next, previous));
        h.load.mockResolvedValue({ revision: 2, state: h.profile(200) });
        h.auth!({ uid: "a" });
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));
        expect(h.current.state.inventory.credits).toBe(200);
    });

    it("keeps navigation while applying newer cloud progress without a conflict", async () => {
        seedAccount("a", 4, 100);
        const request = deferred();
        h.load.mockReturnValue(request.promise);
        const sync = await startSync();
        h.auth!({ uid: "a" });
        const previous = h.current;
        const next = { state: { ...previous.state, ui: { activePage: "inventory" } } };
        h.current = next;
        h.records.set(h.scope, next.state);
        h.listeners.forEach(fn => fn(next, previous));
        request.resolve({ revision: 5, state: h.profile(200) });
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));
        expect(h.current.state.inventory.credits).toBe(200);
        expect(h.current.state.ui.activePage).toBe("inventory");
        expect(h.save).not.toHaveBeenCalled();
    });

    it("ignores responses from a previous account", async () => {
        seedAccount("a", 1, 100);
        seedAccount("b", 2, 200);
        const a = deferred();
        const b = deferred();
        h.load.mockImplementation(uid => uid === "a" ? a.promise : b.promise);
        const sync = await startSync();
        h.auth!({ uid: "a" });
        h.auth!({ uid: "b" });
        a.resolve({ revision: 1, state: h.profile(100) });
        b.resolve({ revision: 2, state: h.profile(200) });
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));
        expect(sync.getSnapshot().user?.uid).toBe("b");
        expect(h.scope).toBe("b");
        expect(h.current.state.inventory.credits).toBe(200);
    });
});
