import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { buildRegionResourceSourceResearch } from "./regionResourceSourceResearch";
import pools from "../data/region-resource-pools.v1.json";

type Research = ReturnType<typeof buildRegionResourceSourceResearch>[number];

/** Link documented routes to official source rows without certifying all spawns. */
export function buildRegionalEnemySourceCoverage(routes: readonly AcquisitionRoute[], research: readonly Research[]) {
    const bySource = new Map<string, AcquisitionRoute[]>();
    const researchIds = new Set(research.map(r => r.sourceId));
    for (const route of routes) {
        if (!route.id.startsWith("route:regional-enemy-resource/") && !route.id.startsWith("route:regional-boss-resource/")
            && !route.id.startsWith("route:ambulas-regional-resource/") && !route.id.startsWith("route:quest-boss-regional-resource/") && !route.id.startsWith("route:raptor-regional-resource/")) continue;
        if (!researchIds.has(route.sourceId) || route.sourceKind !== "enemy" || !route.context.locationLabel)
            throw new Error("Regional enemy route has no official source or location: " + route.id);
        const rows = bySource.get(route.sourceId) ?? [];
        rows.push(route); bySource.set(route.sourceId, rows);
    }
    const poolNames = new Map(Object.entries(pools.pools).map(([id, pool]) => [id, String(pool[0])]));
    return research.map(row => {
        const documented = new Map<string, { routeIds: string[]; rewardItemIds: string[] }>();
        for (const route of bySource.get(row.sourceId) ?? []) {
            const location = route.context.locationLabel!;
            const group = documented.get(location) ?? { routeIds: [], rewardItemIds: [] };
            group.routeIds.push(route.id); group.rewardItemIds.push(route.rewardItemId);
            documented.set(location, group);
        }
        const candidatePools = [...new Set(row.candidates.flatMap(c => c.possiblePools))].sort();
        const unverifiedCandidatePools = candidatePools.filter(id => !documented.has(poolNames.get(id) ?? ""));
        const documentedRegions = [...documented].sort(([a], [b]) => a.localeCompare(b, "en")).map(([location, group]) => ({
            location, routeIds: group.routeIds.sort(), rewardItemIds: [...new Set(group.rewardItemIds)].sort(),
        }));
        return { sourceId: row.sourceId, officialRowCount: row.officialRowCount,
            status: documentedRegions.length || row.status === "in progress" ? "in progress" as const : "pending" as const,
            documentedRegions, unverifiedCandidatePools,
            nextAction: "Verify remaining enemy variants, mission spawn conditions and regional access. Candidate pools are research leads only." };
    });
}
