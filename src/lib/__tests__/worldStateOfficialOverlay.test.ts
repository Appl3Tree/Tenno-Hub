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
});
