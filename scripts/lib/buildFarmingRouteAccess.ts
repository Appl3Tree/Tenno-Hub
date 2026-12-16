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
        const source = sources[route.sourceId];
        // Standard official Star Chart missions inherit the node's tracked unlock.
        // Special modes, events and contextual variants retain their own uncertainty.
        const standardMission = route.sourceKind === "mission" && route.context.isEvent === false
            && route.context.nodeId === route.sourceId && Boolean(source?.prereqIds?.length)
            && /^(?:Capture|Exterminate|Survival|Defense|Mobile Defense|Spy|Sabotage|Rescue|Hijack|Interception|Excavation|Disruption|Assassination|Defection|Infested Salvage|Arena|Pursuit|Rush|Exterminate \(Archwing\))$/i.test(route.context.gameMode ?? "")
            && route.evidence.some((e) => e.source === "official" && e.recordKey === "Missions");
        const inherited = inheritFarmingSourcePrerequisites(standardMission
            ? { ...route, prerequisitesDisposition: "known" } : route, source);
        const row: FarmingRouteAccess = { sourceId: route.sourceId, availability,
            prerequisitesDisposition: inherited.prerequisitesDisposition, prerequisites: inherited.prerequisites };
        const items = byItem.get(route.rewardItemId) ?? new Map<string, FarmingRouteAccess>();
        items.set(JSON.stringify(row), row);
        byItem.set(route.rewardItemId, items);
    }
    return Object.fromEntries([...byItem].sort(([a], [b]) => a.localeCompare(b))
        .map(([id, rows]) => [id, [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row)]));
}
