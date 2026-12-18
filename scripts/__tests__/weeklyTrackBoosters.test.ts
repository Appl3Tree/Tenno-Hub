import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { buildWeeklyTrackBoosters, normalizeWeeklyTrackBoosters, buildWeeklyTrackBoosterReviews } from "../lib/weeklyTrackBoosters";
import type { OfficialRow } from "../lib/officialDropTables";

const rows = (JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.current.v1.json.gz")).toString("utf8")) as { rows: OfficialRow[] }).rows;
describe("weekly Steel Path booster rewards", () => {
    it("preserves nine weekly slots, durations and distinct source contexts", () => {
        const routes = buildWeeklyTrackBoosters(rows, FULL_CATALOG.recordsById);
        expect(routes).toHaveLength(9);
        expect(routes.every(r => r.rewardDurationSeconds === 259200 && r.chance.kind === "known"
            && r.chance.semantics === "table-slot" && r.prerequisites.length === 2)).toBe(true);
        expect(routes.filter(r => r.chance.kind === "known" && r.chance.value === .08)).toHaveLength(6);
        expect(routes.filter(r => r.chance.kind === "known" && r.chance.value === .0714)).toHaveLength(3);
        expect(normalizeWeeklyTrackBoosters(rows).filter(r => r.handledCurated
            && r.label.startsWith("3 Day") && routes.some(x => x.sourceId === r.sourceId))).toHaveLength(9);
        expect(buildWeeklyTrackBoosterReviews(routes)).toHaveLength(9);
    });
    it("rejects changed odds and missing effect identities", () => {
        const modified = rows.map(r => r.sourceId === "data:node/duviri/endless-tier-6-hard"
            && r.label === "3 Day Affinity Booster" ? { ...r, chance: .09 } : r);
        expect(() => buildWeeklyTrackBoosters(modified, FULL_CATALOG.recordsById)).toThrow();
        expect(() => buildWeeklyTrackBoosters(rows, {})).toThrow();
    });
});
