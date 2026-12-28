// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acquisitionBucketForId } from "../../../domain/items/acquisitionRouteBuckets";
import type { AcquisitionRoute } from "../../../domain/items/normalizedFarmingData";
import type { VaultTrader } from "../../../lib/worldStateCache";
import { WORLD_STATE_MAX_AGE_MS } from "../../../lib/worldStateFreshness";
import { AcquisitionWorkbench } from "../ItemAcquisitionMethods";
import {
    createLiveVaultTraderStore,
    evaluateLiveVaultTraderSnapshot,
    type LiveVaultTraderCacheModule,
    type LiveVaultTraderSnapshotInput,
} from "../useLiveVaultTrader";

const wsMock = vi.hoisted(() => {
    const listeners = new Set<() => void>();
    let snapshot: LiveVaultTraderSnapshotInput = { data: null };
    const subscribeWorldState = vi.fn((listener: () => void) => {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    });
    const getWorldStateSnapshot = vi.fn(() => snapshot);
    return {
        listeners,
        subscribeWorldState,
        getWorldStateSnapshot,
        setSnapshot(next: LiveVaultTraderSnapshotInput) {
            snapshot = next;
            for (const listener of [...listeners]) listener();
        },
        reset() {
            listeners.clear();
            snapshot = { data: null };
            subscribeWorldState.mockClear();
            getWorldStateSnapshot.mockClear();
        },
    };
});

vi.mock("../../../lib/worldStateCache", () => ({
    getWorldStateSnapshot: wsMock.getWorldStateSnapshot,
    subscribeWorldState: wsMock.subscribeWorldState,
}));

function freshVaultTrader(nowMs: number, items: string[], remainingMs = 3_600_000): VaultTrader {
    return {
        active: true,
        character: "Varzia",
        location: "Maroo's Bazaar",
        observedAt: new Date(nowMs).toISOString(),
        activation: new Date(nowMs - 60_000).toISOString(),
        expiry: new Date(nowMs + remainingMs).toISOString(),
        inventory: items.map(item => ({ item })),
    };
}

function readBucketRoutesForItem(catalogId: string): AcquisitionRoute[] {
    const bucket = String(acquisitionBucketForId(catalogId)).padStart(3, "0");
    const bucketPath = path.resolve(process.cwd(), "public", "data", "acquisition-buckets", "v1", `${bucket}.json.gz`);
    const doc = JSON.parse(gunzipSync(readFileSync(bucketPath)).toString("utf8")) as { routes: AcquisitionRoute[] };
    return doc.routes.filter(route => route.rewardItemId === catalogId);
}

describe("createLiveVaultTraderStore", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("evaluates freshness and drops stale or expired Varzia snapshots", () => {
        const now = Date.parse("2026-12-27T18:00:00Z");
        const active = freshVaultTrader(now, ["Lith M8 Relic"], 600_000);
        expect(evaluateLiveVaultTraderSnapshot({ data: { vaultTrader: active } }, now)).toEqual({
            vaultTrader: active,
            expiresAt: now + 600_000,
        });
        expect(evaluateLiveVaultTraderSnapshot({ data: { vaultTrader: active } }, now + 600_000)).toEqual({
            vaultTrader: null,
            expiresAt: null,
        });
        const longWindow = freshVaultTrader(now, ["Lith M8 Relic"], 7_200_000);
        expect(evaluateLiveVaultTraderSnapshot({ data: { vaultTrader: longWindow } }, now + WORLD_STATE_MAX_AGE_MS + 1)).toEqual({
            vaultTrader: null,
            expiresAt: null,
        });
    });

    it("lazily subscribes once, pushes live Varzia updates, and expires automatically when the window ends", async () => {
        let now = Date.parse("2026-12-27T18:00:00Z");
        const listeners = new Set<() => void>();
        let snapshot: LiveVaultTraderSnapshotInput = { data: null };
        const mod: LiveVaultTraderCacheModule = {
            getWorldStateSnapshot: () => snapshot,
            subscribeWorldState: vi.fn((listener: () => void) => {
                listeners.add(listener);
                return () => listeners.delete(listener);
            }),
        };
        const loader = vi.fn(async () => mod);
        const store = createLiveVaultTraderStore(loader, () => now);
        expect(loader).not.toHaveBeenCalled();

        const onChange1 = vi.fn();
        const onChange2 = vi.fn();
        const unsub1 = store.subscribe(onChange1);
        const unsub2 = store.subscribe(onChange2);
        await Promise.resolve();
        expect(loader).toHaveBeenCalledTimes(1);
        expect(mod.subscribeWorldState).toHaveBeenCalledTimes(1);
        expect(store.getSnapshot()).toBeNull();

        const live = freshVaultTrader(now, ["Lith M8 Relic"], 5_000);
        snapshot = { data: { vaultTrader: live } };
        for (const listener of listeners) listener();
        expect(store.getSnapshot()).toBe(live);
        expect(onChange1).toHaveBeenCalled();
        expect(onChange2).toHaveBeenCalled();

        now += 5_000;
        vi.advanceTimersByTime(5_000);
        expect(store.getSnapshot()).toBeNull();

        unsub1();
        expect(listeners.size).toBe(1);
        unsub2();
        expect(listeners.size).toBe(0);
    });
});

describe("AcquisitionWorkbench live Varzia Prime Resurgence subscription", () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        wsMock.reset();
        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => {
            root.unmount();
        });
        container.remove();
        vi.unstubAllGlobals();
    });

    it("keeps an unowned Prime Resurgence relic visible under Exclude vaulted when live Varzia arrives via subscription", async () => {
        const reaperBlade = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/PrimeScytheBlade";
        const routes = readBucketRoutesForItem(reaperBlade);
        expect(routes).toHaveLength(16);
        const progress = {
            hasAccountData: true,
            completedPrereqs: {},
            masteryRank: 15,
            hasInventorySnapshot: true,
            inventoryCounts: {},
        };

        await act(async () => {
            root.render(createElement(AcquisitionWorkbench, {
                routes,
                initialFilterState: { excludeVaulted: true },
                playerProgress: progress,
            }));
        });
        await vi.waitFor(() => {
            expect(wsMock.subscribeWorldState).toHaveBeenCalledTimes(1);
        });

        // Before World State arrives, only Evergreen Axi F6 passes Exclude vaulted (0 copies owned).
        const readSummaries = () => Array.from(container.querySelectorAll("details > summary"), el => el.textContent ?? "");
        expect(container.querySelector("[aria-live='polite']")?.textContent).toBe("1 of 4 routes");
        expect(readSummaries()).toHaveLength(1);
        expect(readSummaries()[0]).toContain("Open Relic: Axi F6");

        // Live World State arrives with Varzia selling unowned vaulted Lith M8 Relic.
        const now = Date.now();
        await act(async () => {
            wsMock.setSnapshot({
                data: {
                    vaultTrader: freshVaultTrader(now, ["Lith M8 Relic"]),
                },
            });
        });

        const afterLive = readSummaries();
        expect(container.querySelector("[aria-live='polite']")?.textContent).toBe("2 of 4 routes");
        expect(afterLive).toHaveLength(2);
        expect(afterLive[0]).toContain("Open Relic: Axi F6");
        expect(afterLive[1]).toContain("Open Relic: Lith M8");
        expect(afterLive[1]).toContain("Prime Resurgence");
        expect(afterLive[1]).toContain("Owned 0");
        expect(afterLive.join(" ")).not.toContain("Meso F2");
        expect(afterLive.join(" ")).not.toContain("Neo E1");

        // When Varzia rotates away from Lith M8, Exclude vaulted drops it again.
        await act(async () => {
            wsMock.setSnapshot({
                data: {
                    vaultTrader: freshVaultTrader(now, ["Axi V10 Relic"]),
                },
            });
        });

        expect(container.querySelector("[aria-live='polite']")?.textContent).toBe("1 of 4 routes");
        expect(readSummaries()).toHaveLength(1);
        expect(readSummaries()[0]).toContain("Open Relic: Axi F6");
    });

    it("does not subscribe to World State for dossiers without relic opening routes", async () => {
        const orokinCell = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
        const routes = readBucketRoutesForItem(orokinCell);
        expect(routes.length).toBeGreaterThan(0);

        await act(async () => {
            root.render(createElement(AcquisitionWorkbench, {
                routes,
                initialFilterState: { excludeVaulted: true },
            }));
            await new Promise(resolve => setTimeout(resolve, 10));
        });

        expect(wsMock.subscribeWorldState).not.toHaveBeenCalled();
    });
});
