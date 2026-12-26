import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditVayHekMods, buildVayHekModReviews, reconcileVayHekMods } from "../lib/vayHekModDrops";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { reconcileReviewedBossModPools } from "../lib/distinctEnemyModTables";
const read = (p: string) => JSON.parse(gunzipSync(readFileSync(p)).toString("utf8"));
const routes: AcquisitionRoute[] = read("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const { rows, sha256 } = read("scripts/data/official-drop-rows.v1.json.gz");
const selected = routes.filter(r => r.sourceId === "data:enemymod/councilor-vay-hek" && r.availability === "available"
    && ["Cryo Rounds", "Molten Impact"].includes(r.rewardAlias.value));
const split = reconcileReviewedBossModPools(selected, rows, sha256);
describe("Vay Hek mod slots", () => {
    it("records the published slot, source trigger and access requirement", () => {
        expect(() => auditVayHekMods(split, rows)).not.toThrow();
        expect(split.filter(r => r.rewardAlias.value === "Cryo Rounds").map(r => [r.availability, r.context.tableId?.split("/").at(-1)])).toEqual([
            ["unknown", "d2f31b2d4cb7b361b49108412f93d8a9"], ["available", "c8236c669d9179f6e8f2397249addfe0"],
        ]);
        const reviews = buildVayHekModReviews(split);
        expect(reviews).toHaveLength(4);
        expect(new Set(reviews.map(r => r.key)).size).toBe(4);
        expect(reviews.filter(r => r.status === "in progress")).toHaveLength(2);
    });
    it("rejects changed source probabilities", () => {
        const altered = rows.map((r: { sourceId: string; label: string }) => r.sourceId === "data:enemymod/councilor-vay-hek"
            && r.label === "Cryo Rounds" ? { ...r, chance: .5 } : r);
        expect(() => auditVayHekMods(split, altered)).toThrow();
    });
    it("rejects ambiguous or changed route identities", () => {
        expect(() => reconcileVayHekMods([...selected, selected[0]!], rows)).toThrow();
    });
});
