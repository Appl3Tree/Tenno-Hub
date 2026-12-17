import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditQuestBossCellSources, reconcileQuestBossCellSources } from "../lib/reconcileQuestBossCellSources";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

function fixture() {
    const names = ["councilor-vay-hek", "jordas-golem", "mutalist-alad-v", "j3-jordas-golem"];
    const routes = names.map(name => ({ id: name, rewardItemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell",
        sourceId: "data:resourcebyavatar/" + name, sourceKind: "enemy", context: {}, evidence: [],
        chance: { kind: "conditional", value: 0.0258, trigger: { kind: "known", value: 1 } } })) as unknown as AcquisitionRoute[];
    const official: OfficialRow[] = names.map(name => ({ section: "Resource Drops by Source",
        sourceId: "data:resourcebyavatar/" + name, label: "Orokin Cell", chance: 0.0258, trigger: 1 }));
    return { routes, official };
}
describe("quest boss Cell sources", () => {
    it("separates the retired trial and records quest and mastery gates", () => {
        const { routes, official } = fixture();
        const result = reconcileQuestBossCellSources(routes, official);
        expect(result[0]?.prerequisites.some(g => g.id === "mastery_rank_5")).toBe(true);
        expect(classifyRouteAvailability(result[3]!)).toBe("retired");
        expect(() => auditQuestBossCellSources(result, official)).not.toThrow();
    });
    it("rejects changed source tables", () => {
        const { routes, official } = fixture();
        official[1]!.trigger = 0.5;
        expect(() => reconcileQuestBossCellSources(routes, official)).toThrow();
    });
});
