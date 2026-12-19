import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHUNK_CHARACTERS, decodeCloudState, encodeCloudState, MAX_CHUNKS, MAX_CLOUD_BYTES } from "../codec";
import { makeDefaultState } from "../../store/progressPack";
import type { UserStateV2 } from "../../domain/models/userState";

type DocData = Record<string, unknown>;
type DocRef = { path: string };

class RulesDeniedError extends Error {
    readonly code = "permission-denied";
    constructor(message = "Missing or insufficient permissions.") {
        super(message);
    }
}

function hasOnlyKeys(data: DocData, allowed: string[]): boolean {
    return Object.keys(data).every(key => allowed.includes(key));
}

const CHUNK_ID_REGEX = /^([0-9]|[1-5][0-9]|6[0-3])$/;

class RulesBackedFirestore {
    private docs = new Map<string, DocData>();
    private authUid: string | null = null;

    setAuth(uid: string | null) {
        this.authUid = uid;
    }

    seedRaw(path: string, data: DocData) {
        this.docs.set(path, structuredClone(data));
    }

    deleteRaw(path: string) {
        this.docs.delete(path);
    }

    readRaw(path: string): DocData | undefined {
        const doc = this.docs.get(path);
        return doc ? structuredClone(doc) : undefined;
    }

    listPaths(prefix: string): string[] {
        return [...this.docs.keys()].filter(path => path.startsWith(prefix)).sort();
    }

    private owns(uid: string): boolean {
        return this.authUid !== null && this.authUid === uid;
    }

    private validManifest(data: DocData): boolean {
        return hasOnlyKeys(data, ["format", "revision", "chunkCount"])
            && data.format === 1
            && typeof data.revision === "number"
            && Number.isInteger(data.revision)
            && data.revision >= 1
            && typeof data.chunkCount === "number"
            && Number.isInteger(data.chunkCount)
            && data.chunkCount >= 1
            && data.chunkCount <= 64;
    }

    private evaluate(
        op: "get" | "list" | "create" | "update" | "delete",
        path: string,
        nextData?: DocData,
        afterStore?: Map<string, DocData>,
    ): boolean {
        const segments = path.split("/");
        if (segments.length === 2 && segments[0] === "tennoProgress") {
            const uid = segments[1];
            if (op === "get" || op === "delete") return this.owns(uid);
            if (op === "list") return false;
            if (!nextData || !this.owns(uid) || !this.validManifest(nextData)) return false;
            if (op === "create") return nextData.revision === 1;
            const current = this.docs.get(path);
            return current !== undefined
                && typeof current.revision === "number"
                && nextData.revision === current.revision + 1;
        }
        if (segments.length === 4 && segments[0] === "tennoProgress" && segments[2] === "chunks") {
            const uid = segments[1];
            const chunk = segments[3];
            if (!this.owns(uid) || !CHUNK_ID_REGEX.test(chunk)) return false;
            if (op === "get" || op === "delete") return true;
            if (op === "list") return false;
            if (!nextData) return false;
            const afterManifest = (afterStore ?? this.docs).get(`tennoProgress/${uid}`);
            if (!afterManifest || typeof afterManifest.chunkCount !== "number") return false;
            const idx = Number.parseInt(chunk, 10);
            return idx < afterManifest.chunkCount
                && hasOnlyKeys(nextData, ["payload"])
                && typeof nextData.payload === "string"
                && nextData.payload.length <= 100_000;
        }
        return false;
    }

    getDoc(path: string): { exists: () => boolean; data: () => DocData | undefined } {
        if (!this.evaluate("get", path)) throw new RulesDeniedError(`get denied: ${path}`);
        const doc = this.docs.get(path);
        return {
            exists: () => doc !== undefined,
            data: () => (doc ? structuredClone(doc) : undefined),
        };
    }

    listCollection(collectionPath: string): never {
        this.evaluate("list", `${collectionPath}/_query`);
        throw new RulesDeniedError(`list denied: ${collectionPath}`);
    }

    setDoc(path: string, data: DocData) {
        if (typeof data !== "object" || data === null || Array.isArray(data)) {
            throw new RulesDeniedError("invalid document payload");
        }
        const exists = this.docs.has(path);
        const after = new Map(this.docs);
        after.set(path, structuredClone(data));
        if (!this.evaluate(exists ? "update" : "create", path, data, after)) {
            throw new RulesDeniedError(`${exists ? "update" : "create"} denied: ${path}`);
        }
        this.docs.set(path, structuredClone(data));
    }

    deleteDoc(path: string) {
        const after = new Map(this.docs);
        after.delete(path);
        if (!this.evaluate("delete", path, undefined, after)) {
            throw new RulesDeniedError(`delete denied: ${path}`);
        }
        this.docs.delete(path);
    }

    async runTransaction<T>(
        fn: (tx: {
            get: (ref: DocRef) => Promise<{ exists: () => boolean; data: () => DocData | undefined }>;
            set: (ref: DocRef, data: DocData) => void;
            delete: (ref: DocRef) => void;
        }) => Promise<T>,
    ): Promise<T> {
        const stagedOps: Array<{ type: "set"; path: string; data: DocData } | { type: "delete"; path: string }> = [];
        let wrote = false;
        const tx = {
            get: async (ref: DocRef) => {
                if (wrote) throw new Error("Firestore transactions require all reads before writes.");
                return this.getDoc(ref.path);
            },
            set: (ref: DocRef, data: DocData) => {
                wrote = true;
                stagedOps.push({ type: "set", path: ref.path, data: structuredClone(data) });
            },
            delete: (ref: DocRef) => {
                wrote = true;
                stagedOps.push({ type: "delete", path: ref.path });
            },
        };
        const result = await fn(tx);
        const after = new Map<string, DocData>();
        for (const [k, v] of this.docs.entries()) after.set(k, structuredClone(v));
        for (const op of stagedOps) {
            if (op.type === "set") after.set(op.path, structuredClone(op.data));
            else after.delete(op.path);
        }
        for (const op of stagedOps) {
            if (op.type === "set") {
                const exists = this.docs.has(op.path);
                if (!this.evaluate(exists ? "update" : "create", op.path, op.data, after)) {
                    throw new RulesDeniedError(`${exists ? "update" : "create"} denied: ${op.path}`);
                }
            } else {
                if (!this.evaluate("delete", op.path, undefined, after)) {
                    throw new RulesDeniedError(`delete denied: ${op.path}`);
                }
            }
        }
        this.docs = after;
        return result;
    }
}

const mocks = vi.hoisted(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    });
    vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    return {
        storage,
        firestore: null as unknown as RulesBackedFirestore,
        authCallback: null as ((user: { uid: string } | null) => void) | null,
        currentUser: null as { uid: string } | null,
    };
});

mocks.firestore = new RulesBackedFirestore();

vi.mock("../cloudConfig", () => ({ cloudConfigured: true }));
vi.mock("firebase/app", () => ({
    getApps: () => [{}],
    getApp: () => ({}),
    initializeApp: () => ({}),
}));
vi.mock("firebase/auth", () => ({
    getAuth: () => ({
        get currentUser() { return mocks.currentUser; },
    }),
    GoogleAuthProvider: class {},
    EmailAuthProvider: { credential: vi.fn() },
    onAuthStateChanged: (_auth: unknown, next: (user: { uid: string } | null) => void) => {
        mocks.authCallback = next;
        return () => { mocks.authCallback = null; };
    },
    signOut: vi.fn(async () => {
        mocks.currentUser = null;
        mocks.firestore.setAuth(null);
        mocks.authCallback?.(null);
    }),
    signInWithPopup: vi.fn(),
    signInWithEmailAndPassword: vi.fn(),
    createUserWithEmailAndPassword: vi.fn(),
    sendPasswordResetEmail: vi.fn(),
    linkWithPopup: vi.fn(),
    linkWithCredential: vi.fn(),
}));
vi.mock("firebase/firestore", () => ({
    getFirestore: () => ({}),
    doc: (_db: unknown, ...segments: string[]): DocRef => ({ path: segments.join("/") }),
    runTransaction: <T>(_db: unknown, fn: Parameters<RulesBackedFirestore["runTransaction"]>[0]) =>
        mocks.firestore.runTransaction(fn) as Promise<T>,
}));

import { CloudConflictError, deleteCloudProgress, loadCloud, saveCloud } from "../firebaseRuntime";
import { CloudSync } from "../cloudSync";
import { useTrackerStore } from "../../store/store";
import { getStorageScope, setStorageScope, storageKey, writeScopedState } from "../../store/scopedStorage";

function makeState(credits = 0, displayName = ""): UserStateV2 {
    const base = makeDefaultState();
    return {
        ...base,
        player: { ...base.player, displayName },
        inventory: { ...base.inventory, counts: { ...base.inventory.counts }, credits },
    };
}

function makeMultiChunkState(targetChars: number, credits = 100): UserStateV2 {
    return makeState(credits, "Tenno_" + "x".repeat(targetChars));
}

afterAll(() => {
    vi.unstubAllGlobals();
});

describe("firestore.rules security invariants", () => {
    const rulesSource = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");

    beforeEach(() => {
        mocks.firestore = new RulesBackedFirestore();
        mocks.currentUser = null;
        mocks.authCallback = null;
    });

    it("declares rules_version 2 with strict ownership, schema, bounds, and no wildcard allow", () => {
        expect(rulesSource).toContain("rules_version = '2';");
        expect(rulesSource).toContain("return request.auth != null && request.auth.uid == uid;");
        expect(rulesSource).toContain("request.resource.data.keys().hasOnly(['format', 'revision', 'chunkCount'])");
        expect(rulesSource).toContain("request.resource.data.format == 1");
        expect(rulesSource).toContain("request.resource.data.revision is int");
        expect(rulesSource).toContain("request.resource.data.revision >= 1");
        expect(rulesSource).toContain("request.resource.data.chunkCount is int");
        expect(rulesSource).toContain("request.resource.data.chunkCount >= 1");
        expect(rulesSource).toContain("request.resource.data.chunkCount <= 64");
        expect(rulesSource).toContain("allow get: if owns(uid);");
        expect(rulesSource).toContain("allow create: if owns(uid) && validManifest() && request.resource.data.revision == 1;");
        expect(rulesSource).toContain("request.resource.data.revision == resource.data.revision + 1;");
        expect(rulesSource).toContain("chunk.matches('([0-9]|[1-5][0-9]|6[0-3])')");
        expect(rulesSource).toContain("int(chunk) < getAfter(/databases/$(database)/documents/tennoProgress/$(uid)).data.chunkCount");
        expect(rulesSource).toContain("request.resource.data.keys().hasOnly(['payload'])");
        expect(rulesSource).toContain("request.resource.data.payload is string");
        expect(rulesSource).toContain("request.resource.data.payload.size() <= 100000");
        expect(rulesSource).not.toMatch(/allow\s+(read|write|list)\s*:\s*if\s+true/);
        expect(rulesSource).not.toMatch(/allow\s+list\b/);
    });

    it("enforces default deny on unauthenticated requests, list queries, and unmatched collections", () => {
        const db = mocks.firestore;
        db.seedRaw("tennoProgress/alice", { format: 1, revision: 1, chunkCount: 1 });
        db.seedRaw("tennoProgress/alice/chunks/0", { payload: "{}" });
        db.seedRaw("admin/settings", { maintenance: false });

        db.setAuth(null);
        expect(() => db.getDoc("tennoProgress/alice")).toThrow(RulesDeniedError);
        expect(() => db.getDoc("tennoProgress/alice/chunks/0")).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 2, chunkCount: 1 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice/chunks/0", { payload: "{}" })).toThrow(RulesDeniedError);
        expect(() => db.deleteDoc("tennoProgress/alice")).toThrow(RulesDeniedError);

        db.setAuth("alice");
        expect(() => db.listCollection("tennoProgress")).toThrow(RulesDeniedError);
        expect(() => db.listCollection("tennoProgress/alice/chunks")).toThrow(RulesDeniedError);
        expect(() => db.getDoc("admin/settings")).toThrow(RulesDeniedError);
        expect(() => db.setDoc("admin/settings", { maintenance: true })).toThrow(RulesDeniedError);
        expect(() => db.getDoc("tennoProgress/alice/extra/doc")).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice/extra/doc", { x: 1 })).toThrow(RulesDeniedError);
    });

    it("enforces strict request.auth.uid == uid isolation across root and chunk documents", () => {
        const db = mocks.firestore;
        db.seedRaw("tennoProgress/bob", { format: 1, revision: 1, chunkCount: 1 });
        db.seedRaw("tennoProgress/bob/chunks/0", { payload: "{\"ok\":true}" });

        db.setAuth("alice");
        expect(() => db.getDoc("tennoProgress/bob")).toThrow(RulesDeniedError);
        expect(() => db.getDoc("tennoProgress/bob/chunks/0")).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/bob", { format: 1, revision: 2, chunkCount: 1 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/bob/chunks/0", { payload: "hack" })).toThrow(RulesDeniedError);
        expect(() => db.deleteDoc("tennoProgress/bob")).toThrow(RulesDeniedError);
        expect(() => db.deleteDoc("tennoProgress/bob/chunks/0")).toThrow(RulesDeniedError);

        db.setAuth("bob");
        expect(db.getDoc("tennoProgress/bob").exists()).toBe(true);
        expect(db.getDoc("tennoProgress/bob/chunks/0").data()).toEqual({ payload: "{\"ok\":true}" });
    });

    it("validates manifest schema, strict keys, revision monotonicity, and chunkCount bounds 1..64", () => {
        const db = mocks.firestore;
        db.setAuth("alice");

        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 0, chunkCount: 1 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 2, chunkCount: 1 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 1.5, chunkCount: 1 })).toThrow(RulesDeniedError);

        expect(() => db.setDoc("tennoProgress/alice", { format: 2, revision: 1, chunkCount: 1 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 1, chunkCount: 1, updatedAt: 123 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 1, chunkCount: 1, schemaVersion: 2 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 1 })).toThrow(RulesDeniedError);

        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 1, chunkCount: 0 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 1, chunkCount: -1 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 1, chunkCount: 65 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 1, chunkCount: 1.5 })).toThrow(RulesDeniedError);

        db.setDoc("tennoProgress/alice", { format: 1, revision: 1, chunkCount: 1 });
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 1, chunkCount: 64 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice", { format: 1, revision: 3, chunkCount: 64 })).toThrow(RulesDeniedError);
        db.setDoc("tennoProgress/alice", { format: 1, revision: 2, chunkCount: 64 });
        expect(db.readRaw("tennoProgress/alice")).toEqual({ format: 1, revision: 2, chunkCount: 64 });
    });

    it("enforces chunkIndex bounds 0 <= idx < chunkCount, valid IDs, and payload size cap", async () => {
        const db = mocks.firestore;
        db.setAuth("alice");

        expect(() => db.setDoc("tennoProgress/alice/chunks/0", { payload: "abc" })).toThrow(RulesDeniedError);

        await db.runTransaction(async tx => {
            tx.set({ path: "tennoProgress/alice/chunks/0" }, { payload: "a".repeat(100_000) });
            tx.set({ path: "tennoProgress/alice/chunks/1" }, { payload: "b" });
            tx.set({ path: "tennoProgress/alice" }, { format: 1, revision: 1, chunkCount: 2 });
        });

        expect(() => db.setDoc("tennoProgress/alice/chunks/2", { payload: "c" })).toThrow(RulesDeniedError);

        for (const badId of ["-1", "00", "01", "64", "100", "abc"]) {
            expect(() => db.setDoc(`tennoProgress/alice/chunks/${badId}`, { payload: "x" })).toThrow(RulesDeniedError);
            expect(() => db.getDoc(`tennoProgress/alice/chunks/${badId}`)).toThrow(RulesDeniedError);
            expect(() => db.deleteDoc(`tennoProgress/alice/chunks/${badId}`)).toThrow(RulesDeniedError);
        }

        expect(() => db.setDoc("tennoProgress/alice/chunks/0", { payload: "a".repeat(100_001) })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice/chunks/0", { payload: 123 })).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice/chunks/0", {})).toThrow(RulesDeniedError);
        expect(() => db.setDoc("tennoProgress/alice/chunks/0", { payload: "ok", extra: true })).toThrow(RulesDeniedError);
    });
});

describe("firebaseRuntime + codec edge cases under firestore.rules", () => {
    beforeEach(() => {
        mocks.firestore = new RulesBackedFirestore();
        mocks.currentUser = null;
        mocks.authCallback = null;
    });

    it("saveCloud deletes stale tail chunks when chunkCount shrinks and loadCloud reads the shrunk state", async () => {
        mocks.firestore.setAuth("alice");

        const largeState = makeMultiChunkState(CHUNK_CHARACTERS * 3 + 500, 999);
        const rev1 = await saveCloud("alice", largeState, 0);
        expect(rev1).toBe(1);
        expect(mocks.firestore.readRaw("tennoProgress/alice")?.chunkCount).toBe(4);
        expect(mocks.firestore.listPaths("tennoProgress/alice/chunks/")).toEqual([
            "tennoProgress/alice/chunks/0",
            "tennoProgress/alice/chunks/1",
            "tennoProgress/alice/chunks/2",
            "tennoProgress/alice/chunks/3",
        ]);

        const smallState = makeState(42);
        const rev2 = await saveCloud("alice", smallState, rev1);
        expect(rev2).toBe(2);
        expect(mocks.firestore.readRaw("tennoProgress/alice")).toEqual({ format: 1, revision: 2, chunkCount: 1 });
        expect(mocks.firestore.listPaths("tennoProgress/alice/chunks/")).toEqual([
            "tennoProgress/alice/chunks/0",
        ]);

        const loaded = await loadCloud("alice");
        expect(loaded?.revision).toBe(2);
        expect(loaded?.state.inventory.credits).toBe(42);
    });

    it("rejects corrupted, missing, and invalid-schema chunk sets cleanly", async () => {
        mocks.firestore.setAuth("alice");

        const multi = makeMultiChunkState(CHUNK_CHARACTERS * 2 + 100, 321);
        await saveCloud("alice", multi, 0);
        expect(mocks.firestore.readRaw("tennoProgress/alice")?.chunkCount).toBe(3);

        // Missing middle chunk (partial chunk set)
        mocks.firestore.deleteRaw("tennoProgress/alice/chunks/1");
        await expect(loadCloud("alice")).rejects.toThrow("Invalid cloud data chunks.");

        // Corrupted JSON payload across structural boundary
        mocks.firestore.seedRaw("tennoProgress/alice/chunks/1", { payload: "restored" });
        mocks.firestore.seedRaw("tennoProgress/alice/chunks/2", { payload: "{corrupted" });
        await expect(loadCloud("alice")).rejects.toThrow();

        // Unsupported schemaVersion inside payload
        mocks.firestore.seedRaw("tennoProgress/alice", { format: 1, revision: 1, chunkCount: 1 });
        mocks.firestore.seedRaw("tennoProgress/alice/chunks/0", {
            payload: JSON.stringify({ meta: { schemaVersion: 1 }, player: { platform: "PC", displayName: "", masteryRank: null } }),
        });
        await expect(loadCloud("alice")).rejects.toThrow("Unsupported cloud progress schema.");

        // Unsupported manifest format
        mocks.firestore.seedRaw("tennoProgress/alice", { format: 99, revision: 1, chunkCount: 1 });
        await expect(loadCloud("alice")).rejects.toThrow("Unsupported cloud progress format.");
    });

    it("rejects oversized payloads in codec and saveCloud without modifying existing cloud docs", async () => {
        mocks.firestore.setAuth("alice");

        const rev1 = await saveCloud("alice", makeState(150), 0);
        const oversized = makeState(150, "a".repeat(MAX_CLOUD_BYTES));
        expect(() => encodeCloudState(oversized)).toThrow("6 MiB");
        await expect(saveCloud("alice", oversized, rev1)).rejects.toThrow("6 MiB");

        expect(() => decodeCloudState(Array.from({ length: MAX_CHUNKS + 1 }, () => "x"))).toThrow("Invalid cloud data chunks.");
        expect(() => decodeCloudState(["x".repeat(CHUNK_CHARACTERS + 1)])).toThrow("Invalid cloud data chunks.");

        const loaded = await loadCloud("alice");
        expect(loaded?.revision).toBe(1);
        expect(loaded?.state.inventory.credits).toBe(150);
    });

    it("throws CloudConflictError on stale revision and blocks cross-user reads/writes", async () => {
        mocks.firestore.setAuth("alice");
        const state = makeState(10);
        await saveCloud("alice", state, 0);

        await expect(saveCloud("alice", state, 0)).rejects.toThrow(CloudConflictError);

        mocks.firestore.setAuth("bob");
        await expect(loadCloud("alice")).rejects.toThrow(RulesDeniedError);
        await expect(saveCloud("alice", state, 1)).rejects.toThrow(RulesDeniedError);
    });
});

describe("CloudSync edge cases and cleanup behavior", () => {
    let stop: (() => void) | undefined;

    function signInAs(uid: string | null) {
        mocks.currentUser = uid ? { uid } : null;
        mocks.firestore.setAuth(uid);
        mocks.authCallback!(mocks.currentUser);
    }

    beforeEach(() => {
        mocks.storage.clear();
        mocks.firestore = new RulesBackedFirestore();
        mocks.currentUser = null;
        mocks.authCallback = null;
        setStorageScope(null);
        useTrackerStore.setState({ state: makeState(0) });
    });

    afterEach(() => {
        stop?.();
        stop = undefined;
        vi.useRealTimers();
    });

    it("shrinks cloud chunks when replacing a multi-chunk profile with a smaller guest profile", async () => {
        writeScopedState(null, makeState(55));

        mocks.firestore.setAuth("alice");
        await saveCloud("alice", makeMultiChunkState(CHUNK_CHARACTERS * 2 + 250, 900), 0);
        expect(mocks.firestore.listPaths("tennoProgress/alice/chunks/")).toHaveLength(3);

        const sync = new CloudSync();
        stop = sync.start();
        await vi.waitFor(() => expect(mocks.authCallback).not.toBeNull());

        signInAs("alice");
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));
        expect(useTrackerStore.getState().state.inventory.credits).toBe(900);

        expect(sync.reviewGuest()).toBe(true);
        expect(sync.getSnapshot().phase).toBe("choose");
        sync.choose("local");
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));

        expect(await sync.flush()).toBe(true);
        expect(useTrackerStore.getState().state.inventory.credits).toBe(55);
        expect(mocks.firestore.readRaw("tennoProgress/alice")).toEqual({ format: 1, revision: 2, chunkCount: 1 });
        expect(mocks.firestore.listPaths("tennoProgress/alice/chunks/")).toEqual([
            "tennoProgress/alice/chunks/0",
        ]);
    });

    it("rejects corrupted/partial cloud chunks without clobbering guest or cached local state", async () => {
        const guest = makeState(777);
        writeScopedState(null, guest);
        useTrackerStore.setState({ state: guest });

        mocks.firestore.setAuth("alice");
        await saveCloud("alice", makeMultiChunkState(CHUNK_CHARACTERS * 2 + 50, 10), 0);
        mocks.firestore.deleteRaw("tennoProgress/alice/chunks/2");

        const sync = new CloudSync();
        stop = sync.start();
        await vi.waitFor(() => expect(mocks.authCallback).not.toBeNull());

        signInAs("alice");
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("error"));
        expect(sync.getSnapshot().message).toContain("Could not load cloud progress");
        expect(useTrackerStore.getState().state.inventory.credits).toBe(777);
        expect(getStorageScope()).toBeNull();

        signInAs(null);
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("guest"));

        writeScopedState("alice", makeState(444));
        mocks.storage.set(`${storageKey("alice")}_sync`, JSON.stringify({ revision: 1, dirty: false }));

        signInAs("alice");
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("error"));
        expect(useTrackerStore.getState().state.inventory.credits).toBe(444);
        expect(getStorageScope()).toBe("alice");
        expect(await sync.flush()).toBe(true);
    });

    it("handles oversized payload failures in flush without corrupting cloud or local state", async () => {
        mocks.firestore.setAuth("alice");
        await saveCloud("alice", makeState(123), 0);

        const sync = new CloudSync();
        stop = sync.start();
        await vi.waitFor(() => expect(mocks.authCallback).not.toBeNull());

        signInAs("alice");
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));

        useTrackerStore.setState({ state: makeState(888, "z".repeat(MAX_CLOUD_BYTES)) });

        expect(await sync.flush()).toBe(false);
        expect(sync.getSnapshot().saving).toBe(false);
        expect(sync.getSnapshot().message).toContain("Cloud save failed:");
        expect(useTrackerStore.getState().state.inventory.credits).toBe(888);

        const remote = await loadCloud("alice");
        expect(remote?.revision).toBe(1);
        expect(remote?.state.inventory.credits).toBe(123);
    });

    it("cancels pending debounce timers and restores guest state cleanly on sign-out", async () => {
        vi.useFakeTimers();
        writeScopedState(null, makeState(25));

        mocks.firestore.setAuth("alice");
        await saveCloud("alice", makeState(500), 0);

        const sync = new CloudSync();
        stop = sync.start();
        await vi.waitFor(() => expect(mocks.authCallback).not.toBeNull());

        signInAs("alice");
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("ready"));
        expect(getStorageScope()).toBe("alice");

        useTrackerStore.setState({ state: makeState(650) });
        expect(sync.getSnapshot().message).toBe("Waiting to sync");

        await sync.signOut();
        await vi.waitFor(() => expect(sync.getSnapshot().phase).toBe("guest"));
        expect(getStorageScope()).toBeNull();
        expect(useTrackerStore.getState().state.inventory.credits).toBe(25);

        await vi.advanceTimersByTimeAsync(5000);
        mocks.firestore.setAuth("alice");
        const afterSignOut = await loadCloud("alice");
        expect(afterSignOut?.revision).toBe(1);
        expect(afterSignOut?.state.inventory.credits).toBe(500);
    });

    it("deletes root and all chunks via deleteCloudProgress while blocking cross-user deletion", async () => {
        mocks.firestore.setAuth("alice");
        await saveCloud("alice", makeMultiChunkState(CHUNK_CHARACTERS * 2 + 100, 321), 0);
        expect(mocks.firestore.listPaths("tennoProgress/alice/chunks/")).toHaveLength(3);

        mocks.firestore.setAuth("bob");
        await expect(deleteCloudProgress("alice")).rejects.toThrow(RulesDeniedError);
        expect(mocks.firestore.readRaw("tennoProgress/alice")).toBeDefined();

        mocks.firestore.setAuth("alice");
        expect(await deleteCloudProgress("alice")).toBe(true);
        expect(mocks.firestore.readRaw("tennoProgress/alice")).toBeUndefined();
        expect(mocks.firestore.listPaths("tennoProgress/alice/")).toEqual([]);
        expect(await deleteCloudProgress("alice")).toBe(false);
    });
});

describe("firestore emulator runner readiness", () => {
    it("configures firebase.json and emulator REST rules E2E test script", () => {
        const firebaseJson = JSON.parse(readFileSync(resolve(process.cwd(), "firebase.json"), "utf8")) as {
            firestore?: { rules?: string; indexes?: string };
            emulators?: { auth?: { port?: number }; firestore?: { port?: number } };
        };
        expect(firebaseJson.firestore?.rules).toBe("firestore.rules");
        expect(firebaseJson.firestore?.indexes).toBe("firestore.indexes.json");
        expect(firebaseJson.emulators?.auth?.port).toBe(9099);
        expect(firebaseJson.emulators?.firestore?.port).toBe(8080);

        const rules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
        expect(rules).toContain("allow delete: if owns(uid);");
        expect(rules).toContain("allow get, delete: if owns(uid) && chunk.matches");

        const emulatorScript = readFileSync(resolve(process.cwd(), "scripts/testFirestoreRulesEmulator.mjs"), "utf8");
        expect(emulatorScript).toContain("FIRESTORE_EMULATOR_HOST");
        expect(emulatorScript).toContain("FIREBASE_AUTH_EMULATOR_HOST");
        expect(emulatorScript).toContain("signUp");
        expect(emulatorScript).toContain("signInWithPassword");
        expect(emulatorScript).toContain("delete owner Auth account");
        expect(emulatorScript).toContain("tennoProgress/");
        expect(emulatorScript).toContain("/chunks/");
        expect(emulatorScript).toContain(":commit");
        expect(emulatorScript).toContain("unauthenticated");
        expect(emulatorScript).toContain("cross-user");
        expect(emulatorScript).toContain("chunkCount");
        expect(emulatorScript).toContain("non-string chunk payload");
    });
});
