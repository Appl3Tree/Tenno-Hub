import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import {
    hasVerifiedCorpusTicorPlateScope, RETAINED_RESOURCE_SNAPSHOTS, TICOR_DE_FIELD, TICOR_ITEM, TICOR_SOURCES,
    ticorDeLocator, ticorEncounterLocator, ticorPoolKey, ticorWikiLocator, WIKI_ENCOUNTER, WIKI_TABLE, type TicorSource,
} from "../../src/domain/items/railjackTicorPlateScope";
import type { IndependentOpportunityOccurrence } from "../buildIndependentSourcesToItemsInventory";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

const cannon = "data:resourcebyavatar/cannon-battery";
const bladeswarm = "data:resourcebyavatar/bladeswarm-cannon-battery";
const dreg = "data:resourcebyavatar/dreg";
const mutalist = "data:resourcebyavatar/mutalist-cannon-battery";
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Cannon Battery resource table", confidence: "verified" };
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Turret",
    sourceUrl: "https://wiki.warframe.com/w/Senta_Turret", field: "Cannon Battery resource drops", confidence: "verified" };
const RESOURCE_SECTION = "Resource Drops by Source";
export const CORPUS_RESOURCE_SLOTS = [["Cubic Diodes", .3794], ["Ticor Plate", .3794], ["Isos", .2211], ["Aucrux Capacitors", .0201]] as const;
export const GRINEER_RESOURCE_SLOTS = [["Carbides", .3794], ["Ticor Plate", .3794], ["Gallos Rods", .2211], ["Komms", .0201]] as const;
const CANNON_RESOURCE_SLOTS = [GRINEER_RESOURCE_SLOTS[0], ...CORPUS_RESOURCE_SLOTS.slice(1)];
const REGION_RESOURCE_SLOT = [["Region Resource", 1]] as const;

type ResourceSlots = readonly (readonly [string, number])[];
const closeResourceChance = (a: number, b: number) => Math.abs(a - b) <= 8 * Number.EPSILON;

export function matchesOrderedResourceSlots(rows: readonly OfficialRow[], slots: ResourceSlots, trigger: number): boolean {
    return rows.length === slots.length && slots.every(([label, chance], i) => {
        const row = rows[i]!;
        return row.section === RESOURCE_SECTION && row.label === label && row.trigger === trigger && closeResourceChance(row.chance, chance);
    });
}

/** Check each complete printed block, including the identical Ticor Plate slot in the two 75% rolls. */
export function normalizeCannonBatteryResourceRows(rows: OfficialRow[]): OfficialRow[] {
    const relevant = (id: string) => rows.filter(r => r.section === RESOURCE_SECTION && r.sourceId === id);
    const c = relevant(cannon);
    if (!c.length) return rows;
    const bl = relevant(bladeswarm), dr = relevant(dreg), mu = relevant(mutalist);
    if (!matchesOrderedResourceSlots(c.slice(0, 1), REGION_RESOURCE_SLOT, .07)
        || !matchesOrderedResourceSlots(c.slice(1, 5), CORPUS_RESOURCE_SLOTS, .75)
        || !matchesOrderedResourceSlots(c.slice(5, 9), GRINEER_RESOURCE_SLOTS, .75)
        || !matchesOrderedResourceSlots(c.slice(9, 10), REGION_RESOURCE_SLOT, .07)
        || !matchesOrderedResourceSlots(c.slice(10), CANNON_RESOURCE_SLOTS, .8)
        || !matchesOrderedResourceSlots(bl.slice(0, 4), CORPUS_RESOURCE_SLOTS, .75)
        || !matchesOrderedResourceSlots(bl.slice(4), CORPUS_RESOURCE_SLOTS, .75)
        || !matchesOrderedResourceSlots(dr.slice(0, 1), REGION_RESOURCE_SLOT, .07)
        || !matchesOrderedResourceSlots(dr.slice(1), GRINEER_RESOURCE_SLOTS, .75)
        || !matchesOrderedResourceSlots(mu, REGION_RESOURCE_SLOT, .07)) throw new Error("Cannon Battery resource table identities changed.");
    const suppress = new Set([...c.slice(0, 10), ...bl.slice(4)]);
    return rows.map(r => suppress.has(r) ? { ...r, suppressedDuplicate: true } : r);
}

const TICOR_CHILD_ID = "5daa709a187e834fc6832cff72209227";

export function isScopedTicorPlate(occ: IndependentOpportunityOccurrence): boolean {
    return occ.dataset === "official_drop_tables" && occ.section === "ResourceByAvatar"
        && occ.rawSection === RESOURCE_SECTION && occ.canonicalId === TICOR_ITEM && Object.hasOwn(TICOR_SOURCES, occ.sourceId);
}

/** An unlabeled cell is not a one-item stack. Keep the incompatible printed pool as a separate observation. */
export function prepareScopedTicorPlate(occ: IndependentOpportunityOccurrence, sha256: string): IndependentOpportunityOccurrence {
    if (!isScopedTicorPlate(occ) || !Object.hasOwn(RETAINED_RESOURCE_SNAPSHOTS, sha256)) return occ;
    const source = TICOR_SOURCES[occ.sourceId]!;
    const start = occ.rowIndex - 1;
    const pool = JSON.stringify([occ.section, occ.sourceId, null, false, null, null, null, `table:${start}`]);
    if ((start !== source.corpus && start !== source.other) || occ.poolKey !== pool || occ.rawReward !== "Ticor Plate"
        || occ.chance === null || !closeResourceChance(occ.chance, CORPUS_RESOURCE_SLOTS[1][1]) || occ.triggerChance !== .75) return occ;
    const matched = start === source.corpus;
    return { ...occ, sourceTableId: ticorPoolKey(source, start), unknownQuantity: true,
        availability: matched ? "current" : "unknown", ...(matched ? { prerequisiteIds: [PR.SYSTEM_PROXIMA_ACCESS], primarySources: [...(occ.primarySources ?? []), {
            url: WIKI_TABLE.sourceUrl, revision: 2834966, sha256: WIKI_TABLE.recordKey,
            retrievedAtUtc: "2026-12-22T23:42:57.543Z", locator: ticorWikiLocator(source),
        }] } : {}) };
}

const TICOR_OTHER_FIELD = "Ticor Plate slot in the distinct uncorroborated resource pool";

function ticorPoolEvidence(sha256: string, source: TicorSource, start: number): SourceEvidence {
    return { ...official, sourceRevision: `sha256:${sha256}`, recordKey: ticorPoolKey(source, start), locator: ticorDeLocator(source),
        field: start === source.corpus ? TICOR_DE_FIELD : TICOR_OTHER_FIELD };
}

export function matchesScopedTicorPlate(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean | undefined {
    if (!isScopedTicorPlate(occ)) return undefined;
    const source = TICOR_SOURCES[occ.sourceId]!;
    const start = occ.rowIndex - 1;
    if ((start !== source.corpus && start !== source.other) || occ.sourceTableId !== ticorPoolKey(source, start)
        || occ.poolKey !== JSON.stringify([occ.section, occ.sourceId, null, false, null, null, null, `table:${start}`])
        || !occ.unknownQuantity || occ.rawReward !== "Ticor Plate" || route.sourceId !== occ.sourceId) return false;
    if (start === source.corpus) return occ.availability === "current" && hasVerifiedCorpusTicorPlateScope(route);
    const pool = ticorPoolKey(source, start);
    return occ.availability === "unknown" && route.rewardItemId === TICOR_ITEM && route.sourceKind === "enemy"
        && route.context.enemyId === occ.sourceId && route.context.tableId === `resourceByAvatar/${source.name}/${pool}`
        && route.availability === "unknown" && route.prerequisites.length === 0
        && route.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.sourceUrl === official.sourceUrl
            && e.sourceRevision?.startsWith("sha256:") && Object.hasOwn(RETAINED_RESOURCE_SNAPSHOTS, e.sourceRevision.slice(7))
            && e.recordKey === pool && e.locator === ticorDeLocator(source) && e.field === TICOR_OTHER_FIELD);
}

const RESOURCE_CHILD_IDS: Readonly<Record<string, string>> = {
    "Cubic Diodes": "afef3c7ee604c33de34175c0261719ee", "Ticor Plate": TICOR_CHILD_ID,
    "Isos": "55d14fa5120b4dda1c8922716f1feb39", "Aucrux Capacitors": "da440a6f1f20ddfa4a4542882e7d26d7",
    "Carbides": "50f6e7d37ed710fc4fefa6f9fd3cda1a", "Gallos Rods": "66b4e183a6d2d09f87de8f0887fa8ddf", "Komms": "baeeb5b950348e65dfb904fc8ab0176e",
};
const RAW_EFFECTIVE_PERCENT = [28.45, 28.45, 16.58, 1.51];

/** Promote only the complete Wiki-corroborated Corpus resource distribution; a rival print is not an alias. */
export function reconcileScopedTicorPlate(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], sha256: string, raw: unknown): AcquisitionRoute[] {
    type RawParent = { source: string; _id: string; items: { item: string; _id: string; chance: number }[] };
    const parents = (raw as { resourceByAvatar?: RawParent[] } | null)?.resourceByAvatar;
    if (!Array.isArray(parents) || !Object.hasOwn(RETAINED_RESOURCE_SNAPSHOTS, sha256)) throw new Error("Review pinned Railjack resource snapshots.");
    const seen = new Set<string>();
    return routes.flatMap(route => {
        const source = TICOR_SOURCES[route.sourceId];
        if (!source || route.rewardItemId !== TICOR_ITEM) return [route];
        const block = rows.slice(source.corpus, source.corpus + CORPUS_RESOURCE_SLOTS.length);
        const sibling = rows.slice(source.other, source.other + GRINEER_RESOURCE_SLOTS.length);
        const named = parents.filter(p => p.source === source.name);
        const matchesRaw = (p: RawParent, slots: ResourceSlots) => p._id === source.parentId && Array.isArray(p.items)
            && p.items.length === slots.length && slots.every(([label], i) => {
                const item = p.items[i]!;
                return item.item === label && item._id === RESOURCE_CHILD_IDS[label] && item.chance === RAW_EFFECTIVE_PERCENT[i];
            });
        if (!matchesOrderedResourceSlots(block, CORPUS_RESOURCE_SLOTS, .75) || !matchesOrderedResourceSlots(sibling, GRINEER_RESOURCE_SLOTS, .75)
            || block.some(r => r.sourceId !== route.sourceId) || sibling.some(r => r.sourceId !== route.sourceId) || named.length !== 2
            || !named.some(p => matchesRaw(p, CORPUS_RESOURCE_SLOTS)) || !named.some(p => matchesRaw(p, GRINEER_RESOURCE_SLOTS)))
            throw new Error("Review Railjack resource identity: " + source.name);
        if (seen.has(route.sourceId) || route.sourceKind !== "enemy" || route.context.enemyId !== route.sourceId
            || route.context.tableId !== "json/Resources.json" || route.rewardAlias.value !== "Ticor Plate"
            || route.quantityMin !== null || route.quantityMax !== null || route.costs.length || route.inputs.length || route.prerequisites.length
            || route.chance.kind !== "conditional" || route.chance.semantics !== "table-slot" || !closeResourceChance(route.chance.value, block[1]!.chance)
            || route.chance.trigger.kind !== "known" || route.chance.trigger.semantics !== "independent-roll" || route.chance.trigger.value !== block[1]!.trigger)
            throw new Error("Review Railjack Ticor Plate projection: " + route.id);
        seen.add(route.sourceId);
        const corpusPool = ticorPoolKey(source, source.corpus);
        const otherPool = ticorPoolKey(source, source.other);
        return [{ ...route, availability: "available", context: { ...route.context, tableId: `resourceByAvatar/${source.name}/${corpusPool}` },
            prerequisitesDisposition: "partially-known", prerequisites: [sourcePrerequisiteGate(PR.SYSTEM_PROXIMA_ACCESS)],
            evidence: [...route.evidence, ticorPoolEvidence(sha256, source, source.corpus),
                { ...WIKI_TABLE, locator: ticorWikiLocator(source) }, { ...WIKI_ENCOUNTER, locator: ticorEncounterLocator(source) }] },
        { ...route, id: `route:ticor-pool/${researchFingerprint([route.id, otherPool]).slice(0, 24)}`, availability: "unknown",
            context: { ...route.context, tableId: `resourceByAvatar/${source.name}/${otherPool}`,
                variant: "Published pool with Carbides; enemy variant unconfirmed" },
            prerequisitesDisposition: "unknown", prerequisites: [], evidence: [route.rewardAlias.evidence, ticorPoolEvidence(sha256, source, source.other)] }];
    });
}

export type CannonResourceProjection = { removedId: string; targetId: string; itemId: string; fingerprint: string };
export function reconcileCannonBatteryResources(routes: AcquisitionRoute[], catalog: Readonly<Record<string, { displayName: string }>>) {
    const removed: CannonResourceProjection[] = [];
    const replacements = new Map<string, AcquisitionRoute>();
    const find = (source: string, label: string) => routes.filter(r => r.sourceId === source && r.rewardAlias.value === label);
    for (const [label, source] of [["Cubic Diodes", bladeswarm], ["Gallos Rods", dreg], ["Komms", dreg]] as const) {
        const wrong = find(cannon, label), targets = find(source, label);
        const a = wrong[0], b = targets[0];
        if (wrong.length !== 1 || targets.length !== 1 || !a || !b || a.rewardItemId !== b.rewardItemId)
            throw new Error("Cannon Battery resource projection changed: " + label);
        removed.push({ removedId: a.id, targetId: b.id, itemId: a.rewardItemId, fingerprint: researchFingerprint(a) });
    }
    const removedIds = new Set(removed.map(r => r.removedId));
    for (const [label, value] of [["Carbides", .3794], ["Ticor Plate", .3794], ["Aucrux Capacitors", .0201]] as const) {
        const matches = find(cannon, label), route = matches[0];
        if (matches.length !== 1 || !route) throw new Error("Cannon Battery resource route changed: " + label);
        replacements.set(route.id, AcquisitionRouteSchema.parse({ ...route,
            context: { ...route.context, locationLabel: "Cannon Battery" },
            chance: { kind: "conditional", value, semantics: "table-slot", condition: "Source drop roll",
                trigger: { kind: "known", value: .8, semantics: "independent-roll" } },
            evidence: [...route.evidence, official, wiki] }));
    }
    const isosId = "items:/Lotus/Types/Items/RailjackMiscItems/IsosRailjackItem";
    const existingIsos = find(cannon, "Isos");
    if (existingIsos.length > 1 || (existingIsos.length === 1 && existingIsos[0]!.rewardItemId !== isosId)) {
        throw new Error("Review existing Cannon Battery Isos route.");
    }
    const template = find(cannon, "Carbides")[0];
    if (!template || catalog[isosId]?.displayName !== "Isos") throw new Error("Cannon Battery Isos identity changed.");
    const id = "official-route:" + createHash("sha256").update(cannon + "/Isos/resource").digest("hex").slice(0, 24);
    const newRoute = AcquisitionRouteSchema.parse({ ...template, id, sourceId: cannon, rewardItemId: isosId,
        rewardAlias: { value: "Isos", scope: "exact-source", sourceDataset: official.dataset,
            rationale: "Published Cannon Battery resource table.", evidence: official },
        context: { enemyId: cannon, tableId: "official/Resource Drops by Source/" + cannon, locationLabel: "Cannon Battery" },
        chance: { kind: "conditional", value: .2211, semantics: "table-slot", condition: "Source drop roll",
            trigger: { kind: "known", value: .8, semantics: "independent-roll" } },
        evidence: [official, wiki] });
    for (const existing of existingIsos) removedIds.add(existing.id);
    return { routes: routes.filter(r => !removedIds.has(r.id)).map(r => replacements.get(r.id) ?? r).concat(newRoute), removed };
}

export function auditCannonBatteryResources(routes: readonly AcquisitionRoute[], rows: OfficialRow[], removed: CannonResourceProjection[]) {
    normalizeCannonBatteryResourceRows(rows);
    const expected = new Map([["Carbides", .3794], ["Ticor Plate", .3794], ["Isos", .2211], ["Aucrux Capacitors", .0201]]);
    const cannonRoutes = routes.filter(r => r.sourceId === cannon);
    const byId = new Map(routes.map(r => [r.id, r]));
    if (cannonRoutes.length !== expected.size || removed.length !== 3 || new Set(removed.map(r => r.removedId)).size !== 3)
        throw new Error("Invalid Cannon Battery resource count.");
    for (const [label, value] of expected) {
        const matches = cannonRoutes.filter(r => r.rewardAlias.value === label);
        const chance = matches[0]?.chance;
        if (matches.length !== 1 || chance?.kind !== "conditional" || Math.abs(chance.value - value) > 1e-8
            || chance.trigger.kind !== "known" || chance.trigger.value !== .8
            || !matches[0]!.evidence.some(e => e.source === "official"))
            throw new Error("Invalid Cannon Battery resource: " + label);
    }
    for (const projection of removed) {
        const target = byId.get(projection.targetId);
        if (byId.has(projection.removedId) || !/^[a-f0-9]{64}$/.test(projection.fingerprint)
            || target?.rewardItemId !== projection.itemId || ![dreg, bladeswarm].includes(target.sourceId))
            throw new Error("Invalid Cannon Battery resource projection.");
    }
}
