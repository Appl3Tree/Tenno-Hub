import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchOfficialProfileViaExtension } from "../profileApi";
import {
    EXT_AUTOSYNC_COOLDOWN_MS,
    _resetProfileExtensionDetectionForTests,
    detectAccountIdViaExtension,
    getExtensionAutoSyncEnabled,
    isProfileExtensionInstalled,
    recordExtensionAutoSyncAttempt,
    runExtensionAutoSync,
    setExtensionAutoSyncEnabled,
    shouldRunExtensionAutoSync,
    startExtensionAutoSyncScheduler,
    subscribeProfileExtensionInstalled,
    type ExtensionAutoSyncOutcome,
} from "../profileExtension";
import {
    buildOfficialProfileEndpoint,
    detectAccountIdForMessage,
    fetchOfficialProfileForMessage,
    isAllowedSenderUrl,
} from "../../../extensions/profile-sync/background.js";

class MemoryStorage implements Storage {
    private map = new Map<string, string>();
    get length(): number { return this.map.size; }
    clear(): void { this.map.clear(); }
    getItem(key: string): string | null { return this.map.get(key) ?? null; }
    key(index: number): string | null { return Array.from(this.map.keys())[index] ?? null; }
    removeItem(key: string): void { this.map.delete(key); }
    setItem(key: string, value: string): void { this.map.set(key, value); }
}

function createFakeWindow(origin = "https://appl3tree.github.io") {
    const messageListeners = new Set<(event: MessageEvent) => void>();
    const customListeners = new Map<string, Set<() => void>>();
    const posted: Array<{ data: unknown; targetOrigin: string }> = [];

    const fakeWindow = {
        location: { origin },
        addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
            if (typeof listener !== "function") return;
            if (type === "message") {
                messageListeners.add(listener as (event: MessageEvent) => void);
            } else {
                const set = customListeners.get(type) ?? new Set();
                set.add(listener as () => void);
                customListeners.set(type, set);
            }
        },
        removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
            if (typeof listener !== "function") return;
            if (type === "message") {
                messageListeners.delete(listener as (event: MessageEvent) => void);
            } else {
                customListeners.get(type)?.delete(listener as () => void);
            }
        },
        postMessage(data: unknown, targetOrigin: string) {
            posted.push({ data, targetOrigin });
        },
        dispatchMessage(data: unknown, overrides?: { source?: unknown; origin?: string }) {
            const event = {
                data,
                source: overrides && "source" in overrides ? overrides.source : fakeWindow,
                origin: overrides?.origin ?? origin,
            } as MessageEvent;
            for (const listener of Array.from(messageListeners)) {
                listener(event);
            }
        },
        dispatchCustom(type: string) {
            for (const listener of Array.from(customListeners.get(type) ?? [])) {
                listener();
            }
        },
    };

    return { fakeWindow, posted };
}

afterEach(() => {
    _resetProfileExtensionDetectionForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("Tenno Hub Official Profile Sync extension background handler", () => {
    it("allows only Tenno Hub GitHub Pages and loopback sender URLs", () => {
        expect(isAllowedSenderUrl("https://appl3tree.github.io/Tenno-Hub/")).toBe(true);
        expect(isAllowedSenderUrl("https://appl3tree.github.io/Tenno-Hub/#/imports")).toBe(true);
        expect(isAllowedSenderUrl("http://localhost:5173/")).toBe(true);
        expect(isAllowedSenderUrl("http://127.0.0.1:80/Tenno-Hub/")).toBe(true);

        expect(isAllowedSenderUrl("https://appl3tree.github.io/other-repo/")).toBe(false);
        expect(isAllowedSenderUrl("https://evil.example.com/Tenno-Hub/")).toBe(false);
        expect(isAllowedSenderUrl("https://api.warframe.com/")).toBe(false);
        expect(isAllowedSenderUrl("")).toBe(false);
    });

    it("builds strictly validated official profile endpoints for all platforms", () => {
        expect(buildOfficialProfileEndpoint("PC", "51c925bd1a4d80502e000046"))
            .toBe("https://api.warframe.com/cdn/getProfileViewingData.php?playerId=51c925bd1a4d80502e000046");
        expect(buildOfficialProfileEndpoint("PlayStation", "51c925bd1a4d80502e000046"))
            .toBe("https://api-ps4.warframe.com/cdn/getProfileViewingData.php?playerId=51c925bd1a4d80502e000046");
        expect(buildOfficialProfileEndpoint("Android", "51c925bd1a4d80502e000046"))
            .toBe("https://api-and.warframe.com/cdn/getProfileViewingData.php?playerId=51c925bd1a4d80502e000046");
        expect(buildOfficialProfileEndpoint("pc", "../evil")).toBeNull();
        expect(buildOfficialProfileEndpoint("unknown", "51c925bd1a4d80502e000046")).toBeNull();
    });

    it("fetches official profile with credentials omitted and rejects unauthorized senders", async () => {
        const fetchFn = vi.fn(async () => new Response(JSON.stringify({ Results: [{ DisplayName: "Tenno", PlayerLevel: 30 }] }), { status: 200 }));

        const denied = await fetchOfficialProfileForMessage(
            { type: "tenno-hub:fetch-official-profile", platform: "pc", playerId: "51c925bd1a4d80502e000046" },
            "https://evil.example.com/",
            fetchFn as typeof fetch,
        );
        expect(denied).toMatchObject({ ok: false });
        expect(fetchFn).not.toHaveBeenCalled();

        const allowed = await fetchOfficialProfileForMessage(
            { type: "tenno-hub:fetch-official-profile", platform: "xb", playerId: "51c925bd1a4d80502e000046" },
            "https://appl3tree.github.io/Tenno-Hub/",
            fetchFn as typeof fetch,
        );
        expect(allowed).toMatchObject({ ok: true, status: 200 });
        expect(fetchFn).toHaveBeenCalledWith(
            "https://api-xb1.warframe.com/cdn/getProfileViewingData.php?playerId=51c925bd1a4d80502e000046",
            expect.objectContaining({ method: "GET", cache: "no-store", credentials: "omit" }),
        );
    });

    it("detects Account ID via warframe.com/api/user-data first, then falls back to gid cookie", async () => {
        const userDataFetch = vi.fn(async () => new Response(JSON.stringify({ user_id: "51c925bd1a4d80502e000046" }), { status: 200 }));
        const readGid = vi.fn(async () => "should-not-be-called");
        const fromUserData = await detectAccountIdForMessage(
            { type: "tenno-hub:detect-account-id" },
            "https://appl3tree.github.io/Tenno-Hub/",
            { fetchFn: userDataFetch as typeof fetch, readGidFn: readGid },
        );
        expect(fromUserData).toEqual({
            ok: true,
            playerId: "51c925bd1a4d80502e000046",
            source: "warframe-user-data",
        });
        expect(readGid).not.toHaveBeenCalled();

        const notFoundFetch = vi.fn(async () => new Response("", { status: 404 }));
        const cookieGid = vi.fn(async () => "51c925bd1a4d80502e000046");
        const fromCookie = await detectAccountIdForMessage(
            { type: "tenno-hub:detect-account-id" },
            "https://appl3tree.github.io/Tenno-Hub/",
            { fetchFn: notFoundFetch as typeof fetch, readGidFn: cookieGid },
        );
        expect(fromCookie).toEqual({
            ok: true,
            playerId: "51c925bd1a4d80502e000046",
            source: "warframe-gid-cookie",
        });

        const denied = await detectAccountIdForMessage(
            { type: "tenno-hub:detect-account-id" },
            "https://evil.example.com/",
            { fetchFn: notFoundFetch as typeof fetch, readGidFn: cookieGid },
        );
        expect(denied).toMatchObject({ ok: false });
    });
});

describe("profileExtension browser bridge", () => {
    it("detects extension via pong response and notifies subscribers", () => {
        const { fakeWindow, posted } = createFakeWindow();
        vi.stubGlobal("window", fakeWindow);
        vi.stubGlobal("document", { documentElement: { dataset: {} } });

        const onChange = vi.fn();
        expect(isProfileExtensionInstalled()).toBe(false);
        const unsubscribe = subscribeProfileExtensionInstalled(onChange);
        expect(posted).toEqual([
            { data: { type: "tenno-hub:profile-extension-ping" }, targetOrigin: "https://appl3tree.github.io" },
        ]);

        // Cross-origin pong must be ignored
        fakeWindow.dispatchMessage({ type: "tenno-hub:profile-extension-pong" }, { origin: "https://evil.example.com" });
        expect(isProfileExtensionInstalled()).toBe(false);

        fakeWindow.dispatchMessage({ type: "tenno-hub:profile-extension-pong", version: "1.0.0" });
        expect(isProfileExtensionInstalled()).toBe(true);
        expect(onChange).toHaveBeenCalledTimes(1);
        unsubscribe();
    });

    it("correlates requestId and validates official profile JSON returned by extension", async () => {
        const { fakeWindow, posted } = createFakeWindow();
        vi.stubGlobal("window", fakeWindow);

        const promise = fetchOfficialProfileViaExtension("pc", "51c925bd1a4d80502e000046", {
            requestId: "req-1",
            timeoutMs: 1000,
        });

        expect(posted).toEqual([
            {
                data: {
                    type: "tenno-hub:profile-extension-fetch",
                    requestId: "req-1",
                    platform: "pc",
                    playerId: "51c925bd1a4d80502e000046",
                },
                targetOrigin: "https://appl3tree.github.io",
            },
        ]);

        // Mismatched requestId is ignored
        fakeWindow.dispatchMessage({
            type: "tenno-hub:profile-extension-result",
            requestId: "other-req",
            ok: false,
            error: "wrong request",
        });

        const raw = JSON.stringify({
            Results: [{
                DisplayName: "ExtensionTenno",
                PlayerLevel: 28,
                LoadOutInventory: { XPInfo: [] },
                Missions: [],
            }],
        });
        fakeWindow.dispatchMessage({
            type: "tenno-hub:profile-extension-result",
            requestId: "req-1",
            ok: true,
            raw,
        });

        await expect(promise).resolves.toEqual({
            raw,
            displayName: "ExtensionTenno",
            masteryRank: 28,
        });
    });

    it("detects Account ID over postMessage and enforces 15-minute auto-sync cooldown and toggle", async () => {
        const { fakeWindow, posted } = createFakeWindow();
        const storage = new MemoryStorage();
        vi.stubGlobal("window", fakeWindow);
        vi.stubGlobal("localStorage", storage);

        const detectPromise = detectAccountIdViaExtension({ requestId: "det-1", timeoutMs: 1000 });
        expect(posted).toEqual([
            { data: { type: "tenno-hub:profile-extension-detect-id", requestId: "det-1" }, targetOrigin: "https://appl3tree.github.io" },
        ]);
        fakeWindow.dispatchMessage({
            type: "tenno-hub:profile-extension-detect-id-result",
            requestId: "det-1",
            ok: true,
            playerId: "51c925bd1a4d80502e000046",
            source: "warframe-gid-cookie",
        });
        await expect(detectPromise).resolves.toEqual({
            ok: true,
            playerId: "51c925bd1a4d80502e000046",
            source: "warframe-gid-cookie",
        });

        const t0 = Date.parse("2026-12-24T20:00:00.000Z");
        expect(getExtensionAutoSyncEnabled()).toBe(true);
        expect(shouldRunExtensionAutoSync(t0)).toBe(true);

        recordExtensionAutoSyncAttempt(t0);
        expect(shouldRunExtensionAutoSync(t0 + EXT_AUTOSYNC_COOLDOWN_MS - 1)).toBe(false);
        expect(shouldRunExtensionAutoSync(t0 + EXT_AUTOSYNC_COOLDOWN_MS)).toBe(true);

        setExtensionAutoSyncEnabled(false);
        expect(getExtensionAutoSyncEnabled()).toBe(false);
        expect(shouldRunExtensionAutoSync(t0 + EXT_AUTOSYNC_COOLDOWN_MS * 2)).toBe(false);
    });

    it("completes zero-Account-ID detect -> setAccountId -> import even when effect re-runs mid-flight, and only locks DE cooldown on DE fetch", async () => {
        const storage = new MemoryStorage();
        vi.stubGlobal("localStorage", storage);

        const t0 = Date.parse("2026-12-24T20:00:00.000Z");

        // 1. Failed Account ID detection must NOT lock the 15-minute DE cooldown
        const fetchOnMiss = vi.fn();
        const importOnMiss = vi.fn();
        const miss = await runExtensionAutoSync({
            accountId: "",
            platform: "pc",
            setAccountId: () => true,
            detectAccountId: async () => ({ ok: false, error: "not signed in" }),
            fetchOfficialProfile: fetchOnMiss,
            importProfile: importOnMiss,
            nowMs: t0,
        });
        expect(miss).toEqual({ status: "skipped" });
        expect(fetchOnMiss).not.toHaveBeenCalled();
        expect(shouldRunExtensionAutoSync(t0 + 1000)).toBe(true);

        // 2. Successful detect -> setAccountId triggering an overlapping re-run still imports cleanly
        _resetProfileExtensionDetectionForTests();
        const importedPayloads: string[] = [];
        const syncedTimestamps: string[] = [];
        let overlappingOutcome: ExtensionAutoSyncOutcome | null = null;

        const first = await runExtensionAutoSync({
            accountId: "",
            platform: "pc",
            detectAccountId: async () => ({ ok: true, playerId: "51c925bd1a4d80502e000046", source: "warframe-gid-cookie" }),
            setAccountId: (id) => {
                // Simulate React re-running useEffect when accountId changes mid-flight
                void runExtensionAutoSync({
                    accountId: id,
                    platform: "pc",
                    setAccountId: () => true,
                    fetchOfficialProfile: async () => ({ raw: "should-not-run" }),
                    importProfile: async () => ({ ok: true }),
                    nowMs: t0 + 100,
                }).then((res) => { overlappingOutcome = res; });
                return true;
            },
            fetchOfficialProfile: async (_platform, id) => ({ raw: `{"Results":[{"DisplayName":"${id}","PlayerLevel":25}]}` }),
            importProfile: async (raw) => {
                importedPayloads.push(raw);
                return { ok: true };
            },
            nowMs: t0 + 1000,
            onSynced: (ts) => syncedTimestamps.push(ts),
        });

        expect(first.status).toBe("synced");
        expect(importedPayloads).toHaveLength(1);
        expect(importedPayloads[0]).toContain("51c925bd1a4d80502e000046");
        expect(syncedTimestamps).toHaveLength(1);
        expect(overlappingOutcome).toEqual({ status: "skipped" });
        expect(shouldRunExtensionAutoSync(t0 + 1000 + EXT_AUTOSYNC_COOLDOWN_MS - 1)).toBe(false);
    });

    it("reserves the shared 15-minute DE cooldown before fetching, keeps Last imported success-only, and re-runs every 15 minutes while open", async () => {
        vi.useFakeTimers();
        const t0 = Date.parse("2026-12-24T20:00:00.000Z");
        vi.setSystemTime(t0);

        const storage = new MemoryStorage();
        const { fakeWindow } = createFakeWindow();
        vi.stubGlobal("window", fakeWindow);
        vi.stubGlobal("localStorage", storage);
        vi.stubGlobal("document", {
            visibilityState: "visible",
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        });

        let attempt = 0;
        let secondTabAllowedMidFetch: boolean | null = null;
        const errors: string[] = [];
        const synced: string[] = [];
        const fetchOfficialProfile = vi.fn(async () => {
            attempt += 1;
            if (attempt === 1) {
                // Reservation must already be in localStorage before the fetch completes so another tab cannot double-fetch
                secondTabAllowedMidFetch = shouldRunExtensionAutoSync(Date.now());
                throw new Error("HTTP 429 Too Many Requests");
            }
            return { raw: `{"Results":[{"DisplayName":"Tenno","PlayerLevel":30}]}` };
        });
        const importProfile = vi.fn(async () => ({ ok: true }));

        const stop = startExtensionAutoSyncScheduler(() => ({
            accountId: "51c925bd1a4d80502e000046",
            platform: "pc",
            setAccountId: () => true,
            fetchOfficialProfile,
            importProfile,
            onSynced: (ts) => synced.push(ts),
            onError: (msg) => errors.push(msg),
        }));

        // Initial attempt runs immediately, reserves cooldown before fetch, and fails with 429
        await vi.advanceTimersByTimeAsync(0);
        expect(fetchOfficialProfile).toHaveBeenCalledTimes(1);
        expect(secondTabAllowedMidFetch).toBe(false);
        expect(errors).toEqual(["HTTP 429 Too Many Requests"]);
        expect(synced).toHaveLength(0);
        // "Last imported" stays untouched on failed sync
        expect(storage.getItem("wft_last_profile_import")).toBeNull();

        // Must NOT retry early at 1 minute or 14 minutes after a 429
        await vi.advanceTimersByTimeAsync(EXT_AUTOSYNC_COOLDOWN_MS - 60_000);
        expect(fetchOfficialProfile).toHaveBeenCalledTimes(1);

        // Retries automatically once the full 15-minute DE window elapses and succeeds
        await vi.advanceTimersByTimeAsync(60_000);
        expect(fetchOfficialProfile).toHaveBeenCalledTimes(2);
        expect(importProfile).toHaveBeenCalledTimes(1);
        expect(synced).toHaveLength(1);
        expect(storage.getItem("wft_last_profile_import")).toBe(synced[0]);

        // Fires automatically again 15 minutes later while the tab stays open
        await vi.advanceTimersByTimeAsync(EXT_AUTOSYNC_COOLDOWN_MS);
        expect(fetchOfficialProfile).toHaveBeenCalledTimes(3);
        expect(importProfile).toHaveBeenCalledTimes(2);
        expect(synced).toHaveLength(2);

        stop();
        // Stopped scheduler no longer polls
        await vi.advanceTimersByTimeAsync(EXT_AUTOSYNC_COOLDOWN_MS * 2);
        expect(fetchOfficialProfile).toHaveBeenCalledTimes(3);
    });
});
