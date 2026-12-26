import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRODUCTION_CRAFTING_RECIPES } from "../../src/domain/items/productionFarmingRecipes";
import { auditRareResourceBlueprints, auditRareResourceCraftingRecipes, migrateRemovedRareResourceRecipeFingerprint, RARE_RESOURCE_BLUEPRINTS } from "../lib/auditRareResourceBlueprints";
import { researchFingerprint } from "../lib/researchFingerprint";
import { buildSalvageJunctionTaskRoute } from "../lib/salvageJunctionTaskRoute";

const bytes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
const routes = RARE_RESOURCE_BLUEPRINTS.filter(entry => entry.market).map(entry => ({
    ...buildSalvageJunctionTaskRoute(),
    rewardItemId: "items:/Lotus/Types/Recipes/Components/" + entry.blueprint + "ResourceBlueprint",
    sourceId: "data:market/platinum", sourceKind: "market" as const, availability: "available" as const,
    quantityMin: 1, quantityMax: 1, costs: [{ currencyId: "currency:platinum", amount: 100 }],
}));

describe("rare resource blueprint evidence", () => {
    it("distinguishes three documented purchases from three excluded recipes", () => {
        const report = auditRareResourceBlueprints(bytes, routes);
        expect(report.entries.filter(entry => entry.market)).toHaveLength(3);
        expect(report.entries.filter(entry => !entry.market)).toHaveLength(3);
        expect(report.entries.every(entry => entry.reusable && entry.outputQuantity === 1)).toBe(true);
    });
    it("rejects an invented Market offer or a changed price", () => {
        expect(() => auditRareResourceBlueprints(bytes, routes.slice(1))).toThrow();
        expect(() => auditRareResourceBlueprints(bytes, [...routes, { ...routes[0]!,
            rewardItemId: "items:/Lotus/Types/Recipes/Components/MorphicsResourceBlueprint" }])).toThrow();
    });
    it("keeps the three live Foundry recipes without allowing an internal blueprint back into planning", () => {
        const { entries } = auditRareResourceBlueprints(bytes, routes);
        auditRareResourceCraftingRecipes(entries, PRODUCTION_CRAFTING_RECIPES);
        const cell = entries.find((entry) => entry.outputId.endsWith("/OrokinCell"))!;
        const morphics = entries.find((entry) => entry.outputId.endsWith("/Morphic"))!;
        const recipe = PRODUCTION_CRAFTING_RECIPES[cell.outputId]![0]!;
        const leakedRecipe = { ...recipe, id: "unsafe-internal-recipe", outputItemId: morphics.outputId,
            blueprints: [{ ...recipe.blueprints[0]!, itemId: morphics.id }] };
        expect(() => auditRareResourceCraftingRecipes(entries, { ...PRODUCTION_CRAFTING_RECIPES,
            [morphics.outputId]: [leakedRecipe] })).toThrow(/Internal rare resource blueprint leaked.*Morphics/);
        expect(() => auditRareResourceCraftingRecipes(entries, { ...PRODUCTION_CRAFTING_RECIPES,
            [cell.outputId]: [{ ...recipe, buildCredits: recipe.buildCredits! + 1 }] })).toThrow(/Rare resource crafting recipe changed.*OrokinCell/);
    });
    it("updates a bounded receipt only for exact removal of the internal recipe", () => {
        const { entries } = auditRareResourceBlueprints(bytes, routes);
        const entry = entries.find(({ id }) => id.endsWith("/ControlModuleResourceBlueprint"))!;
        const unchangedRoutes = [{ ...buildSalvageJunctionTaskRoute(), rewardItemId: entry.outputId }];
        const beforeRecipe = {
            id: "alecaframe:/Lotus/Types/Items/MiscItems/ControlModule", outputItemId: entry.outputId,
            outputQuantity: 1, buildCredits: 15000, buildTimeSeconds: 3600,
            ingredients: ([["AlloyPlate", 10_000], ["Ferrite", 10_000], ["Nanospores", 25_000], ["Salvage", 10_000]] as const)
                .map(([item, count]) => ({ itemId: `items:/Lotus/Types/Items/MiscItems/${item}`, count })),
            blueprints: [{ itemId: entry.id, count: 1, consumption: "reusable" as const }],
        };
        const before = researchFingerprint({ routes: unchangedRoutes, recipes: [beforeRecipe] });
        expect(migrateRemovedRareResourceRecipeFingerprint(entry, before, unchangedRoutes, []))
            .toBe(researchFingerprint({ routes: unchangedRoutes, recipes: [] }));
        expect(migrateRemovedRareResourceRecipeFingerprint(entry, before, [{ ...unchangedRoutes[0]!, quantityMax: 2 }], []))
            .toBe(before);
        expect(migrateRemovedRareResourceRecipeFingerprint(entry, before, unchangedRoutes, [beforeRecipe])).toBe(before);
    });
    it("rejects changed export evidence", () => {
        const recipes = JSON.parse(bytes.toString("utf8"));
        recipes["/Lotus/Types/Recipes/Components/MorphicsResourceBlueprint"].excludeFromMarket = false;
        expect(() => auditRareResourceBlueprints(Buffer.from(JSON.stringify(recipes)), routes)).toThrow();
    });
});
