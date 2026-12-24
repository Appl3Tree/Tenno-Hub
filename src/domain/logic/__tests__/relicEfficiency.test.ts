import { describe, expect, it } from "vitest";
import { getAllRelics } from "../../catalog/relicCatalog";
import {
    calculateRelicEfficiency,
    compareDucatValue,
    comparePlatValue,
    expectedDucatsPerRelic,
    expectedPlatPerRelic,
    getVoidTraceCapacity,
    recommendRefinement,
    resolveRelicRewardDucats,
    squadHitProbability,
    type RelicRewardPriceLookup,
} from "../relicEfficiency";

describe("relic efficiency", () => {
    it("uses exact Intact and Radiant single-player probabilities", () => {
        expect(squadHitProbability("Intact", "Rare", 1)).toBeCloseTo(0.02, 12);
        expect(squadHitProbability("Radiant", "Rare", 1)).toBeCloseTo(0.1, 12);
        expect(calculateRelicEfficiency("Radiant", "Rare", 1).expectedRuns).toBeCloseTo(10, 12);
    });

    it("uses independent four-player Radshare math", () => {
        const expected = 1 - Math.pow(1 - 0.1, 4);
        expect(squadHitProbability("Radiant", "Rare", 4)).toBeCloseTo(expected, 12);
        expect(calculateRelicEfficiency("Radiant", "Rare", 4).expectedRuns).toBeCloseTo(1 / expected, 12);
    });

    it("recommends Intact for Common, Flawless for Uncommon, and Radiant for Rare", () => {
        expect(recommendRefinement("Common").tier).toBe("Intact");
        expect(recommendRefinement("Uncommon").tier).toBe("Flawless");
        expect(recommendRefinement("Rare").tier).toBe("Radiant");
    });

    it("computes expected traces spent per player across squad sizes", () => {
        const solo = calculateRelicEfficiency("Radiant", "Rare", 1);
        const squad = calculateRelicEfficiency("Radiant", "Rare", 4);
        expect(solo.expectedTracesPerPlayer).toBeCloseTo(1000, 10);
        expect(squad.expectedTracesPerPlayer).toBeCloseTo(100 * squad.expectedRuns, 10);
        expect(squad.expectedTracesPerPlayer).toBeLessThan(solo.expectedTracesPerPlayer);
    });

    it("counts Forma Blueprint as zero Ducats and honors exact item values", () => {
        const rewards = [
            { rarity: "Common" as const, itemName: "Forma Blueprint" },
            { rarity: "Common" as const, itemName: "Prime Handle", ducats: 25 },
            { rarity: "Uncommon" as const, itemName: "Prime Barrel" },
            { rarity: "Rare" as const, itemName: "Prime Receiver" },
            { rarity: "Common" as const, itemName: "Prime Link" },
            { rarity: "Common" as const, itemName: "Prime Blade" },
        ];
        const intact = 0.2533 * 25 + 0.11 * 45 + 0.02 * 100 + 0.2533 * 15 + 0.2533 * 15;
        expect(expectedDucatsPerRelic(rewards, "Intact")).toBeCloseTo(intact, 10);
        expect(compareDucatValue(rewards).best).toBe("Radiant");
    });

    it("defaults Void Trace capacity to 100 (MR 0) when MR is unset and scales by 50 per MR", () => {
        expect(getVoidTraceCapacity(undefined)).toEqual({ capacity: 100, isDefaultMr0: true });
        expect(getVoidTraceCapacity(null)).toEqual({ capacity: 100, isDefaultMr0: true });
        expect(getVoidTraceCapacity(0)).toEqual({ capacity: 100, isDefaultMr0: false });
        expect(getVoidTraceCapacity(30)).toEqual({ capacity: 1600, isDefaultMr0: false });
    });

    it("computes real relic Ducat efficiency across refinement tiers from catalog tables", () => {
        const relic = getAllRelics().find((entry) => entry.rewards.length === 6);
        expect(relic).toBeDefined();
        const rewards = relic!.rewards.map((r) => ({ rarity: r.rarity, itemName: r.itemName }));
        const comparison = compareDucatValue(rewards);
        expect(comparison.intact).toBeGreaterThan(0);
        expect(comparison.radiant).toBeGreaterThan(comparison.intact);
    });

    it("resolves exact per-part Ducats (including 25D/65D) via lookup and computes Intact vs Radiant expected Platinum", () => {
        const rewards = [
            { rarity: "Common" as const, itemName: "Forma Blueprint" },
            { rarity: "Common" as const, itemName: "Frost Prime Chassis Blueprint" },
            { rarity: "Common" as const, itemName: "Braton Prime Stock" },
            { rarity: "Uncommon" as const, itemName: "Loki Prime Chassis Blueprint" },
            { rarity: "Uncommon" as const, itemName: "Glaive Prime Disc" },
            { rarity: "Rare" as const, itemName: "Glaive Prime Blueprint" },
        ];
        const priceTable: Record<string, { avgPrice: number; ducats: number }> = {
            "Frost Prime Chassis Blueprint": { avgPrice: 5, ducats: 25 },
            "Braton Prime Stock": { avgPrice: 2, ducats: 15 },
            "Loki Prime Chassis Blueprint": { avgPrice: 12, ducats: 45 },
            "Glaive Prime Disc": { avgPrice: 20, ducats: 65 },
            "Glaive Prime Blueprint": { avgPrice: 140, ducats: 100 },
        };
        const lookup: RelicRewardPriceLookup = (reward) => (reward.itemName ? priceTable[reward.itemName] : null);

        expect(resolveRelicRewardDucats(rewards[0], lookup)).toBe(0);
        expect(resolveRelicRewardDucats(rewards[1], lookup)).toBe(25);
        expect(resolveRelicRewardDucats(rewards[4], lookup)).toBe(65);

        const expectedIntactDucats = 0.2533 * 25 + 0.2533 * 15 + 0.11 * 45 + 0.11 * 65 + 0.02 * 100;
        expect(expectedDucatsPerRelic(rewards, "Intact", lookup)).toBeCloseTo(expectedIntactDucats, 10);

        const intactPlat = expectedPlatPerRelic(rewards, "Intact", lookup);
        const radiantPlat = expectedPlatPerRelic(rewards, "Radiant", lookup);
        expect(intactPlat).not.toBeNull();
        expect(radiantPlat).not.toBeNull();
        expect(intactPlat!.pricedSlots).toBe(5);
        expect(intactPlat!.tradableSlots).toBe(5);
        expect(intactPlat!.expectedPlat).toBeCloseTo(
            Math.round((0.2533 * 5 + 0.2533 * 2 + 0.11 * 12 + 0.11 * 20 + 0.02 * 140) * 10) / 10,
            10,
        );
        expect(radiantPlat!.expectedPlat).toBeGreaterThan(intactPlat!.expectedPlat);

        const cmp = comparePlatValue(rewards, lookup);
        expect(cmp?.best).toBe("Radiant");
        expect(comparePlatValue(rewards, () => null)).toBeNull();
    });
});
