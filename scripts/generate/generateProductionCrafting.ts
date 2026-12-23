import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildProductionCraftingCatalog, type ExportRecipeConsumptionRecord } from "../lib/buildProductionCraftingCatalog";
import { writeFileAtomically } from "../lib/warframeItemsData";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const exportRecipes = JSON.parse(
    readFileSync(path.join(root, "external/warframe-public-export-plus/raw/ExportRecipes.json"), "utf8"),
) as Record<string, ExportRecipeConsumptionRecord>;
const { recipesByOutput } = buildProductionCraftingCatalog(exportRecipes);
const reverse: Record<string, Array<{ recipeId: string; outputItemId: string; count: number; kind: "ingredient" | "blueprint" }>> = {};
for (const recipes of Object.values(recipesByOutput)) {
    for (const recipe of recipes) {
        for (const [kind, parts] of [["ingredient", recipe.ingredients], ["blueprint", recipe.blueprints]] as const) {
            for (const part of parts) {
                (reverse[part.itemId] ??= []).push({ recipeId: recipe.id, outputItemId: recipe.outputItemId, count: part.count, kind });
            }
        }
    }
}
const sortKeys = <T>(value: Record<string, T>) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
const dir = path.join(root, "src/data/_generated");
await writeFileAtomically(path.join(dir, "farming-crafting-recipes.v1.auto.json"), JSON.stringify(sortKeys(recipesByOutput)));
await writeFileAtomically(path.join(dir, "farming-crafting-dependencies.v1.auto.json"), JSON.stringify(sortKeys(reverse)));
console.log(`Production crafting: ${Object.values(recipesByOutput).flat().length} recipes, ${Object.keys(reverse).length} dependency identities.`);
