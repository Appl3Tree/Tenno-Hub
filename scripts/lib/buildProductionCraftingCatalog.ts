import { buildRestorativeBatchRecipes } from "./restorativeBatchRecipes";
import { buildLandingCraftRecipes } from "./landingCraftRewardIndex";
import { buildExportedFoundryRecipes } from "./exportedFoundryRecipes";
import { isAdversaryBlueprintWrapperId } from "../../src/domain/catalog/adversaryBlueprintWrappers";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import craftingProductsJson from "../../src/data/_generated/wfcd-crafting-products.v1.auto.json";
import approvedRecipes from "../../src/data/_generated/farming-recipes.v1.auto.json";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getItemRequirements, getPublicCraftingBlueprintCatalogIdForOutput, resolveItemRequirementGraph } from "../../src/catalog/items/itemRequirements";
import { getAllWikiBlueprintReferencedCatalogIds, getWikiBlueprintCraftingMetadata } from "../../src/catalog/items/wikiBlueprintRequirements";
import { WfcdCraftingProductsSchema, NormalizedRecipeSchema } from "../../src/domain/items/normalizedFarmingData";
import { applyFarmingPlannerOverrides, FarmingPlannerOverrideSetSchema } from "./farmingPlannerOverrides";
import type { CatalogId } from "../../src/domain/catalog/loadFullCatalog";
import type { RequirementBlueprint, RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
export type ExportRecipeConsumptionRecord = {
    consumeOnUse?: boolean;
    resultType?: string;
};

/**
 * Update 45 (Tau) Warframe and Sentient weapon component blueprints verified
 * in WFCD All.json, DE official PC drop tables, and Warframe Wiki (Brysko,
 * Kullervo Prime, Vondar, Rain & Shine, Dabormu), whose Public Export Plus
 * ExportRecipes.json snapshot at commit 8ca032d0 predates Update 45.
 * ExportRecipes[path] always takes precedence once synced.
 */
const UPDATE_45_CONSUMED_COMPONENT_BLUEPRINT_PATHS: Readonly<Record<string, true>> = {
    "/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoChassisBlueprint": true,
    "/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoHelmetBlueprint": true,
    "/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoSystemsBlueprint": true,
    "/Lotus/Types/Recipes/WarframeRecipes/KullervoPrimeChassisBlueprint": true,
    "/Lotus/Types/Recipes/WarframeRecipes/KullervoPrimeHelmetBlueprint": true,
    "/Lotus/Types/Recipes/WarframeRecipes/KullervoPrimeSystemsBlueprint": true,
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SentBryskoShotgunBarrelBlueprint": true,
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SentBryskoShotgunReceiverBlueprint": true,
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SentBryskoShotgunStockBlueprint": true,
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SentEntBryskoFistLeftGauntletBlueprint": true,
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SentEntBryskoFistRightGauntletBlueprint": true,
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SentEntTonfaBladeBlueprint": true,
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SentEntTonfaHandleBlueprint": true,
};

type CatalogRecipeIndex = { recipesByOutput: Record<string, RequirementRecipe[]>; blueprintIds: Set<string>; itemIds: Set<string>; revision: number };
const asCatalogId = (value: string) => value as CatalogId;

export function buildProductionCraftingCatalog(
    exportRecipes: Readonly<Record<string, ExportRecipeConsumptionRecord>> = {},
): CatalogRecipeIndex {
    const hasExportRecipes = Object.keys(exportRecipes).length > 0;
    const resolveExportBlueprintConsumption = (
        blueprintItemId: string,
        outputItemId: string,
    ): RequirementBlueprint["consumption"] => {
        const blueprintPath = blueprintItemId.replace(/^(?:items|mods|modsets|rivens):/, "");
        const outputPath = outputItemId.replace(/^(?:items|mods|modsets|rivens):/, "");
        const exported = exportRecipes[blueprintPath];
        if (exported && typeof exported.consumeOnUse === "boolean") {
            if (exported.resultType === undefined || exported.resultType === outputPath) {
                return exported.consumeOnUse ? "consumed" : "reusable";
            }
        }
        if (hasExportRecipes && UPDATE_45_CONSUMED_COMPONENT_BLUEPRINT_PATHS[blueprintPath]) {
            return "consumed";
        }
        return "unknown";
    };
    const overrides = FarmingPlannerOverrideSetSchema.parse(JSON.parse(readFileSync(
        fileURLToPath(new URL("../data/farmingPlannerOverrides.v1.json", import.meta.url)), "utf8",
    )));
    const recipeOverrides = { ...overrides, overrides: overrides.overrides.filter((entry) => entry.entity === "recipe" && entry.targetKey.startsWith("alecaframe:")) };
    const applied = applyFarmingPlannerOverrides({
        recipe: Object.fromEntries(approvedRecipes.map((recipe) => [recipe.id, recipe])),
    }, recipeOverrides, { onlyEntities: ["recipe"] });
    const stale = applied.diagnostics.filter((entry) => entry.status === "stale");
    if (stale.length) throw new Error(`Stale AlecaFrame recipe overrides: ${stale.map((entry) => entry.id).join(", ")}`);
    const PRODUCTION_FARMING_RECIPES = Object.values(applied.collections.recipe ?? {}).map((recipe) => NormalizedRecipeSchema.parse(recipe));
    const data = WfcdCraftingProductsSchema.parse(craftingProductsJson);
    const recipesByOutput: Record<string, RequirementRecipe[]> = Object.create(null) as Record<string, RequirementRecipe[]>;
    const blueprintIds = new Set<string>();
    const itemIds = new Set<string>();
    const outputBlueprints = new Map<string, { itemId: string; count: number }>();

    for (const product of data.recipes) {
        itemIds.add(product.outputItemId);
        for (const component of product.components) itemIds.add(component.itemId);

        const resolution = resolveItemRequirementGraph(asCatalogId(product.outputItemId), { publicOnly: true });
        const blueprintEdge = resolution.edges.find((edge) =>
            edge.provenance === "wfcd-output-blueprint" || edge.provenance === "derived-output-blueprint",
        );
        if (blueprintEdge) {
            outputBlueprints.set(product.outputItemId, { itemId: String(blueprintEdge.catalogId), count: blueprintEdge.count });
            blueprintIds.add(String(blueprintEdge.catalogId));
            itemIds.add(String(blueprintEdge.catalogId));
        }
    }

    const localOutputIds = new Set(PRODUCTION_FARMING_RECIPES.map((recipe) => recipe.outputItemId));
    const publicProductsByOutput = new Map(data.recipes.map((product) => [product.outputItemId, product]));
    // The local AlecaFrame recipe record has higher field priority than Wiki
    // and WFCD fallbacks for the same exact output identity. Other outputs
    // remain on the public sources.
    for (const outputId of localOutputIds) {
        recipesByOutput[outputId] = [];
        outputBlueprints.delete(outputId);
    }
    for (const recipe of PRODUCTION_FARMING_RECIPES) {
        itemIds.add(recipe.outputItemId);
        const publicProduct = publicProductsByOutput.get(recipe.outputItemId);
        const publicBlueprint = getPublicCraftingBlueprintCatalogIdForOutput(recipe.outputItemId as CatalogId);
        const blueprints: RequirementBlueprint[] = recipe.blueprintRequirements.map((blueprint) => {
            const itemId = String(blueprint.itemId);
            itemIds.add(itemId);
            blueprintIds.add(itemId);
            return {
                itemId,
                count: blueprint.count,
                consumption: blueprint.consumedOnBuild === "yes"
                    ? "consumed"
                    : blueprint.consumedOnBuild === "no"
                        ? "reusable"
                        : publicBlueprint === itemId && publicProduct?.blueprintConsumed != null
                            ? publicProduct.blueprintConsumed ? "consumed" : "reusable"
                            : resolveExportBlueprintConsumption(itemId, String(recipe.outputItemId)),
            };
        });
        const ingredients = recipe.ingredients.map((ingredient) => {
            itemIds.add(ingredient.itemId);
            return { itemId: String(ingredient.itemId), count: ingredient.count };
        });
        const localRecipe: RequirementRecipe = {
            id: recipe.id,
            outputItemId: String(recipe.outputItemId),
            outputQuantity: recipe.outputQuantity,
            ingredients,
            blueprints,
            buildCredits: recipe.craftingCredits ?? publicProduct?.buildCredits ?? null,
            buildTimeSeconds: recipe.craftingTimeSeconds ?? publicProduct?.buildTimeSeconds ?? null,
        };
        (recipesByOutput[recipe.outputItemId] ??= []).push(localRecipe);
    }

    for (const product of data.recipes) {
        if (localOutputIds.has(product.outputItemId)) continue;
        const blueprint = outputBlueprints.get(product.outputItemId);
        const componentsById = new Map(product.components.map((component) => [component.itemId, component.count]));
        const blueprints: RequirementBlueprint[] = [];
        const ingredients = [] as RequirementRecipe["ingredients"];

        if (blueprint) {
            const exactCount = componentsById.get(blueprint.itemId) ?? blueprint.count;
            blueprints.push({
                itemId: blueprint.itemId,
                count: exactCount,
                consumption: product.blueprintConsumed === true
                    ? "consumed"
                    : product.blueprintConsumed === false
                        ? "reusable"
                        : resolveExportBlueprintConsumption(blueprint.itemId, product.outputItemId),
            });
        }

        for (const component of product.components) {
            if (blueprint?.itemId === component.itemId) continue;
            ingredients.push({ itemId: component.itemId, count: component.count });
        }

        const recipe: RequirementRecipe = {
            id: product.id,
            outputItemId: product.outputItemId,
            outputQuantity: product.outputQuantity,
            ingredients,
            blueprints,
            buildCredits: product.buildCredits,
            buildTimeSeconds: product.buildTimeSeconds,
        };
        (recipesByOutput[product.outputItemId] ??= []).push(recipe);
    }

    const wfcdOutputIds = new Set(data.recipes.map((product) => product.outputItemId));
    for (const outputId of getAllWikiBlueprintReferencedCatalogIds()) {
        const outputItemId = String(outputId);
        if (wfcdOutputIds.has(outputItemId) || localOutputIds.has(outputItemId)) continue;
        const resolution = resolveItemRequirementGraph(outputId, { publicOnly: true });
        const blueprintEdge = resolution.edges.find((edge) =>
            edge.provenance === "wfcd-output-blueprint" || edge.provenance === "derived-output-blueprint",
        );
        if (!blueprintEdge) continue;
        const blueprintItemId = String(blueprintEdge.catalogId);
        const materialRequirements = getItemRequirements(blueprintEdge.catalogId, { publicOnly: true });
        if (materialRequirements.length === 0) continue;

        itemIds.add(outputItemId);
        itemIds.add(blueprintItemId);
        blueprintIds.add(blueprintItemId);
        for (const material of materialRequirements) itemIds.add(String(material.catalogId));
        const metadata = getWikiBlueprintCraftingMetadata(blueprintEdge.catalogId);
        // Wiki's manufacturing tables give one named result per component
        // blueprint. WFCD supplies batch quantities whenever an output is a
        // multi-unit recipe; this supplemental path is for missing nested parts.
        const recipe: RequirementRecipe = {
            id: `warframe-wiki:${blueprintItemId}`,
            outputItemId,
            outputQuantity: 1,
            ingredients: materialRequirements.map((material) => ({ itemId: String(material.catalogId), count: material.count })),
            blueprints: [{
                itemId: blueprintItemId,
                count: blueprintEdge.count,
                consumption: resolveExportBlueprintConsumption(blueprintItemId, outputItemId),
            }],
            buildCredits: metadata?.buildCredits ?? null,
            buildTimeSeconds: metadata?.buildTimeSeconds ?? null,
        };
        (recipesByOutput[outputItemId] ??= []).push(recipe);
    }

    for (const recipe of buildExportedFoundryRecipes(FULL_CATALOG.recordsById)) {
        const existing = recipesByOutput[recipe.outputItemId] ?? [];
        const blueprint = recipe.blueprints[0]!.itemId;
        if (!existing.some(row => row.blueprints.some(part => part.itemId === blueprint))) {
            (recipesByOutput[recipe.outputItemId] ??= []).push(recipe);
            blueprintIds.add(blueprint);
            for (const part of recipe.ingredients) itemIds.add(part.itemId);
            itemIds.add(recipe.outputItemId);
        }
    }
    const restorativeBytes = readFileSync(new URL("../../external/warframe-public-export-plus/raw/ExportRecipes.json", import.meta.url));
    for (const recipe of buildRestorativeBatchRecipes(restorativeBytes, FULL_CATALOG.recordsById)) {
        const blueprint = recipe.blueprints[0]!.itemId;
        const existing = recipesByOutput[recipe.outputItemId] ?? [];
        const matches = existing.filter(row => row.blueprints.some(part => part.itemId === blueprint));
        if (matches.length > 1 || (matches[0] && (matches[0].outputQuantity !== recipe.outputQuantity
            || matches[0].buildCredits !== recipe.buildCredits || matches[0].buildTimeSeconds !== recipe.buildTimeSeconds)))
            throw new Error("Conflicting restorative recipe: " + blueprint);
        if (!matches.length) (recipesByOutput[recipe.outputItemId] ??= []).push(recipe);
        blueprintIds.add(blueprint);
        itemIds.add(blueprint);
        itemIds.add(recipe.outputItemId);
        for (const part of recipe.ingredients) itemIds.add(part.itemId);
    }
    for (const recipe of buildLandingCraftRecipes(FULL_CATALOG.recordsById)) {
        if (recipesByOutput[recipe.outputItemId]?.length) throw new Error("Duplicate landing craft recipe: " + recipe.outputItemId);
        recipesByOutput[recipe.outputItemId] = [recipe];
        for (const blueprint of recipe.blueprints) blueprintIds.add(blueprint.itemId);
    }
    // Remove internal Kuva/Tenet Foundry-delivery wrapper recipes: adversary
    // vanquishes and Ergo Glast deliver the built weapon directly, not a craftable blueprint.
    for (const [outputId, recipes] of Object.entries(recipesByOutput)) {
        const filtered = recipes.filter(
            (recipe) => !recipe.blueprints.some((bp) => isAdversaryBlueprintWrapperId(bp.itemId)),
        );
        if (filtered.length === 0) delete recipesByOutput[outputId];
        else recipesByOutput[outputId] = filtered;
    }
    for (const id of [...blueprintIds]) {
        if (isAdversaryBlueprintWrapperId(id)) blueprintIds.delete(id);
    }
    for (const recipes of Object.values(recipesByOutput)) recipes.sort((a, b) => a.id.localeCompare(b.id));
    return { recipesByOutput, blueprintIds, itemIds, revision: 0 };
}
