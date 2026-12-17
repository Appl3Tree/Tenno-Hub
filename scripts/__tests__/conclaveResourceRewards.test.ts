import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditConclaveVariantResourceSlots, reconcileConclaveVariantResourceSlots, auditUnsupportedConclaveResources, reconcileUnsupportedConclaveResources, consolidateConclaveResourceTables, reconcileConclaveResourceRewards } from "../lib/conclaveResourceRewards";

const route = {
    rewardItemId: "items:/Lotus/Types/Items/MiscItems/Salvage",
    sourceId: "data:node/saturn/variant-team-annihilation", sourceKind: "mission",
    context: { gameMode: "Conclave", rotation: "B" }, quantityMin: 10, quantityMax: 10,
    chance: { kind: "known", value: 0.0316, semantics: "table-slot" },
    evidence: [{ source: "official", recordKey: "Missions" }, { source: "warframe-wiki", dataset: "Warframe Wiki: Conclave/Rewards" }],
} as AcquisitionRoute;

describe("Conclave resource rewards", () => {
    it("preserves exact published rotation and chance while adding access evidence", () => {
        const [result] = reconcileConclaveResourceRewards([route]);
        expect(result?.chance).toEqual(route.chance);
        expect(result?.availability).toBe("available");
        expect(classifyRouteAvailability(result!)).toBe("permanent");
        expect(classifyRouteAvailability({ ...result!, evidence: [] })).toBe("unknown");
        expect(result?.context.rotation).toBe("B");
        expect(result?.inputDisposition).toBe("none");
        expect(result?.costsDisposition).toBe("none");
        expect(result?.prerequisitesDisposition).toBe("partially-known");
        expect(result?.evidence.some(e => e.dataset === "Warframe Support: PvP and Duelling")).toBe(true);
    });
    it("leaves unverified sources and quantities unchanged", () => {
        for (const example of [{ ...route, evidence: [] }, { ...route, quantityMin: 11, quantityMax: 11 },
            { ...route, context: { ...route.context, gameMode: "Survival" } }]) {
            expect(reconcileConclaveResourceRewards([example])[0]).toBe(example);
        }
    });
});

it("consolidates identical Conclave views and retains the variant table", () => {
    const ids = ["data:node/saturn/cephalon-capture", "data:node/saturn/team-annihilation",
        "data:node/saturn/annihilation", "data:node/saturn/lunaro-arena",
        "data:node/saturn/variant-cephalon-capture", "data:node/saturn/variant-annihilation",
        "data:node/neptune/cephalon-capture"];
    const rows = ids.map(sourceId => ({ section: "Missions", sourceId, gameMode: "Conclave", label: "600X Salvage",
        rotation: "B", chance: 0.1265 }));
    const routes = ids.map((sourceId, i) => ({ ...route, id: "route:" + i, sourceId, quantityMin: 600, quantityMax: 600,
        chance: { kind: "known" as const, value: 0.1265, semantics: "table-slot" as const },
        context: { gameMode: "Conclave", rotation: "B" } }));
    const variant = { ...route, sourceId: "data:node/saturn/variant-team-annihilation" };
    const result = consolidateConclaveResourceTables([...routes, variant], rows);
    expect(result).toHaveLength(2);
    expect(result.find(r => r.sourceId === "data:conclave")?.context.tableId).toBe("conclave/match-rewards");
    expect(result).toContain(variant);
    expect(() => consolidateConclaveResourceTables(routes, rows.slice(1))).toThrow();
});

it("preserves a matching extra view as provenance for a shared mod reward", () => {
    const ids = ["data:node/saturn/cephalon-capture", "data:node/saturn/team-annihilation",
        "data:node/saturn/annihilation", "data:node/saturn/lunaro-arena",
        "data:node/saturn/variant-cephalon-capture", "data:node/saturn/variant-annihilation",
        "data:node/neptune/cephalon-capture"];
    const rows = ids.map(sourceId => ({ section: "Missions", sourceId, gameMode: "Conclave", label: "Test Mod",
        rotation: "A", chance: 0.0248 }));
    const routes = ids.map((sourceId, i) => ({ ...route, id: "mod:" + i, sourceId,
        rewardItemId: "mods:/Lotus/Test/Mod", quantityMin: null, quantityMax: null,
        context: { gameMode: "Conclave", rotation: "A" },
        chance: { kind: "known" as const, value: 0.0248, semantics: "table-slot" as const } }));
    const extra = { ...routes[0]!, id: "extra", sourceId: "data:node/saturn/variant-team-annihilation-extra" };
    const different = { ...extra, id: "different", chance: { ...extra.chance, value: 0.05 } };
    const lineage: string[] = [];
    const result = consolidateConclaveResourceTables([...routes, extra, different], rows, e => lineage.push(e.routeId));
    expect(result).toHaveLength(2);
    expect(result.some(r => r.sourceId === "data:conclave")).toBe(true);
    expect(result).toContain(different);
    expect(lineage).toHaveLength(8);
});

it("excludes only unsupported legacy resources from complete published variant rotations", () => {
    const legacy = { ...route, id: "local-route:nano", rewardItemId: "items:/Lotus/Types/Items/MiscItems/Nanospores",
        rewardAlias: { value: "500X Nano Spores" }, chance: { kind: "unknown", reason: "Unknown" },
        evidence: [{ source: "alecaframe" }] } as unknown as AcquisitionRoute;
    const row = { section: "Missions", sourceId: legacy.sourceId, gameMode: "Conclave", rotation: "B", label: "10X Salvage", chance: 1 };
    const entries: Parameters<typeof auditUnsupportedConclaveResources>[2][number][] = [];
    expect(reconcileUnsupportedConclaveResources([legacy], [row], e => entries.push(e))).toEqual([]);
    expect(() => auditUnsupportedConclaveResources([], [row], entries)).not.toThrow();
    expect(() => auditUnsupportedConclaveResources([], [{ ...row, label: "500X Nano Spores" }], entries)).toThrow();
    for (const rows of [[], [{ ...row, chance: .5 }], [{ ...row, label: "500X Nano Spores" }]])
        expect(reconcileUnsupportedConclaveResources([legacy], rows)).toEqual([legacy]);
    const supported = { ...legacy, evidence: [{ source: "official" as const }] };
    expect(reconcileUnsupportedConclaveResources([supported], [row])).toEqual([supported]);
});

it("repairs variant resource bundles from the separate official table", () => {
    const legacy = { ...route, id: "legacy", rewardItemId: "items:/Lotus/Types/Items/MiscItems/AlloyPlate",
        rewardAlias: { value: "400X Alloy Plate" }, quantityMin: null, quantityMax: null } as unknown as AcquisitionRoute;
    const rows = [{ section: "Missions", sourceId: legacy.sourceId, gameMode: "Conclave", rotation: "B",
        label: "10X Alloy Plate", chance: .0316 }];
    const corrected = reconcileConclaveVariantResourceSlots([legacy], rows);
    expect(corrected[0]).toMatchObject({ id: "legacy", quantityMin: 10, quantityMax: 10,
        rewardAlias: { value: "Alloy Plate" }, chance: { kind: "known", value: .0316 } });
    expect(() => auditConclaveVariantResourceSlots(corrected, rows)).not.toThrow();
    expect(() => auditConclaveVariantResourceSlots([legacy], rows)).toThrow();
});
