import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditLavosBlueprints } from "../lib/lavosBlueprints";

const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {acquisitionRoutes: AcquisitionRoute[]}).acquisitionRoutes;
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
describe("Lavos acquisition", () => {
    it("keeps Father offers and retired event distributions separate", () => {
        expect(() => auditLavosBlueprints(routes, recipes)).not.toThrow();
        const offers = routes.filter(r => r.id.startsWith("route:lavos-father/"));
        expect(offers).toHaveLength(4);
        expect(offers.every(r => classifyRouteAvailability(r) === "permanent" && r.costs[0]?.amount === 5000)).toBe(true);
        const history = routes.filter(r => r.sourceId === "data:key/operation-orphix-venom" && /^items:.*\/Lavos(?:Chassis|Helmet|Systems)?Blueprint$/.test(r.rewardItemId));
        expect(history).toHaveLength(12);
        expect(history.every(r => classifyRouteAvailability(r) === "retired")).toBe(true);
    });
    it("rejects changed prices and removes direct offers on crafted components", () => {
        const changed = routes.map(r => r.id.startsWith("route:lavos-father/") ? {...r, costs: []} : r);
        expect(() => auditLavosBlueprints(changed, recipes)).toThrow();
        expect(routes.some(r => r.sourceId === "data:vendor/syndicate/entrati" && /^items:.*\/Lavos(?:Chassis|Helmet|Systems)Component$/.test(r.rewardItemId))).toBe(false);
    });
});
