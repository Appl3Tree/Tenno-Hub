import { describe, expect, it } from "vitest";
import { searchCatalogEntities } from "../globalSearch";

describe("resource catalog search", () => {
    it.each([
        ["Salvage", "Salvage"], ["Nano Spores", "Nanospores"], ["Ferrite", "Ferrite"],
        ["Alloy Plate", "AlloyPlate"], ["Polymer Bundle", "PolymerBundle"],
    ])("finds the canonical %s inventory item", (name, path) => {
        const results = searchCatalogEntities(name, 12);
        expect(results[0]?.id).toBe("/Lotus/Types/Items/MiscItems/" + path);
        expect(results.filter(result => result.name === name)).toHaveLength(1);
    });
});
