import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { TIMED_BOOSTER_EFFECTS } from "../../src/domain/items/timedBoosterEffects";
import { buildWeeklyTrackBoosters, normalizeWeeklyTrackBoosters, buildWeeklyTrackBoosterReviews } from "../lib/weeklyTrackBoosters";
import type { OfficialRow } from "../lib/officialDropTables";

const { rows }: { rows: OfficialRow[] } = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.current.v1.json.gz")).toString("utf8"));
const catalog = Object.fromEntries(TIMED_BOOSTER_EFFECTS.map(effect => [`items:${effect.path}`, true]));
describe("weekly Steel Path booster rewards", () => {
    it("preserves nine weekly slots, durations and distinct source contexts", () => {
        const routes = buildWeeklyTrackBoosters(rows, catalog);
        expect(routes).toHaveLength(9);
        expect(routes.every(r => r.rewardDurationSeconds === 259200 && r.chance.kind === "known"
            && r.chance.semantics === "table-slot" && r.prerequisites.length === 2)).toBe(true);
        for (const tier of [6, 7]) {
            const tierSource = `data:node/duviri/endless-tier-${tier}${tier === 6 ? "-hard" : ""}`;
            const circuit = routes.filter(r => r.sourceId === tierSource);
            expect(circuit).toHaveLength(3);
            for (const route of circuit) {
                expect(route.chance).toEqual({kind: "known", value: .08, semantics: "table-slot"});
                expect(route.rewardDurationSeconds).toBe(3 * 86400);
                expect(route.repeatability).toBe("weekly");
                expect(route.prerequisites).toContainEqual({kind: "steel-path", id: "activity_circuit_steel_path"});
                expect(route.evidence).toContainEqual(expect.objectContaining({source: "official",
                    field: `Duviri/Endless: Tier ${tier} (Hard) | ${route.rewardAlias.value} — Rare (8.00%)`}));
            }
        }
        expect(routes.filter(r => r.chance.kind === "known" && r.chance.value === .0714)).toHaveLength(3);
        expect(normalizeWeeklyTrackBoosters(rows).filter(r => r.handledCurated
            && r.label.startsWith("3 Day") && routes.some(x => x.sourceId === r.sourceId))).toHaveLength(9);
        expect(buildWeeklyTrackBoosterReviews(routes)).toHaveLength(9);
    });
    it("rejects changed odds and missing effect identities", () => {
        const modified = rows.map(r => r.sourceId === "data:node/duviri/endless-tier-6-hard"
            && r.label === "3 Day Affinity Booster" ? { ...r, chance: .09 } : r);
        expect(() => buildWeeklyTrackBoosters(modified, catalog)).toThrow("Review weekly booster table");
        expect(() => buildWeeklyTrackBoosters(rows, {})).toThrow();
    });
});
