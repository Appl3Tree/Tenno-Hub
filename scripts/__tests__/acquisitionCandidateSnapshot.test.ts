import { describe, expect, it } from "vitest";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { candidateSnapshotMismatches } from "../lib/acquisitionCandidateSnapshot";

const proof: SourceEvidence = { source: "official", dataset: "DE", confidence: "verified" };
const route: AcquisitionRoute = {
    id: "route:test", sourceKind: "mission", sourceId: "data:test", context: {},
    rewardItemId: "items:ore", rewardAlias: { value: "Ore", scope: "exact-source", sourceDataset: "DE", rationale: "Exact slot", evidence: proof },
    evidence: [proof], chance: { kind: "known", semantics: "table-slot", value: 0.5 },
    quantityMin: null, quantityMax: null, costsDisposition: "none", costs: [], inputs: [], inputDisposition: "none",
    prerequisitesDisposition: "partially-known", prerequisites: [], availability: "available",
};
const snapshot = { routeSnapshotSha256: "a".repeat(64), recipeSnapshotSha256: "b".repeat(64) };
const planner = { total: 2, supported: 1, candidateDenominator: 2, byStatus: { direct: 1, unknown: 1 } };
const candidate = {
    ...snapshot,
    totalRoutes: 1,
    recipeCount: 3,
    displayableInventory: 2,
    plannerObtainability: planner,
    counts: {
        sourceKinds: { mission: 1 }, chance: { known: 1 }, availability: { available: 1 }, cost: { none: 1 },
        prerequisites: { "partially-known": 1 }, quantity: { unrecorded: 1 }, categories: { Resources: 2 },
    },
};
const obtainability = { ...snapshot, ...planner };

describe("candidate acquisition snapshot integrity", () => {
    it("accepts coherent route, recipe and planner data", () => {
        expect(candidateSnapshotMismatches(candidate, snapshot, [route], 3, 2, obtainability)).toEqual([]);
    });

    it("rejects stale route distributions even when their totals and restamped hashes agree", () => {
        const mixed = { ...candidate, counts: { ...candidate.counts, availability: { retired: 1 }, quantity: { recorded: 1 } } };
        expect(candidateSnapshotMismatches(mixed, snapshot, [route], 3, 2, obtainability)).toEqual([
            "candidate.counts.availability", "candidate.counts.quantity",
        ]);
    });

    it("rejects obtainability built from a different recipe snapshot with identical counts", () => {
        const oldObtainability = { ...obtainability, recipeSnapshotSha256: "c".repeat(64) };
        expect(candidateSnapshotMismatches(candidate, snapshot, [route], 3, 2, oldObtainability)).toEqual([
            "obtainability.recipeSnapshotSha256",
        ]);
    });

    it("rejects inconsistent planner headline fields even when status counts match", () => {
        const mixed = { ...candidate, plannerObtainability: { ...planner, supported: 2 } };
        expect(candidateSnapshotMismatches(mixed, snapshot, [route], 4, 2, obtainability)).toEqual([
            "candidate.recipeCount", "candidate.plannerObtainability",
        ]);
    });
});
