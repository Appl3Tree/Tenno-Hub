import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchOfficialProfileViaExtension } from "../profileApi";
import {
    _resetProfileExtensionDetectionForTests,
    isProfileExtensionInstalled,
    subscribeProfileExtensionInstalled,
} from "../profileExtension";
import {
    buildOfficialProfileEndpoint,
    fetchOfficialProfileForMessage,
    isAllowedSenderUrl,
} from "../../../extensions/profile-sync/background.js";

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
});
