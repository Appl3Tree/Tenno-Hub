import { describe, expect, it } from "vitest";
import { reconcileRelicOpeningFacts } from "../lib/reconcileRelicOpeningFacts";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const relic = "/Lotus/Types/Game/Projections/TestSilver";
const reward = "/Lotus/Types/Recipes/Components/FormaBlueprint";
const route: AcquisitionRoute = {
    id: "test", sourceKind: "relic", sourceId: "data:relic/lith/a1", rewardItemId: "items:" + reward,
    rewardAlias: { value: "2X Forma Blueprint", scope: "exact-source", sourceDataset: "test", rationale: "test",
        evidence: { source: "wfcd", dataset: "test", confidence: "inferred" } },
    context: { tableId: "relic-opening/" + relic, baseRelicId: "items:/Lotus/TestBronze",
        refinement: "exceptional", variant: "Lith A1 Exceptional" },
    quantityMin: null, quantityMax: null, chance: { kind: "known", value: 0.13, semantics: "table-slot" },
    inputDisposition: "known", inputs: [{ itemId: "items:" + relic, count: 1 }],
    costsDisposition: "unknown", costs: [], prerequisitesDisposition: "unknown", prerequisites: [],
    availability: "unknown", evidence: [{ source: "wfcd", dataset: "test", confidence: "inferred" }],
};
const bytes = Buffer.from(JSON.stringify([{ uniqueName: relic, name: "Lith A1 Exceptional",
    rewards: [{ chance: 13, item: { uniqueName: reward, name: "2X Forma Blueprint" } }] }]));

describe("relic opening facts", () => {
    it("uses exact reward quantities and separates optional refinement from opening", () => {
        const result = reconcileRelicOpeningFacts([route], bytes);
        expect(result.report.matched).toBe(1);
        expect(result.routes[0]).toMatchObject({ quantityMin: 2, quantityMax: 2, costsDisposition: "none",
            costs: [], refinementCostFromIntact: 25, availability: "available",
            prerequisites: [{ kind: "other", id: "activity/void-fissure" }] });
        expect(classifyRouteAvailability(result.routes[0]!)).toBe("permanent");
        expect(reconcileRelicOpeningFacts(result.routes, bytes).routes).toEqual(result.routes);
    });
    it("keeps conflicting identities, chances and input states open", () => {
        const result = reconcileRelicOpeningFacts([{ ...route, sourceId: "data:unknown" },
            { ...route, chance: { kind: "known", value: 0.2, semantics: "table-slot" } },
            { ...route, inputs: [] }], bytes);
        expect(result.report.matched).toBe(0);
        expect(result.report.exceptions).toHaveLength(3);
        expect(result.routes[0]?.availability).toBe("unknown");
    });
});
