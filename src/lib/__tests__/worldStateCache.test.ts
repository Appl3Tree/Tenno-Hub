import { afterEach, describe, expect, it, vi } from "vitest";
import fixture from "./fixtures/world-state-2026-11-11.json";
import descendia21Fixture from "./fixtures/world-state-descendia-21-floors.json";

const NOW = new Date("2026-11-11T14:55:15.000Z").getTime();

function response(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

async function freshService() {
    vi.resetModules();
    return import("../worldStateCache");
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("shared World State service", () => {
    it("resolves Tau alert node and faction codes from both alert feeds", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        const normalized = {
            id: "tau-alert", activation: "2026-11-11T14:00:00.000Z", expiry: "2026-11-11T16:00:00.000Z",
            mission: { node: "TauNode124", type: "Survival", faction: "FC_TAU_SENTIENT", minEnemyLevel: 70, maxEnemyLevel: 75 },
        };
        const mockFetch = vi.fn()
            .mockResolvedValueOnce(response({ timestamp: new Date(NOW).toISOString(), alerts: [normalized] }))
            .mockResolvedValueOnce(response({ timestamp: "2026-11-10T00:00:00.000Z", alerts: [] }))
            .mockResolvedValueOnce(response({
                Time: Math.floor(NOW / 1000),
                Alerts: [{ _id: { $oid: "tau-alert" }, MissionInfo: {
                    location: "TauNode124", faction: "FC_TAU_SENTIENT", missionType: "MT_SURVIVAL",
                    minEnemyLevel: 70, maxEnemyLevel: 75,
                } }],
            }));
        vi.stubGlobal("fetch", mockFetch);
        const service = await freshService();
        const expected = { node: "Survival (Fornax)", nodeRegion: "tau", faction: "Fornax Drowners", minEnemyLevel: 70, maxEnemyLevel: 75 };
        expect((await service.fetchWorldState()).alerts[0]).toMatchObject(expected);
        expect((await service.fetchWorldState(true)).alerts[0]).toMatchObject(expected);
    });

    it("normalizes current API fields, filters stale entries, and keeps manual event progress separate", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(fixture)));
        const service = await freshService();

        const data = await service.fetchWorldState();

        expect(data.buildLabel).toContain("2026.10.28");
        expect(data.apiTimestamp).toBe(fixture.timestamp);
        expect(service.getCurrentWorldAlerts(data.alerts).map((alert) => alert.id)).toEqual(["alert-current"]);
        expect(data.alerts.find((alert) => alert.id === "alert-current")).toMatchObject({
            description: "Tenno United Alert",
            missionType: "Defense",
            reward: "3× Forma, 10,000 Credits",
            minEnemyLevel: 20,
            maxEnemyLevel: 30,
        });
        expect(service.getCurrentWorldEvents(data.events).map((event) => event.id)).toEqual(["thermia"]);
        expect(data.events[0]).toMatchObject({ isPersonal: true, isCommunity: true, currentScore: 11 });
        expect(service.getCurrentNightwaveChallenges(data.nightwave).map((act) => act.id)).toEqual(["nw-active-1"]);
        expect(service.getCurrentWorldActivitySummary(data, NOW).total).toBe(3);
        expect(data.nightwave?.possibleChallenges.map((act) => act.id)).toEqual(["nw-possible"]);
        expect(data.conclaveChallenges).toHaveLength(1);
        expect(data.descendia?.challenges).toHaveLength(2);
        expect(data.descendiaRotation).toMatchObject({
            id: "rotation-665",
            observedFloorCount: 2,
            expectedFloorCount: 21,
            isComplete21FloorSet: false,
        });
        expect(data.descendiaRotation?.missingFloorIndices).toHaveLength(19);
        expect(data.descendiaRotation?.floors.map((floor) => floor.objectiveTitle)).toEqual([
            "Precipice Race",
            "Infested Salvage",
        ]);
        expect(data.clanWeeklyInitiative?.rewwards).toHaveLength(1);
        expect(data.faceoffBonus?.next).toBe("2026-11-11T16:00:00.000Z");
        expect(data.flashSales.map((sale) => sale.id)).toEqual(["sale-current"]);
        expect(data.news.map((news) => news.id)).toEqual(["news-current", "news-unsafe"]);
        expect(data.news[1].link).toBe("");
        expect(data.kinepage).toBeNull();
        expect(data.dailyDeals.map((deal) => deal.item)).toEqual(["Current Deal"]);
        expect(data.sentientOutposts?.active).toBe(false);
        expect(data.voidTraders).toHaveLength(1);
        expect(data.voidTrader?.character).toBe("Baro Ki'Teer");
        expect(service.getWorldStateSnapshot()).toMatchObject({ data, fetchedAt: NOW, isLoading: false, isRefreshing: false, error: null });
    });

    it("coalesces concurrent consumers onto one request and honors the cache TTL", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        const mockFetch = vi.fn().mockImplementation(() => Promise.resolve(response(fixture)));
        vi.stubGlobal("fetch", mockFetch);
        const service = await freshService();

        await Promise.all([service.fetchWorldState(), service.fetchWorldState(), service.fetchWorldState()]);
        await service.fetchWorldState();
        expect(mockFetch).toHaveBeenCalledTimes(1);

        vi.setSystemTime(NOW + 5 * 60 * 1000 + 1);
        await service.fetchWorldState();
        expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("lets a forced refresh win even when an aborted older request resolves late", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        const pending: Array<{ resolve: (value: Response) => void; signal: AbortSignal | null | undefined }> = [];
        vi.stubGlobal("fetch", vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve) => {
            pending.push({ resolve, signal: init?.signal });
        })));
        const service = await freshService();

        const older = service.fetchWorldState();
        const newer = service.fetchWorldState(true);
        expect(pending).toHaveLength(2);
        expect(pending[0].signal?.aborted).toBe(true);

        pending[1].resolve(response({ ...fixture, timestamp: "2026-11-11T14:56:00.000Z", buildLabel: "newer-build" }));
        await newer;
        pending[0].resolve(response({ ...fixture, timestamp: "2026-11-11T14:54:00.000Z", buildLabel: "older-build" }));
        await older;

        expect(service.getWorldStateSnapshot().data?.buildLabel).toBe("newer-build");
        expect(service.getWorldStateSnapshot().data?.apiTimestamp).toBe("2026-11-11T14:56:00.000Z");
    });

    it.each(["regressed timestamp", "stale source"])("never publishes a superseded official overlay after a %s", async (reason) => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        const storage = { getItem: vi.fn(() => null), setItem: vi.fn() };
        vi.stubGlobal("window", { localStorage: storage });

        const hasBaseline = reason === "regressed timestamp";
        const oldCommunity = new Date(NOW - (hasBaseline ? 2 : 30) * 60_000).toISOString();
        const pendingOfficial = Promise.withResolvers<Response>();
        const officialStarted = Promise.withResolvers<RequestInit["signal"]>();
        const mockFetch = vi.fn<typeof fetch>();
        if (hasBaseline) mockFetch.mockResolvedValueOnce(response({ timestamp: new Date(NOW - 60_000).toISOString() }));
        mockFetch
            .mockResolvedValueOnce(response({ timestamp: oldCommunity, buildLabel: "old" }))
            .mockImplementationOnce((_, init) => {
                officialStarted.resolve(init?.signal);
                return pendingOfficial.promise; // Simulate a response that completes despite being aborted.
            })
            .mockResolvedValueOnce(response({ ...fixture, buildLabel: "replacement" }));
        vi.stubGlobal("fetch", mockFetch);
        const service = await freshService();
        if (hasBaseline) await service.fetchWorldState();

        const older = service.fetchWorldState(true);
        const officialSignal = await officialStarted.promise;
        const replacement = await service.fetchWorldState(true);
        const replacementSnapshot = service.getWorldStateSnapshot();
        expect(officialSignal?.aborted).toBe(true);
        pendingOfficial.resolve(response({ Time: NOW / 1000, Alerts: [{ _id: { $oid: "superseded-alert" } }] }));

        expect(await older).toBe(replacement);
        expect(service.getWorldStateSnapshot()).toBe(replacementSnapshot);
        expect(service.getWorldStateSnapshot().data?.buildLabel).toBe("replacement");
        expect(storage.setItem).toHaveBeenCalledTimes(hasBaseline ? 2 : 1);
        expect(storage.setItem).toHaveBeenLastCalledWith("tenno-hub.world-state-cache.v1", expect.stringContaining('"buildLabel":"replacement"'));
    });

    it("times out stalled community body reads and official requests independently, then accepts a new request", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        const mockFetch = vi.fn<typeof fetch>()
            .mockResolvedValueOnce(new Response(new ReadableStream()))
            .mockReturnValueOnce(Promise.withResolvers<Response>().promise)
            .mockResolvedValueOnce(response(fixture));
        vi.stubGlobal("fetch", mockFetch);
        const service = await freshService();

        const timedOut = expect(service.fetchWorldState()).rejects.toThrow("timed out after 12 seconds");
        await vi.advanceTimersByTimeAsync(11_999);
        expect(mockFetch).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(mockFetch).toHaveBeenCalledTimes(2);
        expect(mockFetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
        expect(mockFetch.mock.calls[1][1]?.signal?.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(12_000);
        await timedOut;
        expect(mockFetch.mock.calls[1][1]?.signal?.aborted).toBe(true);
        expect(service.getWorldStateSnapshot()).toMatchObject({ isLoading: false, isRefreshing: false });

        expect((await service.fetchWorldState()).apiTimestamp).toBe(fixture.timestamp);
        expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it("retains the last successful snapshot and reports an error when refresh fails", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        const mockFetch = vi.fn()
            .mockResolvedValueOnce(response(fixture))
            .mockResolvedValueOnce(response({ error: "unavailable" }, 503));
        vi.stubGlobal("fetch", mockFetch);
        const service = await freshService();
        const original = await service.fetchWorldState();

        vi.setSystemTime(NOW + 6 * 60 * 1000);
        await expect(service.fetchWorldState()).rejects.toThrow("503");

        expect(service.getWorldStateSnapshot().data).toBe(original);
        expect(service.getWorldStateSnapshot().fetchedAt).toBe(NOW);
        expect(service.getWorldStateSnapshot().error).toContain("503");
    });

    it("tolerates partial responses and rejects malformed timestamp strings", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ timestamp: "not-a-date", alerts: "bad", news: [null] })));
        const service = await freshService();

        const data = await service.fetchWorldState();
        expect(data.apiTimestamp).toBe("");
        expect(data.alerts).toEqual([]);
        expect(data.news).toEqual([]);
        expect(data.darkSectors).toEqual([]);
        expect(data.voidTrader).toBeNull();
    });

    it("scopes event completion to an activation/expiry occurrence", async () => {
        const service = await freshService();
        const first = { id: "same-event", activation: "2026-11-01T00:00:00.000Z", expiry: "2026-11-10T00:00:00.000Z" };
        const next = { id: "same-event", activation: "2026-12-01T00:00:00.000Z", expiry: "2026-12-10T00:00:00.000Z" };
        expect(service.eventCompletionKey(first)).not.toBe(service.eventCompletionKey(next));
        expect(service.eventCompletionKey({ id: "unscheduled", activation: "", expiry: "" })).toBeNull();
        expect(service.eventCompletionKey({ id: "", activation: "2026-11-11T00:00:00.000Z", expiry: "" })).toBeNull();
    });

    it("uses Baro's live API window and rejects expired active flags", async () => {
        const service = await freshService();
        const trader = (activation: string, expiry: string, active: boolean) => ({
            active,
            character: "Baro Ki'Teer",
            location: "Orcus Relay",
            inventory: [],
            activation,
            expiry,
            completed: false,
            schedule: [],
        });
        const upcoming = trader("2026-11-13T13:00:00.000Z", "2026-11-15T13:00:00.000Z", false);
        expect(service.getCurrentOrNextVoidTrader([upcoming], NOW)).toMatchObject({
            trader: upcoming,
            active: false,
            timeUntilMs: new Date("2026-11-13T13:00:00.000Z").getTime() - NOW,
        });

        const current = trader("2026-11-11T14:00:00.000Z", "2026-11-11T16:00:00.000Z", false);
        expect(service.getCurrentOrNextVoidTrader([current], NOW)).toMatchObject({
            active: true,
            timeLeftMs: new Date("2026-11-11T16:00:00.000Z").getTime() - NOW,
        });

        const expired = trader("2026-11-10T13:00:00.000Z", "2026-11-10T15:00:00.000Z", true);
        expect(service.getCurrentOrNextVoidTrader([expired], NOW)).toBeNull();
    });

    it("publishes merged official alerts on stale-timestamp refresh and normalizes sortie/archonHunt arrays", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        const mockFetch = vi.fn()
            .mockResolvedValueOnce(response({
                timestamp: new Date(NOW).toISOString(),
                alerts: [],
                sortie: { boss: "Vay Hek", faction: "Grineer", variants: [null, { node: "Earth", missionType: "Exterminate" }] },
                archonHunt: { boss: "Archon Amar", faction: "Narmer", missions: [null, { node: "Mars", type: "Sabotage" }] },
            }))
            .mockResolvedValueOnce(response({ timestamp: "2026-11-10T00:00:00.000Z", alerts: [] }))
            .mockResolvedValueOnce(response({
                Time: Math.floor(NOW / 1000),
                Alerts: [{
                    _id: { $oid: "official-alert-1" },
                    MissionInfo: { location: "SolNode1", faction: "FC_GRINEER", missionType: "MT_SURVIVAL", minEnemyLevel: 10, maxEnemyLevel: 15 },
                }],
            }));
        vi.stubGlobal("fetch", mockFetch);
        const service = await freshService();

        const initial = await service.fetchWorldState();
        expect(initial.sortie?.variants).toHaveLength(1);
        expect(initial.archonHunt?.missions).toHaveLength(1);

        const listener = vi.fn();
        const unsub = service.subscribeWorldState(listener);
        listener.mockClear();

        const refreshed = await service.fetchWorldState(true);
        unsub();

        expect(refreshed.alerts.some((a) => a.id === "official-alert-1")).toBe(true);
        expect(refreshed.apiTimestamp).toBe(initial.apiTimestamp);
        expect(refreshed.officialFallback?.hasAlerts).toBe(true);
        expect(listener).toHaveBeenCalled();
        expect(service.getWorldStateSnapshot().data?.alerts.some((a) => a.id === "official-alert-1")).toBe(true);
    });

    it("normalizes the complete 21-floor Descendia rotation and filters it at the Monday 00:00 UTC reset boundary", async () => {
        vi.useFakeTimers();
        const activeMs = new Date("2026-08-26T12:00:00.000Z").getTime();
        vi.setSystemTime(activeMs);
        vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(response(descendia21Fixture))));

        const activeService = await freshService();
        const activeData = await activeService.fetchWorldState();

        expect(activeData.descendiaRotation).not.toBeNull();
        expect(activeData.descendiaRotation).toMatchObject({
            id: "descendia-seed-2512983008",
            seed: 2512983008,
            observedFloorCount: 21,
            expectedFloorCount: 21,
            isComplete21FloorSet: true,
            missingFloorIndices: [],
            duplicateFloorIndices: [],
        });
        expect(activeData.descendiaRotation?.floors[6]?.checkpoint?.hostName).toBe("Marie Leroux");
        expect(activeData.descendiaRotation?.floors[13]?.checkpoint?.hostName).toBe("Lyon Allard");
        expect(activeData.descendiaRotation?.floors[20]?.checkpoint?.hostName).toBe("Roathe");

        const justBeforeResetMs = new Date("2026-08-30T23:59:59.999Z").getTime();
        vi.setSystemTime(justBeforeResetMs);
        const preResetService = await freshService();
        const preResetData = await preResetService.fetchWorldState();
        expect(preResetData.descendiaRotation?.observedFloorCount).toBe(21);

        const exactResetMs = new Date("2026-08-31T00:00:00.000Z").getTime();
        vi.setSystemTime(exactResetMs);
        const postResetService = await freshService();
        const postResetData = await postResetService.fetchWorldState();
        expect(postResetData.descendia).toBeNull();
        expect(postResetData.descendiaRotation).toBeNull();
    });

    it("scopes descendiaCompletionKey by rotation occurrence, difficulty, and checkpoint/full scope", async () => {
        const service = await freshService();
        const weekA = "descendia-seed-2512983008@2026-08-31T00:00:00.000Z";
        const weekB = "descendia-seed-2512983008@2026-09-07T00:00:00.000Z";

        expect(service.descendiaCompletionKey(weekA, "normal")).toBe(
            `descendia:${encodeURIComponent(weekA)}:normal:full`,
        );
        expect(service.descendiaCompletionKey(weekA, "sp", 7)).toBe(
            `descendia:${encodeURIComponent(weekA)}:sp:7`,
        );
        expect(service.descendiaCompletionKey(weekA, "normal", 14)).not.toBe(
            service.descendiaCompletionKey(weekA, "sp", 14),
        );
        expect(service.descendiaCompletionKey(weekA, "sp", 21)).not.toBe(
            service.descendiaCompletionKey(weekB, "sp", 21),
        );
    });

    it("normalizes questToConquerCancer and weeklyChallenges without loss", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        const mockFetch = vi.fn()
            .mockResolvedValueOnce(response({
                timestamp: new Date(NOW).toISOString(),
                questToConquerCancer: { count: 78500, goal: 100000 },
                weeklyChallenges: {
                    id: "weekly-1",
                    activation: "2026-11-09T00:00:00.000Z",
                    expiry: "2026-11-16T00:00:00.000Z",
                    challenges: [{ id: "wc-a" }],
                },
            }))
            .mockResolvedValueOnce(response({
                timestamp: new Date(NOW).toISOString(),
                earthCycle: { state: "day", expiry: "2026-11-12T00:00:00.000Z", timeLeft: "1h" },
                questToConquerCancer: { count: "invalid", goal: null },
                weeklyChallenges: {
                    id: "weekly-expired",
                    activation: "2026-11-01T00:00:00.000Z",
                    expiry: "2026-11-08T00:00:00.000Z",
                },
            }));
        vi.stubGlobal("fetch", mockFetch);

        const service = await freshService();
        const valid = await service.fetchWorldState();
        expect(valid.questToConquerCancer).toEqual({ count: 78500, goal: 100000 });
        expect(valid.weeklyChallenges).toMatchObject({ id: "weekly-1" });

        const invalid = await service.fetchWorldState(true);
        expect(invalid.questToConquerCancer).toBeNull();
        expect(invalid.weeklyChallenges).toBeNull();
    });
});
