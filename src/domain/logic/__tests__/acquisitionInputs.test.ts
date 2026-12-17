import { describe, expect, it } from "vitest";
import { buildSharedRequirementPlan, type RequirementItemDefinition } from "../sharedRequirementEngine";

const item = (itemId: string, acquisitions: RequirementItemDefinition["acquisitions"]): RequirementItemDefinition => ({ itemId, name: itemId, acquisitions });

describe("acquisition inputs", () => {
    it("prefers the documented batch yield when alternatives have the same input demand", () => {
        const items = { oil: item("oil", [{ sourceId: "process", label: "Process", state: "available", availability: "permanent", inputOptions: [
            { outputQuantity: 1, inputs: [{ itemId: "small", count: 1 }] },
            { outputQuantity: 3, inputs: [{ itemId: "large", count: 1 }] },
        ] }]), small: item("small", []), large: item("large", []) };
        const plan = buildSharedRequirementPlan({ goals: [{ id: "a", itemId: "oil", quantity: 3 }], items, recipesByOutput: {} });
        expect(plan.itemNeeds.find((need) => need.itemId === "large")?.totalDemand).toBe(1);
        expect(plan.itemNeeds.some((need) => need.itemId === "small")).toBe(false);
    });
    it("allocates processing inputs once across goals and respects batch yields", () => {
        const items = {
            oil: item("oil", [{ sourceId: "process", label: "Process fish", state: "available", availability: "permanent", inputOptions: [
                { outputQuantity: 2, inputs: [{ itemId: "fish", count: 1 }] },
            ] }]),
            fish: item("fish", [{ sourceId: "fish", label: "Fish", state: "available", availability: "permanent" }]),
        };
        const plan = buildSharedRequirementPlan({ goals: [{ id: "a", itemId: "oil", quantity: 3 }, { id: "b", itemId: "oil", quantity: 1 }],
            items, recipesByOutput: {}, inventory: { counts: { fish: 1 } } });
        expect(plan.itemNeeds.find((need) => need.itemId === "fish")?.totalDemand).toBe(2);
        expect(plan.itemNeeds.find((need) => need.itemId === "fish")?.ownedAllocated).toBe(1);
        expect(plan.acquisitionNeeds.find((need) => need.itemId === "fish")?.quantity).toBe(1);
    });
    it("uses a direct alternative and stops acquisition input cycles", () => {
        const items = { a: item("a", [{ sourceId: "process", label: "Process", state: "available", availability: "permanent", inputOptions: [
            { outputQuantity: 1, inputs: [{ itemId: "a", count: 1 }] },
        ] }]) };
        const input = { goals: [{ id: "a", itemId: "a", quantity: 1 }], items, recipesByOutput: {} };
        expect(buildSharedRequirementPlan(input).goals[0]?.status).toBe("cycle");
        items.a.acquisitions.push({ sourceId: "direct", label: "Direct", state: "available", availability: "permanent" });
        expect(buildSharedRequirementPlan(input).goals[0]?.root.children).toHaveLength(0);
    });
});
