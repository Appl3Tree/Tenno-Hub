import { describe, expect, it } from "vitest";
import { normalizeAlecaFrameCrafting, type AlecaCraftingInput } from "../lib/alecaFrameCrafting";
import {
    auditNormalizedFarmingData,
    buildReverseRecipeDependencies,
    NormalizedFarmingDataSchema,
    type NormalizedFarmingData,
} from "../../src/domain/items/normalizedFarmingData";

const paths = {
    frame: "/Lotus/Weapons/Example/Frame",
    frameBlueprint: "/Lotus/Types/Recipes/Example/FrameBlueprint",
    part: "/Lotus/Types/Recipes/Example/FramePartComponent",
    partBlueprint: "/Lotus/Types/Recipes/Example/FramePartBlueprint",
    alloy: "/Lotus/Types/Items/Resources/AlloyPlate",
};

function fixture() {
    return {
        craftsByUUID: {
            [paths.frame]: {
                uniqueName: paths.frame,
                name: "Example Frame",
                num: 1,
                credits: 25000,
                time: 259200,
                components: [
                    { uniqueName: paths.frameBlueprint, name: "Blueprint", neededCount: 1, componentType: 0 },
                    {
                        uniqueName: paths.part,
                        name: "Part",
                        num: 1,
                        neededCount: 1,
                        componentType: 2,
                        components: [
                            { uniqueName: paths.partBlueprint, name: "Blueprint", neededCount: 1, componentType: 1 },
                            { uniqueName: paths.alloy, name: "Alloy Plate", neededCount: 50000, componentType: 2 },
                            { uniqueName: paths.alloy, name: "Alloy Plate", neededCount: 2500, componentType: 2 },
                        ],
                    },
                ],
            },
        },
        basicByPath: {
            [paths.frame]: { name: "Example Frame", categories: ["warframe"] },
            [paths.part]: { name: "Example Frame Part", categories: ["component"] },
            [paths.partBlueprint]: { name: "Blueprint", categories: ["component"], consumeOnBuild: false },
            [paths.alloy]: { name: "Alloy Plate", categories: ["resource"] },
        },
        sourceSha256: "a".repeat(64),
    };
}

describe("AlecaFrame crafting normalization", () => {
    it("keeps exact output and blueprint identities and separates nested recipes", () => {
        const result = normalizeAlecaFrameCrafting(fixture());
        const frame = result.data.recipes.find((recipe) => recipe.outputItemId === `items:${paths.frame}`)!;
        const part = result.data.recipes.find((recipe) => recipe.outputItemId === `items:${paths.part}`)!;

        expect(frame.outputQuantity).toBe(1);
        expect(frame.craftingCredits).toBe(25000);
        expect(frame.craftingTimeSeconds).toBe(259200);
        expect(frame.blueprintRequirements.map((row) => [row.itemId, row.count])).toEqual([[`items:${paths.frameBlueprint}`, 1]]);
        expect(frame.ingredients).toEqual([{ itemId: `items:${paths.part}`, count: 1 }]);
        expect(part.blueprintRequirements).toEqual([{
            itemId: `items:${paths.partBlueprint}`,
            count: 1,
            consumedOnBuild: "no",
        }]);
        expect(part.ingredients).toEqual([{ itemId: `items:${paths.alloy}`, count: 52500 }]);
        expect(result.data.items.find((item) => item.lotusPath === paths.partBlueprint)?.displayName).toBe("Example Frame Part Blueprint");
        expect(result.data.items.find((item) => item.lotusPath === paths.partBlueprint)?.kind).toBe("blueprint");
        expect(result.data.items.find((item) => item.lotusPath === paths.part)?.kind).toBe("component");
        expect(auditNormalizedFarmingData(result.data)).toEqual([]);
        expect(result.issues).toEqual([]);
    });

    it("preserves a recipe's batch yield instead of multiplying ingredient counts", () => {
        const input = fixture() as AlecaCraftingInput;
        const root = (input.craftsByUUID as Record<string, { num: number }>)[paths.frame];
        root.num = 3;

        const result = normalizeAlecaFrameCrafting(input);
        const recipe = result.data.recipes.find((row) => row.outputItemId === `items:${paths.frame}`)!;
        expect(recipe.outputQuantity).toBe(3);
        expect(recipe.runsPerAction).toBe(1);
        expect(recipe.ingredients).toEqual([{ itemId: `items:${paths.part}`, count: 1 }]);
    });

    it("does not infer blueprint identity from a recipe path alone", () => {
        const directPath = "/Lotus/Types/Recipes/Example/DirectDropPart";
        const input = fixture() as AlecaCraftingInput;
        const root = (input.craftsByUUID as Record<string, { components: Array<Record<string, unknown>> }>)[paths.frame];
        root.components.push({ uniqueName: directPath, name: "Direct Drop Part", neededCount: 1, componentType: 2 });
        (input.basicByPath as Record<string, unknown>)[directPath] = { name: "Direct Drop Part", categories: ["component"] };

        const result = normalizeAlecaFrameCrafting(input);
        const directItem = result.data.items.find((item) => item.lotusPath === directPath);
        expect(directItem?.kind).toBe("component");
        expect(result.data.recipes.some((recipe) => recipe.outputItemId === `items:${directPath}`)).toBe(false);
    });

    it("includes category catalog items beyond the craft graph and preserves mod catalog IDs", () => {
        const input = fixture() as AlecaCraftingInput;
        const catalogOnlyPath = "/Lotus/Types/Items/MiscItems/CatalogOnlyResource";
        const displayAliasPath = "/Lotus/Types/Items/MiscItems/SeparateIdentitySameDisplayName";
        const modPath = "/Lotus/Upgrades/Mods/Rifle/CatalogOnlyMod";
        input.categoryItemsByDataset = {
            Misc: [
                { uniqueName: catalogOnlyPath, name: "Catalog Only Resource" },
                { uniqueName: displayAliasPath, name: "Catalog Only Resource" },
            ],
            Mods: [{ uniqueName: modPath, name: "Catalog Only Mod" }],
        };
        input.basicByPath = {
            items: input.basicByPath,
            nodeXP: {},
            maxLevelOverrides: {},
        };

        const result = normalizeAlecaFrameCrafting(input);
        expect(result.data.items.find((item) => item.lotusPath === catalogOnlyPath)).toMatchObject({
            catalogId: `items:${catalogOnlyPath}`,
            displayName: "Catalog Only Resource",
            kind: "item",
            categories: ["Misc"],
        });
        expect(result.data.items.find((item) => item.lotusPath === displayAliasPath)?.catalogId).toBe(`items:${displayAliasPath}`);
        expect(result.data.items.filter((item) => item.displayName === "Catalog Only Resource")).toHaveLength(2);
        expect(result.data.items.find((item) => item.lotusPath === modPath)).toMatchObject({
            catalogId: `mods:${modPath}`,
            displayName: "Catalog Only Mod",
            kind: "mod",
            categories: ["Mods"],
        });
        expect(result.data.sources.some((source) => source.dataset === "json/Mods.json" && source.licenseDisposition === "local-only")).toBe(true);
        expect(auditNormalizedFarmingData(result.data)).toEqual([]);
        expect(result.issues).toEqual([]);
    });

    it("treats category drops as reward evidence and uses exact relic source paths", () => {
        const input = fixture() as AlecaCraftingInput;
        const relicPath = "/Lotus/Types/Keys/Relics/LithL1Intact";
        input.categoryItemsByDataset = {
            Components: [{
                uniqueName: paths.part,
                name: "Example Frame Part Blueprint",
                drops: [{
                    location: "Lith relic reward",
                    type: "Example Frame Part Blueprint",
                    chance: 13,
                    rarity: "Uncommon",
                    uniqueName: relicPath,
                }],
            }],
            Relics: [{ uniqueName: relicPath, name: "Lith L1 Relic" }],
        };

        const result = normalizeAlecaFrameCrafting(input);
        expect(result.data.acquisitionRoutes).toHaveLength(1);
        expect(result.data.acquisitionRoutes[0]).toMatchObject({
            rewardItemId: `items:${paths.partBlueprint}`,
            rewardAlias: { value: "Example Frame Part Blueprint" },
            sourceKind: "relic",
            inputs: [{ itemId: `items:${relicPath}`, count: 1 }],
            inputDisposition: "known",
            chance: { kind: "unknown" },
            costsDisposition: "unknown",
            prerequisitesDisposition: "unknown",
            context: { refinement: "intact", baseRelicId: `items:${relicPath}` },
        });
        expect(result.data.acquisitionRoutes[0]?.evidence.map((row) => row.field)).toContain("drops[0].location");
        expect(result.data.acquisitionRoutes[0]?.rewardItemId).not.toBe(`items:${paths.part}`);
        expect(result.data.acquisitionRoutes[0]?.evidence.map((row) => row.field)).toContain("explicit recipe blueprint requirement");
        expect(auditNormalizedFarmingData(result.data)).toEqual([]);
    });

    it("uses exact Relics.json reward paths and keeps relic opening separate from relic acquisition", () => {
        const input = fixture() as AlecaCraftingInput;
        const intactPath = "/Lotus/Types/Keys/Relics/LithL1Intact";
        const radiantPath = "/Lotus/Types/Keys/Relics/LithL1Radiant";
        input.categoryItemsByDataset = {
            Components: [{
                uniqueName: paths.part,
                name: "Example Frame Part Blueprint",
                drops: [{
                    location: "Lith L1 Radiant",
                    type: "Example Frame Part Blueprint",
                    chance: 13,
                    rarity: "Uncommon",
                    uniqueName: radiantPath,
                }],
            }],
            Relics: [
                { uniqueName: intactPath, name: "Lith L1 Intact", rewards: [], locations: ["Earth Defense"] },
                {
                    uniqueName: radiantPath,
                    name: "Lith L1 Radiant",
                    rewards: [{ item: { name: "Example Frame Part Blueprint", uniqueName: paths.partBlueprint }, chance: 13, rarity: "Uncommon" }],
                    locations: ["Earth Defense"],
                },
            ],
        };

        const result = normalizeAlecaFrameCrafting(input);
        const rewardRoute = result.data.acquisitionRoutes.find((route) => route.rewardItemId === `items:${paths.partBlueprint}`)!;
        const acquisitionRoute = result.data.acquisitionRoutes.find((route) => route.rewardItemId === `items:${radiantPath}` && route.context.locationLabel === "Earth Defense")!;

        expect(rewardRoute).toMatchObject({
            sourceKind: "relic",
            sourceId: expect.any(String),
            context: { refinement: "radiant", baseRelicId: `items:${intactPath}` },
            inputs: [{ itemId: `items:${radiantPath}`, count: 1 }],
            inputDisposition: "known",
            chance: { kind: "known", value: 0.13, semantics: "table-slot" },
            costsDisposition: "unknown",
        });
        expect(rewardRoute.rewardAlias.rationale).toContain("exact Lotus path");
        expect(acquisitionRoute).toMatchObject({
            sourceKind: "unknown",
            chance: { kind: "unknown" },
            context: { refinement: "radiant", baseRelicId: `items:${intactPath}` },
        });
        expect(result.data.acquisitionRoutes.length).toBe(3);
        expect(auditNormalizedFarmingData(result.data)).toEqual([]);
    });

    it("leaves ambiguous category reward labels unresolved instead of using the enclosing item", () => {
        const input = fixture() as AlecaCraftingInput;
        const ownerPath = "/Lotus/Types/Items/MiscItems/DropOwner";
        const duplicateA = "/Lotus/Types/Items/MiscItems/DuplicateA";
        const duplicateB = "/Lotus/Types/Items/MiscItems/DuplicateB";
        input.categoryItemsByDataset = {
            Misc: [
                { uniqueName: ownerPath, name: "Drop Owner", drops: [{ location: "Unknown source", type: "Duplicate Reward" }] },
                { uniqueName: duplicateA, name: "Duplicate Reward" },
                { uniqueName: duplicateB, name: "Duplicate Reward" },
            ],
        };

        const result = normalizeAlecaFrameCrafting(input);
        expect(result.data.acquisitionRoutes).toEqual([]);
        expect(result.issues.filter((issue) => issue.code === "ambiguous-drop-reward")).toHaveLength(1);
        expect(result.issues.some((issue) => issue.code === "unresolved-drop-reward")).toBe(false);
    });

    it("reports unsafe paths, unknown roles and invalid quantities", () => {
        const input = fixture() as AlecaCraftingInput;
        (input.craftsByUUID as Record<string, { components: Array<Record<string, unknown>> }>)[paths.frame].components.push(
            { uniqueName: "/Lotus/../outside", neededCount: 1, componentType: 2 },
            { uniqueName: paths.alloy, neededCount: 0, componentType: 2 },
            { uniqueName: paths.part, neededCount: 1, componentType: 7 },
        );
        const result = normalizeAlecaFrameCrafting(input);
        expect(result.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining([
            "invalid-path",
            "invalid-component-count",
            "unknown-component-role",
        ]));
    });
});

describe("normalized Farming Planner data integrity", () => {
    it("aggregates reverse dependencies per recipe and catches recipe cycles", () => {
        const evidence = [{ source: "maintainer" as const, dataset: "fixture", confidence: "verified" as const }];
        const item = (path: string) => ({
            catalogId: `items:${path}`,
            lotusPath: path,
            displayName: path.split("/").pop() ?? path,
            kind: "item" as const,
            categories: [],
            aliases: [],
            evidence,
        });
        const recipe = (outputPath: string, ingredientPath: string) => ({
            id: `fixture:${outputPath}`,
            outputItemId: `items:${outputPath}`,
            outputQuantity: 1,
            runsPerAction: 1,
            blueprintRequirements: [],
            ingredients: [{ itemId: `items:${ingredientPath}`, count: 2 }, { itemId: `items:${ingredientPath}`, count: 3 }],
            craftingCredits: 0,
            craftingTimeSeconds: 60,
            prerequisites: [],
            evidence,
        });
        const firstPath = "/Lotus/Items/Fixture/First";
        const secondPath = "/Lotus/Items/Fixture/Second";
        const data = NormalizedFarmingDataSchema.parse({
            schemaVersion: 2,
            sources: [{ source: "maintainer", dataset: "fixture", sha256: null, licenseDisposition: "permitted" }],
            items: [item(firstPath), item(secondPath)],
            recipes: [recipe(firstPath, secondPath), recipe(secondPath, firstPath)],
            acquisitionRoutes: [],
        }) as NormalizedFarmingData;

        expect(buildReverseRecipeDependencies(data.recipes)[`items:${secondPath}`]).toEqual([{
            recipeId: `fixture:${firstPath}`,
            outputItemId: `items:${firstPath}`,
            countPerAction: 5,
        }]);
        expect(auditNormalizedFarmingData(data).filter((issue) => issue.code === "recipe-cycle")).toHaveLength(1);
    });
});
