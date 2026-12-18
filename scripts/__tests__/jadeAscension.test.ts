import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditJadeAscension, reconcileJadeAscension, type JadeProjection } from "../lib/jadeAscension";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const gzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const routes: AcquisitionRoute[] = gzip("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const official = gzip("scripts/data/official-drop-rows.v1.json.gz");
const crosswalk: { entries: JadeProjection[]; officialSha256: string } =
    JSON.parse(readFileSync("scripts/data/acquisition-overhaul/jade-projection-crosswalk.v1.auto.json", "utf8"));

describe("Jade Ascension and Ordis exchanges", () => {
    it("preserves the three mission slots and adds four exact-price exchanges", () => {
        expect(crosswalk.officialSha256).toBe(official.sha256);
        expect(() => auditJadeAscension(crosswalk.entries, routes, official.rows)).not.toThrow();
        const exchanges = routes.filter(r => r.sourceId === "data:vendor/earth/ordis/vestigial-motes");
        expect(exchanges.map(r => r.costs[0]?.amount).sort((a, b) => Number(a) - Number(b))).toEqual([150, 150, 150, 450]);
        expect(exchanges.every(r => r.availability === "available" && r.prerequisites.some(p => p.id === "quest_jade_shadows"))).toBe(true);
        const result = reconcileJadeAscension([...routes, ...crosswalk.entries.map(e => e.original)], official.rows);
        expect(result.removed).toEqual(crosswalk.entries);
    });
    it("rejects changed official evidence", () => {
        const first = crosswalk.entries[0]!;
        const altered = official.rows.map((r: { sourceId: string; label: string; chance: number }) =>
            r.sourceId === first.original.sourceId && r.label === first.original.rewardAlias.value ? { ...r, chance: 0.5 } : r);
        expect(() => auditJadeAscension(crosswalk.entries, routes, altered)).toThrow();
    });
});
