import recipes from "../../data/_generated/farming-crafting-recipes.v1.auto.json";
import dependencies from "../../data/_generated/farming-crafting-dependencies.v1.auto.json";
import type { RequirementRecipe } from "../logic/sharedRequirementEngine";

export const PRODUCTION_CRAFTING_RECIPES = recipes as Record<string, RequirementRecipe[]>;
type PreferredRecipe = {
    id: string;
    outputQuantity: number | null;
    provenance: "alecaframe" | "wfcd" | "wiki-blueprint" | "public-export";
    ingredients: RequirementRecipe["ingredients"];
    blueprintRequirements: Array<{ itemId: string; count: number }>;
};
const byBlueprint = new Map<string, PreferredRecipe[]>();
const byOutput = new Map<string, PreferredRecipe[]>();
for (const rows of Object.values(PRODUCTION_CRAFTING_RECIPES)) {
    for (const recipe of rows) {
        const provenance = recipe.id.startsWith("alecaframe:") ? "alecaframe" as const
            : recipe.id.startsWith("public-export:") ? "public-export" as const
            : recipe.id.startsWith("warframe-wiki:") ? "wiki-blueprint" as const : "wfcd" as const;
        const preferred = { id: recipe.id, outputQuantity: recipe.outputQuantity, provenance, ingredients: recipe.ingredients, blueprintRequirements: recipe.blueprints };
        const outputs = byOutput.get(recipe.outputItemId) ?? [];
        outputs.push(preferred);
        byOutput.set(recipe.outputItemId, outputs);
        for (const blueprint of recipe.blueprints) {
            const uses = byBlueprint.get(blueprint.itemId) ?? [];
            uses.push(preferred);
            byBlueprint.set(blueprint.itemId, uses);
        }
    }
}

export const getProductionRecipesForOutput = (id: string) => byOutput.get(id) ?? [];
export const getProductionRecipesForBlueprint = (id: string) => byBlueprint.get(id) ?? [];
export type ProductionCraftingUse = { recipeId: string; outputItemId: string; count: number; kind: "ingredient" | "blueprint" };
const reverse = dependencies as Record<string, ProductionCraftingUse[]>;
export const getProductionCraftingUses = (id: string): readonly ProductionCraftingUse[] => reverse[id] ?? [];
