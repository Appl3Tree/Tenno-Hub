import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditResearchDante, reconcileResearchDante, RESEARCH_DANTE, VESSEL_CAPILLARIES } from "../lib/reconcileResearchDante";
import type { OfficialRow } from "../lib/officialDropTables";

const readRoutes = (bytes: Buffer) => (JSON.parse(gunzipSync(bytes).toString("utf8")) as { acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const published = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as { rows: OfficialRow[]; sha256: string };

describe("Research Dante acquisition", () => {
    it("checks every official rotation, vendor price and difficulty yield", () => {
        expect(() => auditResearchDante(published, official.rows, official.sha256)).not.toThrow();
        const scoped = published.filter(r => r.id.startsWith("route:research-dante/")
            || r.evidence.some(e => e.field === "Armatus reward and rotation")
            || r.sourceId === RESEARCH_DANTE && r.context.variant === "Research Dante");
        expect(scoped).toHaveLength(24);
        expect(scoped.filter(r => r.context.availabilityWindow === "One-time access unlock").map(classifyRouteAvailability)).toEqual(["unknown"]);
        expect(scoped.filter(r => !r.context.availabilityWindow).every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(scoped.filter(r => r.rewardItemId === VESSEL_CAPILLARIES).map(r => [r.context.difficulty, r.quantityMin, r.quantityMax]))
            .toEqual([["Normal", 2, 4], ["Steel Path", 5, 7], ["Normal", 2, 4], ["Steel Path", 5, 7]]);
    });

    it("rejects altered rewards and prices", () => {
        const mutated = published.map(r => r.sourceId === RESEARCH_DANTE && r.context.variant === "Research Dante"
            ? { ...r, costs: [{ currencyId: VESSEL_CAPILLARIES, amount: 1 }] } : r);
        expect(() => auditResearchDante(mutated, official.rows, official.sha256)).toThrow("vendor");
    });

    it("fails closed when the published Armatus table changes", () => {
        const changed = official.rows.map(r => r.sourceId === "data:node/deimos/armatus" && r.label === "Ruvox Blueprint"
            ? { ...r, chance: .123 } : r);
        const catalog = new Proxy({}, { get: () => true });
        expect(() => reconcileResearchDante(published, changed, official.sha256, catalog)).toThrow("official reward");
    });
});
