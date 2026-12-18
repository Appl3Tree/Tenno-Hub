import { describe, expect, it } from "vitest";
import { buildMesoD1FormaReviews, normalizeMesoD1FormaRows, reconcileMesoD1Forma } from "../lib/reconcileMesoD1Forma";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";

const refinements = ["intact", "exceptional", "flawless", "radiant"] as const;
const rates = [[0.2533, 0.11], [0.2333, 0.13], [0.2, 0.17], [0.1667, 0.2]];
const routes = refinements.map((refinement): AcquisitionRoute => ({
    id: "original/" + refinement, rewardItemId: "items:/Lotus/Types/Recipes/Components/FormaBlueprint",
    rewardAlias: { value: "2X Forma Blueprint", scope: "exact-source", sourceDataset: "test", rationale: "test",
        evidence: { source: "wfcd", dataset: "test", confidence: "inferred" } },
    sourceId: "data:relic/meso/d1", sourceKind: "relic", context: { refinement },
    quantityMin: 2, quantityMax: 2, chance: { kind: "unknown", reason: "conflicting labels" },
    inputDisposition: "unknown", inputs: [], costsDisposition: "none", costs: [],
    prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown",
    evidence: [{ source: "wfcd", dataset: "test", confidence: "inferred" }],
}));
const official: OfficialRow[] = refinements.flatMap((refinement, i) => rates[i]!.map(chance => ({
    section: "Relics", sourceId: "data:relic/meso/d1", refinement, label: "2X Forma Blueprint", chance,
})));

describe("Meso D1 Forma slots", () => {
    it("preserves both distinct quantities and probabilities on repeated reconciliation", () => {
        const result = reconcileMesoD1Forma(routes, official, "snapshot");
        expect(result).toHaveLength(8);
        expect(normalizeMesoD1FormaRows(official).filter(r => r.handledCurated)).toHaveLength(8);
        expect(buildMesoD1FormaReviews(result)).toHaveLength(8);
        expect(result.slice(0, 2).map(r => [r.quantityMin, r.chance])).toEqual([
            [1, { kind: "known", value: 0.2533, semantics: "table-slot" }],
            [2, { kind: "known", value: 0.11, semantics: "table-slot" }],
        ]);
        expect(reconcileMesoD1Forma(result, official, "snapshot")).toEqual(result);
    });
    it("rejects a changed official slot", () => {
        expect(() => reconcileMesoD1Forma(routes, official.slice(1), "snapshot")).toThrow();
        expect(() => normalizeMesoD1FormaRows(official.slice(1))).toThrow();
    });
});
