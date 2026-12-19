import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditNokkoBlueprints, FERGOLYTE } from "../lib/nokkoBlueprints";
import type { OfficialRow } from "../lib/officialDropTables";

const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {acquisitionRoutes: AcquisitionRoute[]}).acquisitionRoutes;
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {rows: OfficialRow[]; sha256: string};
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
describe("Nokko acquisition", () => {
    it("separates completion rarity pools, difficulties and Nightcap exchanges", () => {
        expect(() => auditNokkoBlueprints(routes, recipes, official.rows, official.sha256)).not.toThrow();
        const relevant = routes.filter(r => /^items:.*\/Nokko(?:Chassis|Helmet|Systems)?Blueprint$/.test(r.rewardItemId));
        expect(relevant).toHaveLength(22);
        expect(relevant.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        const offers = relevant.filter(r => r.sourceKind === "vendor");
        expect(offers.map(r => r.inputs[0]?.count).sort((a,b) => (a ?? 0) - (b ?? 0))).toEqual([160,160,160,240]);
        expect(offers.every(r => r.inputs[0]?.itemId === FERGOLYTE)).toBe(true);
        const missions = relevant.filter(r => r.sourceKind === "mission");
        expect(missions.every(r => !!r.context.stageLabel && !r.context.rotation && r.prerequisites.some(p => p.id === "quest_the_new_war"))).toBe(true);
        expect(missions.filter(r => r.context.difficulty === "Steel Path").every(r => r.prerequisites.some(p => p.kind === "steel-path"))).toBe(true);
    });
    it("rejects changed published reward chances", () => {
        const changed = official.rows.map(r => r.label === "Nokko Blueprint" ? {...r, chance: .2} : r);
        expect(() => auditNokkoBlueprints(routes, recipes, changed, official.sha256)).toThrow("reward");
    });
});
