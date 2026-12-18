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
    const normalized = label.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    let sourceId: string | undefined;
    const conclave = normalized.match(/^conclave, (mistral|tempest|typhoon|whirlwind|hurricane)$/);
    const holdfast = normalized.match(/^the holdfasts [(](hombask|cavalero)[)], (neutral|watcher|guardian|angel|seraph|fallen)$/);
    if (conclave) sourceId = `data:conclave/${conclave[1]}`;
    else if (holdfast) sourceId = `data:syndicate/holdfasts/${holdfast[1]}/${holdfast[2]}`;
    else if (normalized === "cephalon simaris") sourceId = "data:vendor/simaris";
    let vendorRank: string | undefined;
    if (!sourceId) {
        const namedSeller = normalized.match(/^([^(),]+)\s*\(([^()]+)\),\s*([^,]+)$/);
        const syndicate = normalized.match(/^([^,]+),\s*([^,]+)$/);
        if (namedSeller) {
            const seller = namedSeller[2]!.trim();
            vendorRank = namedSeller[3]!.trim();
            const matches = Object.entries(sources).filter(([id, source]) => id.startsWith("data:vendor/")
                && (new RegExp(`^buy from (?:the )?${escapeRegExp(seller)}(?: \\(.*\\))?$`, "i").test(source.label.trim())
                    || source.label.trim().toLowerCase() === `buy from ${seller.toLowerCase()}`));
            if (matches.length === 1) sourceId = matches[0]![0];
        } else if (syndicate) {
            const name = syndicate[1]!.trim();
            vendorRank = syndicate[2]!.trim();
            const matches = Object.entries(sources).filter(([id, source]) => id.startsWith("data:vendor/syndicate/")
                && (source.label.trim().toLowerCase() === `syndicate vendor: ${name.toLowerCase()}`
                    || source.label.trim().toLowerCase() === `buy from ${name.toLowerCase()}`));
            if (matches.length === 1) sourceId = matches[0]![0];
        }
    }
    if (!sourceId || !sources[sourceId]) return null;
    return { sourceId, sourceKind: "vendor", context: { vendorId: sourceId, locationLabel: label,
        ...(vendorRank ? { variant: vendorRank } : {}) } };
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
            const mission = resolveAlecaFrameMissionLocation(route.context.locationLabel, sources);
            if (mission) return { ...route, sourceId: mission.sourceId, sourceKind: "mission", context: { ...route.context, ...mission.context } };
            const bounty = bounties && resolveAlecaFrameBountyLocation(route.context.locationLabel, bounties);
            if (bounty) return { ...route, sourceId: bounty.sourceId, sourceKind: bounty.sourceKind, context: { ...route.context, ...bounty.context } };
            const vendor = sources && resolveAlecaFrameVendorLocation(route.context.locationLabel, sources);
            if (vendor) return { ...route, sourceId: vendor.sourceId, sourceKind: vendor.sourceKind, context: { ...route.context, ...vendor.context } };
            const exactEnemy = sources && resolveAlecaFrameEnemyLocation(route, sources);
            if (exactEnemy) return { ...route, ...exactEnemy };
        }
        return { ...route, sourceId: canonicalAlecaFrameSourceId(route) };
    });
}

function sourceToken(value: string): string {
    return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, "-").replace(/^-+|-+$/g, "");
}

function resolveAlecaFrameEnemyLocation(
    route: AcquisitionRoute,
    sources: Record<string, { label: string }>,
): { sourceId: string; sourceKind: "enemy"; context: AcquisitionRoute["context"] } | null {
    const label = route.context.locationLabel?.trim();
    if (!label) return null;
    const family = route.context.tableId?.replace(/^json\//, "");
    const sourcePrefixes = family === "Mods.json" ? ["data:enemymod/"]
        : family === "Resources.json" ? ["data:resourcebyavatar/", "data:enemydrop/"]
            : ["Components.json", "Fish.json", "Gear.json", "Misc.json", "Railjack.json", "Skins.json", "Sigils.json", "Arcanes.json"]
                .includes(family ?? "") ? ["data:enemydrop/"] : [];
    for (const prefix of sourcePrefixes) {
        const sourceId = `${prefix}${sourceToken(label)}`;
        if (!sources[sourceId]) continue;
        return { sourceId, sourceKind: "enemy", context: {
            ...route.context, enemyId: sourceId,
        } };
    }
    return null;
}

function contextKey(route: AcquisitionRoute, linkedEnemyTables?: ReadonlySet<string>): string {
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
    // A published enemy name can cover multiple distinct complete drop tables.
    // Keep the linked table identity when the official crosswalk proves more than one.
    const table = linkedEnemyTables?.has(route.sourceId + "|" + route.rewardAlias.value.normalize("NFKC").trim().toLowerCase())
        ? c.tableId?.match(/^enemyModTables\/.+\/([a-f0-9]{32})(?:\/mods)?$/i)?.[1] : undefined;
    return JSON.stringify([route.rewardItemId, route.sourceId, route.sourceKind, identity, ...(table ? [table.toLowerCase()] : [])]);
}

/** Reconcile fields independently and retain all evidence for the same exact context. */
export function reconcileProductionAcquisition(routes: AcquisitionRoute[], options: { preserveCacheBundles?: boolean; linkedEnemyTables?: ReadonlySet<string> } = {}) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        const key = options.preserveCacheBundles && route.context.gameMode === "Caches" && route.quantityMin !== null
            ? JSON.stringify([contextKey(route, options.linkedEnemyTables), route.quantityMin, route.quantityMax]) : contextKey(route, options.linkedEnemyTables);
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
