import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import { CLAN_RESTORE_BLUEPRINTS, MARKET_RESTORATIVE_BATCHES } from "../../src/domain/items/clanRestoreBlueprints";

type Recipe = { resultType?: string; num?: number; buildPrice?: number; buildTime?: number;
    consumeOnUse?: boolean; ingredients?: Array<{ ItemType: string; ItemCount: number }> };

/** Public Export lists several reusable blueprints for the same output.
 * Preserve each batch and its exact blueprint as a separate Foundry recipe. */
export function buildRestorativeBatchRecipes(bytes: Buffer, catalog: Readonly<Record<string, unknown>>): RequirementRecipe[] {
    const recipes = JSON.parse(bytes.toString("utf8")) as Record<string, Recipe>;
    const smallMarketSingleRestores = [
        { path: "/Lotus/Types/StoreItems/Consumables/Restoratives/TeamAmmoTotemBlueprint", output: "/Lotus/Types/Restoratives/TeamAmmoTotem", quantity: 1 },
        { path: "/Lotus/Types/StoreItems/Consumables/Restoratives/TeamEnergyTotemBlueprint", output: "/Lotus/Types/Restoratives/TeamEnergyTotem", quantity: 1 },
        { path: "/Lotus/Types/StoreItems/Consumables/Restoratives/TeamHealTotemBlueprint", output: "/Lotus/Types/Restoratives/TeamHealTotem", quantity: 1 },
        { path: "/Lotus/Types/StoreItems/Consumables/Restoratives/TeamShieldTotemBlueprint", output: "/Lotus/Types/Restoratives/TeamShieldTotem", quantity: 1 },
    ];
    const expected = [
        ...CLAN_RESTORE_BLUEPRINTS.map(b => ({ path: b.path, output: b.outputPath, quantity: b.quantity })),
        ...smallMarketSingleRestores,
        ...MARKET_RESTORATIVE_BATCHES.map(b => ({ path: b.path, output: b.outputPath, quantity: 10 })),
        { path: "/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint", output: "/Lotus/Types/Restoratives/Cipher", quantity: 100 },
        { path: "/Lotus/Types/StoreItems/Consumables/LisetAirSupportHundredBlueprint", output: "/Lotus/Types/Restoratives/LisetAirSupport", quantity: 100 },
    ];
    return expected.map(({ path, output, quantity }) => {
        const recipe = recipes[path];
        if (!catalog["items:" + path] || !catalog["items:" + output] || !recipe || recipe.resultType !== output
            || recipe.num !== quantity || recipe.consumeOnUse !== false || !Number.isSafeInteger(recipe.buildPrice)
            || !Number.isSafeInteger(recipe.buildTime) || !recipe.ingredients?.length)
            throw new Error("Invalid exported restorative recipe: " + path);
        const ingredients = recipe.ingredients.map(part => {
            const itemId = "items:" + part.ItemType;
            if (!catalog[itemId] || !Number.isSafeInteger(part.ItemCount) || part.ItemCount < 1)
                throw new Error("Invalid restorative ingredient: " + itemId);
            return { itemId, count: part.ItemCount };
        });
        return { id: "public-export:" + path, outputItemId: "items:" + output, outputQuantity: quantity, ingredients,
            blueprints: [{ itemId: "items:" + path, count: 1, consumption: "reusable" as const }],
            buildCredits: recipe.buildPrice!, buildTimeSeconds: recipe.buildTime! };
    });
}
