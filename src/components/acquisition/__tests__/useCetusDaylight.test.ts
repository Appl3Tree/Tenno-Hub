import { loadHtml as load } from "../../../test/htmlQuery";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PR } from "../../../domain/ids/prereqIds";
import { CETUS_DAYLIGHT_WINDOW, NARMER_BOUNTIES_ALL_DAY, NARMER_THUMPER_ENCOUNTER } from "../../../domain/items/thumperResourceAccess";
import type { AcquisitionRoute, SourceEvidence } from "../../../domain/items/normalizedFarmingData";
import { WORLD_STATE_MAX_AGE_MS } from "../../../lib/worldStateFreshness";
import { AcquisitionWorkbench } from "../ItemAcquisitionMethods";
import * as useCetusDaylightModule from "../useCetusDaylight";
import {
    createCetusDaylightStore,
    evaluateCetusDaylightSnapshot,
    type CetusDaylightSnapshotInput,
    type WorldStateCacheModule,
} from "../useCetusDaylight";

const BASE_NOW = Date.parse("2026-11-11T15:00:00.000Z");

function makeSnapshot(patch: {
    state?: string | null;
    expiry?: string | null;
    fetchedAt?: number | null;
    apiTimestamp?: string | null;
    cetusCycle?: { state?: string | null; expiry?: string | null } | null;
} = {}): CetusDaylightSnapshotInput {
    const hasCustomCycle = "cetusCycle" in patch;
    return {
        fetchedAt: "fetchedAt" in patch ? patch.fetchedAt! : BASE_NOW - 10_000,
        data: {
            apiTimestamp: "apiTimestamp" in patch ? patch.apiTimestamp : new Date(BASE_NOW - 20_000).toISOString(),
            cetusCycle: hasCustomCycle
                ? patch.cetusCycle
                : {
                    state: "state" in patch ? patch.state : "day",
                    expiry: "expiry" in patch ? patch.expiry : new Date(BASE_NOW + 30 * 60_000).toISOString(),
                },
        },
    };
}

describe("evaluateCetusDaylightSnapshot", () => {
    it("accepts fresh live Cetus daylight and computes earliest expiry deadline", () => {
        const expiryMs = BASE_NOW + 5 * 60_000;
        const result = evaluateCetusDaylightSnapshot(
            makeSnapshot({ expiry: new Date(expiryMs).toISOString() }),
            BASE_NOW,
        );
        expect(result).toEqual({ isDaylight: true, expiresAt: expiryMs });

        // When cycle expiry is beyond WORLD_STATE_MAX_AGE_MS, staleness caps expiresAt.
        const fetchedAt = BASE_NOW - 60_000;
        const apiTimestampMs = BASE_NOW - 120_000;
        const capped = evaluateCetusDaylightSnapshot(
            makeSnapshot({
                fetchedAt,
                apiTimestamp: new Date(apiTimestampMs).toISOString(),
                expiry: new Date(BASE_NOW + 60 * 60_000).toISOString(),
            }),
            BASE_NOW,
        );
        expect(capped).toEqual({ isDaylight: true, expiresAt: apiTimestampMs + WORLD_STATE_MAX_AGE_MS + 1 });
    });

    it("fails closed on night, missing data, expired windows, and stale or invalid timestamps", () => {
        const cases: Array<CetusDaylightSnapshotInput | null | undefined> = [
            null,
            undefined,
            { fetchedAt: BASE_NOW, data: null },
            makeSnapshot({ cetusCycle: null }),
            makeSnapshot({ state: "night" }),
            makeSnapshot({ state: "" }),
            makeSnapshot({ expiry: "" }),
            makeSnapshot({ expiry: "not-a-date" }),
            makeSnapshot({ expiry: new Date(BASE_NOW).toISOString() }),
            makeSnapshot({ expiry: new Date(BASE_NOW - 1).toISOString() }),
            makeSnapshot({ fetchedAt: null }),
            makeSnapshot({ fetchedAt: Number.NaN }),
            makeSnapshot({ fetchedAt: BASE_NOW - WORLD_STATE_MAX_AGE_MS - 1 }),
            makeSnapshot({ fetchedAt: BASE_NOW + 61_000 }),
            makeSnapshot({ apiTimestamp: null }),
            makeSnapshot({ apiTimestamp: "" }),
            makeSnapshot({ apiTimestamp: "invalid" }),
            // Fresh fetchedAt but stale upstream apiTimestamp must fail closed.
            makeSnapshot({
                fetchedAt: BASE_NOW,
                apiTimestamp: new Date(BASE_NOW - WORLD_STATE_MAX_AGE_MS - 1).toISOString(),
            }),
            makeSnapshot({ apiTimestamp: new Date(BASE_NOW + 61_000).toISOString() }),
        ];

        for (const snapshot of cases) {
            expect(evaluateCetusDaylightSnapshot(snapshot, BASE_NOW)).toEqual({
                isDaylight: false,
                expiresAt: null,
            });
        }
    });
});

describe("createCetusDaylightStore", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    function createFakeWorldState(initial: CetusDaylightSnapshotInput) {
        let snapshot = initial;
        const listeners = new Set<() => void>();
        const subscribeWorldState = vi.fn((listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        });
        const mod: WorldStateCacheModule = {
            getWorldStateSnapshot: () => snapshot,
            subscribeWorldState,
        };
        return {
            mod,
            subscribeWorldState,
            listenerCount: () => listeners.size,
            publish(next: CetusDaylightSnapshotInput) {
                snapshot = next;
                for (const listener of listeners) listener();
            },
        };
    }

    it("loads World State lazily, expires with one timer, and avoids redundant notifications on same-state refreshes", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(BASE_NOW);

        const ws = createFakeWorldState(makeSnapshot({
            fetchedAt: BASE_NOW,
            apiTimestamp: new Date(BASE_NOW).toISOString(),
            expiry: new Date(BASE_NOW + 5 * 60_000).toISOString(),
        }));
        const loader = vi.fn(async () => ws.mod);
        const store = createCetusDaylightStore(loader, () => Date.now());

        // No load or subscription before a listener subscribes.
        expect(loader).not.toHaveBeenCalled();
        expect(store.getSnapshot()).toBe(false);

        const onChange = vi.fn();
        const unsubscribe = store.subscribe(onChange);
        expect(loader).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(0);

        expect(ws.subscribeWorldState).toHaveBeenCalledTimes(1);
        expect(store.getSnapshot()).toBe(true);
        expect(onChange).toHaveBeenCalledTimes(1);

        // Background World State refresh while still daylight should not rerender subscribers.
        vi.advanceTimersByTime(60_000);
        ws.publish(makeSnapshot({
            fetchedAt: Date.now(),
            apiTimestamp: new Date(Date.now()).toISOString(),
            expiry: new Date(BASE_NOW + 5 * 60_000).toISOString(),
        }));
        expect(store.getSnapshot()).toBe(true);
        expect(onChange).toHaveBeenCalledTimes(1);

        // Advancing to Cetus daylight expiry flips to false once via the single expiry timer.
        vi.advanceTimersByTime(4 * 60_000);
        expect(store.getSnapshot()).toBe(false);
        expect(onChange).toHaveBeenCalledTimes(2);

        unsubscribe();
        expect(ws.listenerCount()).toBe(0);
    });

    it("expires when WORLD_STATE_MAX_AGE_MS elapses even if cetusCycle.expiry is later", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(BASE_NOW);

        const ws = createFakeWorldState(makeSnapshot({
            fetchedAt: BASE_NOW,
            apiTimestamp: new Date(BASE_NOW).toISOString(),
            expiry: new Date(BASE_NOW + 60 * 60_000).toISOString(),
        }));
        const store = createCetusDaylightStore(async () => ws.mod, () => Date.now());
        const onChange = vi.fn();
        const unsubscribe = store.subscribe(onChange);
        await vi.advanceTimersByTimeAsync(0);

        expect(store.getSnapshot()).toBe(true);
        vi.advanceTimersByTime(WORLD_STATE_MAX_AGE_MS);
        expect(store.getSnapshot()).toBe(true);
        vi.advanceTimersByTime(1);
        expect(store.getSnapshot()).toBe(false);
        expect(onChange).toHaveBeenCalledTimes(2);

        unsubscribe();
    });

    it("does not expose stale daylight when disabled and re-enabled after expiry or nightfall", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(BASE_NOW);

        const ws = createFakeWorldState(makeSnapshot({
            fetchedAt: BASE_NOW,
            apiTimestamp: new Date(BASE_NOW).toISOString(),
            expiry: new Date(BASE_NOW + 2 * 60_000).toISOString(),
        }));
        const loader = vi.fn(async () => ws.mod);
        const store = createCetusDaylightStore(loader, () => Date.now());

        const onChange = vi.fn();
        const unsub1 = store.subscribe(onChange);
        await vi.advanceTimersByTimeAsync(0);
        expect(store.getSnapshot()).toBe(true);

        // Disable filter.
        unsub1();
        expect(store.getSnapshot()).toBe(false);
        expect(ws.listenerCount()).toBe(0);

        // Advance past expiry while disabled.
        vi.advanceTimersByTime(5 * 60_000);

        // Re-enable filter: must remain false without stale true flash.
        const onChange2 = vi.fn();
        const unsub2 = store.subscribe(onChange2);
        expect(loader).toHaveBeenCalledTimes(1);
        expect(store.getSnapshot()).toBe(false);
        expect(onChange2).not.toHaveBeenCalled();

        // When a fresh daylight snapshot arrives, it transitions cleanly to true.
        ws.publish(makeSnapshot({
            fetchedAt: Date.now(),
            apiTimestamp: new Date(Date.now()).toISOString(),
            expiry: new Date(Date.now() + 10 * 60_000).toISOString(),
        }));
        expect(store.getSnapshot()).toBe(true);
        expect(onChange2).toHaveBeenCalledTimes(1);

        unsub2();
    });

    it("cancels subscription if unsubscribed before lazy load settles and retries after load failure", async () => {
        let resolveLoad!: (mod: WorldStateCacheModule) => void;
        const pendingLoader = vi.fn(() => new Promise<WorldStateCacheModule>((resolve) => {
            resolveLoad = resolve;
        }));
        const store = createCetusDaylightStore(pendingLoader, () => BASE_NOW);
        const unsub = store.subscribe(vi.fn());
        unsub();

        const ws = createFakeWorldState(makeSnapshot());
        resolveLoad(ws.mod);
        await Promise.resolve();
        expect(ws.subscribeWorldState).not.toHaveBeenCalled();
        expect(store.getSnapshot()).toBe(false);

        // Failing load fails closed and allows subsequent retry.
        let fail = true;
        const retryLoader = vi.fn(async () => {
            if (fail) throw new Error("offline");
            return ws.mod;
        });
        const retryStore = createCetusDaylightStore(retryLoader, () => BASE_NOW);
        const u1 = retryStore.subscribe(vi.fn());
        await Promise.resolve();
        await Promise.resolve();
        expect(retryStore.getSnapshot()).toBe(false);
        u1();

        fail = false;
        const onRecover = vi.fn();
        const u2 = retryStore.subscribe(onRecover);
        await Promise.resolve();
        await Promise.resolve();
        expect(retryLoader).toHaveBeenCalledTimes(2);
        expect(retryStore.getSnapshot()).toBe(true);
        expect(onRecover).toHaveBeenCalledTimes(1);
        u2();
    });
});

describe("AcquisitionWorkbench Cetus daylight wiring", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const OFFICIAL_DROP: SourceEvidence = {
        source: "official",
        dataset: "Digital Extremes published drop tables",
        recordKey: "EnemyDrops",
        sourceUrl: "https://www.warframe.com/droptables",
        confidence: "verified",
    };

    const TUSK_BULL_ROUTE: AcquisitionRoute = {
        id: "route:test/tusk-bull",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/Nistlepod",
        rewardAlias: {
            value: "Nistlepod",
            scope: "exact-source",
            sourceDataset: OFFICIAL_DROP.dataset,
            rationale: "Tusk Thumper Bull drop",
            evidence: OFFICIAL_DROP,
        },
        sourceKind: "enemy",
        sourceId: "data:enemydrop/tusk-thumper-bull",
        context: { availabilityWindow: CETUS_DAYLIGHT_WINDOW, locationLabel: "Plains of Eidolon" },
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 0.25, semantics: "independent-roll" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "none",
        prerequisites: [],
        availability: "available",
        repeatability: "repeatable",
        evidence: [OFFICIAL_DROP],
    };

    const NARMER_PERMANENT_ROUTE: AcquisitionRoute = {
        ...TUSK_BULL_ROUTE,
        id: "route:test/narmer-permanent",
        sourceId: "data:resourcebyavatar/narmer-thumper",
        context: { enemyId: "data:resourcebyavatar/narmer-thumper", tableId: "narmer-table", locationLabel: "Plains of Eidolon" },
        prerequisitesDisposition: "known",
        prerequisites: [{ kind: "other", id: PR.HUB_CETUS }, { kind: "quest", id: PR.NEW_WAR }],
        evidence: [
            { ...OFFICIAL_DROP, locator: "narmer-table" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: Module:DropTables/data", confidence: "verified" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: Tusk Thumper", field: NARMER_THUMPER_ENCOUNTER, confidence: "verified" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: Bounty", field: NARMER_BOUNTIES_ALL_DAY, confidence: "verified" },
        ],
    };

    const UNRELATED_ROTATIONAL_ROUTE: AcquisitionRoute = {
        ...TUSK_BULL_ROUTE,
        id: "route:test/vomvalyst",
        sourceId: "data:resourcebyavatar/eidolon-vomvalyst",
        context: { locationLabel: "Plains of Eidolon" },
    };

    it("subscribes only when Farmable now is active on a Tusk daylight dossier and toggles Tusk rows with daylight", () => {
        const hookSpy = vi.spyOn(useCetusDaylightModule, "useCetusDaylight").mockReturnValue(false);

        // Unfiltered dossier with Tusk route must pass enabled = false.
        renderToStaticMarkup(createElement(AcquisitionWorkbench, {
            routes: [TUSK_BULL_ROUTE, NARMER_PERMANENT_ROUTE, UNRELATED_ROTATIONAL_ROUTE],
            initialFilterState: { availabilityPolicy: "all" },
        }));
        expect(hookSpy).toHaveBeenLastCalledWith(false);

        // Farmable now on non-Tusk dossier must pass enabled = false.
        renderToStaticMarkup(createElement(AcquisitionWorkbench, {
            routes: [NARMER_PERMANENT_ROUTE, UNRELATED_ROTATIONAL_ROUTE],
            initialFilterState: { availabilityPolicy: "farmable_now" },
        }));
        expect(hookSpy).toHaveBeenLastCalledWith(false);

        // Farmable now on Tusk dossier with daylight = false keeps Narmer permanent and excludes Tusk + unrelated rotational.
        const nightHtml = load(renderToStaticMarkup(createElement(AcquisitionWorkbench, {
            routes: [TUSK_BULL_ROUTE, NARMER_PERMANENT_ROUTE, UNRELATED_ROTATIONAL_ROUTE],
            initialFilterState: { availabilityPolicy: "farmable_now" },
        })));
        expect(hookSpy).toHaveBeenLastCalledWith(true);
        const nightSummaries = nightHtml("details > summary").text();
        expect(nightSummaries).toContain("Narmer Thumper");
        expect(nightSummaries).not.toContain("Tusk Thumper Bull");
        expect(nightSummaries).not.toContain("Eidolon Vomvalyst");

        // Farmable now on Tusk dossier with daylight = true includes Tusk Bull + Narmer, still excludes unrelated rotational.
        hookSpy.mockReturnValue(true);
        const dayHtml = load(renderToStaticMarkup(createElement(AcquisitionWorkbench, {
            routes: [TUSK_BULL_ROUTE, NARMER_PERMANENT_ROUTE, UNRELATED_ROTATIONAL_ROUTE],
            initialFilterState: { availabilityPolicy: "farmable_now" },
        })));
        expect(hookSpy).toHaveBeenLastCalledWith(true);
        const daySummaries = dayHtml("details > summary").text();
        expect(daySummaries).toContain("Tusk Thumper Bull");
        expect(daySummaries).toContain("Narmer Thumper");
        expect(daySummaries).not.toContain("Eidolon Vomvalyst");
    });
});
