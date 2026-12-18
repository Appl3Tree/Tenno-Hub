import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ADDITIONAL_RESOURCE_CACHE_FAMILIES, buildResourceCacheFamilyReviews, reconcileResourceCacheFamilies } from "./resourceCacheFamilies";

const snapshot = (file: string) => JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
const crosswalk = snapshot("scripts/data/acquisition-overhaul/additional-resource-cache-crosswalk.v1.auto.json.gz");
const official = snapshot("scripts/data/official-drop-rows.v1.json.gz");
const nodes = JSON.parse(readFileSync("external/warframe-items/raw/Node.json", "utf8"));
const current = snapshot("public/data/acquisition-routes.v2.auto.json.gz");

describe("additional resource caches", () => {
    it("retains all slots and recovers the four documented Neurodes quantities", () => {
        const reviewed = reconcileResourceCacheFamilies(crosswalk.previous, official.rows, official.sha256, nodes,
            ADDITIONAL_RESOURCE_CACHE_FAMILIES).routes;
        expect(reviewed).toHaveLength(121);
        expect(crosswalk.previous.filter((r: { quantityMin: number | null }) => r.quantityMin === null)).toHaveLength(4);
        expect(reviewed.every(r => r.quantityMin !== null && r.quantityMin === r.quantityMax)).toBe(true);
        expect(reviewed.filter(r => r.availability === "unknown")).toHaveLength(50);
        expect(buildResourceCacheFamilyReviews(current.acquisitionRoutes, ADDITIONAL_RESOURCE_CACHE_FAMILIES)).toHaveLength(91);
    });
    it("rejects an ambiguous quantity recovery", () => {
        const missing = crosswalk.previous.find((r: { quantityMin: number | null }) => r.quantityMin === null);
        const changed = [...official.rows, { ...official.rows.find((r: { sourceId: string; label: string }) =>
            r.sourceId === missing.sourceId && r.label === "Neurodes"), label: "2X Neurodes" }];
        expect(() => reconcileResourceCacheFamilies(crosswalk.previous, changed, official.sha256, nodes,
            ADDITIONAL_RESOURCE_CACHE_FAMILIES)).toThrow();
    });
});
