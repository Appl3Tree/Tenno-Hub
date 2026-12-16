import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability, type FarmingRouteAccess } from "../../src/domain/items/routeAvailabilityClassification";
import { inheritFarmingSourcePrerequisites } from "./inheritFarmingSourcePrerequisites";

export function buildFarmingRouteAccess(
    routes: AcquisitionRoute[],
    sources: Readonly<Record<string, { prereqIds?: string[] }>>,
): Record<string, FarmingRouteAccess[]> {
    const byItem = new Map<string, Map<string, FarmingRouteAccess>>();
    for (const route of routes) {
        const availability = classifyRouteAvailability(route);
        const inherited = inheritFarmingSourcePrerequisites(route, sources[route.sourceId]);
        const row: FarmingRouteAccess = { sourceId: route.sourceId, availability,
            prerequisitesDisposition: inherited.prerequisitesDisposition, prerequisites: inherited.prerequisites };
        const items = byItem.get(route.rewardItemId) ?? new Map<string, FarmingRouteAccess>();
        items.set(JSON.stringify(row), row);
        byItem.set(route.rewardItemId, items);
    }
    return Object.fromEntries([...byItem].sort(([a], [b]) => a.localeCompare(b))
        .map(([id, rows]) => [id, [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row)]));
}
