import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import {
    connect,
    disconnect,
    forgetDriveBrowserConnection,
    getDriveBackupFileName,
    getLastSyncLink,
    getLastSyncTime,
    isConfigured,
    isConnected,
    resetDriveSessionForScopeSwitch,
    restoreFromGoogleDrive,
    sanitizeGoogleDriveLink,
    saveToGoogleDrive,
    tryAutoConnect,
    wasConnected,
} from "../googleDrive";
import { MAX_IMPORT_BYTES } from "../importBounds";
import { setStorageScope } from "../../store/scopedStorageCore";

class MemoryStorage implements Storage {
    private readonly map = new Map<string, string>();
    get length(): number { return this.map.size; }
    clear(): void { this.map.clear(); }
    getItem(key: string): string | null { return this.map.get(key) ?? null; }
    key(index: number): string | null { return Array.from(this.map.keys())[index] ?? null; }
    removeItem(key: string): void { this.map.delete(key); }
    setItem(key: string, value: string): void { this.map.set(key, String(value)); }
    entries(): Array<[string, string]> { return Array.from(this.map.entries()); }
}

interface StoredDriveRecord {
    id: string;
    name: string;
    modifiedTime: string;
    webViewLink: string;
    trashed: boolean;
    appProperties?: Record<string, string>;
    content: string;
}

interface Deferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

interface PendingTokenRequest {
    prompt: "" | "consent";
    succeed: (accessToken: string, expiresInSeconds?: number) => void;
    failResponse: (error: string, errorDescription?: string) => void;
    failPopup: (message?: string) => void;
}

interface MockGisController {
    oauth2: {
        initTokenClient(config: {
            client_id: string;
            scope: string;
            callback: (resp: {
                access_token: string;
                expires_in: number | string;
                error?: string;
                error_description?: string;
            }) => void;
            error_callback: (err: { message?: string; type?: string }) => void;
        }): {
            requestAccessToken(options: { prompt: "" | "consent" }): void;
        };
        revoke: Mock;
    };
    requests: PendingTokenRequest[];
    revokeSpy: Mock;
    requestAccessTokenSpy: Mock;
    setAutoGrant(token: string | null, expiresInSeconds?: number): void;
}

function createMockGis(): MockGisController {
    const requests: PendingTokenRequest[] = [];
    let autoGrantToken: { token: string; expiresInSeconds: number } | null = null;
    const revokeSpy = vi.fn((_token: string, done: () => void) => {
        done();
    });
    const requestAccessTokenSpy = vi.fn();

    const oauth2 = {
        initTokenClient(config: {
            client_id: string;
            scope: string;
            callback: (resp: {
                access_token: string;
                expires_in: number | string;
                error?: string;
                error_description?: string;
            }) => void;
            error_callback: (err: { message?: string; type?: string }) => void;
        }) {
            return {
                requestAccessToken(options: { prompt: "" | "consent" }) {
                    requestAccessTokenSpy(options);
                    if (autoGrantToken) {
                        config.callback({
                            access_token: autoGrantToken.token,
                            expires_in: autoGrantToken.expiresInSeconds,
                        });
                        return;
                    }
                    requests.push({
                        prompt: options.prompt,
                        succeed: (accessToken, expiresInSeconds = 3600) => {
                            config.callback({
                                access_token: accessToken,
                                expires_in: expiresInSeconds,
                            });
                        },
                        failResponse: (error, errorDescription) => {
                            config.callback({
                                access_token: "",
                                expires_in: 0,
                                error,
                                error_description: errorDescription,
                            });
                        },
                        failPopup: (message) => {
                            config.error_callback({ message });
                        },
                    });
                },
            };
        },
        revoke: revokeSpy,
    };

    return {
        oauth2,
        requests,
        revokeSpy,
        requestAccessTokenSpy,
        setAutoGrant(token: string | null, expiresInSeconds = 3600) {
            autoGrantToken = token ? { token, expiresInSeconds } : null;
        },
    };
}

async function parseMultipartBody(body: BodyInit | null | undefined): Promise<{
    metadata: Record<string, unknown>;
    content: string;
}> {
    if (body instanceof FormData) {
        const metaPart = body.get("metadata");
        const filePart = body.get("file");
        const metaText = metaPart instanceof Blob ? await metaPart.text() : String(metaPart ?? "{}");
        const content = filePart instanceof Blob ? await filePart.text() : String(filePart ?? "");
        return { metadata: JSON.parse(metaText) as Record<string, unknown>, content };
    }
    throw new Error("Expected multipart FormData upload body");
}

function createSyntheticDriveServer(options?: { ignoreQueryFilter?: boolean }) {
    const files = new Map<string, StoredDriveRecord>();
    let nextId = 1;
    const requests: Array<{ method: string; url: string; auth: string | null; metadata?: Record<string, unknown> }> = [];

    function seedFile(record: Partial<StoredDriveRecord> & { content: string }): StoredDriveRecord {
        const id = record.id ?? `drive-file-${nextId++}`;
        const full: StoredDriveRecord = {
            id,
            name: record.name ?? "wf-tracker-progress.json",
            modifiedTime: record.modifiedTime ?? "2026-12-26T12:00:00.000Z",
            webViewLink: record.webViewLink ?? `https://drive.google.com/file/d/${id}/view`,
            trashed: record.trashed ?? false,
            appProperties: record.appProperties,
            content: record.content,
        };
        files.set(id, full);
        return full;
    }

    const fetchHandler = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const url = new URL(urlStr);
        const method = (init?.method ?? "GET").toUpperCase();
        const headers = new Headers(init?.headers);
        const auth = headers.get("Authorization");

        if (url.origin === "https://www.googleapis.com" && url.pathname === "/drive/v3/files" && method === "GET") {
            requests.push({ method, url: urlStr, auth });
            const q = url.searchParams.get("q") ?? "";
            let matched = Array.from(files.values());
            if (!options?.ignoreQueryFilter) {
                if (/trashed\s*=\s*false|not\s+trashed/i.test(q)) {
                    matched = matched.filter((f) => !f.trashed);
                }
                const propRegex = /appProperties\s+has\s*\{\s*key='([^']+)'\s+and\s+value='([^']+)'\s*\}/g;
                for (const m of q.matchAll(propRegex)) {
                    const [, propKey, propVal] = m;
                    matched = matched.filter((f) => f.appProperties?.[propKey!] === propVal);
                }
                const nameMatch = q.match(/name='([^']+)'/);
                if (nameMatch) {
                    matched = matched.filter((f) => f.name === nameMatch[1]);
                }
            }
            matched.sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
            return new Response(
                JSON.stringify({
                    files: matched.map((f) => ({
                        id: f.id,
                        name: f.name,
                        modifiedTime: f.modifiedTime,
                        webViewLink: f.webViewLink,
                        trashed: f.trashed,
                        appProperties: f.appProperties,
                    })),
                }),
                { status: 200, headers: { "content-type": "application/json" } },
            );
        }

        const fileApiMatch = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
        if (url.origin === "https://www.googleapis.com" && fileApiMatch && method === "GET") {
            requests.push({ method, url: urlStr, auth });
            const fileId = decodeURIComponent(fileApiMatch[1]!);
            const record = files.get(fileId);
            if (!record) {
                return new Response('{"error":{"message":"File not found: secret-debug-meta"}}', { status: 404 });
            }
            if (url.searchParams.get("alt") === "media") {
                return new Response(record.content, {
                    status: 200,
                    headers: {
                        "content-type": "application/json",
                        "content-length": String(new TextEncoder().encode(record.content).byteLength),
                    },
                });
            }
            return new Response(
                JSON.stringify({
                    id: record.id,
                    name: record.name,
                    modifiedTime: record.modifiedTime,
                    webViewLink: record.webViewLink,
                    trashed: record.trashed,
                    appProperties: record.appProperties,
                }),
                { status: 200, headers: { "content-type": "application/json" } },
            );
        }

        if (url.origin === "https://www.googleapis.com" && url.pathname === "/upload/drive/v3/files" && method === "POST") {
            const { metadata, content } = await parseMultipartBody(init?.body);
            requests.push({ method, url: urlStr, auth, metadata });
            const id = `drive-file-${nextId++}`;
            const record: StoredDriveRecord = {
                id,
                name: String(metadata.name ?? "wf-tracker-progress.json"),
                modifiedTime: `2026-12-26T12:00:${String(nextId).padStart(2, "0")}.000Z`,
                webViewLink: `https://drive.google.com/file/d/${id}/view`,
                trashed: false,
                appProperties: metadata.appProperties as Record<string, string> | undefined,
                content,
            };
            files.set(id, record);
            return new Response(
                JSON.stringify({
                    id: record.id,
                    name: record.name,
                    modifiedTime: record.modifiedTime,
                    webViewLink: record.webViewLink,
                    appProperties: record.appProperties,
                }),
                { status: 200, headers: { "content-type": "application/json" } },
            );
        }

        const uploadPatchMatch = url.pathname.match(/^\/upload\/drive\/v3\/files\/([^/]+)$/);
        if (url.origin === "https://www.googleapis.com" && uploadPatchMatch && method === "PATCH") {
            const { metadata, content } = await parseMultipartBody(init?.body);
            requests.push({ method, url: urlStr, auth, metadata });
            // Real Google Drive API v3 rejects `parents` in files.update body (`fieldNotWritable`).
            if ("parents" in metadata) {
                return new Response(
                    '{"error":{"code":403,"message":"The parents field is not directly writable in update requests. RAW_PROVIDER_DETAIL"}}',
                    { status: 403, headers: { "content-type": "application/json" } },
                );
            }
            const fileId = decodeURIComponent(uploadPatchMatch[1]!);
            const existing = files.get(fileId);
            if (!existing || existing.trashed) {
                return new Response('{"error":{"code":404,"message":"Not Found RAW_PROVIDER_DETAIL"}}', { status: 404 });
            }
            existing.name = String(metadata.name ?? existing.name);
            existing.modifiedTime = `2026-12-26T12:05:${String(nextId++).padStart(2, "0")}.000Z`;
            if (metadata.appProperties) {
                existing.appProperties = {
                    ...existing.appProperties,
                    ...(metadata.appProperties as Record<string, string>),
                };
            }
            existing.content = content;
            return new Response(
                JSON.stringify({
                    id: existing.id,
                    name: existing.name,
                    modifiedTime: existing.modifiedTime,
                    webViewLink: existing.webViewLink,
                    appProperties: existing.appProperties,
                }),
                { status: 200, headers: { "content-type": "application/json" } },
            );
        }

        return new Response("Unhandled synthetic Drive route", { status: 500 });
    });

    return { files, requests, seedFile, fetchHandler };
}

describe("Google Drive per-scope isolation & SEC-008 ingress bounds", () => {
    let storage: MemoryStorage;
    let gis: MockGisController;

    beforeEach(() => {
        storage = new MemoryStorage();
        gis = createMockGis();
        vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "synthetic-client-id.apps.googleusercontent.com");
        vi.stubGlobal("localStorage", storage);
        vi.stubGlobal("window", {
            google: { accounts: { oauth2: gis.oauth2 } },
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        });
        setStorageScope(null);
        resetDriveSessionForScopeSwitch();
    });

    afterEach(() => {
        setStorageScope(null);
        resetDriveSessionForScopeSwitch();
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it("never silently reuses legacy origin-global localStorage metadata in guest or signed-in scopes, and separates null guest from uid='guest'", async () => {
        storage.setItem("wft_gdrive_file_id", "legacy-file-id");
        storage.setItem("wft_gdrive_connected", "1");
        storage.setItem("wft_gdrive_last_sync", "2026-01-01T00:00:00.000Z");
        storage.setItem("wft_gdrive_last_link", "https://drive.google.com/file/d/legacy/view");

        expect(isConfigured()).toBe(true);

        // Guest (null) must NOT inherit legacy unknown-actor metadata
        setStorageScope(null);
        expect(wasConnected()).toBe(false);
        expect(getLastSyncTime()).toBeNull();
        expect(getLastSyncLink()).toBeNull();

        // Signed-in UIDs must NOT inherit legacy metadata either
        setStorageScope("uid-alpha");
        expect(wasConnected()).toBe(false);
        expect(getLastSyncTime()).toBeNull();
        expect(getLastSyncLink()).toBeNull();

        // Guest channel (null) vs literal UID "guest" must not collide
        const drive = createSyntheticDriveServer();
        vi.stubGlobal("fetch", drive.fetchHandler);
        gis.setAutoGrant("tok-guest-null");

        setStorageScope(null);
        await connect();
        await saveToGoogleDrive('{"scope":"guest-null"}');
        expect(wasConnected(null)).toBe(true);
        expect(wasConnected("guest")).toBe(false);
        expect(getLastSyncTime("guest")).toBeNull();

        // Legacy keys remain unread and untouched
        expect(storage.getItem("wft_gdrive_file_id")).toBe("legacy-file-id");
    });

    it("isolates dual Hub UIDs and guest under the same Google account via opaque appProperties without plain UID, blocks legacy silent reuse, and preserves cross-device restore for same signed-in UID", async () => {
        const drive = createSyntheticDriveServer();
        vi.stubGlobal("fetch", drive.fetchHandler);

        // Pre-existing legacy unscoped backup in the same Google Drive
        const legacyFile = drive.seedFile({
            id: "legacy-unscoped-id",
            name: "wf-tracker-progress.json",
            content: '{"owner":"unknown-legacy-actor"}',
        });

        const secretUidA = "firebase-uid-alpha-998877";
        const secretUidB = "firebase-uid-beta-112233";

        // 1. UID A connects and saves
        setStorageScope(secretUidA);
        gis.setAutoGrant("same-google-oauth-token");
        await connect();
        expect(isConnected()).toBe(true);

        const saveA1 = await saveToGoogleDrive('{"owner":"A","rev":1}');
        expect(saveA1.id).not.toBe(legacyFile.id);
        expect(drive.files.get(legacyFile.id)?.content).toBe('{"owner":"unknown-legacy-actor"}');

        // Verify PATCH update on second save succeeds without creating duplicates or sending forbidden `parents`
        const saveA2 = await saveToGoogleDrive('{"owner":"A","rev":2}');
        expect(saveA2.id).toBe(saveA1.id);
        expect(drive.files.get(saveA1.id)?.content).toBe('{"owner":"A","rev":2}');

        // Assert zero plain UID exposure in Drive metadata, file names, or query URLs
        const recordA = drive.files.get(saveA1.id)!;
        expect(recordA.name).not.toContain(secretUidA);
        expect(JSON.stringify(recordA.appProperties)).not.toContain(secretUidA);
        expect(recordA.appProperties?.thScope).toMatch(/^u_[0-9a-f]{32,}$/);
        for (const [k, v] of Object.entries(recordA.appProperties ?? {})) {
            expect(new TextEncoder().encode(k).byteLength + new TextEncoder().encode(v).byteLength).toBeLessThanOrEqual(124);
        }
        for (const req of drive.requests) {
            expect(req.url).not.toContain(secretUidA);
            expect(req.url).not.toContain(encodeURIComponent(secretUidA));
        }

        // 2. Switch to UID B in the same browser tab -> prior OAuth token must be cleared immediately
        setStorageScope(secretUidB);
        expect(isConnected()).toBe(false);
        expect(wasConnected()).toBe(false);

        // UID B connects to the SAME Google Drive account
        await connect();
        // UID B has no backup yet: Restore MUST NOT find UID A's file or the legacy unscoped file
        await expect(restoreFromGoogleDrive()).rejects.toThrow(/Replace from Backup File|Merge from File|No .*backup/i);

        // UID B saves its own backup -> creates a distinct file without overwriting UID A or legacy
        const saveB = await saveToGoogleDrive('{"owner":"B","rev":1}');
        expect(saveB.id).not.toBe(saveA1.id);
        expect(saveB.id).not.toBe(legacyFile.id);
        expect(drive.files.get(saveA1.id)?.content).toBe('{"owner":"A","rev":2}');
        expect(drive.files.get(legacyFile.id)?.content).toBe('{"owner":"unknown-legacy-actor"}');

        // 3. Switch to Guest (null) under the SAME Google Drive account -> isolated guest channel
        setStorageScope(null);
        expect(isConnected()).toBe(false);
        await connect();
        await expect(restoreFromGoogleDrive()).rejects.toThrow(/No .*backup/i);
        const saveGuest = await saveToGoogleDrive('{"owner":"guest","rev":1}');
        expect(saveGuest.id).not.toBe(saveA1.id);
        expect(saveGuest.id).not.toBe(saveB.id);
        expect(getDriveBackupFileName(null)).toBe("wf-tracker-progress-guest.json");

        // 4. Legitimate cross-device restore for same signed-in UID (empty localStorage on Device 2!)
        storage.clear();
        resetDriveSessionForScopeSwitch();
        setStorageScope(secretUidA);
        expect(wasConnected()).toBe(false);
        await connect();
        const restoredOnDevice2 = await restoreFromGoogleDrive();
        expect(restoredOnDevice2).toBe('{"owner":"A","rev":2}');

        // 5. Defense-in-depth: tampered cross-scope & legacy cached fileId + permissive search response
        const permissiveDrive = createSyntheticDriveServer({ ignoreQueryFilter: true });
        for (const record of drive.files.values()) {
            permissiveDrive.seedFile(record);
        }
        vi.stubGlobal("fetch", permissiveDrive.fetchHandler);
        storage.clear();
        setStorageScope(secretUidB);
        await connect();
        // Tamper UID B's cached fileId to point at UID A's file first, then legacy file
        const encodedB = encodeURIComponent(secretUidB);
        storage.setItem(`wft_gdrive_v2_file_id_user_${encodedB}`, saveA1.id);
        expect(await restoreFromGoogleDrive()).toBe('{"owner":"B","rev":1}');
        storage.setItem(`wft_gdrive_v2_file_id_user_${encodedB}`, legacyFile.id);
        const saveBAfterTamper = await saveToGoogleDrive('{"owner":"B","rev":2}');
        expect(saveBAfterTamper.id).toBe(saveB.id);
        expect(permissiveDrive.files.get(saveA1.id)?.content).toBe('{"owner":"A","rev":2}');
        expect(permissiveDrive.files.get(legacyFile.id)?.content).toBe('{"owner":"unknown-legacy-actor"}');

        // 6. Reconnecting same Hub UID to a different Google account where old cached fileId returns 403
        const secondGoogleDrive = createSyntheticDriveServer();
        vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.includes(`/drive/v3/files/${encodeURIComponent(saveB.id)}`)) {
                return new Response('{"error":{"code":403,"message":"RAW_CROSS_GOOGLE_403"}}', { status: 403 });
            }
            return secondGoogleDrive.fetchHandler(input, init);
        }));
        storage.setItem(`wft_gdrive_v2_file_id_user_${encodedB}`, saveB.id);
        const savedOnSecondGoogle = await saveToGoogleDrive('{"owner":"B","googleAcct":2}');
        expect(savedOnSecondGoogle.id).not.toBe(saveB.id);
        expect(secondGoogleDrive.files.get(savedOnSecondGoogle.id)?.content).toBe('{"owner":"B","googleAcct":2}');
    });

    it("never initiates automatic OAuth when token is missing or expired; distinguishes disconnect (revoke) from forgetDriveBrowserConnection", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-26T15:00:00.000Z"));
        const drive = createSyntheticDriveServer();
        vi.stubGlobal("fetch", drive.fetchHandler);

        setStorageScope("uid-1");

        // Missing token: tryAutoConnect, save, and restore MUST NOT call requestAccessToken
        await expect(tryAutoConnect()).resolves.toBe(false);
        await expect(saveToGoogleDrive('{"x":1}')).rejects.toThrow(/connect|expired/i);
        await expect(restoreFromGoogleDrive()).rejects.toThrow(/connect|expired/i);
        expect(gis.requestAccessTokenSpy).not.toHaveBeenCalled();

        // Explicit connect requests consent token
        gis.setAutoGrant("token-uid-1", 120); // expires in 120s
        await connect();
        expect(gis.requestAccessTokenSpy).toHaveBeenCalledTimes(1);
        expect(gis.requestAccessTokenSpy).toHaveBeenLastCalledWith({ prompt: "consent" });
        expect(isConnected()).toBe(true);
        expect(wasConnected("uid-1")).toBe(true);
        await saveToGoogleDrive('{"x":1}');
        expect(getLastSyncTime("uid-1")).toBeTruthy();

        // Also seed uid-2 connection metadata so we verify per-scope isolation on forget/disconnect
        setStorageScope("uid-2");
        gis.setAutoGrant("token-uid-2", 3600);
        await connect();
        await saveToGoogleDrive('{"x":2}');
        expect(wasConnected("uid-2")).toBe(true);

        // Return to uid-1, connect, then advance clock past expiry window (120s - 60s safety margin)
        setStorageScope("uid-1");
        gis.setAutoGrant("token-uid-1-short", 120);
        await connect();
        expect(gis.requestAccessTokenSpy).toHaveBeenCalledTimes(3);

        vi.advanceTimersByTime(65_000);
        expect(isConnected()).toBe(false);
        expect(wasConnected("uid-1")).toBe(true);

        // Expired token: save/restore MUST NOT silently trigger acquireToken("")
        await expect(saveToGoogleDrive('{"x":3}')).rejects.toThrow(/connect|expired/i);
        await expect(restoreFromGoogleDrive()).rejects.toThrow(/connect|expired/i);
        expect(gis.requestAccessTokenSpy).toHaveBeenCalledTimes(3);

        // Forget on expired session clears uid-1 browser refs WITHOUT calling revoke and leaves uid-2 intact
        forgetDriveBrowserConnection();
        expect(wasConnected("uid-1")).toBe(false);
        expect(getLastSyncTime("uid-1")).toBeNull();
        expect(getLastSyncLink("uid-1")).toBeNull();
        expect(wasConnected("uid-2")).toBe(true);
        expect(gis.revokeSpy).not.toHaveBeenCalled();

        // Reconnect uid-1, then test forget while active (still NO revoke) vs disconnect (DOES revoke)
        gis.setAutoGrant("token-uid-1-reconnected", 3600);
        await connect();
        expect(isConnected()).toBe(true);
        forgetDriveBrowserConnection();
        expect(isConnected()).toBe(false);
        expect(wasConnected("uid-1")).toBe(false);
        expect(gis.revokeSpy).not.toHaveBeenCalled();

        gis.setAutoGrant("token-uid-1-for-revoke", 3600);
        await connect();
        await disconnect();
        expect(gis.revokeSpy).toHaveBeenCalledTimes(1);
        expect(gis.revokeSpy.mock.calls[0]?.[0]).toBe("token-uid-1-for-revoke");
        expect(isConnected()).toBe(false);
        expect(wasConnected("uid-1")).toBe(false);
        expect(wasConnected("uid-2")).toBe(true);
    });

    it("discards late OAuth callbacks and stale network responses across A->B and same-UID A->null->A (ABA)", async () => {
        // 1. Same-UID ABA during pending OAuth popup (`uid-a` -> `null` -> `uid-a`)
        setStorageScope("uid-a");
        gis.setAutoGrant(null); // manual callback control
        const connectPromise = connect();
        await vi.waitFor(() => expect(gis.requests.length).toBe(1));

        // Switch away and back to the SAME UID ("uid-a" -> null -> "uid-a")
        setStorageScope(null);
        setStorageScope("uid-a");

        gis.requests[0]!.succeed("stale-aba-token", 3600);
        await expect(connectPromise).rejects.toThrow(/changed|reconnect/i);
        expect(isConnected()).toBe(false);
        expect(wasConnected("uid-a")).toBe(false);
        // Revoke stale token if issued after session changed
        expect(gis.revokeSpy).toHaveBeenCalledWith("stale-aba-token", expect.any(Function));

        // 2. Same-UID ABA and A->B during in-flight restoreFromGoogleDrive / saveToGoogleDrive
        gis.setAutoGrant("valid-a-token-1", 3600);
        await connect();

        const findDeferred = createDeferred<Response>();
        const followUpFetchSpy = vi.fn();
        vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("/drive/v3/files?")) {
                return findDeferred.promise;
            }
            followUpFetchSpy(url);
            return Promise.resolve(new Response("{}", { status: 200 }));
        }));

        const saveInFlight = saveToGoogleDrive('{"aba":true}');
        await Promise.resolve();

        // ABA switch: uid-a -> null -> uid-a
        setStorageScope(null);
        setStorageScope("uid-a");

        findDeferred.resolve(
            new Response(JSON.stringify({ files: [] }), {
                status: 200,
                headers: { "content-type": "application/json" },
            }),
        );

        await expect(saveInFlight).rejects.toThrow(/changed|reconnect/i);
        // Must NOT have proceeded to POST upload or written sync timestamps after ABA switch
        expect(followUpFetchSpy).not.toHaveBeenCalled();
        expect(getLastSyncTime("uid-a")).toBeNull();
    });

    it("enforces SEC-008 byte bounds on save/restore and never prints raw Google OAuth or HTTP provider bodies", async () => {
        setStorageScope("uid-sec008");
        gis.setAutoGrant(null);

        // Raw GIS error_description must never be echoed into Error.message
        const badConnect = connect();
        await vi.waitFor(() => expect(gis.requests.length).toBe(1));
        gis.requests[0]!.failResponse("access_denied", "RAW_OAUTH_PROVIDER_SECRET_user@corp.internal_token_999");
        try {
            await badConnect;
            expect.unreachable("Expected connect() to reject on access_denied");
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            expect(msg).not.toContain("RAW_OAUTH_PROVIDER_SECRET");
            expect(msg).not.toContain("user@corp.internal");
        }

        // Connect cleanly
        gis.setAutoGrant("sec008-token", 3600);
        await connect();

        // Oversized save rejected before any network call
        const fetchSpy = vi.fn();
        vi.stubGlobal("fetch", fetchSpy);
        const oversizedJson = "x".repeat(MAX_IMPORT_BYTES + 32);
        await expect(saveToGoogleDrive(oversizedJson)).rejects.toThrow(/byte limit/i);
        expect(fetchSpy).not.toHaveBeenCalled();

        // Non-OK upload/download responses must cancel body, never echo raw provider body, and clear token on 401
        const rawProviderBody = '{"error":{"code":500,"message":"RAW_GOOGLE_HTTP_BODY_project_9918273_email_leak@example.com"}}';
        vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("/drive/v3/files?")) {
                return new Response(JSON.stringify({ files: [] }), { status: 200 });
            }
            return new Response(rawProviderBody, { status: 500 });
        }));

        try {
            await saveToGoogleDrive('{"small":true}');
            expect.unreachable("Expected saveToGoogleDrive to fail on HTTP 500");
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            expect(msg).not.toContain("RAW_GOOGLE_HTTP_BODY");
            expect(msg).not.toContain("email_leak@example.com");
        }

        // Oversized streaming restore (> MAX_IMPORT_BYTES despite missing/small Content-Length) cancels stream
        const drive = createSyntheticDriveServer();
        vi.stubGlobal("fetch", drive.fetchHandler);
        const saved = await saveToGoogleDrive('{"ok":true}');

        let streamCancelled = false;
        vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.includes("alt=media")) {
                const half = Math.floor(MAX_IMPORT_BYTES / 2) + 1024;
                const body = new ReadableStream<Uint8Array>({
                    start(controller) {
                        controller.enqueue(new Uint8Array(half));
                        controller.enqueue(new Uint8Array(half));
                    },
                    cancel() {
                        streamCancelled = true;
                    },
                });
                return new Response(body, { status: 200, headers: { "content-length": "128" } });
            }
            return drive.fetchHandler(input, init);
        }));

        await expect(restoreFromGoogleDrive()).rejects.toThrow(/byte limit/i);
        expect(streamCancelled).toBe(true);
        expect(saved.id).toBeTruthy();

        // 401 response invalidates active session token without leaking raw body
        vi.stubGlobal("fetch", vi.fn(async () =>
            new Response("RAW_401_TOKEN_DEBUG_BODY", { status: 401 }),
        ));
        try {
            await restoreFromGoogleDrive();
            expect.unreachable("Expected 401 failure");
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            expect(msg).not.toContain("RAW_401_TOKEN_DEBUG_BODY");
        }
        expect(isConnected()).toBe(false);

        // Link sanitizer still enforces strict https Drive/Docs hosts
        expect(sanitizeGoogleDriveLink("https://drive.google.com/file/d/123/view")).toBe("https://drive.google.com/file/d/123/view");
        expect(sanitizeGoogleDriveLink("javascript:alert(1)")).toBeNull();
    });
});
