import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../../domain/items/normalizedFarmingData";
import { reconcileLocalAndPublicRoutes } from "../itemAcquisition";

function route(id: string, source: "official" | "alecaframe", rotation = "A", isEvent = false): AcquisitionRoute {
    const nodeId = "data:node/ceres/bode";
    const evidence = { source, dataset: "test", confidence: "verified" as const };
    return {
        id, rewardItemId: "items:/Lotus/Test/Reward", sourceId: nodeId, sourceKind: "mission",
        rewardAlias: { value: "Reward", scope: "exact-source", sourceDataset: "test", rationale: "test", evidence },
        context: { nodeId, gameMode: "Spy", rotation, isEvent }, quantityMin: null, quantityMax: null,
        chance: { kind: "known", value: source === "official" ? 0.25 : 0.1, semantics: "table-slot" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown", evidence: [evidence],
    };
}

describe("runtime acquisition reconciliation", () => {
    it("prefers official evidence only within the same mission context", () => {
        const rows = reconcileLocalAndPublicRoutes([route("local", "alecaframe"), route("official", "official"),
            route("rotation", "alecaframe", "B"), route("event", "alecaframe", "A", true)]);
        expect(rows.map((row) => row.id).sort()).toEqual(["event", "official", "rotation"]);
        expect(rows.find((row) => row.id === "official")?.chance).toMatchObject({ value: 0.25 });
        expect(rows.find((row) => row.id === "official")?.evidence).toHaveLength(2);
    });
});
