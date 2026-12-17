import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditPlatinumMarket } from "../lib/auditPlatinumMarket";
import { MACHETE, MACHETE_BLUEPRINT } from "../lib/reconcilePlatinumMarket";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes;
const bytes = readFileSync("external/warframe-items/raw/All.json");

describe("Platinum Market reconciliation", () => {
    it("checks every exact price and rejects a changed offer", () => {
        expect(auditPlatinumMarket(routes, bytes)).toMatchObject({ offers: 336, retired: 2 });
        const changed = routes.map((r: { rewardItemId: string; evidence: Array<{ dataset: string }> }) =>
            r.rewardItemId.includes("Dagath") && r.evidence.some(e => e.dataset === "WFCD: Market item prices")
                ? { ...r, costs: [{ currencyId: "currency:platinum", amount: 325 }] } : r);
        expect(() => auditPlatinumMarket(changed, bytes)).toThrow();
    });

    it("keeps the historical Machete sale out of actionable sources", () => {
        const machete = routes.filter((r: { rewardItemId: string }) => r.rewardItemId === MACHETE || r.rewardItemId === MACHETE_BLUEPRINT);
        expect(machete.filter((r: { availability: string }) => r.availability === "retired")).toHaveLength(2);
        expect(machete.filter((r: { availability: string }) => r.availability === "retired").map(classifyRouteAvailability)).toEqual(["retired", "retired"]);
        expect(machete.some((r: { sourceId: string }) => r.sourceId === "data:system/daily-tribute")).toBe(true);
    });
});
