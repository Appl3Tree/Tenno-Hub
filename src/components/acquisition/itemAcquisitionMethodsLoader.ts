import { getAcquisitionRoutesByCatalogId } from "../../catalog/items/itemAcquisition";
import { getAdversaryBlueprintWrapperInfo, type AdversaryBlueprintWrapperInfo } from "../../domain/catalog/adversaryBlueprintWrappers";
import { getCanonicalCatalogId } from "../../domain/catalog/catalogIdentity";
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import { getResourceRewardInventoryId } from "../../domain/catalog/resourceRewardRecords";
import { getItemAcquisitionDisposition, type ItemAcquisitionDisposition } from "../../domain/items/itemAcquisitionDispositions";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { canonicalizeVendorSourceId } from "../../domain/syndicates/vendorAcquisition";

export type ItemAcquisitionMethodsData = {
    routes: readonly AcquisitionRoute[];
    blueprintRoutes: readonly AcquisitionRoute[];
    recipes: readonly RequirementRecipe[];
    adversaryWrapper?: AdversaryBlueprintWrapperInfo | null;
    disposition?: ItemAcquisitionDisposition | null;
    error: boolean;
    partialError: boolean;
    failedBlueprintIds: string[];
    errorMessage?: string;
};

/** Resolve direct, crafting, blueprint, and runtime disposition acquisition data for an item. */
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
    if (routeResult.status !== "fulfilled") {
        const errorMessage = routeResult.reason instanceof Error
            ? routeResult.reason.message
            : "Failed to load direct acquisition methods.";
        return {
            routes: [],
            blueprintRoutes: [],
            recipes,
            adversaryWrapper,
            disposition: null,
            error: true,
            partialError: false,
            failedBlueprintIds: [],
            errorMessage,
        };
    }
    const error = recipeResult.status === "rejected";
    const rows = routeResult.value;
    const routes = filter ? rows.filter(row => filter.has(row.sourceId)) : rows;

    const blueprintRoutes: AcquisitionRoute[] = [];
    const failedBlueprintIds: string[] = [];
    if (recipeResult.status === "fulfilled" && recipes.length > 0) {
        const blueprintIds = [...new Set(recipes.flatMap(recipe => recipe.blueprints.map(blueprint => blueprint.itemId)))];
        if (blueprintIds.length > 0) {
            const settled = await Promise.allSettled(blueprintIds.map(id => getAcquisitionRoutesByCatalogId(id as CatalogId)));
            const directRouteIds = new Set(routes.map(route => route.id));
            const seenBlueprintRouteIds = new Set<string>();
            for (let index = 0; index < settled.length; index += 1) {
                const entry = settled[index]!;
                if (entry.status !== "fulfilled") {
                    failedBlueprintIds.push(blueprintIds[index]!);
                    continue;
                }
                for (const route of entry.value) {
                    if (directRouteIds.has(route.id) || seenBlueprintRouteIds.has(route.id)) continue;
                    if (filter && !filter.has(route.sourceId)) continue;
                    seenBlueprintRouteIds.add(route.id);
                    blueprintRoutes.push(route);
                }
            }
        }
    }

    const partialError = failedBlueprintIds.length > 0;
    const errorMessage = recipeResult.status === "rejected"
        ? (recipeResult.reason instanceof Error ? recipeResult.reason.message : "Failed to load Foundry crafting recipes.")
        : partialError
            ? `Failed to load blueprint acquisition methods for ${failedBlueprintIds.length} blueprint${failedBlueprintIds.length === 1 ? "" : "s"} (${failedBlueprintIds.map(id => id.split("/").pop() ?? id).join(", ")}). Showing loaded methods; retry to load the remaining blueprint routes.`
            : undefined;

    let disposition: ItemAcquisitionDisposition | null = null;
    if (!error && !partialError && routes.length === 0 && recipes.length === 0 && blueprintRoutes.length === 0) {
        disposition = await getItemAcquisitionDisposition(exactId).catch(() => null);
    }

    return {
        routes,
        blueprintRoutes,
        recipes,
        adversaryWrapper,
        disposition,
        error,
        partialError,
        failedBlueprintIds,
        ...(errorMessage ? { errorMessage } : {}),
    };
}
