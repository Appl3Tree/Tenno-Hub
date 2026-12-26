import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { isExcludedFoundryBlueprintId, isNonFoundryOutputCatalogId } from "../../domain/items/foundryRecipePolicy";
import { getProductionRecipesForBlueprint, getProductionRecipesForOutput } from "../../domain/items/productionFarmingRecipes";

type Recipe = ReturnType<typeof getProductionRecipesForOutput>[number];
export type ItemRequirement = { catalogId: CatalogId; count: number };
export type ItemRequirementEdgeProvenance = Recipe["provenance"];
export type ItemRequirementTerminalReason = "no-recipe-required" | "unresolved";
export type ItemRequirementEdge = ItemRequirement & { provenance: ItemRequirementEdgeProvenance };
export type ItemRequirementResolution = {
    outputCatalogId: CatalogId;
    edges: ItemRequirementEdge[];
    terminalReason: ItemRequirementTerminalReason | null;
};

function preferredOutputRecipe(id: CatalogId): Recipe | undefined {
    let best: Recipe | undefined;
    for (const row of getProductionRecipesForOutput(id)) {
        const quantity = row.outputQuantity ?? Infinity;
        const bestQuantity = best?.outputQuantity ?? Infinity;
        if (!best || quantity < bestQuantity || (quantity === bestQuantity && row.id.localeCompare(best.id) < 0)) best = row;
    }
    return best;
}

export function getCraftingBlueprintCatalogIdForOutput(outputCatalogId: CatalogId): CatalogId | null {
    const parts = preferredOutputRecipe(outputCatalogId)?.blueprintRequirements;
    return parts?.length === 1 ? parts[0]!.itemId as CatalogId : null;
}

/** Legacy flat callers display one batch. The planner consumes all exact alternatives directly. */
export function resolveItemRequirementGraph(outputCatalogId: CatalogId): ItemRequirementResolution {
    const output = preferredOutputRecipe(outputCatalogId);
    if (output) {
        const parts = output.blueprintRequirements.length ? output.blueprintRequirements : output.ingredients;
        return {
            outputCatalogId,
            edges: parts.map(({ itemId, count }) => ({ catalogId: itemId as CatalogId, count, provenance: output.provenance })),
            terminalReason: null,
        };
    }
    const recipes = getProductionRecipesForBlueprint(outputCatalogId);
    if (recipes.length === 1) {
        const recipe = recipes[0]!;
        return {
            outputCatalogId,
            edges: recipe.ingredients.map(({ itemId, count }) => ({ catalogId: itemId as CatalogId, count, provenance: recipe.provenance })),
            terminalReason: null,
        };
    }
    return {
        outputCatalogId,
        edges: [],
        terminalReason: recipes.length > 1 || !FULL_CATALOG.recordsById[outputCatalogId]
            ? "unresolved"
            : isExcludedFoundryBlueprintId(outputCatalogId) || isNonFoundryOutputCatalogId(outputCatalogId)
                ? "no-recipe-required"
                : "unresolved",
    };
}

export function getItemRequirements(outputCatalogId: CatalogId): ItemRequirement[] {
    return resolveItemRequirementGraph(outputCatalogId).edges.map(({ catalogId, count }) => ({ catalogId, count }));
}
