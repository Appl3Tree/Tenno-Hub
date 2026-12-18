import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditOrphix, buildOrphixCurrencyRewards, buildOrphixReviews, normalizeOrphixRows, ORPHIX_VENOM,
    orphixTables, reconcileOrphix } from "../lib/orphixVenom";

const rows = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")).rows as OfficialRow[];
const evidence = { source: "maintainer" as const, dataset: "test", confidence: "verified" as const };
const labels = [...new Set(rows.filter(r => r.sourceId === ORPHIX_VENOM && !/^\d+ Endo$/.test(r.label)).map(r => r.label))];
const routes: AcquisitionRoute[] = labels.flatMap((label, i) =>
    Array.from({ length: label.startsWith("Cedo") ? 1 : 2 }, (_, j) => ({
        id: "route:old-" + i + "-" + j, rewardItemId: "items:/Lotus/Test/Item" + i,
        rewardAlias: { value: label, scope: "exact-source" as const, sourceDataset: "test", rationale: "test", evidence },
        sourceId: ORPHIX_VENOM, sourceKind: "mission" as const, context: {}, quantityMin: null, quantityMax: null,
        chance: { kind: "unknown" as const, reason: "test" }, inputDisposition: "unknown" as const, inputs: [],
        costsDisposition: "none" as const, costs: [], prerequisitesDisposition: "unknown" as const,
        prerequisites: [], availability: "unknown" as const, evidence: [evidence],
    })));

describe("Orphix Venom distributions", () => {
    it("preserves distinct tables and rejects changed evidence", () => {
        expect(orphixTables(rows).map(t => t.count)).toEqual([1, 3, 1]);
        expect(normalizeOrphixRows(rows).filter(r => r.handledCurated)).toHaveLength(92);
        const changed = rows.map(r => r.sourceId === ORPHIX_VENOM && r.label === "Cedo Barrel" ? { ...r, chance: .1 } : r);
        expect(() => orphixTables(changed)).toThrow();
    });
    it("keeps historical items and currency out of current recommendations", () => {
        const result = reconcileOrphix(routes, rows);
        expect(result.routes).toHaveLength(48);
        expect(result.routes.every(r => classifyRouteAvailability(r) === "currently-inaccessible")).toBe(true);
        expect(buildOrphixReviews(result.routes)).toHaveLength(48);
        expect(buildOrphixCurrencyRewards(rows).rewards).toHaveLength(8);
        expect(buildOrphixCurrencyRewards([]).rewards).toHaveLength(0);
        expect(() => auditOrphix(result.routes, rows, result.removed)).not.toThrow();
    });
});
