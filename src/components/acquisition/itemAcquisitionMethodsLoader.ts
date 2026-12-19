import { getAcquisitionRoutesByCatalogId } from "../../catalog/items/itemAcquisition";
import { getAdversaryBlueprintWrapperInfo, type AdversaryBlueprintWrapperInfo } from "../../domain/catalog/adversaryBlueprintWrappers";
import { getCanonicalCatalogId } from "../../domain/catalog/catalogIdentity";
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import { getResourceRewardInventoryId } from "../../domain/catalog/resourceRewardRecords";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { canonicalizeVendorSourceId } from "../../domain/syndicates/vendorAcquisition";

export type ItemAcquisitionMethodsData = {
    routes: readonly AcquisitionRoute[];
    blueprintRoutes: readonly AcquisitionRoute[];
    recipes: readonly RequirementRecipe[];
    adversaryWrapper?: AdversaryBlueprintWrapperInfo | null;
    error: boolean;
};

/** Resolve direct, crafting, and blueprint fallback acquisition data for an item. */
export async function loadItemAcquisitionMethodsData(catalogId: string, sourceIds?: readonly string[]): Promise<ItemAcquisitionMethodsData> {
    const adversaryWrapper = getAdversaryBlueprintWrapperInfo(catalogId);
    const inventoryId = getResourceRewardInventoryId(catalogId);
    const exactId = getCanonicalCatalogId(adversaryWrapper?.parentWeaponId ?? inventoryId ?? catalogId);
    const filter = sourceIds ? new Set(sourceIds.map(canonicalizeVendorSourceId)) : null;
    const [routeResult, recipeResult] = await Promise.allSettled([
        getAcquisitionRoutesByCatalogId(exactId as CatalogId),
        adversaryWrapper || (filter && !filter.has("data:crafting")) ? Promise.resolve([])
            : import("../../domain/items/productionFarmingRecipes").then(mod => mod.PRODUCTION_CRAFTING_RECIPES[exactId] ?? []),
    ]);
    const recipes = recipeResult.status === "fulfilled" ? recipeResult.value : [];
    const error = routeResult.status === "rejected" || recipeResult.status === "rejected";
    if (routeResult.status !== "fulfilled") return { routes: [], blueprintRoutes: [], recipes, adversaryWrapper, error: true };
    const rows = routeResult.value;
    const routes = filter ? rows.filter(row => filter.has(row.sourceId)) : rows;
    if (rows.length > 0 || recipeResult.status !== "fulfilled") return { routes, blueprintRoutes: [], recipes, adversaryWrapper, error };
    const blueprintIds = [...new Set(recipeResult.value.flatMap(recipe => recipe.blueprints.map(blueprint => blueprint.itemId)))];
    const blueprintResults = await Promise.all(blueprintIds.map(id => getAcquisitionRoutesByCatalogId(id as CatalogId)));
    const blueprintRows = blueprintResults.flatMap(result => result);
    const blueprintRoutes = filter ? blueprintRows.filter(row => filter.has(row.sourceId)) : blueprintRows;
    return { routes, blueprintRoutes, recipes, adversaryWrapper, error };
}
