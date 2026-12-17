import { describe, expect, it } from "vitest";
import type { AcquisitionRoute, FarmingSource } from "../../src/domain/items/normalizedFarmingData";
import { prepareAlecaFrameRoutes, reconcileProductionAcquisition, resolveAlecaFrameVendorLocation } from "../lib/reconcileProductionAcquisition";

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
    it("maps only exact enemy locations allowed by the source table family", () => {
        const sources = {
            "data:enemydrop/conculyst": { label: "Enemy Drop: Conculyst" },
            "data:enemymod/conculyst": { label: "Enemy Mod Drop: Conculyst" },
            "data:resourcebyavatar/conculyst": { label: "Resource Drop (Avatar): Conculyst" },
        };
        const base = { ...route("enemy", "alecaframe"), sourceKind: "unknown" as const, sourceId: "alecaframe:location:enemy" };
        expect(prepareAlecaFrameRoutes([{ ...base, context: { tableId: "json/Components.json", locationLabel: "Conculyst" } }], sources)[0])
            .toMatchObject({ sourceKind: "enemy", sourceId: "data:enemydrop/conculyst", context: { enemyId: "data:enemydrop/conculyst" } });
        expect(prepareAlecaFrameRoutes([{ ...base, context: { tableId: "json/Mods.json", locationLabel: "Conculyst" } }], sources)[0]?.sourceId)
            .toBe("data:enemymod/conculyst");
        expect(prepareAlecaFrameRoutes([{ ...base, context: { tableId: "json/Resources.json", locationLabel: "Conculyst" } }], sources)[0]?.sourceId)
            .toBe("data:resourcebyavatar/conculyst");
        expect(prepareAlecaFrameRoutes([{ ...base, context: { tableId: "json/Primary.json", locationLabel: "Conculyst" } }], sources)[0]?.sourceKind)
            .toBe("unknown");
    });
    it("only assigns location drops to intact base relics", () => {
        const base = "items:/Lotus/Test/RelicBronze";
        const location = { ...route("base", "alecaframe"), rewardItemId: base, sourceKind: "unknown" as const,
            context: { tableId: "relic-location/test", locationLabel: "Europa/Paimon (Defense), Rotation B",
                baseRelicId: base, refinement: "intact" as const } };
        const refined = { ...location, id: "refined", rewardItemId: "items:/Lotus/Test/RelicGold",
            context: { ...location.context, refinement: "radiant" as const } };
        const prepared = prepareAlecaFrameRoutes([location, refined, { ...location, id: "invalid", rewardItemId: "items:/Lotus/Test/Other" }]);
        expect(prepared).toHaveLength(1);
        expect(prepared[0]).toMatchObject({ rewardItemId: base, sourceKind: "mission", sourceId: "data:node/europa/paimon" });
    });
    it("resolves named vendors and exact ranks without guessing other labels", () => {
        const sources = {
            "data:conclave/mistral": { label: "Conclave: Mistral" },
            "data:syndicate/holdfasts/hombask/neutral": { label: "Buy from Hombask (Neutral rank)" },
            "data:vendor/simaris": { label: "Buy from Cephalon Simaris" },
            "data:vendor/cetus/hok": { label: "Buy from Hok (Cetus)" },
            "data:vendor/deimos/son": { label: "Buy from Son (Deimos)" },
            "data:vendor/syndicate/cephalon-suda": { label: "Syndicate Vendor: Cephalon Suda" },
        };
        expect(resolveAlecaFrameVendorLocation("The Holdfasts (Hombask), Neutral", sources)).toMatchObject({
            sourceId: "data:syndicate/holdfasts/hombask/neutral", sourceKind: "vendor",
        });
        expect(resolveAlecaFrameVendorLocation("Conclave, Mistral", sources)?.sourceId).toBe("data:conclave/mistral");
        expect(resolveAlecaFrameVendorLocation("Cephalon Simaris", sources)?.sourceId).toBe("data:vendor/simaris");
        expect(resolveAlecaFrameVendorLocation("The Holdfasts (Hombask), Angel", sources)).toBeNull();
        expect(resolveAlecaFrameVendorLocation("The Holdfasts (Unknown), Neutral", sources)).toBeNull();
        expect(resolveAlecaFrameVendorLocation("Ostron (Hok), Kin", sources)).toMatchObject({
            sourceId: "data:vendor/cetus/hok", context: { variant: "kin", locationLabel: "Ostron (Hok), Kin" },
        });
        expect(resolveAlecaFrameVendorLocation("Entrati (Son), Associate", sources)?.sourceId).toBe("data:vendor/deimos/son");
        expect(resolveAlecaFrameVendorLocation("Cephalon Suda, Genius", sources)?.sourceId).toBe("data:vendor/syndicate/cephalon-suda");
    });
});

it("preserves distinct cache bundle quantities in the final pass", () => {
    const single = { ...route("single", "official"), context: { nodeId: "data:node/test", gameMode: "Caches" }, quantityMin: 1, quantityMax: 1 };
    const double = { ...single, id: "double", quantityMin: 2, quantityMax: 2 };
    expect(reconcileProductionAcquisition([single, double], { preserveCacheBundles: true }).routes).toHaveLength(2);
});
