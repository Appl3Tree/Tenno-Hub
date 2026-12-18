import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { auditRadiantVoidStormRewards, reconcileRadiantVoidStormRewards } from "./radiantVoidStormRewards";

const read = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const routes = read("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes as AcquisitionRoute[];
const rows = read("scripts/data/official-drop-rows.v1.json.gz").rows;
const definitions = JSON.parse(readFileSync("external/warframe-items/raw/Relics.json", "utf8"));

describe("Radiant Void Storm completion rewards", () => {
    it("validates every published regional reward without consuming a relic", () => {
        auditRadiantVoidStormRewards(routes, rows, definitions);
        const selected = routes.filter(r => r.sourceId.startsWith("data:transient/void-storm-")
            && r.rewardAlias.value.endsWith(" Relic (Radiant)"));
        expect(selected).toHaveLength(45);
        for (const r of selected) {
            expect(r.inputs).toEqual([]);
            expect(r.quantityMin).toBe(1);
            expect(r.quantityMax).toBe(1);
            expect(classifyRouteAvailability(r)).toBe("rotational");
            expect(r.prerequisites.some(g => g.id === "activity_void_storms")).toBe(true);
        }
    });
    it("rejects changed published rows and incorrect relic identities", () => {
        const selected = routes.find(r => r.sourceId.startsWith("data:transient/void-storm-")
            && r.rewardAlias.value.endsWith(" Relic (Radiant)"))!;
        const changed = routes.map(r => r === selected ? { ...r, rewardItemId: r.context.baseRelicId! } : r);
        expect(() => reconcileRadiantVoidStormRewards(changed, rows, definitions)).toThrow();
        expect(() => reconcileRadiantVoidStormRewards(routes,
            rows.filter((r: { sourceId: string; label: string }) => r.sourceId !== selected.sourceId || r.label !== selected.rewardAlias.value),
            definitions)).toThrow();
    });
});
