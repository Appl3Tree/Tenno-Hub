import { describe, expect, it } from "vitest";
import { buildFarmingSnapshot, buildRequirementsSnapshot, type RequirementsResult } from "../requirementEngine";
import { buildSharedRequirementPlan } from "../sharedRequirementEngine";
import { SY } from "../../ids/syndicateIds";

describe("shared Farming Planner integration", () => {
    it("keeps spoiler-protected goals out of farming deficits when prerequisite access is ignored", () => {
        const goal = {
            id: "tau-goal",
            type: "item",
            catalogId: "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon",
            qty: 1,
            isActive: true,
        };
        const base = {
            syndicates: [],
            goals: [goal],
            completedPrereqs: {},
            explicitCompletedPrereqs: {},
            inventory: { counts: {}, credits: 0, platinum: 0 },
            accessibilityMode: "ignore-prerequisites" as const,
        };

        const protectedRequirements = buildRequirementsSnapshot({ ...base, spoilerProtection: true });
        expect(protectedRequirements.sharedPlan?.goals).toEqual([]);
        expect(protectedRequirements.itemLines).toEqual([]);
        expect(protectedRequirements.currencyLines).toEqual([]);

        const revealedRequirements = buildRequirementsSnapshot({ ...base, spoilerProtection: false });
        expect(revealedRequirements.sharedPlan?.goals[0]?.root.name).toBe("Distilled Lashali");
    });

    it("retains syndicate rank-up farming requirements beside an empty goal plan", () => {
        const requirements = buildRequirementsSnapshot({
            syndicates: [{ id: SY.OSTRON, name: "Ostron", rank: 3 }],
            goals: [],
            completedPrereqs: {},
            inventory: { counts: {}, credits: 0, platinum: 0 },
            syndicateScope: "allRemaining",
        });

        expect(requirements.sharedPlan?.goals).toEqual([]);
        expect(requirements.itemLines.map((line) => line.name)).toContain("Maprico");

        const farming = buildFarmingSnapshot({ requirements, completedPrereqs: {} });
        const maprico = [...farming.targeted, ...farming.hidden].find((line) => line.name === "Maprico");
        expect(maprico).toMatchObject({ remaining: 10 });
    });

    it("sums blocked shared requirements for one exact item across goals", () => {
        const requirements = buildRequirementsSnapshot({
            syndicates: [],
            goals: [
                { id: "goal-a", type: "item", catalogId: "items:/Unknown/UnroutedResource", qty: 2, isActive: true },
                { id: "goal-b", type: "item", catalogId: "items:/Unknown/UnroutedResource", qty: 3, isActive: true },
            ],
            completedPrereqs: {},
            inventory: { counts: {}, credits: 0, platinum: 0 },
        });

        const farming = buildFarmingSnapshot({ requirements, completedPrereqs: {} });
        expect(farming.hidden).toContainEqual(expect.objectContaining({
            key: "items:/Unknown/UnroutedResource",
            remaining: 5,
            reason: "unknown-acquisition",
        }));
    });

    it("shows locked routes after accessible ones or only when prerequisite filtering is ignored", () => {
        const source = {
            sourceId: "data:node/ceres/bode",
            label: "Ceres - Bode",
            state: "progression-locked" as const,
            availability: "permanent" as const,
            missingPrereqs: ["junction_mars_ceres"],
        };
        const baseInput = {
            goals: [{ id: "goal", itemId: "items:/Lotus/Types/Recipes/TestPart", quantity: 1 }],
            items: {
                "items:/Lotus/Types/Recipes/TestPart": {
                    itemId: "items:/Lotus/Types/Recipes/TestPart",
                    name: "Test Part",
                    acquisitions: [source],
                },
            },
            recipesByOutput: {},
        };
        const defaultPlan = buildSharedRequirementPlan(baseInput);
        const ignoredPlan = buildSharedRequirementPlan({ ...baseInput, accessibilityMode: "ignore-prerequisites" });
        const requirements = (sharedPlan: typeof defaultPlan): RequirementsResult => ({
            itemLines: [],
            currencyLines: [],
            stats: { actionableItemCount: 0, overlapItemCount: 0, totalRemainingItems: 0, totalRemainingCredits: 0, totalRemainingPlatinum: 0 },
            sharedPlan,
        });

        const prioritized = buildFarmingSnapshot({
            requirements: requirements(defaultPlan),
            completedPrereqs: {},
            accessibilityMode: "prioritize-accessible",
        });
        expect(prioritized.targeted[0]?.sources).toContainEqual(expect.objectContaining({
            sourceId: source.sourceId,
            progressionLocked: true,
            missingPrereqs: source.missingPrereqs,
        }));
        expect(prioritized.hidden).toEqual([]);

        const accessibleOnly = buildFarmingSnapshot({
            requirements: requirements(defaultPlan),
            completedPrereqs: {},
            accessibilityMode: "accessible-only",
        });
        expect(accessibleOnly.targeted).toEqual([]);
        expect(accessibleOnly.hidden).toContainEqual(expect.objectContaining({ reason: "missing-prereqs" }));

        const ignored = buildFarmingSnapshot({
            requirements: requirements(ignoredPlan),
            completedPrereqs: {},
            accessibilityMode: "ignore-prerequisites",
            spoilerProtection: false,
        });
        expect(ignored.targeted[0]?.sources).toContainEqual(expect.objectContaining({ progressionLocked: true }));
    });
});
