import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import { acquisitionDependencyPaths } from "../lib/acquisitionDependencyPaths";
import { buildSalvageJunctionTaskRoute } from "../lib/salvageJunctionTaskRoute";

const base = buildSalvageJunctionTaskRoute();
function route(id: string, output: string, dependencies: string[] = []): AcquisitionRoute {
    return { ...base, id, rewardItemId: output, sourceKind: "mission", sourceId: "data:node/mars/ara",
        context: { nodeId: "data:node/mars/ara", isEvent: false },
        evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: Region Resource",
            field: "Regional resource", confidence: "verified" }],
        costsDisposition: "none", costs: [], inputs: dependencies.map(itemId => ({ itemId, count: 1 })),
        inputDisposition: dependencies.length ? "known" : "none" };
}
function recipe(id: string, output: string, inputs: string[]): RequirementRecipe {
    return { id, outputItemId: output, outputQuantity: 1, ingredients: inputs.map(itemId => ({ itemId, count: 1 })),
        blueprints: [], buildCredits: 0, buildTimeSeconds: 0 };
}

describe("recorded acquisition dependency paths", () => {
    it("closes recipes and inputs without accepting cycles", () => {
        const paths = acquisitionDependencyPaths([route("a", "A"), route("b", "B", ["A"])],
            [recipe("c", "C", ["B"]), recipe("d", "D", ["E"]), recipe("e", "E", ["D"])]);
        expect(paths.get("C")?.state).toBe("permanent");
        expect(paths.has("D")).toBe(false);
    });
    it("keeps event paths conditional and rejects retired or unknown-cost paths", () => {
        const event = { ...route("event", "A"), sourceKind: "event" as const, context: { isEvent: true } };
        const retired = { ...route("retired", "B"), availability: "retired" as const };
        const unknown = { ...route("unknown", "C"), costsDisposition: "unknown" as const };
        const paths = acquisitionDependencyPaths([event, retired, unknown], [recipe("d", "D", ["A"])]);
        expect(paths.get("D")?.state).toBe("conditional");
        expect(paths.has("B")).toBe(false);
        expect(paths.has("C")).toBe(false);
    });
});
