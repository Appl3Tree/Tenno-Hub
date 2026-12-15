import type { AcquisitionRoute, FarmingSource } from "../../src/domain/items/normalizedFarmingData";
import { resolveAlecaFrameMissionLocation } from "../../src/domain/items/alecaFrameMissionIdentity";
import { indexAlecaFrameBountySources, resolveAlecaFrameBountyLocation } from "../../src/domain/items/alecaFrameBountyIdentity";
import { canonicalAlecaFrameSourceId } from "./alecaFrameApproved";

const priority: Record<FarmingSource, number> = {
    maintainer: 7, official: 6, alecaframe: 5, "warframe-wiki": 4, wfcd: 3, "public-export": 2, overframe: 1,
};
const rank = (route: AcquisitionRoute) => Math.max(...route.evidence.map((entry) => priority[entry.source]));

/** Resolve only named vendors and ranks with an existing canonical source. */
export function resolveAlecaFrameVendorLocation(
    label: string | null | undefined,
    sources: Record<string, { label: string }>,
): { sourceId: string; sourceKind: "vendor"; context: AcquisitionRoute["context"] } | null {
    if (!label) return null;
    const normalized = label.trim().toLowerCase();
    let sourceId: string | undefined;
    const conclave = normalized.match(/^conclave, (mistral|tempest|typhoon|whirlwind|hurricane)$/);
    const holdfast = normalized.match(/^the holdfasts [(](hombask|cavalero)[)], (neutral|watcher|guardian|angel|seraph|fallen)$/);
    if (conclave) sourceId = `data:conclave/${conclave[1]}`;
    else if (holdfast) sourceId = `data:syndicate/holdfasts/${holdfast[1]}/${holdfast[2]}`;
    else if (normalized === "cephalon simaris") sourceId = "data:vendor/simaris";
    if (!sourceId || !sources[sourceId]) return null;
    return { sourceId, sourceKind: "vendor", context: { vendorId: sourceId } };
}
function fieldRank(route: AcquisitionRoute, field: string): number {
    const specific = route.evidence.filter((entry) => entry.field && (
        entry.field.toLowerCase().includes(field)
        || (field === "chance" && entry.field.toLowerCase().includes("probability"))
    ));
    return specific.length ? Math.max(...specific.map((entry) => priority[entry.source]))
        : priority[route.evidence[0]!.source];
}

export function prepareAlecaFrameRoutes(routes: AcquisitionRoute[], sources?: Record<string, { label: string }>): AcquisitionRoute[] {
    const bounties = sources ? indexAlecaFrameBountySources(sources) : null;
    // Refined relic records repeat the base relic's acquisition locations.
    // Only the intact base can be awarded by the location itself.
    return routes.filter((route) => !route.context.tableId?.startsWith("relic-location/")
        || (route.context.refinement === "intact" && route.rewardItemId === route.context.baseRelicId)).map((route) => {
        if (route.sourceKind === "unknown" && route.context.locationLabel) {
            const mission = resolveAlecaFrameMissionLocation(route.context.locationLabel);
            if (mission) return { ...route, sourceId: mission.sourceId, sourceKind: "mission", context: mission.context };
            const bounty = bounties && resolveAlecaFrameBountyLocation(route.context.locationLabel, bounties);
            if (bounty) return { ...route, ...bounty };
            const vendor = sources && resolveAlecaFrameVendorLocation(route.context.locationLabel, sources);
            if (vendor) return { ...route, ...vendor };
        }
        return { ...route, sourceId: canonicalAlecaFrameSourceId(route) };
    });
}

function contextKey(route: AcquisitionRoute): string {
    const c = route.context;
    // A table filename is provenance, and does not identify a mission or relic.
    // Keep the distinctions that change the actual reward roll.
    const scoped = c.nodeId || c.vendorId || c.enemyId || c.baseRelicId;
    const identity = scoped ? {
        nodeId: c.nodeId, vendorId: c.vendorId, enemyId: c.enemyId, baseRelicId: c.baseRelicId,
        refinement: c.refinement, rotation: c.rotation, bountyStage: c.bountyStage,
        bountyTier: c.bountyTier, stageLabel: c.stageLabel, gameMode: c.gameMode,
        isEvent: c.isEvent, difficulty: c.difficulty,
        ...(!c.baseRelicId ? { variant: c.variant } : {}),
    } : c;
    return JSON.stringify([route.rewardItemId, route.sourceId, route.sourceKind, identity]);
}

/** Reconcile fields independently and retain all evidence for the same exact context. */
export function reconcileProductionAcquisition(routes: AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        const key = contextKey(route);
        const group = groups.get(key) ?? [];
        group.push(route);
        groups.set(key, group);
    }
    let conflicts = 0;
    let resolvedConflicts = 0;
    const output: AcquisitionRoute[] = [];
    for (const group of groups.values()) {
        if (group.length === 1) { output.push(group[0]!); continue; }
        group.sort((a, b) => rank(b) - rank(a) || a.id.localeCompare(b.id));
        const result = { ...group[0]! };
        function choose<T>(field: string, read: (route: AcquisitionRoute) => T | undefined): T | undefined {
            const known = group.map((route) => ({ route, value: read(route) })).filter((entry) => entry.value !== undefined);
            if (!known.length) return undefined;
            const best = Math.max(...known.map((entry) => fieldRank(entry.route, field)));
            const values = new Map(known.filter((entry) => fieldRank(entry.route, field) === best).map((entry) => [JSON.stringify(entry.value), entry.value]));
            if (new Set(known.map((entry) => JSON.stringify(entry.value))).size > 1) {
                if (values.size > 1) conflicts += 1;
                else resolvedConflicts += 1;
            }
            return values.size === 1 ? values.values().next().value : undefined;
        }
        result.chance = choose("chance", (r) => r.chance.kind !== "unknown" ? r.chance : undefined)
            ?? { kind: "unknown", reason: "No consistent probability evidence for this context." };
        const quantity = choose("quantity", (r) => r.quantityMin !== null && r.quantityMax !== null ? [r.quantityMin, r.quantityMax] as const : undefined);
        result.quantityMin = quantity?.[0] ?? null;
        result.quantityMax = quantity?.[1] ?? null;
        const costs = choose("cost", (r) => r.costsDisposition === "known" || r.costsDisposition === "none"
            ? { disposition: r.costsDisposition, values: r.costs } : undefined);
        result.costsDisposition = costs?.disposition ?? "unknown";
        result.costs = costs?.values ?? [];
        const complete = group.filter((r) => r.prerequisitesDisposition === "known" || r.prerequisitesDisposition === "none");
        const partial = group.filter((r) => r.prerequisitesDisposition === "partially-known" && r.prerequisites.length > 0);
        const bestComplete = Math.max(-1, ...complete.map((r) => fieldRank(r, "prerequisite")));
        const bestPartial = Math.max(-1, ...partial.map((r) => fieldRank(r, "prerequisite")));
        if (bestPartial > bestComplete) {
            const gates = partial.filter((r) => fieldRank(r, "prerequisite") === bestPartial).flatMap((r) => r.prerequisites);
            result.prerequisitesDisposition = "partially-known";
            result.prerequisites = [...new Map(gates.map((gate) => [JSON.stringify(gate), gate])).values()]
                .sort((a, b) => a.id.localeCompare(b.id));
        } else {
            const prerequisites = choose("prerequisite", (r) => r.prerequisitesDisposition === "known" || r.prerequisitesDisposition === "none"
                ? { disposition: r.prerequisitesDisposition, values: r.prerequisites } : undefined);
            result.prerequisitesDisposition = prerequisites?.disposition ?? "unknown";
            result.prerequisites = prerequisites?.values ?? [];
        }
        result.availability = choose("availability", (r) => r.availability !== "unknown" ? r.availability : undefined) ?? "unknown";
        result.evidence = [...new Map(group.flatMap((r) => r.evidence).map((e) => [JSON.stringify(e), e])).values()]
            .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        output.push(result);
    }
    return { routes: output.sort((a, b) => a.id.localeCompare(b.id)), conflicts, resolvedConflicts, merged: routes.length - output.length };
}
