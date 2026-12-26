import { isDeepStrictEqual } from "node:util";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

export const CANDIDATE_RECIPE_SNAPSHOT_PATH = "src/data/_generated/farming-crafting-recipes.v1.auto.json";

export type AcquisitionInputSnapshot = {
    routeSnapshotSha256: string;
    recipeSnapshotSha256: string;
};

type PlannerCounts = {
    total: number;
    candidateDenominator: number;
    supported: number;
    byStatus: Record<string, number>;
};

export function candidateSnapshotMismatches(
    candidate: Record<string, unknown>,
    snapshot: AcquisitionInputSnapshot,
    routes: readonly AcquisitionRoute[],
    recipeCount: number,
    displayableInventory: number,
    obtainability: PlannerCounts & AcquisitionInputSnapshot,
): string[] {
    const mismatches: string[] = [];
    for (const [key, expected] of Object.entries(snapshot)) {
        if (candidate[key] !== expected) mismatches.push(`candidate.${key}`);
        if (obtainability[key as keyof AcquisitionInputSnapshot] !== expected) mismatches.push(`obtainability.${key}`);
    }
    if (candidate.totalRoutes !== routes.length) mismatches.push("candidate.totalRoutes");
    if (candidate.recipeCount !== recipeCount) mismatches.push("candidate.recipeCount");
    if (candidate.displayableInventory !== displayableInventory) mismatches.push("candidate.displayableInventory");
    if (obtainability.total !== displayableInventory) mismatches.push("obtainability.total");

    const { total, candidateDenominator, supported, byStatus } = obtainability;
    if (!isDeepStrictEqual(candidate.plannerObtainability, { total, candidateDenominator, supported, byStatus })) {
        mismatches.push("candidate.plannerObtainability");
    }

    const expectedCounts = {
        sourceKinds: {}, chance: {}, availability: {}, cost: {}, prerequisites: {}, quantity: {},
    } satisfies Record<string, Record<string, number>>;
    const increment = (group: Record<string, number>, key: string) => { group[key] = (group[key] ?? 0) + 1; };
    for (const route of routes) {
        increment(expectedCounts.sourceKinds, route.sourceKind);
        increment(expectedCounts.chance, route.chance.kind);
        increment(expectedCounts.availability, route.availability);
        increment(expectedCounts.cost, route.costsDisposition);
        increment(expectedCounts.prerequisites, route.prerequisitesDisposition);
        increment(expectedCounts.quantity, route.quantityMin === null || route.quantityMax === null ? "unrecorded" : "recorded");
    }
    const candidateCounts = candidate.counts as Record<string, unknown> | null | undefined;
    for (const [group, expected] of Object.entries(expectedCounts)) {
        if (!isDeepStrictEqual(candidateCounts?.[group], expected)) mismatches.push(`candidate.counts.${group}`);
    }
    return mismatches;
}
