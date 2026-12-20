import { describe, expect, it } from "vitest";
import { getAllRelics } from "../../catalog/relicCatalog";
import {
    calculateRelicEfficiency,
    compareDucatValue,
    expectedDucatsPerRelic,
    getVoidTraceCapacity,
    recommendRefinement,
    squadHitProbability,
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
});
