import { describe, expect, it } from "vitest";
import { getManualReleaseDateFallback } from "../../../catalog/items/manualReleaseDates";
import { buildArcaneBrowseEntries } from "../arcaneBrowseCatalog";
import { filterBuilderExpertVariants, isHiddenModPath } from "../modCatalog";
import {
    getNonPlayableRecordInfo,
    isNonPlayableCatalogRecord,
    resolveVerifiedTradability,
} from "../unreleasedCatalogRecords";
import { getSearchEntity, getSearchEntityData, searchCatalogEntities } from "../../search/globalSearch";
import { useTrackerStore } from "../../../store/store";

describe("unreleasedCatalogRecords & consumer surface guards", () => {
    it("classifies Primed Blunderbuss and all unreleased/retrieved/internal examples accurately while keeping real released siblings playable", () => {
        const primedBlunderbuss = getNonPlayableRecordInfo(
            "mods:/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert",
        );
        expect(primedBlunderbuss).not.toBeNull();
        expect(primedBlunderbuss?.status).toBe("unreleased_unverified");
        expect(primedBlunderbuss?.label).toBe("No Public Release Verified");

        // Standard and Flawed Blunderbuss MUST remain playable
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod")).toBe(false);
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner")).toBe(false);

        // Primed Charged Chamber is unreleased globally, while Primed Chamber is released
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Rifle/Expert/SniperReloadDamageModExpert")).toBe(true);
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Rifle/EventSniperReloadDamageMod")).toBe(false);

        // Primed Fast Deflection & Primed Electrified Barrel are unreleased; Daily Tribute Primed mods & Melee Galvanized mods are released
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldRechargeRateModExpert")).toBe(true);
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponElectricityDamageModExpert")).toBe(true);
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert")).toBe(false);
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Warframe/Expert/VigorModExpert")).toBe(false);
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert")).toBe(false);
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod")).toBe(false);
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponHeavyAttackEfficiencySPMod")).toBe(false);
        expect(isNonPlayableCatalogRecord("mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeStatusChanceSPMod")).toBe(false);

        // Retrieved / unobtainable leaked mods
        expect(getNonPlayableRecordInfo("mods:/Lotus/Upgrades/Mods/Pistol/ProjectileExplosionChanceMod")?.status).toBe("retrieved_unobtainable");
        expect(getNonPlayableRecordInfo("mods:/Lotus/Upgrades/Mods/Warframe/AvatarDamageResistanceStun")?.status).toBe("retrieved_unobtainable");

        // Unreleased Snipetron parts vs released Snipetron Vandal / Snipetron
        expect(isNonPlayableCatalogRecord("items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronBarrel")).toBe(true);
        expect(isNonPlayableCatalogRecord("items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronReceiver")).toBe(true);
        expect(isNonPlayableCatalogRecord("items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronStock")).toBe(true);

        // All 7 2020 [UNRELEASED] Arcanes
        for (const slug of ["CorrosiveProcResist", "GasProcResist", "ImpactProcResist", "PoisonProcResist", "PunctureProcResist"]) {
            expect(isNonPlayableCatalogRecord(`items:/Lotus/Upgrades/CosmeticEnhancers/Defensive/${slug}`)).toBe(true);
        }
        expect(isNonPlayableCatalogRecord("items:/Lotus/Upgrades/CosmeticEnhancers/Utility/DamageReductionDuringRevive")).toBe(true);
        expect(isNonPlayableCatalogRecord("items:/Lotus/Upgrades/CosmeticEnhancers/Utility/SlowerBleedOutOnPredeath")).toBe(true);
    });

    it("enforces authoritative tradability overrides across Daily Tribute, Quest Mods, Lua Drift Mods, Beast Claws, and Flawed Mods", () => {
        // Non-playable records are never tradable regardless of raw export flag
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert", true)).toBe(false);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Hoverboard/HBFireWorksMod", true)).toBe(false);

        // Daily Tribute Primed Mods are strictly untradeable
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert", true)).toBe(false);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Warframe/Expert/VigorModExpert", true)).toBe(false);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert", true)).toBe(false);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Rifle/DualStat/PrimedShredMod", true)).toBe(false);

        // Quest-exclusive mods (Magnetic Might, Mentor's Legacy, Kinbound set) are untradeable
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Pistol/DualStat/MagneticCritDamagePistolMod", true)).toBe(false);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/EmpoweredHeavyMelee/TennokaiBaseMod", true)).toBe(false);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModA", true)).toBe(false);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModB", true)).toBe(false);

        // Flawed (Beginner) mods and all 17 Beast Companion Weapons are untradeable
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner", true)).toBe(false);
        expect(resolveVerifiedTradability("/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon", true)).toBe(false);
        expect(resolveVerifiedTradability("/Lotus/Types/Friendly/Pets/BeastWeapons/VenariPrimePetWeapon", true)).toBe(false);

        // Lua Drift Mods, Truth's Flame, Melee Galvanized Mods, Primed Chamber, and Prosecutor Beacons are tradable
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModAgility", false)).toBe(true);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCollaboration", false)).toBe(true);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/EmpoweredHeavyMelee/CursedSyndicateEmpoweredHeavyMeleeMod", false)).toBe(true);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod", false)).toBe(true);
        expect(resolveVerifiedTradability("/Lotus/Upgrades/Mods/Rifle/EventSniperReloadDamageMod", false)).toBe(true);
        expect(resolveVerifiedTradability("/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentA", false)).toBe(true);
    });

    it("removes fabricated 2012-2014 Expert/Intermediate fallback release dates while retaining verified Primed release dates", () => {
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert", category: "Mods" })).toBeUndefined();
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/Mods/Rifle/Expert/SniperReloadDamageModExpert", category: "Mods" })).toBeUndefined();
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldRechargeRateModExpert", category: "Mods" })).toBeUndefined();
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/Mods/Hoverboard/HBFireWorksMod", category: "Mods" })).toBeUndefined();
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/CosmeticEnhancers/Defensive/CorrosiveProcResist", category: "Arcanes", releaseDate: "2015-03-19" })).toBeUndefined();
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/CosmeticEnhancers/Utility/DamageReductionDuringRevive", category: "Arcanes" })).toBeUndefined();
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/CosmeticEnhancers/Utility/SlowerBleedOutOnPredeath", category: "Arcanes" })).toBeUndefined();
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceAbility1Listener", category: "Arcanes" })).toBeUndefined();
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/Mods/Railjack/Gunnery/BaseGunnerWeaponDamage", category: "Mods" })).toBeUndefined();
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Weapons/CrewShip/CrewShipInnateDamageRandomMod", category: "Mods" })).toBeUndefined();

        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert", category: "Mods" })).toBe("2016-06-20");
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/Mods/Warframe/Expert/VigorModExpert", category: "Mods" })).toBe("2017-01-05");
        expect(getManualReleaseDateFallback({ uniqueName: "/Lotus/Upgrades/Mods/Rifle/DualStat/PrimedShredMod", category: "Mods" })).toBe("2017-07-20");
    });

    it("excludes non-playable mods and arcanes from Mods/Builder/Arcanes browse pools, interactive search, and addGoalCatalog while preserving legacy deep-link lookup", () => {
        expect(isHiddenModPath("/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert")).toBe(true);
        expect(isHiddenModPath("/Lotus/Upgrades/Mods/PvPMods/Melee/AirborneMeleeAutoTargetBonus")).toBe(true);
        expect(isHiddenModPath("/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod")).toBe(false);

        const filteredPool = filterBuilderExpertVariants([
            { path: "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert", name: "Primed Blunderbuss" } as never,
            { path: "/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod", name: "Blunderbuss" } as never,
            { path: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod", name: "Galvanized Steel" } as never,
        ]);
        expect(filteredPool.map((m) => m.name)).toEqual(["Blunderbuss", "Galvanized Steel"]);

        const arcanes = buildArcaneBrowseEntries(
            {},
            [
                {
                    category: "Arcanes",
                    uniqueName: "/Lotus/Upgrades/CosmeticEnhancers/Defensive/CorrosiveProcResist",
                    name: "Arcane Protection",
                    type: "Warframe Arcane",
                    levelStats: [{ stats: ["+102%"] }],
                },
                {
                    category: "Arcanes",
                    uniqueName: "/Lotus/Upgrades/CosmeticEnhancers/Offensive/AttackSpeedOnCrit",
                    name: "Arcane Strike",
                    type: "Warframe Arcane",
                    levelStats: [{ stats: ["+60%"] }],
                },
            ],
        );
        expect(arcanes.map((a) => a.name)).toEqual(["Arcane Strike"]);

        // Interactive search omits Primed Blunderbuss, while direct deep-link fallback still resolves its identity for diagnostic display
        const searchHits = searchCatalogEntities("Primed Blunderbuss", 20);
        expect(searchHits.some((h) => h.id === "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert")).toBe(false);
        const deepLinkEntity = getSearchEntity({
            kind: "mod",
            id: "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert",
        });
        expect(deepLinkEntity?.name).toBe("Primed Blunderbuss");
        expect(getSearchEntityData({
            kind: "mod",
            id: "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert",
        })?.tradable).not.toBe(true);

        const amalgamData = getSearchEntityData({
            kind: "mod",
            id: "/Lotus/Upgrades/Mods/DualSource/Rifle/SerratedRushMod",
        });
        expect(amalgamData?.name).toBe("Amalgam Serration");
        expect(amalgamData?.tradable).toBe(false);

        const tradablePrimeBpData = getSearchEntityData({
            kind: "item",
            id: "/Lotus/Types/Recipes/Weapons/BratonPrimeBlueprint",
        });
        expect(tradablePrimeBpData?.tradable).toBe(true);

        // Store addGoalCatalog blocks non-playable records
        const beforeGoals = useTrackerStore.getState().state.goals.length;
        useTrackerStore.getState().addGoalCatalog("mods:/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert", 1, "mod");
        expect(useTrackerStore.getState().state.goals.length).toBe(beforeGoals);
    });
});
