import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditGhoulWeaponDrops, buildGhoulWeaponReviews, reconcileGhoulWeaponDrops } from "../lib/ghoulWeaponDrops";

const rows = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")).rows as OfficialRow[];
const sources = ["ghoul-auger", "ghoul-devourer", "ghoul-expired", "ghoul-rictus"];
const drops = rows.filter(r => sources.some(s => r.sourceId === "data:enemydrop/" + s)
    && r.section === "Blueprint/Item Drops by Source");
const evidence = { source: "maintainer" as const, dataset: "test", confidence: "verified" as const };
const routes: AcquisitionRoute[] = drops.map((r, i) => ({
    id: "route:test-" + i, rewardItemId: "items:/Lotus/Test/" + i, sourceId: r.sourceId, sourceKind: "enemy",
    rewardAlias: { value: r.label, scope: "exact-source", sourceDataset: "test", rationale: "test", evidence },
    context: {}, quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "test" },
    inputDisposition: "unknown", inputs: [], costsDisposition: "none", costs: [],
    prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown", evidence: [evidence],
}));

describe("Ghoul weapon drops", () => {
    it("preserves the outer drop roll and marks Olympus as a permanent alternative", () => {
        const result = reconcileGhoulWeaponDrops(routes, rows);
        expect(result).toHaveLength(14);
        expect(buildGhoulWeaponReviews(result)).toHaveLength(14);
        expect(result.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(result.every(r => r.chance.kind === "conditional" && r.chance.trigger.kind === "known"
            && r.chance.trigger.value === .05)).toBe(true);
        expect(classifyRouteAvailability({ ...result[0]!, evidence: [evidence] })).toBe("unknown");
        expect(() => auditGhoulWeaponDrops(result, rows)).not.toThrow();
    });
    it("rejects changed official tables and missing routes", () => {
        expect(() => reconcileGhoulWeaponDrops(routes.slice(1), rows)).toThrow();
        expect(() => reconcileGhoulWeaponDrops(routes, rows.filter(r => r !== drops[0]))).toThrow();
    });
});
