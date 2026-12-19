import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditVoxWarframeBlueprints, voxBlueprints } from "./voxWarframeBlueprints";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");

describe("Vox Solaris Warframe blueprints", () => {
    it("preserves the Agent purchase and week 11 Circuit alternative", () => {
        auditVoxWarframeBlueprints(routes, recipes);
        for (const entry of voxBlueprints) {
            const methods = routes.filter(r => r.rewardItemId === entry.itemId);
            expect(methods).toHaveLength(2);
            const vendor = methods.find(r => r.sourceKind === "vendor")!;
            expect(vendor.costs).toEqual([{ currencyId: "currency:standing/vox-solaris", amount: 5000 }]);
            expect(vendor.prerequisites).toEqual([{ kind: "syndicate-rank", id: PR.SYNDICATE_VOX_SOLARIS_RANK2 }]);
            expect(classifyRouteAvailability(vendor)).toBe("permanent");
            const circuit = methods.find(r => r.sourceKind === "circuit")!;
            expect(circuit.context.rotation).toBe("Week 11");
            expect(classifyRouteAvailability(circuit)).toBe("rotational");
        }
    });
});
