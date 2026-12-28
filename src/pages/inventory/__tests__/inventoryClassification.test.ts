import { describe, expect, it } from "vitest";
import { FULL_CATALOG, type CatalogId } from "../../../domain/catalog/loadFullCatalog";
import { getEquipmentMasteryScale } from "../../../domain/catalog/masteryEquipment";
import {
    classifyFromCategories,
    classifyFromRecord,
    isMasterableItem,
    isModularAssemblyPartCatalogId,
    isModularMasteryDriverPath,
    type FullCatalogRecord,
    type SpecialInventoryTab,
} from "../inventoryClassification";

describe("special inventory classifications", () => {
    it.each([
        ["K-Drive", "kdrives"],
        ["Archon Shard", "archonShards"],
        ["Amp", "amps"],
        ["Companion Claws", "companionClaws"],
        ["Forma", "forma"],
        ["Umbra Forma", "forma"],
        ["Aura Forma", "forma"],
        ["Stance Forma", "forma"],
        ["Omni Forma", "forma"],
    ] as const)("classifies %s as %s", (category, subtype) => {
        const classification = classifyFromCategories([category]);
        expect(classification.groups.has("special")).toBe(true);
        expect(classification.specialSub.has(subtype)).toBe(true);
    });

    it("does not classify Tenno melee-claw category as companionClaws", () => {
        const classification = classifyFromCategories(["Melee", "weapon", "melee", "melee-claw"]);
        expect(classification.specialSub.has("companionClaws")).toBe(false);
    });

    it("matches real special families and rejects substring false positives on representative catalog IDs", () => {
        const mustNotMatch: Array<[CatalogId, SpecialInventoryTab]> = [
            ["items:/Lotus/Types/Items/Deimos/AnimalTagInfestedKdriveCommon", "kdrives"],
            ["items:/Lotus/Types/Items/Deimos/AnimalTagInfestedKdriveUncommon", "kdrives"],
            ["items:/Lotus/Types/Items/Deimos/AnimalTagInfestedKdriveRare", "kdrives"],
            ["items:/Lotus/Types/Items/ShipDecos/Plushies/Deimos/PlushyInfestedKdriveUncommon", "kdrives"],
            ["items:/Lotus/Upgrades/Skins/KDrive/KDriveVelocipodUncommonSkin", "kdrives"],
            ["items:/Lotus/Types/StoreItems/AvatarImages/Seasonal/AvatarImageGlyphCookieKdrive", "kdrives"],
            ["items:/Lotus/Powersuits/Yareli/BoardPrimeSuit", "kdrives"],
            ["items:/Lotus/Powersuits/Yareli/BoardSuit", "kdrives"],
            ["items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardFeatureItem", "archonShards"],
            ["items:/Lotus/Upgrades/Skins/Effects/ArchonShardEphemera", "archonShards"],
            ["items:/Lotus/Types/Items/Research/ChemFragment", "amps"],
            ["items:/Lotus/Weapons/Corpus/LongGuns/ChainLightningGun/ChainLightningRifle", "amps"],
            ["items:/Lotus/Weapons/Tenno/Melee/Staff/GrnStaff", "amps"],
            ["items:/Lotus/Types/Items/MiscItems/WeaponAmpArcaneUnlocker", "amps"],
            ["items:/Lotus/Powersuits/Garuda/GarudaClaws", "companionClaws"],
            ["items:/Lotus/Weapons/Tenno/Melee/Claws/TennoClaws", "companionClaws"],
            ["items:/Lotus/Weapons/Grineer/Melee/GrineerClaws/GrnClaws", "companionClaws"],
            ["mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/AbilityStrengthForMaxHealth", "forma"],
            ["mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/MultishotForMaxEnergy", "forma"],
            ["items:/Lotus/Types/Items/ShipDecos/ZarimanApartment/ZARxStatuePlatformA", "forma"],
            ["mods:/Lotus/Powersuits/Alchemist/AlchemistPassiveAugmentCard", "forma"],
            ["items:/Lotus/Upgrades/Skins/Sigils/FormaSigil", "forma"],
        ];

        for (const [cid, sub] of mustNotMatch) {
            const rec = FULL_CATALOG.recordsById[cid];
            expect(rec, `Missing expected catalog fixture ${cid}`).toBeDefined();
            const cls = classifyFromRecord(cid, rec!);
            expect(cls.specialSub.has(sub), `${cid} should NOT be classified as special:${sub}`).toBe(false);
        }

        const mustMatch: Array<[CatalogId, SpecialInventoryTab]> = [
            ["items:/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit", "kdrives"],
            ["items:/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardCorpusA/HoverboardCorpusADeck", "kdrives"],
            ["items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmar", "archonShards"],
            ["items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalVioletMythic", "archonShards"],
            ["items:/Lotus/Weapons/Sentients/OperatorAmplifiers/Set1/Barrel/SentAmpSet1BarrelPartA", "amps"],
            ["items:/Lotus/Weapons/Operator/Pistols/DrifterPistol/DrifterPistolPlayerWeapon", "amps"],
            ["items:/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon", "companionClaws"],
            ["items:/Lotus/Types/Friendly/Pets/BeastWeapons/VenariPrimePetWeapon", "companionClaws"],
            ["items:/Lotus/Types/Items/MiscItems/Forma", "forma"],
            ["items:/Lotus/Types/Items/MiscItems/FormaUmbra", "forma"],
            ["items:/Lotus/Types/Recipes/Components/FormaAuraBlueprint", "forma"],
        ];

        for (const [cid, sub] of mustMatch) {
            const rec = FULL_CATALOG.recordsById[cid];
            expect(rec, `Missing expected catalog fixture ${cid}`).toBeDefined();
            const cls = classifyFromRecord(cid, rec!);
            expect(cls.groups.has("special"), `${cid} should be in special group`).toBe(true);
            expect(cls.specialSub.has(sub), `${cid} should be classified as special:${sub}`).toBe(true);
        }
    });

    it("handles missing rec.path when classifying Sirocco as amps", () => {
        const cid = "items:/Lotus/Weapons/Operator/Pistols/DrifterPistol/DrifterPistolPlayerWeapon";
        const cls = classifyFromRecord(cid, {
            displayName: "Sirocco",
            categories: ["Primary"],
        } as unknown as FullCatalogRecord);
        expect(cls.groups.has("special")).toBe(true);
        expect(cls.specialSub.has("amps")).toBe(true);
    });

    it("guards against classifying exalted boards or generic Bondi K-Drive as masterable K-Drives", () => {
        const nonMasterableBoards: CatalogId[] = [
            "items:/Lotus/Powersuits/Yareli/BoardPrimeSuit",
            "items:/Lotus/Powersuits/Yareli/BoardSuit",
            "items:/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit",
        ];
        for (const cid of nonMasterableBoards) {
            const rec = FULL_CATALOG.recordsById[cid]!;
            const cls = classifyFromRecord(cid, rec);
            expect(isModularMasteryDriverPath(rec.path), `${cid} must not be a modular mastery driver`).toBe(false);
            expect(isMasterableItem(cls, rec.path), `${cid} must not be masterable`).toBe(false);
        }

        const deckCid = "items:/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardCorpusA/HoverboardCorpusADeck" as CatalogId;
        const deckRec = FULL_CATALOG.recordsById[deckCid]!;
        const deckCls = classifyFromRecord(deckCid, deckRec);
        expect(isModularMasteryDriverPath(deckRec.path)).toBe(true);
        expect(isMasterableItem(deckCls, deckRec.path)).toBe(true);
    });

    it("classifies Zaw Links and Grips as components while keeping Zaw Strikes as masterable weapons", () => {
        const nonStrikeParts: CatalogId[] = [
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Balance/BalanceDamageI",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Handle/HandleOne",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Handles/InfestedHandleOne",
        ];

        for (const partCid of nonStrikeParts) {
            const rec = FULL_CATALOG.recordsById[partCid]!;
            const cls = classifyFromRecord(partCid, rec);
            expect(cls.groups.has("components")).toBe(true);
            expect(cls.isComponent).toBe(true);
            expect(cls.groups.has("weapons")).toBe(false);
            expect(isMasterableItem(cls, rec.path)).toBe(false);
        }

        const strikeCid = "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipOne" as CatalogId;
        const strikeRec = FULL_CATALOG.recordsById[strikeCid]!;
        const strikeCls = classifyFromRecord(strikeCid, strikeRec);
        expect(strikeCls.groups.has("weapons")).toBe(true);
        expect(isMasterableItem(strikeCls, strikeRec.path)).toBe(true);
    });

    it("aligns modular assembly mastery detection with masteryEquipment across representative modular parts and blueprints", () => {
        const representativeModularIds: CatalogId[] = [
            // Zaw Strike vs Link/Grip vs Blueprint
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipOne",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Tips/InfestedTipOne",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipOneBlueprint",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Balance/BalanceDamageI",
            "items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Handle/HandleOne",
            // Kitgun Chambers (Solaris & Infested) vs Grip/Loader
            "items:/Lotus/Weapons/SolarisUnited/Secondary/SUModularSecondarySet1/Barrel/SUModularSecondaryBarrelAPart",
            "items:/Lotus/Weapons/Infested/Pistols/InfKitGun/Barrels/InfBarrelBeam/InfModularBarrelBeamPart",
            "items:/Lotus/Weapons/SolarisUnited/Primary/SUModularPrimarySet1/Handles/SUModularPrimaryHandleAPart",
            "items:/Lotus/Weapons/Infested/Pistols/InfKitGun/Clips/InfClipBig/InfModularClipBigPart",
            // K-Drive Deck vs Engine vs Blueprint
            "items:/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardCorpusA/HoverboardCorpusADeck",
            "items:/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardCorpusA/HoverboardCorpusADeckBlueprint",
            "items:/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardCorpusA/HoverboardCorpusAEngine",
            // Amp Prism vs Mote Prism vs Scaffold/Brace vs Blueprint
            "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/Set1/Barrel/SentAmpSet1BarrelPartA",
            "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingBarrel",
            "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/Set1/Barrel/SentAmpSet1BarrelPartABlueprint",
            "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/Set1/Chassis/SentAmpSet1ChassisPartA",
            "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/Set1/Grip/SentAmpSet1GripPartA",
            // Companion Heads vs non-head parts (MOA, Hound, Deimos)
            "items:/Lotus/Types/Friendly/Pets/MoaPets/MoaPetParts/MoaPetHeadLambeo",
            "items:/Lotus/Types/Friendly/Pets/MoaPets/MoaPetParts/MoaPetEngineArcotek",
            "items:/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/ZanukaPetPartHeadA",
            "items:/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/ZanukaPetPartLegsA",
            "items:/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePetParts/Deimos/InfestedCritterAntigenA",
        ];

        for (const cid of representativeModularIds) {
            const rec = FULL_CATALOG.recordsById[cid];
            expect(rec, `Missing expected modular fixture ${cid}`).toBeDefined();
            expect(isModularAssemblyPartCatalogId(cid), `${cid} should be recognized as modular assembly part`).toBe(true);
            const expectedMasterable = getEquipmentMasteryScale(rec!.path) !== undefined;
            expect(isModularMasteryDriverPath(rec!.path), `Modular mastery mismatch for ${rec!.displayName} (${rec!.path})`).toBe(
                expectedMasterable,
            );
            const cls = classifyFromRecord(cid, rec!);
            expect(isMasterableItem(cls, rec!.path), `isMasterableItem mismatch for ${rec!.displayName} (${rec!.path})`).toBe(
                expectedMasterable,
            );
        }
    });
});
