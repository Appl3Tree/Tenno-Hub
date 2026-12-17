import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import pools from "../data/region-resource-pools.v1.json";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";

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

export function buildRegionalBossResourceRoutes(rows: OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    const routes: AcquisitionRoute[] = [];
    const coveredRowIndexes = new Set<number>();
    const seen = new Set<string>();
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
            const official = { source: "official" as const, dataset: "Digital Extremes published drop tables",
                field: "Boss resource table and outer drop chance", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" as const };
            const location = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + boss.name,
                field: "Assassination location and resource table", sourceUrl: "https://wiki.warframe.com/w/" + boss.page, confidence: "verified" as const };
            const regional = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource",
                field: "Calculated regional selection and quantity", sourceUrl: pools.sourceUrl, confidence: "inferred" as const };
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
                const directChance = key === "Cell" ? direct.chance : 0;
                const hash = createHash("sha256").update(row.sourceId + "|" + boss.node + "|" + rewardItemId).digest("hex").slice(0, 24);
                routes.push(AcquisitionRouteSchema.parse({
                    id: "route:regional-boss-resource/" + hash, rewardItemId, sourceId: row.sourceId, sourceKind: "enemy",
                    rewardAlias: { value: names[key] ?? key, scope: "exact-source", sourceDataset: key === "Cell" ? official.dataset : regional.dataset,
                        rationale: key === "Cell" ? "The direct and regional cell slots share the boss resource roll." : "The boss rolls the resource pool of its documented assassination region.", evidence: key === "Cell" ? official : regional },
                    context: { enemyId: row.sourceId, nodeId: boss.node, locationLabel: String(pool[0]),
                        stageLabel: boss.judgementPoints ? "25 Judgement Points to enter; 13 refunded on completion" : boss.steelPath ? "Activate the Orokin console" : "Regional resource drop", ...(boss.steelPath ? { difficulty: "Steel Path" } : {}) },
                    quantityMin: min, quantityMax: max,
                    chance: { kind: "conditional", value: directChance + row.chance * percent / 100, semantics: "table-slot",
                        condition: key === "Cell" ? "Direct Orokin Cell slot plus any regional Orokin Cell slot" : "Boss resource table selection followed by the regional resource selection",
                        trigger: { kind: "known", value: row.trigger, semantics: "independent-roll" } },
                    inputDisposition: "none", inputs: [],
                    costsDisposition: boss.judgementPoints ? "known" : "none",
                    costs: boss.judgementPoints ? [{ currencyId: "currency:judgement-points", amount: 12 }] : [],
                    prerequisitesDisposition: "partially-known", prerequisites: [...gates.map(sourcePrerequisiteGate),
                        ...(boss.judgementPoints ? [{ kind: "other" as const, id: "currency:judgement-points", minimum: 25 }] : []),
                        ...(boss.steelPath ? [{ kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH }] : [])],
                    availability: "available", evidence: [official, location, regional, ...(key === "Cell" ? [{
                        source: "warframe-wiki" as const, dataset: "Warframe Wiki: Orokin Cell",
                        field: "Orokin Cell pickup quantity", sourceUrl: "https://wiki.warframe.com/w/Orokin_Cell", confidence: "verified" as const,
                    }] : [])],
                }));
            }
        }
    }
    return { routes, coveredRowIndexes };
}

/** Replace the context-free direct cell view with the exact location-specific table outcomes. */
export function reconcileBossDirectCellViews(routes: readonly AcquisitionRoute[], bossRoutes: readonly AcquisitionRoute[]) {
    const crosswalk: Array<{ originalId: string; sourceId: string; fingerprint: string; canonicalIds: string[] }> = [];
    const kept = routes.filter(route => {
        if (!bosses[route.sourceId] || route.rewardItemId !== "items:/Lotus/Types/Items/MiscItems/OrokinCell") return true;
        const matches = bossRoutes.filter(r => r.sourceId === route.sourceId && r.rewardItemId === route.rewardItemId);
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
    const actual = new Map(routes.filter(route => route.id.startsWith("route:regional-boss-resource/"))
        .map(route => [route.id, route]));
    if (actual.size !== expected.length) throw new Error("Regional boss route count changed.");
    for (const route of expected) {
        if (JSON.stringify(actual.get(route.id)) !== JSON.stringify(route))
            throw new Error("Regional boss route disagrees with pinned evidence: " + route.id);
    }
}