import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditProfitTakerPhase3, profitTakerPhase3Rows, PROFIT_TAKER_PHASE3 } from "../lib/profitTakerPhase3";

const read = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const rows = (read("scripts/data/official-drop-rows.v1.json.gz") as { rows: OfficialRow[] }).rows;
const routes = (read("public/data/acquisition-routes.v2.auto.json.gz") as { acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;

describe("Profit-Taker Phase 3", () => {
    it("checks all first and subsequent completion slots and direct radiant rewards", () => {
        expect(profitTakerPhase3Rows(rows, FULL_CATALOG.recordsById).size).toBe(10);
        expect(() => auditProfitTakerPhase3(routes, rows, FULL_CATALOG.recordsById)).not.toThrow();
        const radiant = routes.filter(r => r.sourceId === PROFIT_TAKER_PHASE3 && r.context.refinement === "radiant");
        expect(radiant).toHaveLength(2);
        expect(radiant.every(r => !r.inputs.length && !r.context.baseRelicId && r.costsDisposition === "none")).toBe(true);
    });
    it("rejects changed official chances and fabricated relic inputs", () => {
        const changed = rows.map(r => r.sourceId === "data:bounty/solaris/first-completion" ? { ...r, chance: .5 } : r);
        expect(() => profitTakerPhase3Rows(changed, FULL_CATALOG.recordsById)).toThrow();
        const altered = routes.map(r => r.sourceId === PROFIT_TAKER_PHASE3 && r.context.refinement === "radiant"
            ? { ...r, inputs: [{ itemId: r.rewardItemId, count: 1 }] } : r);
        expect(() => auditProfitTakerPhase3(altered, rows, FULL_CATALOG.recordsById)).toThrow();
    });
});
