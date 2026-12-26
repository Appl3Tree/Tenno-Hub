import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { reconcileNarinBlueprints, ENTROPIC_KUVA } from "../lib/narinBlueprints";
import type { OfficialRow } from "../lib/officialDropTables";

const {acquisitionRoutes}: {acquisitionRoutes: AcquisitionRoute[]} = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"));
const missionRoutes = acquisitionRoutes.filter(r => r.sourceKind === "mission" && /^items:.*\/Narin(?:Chassis|Helmet|Systems)?Blueprint$/.test(r.rewardItemId));
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {rows: OfficialRow[]; sha256: string};
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
describe("Narin acquisition", () => {
    it("retains distinct mission nodes and rotations alongside Melica's offers", () => {
        const routes = reconcileNarinBlueprints(missionRoutes, recipes, official.rows, official.sha256);
        const offers = routes.filter(r => r.sourceKind === "vendor");
        expect(offers).toHaveLength(4);
        for (const offer of offers) {
            expect(offer.sourceId).toBe("data:vendor/zariman/cephalon-melica");
            expect(offer.context).toMatchObject({vendorId: offer.sourceId, locationLabel: "Yuvan Peak, Earth or Chrysalith, Zariman Ten Zero"});
            expect(offer.costs).toEqual([{currencyId: ENTROPIC_KUVA, amount: offer.rewardItemId.endsWith("/NarinBlueprint") ? 400 : 130}]);
            expect(offer.prerequisites).toEqual([{kind: "quest", id: "quest_angels_of_the_zariman"}, {kind: "quest", id: "quest_whispers_in_the_walls"}]);
            expect(offer.evidence).toContainEqual(expect.objectContaining({source: "warframe-wiki", locator: "Narin/Main#Lead",
                sourceRevision: "revid:2825515", field: expect.stringContaining("130 for the each component blueprint and 400 for the warframe blueprint")}));
            expect(classifyRouteAvailability(offer)).toBe("permanent");
        }
        const missions = routes.filter(r => r.sourceKind === "mission");
        expect(missions).toHaveLength(11);
        expect(missions.every(r => classifyRouteAvailability(r) === "permanent"
            && !r.prerequisites.some(gate => gate.id === "quest_whispers_in_the_walls"))).toBe(true);
    });
    it("rejects changed official reward rates", () => {
        const changed = official.rows.map(r => r.label === "Narin Blueprint" ? {...r, chance: .1} : r);
        expect(() => reconcileNarinBlueprints(missionRoutes, recipes, changed, official.sha256)).toThrow("Review Narin reward");
    });
});
