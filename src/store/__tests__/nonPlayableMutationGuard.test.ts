import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserGoalV1 } from "../../domain/models/userState";
import type { Inventory } from "../../domain/types";
import { PERSIST_KEY, PERSIST_VERSION } from "../persistence";
import { useTrackerStore } from "../store";

const path = "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert";
const modKey = `mods:${path}`;
const itemKey = `items:${path}`;
const standardKey = "mods:/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod";
const retiredKey = "mods:/Lotus/Types/Sentinels/SentinelPrecepts/SwiftDeth";
const iso = "2025-01-01T00:00:00.000Z";
const legacyGoal: UserGoalV1 = {
    id: "legacy-goal",
    type: "mod",
    catalogId: modKey,
    qty: 3,
    isActive: true,
    createdAtIso: iso,
    updatedAtIso: iso,
};

beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    });
    useTrackerStore.getState().resetToDefaults();
});

afterEach(() => vi.unstubAllGlobals());

async function loadLegacySave(inventory: Inventory, goals: UserGoalV1[] = []) {
    const state = useTrackerStore.getState().state;
    localStorage.setItem(PERSIST_KEY, JSON.stringify({
        state: { state: { ...state, inventory, goals, mastery: { xpByItem: {}, mastered: { [itemKey]: true }, overLevelMastered: { [itemKey]: true } } } },
        version: PERSIST_VERSION - 1,
    }));
    await useTrackerStore.persist.rehydrate();
    return useTrackerStore.getState();
}

describe("store guards for non-ownable catalog records", () => {
    it.each([path, itemKey, modKey])("does not create ownership, rank, mastery, or goals for %s", (id) => {
        const store = useTrackerStore.getState();
        const before = store.state;
        store.setCount(id, 1);
        store.setModCount(id, 1, 4);
        store.setModRank(id, 4);
        store.setModRankInventory(id, { "4": 1 }, 2);
        store.setModRankInventory(id, {}, 1);
        store.setArcaneRankCount(id, 4, 1);
        store.setArcaneRankInventory(id, { "4": 1 }, 2);
        store.setArcaneRankInventory(id, {}, 1);
        store.setMastered(id, true);
        store.setOverLevelMastered(id, true);
        store.addGoalCatalog(id, 1, "mod");
        store.addGoalItem(id);
        store.addBulkCatalogGoals([{ catalogId: id, qty: 2, goalType: "arcane" }]);
        expect(useTrackerStore.getState().state).toBe(before);
    });

    it("keeps saved delivery handles removable without treating them as a second weapon", async () => {
        const wrapperPath = "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaHekBlueprint";
        const wrapperId = `items:${wrapperPath}`;
        const weaponId = "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hek/KuvaHekWeapon";
        const savedGoal: UserGoalV1 = { ...legacyGoal, catalogId: wrapperId, type: "item" };
        const store = await loadLegacySave({ credits: 0, platinum: 0, counts: { [wrapperId]: 2, [weaponId]: 1 } }, [savedGoal]);
        expect(store.state.inventory.counts).toEqual({ [wrapperId]: 2, [weaponId]: 1 });
        expect(store.state.goals).toMatchObject([savedGoal]);

        store.setCount(wrapperId, 3);
        store.setModRank(wrapperPath, 4);
        store.setModRankInventory(wrapperPath, { "4": 1 });
        store.setArcaneRankInventory(wrapperPath, { "4": 1 });
        store.setMastered(wrapperId, true);
        store.setOverLevelMastered(wrapperId, true);
        store.addGoalItem(wrapperId);
        store.setGoalQty(savedGoal.id, 4);
        expect(useTrackerStore.getState().state).toBe(store.state);

        store.setCount(wrapperId, 1);
        expect(useTrackerStore.getState().state.inventory.counts).toEqual({ [wrapperId]: 1, [weaponId]: 1 });
        store.setCount(wrapperId, 0);
        store.removeGoal(savedGoal.id);
        store.setCount(weaponId, 2);
        store.setOverLevelMastered(weaponId, true);
        store.addBulkCatalogGoals([{ catalogId: wrapperId, qty: 1 }, { catalogId: weaponId, qty: 2 }]);
        const { inventory, mastery, goals } = useTrackerStore.getState().state;
        expect(inventory.counts).toEqual({ [weaponId]: 2 });
        expect(mastery.overLevelMastered[weaponId]).toBe(true);
        expect(goals).toMatchObject([{ catalogId: weaponId, qty: 2 }]);
    });

    it("pauses old goals without an active flag on the first toggle", async () => {
        const saved = { ...legacyGoal, catalogId: standardKey, isActive: undefined } as unknown as UserGoalV1;
        const store = await loadLegacySave({ credits: 0, platinum: 0, counts: {} }, [saved]);
        expect(store.state.goals[0]?.isActive).toBeUndefined();

        store.toggleGoalActive(saved.id);
        expect(useTrackerStore.getState().state.goals[0]?.isActive).toBe(false);
        store.toggleGoalActive(saved.id);
        expect(useTrackerStore.getState().state.goals[0]?.isActive).toBe(true);
    });

    it("keeps eligible bulk goals and lets owners record a retired precept", () => {
        const store = useTrackerStore.getState();
        store.addBulkCatalogGoals([
            { catalogId: modKey, qty: 2, goalType: "mod" },
            { catalogId: standardKey, qty: 3, goalType: "mod" },
            { catalogId: itemKey, qty: 1 },
        ]);
        store.setCount(retiredKey, 1);
        const { goals, inventory } = useTrackerStore.getState().state;
        expect(goals).toMatchObject([{ catalogId: standardKey, qty: 3, type: "mod" }]);
        expect(inventory.counts[retiredKey]).toBe(1);
    });

    it("preserves a saved mod and goal while allowing only removal of legacy copies, ranks, and progress", async () => {
        const store = await loadLegacySave({
            credits: 0,
            platinum: 0,
            counts: { [path]: 4, [standardKey]: 2 },
            modRanks: { [path]: 5 },
            modRankCounts: { [path]: { "3": 2, "5": 1 } },
            modUnknownRankCounts: { [path]: 1 },
        }, [legacyGoal]);
        expect(store.state.inventory.counts[path]).toBe(4);
        expect(store.state.inventory.modRankCounts?.[path]).toEqual({ "3": 2, "5": 1 });
        expect(store.state.inventory.modUnknownRankCounts?.[path]).toBe(1);
        expect(store.state.mastery.mastered[itemKey]).toBe(true);
        expect(store.state.goals).toMatchObject([legacyGoal]);

        store.setCount(path, 5);
        store.setCount(modKey, 1);
        store.setModCount(path, 5, 9);
        store.setModRank(path, 9);
        store.setModRankInventory(path, { "3": 3 });
        store.setModRankInventory(path, { "9": 1 });
        store.setModRankInventory(path, {}, 2);
        store.setGoalQty(legacyGoal.id, 4);
        store.addGoalCatalog(modKey, 1, "mod");
        store.addBulkCatalogGoals([{ catalogId: modKey, qty: 1, goalType: "mod" }]);
        expect(useTrackerStore.getState().state).toBe(store.state);

        store.setModRankInventory(path, { "3": 2 }, 1);
        expect(useTrackerStore.getState().state.inventory.counts[path]).toBe(3);
        store.setModCount(path, 2, 9);
        let inventory = useTrackerStore.getState().state.inventory;
        expect(inventory.counts[path]).toBe(2);
        expect(inventory.counts[modKey]).toBeUndefined();
        expect(inventory.modRankCounts?.[path]).toEqual({ "3": 2 });
        expect(inventory.modUnknownRankCounts?.[path]).toBeUndefined();

        store.setModRank(path, 0);
        inventory = useTrackerStore.getState().state.inventory;
        expect(inventory.counts[path]).toBe(2);
        expect(inventory.modRanks?.[path]).toBeUndefined();
        expect(inventory.modRankCounts?.[path]).toEqual({});
        store.setModCount(path, 0);
        inventory = useTrackerStore.getState().state.inventory;
        expect(inventory.counts).toEqual({ [standardKey]: 2 });
        expect(inventory.modRankCounts?.[path]).toBeUndefined();
        expect(inventory.quantitySources?.[path]).toBeUndefined();

        store.setMastered(itemKey, false);
        store.setOverLevelMastered(itemKey, false);
        store.setGoalQty(legacyGoal.id, 1);
        store.toggleGoalActive(legacyGoal.id);
        store.toggleGoalActive(legacyGoal.id);
        const { goals, mastery } = useTrackerStore.getState().state;
        expect(goals).toMatchObject([{ id: legacyGoal.id, qty: 1, isActive: false }]);
        expect(mastery.mastered[itemKey]).toBeUndefined();
        expect(mastery.overLevelMastered[itemKey]).toBeUndefined();
        store.removeGoal(legacyGoal.id);
        expect(useTrackerStore.getState().state.goals).toEqual([]);
    });

    it("cannot move legacy arcane copies into new ranks, but can decrement and clear them", async () => {
        const store = await loadLegacySave({
            credits: 0,
            platinum: 0,
            counts: { [modKey]: 4 },
            arcaneRanks: { [path]: { "4": 1 } },
            arcaneRankCounts: { [path]: { "2": 2, "4": 1 } },
            arcaneUnknownRankCounts: { [path]: 1 },
        });
        expect(store.state.inventory.arcaneRankCounts?.[path]).toEqual({ "2": 2, "4": 1 });

        store.setArcaneRankCount(path, 5, 1);
        store.setArcaneRankCount(path, 2, 3);
        store.setArcaneRankInventory(path, {}, 2);
        expect(useTrackerStore.getState().state).toBe(store.state);

        store.setArcaneRankInventory(path, { "2": 2 }, 1);
        expect(useTrackerStore.getState().state.inventory.counts[modKey]).toBe(3);
        store.setArcaneRankCount(path, 2, 1);
        let inventory = useTrackerStore.getState().state.inventory;
        expect(inventory.counts[modKey]).toBe(1);
        expect(inventory.arcaneRankCounts?.[path]).toEqual({ "2": 1 });
        expect(inventory.arcaneUnknownRankCounts?.[path]).toBeUndefined();

        store.setArcaneRankCount(path, 2, 0);
        inventory = useTrackerStore.getState().state.inventory;
        expect(inventory.counts[modKey]).toBeUndefined();
        expect(inventory.arcaneRanks?.[path]).toBeUndefined();
        expect(inventory.arcaneRankCounts?.[path]).toBeUndefined();
    });

    it("clears rank-only saves and count aliases without restoring ownership", async () => {
        const internalArcane = "/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceAbility1Listener";
        const store = await loadLegacySave({
            credits: 0,
            platinum: 0,
            counts: { [modKey]: 3, [itemKey]: 2 },
            modRanks: { [path]: 1 },
            arcaneRanks: { [internalArcane]: { "5": 1 } },
        });
        expect(store.state.inventory.arcaneRanks?.[internalArcane]).toEqual({ "5": 1 });
        store.setCount(modKey, 2);
        expect(useTrackerStore.getState().state.inventory.counts[modKey]).toBe(2);
        store.setCount(modKey, 0);
        store.setArcaneRankInventory(internalArcane, {});

        const cleared = useTrackerStore.getState().state;
        expect(cleared.inventory.counts).toEqual({});
        expect(cleared.inventory.modRanks?.[path]).toBeUndefined();
        expect(cleared.inventory.arcaneRanks?.[internalArcane]).toBeUndefined();
        store.setArcaneRankCount(internalArcane, 5, 1);
        store.setModCount(path, 1);
        expect(useTrackerStore.getState().state).toBe(cleared);
    });
});
