import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import { dedupeAcquisitionRoutes, groupAcquisitionRoutes, groupRewardQuantityRoutes, isRewardQuantityGroup } from "./groupAcquisitionRoutes";

function route(id: string, mode = "Capture"): AcquisitionRoute {
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource", confidence: "verified" as const };
    return { id, rewardItemId: "items:/Lotus/Test",
        rewardAlias: { value: "Test", scope: "exact-source", sourceDataset: "Warframe Wiki: Region Resource", rationale: "Test fixture", evidence },
        sourceId: "data:node/" + id, sourceKind: "mission",
        context: { nodeId: "data:node/" + id, locationLabel: "Saturn", gameMode: mode },
        chance: { kind: "conditional", value: 0.02, semantics: "table-slot", condition: "Region Resource",
            trigger: { kind: "unknown", reason: "Unpublished" } },
        quantityMin: 1, quantityMax: 1, inputs: [], inputDisposition: "none", costs: [], costsDisposition: "none",
        prerequisites: [], prerequisitesDisposition: "partially-known", availability: "available",
        evidence: [evidence],
    };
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

it("groups quantity outcomes only within the same table and access conditions", () => {
    const base = { ...route("a"), sourceId: "data:mission", context: { tableId: "table/a" },
        chance: { kind: "known" as const, value: .2, semantics: "table-slot" as const } };
    const second = { ...base, id: "b", quantityMin: 2, quantityMax: 2 };
    const other = { ...base, id: "c", quantityMin: 3, quantityMax: 3, prerequisites: [{ kind: "quest" as const, id: "quest_test" }] };
    const groups = groupRewardQuantityRoutes([[second], [base], [other]]);
    expect(groups).toEqual([[base, second], [other]]);
    expect(isRewardQuantityGroup(groups[0]!)).toBe(true);
    expect(isRewardQuantityGroup([base, { ...second, quantityMin: 1, quantityMax: 1 }])).toBe(false);
});
it("keeps independent rolls, duplicate quantities and different tables separate", () => {
    const base = { ...route("a"), context: { tableId: "table/a" },
        chance: { kind: "known" as const, value: .2, semantics: "table-slot" as const } };
    const duplicate = { ...base, id: "b" };
    const other = { ...base, id: "c", quantityMin: 2, quantityMax: 2, context: { tableId: "table/b" } };
    const timed = { ...base, id: "timed", quantityMin: 4, quantityMax: 4, rewardDurationSeconds: 86400 };
    const independent = { ...base, id: "d", chance: { kind: "known" as const, value: .2, semantics: "independent-roll" as const } };
    expect(groupRewardQuantityRoutes([[base], [duplicate], [other], [independent], [timed]])).toEqual([[base], [duplicate], [other], [independent], [timed]]);
});

it("collapses legacy and canonical vendor source aliases into a single route while keeping distinct offers", () => {
    const vendorBase = {
        ...route("v1"),
        sourceKind: "vendor" as const,
        sourceId: "data:vendor/syndicate/ostron",
        context: { vendorId: "data:vendor/syndicate/ostron" },
        chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
        costs: [{ currencyId: "currency:standing/ostron", amount: 5000 }],
        costsDisposition: "known" as const,
        evidence: [],
    } as AcquisitionRoute;
    const vendorCanonicalDuplicate = {
        ...vendorBase,
        id: "v2",
        sourceId: "data:vendor/cetus/ostron",
        context: { vendorId: "data:vendor/cetus/ostron" },
    };
    const distinctCost = {
        ...vendorCanonicalDuplicate,
        id: "v3",
        costs: [{ currencyId: "currency:standing/ostron", amount: 10000 }],
    };

    const deduped = dedupeAcquisitionRoutes([vendorBase, vendorCanonicalDuplicate, distinctCost]);
    expect(deduped).toHaveLength(2);
    expect(deduped[0]!.sourceId).toBe("data:vendor/cetus/ostron");
    expect(groupAcquisitionRoutes([vendorBase, vendorCanonicalDuplicate, distinctCost])).toHaveLength(2);
});
