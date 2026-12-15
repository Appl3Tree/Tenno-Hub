import { describe, expect, it } from "vitest";
import type { AcquisitionRoute, FarmingSource } from "../../src/domain/items/normalizedFarmingData";
import { prepareAlecaFrameRoutes, reconcileProductionAcquisition } from "../lib/reconcileProductionAcquisition";

function route(id: string, source: FarmingSource, rotation = "A"): AcquisitionRoute {
    const evidence = { source, dataset: "test", confidence: "verified" as const, field: "chance" };
    const nodeId = "data:node/ceres/bode";
    return {
        id, rewardItemId: "items:/Lotus/Test/Reward", sourceId: nodeId, sourceKind: "mission",
        rewardAlias: { value: "Reward", scope: "exact-source", sourceDataset: "test", rationale: "test", evidence },
        context: { nodeId, gameMode: "Spy", rotation, isEvent: false }, quantityMin: null, quantityMax: null,
        chance: { kind: "known", value: source === "official" ? 0.25 : 0.1, semantics: "table-slot" },
        inputDisposition: "none", inputs: [], costsDisposition: "unknown", costs: [],
        prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown", evidence: [evidence],
    };
}

describe("production acquisition reconciliation", () => {
    it("prefers official values within the same context and preserves other rotations", () => {
        const result = reconcileProductionAcquisition([route("aleca", "alecaframe"), route("official", "official"), route("other", "alecaframe", "B")]);
        expect(result.routes.map((row) => row.id).sort()).toEqual(["official", "other"]);
        expect(result.routes.find((row) => row.id === "official")?.chance).toMatchObject({ value: 0.25 });
        expect(result.resolvedConflicts).toBe(1);
    });
    it("fills independently known fields and leaves equal-priority conflicts unknown", () => {
        const official = route("official", "official");
        const wiki = { ...route("wiki", "warframe-wiki"), availability: "available" as const };
        const result = reconcileProductionAcquisition([official, wiki]);
        expect(result.routes[0]?.availability).toBe("available");
        const conflict = reconcileProductionAcquisition([route("a", "alecaframe"), {
            ...route("b", "alecaframe"), chance: { kind: "known", value: 0.2, semantics: "table-slot" },
        }]);
        expect(conflict.routes[0]?.chance.kind).toBe("unknown");
        expect(conflict.conflicts).toBe(1);
    });
    it("preserves supported partial gates without promoting them to a complete prerequisite list", () => {
        const official = route("official", "official");
        const partial = { ...route("aleca", "alecaframe"), prerequisitesDisposition: "partially-known" as const,
            prerequisites: [{ kind: "quest" as const, id: "quest_test" }] };
        expect(reconcileProductionAcquisition([official, partial]).routes[0]).toMatchObject({
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_test" }],
        });
        const complete = { ...official, prerequisitesDisposition: "none" as const };
        expect(reconcileProductionAcquisition([complete, partial]).routes[0]).toMatchObject({
            prerequisitesDisposition: "none", prerequisites: [],
        });
    });
    it("resolves verified mission syntax and retains unrecognized locations as unknown", () => {
        const input = { ...route("a", "alecaframe"), sourceKind: "unknown" as const, sourceId: "alecaframe:location:test",
            context: { locationLabel: "Europa/Paimon (Defense), Rotation B" } };
        const [resolved, unknown] = prepareAlecaFrameRoutes([input, { ...input, context: { locationLabel: "Unrecognized location" } }]);
        expect(resolved).toMatchObject({ sourceKind: "mission", sourceId: "data:node/europa/paimon", context: { rotation: "B" } });
        expect(unknown?.sourceKind).toBe("unknown");
    });
});
