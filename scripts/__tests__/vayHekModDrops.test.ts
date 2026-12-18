import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditVayHekMods, buildVayHekModReviews, reconcileVayHekMods } from "../lib/vayHekModDrops";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
const read = (p: string) => JSON.parse(gunzipSync(readFileSync(p)).toString("utf8"));
const routes: AcquisitionRoute[] = read("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const rows = read("scripts/data/official-drop-rows.v1.json.gz").rows;
const selected = routes.filter(r => r.sourceId === "data:enemymod/councilor-vay-hek" && ["Cryo Rounds", "Molten Impact"].includes(r.rewardAlias.value));
describe("Vay Hek mod slots", () => {
    it("records the published slot, source trigger and access requirement", () => {
        expect(() => auditVayHekMods(routes, rows)).not.toThrow();
        expect(selected).toHaveLength(2);
        expect(buildVayHekModReviews(routes)).toHaveLength(2);
    });
    it("rejects changed source probabilities", () => {
        const altered = rows.map((r: { sourceId: string; label: string }) => r.sourceId === "data:enemymod/councilor-vay-hek"
            && r.label === "Cryo Rounds" ? { ...r, chance: .5 } : r);
        expect(() => auditVayHekMods(routes, altered)).toThrow();
    });
    it("rejects ambiguous or changed route identities", () => {
        expect(() => reconcileVayHekMods([...selected, selected[0]!], rows)).toThrow();
    });
});
