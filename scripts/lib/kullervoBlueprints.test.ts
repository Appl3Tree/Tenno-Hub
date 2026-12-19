import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditKullervoBlueprints, kullervoBlueprints } from "./kullervoBlueprints";
import { KULLERVO_BANE } from "./kullervoBane";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
describe("Kullervo acquisitions", () => {
    it("records Archive prices as exchanges for Bane, not direct boss drops", () => {
        auditKullervoBlueprints(routes, readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"));
        for (const entry of kullervoBlueprints) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/PaxDuviricus" + entry.stem + "Blueprint");
            expect(current).toHaveLength(1);
            expect(classifyRouteAvailability(current[0]!)).toBe("permanent");
            expect(current[0]?.costs).toEqual([{currencyId: KULLERVO_BANE, amount: entry.cost}]);
        }
    });
});
