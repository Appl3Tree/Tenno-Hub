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
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CloudBoundary } from "../CloudAccount";
import { CloudSync, cloudSync, formatCloudErrorText } from "../cloudSync";
import { useTrackerStore } from "../../store/store";
import { getStorageScope, readScopedState, setStorageScope, storageKey, writeScopedState } from "../../store/scopedStorage";
import { loadHtml } from "../../test/htmlQuery";
import { getStorageScopeEpoch, scopedBackupKey, subscribeStorageScope } from "../../store/scopedStorageCore";

function state(credits: number, name = "", extraChars = 0): UserStateV2 {
    const base = makeDefaultState();
    const extras: Record<string, string> = {};
    let remaining = extraChars;
    let index = 0;
    while (remaining > 0) {
        const chunkLen = Math.min(remaining, 400_000);
        extras[`wfpt:syndicateOwned:extra_${index++}`] = "x".repeat(chunkLen);
        remaining -= chunkLen;
    }
    return {
        ...base,
        ...(extraChars > 0 ? { progressExtras: extras } : {}),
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
        vi.useRealTimers();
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
        const large = state(100, "Tenno", CHUNK_CHARACTERS * 2 + 100);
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

    it("keeps pending account progress through conflict, sign-out, reauthentication, and auth revocation", async () => {
        const guest = state(44, "Guest survives sign-out");
        writeScopedState(null, guest);
        const guestBefore = readScopedState(null);
        await saveCloud("conflicting-account", state(100, "Initial cloud"), 0);

        const deviceA = new CloudSync();
        stop = deviceA.start();
        await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());
        signInAs("conflicting-account");
        await vi.waitFor(() => expect(deviceA.getSnapshot().phase).toBe("ready"));
        const deviceB = state(600, "Device B");
        await saveCloud("conflicting-account", deviceB, 1);
        useTrackerStore.getState().setCredits(275);
        useTrackerStore.getState().addGoalItem("items:/Lotus/Types/Items/MiscItems/OrokinCell", 3);
        const pending = readScopedState("conflicting-account");

        expect(await deviceA.flush()).toBe(false);
        expect(deviceA.getSnapshot()).toMatchObject({ phase: "choose", conflict: true, hasCloud: true });
        expect(useTrackerStore.getState().state).toEqual(pending);
        await deviceA.signOut();
        expect(deviceA.getSnapshot()).toMatchObject({ phase: "guest", user: null });
        expect(useTrackerStore.getState().state).toEqual(guestBefore);
        expect(readScopedState("conflicting-account")).toEqual(pending);
        expect(await loadCloud("conflicting-account")).toMatchObject({ revision: 2, state: { player: { displayName: "Device B" }, inventory: { credits: 600 } } });

        useTrackerStore.getState().setPlatinum(27);
        const guestWithEdit = readScopedState(null);
        signInAs("conflicting-account");
        await vi.waitFor(() => expect(deviceA.getSnapshot().phase).toBe("choose"));
        expect(useTrackerStore.getState().state).toEqual(pending);
        deviceA.choose("local");
        expect(await deviceA.flush()).toBe(true);
        expect(await loadCloud("conflicting-account")).toMatchObject({
            revision: 3,
            state: { inventory: { credits: 275 }, goals: [{ catalogId: "items:/Lotus/Types/Items/MiscItems/OrokinCell", qty: 3 }] },
        });

        // The auth provider can revoke the session without the app's Sign out button being used.
        signInAs(null);
        expect(getStorageScope()).toBeNull();
        expect(deviceA.getSnapshot()).toMatchObject({ phase: "guest", user: null });
        expect(useTrackerStore.getState().state).toEqual(guestWithEdit);
        expect(readScopedState("conflicting-account")).toEqual(pending);
    });

    it("wipes multi-chunk cloud progress and local account cache via CloudSync.deleteCloudProgress while preserving guest", async () => {
        const guest = state(88, "LocalGuest");
        writeScopedState(null, guest);
        await saveCloud("alice", state(500, "BigTenno", CHUNK_CHARACTERS * 2 + 50), 0);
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

    it("invalidates profile session epoch on guest->signed-in loading/error and erasure without weakening signed-out storage gating", async () => {
        const observedScopes: Array<{ uid: string | null; epoch: number }> = [];
        const unsubScope = subscribeStorageScope((uid, epoch) => observedScopes.push({ uid, epoch }));
        try {
            const sync = new CloudSync();
            stop = sync.start();
            await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());

            const epochBeforeSignIn = getStorageScopeEpoch();
            expect(getStorageScope()).toBeNull();

            // Sign into uncached account whose cloud load fails: storage UID remains null, epoch still increments
            mocks.docs.set("tennoProgress/uid-epoch", { format: 2, revision: 1, chunkCount: 2 });
            mocks.docs.set("tennoProgress/uid-epoch/chunks/0", { payload: "{}", revision: 1 });
            signInAs("uid-epoch");

            expect(getStorageScope()).toBeNull();
            expect(getStorageScopeEpoch()).toBeGreaterThan(epochBeforeSignIn);
            await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("error"));
            expect(getStorageScope()).toBeNull();

            // Local session erasure from error/null-scope state still invalidates profile session
            mocks.docs.clear();
            const epochBeforeErase = getStorageScopeEpoch();
            expect(await sync.deleteCloudProgress()).toBe(false);
            expect(getStorageScopeEpoch()).toBeGreaterThan(epochBeforeErase);
            expect(getStorageScope()).toBeNull();
            expect(sync.getSnapshot().message).toBe("No saved cloud progress was found. Signed out.");
            expect(observedScopes.length).toBeGreaterThanOrEqual(2);
        } finally {
            unsubScope();
        }
    });

    it("recovers idempotently when Auth deletion fails after cloud erasure without recreating cloud data across edits, reloads, or two UIDs", async () => {
        vi.useFakeTimers();
        mocks.reauthenticateWithPopup.mockClear();
        mocks.deleteUser.mockReset();

        const guest = state(77, "GuestIntact");
        writeScopedState(null, guest);
        useTrackerStore.setState({ state: guest });

        await saveCloud("uid-retry-a", state(500, "RetryUserA"), 0);
        await saveCloud("uid-other-b", state(900, "OtherUserB"), 0);
        mocks.storage.set(scopedBackupKey("wfpt_pre_reset_backup_v2", "uid-retry-a"), "backup-a");
        mocks.storage.set(scopedBackupKey("wfpt_pre_reset_backup_v2", "uid-other-b"), "backup-b");

        const sync = new CloudSync();
        stop = sync.start();
        await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());

        const userA = { uid: "uid-retry-a", email: "a@example.com", providerData: [{ providerId: "google.com" }] };
        const userB = { uid: "uid-other-b", email: "b@example.com", providerData: [{ providerId: "google.com" }] };
        mocks.auth.currentUser = userA;
        mocks.getAuthCallback()?.(userA);
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));
        expect(getStorageScope()).toBe("uid-retry-a");

        // Attempt 1: cloud wipe succeeds, then deleteUser fails with network error while store mutates mid-flight
        const authNetErr = Object.assign(new Error("Network timeout"), { code: "auth/network-request-failed" });
        mocks.deleteUser.mockImplementationOnce(async () => {
            // Simulate concurrent store mutation while erasing/removing Auth: must NOT schedule sync
            useTrackerStore.setState({ state: state(1234, "MutatedDuringDelete") });
            throw authNetErr;
        });

        let caughtError: unknown;
        await sync.deleteAccount().catch(err => { caughtError = err; });
        expect(caughtError).toMatchObject({ cloudDeleted: true, cloudErased: true, code: "auth/network-request-failed" });
        expect(formatCloudErrorText(caughtError)).toContain("Cloud progress has already been erased");
        expect(formatCloudErrorText(caughtError)).toContain("Network unavailable. Please try again.");

        // Cloud data for uid-retry-a is gone; uid-other-b is untouched; sync is paused; scope restored to guest
        expect([...mocks.docs.keys()].filter(k => k.startsWith("tennoProgress/uid-retry-a"))).toEqual([]);
        expect(mocks.docs.has("tennoProgress/uid-other-b")).toBe(true);
        expect(mocks.storage.has(scopedBackupKey("wfpt_pre_reset_backup_v2", "uid-retry-a"))).toBe(false);
        expect(mocks.storage.has(scopedBackupKey("wfpt_pre_reset_backup_v2", "uid-other-b"))).toBe(true);
        expect(getStorageScope()).toBeNull();
        expect(sync.getSnapshot().pendingAccountDeletion).toBe(true);

        // Subsequent edits, debounce timers, flush(), and retry() must NEVER recreate tennoProgress/uid-retry-a
        useTrackerStore.setState({ state: state(2222, "PostFailureGuestEdit") });
        await vi.advanceTimersByTimeAsync(5000);
        expect(await sync.flush()).toBe(true);
        sync.retry();
        await Promise.resolve();
        expect(sync.getSnapshot().pendingAccountDeletion).toBe(true);
        expect(sync.getSnapshot().phase).toBe("error");
        expect([...mocks.docs.keys()].filter(k => k.startsWith("tennoProgress/uid-retry-a"))).toEqual([]);

        // Switching to uid-other-b works normally and syncs uid-other-b without interference
        mocks.auth.currentUser = userB;
        mocks.getAuthCallback()?.(userB);
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));
        expect(getStorageScope()).toBe("uid-other-b");
        expect(useTrackerStore.getState().state.inventory.credits).toBe(900);

        // Switching back to uid-retry-a (or reloading) keeps uid-retry-a in pendingAccountDeletion without recreating cloud data
        stop();
        stop = undefined;
        const syncReloaded = new CloudSync();
        stop = syncReloaded.start();
        await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());
        mocks.auth.currentUser = userA;
        mocks.getAuthCallback()?.(userA);
        await vi.waitFor(() => expect(syncReloaded.getSnapshot().pendingAccountDeletion).toBe(true));
        expect(getStorageScope()).toBeNull();
        expect([...mocks.docs.keys()].filter(k => k.startsWith("tennoProgress/uid-retry-a"))).toEqual([]);

        // Attempt 2 (idempotent retry when cloud data is already absent) completes Auth deletion cleanly
        mocks.deleteUser.mockImplementationOnce(async () => {
            mocks.auth.currentUser = null;
            mocks.getAuthCallback()?.(null);
        });
        expect(await syncReloaded.deleteAccount()).toBe(false);
        expect(syncReloaded.getSnapshot().phase).toBe("guest");
        expect(syncReloaded.getSnapshot().pendingAccountDeletion).toBe(false);
        expect(syncReloaded.getSnapshot().message).toBe("Account deleted.");
        expect([...mocks.docs.keys()].filter(k => k.startsWith("tennoProgress/uid-retry-a"))).toEqual([]);
        expect(mocks.docs.has("tennoProgress/uid-other-b")).toBe(true);
    });

    it("does not clobber a fresh UID session if Auth switches accounts while erasure finishes, and renders truthful UI banner", async () => {
        await saveCloud("uid-old", state(111, "OldAccount"), 0);
        await saveCloud("uid-fresh", state(222, "FreshAccount"), 0);
        mocks.storage.set(scopedBackupKey("wfpt_pre_reset_backup_v2", "uid-old"), "old-backup");
        mocks.storage.set(scopedBackupKey("wfpt_pre_reset_backup_v2", "uid-fresh"), "fresh-backup");

        const stopSingleton = cloudSync.start();
        try {
            await vi.waitFor(() => expect(mocks.getAuthCallback()).not.toBeNull());
            const oldUser = { uid: "uid-old", email: "old@example.com", providerData: [{ providerId: "google.com" }] };
            const freshUser = { uid: "uid-fresh", email: "fresh@example.com", providerData: [{ providerId: "google.com" }] };

            mocks.auth.currentUser = oldUser;
            mocks.getAuthCallback()?.(oldUser);
            await vi.waitFor(() => expect(cloudSync.getSnapshot().phase).toBe("ready"));

            // First trigger partial erasure on singleton to verify CloudBoundary UI copy
            mocks.deleteUser.mockImplementationOnce(async () => {
                throw Object.assign(new Error("Recent login needed"), { code: "auth/requires-recent-login" });
            });
            await expect(cloudSync.deleteAccount()).rejects.toMatchObject({ cloudErased: true });
            const pendingHtml = loadHtml(renderToStaticMarkup(createElement(CloudBoundary, null, createElement("div", null, "app"))));
            expect(pendingHtml('[role="status"]').text()).toContain("Account deletion incomplete");
            expect(pendingHtml('[role="status"]').text()).toContain("local data will not be re-uploaded");

            // Now retry deletion, and simulate a fresh user signing in while deleteUser settles
            mocks.deleteUser.mockImplementationOnce(async () => {
                mocks.auth.currentUser = freshUser;
                mocks.getAuthCallback()?.(freshUser);
            });
            await cloudSync.deleteAccount();
            await vi.waitFor(() => expect(cloudSync.getSnapshot().phase).toBe("ready"));
            expect(cloudSync.getSnapshot().user?.uid).toBe("uid-fresh");
            expect(getStorageScope()).toBe("uid-fresh");
            expect(useTrackerStore.getState().state.inventory.credits).toBe(222);
            expect(mocks.storage.has(scopedBackupKey("wfpt_pre_reset_backup_v2", "uid-old"))).toBe(false);
            expect(mocks.storage.has(scopedBackupKey("wfpt_pre_reset_backup_v2", "uid-fresh"))).toBe(true);
        } finally {
            stopSingleton();
        }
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
