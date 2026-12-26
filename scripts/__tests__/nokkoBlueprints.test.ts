import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { SOURCE_INDEX } from "../../src/catalog/sources/sourceCatalog";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildCuratedSyndicateVendorRoutes } from "../lib/curatedSyndicateVendorRoutes";
import { auditNokkoBlueprints, FERGOLYTE, nokkoBlueprints, reconcileNokkoBlueprints } from "../lib/nokkoBlueprints";
import { buildExactCatalogAliasIndex } from "../lib/normalizedAcquisitionRoutes";
import type { OfficialRow } from "../lib/officialDropTables";
import { enrichPrimaryVendorAndBaroRouteCosts } from "../lib/verified338CatalogResolutions";

const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {acquisitionRoutes: AcquisitionRoute[]}).acquisitionRoutes;
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {rows: OfficialRow[]; sha256: string};
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
describe("Nokko acquisition", () => {
    it("separates completion rarity pools, difficulties and Nightcap exchanges", () => {
        auditNokkoBlueprints(routes, recipes, official.rows, official.sha256);
        const relevant = routes.filter(r => /^items:.*\/Nokko(?:Chassis|Helmet|Systems)?Blueprint$/.test(r.rewardItemId));
        expect(relevant).toHaveLength(22);
        for (const route of relevant) {
            expect(classifyRouteAvailability(route)).toBe(route.context.difficulty === "Steel Path" ? "rotational" : "permanent");
        }
        const offers = relevant.filter(r => r.sourceKind === "vendor");
        expect(offers.map(r => r.costs[0]?.amount).sort((a,b) => (a ?? 0) - (b ?? 0))).toEqual([160,160,160,240]);
        expect(offers.every(r => r.costsDisposition === "known" && r.costs[0]?.currencyId === FERGOLYTE && r.inputs.length === 0)).toBe(true);
        const missions = relevant.filter(r => r.sourceKind === "mission");
        expect(missions.every(r => !!r.context.stageLabel && !r.context.rotation && r.prerequisites.some(p => p.id === "quest_the_new_war"))).toBe(true);
        expect(missions.filter(r => r.context.difficulty === "Steel Path").every(r => r.prerequisites.some(p => p.kind === "steel-path"))).toBe(true);
    });
    it("keeps the four exact Nightcap prices and row identities through generation and audit", () => {
        const evidence: SourceEvidence = { source: "public-export", dataset: "Warframe Public Export: ExportRecipes.json", confidence: "verified" };
        const catalog = Object.fromEntries([
            [FERGOLYTE, { displayName: "Fergolyte" }],
            ...nokkoBlueprints.map(({ stem, label }) => [`items:/Lotus/Types/Recipes/WarframeRecipes/Nokko${stem}Blueprint`, { displayName: `${label} Blueprint` }]),
        ]);
        const aliases = buildExactCatalogAliasIndex(Object.entries(catalog).map(([catalogId, record]) => ({
            catalogId, lotusPath: catalogId.slice("items:".length), alias: record.displayName, evidence,
        })));
        const source = SOURCE_INDEX["data:vendor/fortuna/nightcap"];
        const nightcap = buildCuratedSyndicateVendorRoutes(aliases, { [source.id]: source }).routes;
        const missionDrops = routes.filter(r => r.sourceKind === "mission" && Object.hasOwn(catalog, r.rewardItemId));
        const projected = reconcileNokkoBlueprints([...missionDrops, ...nightcap], recipes, official.rows, official.sha256);
        enrichPrimaryVendorAndBaroRouteCosts(projected, catalog, JSON.parse(recipes.toString("utf8")), new Set());
        expect(projected.filter(r => r.sourceKind === "vendor").map(r => [r.context.tableId, r.costs[0]?.amount]).toSorted()).toEqual([
            ["wiki-vendors/Nightcap/22", 240], ["wiki-vendors/Nightcap/23", 160], ["wiki-vendors/Nightcap/24", 160], ["wiki-vendors/Nightcap/25", 160],
        ]);
        auditNokkoBlueprints(projected, recipes, official.rows, official.sha256);
        const changed = projected.map(r => r.context.tableId === "wiki-vendors/Nightcap/22"
            ? { ...r, context: { ...r.context, tableId: "wiki-vendors/Nightcap/23" } } : r);
        expect(() => auditNokkoBlueprints(changed, recipes, official.rows, official.sha256)).toThrow("Review pinned Nightcap listing");
        const overcharged = projected.map(r => r.context.tableId === "wiki-vendors/Nightcap/22"
            ? { ...r, costs: [{ currencyId: FERGOLYTE, amount: 241 }] } : r);
        expect(() => auditNokkoBlueprints(overcharged, recipes, official.rows, official.sha256)).toThrow("Review Nightcap price");
    });

    it("rejects a missing Steel Path rare completion slot", () => {
        const changed = routes.filter(r => !(r.rewardAlias.value === "Nokko Blueprint"
            && r.sourceId === "data:transient/nokko-critter-liberation-rewards-steel-path"));
        expect(() => auditNokkoBlueprints(changed, recipes, official.rows, official.sha256)).toThrow(/Review Nokko slots: .*NokkoBlueprint/);
    });
    it("rejects changed published reward chances", () => {
        const changed = official.rows.map(r => r.label === "Nokko Blueprint" ? {...r, chance: .2} : r);
        expect(() => auditNokkoBlueprints(routes, recipes, changed, official.sha256)).toThrow("reward");
    });
});
