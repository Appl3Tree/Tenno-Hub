import { normalizeAcquisitionRouteVendorIds } from "../../domain/items/acquisitionBucketLoader";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";

function routeFactsKey(route: AcquisitionRoute): string {
    return JSON.stringify([route.rewardItemId, route.sourceId, route.sourceKind, route.context, route.availability,
        route.chance, route.quantityMin, route.quantityMax, route.rewardDurationSeconds, route.inputs, route.inputDisposition,
        route.costs, route.costsDisposition, route.prerequisites, route.prerequisitesDisposition]);
}

const dedupeCache = new WeakMap<readonly AcquisitionRoute[], AcquisitionRoute[]>();

/** Remove duplicate route rows after vendor source aliases are canonicalized. */
export function dedupeAcquisitionRoutes(routes: readonly AcquisitionRoute[]): AcquisitionRoute[] {
    const cached = dedupeCache.get(routes);
    if (cached) return cached;
    const seen = new Map<string, AcquisitionRoute | Set<string>>();
    const result: AcquisitionRoute[] = [];
    for (const original of routes) {
        const route = normalizeAcquisitionRouteVendorIds(original);
        let source = seen.get(route.sourceId);
        if (source === undefined) {
            seen.set(route.sourceId, route);
        } else {
            // Distinct sources cannot be duplicates. Only serialize facts for collisions.
            if (!(source instanceof Set)) {
                source = new Set([routeFactsKey(source)]);
                seen.set(route.sourceId, source);
            }
            const key = routeFactsKey(route);
            if (source.has(key)) continue;
            source.add(key);
        }
        result.push(route);
    }
    dedupeCache.set(routes, result);
    return result;
}

/** Combine regional rows only when their displayed facts and access requirements agree. */
export function groupAcquisitionRoutes(routes: readonly AcquisitionRoute[]): AcquisitionRoute[][] {
    const groups: AcquisitionRoute[][] = [];
    const regional = new Map<string, AcquisitionRoute[]>();
    for (const route of dedupeAcquisitionRoutes(routes)) {
        if (route.sourceKind !== "mission" || !route.context.locationLabel
            || !route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Region Resource")) {
            groups.push([route]);
            continue;
        }
        const context = { ...route.context };
        delete context.nodeId;
        delete context.gameMode;
        const key = JSON.stringify([route.rewardItemId, context, route.chance, route.quantityMin, route.quantityMax, route.rewardDurationSeconds,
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

/** Group quantity outcomes only when they belong to the same documented reward table. */
export function groupRewardQuantityRoutes(groups: readonly AcquisitionRoute[][]): AcquisitionRoute[][] {
    const candidates = new Map<string, AcquisitionRoute[]>();
    const keys = new Map<string, string>();
    for (const group of groups) {
        const r = group[0];
        if (group.length !== 1 || !r || !r.context.tableId || r.chance.kind !== "known"
            || r.chance.semantics !== "table-slot" || r.quantityMin === null || r.quantityMin !== r.quantityMax) continue;
        const key = JSON.stringify([r.rewardItemId, r.sourceId, r.sourceKind, r.context, r.chance.semantics,
            r.inputs, r.inputDisposition, r.costs, r.costsDisposition, r.prerequisites,
            r.prerequisitesDisposition, r.availability, r.refinementCostFromIntact, r.rewardDurationSeconds]);
        keys.set(r.id, key);
        const rows = candidates.get(key) ?? [];
        rows.push(r);
        candidates.set(key, rows);
    }
    const emitted = new Set<string>();
    return groups.flatMap(group => {
        const key = group.length === 1 ? keys.get(group[0]!.id) : undefined;
        const rows = key ? candidates.get(key) : undefined;
        if (!key || !rows || rows.length < 2 || new Set(rows.map(r => r.quantityMin)).size !== rows.length) return [group];
        if (emitted.has(key)) return [];
        emitted.add(key);
        return [[...rows].sort((a, b) => a.quantityMin! - b.quantityMin!)];
    });
}

export function isRewardQuantityGroup(rows: readonly AcquisitionRoute[]): boolean {
    return rows.length > 1 && new Set(rows.map(r => r.quantityMin)).size === rows.length
        && rows.every(r => r.sourceId === rows[0]!.sourceId && r.context.tableId === rows[0]!.context.tableId
            && r.quantityMin !== null && r.quantityMin === r.quantityMax
            && r.chance.kind === "known" && r.chance.semantics === "table-slot");
}
