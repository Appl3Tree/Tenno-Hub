import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability, type FarmingRouteAccess } from "../../src/domain/items/routeAvailabilityClassification";

export function buildFarmingRouteAccess(routes: AcquisitionRoute[]): Record<string, FarmingRouteAccess[]> {
    const byItem = new Map<string, Map<string, FarmingRouteAccess>>();
    for (const route of routes) {
        const availability = classifyRouteAvailability(route);
        const row: FarmingRouteAccess = { sourceId: route.sourceId, availability,
            prerequisitesDisposition: route.prerequisitesDisposition, prerequisites: route.prerequisites };
        const items = byItem.get(route.rewardItemId) ?? new Map<string, FarmingRouteAccess>();
        items.set(JSON.stringify(row), row);
        byItem.set(route.rewardItemId, items);
    }
    return Object.fromEntries([...byItem].sort(([a], [b]) => a.localeCompare(b))
        .map(([id, rows]) => [id, [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row)]));
}
