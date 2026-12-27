import { describe, expect, it, vi } from "vitest";
import { useTrackerStore } from "../../../store/store";
import { arcaneCopiesForRank, resolveExactArcaneInventory, stepArcaneRankCount } from "../arcaneInventory";

describe("arcaneCopiesForRank", () => {
    it("computes triangular R0-equivalent copies for 3-rank and 5-rank arcanes", () => {
        expect(arcaneCopiesForRank(0)).toBe(1);
        expect(arcaneCopiesForRank(1)).toBe(3);
        expect(arcaneCopiesForRank(2)).toBe(6);
        expect(arcaneCopiesForRank(3)).toBe(10); // 3-rank max
        expect(arcaneCopiesForRank(4)).toBe(15);
        expect(arcaneCopiesForRank(5)).toBe(21); // 5-rank max
    });

    it("clamps negative or invalid ranks to R0 (1 copy)", () => {
        expect(arcaneCopiesForRank(-2)).toBe(1);
        expect(arcaneCopiesForRank(Number.NaN)).toBe(1);
    });
});

it("keeps flat-only legacy copies unknown and preserves any proven highest rank", () => {
    const path = "/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup";
    const counts = { [`mods:${path}`]: 3 };
    expect(resolveExactArcaneInventory({ counts }, path)).toMatchObject({
        rankCounts: {}, unknownCount: 3, totalCopies: 3, knownR0Equivalent: 0, minimumR0Equivalent: 3,
    });
    expect(resolveExactArcaneInventory({ counts, arcaneRanks: { [path]: { "5": 1 } } }, path)).toMatchObject({
        rankCounts: { "5": 1 }, unknownCount: 2, totalCopies: 3, knownR0Equivalent: 21, minimumR0Equivalent: 23,
    });
    expect(resolveExactArcaneInventory({ counts, arcaneRanks: { [path]: { "5": 1 } }, arcaneRankCounts: { [path]: {} } }, path)).toMatchObject({
        rankCounts: {}, unknownCount: 0, totalCopies: 0,
    });
});

it("decrements only the requested rank and persists exact counts, total and R0 equivalence together", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
    const { state: original, setArcaneRankInventory } = useTrackerStore.getState();
    const path = "/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup";
    try {
        setArcaneRankInventory(path, { "0": 3, "5": 1 }, 2);
        const before = resolveExactArcaneInventory(useTrackerStore.getState().state.inventory, path);
        const next = stepArcaneRankCount(before.rankCounts, before.unknownCount, 0, -1);
        setArcaneRankInventory(path, next.rankCounts, next.unknownCount);

        const { inventory } = useTrackerStore.getState().state;
        expect(inventory.counts[`mods:${path}`]).toBe(5);
        expect(inventory.arcaneRankCounts?.[path]).toEqual({ "0": 2, "5": 1 });
        expect(inventory.arcaneUnknownRankCounts?.[path]).toBe(2);
        expect(inventory.arcaneRanks?.[path]).toEqual({ "5": 1 });
        expect(resolveExactArcaneInventory(inventory, path)).toMatchObject({
            totalCopies: 5, knownR0Equivalent: 23, minimumR0Equivalent: 25,
        });
    } finally {
        useTrackerStore.setState({ state: original });
        vi.unstubAllGlobals();
    }
});
