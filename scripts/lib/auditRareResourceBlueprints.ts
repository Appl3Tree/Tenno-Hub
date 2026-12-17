import { createHash } from "node:crypto";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

type ExportRecipe = { resultType: string; buildPrice: number; buildTime: number; consumeOnUse: boolean;
    num: number; platinumCost: number; excludeFromMarket?: boolean; ingredients: Array<{ ItemType: string; ItemCount: number }> };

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
    const entries = RARE_RESOURCE_BLUEPRINTS.map(({ blueprint, resource, market }) => {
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
    return { schemaVersion: 1, sourceSha256: createHash("sha256").update(bytes).digest("hex"), entries };
}
