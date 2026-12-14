import { describe, expect, it } from "vitest";
import {
    rebuildFullCatalogFromRecords,
    type CatalogRecordBase,
} from "../loadFullCatalog";

function record(input: Partial<CatalogRecordBase> & Pick<CatalogRecordBase, "id" | "source" | "path" | "displayName" | "categories">): CatalogRecordBase {
    return {
        isDisplayable: input.displayName !== input.path,
        isInventoryItem: input.source === "items",
        raw: {},
        ...input,
    };
}

describe("maintainer item catalog reindexing", () => {
    it("rebuilds name, category, displayable, and inventory indexes from exact records", () => {
        const catalog = rebuildFullCatalogFromRecords({
            "items:/Lotus/Test/Resource": record({
                id: "items:/Lotus/Test/Resource",
                source: "items",
                path: "/Lotus/Test/Resource",
                displayName: "Test Resource",
                categories: ["Resources"],
                isInventoryItem: true,
            }),
            "items:/Lotus/Test/Internal": record({
                id: "items:/Lotus/Test/Internal",
                source: "items",
                path: "/Lotus/Test/Internal",
                displayName: "/Lotus/Test/Internal",
                categories: ["Internal"],
                isInventoryItem: false,
            }),
            "mods:/Lotus/Test/Mod": record({
                id: "mods:/Lotus/Test/Mod",
                source: "mods",
                path: "/Lotus/Test/Mod",
                displayName: "Test Mod",
                categories: ["Mods"],
                isInventoryItem: undefined,
            }),
        });

        expect(catalog.itemIds).toEqual(["items:/Lotus/Test/Internal", "items:/Lotus/Test/Resource"]);
        expect(catalog.inventoryItemIds).toEqual(["items:/Lotus/Test/Resource"]);
        expect(catalog.displayableInventoryItemIds).toEqual(["items:/Lotus/Test/Resource"]);
        expect(catalog.nameIndex["test resource"]).toEqual(["items:/Lotus/Test/Resource"]);
        expect(catalog.categoryIndex.Resources).toEqual(["items:/Lotus/Test/Resource"]);
        expect(catalog.stats.countsBySource.items).toBe(2);
        expect(catalog.stats.totalCount).toBe(3);
    });

    it("rejects a patched record whose canonical key and identity disagree", () => {
        expect(() => rebuildFullCatalogFromRecords({
            "items:/Lotus/Test/Resource": record({
                id: "items:/Lotus/Test/Other",
                source: "items",
                path: "/Lotus/Test/Other",
                displayName: "Test Resource",
                categories: ["Resources"],
            }),
        })).toThrow(/inconsistent id, source, or path/);
    });
});
