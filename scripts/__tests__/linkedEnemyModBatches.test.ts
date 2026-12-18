import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditLinkedEnemyMods, buildLinkedEnemyModReviews, type LinkedProjection } from "../lib/linkedEnemyModBatches";
import { linkOfficialModTables } from "../lib/officialModTableCrosswalk";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
const read = (p: string) => JSON.parse(gunzipSync(readFileSync(p)).toString("utf8"));
const routes: AcquisitionRoute[] = read("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const official = read("scripts/data/official-drop-rows.v1.json.gz").rows;
const rows = linkOfficialModTables(official, JSON.parse(readFileSync("external/warframe-drop-data/raw/enemyModTables.json", "utf8")));
const entries: LinkedProjection[] = read("scripts/data/acquisition-overhaul/linked-enemy-mod-crosswalk.v1.auto.json.gz").entries;
describe("linked enemy mod batches", () => {
    it("preserves both published rolls for each exact item and archives projections", () => {
        expect(entries).toHaveLength(284);
        expect(buildLinkedEnemyModReviews(routes)).toHaveLength(590);
        expect(() => auditLinkedEnemyMods(routes, rows, entries)).not.toThrow();
        expect(entries.every(e => e.targetIds.length === 2)).toBe(true);
    });
    it("rejects stale crosswalks", () => {
        expect(() => auditLinkedEnemyMods(routes, rows, [{ ...entries[0]!, fingerprint: "stale" }, ...entries.slice(1)])).toThrow();
    });
});
