import recipes from "../../data/_generated/farming-crafting-recipes.v1.auto.json";
import type { RequirementRecipe } from "../logic/sharedRequirementEngine";

export const PRODUCTION_CRAFTING_RECIPES = recipes as Record<string, RequirementRecipe[]>;
export type ProductionCraftingUse = { recipeId: string; outputItemId: string; count: number; kind: "ingredient" | "blueprint" };
type PreferredRecipe = {
    id: string;
    outputQuantity: number | null;
    provenance: "alecaframe" | "wfcd" | "wiki-blueprint" | "public-export";
    ingredients: RequirementRecipe["ingredients"];
    blueprintRequirements: Array<{ itemId: string; count: number }>;
};
const byBlueprint = new Map<string, PreferredRecipe[]>();
const byOutput = new Map<string, PreferredRecipe[]>();
const reverse = new Map<string, ProductionCraftingUse[]>();
for (const rows of Object.values(PRODUCTION_CRAFTING_RECIPES)) {
    for (const recipe of rows) {
        const provenance = recipe.id.startsWith("alecaframe:") ? "alecaframe" as const
            : recipe.id.startsWith("public-export:") ? "public-export" as const
            : recipe.id.startsWith("warframe-wiki:") ? "wiki-blueprint" as const : "wfcd" as const;
        const preferred = { id: recipe.id, outputQuantity: recipe.outputQuantity, provenance, ingredients: recipe.ingredients, blueprintRequirements: recipe.blueprints };
        const outputs = byOutput.get(recipe.outputItemId) ?? [];
        outputs.push(preferred);
        byOutput.set(recipe.outputItemId, outputs);
        for (const ingredient of recipe.ingredients) {
            const uses = reverse.get(ingredient.itemId);
            const entry: ProductionCraftingUse = {
                recipeId: recipe.id,
                outputItemId: recipe.outputItemId,
                count: ingredient.count,
                kind: "ingredient",
            };
            if (uses) uses.push(entry);
            else reverse.set(ingredient.itemId, [entry]);
        }
        for (const blueprint of recipe.blueprints) {
            const uses = byBlueprint.get(blueprint.itemId) ?? [];
            uses.push(preferred);
            byBlueprint.set(blueprint.itemId, uses);
            const revUses = reverse.get(blueprint.itemId);
            const revEntry: ProductionCraftingUse = {
                recipeId: recipe.id,
                outputItemId: recipe.outputItemId,
                count: blueprint.count,
                kind: "blueprint",
            };
            if (revUses) revUses.push(revEntry);
            else reverse.set(blueprint.itemId, [revEntry]);
        }
    }
}

export const getProductionRecipesForOutput = (id: string) => byOutput.get(id) ?? [];
export const getProductionRecipesForBlueprint = (id: string) => byBlueprint.get(id) ?? [];
export const getProductionCraftingUses = (id: string): readonly ProductionCraftingUse[] => reverse.get(id) ?? [];

/** An ambiguous blueprint must not borrow the inputs or quantity of a different recipe. */
export function getExactProductionRecipeForBlueprint(id: string): RequirementRecipe | undefined {
    let recipe: RequirementRecipe | undefined;
    for (const use of getProductionCraftingUses(id)) {
        if (use.kind !== "blueprint") continue;
        const match = PRODUCTION_CRAFTING_RECIPES[use.outputItemId]?.find(row => row.id === use.recipeId);
        if (recipe && match !== recipe) return undefined;
        recipe = match;
    }
    return recipe;
}
