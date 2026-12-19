import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { auditCreditBlueprintCertifications, reconcileCreditBlueprintCertifications } from "./creditBlueprintCertifications";
import snapshot from "../data/acquisition-overhaul/credit-blueprint-certifications.v1.json";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const bytes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
describe("credit blueprint acquisitions", () => {
    it("checks exact results, prices and purchase prerequisites", () => {
        auditCreditBlueprintCertifications(routes, bytes);
        for (const entry of snapshot.entries) {
            const route = routes.find(r => r.rewardItemId === entry.itemId && r.sourceId === "data:market/credits")!;
            expect(route.prerequisitesDisposition).toBe("known");
            expect(route.prerequisites).toEqual([]);
            expect(route.costs).toEqual([{ currencyId: "currency:credits", amount: entry.price }]);
            if ("multiSources" in entry) expect(routes.filter(r => r.rewardItemId === entry.itemId && !r.id.startsWith("route:daily-tribute-weapon-blueprint/")).map(r => r.sourceId).sort()).toEqual(entry.multiSources);
        }
    });
    it("rejects missing alternative methods for a certified blueprint", () => {
        const entry = snapshot.entries.find(e => "multiSources" in e)!;
        expect(() => reconcileCreditBlueprintCertifications(routes.filter(r => !(r.rewardItemId === entry.itemId
            && r.sourceId !== "data:market/credits")), bytes)).toThrow();
    });
    it("rejects duplicate or altered purchases", () => {
        const route = routes.find(r => r.rewardItemId === snapshot.entries[0]!.itemId)!;
        expect(() => reconcileCreditBlueprintCertifications([...routes, route], bytes)).toThrow();
        expect(() => reconcileCreditBlueprintCertifications(routes.map(r => r === route
            ? { ...r, costs: [] } : r), bytes)).toThrow();
    });
});
