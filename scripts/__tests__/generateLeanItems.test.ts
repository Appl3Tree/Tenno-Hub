import { describe, expect, it } from "vitest";
import { buildLeanItems } from "../generate/generateLeanItems";

describe("lean component blueprint identities", () => {
    it("does not treat a parent blueprint label on an ingredient as proof of a component recipe", () => {
        const parent = "/Lotus/Test/Weapon";
        const ingredient = "/Lotus/Test/SocketComponent";
        const candidate = "/Lotus/Test/SocketBlueprint";
        const allItems = [{
            name: "Test Weapon",
            uniqueName: parent,
            components: [{ name: "Socket", uniqueName: ingredient, drops: [{ type: "Test Weapon Blueprint" }] }],
        }];

        const withoutRecipe = buildLeanItems({}, allItems, {}, {}).items;
        expect(withoutRecipe[ingredient]).toMatchObject({ name: "Socket", categories: ["component"] });
        expect(withoutRecipe[candidate]).toBeUndefined();

        const withConflictingRecipe = buildLeanItems({}, allItems, {
            [candidate]: { resultType: parent },
        }, {
            [candidate]: ingredient,
        }).items;
        expect(withConflictingRecipe[candidate]).toBeUndefined();
    });

    it.each([
        {
            name: "Amniophysi Trophy",
            trophy: "/Lotus/Types/Items/ShipDecos/Deimos/FishTrophyInfestedCommonD",
            recipe: "/Lotus/Types/Items/Fish/Deimos/TrophyBlueprints/FishTrophyInfestedCommonDBlueprint",
            ingredient: "/Lotus/Types/Items/Fish/Deimos/InfestedCommonDFishItemLarge",
            ingredientName: "Amniophysi",
        },
        {
            name: "Boot Trophy",
            trophy: "/Lotus/Types/Items/ShipDecos/BothRareBootTrophy",
            recipe: "/Lotus/Types/Items/Fish/Eidolon/TrophyBlueprints/BothRareBootTrophyBlueprint",
            ingredient: "/Lotus/Types/Items/Fish/Eidolon/GrineerBootItem",
            ingredientName: "Boot",
        },
    ])("keeps the $name recipe distinct from its ingredient", ({ name, trophy, recipe, ingredient, ingredientName }) => {
        const { items } = buildLeanItems({ [trophy]: { name, path: trophy } }, [{
            name,
            uniqueName: trophy,
            components: [
                { name: "Blueprint", uniqueName: recipe },
                { name: ingredientName, uniqueName: ingredient, drops: [{ type: `${name} Blueprint` }] },
            ],
        }], { [recipe]: { resultType: trophy } }, {});

        expect(items[`${ingredient}Blueprint`]).toBeUndefined();
        expect(items[trophy]).toMatchObject({ name, path: trophy });
        expect(items[ingredient]).toMatchObject({ name: ingredientName, categories: ["component"] });
        expect(items[recipe]).toMatchObject({
            name: `${name} Blueprint`,
            categories: ["blueprint"],
            data: { resultItemType: trophy },
        });
    });

    it.each([
        {
            source: "published export",
            parentName: "Citrine Prime",
            parent: "/Lotus/Powersuits/Geode/CitrinePrime",
            componentName: "Neuroptics",
            component: "/Lotus/Types/Recipes/WarframeRecipes/CitrinePrimeHelmetComponent",
            recipe: "/Lotus/Types/Recipes/WarframeRecipes/CitrinePrimeHelmetBlueprint",
            retained: false,
        },
        {
            source: "retained export history",
            parentName: "Dabormu",
            parent: "/Lotus/Weapons/Sentients/SentEntTonfa/SentEntTonfaWeapon",
            componentName: "Blade",
            component: "/Lotus/Types/Recipes/Weapons/WeaponParts/SentEntTonfaBlade",
            recipe: "/Lotus/Types/Recipes/Weapons/WeaponParts/SentEntTonfaBladeBlueprint",
            retained: true,
        },
    ])("keeps an exact component blueprint backed by the $source", ({ parentName, parent, componentName, component, recipe, retained }) => {
        const blueprintName = `${parentName} ${componentName} Blueprint`;
        const { items } = buildLeanItems({}, [{
            name: parentName,
            uniqueName: parent,
            components: [{ name: componentName, uniqueName: component, drops: [{ type: blueprintName }] }],
        }], retained ? {} : { [recipe]: { resultType: component } }, retained ? { [recipe]: component } : {});

        expect(items[recipe]).toMatchObject({
            name: blueprintName,
            categories: ["blueprint"],
            data: { resultItemType: component },
        });
    });
});