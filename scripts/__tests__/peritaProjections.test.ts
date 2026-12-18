import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditPeritaProjections, reconcilePeritaProjections, type PeritaProjection } from "../lib/peritaProjections";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const gzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const routes: AcquisitionRoute[] = gzip("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const official = gzip("scripts/data/official-drop-rows.v1.json.gz");
const crosswalk: { entries: PeritaProjection[]; officialSha256: string } =
    JSON.parse(readFileSync("scripts/data/acquisition-overhaul/perita-projection-crosswalk.v1.auto.json", "utf8"));

describe("Perita mission projection reconciliation", () => {
    it("preserves every distinct published slot and archives the 40 superseded projections", () => {
        expect(crosswalk.officialSha256).toBe(official.sha256);
        expect(crosswalk.entries).toHaveLength(40);
        expect(() => auditPeritaProjections(crosswalk.entries, routes, official.rows)).not.toThrow();
        const originals = crosswalk.entries.map(e => e.original);
        const result = reconcilePeritaProjections([...routes, ...originals], official.rows);
        expect(result.removed).toEqual(crosswalk.entries);
        expect(result.routes).toHaveLength(routes.length);
    });
    it("rejects a changed published chance and retains unmatched projections", () => {
        const entry = crosswalk.entries[0]!;
        const row = official.rows.find((r: { sourceId: string; label: string; rotation?: string }) =>
            r.sourceId === entry.original.sourceId && r.label === entry.original.rewardAlias.value
            && r.rotation === entry.original.context.rotation);
        const altered = official.rows.map((r: unknown) => r === row ? { ...row, chance: 0.9999 } : r);
        expect(() => auditPeritaProjections(crosswalk.entries, routes, altered)).toThrow();
        expect(reconcilePeritaProjections([entry.original], altered).removed).toHaveLength(0);
    });
});
