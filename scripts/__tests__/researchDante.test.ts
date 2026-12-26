import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditResearchDante, reconcileResearchDante, RESEARCH_DANTE, VESSEL_CAPILLARIES } from "../lib/reconcileResearchDante";
import type { OfficialRow } from "../lib/officialDropTables";

const { acquisitionRoutes: published }: { acquisitionRoutes: AcquisitionRoute[] } = JSON.parse(
    gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"));
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as { rows: OfficialRow[]; sha256: string };
const seeds = published.filter(r => r.id === "route:892f69102ed19ae5f0d03496"
    || r.evidence.some(e => e.field === "Armatus reward and rotation"));
const catalog = Object.fromEntries(published.filter(r => r.sourceId === RESEARCH_DANTE || r.sourceId === "data:node/deimos/armatus"
    || r.rewardItemId === VESSEL_CAPILLARIES).map(r => [r.rewardItemId, true]));
const scoped = reconcileResearchDante(seeds, official.rows, official.sha256, catalog);

describe("Research Dante acquisition", () => {
    it("checks every official rotation, vendor price and difficulty yield", () => {
        auditResearchDante(scoped, official.rows, official.sha256);
        expect(scoped).toHaveLength(24);
        expect(scoped.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        for (const [suffix, listing, price] of [["dante", 1, 270], ["dante-chassis", 2, 90], ["dante-neuroptics", 3, 90],
            ["dante-systems", 4, 90], ["sanctum-simulacrum", 12, 75]] as const) {
            const offer = scoped.find(r => r.id === `route:research-dante/vendor/${suffix}`)!;
            expect(offer.context.tableId).toBe(`wiki-vendors/Research%20Dante/${listing}`);
            expect(offer.costs).toEqual([{currencyId: VESSEL_CAPILLARIES, amount: price}]);
            expect(offer.evidence).toContainEqual(expect.objectContaining({sourceRevision: "revid:2834596",
                locator: `Module:Vendors/data#Vendors[Research Dante].Offerings[${listing}]`}));
        }
        const simulacrum = scoped.find(r => r.id === "route:research-dante/vendor/sanctum-simulacrum")!;
        expect(simulacrum.evidence).toContainEqual(expect.objectContaining({locator: "Simulacrum#Patch_History",
            field: expect.stringContaining("Sanctum Simulacrum Room are also tradeable and sellable")}));
        expect(scoped.filter(r => r.rewardItemId === VESSEL_CAPILLARIES).map(r => [r.context.difficulty, r.quantityMin, r.quantityMax]))
            .toEqual([["Normal", 2, 4], ["Steel Path", 5, 7], ["Normal", 2, 4], ["Steel Path", 5, 7]]);
    });

    it("rejects altered rewards and prices", () => {
        const mutated = scoped.map(r => r.sourceId === RESEARCH_DANTE && r.context.variant === "Research Dante"
            ? { ...r, costs: [{ currencyId: VESSEL_CAPILLARIES, amount: 1 }] } : r);
        expect(() => auditResearchDante(mutated, official.rows, official.sha256)).toThrow("vendor");
    });

    it("fails closed when the published Armatus table changes", () => {
        const changed = official.rows.map(r => r.sourceId === "data:node/deimos/armatus" && r.label === "Ruvox Blueprint"
            ? { ...r, chance: .123 } : r);
        expect(() => reconcileResearchDante(seeds, changed, official.sha256, catalog)).toThrow("official reward");
    });
});
