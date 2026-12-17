import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import { groupAcquisitionRoutes } from "./groupAcquisitionRoutes";

function route(id: string, mode = "Capture"): AcquisitionRoute {
    return { id, rewardItemId: "items:/Lotus/Test", sourceId: "data:node/" + id, sourceKind: "mission",
        context: { nodeId: "data:node/" + id, locationLabel: "Saturn", gameMode: mode },
        chance: { kind: "conditional", value: 0.02, semantics: "table-slot", condition: "Region Resource",
            trigger: { kind: "unknown", reason: "Unpublished" } },
        quantityMin: 1, quantityMax: 1, inputs: [], inputDisposition: "none", costs: [], costsDisposition: "none",
        prerequisites: [], prerequisitesDisposition: "partially-known", availability: "available",
        evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: Region Resource", confidence: "verified" }],
    } as AcquisitionRoute;
}

describe("regional acquisition grouping", () => {
    it("groups matching missions while preserving their exact routes", () => {
        const rows = [route("a"), route("b"), route("c", "Defense")];
        expect(groupAcquisitionRoutes(rows)).toEqual([[rows[0], rows[1], rows[2]]]);
    });
    it("keeps distinct costs, chances and nonregional methods separate", () => {
        const a = route("a"), b = { ...route("b"), quantityMin: 2 }, c = { ...route("c"), evidence: [] };
        expect(groupAcquisitionRoutes([a, b, c])).toHaveLength(3);
    });
});

it("keeps different access gates separate and retains per-node evidence", () => {
    const a = route("a"), b = { ...route("b", "Defense"), evidence: [{ ...a.evidence[0]!, field: "node-specific" }] };
    const c = { ...route("c"), prerequisites: [{ kind: "quest" as const, id: "quest_test" }] };
    expect(groupAcquisitionRoutes([a, b, c])).toEqual([[a, b], [c]]);
});
