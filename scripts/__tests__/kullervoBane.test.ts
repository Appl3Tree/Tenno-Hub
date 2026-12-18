import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditKullervoBane, buildKullervoBaneReviews, KULLERVO_BANE, KULLERVO_HOLD, kullervoSlots,
    normalizeKullervoRows, reconcileKullervoBane } from "../lib/kullervoBane";

const rows = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")).rows as OfficialRow[];
const evidence = { source: "maintainer" as const, dataset: "test", confidence: "verified" as const };
const template: AcquisitionRoute = {
    id: "route:old", rewardItemId: KULLERVO_BANE,
    rewardAlias: { value: "4X Kullervo's Bane", scope: "exact-source", sourceDataset: "test", rationale: "test", evidence },
    sourceId: KULLERVO_HOLD, sourceKind: "mission", context: {}, quantityMin: null, quantityMax: null,
    chance: { kind: "unknown", reason: "test" }, inputDisposition: "none", inputs: [],
    costsDisposition: "none", costs: [], prerequisitesDisposition: "unknown", prerequisites: [],
    availability: "unknown", evidence: [evidence],
};

describe("Kullervo's Hold rewards", () => {
    it("pins both published distributions and rejects changes", () => {
        expect(kullervoSlots(rows).map(r => [r.mode, r.quantity])).toEqual([
            ["normal", 4], ["normal", 5], ["normal", 6], ["steel-path", 6], ["steel-path", 7], ["steel-path", 8],
        ]);
        expect(normalizeKullervoRows(rows).filter(r => r.sourceId === KULLERVO_HOLD && r.handledCurated)).toHaveLength(6);
        expect(() => kullervoSlots(rows.map(r => r.sourceId === KULLERVO_HOLD ? { ...r, chance: .1 } : r))).toThrow();
    });
    it("keeps the two six-Bane outcomes distinct and records both completion conditions", () => {
        const { routes } = reconcileKullervoBane([template], rows);
        expect(() => auditKullervoBane(routes, rows)).not.toThrow();
        expect(routes.filter(r => r.quantityMin === 6)).toHaveLength(2);
        expect(routes.every(r => classifyRouteAvailability(r) === "rotational")).toBe(true);
        expect(buildKullervoBaneReviews(routes)).toHaveLength(6);
        expect(() => reconcileKullervoBane([], rows)).toThrow();
    });
});
