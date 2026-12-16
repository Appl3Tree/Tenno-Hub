import { describe, expect, it } from "vitest";
import { evaluateFarmingRouteAccess } from "../sourcePrerequisiteAccess";
import type { FarmingRouteAccess } from "../../items/compactFarmingRouteAccess";
import { buildFarmingSnapshot, isFarmableOverlapSource, isUsefulUnverifiedFarmingSource, type RequirementsResult } from "../requirementEngine";
import { buildSharedRequirementPlan } from "../sharedRequirementEngine";

describe("farming access evidence", () => {
    it("keeps paid, PvP and exchange alternatives outside ordinary overlap rankings", () => {
        expect(isFarmableOverlapSource("data:node/saturn/annihilation", "Saturn - Annihilation (Conclave)")).toBe(false);
        expect(isFarmableOverlapSource("data:market/resources", "Buy from the Market (Platinum)")).toBe(false);
        expect(isFarmableOverlapSource("data:tokens/deimos/grandmother")).toBe(false);
        expect(isFarmableOverlapSource("data:node/saturn/helene", "Saturn - Helene")).toBe(true);
        expect(isUsefulUnverifiedFarmingSource("data:relic/meso/a1", "Meso A1")).toBe(true);
        expect(isUsefulUnverifiedFarmingSource("data:market/resources", "Buy from the Market (Platinum)")).toBe(false);
        expect(isUsefulUnverifiedFarmingSource("data:node/saturn/annihilation", "Saturn - Annihilation (Conclave)")).toBe(false);
    });
    const tracked = new Set(["quest_a", "quest_b"]);
    const row = (id: string, disposition: FarmingRouteAccess["prerequisitesDisposition"] = "known"): FarmingRouteAccess => ({
        sourceId: "data:node/test", availability: "permanent", prerequisitesDisposition: disposition, prerequisites: [{ kind: "quest", id }],
    });
    it("distinguishes unknown, explicitly locked and verified alternatives", () => {
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a")], {}, tracked).state).toBe("unknown");
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a")], { hub: true, quest_a: false }, tracked))
            .toEqual({ state: "progression-locked", missing: ["quest_a"] });
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a"), row("quest_b")],
            { hub: true, quest_a: false, quest_b: true }, tracked).state).toBe("available");
        expect(evaluateFarmingRouteAccess([], [row("quest_a", "partially-known")], { quest_a: true }, tracked).state).toBe("unknown");
        expect(evaluateFarmingRouteAccess(undefined, [], {}, tracked).state).toBe("unknown");
    });
    it("keeps unverified sources separate from accessible recommendations in all preferences", () => {
        const base = {
            goals: [{ id: "goal", itemId: "items:/Lotus/Test", quantity: 1 }],
            items: { "items:/Lotus/Test": { itemId: "items:/Lotus/Test", name: "Test",
                acquisitions: [{ sourceId: "data:node/test", label: "Test mission", state: "unknown" as const }] } },
            recipesByOutput: {},
        };
        for (const accessibilityMode of ["accessible-only", "prioritize-accessible", "ignore-prerequisites"] as const) {
            const sharedPlan = buildSharedRequirementPlan({ ...base, accessibilityMode });
            const requirements: RequirementsResult = { itemLines: [], currencyLines: [], sharedPlan,
                stats: { actionableItemCount: 0, overlapItemCount: 0, totalRemainingItems: 0, totalRemainingCredits: 0, totalRemainingPlatinum: 0 } };
            const snapshot = buildFarmingSnapshot({ requirements, completedPrereqs: {}, accessibilityMode });
            expect(snapshot.overlap).toEqual([]);
            expect(snapshot.hidden[0]?.unverifiedSources).toEqual([{ sourceId: "data:node/test", label: "Test mission" }]);
        }
    });
});
