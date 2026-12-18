import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildRailjackBattleEnemyReviews, reconcileRailjackBattleEnemyDrops } from "./railjackBattleModEnemyDrops";

const snapshot = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const crosswalk = snapshot("scripts/data/acquisition-overhaul/railjack-battle-enemy-crosswalk.v1.auto.json.gz");
const official = snapshot("scripts/data/official-drop-rows.v1.json.gz");
const wiki = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/railjack-battle-mod-wiki-tables.v1.json", "utf8"));
const current = snapshot("public/data/acquisition-routes.v2.auto.json.gz");

describe("Railjack Battle mod enemy drops", () => {
    it("keeps independent triggers and separates corroborated sources from ambiguous variants", () => {
        const result = reconcileRailjackBattleEnemyDrops(crosswalk.previous, official.rows, wiki, official.sha256);
        expect(result.routes).toHaveLength(113);
        expect(result.supported).toBe(42);
        expect(result.routes.every(r => r.quantityMin === 1 && r.quantityMax === 1
            && r.chance.kind === "conditional" && r.chance.trigger.kind === "known" && r.chance.trigger.value === .15)).toBe(true);
        expect(result.routes.filter(r => classifyRouteAvailability(r) === "permanent")).toHaveLength(42);
        expect(result.routes.filter(r => classifyRouteAvailability(r) === "unknown")).toHaveLength(71);
        expect(buildRailjackBattleEnemyReviews(current.acquisitionRoutes)).toHaveLength(110);
    });
    it("rejects a changed official trigger", () => {
        const first = crosswalk.previous[0];
        const altered = official.rows.map((r: { sourceId: string; label: string }) =>
            r.sourceId === first.sourceId && r.label === first.rewardAlias.value ? { ...r, trigger: .5 } : r);
        expect(() => reconcileRailjackBattleEnemyDrops(crosswalk.previous, altered, wiki, official.sha256)).toThrow();
    });
});
