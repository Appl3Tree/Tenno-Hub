import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditHydrolystFury, buildHydrolystFuryReviews, type FuryCrosswalk } from "../lib/hydrolystFury";
import { auditBailiffFlow, buildBailiffFlowReviews } from "../lib/bailiffFlow";
import { reconcileReviewedBossModPools } from "../lib/distinctEnemyModTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
const read = (p: string) => JSON.parse(gunzipSync(readFileSync(p)).toString("utf8"));
const routes: AcquisitionRoute[] = read("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const { rows, sha256 } = read("scripts/data/official-drop-rows.v1.json.gz");
const crosswalk: FuryCrosswalk = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/hydrolyst-fury-crosswalk.v1.auto.json", "utf8"));
describe("Hydrolyst Fury and Bailiff Flow", () => {
    it("preserves distinct kill and capture outcomes and removes the duplicate projection", () => {
        expect(() => auditHydrolystFury(routes, rows, crosswalk)).not.toThrow();
        expect(routes.some(r => r.id === crosswalk.original.id)).toBe(false);
        expect(buildHydrolystFuryReviews(routes)).toHaveLength(2);
    });
    it("preserves the Flow trigger and slot separately", () => {
        const base = routes.find(r => r.sourceId === "data:enemymod/bailiff" && r.rewardAlias.value === "Flow" && r.availability === "available")!;
        const split = reconcileReviewedBossModPools([base], rows, sha256);
        expect(() => auditBailiffFlow(split, rows)).not.toThrow();
        expect(split.map(r => [r.availability, r.context.tableId?.split("/").at(-1)])).toEqual([
            ["unknown", "d13c223e3e2f1c7b9425b841aae7b837"], ["available", "f92c05cf71695913edcd0144682a28a9"],
        ]);
        const reviews = buildBailiffFlowReviews(split);
        expect(reviews).toHaveLength(2);
        expect(new Set(reviews.map(r => r.key)).size).toBe(2);
        expect(reviews.map(r => r.status).sort()).toEqual(["blocked", "in progress"]);
    });
    it("rejects changed evidence and stale crosswalks", () => {
        expect(() => auditHydrolystFury(routes, rows, { ...crosswalk, fingerprint: "stale" })).toThrow();
        const changed = rows.map((r: { sourceId: string; label: string }) => r.sourceId === "data:enemymod/eidolon-hydrolyst-special"
            && r.label === "Arcane Fury" ? { ...r, chance: .5 } : r);
        expect(() => auditHydrolystFury(routes, changed, crosswalk)).toThrow();
    });
});
