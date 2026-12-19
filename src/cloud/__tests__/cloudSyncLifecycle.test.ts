import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeDefaultState } from "../../store/progressPack";
import type { UserStateV2 } from "../../domain/models/userState";
import { CHUNK_CHARACTERS } from "../codec";

type Doc = { data: () => Record<string, unknown> | undefined; exists: () => boolean };
type Write = { type: "set"; path: string; data: Record<string, unknown> } | { type: "delete"; path: string };

const mocks = vi.hoisted(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    });
    vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const docs = new Map<string, Record<string, unknown>>();
    const auth = { currentUser: null as { uid: string; email?: string; providerData?: Array<{ providerId: string }> } | null };
    let authCallback: ((user: { uid: string; email?: string; providerData?: Array<{ providerId: string }> } | null) => void) | null = null;
    return {
        storage,
        docs,
        auth,
        setAuthCallback: (callback: ((user: { uid: string; email?: string; providerData?: Array<{ providerId: string }> } | null) => void) | null) => { authCallback = callback; },
        getAuthCallback: () => authCallback,
        initializeAppCheck: vi.fn(() => ({ app: {} })),
        reauthenticateWithPopup: vi.fn(async () => ({})),
        reauthenticateWithCredential: vi.fn(async () => ({})),
        deleteUser: vi.fn(async () => {
            auth.currentUser = null;
            authCallback?.(null);
        }),
        providerSites: [] as string[],
    };
});

vi.mock("../cloudConfig", () => ({
    cloudConfigured: true,
    firebaseConfig: {
        apiKey: "test-api-key",
        authDomain: "test.firebaseapp.com",
        projectId: "test-project",
        appId: "test-app-id",
    },
}));
vi.mock("firebase/app", () => ({
    getApps: () => [],
    getApp: () => ({}),
    initializeApp: () => ({}),
}));
vi.mock("firebase/app-check", () => ({
    initializeAppCheck: mocks.initializeAppCheck,
    ReCaptchaV3Provider: class {
        constructor(siteKey: string) { mocks.providerSites.push(siteKey); }
    },
}));
vi.mock("firebase/auth", () => ({
    getAuth: () => mocks.auth,
    GoogleAuthProvider: class {},
    EmailAuthProvider: { credential: vi.fn() },
    onAuthStateChanged: (_auth: unknown, next: (user: { uid: string } | null) => void) => {
        mocks.setAuthCallback(next);
        return () => { mocks.setAuthCallback(null); };
    },
    signOut: vi.fn(async () => {
        mocks.auth.currentUser = null;
        mocks.getAuthCallback()?.(null);
    }),
    signInWithPopup: vi.fn(),
    signInWithEmailAndPassword: vi.fn(),
    createUserWithEmailAndPassword: vi.fn(),
    sendPasswordResetEmail: vi.fn(),
    linkWithPopup: vi.fn(),
    linkWithCredential: vi.fn(),
    reauthenticateWithPopup: mocks.reauthenticateWithPopup,
    reauthenticateWithCredential: mocks.reauthenticateWithCredential,
    deleteUser: mocks.deleteUser,
}));
vi.mock("firebase/firestore", () => ({
    getFirestore: () => ({}),
    doc: (_db: unknown, ...segments: string[]) => ({ path: segments.join("/") }),
    runTransaction: async <T>(_db: unknown, callback: (tx: {
        get: (ref: { path: string }) => Promise<Doc>;
        set: (ref: { path: string }, data: Record<string, unknown>) => void;
        delete: (ref: { path: string }) => void;
    }) => Promise<T>) => {
        const writes: Write[] = [];
        const tx = {
            get: async (ref: { path: string }) => {
                const data = mocks.docs.get(ref.path);
                return { exists: () => data !== undefined, data: () => data };
            },
            set: (ref: { path: string }, data: Record<string, unknown>) => writes.push({ type: "set", path: ref.path, data }),
            delete: (ref: { path: string }) => writes.push({ type: "delete", path: ref.path }),
        };
        const result = await callback(tx);
        for (const write of writes) {
            if (write.type === "delete") mocks.docs.delete(write.path);
            else mocks.docs.set(write.path, structuredClone(write.data));
        }
        return result;
    },
}));

import { afterAll } from "vitest";
import {
    deleteCloudProgress,
    initializeOptionalAppCheck,
    isFirebaseAppCheckEnabled,
    loadCloud,
    saveCloud,
} from "../firebaseRuntime";
import { CloudSync } from "../cloudSync";
import { useTrackerStore } from "../../store/store";
import { getStorageScope, setStorageScope, storageKey, writeScopedState } from "../../store/scopedStorage";

function state(credits: number, name = ""): UserStateV2 {
    const base = makeDefaultState();
    return {
        ...base,
        player: { ...base.player, displayName: name },
        inventory: { ...base.inventory, credits },
    };
}

function seedManifest(uid: string, revision: number, chunkCount: number) {
    mocks.docs.set(`tennoProgress/${uid}`, { format: 1, revision, chunkCount });
}

function installGlobals() {
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => mocks.storage.get(key) ?? null,
        setItem: (key: string, value: string) => { mocks.storage.set(key, value); },
        removeItem: (key: string) => { mocks.storage.delete(key); },
    });
    vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
}

afterAll(() => {
    vi.unstubAllGlobals();
});

describe("cloud progress lifecycle", () => {
    let stop: (() => void) | undefined;

    function signInAs(uid: string | null) {
        mocks.auth.currentUser = uid ? { uid } : null;
        mocks.getAuthCallback()?.(mocks.auth.currentUser);
    }

    beforeEach(() => {
        installGlobals();
        mocks.storage.clear();
        mocks.docs.clear();
        mocks.auth.currentUser = null;
        mocks.setAuthCallback(null);
        mocks.providerSites.length = 0;
        mocks.initializeAppCheck.mockReset();
        mocks.initializeAppCheck.mockReturnValue({ app: {} });
        setStorageScope(null);
        useTrackerStore.setState({ state: state(0) });
    });

    afterEach(() => {
        stop?.();
        stop = undefined;
        vi.unstubAllEnvs();
    });

    it("round-trips multi-device revisions and rejects a stale writer", async () => {
        const first = state(10);
        const revision1 = await saveCloud("alice", first, 0);
        expect(revision1).toBe(1);
        const second = state(20);
        expect(await saveCloud("alice", second, revision1)).toBe(2);
        await expect(saveCloud("alice", state(30), revision1)).rejects.toThrow("Progress changed");
        const restored = await loadCloud("alice");
        expect(restored?.revision).toBe(2);
        expect(restored?.state.inventory.credits).toBe(20);
    });

    it("uploads chunks, removes stale trailing chunks on shrink, and recovers partial data as an error", async () => {
        const large = state(100, "x".repeat(CHUNK_CHARACTERS * 2 + 100));
        const revision = await saveCloud("alice", large, 0);
        expect([...mocks.docs.keys()].filter(key => key.includes("/chunks/")).length).toBe(3);
        await saveCloud("alice", state(5), revision);
        expect([...mocks.docs.keys()].filter(key => key.includes("/chunks/")).sort()).toEqual([
            "tennoProgress/alice/chunks/0",
        ]);
        seedManifest("alice", 2, 2);
        mocks.docs.set("tennoProgress/alice/chunks/0", { payload: "{}" });
        await expect(loadCloud("alice")).rejects.toThrow("Invalid cloud data chunks");
    });

    it("deletes the root and every valid chunk, including stale orphaned tails", async () => {
        seedManifest("alice", 4, 1);
        for (const index of [0, 1, 12, 63]) mocks.docs.set(`tennoProgress/alice/chunks/${index}`, { payload: "x" });
        expect(await deleteCloudProgress("alice")).toBe(true);
        expect([...mocks.docs.keys()].filter(key => key.startsWith("tennoProgress/alice"))).toEqual([]);
        expect(await deleteCloudProgress("alice")).toBe(false);
    });

    it("handles reload hydration, multi-device conflicts (cloud newer vs local newer), and guest restore", async () => {
        const guest = state(40, "GuestTenno");
        writeScopedState(null, guest);
        useTrackerStore.setState({ state: guest });

        const sync1 = new CloudSync();
        stop = sync1.start();
        await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());

        signInAs("alice");
        await vi.waitFor(() => expect(sync1.getSnapshot().phase).toBe("choose"));
        sync1.choose("local");
        await vi.waitFor(() => expect(sync1.getSnapshot().phase).toBe("ready"));
        expect(await sync1.flush()).toBe(true);
        expect((await loadCloud("alice"))?.revision).toBe(1);
        stop();
        stop = undefined;

        // Simulate reload with local cached account state while cloud stayed at rev 1
        setStorageScope("__reload_reset__");
        useTrackerStore.setState({ state: state(0) });
        mocks.storage.delete(storageKey("__reload_reset__"));
        setStorageScope(null);
        const syncReload = new CloudSync();
        stop = syncReload.start();
        await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());
        signInAs("alice");
        await vi.waitFor(() => expect(syncReload.getSnapshot().phase).toBe("ready"));
        expect(useTrackerStore.getState().state.inventory.credits).toBe(40);

        // Device B writes rev 2 while Device A edits locally and hits CloudConflictError on flush
        await saveCloud("alice", state(900, "DeviceB"), 1);
        useTrackerStore.setState({ state: state(350, "DeviceA") });
        expect(await syncReload.flush()).toBe(false);
        expect(syncReload.getSnapshot().phase).toBe("choose");
        expect(syncReload.getSnapshot().conflict).toBe(true);

        // Choose cloud newer revision
        syncReload.choose("cloud");
        await vi.waitFor(() => expect(syncReload.getSnapshot().phase).toBe("ready"));
        expect(useTrackerStore.getState().state.inventory.credits).toBe(900);

        // Offline local newer edit vs cloud rev 3 on next reconnect
        await saveCloud("alice", state(1200, "DeviceB"), 2);
        writeScopedState("alice", state(777, "DeviceALocal"));
        mocks.storage.set(`${storageKey("alice")}_sync`, JSON.stringify({ revision: 2, dirty: true }));
        stop();
        stop = undefined;
        setStorageScope(null);

        const syncConflict = new CloudSync();
        stop = syncConflict.start();
        await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());
        signInAs("alice");
        await vi.waitFor(() => expect(syncConflict.getSnapshot().phase).toBe("choose"));
        expect(syncConflict.getSnapshot().conflict).toBe(true);

        syncConflict.choose("local");
        await vi.waitFor(() => expect(syncConflict.getSnapshot().phase).toBe("ready"));
        expect(await syncConflict.flush()).toBe(true);
        const merged = await loadCloud("alice");
        expect(merged?.revision).toBe(4);
        expect(merged?.state.inventory.credits).toBe(777);

        // Restore guest profile via reviewGuest while keeping guest data intact on device
        expect(syncConflict.reviewGuest()).toBe(true);
        expect(syncConflict.getSnapshot().recovery?.displayName).toBe("GuestTenno");
        syncConflict.choose("local");
        await vi.waitFor(() => expect(syncConflict.getSnapshot().phase).toBe("ready"));
        expect(await syncConflict.flush()).toBe(true);
        expect((await loadCloud("alice"))?.state.inventory.credits).toBe(40);
    });

    it("wipes multi-chunk cloud progress and local account cache via CloudSync.deleteCloudProgress while preserving guest", async () => {
        const guest = state(88, "LocalGuest");
        writeScopedState(null, guest);
        await saveCloud("alice", state(500, "Big_".concat("x".repeat(CHUNK_CHARACTERS * 2 + 50))), 0);
        expect([...mocks.docs.keys()].filter(key => key.startsWith("tennoProgress/alice/chunks/")).length).toBe(3);

        const sync = new CloudSync();
        stop = sync.start();
        await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());

        signInAs("alice");
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));
        expect(getStorageScope()).toBe("alice");

        expect(await sync.deleteCloudProgress()).toBe(true);
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("guest"));
        expect(getStorageScope()).toBeNull();
        expect(useTrackerStore.getState().state.inventory.credits).toBe(88);
        expect([...mocks.docs.keys()].filter(key => key.startsWith("tennoProgress/alice"))).toEqual([]);
        expect(mocks.storage.has(storageKey("alice"))).toBe(false);
        expect(mocks.storage.has(`${storageKey("alice")}_sync`)).toBe(false);
        expect(mocks.storage.has(storageKey(null))).toBe(true);
    });

    it("reauthenticates, wipes cloud progress, and deletes the Auth user on CloudSync.deleteAccount", async () => {
        mocks.reauthenticateWithPopup.mockClear();
        mocks.reauthenticateWithCredential.mockClear();
        mocks.deleteUser.mockClear();

        const guest = state(42, "GuestTenno");
        writeScopedState(null, guest);
        useTrackerStore.setState({ state: guest });
        await saveCloud("uid-del-1", state(999, "CloudTenno"), 0);
        expect(mocks.docs.has("tennoProgress/uid-del-1")).toBe(true);

        const sync = new CloudSync();
        stop = sync.start();
        await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());

        const user = { uid: "uid-del-1", email: "tenno@example.com", providerData: [{ providerId: "google.com" }] };
        mocks.auth.currentUser = user;
        mocks.getAuthCallback()?.(user);
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));

        expect(await sync.deleteAccount()).toBe(true);
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("guest"));
        expect(mocks.reauthenticateWithPopup).toHaveBeenCalledTimes(1);
        expect(mocks.deleteUser).toHaveBeenCalledTimes(1);
        expect([...mocks.docs.keys()].filter(key => key.startsWith("tennoProgress/uid-del-1"))).toEqual([]);
        expect(sync.getSnapshot().user).toBeNull();
        expect(useTrackerStore.getState().state.player.displayName).toBe("GuestTenno");
    });

    it("preserves cloud progress and auth state when reauthentication fails before account deletion", async () => {
        mocks.reauthenticateWithPopup.mockClear();
        mocks.reauthenticateWithCredential.mockClear();
        mocks.deleteUser.mockClear();

        await saveCloud("uid-del-2", state(777, "KeepMeTenno"), 0);

        const sync = new CloudSync();
        stop = sync.start();
        await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());

        const user = { uid: "uid-del-2", email: "pwd@example.com", providerData: [{ providerId: "password" }] };
        mocks.auth.currentUser = user;
        mocks.getAuthCallback()?.(user);
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));

        await expect(sync.deleteAccount()).rejects.toMatchObject({ code: "auth/requires-recent-login" });
        expect(mocks.deleteUser).not.toHaveBeenCalled();
        expect(mocks.docs.has("tennoProgress/uid-del-2")).toBe(true);
        expect(sync.getSnapshot().saving).toBe(false);
        expect(sync.getSnapshot().user?.uid).toBe("uid-del-2");
    });
});

describe("optional Firebase App Check", () => {
    beforeEach(() => {
        installGlobals();
        mocks.providerSites.length = 0;
        mocks.initializeAppCheck.mockReset();
        mocks.initializeAppCheck.mockReturnValue({ app: {} });
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("does nothing when no site key is configured or window is undefined", () => {
        expect(initializeOptionalAppCheck(undefined, "  ")).toBe(false);
        expect(isFirebaseAppCheckEnabled()).toBe(false);
        expect(mocks.initializeAppCheck).not.toHaveBeenCalled();

        vi.stubGlobal("window", undefined);
        expect(initializeOptionalAppCheck(undefined, "site-key")).toBe(false);
        expect(isFirebaseAppCheckEnabled()).toBe(false);
        expect(mocks.initializeAppCheck).not.toHaveBeenCalled();
    });

    it("initializes with a trimmed key and tolerates provider failures", () => {
        mocks.initializeAppCheck.mockImplementationOnce(() => { throw new Error("reCAPTCHA blocked"); });
        expect(initializeOptionalAppCheck(undefined, "  site-key  ")).toBe(false);
        expect(isFirebaseAppCheckEnabled()).toBe(false);
        expect(initializeOptionalAppCheck(undefined, "  site-key  ")).toBe(true);
        expect(isFirebaseAppCheckEnabled()).toBe(true);
        expect(mocks.providerSites).toEqual(["site-key", "site-key"]);
    });

    it("gates module-level initialization via VITE_FIREBASE_APP_CHECK_SITE_KEY", async () => {
        vi.resetModules();
        vi.stubEnv("VITE_FIREBASE_APP_CHECK_SITE_KEY", "");
        // Dynamic import required after vi.resetModules() to exercise module-load env gating.
        const disabledMod = await import("../firebaseRuntime");
        expect(disabledMod.isFirebaseAppCheckEnabled()).toBe(false);
        expect(mocks.initializeAppCheck).not.toHaveBeenCalled();

        vi.resetModules();
        vi.stubEnv("VITE_FIREBASE_APP_CHECK_SITE_KEY", "  env-app-check-key  ");
        // Dynamic import required after vi.resetModules() to exercise module-load env gating.
        const enabledMod = await import("../firebaseRuntime");
        expect(enabledMod.isFirebaseAppCheckEnabled()).toBe(true);
        expect(mocks.initializeAppCheck).toHaveBeenCalledTimes(1);
        expect(mocks.providerSites).toContain("env-app-check-key");
    });
});
