import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

type CatalogRecord = { id: string; displayName: string };
const field = "One Arcane per published reward slot";
const prefix = "mods:/Lotus/Upgrades/CosmeticEnhancers/";

function buildIndex(rows: readonly OfficialRow[], catalog: Readonly<Record<string, CatalogRecord>>) {
    const names = new Map<string, string[]>();
    for (const item of Object.values(catalog)) {
        if (!item.id.startsWith(prefix)) continue;
        names.set(item.displayName, [...names.get(item.displayName) ?? [], item.id]);
    }
    const slots = new Map<string, OfficialRow[]>();
    for (const row of rows) {
        if (!["Missions", "Mod Drops by Source", "Blueprint/Item Drops by Source", "Additional Item Drops by Source"].includes(row.section)) continue;
        const key = row.sourceId + "|" + row.label;
        slots.set(key, [...slots.get(key) ?? [], row]);
    }
    return { names, slots };
}

function exactSlot(route: AcquisitionRoute, index: ReturnType<typeof buildIndex>) {
    if (!route.rewardItemId.startsWith(prefix) || !/^(local-route|official-route|route):/.test(route.id)) return false;
    const ids = index.names.get(route.rewardAlias.value);
    if (ids?.length !== 1 || ids[0] !== route.rewardItemId) return false;
    const slots = index.slots.get(route.sourceId + "|" + route.rewardAlias.value) ?? [];
    const chance = route.chance;
    const close = (a: number, b: number) => Math.abs(a - b) < 1e-8;
    if (route.sourceKind === "enemy" && chance.kind === "conditional" && chance.trigger.kind === "known") {
        const trigger = chance.trigger.value;
        return slots.filter(row => row.section !== "Missions" && row.cacheQuantity === undefined
            && row.trigger !== undefined && close(row.trigger, trigger) && close(row.chance, chance.value)).length === 1;
    }
    if (route.sourceKind !== "mission" || chance.kind !== "known" || chance.semantics !== "table-slot"
        || route.context.bountyStage || route.context.bountyTier || route.context.difficulty || route.context.stageLabel) return false;
    const context = route.context;
    return slots.filter(row => row.section === "Missions" && row.rotation === context.rotation
        && (!row.gameMode || row.gameMode === context.gameMode) && (row.isEvent ?? false) === (context.isEvent ?? false)
        && !row.stage && row.cacheQuantity === undefined && close(row.chance, chance.value)).length === 1;
}

/** A named Arcane reward slot gives one Arcane. Ambiguous names, bundles and unmatched contexts are excluded. */
export function fillOfficialArcaneQuantities(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, CatalogRecord>>, officialHash: string, protectedItems: ReadonlySet<string>) {
    const index = buildIndex(rows, catalog);
    return routes.map(route => {
        if (protectedItems.has(route.rewardItemId) || route.quantityMin !== null || route.quantityMax !== null
            || !exactSlot(route, index)) return route;
        return { ...route, quantityMin: 1, quantityMax: 1, evidence: [...route.evidence, {
            source: "official" as const, dataset: "Digital Extremes published drop tables", recordKey: officialHash,
            sourceUrl: "https://www.warframe.com/droptables", field, confidence: "inferred" as const,
        }] };
    });
}

export function auditOfficialArcaneQuantities(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, CatalogRecord>>, officialHash: string, protectedItems: ReadonlySet<string>) {
    const index = buildIndex(rows, catalog);
    let count = 0;
    for (const route of routes) {
        const marker = route.evidence.filter(e => e.field === field);
        if (!marker.length) {
            if (!protectedItems.has(route.rewardItemId) && route.quantityMin === null && route.quantityMax === null
                && exactSlot(route, index)) throw new Error("Missing official Arcane quantity: " + route.id);
            continue;
        }
        count++;
        if (protectedItems.has(route.rewardItemId) || marker.length !== 1 || marker[0]?.recordKey !== officialHash
            || !exactSlot(route, index) || route.quantityMin !== 1 || route.quantityMax !== 1)
            throw new Error("Invalid official Arcane quantity: " + route.id);
    }
    if (!count) throw new Error("Official Arcane quantity coverage is empty.");
}

export function buildOfficialArcaneQuantityReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        if (!route.evidence.some(e => e.field === field)) continue;
        const key = route.rewardItemId + "|" + route.sourceId;
        groups.set(key, [...groups.get(key) ?? [], route]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b, "en")).map(([key, group]) => {
        const facts = [...group].sort((a, b) => a.id.localeCompare(b.id, "en"));
        return { key: key + "|official-arcane-quantity", itemId: facts[0]!.rewardItemId, sourceId: facts[0]!.sourceId,
            scope: "published-arcane-quantity", status: "in progress", routeIds: facts.map(r => r.id),
            fingerprint: researchFingerprint(facts), quantity: 1,
            nextAction: "Verify remaining acquisition fields and alternative methods." };
    });
}

const projectionField = "Duplicate Arcane reward projection";
const projectionDataset = "Tenno-Hub acquisition projection reconciliation";

export type ArcaneProjectionCrosswalk = {
    removedId: string; removedFingerprint: string; canonicalId: string;
};

function projectionKey(route: AcquisitionRoute) {
    const context = Object.fromEntries(Object.entries(route.context).filter(([key]) => key !== "tableId" && key !== "locationLabel"));
    return researchFingerprint([route.rewardItemId, route.sourceId, route.sourceKind, context]);
}

/** Collapse an unclassified legacy projection only when one exact published slot survives. */
export function reconcileOfficialArcaneProjections(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, CatalogRecord>>, protectedItems: ReadonlySet<string>) {
    const index = buildIndex(rows, catalog);
    const canonical = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        const scopedSource = route.sourceKind === "mission" ? route.context.nodeId : route.sourceKind === "enemy" ? route.context.enemyId : null;
        if (protectedItems.has(route.rewardItemId) || scopedSource !== route.sourceId
            || !["known", "conditional"].includes(route.chance.kind)
            || !route.evidence.some(e => e.source === "official" && e.field === "drop chance")
            || !exactSlot(route, index)) continue;
        const key = projectionKey(route);
        canonical.set(key, [...canonical.get(key) ?? [], route]);
    }
    const crosswalk: ArcaneProjectionCrosswalk[] = [];
    const evidenceByTarget = new Map<string, AcquisitionRoute["evidence"]>();
    const kept = routes.filter(route => {
        const scopedSource = route.sourceKind === "mission" ? route.context.nodeId : route.sourceKind === "enemy" ? route.context.enemyId : null;
        if (protectedItems.has(route.rewardItemId) || !route.rewardItemId.startsWith(prefix)
            || !route.id.startsWith("local-route:") || scopedSource !== route.sourceId || route.chance.kind !== "unknown"
            || route.availability !== "unknown" || route.inputs.length || route.costs.length || route.prerequisites.length
            || route.evidence.some(e => e.source === "maintainer" || e.field?.includes("conflict"))) return true;
        const matches = canonical.get(projectionKey(route)) ?? [];
        if (matches.length !== 1) return true;
        const target = matches[0]!;
        crosswalk.push({ removedId: route.id, removedFingerprint: researchFingerprint(route), canonicalId: target.id });
        const evidence = evidenceByTarget.get(target.id) ?? [];
        evidence.push(...route.evidence, { source: "maintainer", dataset: projectionDataset, recordKey: route.id,
            field: projectionField, sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" });
        evidenceByTarget.set(target.id, evidence);
        return false;
    });
    return { routes: kept.map(route => {
        const extra = evidenceByTarget.get(route.id);
        if (!extra) return route;
        const evidence = [...new Map([...route.evidence, ...extra].map(e => [researchFingerprint(e), e])).values()];
        return { ...route, evidence };
    }), crosswalk: crosswalk.sort((a, b) => a.removedId.localeCompare(b.removedId, "en")) };
}

export function auditOfficialArcaneProjections(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, CatalogRecord>>, officialHash: string, crosswalk: readonly ArcaneProjectionCrosswalk[]) {
    const index = buildIndex(rows, catalog), byId = new Map(routes.map(r => [r.id, r]));
    const removed = new Set<string>();
    const markers = new Map<string, string>();
    for (const route of routes) for (const e of route.evidence) if (e.dataset === projectionDataset && e.field === projectionField) {
        if (!e.recordKey || markers.has(e.recordKey)) throw new Error("Duplicate Arcane projection marker.");
        markers.set(e.recordKey, route.id);
    }
    for (const entry of crosswalk) {
        const target = byId.get(entry.canonicalId);
        if (removed.has(entry.removedId) || byId.has(entry.removedId) || !/^[a-f0-9]{64}$/.test(entry.removedFingerprint)
            || markers.get(entry.removedId) !== entry.canonicalId || !target || !exactSlot(target, index)
            || !target.evidence.some(e => e.source === "official" && e.field === "drop chance"))
            throw new Error("Invalid Arcane projection crosswalk: " + entry.removedId);
        removed.add(entry.removedId);
    }
    if (!removed.size || removed.size !== markers.size || !/^[a-f0-9]{64}$/.test(officialHash))
        throw new Error("Arcane projection crosswalk coverage is invalid.");
}
