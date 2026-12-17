import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AcquisitionCraftingMethods } from "./AcquisitionCraftingMethods";
import { parseSearchDetailHash } from "../../domain/search/searchDetailHash";
import { getCatalogIdForPath } from "../../domain/search/globalSearch";
import { PRODUCTION_CRAFTING_RECIPES } from "../../domain/items/productionFarmingRecipes";

describe("Foundry acquisition presentation", () => {
    it("shows exact Ruvox Blade inputs and links to its blueprint", () => {
        const id = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/EntFistIncarnonBlade";
        const html = renderToStaticMarkup(createElement(AcquisitionCraftingMethods, { recipes: PRODUCTION_CRAFTING_RECIPES[id] ?? [] }));
        expect(html).toContain("Foundry crafting");
        expect(html).toContain("Ruvox Blade Blueprint");
        expect(html).toContain("EntFistIncarnonBladeBlueprint");
        const links = [...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]!.replaceAll("&amp;", "&"));
        const blueprint = parseSearchDetailHash(links[0] ?? "");
        expect(blueprint).toEqual({ kind: "item", id: "/Lotus/Types/Recipes/Weapons/WeaponParts/EntFistIncarnonBladeBlueprint" });
        expect(getCatalogIdForPath(blueprint!.id)).toBe("items:/Lotus/Types/Recipes/Weapons/WeaponParts/EntFistIncarnonBladeBlueprint");
        expect(html).toContain("Consumption unverified");
        expect(html).toContain("Ingredient");
    });
    it("does not invent a crafting method for an item without a recipe", () => {
        expect(renderToStaticMarkup(createElement(AcquisitionCraftingMethods, { recipes: [] }))).toBe("");
    });
});
