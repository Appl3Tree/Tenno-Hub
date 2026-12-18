import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditDistinctEnemyModTables, buildDistinctEnemyModReviews } from "../lib/distinctEnemyModTables";
import { linkOfficialModTables } from "../lib/officialModTableCrosswalk";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
const read = (p: string) => JSON.parse(gunzipSync(readFileSync(p)).toString("utf8"));
const routes: AcquisitionRoute[] = read("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const rows = linkOfficialModTables(read("scripts/data/official-drop-rows.v1.json.gz").rows, JSON.parse(readFileSync("external/warframe-drop-data/raw/enemyModTables.json", "utf8")));
describe("distinct enemy mod distributions", () => {
    it("retains all exact published slots with unknown variant access", () => {
        expect(() => auditDistinctEnemyModTables(routes, rows)).not.toThrow();
        const reviews = buildDistinctEnemyModReviews(routes);
        expect(reviews.length).toBeGreaterThan(40);
        expect(reviews.every(r => r.status === "in progress")).toBe(true);
    });
    it("rejects changed full-table fingerprints", () => {
        const changed = rows.map(r => r.sourceId === "data:enemymod/orm-tech" ? { ...r, tableFingerprint: "changed" } : r);
        expect(() => auditDistinctEnemyModTables(routes, changed)).toThrow();
    });
});
