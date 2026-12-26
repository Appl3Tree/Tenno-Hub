import internalInstallationRecipesRaw from "../../data/_generated/public-export-internal-installation-recipes.auto.json";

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
    /** Snapshot and next review, not an automatic assertion of release. */
    snapshotOnUtc?: string;
    reopenOnUtc?: string;
    reopenWhen?: string;
};

function stripCatalogPrefix(idOrPath: string): string {
    return idOrPath.replace(/^(?:items|mods|arcanes|relic|relics|rivens|ability|quest|enemy|scan|challenge|prereq|syndicate|focus|currency|modset|starchart):/i, "");
}

// Exact empty projection records hidden in Public Export Plus ExportResources.json.
// Named projections have their own reward manifests and must not inherit these exclusions.
const RELIC_TEMPLATE_LABELS: Readonly<Record<string, string>> = {
    "/Lotus/Types/Game/Projections/T0VoidProjection": "Void",
    "/Lotus/Types/Game/Projections/T1VoidProjection": "Lith",
    "/Lotus/Types/Game/Projections/T2VoidProjection": "Meso",
    "/Lotus/Types/Game/Projections/T3VoidProjection": "Neo",
    "/Lotus/Types/Game/Projections/T4VoidProjection": "Axi",
    "/Lotus/Types/Game/Projections/T5VoidProjectionImmortal": "Requiem",
};

export function isInternalRelicTemplate(idOrPath: string): boolean {
    return Object.hasOwn(RELIC_TEMPLATE_LABELS, stripCatalogPrefix(idOrPath));
}

const WIKI = "https://wiki.warframe.com/w/";
const SHIP_DECOS = "/Lotus/Types/Items/ShipDecos/";
const RELEASE_SNAPSHOT_UTC = "2026-12-25";

function exactFamily(prefix: string, leaves: readonly string[], info: Omit<NonPlayableCatalogRecordInfo, "path">) {
    return leaves.map((leaf): NonPlayableCatalogRecordInfo => ({ ...info, path: prefix + leaf }));
}

const NON_PLAYABLE_RECORDS: ReadonlyArray<NonPlayableCatalogRecordInfo> = [
    ...([
        ["HundredTeamAmmoTotemBlueprint", "Squad_Ammo_Restore", "2676685"],
        ["HundredTeamEnergyTotemBlueprint", "Squad_Energy_Restore", "2694628"],
        ["HundredTeamHealTotemBlueprint", "Squad_Health_Restore", "2792338"],
        ["HundredTeamShieldTotemBlueprint", "Squad_Shield_Restore", "2676687"],
    ] as const).map(([leaf, page, rev]): NonPlayableCatalogRecordInfo => ({
        path: `/Lotus/Types/StoreItems/Consumables/Restoratives/${leaf}`,
        status: "unreleased_unverified", label: "Unreleased Small Restore Blueprint",
        reason: "This recipe would craft 50 Small restores. Published Small restore recipes craft 1 or 10; the Large x100 restore is a different recipe.",
        evidenceUrl: `${WIKI}${page}?oldid=${rev}#Small`, evidenceLabel: "Warframe Wiki (Small restore batch sizes)",
    })),
    ...exactFamily("/Lotus/", [
        "Types/StoreItems/AvatarImages/AvatarImageTennobaumAlbrechtGlyph", "Types/StoreItems/AvatarImages/AvatarImageTennobaumBryskoGlyph",
        "Types/StoreItems/AvatarImages/AvatarImageTennobaumFormaGlyph", "Types/StoreItems/AvatarImages/AvatarImageTennobaumGiftGlyph",
        "Types/StoreItems/AvatarImages/AvatarImageTennobaumLaryndeGlyph", "Upgrades/Skins/Promo/Seasonal/Tennobaum2026KompressaSkin",
        "Upgrades/Skins/Promo/Seasonal/Tennobaum2026ThornbakSkin", "Upgrades/Skins/WinterSolstice/Tennobaum2026Furax",
        "Upgrades/Skins/Armor/RailjackArmor/Tennobaum2026RailjackAArmor", "Upgrades/Skins/Armor/RailjackArmor/Tennobaum2026RailjackCArmor",
        "Upgrades/Skins/Armor/RailjackArmor/Tennobaum2026RailjackLArmor",
    ], {
        status: "unreleased_unverified", label: "Scheduled Tennobaum Reward",
        reason: "Digital Extremes schedules these milestone rewards for in-game inbox delivery on January 6, 2027. The December snapshot predates delivery.",
        evidenceUrl: `${WIKI}Tennobaum?oldid=2828628#2026`, evidenceLabel: "Warframe Wiki (Tennobaum 2026 milestones)",
        snapshotOnUtc: RELEASE_SNAPSHOT_UTC, reopenOnUtc: "2027-01-06",
    }),
    ...exactFamily("/Lotus/", [
        "Types/Items/Emotes/LNY2027RamEmote", "Types/StoreItems/AvatarImages/LNY2027RamGlyph",
        "Upgrades/Skins/Clan/CNY2027RamEmblem", "Upgrades/Skins/Sigils/WeGameNewYearRamSigil",
    ], {
        status: "unreleased_unverified", label: "Preloaded Lunar Renewal Cosmetic",
        reason: "The December snapshot contains this hidden Year of the Ram variant. An earlier Lunar Renewal reward is not evidence that the 2027 cosmetic has been distributed.",
        evidenceUrl: `${WIKI}Lunar_Renewal?oldid=2825909`, evidenceLabel: "Warframe Wiki (Lunar Renewal rewards)",
        snapshotOnUtc: RELEASE_SNAPSHOT_UTC, reopenOnUtc: "2027-02-01",
    }),
    ...exactFamily(SHIP_DECOS + "Props/Seasonal/", [
        "StarDays2027BlackRainPictureFrame", "StarDays2027CirclePictureFrame", "StarDays2027EyePictureFrame",
    ], {
        status: "unreleased_unverified", label: "Preloaded Star Days Display",
        reason: "The December snapshot contains these Codex-excluded Star Days 2027 frames. The earlier event's Heart Frame is a separate reward.",
        evidenceUrl: `${WIKI}Star_Days?oldid=2827181`, evidenceLabel: "Warframe Wiki (Star Days event rewards)",
        distinctFrom: "Star Days Heart Frame Display", snapshotOnUtc: RELEASE_SNAPSHOT_UTC, reopenOnUtc: "2027-02-01",
    }),
    {
        path: "/Lotus/Types/Items/SyndicateDogTags/NoraInfestedDogTag",
        status: "internal_engine_record", label: "Internal Nightwave Standing Key",
        reason: "This record represents standing earned toward The Emissary ranks, not the spendable Emissary Cred or a separately collected medallion.",
        evidenceUrl: `${WIKI}Nightwave/Series_2?oldid=2821751#Mechanics`, evidenceLabel: "Warframe Wiki (The Emissary standing and rewards)",
        distinctFrom: "Emissary Cred",
    },
    {
        path: "/Lotus/Types/Recipes/Helmets/WukongAltBHelmetBlueprint",
        status: "unreleased_unverified", label: "Unverified Alternate Helmet Recipe",
        reason: "The published Wukong Macak Helmet Blueprint calls for Alloy Plate and Oxium. This excluded recipe uses Plastids and a different ingredient list for the same helmet.",
        evidenceUrl: `${WIKI}Wukong_Macak_Helmet?oldid=2677857`, evidenceLabel: "Warframe Wiki (published Macak recipe)",
        distinctFrom: "Wukong Macak Helmet Blueprint (/Lotus/Types/Recipes/Helmets/MonkeyKingAltBHelmetBlueprint)",
    },
    {
        path: "/Lotus/Types/Recipes/WarframeSkins/FootstepsEidolonBlueprint",
        status: "unreleased_unverified", label: "Unused Internal Blueprint",
        reason: "Nightwave rank rewards grant the Eidolon Ephemera directly as a cosmetic, not as a separate Foundry recipe.",
        evidenceUrl: `${WIKI}Eidolon_Ephemera?oldid=2765267#Acquisition`, evidenceLabel: "Warframe Wiki (Eidolon Ephemera rank rewards)",
        distinctFrom: "Eidolon Ephemera",
    },
    {
        path: "/Lotus/Types/Recipes/Weapons/LatoBlueprint",
        status: "internal_engine_record", label: "Internal Lato Recipe",
        reason: "Awakening grants a finished Lato and the Market sells the weapon directly. This is not a separately collectible standard Lato blueprint.",
        evidenceUrl: `${WIKI}Lato?oldid=2817277#Acquisition`, evidenceLabel: "Warframe Wiki (standard Lato acquisition)",
        distinctFrom: "Lato",
    },
    {
        path: "/Lotus/Types/Recipes/Weapons/Skins/DesertDirigaSkinBlueprint",
        status: "unreleased_unverified", label: "Unused Internal Blueprint",
        reason: "Baro's archived offers grant the finished Diriga Desert-Camo Skin, not this hidden crafting blueprint.",
        evidenceUrl: `${WIKI}Module:Baro/data?oldid=2829606`, evidenceLabel: "Warframe Wiki (Baro's Diriga Desert-Camo Skin offer)",
        distinctFrom: "Diriga Desert-Camo Skin",
    },
    {
        path: "/Lotus/Types/Recipes/Weapons/UmbraKatanaBlueprint",
        status: "unreleased_unverified", label: "Unused Internal Blueprint",
        reason: "The Sacrifice gives a built, max-rank Skiajati with a slot and Catalyst, not a standalone blueprint.",
        evidenceUrl: `${WIKI}Skiajati?oldid=2821344#Acquisition`, evidenceLabel: "Warframe Wiki (Skiajati quest grant)",
        distinctFrom: "Skiajati",
    },
    {
        path: "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeStock",
        status: "internal_engine_record", label: "Internal Sagek Prime Component Recipe",
        reason: "Sagek Prime uses a Barrel and Receiver. The stock-named recipe also builds a Barrel, not a distinct Sagek Prime Stock.",
        evidenceUrl: `${WIKI}Sagek_Prime?oldid=2790964#Crafting`, evidenceLabel: "Warframe Wiki (Sagek Prime crafting requirements)",
        distinctFrom: "Sagek Prime Barrel",
    },
    {
        path: "/Lotus/Upgrades/Skins/Kahl/KahlBody",
        status: "internal_engine_record", label: "Internal Character Body Asset",
        reason: "This is Kahl's base character body, not an independently unlocked Garrison customization.",
        evidenceUrl: `${WIKI}Kahl%27s_Garrison?oldid=2804706#Ranks`, evidenceLabel: "Warframe Wiki (Kahl's Garrison ranks and unlocks)",
    },
    {
        path: `${SHIP_DECOS}MasteryTrophies/Rank00Trophy`,
        status: "unreleased_unverified", label: "Unranked Mastery Slate Template",
        reason: "Mastery Slates are earned by passing Mastery Rank tests. Unranked has no test and does not award a Slate.",
        evidenceUrl: `${WIKI}Mastery_Rank?oldid=2830371#Mastery_Ranks_Allocation`, evidenceLabel: "Warframe Wiki (Mastery Rank tests)",
    },
    {
        path: `${SHIP_DECOS}MasteryTrophies/Rank37Trophy`,
        status: "unreleased_unverified", label: "Preloaded Legendary Rank 7 Mastery Slate",
        reason: "The December snapshot lists tests through Legendary Rank 6. The Legendary Rank 7 Slate needs a new review once the Legendary Rank 7 test is released.",
        evidenceUrl: `${WIKI}Mastery_Rank?oldid=2830371#Mastery_Ranks_Allocation`, evidenceLabel: "Warframe Wiki (Mastery Rank tests)",
        snapshotOnUtc: RELEASE_SNAPSHOT_UTC, reopenWhen: "Legendary Rank 7 test becomes available",
    },
    ...Object.entries(RELIC_TEMPLATE_LABELS).map(([path, name]): NonPlayableCatalogRecordInfo => ({
        path,
        status: "internal_engine_record",
        label: "Internal Relic Template",
        reason: `The ${name} projection is an empty template, not a named relic you can obtain or open.`,
        evidenceUrl: name.startsWith("Requiem")
            ? `${WIKI}Void_Relic?oldid=2834373#Requiem_Relics` : `${WIKI}Void_Relic?oldid=2834373#List_of_Void_Relics_and_Drop_Sites`,
        evidenceLabel: "Warframe Wiki (Playable Relics)",
    })),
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
        evidenceUrl: `${WIKI}Primed_Chamber?oldid=2823007`,
        evidenceLabel: "Warframe Wiki (Primed Chamber distinction)",
        distinctFrom: "Primed Chamber (/Lotus/Upgrades/Mods/Rifle/EventSniperReloadDamageMod)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldRechargeRateModExpert",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Primed Fast Deflection exists in game export metadata with no verified global player release in Baro Ki'Teer, Daily Tribute, or mission drop tables.",
        evidenceUrl: `${WIKI}Fast_Deflection?oldid=2646188`,
        evidenceLabel: "Warframe Wiki (Fast Deflection)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponElectricityDamageModExpert",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Primed Electrified Barrel appeared in game files and Wiki Module:Mods/data as Introduced = TBA (_IgnoreEntry = true), with no verified Baro Ki'Teer or event distribution yet.",
        evidenceUrl: `${WIKI}Module:Mods/data?oldid=2835579`,
        evidenceLabel: "Warframe Wiki (Mod release data)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityEfficiencyModExpert",
        status: "unreleased_unverified",
        label: "No Global Release Verified",
        reason: "Primed Streamline has no verified global player release (documented as unreleased on Warframe Wiki Streamline#Notes).",
        evidenceUrl: `${WIKI}Streamline?oldid=2760412#Notes`,
        evidenceLabel: "Warframe Wiki (Streamline Notes)",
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
        evidenceUrl: `${WIKI}Cannonade?oldid=2760502#Trivia`,
        evidenceLabel: "Warframe Wiki (Cannonade Trivia — Hotfix 18.5.2)",
        distinctFrom: "Semi-Rifle / Semi-Pistol / Semi-Shotgun Cannonade (Update 36.0)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Warframe/AvatarDamageResistanceStun",
        status: "retrieved_unobtainable",
        label: "Retrieved / Unobtainable",
        reason: "Resilient Focus was briefly leaked via an Update 10.6 Transmutation bug in 2013 and retrieved by Digital Extremes (untradeable, unobtainable). Distinct from Archgun mod Resolute Focus.",
        evidenceUrl: `${WIKI}Resilient_Focus?oldid=2822704#Acquisition`,
        evidenceLabel: "Warframe Wiki (Resilient Focus Acquisition)",
        distinctFrom: "Resolute Focus",
    },
    {
        path: "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronBarrel",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Standard Snipetron is crafted from its Blueprint plus Morphics, Plastids, Salvage, and Alloy Plate — it does not use Barrel, Receiver, or Stock parts (only Snipetron Vandal uses those parts).",
        evidenceUrl: `${WIKI}Snipetron?oldid=2827714`,
        evidenceLabel: "Warframe Wiki (Snipetron)",
        distinctFrom: "Snipetron Vandal Barrel",
    },
    {
        path: "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronReceiver",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Standard Snipetron does not use a Receiver component (only Snipetron Vandal uses Barrel, Receiver, and Stock parts from Invasions).",
        evidenceUrl: `${WIKI}Snipetron?oldid=2827714`,
        evidenceLabel: "Warframe Wiki (Snipetron)",
        distinctFrom: "Snipetron Vandal Receiver",
    },
    {
        path: "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronStock",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Standard Snipetron does not use a Stock component (only Snipetron Vandal uses Barrel, Receiver, and Stock parts from Invasions).",
        evidenceUrl: `${WIKI}Snipetron?oldid=2827714`,
        evidenceLabel: "Warframe Wiki (Snipetron)",
        distinctFrom: "Snipetron Vandal Stock",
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
        evidenceUrl: `${WIKI}Arcane_Enhancement?oldid=2829714#Arcane`,
        evidenceLabel: "Warframe Wiki (published Arcane roster)",
    })),
    ...[
        ["DamageReductionDuringRevive", "Arcane Temperance"],
        ["SlowerBleedOutOnPredeath", "Arcane Survival"],
    ].map(([slug, name]): NonPlayableCatalogRecordInfo => ({
        path: `/Lotus/Upgrades/CosmeticEnhancers/Utility/${slug}`,
        status: "unreleased_unverified",
        label: "Unreleased Arcane",
        reason: `${name} was explicitly tagged [UNRELEASED] by Digital Extremes in the 2020 Warframe Revised Dev Workshop and has never entered live drop tables or vendor rotations.`,
        evidenceUrl: `${WIKI}Arcane_Enhancement?oldid=2829714#Arcane`,
        evidenceLabel: "Warframe Wiki (published Arcane roster)",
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
        evidenceUrl: `${WIKI}Module:Vendors/data?oldid=2834596`,
        evidenceLabel: "Warframe Wiki (Module:Vendors/data — Loid Offerings)",
    })),
    ...["Arms", "Body", "Head", "Hip", "Legs"].map((part): NonPlayableCatalogRecordInfo => ({
        path: `/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMage${part}Blueprint`,
        status: "unreleased_unverified",
        label: "Unused Internal Blueprint",
        reason: "The Zauba Operator armor is a premium Market-only bundle sold finished (unlike Ceno/Vahd blueprints). No public release is verified for this hidden blueprint.",
        evidenceUrl: `${WIKI}Zauba_Armor_Bundle?oldid=2824399#Notes`,
        evidenceLabel: "Warframe Wiki (Zauba Armor Bundle Notes)",
    })),
    // Exact ExportVirtuals weapon bases with public ExportWeapons descendants, not standalone equipment.
    ...([
        ["/Lotus/Weapons/ClanTech/LotusSpecialRifle", "Zarr", "2813913"],
        ["/Lotus/Weapons/Tenno/Akimbo/LotusAkimbo", "Akjagara", "2833699"],
        ["/Lotus/Weapons/Tenno/Akimbo/LotusAkimboOther", "Scyotid", "2823376"],
        ["/Lotus/Weapons/Tenno/Akimbo/LotusThrown", "Hikou", "2785078"],
        ["/Lotus/Weapons/Tenno/Archwing/Primary/ArchGun", "Larkspur", "2817548"],
    ] as const).map(([path, example, revision]): NonPlayableCatalogRecordInfo => ({
        path,
        status: "internal_engine_record",
        label: "Internal Weapon Base Class",
        reason: `This record defines a shared weapon type, not a weapon players can own. ${example} is a separate playable weapon of this type.`,
        evidenceUrl: `https://wiki.warframe.com/w/${example}?oldid=${revision}#Acquisition`,
        evidenceLabel: `Warframe Wiki (${example} acquisition)`,
        distinctFrom: example,
    })),
    // Internal animation / melee-tree / duplicate engine records
    {
        path: "/Lotus/Animations/FlightSuit/TestMeleeAttacks/FairyMeleeTree",
        status: "internal_engine_record",
        label: "Internal Engine Asset",
        reason: "Internal test melee animation tree asset for Titania's Razorwing ability, not a collectible mod.",
        evidenceUrl: `${WIKI}Razorwing?oldid=2822521`,
        evidenceLabel: "Warframe Wiki (Razorwing)",
    },
    {
        path: "/Lotus/Upgrades/Mods/Nemesis/AvatarSentientArmourMod",
        status: "internal_engine_record",
        label: "Internal Duplicate Variant",
        reason: "Internal Nemesis duplicate record sharing Adaptation's localized name; use the playable Adaptation mod entry instead.",
        evidenceUrl: `${WIKI}Adaptation?oldid=2833907`,
        evidenceLabel: "Warframe Wiki (Adaptation)",
        distinctFrom: "Adaptation (/Lotus/Upgrades/Mods/Warframe/AvatarResistanceOnDamageMod)",
    },
    // Internal Void Relic template & commented-out / unimplemented Honoria titles (verified via Module:Void/data & Module:Honorias/data)
    {
        path: "/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmni",
        status: "internal_engine_record",
        label: "Internal Relic Template",
        reason: "Internal parent template for Requiem Eterna relics; never issued as a standalone Void Relic.",
        evidenceUrl: "https://wiki.warframe.com/w/Module:Void/data?oldid=2834684",
        evidenceLabel: "Warframe Wiki (Module:Void/data)",
        distinctFrom: "Requiem Eterna (/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA)",
    },
    ...[1, 2, 3, 4].map((slot): NonPlayableCatalogRecordInfo => ({
        path: `/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceAbility${slot}Listener`,
        status: "internal_engine_record",
        label: "Internal Arcane Sub-Listener",
        reason: `Internal Ability ${slot} listener sub-upgrade backing Arcane Steadfast; never collected separately by players.`,
        evidenceUrl: `${WIKI}Arcane_Steadfast?oldid=2795304`,
        evidenceLabel: "Warframe Wiki (Arcane Steadfast)",
        distinctFrom: "Arcane Steadfast (/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast)",
    })),
    // The fixed pickupQuantity in ExportResources is the amount of the
    // underlying resource delivered, not another individually owned item.
    ...([
        ["PolymerBundle240TutorialQuest", "Polymer Bundle", 240],
        ["PolymerBundleRaidTutorial", "Polymer Bundle", 100],
        ["Salvage1000JunctionReward", "Salvage", 1000],
        ["Salvage450TutorialQuest", "Salvage", 450],
        ["Salvage500JunctionReward", "Salvage", 500],
        ["SalvageRaidTutorial", "Salvage", 100],
    ] as const).map(([key, resource, quantity]): NonPlayableCatalogRecordInfo => ({
        path: `/Lotus/Types/Items/MiscItems/${key}`,
        status: "internal_engine_record",
        label: "Internal Resource Delivery Key",
        reason: `This export record delivers ${quantity} ${resource}. The delivered resource, not the quantity-specific key, is the inventory item.`,
        evidenceUrl: resource === "Polymer Bundle" ? `${WIKI}Polymer_Bundle?oldid=2816361` : `${WIKI}Salvage?oldid=2815841`,
        evidenceLabel: `Warframe Wiki (${resource} inventory resource)`,
        distinctFrom: resource,
    })),
    {
        path: "/Lotus/Types/Items/ShipFeatureItems/EarthNavigationFeatureItem",
        status: "internal_engine_record",
        label: "Internal Earth Navigation Flag",
        reason: "Earth was available immediately under the old Nav Segment system, and its Assassination did not award a segment. The first collected quest segment unlocked Mercury.",
        evidenceUrl: "https://wiki.warframe.com/w/Nav_Segment?oldid=2789829#Acquisition",
        evidenceLabel: "Warframe Wiki (historical Nav Segment progression)",
        distinctFrom: "Galleon Nav Coordinates (Mercury Navigation Feature Item)",
    },
    {
        path: "/Lotus/Types/Restoratives/Consumable/Synthetics/FlareDemo",
        status: "internal_engine_record",
        label: "Internal Fosfor Demonstration Gear",
        reason: "This demonstration key shares Fosfor Rahd’s English text and icon. ExportRecipes binds Nakak’s reusable recipe to FlareRed, a distinct gear item crafted in batches of twenty.",
        evidenceUrl: "https://wiki.warframe.com/w/Fosfor?oldid=2677906#Acquisition",
        evidenceLabel: "Warframe Wiki (Fosfor Foundry recipe)",
        distinctFrom: "Fosfor Rahd (/Lotus/Types/Restoratives/Consumable/Synthetics/FlareRed)",
    },
    {
        path: "/Lotus/Types/Ship/LandscapeTrapLight",
        status: "internal_engine_record",
        label: "Internal Extractor Template",
        reason: "This same-name record has no repair behavior and a different collection cycle from the playable Titan Extractor. The reusable Market recipe produces BasicResourceDrone, which regenerates health as documented.",
        evidenceUrl: "https://wiki.warframe.com/w/Extractor?oldid=2836682#Mechanics",
        evidenceLabel: "Warframe Wiki (Extractor mechanics)",
        distinctFrom: "Titan Extractor (/Lotus/Types/Ship/BasicResourceDrone)",
    },
    ...["A", "B", "C"].map((model): NonPlayableCatalogRecordInfo => ({
        path: `/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHead${model}Blueprint`,
        status: "internal_engine_record",
        label: "Internal Built Hound Record",
        reason: "Vanquishing a Sister sends a fully assembled Hound to the Foundry and awards a separate component blueprint. This complete-Hound ExportRecipes entry has no ingredients and is not an independently collected component or assembly blueprint.",
        evidenceUrl: `${WIKI}Hound_(Companion)?oldid=2833726#Lead`,
        evidenceLabel: "Warframe Wiki (Hound Companion — Sister inheritance & parts)",
        distinctFrom: "Built Hounds and obtainable Hound component blueprints",
    })),
    // Developer-only / unused export records with excludeFromCodex / excludeFromMarket and no verified public release
    {
        path: "/Lotus/Types/Items/MiscItems/FormaOmega",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Test Forma exists in DE Public Export metadata with codexSecret, excludeFromCodex, and excludeFromMarket enabled; no public player distribution has been verified.",
        evidenceUrl: `${WIKI}Forma?oldid=2830473`,
        evidenceLabel: "Warframe Wiki (Forma)",
        distinctFrom: "Forma (/Lotus/Types/Items/MiscItems/Forma)",
    },
    {
        path: "/Lotus/Types/Recipes/Components/FormaOmegaBlueprint",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Test Forma Blueprint targets Test Forma in DE Public Export with excludeFromCodex enabled; no public player distribution has been verified.",
        evidenceUrl: `${WIKI}Forma?oldid=2830473`,
        evidenceLabel: "Warframe Wiki (Forma)",
        distinctFrom: "Forma Blueprint (/Lotus/Types/Recipes/Components/FormaBlueprint)",
    },
    {
        path: "/Lotus/Types/Restoratives/Conservation/Deimos/InfestedNexiferaLureGearItem",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Nexifera Echo-Lure exists in DE Public Export with excludeFromMarket enabled; Warframe Wiki Conservation data confirms Nexifera cannot be lured via Track and Tranq.",
        evidenceUrl: `${WIKI}Module:Conservation/data?oldid=2697330`,
        evidenceLabel: "Warframe Wiki (Module:Conservation/data — Nexifera)",
    },
    {
        path: "/Lotus/Types/Restoratives/Conservation/Deimos/InfestedNexiferaRarityBoost",
        status: "unreleased_unverified",
        label: "No Public Release Verified",
        reason: "Nexifera Pheromone Gland exists in DE Public Export with excludeFromMarket enabled; Warframe Wiki Conservation data confirms Nexifera cannot be lured via Track and Tranq.",
        evidenceUrl: `${WIKI}Module:Conservation/data?oldid=2697330`,
        evidenceLabel: "Warframe Wiki (Module:Conservation/data — Nexifera)",
    },
    // Exact instantaneous hidden ExportRecipes installation wrappers (buildTime=0, buildPrice=0,
    // skipBuildTimePrice=0, consumeOnUse=true, num=1, hidden=true, excludeFromCodex=true,
    // tradable=false) that consume the exact finished item listed as resultType alongside
    // Duviri installation resources. Steel Path Circuit and Cavalero's Incarnon Market award
    // or sell the finished Incarnon Genesis adapter directly (with Cavalero's 120 Platinum
    // bundle also granting the installation resources), never a separate collectible blueprint.
    // Wiki sections:
    // - https://wiki.warframe.com/w/Incarnon#Acquisition (Circuit reward & Cavalero installation vs. 120 Platinum purchase)
    // - https://wiki.warframe.com/w/Incarnon#Incarnon_Genesis (installing the Genesis adapter at Cavalero)
    // - https://wiki.warframe.com/w/Cavalero#Incarnon_Market (once-per-adapter 120 Platinum bundle with installation resources)
    ...Object.entries(
        internalInstallationRecipesRaw as Readonly<Record<string, { resultType: string; resultName: string }>>,
    ).map(([path, { resultType, resultName }]): NonPlayableCatalogRecordInfo => ({
        path,
        status: "internal_engine_record",
        label: "Internal Installation Recipe",
        reason: `Hidden instantaneous ExportRecipes installation recipe that consumes ${resultName} alongside Duviri resources when installing it at Cavalero. The Steel Path Circuit awards and Cavalero's Incarnon Market sells the finished adapter directly (the 120 Platinum bundle also grants the installation resources), not a separate collectible blueprint.`,
        evidenceUrl: `${WIKI}Incarnon?oldid=2824949#Acquisition`,
        evidenceLabel: "Warframe Wiki (Incarnon Acquisition & Cavalero Installation)",
        distinctFrom: `${resultName} (${resultType})`,
    })),
    // Proven internal enemy engine templates, sub-avatars, turret mounts, and removed impossible Codex entries
    {
        path: "/Lotus/Types/Enemies/Acolytes/BaseAcolyteAgent",
        status: "internal_engine_record",
        label: "Internal Acolyte Base Template",
        reason: "Bare Acolyte base agent template with no powersuit or weapon items; Torment's published Codex entry is ControlAcolyteAgent.",
        evidenceUrl: `${WIKI}Module:Enemies/data/stalker?oldid=2731845`,
        evidenceLabel: "Warframe Wiki (Module:Enemies/data/stalker)",
        distinctFrom: "Torment (/Lotus/Types/Enemies/Acolytes/ControlAcolyteAgent)",
    },
    {
        path: "/Lotus/Types/Enemies/Corpus/Vip/Hyena/HyenaPack",
        status: "internal_engine_record",
        label: "Internal Mission Boss Hook",
        reason: "Region boss metadata hook pointing to an unused placeholder avatar; the published Codex entries are the four individual Hyena proxies (LN2, NG, PB, TH).",
        evidenceUrl: `${WIKI}Hyena_Pack?oldid=2810138`,
        evidenceLabel: "Warframe Wiki (Hyena Pack)",
        distinctFrom: "Hyena LN2, Hyena NG, Hyena PB, and Hyena TH",
    },
    ...exactFamily("/Lotus/Types/Enemies/Grineer/Narmer/", [
        "NarmerThumperAgent", "Avatars/NarmerThumperAvatar",
        "NarmerThumperMedAgent", "Avatars/NarmerThumperMedAvatar",
    ], {
        status: "unreleased_unverified",
        label: "Removed Impossible Codex Entry",
        reason: "Update 35.5 removed the Narmer Thumper and Narmer Thumper Bull Codex entries because only the Narmer Thumper Doma spawns during Narmer Bounties, making these entries impossible to complete.",
        evidenceUrl: `${WIKI}Codex?oldid=2833452#Patch_History`,
        evidenceLabel: "Warframe Wiki (Codex Patch History — Update 35.5)",
        distinctFrom: "Narmer Thumper Doma",
    }),
    ...exactFamily("/Lotus/Types/Enemies/Grineer/Narmer/", [
        "NarmerThumperKahlAgent", "Avatars/NarmerThumperKahlAvatar",
        "NarmerThumperKahlIntroAgent", "Avatars/NarmerThumperKahlIntroAvatar",
    ], {
        status: "internal_engine_record",
        label: "Internal Break Narmer Boss Variant",
        reason: "Solo Break Narmer (Junk Run) boss encounter where Kahl cannot equip Codex Scanners; Update 35.5 also removed the Narmer Thumper Codex entry.",
        evidenceUrl: `${WIKI}Break_Narmer?oldid=2817256#Notes`,
        evidenceLabel: "Warframe Wiki (Break Narmer Notes)",
        distinctFrom: "Narmer Thumper Doma",
    }),
    ...exactFamily("/Lotus/Types/Enemies/CorpusChampions/TeamA/", [
        "CCTeamASentinelAgent", "CCTeamASentinelAvatar",
    ], {
        status: "internal_engine_record",
        label: "Internal Companion Sentinel Sub-Avatar",
        reason: "Sol's attached sentinel sub-avatar (no icon or drop table, codexSecret=true); the published Index Codex entry is the combined pair Lockjaw & Sol.",
        evidenceUrl: `${WIKI}Lockjaw_%26_Sol?oldid=2632352`,
        evidenceLabel: "Warframe Wiki (Lockjaw & Sol)",
        distinctFrom: "Lockjaw & Sol (/Lotus/Types/Enemies/CorpusChampions/TeamA/CCTeamAZanukaAvatar)",
    }),
    ...exactFamily("/Lotus/Types/Enemies/", [
        "Quests/PriestQuest/PossessedRedVeilMeleeAgent",
        "Quests/PriestQuest/PossessedRedVeilMeleeAgentB",
        "Quests/PriestQuest/PossessedRedVeilRangedAgent",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAgentCorruptedBow",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAgentCorruptedDagger",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAvatarCorruptedBow",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAvatarCorruptedDagger",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAvatarCorruptedSword",
    ], {
        status: "internal_engine_record",
        label: "Unscannable Red Veil Fanatic",
        reason: "Red Veil Fanatics encountered in Chains of Harrow cannot be scanned. This encounter record does not award a Codex scan.",
        evidenceUrl: `${WIKI}Chains_of_Harrow?oldid=2833531#Notes`,
        evidenceLabel: "Warframe Wiki (Chains of Harrow Notes)",
    }),
    {
        path: "/Lotus/Weapons/Tenno/Grimoire/TnDoppelgangerGrimoire",
        status: "internal_engine_record",
        label: "Internal Enemy Grimoire",
        reason: "This Grimoire is a weapon used by the Entrati Doppelganger. The Grimoire awarded to players in Whispers in the Walls is a separate weapon record.",
        evidenceUrl: `${WIKI}Grimoire?oldid=2827757#Acquisition`,
        evidenceLabel: "Warframe Wiki (Grimoire Acquisition)",
        distinctFrom: "Grimoire (/Lotus/Weapons/Tenno/Grimoire/TnGrimoire)",
    },
    // Proven mounted sub-avatars, Index allies/fill-ins, Dog Days water-gun clones, and combat-state clones
    ...exactFamily("/Lotus/Types/Enemies/Corpus/Vip/Arachnoid/", [
        "ArachnoidCamperTerraTurretAgent", "ArachnoidCamperTerraTurretAvatar",
    ], {
        status: "internal_engine_record",
        label: "Internal Exploiter Orb Underbelly Turret",
        reason: "Attached underbelly turret sub-avatar mounted on Exploiter Orb; not an independent Codex scan target.",
        evidenceUrl: `${WIKI}Exploiter_Orb?oldid=2806156#Lead`,
        evidenceLabel: "Warframe Wiki (Exploiter Orb)",
        distinctFrom: "Exploiter Orb",
    }),
    ...exactFamily("/Lotus/Types/Enemies/Grineer/Eidolon/GrineerDropship/DropshipTurret/", [
        "GrineerDropshipTurretAgent", "GrineerDropshipTurretAvatar",
    ], {
        status: "internal_engine_record",
        label: "Internal Tusk Bolkor Dropship Turret",
        reason: "Mounted Dropship Turret sub-avatar attached to Tusk Bolkor; not an independent Codex scan target.",
        evidenceUrl: `${WIKI}Tusk_Bolkor?oldid=2717024#Patch_History`,
        evidenceLabel: "Warframe Wiki (Tusk Bolkor Patch History)",
        distinctFrom: "Tusk Bolkor",
    }),
    ...exactFamily("/Lotus/Types/Enemies/CorpusChampions/", [
        "CorpusArenaAllyBaseAgentA", "CorpusArenaAllyBaseAvatarA",
        "CorpusArenaAllyBaseAgentB", "CorpusArenaAllyBaseAvatarB",
        "CorpusArenaAllyBaseAgentC", "CorpusArenaAllyBaseAvatarC",
        "Specters/ArenaSpecterEmberAgent", "Specters/ArenaSpecterEmberAvatar",
        "Specters/ArenaSpecterFrostAgent", "Specters/ArenaSpecterFrostAvatar",
        "Specters/ArenaSpecterIvaraAgent", "Specters/ArenaSpecterIvaraAvatar",
        "Specters/ArenaSpecterMagAgent", "Specters/ArenaSpecterMagAvatar",
        "Specters/ArenaSpecterVoltAgent", "Specters/ArenaSpecterVoltAvatar",
        "Specters/ArenaSpecterWukongAgent", "Specters/ArenaSpecterWukongAvatar",
    ], {
        status: "internal_engine_record",
        label: "Internal Index Ally Specter",
        reason: "Randomized Tenno ally Specter fill-in for empty player slots in The Index; not an enemy Codex scan target.",
        evidenceUrl: `${WIKI}The_Index?oldid=2813096#Specter_Fill-Ins`,
        evidenceLabel: "Warframe Wiki (The Index — Specter Fill-Ins)",
    }),
    ...exactFamily("/Lotus/Types/Enemies/GrineerChampions/Events/", [
        "WFGrineerChampionBeastmasterAgent", "WFGrineerChampionBeastmasterAvatar",
        "WFGrineerChampionChargerAgent", "WFGrineerChampionChargerAvatar",
        "WFGrineerChampionEngineerAgent", "WFGrineerChampionEngineerAvatar",
        "WFGrineerChampionGruntAgent", "WFGrineerChampionGruntAvatar",
        "WFGrineerChampionHealerAgent", "WFGrineerChampionHealerAvatar",
        "WFGrineerChampionHeavyAgent", "WFGrineerChampionHeavyAvatar",
        "WFGrineerChampionJetpackAgent", "WFGrineerChampionJetpackAvatar",
        "WFGrineerChampionSniperAgent", "WFGrineerChampionSniperAvatar",
        "WFGrineerChampionSniperDecoyAgent", "WFGrineerChampionSniperDecoyAvatar",
        "WFGrineerChampionTankAgent", "WFGrineerChampionTankAvatar",
    ], {
        status: "internal_engine_record",
        label: "Dog Days Event Executioner Clone",
        reason: "Soaktron water-gun event variant for Dog Days where Gear (including Codex Scanners) is disabled; distinct from the scannable Rathuum Executioners.",
        evidenceUrl: `${WIKI}Dog_Days?oldid=2827167#Mechanics`,
        evidenceLabel: "Warframe Wiki (Dog Days Mechanics)",
    }),
    ...exactFamily("/Lotus/Types/Enemies/Infested/InfestedMicroplanet/Drones/Tendril/", [
        "InfestedExplodingTendrilDroneAgent", "InfestedExplodingTendrilDroneAvatar",
    ], {
        status: "internal_engine_record",
        label: "Internal Tendril Drone Charge State",
        reason: "Internal exploding-charge state sub-avatar for Deimos Tendril Drone (faction=TENNO, items=[], excludeFromSimulacrum=true); the scannable enemy is InfestedTendrilDroneAgent.",
        evidenceUrl: `${WIKI}Deimos_Tendril_Drone?oldid=2740494`,
        evidenceLabel: "Warframe Wiki (Deimos Tendril Drone)",
        distinctFrom: "Deimos Tendril Drone",
    }),
];

export const NON_PLAYABLE_CATALOG_RECORDS_BY_PATH: ReadonlyMap<string, NonPlayableCatalogRecordInfo> =
    new Map(NON_PLAYABLE_RECORDS.map((rec) => [rec.path, rec]));

// Exact identities that cannot be featured until verified. A hold proves neither
// release nor permanent exclusion and must not satisfy a release evidence check.
export const UNRESOLVED_RELEASE_HOLDS: ReadonlySet<string> = new Set([
    // Absence-only or unverified records moved to holds per adversarial review (do not claim verified non-release without affirmative proof):
    ...["Aucrux", "Bracoid", "Carbides", "Copernics", "Cubics", "Fresnels", "Gallos", "Isos", "Kesslers", "Komms", "Pustrels", "Trachons"].map(
        (leaf) => `/Lotus/Types/Recipes/RailjackResourceRecipes/${leaf}Blueprint`,
    ),
    ...["ControlModule", "Gallium", "Morphics"].map((resource) => `/Lotus/Types/Recipes/Components/${resource}ResourceBlueprint`),
    ...["Daedelus", "Edo", "Eos"].flatMap((slug) =>
        ["ChestPlate", "LeftLeg", "LeftShoulder"].map((part) => `/Lotus/Types/Recipes/ArmourAttachments/${slug}${part}Blueprint`),
    ),
    ...["", "PileA", "PileB", "PileC", "PileD"].map((size) => `${SHIP_DECOS}TauFornax/PortauPokerChipCommonStolen${size}`),
    "/Lotus/Types/Items/Titles/ConqueraTitle",
    "/Lotus/Types/Items/Titles/IncarnonMasteryTitle",
    "/Lotus/Types/Items/Titles/MoonDevourerTitle",
    "/Lotus/Types/Items/Titles/RailjackAshTitle",
    "/Lotus/Types/Items/Titles/RailjackGarudaTitle",
    "/Lotus/Types/Items/Titles/RailmakerTitle",
    "/Lotus/Types/Items/Titles/RememberTogetherTitle",
    "/Lotus/Types/Items/Titles/RoadToTauTitle",
    // Exact 33 unverified isFrivolous Intermediate records (never use a blanket /Intermediate/ regex that catches playable Equilibrium Pinnacle Pack!):
    "/Lotus/Upgrades/Mods/Melee/Intermediate/WeaponMeleeChannelingEfficiencyeModIntermediate",
    "/Lotus/Upgrades/Mods/Melee/Intermediate/WeaponMeleeFinisherDamageModIntermediate",
    "/Lotus/Upgrades/Mods/Melee/Intermediate/WeaponMeleeRangeIncModIntermediate",
    "/Lotus/Upgrades/Mods/Melee/Intermediate/WeaponPowerDamageModIntermediate",
    "/Lotus/Upgrades/Mods/Melee/Intermediate/WeaponStunChanceModIntermediate",
    "/Lotus/Upgrades/Mods/Pistol/Intermediate/WeaponDamageAmountModIntermediate",
    "/Lotus/Upgrades/Mods/Pistol/Intermediate/WeaponPistolConvertAmmoModIntermediate",
    "/Lotus/Upgrades/Mods/Pistol/Intermediate/WeaponPistolZoomFovModIntermediate",
    "/Lotus/Upgrades/Mods/Pistol/Intermediate/WeaponRecoilReductionModIntermediate",
    "/Lotus/Upgrades/Mods/Pistol/Intermediate/WeaponStatusChanceModIntermediate",
    "/Lotus/Upgrades/Mods/Rifle/Intermediate/BowExplosionChanceModIntermediate",
    "/Lotus/Upgrades/Mods/Rifle/Intermediate/SniperReloadDamageModIntermediate",
    "/Lotus/Upgrades/Mods/Rifle/Intermediate/WeaponBowConvertAmmoModIntermediate",
    "/Lotus/Upgrades/Mods/Rifle/Intermediate/WeaponDamageAmountModIntermediate",
    "/Lotus/Upgrades/Mods/Rifle/Intermediate/WeaponRecoilReductionModIntermediate",
    "/Lotus/Upgrades/Mods/Rifle/Intermediate/WeaponRifleConvertAmmoModIntermediate",
    "/Lotus/Upgrades/Mods/Rifle/Intermediate/WeaponSnipersConvertAmmoModIntermediate",
    "/Lotus/Upgrades/Mods/Rifle/Intermediate/WeaponStatusChanceModIntermediate",
    "/Lotus/Upgrades/Mods/Rifle/Intermediate/WeaponZoomFovModIntermediate",
    "/Lotus/Upgrades/Mods/Shotgun/Intermediate/WeaponShotgunConvertAmmoModIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarArmourModIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarChanceToLootIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarDamageReductionInAirIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarDamageResistanceKnockdownIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarDamageToEnergyModIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarGroundFireDmgModIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarHealthMaxModIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarKnockdownRecoveryModIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarKnockdownResistanceModIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarMissionSpecificResistanceIceIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarParryMeleeModIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarRevengeDamageMeleeIntermediate",
    "/Lotus/Upgrades/Mods/Warframe/Intermediate/AvatarShieldMaxModIntermediate",
    // Exact 22 Overframe-only Arcane base records (absent from raw DE Public Export):
    "/Lotus/Upgrades/CosmeticEnhancers/Offensive/OperatorHeavyMeleeDamageOnTransferenceBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/ArmourOnOperatorModeBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/DamageReductionOnVoidModeBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/HealOnTransferenceInBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/HealOnTransferenceOutBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/HealOnVoidDashBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/HealOnVoidModeBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/HealthOnOperatorModeBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/HeatDamageOnDashBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/HeatResistOnBlastBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/HoverboardSpeedOnTransferenceInBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/ImmunityFallDamageOnVoidDashBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/NoPenaltyOnDeathBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/ProcResistOnBlastBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/PullOnTransferenceInBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/ReverseOnDashBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/RobotStunOnBlastBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/SpeedOnVoidDashBase",
    "/Lotus/Upgrades/CosmeticEnhancers/OperatorArmour/TetherMineOnDashBase",
    "/Lotus/Upgrades/CosmeticEnhancers/Zariman/EnergyOnGhostDissipateBase",
    "/Lotus/Upgrades/CosmeticEnhancers/Zariman/OperatorOnDeathInvulnerabilityBase",
    "/Lotus/Upgrades/CosmeticEnhancers/Zariman/OperatorOnEnergyDepletedRegenEnergyBase",
    // Exact challenges without a verified published objective.
    ...[
        "DeathFromAbove", "DedicationToTheCause", "GunningForPromotion", "Mercenary",
        "NoBrainer", "SevenPrinciples", "StealthyHacking",
    ].map((leaf) => `/Lotus/Types/Challenges/${leaf}`),
    // Exact secret enemy records lacking affirmative evidence of a public scan.
    ...[
        "Corpus/Disruption/Avatars/LuaDisruptionCarrusPilotAvatar",
        "Corpus/Disruption/LuaDisruptionCarrusPilotAgent",
        "Corpus/Dropship/CorpusDropshipTurretAgent",
        "Corpus/Dropship/CorpusDropshipTurretAvatar",
        "Corpus/Narmer/Avatars/PNWNarmerCorpusCarrusPilotAvatar",
        "Corpus/Narmer/PNWNarmerCorpusCarrusPilotAgent",
        "Grineer/AIWeek/Avatars/JetpackHeavyMarineAvatarLeader",
        "Grineer/AIWeek/Avatars/JetpackHeavyMarineAvatarRare",
        "Grineer/AIWeek/Avatars/NightWatchShieldLancerAvatarLeader",
        "Grineer/AIWeek/Avatars/NightwatchPowerfistAvatarLeader",
        "Grineer/Ghouls/GhoulCaptureDrone",
        "Grineer/Ghouls/GhoulCaptureDroneAvatar",
        "Grineer/RailJack/Avatars/CarabusPoisonAvatar",
        "Grineer/RailJack/CarabusPoisonAgent",
        "GrineerChampions/ChampionDrones/ChampionDroneBaseAvatar",
        "GrineerChampions/ChampionDrones/ChampionHealerDroneAvatar",
        "GrineerChampions/ChampionDrones/GruntDroneAgent",
        "GrineerChampions/ChampionDrones/HealerDroneAgent",
        "Sentients/Clotholyst/SentientClotholystAvatar",
        "Sentients/Clotholyst/SentientClotholystTauAgent",
        "Sentients/Clotholyst/SentientClotholystTauAvatar",
        "SpaceBattles/Corpus/Turrets/CorpusCargoTurretAgent",
        "SpaceBattles/Corpus/Turrets/CorpusCargoTurretAvatar",
        "SpaceBattles/Infested/InfestedRamSledAgent",
        "SpaceBattles/Infested/InfestedRamSledAvatar",
        "SpaceBattles/Sentient/SentientRamSledAvatar",
        "Stalker/LisetStalkerAgent",
        "Stalker/LisetStalkerAvatar",
        "Tau/CoH/Acolytes/CoHAreaCasterAcolyteAgent",
        "Tau/CoH/Acolytes/CoHAreaCasterAcolyteAvatar",
        "Tau/CoH/Acolytes/CoHControlAcolyteAgent",
        "Tau/CoH/Acolytes/CoHControlAcolyteAvatar",
        "Tau/CoH/Acolytes/CoHDuellistAcolyteAgent",
        "Tau/CoH/Acolytes/CoHDuellistAcolyteAvatar",
        "Tau/CoH/Acolytes/CoHHeavyAcolyteAgent",
        "Tau/CoH/Acolytes/CoHHeavyAcolyteAvatar",
        "Tau/CoH/Acolytes/CoHRogueAcolyteAgent",
        "Tau/CoH/Acolytes/CoHRogueAcolyteAvatar",
        "Tau/CoH/Acolytes/CoHStrikerAcolyteAgent",
        "Tau/CoH/Acolytes/CoHStrikerAcolyteAvatar",
        "TennoReplicants/SyndicateAllies/PalladinoDefenseAgent",
        "TennoReplicants/SyndicateAllies/PalladinoDefenseAvatar",
        "TennoReplicants/SyndicateAllies/RedVeilAllyAgentA",
        "TennoReplicants/SyndicateAllies/RedVeilAllyAgentB",
        "TennoReplicants/SyndicateAllies/RedVeilAllyAgentC",
        "TennoReplicants/SyndicateAllies/RedVeilAllyAvatarA",
        "TennoReplicants/SyndicateAllies/RedVeilAllyAvatarB",
        "TennoReplicants/SyndicateAllies/RedVeilAllyAvatarC",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAgentA",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAgentCorrupted",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAvatarA",
        "TennoReplicants/SyndicateAllies/RedVeilEnemyAvatarCorrupted",
    ].map((leaf) => `/Lotus/Types/Enemies/${leaf}`),
    "/Lotus/Types/Enemies/CorpusChampions/TeamA/HeavySuicideDroneAgent",
    "/Lotus/Types/Enemies/CorpusChampions/TeamA/HeavySuicideDroneAvatar",
    "/Lotus/Types/Gameplay/Venus/Resources/OrokinSensorItem",
    "/Lotus/Types/Gameplay/Venus/Resources/VenusMushroomItem",
    "/Lotus/Types/Enemies/Corpus/Vip/Arachnoid/ArachnoidCamperBroodTurretAgent",
    "/Lotus/Types/Enemies/Corpus/Vip/Arachnoid/ArachnoidCamperBroodTurretAvatar",
    "/Lotus/Types/Enemies/Corpus/Vip/Arachnoid/ArachnoidCamperTurretAgent",
    "/Lotus/Types/Enemies/Corpus/Vip/Arachnoid/ArachnoidCamperTurretAvatar",
    "/Lotus/Types/Enemies/Tau/Grineer/Dropship/TauEmpireGrineerDropshipTurretAgent",
    "/Lotus/Types/Enemies/Tau/Grineer/Dropship/TauEmpireGrineerDropshipTurretAvatar",
    "/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitBBlueprint",
    "/Lotus/Types/Game/FishBait/Infested/OrokinFishBaitBBlueprint",
    "/Lotus/Types/Gameplay/Duviri/Resource/DuviriEndlessItem",
    "/Lotus/Types/Gameplay/Duviri/Resource/DuviriMushroomSeed",
    "/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceRare",
    "/Lotus/Types/Items/Fish/Eidolon/HolidayGrineerBootItem",
    "/Lotus/Types/Items/MiscItems/1999FixedStickersPack",
    "/Lotus/Types/Items/MiscItems/1999FreeStickersPack",
    "/Lotus/Types/Items/MiscItems/UmbraEchoes",
    `${SHIP_DECOS}1999OnlyneWallPoster`,
    `${SHIP_DECOS}7thAnniversaryPoster`,
    `${SHIP_DECOS}8thAnniversaryPoster`,
    `${SHIP_DECOS}AmazingEternals/TAExRocketShipTennoBaumToyDeco`,
    `${SHIP_DECOS}CitrinePrimeBobbleHead`,
    `${SHIP_DECOS}EntratiLabs/ORKxGoblet`,
    `${SHIP_DECOS}EntratiLabs/ORKxLabBooksA`,
    `${SHIP_DECOS}EntratiLabs/ORKxLabBooksB`,
    `${SHIP_DECOS}EntratiLabs/ORKxLabBooksC`,
    `${SHIP_DECOS}EntratiLabs/ORKxLabNecracoil`,
    `${SHIP_DECOS}EntratiLabs/ORKxLabProtoRoomBookF`,
    `${SHIP_DECOS}EntratiLabs/ORKxLabProtoRoomBookK`,
    `${SHIP_DECOS}EntratiLabs/ORKxLabProtoRoomPictureB`,
    `${SHIP_DECOS}EntratiLabs/ORKxNapkin`,
    `${SHIP_DECOS}EntratiLabs/ORKxPot`,
    `${SHIP_DECOS}EntratiLabs/ORKxPotLid`,
    `${SHIP_DECOS}GyrePrimeBobbleHead`,
    `${SHIP_DECOS}JadeShadows/JadeShadowsDinnerSetting`,
    `${SHIP_DECOS}KullervoPrimeBobbleHead`,
    `${SHIP_DECOS}LisetPropGlassTreasureBox`,
    `${SHIP_DECOS}LisetPropSUPosters`,
    `${SHIP_DECOS}LisetTickerSign`,
    `${SHIP_DECOS}MirageTennobaumBobbleHead`,
    `${SHIP_DECOS}OSTFruitCNew`,
    `${SHIP_DECOS}OSTxFishChunkB`,
    `${SHIP_DECOS}OSTxMeatChunkA`,
    `${SHIP_DECOS}OSTxMeatChunkC`,
    `${SHIP_DECOS}OSTxMeatChunkD`,
    `${SHIP_DECOS}Props/Seasonal/Tennobaum2026OrnamentXenoAceCard`,
    `${SHIP_DECOS}Props/Seasonal/Tennobaum2026OrnamentXenoFlower`,
    `${SHIP_DECOS}Props/Seasonal/Tennobaum2026OrnamentXenoPokerChip`,
    `${SHIP_DECOS}StyanaxPrimeBobbleHead`,
    `${SHIP_DECOS}Tau/CommunityFornaxDrownersPoster`,
    `${SHIP_DECOS}Tau/CommunityTauPremiumPortrait`,
    `${SHIP_DECOS}Tennocon2023SoundtrackBDisplay`,
    `${SHIP_DECOS}Venus/OroMoonIntact`,
    ...["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P"].map((leaf) =>
        `${SHIP_DECOS}Venus/VentKidPoster${leaf}`),
    `${SHIP_DECOS}VorunaPrimeBobbleHead`,
    "/Lotus/Types/Items/ShipFeatureItems/AlertsFeatureItem",
    "/Lotus/Types/Items/ShipFeatureItems/ClanFeatureItem",
    "/Lotus/Types/Items/ShipFeatureItems/SolarChartFeatureItem",
    "/Lotus/Types/Items/SongItems/DeadlockLoginSongItem",
    "/Lotus/Types/Items/SongItems/DuviriLoginSongItem",
    "/Lotus/Types/Recipes/Components/EliteAlertShipDecoBlueprint",
    "/Lotus/Types/Recipes/Components/UmbraEchoesBlueprint",
    "/Lotus/Types/Recipes/EidolonRecipes/Prospecting/MiningLaserBBlueprint",
    "/Lotus/Types/Recipes/EidolonRecipes/Prospecting/MiningLaserBlueprint",
    "/Lotus/Types/Recipes/EidolonRecipes/Prospecting/MiningLaserCBlueprint",
    "/Lotus/Types/Recipes/Helmets/BryskoAltHelmetBlueprint",
    "/Lotus/Types/Recipes/Helmets/DuelistAltHelmetBlueprint",
    "/Lotus/Types/Recipes/SolarisRecipes/Prospecting/MiningLaserSolarisBlueprint",
    "/Lotus/Types/Recipes/Syandanas/AsaSyandanaBlueprint",
    "/Lotus/Types/Recipes/Syandanas/UruSyandanaBlueprint",
    "/Lotus/Types/Recipes/Syandanas/YomoSyandanaBlueprint",
    "/Lotus/Types/Recipes/WarframeSkins/EmberImmortalBlueprint",
    "/Lotus/Types/Recipes/WarframeSkins/ExcaliburImmortalBlueprint",
    "/Lotus/Types/Recipes/WarframeSkins/FrostImmortalBlueprint",
    "/Lotus/Types/Recipes/Weapons/EventSnipetronBlueprint",
    "/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeBlueprint",
    "/Lotus/Types/Recipes/WeaponSkins/ForestCamoAkVastoBlueprint",
    "/Lotus/Types/Recipes/WeaponSkins/ForestCamoScindoBlueprint",
    "/Lotus/Types/Recipes/WeaponSkins/ForestCamoSomaBlueprint",
    "/Lotus/Types/Recipes/WeaponSkins/ShockCamoDetronBlueprint",
    "/Lotus/Types/Recipes/WeaponSkins/ShockCamoPentaBlueprint",
    "/Lotus/Types/Recipes/WeaponSkins/ShockCamoProvaBlueprint",
    "/Lotus/Types/Recipes/WeaponSkins/WeaponAttachments/DamanSugatraBlueprint",
    "/Lotus/Types/Recipes/WeaponSkins/WeaponAttachments/PazzaSugatraBlueprint",
    "/Lotus/Types/Recipes/WeaponSkins/WeaponAttachments/TantuSugatraBlueprint",
    "/Lotus/Types/Restoratives/Consumable/CatbrowVampireDisinfectBlueprint",
    "/Lotus/Types/Restoratives/Consumable/RobofishSpearBBlueprint",
    "/Lotus/Types/Restoratives/Consumable/RobofishSpearCBlueprint",
    "/Lotus/Types/Restoratives/Consumable/SpearFishingSpearBBlueprint",
    "/Lotus/Types/Restoratives/Consumable/SpearFishingSpearBlueprint",
    "/Lotus/Types/Restoratives/Consumable/SpearFishingSpearCBlueprint",
    "/Lotus/Types/Ship/VoidTraderResourceDrone",
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageStarDaysJeldrinGlyph",
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageStarDaysLaryndeGlyph",
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageStarDaysZoffGlyph",
    "/Lotus/Types/StoreItems/SuitCustomizations/ColourPickerItemD",
    "/Lotus/Upgrades/Skins/Armor/KuvaLichSetA/GrnDesertTiregArmour/GrnDesertTiregArmourA",
    "/Lotus/Upgrades/Skins/Armor/KuvaLichSetA/GrnDesertTiregArmour/GrnDesertTiregArmourC",
    "/Lotus/Upgrades/Skins/Armor/KuvaLichSetA/GrnDesertTiregArmour/GrnDesertTiregArmourL",
    "/Lotus/Upgrades/Skins/Sigils/AllianceSigilBasic",
    "/Lotus/Upgrades/Skins/Sigils/FireSigil",
    "/Lotus/Upgrades/Skins/Sigils/FormaSigil",
    "/Lotus/Upgrades/Skins/Sigils/TwoToneSigil",
    "/Lotus/Upgrades/Skins/Sigils/VorDuviriSigil",
    "/Lotus/Upgrades/Skins/WinterSolstice/Tennobaum2026DexNouchali",
    "/Lotus/Weapons/CrewShip/Countermeasures/DecoyCountermeasure",
    "/Lotus/Weapons/CrewShip/Countermeasures/SmokeCountermeasure",
]);

export function isRecordUnresolvedReleaseHold(idOrPath: string): boolean {
    return UNRESOLVED_RELEASE_HOLDS.has(stripCatalogPrefix(idOrPath.trim()));
}

// These legacy archive classifications have no replayable exact exclusion in
// the pinned corpus. Preserve the records for research, not as release proof.
export const UNSUBSTANTIATED_NON_PLAYABLE_HOLDS: ReadonlySet<string> = new Set([
    "/Lotus/Animations/FlightSuit/TestMeleeAttacks/FairyMeleeTree",
    "/Lotus/Types/Items/Emotes/LNY2027RamEmote",
    "/Lotus/Types/Items/MiscItems/FormaOmega",
    `${SHIP_DECOS}MasteryTrophies/Rank37Trophy`,
    `${SHIP_DECOS}Props/Seasonal/StarDays2027BlackRainPictureFrame`,
    `${SHIP_DECOS}Props/Seasonal/StarDays2027CirclePictureFrame`,
    `${SHIP_DECOS}Props/Seasonal/StarDays2027EyePictureFrame`,
    "/Lotus/Types/Items/SyndicateDogTags/NoraInfestedDogTag",
    "/Lotus/Types/Recipes/Components/FormaOmegaBlueprint",
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronBarrel",
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronReceiver",
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronStock",
    "/Lotus/Types/Restoratives/Consumable/Eidolon/LandscapeTrapLightGear",
    "/Lotus/Types/Restoratives/Consumable/MacheteWomanBall",
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageTennobaumAlbrechtGlyph",
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageTennobaumBryskoGlyph",
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageTennobaumFormaGlyph",
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageTennobaumGiftGlyph",
    "/Lotus/Types/StoreItems/AvatarImages/AvatarImageTennobaumLaryndeGlyph",
    "/Lotus/Types/StoreItems/AvatarImages/LNY2027RamGlyph",
    "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamAmmoTotemBlueprint",
    "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamEnergyTotemBlueprint",
    "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamHealTotemBlueprint",
    "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamShieldTotemBlueprint",
    "/Lotus/Upgrades/CosmeticEnhancers/Defensive/CorrosiveProcResist",
    "/Lotus/Upgrades/CosmeticEnhancers/Defensive/GasProcResist",
    "/Lotus/Upgrades/CosmeticEnhancers/Defensive/ImpactProcResist",
    "/Lotus/Upgrades/CosmeticEnhancers/Defensive/PoisonProcResist",
    "/Lotus/Upgrades/CosmeticEnhancers/Defensive/PunctureProcResist",
    "/Lotus/Upgrades/CosmeticEnhancers/Utility/DamageReductionDuringRevive",
    "/Lotus/Upgrades/CosmeticEnhancers/Utility/SlowerBleedOutOnPredeath",
    "/Lotus/Upgrades/Mods/Hoverboard/HBFireWorksMod",
    "/Lotus/Upgrades/Mods/Necromech/NecromechSprintEfficiencyMod",
    "/Lotus/Upgrades/Mods/PvPMods/Melee/AirborneMeleeAutoTargetBonus",
    "/Lotus/Upgrades/Mods/PvPMods/Melee/GroundingMeleeMod",
    "/Lotus/Upgrades/Mods/Rifle/Expert/SniperReloadDamageModExpert",
    "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert",
    "/Lotus/Upgrades/Mods/Syndicate/BallisticaMod",
    "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldRechargeRateModExpert",
    "/Lotus/Upgrades/Skins/Clan/CNY2027RamEmblem",
    "/Lotus/Upgrades/Skins/Kahl/KahlBody",
    "/Lotus/Upgrades/Skins/Sigils/WeGameNewYearRamSigil",
]);

export function isDeclaredQuarantinedHoldPath(idOrPath: string): boolean {
    return isRecordUnresolvedReleaseHold(idOrPath) || UNSUBSTANTIATED_NON_PLAYABLE_HOLDS.has(stripCatalogPrefix(idOrPath.trim()));
}

const INTERNAL_ENGINE_PATH_RULES: ReadonlyArray<{
    re: RegExp;
    label: string;
    reason: string;
    evidenceUrl: string;
    evidenceLabel: string;
}> = [
    {
        re: /^\/Lotus\/Upgrades\/Mods\/Railjack\/(?:Engineering|Gunnery|Piloting)\/Base[A-Z]/,
        label: "Internal Railjack Avionics Base Class",
        reason: "This empty Railjack Avionics template is not a separate upgrade players can collect.",
        evidenceUrl: `${WIKI}Avionics?oldid=2827559#Integrated_Avionics`,
        evidenceLabel: "Warframe Wiki (Integrated Avionics)",
    },
    {
        re: /^\/Lotus\/Weapons\/(?:CrewShip|Grineer\/KuvaLich\/Upgrades)\/.*Innate(?:Damage|FireRate)RandomMod$/,
        label: "Internal Valence Bonus Template",
        reason: "Internal randomized innate bonus template used for Valence/Railjack weapon rolls, not a standalone collectible mod.",
        evidenceUrl: `${WIKI}Module:Mods/data?oldid=2835579`,
        evidenceLabel: "Warframe Wiki (Module:Mods/data)",
    },
    {
        re: /^\/Lotus\/Upgrades\/Mods\/TransmuteCores\/BaseTransmuteCore$/,
        label: "Internal Transmute Core Base Class",
        reason: "Generic internal Transmute Core base template (baseDrain=0, fusionLimit=0, AP_UNIVERSAL); the collectible cores are the three polarity-specific Simaris Transmute Cores.",
        evidenceUrl: `${WIKI}Transmutation?oldid=2824785#Use`,
        evidenceLabel: "Warframe Wiki (Transmutation — Transmutation Cores)",
    },
];

export function getNonPlayableRecordInfo(idOrPath: string | null | undefined): NonPlayableCatalogRecordInfo | null {
    if (!idOrPath) return null;
    const rawPath = stripCatalogPrefix(idOrPath.trim());
    const exact = NON_PLAYABLE_CATALOG_RECORDS_BY_PATH.get(rawPath);
    if (exact) return exact;
    for (const rule of INTERNAL_ENGINE_PATH_RULES) {
        if (rule.re.test(rawPath)) {
            return {
                path: rawPath,
                status: "internal_engine_record",
                label: rule.label,
                reason: rule.reason,
                evidenceUrl: rule.evidenceUrl,
                evidenceLabel: rule.evidenceLabel,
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
 * Non-playable records, unresolved release holds, and Flawed (Beginner) mods are not tradable.
 */
export function resolveVerifiedTradability(
    idOrPath: string | null | undefined,
    rawTradable: boolean,
): boolean {
    if (!idOrPath) return rawTradable;
    const rawPath = stripCatalogPrefix(idOrPath.trim());
    if (UNRESOLVED_RELEASE_HOLDS.has(rawPath) || isNonPlayableCatalogRecord(rawPath)) return false;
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
