import { researchFingerprint } from "./researchFingerprint";
import { sha256SourceText } from "./sourceTextHash";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";

type ExportRecipe = { resultType: string; buildPrice: number; buildTime: number; consumeOnUse: boolean;
    num: number; platinumCost: number; excludeFromMarket?: boolean; ingredients: Array<{ ItemType: string; ItemCount: number }> };

export interface RareResourceBlueprintEntry {
    id: string;
    outputId: string;
    market: boolean;
    reusable: true;
    outputQuantity: number;
    buildCredits: number;
    buildTimeSeconds: number;
    ingredients: ExportRecipe["ingredients"];
}

export const RARE_RESOURCE_BLUEPRINTS = [
    { blueprint: "NeuralSensor", resource: "NeuralSensor", market: true },
    { blueprint: "Neurode", resource: "Neurode", market: true },
    { blueprint: "OrokinCell", resource: "OrokinCell", market: true },
    { blueprint: "Morphics", resource: "Morphic", market: false },
    { blueprint: "ControlModule", resource: "ControlModule", market: false },
    { blueprint: "Gallium", resource: "Gallium", market: false },
] as const;

/** Exported recipes can exist even when their blueprint is excluded from the Market. */
export function auditRareResourceBlueprints(bytes: Buffer, routes: readonly AcquisitionRoute[]) {
    const recipes = JSON.parse(bytes.toString("utf8")) as Record<string, ExportRecipe>;
    const entries = RARE_RESOURCE_BLUEPRINTS.map(({ blueprint, resource, market }): RareResourceBlueprintEntry => {
        const path = "/Lotus/Types/Recipes/Components/" + blueprint + "ResourceBlueprint";
        const id = "items:" + path;
        const recipe = recipes[path];
        if (!recipe || recipe.resultType !== "/Lotus/Types/Items/MiscItems/" + resource
            || recipe.consumeOnUse !== false || recipe.num !== 1 || recipe.buildPrice !== 15000
            || recipe.buildTime !== 3600 || recipe.platinumCost !== 100
            || Boolean(recipe.excludeFromMarket) !== !market
            || !recipe.ingredients.length || recipe.ingredients.some(i => !i.ItemType.startsWith("/Lotus/") || !Number.isSafeInteger(i.ItemCount) || i.ItemCount < 1))
            throw new Error("Rare resource blueprint export changed: " + path);
        const offers = routes.filter(r => r.rewardItemId === id && r.sourceId === "data:market/platinum");
        if (market ? offers.length !== 1 || offers[0]!.quantityMin !== 1 || offers[0]!.quantityMax !== 1
            || offers[0]!.costs.length !== 1 || offers[0]!.costs[0]?.currencyId !== "currency:platinum"
            || offers[0]!.costs[0]?.amount !== 100 || offers[0]!.availability !== "available"
            : offers.length !== 0) throw new Error("Rare resource blueprint Market conflict: " + id);
        return { id, outputId: "items:" + recipe.resultType, market, reusable: true,
            outputQuantity: recipe.num, buildCredits: recipe.buildPrice, buildTimeSeconds: recipe.buildTime,
            ingredients: recipe.ingredients };
    });
    return { schemaVersion: 1, sourceSha256: sha256SourceText(bytes), entries };
}

/** Advance a bounded receipt only when the exact dropped recipe is the sole change to its certified facts. */
export function migrateRemovedRareResourceRecipeFingerprint(
    entry: RareResourceBlueprintEntry,
    fingerprint: string,
    routes: readonly AcquisitionRoute[],
    currentRecipes: readonly RequirementRecipe[],
): string {
    if (entry.market || currentRecipes.length > 0) return fingerprint;
    const previousRecipe: RequirementRecipe = {
        id: `alecaframe:${entry.outputId.slice("items:".length)}`,
        outputItemId: entry.outputId,
        outputQuantity: entry.outputQuantity,
        ingredients: entry.ingredients.map(({ ItemType, ItemCount }) => ({ itemId: `items:${ItemType}`, count: ItemCount }))
            .sort((a, b) => a.itemId.localeCompare(b.itemId)),
        blueprints: [{ itemId: entry.id, count: 1, consumption: "reusable" }],
        buildCredits: entry.buildCredits,
        buildTimeSeconds: entry.buildTimeSeconds,
    };
    return researchFingerprint({ routes, recipes: [previousRecipe] }) === fingerprint
        ? researchFingerprint({ routes, recipes: currentRecipes })
        : fingerprint;
}

/** Public Market blueprints need their exact reusable recipe; internal templates must stay out of Foundry planning. */
export function auditRareResourceCraftingRecipes(
    entries: readonly RareResourceBlueprintEntry[],
    recipesByOutput: Readonly<Record<string, readonly RequirementRecipe[] | undefined>>,
): void {
    const excluded = new Set(entries.filter((entry) => !entry.market).map((entry) => entry.id));
    for (const recipes of Object.values(recipesByOutput)) {
        for (const recipe of recipes ?? []) {
            const leaked = recipe.blueprints.find(({ itemId }) => excluded.has(itemId))
                ?? recipe.ingredients.find(({ itemId }) => excluded.has(itemId));
            if (leaked) throw new Error("Internal rare resource blueprint leaked into Foundry planning: " + leaked.itemId);
        }
    }
    const sorted = (parts: readonly { itemId: string; count: number }[]) => [...parts].sort((a, b) => a.itemId.localeCompare(b.itemId));
    for (const entry of entries) {
        if (!entry.market) continue;
        const matches = recipesByOutput[entry.outputId]?.filter((recipe) => recipe.outputItemId === entry.outputId) ?? [];
        const [recipe] = matches;
        const expected = sorted(entry.ingredients.map((part) => ({ itemId: "items:" + part.ItemType, count: part.ItemCount })));
        const actual = recipe ? sorted(recipe.ingredients) : [];
        if (matches.length !== 1 || !recipe || recipe.outputQuantity !== entry.outputQuantity
            || recipe.buildCredits !== entry.buildCredits || recipe.buildTimeSeconds !== entry.buildTimeSeconds
            || recipe.blueprints.length !== 1 || recipe.blueprints[0]?.itemId !== entry.id
            || recipe.blueprints[0]?.consumption !== "reusable" || recipe.blueprints[0]?.count !== 1
            || actual.length !== expected.length || actual.some(({ itemId, count }, idx) =>
                itemId !== expected[idx]?.itemId || count !== expected[idx]?.count)) {
            throw new Error("Rare resource crafting recipe changed: " + entry.id);
        }
    }
}
