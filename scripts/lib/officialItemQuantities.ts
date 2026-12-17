import { researchFingerprint } from "./researchFingerprint";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

type CatalogItem = { id: string; displayName: string; categories: string[] };
const field = "One item per named published blueprint or component slot";

function buildIndex(rows: readonly OfficialRow[], catalog: Readonly<Record<string, CatalogItem>>) {
    const names = new Map<string, string[]>();
    for (const item of Object.values(catalog)) {
        if (!item.id.startsWith("items:")) continue;
        const group = names.get(item.displayName) ?? [];
        group.push(item.id);
        names.set(item.displayName, group);
    }
    const slots = new Map<string, OfficialRow[]>();
    for (const row of rows) {
        if (row.section !== "Blueprint/Item Drops by Source" && row.section !== "Missions") continue;
        const key = row.sourceId + "|" + row.label;
        const group = slots.get(key) ?? [];
        group.push(row);
        slots.set(key, group);
    }
    return { names, slots };
}

function exactSlot(route: AcquisitionRoute, index: ReturnType<typeof buildIndex>, catalog: Readonly<Record<string, CatalogItem>>) {
    if (!route.rewardItemId.startsWith("items:") || !/^(local-route|official-route|route):/.test(route.id)) return false;
    const item = catalog[route.rewardItemId];
    const label = route.rewardAlias.value;
    if (!item || item.displayName !== label || /^\d[\d,]*\s*(?:x\s*|\s)/i.test(label)
        || !( / blueprint$/i.test(label) || item.categories.some(c => /^(components?|blueprints?)$/i.test(c)))) return false;
    const ids = index.names.get(label);
    if (ids?.length !== 1 || ids[0] !== route.rewardItemId) return false;
    const slots = index.slots.get(route.sourceId + "|" + label) ?? [];
    const chance = route.chance;
    if (route.sourceKind === "enemy" && chance.kind === "conditional" && chance.trigger.kind === "known") {
        const trigger = chance.trigger.value;
        return slots.filter(row => row.section === "Blueprint/Item Drops by Source" && row.cacheQuantity === undefined && row.trigger !== undefined
            && Math.abs(row.chance - chance.value) < 1e-8 && Math.abs(row.trigger - trigger) < 1e-8).length === 1;
    }
    if (route.sourceKind !== "mission" || chance.kind !== "known" || chance.semantics !== "table-slot"
        || route.context.bountyStage || route.context.bountyTier || route.context.difficulty || route.context.stageLabel) return false;
    const context = route.context;
    return slots.filter(row => row.section === "Missions" && row.rotation === context.rotation
        && (!row.gameMode || row.gameMode === context.gameMode) && (row.isEvent ?? false) === (context.isEvent ?? false)
        && !row.stage && row.cacheQuantity === undefined && Math.abs(row.chance - chance.value) < 1e-8).length === 1;
}

/** A single named blueprint or component is one item; explicit quantity labels
 * and ambiguous names are excluded. Previously reviewed items retain their fingerprints. */
export function fillOfficialItemQuantities(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, CatalogItem>>, officialHash: string, protectedItems: ReadonlySet<string>): AcquisitionRoute[] {
    const index = buildIndex(rows, catalog);
    return routes.map(route => {
        if (protectedItems.has(route.rewardItemId) || route.quantityMin !== null || route.quantityMax !== null
            || !exactSlot(route, index, catalog)) return route;
        return { ...route, quantityMin: 1, quantityMax: 1, evidence: [...route.evidence, {
            source: "official" as const, dataset: "Digital Extremes published drop tables", recordKey: officialHash,
            sourceUrl: "https://www.warframe.com/droptables", field, confidence: "inferred" as const,
        }] };
    });
}

export function auditOfficialItemQuantities(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, CatalogItem>>, officialHash: string, protectedItems: ReadonlySet<string>) {
    const index = buildIndex(rows, catalog);
    let count = 0;
    for (const route of routes) {
        const marker = route.evidence.filter(e => e.field === field);
        if (!marker.length) {
            if (!protectedItems.has(route.rewardItemId) && route.quantityMin === null && route.quantityMax === null
                && exactSlot(route, index, catalog)) throw new Error("Missing official item quantity: " + route.id);
            continue;
        }
        count++;
        if (protectedItems.has(route.rewardItemId) || marker.length !== 1 || marker[0]?.recordKey !== officialHash
            || !exactSlot(route, index, catalog) || route.quantityMin !== 1 || route.quantityMax !== 1)
            throw new Error("Invalid official item quantity: " + route.id);
    }
    if (!count) throw new Error("Official item quantity coverage is empty.");
}

export function buildOfficialItemQuantityReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        if (!route.evidence.some(e => e.field === field)) continue;
        const key = route.rewardItemId + "|" + route.sourceId;
        const group = groups.get(key) ?? [];
        group.push(route);
        groups.set(key, group);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b, "en")).map(([key, group]) => {
        const facts = [...group].sort((a, b) => a.id.localeCompare(b.id, "en"));
        return { key: key + "|official-item-quantity", itemId: facts[0]!.rewardItemId, sourceId: facts[0]!.sourceId,
            scope: "published-item-quantity", status: "in progress", routeIds: facts.map(r => r.id),
            fingerprint: researchFingerprint(facts), quantity: 1,
            nextAction: "Verify remaining acquisition fields and alternative methods." };
    });
}

export function protectedQuantityItems(reviews: Array<{ itemId: string }>, coverage: Array<{ itemId: string }>) {
    return new Set([...reviews, ...coverage].map(row => row.itemId));
}
