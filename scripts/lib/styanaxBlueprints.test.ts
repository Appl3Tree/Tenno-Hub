import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { SY } from "../../src/domain/ids/syndicateIds";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditStyanaxBlueprints, styanaxBlueprints } from "./styanaxBlueprints";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
describe("Styanax Garrison blueprints", () => {
    it("uses Stock and the correct Garrison rank for each blueprint", () => {
        auditStyanaxBlueprints(routes, readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"));
        for (const entry of styanaxBlueprints) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Blueprint");
            expect(current).toHaveLength(1);
            expect(current[0]?.costs).toEqual([{currencyId: "items:/Lotus/Types/Items/MiscItems/KahlCreds", amount: entry.stock}]);
            expect(current[0]?.prerequisites).toEqual([{ kind: "syndicate-rank", id: SY.KAHLS_GARRISON, minimum: Number(entry.rank.at(-1)) }]);
            expect(classifyRouteAvailability(current[0]!)).toBe("permanent");
        }
    });
});
