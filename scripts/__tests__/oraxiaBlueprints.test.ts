import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditOraxiaBlueprints, SCUTTLER_HUSK } from "../lib/oraxiaBlueprints";
import type { OfficialRow } from "../lib/officialDropTables";

const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {acquisitionRoutes: AcquisitionRoute[]}).acquisitionRoutes;
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {rows: OfficialRow[]; sha256: string};
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
describe("Oraxia acquisition", () => {
    it("keeps chest chances separate from the guaranteed exchange", () => {
        auditOraxiaBlueprints(routes, recipes, official.rows, official.sha256);
        const offers = routes.filter(r => r.id.startsWith("route:oraxia-husk-exchange/"));
        expect(offers.map(r => r.inputs[0]?.count).sort((a,b) => (a ?? 0) - (b ?? 0))).toEqual([20,20,20,60]);
        expect(offers.every(r => r.inputs[0]?.itemId === SCUTTLER_HUSK && classifyRouteAvailability(r) === "permanent")).toBe(true);
        const chest = routes.filter(r => r.rewardItemId.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/Oraxia") && r.sourceKind === "mission");
        expect(chest).toHaveLength(8);
        expect(chest.every(r => r.context.stageLabel === "Open the final chest" && classifyRouteAvailability(r) === "permanent")).toBe(true);
    });
    it("rejects altered chest rates and prices", () => {
        const changed = official.rows.map(r => r.label === "Oraxia Blueprint" ? {...r, chance: .1} : r);
        expect(() => auditOraxiaBlueprints(routes, recipes, changed, official.sha256)).toThrow("chest");
        const priceChanged = routes.map(r => r.id.startsWith("route:oraxia-husk-exchange/") && r.rewardAlias.value === "Oraxia Blueprint"
            ? { ...r, inputs: [{ itemId: SCUTTLER_HUSK, count: 59 }] } : r);
        expect(() => auditOraxiaBlueprints(priceChanged, recipes, official.rows, official.sha256)).toThrow(/Oraxia acquisition changed: .*OraxiaBlueprint.*inputs/);
    });
});
