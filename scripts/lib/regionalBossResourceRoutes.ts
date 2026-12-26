import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import pools from "../data/region-resource-pools.v1.json";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import {
    JUDGEMENT_POINTS_ITEM_ID,
    JUDGEMENT_POINTS_LOTUS_PATH,
    MERROW_ENTRY_BALANCE,
    MERROW_NET_CONSUMED_POINTS,
    MERROW_STAGE_LABEL,
    loadVerifiedRathuumCorpusEvidence,
} from "./judgementPointsAcquisition";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";
import { bossResourceTableId, DIRECT_BOSS_CELL_SLOT, indexOfficialResourceRows, isUnstagedResourceRow,
    REGIONAL_BOSS_CELL_SLOT, REGIONAL_BOSS_RESOURCE_ROUTE_PREFIX } from "./regionalResourceDropTables";

// These bosses have documented fixed assassination locations. Other enemy
// locations and special variants need their own evidence before joining a pool.
type BossLocation = { node: string; planet: string; page: string; name: string; steelPath?: boolean; judgementPoints?: boolean };
const bosses: Record<string, BossLocation[]> = {
    "data:resourcebyavatar/the-sergeant": [{ node: "data:node/phobos/iliad", planet: "planet:phobos", page: "The_Sergeant", name: "The Sergeant" }],
    "data:resourcebyavatar/alad-v": [{ node: "data:node/jupiter/themisto", planet: "planet:jupiter", page: "Alad_V", name: "Alad V" }],
    "data:resourcebyavatar/tyl-regor": [{ node: "data:node/uranus/titania", planet: "planet:uranus", page: "Tyl_Regor", name: "Tyl Regor" }],
    "data:resourcebyavatar/general-sargas-ruk": [{ node: "data:node/saturn/tethys", planet: "planet:saturn", page: "General_Sargas_Ruk", name: "General Sargas Ruk" }],
    "data:resourcebyavatar/kela-de-thaym": [
        { node: "data:node/sedna/merrow", planet: "planet:sedna", page: "Kela_De_Thaym", name: "Kela De Thaym", judgementPoints: true },
    ],
    "data:resourcebyavatar/lephantis": [{ node: "data:node/deimos/magnacidium", planet: "planet:deimos", page: "Lephantis", name: "Lephantis" }],
    "data:resourcebyavatar/lt-lech-kril": [
        { node: "data:node/mars/war", planet: "planet:mars", page: "Lieutenant_Lech_Kril", name: "Lieutenant Lech Kril" },
        { node: "data:node/ceres/exta", planet: "planet:ceres", page: "Lieutenant_Lech_Kril", name: "Lieutenant Lech Kril" },
    ],
    "data:resourcebyavatar/captain-vor": [
        { node: "data:node/mercury/tolstoj", planet: "planet:mercury", page: "Captain_Vor", name: "Captain Vor" },
        { node: "data:node/ceres/exta", planet: "planet:ceres", page: "Captain_Vor", name: "Captain Vor" },
    ],
    "data:resourcebyavatar/janus-captain-vor": [
        { node: "data:node/mercury/tolstoj", planet: "planet:mercury", page: "Janus_Captain_Vor", name: "Janus Captain Vor", steelPath: true },
    ],
};
const names: Record<string, string> = { Alloy: "Alloy Plate", Nano: "Nano Spores", Detonite: "Detonite Ampule",
    Cell: "Orokin Cell", Sensors: "Neural Sensors", Polymer: "Polymer Bundle" };
const CELL = `items:/Lotus/Types/${pools.ids.Cell}`;
const BOSS_TABLE = "Resource Drops by Source";
const BOSS_CELL_SOURCE_SHA256 = "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb";

export function isRegionalBossCellSlot(route: AcquisitionRoute): boolean {
    return route.rewardItemId === CELL && route.id.startsWith(REGIONAL_BOSS_RESOURCE_ROUTE_PREFIX) && route.id.endsWith("/regional")
        && route.context.tableId === bossResourceTableId(route.sourceId) && route.context.variant === REGIONAL_BOSS_CELL_SLOT;
}

export function buildRegionalBossResourceRoutes(rows: OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    const routes: AcquisitionRoute[] = [];
    const coveredRowIndexes = new Set<number>();
    const seen = new Set<string>();
    const resourcesBySource = indexOfficialResourceRows(rows);
    const directCells = new Map<string, OfficialRow>();
    for (const [index, row] of rows.entries()) {
        if (!bosses[row.sourceId] || row.section !== "Resource Drops by Source" || row.label !== "Orokin Cell") continue;
        if (row.trigger !== 1 || Math.abs(row.chance - 0.0258) > 1e-10)
            throw new Error("Review changed direct boss resource table: " + row.sourceId);
        directCells.set(row.sourceId, row);
        coveredRowIndexes.add(index);
    }
    for (const [index, row] of rows.entries()) {
        const locations = bosses[row.sourceId];
        if (!locations || row.section !== "Resource Drops by Source" || row.label !== "Region Resource") continue;
        if (row.trigger !== 1 || Math.abs(row.chance - 0.9742) > 1e-10)
            throw new Error("Review changed boss resource table: " + row.sourceId);
        coveredRowIndexes.add(index);
        if (seen.has(row.sourceId)) continue;
        seen.add(row.sourceId);
        const direct = directCells.get(row.sourceId);
        if (!direct) throw new Error("Missing direct boss resource table: " + row.sourceId);
        for (const boss of locations) {
            const pool = (pools.pools as Record<string, Array<string | [string, number, number, number]>>)[boss.planet];
            const gates = regionalResourceMissionGates(boss.node);
            if (!pool || !gates) throw new Error("Missing boss region or access: " + row.sourceId);
            const rathuumCorpus = boss.judgementPoints ? loadVerifiedRathuumCorpusEvidence() : null;
            const officialBase: SourceEvidence = {
                source: "official",
                dataset: "Digital Extremes published drop tables",
                field: "Boss resource table and outer drop chance",
                sourceUrl: "https://www.warframe.com/droptables",
                ...(rathuumCorpus
                    ? {
                          recordKey: rathuumCorpus.deDropTableSha256,
                          sourceRevision: rathuumCorpus.deDropTableRevision,
                          retrievedAt: rathuumCorpus.deDropTableRetrievedAt,
                          authorityLabel: "DE drop table",
                      }
                    : {}),
                confidence: "verified",
            };
            const location: SourceEvidence = {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: " + boss.name,
                field: "Assassination location and resource table",
                sourceUrl: rathuumCorpus ? rathuumCorpus.warframeWikiKela.url : "https://wiki.warframe.com/w/" + boss.page,
                ...(rathuumCorpus
                    ? {
                          sourceRevision: `${rathuumCorpus.warframeWikiKela.revision} (Rathuum ${rathuumCorpus.warframeWikiRathuum.revision})`,
                          retrievedAt: rathuumCorpus.warframeWikiKela.retrievedAt,
                          locator: "Kela De Thaym#Judgement_Points & Rathuum#Locations",
                          authorityLabel: "Warframe Wiki",
                      }
                    : {}),
                confidence: "verified",
            };
            const regional: SourceEvidence = {
                source: "warframe-wiki",
                dataset: "Warframe Wiki: Region Resource",
                field: "Calculated regional selection and quantity",
                sourceUrl: pools.sourceUrl,
                confidence: "inferred",
            };
            const merrowExtraEvidence: SourceEvidence[] = rathuumCorpus
                ? [
                      {
                          source: "fandom-wiki",
                          dataset: "Warframe Fandom Wiki: Kela De Thaym / Rathuum",
                          recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
                          field: "Merrow Assassination requires 25 Judgement Points held to enter and consumes 12 net points on completion (13 refunded)",
                          sourceUrl: rathuumCorpus.fandomWikiKela.url,
                          sourceRevision: `${rathuumCorpus.fandomWikiKela.revision} (Rathuum ${rathuumCorpus.fandomWikiRathuum.revision})`,
                          retrievedAt: rathuumCorpus.fandomWikiKela.retrievedAt,
                          locator: "Kela De Thaym#Judgement_Points & Rathuum#Locations",
                          authorityLabel: "Fandom archive",
                          confidence: "verified",
                      },
                      {
                          source: "official",
                          dataset: "Warframe: Octavia's Anthem: Update 20",
                          recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
                          field: "Merrow Kela De Thaym Assassination reduced to 25 Judgement Points required to enter",
                          sourceUrl: rathuumCorpus.update20Url,
                          sourceRevision: rathuumCorpus.update20Revision,
                          retrievedAt: rathuumCorpus.update20RetrievedAt,
                          locator: "Warframe: Octavia's Anthem: Update 20 (pc/20-0-0) :: Merrow 25 Judgement Point entry requirement",
                          authorityLabel: "Update notes",
                          confidence: "verified",
                      },
                      {
                          source: "public-export",
                          dataset: "Warframe Public Export: ExportRegions.json",
                          recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
                          field: "SolNode193 (Merrow, Sedna) miscItemFee: 25 KelaArenaToken",
                          sourceRevision: rathuumCorpus.publicExportRevision,
                          retrievedAt: rathuumCorpus.publicExportRetrievedAt,
                          locator: "ExportRegions.json#SolNode193.miscItemFee",
                          authorityLabel: "DE Public Export",
                          confidence: "verified",
                      },
                  ]
                : [];
            const resources = pool.slice(1);
            if (!resources.some(entry => Array.isArray(entry) && entry[0] === "Cell"))
                resources.push(["Cell", 1, 1, 0]);
            for (const resource of resources) {
                if (!Array.isArray(resource)) throw new Error("Invalid regional pool: " + boss.planet);
                const [key, min, max, percent] = resource;
                const path = (pools.ids as Record<string, string>)[key];
                if (!path) throw new Error("Missing regional resource identity: " + key);
                const rewardItemId = "items:/Lotus/Types/" + path;
                if (!catalog[rewardItemId]) throw new Error("Missing catalog resource: " + rewardItemId);
                const isCell = key === "Cell";
                const splitCell = isCell && percent > 0;
                if (splitCell) {
                    const table = resourcesBySource.get(row.sourceId)!;
                    if (table.length !== 2 || rows[index + 1] !== direct || !table.every(isUnstagedResourceRow))
                        throw new Error("Review the complete boss resource table: " + row.sourceId);
                }
                const header = boss.name === "Lieutenant Lech Kril" ? "Lt Lech Kril" : boss.name;
                const tableId = splitCell ? bossResourceTableId(row.sourceId) : undefined;
                const official: SourceEvidence = splitCell
                    ? { ...officialBase, recordKey: BOSS_CELL_SOURCE_SHA256, locator: `${BOSS_TABLE} :: ${header} :: row[1]` }
                    : rathuumCorpus
                    ? {
                          ...officialBase,
                          locator:
                              key === "Cell"
                                  ? "Resource Drops by Source :: Kela De Thaym :: row[0..1]"
                                  : "Resource Drops by Source :: Kela De Thaym :: row[0]",
                      }
                    : officialBase;
                const hash = createHash("sha256").update(row.sourceId + "|" + boss.node + "|" + rewardItemId).digest("hex").slice(0, 24);
                const route = AcquisitionRouteSchema.parse({
                    id: REGIONAL_BOSS_RESOURCE_ROUTE_PREFIX + hash, rewardItemId, sourceId: row.sourceId, sourceKind: "enemy",
                    rewardAlias: { value: names[key] ?? key, scope: "exact-source", sourceDataset: isCell ? official.dataset : regional.dataset,
                        rationale: splitCell ? "The published boss resource table has a direct Orokin Cell slot."
                            : isCell ? "The direct and regional cell slots share the boss resource roll."
                                : "The boss rolls the resource pool of its documented assassination region.", evidence: isCell ? official : regional },
                    context: { enemyId: row.sourceId, nodeId: boss.node, locationLabel: String(pool[0]),
                        stageLabel: boss.judgementPoints ? MERROW_STAGE_LABEL : boss.steelPath ? "Activate the Orokin console" : "Regional resource drop",
                        ...(boss.steelPath ? { difficulty: "Steel Path" } : {}),
                        ...(splitCell ? { tableId, variant: DIRECT_BOSS_CELL_SLOT } : {}) },
                    quantityMin: isCell ? 1 : min, quantityMax: isCell ? 1 : max,
                    chance: { kind: "conditional", value: isCell ? direct.chance : row.chance * percent / 100, semantics: "table-slot",
                        condition: splitCell ? DIRECT_BOSS_CELL_SLOT
                            : isCell ? "Direct Orokin Cell slot plus any regional Orokin Cell slot"
                                : "Boss resource table selection followed by the regional resource selection",
                        trigger: { kind: "known", value: row.trigger, semantics: "independent-roll" } },
                    inputDisposition: boss.judgementPoints ? "known" : "none",
                    inputs: boss.judgementPoints ? [{ itemId: JUDGEMENT_POINTS_ITEM_ID, count: MERROW_NET_CONSUMED_POINTS }] : [],
                    costsDisposition: "none",
                    costs: [],
                    prerequisitesDisposition: boss.judgementPoints ? "known" : "partially-known",
                    prerequisites: [...gates.map(sourcePrerequisiteGate),
                        ...(boss.judgementPoints ? [{ kind: "item-balance" as const, id: JUDGEMENT_POINTS_ITEM_ID, minimum: MERROW_ENTRY_BALANCE }] : []),
                        ...(boss.steelPath ? [{ kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH }] : [])],
                    availability: "available", evidence: splitCell ? [official, location] : [official, location, regional, ...merrowExtraEvidence, ...(isCell ? [{
                        source: "warframe-wiki" as const, dataset: "Warframe Wiki: Orokin Cell",
                        field: "Orokin Cell pickup quantity", sourceUrl: "https://wiki.warframe.com/w/Orokin_Cell", confidence: "verified" as const,
                    }] : [])],
                });
                routes.push(route);
                if (splitCell) {
                    // This is the other outcome of the same table, not another outer roll.
                    routes.push(AcquisitionRouteSchema.parse({
                        ...route, id: route.id + "/regional", context: { ...route.context, variant: REGIONAL_BOSS_CELL_SLOT },
                        rewardAlias: { ...route.rewardAlias, sourceDataset: regional.dataset,
                            rationale: "The boss's Region Resource slot selects an Orokin Cell in this region.", evidence: regional },
                        quantityMin: min, quantityMax: max,
                        chance: { kind: "conditional", value: row.chance * (percent / 100), semantics: "table-slot",
                            condition: "Boss resource table selection followed by the regional resource selection",
                            trigger: { kind: "known", value: row.trigger, semantics: "independent-roll" } },
                        evidence: [{ ...official, locator: `${BOSS_TABLE} :: ${header} :: row[0]` }, location, regional],
                    }));
                }
            }
        }
    }
    return { routes, coveredRowIndexes };
}

/** Replace the context-free direct cell view with the exact location-specific direct slots. */
export function reconcileBossDirectCellViews(routes: readonly AcquisitionRoute[], bossRoutes: readonly AcquisitionRoute[]) {
    const crosswalk: Array<{ originalId: string; sourceId: string; fingerprint: string; canonicalIds: string[] }> = [];
    const kept = routes.filter(route => {
        if (!bosses[route.sourceId] || route.rewardItemId !== CELL) return true;
        const matches = bossRoutes.filter(r => r.sourceId === route.sourceId && r.rewardItemId === CELL && !isRegionalBossCellSlot(r));
        if (matches.length !== bosses[route.sourceId]!.length || route.chance.kind !== "conditional"
            || Math.abs(route.chance.value - 0.0258) > 1e-10) throw new Error("Review direct cell view: " + route.id);
        crosswalk.push({ originalId: route.id, sourceId: route.sourceId, fingerprint: researchFingerprint(route),
            canonicalIds: matches.map(r => r.id).sort() });
        return false;
    });
    if (crosswalk.length !== Object.keys(bosses).length) throw new Error("Missing direct boss cell view.");
    return { routes: kept, crosswalk: crosswalk.sort((a, b) => a.originalId.localeCompare(b.originalId)) };
}

/** Check the published boss routes against the pinned source rows and regional pools. */
export function auditRegionalBossResourceRoutes(routes: readonly AcquisitionRoute[], rows: OfficialRow[],
    catalog: Readonly<Record<string, unknown>>): void {
    const expected = buildRegionalBossResourceRoutes(rows, catalog).routes;
    const actual = new Map(routes.filter(route => route.id.startsWith(REGIONAL_BOSS_RESOURCE_ROUTE_PREFIX))
        .map(route => [route.id, route]));
    if (actual.size !== expected.length) throw new Error("Regional boss route count changed.");
    for (const route of expected) {
        if (JSON.stringify(actual.get(route.id)) !== JSON.stringify(route))
            throw new Error("Regional boss route disagrees with pinned evidence: " + route.id);
    }
}