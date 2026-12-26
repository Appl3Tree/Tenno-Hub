import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { modTableFingerprint, type OfficialRow } from "./officialDropTables";
import { isSharedCannonBatteryModSlot, matchesLinkedEnemyModTable, scopedCannonBatteryModTableId } from "./officialModTableCrosswalk";
import { RAILJACK_CACHE_MODS } from "./railjackPointOfInterestCaches";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";

type WikiTable = { revision: number; url: string; rows: Array<{ enemy: string; trigger: number; chance: number; quantity: number }> };
export type RailjackBattleWiki = { schemaVersion: number; tables: Record<string, WikiTable> };
const modIds = new Map(RAILJACK_CACHE_MODS.map(m => ["mods:/Lotus/Upgrades/Mods/Railjack/Abilities/" + m.path, m.label]));
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const close = (a: number, b: number) => Math.abs(a - b) <= 8 * Number.EPSILON;
const DE_MOD_SECTION = "Mod Drops by Source";
const POOL_FIELD = "Railjack Battle mod enemy table and independent mod-drop trigger";
const SUPPORT_FIELD = "Railjack Battle mod enemy source corroboration";
const PROVED_DE_SNAPSHOTS: Readonly<Record<string, true>> = {
    "310e86fd629fb7341f4ad46e17326dba2486fe3f6113da0b9d7d3b6b416c54a3": true,
    "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb": true,
};

interface BattlePool {
    start: number;
    slots: readonly string[];
    parentId: string;
    fingerprint: string;
    wiki?: true;
}

interface BattleSource {
    name: string;
    pools: readonly BattlePool[];
}

const ORM_BASILISK = "data:enemymod/orm-basilisk";
const CANNON_BATTERY = "data:enemymod/cannon-battery";
const SUPPORT_MODS: Readonly<Record<string, string | undefined>> = {
    "mods:/Lotus/Upgrades/Mods/Railjack/Tactical/BreachRepair": "Breach Quanta",
    "mods:/Lotus/Upgrades/Mods/Railjack/Tactical/FireExtinguish": "Fire Suppression",
    "mods:/Lotus/Upgrades/Mods/Railjack/Engineering/LavanEngineerMatrix": "Orgone Tuning Matrix",
    "mods:/Lotus/Upgrades/Mods/Railjack/Tactical/CrewShipAfterBurnersAbilityCard": "Flow Burn",
    "mods:/Lotus/Upgrades/Mods/Railjack/Gunnery/ZektiFreeSuperWeaponAmmo": "Artillery Cheap Shot",
};

const COMMON_SLOTS = ["Shatter Burst", "Breach Quanta", "Fire Suppression", "Orgone Tuning Matrix", "Flow Burn"];
const PARTICLE_SLOTS = [...COMMON_SLOTS, "Particle Ram", "Artillery Cheap Shot"];
const DEFENSIVE_SLOTS = [...COMMON_SLOTS, "Defensive Fire", "Artillery Cheap Shot"];
const PARTICLE_POOL = "0c4aa56e067f3841001eeb2396fc09242ae74d2c2b9c2a1746ec88b043a4ba18";
const DEFENSIVE_POOL = "da7419f15553f1074fd34ffd8dc6d1e63c5e9e5ef10c5d9de684d618bccdd323";
const CANNON_POOLS: BattleSource = { name: "Cannon Battery", pools: [
    { start: 36530, slots: DEFENSIVE_SLOTS, parentId: scopedCannonBatteryModTableId(DEFENSIVE_POOL), fingerprint: DEFENSIVE_POOL },
    { start: 36537, slots: PARTICLE_SLOTS, parentId: scopedCannonBatteryModTableId(PARTICLE_POOL), fingerprint: PARTICLE_POOL },
] };

// In both retained DE snapshots these offsets identify the whole printed blocks.
// Match the WFCD parent AND the distribution. Only the marked blocks replay the
// complete Mods entry of the named enemy in Module:DropTables/data (revid 2834966).
const BATTLE_SOURCES: Readonly<Record<string, BattleSource | undefined>> = {
    [ORM_BASILISK]: { name: "Orm Basilisk", pools: [
        { start: 39995, slots: PARTICLE_SLOTS, parentId: "2e00dbf5da87f8b283c07b1c4e895d59", fingerprint: PARTICLE_POOL },
        { start: 40002, slots: DEFENSIVE_SLOTS, parentId: "35338277b83c37b9e4cd892ba6bdb3da", fingerprint: DEFENSIVE_POOL, wiki: true },
    ] },
    "data:enemymod/corpus-ramsled": { name: "Corpus Ramsled", pools: [
        { start: 40211, slots: ["Shatter Burst", "Flow Burn", "Breach Quanta", "Fire Suppression"],
            parentId: "fdf517284be5c465bed4268ee6116a7f", fingerprint: "4537af65cbcb264a58a0b06f0561d5d279bc774ba716dc651c76f0d2276cfbbf", wiki: true },
        { start: 40215, slots: PARTICLE_SLOTS, parentId: "38bc0c5d34d2f6aaf7618da8e192ba46", fingerprint: PARTICLE_POOL },
    ] },
    "data:enemymod/elite-exo-flak": { name: "Elite Exo Flak", pools: [
        { start: 40451, slots: PARTICLE_SLOTS, parentId: "f8dc81bf693ec69b41c49562883fa155", fingerprint: PARTICLE_POOL },
        { start: 40458, slots: PARTICLE_SLOTS, parentId: "3d8f5fba1479f19ae32b13a541cde179", fingerprint: "4a420d5f894ee2899a1dd796f48edaa87fedd1baf36e5da02c3995ca656121ac", wiki: true },
    ] },
};

function officialPoolEvidence(sha256: string, name: string, pool: BattlePool, slot: number): SourceEvidence {
    return { source: "official", dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables",
        sourceRevision: `sha256:${sha256}`, recordKey: pool.parentId, field: POOL_FIELD, confidence: "verified",
        locator: `${DE_MOD_SECTION} :: ${name} :: row[${slot}]` };
}

function wikiPoolEvidence(name: string): SourceEvidence {
    return { source: "warframe-wiki", dataset: "Module:DropTables/data", sourceUrl: "https://wiki.warframe.com/w/Module:DropTables/data?oldid=2834966",
        sourceRevision: "revid:2834966", recordKey: "751bf67fb12eaa121705bd038b9a7d33e631e90991ca4c92e978890203fe73b1",
        locator: `Module:DropTables/data#Enemies[${name}].Mods`, field: SUPPORT_FIELD, confidence: "verified" };
}

type BattleOccurrence = { sourceId: string; canonicalId: string | null; rawReward: string; rowIndex: number;
    tableFingerprint?: string; sourceTableId?: string };

function scopedBattleSource(sourceId: string, label: string): BattleSource | undefined {
    return sourceId === CANNON_BATTERY && CANNON_POOLS.pools.every(pool => pool.slots.includes(label))
        ? CANNON_POOLS : BATTLE_SOURCES[sourceId];
}

function scopedBattleLabel(sourceId: string, itemId: string | null): string | undefined {
    return itemId ? modIds.get(itemId) ?? (sourceId === ORM_BASILISK || sourceId === CANNON_BATTERY ? SUPPORT_MODS[itemId] : undefined) : undefined;
}

function observedBattlePool(occ: BattleOccurrence, source: BattleSource) {
    return source.pools.find(pool => pool.parentId === occ.sourceTableId && pool.fingerprint === occ.tableFingerprint
        && pool.slots[occ.rowIndex - pool.start] === occ.rawReward);
}

export function reviewedRailjackBattleModAvailability(occ: BattleOccurrence): "current" | "unknown" | undefined {
    const label = scopedBattleLabel(occ.sourceId, occ.canonicalId);
    const source = label && scopedBattleSource(occ.sourceId, label);
    if (!source || !label) return undefined;
    return label === occ.rawReward && observedBattlePool(occ, source)?.wiki ? "current" : "unknown";
}

/** No rate-only fallback for an independently named, multi-pool enemy source. */
export function matchesReviewedRailjackBattleModPool(occ: BattleOccurrence, route: AcquisitionRoute): boolean | undefined {
    const label = scopedBattleLabel(occ.sourceId, occ.canonicalId);
    const source = label && scopedBattleSource(occ.sourceId, label);
    if (!source || !label) return undefined;
    if (label !== occ.rawReward) return false;
    const pool = observedBattlePool(occ, source);
    if (!pool || route.sourceKind !== "enemy" || route.sourceId !== occ.sourceId || route.context.enemyId !== occ.sourceId
        || !matchesLinkedEnemyModTable(route.context.tableId, source.name, pool.parentId)
        || !route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.sourceUrl === "https://www.warframe.com/droptables" && e.field === POOL_FIELD
            && e.sourceRevision?.startsWith("sha256:") && Object.hasOwn(PROVED_DE_SNAPSHOTS, e.sourceRevision.slice(7))
            && e.recordKey === pool.parentId && e.locator === `${DE_MOD_SECTION} :: ${source.name} :: row[${occ.rowIndex - pool.start}]`)) return false;
    if (!pool.wiki) return route.availability === "unknown";
    const pin = wikiPoolEvidence(source.name);
    return route.availability === "available" && route.prerequisites.some(gate => gate.kind === "other" && gate.id === PR.SYSTEM_PROXIMA_ACCESS)
        && route.evidence.some(e => e.source === pin.source && e.confidence === pin.confidence && e.sourceUrl === pin.sourceUrl
            && e.sourceRevision === pin.sourceRevision && e.recordKey === pin.recordKey && e.locator === pin.locator);
}

function readPinnedModPool(official: readonly OfficialRow[], sha256: string, sourceId: string, pool: BattlePool): OfficialRow[] {
    const rows = official.slice(pool.start, pool.start + pool.slots.length);
    if (!Object.hasOwn(PROVED_DE_SNAPSHOTS, sha256) || rows.length !== pool.slots.length
        || rows.some((r, i) => r.section !== DE_MOD_SECTION || r.sourceId !== sourceId || r.label !== pool.slots[i]
            || r.tableFingerprint !== pool.fingerprint
            || (sourceId !== CANNON_BATTERY && r.sourceTableId !== undefined && r.sourceTableId !== pool.parentId))
        || modTableFingerprint(rows) !== pool.fingerprint) throw new Error("Review Railjack enemy pool: " + sourceId);
    return rows;
}

function exactScopedModRoute(route: AcquisitionRoute, source: BattleSource, pool: BattlePool, row: OfficialRow,
    slot: number, sha256: string, split: boolean): AcquisitionRoute {
    return { ...route, id: split ? `mod-roll:${researchFingerprint([route.id, pool.parentId]).slice(0, 24)}` : route.id,
        context: { ...route.context, tableId: `enemyModTables/${source.name}/${pool.parentId}`,
            variant: pool.wiki ? undefined : `Published pool with ${pool.slots[5]}; enemy variant unconfirmed` },
        quantityMin: 1, quantityMax: 1, availability: pool.wiki ? "available" : "unknown",
        chance: { kind: "conditional", semantics: "table-slot", value: row.chance, condition: "Source mod drop roll",
            trigger: { kind: "known", semantics: "independent-roll", value: row.trigger! } },
        inputDisposition: "none", costsDisposition: "none",
        prerequisitesDisposition: pool.wiki ? "partially-known" : "unknown",
        prerequisites: pool.wiki ? [sourcePrerequisiteGate(PR.SYSTEM_PROXIMA_ACCESS)] : [],
        evidence: [...(split ? [route.rewardAlias.evidence] : route.evidence), officialPoolEvidence(sha256, source.name, pool, slot),
            ...(pool.wiki ? [wikiPoolEvidence(source.name)] : [])],
    };
}

/** Keep both complete distributions, without granting the uncorroborated variant current access. */
export function reconcileScopedOrmBasiliskSupportMods(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[], sha256: string): AcquisitionRoute[] {
    const source = BATTLE_SOURCES[ORM_BASILISK]!;
    const [unconfirmed, proved] = source.pools as readonly [BattlePool, BattlePool];
    const published = new Map(source.pools.map(pool => [pool, readPinnedModPool(official, sha256, ORM_BASILISK, pool)]));
    const items = Map.groupBy(routes.filter(route => route.sourceId === ORM_BASILISK
        && (route.rewardAlias.value === "Shatter Burst" || Object.hasOwn(SUPPORT_MODS, route.rewardItemId))), route => route.rewardItemId);
    const result: AcquisitionRoute[] = [];
    for (const route of routes) {
        const group = route.sourceId === ORM_BASILISK ? items.get(route.rewardItemId) : undefined;
        if (!group) { result.push(route); continue; }
        const label = scopedBattleLabel(route.sourceId, route.rewardItemId);
        const pool = source.pools.find(p => matchesLinkedEnemyModTable(route.context.tableId, source.name, p.parentId));
        const slot = label === undefined || !pool ? -1 : pool.slots.indexOf(label);
        const row = pool && published.get(pool)?.[slot];
        const chance = route.chance;
        if (group.length > 2 || !label || !pool || row?.label !== label || route.rewardAlias.value !== label
            || route.sourceKind !== "enemy" || route.context.enemyId !== ORM_BASILISK || route.inputs.length || route.costs.length
            || chance.kind !== "conditional" || chance.semantics !== "table-slot" || !close(chance.value, row.chance)
            || chance.trigger.kind !== "known" || chance.trigger.semantics !== "independent-roll" || chance.trigger.value !== row.trigger)
            throw new Error("Review Orm Basilisk support projection: " + route.id);
        if (group.filter(r => matchesLinkedEnemyModTable(r.context.tableId, source.name, pool.parentId)).length !== 1)
            throw new Error("Duplicate Orm Basilisk pool: " + route.id);
        // Battle routes may already have exact proof from the preceding stage.
        result.push(route.evidence.some(e => e.field === POOL_FIELD && e.recordKey === pool.parentId) ? route
            : exactScopedModRoute(route, source, pool, row, slot, sha256, false));
        const sibling = pool === unconfirmed ? proved : unconfirmed;
        if (!group.some(r => matchesLinkedEnemyModTable(r.context.tableId, source.name, sibling.parentId)))
            result.push(exactScopedModRoute(route, source, sibling, published.get(sibling)![slot]!, slot, sha256, true));
    }
    return result;
}

function cannonPoolForRoute(route: AcquisitionRoute): BattlePool | undefined {
    if (route.sourceId !== CANNON_BATTERY || route.sourceKind !== "enemy") return undefined;
    const label = scopedBattleLabel(route.sourceId, route.rewardItemId);
    return label && scopedBattleSource(route.sourceId, label) === CANNON_POOLS
        ? CANNON_POOLS.pools.find(pool => matchesLinkedEnemyModTable(route.context.tableId, CANNON_POOLS.name, pool.parentId))
        : undefined;
}

export function reconcileRailjackBattleEnemyDrops(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[],
    wiki: RailjackBattleWiki, sha256: string) {
    if (wiki.schemaVersion !== 1 || RAILJACK_CACHE_MODS.some(m => !wiki.tables[m.label]))
        throw new Error("Review Railjack Battle mod Wiki tables.");
    const previous: AcquisitionRoute[] = [];
    const battleLabels = new Set(modIds.values());
    const publishedByReward = new Map<string, OfficialRow[]>();
    for (const row of official) {
        if (row.section !== DE_MOD_SECTION || !battleLabels.has(row.label)) continue;
        const key = `${row.sourceId}|${row.label}`;
        const rows = publishedByReward.get(key);
        if (rows) rows.push(row);
        else publishedByReward.set(key, [row]);
    }
    const routeCounts = new Map<string, number>();
    const cannonPoolsByReward = new Map<string, Set<BattlePool>>();
    for (const route of routes) {
        const pool = cannonPoolForRoute(route);
        if (pool) {
            let present = cannonPoolsByReward.get(route.rewardItemId);
            if (!present) cannonPoolsByReward.set(route.rewardItemId, present = new Set());
            if (present.has(pool)) throw new Error("Duplicate Cannon Battery pool: " + route.id);
            present.add(pool);
        }
        if (!modIds.has(route.rewardItemId)) continue;
        const key = `${route.sourceId}|${route.rewardItemId}`;
        routeCounts.set(key, (routeCounts.get(key) ?? 0) + 1);
    }
    const checkedPools = new Map<BattlePool, OfficialRow[]>();
    const readPool = (sourceId: string, pool: BattlePool) => {
        let rows = checkedPools.get(pool);
        if (!rows) checkedPools.set(pool, rows = readPinnedModPool(official, sha256, sourceId, pool));
        return rows;
    };
    const siblings: AcquisitionRoute[] = [];
    let supported = 0;
    const result = routes.map(route => {
        const label = scopedBattleLabel(route.sourceId, route.rewardItemId);
        if (!label || route.sourceKind !== "enemy") return route;
        const cannonPool = cannonPoolForRoute(route);
        if (cannonPool) {
            const slot = cannonPool.slots.indexOf(label);
            const row = readPool(route.sourceId, cannonPool)[slot];
            const { chance } = route;
            if (!row || route.context.enemyId !== CANNON_BATTERY || route.rewardAlias.value !== label || route.costs.length || route.inputs.length
                || chance.kind !== "conditional" || chance.semantics !== "table-slot" || !close(chance.value, row.chance)
                || chance.trigger.kind !== "known" || chance.trigger.semantics !== "independent-roll" || chance.trigger.value !== row.trigger)
                throw new Error("Review Cannon Battery pool: " + route.id);
            // Equal odds here do not make the printed distributions identical.
            // Read the missing block independently before emitting its slot.
            const present = cannonPoolsByReward.get(route.rewardItemId)!;
            for (const pool of CANNON_POOLS.pools) {
                if (present.has(pool)) continue;
                const siblingSlot = pool.slots.indexOf(label);
                const siblingRow = readPool(route.sourceId, pool)[siblingSlot]!;
                siblings.push(exactScopedModRoute(route, CANNON_POOLS, pool, siblingRow, siblingSlot, sha256, true));
            }
            previous.push(route);
            return exactScopedModRoute(route, CANNON_POOLS, cannonPool, row, slot, sha256, false);
        }
        if (!modIds.has(route.rewardItemId)) return route;
        const table = wiki.tables[label]!;
        const source = BATTLE_SOURCES[route.sourceId];
        const pool = source?.pools.find(p => matchesLinkedEnemyModTable(route.context.tableId, source.name, p.parentId));
        const chance = route.chance;
        if (chance.kind !== "conditional" || chance.semantics !== "table-slot" || chance.trigger.kind !== "known"
            || chance.trigger.semantics !== "independent-roll" || route.costs.length || route.inputs.length
            || ![null, 1].includes(route.quantityMin) || ![null, 1].includes(route.quantityMax))
            throw new Error("Review Railjack enemy drop: " + route.id);
        const trigger = chance.trigger.value;
        const matchesChance = (r: OfficialRow) => close(r.chance, chance.value) && r.trigger !== undefined && close(r.trigger, trigger);
        let slot: number | undefined;
        let singlePool: boolean;
        if (source) {
            if (!pool) throw new Error("Review Railjack enemy pool: " + route.id);
            const rows = readPool(route.sourceId, pool);
            slot = pool.slots.indexOf(label);
            if (slot < 0 || !matchesChance(rows[slot]!)) throw new Error("Review Railjack enemy slot: " + route.id);
            singlePool = pool.wiki === true;
        } else {
            const published = publishedByReward.get(`${route.sourceId}|${label}`) ?? [];
            if (!published.some(matchesChance)) throw new Error("Review Railjack enemy drop: " + route.id);
            singlePool = published.every(matchesChance) && routeCounts.get(`${route.sourceId}|${route.rewardItemId}`) === 1
                && !isSharedCannonBatteryModSlot(route.sourceId, route.context.tableId?.split("/").at(-1), label);
        }
        const corroborated = singlePool && table.rows.filter(r => "data:enemymod/" + slug(r.enemy) === route.sourceId
            && close(r.chance, chance.value) && close(r.trigger, trigger) && r.quantity === 1).length === 1;
        if (corroborated) supported++;
        previous.push(route);
        const context = source && corroborated ? { ...route.context, variant: undefined } : route.context;
        return { ...route, context, quantityMin: 1, quantityMax: 1,
            ...(corroborated ? { availability: "available" as const, prerequisitesDisposition: "partially-known" as const,
                prerequisites: [sourcePrerequisiteGate(PR.SYSTEM_PROXIMA_ACCESS)] } : { availability: "unknown" as const }),
            inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
            evidence: [...route.evidence,
                source && pool && slot !== undefined ? officialPoolEvidence(sha256, source.name, pool, slot)
                    : { source: "official" as const, dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables",
                        recordKey: sha256, field: POOL_FIELD, confidence: "verified" as const },
                { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + label, sourceUrl: table.url,
                    field: corroborated ? SUPPORT_FIELD : "Enemy variant or source access remains unconfirmed",
                    confidence: corroborated ? "verified" as const : "unknown" as const },
                ...(source && corroborated ? [wikiPoolEvidence(source.name)] : [])] };
    });
    result.push(...siblings);
    return { routes: result, previous, supported };
}

export function buildRailjackBattleEnemyReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const r of routes.filter(r => modIds.has(r.rewardItemId) && r.sourceKind === "enemy"
        && r.evidence.some(e => e.field === POOL_FIELD))) {
        const key = r.rewardItemId + "|" + r.sourceId;
        const group = groups.get(key) ?? []; group.push(r); groups.set(key, group);
    }
    return [...groups].sort(([a],[b]) => a.localeCompare(b)).map(([key, group]) => {
        group.sort((a,b) => a.id.localeCompare(b.id));
        const blocked = group.some(r => r.availability !== "available");
        return { key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId, routeIds: group.map(r => r.id),
            fingerprint: researchFingerprint(group), scope: "railjack-battle-enemy-drop",
            status: blocked ? "blocked" : "in progress",
            nextAction: blocked ? "Resolve the exact enemy variant or current source access."
                : "Verify enemy spawn locations and remaining acquisition methods." };
    });
}
