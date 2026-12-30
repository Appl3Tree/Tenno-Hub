import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchOfficialProfileViaExtension } from "../profileApi";
import productionManifest from "../../../extensions/profile-sync/manifest.json";
import {
    EXT_AUTOSYNC_COOLDOWN_MS,
    PROFILE_EXTENSION_VERSION,
    PROFILE_EXTENSION_ZIP_FILENAME,
    _resetProfileExtensionDetectionForTests,
    detectAccountIdViaExtension,
    formatProfileExtensionError,
    getExtensionAutoSyncEnabled,
    getProfileExtensionVersion,
    getProfileExtensionZipUrl,
    isProfileExtensionInstalled,
    isProfileExtensionOutdated,
    recordExtensionAutoSyncAttempt,
    runExtensionAutoSync,
    setExtensionAutoSyncEnabled,
    shouldRunExtensionAutoSync,
    startExtensionAutoSyncScheduler,
    subscribeProfileExtensionInstalled,
} from "../profileExtension";
import { invalidateProfileSession, setStorageScope } from "../../store/scopedStorageCore";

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
    setStorageScope(null);
    _resetProfileExtensionDetectionForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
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

        fakeWindow.dispatchMessage({ type: "tenno-hub:profile-extension-pong", version: "1.1.0" });
        expect(isProfileExtensionInstalled()).toBe(true);
        expect(getProfileExtensionVersion()).toBe("1.1.0");
        expect(isProfileExtensionOutdated()).toBe(true);
        expect(onChange).toHaveBeenCalledTimes(1);

        fakeWindow.dispatchMessage({ type: "tenno-hub:profile-extension-pong", version: PROFILE_EXTENSION_VERSION });
        expect(getProfileExtensionVersion()).toBe(PROFILE_EXTENSION_VERSION);
        expect(isProfileExtensionOutdated()).toBe(false);
        expect(onChange).toHaveBeenCalledTimes(2);
        unsubscribe();
    });

    it("keeps extension ZIP version aligned with manifest.json and formats bridge errors cleanly", () => {
        expect(PROFILE_EXTENSION_VERSION).toBe(productionManifest.version);
        expect(PROFILE_EXTENSION_ZIP_FILENAME).toBe(`tenno-hub-profile-sync-v${productionManifest.version}.zip`);
        expect(getProfileExtensionZipUrl()).toBe(`${import.meta.env.BASE_URL}downloads/tenno-hub-profile-sync-v${productionManifest.version}.zip`);

        expect(formatProfileExtensionError(new Error("Extension context invalidated."))).toBe(
            "The extension was reloaded or updated. Refresh this Tenno Hub tab and try again.",
        );
        expect(formatProfileExtensionError("The extension was reloaded or updated. Refresh this Tenno Hub tab and try again.")).toBe(
            "The extension was reloaded or updated. Refresh this Tenno Hub tab and try again.",
        );
        expect(formatProfileExtensionError("Open the Tenno Hub Profile Sync extension and select Allow profile sync.")).toBe(
            "Open the Tenno Hub Profile Sync extension and select Allow profile sync.",
        );
        expect(formatProfileExtensionError("Enter your Warframe Account ID manually, or open the extension and select Enable Account ID detection.")).toBe(
            "Enter your Warframe Account ID manually, or open the extension and select Enable Account ID detection.",
        );
        expect(formatProfileExtensionError("Sign in to https://www.warframe.com in this browser or enter your Warframe Account ID manually.")).toBe(
            "Sign in to https://www.warframe.com in this browser or enter your Warframe Account ID manually.",
        );
        expect(formatProfileExtensionError(new Error("HTTP 503 Service Unavailable."))).toBe(
            "Extension sync failed: HTTP 503 Service Unavailable.",
        );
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
                    trigger: "manual",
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
            { data: { type: "tenno-hub:profile-extension-detect-id", requestId: "det-1", trigger: "manual" }, targetOrigin: "https://appl3tree.github.io" },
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
        storage.setItem("wft_ext_autosync_enabled_v1", "1");
        expect(getExtensionAutoSyncEnabled()).toBe(false);
        expect(shouldRunExtensionAutoSync(t0)).toBe(false);
        setExtensionAutoSyncEnabled(true);
        expect(shouldRunExtensionAutoSync(t0)).toBe(true);

        recordExtensionAutoSyncAttempt(t0);
        expect(shouldRunExtensionAutoSync(t0 + EXT_AUTOSYNC_COOLDOWN_MS - 1)).toBe(false);
        expect(shouldRunExtensionAutoSync(t0 + EXT_AUTOSYNC_COOLDOWN_MS)).toBe(true);

        setExtensionAutoSyncEnabled(false);
        expect(getExtensionAutoSyncEnabled()).toBe(false);
        expect(shouldRunExtensionAutoSync(t0 + EXT_AUTOSYNC_COOLDOWN_MS * 2)).toBe(false);
    });

    it("never looks up a new account in the background, even after local opt-in", async () => {
        vi.stubGlobal("localStorage", new MemoryStorage());
        setExtensionAutoSyncEnabled(true);
        const fetchOfficialProfile = vi.fn();
        const importProfile = vi.fn();
        const result = await runExtensionAutoSync({ accountId: "", platform: "pc", fetchOfficialProfile, importProfile });
        expect(result.status).toBe("skipped");
        expect(fetchOfficialProfile).not.toHaveBeenCalled();
        expect(importProfile).not.toHaveBeenCalled();
    });

    it.each(["profile switch", "identity change", "opt-out and back in"])("does not import a deferred fetch after %s", async (change) => {
        const storage = new MemoryStorage();
        vi.stubGlobal("localStorage", storage);
        setStorageScope("synthetic-a");
        setExtensionAutoSyncEnabled(true);
        const fetched = Promise.withResolvers<{ raw: string }>();
        const importProfile = vi.fn();
        const pending = runExtensionAutoSync({
            accountId: "0123456789abcdef01234567",
            platform: "pc",
            fetchOfficialProfile: () => fetched.promise,
            importProfile,
        });
        if (change === "profile switch") {
            setStorageScope("synthetic-b");
            expect(getExtensionAutoSyncEnabled()).toBe(false);
            setExtensionAutoSyncEnabled(true);
        } else if (change === "identity change") {
            invalidateProfileSession();
        } else {
            setExtensionAutoSyncEnabled(false);
            setExtensionAutoSyncEnabled(true);
        }
        fetched.resolve({ raw: '{"Results":[{"DisplayName":"Synthetic Tenno","PlayerLevel":1}]}' });
        expect(await pending).toEqual({ status: "skipped" });
        expect(importProfile).not.toHaveBeenCalled();
        expect(storage.getItem("wft_last_profile_import")).toBeNull();
    });

    it("reserves the local scheduling window before fetching and only records successful imports", async () => {
        vi.useFakeTimers();
        const t0 = Date.parse("2026-12-24T20:00:00.000Z");
        vi.setSystemTime(t0);

        const storage = new MemoryStorage();
        const { fakeWindow } = createFakeWindow();
        vi.stubGlobal("window", fakeWindow);
        vi.stubGlobal("localStorage", storage);
        setExtensionAutoSyncEnabled(true);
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
        // Unscoped localStorage timestamp must never be written across profiles
        expect(storage.getItem("wft_last_profile_import")).toBeNull();

        // Must NOT retry early at 1 minute or 14 minutes after a 429
        await vi.advanceTimersByTimeAsync(EXT_AUTOSYNC_COOLDOWN_MS - 60_000);
        expect(fetchOfficialProfile).toHaveBeenCalledTimes(1);

        // Retries automatically once the full 15-minute DE window elapses and succeeds
        await vi.advanceTimersByTimeAsync(60_000);
        expect(fetchOfficialProfile).toHaveBeenCalledTimes(2);
        expect(importProfile).toHaveBeenCalledTimes(1);
        expect(synced).toHaveLength(1);
        expect(storage.getItem("wft_last_profile_import")).toBeNull();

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
