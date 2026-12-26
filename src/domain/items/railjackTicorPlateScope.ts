import { PR } from "../ids/prereqIds";
import type { AcquisitionRoute } from "./normalizedFarmingData";

export const TICOR_ITEM = "items:/Lotus/Types/Items/RailjackMiscItems/ScrapRailjackItem";
export const RETAINED_RESOURCE_SNAPSHOTS: Readonly<Record<string, true>> = {
    "310e86fd629fb7341f4ad46e17326dba2486fe3f6113da0b9d7d3b6b416c54a3": true,
    "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb": true,
};

export type TicorSource = { name: string; parentId: string; corpus: number; other: number };
// DE repeats the same source name and WFCD parent ID for two distinct pools.
export const TICOR_SOURCES: Readonly<Partial<Record<string, TicorSource>>> = {
    "data:resourcebyavatar/taro-crewship": { name: "Taro Crewship", parentId: "9277d651cebed0db0e63b9e46b9c4faf", corpus: 43530, other: 43534 },
    "data:resourcebyavatar/orm-basilisk": { name: "Orm Basilisk", parentId: "604b21f305475a45f12b218054319626", corpus: 43566, other: 43562 },
    "data:resourcebyavatar/elite-orm-harpi": { name: "Elite Orm Harpi", parentId: "541b6024b3165152d4211a6a24b7276b", corpus: 43578, other: 43574 },
    "data:resourcebyavatar/orm-harpi": { name: "Orm Harpi", parentId: "0903317c5d423758853e15a9881adc1c", corpus: 43586, other: 43582 },
    "data:resourcebyavatar/elite-orm-weaver": { name: "Elite Orm Weaver", parentId: "9ab905d515e3a59be6ca31fd9724f5db", corpus: 43594, other: 43590 },
    "data:resourcebyavatar/orm-weaver": { name: "Orm Weaver", parentId: "07773e6adc2a5fa59cc30b3ae9dc4f54", corpus: 43602, other: 43598 },
};

export const ticorPoolKey = (source: TicorSource, start: number) => `${source.parentId}/table:${start}`;
export const ticorDeLocator = (source: TicorSource) => `Resource Drops by Source :: ${source.name} :: row[1]`;
export const ticorWikiLocator = (source: TicorSource) => `Module:DropTables/data#Enemies[${source.name}].Resources`;
export const WIKI_TABLE = { source: "warframe-wiki", dataset: "Module:DropTables/data", sourceRevision: "revid:2834966",
    sourceUrl: "https://wiki.warframe.com/w/Module:DropTables/data?oldid=2834966",
    recordKey: "751bf67fb12eaa121705bd038b9a7d33e631e90991ca4c92e978890203fe73b1", confidence: "verified" } as const;
export const WIKI_ENCOUNTER = { source: "warframe-wiki", dataset: "Module:Enemies/data/corpus", sourceRevision: "revid:2794561",
    sourceUrl: "https://wiki.warframe.com/w/Module:Enemies/data/corpus?oldid=2794561",
    recordKey: "f71a163c483d6857912f904b9b987c642da3e16ba6c80afe1d4ff231ad4bccaf", confidence: "verified" } as const;
export const ticorEncounterLocator = (source: TicorSource) => `Module:Enemies/data/corpus#${source.name}.General.Missions`;
export const TICOR_DE_FIELD = "Ticor Plate slot in the complete Corpus resource pool";

export function hasVerifiedCorpusTicorPlateScope(route: AcquisitionRoute): boolean {
    if (route.rewardItemId !== TICOR_ITEM || route.sourceKind !== "enemy" || route.availability !== "available"
        || route.context.enemyId !== route.sourceId || route.context.isEvent || route.context.availabilityWindow
        || route.quantityMin !== null || route.quantityMax !== null) return false;
    const source = TICOR_SOURCES[route.sourceId];
    if (!source) return false;
    const pool = ticorPoolKey(source, source.corpus);
    const chance = route.chance;
    return route.context.tableId === `resourceByAvatar/${source.name}/${pool}`
        && chance.kind === "conditional" && chance.semantics === "table-slot" && Math.abs(chance.value - .3794) <= 8 * Number.EPSILON
        && chance.trigger.kind === "known" && chance.trigger.semantics === "independent-roll" && chance.trigger.value === .75
        && route.prerequisites.some(gate => gate.kind === "other" && gate.id === PR.SYSTEM_PROXIMA_ACCESS)
        && route.evidence.some(e => e.source === "official" && e.dataset === "Digital Extremes published drop tables"
            && e.confidence === "verified" && e.sourceUrl === "https://www.warframe.com/droptables"
            && e.sourceRevision?.startsWith("sha256:") && Object.hasOwn(RETAINED_RESOURCE_SNAPSHOTS, e.sourceRevision.slice(7))
            && e.recordKey === pool && e.locator === ticorDeLocator(source) && e.field === TICOR_DE_FIELD)
        && route.evidence.some(e => e.source === WIKI_TABLE.source && e.confidence === WIKI_TABLE.confidence && e.sourceUrl === WIKI_TABLE.sourceUrl
            && e.recordKey === WIKI_TABLE.recordKey && e.sourceRevision === WIKI_TABLE.sourceRevision && e.locator === ticorWikiLocator(source))
        && route.evidence.some(e => e.source === WIKI_ENCOUNTER.source && e.confidence === WIKI_ENCOUNTER.confidence && e.sourceUrl === WIKI_ENCOUNTER.sourceUrl
            && e.recordKey === WIKI_ENCOUNTER.recordKey && e.sourceRevision === WIKI_ENCOUNTER.sourceRevision && e.locator === ticorEncounterLocator(source));
}
