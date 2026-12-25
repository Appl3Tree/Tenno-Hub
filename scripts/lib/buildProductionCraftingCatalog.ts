import { readFileSync } from "node:fs";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { isNonPlayableCatalogRecord } from "../../src/domain/catalog/unreleasedCatalogRecords";
import { isExcludedFoundryBlueprintId, isExcludedFoundryRecipe, isNonFoundryOutputCatalogId } from "../../src/domain/items/foundryRecipePolicy";
import { validateFoundryRecipeGraphInvariants } from "../../src/domain/items/foundryRecipeValidation";
import { WfcdCraftingProductsSchema, NormalizedRecipeSchema } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import craftingProductsJson from "../../src/data/_generated/wfcd-crafting-products.v1.auto.json";
import approvedRecipes from "../../src/data/_generated/farming-recipes.v1.auto.json";
import { buildRestorativeBatchRecipes } from "./restorativeBatchRecipes";
import { buildLandingCraftRecipes } from "./landingCraftRewardIndex";
import { buildExportedFoundryRecipes } from "./exportedFoundryRecipes";
import { applyFarmingPlannerOverrides, FarmingPlannerOverrideSetSchema } from "./farmingPlannerOverrides";
import { loadFoundryRecipeExports, projectExportRecipe } from "./foundryRecipeExports";

/** Only exact blueprint/output joins contribute fields. Neither the runtime graph nor a name fallback is an input. */
export function buildProductionCraftingCatalog(): Record<string, RequirementRecipe[]> {
    const exports = loadFoundryRecipeExports();
    const catalog = FULL_CATALOG.recordsById;
    const recipes: Record<string, RequirementRecipe[]> = Object.create(null);
    const selectedPairs = new Set<string>();
    const pairKey = (blueprintId: string, outputItemId: string) => JSON.stringify([blueprintId, outputItemId]);

    const append = (recipe: RequirementRecipe) => {
        if (isExcludedFoundryRecipe(recipe) || isNonPlayableCatalogRecord(recipe.outputItemId)
            || recipe.blueprints.some(bp => isNonPlayableCatalogRecord(bp.itemId))) return;
        const keys = recipe.blueprints.map(bp => pairKey(bp.itemId, recipe.outputItemId));
        if (keys.every(key => selectedPairs.has(key))) return;
        for (const key of keys) {
            if (selectedPairs.has(key)) throw new Error(`Overlapping blueprint requirements on ${recipe.id}: ${key}`);
            selectedPairs.add(key);
        }
        (recipes[recipe.outputItemId] ??= []).push(recipe);
    };

    const appendExact = (id: string, blueprintId: string, outputItemId: string) => {
        if (isExcludedFoundryBlueprintId(blueprintId) || isNonFoundryOutputCatalogId(outputItemId)
            || isNonPlayableCatalogRecord(blueprintId)) return;
        const row = exports.lookup(blueprintId, outputItemId);
        if (!row) throw new Error(`Recipe source has no exact blueprint/output match: ${blueprintId} -> ${outputItemId}`);
        append(projectExportRecipe(id, blueprintId, row));
    };

    const overrides = FarmingPlannerOverrideSetSchema.parse(JSON.parse(readFileSync(
        new URL("../data/farmingPlannerOverrides.v1.json", import.meta.url), "utf8",
    )));
    const applied = applyFarmingPlannerOverrides({
        recipe: Object.fromEntries(approvedRecipes.map(recipe => [recipe.id, recipe])),
    }, { ...overrides, overrides: overrides.overrides.filter(entry => entry.entity === "recipe" && entry.targetKey.startsWith("alecaframe:")) }, { onlyEntities: ["recipe"] });
    const stale = applied.diagnostics.filter(entry => entry.status === "stale");
    if (stale.length) throw new Error(`Stale AlecaFrame recipe overrides: ${stale.map(entry => entry.id).join(", ")}`);
    for (const candidate of Object.values(applied.collections.recipe ?? {})) {
        const recipe = NormalizedRecipeSchema.parse(candidate);
        if (recipe.blueprintRequirements.length !== 1 || recipe.blueprintRequirements[0]!.count !== 1) {
            throw new Error(`Unreconciled blueprint requirement on ${recipe.id}`);
        }
        appendExact(recipe.id, recipe.blueprintRequirements[0]!.itemId, recipe.outputItemId);
    }

    for (const product of WfcdCraftingProductsSchema.parse(craftingProductsJson).recipes) {
        if (isNonFoundryOutputCatalogId(product.outputItemId)) continue;
        // A blueprint-shaped ingredient is not a recipe identity unless its exact export result is this output.
        const candidates = product.components.filter(component => exports.lookup(component.itemId, product.outputItemId));
        if (candidates.length !== 1) throw new Error(`Unresolved WFCD recipe identity: ${product.outputItemId} (${candidates.length} exact matches)`);
        const bp = candidates[0]!;
        appendExact(product.id, bp.itemId, product.outputItemId);
    }

    const supplemental = [
        ...buildExportedFoundryRecipes(catalog),
        ...buildRestorativeBatchRecipes(Buffer.from(JSON.stringify(exports.plus)), catalog),
        ...buildLandingCraftRecipes(catalog, exports.plus),
    ];
    for (const row of supplemental) appendExact(row.id, row.blueprints[0]!.itemId, row.outputItemId);

    for (const rows of Object.values(recipes)) rows.sort((a, b) => a.id.localeCompare(b.id));
    const violations = validateFoundryRecipeGraphInvariants({ recipesByOutput: recipes, catalog });
    if (violations.length) {
        const preview = violations.slice(0, 10).map(v => `[${v.code}] ${v.recipeId}: ${v.detail}`).join("\n");
        throw new Error(`Foundry recipe graph invariant check failed (${violations.length} violations):\n${preview}`);
    }
    return recipes;
}
