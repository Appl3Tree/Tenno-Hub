import { afterEach, describe, expect, it, vi } from "vitest";
import {
    CAMBION_CYCLE_PHASES,
    CETUS_CYCLE_PHASES,
    DUVIRI_CYCLE_PHASES,
    VALLIS_CYCLE_PHASES,
    ZARIMAN_CYCLE_PHASES,
    normalizeOfficialFissuresAndStorms,
    rollForwardCycle,
} from "../worldStateOfficialOverlay";
import { WARFRAME_PROXY_STORAGE_KEY } from "../warframeProxy";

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

describe("worldStateOfficialOverlay", () => {
    it("rolls expired open-world cycles forward accurately from their last anchor", () => {
        const nowMs = Date.parse("2026-12-24T19:30:00.000Z");

        // Cetus Day ended at 18:11 -> Night 18:11..19:01 -> Day 19:01..20:41
        const cetus = rollForwardCycle(
            { state: "day", expiry: "2026-12-24T18:11:00.000Z", timeLeft: "0s" },
            CETUS_CYCLE_PHASES,
            nowMs,
        );
        expect(cetus).toMatchObject({ state: "day", expiry: "2026-12-24T20:41:00.000Z" });

        // Cambion mirrors Cetus (Fass -> Vome -> Fass)
        const cambion = rollForwardCycle(
            { state: "fass", expiry: "2026-12-24T18:11:00.000Z", timeLeft: "0s" },
            CAMBION_CYCLE_PHASES,
            nowMs,
        );
        expect(cambion).toMatchObject({ state: "fass", expiry: "2026-12-24T20:41:00.000Z" });

        // Zariman Corpus ended at 19:01 -> Grineer 19:01..21:31
        const zariman = rollForwardCycle(
            { state: "corpus", expiry: "2026-12-24T19:01:00.000Z", timeLeft: "0s" },
            ZARIMAN_CYCLE_PHASES,
            nowMs,
        );
        expect(zariman).toMatchObject({ state: "grineer", expiry: "2026-12-24T21:31:00.000Z" });

        // Orb Vallis Warm ended at 18:06:48 -> 1600s period (1200s cold + 400s warm)
        const vallis = rollForwardCycle(
            { state: "warm", expiry: "2026-12-24T18:06:48.000Z", timeLeft: "0s" },
            VALLIS_CYCLE_PHASES,
            nowMs,
        );
        expect(vallis).not.toBeNull();
        expect(Date.parse(vallis!.expiry)).toBeGreaterThan(nowMs);

        // Duviri Fear ended at 18:00 -> Joy 18:00..20:00 (preserving choices)
        const duviri = rollForwardCycle(
            {
                state: "fear",
                expiry: "2026-12-24T18:00:00.000Z",
                choices: [{ category: "normal", categoryKey: "EXC_NORMAL", choices: ["Saryn"] }],
            },
            DUVIRI_CYCLE_PHASES,
            nowMs,
        );
        expect(duviri).toMatchObject({
            state: "joy",
            expiry: "2026-12-24T20:00:00.000Z",
            choices: [{ category: "normal", categoryKey: "EXC_NORMAL", choices: ["Saryn"] }],
        });
    });

    it("normalizes official ActiveMissions and VoidStorms and drops expired rows", () => {
        const nowMs = Date.parse("2026-12-24T19:30:00.000Z");
        const futureMs = String(nowMs + 30 * 60 * 1000);
        const pastMs = String(nowMs - 60 * 1000);

        const fissures = normalizeOfficialFissuresAndStorms(
            [
                {
                    _id: { $oid: "m1" },
                    Node: "SolNode141",
                    MissionType: "MT_SABOTAGE",
                    Modifier: "VoidT2",
                    Hard: true,
                    Activation: { $date: { $numberLong: String(nowMs - 10_000) } },
                    Expiry: { $date: { $numberLong: futureMs } },
                },
                {
                    _id: { $oid: "expired" },
                    Node: "SolNode25",
                    MissionType: "MT_SURVIVAL",
                    Modifier: "VoidT6",
                    Expiry: { $date: { $numberLong: pastMs } },
                },
            ],
            [
                {
                    _id: { $oid: "s1" },
                    Node: "CrewBattleNode519",
                    ActiveMissionTier: "VoidT1",
                    Activation: { $date: { $numberLong: String(nowMs - 10_000) } },
                    Expiry: { $date: { $numberLong: futureMs } },
                },
            ],
            [{ nodeKey: "SolNode141", enemy: "Grineer", enemyKey: "Grineer" }],
            nowMs,
        );

        expect(fissures).toHaveLength(2);
        expect(fissures[0]).toMatchObject({
            id: "m1",
            nodeKey: "SolNode141",
            missionType: "Sabotage",
            enemy: "Grineer",
            tier: "Meso",
            tierNum: 2,
            isHard: true,
            isStorm: false,
            expired: false,
        });
        expect(fissures[1]).toMatchObject({
            id: "s1",
            nodeKey: "CrewBattleNode519",
            tier: "Lith",
            tierNum: 1,
            isStorm: true,
            isHard: false,
            expired: false,
        });
    });

    it("overlays fresh official fissures, alerts, timestamp, and rolled-forward cycles when WarframeStatus is 81 minutes stale", async () => {
        const nowMs = Date.parse("2026-12-24T19:27:00.000Z");
        vi.useFakeTimers();
        vi.setSystemTime(nowMs);

        const storage = new MemoryStorage();
        storage.setItem(WARFRAME_PROXY_STORAGE_KEY, "https://tenno-proxy.example.workers.dev");
        vi.stubGlobal("localStorage", storage);

        const mockFetch = vi.fn()
            // 1. Stale WarframeStatus response (81 minutes old)
            .mockResolvedValueOnce(new Response(JSON.stringify({
                timestamp: "2026-12-24T18:05:44.000Z",
                alerts: [],
                fissures: [{ id: "old-fissure", node: "Old", expiry: "2026-12-24T18:30:00.000Z" }],
                cetusCycle: { state: "day", expiry: "2026-12-24T18:11:00.000Z", timeLeft: "0s" },
                zarimanCycle: { state: "corpus", expiry: "2026-12-24T19:01:00.000Z", timeLeft: "0s" },
            }), { status: 200 }))
            // 2. Fresh official /worldstate/official response (30 seconds old)
            .mockResolvedValueOnce(new Response(JSON.stringify({
                Time: Math.floor((nowMs - 30_000) / 1000),
                Alerts: [],
                ActiveMissions: [{
                    _id: { $oid: "live-omnia" },
                    Node: "SolNode717",
                    MissionType: "MT_SURVIVAL",
                    Modifier: "VoidT6",
                    Hard: true,
                    Activation: { $date: { $numberLong: String(nowMs - 60_000) } },
                    Expiry: { $date: { $numberLong: String(nowMs + 45 * 60_000) } },
                }],
                VoidStorms: [],
            }), { status: 200 }));
        vi.stubGlobal("fetch", mockFetch);

        vi.resetModules();
        const service = await import("../worldStateCache");
        const data = await service.fetchWorldState(true);

        expect(data.apiTimestamp).toBe(new Date(Math.floor((nowMs - 30_000) / 1000) * 1000).toISOString());
        expect(service.getWorldStateSnapshot().error).toBeNull();
        expect(data.fissures).toHaveLength(1);
        expect(data.fissures[0]).toMatchObject({ id: "live-omnia", tier: "Omnia", missionType: "Survival", isHard: true });
        expect(data.cetusCycle).toMatchObject({ state: "day", expiry: "2026-12-24T20:41:00.000Z" });
        expect(data.zarimanCycle).toMatchObject({ state: "grineer", expiry: "2026-12-24T21:31:00.000Z" });
    });

    it("falls back to live official alerts and fissures on cold start when the community feed returns 404", async () => {
        const nowMs = Date.parse("2026-12-25T16:30:00.000Z");
        vi.useFakeTimers();
        vi.setSystemTime(nowMs);

        const storage = new MemoryStorage();
        storage.setItem(WARFRAME_PROXY_STORAGE_KEY, "https://tenno-proxy.example.workers.dev");
        vi.stubGlobal("localStorage", storage);

        const mockFetch = vi.fn()
            // 1. Proxy /worldstate -> 404
            .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Upstream returned 404 Not Found" }), { status: 404 }))
            // 2. Direct api.warframestat.us -> 404
            .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
            // 3. Proxy /worldstate/official -> 200 OK
            .mockResolvedValueOnce(new Response(JSON.stringify({
                Time: Math.floor((nowMs - 20_000) / 1000),
                Alerts: [{
                    _id: { $oid: "cold-alert-1" },
                    Activation: { $date: { $numberLong: String(nowMs - 60_000) } },
                    Expiry: { $date: { $numberLong: String(nowMs + 30 * 60_000) } },
                    MissionInfo: {
                        location: "SolNode1",
                        faction: "FC_GRINEER",
                        missionType: "MT_SURVIVAL",
                        minEnemyLevel: 15,
                        maxEnemyLevel: 20,
                    },
                }],
                ActiveMissions: [{
                    _id: { $oid: "cold-fissure-1" },
                    Node: "SolNode717",
                    MissionType: "MT_SURVIVAL",
                    Modifier: "VoidT6",
                    Hard: true,
                    Activation: { $date: { $numberLong: String(nowMs - 60_000) } },
                    Expiry: { $date: { $numberLong: String(nowMs + 45 * 60_000) } },
                }],
                VoidStorms: [],
            }), { status: 200 }));
        vi.stubGlobal("fetch", mockFetch);

        vi.resetModules();
        const service = await import("../worldStateCache");
        const data = await service.fetchWorldState(true);

        expect(mockFetch).toHaveBeenCalledTimes(3);
        for (const call of mockFetch.mock.calls) {
            expect((call[1] as RequestInit | undefined)?.credentials).toBe("omit");
        }
        expect(data.apiTimestamp).toBe("");
        expect(data.officialFallback).toMatchObject({
            hasAlerts: true,
            hasFissures: true,
            hasVoidStorms: true,
            primaryError: "World state API returned 404",
        });
        expect(data.alerts.map((a) => a.id)).toEqual(["cold-alert-1"]);
        expect(data.fissures.map((f) => f.id)).toEqual(["cold-fissure-1"]);
        const snap = service.getWorldStateSnapshot();
        expect(snap.isLoading).toBe(false);
        expect(snap.error).toContain("Community feed unavailable");
        expect(snap.error).toContain("live official");
        expect(snap.error).toContain("invasions, cycles, traders, and Nightwave are unavailable");
    });

    it("preserves cached community sections, rolls cycles forward, retries after 60s, and clears officialFallback on recovery", async () => {
        const t0 = Date.parse("2026-12-25T16:00:00.000Z");
        vi.useFakeTimers();
        vi.setSystemTime(t0);

        const storage = new MemoryStorage();
        storage.setItem(WARFRAME_PROXY_STORAGE_KEY, "https://tenno-proxy.example.workers.dev");
        vi.stubGlobal("localStorage", storage);

        const cachedTimestamp = "2026-12-25T15:58:00.000Z";
        const tOutage = t0 + 10 * 60_000;
        const tRetry = tOutage + 61_000;

        let phase: "healthy" | "outage" | "recovered" = "healthy";
        const mockFetch = vi.fn((input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("/worldstate/official")) {
                if (phase === "healthy") {
                    return Promise.resolve(new Response("Unavailable", { status: 503 }));
                }
                if (phase === "outage") {
                    return Promise.resolve(new Response(JSON.stringify({
                        Time: Math.floor((tOutage - 15_000) / 1000),
                        Alerts: [],
                        ActiveMissions: [{
                            _id: { $oid: "live-fissure-2" },
                            Node: "SolNode141",
                            MissionType: "MT_SABOTAGE",
                            Modifier: "VoidT2",
                            Activation: { $date: { $numberLong: String(tOutage - 60_000) } },
                            Expiry: { $date: { $numberLong: String(tOutage + 30 * 60_000) } },
                        }],
                    }), { status: 200 }));
                }
                return Promise.resolve(new Response("Unavailable", { status: 503 }));
            }
            if (phase === "healthy") {
                return Promise.resolve(new Response(JSON.stringify({
                    timestamp: cachedTimestamp,
                    alerts: [],
                    invasions: [{
                        id: "inv-cached",
                        node: "Terminus (Mercury)",
                        attackingFaction: "Grineer",
                        defendingFaction: "Corpus",
                        count: 5,
                        requiredRuns: 10,
                        completed: false,
                    }],
                    fissures: [{
                        id: "storm-cached",
                        node: "Sover Strait",
                        tier: "Lith",
                        tierNum: 1,
                        isStorm: true,
                        expiry: new Date(tOutage + 40 * 60_000).toISOString(),
                    }],
                    cetusCycle: { state: "day", expiry: "2026-12-25T16:05:00.000Z", timeLeft: "5m" },
                }), { status: 200 }));
            }
            if (phase === "outage") {
                return Promise.resolve(new Response(JSON.stringify({ error: "Upstream returned 404 Not Found" }), { status: 404 }));
            }
            return Promise.resolve(new Response(JSON.stringify({
                timestamp: new Date(tRetry).toISOString(),
                alerts: [],
                invasions: [],
                fissures: [],
                cetusCycle: { state: "night", expiry: "2026-12-25T16:55:00.000Z", timeLeft: "44m" },
            }), { status: 200 }));
        });
        vi.stubGlobal("fetch", mockFetch);

        vi.resetModules();
        const service = await import("../worldStateCache");
        await service.fetchWorldState();

        // Advance past 5m TTL into outage
        phase = "outage";
        vi.setSystemTime(tOutage);
        const degraded = await service.fetchWorldState();
        // Original community apiTimestamp preserved (not overwritten with official Time)
        expect(degraded.apiTimestamp).toBe(cachedTimestamp);
        expect(degraded.officialFallback).toMatchObject({
            hasAlerts: true,
            hasFissures: true,
            hasVoidStorms: false,
            primaryError: "World state API returned 404",
        });
        // Cached invasions preserved, cached Void Storm preserved alongside live official fissure, Cetus rolled into night
        expect(degraded.invasions.map((i) => i.id)).toEqual(["inv-cached"]);
        expect(degraded.fissures.map((f) => f.id)).toEqual(["live-fissure-2", "storm-cached"]);
        expect(degraded.cetusCycle).toMatchObject({ state: "night", expiry: "2026-12-25T16:55:00.000Z" });
        expect(service.getWorldStateSnapshot().error).toContain("last saved community snapshot");

        // Advance 61s (> STALE_SOURCE_RETRY_MS, < 5m CACHE_TTL): non-forced fetch should retry and recover
        phase = "recovered";
        vi.setSystemTime(tRetry);
        const recovered = await service.fetchWorldState();
        expect(recovered.officialFallback).toBeUndefined();
        expect(recovered.apiTimestamp).toBe(new Date(tRetry).toISOString());
        expect(service.getWorldStateSnapshot().error).toBeNull();
    });
});
