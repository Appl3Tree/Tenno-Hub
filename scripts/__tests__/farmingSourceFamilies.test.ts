import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { auditFortunaGathering, buildFortunaGatheringReviews, FORTUNA_VEIN_CONTAINER_RESOURCES } from "../lib/openWorldResourceRoutes";
import { buildCatalogSharedRequirementPlan } from "../../src/domain/logic/sharedRequirementCatalog";
import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { buildOfficialRelicAcquisitionRoutes } from "../lib/officialRelicAcquisition";
import { buildCetusFishProcessingRoutes, buildFortunaFishProcessingRoutes, buildOpenWorldMiningRoutes } from "../lib/openWorldResourceRoutes";
import { buildAcquisitionInputIndex } from "../lib/buildAcquisitionInputIndex";
import { buildPlanetaryResourceRoutes } from "../lib/planetaryResourceRoutes";
import { buildFarmingRouteAccess } from "../lib/buildFarmingRouteAccess";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

describe("production acquisition source families", () => {
    it("retains warm weather and exact inputs for Fortuna fish parts", () => {
        const prefix = "items:/Lotus/Types/Items/Fish/Solaris/";
        const species = [
            ["CorpusWarmCommonFishA", "CorpusFishAnoscopicSensorItem", "data:fishing/fortuna/warm-lakes"],
            ["CorpusCoolUncommonFishA", "CorpusFishRotobladeItem", "data:fishing/fortuna/warm-ponds"],
            ["CorpusWarmUncommonFishA", "CorpusFishThermalLaserItem", "data:fishing/fortuna/warm-lakes"],
        ];
        const ids = species.flatMap(([fish, part]) => [
            ...["Item", "MediumItem", "LargeItem"].map((size) => prefix + fish + size), prefix + "FishParts/" + part,
        ]);
        const routes = buildFortunaFishProcessingRoutes(Object.fromEntries(ids.map((id) => [id, {}])));
        for (const [fish, part, source] of species) {
            const fishRoutes = routes.filter((route) => route.rewardItemId.startsWith(prefix + fish));
            expect(fishRoutes).toHaveLength(3);
            expect(fishRoutes.every((route) => route.sourceId === source && classifyRouteAvailability(route) === "rotational")).toBe(true);
            expect(routes.filter((route) => route.rewardItemId === prefix + "FishParts/" + part)
                .map((route) => route.inputs[0]?.itemId).sort()).toEqual(fishRoutes.map((route) => route.rewardItemId).sort());
        }
    });
    it("inherits complete node access only for standard official missions", () => {
        const route = { id: "test:node", rewardItemId: "items:reward", sourceId: "data:node/test", sourceKind: "mission",
            context: { nodeId: "data:node/test", gameMode: "Survival", isEvent: false }, prerequisites: [],
            prerequisitesDisposition: "unknown", availability: "unknown",
            evidence: [{ source: "official", recordKey: "Missions" }] } as unknown as AcquisitionRoute;
        const sources = { "data:node/test": { prereqIds: ["junction_earth_mars"] } };
        expect(buildFarmingRouteAccess([route], sources)["items:reward"]?.[0]?.prerequisitesDisposition).toBe("known");
        const event = { ...route, context: { ...route.context, isEvent: true } };
        expect(buildFarmingRouteAccess([event], sources)["items:reward"]?.[0]?.prerequisitesDisposition).toBe("partially-known");
    });
    it("projects only registered regional pickups to existing missions", () => {
        const catalog = { "items:/Lotus/Types/Items/MiscItems/Nanospores": {}, "items:/Lotus/Types/Items/MiscItems/Plastids": {} };
        const routes = buildPlanetaryResourceRoutes(catalog, { "data:node/saturn/cassini": {} }, { partialCatalog: true });
        expect(routes.map((route) => route.rewardItemId).sort()).toEqual(Object.keys(catalog).sort());
        expect(routes.every((route) => route.sourceId === "data:node/saturn/cassini" && route.chance.kind === "conditional")).toBe(true);
        for (const route of routes) if (route.chance.kind === "conditional") expect(route.chance.value).toBeCloseTo(0.3794);
    });
    it("links official relic rewards only to unique, nonvaulted intact identities", () => {
        const opening = { sourceKind: "relic", context: { refinement: "intact", baseRelicId: "items:/Lotus/relic", variant: "Lith A24 Intact" } } as AcquisitionRoute;
        const row = { section: "Missions", sourceId: "data:node/mars/test", label: "Lith A24 Relic", chance: 0.1, gameMode: "Defense", rotation: "C" };
        const sources = { "data:node/mars/test": {} };
        expect(buildOfficialRelicAcquisitionRoutes([row], [opening], sources, new Set(), new Set())).toHaveLength(1);
        expect(buildOfficialRelicAcquisitionRoutes([row, { ...row, chance: 0.2 }], [opening], sources, new Set(), new Set())).toHaveLength(0);
        expect(buildOfficialRelicAcquisitionRoutes([row], [opening], sources, new Set(["lith a24"]), new Set())).toHaveLength(0);
        const ambiguous = { ...opening, context: { ...opening.context, baseRelicId: "items:/Lotus/other" } } as AcquisitionRoute;
        expect(buildOfficialRelicAcquisitionRoutes([row], [opening, ambiguous], sources, new Set(), new Set())).toHaveLength(0);
    });
    it("does not duplicate relic inputs in the per-reward index", () => {
        const route = { rewardItemId: "items:reward", sourceId: "data:relic/lith/a1", sourceKind: "relic",
            context: { baseRelicId: "items:base" }, quantityMin: 1, quantityMax: 1, inputs: [], costs: [] } as unknown as AcquisitionRoute;
        expect(buildAcquisitionInputIndex([route])).toEqual({});
    });
    it("requires explicit mining locations and exact catalog identities", () => {
        const rows = [{ uniqueName: "/Lotus/ore", name: "Ore", description: "Location: Orb Vallis (Venus) from Red Mining Veins" },
            { uniqueName: "/Lotus/deimos", name: "Deimos Ore", description: "Location: Cambion Drift (Deimos) from Yellow Mining Lesions" },
            { uniqueName: "/Lotus/other", name: "Other", description: "Location: Orb Vallis from enemies" }];
        const routes = buildOpenWorldMiningRoutes(rows, { "items:/Lotus/ore": {}, "items:/Lotus/deimos": {}, "items:/Lotus/other": {} });
        expect(routes.map((route) => route.sourceId).sort()).toEqual(["data:openworld/deimos/mining", "data:openworld/fortuna/mining"]);
    });
    it("projects exact Orb Vallis vein and container alternatives from the pinned descriptions", () => {
        const rows = JSON.parse(readFileSync("external/warframe-items/raw/Resources.json", "utf8"));
        const ids = FORTUNA_VEIN_CONTAINER_RESOURCES.map(([, suffix]) => "items:/Lotus/Types/Items/Gems/Solaris/" + suffix);
        const routes = buildOpenWorldMiningRoutes(rows, Object.fromEntries(ids.map(id => [id, {}])));
        auditFortunaGathering(routes);
        expect(buildFortunaGatheringReviews(routes)).toHaveLength(14);
        for (const id of ids) {
            const matching = routes.filter(r => r.rewardItemId === id);
            expect(matching).toHaveLength(2);
            expect(matching.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
            const plan = (progress: Record<string, boolean>) => buildCatalogSharedRequirementPlan({
                goals: [{ id: "g", type: "item", catalogId: id, qty: 1, isActive: true }],
                inventory: {}, completedPrereqs: progress, spoilerProtection: false,
            }).goals[0]!.root;
            expect(plan({}).action).toBe("blocked");
            expect(plan({ [PR.HUB_FORTUNA]: true }).sources).toEqual(expect.arrayContaining([
                expect.objectContaining({ sourceId: "data:openworld/fortuna/mining", state: "available" }),
                expect.objectContaining({ sourceId: "data:container/fortuna/resource-containers", state: "available" }),
            ]));
        }
    });
    it("preserves fish yields and inputs in the planner index", () => {
        const prefix = "items:/Lotus/Types/Items/Fish/Eidolon/";
        const ids = ["BothCommonFishAItem", "BothCommonFishAItemMedium", "BothCommonFishAItemLarge", "FishParts/EidolonFishOilItem", "FishParts/EidolonFishMeatItem"];
        const routes = buildCetusFishProcessingRoutes(Object.fromEntries(ids.map((id) => [prefix + id, {}])));
        expect(routes).toHaveLength(9);
        const options = buildAcquisitionInputIndex(routes)[prefix + "FishParts/EidolonFishOilItem"]?.["data:fishing/cetus/processing"];
        expect(options?.map((option) => option.outputQuantity).sort()).toEqual([1, 2, 3]);
        expect(options?.every((option) => option.inputs.length === 1)).toBe(true);
    });
    it("preserves distinct Fortuna fish sizes and Scrap yields", () => {
        const prefix = "items:/Lotus/Types/Items/Fish/Solaris/";
        const ids = ["SolarisBothCommonFishA", "CorpusBothUncommonFishA"].flatMap((base) => ["Item", "MediumItem", "LargeItem"].map((size) => prefix + base + size));
        ids.push(prefix + "FishParts/GenericFishScrapItem");
        const routes = buildFortunaFishProcessingRoutes(Object.fromEntries(ids.map((id) => [id, {}])));
        const options = buildAcquisitionInputIndex(routes)[prefix + "FishParts/GenericFishScrapItem"]?.["data:fishing/fortuna/processing"];
        expect(options?.map((option) => option.outputQuantity).sort((a, b) => Number(a) - Number(b))).toEqual([1, 2, 3, 4, 5, 6]);
        expect(options?.every((option) => option.inputs.length === 1)).toBe(true);
    });
});
