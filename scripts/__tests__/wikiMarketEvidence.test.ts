import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { OMNI_FORMA_ID } from "../lib/omniFormaMarket";
import { auditWikiMarketEvidence } from "../lib/auditWikiMarketEvidence";
import { readPinnedPlatinumPrices } from "../lib/auditPlatinumMarket";
import { buildSentinelMarketAliases } from "../lib/reconcileWikiMarketEvidence";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes;
const snapshot = readFileSync("scripts/data/acquisition-overhaul/wiki-market-evidence.v1.json");
const exportPrices = readPinnedPlatinumPrices(readFileSync("external/warframe-public-export-plus/raw/ExportWeapons.json"),
    readFileSync("external/warframe-public-export-plus/raw/ExportWarframes.json"));

describe("pinned Wiki Market evidence", () => {
    it("checks every price and rejects a changed price", () => {
        expect(auditWikiMarketEvidence(routes, snapshot, exportPrices)).toEqual({ offers: 560, official: 5 });
        const changed = routes.map((route: { id: string; evidence: Array<{ source: string; field: string }> }) => route.id !== "route:02c0502af7d6bc3004166e88" ? route : {
            ...route, costs: [{ currencyId: "currency:platinum", amount: 166 }],
            evidence: route.evidence.map(e => e.source === "public-export" ? { ...e, field: "platinumCost: 166" } : e),
        });
        expect(() => auditWikiMarketEvidence(changed, snapshot, exportPrices)).toThrow("Stale Wiki Market fact: route:02c0502af7d6bc3004166e88");
    });

    it("retains both Omni Forma purchase quantities", () => {
        const offers = routes.filter((r: { rewardItemId: string; sourceId: string }) =>
            r.rewardItemId === OMNI_FORMA_ID && r.sourceId === "data:market/platinum");
        expect(offers.map((r: { quantityMin: number; costs: Array<{ amount: number }> }) =>
            [r.quantityMin, r.costs[0]?.amount])).toEqual(expect.arrayContaining([[1, 80], [3, 150]]));
    });

    it("maps sentinel base records to their inventory children without a second purchase", () => {
        const aliases = buildSentinelMarketAliases(FULL_CATALOG.recordsById);
        expect(Object.keys(aliases)).toHaveLength(5);
        for (const [base, child] of Object.entries(aliases)) {
            expect(routes.filter((r: { rewardItemId: string }) => r.rewardItemId === base)).toHaveLength(0);
            expect(routes.filter((r: { rewardItemId: string; sourceId: string }) =>
                r.rewardItemId === child && r.sourceId === "data:market/platinum")).toHaveLength(1);
        }
    });
});
