import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability, type FarmingRouteAccess } from "../../src/domain/items/routeAvailabilityClassification";
import { inheritFarmingSourcePrerequisites, sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { PR } from "../../src/domain/ids/prereqIds";
import { PERITA_GARNET_PRECEDING_NODES } from "../../src/domain/catalog/starChart/peritaAccess";

import { regionGates } from "./starChartRegionGates";

export function publishedRelicMissionGates(route: AcquisitionRoute): string[] | undefined {
    if (route.sourceKind !== "mission" || !route.rewardItemId.startsWith("items:/Lotus/Types/Game/Projections/")
        || route.context.isEvent === true || route.context.nodeId !== route.sourceId
        || !route.evidence.some(e => e.source === "official" && e.recordKey === "Missions")) return undefined;
    const match = route.sourceId.match(/^data:node\/([^/]+)\/([^/]+)$/);
    if (!match) return undefined;
    const region = match[1]!;
    const node = match[2]!;
    if (node.endsWith("-caches") || route.context.gameMode === "Caches") return undefined;
    if (region === "jupiter" && node === "the-ropalolyst") return [PR.CHIMERA_PROLOGUE];
    if (region === "deimos" && ["armatus", "cambire", "effervo", "munio", "nex", "persto"].includes(node)) {
        return node === "armatus" ? [PR.WHISPERS_WALL, PR.DEADLOCK_PROTOCOL] : [PR.WHISPERS_WALL];
    }
    if (region === "earth" && node === "sayas-visions") return [PR.SAYA_VIGIL, PR.ONCE_AWAKE];
    if (region === "mars" && node === "tyana-pass") return [PR.HEART_OF_DEIMOS, "mastery_rank_3"];
    if (region === "perita") {
        const node = "node:mr/perita/" + match[2];
        const order: readonly string[] = PERITA_GARNET_PRECEDING_NODES;
        const position = node === "node:mr/perita/garnet" ? order.length : order.indexOf(node);
        return position < 0 ? undefined : [PR.TAU_QUEST, ...order.slice(0, position)];
    }
    if (region !== "fornax" && !/^(?:Capture|Exterminate|Survival|Defense|Mobile Defense|Spy|Sabotage|Rescue|Hijack|Interception|Excavation|Disruption|Assassination|Defection|Infested Salvage|Arena|Pursuit|Rush|Exterminate \(Archwing\))$/i.test(route.context.gameMode ?? "")) return undefined;
    return regionGates[region];
}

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
        const relicGates = publishedRelicMissionGates(route);
        const withRelicGates = relicGates === undefined ? route : {
            ...route, prerequisitesDisposition: "known" as const,
            prerequisites: [...new Map([...route.prerequisites, ...relicGates.map(sourcePrerequisiteGate)]
                .map(gate => [gate.id, gate])).values()],
        };
        const inherited = inheritFarmingSourcePrerequisites(standardMission
            ? { ...withRelicGates, prerequisitesDisposition: "known" } : withRelicGates, source);
        const row: FarmingRouteAccess = { sourceId: route.sourceId, availability,
            prerequisitesDisposition: inherited.prerequisitesDisposition, prerequisites: inherited.prerequisites };
        const items = byItem.get(route.rewardItemId) ?? new Map<string, FarmingRouteAccess>();
        items.set(JSON.stringify(row), row);
        byItem.set(route.rewardItemId, items);
    }
    return Object.fromEntries([...byItem].sort(([a], [b]) => a.localeCompare(b))
        .map(([id, rows]) => [id, [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row)]));
}
