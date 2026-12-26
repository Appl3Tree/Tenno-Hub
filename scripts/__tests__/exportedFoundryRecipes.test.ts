import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { buildExportedFoundryRecipes } from "../lib/exportedFoundryRecipes";
import { buildProductionCraftingCatalog } from "../lib/buildProductionCraftingCatalog";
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

    it("restores the six exact live action, quest, and amp recipes without inventing material slots", () => {
        const recipes = buildProductionCraftingCatalog();
        const components = "items:/Lotus/Types/Recipes/Components/";
        const chroma = "items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBeacon";
        const mote = "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/";
        const material = "items:/Lotus/Types/Items/MiscItems/";
        for (const [blueprintId, outputId, buildCredits, buildTimeSeconds] of [
            [`${components}BrandRemovalBlueprint`, `${components}BrandRemovalFakeItem`, 5000, 60],
            [`${components}VorBoltRemoverBlueprint`, `${components}VorBoltRemoverFakeItem`, 100, 10],
            [`${chroma}ABlueprint`, `${chroma}AComponent`, 5000, 10],
            [`${chroma}BBlueprint`, `${chroma}BComponent`, 5000, 10],
            [`${chroma}CBlueprint`, `${chroma}CComponent`, 5000, 10],
            [`${mote}OperatorTrainingAmpBlueprint`, `${mote}OperatorTrainingAmpWeapon`, 1000, 600],
        ] as const) {
            expect(recipes[outputId]).toMatchObject([{ outputItemId: outputId, outputQuantity: 1, buildCredits, buildTimeSeconds,
                blueprints: [{ itemId: blueprintId, count: 1, consumption: "consumed" }] }]);
        }
        expect(recipes[`${components}BrandRemovalFakeItem`]?.[0]?.ingredients).toEqual([
            { itemId: `${material}Morphic`, count: 1 }, { itemId: `${material}NeuralSensor`, count: 1 },
            { itemId: `${material}Neurode`, count: 1 }, { itemId: `${material}OxiumAlloy`, count: 20 },
        ]);
        expect(recipes[`${chroma}CComponent`]?.[0]?.ingredients).toEqual([
            { itemId: `${material}Circuits`, count: 100 }, { itemId: `${material}Salvage`, count: 2000 },
            { itemId: `${chroma}AComponent`, count: 1 }, { itemId: `${chroma}BComponent`, count: 1 },
        ]);
        expect(recipes[`${mote}SentAmpTrainingBarrel`]).toBeUndefined();
    });
});
