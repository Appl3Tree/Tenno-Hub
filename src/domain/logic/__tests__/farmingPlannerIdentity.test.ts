import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { resolveItemRequirementGraph } from "../../../catalog/items/itemRequirements";
import { getAcquisitionByCatalogId, getAcquisitionRoutesByCatalogId } from "../../../catalog/items/itemAcquisition";
import { FULL_CATALOG } from "../../../domain/catalog/loadFullCatalog";
import { buildRelicGoalItemIds } from "../relicGoalExpansion";
import { getAllRelics, scoreRelicsForItems } from "../../../domain/catalog/relicCatalog";
import { acquisitionBucketForId } from "../../items/acquisitionRouteBuckets";
import { resolveAcquisitionAssetUrl } from "../../items/acquisitionAssetManifest";

const FRAME_ID = "items:/Lotus/Powersuits/Rhino/RhinoPrime";
const FRAME_BLUEPRINT_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeBlueprint";

const PRIME_PARTS = [
    {
        outputId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetComponent",
        blueprintId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetBlueprint",
        relicRewardName: "Rhino Prime Neuroptics Blueprint",
    },
    {
        outputId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisComponent",
        blueprintId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeChassisBlueprint",
        relicRewardName: "Rhino Prime Chassis Blueprint",
    },
    {
        outputId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeSystemsComponent",
        blueprintId: "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeSystemsBlueprint",
        relicRewardName: "Rhino Prime Systems Blueprint",
    },
] as const;

describe("Rhino Prime exact component blueprint identities", () => {
    it("loads only the build's fingerprinted buckets for requested exact routes", async () => {
        const fetchMock = vi.fn(async (url: string) => {
            const asset = url.match(/data\/acquisition-fp\/buckets\/\d{3}\.[0-9a-f]{12}\.json\.gz$/)?.[0];
            if (!asset) throw new Error(`Unexpected acquisition asset: ${url}`);
            return new Response(await readFile(new URL(`../../../../public/${asset}`, import.meta.url)));
        });
        vi.stubGlobal("fetch", fetchMock);
        try {
            for (const { blueprintId } of PRIME_PARTS) {
                expect(getAcquisitionByCatalogId(blueprintId)?.sources.some((source) => source.startsWith("data:relic/"))).toBe(true);
            }
            expect(fetchMock).not.toHaveBeenCalled();

            for (const part of PRIME_PARTS) {
                const routes = await getAcquisitionRoutesByCatalogId(part.blueprintId as never);
                expect(routes.length).toBeGreaterThan(0);
                expect(routes.every((route) => route.rewardItemId === part.blueprintId)).toBe(true);
                expect(routes.some((route) => route.sourceKind === "relic" && route.context.refinement === "intact")).toBe(true);
                expect(new Set(routes.map((route) => route.rewardAlias.value))).toEqual(new Set([part.relicRewardName]));
            }

            const ticorPlateId = "items:/Lotus/Types/Items/RailjackMiscItems/ScrapRailjackItem";
            const ticorRoutes = await getAcquisitionRoutesByCatalogId(ticorPlateId as never);
            expect(ticorRoutes.length).toBeGreaterThan(0);
            expect(ticorRoutes.every((route) => route.rewardItemId === ticorPlateId)).toBe(true);
            expect(ticorRoutes.some((route) => route.rewardAlias.value === "Ticor Plate"
                && route.rewardAlias.evidence.source === "alecaframe"
                && route.rewardAlias.evidence.recordPath === ticorPlateId.slice("items:".length)
                && route.rewardAlias.evidence.field === "items display metadata")).toBe(true);

            const amberStarId = "items:/Lotus/Types/Items/FusionTreasures/OroFusexOrnamentB";
            const amberStarRoutes = await getAcquisitionRoutesByCatalogId(amberStarId as never);
            expect(amberStarRoutes.length).toBeGreaterThan(0);
            expect(amberStarRoutes.every((route) => route.rewardItemId === amberStarId)).toBe(true);
            expect(amberStarRoutes.some((route) => route.rewardAlias.value === "Ayatan Amber Star"
                && route.rewardAlias.evidence.source === "alecaframe"
                && route.rewardAlias.evidence.dataset === "json/Relics.json"
                && typeof route.rewardAlias.evidence.field === "string"
                && /^rewards\[\d+\]\.item\.uniqueName$/.test(route.rewardAlias.evidence.field)
                && route.context.refinement === "intact")).toBe(true);

            const lavosId = "items:/Lotus/Powersuits/Alchemist/Alchemist";
            const lavosMarketRoutes = await getAcquisitionRoutesByCatalogId(lavosId as never);
            expect(lavosMarketRoutes).toEqual(expect.arrayContaining([
                expect.objectContaining({
                    rewardItemId: lavosId,
                    sourceId: "data:market/platinum",
                    sourceKind: "market",
                    costsDisposition: "known",
                    costs: [{ currencyId: "currency:platinum", amount: 325 }],
                    chance: { kind: "known", value: 1, semantics: "guaranteed" },
                }),
            ]));
            const expectedIds = [...PRIME_PARTS.map((part) => part.blueprintId), ticorPlateId, amberStarId, lavosId];
            const buckets = new Set(expectedIds.map(acquisitionBucketForId));
            const expectedUrls = new Set(await Promise.all([...buckets].map((bucket) => resolveAcquisitionAssetUrl("bucket", bucket))));
            expect(new Set(fetchMock.mock.calls.map(([url]) => url))).toEqual(expectedUrls);
            expect(fetchMock).toHaveBeenCalledTimes(expectedUrls.size);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("attaches exact normalized relic reward identities to nested blueprint catalog IDs", () => {
        const allRewards = getAllRelics().flatMap((relic) => relic.rewards);
        for (const part of PRIME_PARTS) {
            const rewards = allRewards.filter((reward) => reward.catalogId === part.blueprintId);
            expect(rewards.length).toBeGreaterThan(0);
            expect(rewards.every((reward) => reward.itemName === part.relicRewardName)).toBe(true);
            expect(getAcquisitionByCatalogId(part.blueprintId as never)?.sources.some((source) => source.startsWith("data:relic/"))).toBe(true);
        }
    });

    it("keeps each component output, blueprint recipe and relic reward target distinct", () => {
        const frameEdges = resolveItemRequirementGraph(FRAME_ID as never).edges;
        expect(frameEdges.some((edge) => edge.catalogId === FRAME_BLUEPRINT_ID)).toBe(true);

        for (const part of PRIME_PARTS) {
            const outputEdges = resolveItemRequirementGraph(part.outputId as never).edges;
            const blueprintRecord = FULL_CATALOG.recordsById[part.blueprintId as never];
            const blueprintEdges = resolveItemRequirementGraph(part.blueprintId as never).edges;

            expect(blueprintRecord).toBeDefined();
            expect(blueprintRecord?.displayName).toBe(part.relicRewardName);
            expect(outputEdges).toContainEqual({
                catalogId: part.blueprintId,
                count: 1,
                provenance: "alecaframe",
            });
            expect(blueprintEdges.length).toBeGreaterThan(0);
            expect(blueprintEdges.every((edge) => edge.catalogId !== part.blueprintId)).toBe(true);
        }

        const itemIds = buildRelicGoalItemIds({
            goals: [{
                id: "fixture-rhino-prime",
                type: "item",
                catalogId: FRAME_ID,
                qty: 1,
                isActive: true,
            }],
            inventory: { counts: {} },
        });
        expect(itemIds.has(FRAME_BLUEPRINT_ID)).toBe(true);
        for (const part of PRIME_PARTS) {
            expect(itemIds.has(part.blueprintId)).toBe(true);
        }

        const withPendingNeuroptics = buildRelicGoalItemIds({
            goals: [{
                id: "fixture-rhino-prime",
                type: "item",
                catalogId: FRAME_ID,
                qty: 1,
                isActive: true,
            }],
            inventory: { counts: {}, foundryCounts: { [PRIME_PARTS[0].outputId]: 1 } },
        });
        expect(withPendingNeuroptics.has(PRIME_PARTS[0].blueprintId)).toBe(false);
        expect(withPendingNeuroptics.has(PRIME_PARTS[1].blueprintId)).toBe(true);
        expect(withPendingNeuroptics.has(PRIME_PARTS[2].blueprintId)).toBe(true);

        const scored = scoreRelicsForItems(itemIds);
        const matchedIds = new Set(scored.flatMap((row) => row.matchedItems.map((item) => item.catalogId)));
        for (const part of PRIME_PARTS) {
            expect(matchedIds.has(part.blueprintId)).toBe(true);
        }
        expect(scoreRelicsForItems(new Set(PRIME_PARTS.map((part) => part.relicRewardName)))).toEqual([]);
    });

    it("uses exact Lotus result links for WeaponParts blueprints instead of path prefixes", () => {
        const relatedBlueprint = (FULL_CATALOG.itemIds ?? []).find((catalogId) => {
            const record = FULL_CATALOG.recordsById[catalogId];
            if (!record?.path.startsWith("/Lotus/Types/Recipes/Weapons/WeaponParts/")) return false;
            const raw = record.raw as { rawLotus?: Record<string, unknown>; rawWfcd?: Record<string, unknown> };
            const source = raw.rawLotus ?? raw.rawWfcd ?? raw as unknown as Record<string, unknown>;
            const data = source.data as Record<string, unknown> | undefined;
            const isRecipe = source.parent === "/Lotus/Types/Game/RecipeItem" || data?.ProductCategory === "Recipes";
            const outputPath = data?.resultItemType ?? data?.ResultItem;
            return isRecipe && typeof outputPath === "string" && outputPath.startsWith("/Lotus/") && outputPath !== record.path;
        });

        expect(relatedBlueprint).toBeDefined();
        expect(FULL_CATALOG.recordsById[relatedBlueprint!].displayName).toMatch(/\bBlueprint$/i);
    });
});
