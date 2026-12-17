import { readFileSync } from "node:fs";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";

type ExportRecipe = { resultType: string; num: number; buildPrice: number; buildTime: number;
    consumeOnUse: boolean; ingredients: Array<{ ItemType: string; ItemCount: number }> };

/** Compile the documented Foundry recipes for legacy helmets and Eidolon Lenses.
 * Other export entries include unlockers and conversions with different semantics.
 */
export function buildExportedFoundryRecipes(catalog: Readonly<Record<string, unknown>>): RequirementRecipe[] {
    const exports = JSON.parse(readFileSync(new URL("../../external/warframe-public-export-plus/raw/ExportRecipes.json", import.meta.url), "utf8")) as Record<string, ExportRecipe>;
    const result: RequirementRecipe[] = [];
    for (const [path, recipe] of Object.entries(exports)) {
        const helmet = /^\/Lotus\/Types\/Recipes\/Helmets\/Statless(?:V2)?[A-Za-z]+AltHelmetBlueprint$/.test(path);
        const lens = /^\/Lotus\/Types\/Recipes\/Lens\/(?:Attack|Defense|Power|Tactic|Ward)LensOstronConvertBlueprint$/.test(path);
        if (!helmet && !lens) continue;
        const blueprint = "items:" + path, output = "items:" + recipe.resultType;
        if (!recipe.consumeOnUse || !catalog[blueprint] || !catalog[output] || !Number.isSafeInteger(recipe.num) || recipe.num < 1
            || !Number.isSafeInteger(recipe.buildPrice) || recipe.buildPrice < 0 || !Number.isSafeInteger(recipe.buildTime) || recipe.buildTime < 0
            || !Array.isArray(recipe.ingredients) || !recipe.ingredients.length) throw new Error("Invalid exported Foundry recipe: " + path);
        const ingredients = recipe.ingredients.map(part => {
            const itemId = "items:" + part.ItemType;
            if (!catalog[itemId] || !Number.isSafeInteger(part.ItemCount) || part.ItemCount < 1) throw new Error("Invalid exported ingredient: " + itemId);
            return { itemId, count: part.ItemCount };
        });
        result.push({ id: "public-export:" + path, outputItemId: output, outputQuantity: recipe.num,
            ingredients, blueprints: [{ itemId: blueprint, count: 1, consumption: "consumed" }],
            buildCredits: recipe.buildPrice, buildTimeSeconds: recipe.buildTime });
    }
    if (result.length !== 32) throw new Error("Exported helmet or Eidolon Lens recipe inventory changed: " + result.length);
    return result.sort((a, b) => a.id.localeCompare(b.id));
}
