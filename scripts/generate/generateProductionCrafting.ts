import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildProductionCraftingCatalog } from "../lib/buildProductionCraftingCatalog";
import { writeFileAtomically } from "../lib/warframeItemsData";
import { buildReverseCraftingDependencies } from "../../src/domain/items/foundryRecipeValidation";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const recipesByOutput = buildProductionCraftingCatalog();
const reverse = buildReverseCraftingDependencies(recipesByOutput);
const sortKeys = <T>(value: Record<string, T>) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
const dir = path.join(root, "src/data/_generated");
await writeFileAtomically(path.join(dir, "farming-crafting-recipes.v1.auto.json"), JSON.stringify(sortKeys(recipesByOutput)));
await writeFileAtomically(path.join(dir, "farming-crafting-dependencies.v1.auto.json"), JSON.stringify(reverse));
console.log(`Production crafting: ${Object.values(recipesByOutput).flat().length} recipes, ${Object.keys(reverse).length} dependency identities.`);
