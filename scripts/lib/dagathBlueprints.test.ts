import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditDagathBlueprints, dagathBlueprintIds } from "./dagathBlueprints";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const frames = readFileSync("external/warframe-public-export-plus/raw/ExportWarframes.json");
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");

describe("Dagath blueprint acquisitions", () => {
    it("uses the completed room and removes the redundant generic research projection", () => {
        auditDagathBlueprints(routes, recipes, frames);
        for (const id of dagathBlueprintIds) {
            const current = routes.filter(r => r.rewardItemId === id && r.availability !== "retired");
            expect(current).toHaveLength(1);
            expect(current[0]?.sourceId).toBe("data:dojo/dagaths-hollow");
            expect(current[0]?.costs).toEqual([{ currencyId: "currency:credits", amount: 15000 }]);
            expect(classifyRouteAvailability(current[0]!)).toBe("permanent");
        }
    });
    it("keeps expired alerts out of recommendations and separates built parts", () => {
        const alerts = routes.filter(r => r.sourceId === "data:transient/dagath-alerts-2026");
        expect(alerts).toHaveLength(4);
        expect(alerts.every(r => classifyRouteAvailability(r) === "retired")).toBe(true);
        expect(alerts.filter(r => r.rewardItemId.endsWith("Component"))).toHaveLength(3);
        expect(routes.find(r => r.rewardItemId === "items:/Lotus/Powersuits/Dagath/Dagath" && r.sourceId === "data:market/platinum")?.costs[0]?.amount).toBe(325);
        expect(routes.some(r => r.sourceId === "data:abyssal-zone/dagath" && r.rewardItemId.includes("/Dagath"))).toBe(false);
    });
});
