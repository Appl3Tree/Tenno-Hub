import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditRaptorRegionalResources, buildRaptorRegionalResources, reconcileRaptorSensorSources } from "../lib/raptorRegionalResources";
import pools from "../data/region-resource-pools.v1.json";

const names = ["raptor-ns", "raptor-mt", "raptor-rv"];
const rows: OfficialRow[] = names.flatMap(name => ["Region Resource", "Neural Sensors"].map(label => ({
    sourceId: "data:resourcebyavatar/" + name, section: "Resource Drops by Source", label, chance: .5, trigger: .1,
})));
const catalog = Object.fromEntries(Object.values(pools.ids).map(path => ["items:/Lotus/Types/" + path, {}]));
const sensors = names.map(name => ({ id: "route:" + name, sourceId: "data:resourcebyavatar/" + name,
    rewardItemId: "items:/Lotus/Types/Items/MiscItems/NeuralSensor", sourceKind: "enemy", context: {}, evidence: [],
    chance: { kind: "conditional", value: .5, trigger: { kind: "known", value: .1 } },
}) as unknown as AcquisitionRoute);

describe("Raptor regional resources", () => {
    it("keeps each named variant and its independent outer roll", () => {
        const regional = buildRaptorRegionalResources(rows, catalog);
        const direct = reconcileRaptorSensorSources(sensors, rows);
        expect(regional).toHaveLength(12);
        expect(new Set(regional.map(r => r.sourceId)).size).toBe(3);
        expect(regional.every(r => r.context.nodeId === "data:node/europa/naamah" && r.chance.kind === "conditional"
            && r.chance.trigger.kind === "known" && r.chance.trigger.value === .1)).toBe(true);
        expect(direct.every(r => r.availability === "available" && r.quantityMin === 1)).toBe(true);
        expect(() => auditRaptorRegionalResources([...regional, ...direct], rows, catalog)).not.toThrow();
    });
    it("rejects changes to the published table or missing direct variants", () => {
        expect(() => buildRaptorRegionalResources(rows.slice(1), catalog)).toThrow("Review Raptor");
        expect(() => reconcileRaptorSensorSources(sensors.slice(1), rows)).toThrow("Missing Raptor");
    });
});
