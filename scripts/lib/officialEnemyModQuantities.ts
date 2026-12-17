import { researchFingerprint } from "./researchFingerprint";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

type CatalogName = { id: string; source: string; displayName: string };
const field = "One mod per published enemy reward slot";
const missionField = "One mod per published mission reward slot";
// This route has an existing field review whose fingerprint must remain stable.
const reviewedRoute = "route:c17385fa52ace5fcec0c7c02";

function indexes(rows: readonly OfficialRow[], catalog: Readonly<Record<string, CatalogName>>) {
    const names = new Map<string, string[]>();
    for (const item of Object.values(catalog)) {
        if (item.source !== "mods") continue;
        const ids = names.get(item.displayName) ?? [];
        ids.push(item.id);
        names.set(item.displayName, ids);
    }
    const published = new Map<string, OfficialRow[]>();
    const missions = new Map<string, OfficialRow[]>();
    for (const row of rows) {
        if (row.section !== "Mod Drops by Source" && row.section !== "Missions") continue;
        const table = row.section === "Missions" ? missions : published;
        const key = row.sourceId + "|" + row.label;
        const matches = table.get(key) ?? [];
        matches.push(row);
        table.set(key, matches);
    }
    return { names, published, missions };
}

function exactSlot(route: AcquisitionRoute, index: ReturnType<typeof indexes>) {
    if (route.sourceKind !== "enemy" || !route.rewardItemId.startsWith("mods:")
        || !/^(local-route|official-route|route):/.test(route.id) || route.id === reviewedRoute
        || route.chance.kind !== "conditional" || route.chance.trigger.kind !== "known") return false;
    const ids = index.names.get(route.rewardAlias.value);
    if (ids?.length !== 1 || ids[0] !== route.rewardItemId) return false;
    const slots = index.published.get(route.sourceId + "|" + route.rewardAlias.value) ?? [];
    const chance = route.chance;
    return slots.filter(row => Math.abs(row.chance - chance.value) < 1e-8
        && row.trigger !== undefined && chance.trigger.kind === "known"
        && Math.abs(row.trigger - chance.trigger.value) < 1e-8).length === 1;
}

/** An official mod slot names one mod card. Only fill quantities for unique exact identities. */
export function fillOfficialEnemyModQuantities(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, CatalogName>>, officialHash: string): AcquisitionRoute[] {
    const index = indexes(rows, catalog);
    return routes.map(route => {
        if (route.quantityMin !== null || route.quantityMax !== null || !exactSlot(route, index)) return route;
        return { ...route, quantityMin: 1, quantityMax: 1, evidence: [...route.evidence, {
            source: "official" as const, dataset: "Digital Extremes published drop tables",
            recordKey: officialHash, sourceUrl: "https://www.warframe.com/droptables", field, confidence: "inferred" as const,
        }] };
    });
}

export function auditOfficialEnemyModQuantities(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, CatalogName>>, officialHash: string) {
    const index = indexes(rows, catalog);
    let count = 0;
    for (const route of routes) {
        const marker = route.evidence.filter(e => e.field === field);
        if (!marker.length) {
            if (route.quantityMin === null && route.quantityMax === null && exactSlot(route, index))
                throw new Error("Missing official enemy mod quantity: " + route.id);
            continue;
        }
        count++;
        if (marker.length !== 1 || marker[0]!.recordKey !== officialHash || !exactSlot(route, index)
            || route.quantityMin !== 1 || route.quantityMax !== 1)
            throw new Error("Invalid official enemy mod quantity: " + route.id);
    }
    if (!count) throw new Error("Official enemy mod quantity coverage is empty.");
}

function exactMissionSlot(route: AcquisitionRoute, index: ReturnType<typeof indexes>) {
    if (route.sourceKind !== "mission" || !route.rewardItemId.startsWith("mods:")
        || !/^(local-route|official-route|route):/.test(route.id)
        || route.chance.kind !== "known" || route.chance.semantics !== "table-slot") return false;
    const ids = index.names.get(route.rewardAlias.value);
    if (ids?.length !== 1 || ids[0] !== route.rewardItemId) return false;
    const slots = index.missions.get(route.sourceId + "|" + route.rewardAlias.value) ?? [];
    const chance = route.chance;
    return slots.filter(row => row.rotation === route.context.rotation && (!row.gameMode || row.gameMode === route.context.gameMode)
        && (row.isEvent === undefined || row.isEvent === route.context.isEvent) && !row.stage
        && Math.abs(row.chance - chance.value) < 1e-8).length === 1;
}

export function fillOfficialMissionModQuantities(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, CatalogName>>, officialHash: string): AcquisitionRoute[] {
    const index = indexes(rows, catalog);
    return routes.map(route => {
        if (route.quantityMin !== null || route.quantityMax !== null || !exactMissionSlot(route, index)) return route;
        return { ...route, quantityMin: 1, quantityMax: 1, evidence: [...route.evidence, {
            source: "official" as const, dataset: "Digital Extremes published drop tables",
            recordKey: officialHash, sourceUrl: "https://www.warframe.com/droptables", field: missionField, confidence: "inferred" as const,
        }] };
    });
}

export function auditOfficialMissionModQuantities(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, CatalogName>>, officialHash: string) {
    const index = indexes(rows, catalog);
    let count = 0;
    for (const route of routes) {
        const marker = route.evidence.filter(e => e.field === missionField);
        if (!marker.length) {
            if (route.quantityMin === null && route.quantityMax === null && exactMissionSlot(route, index))
                throw new Error("Missing official mission mod quantity: " + route.id);
            continue;
        }
        count++;
        if (marker.length !== 1 || marker[0]!.recordKey !== officialHash || !exactMissionSlot(route, index)
            || route.quantityMin !== 1 || route.quantityMax !== 1)
            throw new Error("Invalid official mission mod quantity: " + route.id);
    }
    if (!count) throw new Error("Official mission mod quantity coverage is empty.");
}

/** Shared evidence and per-item/source links for the scoped quantity reviews. */
export function buildOfficialModQuantityReviewLedger(routes: readonly AcquisitionRoute[], officialHash: string) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        if (!route.evidence.some(e => e.field === field || e.field === missionField)) continue;
        const key = route.rewardItemId + "|" + route.sourceId;
        const group = groups.get(key) ?? [];
        group.push(route);
        groups.set(key, group);
    }
    const reviews = [...groups].sort(([a], [b]) => a.localeCompare(b, "en")).map(([key, group]) => {
        const facts = [...group].sort((a, b) => a.id.localeCompare(b.id, "en"));
        return { key: key + "|official-mod-quantity", itemId: facts[0]!.rewardItemId, sourceId: facts[0]!.sourceId,
            scope: "published-mod-quantity", status: "in progress", routeIds: facts.map(r => r.id),
            quantity: 1, fingerprint: researchFingerprint(facts),
            disposition: "Exact unique mod identity and matching published slot establish one card per reward",
            nextAction: "Verify remaining acquisition fields and other methods." };
    });
    return { schemaVersion: 1, officialSha256: officialHash,
        evidence: [{ url: "https://www.warframe.com/droptables", scope: "Exact source, slot, chance and rotation or trigger" },
            { url: "https://wiki.warframe.com/w/Mod", scope: "A mod drop yields the selected mod card" }],
        reviews };
}
