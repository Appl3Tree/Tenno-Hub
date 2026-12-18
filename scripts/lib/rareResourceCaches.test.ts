import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { RARE_RESOURCE_CACHE_FAMILIES, buildResourceCacheFamilyReviews, reconcileRareResourceCaches } from "./resourceCacheFamilies";

const snapshot = (file: string) => JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
const crosswalk = snapshot("scripts/data/acquisition-overhaul/rare-resource-cache-crosswalk.v1.auto.json.gz");
const official = snapshot("scripts/data/official-drop-rows.v1.json.gz");
const nodes = JSON.parse(readFileSync("external/warframe-items/raw/Node.json", "utf8"));
const current = snapshot("public/data/acquisition-routes.v2.auto.json.gz");

describe("rare resource caches", () => {
    it("preserves published slots, recovers quantities and removes only redundant projections", () => {
        const result = reconcileRareResourceCaches(crosswalk.previous, official.rows, official.sha256, nodes);
        expect(crosswalk.previous).toHaveLength(94);
        expect(result.routes).toHaveLength(91);
        expect(result.removed).toEqual(crosswalk.removed);
        expect(result.removed).toHaveLength(3);
        expect(crosswalk.previous.filter((r: { quantityMin: number | null }) => r.quantityMin === null)).toHaveLength(46);
        expect(result.routes.every(r => r.quantityMin !== null && r.quantityMin === r.quantityMax)).toBe(true);
        expect(buildResourceCacheFamilyReviews(current.acquisitionRoutes, RARE_RESOURCE_CACHE_FAMILIES)).toHaveLength(68);
    });
    it("rejects missing official replacement slots", () => {
        const changed = official.rows.filter((r: { label: string }) => r.label !== "3X Gallium");
        expect(() => reconcileRareResourceCaches(crosswalk.previous, changed, official.sha256, nodes)).toThrow();
    });
});
