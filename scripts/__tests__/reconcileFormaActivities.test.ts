import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildSalvageJunctionTaskRoute } from "../lib/salvageJunctionTaskRoute";
import { FORMA_ID } from "../lib/reconcileFormaMarket";
import { ARCHON_FORMA_SOURCE, BARO_FORMA_SOURCE, reconcileFormaActivities } from "../lib/reconcileFormaActivities";
import type { OfficialRow } from "../lib/officialDropTables";

const specs = [
    ["data:additionalitembyavatar/void-surplus", "Additional Item Drops by Source", "2X Forma", 0.1],
    ["data:node/earth/cervantes-caches", "Missions", "Forma", 0.005],
    ["data:sortie", "Sorties", "Forma", 0.025],
    ["data:transient/the-icebind-frozen-chests", "Dynamic Location Rewards", "Forma", 0.1688],
] as const;
const routes = specs.map(([sourceId, , , chance], index) => ({ ...buildSalvageJunctionTaskRoute(), id: "test:" + index,
    rewardItemId: FORMA_ID, sourceId, sourceKind: "mission" as const, context: index === 1 ? { rotation: "C", isEvent: false } : {},
    quantityMin: index === 0 ? 2 : null, quantityMax: index === 0 ? 2 : null,
    chance: { kind: "known" as const, value: chance, semantics: "table-slot" as const }, inputs: [], costs: [] }));
const official: OfficialRow[] = specs.map(([sourceId, section, label, chance]) => ({ sourceId, section, label, chance,
    ...(sourceId.includes("cervantes") ? { rotation: "C" } : {}) }));

describe("Forma activity rewards", () => {
    it("records the purchased Baro roll and the weekly Archon bundle", () => {
        const result = reconcileFormaActivities(routes, official, "test");
        const baro = result.find(r => r.sourceId === BARO_FORMA_SOURCE);
        expect(baro?.costs).toEqual([{ currencyId: "currency:credits", amount: 50000 }]);
        expect(baro?.quantityMin).toBe(2);
        expect(classifyRouteAvailability(baro!)).toBe("rotational");
        const archon = result.find(r => r.sourceId === ARCHON_FORMA_SOURCE);
        expect(archon?.quantityMin).toBe(3);
        expect(archon?.chance).toMatchObject({ value: 0.025 });
        expect(classifyRouteAvailability(archon!)).toBe("rotational");
    });
    it("retains cache and progression gates and rejects changed tables", () => {
        const result = reconcileFormaActivities(routes, official, "test");
        expect(result[1]?.context.rotation).toBe("C");
        expect(result[2]?.prerequisites.some(p => p.id === "mastery_rank_5")).toBe(true);
        expect(result[3]?.prerequisites.some(p => p.id === "quest_whispers_in_the_walls")).toBe(true);
        expect(() => reconcileFormaActivities(routes, official.slice(1), "test")).toThrow();
    });
});
