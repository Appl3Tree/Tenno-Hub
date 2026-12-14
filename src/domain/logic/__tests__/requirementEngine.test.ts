import { describe, expect, it } from "vitest";
import { buildFarmingSnapshot, buildRequirementsSnapshot } from "../requirementEngine";
import { SY } from "../../ids/syndicateIds";

describe("shared Farming Planner integration", () => {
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
});
