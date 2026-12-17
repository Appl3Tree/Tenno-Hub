import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { reconcileOfficialRelicLocations, officialRelicRouteKey, officialRelicRowKey, removeCircularRelicMissionInputs } from "../lib/officialRelicAcquisition";

const official = { id: "official", rewardItemId: "items:relic", sourceId: "data:node/test", sourceKind: "mission",
    context: { nodeId: "data:node/test", rotation: "A", gameMode: "Defense", isEvent: false },
    rewardAlias: { value: "Lith A1 Relic" }, chance: { kind: "known", value: 0.2, semantics: "table-slot" },
    evidence: [{ source: "official", dataset: "test", confidence: "verified" }] } as unknown as AcquisitionRoute;
const existing = { ...official, id: "existing", context: { ...official.context, tableId: "relic-location/example",
    baseRelicId: "items:relic", refinement: "intact" }, chance: { kind: "unknown", reason: "test" } } as AcquisitionRoute;

describe("official relic location reconciliation", () => {
    it("updates one exact location instead of adding a second opportunity", () => {
        const result = reconcileOfficialRelicLocations([existing], [official]);
        expect(result.additions).toHaveLength(0);
        expect(result.routes[0]).toMatchObject({ id: "existing", chance: official.chance, quantityMin: 1 });
        expect(result.accepted).toEqual([official]);
        expect(officialRelicRouteKey(official)).toBe(officialRelicRowKey({ sourceId: official.sourceId,
            label: "Lith A1 Relic", rotation: "A", gameMode: "Defense", isEvent: false, chance: 0.2 }));
    });
    it("merges an official relic into the existing mission reward table", () => {
        const mission = { ...existing, context: { ...existing.context, tableId: "missionRewards/Eris Mortem/Akkad/C" } };
        const result = reconcileOfficialRelicLocations([mission], [official]);
        expect(result.additions).toEqual([]);
        expect(result.routes[0]).toMatchObject({ id: "existing", chance: official.chance });
        expect(result.routes[0]!.evidence).toEqual(official.evidence);
    });
    it("keeps distinct rotations and withholds ambiguous matches", () => {
        const other = { ...existing, id: "other", context: { ...existing.context, rotation: "B" } };
        expect(reconcileOfficialRelicLocations([other], [official]).additions).toEqual([official]);
        const ambiguous = reconcileOfficialRelicLocations([existing, { ...existing, id: "duplicate" }], [official]);
        expect(ambiguous.ambiguous).toEqual(["official"]);
        expect(ambiguous.accepted).toEqual([]);
        expect(ambiguous.additions).toEqual([]);
    });
});


it("removes self-inputs from mission relic rewards without removing other costs", () => {
    const circular = { ...existing, inputs: [{ itemId: "items:relic", count: 1 }], inputDisposition: "known" } as AcquisitionRoute;
    const result = removeCircularRelicMissionInputs([circular])[0]!;
    expect(result.inputs).toEqual([]);
    expect(result.inputDisposition).toBe("unknown");
    const verified = { ...circular, evidence: [{ source: "official", dataset: "test", recordKey: "Missions", confidence: "verified" }] } as AcquisitionRoute;
    expect(removeCircularRelicMissionInputs([verified])[0]!.inputDisposition).toBe("none");
    const other = { ...circular, inputs: [...circular.inputs, { itemId: "items:other", count: 2 }] } as AcquisitionRoute;
    expect(removeCircularRelicMissionInputs([other])[0]).toMatchObject({
        inputs: [{ itemId: "items:other", count: 2 }], inputDisposition: "partially-known",
    });
    const opening = { ...circular, sourceKind: "relic" } as AcquisitionRoute;
    expect(removeCircularRelicMissionInputs([opening])[0]).toBe(opening);
});
