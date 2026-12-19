import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditNarinBlueprints, ENTROPIC_KUVA } from "../lib/narinBlueprints";
import type { OfficialRow } from "../lib/officialDropTables";

const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {acquisitionRoutes: AcquisitionRoute[]}).acquisitionRoutes;
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {rows: OfficialRow[]; sha256: string};
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
describe("Narin acquisition", () => {
    it("retains distinct mission nodes and rotations alongside Melica's offers", () => {
        expect(() => auditNarinBlueprints(routes, recipes, official.rows, official.sha256)).not.toThrow();
        const offers = routes.filter(r => r.id.startsWith("route:narin-melica/"));
        expect(offers).toHaveLength(4);
        expect(offers.map(r => r.costs[0]?.amount).sort((a,b) => (a ?? 0) - (b ?? 0))).toEqual([130,130,130,400]);
        expect(offers.every(r => r.costs[0]?.currencyId === ENTROPIC_KUVA && classifyRouteAvailability(r) === "permanent")).toBe(true);
        const missions = routes.filter(r => /^items:.*\/Narin(?:Chassis|Helmet|Systems)?Blueprint$/.test(r.rewardItemId) && r.sourceKind === "mission");
        expect(missions).toHaveLength(11);
        expect(missions.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
    });
    it("rejects changed official reward rates", () => {
        const changed = official.rows.map(r => r.label === "Narin Blueprint" ? {...r, chance: .1} : r);
        expect(() => auditNarinBlueprints(routes, recipes, changed, official.sha256)).toThrow("reward");
    });
});
