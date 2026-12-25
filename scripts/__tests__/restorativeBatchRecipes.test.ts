import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { PRODUCTION_CRAFTING_RECIPES } from "../../src/domain/items/productionFarmingRecipes";
import { buildRestorativeBatchRecipes } from "../lib/restorativeBatchRecipes";

const bytes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
describe("restorative batch recipes", () => {
    it("projects every reusable Clan/Market batch, 100x Cipher, and 100x Air Support into the shared planner", () => {
        const recipes = buildRestorativeBatchRecipes(bytes, FULL_CATALOG.recordsById);
        expect(recipes).toHaveLength(23);
        for (const recipe of recipes) {
            const matches = (PRODUCTION_CRAFTING_RECIPES[recipe.outputItemId] ?? [])
                .filter(r => r.blueprints.some(b => b.itemId === recipe.blueprints[0]!.itemId));
            expect(matches).toHaveLength(1);
            expect(matches[0]).toMatchObject({ outputQuantity: recipe.outputQuantity, blueprints: recipe.blueprints,
                buildCredits: recipe.buildCredits, buildTimeSeconds: recipe.buildTimeSeconds });
        }
    });
    it("rejects missing exact identities", () => {
        expect(() => buildRestorativeBatchRecipes(bytes, {})).toThrow();
    });
});
