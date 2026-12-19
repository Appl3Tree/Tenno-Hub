import { describe, expect, it } from "vitest";
import inventoryMetaJson from "../../../data/_generated/inventory-item-meta.auto.json";
import { seedInventoryMeta, type InventoryMetaRecord } from "../../catalog/inventoryMetaLoader";
import { searchCatalogEntities } from "../globalSearch";
import { TIMED_BOOSTER_EFFECTS } from "../../items/timedBoosterEffects";

seedInventoryMeta(inventoryMetaJson as InventoryMetaRecord[]);

describe("resource catalog search", () => {
    it.each(TIMED_BOOSTER_EFFECTS)("finds the applied $label effect", ({ label, path }) => {
        expect(searchCatalogEntities(label, 20).some(result => result.id === path)).toBe(true);
    });
    it.each([
        ["Salvage", "Salvage"], ["Nano Spores", "Nanospores"], ["Ferrite", "Ferrite"],
        ["Alloy Plate", "AlloyPlate"], ["Polymer Bundle", "PolymerBundle"],
    ])("finds the canonical %s inventory item", (name, path) => {
        const results = searchCatalogEntities(name, 12);
        expect(results[0]?.id).toBe("/Lotus/Types/Items/MiscItems/" + path);
        expect(results.filter(result => result.name === name)).toHaveLength(1);
    });
});
