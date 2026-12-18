import { describe, expect, it } from "vitest";
import { evaluateFarmingRouteAccess } from "../sourcePrerequisiteAccess";
import type { FarmingRouteAccess } from "../../items/compactFarmingRouteAccess";
import { buildFarmingSnapshot, isFarmableOverlapSource, isUsefulUnverifiedFarmingSource, type RequirementsResult } from "../requirementEngine";
import { buildSharedRequirementPlan } from "../sharedRequirementEngine";
import { buildCatalogSharedRequirementPlan } from "../sharedRequirementCatalog";
import { PR } from "../../ids/prereqIds";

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
    it("identifies unrecorded progression only for documented alternatives", () => {
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a")], {}, new Set(["hub", "quest_a"])))
            .toEqual({ state: "unknown", missing: [], unconfirmed: ["hub", "quest_a"] });
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a", "partially-known")], {}, new Set(["hub", "quest_a"])))
            .toEqual({ state: "unknown", missing: [] });
        expect(evaluateFarmingRouteAccess(["hub"], [row("quest_a"), row("quest_b")],
            { hub: true, quest_a: false }, new Set(["hub", "quest_a", "quest_b"])))
            .toEqual({ state: "unknown", missing: [], unconfirmed: ["quest_b"] });
    });
    it("shows known Seriglass prerequisites without recommending an unconfirmed route", () => {
        const itemId = "items:/Lotus/Types/Items/Deimos/SeriglassShard";
        const plan = (completedPrereqs: Record<string, boolean>) => buildCatalogSharedRequirementPlan({
            goals: [{ id: "g", type: "item", catalogId: itemId, qty: 1, isActive: true }],
            inventory: {}, completedPrereqs, spoilerProtection: false,
        });
        const sharedPlan = plan({});
        expect(sharedPlan.goals[0]?.root.sources[0]).toMatchObject({
            state: "unknown", availability: "permanent", unconfirmedPrereqs: [PR.HUB_NECRALISK, PR.HEART_OF_DEIMOS].sort(),
        });
        const requirements: RequirementsResult = { itemLines: [], currencyLines: [], sharedPlan,
            stats: { actionableItemCount: 0, overlapItemCount: 0, totalRemainingItems: 0, totalRemainingCredits: 0, totalRemainingPlatinum: 0 } };
        const snapshot = buildFarmingSnapshot({ requirements, completedPrereqs: {}, spoilerProtection: false });
        expect(snapshot.targeted).toEqual([]);
        expect(snapshot.hidden[0]).toMatchObject({ key: itemId, reason: "unconfirmed-prereqs",
            missingPrereqs: [PR.HUB_NECRALISK, PR.HEART_OF_DEIMOS].sort() });
        expect(plan({ [PR.HUB_NECRALISK]: false }).goals[0]?.root.status).toBe("progression-locked");
        expect(plan({ [PR.HUB_NECRALISK]: true, [PR.HEART_OF_DEIMOS]: true }).goals[0]?.root.action).toBe("acquire");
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
