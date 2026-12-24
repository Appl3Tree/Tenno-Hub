export type NonPlayableReleaseStatus =
    | "unreleased_unverified"
    | "retrieved_unobtainable"
    | "internal_engine_record";

export type NonPlayableCatalogRecordInfo = {
    path: string;
    status: NonPlayableReleaseStatus;
    label: string;
    reason: string;
    evidenceUrl: string;
    evidenceLabel: string;
    distinctFrom?: string;
};

function stripCatalogPrefix(idOrPath: string): string {
    return idOrPath.replace(/^(?:items|mods|arcanes|relic|relics|rivens|ability|quest|enemy|scan|challenge|prereq|syndicate|focus|currency|modset|starchart):/i, "");
}

const NON_PLAYABLE_RECORDS: ReadonlyArray<NonPlayableCatalogRecordInfo> = [
    {
        path: "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Primed Blunderbuss exists in game export metadata and was mentioned conditionally in Update 30.5 patch notes, but no public player distribution has been verified. Excluded from playable collections, goals, trading links, and build optimization.",
        evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/30-5-0",
        evidenceLabel: "Official Patch Notes (Update 30.5)",
        distinctFrom: "Blunderbuss (/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod) and Blunderbuss (Flawed)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Rifle/Expert/SniperReloadDamageModExpert",
        status: "unreleased_unverified",
        label: "No Global Release Verified",
        reason: "Primed Charged Chamber has no verified global public release (documented only as a China-server variant). It is distinct from the released Rare Rank-3 mod Primed Chamber sold by Baro Ki'Teer.",
        evidenceUrl: "https://wiki.warframe.com/w/Primed_Chamber",
        evidenceLabel: "Warframe Wiki (Primed Chamber distinction)",
        distinctFrom: "Primed Chamber (/Lotus/Upgrades/Mods/Rifle/EventSniperReloadDamageMod)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldRechargeRateModExpert",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Primed Fast Deflection exists in game export metadata with no verified global player release in Baro Ki'Teer, Daily Tribute, or mission drop tables.",
        evidenceUrl: "https://wiki.warframe.com/w/Fast_Deflection",
        evidenceLabel: "Warframe Wiki (Fast Deflection)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponElectricityDamageModExpert",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Primed Electrified Barrel appeared in game files and Wiki Module:Mods/data as Introduced = TBA (_IgnoreEntry = true), with no verified Baro Ki'Teer or event distribution yet.",
        evidenceUrl: "https://wiki.warframe.com/w/Baro_Ki%27Teer/Trades",
        evidenceLabel: "Warframe Wiki (Baro Ki'Teer Trades)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityEfficiencyModExpert",
        status: "unreleased_unverified",
        label: "No Global Release Verified",
        reason: "Primed Streamline has no verified global player release (flagged _IgnoreEntry = true in Warframe Wiki Module:Mods/data).",
        evidenceUrl: "https://wiki.warframe.com/w/Streamline",
        evidenceLabel: "Warframe Wiki (Streamline)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Hoverboard/HBFireWorksMod",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Fizzbang Flourish appeared only in game export/Companion App metadata with no verified live drop source, vendor offer, or quest reward.",
        evidenceUrl: "https://www.warframe.com/droptables",
        evidenceLabel: "Official DE Drop Tables",
    },
    {
        path: "/Lotus/Upgrades/Mods/Necromech/NecromechSprintEfficiencyMod",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Necramech Stamina exists only in game export/Companion App metadata with no verified live drop source or vendor offer.",
        evidenceUrl: "https://www.warframe.com/droptables",
        evidenceLabel: "Official DE Drop Tables",
    },
    {
        path: "/Lotus/Upgrades/Mods/Syndicate/BallisticaMod",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Soaring Truth is an unreleased prototype syndicate augment present in export metadata with no verified live vendor offering or drop source.",
        evidenceUrl: "https://www.warframe.com/droptables",
        evidenceLabel: "Official DE Drop Tables",
    },
    {
        path: "/Lotus/Upgrades/Mods/PvPMods/Melee/AirborneMeleeAutoTargetBonus",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Air Martial is marked excludeFromCodex in Public Export and absent from active Conclave offerings, drop tables, and both wikis.",
        evidenceUrl: "https://www.warframe.com/droptables",
        evidenceLabel: "Official DE Drop Tables",
    },
    {
        path: "/Lotus/Upgrades/Mods/PvPMods/Melee/GroundingMeleeMod",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Harrowed Hook is marked excludeFromCodex in Public Export and absent from active Conclave offerings, drop tables, and both wikis.",
        evidenceUrl: "https://www.warframe.com/droptables",
        evidenceLabel: "Official DE Drop Tables",
    },
    {
        path: "/Lotus/Upgrades/Mods/Pistol/ProjectileExplosionChanceMod",
        status: "retrieved_unobtainable",
        label: "Retrieved / Unobtainable",
        reason: "Cannonade (2016 pistol prototype) was briefly obtainable via an unintended Transmutation leak in Update 18.5 and removed / marked untradeable by Digital Extremes in Hotfix 18.5.2. Distinct from the released Update 36 Semi-Auto Cannonade mods.",
        evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/18-5-2",
        evidenceLabel: "Official Patch Notes (Hotfix 18.5.2)",
        distinctFrom: "Semi-Rifle / Semi-Pistol / Semi-Shotgun Cannonade (Update 36.0)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Warframe/AvatarDamageResistanceStun",
        status: "retrieved_unobtainable",
        label: "Retrieved / Unobtainable",
        reason: "Resilient Focus was briefly leaked via an Update 10.6 Transmutation bug in 2013 and retrieved by Digital Extremes (untradeable, unobtainable). Distinct from Archgun mod Resolute Focus.",
        evidenceUrl: "https://wiki.warframe.com/w/Resilient_Focus",
        evidenceLabel: "Warframe Wiki (Resilient Focus)",
        distinctFrom: "Resolute Focus",
    },
    {
        path: "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronBarrel",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Standard Snipetron is crafted from its Blueprint plus Morphics, Plastids, Salvage, and Alloy Plate — it does not use Barrel, Receiver, or Stock parts (only Snipetron Vandal uses those parts).",
        evidenceUrl: "https://wiki.warframe.com/w/Snipetron",
        evidenceLabel: "Warframe Wiki (Snipetron)",
        distinctFrom: "Snipetron Vandal Barrel",
    },
    {
        path: "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronReceiver",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Standard Snipetron does not use a Receiver component (only Snipetron Vandal uses Barrel, Receiver, and Stock parts from Invasions).",
        evidenceUrl: "https://wiki.warframe.com/w/Snipetron",
        evidenceLabel: "Warframe Wiki (Snipetron)",
        distinctFrom: "Snipetron Vandal Receiver",
    },
    {
        path: "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronStock",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Standard Snipetron does not use a Stock component (only Snipetron Vandal uses Barrel, Receiver, and Stock parts from Invasions).",
        evidenceUrl: "https://wiki.warframe.com/w/Snipetron",
        evidenceLabel: "Warframe Wiki (Snipetron)",
        distinctFrom: "Snipetron Vandal Stock",
    },
    {
        path: "/Lotus/Types/Gameplay/Venus/Resources/VenusMushroomItem",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Frostcap is an unused Orb Vallis export resource (absent from live Wiki Module:Resources/data) with no live drop source; distinct from Update 40 Deepmines mushrooms.",
        evidenceUrl: "https://wiki.warframe.com/w/Module:Resources/data?oldid=2836811",
        evidenceLabel: "Warframe Wiki (Module:Resources/data)",
    },
    {
        path: "/Lotus/Types/Gameplay/Venus/Resources/OrokinSensorItem",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Orokin Monitor is an unused Orb Vallis export resource (absent from live Wiki Module:Resources/data) with no verified live drop source or vendor offer.",
        evidenceUrl: "https://wiki.warframe.com/w/Module:Resources/data?oldid=2836811",
        evidenceLabel: "Warframe Wiki (Module:Resources/data)",
    },
    {
        path: "/Lotus/Types/Restoratives/Consumable/Eidolon/LandscapeTrapLightGear",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Beckonsnare is an unused gear item present in Public Export with no verified live acquisition source.",
        evidenceUrl: "https://www.warframe.com/droptables",
        evidenceLabel: "Official DE Drop Tables",
    },
    {
        path: "/Lotus/Types/Restoratives/Consumable/MacheteWomanBall",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Scorpion Specter is present in Public Export Gear metadata with no verified live drop table, blueprint, or vendor source.",
        evidenceUrl: "https://www.warframe.com/droptables",
        evidenceLabel: "Official DE Drop Tables",
    },
    // 7 explicitly [UNRELEASED] 2020 Warframe Revised Arcanes
    ...[
        ["CorrosiveProcResist", "Arcane Protection"],
        ["GasProcResist", "Arcane Liquid"],
        ["ImpactProcResist", "Arcane Shield"],
        ["PoisonProcResist", "Arcane Detoxifier"],
        ["PunctureProcResist", "Arcane Defense"],
    ].map(([slug, name]): NonPlayableCatalogRecordInfo => ({
        path: `/Lotus/Upgrades/CosmeticEnhancers/Defensive/${slug}`,
        status: "unreleased_unverified",
        label: "Unreleased Arcane",
        reason: `${name} was explicitly tagged [UNRELEASED] by Digital Extremes in the 2020 Warframe Revised Dev Workshop and has never entered live drop tables or vendor rotations.`,
        evidenceUrl: "https://forums.warframe.com/topic/1171232-2020%E2%80%99s-first-mainline-review-revise-refresh/",
        evidenceLabel: "Official Warframe Forums (2020 Dev Workshop)",
    })),
    ...[
        ["DamageReductionDuringRevive", "Arcane Temperance"],
        ["SlowerBleedOutOnPredeath", "Arcane Survival"],
    ].map(([slug, name]): NonPlayableCatalogRecordInfo => ({
        path: `/Lotus/Upgrades/CosmeticEnhancers/Utility/${slug}`,
        status: "unreleased_unverified",
        label: "Unreleased Arcane",
        reason: `${name} was explicitly tagged [UNRELEASED] by Digital Extremes in the 2020 Warframe Revised Dev Workshop and has never entered live drop tables or vendor rotations.`,
        evidenceUrl: "https://forums.warframe.com/topic/1171232-2020%E2%80%99s-first-mainline-review-revise-refresh/",
        evidenceLabel: "Official Warframe Forums (2020 Dev Workshop)",
    })),
    // Unused internal Loid Sentinel blueprints (Loid sells finished cosmetics directly in ExportSyndicates)
    ...[
        "ThanotechSentinelMaskBlueprint",
        "ThanotechSentinelTailBlueprint",
        "ThanotechSentinelWingsBlueprint",
        "ThanotechSentinelSkinBlueprint",
    ].map((slug): NonPlayableCatalogRecordInfo => ({
        path: `/Lotus/Types/Recipes/DeimosRecipes/Sentinel/${slug}`,
        status: "unreleased_unverified",
        label: "Unused Internal Blueprint",
        reason: "Internal crafting blueprint record unused in-game; Loid (Necraloid, Rank 3 Clearance Odima) sells the finished Loid Sentinel cosmetics directly for Necraloid Standing.",
        evidenceUrl: "https://wiki.warframe.com/w/Loid",
        evidenceLabel: "Warframe Wiki (Loid / Necraloid Offerings)",
    })),
    // Unused internal cosmetic & rare resource blueprints confirmed excludeFromMarket: true
    ...[
        "/Lotus/Types/Recipes/ArmourAttachments/DaedelusChestPlateBlueprint",
        "/Lotus/Types/Recipes/ArmourAttachments/DaedelusLeftLegBlueprint",
        "/Lotus/Types/Recipes/ArmourAttachments/DaedelusLeftShoulderBlueprint",
        "/Lotus/Types/Recipes/ArmourAttachments/EdoChestPlateBlueprint",
        "/Lotus/Types/Recipes/ArmourAttachments/EdoLeftLegBlueprint",
        "/Lotus/Types/Recipes/ArmourAttachments/EdoLeftShoulderBlueprint",
        "/Lotus/Types/Recipes/ArmourAttachments/EosChestPlateBlueprint",
        "/Lotus/Types/Recipes/ArmourAttachments/EosLeftLegBlueprint",
        "/Lotus/Types/Recipes/ArmourAttachments/EosLeftShoulderBlueprint",
        "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMageArmsBlueprint",
        "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMageBodyBlueprint",
        "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMageHeadBlueprint",
        "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMageHipBlueprint",
        "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMageLegsBlueprint",
        "/Lotus/Types/Recipes/Components/EliteAlertShipDecoBlueprint",
        "/Lotus/Types/Recipes/Components/ControlModuleResourceBlueprint",
        "/Lotus/Types/Recipes/Components/GalliumResourceBlueprint",
        "/Lotus/Types/Recipes/Components/MorphicsResourceBlueprint",
    ].map((path): NonPlayableCatalogRecordInfo => ({
        path,
        status: "unreleased_unverified",
        label: "Unused Internal Blueprint",
        reason: "Internal Public Export blueprint marked excludeFromMarket with no verified public release; the corresponding finished item or resource is obtained directly rather than via this blueprint.",
        evidenceUrl: "https://wiki.warframe.com/w/Rare_Resource_Blueprint",
        evidenceLabel: "Warframe Wiki (Blueprints)",
    })),
    // Internal animation / melee-tree / duplicate engine records
    {
        path: "/Lotus/Animations/FlightSuit/TestMeleeAttacks/FairyMeleeTree",
        status: "internal_engine_record",
        label: "Internal Engine Asset",
        reason: "Internal test melee animation tree asset for Titania's Razorwing ability, not a collectible mod.",
        evidenceUrl: "https://wiki.warframe.com/w/Razorwing",
        evidenceLabel: "Warframe Wiki (Razorwing)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Nemesis/AvatarSentientArmourMod",
        status: "internal_engine_record",
        label: "Internal Duplicate Variant",
        reason: "Internal Nemesis duplicate path sharing Adaptation's localized name; the playable Adaptation mod is /Lotus/Upgrades/Mods/Warframe/AvatarResistanceOnDamageMod.",
        evidenceUrl: "https://wiki.warframe.com/w/Adaptation",
        evidenceLabel: "Warframe Wiki (Adaptation)",
        distinctFrom: "Adaptation (/Lotus/Upgrades/Mods/Warframe/AvatarResistanceOnDamageMod)",
    },
    // Internal Void Relic template & commented-out / unimplemented Honoria titles (verified via Module:Void/data & Module:Honorias/data)
    {
        path: "/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmni",
        status: "internal_engine_record",
        label: "Internal Relic Template",
        reason: "Internal parent template for Requiem Eterna relics (/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA); never issued as a standalone Void Relic.",
        evidenceUrl: "https://wiki.warframe.com/w/Module:Void/data?oldid=2834684",
        evidenceLabel: "Warframe Wiki (Module:Void/data)",
        distinctFrom: "Requiem Eterna (/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA)",
    },
    ...[
        { path: "/Lotus/Types/Items/Titles/ConqueraTitle", label: "Conquera Honoria" },
        { path: "/Lotus/Types/Items/Titles/IncarnonMasteryTitle", label: "Incarnon Mastery Honoria" },
        { path: "/Lotus/Types/Items/Titles/MoonDevourerTitle", label: "Moon Devourer Honoria" },
        { path: "/Lotus/Types/Items/Titles/RailjackAshTitle", label: "Railjack Ash Honoria" },
        { path: "/Lotus/Types/Items/Titles/RailjackGarudaTitle", label: "Railjack Garuda Honoria" },
        { path: "/Lotus/Types/Items/Titles/RailmakerTitle", label: "Railmaker Honoria" },
        { path: "/Lotus/Types/Items/Titles/RememberTogetherTitle", label: "Remember Together Honoria" },
        { path: "/Lotus/Types/Items/Titles/RoadToTauTitle", label: "Taubound Honoria" },
    ].map(({ path: titlePath, label: titleLabel }): NonPlayableCatalogRecordInfo => ({
        path: titlePath,
        status: "unreleased_unverified",
        label: "Unreleased Honoria Title",
        reason: `${titleLabel} is marked hidden or unimplemented in Warframe Wiki Module:Honorias/data with no verified public player unlock.`,
        evidenceUrl: "https://wiki.warframe.com/w/Module:Honorias/data?oldid=2837045",
        evidenceLabel: "Warframe Wiki (Module:Honorias/data)",
    })),
    ...[1, 2, 3, 4].map((slot): NonPlayableCatalogRecordInfo => ({
        path: `/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceAbility${slot}Listener`,
        status: "internal_engine_record",
        label: "Internal Arcane Sub-Listener",
        reason: `Internal Ability ${slot} listener sub-upgrade backing Arcane Steadfast (/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast); never collected separately by players.`,
        evidenceUrl: "https://wiki.warframe.com/w/Arcane_Steadfast",
        evidenceLabel: "Warframe Wiki (Arcane Steadfast)",
        distinctFrom: "Arcane Steadfast (/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast)",
    })),
];

export const NON_PLAYABLE_CATALOG_RECORDS_BY_PATH: ReadonlyMap<string, NonPlayableCatalogRecordInfo> =
    new Map(NON_PLAYABLE_RECORDS.map((rec) => [rec.path, rec]));

const INTERNAL_ENGINE_PATH_PATTERNS: ReadonlyArray<RegExp> = [
    /^\/Lotus\/Upgrades\/Mods\/Railjack\/(?:Engineering|Gunnery|Piloting)\/Base[A-Z]/,
    /^\/Lotus\/Weapons\/(?:CrewShip|Grineer\/KuvaLich\/Upgrades)\/.*Innate(?:Damage|FireRate)RandomMod$/,
    /^\/Lotus\/Upgrades\/CosmeticEnhancers\/.+Base$/,
    /^\/Lotus\/Upgrades\/Mods\/TransmuteCores\/BaseTransmuteCore$/,
    /^\/Lotus\/Upgrades\/Mods\/.*\/Intermediate\//,
    /^\/Lotus\/Upgrades\/Mods\/.*Intermediate$/,
];

export function getNonPlayableRecordInfo(idOrPath: string | null | undefined): NonPlayableCatalogRecordInfo | null {
    if (!idOrPath) return null;
    const rawPath = stripCatalogPrefix(idOrPath.trim());
    const exact = NON_PLAYABLE_CATALOG_RECORDS_BY_PATH.get(rawPath);
    if (exact) return exact;
    for (const re of INTERNAL_ENGINE_PATH_PATTERNS) {
        if (re.test(rawPath)) {
            return {
                path: rawPath,
                status: "internal_engine_record",
                label: "Internal Engine Template",
                reason: "Internal Warframe engine base-class or unused training template record not issued as a standalone collectible.",
                evidenceUrl: "https://wiki.warframe.com/w/Mods",
                evidenceLabel: "Warframe Wiki (Mods)",
            };
        }
    }
    return null;
}

export function isNonPlayableCatalogRecord(idOrPath: string | null | undefined): boolean {
    return getNonPlayableRecordInfo(idOrPath) !== null;
}

/**
 * Authoritative tradability overrides where Public Export / WFCD raw metadata disagrees
 * with Digital Extremes Patch Notes and Warframe Wiki.
 */
const VERIFIED_UNTRADABLE_PATHS: ReadonlySet<string> = new Set([
    // Daily Tribute Primed Mods (strictly untradeable; also unsellable since Update 36.0)
    "/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert",
    "/Lotus/Upgrades/Mods/Warframe/Expert/VigorModExpert",
    "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert",
    "/Lotus/Upgrades/Mods/Rifle/DualStat/PrimedShredMod",
    // One-time Quest Inbox Mods
    "/Lotus/Upgrades/Mods/Pistol/DualStat/MagneticCritDamagePistolMod",
    "/Lotus/Upgrades/EmpoweredHeavyMelee/TennokaiBaseMod",
    "/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModA",
    "/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModB",
    // Untradeable one-time Quest, KIM Relationship Date, and Prime Access Captura scenes
    "/Lotus/Types/Items/PhotoBooth/JadeShadows/PhotoboothTileStalkerCave",
    "/Lotus/Types/Items/MiscItems/PhotoboothTileDrifterCamp",
    "/Lotus/Types/Items/MiscItems/PhotoboothTileQuestTauNarmerThroneRoom",
    "/Lotus/Types/Items/MiscItems/PhotoboothTileTWWTeshinEnding",
    "/Lotus/Types/Items/MiscItems/PhotoboothTileSacrificeCourtyard",
    "/Lotus/Types/Items/MiscItems/PhotoboothTileWraithQuestArena",
    "/Lotus/Types/Items/PhotoBooth/TauFornax/PhotoboothTileQuestAlbrechtsHideaway",
    "/Lotus/Types/Items/MiscItems/PhotoboothTileTWWMountainPeakHub",
    "/Lotus/Types/Items/PhotoBooth/CinematicTiles/YareliPrimeEndPose",
    // Untradeable Update 32.0.3 Clan Research blueprint (Ignis Wraith Blueprint) and standard non-Prime Sevagoth blueprint
    "/Lotus/Weapons/ClanTech/Chemical/FlamethrowerWraithBlueprint",
    "/Lotus/Types/Recipes/WarframeRecipes/WraithBlueprint",
    // Founders-exclusive Prime items (permanently untradeable)
    "/Lotus/Powersuits/Excalibur/ExcaliburPrime",
    "/Lotus/Weapons/Tenno/Melee/LongSword/SkanaPrime",
    "/Lotus/Weapons/Tenno/Pistol/LatoPrime",
    // Retrieved / unobtainable leaked mods
    "/Lotus/Upgrades/Mods/Pistol/ProjectileExplosionChanceMod",
    "/Lotus/Upgrades/Mods/Warframe/AvatarDamageResistanceStun",
    // Retired non-tradable precepts
    "/Lotus/Types/Sentinels/SentinelPrecepts/SwiftDeth",
    "/Lotus/Types/Sentinels/SentinelPrecepts/BoomStick",
    "/Lotus/Types/Sentinels/SentinelPrecepts/TnCrossAttack",
    "/Lotus/Types/Sentinels/SentinelPrecepts/Warrior",
    "/Lotus/Upgrades/Mods/Sentinel/Kubrow/ChargerFinisherMod",
    // All 17 Update 37 Beast Companion Weapons (natural bound weapons, 0 MR XP, untradeable)
    "/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/ChesaPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/CrescentVulpaphylaPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/HelminthPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/HurasPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/MedjayPredasitePetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/PanzerVulpaphylaPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/PharaohPredasitePetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/RaksaPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SahasaPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SlyVulpaphylaPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SmeetaPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SunikaPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VascaPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VenariPetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VenariPrimePetWeapon",
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VizierPredasitePetWeapon",
]);

const VERIFIED_TRADABLE_PATHS: ReadonlySet<string> = new Set([
    // Prosecutor Beacons (tradable per Warframe Wiki Beacons (Prosecutor))
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentA",
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentB",
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentC",
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentD",
    // All 7 Lua Halls of Ascension Drift Mods
    "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModAgility",
    "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCollaboration",
    "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCunning",
    "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModEndurance",
    "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModPower",
    "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModSpeed",
    "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModStealth",
    // Update 42 Truth's Flame & Update 37 Melee Galvanized Mods
    "/Lotus/Upgrades/EmpoweredHeavyMelee/CursedSyndicateEmpoweredHeavyMeleeMod",
    "/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod",
    "/Lotus/Upgrades/Mods/Melee/Expert/WeaponHeavyAttackEfficiencySPMod",
    "/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeStatusChanceSPMod",
    // Primed Chamber (distinct Rare R3 Baro mod)
    "/Lotus/Upgrades/Mods/Rifle/EventSniperReloadDamageMod",
]);

/**
 * Resolve verified player-to-player tradability for an item/mod/arcane path.
 * Non-playable records and Flawed (Beginner) mods are never tradable.
 */
export function resolveVerifiedTradability(
    idOrPath: string | null | undefined,
    rawTradable: boolean,
): boolean {
    if (!idOrPath) return rawTradable;
    const rawPath = stripCatalogPrefix(idOrPath.trim());
    if (isNonPlayableCatalogRecord(rawPath)) return false;
    // Flawed / Beginner mods have been untradeable since Hotfix 18.6.2
    if (/\/Beginner\//i.test(rawPath) || /Beginner$/i.test(rawPath)) return false;
    // KIM Relationship Date milestone Captura scenes (personal milestone unlocks, untradeable)
    if (/^\/Lotus\/Types\/Items\/MiscItems\/PhotoboothTileDate/i.test(rawPath)) return false;
    // Amalgam mods (Thermia Fractures & Ropalolyst) are untradeable
    if (/^\/Lotus\/Upgrades\/Mods\/DualSource\//i.test(rawPath)) return false;
    // Crafted Warframe components (Chassis/Neuroptics/Systems) are never tradable — only Prime Blueprints trade
    if (/^\/Lotus\/Types\/Recipes\/WarframeRecipes\/.*(?:Chassis|Helmet|Systems)Component$/i.test(rawPath)) return false;
    // Auto-granted Sentinel weapons (including Prime Sentinel weapons) are untradeable
    if (/^\/Lotus\/Types\/Sentinels\/SentinelWeapons\//i.test(rawPath)) return false;
    if (VERIFIED_UNTRADABLE_PATHS.has(rawPath)) return false;
    if (VERIFIED_TRADABLE_PATHS.has(rawPath)) return true;
    return rawTradable;
}
