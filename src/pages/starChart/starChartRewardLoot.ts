import missionRewards from "../../../external/warframe-drop-data/raw/missionRewards.json";
import { getCanonicalCatalogId } from "../../domain/catalog/catalogIdentity";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { getRelicByKey } from "../../domain/catalog/relicCatalog";
import { getDropSourcesForStarChartNode } from "../../domain/catalog/starChart/nodeDropSourceMap";
import { currencySourceForStarChartNode } from "../../domain/items/currencyRewardData";
import { getRelicKeyForInventoryId } from "../../domain/items/relicInventory";
import type { StarChartPlanet } from "../../domain/models/starChart";
import type { NodeGroup } from "./starChartMapData";
import {
    GENERIC_RELIC_TIER_RE,
    isOwnableRewardId,
    resolveRelicCatalogIdForDropName,
} from "./starChartRewardStatus";
import { buildSourceToItemsIndex, itemNameKey, safeNormalizeSourceId, type ItemRow } from "./starChartUtils";

export const ROTATIONS = ["A", "B", "C"] as const;
export type Rotation = typeof ROTATIONS[number];

export type RawReward = { itemName: string; rarity?: string; chance?: number };
type RawTable = {
    gameMode: string;
    isEvent: boolean;
    rewards: RawReward[] | Partial<Record<Rotation, RawReward[]>>;
};
type Table = RawTable & { nodeSource: string; rewardSource: string; name: string; variant: "normal" | "caches" | "extra" };
export type Roll = { table: Table; rotation: Rotation | null; rewards: readonly RawReward[] };
export type RewardTab = {
    kind: "all" | "drops" | "mission" | "caches";
    label: string;
    sources: string[];
    rolls: Roll[];
    fallbackSources: string[];
    usesNormalFallback?: boolean;
    currencySources: string[];
    currencyRotations?: ReadonlyMap<string, ReadonlySet<string>>;
};
export type RewardSelection = { tabs: RewardTab[]; knownRolls: Roll[] };
export type LootRow = {
    key: string;
    name: string;
    catalogId: CatalogId | null;
    relicKey?: string;
    roll?: Roll;
    slots?: readonly RawReward[];
};

let tableIndex: Map<string, Table> | undefined;

function sourceToken(label: string) {
    return label.normalize("NFKD").toLowerCase().replace(/[^a-z0-9 ]+/g, "").trim().replace(/\s+/g, "-");
}

function canonicalItemName(name: string) {
    return itemNameKey(name.replace(/^\s*[\d,]+\s*[x×]?\s+/i, ""));
}

function relicKeyForRow(catalogId: string | null, name: string) {
    const exact = catalogId && getRelicKeyForInventoryId(catalogId);
    if (exact) return exact;
    const match = /^(lith|meso|neo|axi|requiem|vanguard)\s+([a-z0-9]+)(?:\s+relic)?(?:\s*\(?\s*(?:intact|exceptional|flawless|radiant)\)?)?$/i.exec(canonicalItemName(name));
    if (!match) return undefined;
    const key = `${match[1]} ${match[2]}`.toLowerCase();
    return getRelicByKey(key)?.key;
}

// The raw table distinguishes caches, normal, and (Extra) even when their
// legacy mission-reward source IDs alias one another. Keep each roll separate.
function getTableIndex() {
    if (tableIndex) return tableIndex;
    tableIndex = new Map();
    const snapshot = missionRewards.missionRewards as unknown as Record<string, Record<string, RawTable>>;
    for (const [region, tables] of Object.entries(snapshot)) {
        const regionToken = sourceToken(region);
        for (const [name, table] of Object.entries(tables)) {
            if (table.gameMode === "Conclave") continue;
            const variant = /\(Caches\)$/i.test(name) ? "caches" : /\(Extra\)$/i.test(name) ? "extra" : "normal";
            const path = `${regionToken}/${sourceToken(name)}`;
            const nodeSource = `data:node/${path}`;
            const rewardSource = `data:missionreward/${variant === "caches" ? path.replace(/-caches$/, "") : path}`;
            tableIndex.set(nodeSource, { ...table, nodeSource, rewardSource, name, variant });
        }
    }
    return tableIndex;
}

function tableRolls(table: Table, rotation?: Rotation): Roll[] {
    if (Array.isArray(table.rewards)) return rotation ? [] : [{ table, rotation: null, rewards: table.rewards }];
    const rewards = table.rewards;
    return (rotation ? [rotation] : ROTATIONS).flatMap((letter) => {
        const rows = rewards[letter];
        return rows ? [{ table, rotation: letter, rewards: rows }] : [];
    });
}

function sourcesForRolls(rolls: readonly Roll[]) {
    const sources = new Set<string>();
    for (const { table, rotation } of rolls) {
        sources.add(table.nodeSource);
        if (table.variant === "caches") sources.add(table.nodeSource.replace("data:node/", "data:caches/").replace(/-caches$/, ""));
        else {
            sources.add(table.rewardSource);
            if (rotation) sources.add(`${table.rewardSource}/rotation${rotation.toLowerCase()}`);
        }
    }
    return [...sources];
}

function nodeTable(nodeId: string, planet: StarChartPlanet | undefined, index: ReadonlyMap<string, Table>) {
    const sources = getDropSourcesForStarChartNode(nodeId);
    const exact = sources.find((source) => source.startsWith("data:node/"));
    const canonical = currencySourceForStarChartNode(nodeId);
    const shared = !exact && sources.find((source) => /^data:missionreward\/[^/]+\/[^/]+$/.test(source));
    return (exact && index.get(exact)) || (canonical && index.get(canonical))
        // Some Fornax routes share the standard mission table with the reverse route.
        || (shared && index.get(shared.replace("data:missionreward/", "data:node/")))
        // The published tables group some Railjack regions under the parent planet.
        || (planet?.id.endsWith("_proxima") && exact ? index.get(`data:node/${sourceToken(planet.name.replace(/ Proxima$/, ""))}/${exact.split("/").at(-1)}`) : undefined);
}

export function buildRewardSelection(
    group: NodeGroup | undefined,
    planet: StarChartPlanet | undefined,
    sources: readonly string[] | undefined,
    steelPath: boolean,
): RewardSelection {
    const index = getTableIndex();
    if (sources) {
        const sourceIds = [...new Set(sources.map(safeNormalizeSourceId).filter((source) => source !== null))];
        const byId = new Map<string, Roll>();
        const unrestricted = new Set<string>();
        const currencyRotations = new Map<string, Set<string>>();
        const fallbackSources: string[] = [];
        for (const source of sourceIds) {
            const match = /^(data:missionreward\/[^/]+\/[^/]+)\/rotation([abc])$/i.exec(source);
            const table = index.get((match?.[1] ?? source).replace("data:missionreward/", "data:node/"))
                ?? (source.startsWith("data:caches/") ? index.get(`${source.replace("data:caches/", "data:node/")}-caches`) : undefined);
            if (!table) {
                fallbackSources.push(source);
                continue;
            }
            const rotation = match?.[2].toUpperCase() as Rotation | undefined;
            if (rotation && !unrestricted.has(table.nodeSource)) {
                const rotations = currencyRotations.get(table.nodeSource) ?? new Set<string>();
                rotations.add(rotation);
                currencyRotations.set(table.nodeSource, rotations);
            } else if (!rotation) {
                unrestricted.add(table.nodeSource);
                currencyRotations.delete(table.nodeSource);
            }
            for (const roll of tableRolls(table, rotation)) byId.set(`${table.nodeSource}:${roll.rotation}`, roll);
        }
        const rolls = [...byId.values()];
        return {
            tabs: [{ kind: "all", label: "All", sources: sourceIds, rolls, fallbackSources, currencySources: [...new Set(rolls.map(({ table }) => table.nodeSource))], currencyRotations }],
            knownRolls: rolls,
        };
    }
    if (!group) return { tabs: [], knownRolls: [] };

    const normalIds = group.kinds.base ?? [];
    const rewardIds = [...normalIds, ...(group.kinds.mission_rewards ?? [])];
    const cacheIds = group.kinds.caches ?? [];
    const extraIds = group.kinds.extra ?? [];
    const normalTables = new Set(rewardIds.flatMap((id) => nodeTable(id, planet, index) ?? []));
    const caches = new Set(cacheIds.flatMap((id) => nodeTable(id, planet, index) ?? []));
    const extra = new Set(extraIds.flatMap((id) => nodeTable(id, planet, index) ?? []));
    for (const table of normalTables) {
        const cacheTable = index.get(`${table.nodeSource}-caches`);
        if (cacheTable) caches.add(cacheTable);
        const extraTable = index.get(`${table.nodeSource}-extra`);
        if (extraTable) extra.add(extraTable);
    }
    const normalRolls = [...normalTables].flatMap((table) => tableRolls(table));
    const extraRolls = [...extra].flatMap((table) => tableRolls(table));
    const cacheRolls = [...caches].flatMap((table) => tableRolls(table));
    const useExtra = steelPath && extraRolls.length > 0;
    const missions = useExtra ? extraRolls : normalRolls;
    const mappedSources = (ids: readonly string[]) => ids.flatMap(getDropSourcesForStarChartNode);
    const dropSources = mappedSources(normalIds).filter((source) => !source.startsWith("data:missionreward/"));
    const missionSources = mappedSources(useExtra ? extraIds : rewardIds).filter((source) => useExtra || source.startsWith("data:missionreward/"));
    // Cache tables used to share the normal table's canonical rotation keys.
    // Join catalog rows through their exact cache sources, not that lossy alias.
    const cacheSources = mappedSources(cacheIds).filter((source) => !source.startsWith("data:missionreward/"));
    const tab = (kind: RewardTab["kind"], label: string, sourceIds: string[], rolls: Roll[], ids: readonly string[]): RewardTab => ({
        kind, label, rolls,
        sources: [...new Set([...sourceIds, ...sourcesForRolls(rolls)])],
        fallbackSources: rolls.length ? [] : sourceIds,
        currencySources: [...new Set(rolls.length ? rolls.map(({ table }) => table.nodeSource)
            : ids.flatMap((id) => currencySourceForStarChartNode(id) ?? []))],
    });
    const mission = tab("mission", useExtra ? "Extra (Steel Path)" : "Mission Rewards", missionSources, missions, useExtra ? extraIds : rewardIds);
    mission.usesNormalFallback = steelPath && !useExtra && missions.length > 0;
    const cache = tab("caches", "Caches", cacheSources, cacheRolls, cacheIds);
    const drops = tab("drops", "Drops", dropSources, [], []);
    const all: RewardTab = {
        kind: "all", label: "All", rolls: [...missions, ...cacheRolls],
        sources: [...new Set([...drops.sources, ...mission.sources, ...cache.sources])],
        fallbackSources: [...new Set([...drops.fallbackSources, ...mission.fallbackSources, ...cache.fallbackSources])],
        usesNormalFallback: mission.usesNormalFallback,
        currencySources: [...new Set([...mission.currencySources, ...cache.currencySources])],
    };
    return {
        tabs: [all, drops, mission, cache].filter((entry) => entry.kind === "all" || entry.sources.length > 0 || entry.rolls.length > 0),
        knownRolls: [...normalRolls, ...extraRolls, ...cacheRolls],
    };
}

export function resolveCatalogId(name: string, candidates: readonly CatalogId[] | undefined): CatalogId | null {
    const matches = candidates?.length ? candidates : FULL_CATALOG.nameIndex[name] ?? [];
    let resolved: CatalogId | null = null;
    for (const match of matches) {
        const canonical = getCanonicalCatalogId(match) as CatalogId;
        if (!FULL_CATALOG.recordsById[canonical]) continue;
        if (resolved !== null && resolved !== canonical) return null;
        resolved = canonical;
    }
    return resolved;
}

export function collectLoot(tab: RewardTab, knownRolls: readonly Roll[]): LootRow[] {
    if (!tab.sources.length && !tab.rolls.length) return [];
    const byId = new Map<CatalogId, ItemRow>();
    const names = new Map<string, CatalogId[]>();
    const addName = (name: string, id: CatalogId) => {
        const key = itemNameKey(name);
        const ids = names.get(key);
        if (ids) {
            if (!ids.includes(id)) ids.push(id);
        } else names.set(key, [id]);
    };
    const fallbackSources = new Set(tab.fallbackSources);
    const fallbackIds = new Set<CatalogId>();
    const sourceToItems = buildSourceToItemsIndex();
    for (const source of tab.sources) {
        for (const row of sourceToItems[source] ?? []) {
            const id = getCanonicalCatalogId(row.catalogId) as CatalogId;
            if (fallbackSources.has(source)) fallbackIds.add(id);
            if (byId.has(id)) continue;
            const record = FULL_CATALOG.recordsById[id];
            byId.set(id, { catalogId: id, name: record?.displayName ?? row.name });
            addName(row.name, id);
            // Some blueprint projections use a short inventory label such as
            // "Chassis Blueprint". Match the table's full name on this source.
            const rawName = (record?.raw as { name?: unknown } | undefined)?.name;
            if (typeof rawName === "string" && rawName !== row.name) addName(rawName, id);
        }
    }
    const shownIds = new Set<CatalogId>();
    const shownNames = new Set<string>();
    const rows: LootRow[] = [];
    const visibleRolls = new Set(tab.rolls);
    // Broad catalog source IDs can point at both base and variant tables. Only
    // show a published reward in its own drop variant, not as an uncertain extra.
    for (const roll of knownRolls) {
        const slotsByName = new Map<string, RawReward[]>();
        for (const reward of roll.rewards) {
            // The Index's returns are wager tiers, not ordinary A/B/C loot.
            if (roll.table.nodeSource.endsWith("/the-index-endurance") && /^Return:/i.test(reward.itemName)) continue;
            const slots = slotsByName.get(reward.itemName);
            if (slots) slots.push(reward);
            else slotsByName.set(reward.itemName, [reward]);
        }
        for (const [name, slots] of slotsByName) {
            const base = canonicalItemName(name);
            const withoutBlueprint = base.replace(/\s+blueprint$/, "");
            const exact = resolveCatalogId(base, names.get(base));
            let catalogId = exact ?? (withoutBlueprint === base ? null : resolveCatalogId(withoutBlueprint, names.get(withoutBlueprint)));
            const relicKey = relicKeyForRow(catalogId, name);
            if (!catalogId && relicKey) {
                catalogId = resolveRelicCatalogIdForDropName(relicKey, name);
            }
            if (catalogId) shownIds.add(catalogId);
            shownNames.add(base);
            if (relicKey) shownNames.add(relicKey);
            if (visibleRolls.has(roll)) rows.push({ key: `${roll.table.nodeSource}/${roll.rotation ?? "completion"}/${name}`, name, catalogId, relicKey, roll, slots });
        }
    }
    const catalogRows = [...fallbackIds].map((id) => byId.get(id)!).sort((a, b) => a.name.localeCompare(b.name) || a.catalogId.localeCompare(b.catalogId));
    for (const row of catalogRows) {
        const name = itemNameKey(row.name);
        const catalogId = row.catalogId as CatalogId;
        if (shownIds.has(catalogId) || shownNames.has(name) || GENERIC_RELIC_TIER_RE.test(name)) continue;
        const relicKey = relicKeyForRow(catalogId, row.name);
        if (relicKey && shownNames.has(relicKey)) continue;
        if (relicKey) shownNames.add(relicKey);
        rows.push({ key: catalogId, name: row.name, catalogId, relicKey });
    }
    return rows;
}

export function getActivityOwnableRewardIds(
    sourceIds: readonly string[],
    steelPath: boolean,
): readonly CatalogId[] {
    if (!sourceIds.length) return [];
    const selection = buildRewardSelection(undefined, undefined, sourceIds, steelPath);
    const tab = selection.tabs[0];
    if (!tab) return [];
    const unique = new Set<CatalogId>();
    for (const row of collectLoot(tab, selection.knownRolls)) {
        if (!isOwnableRewardId(row.catalogId)) continue;
        unique.add(getCanonicalCatalogId(row.catalogId) as CatalogId);
    }
    return [...unique];
}
