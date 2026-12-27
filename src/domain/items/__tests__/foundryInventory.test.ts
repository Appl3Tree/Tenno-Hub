import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    foundryCountsToPendingCrafts,
    getFoundryCount,
    normalizeFoundryCounts,
} from "../foundryInventory";
import { useTrackerStore } from "../../../store/store";
import {
    makeDefaultState,
    mergeProgressPackIntoState,
    ProgressPackSchemaV2,
    replaceProgressPackState,
} from "../../../store/progressPack";
import { decodeCloudState, encodeCloudState } from "../../../cloud/codec";

const FORMA = "items:/Lotus/Types/Items/MiscItems/Forma";
const FORMA_ALIAS = "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma";
const OROKIN_CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const CIPHER = "items:/Lotus/Types/Restoratives/Cipher";
const UNVERIFIED = "items:/Lotus/Types/Items/SongItems/DeadlockLoginSongItem";
const PAX_CHARGE_AS_ITEM = "items:/Lotus/Upgrades/CosmeticEnhancers/Utility/BulletToBattery";
const initialSnapshot = useTrackerStore.getState().state;

beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

afterEach(() => {
    useTrackerStore.setState({ state: initialSnapshot });
    vi.unstubAllGlobals();
});

describe("foundryInventory helpers and store actions", () => {
    it("normalizes sparse positive Foundry counts, collapses aliases by max, and rejects malformed keys/floats", () => {
        expect(normalizeFoundryCounts(undefined)).toBeUndefined();
        expect(normalizeFoundryCounts({})).toBeUndefined();
        expect(normalizeFoundryCounts({ [FORMA]: 0, [OROKIN_CELL]: -2, "": 3, constructor: 4, [CIPHER]: 1.5,
            [PAX_CHARGE_AS_ITEM]: 1 })).toBeUndefined();
        expect(normalizeFoundryCounts({ [FORMA]: 2, [FORMA_ALIAS]: 5, [CIPHER]: 100, [OROKIN_CELL]: 0 })).toEqual({
            [FORMA]: 5,
            [CIPHER]: 100,
        });
        expect(getFoundryCount({ [FORMA]: 5 }, FORMA_ALIAS)).toBe(5);
        expect(foundryCountsToPendingCrafts({ [FORMA]: 2, [CIPHER]: 100 })).toEqual([
            { itemId: FORMA, quantity: 2 },
            { itemId: CIPHER, quantity: 100 },
        ]);
    });

    it("tracks In Foundry counts separately from Owned, claims atomically without spending ingredients, and prevents overflow loss", () => {
        useTrackerStore.setState({
            state: {
                ...makeDefaultState(),
                inventory: {
                    credits: 50_000,
                    platinum: 25,
                    counts: { [FORMA_ALIAS]: 3, [OROKIN_CELL]: 10 },
                    quantitySources: { [FORMA_ALIAS]: "profile", [OROKIN_CELL]: "manual" },
                },
            },
        });

        const store = useTrackerStore.getState();
        store.adjustFoundryCount(FORMA_ALIAS, 2);
        let inv = useTrackerStore.getState().state.inventory;
        expect(inv.foundryCounts).toEqual({ [FORMA]: 2 });
        expect(inv.counts[FORMA_ALIAS]).toBe(3);
        expect(inv.counts[OROKIN_CELL]).toBe(10);
        expect(inv.credits).toBe(50_000);

        useTrackerStore.getState().claimFoundryItem(FORMA);
        inv = useTrackerStore.getState().state.inventory;
        expect(inv.foundryCounts).toEqual({});
        expect(inv.counts[FORMA]).toBe(5);
        expect(inv.counts[FORMA_ALIAS]).toBeUndefined();
        expect(inv.quantitySources?.[FORMA]).toBe("manual");
        expect(inv.counts[OROKIN_CELL]).toBe(10);
        expect(inv.credits).toBe(50_000);

        // Double claim is an idempotent no-op
        useTrackerStore.getState().claimFoundryItem(FORMA);
        expect(useTrackerStore.getState().state.inventory.counts[FORMA]).toBe(5);

        // Overflow guard: never drops pending count if owned + pending exceeds MAX_SAFE_INTEGER
        useTrackerStore.setState({
            state: {
                ...makeDefaultState(),
                inventory: {
                    credits: 0,
                    platinum: 0,
                    counts: { [FORMA]: Number.MAX_SAFE_INTEGER },
                    foundryCounts: { [FORMA]: 2 },
                },
            },
        });
        useTrackerStore.getState().claimFoundryItem(FORMA);
        expect(useTrackerStore.getState().state.inventory.foundryCounts).toEqual({ [FORMA]: 2 });
        expect(useTrackerStore.getState().state.inventory.counts[FORMA]).toBe(Number.MAX_SAFE_INTEGER);

        // Archive records and ranked upgrades cannot enter the item-only queue.
        useTrackerStore.setState({ state: makeDefaultState() });
        useTrackerStore.getState().adjustFoundryCount(UNVERIFIED, 1);
        useTrackerStore.getState().adjustFoundryCount(PAX_CHARGE_AS_ITEM, 1);
        expect(useTrackerStore.getState().state.inventory.foundryCounts).toBeUndefined();
    });

    it("round-trips foundryCounts through Progress Pack merge, full restore, and cloud codec", () => {
        const base = makeDefaultState();
        base.inventory = {
            ...base.inventory,
            counts: { [FORMA]: 1 },
            foundryCounts: { [FORMA]: 2, [CIPHER]: 100 },
        };

        const encoded = encodeCloudState(base);
        const decoded = decodeCloudState(encoded);
        expect(decoded.inventory.foundryCounts).toEqual({ [FORMA]: 2, [CIPHER]: 100 });

        const legacyInventory = { credits: 0, platinum: 0, counts: {} };
        const legacyPack = ProgressPackSchemaV2.parse({ meta: base.meta, inventory: legacyInventory });
        expect(mergeProgressPackIntoState(base, legacyPack).inventory.foundryCounts).toEqual({ [FORMA]: 2, [CIPHER]: 100 });

        const clearedPack = ProgressPackSchemaV2.parse({
            meta: base.meta,
            inventory: { ...legacyInventory, foundryCounts: {} },
        });
        expect(mergeProgressPackIntoState(base, clearedPack).inventory.foundryCounts).toEqual({});
        expect(decodeCloudState(encodeCloudState({ ...base, inventory: { ...base.inventory, foundryCounts: {} } }))
            .inventory.foundryCounts).toEqual({});

        // Full restore preserves sparse foundryCounts
        const fullPack = ProgressPackSchemaV2.parse({
            meta: base.meta,
            inventory: base.inventory,
        });
        const restored = replaceProgressPackState(fullPack);
        expect(restored.inventory.foundryCounts).toEqual({ [FORMA]: 2, [CIPHER]: 100 });
    });
});
