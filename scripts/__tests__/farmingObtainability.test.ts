import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import { auditFarmingObtainability } from "../lib/farmingObtainability";

const route = (id: string, inputs: string[] = []): AcquisitionRoute => ({
    id: `route:${id}`, rewardItemId: id, sourceId: "data:test", sourceKind: "mission", context: {},
    quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
    inputDisposition: inputs.length ? "known" : "none", inputs: inputs.map((itemId) => ({ itemId, count: 1 })),
    costsDisposition: "none", costs: [], prerequisitesDisposition: "known", prerequisites: [], availability: "available",
    evidence: [{ source: "official", dataset: "test", confidence: "verified" }],
    rewardAlias: { value: id, scope: "exact-source", sourceDataset: "test", rationale: "test", evidence: { source: "official", dataset: "test", confidence: "verified" } },
});
const recipe = (id: string, ingredients: string[], blueprints: string[] = ["reusable-bp"]): RequirementRecipe => ({
    id: `recipe:${id}`, outputItemId: id, outputQuantity: 1, buildCredits: null, buildTimeSeconds: null,
    ingredients: ingredients.map((itemId) => ({ itemId, count: 1 })),
    blueprints: blueprints.map((itemId) => ({ itemId, count: 1, consumption: "reusable" })),
});
const audit = (ids: string[], routes: AcquisitionRoute[], recipes: RequirementRecipe[]) => auditFarmingObtainability({
    ids, items: Object.fromEntries(ids.map((id) => [id, { displayName: id, categories: [] }])), routes: [...routes, route("reusable-bp")],
    recipes: Object.fromEntries(recipes.map((r) => [r.outputItemId, [r]])), internal: new Set(), inherent: new Set(), unavailable: new Set(),
});

describe("recursive farming obtainability", () => {
    it("requires every blueprint and ingredient and follows route inputs", () => {
        const report = audit(["frame", "part", "bp", "ore", "locator"], [route("bp", ["locator"]), route("ore")],
            [recipe("frame", ["part"]), recipe("part", ["ore"], ["bp"])]);
        expect(report.rows.find((r) => r.id === "frame")?.status).toBe("missing-blueprint");
        expect(report.blockersByImpact.find((r) => r.id === "locator")?.affected).toBeGreaterThanOrEqual(3);
        const complete = audit(["frame", "part", "bp", "ore", "locator"], [route("bp", ["locator"]), route("ore"), route("locator")],
            [recipe("frame", ["part"]), recipe("part", ["ore"], ["bp"])]);
        expect(complete.rows.find((r) => r.id === "frame")?.status).toBe("craftable");
    });
    it("does not prove cycles and accepts a direct alternative to a blocked recipe", () => {
        const result = audit(["a", "b", "c", "missing"], [route("c")], [recipe("a", ["b"]), recipe("b", ["a"]), recipe("c", [], ["missing"])]);
        expect(result.rows.find((r) => r.id === "a")?.proof).toBeNull();
        expect(result.rows.find((r) => r.id === "c")?.status).toBe("direct");
    });
    it("keeps missing blueprints separate from missing ingredients", () => {
        const result = audit(["part", "bp", "ore"], [], [recipe("part", ["ore"], ["bp"])]);
        expect(result.rows.find((r) => r.id === "part")?.status).toBe("missing-blueprint");
    });
});
