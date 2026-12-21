import { afterEach, describe, expect, it, vi } from "vitest";
import { clearInventoryMetaCache, seedInventoryMeta } from "../inventoryMetaLoader";
import { preloadStaticMediaCatalogs, resolveCatalogMedia } from "../useCatalogItemMedia";

describe("useCatalogItemMedia", () => {
    afterEach(() => {
        clearInventoryMetaCache();
        vi.unstubAllGlobals();
    });

    it("resolves items by catalogId, raw uniqueName, and case-insensitive name once inventoryMeta is seeded", () => {
        seedInventoryMeta([
            {
                uniqueName: "/Lotus/Weapons/Tenno/Rifle/BratonPrime",
                name: "Braton Prime",
                category: "Primary",
                imageName: "BratonPrime.png",
                wikiaThumbnail: "https://wiki.warframe.com/images/BratonPrime.png?c49e4",
            },
            {
                uniqueName: "/Lotus/Types/Items/MiscItems/Tellurium",
                name: "Tellurium",
                category: "Resources",
                imageName: "Tellurium.png",
            },
        ]);

        expect(resolveCatalogMedia("items:/Lotus/Weapons/Tenno/Rifle/BratonPrime", "Braton Prime")).toEqual({
            imageName: "BratonPrime.png",
            wikiaThumbnail: "https://wiki.warframe.com/images/BratonPrime.png?c49e4",
        });

        expect(resolveCatalogMedia("/Lotus/Types/Items/MiscItems/Tellurium")).toEqual({
            imageName: "Tellurium.png",
            wikiaThumbnail: undefined,
        });

        expect(resolveCatalogMedia(null, "  braton   prime ")).toEqual({
            imageName: "BratonPrime.png",
            wikiaThumbnail: "https://wiki.warframe.com/images/BratonPrime.png?c49e4",
        });
    });

    it("resolves blueprints and prime parts by name and component links", () => {
        seedInventoryMeta([
            {
                uniqueName: "/Lotus/Powersuits/Ninja/AshPrime",
                name: "Ash Prime",
                category: "Warframes",
                imageName: "AshPrime.png",
                components: [
                    { uniqueName: "/Lotus/Types/Recipes/WarframeRecipes/AshPrimeBlueprint", name: "Blueprint" },
                    { uniqueName: "/Lotus/Types/Recipes/WarframeRecipes/AshPrimeSystemsComponent", name: "Systems" },
                ],
            },
            {
                uniqueName: "/Lotus/Types/Recipes/WarframeRecipes/AshPrimeSystemsComponent",
                name: "Systems",
                category: "Components",
                imageName: "GenericWarframePrimeSystem.png",
            },
            {
                uniqueName: "/Lotus/Weapons/Tenno/Rifle/BratonPrime",
                name: "Braton Prime",
                category: "Primary",
                imageName: "BratonPrime.png",
                components: [
                    { uniqueName: "/Lotus/Types/Recipes/Weapons/WeaponParts/BratonPrimeBarrel", name: "Barrel" },
                ],
            },
            {
                uniqueName: "/Lotus/Types/Recipes/Weapons/WeaponParts/BratonPrimeBarrel",
                name: "Barrel",
                category: "Components",
                imageName: "GenericGunPrimeBarrel.png",
            },
            {
                uniqueName: "/Lotus/Types/Items/MiscItems/Forma",
                name: "Forma",
                category: "Misc",
                imageName: "Forma2.png",
            },
        ]);

        expect(resolveCatalogMedia(null, "Braton Prime Barrel")).toEqual({
            imageName: "GenericGunPrimeBarrel.png",
            wikiaThumbnail: undefined,
        });

        expect(resolveCatalogMedia(null, "Ash Prime Systems Blueprint")).toEqual({
            imageName: "GenericWarframePrimeSystem.png",
            wikiaThumbnail: undefined,
        });

        expect(
            resolveCatalogMedia(
                "items:/Lotus/Types/Recipes/WarframeRecipes/AshPrimeSystemsBlueprint",
                "Ash Prime Systems Blueprint",
            ),
        ).toEqual({
            imageName: "GenericWarframePrimeSystem.png",
            wikiaThumbnail: undefined,
        });

        expect(resolveCatalogMedia(null, "Ash Prime Blueprint")).toEqual({
            imageName: "AshPrime.png",
            wikiaThumbnail: undefined,
        });

        expect(resolveCatalogMedia(null, "2X Forma Blueprint")).toEqual({
            imageName: "Forma2.png",
            wikiaThumbnail: undefined,
        });
    });

    it("resolves mods and arcanes once static media catalogs preload without requiring inventoryMeta", async () => {
        await preloadStaticMediaCatalogs();
        const modById = resolveCatalogMedia("mods:/Lotus/Powersuits/Trinity/LinkAugmentCard");
        expect(modById.imageName).toBe("TrinityLinkAugment.jpg");
        expect(modById.wikiaThumbnail).toContain("AbatingLinkMod.png");

        const modByName = resolveCatalogMedia(null, "Abating Link");
        expect(modByName.imageName).toBe("TrinityLinkAugment.jpg");

        const arcaneByItemsId = resolveCatalogMedia(
            "items:/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup",
            "Arcane Energize",
        );
        expect(arcaneByItemsId.imageName).toBe("ArcaneProjectionBI.png");
        expect(arcaneByItemsId.wikiaThumbnail).toContain("ArcaneEnergize.png");

        const arcaneByModsId = resolveCatalogMedia(
            "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup",
        );
        expect(arcaneByModsId.imageName).toBe("ArcaneProjectionBI.png");

        const arcaneByName = resolveCatalogMedia(null, "arcane energize");
        expect(arcaneByName.imageName).toBe("ArcaneProjectionBI.png");
    });

    it("falls back to WFCD era art for Void Relics until specific relic metadata is loaded", () => {
        expect(resolveCatalogMedia("lith a1", "Lith A1 Relic")).toEqual({ imageName: "lith-intact.png" });
        expect(resolveCatalogMedia("data:relic/meso/b2", "Meso B2 Relic")).toEqual({ imageName: "meso-intact.png" });
        expect(
            resolveCatalogMedia(
                "items:/Lotus/Types/Game/Projections/T3VoidProjectionMBronze",
                "Neo A1 Relic",
            ),
        ).toEqual({ imageName: "neo-intact.png" });
        expect(resolveCatalogMedia("axi a1", "Axi A1 Relic")).toEqual({ imageName: "axi-intact.png" });
        expect(resolveCatalogMedia(null, "Requiem IV Relic")).toEqual({ imageName: "requiem-intact.png" });
        expect(resolveCatalogMedia(null, "Requiem Ultimatum")).toEqual({});

        seedInventoryMeta([
            {
                uniqueName: "/Lotus/Types/Game/Projections/T4VoidProjectionEBronze",
                name: "Axi A1 Intact",
                category: "Relics",
                imageName: "RelicAxiD.png",
            },
        ]);

        expect(
            resolveCatalogMedia(
                "items:/Lotus/Types/Game/Projections/T4VoidProjectionEBronze",
                "Axi A1 Relic",
            ),
        ).toEqual({
            imageName: "RelicAxiD.png",
            wikiaThumbnail: undefined,
        });

        expect(resolveCatalogMedia("axi a1", "Axi A1 Relic")).toEqual({
            imageName: "RelicAxiD.png",
            wikiaThumbnail: undefined,
        });
    });
});
