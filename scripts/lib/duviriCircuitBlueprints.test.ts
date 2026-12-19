import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { auditCircuitBlueprints, reconcileCircuitBlueprints } from "./duviriCircuitBlueprints";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as { rows: OfficialRow[]; sha256: string };
describe("Normal Circuit Tier 6 blueprints", () => {
    it("retains the 29 distinct published opportunities and weekly quest access", () => {
        auditCircuitBlueprints(routes, official.rows, official.sha256);
        const slots = routes.filter(r => r.evidence.some(e => e.field === "Normal Circuit Tier 6 blueprint reward and chance"));
        expect(slots).toHaveLength(29);
        for (const route of slots) {
            expect(route.quantityMin).toBe(1);
            expect(route.quantityMax).toBe(1);
            expect(route.prerequisites).toEqual([{ kind: "quest", id: PR.DUVIRI_PARADOX }]);
            expect(route.chance).toMatchObject({ kind: "known", value: 0.0103 });
            expect(route.context.availabilityWindow).toContain("weekly");
        }
    });
    it("rejects a changed official chance or snapshot", () => {
        const rows = official.rows.map(r => r.sourceId === "data:node/duviri/endless-tier-6" && r.label === "Akbronco Blueprint"
            ? { ...r, chance: 0.5 } : r);
        expect(() => reconcileCircuitBlueprints(routes, rows, official.sha256)).toThrow();
        expect(() => reconcileCircuitBlueprints(routes, official.rows, "changed")).toThrow();
    });
});
