import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getAcquisitionByCatalogId, getAcquisitionRoutesByCatalogId } from "../itemAcquisition";
import type { CatalogId } from "../../../domain/catalog/loadFullCatalog";
import { acquisitionBucketForId } from "../../../domain/items/acquisitionRouteBuckets";

function stubBucketFetch() {
    const fetchMock = vi.fn(async (url: string) => {
        const asset = url.match(/data\/(?:acquisition-fp\/buckets\/\d{3}\.[0-9a-f]{12}|acquisition-buckets\/v1\/\d{3})\.json\.gz$/)?.[0];
        if (!asset) throw new Error(`Unexpected acquisition asset: ${url}`);
        return new Response(await readFile(new URL(`../../../../public/${asset}`, import.meta.url)));
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

describe("itemAcquisition vendor synthesis and alias canonicalization", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.resetModules();
    });

    it("synthesizes normalized routes for vendor-only items absent from the compact route index", async () => {
        const simarisItem = "items:/Lotus/Types/Recipes/ArchwingRecipes/StandardArchwing/StandardArchwingChassisComponent" as CatalogId;
        expect(getAcquisitionByCatalogId(simarisItem)?.sources).toContain("data:vendor/simaris");
        const simarisRoutes = await getAcquisitionRoutesByCatalogId(simarisItem);
        expect(simarisRoutes.length).toBeGreaterThan(0);
        expect(simarisRoutes[0]).toMatchObject({
            rewardItemId: simarisItem,
            sourceId: "data:vendor/simaris",
            sourceKind: "vendor",
            costs: [{ currencyId: "currency:standing/cephalon-simaris", amount: 50000 }],
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
        });

        const caviaItem = "items:/Lotus/Types/Recipes/WarframeRecipes/ConcreteFrameChassisComponent" as CatalogId;
        expect(getAcquisitionByCatalogId(caviaItem)?.sources).toEqual(["data:vendor/syndicate/cavia"]);
        const caviaRoutes = await getAcquisitionRoutesByCatalogId(caviaItem);
        expect(caviaRoutes.length).toBeGreaterThan(0);
        expect(caviaRoutes[0]).toMatchObject({
            rewardItemId: caviaItem,
            sourceId: "data:vendor/syndicate/cavia",
            sourceKind: "vendor",
            costs: [{ currencyId: "currency:standing/cavia", amount: 20000 }],
        });
    });

    it("canonicalizes vendor source aliases and prevents duplicate vendor rows", async () => {
        stubBucketFetch();

        // Item that originally carried both data:vendor/syndicate/the-quills and data:vendor/cetus/quills
        const quillsId = "items:/Lotus/Types/Recipes/Components/QuillsFocusUpgradeBlueprint" as CatalogId;
        const quillsAcq = getAcquisitionByCatalogId(quillsId);
        if (quillsAcq) {
            expect(quillsAcq.sources).not.toContain("data:vendor/syndicate/the-quills");
        }

        // Qorvex Blueprint: carries Cavia under canonical data:vendor/syndicate/cavia instead of duplicate sanctum/cavia + syndicate/cavia
        const qorvexBp = "items:/Lotus/Types/Recipes/WarframeRecipes/ConcreteFrameBlueprint" as CatalogId;
        const qorvexSources = getAcquisitionByCatalogId(qorvexBp)?.sources ?? [];
        expect(qorvexSources.filter(source => source === "data:vendor/syndicate/cavia" || source === "data:vendor/sanctum/cavia")).toEqual(["data:vendor/syndicate/cavia"]);

        const qorvexRoutes = await getAcquisitionRoutesByCatalogId(qorvexBp);
        expect(qorvexRoutes.some(route => route.sourceId === "data:vendor/sanctum/cavia")).toBe(false);
        const caviaRoutes = qorvexRoutes.filter(route => route.sourceId === "data:vendor/syndicate/cavia");
        expect(caviaRoutes.length).toBeGreaterThan(0);

        // Verify real bucket lookup succeeds and canonicalizes any legacy vendor source IDs
        const cyteBp = "items:/Lotus/Types/Recipes/WarframeRecipes/Cyte09Blueprint" as CatalogId;
        const cyteBucket = acquisitionBucketForId(cyteBp);
        expect(cyteBucket).toBeGreaterThanOrEqual(0);
        const cyteRoutes = await getAcquisitionRoutesByCatalogId(cyteBp);
        expect(cyteRoutes.some(route => route.sourceId === "data:vendor/hollvania/the-hex")).toBe(false);
        expect(cyteRoutes.some(route => route.sourceId === "data:vendor/syndicate/the-hex")).toBe(true);
    });

    it("resolves Arcane Energize through the mods namespace for item IDs", async () => {
        stubBucketFetch();
        const itemId = "items:/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup" as CatalogId;
        const modId = "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup";
        expect(getAcquisitionByCatalogId(itemId)?.sources.length).toBeGreaterThan(0);
        const routes = await getAcquisitionRoutesByCatalogId(itemId);
        expect(routes.length).toBeGreaterThan(0);
        expect(routes.every((route) => route.rewardItemId === modId)).toBe(true);
    });
});
