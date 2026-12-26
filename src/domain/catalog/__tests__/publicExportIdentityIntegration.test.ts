import { describe, expect, it } from "vitest";
import publicItems from "../../../data/_generated/public-export-items.auto.json";
import publicUpgrades from "../../../data/_generated/public-export-mods.auto.json";
import legacyUpgrades from "../../../data/_generated/legacy-upgrades.auto.json";
import { FULL_CATALOG } from "../loadFullCatalog";

describe("Public Export Plus catalog integration", () => {
    it("keeps every generated item identity but excludes the immediately applied Bolt Release from Inventory", () => {
        const boltReleaseId = "items:/Lotus/Types/Recipes/Components/BrandRemovalFakeItem";
        const inventoryIds = new Set(FULL_CATALOG.inventoryItemIds);
        const paths = Object.keys(publicItems);
        expect(paths.length).toBeGreaterThan(0);
        for (const path of paths) {
            const id = `items:${path}` as const;
            expect(FULL_CATALOG.recordsById[id], id).toMatchObject({ source: "items", path, isDisplayable: true });
            expect(inventoryIds.has(id), id).toBe(id !== boltReleaseId);
        }
        expect(FULL_CATALOG.recordsById[boltReleaseId]).toMatchObject({ displayName: "Grustrag Bolt Release", isInventoryItem: false });
    });

    it("loads Zanuka companion identities needed by the AlecaFrame MoaPets section", () => {
        const petPath = "/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetBPowerSuit";
        expect(publicItems[petPath as keyof typeof publicItems]).toMatchObject({
            name: "Hound",
            category: "MoaPets",
            categories: ["MoaPets"],
        });
        expect(FULL_CATALOG.recordsById[`items:${petPath}`]).toMatchObject({
            source: "items",
            path: petPath,
            displayName: "Hound",
            categories: ["MoaPets"],
            isDisplayable: true,
        });
        expect(FULL_CATALOG.inventoryItemIds).toContain(`items:${petPath}`);
    });

    it("exposes the Legendary Core store identity with its canonical display name", () => {
        const path = "/Lotus/StoreItems/Upgrades/Mods/Fusers/LegendaryModFuser";
        expect(FULL_CATALOG.recordsById[`items:${path}`]).toMatchObject({
            source: "items",
            path,
            displayName: "Legendary Core",
            isDisplayable: true,
        });
        expect(FULL_CATALOG.inventoryItemIds).toContain(`items:${path}`);
    });

    it("loads the complete generic Peely Pix name map as counted inventory items", () => {
        const entries = Object.entries(publicItems).filter(([, record]) => record.category === "Peely Pix");
        expect(entries).toHaveLength(25);
        for (const [path, record] of entries) {
            expect(FULL_CATALOG.recordsById[`items:${path}`]).toMatchObject({
                source: "items",
                path,
                displayName: record.name,
                categories: ["Peely Pix"],
                isDisplayable: true,
            });
            expect(FULL_CATALOG.inventoryItemIds).toContain(`items:${path}`);
        }
    });

    it("loads exact upgrade and Riven identities into their matching catalogs", () => {
        const upgradeData = publicUpgrades as {
            mods: Record<string, { name: string }>;
            rivens: Record<string, { name: string }>;
        };
        for (const [path, record] of Object.entries(upgradeData.mods)) {
            expect(FULL_CATALOG.recordsById[`mods:${path}`]).toMatchObject({
                source: "mods",
                path,
                displayName: record.name,
            });
        }
        for (const [path, record] of Object.entries(upgradeData.rivens)) {
            expect(FULL_CATALOG.recordsById[`rivens:${path}`]).toMatchObject({
                source: "rivens",
                path,
                displayName: record.name,
            });
        }
    });

    it("loads legacy exact upgrade fallbacks only where the maintained catalogs have no record", () => {
        const entries = Object.entries(legacyUpgrades as Record<string, { name: string; type?: string }>);
        expect(entries.length).toBeGreaterThan(0);
        for (const [path, record] of entries) {
            expect(FULL_CATALOG.recordsById[`mods:${path}`]).toMatchObject({
                source: "mods",
                path,
                displayName: record.name,
            });
            expect(FULL_CATALOG.recordsById[`mods:${path}`]?.raw).toMatchObject({
                type: record.type,
                identitySource: "IhToN/warframe-item-data",
            });
        }
    });
});
