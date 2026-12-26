import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditDagathBlueprints, dagathBlueprintIds, reconcileDagathBlueprints } from "./dagathBlueprints";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const frames = readFileSync("external/warframe-public-export-plus/raw/ExportWarframes.json");
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");

describe("Dagath blueprint acquisitions", () => {
    it("uses the completed room, removes redundant research projections, and omits unpinned 2026 alerts", () => {
        const reconciled = reconcileDagathBlueprints(routes, recipes, frames);
        auditDagathBlueprints(reconciled, recipes, frames);
        for (const id of dagathBlueprintIds) {
            const current = reconciled.filter(r => r.rewardItemId === id);
            expect(current).toHaveLength(1);
            expect(current[0]?.sourceId).toBe("data:dojo/dagaths-hollow");
            expect(current[0]?.costs).toEqual([{ currencyId: "currency:credits", amount: 15000 }]);
            expect(classifyRouteAvailability(current[0]!)).toBe("permanent");
        }
        expect(reconciled.filter(r => r.sourceId === "data:transient/dagath-alerts-2026")).toEqual([]);
        const [replication] = reconciled.filter(r => r.rewardItemId === dagathBlueprintIds[0]);
        const unverifiedAlert = { ...replication!, id: "route:dagath-alert-2026/unverified",
            sourceId: "data:transient/dagath-alerts-2026", sourceKind: "mission" as const, availability: "retired" as const };
        expect(() => auditDagathBlueprints([...reconciled, unverifiedAlert], recipes, frames)).toThrow("Unexpected Dagath acquisition route");
        expect(reconciled.find(r => r.rewardItemId === "items:/Lotus/Powersuits/Dagath/Dagath" && r.sourceId === "data:market/platinum")?.costs[0]?.amount).toBe(325);
        expect(reconciled.some(r => r.sourceId === "data:abyssal-zone/dagath" && r.rewardItemId.includes("/Dagath"))).toBe(false);
    });
});
