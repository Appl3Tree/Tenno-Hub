import { afterEach, describe, expect, it, vi } from "vitest";
import {
    WARFRAME_PROXY_STORAGE_KEY,
    checkWarframeProxyHealth,
    getOfficialProfileProxyUrl,
    getOfficialWorldStateUrl,
    getProxyWorldStateUrl,
    normalizeWarframeProxyBaseUrl,
    setWarframeProxyUrl,
} from "../warframeProxy";
import { fetchOfficialProfileViaProxy, fetchProfileViaProxy } from "../profileApi";

class MemoryStorage implements Storage {
    private map = new Map<string, string>();
    get length(): number { return this.map.size; }
    clear(): void { this.map.clear(); }
    getItem(key: string): string | null { return this.map.get(key) ?? null; }
    key(index: number): string | null { return Array.from(this.map.keys())[index] ?? null; }
    removeItem(key: string): void { this.map.delete(key); }
    setItem(key: string, value: string): void { this.map.set(key, value); }
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("warframeProxy URL normalization and helpers", () => {
    it("accepts https and loopback dev URLs while rejecting insecure or malformed inputs", () => {
        expect(normalizeWarframeProxyBaseUrl(" https://tenno-proxy.example.workers.dev/// "))
            .toBe("https://tenno-proxy.example.workers.dev");
        expect(normalizeWarframeProxyBaseUrl("http://localhost:8787/"))
            .toBe("http://localhost:8787");
        expect(normalizeWarframeProxyBaseUrl("http://127.0.0.1:8787"))
            .toBe("http://127.0.0.1:8787");

        expect(normalizeWarframeProxyBaseUrl("http://tenno-proxy.example.workers.dev")).toBeNull();
        expect(normalizeWarframeProxyBaseUrl("https://user:pass@tenno-proxy.example.workers.dev")).toBeNull();
        expect(normalizeWarframeProxyBaseUrl("https://tenno-proxy.example.workers.dev?foo=1")).toBeNull();
        expect(normalizeWarframeProxyBaseUrl("javascript:alert(1)")).toBeNull();
        expect(normalizeWarframeProxyBaseUrl("")).toBeNull();
    });

    it("builds proxied worldstate and official profile URLs or falls back when unconfigured", () => {
        const base = "https://tenno-proxy.example.workers.dev/";
        expect(getProxyWorldStateUrl(base)).toBe("https://tenno-proxy.example.workers.dev/worldstate?platform=pc&language=en");
        expect(getProxyWorldStateUrl("")).toBe("");
        expect(getOfficialWorldStateUrl(base)).toBe("https://tenno-proxy.example.workers.dev/worldstate/official?platform=pc");
        expect(getOfficialWorldStateUrl("")).toBe("https://api.warframe.com/cdn/worldState.php");
        expect(getOfficialProfileProxyUrl("PlayStation", "abc123", base))
            .toBe("https://tenno-proxy.example.workers.dev/profile?platform=ps&playerId=abc123");
        expect(getOfficialProfileProxyUrl("PC", " ", base)).toBe("");
    });

    it("persists and clears localStorage proxy overrides", () => {
        const storage = new MemoryStorage();
        vi.stubGlobal("localStorage", storage);

        expect(setWarframeProxyUrl("http://insecure.example.com")).toMatchObject({ ok: false });
        expect(storage.getItem(WARFRAME_PROXY_STORAGE_KEY)).toBeNull();

        expect(setWarframeProxyUrl("https://tenno-proxy.example.workers.dev/")).toEqual({
            ok: true,
            value: "https://tenno-proxy.example.workers.dev",
        });
        expect(storage.getItem(WARFRAME_PROXY_STORAGE_KEY)).toBe("https://tenno-proxy.example.workers.dev");

        expect(setWarframeProxyUrl("")).toEqual({ ok: true, value: "" });
        expect(storage.getItem(WARFRAME_PROXY_STORAGE_KEY)).toBeNull();
    });

    it("verifies proxy health via /health", async () => {
        const okFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true, routes: ["/worldstate", "/profile"] })));
        await expect(checkWarframeProxyHealth("https://tenno-proxy.example.workers.dev", okFetch as typeof fetch))
            .resolves.toEqual({ ok: true, routes: ["/worldstate", "/profile"] });

        const failFetch = vi.fn(async () => new Response("", { status: 500, statusText: "Internal Error" }));
        await expect(checkWarframeProxyHealth("https://tenno-proxy.example.workers.dev", failFetch as typeof fetch))
            .resolves.toMatchObject({ ok: false });
    });

    it("fetches and parses official profile JSON via the configured proxy", async () => {
        const payload = {
            Results: [{
                DisplayName: "ProxyTenno",
                PlayerLevel: 24,
                LoadOutInventory: { XPInfo: [] },
                Missions: [],
            }],
        };
        const fetchFn = vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
        const result = await fetchOfficialProfileViaProxy("Xbox", "507f1f77bcf86cd799439011", {
            proxyBaseUrl: "https://tenno-proxy.example.workers.dev",
            fetchFn: fetchFn as typeof fetch,
        });

        expect(result.displayName).toBe("ProxyTenno");
        expect(result.masteryRank).toBe(24);
        expect(fetchFn).toHaveBeenCalledTimes(1);
        const calledUrl = String(fetchFn.mock.calls[0]?.[0] ?? "");
        expect(calledUrl).toContain("https://tenno-proxy.example.workers.dev/profile?platform=xb&playerId=507f1f77bcf86cd799439011");
    });

    it("distinguishes KV official snapshots from WarframeStatus fallback payloads in fetchProfileViaProxy", async () => {
        const kvFetch = vi.fn(async () => new Response(
            JSON.stringify({ Results: [{ DisplayName: "KvTenno", PlayerLevel: 30, LoadOutInventory: { XPInfo: [] }, Missions: [] }] }),
            {
                status: 200,
                headers: {
                    "X-Upstream-Source": "kv-snapshot",
                    "X-Snapshot-Updated-At": "2026-12-24T18:45:00.000Z",
                },
            },
        ));
        const kvResult = await fetchProfileViaProxy("PC", "507f1f77bcf86cd799439011", {
            proxyBaseUrl: "https://tenno-proxy.example.workers.dev",
            fetchFn: kvFetch as typeof fetch,
        });
        expect(kvResult).toMatchObject({
            kind: "official",
            source: "kv-snapshot",
            snapshotUpdatedAt: "2026-12-24T18:45:00.000Z",
            displayName: "KvTenno",
            masteryRank: 30,
        });

        const fallbackFetch = vi.fn(async () => new Response(
            JSON.stringify({ displayName: "FallbackTenno", masteryRank: 19 }),
            {
                status: 200,
                headers: { "X-Upstream-Source": "warframestat-fallback" },
            },
        ));
        const fallbackResult = await fetchProfileViaProxy("PC", "507f1f77bcf86cd799439011", {
            proxyBaseUrl: "https://tenno-proxy.example.workers.dev",
            fetchFn: fallbackFetch as typeof fetch,
        });
        expect(fallbackResult).toMatchObject({
            kind: "warframestat",
            source: "warframestat-fallback",
            displayName: "FallbackTenno",
            masteryRank: 19,
        });
    });

    it("routes worldStateCache through the proxy when configured and falls back cleanly on proxy failure", async () => {
        const now = new Date("2026-12-24T12:00:00.000Z").getTime();
        vi.useFakeTimers();
        vi.setSystemTime(now);
        const storage = new MemoryStorage();
        storage.setItem(WARFRAME_PROXY_STORAGE_KEY, "https://tenno-proxy.example.workers.dev");
        vi.stubGlobal("localStorage", storage);

        const mockFetch = vi.fn()
            // First fetch: proxy returns 502 -> should transparently fall back to direct api.warframestat.us
            .mockResolvedValueOnce(new Response(JSON.stringify({ error: "upstream error" }), { status: 502 }))
            .mockResolvedValueOnce(new Response(JSON.stringify({
                timestamp: new Date(now).toISOString(),
                alerts: [],
                events: [{ tag: "RoadToTauEvent" }],
            }), { status: 200 }))
            // Official alerts fallback should hit the Worker's /worldstate/official route
            .mockResolvedValueOnce(new Response(JSON.stringify({
                Time: Math.floor(now / 1000),
                Alerts: [],
            }), { status: 200 }));
        vi.stubGlobal("fetch", mockFetch);

        vi.resetModules();
        const service = await import("../worldStateCache");
        const data = await service.fetchWorldState(true);

        expect(data.apiTimestamp).toBe(new Date(now).toISOString());
        expect(mockFetch).toHaveBeenCalledTimes(3);
        expect(String(mockFetch.mock.calls[0]?.[0])).toContain("https://tenno-proxy.example.workers.dev/worldstate?platform=pc&language=en");
        expect(String(mockFetch.mock.calls[1]?.[0])).toContain("https://api.warframestat.us/pc?language=en");
        expect(String(mockFetch.mock.calls[2]?.[0])).toContain("https://tenno-proxy.example.workers.dev/worldstate/official?platform=pc");
    });
});
