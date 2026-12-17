import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { OMNI_FORMA_ID } from "../lib/omniFormaMarket";
import { auditWikiMarketEvidence } from "../lib/auditWikiMarketEvidence";
import { buildSentinelMarketAliases } from "../lib/reconcileWikiMarketEvidence";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes;
const snapshot = readFileSync("scripts/data/acquisition-overhaul/wiki-market-evidence.v1.json");

describe("pinned Wiki Market evidence", () => {
    it("checks every price and rejects a changed price", () => {
        expect(auditWikiMarketEvidence(routes, snapshot)).toEqual({ offers: 560, official: 5 });
        const changed = routes.map((r: { rewardItemId: string; evidence: Array<{ dataset: string }> }) =>
            r.rewardItemId.includes("Dagath") && r.evidence.some(e => e.dataset === "Warframe Wiki: Market revision")
                ? { ...r, costs: [{ currencyId: "currency:platinum", amount: 325 }] } : r);
        expect(() => auditWikiMarketEvidence(changed, snapshot)).toThrow();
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
