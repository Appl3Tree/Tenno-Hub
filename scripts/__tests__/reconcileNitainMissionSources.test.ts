import { describe, expect, it } from "vitest";
import { reconcileNitainMissionSources } from "../lib/reconcileNitainMissionSources";
import { NITAIN_ID } from "../lib/nitainCredOffering";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";

const caches = ["mercury/terminus", "venus/ishtar", "mars/gradivus", "jupiter/adrastea", "jupiter/carpo", "saturn/calypso",
    "pluto/cypress", "ceres/thon", "ceres/ker", "sedna/rusalka", "void/stribog", "void/marduk", "lua/plato", "kuva-fortress/dakata"];
function fixture() {
    const base = { rewardItemId: NITAIN_ID, sourceKind: "mission", context: {}, quantityMin: null, quantityMax: null,
        costs: [], inputs: [], prerequisites: [], evidence: [], chance: { kind: "known", value: 0.02, semantics: "table-slot" } };
    const routes = caches.map(key => ({ ...base, id: key, sourceId: "data:node/" + key + "-caches" }));
    const official = routes.map(r => ({ section: "Missions", sourceId: r.sourceId, label: "Nitain Extract", rotation: "C", chance: 0.02 }));
    for (const tier of ["15-25", "40-50"]) for (const stage of ["Stage 4 of 5", "Final Stage"]) {
        const sourceId = "data:bounty/cetus/level-" + tier + "-ghoul-bounty";
        routes.push({ ...base, id: tier + stage, sourceId, context: { stageLabel: stage } });
        official.push({ section: "Cetus Bounty Rewards", sourceId, label: "Nitain Extract", rotation: "A", chance: 0.02, stage } as typeof official[number]);
    }
    for (const name of ["mission", "endurance"]) {
        const sourceId = "data:transient/hallowed-flame-" + name + "-caches";
        routes.push({ ...base, id: name, sourceId });
        official.push({ section: "Dynamic Location Rewards", sourceId, label: "Nitain Extract", rotation: "C", chance: 0.02 });
    }
    for (const key of ["mercury/neruda", "saturn/pallene", "uranus/portia", "neptune/thalassa", "neptune/halimede", "pluto/charon", "sedna/phithale"]) {
        const sourceId = "data:node/" + key + "-caches";
        routes.push({ ...base, id: key, sourceId, context: { isEvent: true } });
        official.push({ section: "Missions", sourceId, label: "Nitain Extract", rotation: "C", chance: 0.02, isEvent: true } as typeof official[number]);
    }
    return { routes: routes as unknown as AcquisitionRoute[], official: official as OfficialRow[] };
}
describe("Nitain mission sources", () => {
    it("links current nodes and preserves unresolved historical cache labels", () => {
        const { routes, official } = fixture();
        const unknown = { ...routes[0]!, id: "old", sourceId: "data:node/example/unknown-caches" };
        const result = reconcileNitainMissionSources([...routes, unknown], official, "snapshot");
        expect(result.reviewed).toHaveLength(20);
        expect(result.routes[0]?.context.nodeId).toBe("node:mr/mercury/terminus-(caches)");
        expect(result.routes[0]?.prerequisites[0]?.id).toBe("junction_mercury_venus");
        expect(result.routes[0]?.prerequisitesDisposition).toBe("partially-known");
        expect(result.routes[0]?.context.isEvent).toBe(false);
        expect(result.routes.at(-1)).toBe(unknown);
        expect(result.unresolved).toHaveLength(7);
        expect(result.routes[20]?.availability).toBe("unknown");
        expect(result.routes[14]?.prerequisites).toEqual([{ kind: "mastery", id: "mastery_rank_1", minimum: 1 },
            { kind: "other", id: "activity_ghoul_purge" }]);
        expect(result.routes[17]?.prerequisites[0]?.minimum).toBe(3);
        expect(result.routes[18]?.availability).toBe("unknown");
        expect(result.routes[18]?.context.isEvent).toBe(true);
    });
    it("rejects changed source chances", () => {
        const { routes, official } = fixture();
        official[0]!.chance = 0.5;
        expect(() => reconcileNitainMissionSources(routes, official, "snapshot")).toThrow();
    });
});
