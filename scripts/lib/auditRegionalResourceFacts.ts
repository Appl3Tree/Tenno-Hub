import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import pools from "../data/region-resource-pools.v1.json";
import { isRegionalResourceMission, regionalResourceSourceId } from "./regionResourceMission";

/** Check opportunities against their physical region and the pinned source table. */
export function auditRegionalResourceFacts(routes: readonly AcquisitionRoute[]): void {
    const nodes = new Map(STAR_CHART_NODES.filter(isRegionalResourceMission).map(node => [regionalResourceSourceId(node), node]));
    const seen = new Set<string>();
    const tables = new Map(Object.entries(pools.pools).map(([id, row]) => [id, row]));
    const venus = new Map([
        ["items:/Lotus/Types/Items/MiscItems/AlloyPlate", [50, 150]],
        ["items:/Lotus/Types/Items/MiscItems/PolymerBundle", [40, 75]],
        ["items:/Lotus/Types/Items/MiscItems/Circuits", [35, 50]],
        ["items:/Lotus/Types/Items/Research/EnergyFragment", [1, 1]],
    ]);
    for (const route of routes) {
        if (route.evidence.some(e => e.field === "Container Region Resource trigger and table selection")) continue;
        if (route.id.startsWith("route:regional-boss-resource/") || route.id.startsWith("route:regional-enemy-resource/")
            || route.id.startsWith("route:ambulas-regional-resource/") || route.id.startsWith("route:quest-boss-regional-resource/") || route.id.startsWith("route:raptor-regional-resource/")) continue;
        if (!route.evidence.some(e => e.dataset === "Warframe Wiki: Region Resource")) continue;
        const key = route.rewardItemId + "|" + route.sourceId;
        if (seen.has(key)) throw new Error("Duplicate regional pickup: " + key);
        seen.add(key);
        const node = nodes.get(route.sourceId);
        if (!node || route.sourceKind !== "mission" || route.context.nodeId !== route.sourceId)
            throw new Error("Invalid regional pickup mission: " + key);
        if (node.planetId === "planet:venus") {
            const quantity = venus.get(route.rewardItemId);
            if (!quantity || route.context.locationLabel !== "Venus" || route.chance.kind !== "unknown"
                || route.quantityMin !== quantity[0] || route.quantityMax !== quantity[1])
                throw new Error("Unverified Venus pickup: " + key);
            continue;
        }
        const table = tables.get(node.planetId);
        const row = table?.slice(1).find(entry => Array.isArray(entry)
            && "items:/Lotus/Types/" + (pools.ids as Record<string, string>)[String(entry[0])] === route.rewardItemId);
        if (!table || !Array.isArray(row) || route.context.locationLabel !== table[0]
            || route.quantityMin !== row[1] || route.quantityMax !== row[2]
            || route.chance.kind !== "conditional" || Math.abs(route.chance.value - Number(row[3]) / 100) > 1e-10)
            throw new Error("Regional pickup disagrees with pinned table: " + key);
    }
}
