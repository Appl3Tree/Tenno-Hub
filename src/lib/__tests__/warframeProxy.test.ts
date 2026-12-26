import { afterEach, expect, it, vi } from "vitest";

const LEGACY_PROXY_KEY = "wft_warframe_proxy_url_v1";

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
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it("ignores retired proxy settings and fails over directly without sending player data", async () => {
    const now = Date.parse("2026-12-24T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.stubEnv("VITE_WARFRAME_PROXY_URL", "https://old-build-proxy.example");

    const storage = new MemoryStorage();
    storage.setItem(LEGACY_PROXY_KEY, "https://old-browser-proxy.example");
    storage.setItem("tenno-hub.user-pref", "preserved");
    const readStorage = vi.spyOn(storage, "getItem");
    const removeStorage = vi.spyOn(storage, "removeItem");
    vi.stubGlobal("localStorage", storage);

    const fetch = vi.fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }))
        .mockResolvedValueOnce(Response.json({
            Time: now / 1000,
            Alerts: [{
                _id: { $oid: "live-official-alert" },
                Activation: { $date: { $numberLong: String(now - 60_000) } },
                Expiry: { $date: { $numberLong: String(now + 60_000) } },
                MissionInfo: { location: "SolNode1", faction: "FC_GRINEER", missionType: "MT_SURVIVAL" },
            }],
        }));
    vi.stubGlobal("fetch", fetch);

    // Load the cache and its retirement migration after seeding the stale settings.
    vi.resetModules();
    const { fetchWorldState } = await import("../worldStateCache");
    const { getWarframeProxyUrl } = await import("../warframeProxy");
    const data = await fetchWorldState();

    expect(getWarframeProxyUrl()).toBe("");
    expect(data.alerts.map(({ id }) => id)).toEqual(["live-official-alert"]);
    expect(fetch.mock.calls.map(([input, init]) => {
        const request = new Request(input, init);
        expect(request.method).toBe("GET");
        expect(request.credentials).toBe("omit");
        expect(request.headers.has("authorization")).toBe(false);
        expect(request.headers.has("cookie")).toBe(false);
        return request.url;
    })).toEqual([
        `https://api.warframestat.us/pc?language=en&_=${now}`,
        "https://api.warframe.com/cdn/worldState.php",
    ]);

    expect(readStorage).not.toHaveBeenCalledWith(LEGACY_PROXY_KEY);
    expect(removeStorage.mock.calls).toEqual([[LEGACY_PROXY_KEY]]);
    expect(storage.getItem(LEGACY_PROXY_KEY)).toBeNull();
    expect(storage.getItem("tenno-hub.user-pref")).toBe("preserved");
});
