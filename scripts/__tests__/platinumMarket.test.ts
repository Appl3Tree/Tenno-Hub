import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditPlatinumMarket, readPinnedPlatinumPrices } from "../lib/auditPlatinumMarket";
import { MACHETE, MACHETE_BLUEPRINT } from "../lib/reconcilePlatinumMarket";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes;
const bytes = readFileSync("external/warframe-items/raw/All.json");
const crosswalk = readFileSync("scripts/data/acquisition-overhaul/platinum-market-crosswalk.v1.auto.json");
const exportPrices = readPinnedPlatinumPrices(readFileSync("external/warframe-public-export-plus/raw/ExportWeapons.json"),
    readFileSync("external/warframe-public-export-plus/raw/ExportWarframes.json"));
const ekheinOffer = "route:02c0502af7d6bc3004166e88";

describe("Platinum Market reconciliation", () => {
    it("rejects a missing exact offer or a forged price with matching route evidence", () => {
        expect(auditPlatinumMarket(routes, bytes, crosswalk, exportPrices)).toMatchObject({ offers: 336, retired: 2 });
        const missing = routes.filter((route: { id: string }) => route.id !== ekheinOffer);
        expect(() => auditPlatinumMarket(missing, bytes, crosswalk, exportPrices)).toThrow("Missing Platinum Market offer");
        const changed = routes.map((route: { id: string; evidence: Array<{ source: string; field: string }> }) => route.id !== ekheinOffer ? route : {
            ...route, costs: [{ currencyId: "currency:platinum", amount: 166 }],
            evidence: route.evidence.map(e => e.source === "public-export" ? { ...e, field: "platinumCost: 166" } : e),
        });
        expect(() => auditPlatinumMarket(changed, bytes, crosswalk, exportPrices)).toThrow("Platinum Market crosswalk changed");
    });

    it("keeps the historical Machete sale out of actionable sources", () => {
        const machete = routes.filter((r: { rewardItemId: string }) => r.rewardItemId === MACHETE || r.rewardItemId === MACHETE_BLUEPRINT);
        expect(machete.filter((r: { availability: string }) => r.availability === "retired")).toHaveLength(2);
        expect(machete.filter((r: { availability: string }) => r.availability === "retired").map(classifyRouteAvailability)).toEqual(["retired", "retired"]);
        expect(machete.some((r: { sourceId: string }) => r.sourceId === "data:system/daily-tribute")).toBe(true);
    });
});
