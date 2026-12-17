import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import { publishedRelicMissionGates } from "../lib/buildFarmingRouteAccess";

function route(region: string): AcquisitionRoute {
    const sourceId = "data:node/" + region + "/example";
    return { rewardItemId: "items:/Lotus/Types/Game/Projections/Test", sourceId, sourceKind: "mission",
        context: { nodeId: sourceId, isEvent: false, gameMode: "Survival" },
        evidence: [{ source: "official", recordKey: "Missions" }] } as AcquisitionRoute;
}
describe("published relic mission gates", () => {
    it("uses the corresponding tracked region unlock", () => {
        expect(publishedRelicMissionGates(route("earth"))).toEqual([]);
        expect(publishedRelicMissionGates(route("jupiter"))).toEqual([PR.JUNCTION_CERES_JUPITER]);
        expect(publishedRelicMissionGates(route("fornax"))).toEqual([PR.TAU_QUEST]);
    });
    it("does not infer gates for events, unknown regions, or unverified rows", () => {
        const example = route("earth");
        expect(publishedRelicMissionGates({ ...example, context: { ...example.context, isEvent: true } })).toBeUndefined();
        expect(publishedRelicMissionGates({ ...example, evidence: [] })).toBeUndefined();
        expect(publishedRelicMissionGates({ ...example, context: { ...example.context, gameMode: "Skirmish" } })).toBeUndefined();
        expect(publishedRelicMissionGates(route("unknown"))).toBeUndefined();
    });
});
