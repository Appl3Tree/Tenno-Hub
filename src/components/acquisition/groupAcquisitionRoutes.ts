import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";

/** Combine regional rows only when their displayed facts and access requirements agree. */
export function groupAcquisitionRoutes(routes: readonly AcquisitionRoute[]): AcquisitionRoute[][] {
    const groups: AcquisitionRoute[][] = [];
    const regional = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        if (route.sourceKind !== "mission" || !route.context.locationLabel
            || !route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Region Resource")) {
            groups.push([route]);
            continue;
        }
        const context = { ...route.context };
        delete context.nodeId;
        delete context.gameMode;
        const key = JSON.stringify([route.rewardItemId, context, route.chance, route.quantityMin, route.quantityMax,
            route.inputs, route.inputDisposition, route.costs, route.costsDisposition, route.prerequisites,
            route.prerequisitesDisposition, route.availability]);
        const group = regional.get(key);
        if (group) group.push(route);
        else {
            const next = [route];
            regional.set(key, next);
            groups.push(next);
        }
    }
    return groups;
}
