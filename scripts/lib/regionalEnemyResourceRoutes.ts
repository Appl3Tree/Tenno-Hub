import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import pools from "../data/region-resource-pools.v1.json";
import nativeLists from "../data/regional-enemy-lists.v1.json";
import existingLists from "../data/regional-enemy-existing-lists.v1.json";
import frontierLists from "../data/regional-frontier-enemies.v1.json";
import tuskLists from "../data/regional-tusk-enemies.v1.json";
import type { OfficialRow } from "./officialDropTables";
import { regionGates, regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

// The regional enemy lists exclude Survival on Mars, Jupiter, Sedna and Uranus.
// Each entry names the exact official resource-table enemy variant.
const names: Record<string, string> = { Fieldron: "Fieldron Sample", Detonite: "Detonite Ampule",
    Alloy: "Alloy Plate", Sensors: "Neural Sensors" };
type RegionalEnemyList = {
    pool: string; gate: string; page: string; revision?: number; nonSurvival: boolean;
    enemies: readonly string[]; trigger?: number; level30?: readonly string[]; locationLabel?: string; officialRowCount?: number;
};
const regions: readonly RegionalEnemyList[] = [
    { pool: "planet:mars", gate: "mars", page: "Mars", revision: 2827657, nonSurvival: true,
        enemies: ["Arid Butcher", "Arid Lancer", "Elite Arid Lancer", "Arid Trooper"] },
    { pool: "planet:jupiter", gate: "jupiter", page: "Jupiter", revision: 2827658, nonSurvival: true,
        enemies: ["Vapos Crewman", "Vapos Tech", "Vapos MOA", "Vapos Elite Crewman"] },
    { pool: "planet:sedna", gate: "sedna", page: "Sedna", revision: 2827666, nonSurvival: true,
        enemies: ["Butcher", "Scorpion", "Lancer", "Elite Lancer"] },
    { pool: "region:kuva_fortress", gate: "kuva-fortress", page: "Kuva_Fortress", revision: 2827671, nonSurvival: false,
        enemies: ["Kuva Butcher", "Kuva Lancer", "Kuva Elite Lancer", "Kuva Scorpion"] },
    { pool: "planet:uranus", gate: "uranus", page: "Uranus", revision: 2827661, nonSurvival: true,
        enemies: ["Drekar Butcher", "Drekar Scorpion", "Drekar Ballista", "Drekar Elite Lancer", "Drekar Eviscerator",
            "Drekar Lancer", "Drekar Seeker", "Drekar Trooper", "Drekar Heavy Gunner"] },
    { pool: "region:kuva_fortress", gate: "kuva-fortress", page: "Kuva_Fortress", revision: 2827671, nonSurvival: false,
        enemies: ["Kuva Bailiff", "Kuva Ballista", "Kuva Bombard", "Kuva Dargyn", "Kuva Drahk Master", "Kuva Eviscerator",
            "Kuva Flameblade", "Kuva Heavy Gunner", "Kuva Hellion", "Kuva Hyekka Master", "Kuva Napalm", "Kuva Powerclaw",
            "Kuva Roller", "Kuva Scorch", "Kuva Seeker", "Kuva Shield Lancer", "Kuva Trooper"] },
    { pool: "planet:mars", gate: "mars", page: "Mars", revision: 2827657, nonSurvival: true,
        enemies: ["Arid Eviscerator", "Arid Heavy Gunner"] },
    { pool: "planet:jupiter", gate: "jupiter", page: "Jupiter", revision: 2827658, nonSurvival: true,
        enemies: ["Vapos Nullifier", "Vapos Detron Crewman", "Vapos Prod Crewman", "Vapos Anti MOA",
            "Vapos Fusion MOA", "Vapos Railgun MOA", "Vapos Shockwave MOA", "Vapos Bioengineer"] },
    { pool: "planet:pluto", gate: "pluto", page: "Pluto", revision: 2827662, nonSurvival: true,
        enemies: ["Fog Scrambus", "Nul Scrambus", "Sap Scrambus", "Slo Scrambus"] },
    { pool: "planet:eris", gate: "eris", page: "Eris", revision: 2829271, nonSurvival: false,
        enemies: ["Boiler", "Mutalist Osprey"] },
    { pool: "region:void", gate: "void", page: "Void", revision: 2827670, nonSurvival: false,
        level30: ["Corrupted Bombard", "Corrupted Nullifier"],
        enemies: ["Corrupted Butcher", "Corrupted Crewman", "Corrupted Heavy Gunner", "Corrupted Lancer",
            "Corrupted MOA", "Orokin Drone", "Corrupted Bombard", "Corrupted Nullifier"] },
    { pool: "planet:jupiter", gate: "jupiter", page: "Jupiter", revision: 2827658, nonSurvival: true, trigger: 0.15,
        enemies: ["Vapos Detron Ranger", "Vapos Tech Ranger", "Vapos Sniper Ranger", "Vapos Nullifier Ranger", "Vapos Elite Ranger"] },
    ...frontierLists.regions,
    ...tuskLists.regions,
    ...nativeLists.regions,
    ...existingLists.regions,
];

export function buildRegionalEnemyResourceRoutes(rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>,
    sources: Readonly<Record<string, unknown>>, officialHash: string): AcquisitionRoute[] {
    if (officialHash !== nativeLists.officialSnapshotSha256 || officialHash !== existingLists.officialSnapshotSha256 || officialHash !== frontierLists.officialSnapshotSha256 || officialHash !== tuskLists.officialSnapshotSha256) throw new Error("Review native faction lists after an official drop-table refresh.");
    const routes: AcquisitionRoute[] = [];
    const opportunities = new Set<string>();
    const allPools = pools.pools as Record<string, Array<string | [string, number, number, number]>>;
    const ids = pools.ids as Record<string, string>;
    for (const region of regions) {
        const pool = allPools[region.pool];
        const gates = region.gate === "void" ? regionalResourceMissionGates("data:node/void/branch") : regionGates[region.gate];
        if (!pool || !gates) throw new Error("Missing regional enemy pool: " + region.pool);
        for (const enemy of region.enemies) {
            const sourceId = "data:resourcebyavatar/" + enemy.toLowerCase().replace(/ /g, "-");
            const trigger = region.trigger ?? 0.07;
            const published = rows.filter(r => r.section === "Resource Drops by Source" && r.sourceId === sourceId
                && r.label === "Region Resource");
            if (!sources[sourceId] || published.length !== (region.officialRowCount ?? 1)
                || published.some(row => row.trigger !== trigger || row.chance !== 1))
                throw new Error("Review regional enemy table: " + sourceId);
            const official = { source: "official" as const, dataset: "Digital Extremes published drop tables",
                sourceUrl: "https://www.warframe.com/droptables", recordKey: officialHash,
                field: published.length > 1 ? "Enemy Region Resource roll (identical published rows consolidated)" : "Enemy Region Resource roll", confidence: "verified" as const };
            const location = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: regional enemy list",
                sourceUrl: region.revision ? "https://wiki.warframe.com/w/index.php?title=" + region.page + "&oldid=" + region.revision
                    : "https://wiki.warframe.com/w/" + region.page,
                field: "Regional enemy list", confidence: "verified" as const };
            const selection = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource",
                sourceUrl: pools.sourceUrl, field: "Calculated regional selection and quantity", confidence: "inferred" as const };
            for (const resource of pool.slice(1)) {
                if (!Array.isArray(resource)) throw new Error("Invalid regional resource pool");
                const [key, min, max, percent] = resource;
                const path = ids[key];
                if (!path) throw new Error("Missing regional resource identity: " + key);
                const rewardItemId = "items:/Lotus/Types/" + path;
                if (!catalog[rewardItemId]) throw new Error("Missing regional resource: " + rewardItemId);
                const opportunity = sourceId + "|" + region.pool + "|" + rewardItemId;
                if (opportunities.has(opportunity)) throw new Error("Duplicate regional enemy opportunity: " + opportunity);
                opportunities.add(opportunity);
                const hash = createHash("sha256").update(sourceId + "|" + region.pool + "|" + rewardItemId).digest("hex").slice(0, 24);
                routes.push(AcquisitionRouteSchema.parse({
                    id: "route:regional-enemy-resource/" + hash, rewardItemId, sourceId, sourceKind: "enemy",
                    rewardAlias: { value: names[key] ?? key, scope: "exact-source", sourceDataset: selection.dataset,
                        rationale: "The enemy rolls the documented regional resource pool where it spawns.", evidence: selection },
                    context: { enemyId: sourceId, locationLabel: region.locationLabel ?? String(pool[0]),
                        stageLabel: region.level30?.includes(enemy)
                            ? "Defeat the enemy in a level 30+ Void mission"
                            : region.nonSurvival ? "Defeat the enemy in an applicable non-Survival mission" : "Defeat the enemy where it spawns" },
                    quantityMin: min, quantityMax: max,
                    chance: { kind: "conditional", value: percent / 100, semantics: "table-slot",
                        condition: "Regional selection after the enemy resource roll",
                        trigger: { kind: "known", value: trigger, semantics: "independent-roll" } },
                    inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                    prerequisitesDisposition: "partially-known", prerequisites: gates.map(sourcePrerequisiteGate),
                    availability: "available", evidence: [official, location, selection],
                }));
            }
        }
    }
    return routes;
}

export function auditRegionalEnemyResourceRoutes(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, unknown>>, sources: Readonly<Record<string, unknown>>, officialHash: string): void {
    const expected = buildRegionalEnemyResourceRoutes(rows, catalog, sources, officialHash);
    const actual = new Map(routes.filter(r => r.id.startsWith("route:regional-enemy-resource/")).map(r => [r.id, r]));
    if (actual.size !== expected.length || new Set(expected.map(r => r.id)).size !== expected.length
        || expected.some(r => JSON.stringify(actual.get(r.id)) !== JSON.stringify(r)))
        throw new Error("Regional enemy resource routes changed.");
}
