import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { acquisitionRouteGroup, describeAcquisitionPrerequisite } from "../../src/components/acquisition/acquisitionPresentation";
import { auditTennoLabWarframeBlueprints, reconcileTennoLabWarframeBlueprints } from "./tennoLabWarframeBlueprints";
import snapshot from "../data/acquisition-overhaul/tenno-lab-warframe-blueprints.v1.json";
import prior from "../data/acquisition-overhaul/tenno-lab-review-migrations.v1.json";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");

describe("Tenno Lab Warframe blueprints", () => {
    it("preserves individual replication prices and research prerequisites", () => {
        auditTennoLabWarframeBlueprints(routes, recipes);
        for (const entry of snapshot.entries) {
            const lab = routes.find(r => r.rewardItemId === entry.itemId && r.sourceId === "data:clan/tenno-lab")!;
            expect(lab.costs).toEqual([{ currencyId: "currency:credits", amount: 35000 }]);
            expect(lab.prerequisites).toContainEqual({ kind: "clan-research", id: "clan_research_" + entry.page.toLowerCase() });
            expect(classifyRouteAvailability(lab)).toBe("permanent");
            expect(acquisitionRouteGroup(lab)).toBe("current");
        }
    });
    it("keeps the historical Nezha sale out of farming recommendations", () => {
        const historical = routes.find(r => r.id === "route:nezha-legacy-market-blueprint")!;
        expect(historical.costs[0]?.amount).toBe(100000);
        expect(historical.availability).toBe("retired");
        expect(classifyRouteAvailability(historical)).toBe("retired");
    });
    it("replaces prior generic research with each blueprint's prerequisite and replication price", () => {
        const reviewed = prior.migrations.flatMap(m => m.previousRoutes.map(route => AcquisitionRouteSchema.parse(route)));
        const reconciled = reconcileTennoLabWarframeBlueprints(reviewed, recipes);
        for (const entry of snapshot.entries) {
            const lab = reconciled.find(r => r.rewardItemId === entry.itemId && r.sourceId === "data:clan/tenno-lab")!;
            const gate = lab.prerequisites.find(r => r.kind === "clan-research")!;
            expect(describeAcquisitionPrerequisite(gate.id)).toBe(`${entry.page} blueprint researched in the Tenno Lab`);
            expect(lab).toMatchObject({ costs: [{ currencyId: "currency:credits", amount: 35000 }], prerequisitesDisposition: "known" });
        }
    });
    it("does not accept a research row as proof of the published replication price", () => {
        const id = snapshot.entries[0]!.itemId;
        const withoutPrice = routes.map(r => r.rewardItemId === id && r.sourceKind === "clan"
            ? { ...r, evidence: r.evidence.filter(e => e.dataset !== "Warframe Wiki: Module:Blueprints/data") } : r);
        expect(() => auditTennoLabWarframeBlueprints(withoutPrice, recipes)).toThrow(/Review pinned Tenno Lab replication: .*BansheeBlueprint/);
    });
    it("rejects a missing research route", () => {
        const id = snapshot.entries[0]!.itemId;
        expect(() => auditTennoLabWarframeBlueprints(routes.filter(r => !(r.rewardItemId === id && r.sourceKind === "clan")), recipes))
            .toThrow(/Review Tenno Lab blueprint: .*BansheeBlueprint/);
    });
});
