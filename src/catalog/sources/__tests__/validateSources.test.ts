import { describe, expect, it } from "vitest";
import { getAcquisitionByCatalogId as buildAcquisitionByCatalogId } from "../../items/buildAcquisitionIndex";
import { MANUAL_ACQUISITION_BY_CATALOG_ID } from "../../items/manualAcquisitionByCatalogId";
import { getAcquisitionByCatalogId } from "../../items/itemAcquisition";
import { PR } from "../../../domain/ids/prereqIds";
import type { CatalogId } from "../../../domain/catalog/loadFullCatalog";
import { getExactProductionRecipeForBlueprint } from "../../../domain/items/productionFarmingRecipes";
import { CURATED_SOURCES } from "../curatedSources";
import { validateSources } from "../validateSources";

describe("curated acquisition source integrity", () => {
    it("keeps parent buckets out of item acquisitions and gives used leaves actionable labels", () => {
        expect(validateSources().issues).toEqual([]);
    });

    it("lists Bird 3 on the Coalescent blueprint but not the built Foundry product", () => {
        const blueprint = "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardUpgradeFeatureBlueprint" as const;
        const product = "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardUpgradeFeatureItem" as const;
        const bird = "data:vendor/sanctum/bird-3/researcher";
        expect(buildAcquisitionByCatalogId(blueprint)?.sources).toContain(bird);
        expect(buildAcquisitionByCatalogId(product)?.sources ?? []).not.toContain(bird);
        expect(getExactProductionRecipeForBlueprint(blueprint)?.outputItemId).toBe(product);
    });

    it("uses individual Grendel locator missions for component blueprints", () => {
        const expected = [
            ["GrendelChassisBlueprint", "data:grendel/icefields-of-riddah"],
            ["GrendelHelmetBlueprint", "data:grendel/archaeo-freighter"],
            ["GrendelSystemsBlueprint", "data:grendel/mines-of-karishh"],
        ];
        for (const [blueprint, source] of expected) {
            const id = `items:/Lotus/Types/Recipes/WarframeRecipes/${blueprint}` as CatalogId;
            expect(getAcquisitionByCatalogId(id)?.sources).toEqual([source]);
        }
    });
    it("keeps the Nightwave landing craft blueprints in Cred Offerings", () => {
        const expected = [
            "items:/Lotus/Types/Recipes/LandingCraftRecipes/NightwaveShip/NoraShipBlueprint",
            "items:/Lotus/Types/Recipes/LandingCraftRecipes/NightwaveShip/NoraShipAvionicsBlueprint",
            "items:/Lotus/Types/Recipes/LandingCraftRecipes/NightwaveShip/NoraShipEnginesBlueprint",
            "items:/Lotus/Types/Recipes/LandingCraftRecipes/NightwaveShip/NoraShipFuselageBlueprint",
        ];
        for (const catalogId of expected) {
            expect(MANUAL_ACQUISITION_BY_CATALOG_ID[catalogId]).toContain("data:nightwave/cred-offerings");
            expect(getAcquisitionByCatalogId(catalogId as CatalogId)?.sources).toContain("data:nightwave/cred-offerings");
        }
    });

    it("lists Cephalon Melica on exact weapon and part blueprints, not the crafted parts", () => {
        const vendorId = "data:vendor/zariman/cephalon-melica";
        const weapons = "items:/Lotus/Types/Recipes/Weapons/";
        expect(CURATED_SOURCES.find((source) => source.id === vendorId)?.prereqIds)
            .toEqual([PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL]);

        for (const weapon of ["DuelistBow", "DuelistPistols"]) {
            const blueprintId = `${weapons}${weapon}Blueprint` as const;
            expect(getAcquisitionByCatalogId(blueprintId)?.sources, blueprintId).toContain(vendorId);
        }
        for (const part of [
            "DuelistBowGrip", "DuelistBowLowerLimb", "DuelistBowString", "DuelistBowUpperLimb",
            "DuelistPistolsBarrel", "DuelistPistolsLink", "DuelistPistolsReceiver",
        ]) {
            const partId = `${weapons}WeaponParts/${part}` as const;
            const blueprintId = `${partId}Blueprint` as const;
            expect(getAcquisitionByCatalogId(blueprintId)?.sources, blueprintId).toContain(vendorId);
            expect(getAcquisitionByCatalogId(partId)?.sources ?? [], partId).not.toContain(vendorId);
            expect(getExactProductionRecipeForBlueprint(blueprintId)?.outputItemId, blueprintId).toBe(partId);
        }
    });
});
