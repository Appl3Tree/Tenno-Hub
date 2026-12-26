import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { reconcileOrokinCellEnemyViews } from "../lib/reconcileOrokinCellEnemyViews";

function fixture() {
    const routes: AcquisitionRoute[] = [];
    const official: OfficialRow[] = [];
    for (let i = 0; i < 17; i++) {
        const sourceId = "data:enemydrop/enemy-" + i;
        const canonical = "data:resourcebyavatar/enemy-" + i;
        const common = { rewardItemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell", sourceKind: "enemy" };
        routes.push({ ...common, id: "view-" + i, sourceId, context: { enemyId: sourceId, tableId: "json/Skins.json" },
            chance: { kind: "unknown", reason: "Unknown view" } } as AcquisitionRoute);
        routes.push({ ...common, id: "canonical-" + i, sourceId: canonical, context: { enemyId: canonical },
            chance: { kind: "conditional", value: .0258, semantics: "table-slot", condition: "Resource roll",
                trigger: { kind: "known", value: .5, semantics: "independent-roll" } } } as AcquisitionRoute);
        official.push({ section: "Resource Drops by Source", sourceId: canonical, label: "Orokin Cell", chance: .0258, trigger: .5 });
    }
    return { routes, official };
}

describe("Orokin Cell enemy view reconciliation", () => {
    it("retains canonical drops and records every removed view", () => {
        const { routes, official } = fixture();
        const result = reconcileOrokinCellEnemyViews(routes, official);
        expect(result.routes).toHaveLength(17);
        expect(result.crosswalk).toHaveLength(17);
        expect(result.crosswalk[0]!.canonicalIds[0]).toMatch(/^canonical-/);
    });
    it("does not map a direct Cell view onto the regional slot of the same boss table", () => {
        const { routes, official } = fixture();
        const direct = routes[1]!;
        const regionalId = "route:regional-boss-resource/abc/regional";
        routes.push({ ...direct, id: regionalId, context: { ...direct.context, variant: "Regional Orokin Cell slot",
            tableId: `official/Resource Drops by Source/${direct.sourceId}` }, chance: { kind: "conditional", value: .01958142,
                semantics: "table-slot", condition: "Regional selection", trigger: { kind: "known", value: .5, semantics: "independent-roll" } } });
        const result = reconcileOrokinCellEnemyViews(routes, official);
        expect(result.crosswalk.find(entry => entry.originalId === "view-0")?.canonicalIds).toEqual([direct.id]);
        expect(result.routes.some(route => route.id === regionalId)).toBe(true);
    });
    it("rejects a changed official trigger or missing canonical source", () => {
        const { routes, official } = fixture();
        official[0]!.trigger = 1;
        expect(() => reconcileOrokinCellEnemyViews(routes, official)).toThrow("Review Orokin Cell enemy view");
        expect(() => reconcileOrokinCellEnemyViews(routes.slice(0, -1), official)).toThrow();
    });
});
