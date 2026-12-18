import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditSyzygyTables, type SyzygyProjection } from "../lib/syzygyModTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
const read = (p: string) => JSON.parse(gunzipSync(readFileSync(p)).toString("utf8"));
const routes: AcquisitionRoute[] = read("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const rows = read("scripts/data/official-drop-rows.v1.json.gz").rows;
const entries: SyzygyProjection[] = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/syzygy-mod-table-crosswalk.v1.auto.json", "utf8")).entries;
describe("Syzygy linked mod tables", () => {
    it("preserves both source rolls and archives the eleven redundant projections", () => {
        expect(() => auditSyzygyTables(routes, rows, entries)).not.toThrow();
        expect(entries).toHaveLength(11);
        const clip = routes.filter(r => r.sourceId === "data:enemymod/syzygy-sniper-ranger" && r.rewardAlias.value === "Infected Clip");
        expect(clip).toHaveLength(2);
        expect(clip.map(r => r.chance.kind === "conditional" && r.chance.trigger.kind === "known" ? r.chance.trigger.value : null).sort()).toEqual([.05, .2]);
        expect(clip.every(r => r.availability === "unknown")).toBe(true);
    });
    it("rejects changed source fingerprints", () => {
        const changed = rows.map((r: { sourceId: string }) => r.sourceId === "data:enemymod/syzygy-sniper-ranger" ? { ...r, trigger: .9 } : r);
        expect(() => auditSyzygyTables(routes, changed, entries)).toThrow();
    });
});
