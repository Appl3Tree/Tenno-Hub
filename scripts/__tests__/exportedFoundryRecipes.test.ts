import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { buildExportedFoundryRecipes } from "../lib/exportedFoundryRecipes";
describe("exported Foundry recipes", () => {
    it("retains separate consumed helmet and Eidolon Lens blueprints", () => {
        const recipes = buildExportedFoundryRecipes(FULL_CATALOG.recordsById);
        expect(recipes).toHaveLength(32);
        const helmet = recipes.find(row => row.id.endsWith("StatlessAshAltHelmetBlueprint"));
        expect(helmet).toMatchObject({ buildCredits: 20000, buildTimeSeconds: 43200,
            blueprints: [{ itemId: "items:/Lotus/Types/Recipes/Helmets/StatlessAshAltHelmetBlueprint", count: 1, consumption: "consumed" }] });
        expect(helmet?.ingredients).toContainEqual({ itemId: "items:/Lotus/Types/Items/MiscItems/Salvage", count: 500 });
        const lens = recipes.find(row => row.id.endsWith("AttackLensOstronConvertBlueprint"));
        expect(lens).toMatchObject({ buildCredits: 25000, buildTimeSeconds: 86400 });
        expect(lens?.ingredients).toContainEqual({ itemId: "items:/Lotus/Types/Items/MiscItems/Eidolonium", count: 2 });
    });
});
