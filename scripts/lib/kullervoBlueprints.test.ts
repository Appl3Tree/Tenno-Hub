import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { WIKI_VENDOR_DATASET } from "../../src/domain/items/wikiVendorOfferFacts";
import { auditKullervoBlueprints, kullervoBlueprints } from "./kullervoBlueprints";
import { KULLERVO_BANE } from "./kullervoBane";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
describe("Kullervo acquisitions", () => {
    it("records Archive prices as exchanges for Bane, not direct boss drops", () => {
        auditKullervoBlueprints(routes, recipes);
        for (const entry of kullervoBlueprints) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/PaxDuviricus" + entry.stem + "Blueprint");
            expect(current).toHaveLength(1);
            expect(classifyRouteAvailability(current[0]!)).toBe("permanent");
            expect(current[0]?.costs).toEqual([{currencyId: KULLERVO_BANE, amount: entry.cost}]);
        }
    });
    it("does not accept the Archive price citation from a different named row", () => {
        const changed = routes.map(route => route.rewardAlias.value === "Kullervo Blueprint" && route.sourceKind === "vendor"
            ? { ...route, evidence: route.evidence.map(proof => proof.dataset === WIKI_VENDOR_DATASET
                ? { ...proof, locator: "Module:Vendors/data#Vendors[Kullervo's Archive].Offerings[2]" } : proof) } : route);
        expect(() => auditKullervoBlueprints(changed, recipes)).toThrow("Review pinned Kullervo's Archive listing");
    });
});
