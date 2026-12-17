import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditFixedOrokinCellSources, reconcileFixedOrokinCellSources } from "../lib/reconcileFixedOrokinCellSources";

function fixture() {
    const names = ["jackal", "hyena-th", "hyena-ng", "hyena-pb", "hyena-ln2", "ambulas"];
    const routes = [...names.map(name => ({
        id: name, rewardItemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell",
        sourceId: "data:resourcebyavatar/" + name, sourceKind: "enemy", context: {}, evidence: [],
        chance: { kind: "conditional", value: 0.0258, trigger: { kind: "known", value: name === "ambulas" ? 0.5 : 1 } },
    })), { id: "aggregate", rewardItemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell",
        sourceId: "data:enemyitem/hyena-pack", sourceKind: "enemy", context: {}, evidence: [],
        chance: { kind: "conditional", value: 0.0258 } }] as unknown as AcquisitionRoute[];
    const official: OfficialRow[] = names.map(name => ({ section: "Resource Drops by Source",
        sourceId: "data:resourcebyavatar/" + name, label: "Orokin Cell", chance: 0.0258, trigger: name === "ambulas" ? 0.5 : 1 }));
    return { routes, official };
}

describe("fixed Orokin Cell sources", () => {
    it("links the four Hyena members and limits Ambulas drops to deployments outside Hades", () => {
        const { routes, official } = fixture();
        const result = reconcileFixedOrokinCellSources(routes, official);
        expect(result.routes).toHaveLength(6);
        expect(result.removed[0]?.canonicalIds).toHaveLength(4);
        expect(result.routes.find(r => r.id === "ambulas")?.context.nodeId).toBeUndefined();
        expect(result.routes.find(r => r.id === "jackal")?.context.nodeId).toBe("data:node/venus/fossa");
        expect(() => auditFixedOrokinCellSources(result.routes, official)).not.toThrow();
    });
    it("rejects changed official slots and missing members", () => {
        const { routes, official } = fixture();
        official[0]!.trigger = 0.5;
        expect(() => reconcileFixedOrokinCellSources(routes, official)).toThrow();
        expect(() => reconcileFixedOrokinCellSources(routes.filter(r => r.id !== "hyena-ng"), official)).toThrow();
    });
});
