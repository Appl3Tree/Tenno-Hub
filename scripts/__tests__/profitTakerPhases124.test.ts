import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditProfitTakerPhases124, profitTakerSource } from "../lib/profitTakerPhases124";

const read = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const rows = (read("scripts/data/official-drop-rows.v1.json.gz") as { rows: OfficialRow[] }).rows;
const routes = (read("public/data/acquisition-routes.v2.auto.json.gz") as { acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;

describe("Profit-Taker phase tables", () => {
    it("checks all published slots and direct radiant rewards", () => {
        expect(() => auditProfitTakerPhases124(routes, rows)).not.toThrow();
        const radiant = routes.filter(r => [1, 2, 4].some(p => r.sourceId === profitTakerSource(p))
            && r.context.refinement === "radiant" && r.evidence.some(e => e.field === "Profit-Taker phase reward table"));
        expect(radiant).toHaveLength(6);
        expect(radiant.every(r => !r.inputs.length && !r.context.baseRelicId && r.costsDisposition === "none")).toBe(true);
    });
    it("rejects missing slots and unsupported refinement inputs", () => {
        expect(() => auditProfitTakerPhases124(routes, rows.filter(r => r.sourceId !== profitTakerSource(1)))).toThrow();
        const altered = routes.map(r => r.sourceId === profitTakerSource(2) && r.context.refinement === "radiant"
            ? { ...r, inputs: [{ itemId: r.rewardItemId, count: 1 }] } : r);
        expect(() => auditProfitTakerPhases124(altered, rows)).toThrow();
    });
});
