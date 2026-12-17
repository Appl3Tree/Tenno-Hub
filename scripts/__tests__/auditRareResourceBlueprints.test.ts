import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { auditRareResourceBlueprints, RARE_RESOURCE_BLUEPRINTS } from "../lib/auditRareResourceBlueprints";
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
    it("rejects changed export evidence", () => {
        const recipes = JSON.parse(bytes.toString("utf8"));
        recipes["/Lotus/Types/Recipes/Components/MorphicsResourceBlueprint"].excludeFromMarket = false;
        expect(() => auditRareResourceBlueprints(Buffer.from(JSON.stringify(recipes)), routes)).toThrow();
    });
});
