import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { isNonPlayableCatalogRecord } from "../../src/domain/catalog/unreleasedCatalogRecords";
import type { ItemAcquisitionDispositionStatus } from "../../src/domain/items/itemAcquisitionDispositions";
import {
    AcquisitionRouteSchema,
    type AcquisitionRoute,
    type CraftingPrerequisite,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";

const WIKI = "https://wiki.warframe.com/w/";
const FANDOM = "https://warframe.fandom.com/wiki/";
const PATCH_NOTES = "https://www.warframe.com/en/patch-notes/pc/";
const AUTHORITATIVE_EVIDENCE_HOSTS: Readonly<Record<string, true>> = {
    "www.warframe.com": true,
    "wiki.warframe.com": true,
    "warframe.fandom.com": true,
};

const ITEM_ATRAMENTUM = "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource";
const ITEM_VITUS_ESSENCE = "items:/Lotus/Types/Items/MiscItems/Elitium";
const ITEM_OROKIN_DUCATS = "items:/Lotus/Types/Items/MiscItems/PrimeBucks";
const ITEM_FATE_PEARL = "items:/Lotus/Types/Items/MiscItems/ShrineFragment";
const ITEM_STEEL_ESSENCE = "items:/Lotus/Types/Items/MiscItems/SteelEssence";

export const REAUDIT_SOURCE_IDS = {
    DAILY_TRIBUTE: "data:system/daily-tribute",
    QUEST_THE_HEX: "data:quest/the-hex",
    QUEST_HOWL_OF_THE_KUBROW: "data:quest/howl-of-the-kubrow",
    LUA_CHALLENGE_ROOM: "data:lua/challenge-room",
    VENDOR_ASPIRANT_ZORBA: "data:vendor/relay/aspirant-zorba",
    QUEST_WHISPERS_WALL: "data:quest/whispers-in-the-walls",
    QUEST_JADE_CONSTELLATIONS: "data:quest/jade-shadows-constellations",
    VENDOR_ARBITRATION_HONORS: "data:vendor/arbitrations/galatea",
    VENDOR_IRON_WAKE_SURPLUS: "data:vendor/iron-wake/steel-meridian-surplus",
    VENDOR_BARO_KI_TEER: "data:baro/void-trader",
    VENDOR_TEASONAI: "data:vendor/cetus/teasonai",
    VENDOR_THE_BUSINESS: "data:vendor/fortuna/business",
    VENDOR_SON: "data:vendor/deimos/son",
    VENDOR_KOUMEI_SHRINE: "data:vendor/cetus/koumei-shrine",
    VENDOR_STEEL_PATH_TESHIN: "data:vendor/steel-path/teshin",
    VENDOR_ARBITERS_OF_HEXIS: "data:vendor/syndicate/arbiters-of-hexis",
    VENDOR_PERRIN_SEQUENCE: "data:vendor/syndicate/the-perrin-sequence",
    ENEMY_DOMESTIK_DRONE: "data:enemy/domestik-drone",
    ENEMY_ARCHWING_EXIMUS: "data:enemy/archwing-eximus",
    NIGHTWAVE_RANK_REWARD: "data:nightwave/rank-reward",
    NIGHTWAVE_CRED_OFFERINGS: "data:nightwave/cred-offerings",
    JUNCTION_EARTH_VENUS: "data:junction/venus-mercury",
    CLAN_TENNO_LAB: "data:clan/tenno-lab",
    DOJO_BASH_LAB: "data:dojo/bash-lab",
    MARKET_CREDITS: "data:market/credits",
} as const;

/**
 * Dedicated SOURCE_INDEX entries needed to emit first-class routes for Iron Wake
 * Steel Meridian Surplus Flawed Mods and Archwing Eximus augments. When absent from
 * `sourceIndex`, `getVerifiedReauditDispositionOverride` supplies the exact verified
 * disposition fallback without losing Credit costs or acquisition facts.
 */
export const REAUDIT_OPTIONAL_NEW_SOURCE_DEFINITIONS = [
    {
        id: REAUDIT_SOURCE_IDS.VENDOR_IRON_WAKE_SURPLUS,
        label: "Buy from Steel Meridian Surplus (Mod Storage Box beside Cressa Tal, Iron Wake, Earth)",
        type: "vendor" as const,
        prereqIds: [PR.CHAINS_HARROW],
    },
    {
        id: REAUDIT_SOURCE_IDS.ENEMY_ARCHWING_EXIMUS,
        label: "Defeat Eximus units in Archwing missions",
        type: "drop" as const,
        prereqIds: [PR.ARCHWING],
    },
] as const;

export type ReauditCatalogRecordLite = {
    displayName: string;
    path: string;
    categories: string[];
    isDisplayable?: boolean;
};

export type VerifiedReauditDispositionSpec = {
    status: Exclude<ItemAcquisitionDispositionStatus, "gameplay-unverified" | "recent-update">;
    label: string;
    reason: string;
    wikiUrl: string;
    evidenceLinks: Array<{ label: string; url: string; locator?: string }>;
    originalRoute?: string;
    changedIn?: string;
    redirectTargetId?: string;
    tradableNote?: string;
};

function wikiEv(slug: string, field: string, label?: string, section = "Acquisition"): SourceEvidence {
    const clean = slug.replace(/^\/+|\/+$/g, "");
    const title = label ?? decodeURIComponent(clean).replace(/_/g, " ");
    return {
        source: "warframe-wiki",
        dataset: `Warframe Wiki: ${title}`,
        sourceUrl: `${WIKI}${clean}`,
        locator: `${title}#${section}`,
        authorityLabel: "Warframe Wiki",
        confidence: "verified",
        field,
    };
}

function fandomEv(slug: string, field: string, label?: string, section = "Acquisition"): SourceEvidence {
    const clean = slug.replace(/^\/+|\/+$/g, "");
    const title = label ?? decodeURIComponent(clean).replace(/_/g, " ");
    return {
        source: "fandom-wiki",
        dataset: `Warframe Fandom Wiki: ${title}`,
        sourceUrl: `${FANDOM}${clean}`,
        locator: `${title}#${section}`,
        authorityLabel: "Warframe Fandom Wiki",
        confidence: "verified",
        field,
    };
}

function patchNotesEv(patchSlug: string, versionLabel: string, field: string): SourceEvidence {
    return {
        source: "official",
        dataset: `Official Warframe Patch Notes (${versionLabel})`,
        sourceUrl: `${PATCH_NOTES}${patchSlug}`,
        locator: `${versionLabel}#Patch_Notes`,
        authorityLabel: "Official DE Patch Notes",
        confidence: "verified",
        field,
    };
}

function resolveCatalogId(
    catalog: Readonly<Record<string, ReauditCatalogRecordLite>>,
    rawPath: string,
    preferPrefix: "mods" | "items" = "mods",
): string | null {
    const first = `${preferPrefix}:${rawPath}`;
    if (catalog[first]) return first;
    const second = `${preferPrefix === "mods" ? "items" : "mods"}:${rawPath}`;
    if (catalog[second]) return second;
    return null;
}

// ---------------------------------------------------------------------------
// a. Daily Tribute Primed Mods
// ---------------------------------------------------------------------------
const DAILY_TRIBUTE_PRIMED_MODS: ReadonlyArray<{
    rawPath: string;
    name: string;
    wikiSlug: string;
    firstMilestoneDay: 200 | 400;
}> = [
    {
        rawPath: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert",
        name: "Primed Fury",
        wikiSlug: "Primed_Fury",
        firstMilestoneDay: 200,
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Warframe/Expert/VigorModExpert",
        name: "Primed Vigor",
        wikiSlug: "Primed_Vigor",
        firstMilestoneDay: 200,
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Rifle/DualStat/PrimedShredMod",
        name: "Primed Shred",
        wikiSlug: "Primed_Shred",
        firstMilestoneDay: 200,
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert",
        name: "Primed Sure Footed",
        wikiSlug: "Primed_Sure_Footed",
        firstMilestoneDay: 400,
    },
];

// ---------------------------------------------------------------------------
// c. All 7 Lua Halls of Ascension Drift Mods
// ---------------------------------------------------------------------------
const LUA_DRIFT_MODS: ReadonlyArray<{
    rawPath: string;
    name: string;
    modSlug: string;
    roomName: string;
    roomSlug: string;
    note?: string;
}> = [
    {
        rawPath: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModAgility",
        name: "Agility Drift",
        modSlug: "Agility_Drift",
        roomName: "Agility Test",
        roomSlug: "Orokin_Moon/Agility_Test",
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCollaboration",
        name: "Coaction Drift",
        modSlug: "Coaction_Drift",
        roomName: "Collaboration Test",
        roomSlug: "Orokin_Moon/Collaboration_Test",
        note: "Awarded by the Collaboration Test (distinct from its Coaction Drift mod name).",
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCunning",
        name: "Cunning Drift",
        modSlug: "Cunning_Drift",
        roomName: "Cunning Test",
        roomSlug: "Orokin_Moon/Cunning_Test",
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModEndurance",
        name: "Endurance Drift",
        modSlug: "Endurance_Drift",
        roomName: "Endurance Test",
        roomSlug: "Orokin_Moon/Endurance_Test",
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModPower",
        name: "Power Drift",
        modSlug: "Power_Drift",
        roomName: "Power Test",
        roomSlug: "Orokin_Moon/Power_Test",
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModSpeed",
        name: "Speed Drift",
        modSlug: "Speed_Drift",
        roomName: "Speed Test",
        roomSlug: "Orokin_Moon/Speed_Test",
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModStealth",
        name: "Stealth Drift",
        modSlug: "Stealth_Drift",
        roomName: "Stealth Test",
        roomSlug: "Orokin_Moon/Stealth_Test",
    },
];

// ---------------------------------------------------------------------------
// d. All 17 Update 37 Beast Companion Weapons (Claws (Beast))
// ---------------------------------------------------------------------------
const BEAST_COMPANION_WEAPONS: Readonly<Record<string, { weaponName: string; parentCompanion: string; wikiSlug?: string }>> = {
    "/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon": { weaponName: "Adarza Claws", parentCompanion: "Adarza Kavat" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/ChesaPetWeapon": { weaponName: "Chesa Claws", parentCompanion: "Chesa Kubrow" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/CrescentVulpaphylaPetWeapon": { weaponName: "Crescent Claws", parentCompanion: "Crescent Vulpaphyla" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/HelminthPetWeapon": { weaponName: "Helminth Claws", parentCompanion: "Helminth Charger" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/HurasPetWeapon": { weaponName: "Huras Claws", parentCompanion: "Huras Kubrow" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/MedjayPredasitePetWeapon": { weaponName: "Medjay Claws", parentCompanion: "Medjay Predasite" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/PanzerVulpaphylaPetWeapon": { weaponName: "Panzer Claws", parentCompanion: "Panzer Vulpaphyla" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/PharaohPredasitePetWeapon": { weaponName: "Pharaoh Claws", parentCompanion: "Pharaoh Predasite" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/RaksaPetWeapon": { weaponName: "Raksa Claws", parentCompanion: "Raksa Kubrow" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SahasaPetWeapon": { weaponName: "Sahasa Claws", parentCompanion: "Sahasa Kubrow" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SlyVulpaphylaPetWeapon": { weaponName: "Sly Claws", parentCompanion: "Sly Vulpaphyla" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SmeetaPetWeapon": { weaponName: "Smeeta Claws", parentCompanion: "Smeeta Kavat" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/SunikaPetWeapon": { weaponName: "Sunika Claws", parentCompanion: "Sunika Kubrow" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VascaPetWeapon": { weaponName: "Vasca Claws", parentCompanion: "Vasca Kavat" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VenariPetWeapon": { weaponName: "Venari Claws", parentCompanion: "Khora (Venari)", wikiSlug: "Venari" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VenariPrimePetWeapon": { weaponName: "Venari Prime Claws", parentCompanion: "Khora Prime (Venari Prime)", wikiSlug: "Venari_Prime" },
    "/Lotus/Types/Friendly/Pets/BeastWeapons/VizierPredasitePetWeapon": { weaponName: "Vizier Claws", parentCompanion: "Vizier Predasite" },
};

// ---------------------------------------------------------------------------
// h. Update 37 Melee Galvanized Mods (Arbitration Honors — 20 Vitus Essence)
// ---------------------------------------------------------------------------
const GALVANIZED_MELEE_MODS: ReadonlyArray<{ rawPath: string; name: string; wikiSlug: string }> = [
    {
        rawPath: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod",
        name: "Galvanized Steel",
        wikiSlug: "Galvanized_Steel",
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponHeavyAttackEfficiencySPMod",
        name: "Galvanized Reflex",
        wikiSlug: "Galvanized_Reflex",
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeStatusChanceSPMod",
        name: "Galvanized Elementalist",
        wikiSlug: "Galvanized_Elementalist",
    },
];

// ---------------------------------------------------------------------------
// i. Exact 103 Active Iron Wake Flawed Mods (Steel Meridian Surplus)
//    Derived from Warframe Wiki Module:Mods/data (104 IsFlawed = true entries
//    minus retired Flawed Ammo Drum) mapped to exact ExportUpgrades.json paths.
//    Common = 10,000 Credits, Uncommon = 20,000 Credits, Rare = 30,000 Credits,
//    with Flawed Antitoxin explicitly 10,000 Credits per Hotfix 34.0.1.
// ---------------------------------------------------------------------------
const FLAWED_AMMO_DRUM_PATH = "/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponAmmoMaxModBeginner";
const FLAWED_ANTITOXIN_PATH = "/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarDamageResistancePoisonBeginner";

export type IronWakeFlawedTuple = readonly [
    rawPath: string,
    flawedName: string,
    rarity: "COMMON" | "UNCOMMON" | "RARE",
    creditCost: 10000 | 20000 | 30000,
];

export const IRON_WAKE_FLAWED_MODS: readonly IronWakeFlawedTuple[] = [
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponArmorPiercingDamageModBeginner", "Flawed Sundering Strike", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponCritChanceModBeginner", "Flawed True Steel", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponCritDamageModBeginner", "Flawed Organ Shatter", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponCritFireRateBonusModBeginner", "Flawed Berserker Fury", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponElectricityDamageModBeginner", "Flawed Shocking Touch", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponFireDamageModBeginner", "Flawed Molten Impact", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponFireRateModBeginner", "Flawed Fury", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponFreezeDamageModBeginner", "Flawed North Wind", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponGlaivePowerthrowModBeginner", "Flawed Power Throw", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponGlaiveSpeedModBeginner", "Flawed Whirlwind", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponImpactDamageModBeginner", "Flawed Heavy Trauma", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponMeleeChannelingEfficiencyModBeginner", "Flawed Reflex Coil", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponMeleeDamageModBeginner", "Flawed Pressure Point", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponMeleeFactionDamageCorpusBeginner", "Flawed Smite Corpus", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponMeleeFactionDamageGrineerBeginner", "Flawed Smite Grineer", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponMeleeFactionDamageInfestedBeginner", "Flawed Smite Infested", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponSlashDamageModBeginner", "Flawed Jagged Edge", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponStunChanceModBeginner", "Flawed Melee Prowess", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Melee/Beginner/WeaponToxinDamageModBeginner", "Flawed Fever Strike", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponAmmoMaxModBeginner", "Flawed Trick Mag", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponArmorPiercingDamageModBeginner", "Flawed No Return", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponClipMaxModBeginner", "Flawed Slip Magazine", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponCritChanceModBeginner", "Flawed Pistol Gambit", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponCritDamageModBeginner", "Flawed Target Cracker", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponDamageAmountModBeginner", "Flawed Hornet Strike", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponElectricityDamageModBeginner", "Flawed Convulsion", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponFireDamageModBeginner", "Flawed Heated Charge", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponFireIterationsModBeginner", "Flawed Barrel Diffusion", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponFireRateModBeginner", "Flawed Gunslinger", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponFreezeDamageModBeginner", "Flawed Deep Freeze", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponImpactDamageModBeginner", "Flawed Concussion Rounds", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponPistolFactionDamageCorpusBeginner", "Flawed Expel Corpus", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponPistolFactionDamageGrineerBeginner", "Flawed Expel Grineer", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponPistolFactionDamageInfestedBeginner", "Flawed Expel Infested", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponPunctureDepthModBeginner", "Flawed Seeker", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponReloadSpeedModBeginner", "Flawed Quickdraw", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponSlashDamageModBeginner", "Flawed Razor Shot", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponStatusChanceModBeginner", "Flawed Sure Shot", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Pistol/Beginner/WeaponToxinDamageModBeginner", "Flawed Pathogen Rounds", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponArmorPiercingDamageModBeginner", "Flawed Piercing Hit", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponClipMaxModBeginner", "Flawed Magazine Warp", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponCritChanceModBeginner", "Flawed Point Strike", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponCritDamageModBeginner", "Flawed Vital Sense", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponDamageAmountModBeginner", "Flawed Serration", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponElectricityDamageModBeginner", "Flawed Stormbringer", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponFactionDamageCorpusBeginner", "Flawed Bane of Corpus", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponFactionDamageGrineerBeginner", "Flawed Bane of Grineer", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponFactionDamageInfestedBeginner", "Flawed Bane of Infested", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponFireDamageModBeginner", "Flawed Hellfire", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponFireIterationsModBeginner", "Flawed Split Chamber", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponFireRateModBeginner", "Flawed Speed Trigger", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponFreezeDamageModBeginner", "Flawed Cryo Rounds", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponImpactDamageModBeginner", "Flawed Rupture", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponPunctureDepthModBeginner", "Flawed Metal Auger", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponReloadSpeedModBeginner", "Flawed Fast Hands", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponSlashDamageModBeginner", "Flawed Sawtooth Clip", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponStatusChanceModBeginner", "Flawed Rifle Aptitude", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponToxinDamageModBeginner", "Flawed Infected Clip", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponAmmoMaxModBeginner", "Flawed Shell Compression", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponArmorPiercingDamageModBeginner", "Flawed Flechette", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponClipMaxModBeginner", "Flawed Ammo Stock", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner", "Flawed Blunderbuss", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritDamageModBeginner", "Flawed Ravage", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponDamageAmountModBeginner", "Flawed Point Blank", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponElectricityDamageModBeginner", "Flawed Charged Shell", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponFireDamageModBeginner", "Flawed Incendiary Coat", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponFireIterationsModBeginner", "Flawed Hell's Chamber", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponFireRateModBeginner", "Flawed Shotgun Barrage", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponFreezeDamageModBeginner", "Flawed Chilling Grasp", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponImpactDamageModBeginner", "Flawed Disruptor", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponPunctureDepthModBeginner", "Flawed Seeking Force", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponReloadSpeedModBeginner", "Flawed Tactical Pump", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponShotgunFactionDamageCorpusBeginner", "Flawed Cleanse Corpus", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponShotgunFactionDamageGrineerBeginner", "Flawed Cleanse Grineer", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponShotgunFactionDamageInfestedBeginner", "Flawed Cleanse Infested", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponSlashDamageModBeginner", "Flawed Shredder", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponStunChanceModBeginner", "Flawed Shotgun Savvy", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponToxinDamageModBeginner", "Flawed Contagious Spread", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarAbilityDurationModBeginner", "Flawed Continuity", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarAbilityEfficiencyModBeginner", "Flawed Streamline", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarAbilityRangeModBeginner", "Flawed Stretch", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarAbilityStrengthModBeginner", "Flawed Intensify", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarArmourModBeginner", "Flawed Steel Fiber", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarDamageResistanceElectricityBeginner", "Flawed Lightning Rod", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarDamageResistanceFireBeginner", "Flawed Flame Repellent", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarDamageResistanceIceBeginner", "Flawed Insulation", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarDamageResistanceLaserBeginner", "Flawed Diamond Skin", "UNCOMMON", 20000],
    [FLAWED_ANTITOXIN_PATH, "Flawed Antitoxin", "UNCOMMON", 10000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarEnemyRadarModBeginner", "Flawed Enemy Sense", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarFallingImpactModBeginner", "Flawed Heavy Impact", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarGroundFireDmgModBeginner", "Flawed Provoked", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarHealthMaxModBeginner", "Flawed Vitality", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarLootRadarModBeginner", "Flawed Thief's Wit", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarParryMeleeModBeginner", "Flawed Parry", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarParryReflectModBeginner", "Flawed Reflection", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarPickupBonusModBeginner", "Flawed Equilibrium", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarPowerMaxModBeginner", "Flawed Flow", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarPowerToHealthOnDeathModBeginner", "Flawed Quick Thinking", "RARE", 30000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarShieldMaxModBeginner", "Flawed Redirection", "COMMON", 10000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarShieldRechargeRateModBeginner", "Flawed Fast Deflection", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarSlideBoostModBeginner", "Flawed Maglev", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarSprintSpeedModBeginner", "Flawed Rush", "UNCOMMON", 20000],
    ["/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarTimeLimitIncreaseModBeginner", "Flawed Intruder", "COMMON", 10000],
];

const IRON_WAKE_FLAWED_BY_PATH = new Map<string, IronWakeFlawedTuple>(
    IRON_WAKE_FLAWED_MODS.map((entry) => [entry[0], entry]),
);

// ---------------------------------------------------------------------------
// j. Archwing Eximus Augments, Nightwave Augments, Retired & Active Precepts
// ---------------------------------------------------------------------------
const ARCHWING_EXIMUS_AUGMENTS: ReadonlyArray<{ rawPath: string; name: string; wikiSlug: string; archwing: string }> = [
    {
        rawPath: "/Lotus/Powersuits/Archwing/DemolitionJetPack/ExhaustTrailAugmentCard",
        name: "Afterburner",
        wikiSlug: "Afterburner",
        archwing: "Elytron",
    },
    {
        rawPath: "/Lotus/Powersuits/Archwing/StandardJetPack/FireShieldAugmentCard",
        name: "Energy Field",
        wikiSlug: "Energy_Field",
        archwing: "Odonata",
    },
    {
        rawPath: "/Lotus/Powersuits/Archwing/StealthJetPack/GravInstabilityAugmentCard",
        name: "Cold Snap",
        wikiSlug: "Cold_Snap",
        archwing: "Itzal",
    },
];

const ARCHWING_EXIMUS_BY_PATH = new Map(ARCHWING_EXIMUS_AUGMENTS.map((entry) => [entry.rawPath, entry]));

const ACTIVE_NIGHTWAVE_AUGMENTS: ReadonlyArray<{
    rawPath: string;
    name: string;
    wikiSlug: string;
    weapon: string;
    rank: number;
    standing: string;
}> = [
    {
        rawPath: "/Lotus/Upgrades/Mods/Pistol/Event/Nightwave/NightwaveLasGooPistolAugmentMod",
        name: "Prototype Shock Coils",
        wikiSlug: "Prototype_Shock_Coils",
        weapon: "EFV-8 Mars",
        rank: 10,
        standing: "100,000 Standing",
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveLasGooAKAugmentMod",
        name: "Overpressured Rounds",
        wikiSlug: "Overpressured_Rounds",
        weapon: "EFV-5 Jupiter",
        rank: 25,
        standing: "250,000 Standing",
    },
];

const ENDED_NIGHTWAVE_AUGMENTS: Readonly<
    Record<string, { name: string; wikiSlug: string; weapon: string; series: string; seriesSlug: string; rank: number }>
> = {
    "/Lotus/Upgrades/Mods/Nightwave/NightwaveCephPrimaryAugmentMod": {
        name: "Spontaneous Singularity",
        wikiSlug: "Spontaneous_Singularity",
        weapon: "Simulor",
        series: "Nightwave: Nora's Mix Volume 9",
        seriesSlug: "Nightwave/Nora%27s_Mix_Volume_9",
        rank: 25,
    },
    "/Lotus/Upgrades/Mods/Nightwave/NightwaveTnJetTurbinePistolAugmentMod": {
        name: "Pain Points",
        wikiSlug: "Pain_Points",
        weapon: "Athodai",
        series: "Nightwave: Nora's Mix Volume 9",
        seriesSlug: "Nightwave/Nora%27s_Mix_Volume_9",
        rank: 13,
    },
    "/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveBasmuAugmentMod": {
        name: "Dreadful Killshot",
        wikiSlug: "Dreadful_Killshot",
        weapon: "Basmu",
        series: "Nightwave: Nora's Mix: Dreams of the Dead",
        seriesSlug: "Nightwave/Nora%27s_Mix:_Dreams_of_the_Dead",
        rank: 10,
    },
    "/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveHemaAugmentMod": {
        name: "Necrophagic Vigor",
        wikiSlug: "Necrophagic_Vigor",
        weapon: "Hema",
        series: "Nightwave: Nora's Mix: Dreams of the Dead",
        seriesSlug: "Nightwave/Nora%27s_Mix:_Dreams_of_the_Dead",
        rank: 25,
    },
    "/Lotus/Upgrades/Mods/Melee/Event/Nightwave/NightwaveVenatoAugmentMod": {
        name: "Sentient Incision",
        wikiSlug: "Sentient_Incision",
        weapon: "Venato",
        series: "Nightwave: Nora's Mix: Time Tempests",
        seriesSlug: "Nightwave/Nora%27s_Mix:_Time_Tempests",
        rank: 10,
    },
    "/Lotus/Upgrades/Mods/Pistol/Event/Nightwave/NightwaveVeloxAugmentMod": {
        name: "Velox Conclusion",
        wikiSlug: "Velox_Conclusion",
        weapon: "Velox",
        series: "Nightwave: Nora's Mix: Time Tempests",
        seriesSlug: "Nightwave/Nora%27s_Mix:_Time_Tempests",
        rank: 25,
    },
    "/Lotus/Upgrades/Mods/Bows/Event/Nightwave/NightwaveStalkerBowAugmentMod": {
        name: "Unseen Dread",
        wikiSlug: "Unseen_Dread",
        weapon: "Dread",
        series: "Nightwave: Nora's Mix Volume 7",
        seriesSlug: "Nightwave/Nora%27s_Mix_Volume_7",
        rank: 25,
    },
    "/Lotus/Upgrades/Mods/Melee/Event/Nightwave/NightwaveStalkerScytheAugmentMod": {
        name: "Burning Hate",
        wikiSlug: "Burning_Hate",
        weapon: "Hate",
        series: "Nightwave: Nora's Mix Volume 7",
        seriesSlug: "Nightwave/Nora%27s_Mix_Volume_7",
        rank: 15,
    },
};

// ---------------------------------------------------------------------------
// k. Baro Ki'Teer Mods (71 mods verified verbatim in Warframe Wiki Module:Baro/data)
// ---------------------------------------------------------------------------
const BARO_KI_TEER_REAUDIT_MODS: ReadonlyArray<
    readonly [rawPath: string, name: string, wikiSlug: string, ducats: number, credits: number]
> = [
    ["/Lotus/Types/Sentinels/SentinelPrecepts/PrimedRegen", "Primed Regen", "Primed_Regen", 300, 220000],
    ["/Lotus/Upgrades/CosmeticEnhancers/Peculiars/DissolveEnemyMod", "Peculiar End", "Peculiar_End", 228, 1000001],
    ["/Lotus/Upgrades/CosmeticEnhancers/Peculiars/EvilSpiritMod", "Peculiar Audience", "Peculiar_Audience", 250, 200000],
    ["/Lotus/Upgrades/Mods/Archwing/Expert/ArchwingSuitAbilityStrengthModExpert", "Primed Morphic Transformer", "Primed_Morphic_Transformer", 350, 150000],
    ["/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingRifleAmmoMaxModExpert", "Primed Ammo Chain", "Primed_Ammo_Chain", 390, 210000],
    ["/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingRifleDamageAmountModExpert", "Primed Rubedo-Lined Barrel", "Primed_Rubedo-Lined_Barrel", 350, 175000],
    ["/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponFireDamageModExpert", "Primed Combustion Rounds", "Primed_Combustion_Rounds", 390, 210000],
    ["/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponFreezeDamageModExpert", "Primed Polar Magazine", "Primed_Polar_Magazine", 390, 210000],
    ["/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponToxinDamageModExpert", "Primed Venomous Clip", "Primed_Venomous_Clip", 390, 210000],
    ["/Lotus/Upgrades/Mods/Archwing/Rifle/PrimedArchwingDamageOnReloadMod", "Primed Deadly Efficiency", "Primed_Deadly_Efficiency", 375, 300000],
    ["/Lotus/Upgrades/Mods/Archwing/Rifle/PrimedArchwingRifleFireIterationsMod", "Primed Dual Rounds", "Primed_Dual_Rounds", 400, 250000],
    ["/Lotus/Upgrades/Mods/Melee/DualStat/ElectEventMeleeMod", "Voltaic Strike", "Voltaic_Strike", 300, 150000],
    ["/Lotus/Upgrades/Mods/Melee/Expert/WeaponImpactDamageModExpert", "Primed Heavy Trauma", "Primed_Heavy_Trauma", 350, 100000],
    ["/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeDamageModExpert", "Primed Pressure Point", "Primed_Pressure_Point", 385, 300000],
    ["/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeFactionDamageCorpusExpert", "Primed Smite Corpus", "Primed_Smite_Corpus", 350, 140000],
    ["/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeFactionDamageCorruptedExpert", "Primed Smite Orokin", "Primed_Smite_Orokin", 350, 140000],
    ["/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeFactionDamageGrineerExpert", "Primed Smite Grineer", "Primed_Smite_Grineer", 350, 140000],
    ["/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeFactionDamageInfestedExpert", "Primed Smite Infested", "Primed_Smite_Infested", 350, 140000],
    ["/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeFactionDamageMurmursExpert", "Primed Smite The Murmur", "Primed_Smite_The_Murmur", 375, 130000],
    ["/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeRangeIncModExpert", "Primed Reach", "Primed_Reach", 300, 220000],
    ["/Lotus/Upgrades/Mods/Melee/Expert/WeaponToxinDamageModExpert", "Primed Fever Strike", "Primed_Fever_Strike", 350, 200000],
    ["/Lotus/Upgrades/Mods/Melee/WeaponGlaiveOnKillBuffSecondary", "Combo Fury", "Combo_Fury", 300, 115000],
    ["/Lotus/Upgrades/Mods/Melee/WeaponGlaiveOnSixKillsBuffSecondary", "Mark of the Beast", "Mark_of_the_Beast", 300, 115000],
    ["/Lotus/Upgrades/Mods/Melee/WeaponGlaiveSecondaryHeadshotKillMod", "Combo Killer", "Combo_Killer", 300, 115000],
    ["/Lotus/Upgrades/Mods/Pistol/DualStat/ElectEventPistolMod", "Jolt", "Jolt", 300, 150000],
    ["/Lotus/Upgrades/Mods/Pistol/Event/AmbulasEvent/Expert/SecondaryExplosionRadiusModExpert", "Primed Fulmination", "Primed_Fulmination", 350, 175000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/PrimedWeaponCritDamageMod", "Primed Target Cracker", "Primed_Target_Cracker", 400, 150000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/PrimedWeaponElectricityDamageMod", "Primed Convulsion", "Primed_Convulsion", 350, 175000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponClipMaxModExpert", "Primed Slip Magazine", "Primed_Slip_Magazine", 280, 200000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponCritChanceModBeginnerExpert", "Primed Pistol Gambit", "Primed_Pistol_Gambit", 400, 220000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponFireDamageModExpert", "Primed Heated Charge", "Primed_Heated_Charge", 350, 175000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponPistolConvertAmmoModExpert", "Primed Pistol Ammo Mutation", "Primed_Pistol_Ammo_Mutation", 400, 140000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponPistolFactionDamageCorpusExpert", "Primed Expel Corpus", "Primed_Expel_Corpus", 350, 140000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponPistolFactionDamageCorruptedExpert", "Primed Expel Orokin", "Primed_Expel_Orokin", 350, 140000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponPistolFactionDamageGrineerExpert", "Primed Expel Grineer", "Primed_Expel_Grineer", 350, 140000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponPistolFactionDamageInfestedExpert", "Primed Expel Infested", "Primed_Expel_Infested", 350, 140000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponPistolFactionDamageMurmursExpert", "Primed Expel The Murmur", "Primed_Expel_The_Murmur", 375, 130000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponRecoilReductionModExpert", "Primed Steady Hands", "Primed_Steady_Hands", 300, 220000],
    ["/Lotus/Upgrades/Mods/Pistol/Expert/WeaponReloadSpeedModExpert", "Primed Quickdraw", "Primed_Quickdraw", 375, 120000],
    ["/Lotus/Upgrades/Mods/Rifle/BowMultiShotOnHitMod", "Split Flights", "Split_Flights", 300, 200000],
    ["/Lotus/Upgrades/Mods/Rifle/EventSniperReloadDamageMod", "Primed Chamber", "Primed_Chamber", 2995, 1000000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/PrimedWeaponFactionDamageCorpus", "Primed Bane of Corpus", "Primed_Bane_of_Corpus", 400, 140000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/PrimedWeaponFactionDamageCorrupted", "Primed Bane of Orokin", "Primed_Bane_of_Orokin", 400, 140000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/PrimedWeaponFactionDamageGrineer", "Primed Bane of Grineer", "Primed_Bane_of_Grineer", 400, 140000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/PrimedWeaponFactionDamageInfested", "Primed Bane of Infested", "Primed_Bane_of_Infested", 400, 140000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/PrimedWeaponFactionDamageMurmurs", "Primed Bane of The Murmur", "Primed_Bane_of_The_Murmur", 375, 130000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/WeaponClipMaxModExpert", "Primed Magazine Warp", "Primed_Magazine_Warp", 280, 200000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/WeaponFreezeDamageModExpert", "Primed Cryo Rounds", "Primed_Cryo_Rounds", 350, 110000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/WeaponIncreaseRadialExplosionModExpert", "Primed Firestorm", "Primed_Firestorm", 350, 175000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/WeaponRecoilReductionModExpert", "Primed Stabilizer", "Primed_Stabilizer", 300, 220000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/WeaponReloadSpeedModExpert", "Primed Fast Hands", "Primed_Fast_Hands", 375, 120000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/WeaponRifleConvertAmmoModExpert", "Primed Rifle Ammo Mutation", "Primed_Rifle_Ammo_Mutation", 400, 140000],
    ["/Lotus/Upgrades/Mods/Rifle/Expert/WeaponSnipersConvertAmmoModExpert", "Primed Sniper Ammo Mutation", "Primed_Sniper_Ammo_Mutation", 400, 140000],
    ["/Lotus/Upgrades/Mods/Sentinel/Kubrow/Expert/KubrowPackLeaderExpertMod", "Primed Pack Leader", "Primed_Pack_Leader", 300, 200000],
    ["/Lotus/Upgrades/Mods/Sentinel/SentinelLootRadarEnemyRadarExpertMod", "Primed Animal Instinct", "Primed_Animal_Instinct", 300, 200000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponClipMaxModExpert", "Primed Ammo Stock", "Primed_Ammo_Stock", 280, 200000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritDamageModExpert", "Primed Ravage", "Primed_Ravage", 280, 100000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponDamageAmountModExpert", "Primed Point Blank", "Primed_Point_Blank", 300, 110000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponElectricityDamageModExpert", "Primed Charged Shell", "Primed_Charged_Shell", 350, 200000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponFreezeDamageModExpert", "Primed Chilling Grasp", "Primed_Chilling_Grasp", 350, 125000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponRecoilReductionModExpert", "Primed Counterbalance", "Primed_Counterbalance", 300, 220000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponReloadSpeedModExpert", "Primed Tactical Pump", "Primed_Tactical_Pump", 300, 140000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponShotgunConvertAmmoModExpert", "Primed Shotgun Ammo Mutation", "Primed_Shotgun_Ammo_Mutation", 400, 140000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponShotgunFactionDamageCorpusExpert", "Primed Cleanse Corpus", "Primed_Cleanse_Corpus", 350, 140000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponShotgunFactionDamageCorruptedExpert", "Primed Cleanse Orokin", "Primed_Cleanse_Orokin", 350, 140000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponShotgunFactionDamageGrineerExpert", "Primed Cleanse Grineer", "Primed_Cleanse_Grineer", 350, 140000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponShotgunFactionDamageInfestedExpert", "Primed Cleanse Infested", "Primed_Cleanse_Infested", 350, 140000],
    ["/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponShotgunFactionDamageMurmursExpert", "Primed Cleanse The Murmur", "Primed_Cleanse_The_Murmur", 375, 130000],
    ["/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityDurationModExpert", "Primed Continuity", "Primed_Continuity", 350, 100000],
    ["/Lotus/Upgrades/Mods/Warframe/Expert/AvatarPowerMaxModExpert", "Primed Flow", "Primed_Flow", 350, 110000],
    ["/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldMaxModExpert", "Primed Redirection", "Primed_Redirection", 350, 225000],
];

// ---------------------------------------------------------------------------
// l. Arbitration Honors Mods (17 additional mods verified on Warframe Wiki)
// ---------------------------------------------------------------------------
const ARBITRATION_HONORS_REAUDIT_MODS: ReadonlyArray<
    readonly [rawPath: string, name: string, wikiSlug: string, vitusCost: 20 | 30]
> = [
    ["/Lotus/Upgrades/Mods/Aura/AvatarAuraPowerMaxMod", "Power Donation", "Power_Donation", 20],
    ["/Lotus/Upgrades/Mods/Pistol/Event/CritChanceWhileAimingPistolSPMod", "Galvanized Crosshairs", "Galvanized_Crosshairs", 20],
    ["/Lotus/Upgrades/Mods/Pistol/Event/ShootPickUpPistolMod", "Energizing Shot", "Energizing_Shot", 30],
    ["/Lotus/Upgrades/Mods/Pistol/WeaponFireIterationsSPMod", "Galvanized Diffusion", "Galvanized_Diffusion", 20],
    ["/Lotus/Upgrades/Mods/Pistol/WeaponStatusChanceSPMod", "Galvanized Shot", "Galvanized_Shot", 20],
    ["/Lotus/Upgrades/Mods/Rifle/EnergyOnHeadshotRifle", "Sharpshooter", "Sharpshooter", 20],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Arbitration/ShootPickUpRifleMod", "Mending Shot", "Mending_Shot", 30],
    ["/Lotus/Upgrades/Mods/Rifle/Event/CritChanceWhileAimingRifleSPMod", "Galvanized Scope", "Galvanized_Scope", 20],
    ["/Lotus/Upgrades/Mods/Rifle/WeaponFireIterationsSPMod", "Galvanized Chamber", "Galvanized_Chamber", 20],
    ["/Lotus/Upgrades/Mods/Rifle/WeaponResistSelfDamageMod", "Cautious Shot", "Cautious_Shot", 20],
    ["/Lotus/Upgrades/Mods/Rifle/WeaponStatusChanceSPMod", "Galvanized Aptitude", "Galvanized_Aptitude", 20],
    ["/Lotus/Upgrades/Mods/Shotgun/WeaponFireIterationsSPMod", "Galvanized Hell", "Galvanized_Hell", 20],
    ["/Lotus/Upgrades/Mods/Shotgun/WeaponProjectileSpeedSPMod", "Galvanized Acceleration", "Galvanized_Acceleration", 20],
    ["/Lotus/Upgrades/Mods/Shotgun/WeaponStatusChanceSPMod", "Galvanized Savvy", "Galvanized_Savvy", 20],
    ["/Lotus/Upgrades/Mods/Warframe/AvatarHolsterDamageMod", "Vigorous Swap", "Vigorous_Swap", 20],
    ["/Lotus/Upgrades/Mods/Warframe/AvatarInvulnOnRollMod", "Rolling Guard", "Rolling_Guard", 20],
    ["/Lotus/Upgrades/Mods/Warframe/AvatarSpawnEnergyMod", "Preparation", "Preparation", 30],
];

// ---------------------------------------------------------------------------
// m. Update 37 Conservation Vendor Beast Companion Mods (21 mods: 6 Postures,
//    3 Retrievers, 12 Beast Weapon mods — exact vendor & Conservation Tag inputs)
// ---------------------------------------------------------------------------
type ConservationVendorKey = "teasonai" | "business" | "son";

const CONSERVATION_VENDOR_META: Readonly<
    Record<
        ConservationVendorKey,
        { sourceId: string; locationLabel: string; vendorWikiSlug: string; vendorLabel: string; prereqId: string }
    >
> = {
    teasonai: {
        sourceId: REAUDIT_SOURCE_IDS.VENDOR_TEASONAI,
        locationLabel: "Master Teasonai (Cetus, Earth — Trade Tags)",
        vendorWikiSlug: "Master_Teasonai",
        vendorLabel: "Master Teasonai",
        prereqId: PR.HUB_CETUS,
    },
    business: {
        sourceId: REAUDIT_SOURCE_IDS.VENDOR_THE_BUSINESS,
        locationLabel: "The Business (Fortuna, Venus — Trade Tags)",
        vendorWikiSlug: "The_Business",
        vendorLabel: "The Business",
        prereqId: PR.HUB_FORTUNA,
    },
    son: {
        sourceId: REAUDIT_SOURCE_IDS.VENDOR_SON,
        locationLabel: "Son (Necralisk, Deimos — Trade Tags)",
        vendorWikiSlug: "Son",
        vendorLabel: "Son",
        prereqId: PR.HUB_NECRALISK,
    },
};

const CONSERVATION_BEAST_MODS: ReadonlyArray<{
    rawPath: string;
    name: string;
    wikiSlug: string;
    vendor: ConservationVendorKey;
    tagSummary: string;
    competingTagQuote?: string;
    inputs: ReadonlyArray<{ itemId: string; count: number }>;
}> = [
    {
        rawPath: "/Lotus/Types/Friendly/Pets/BeastWeapons/Stances/BeastNeutralStance",
        name: "Balanced Posture",
        wikiSlug: "Balanced_Posture",
        vendor: "teasonai",
        tagSummary: "3 Coastal Mergoo Tags + 3 Ashen Kuaka Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagMergooCommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagKuakaUncommon", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Types/Friendly/Pets/BeastWeapons/Stances/BeastPacifistStance",
        name: "Elusive Posture",
        wikiSlug: "Elusive_Posture",
        vendor: "teasonai",
        tagSummary: "3 Plains Kuaka Tags + 3 Ashen Kuaka Tags + 3 Ghost Kuaka Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagKuakaCommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagKuakaUncommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagKuakaRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Types/Friendly/Pets/BeastWeapons/Stances/BeastPersistentStance",
        name: "Persistent Posture",
        wikiSlug: "Persistent_Posture",
        vendor: "business",
        tagSummary: "3 Dappled Horrasque Tags + 3 Swimmer Horrasque Tags + 3 Horrasque Stormer Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagHorrasqueCommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagHorrasqueUncommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagHorrasqueRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Types/Friendly/Pets/BeastWeapons/Stances/BeastProtectorStance",
        name: "Protector Posture",
        wikiSlug: "Protector_Posture",
        vendor: "business",
        tagSummary: "3 Spotted Bolarola Tags + 3 Black-Banded Bolarola Tags + 3 Thorny Bolarola Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagBolarolaCommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagBolarolaUncommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagBolarolaRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Types/Friendly/Pets/BeastWeapons/Stances/BeastSpreadAttacksStance",
        name: "Frenzied Posture",
        wikiSlug: "Frenzied_Posture",
        vendor: "son",
        tagSummary: "3 Sly Vulpaphyla Tags + 3 Crescent Vulpaphyla Tags + 3 Panzer Vulpaphyla Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedCritterCommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedCritterUncommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedCritterRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Types/Friendly/Pets/BeastWeapons/Stances/BeastVIPStance",
        name: "Assassin Posture",
        wikiSlug: "Assassin_Posture",
        vendor: "business",
        tagSummary: "3 Brindle Kubrodon Tags + 3 Vallis Kubrodon Tags + 3 Kubrodon Incarnadine Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagKubrodonCommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagKubrodonUncommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagKubrodonRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Types/Sentinels/SentinelPrecepts/BeastCreditDoublingMod",
        name: "Prosperous Retriever",
        wikiSlug: "Prosperous_Retriever",
        vendor: "business",
        tagSummary: "1 Sunny Pobber, 1 White-Breasted Virmink, 1 Flossy Sawgaw, 1 Spotted Bolarola, 1 Dappled Horrasque, 1 Sentinel Stover, 1 Brindle Kubrodon Tag",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagPobbersCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagVirminkCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagSawgawCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagBolarolaCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagHorrasqueCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagStoverCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagKubrodonCommon", count: 1 },
        ],
    },
    {
        rawPath: "/Lotus/Types/Sentinels/SentinelPrecepts/BeastLoyalRetriever",
        name: "Loyal Retriever",
        wikiSlug: "Loyal_Retriever",
        vendor: "teasonai",
        tagSummary: "1 Plains Kuaka, 1 Common Condroc, 1 Ostia Vasca Kavat, 1 Coastal Mergoo Tag",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagKuakaCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagCondrocCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagVampireKavatCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagMergooCommon", count: 1 },
        ],
    },
    {
        rawPath: "/Lotus/Types/Sentinels/SentinelPrecepts/BeastResourceDoublingMod",
        name: "Resourceful Retriever",
        wikiSlug: "Resourceful_Retriever",
        vendor: "son",
        tagSummary: "1 Sly Vulpaphyla, 1 Purple Velocipod, 1 Burrowing Cryptilex, 1 Common Avichaea, 1 Amethyst Nexifera, 1 Vizier Predasite, 1 Umber Undazoa Tag",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedCritterCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedKdriveCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedMaggotCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedMergooCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedNexiferaCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedPredatorCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedZongroCommon", count: 1 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/BeastBruteConditioningMod",
        name: "Brute Conditioning",
        wikiSlug: "Brute_Conditioning",
        vendor: "business",
        tagSummary: "3 Vallis Kubrodon Tags + 3 Kubrodon Incarnadine Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagKubrodonUncommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagKubrodonRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/BeastCullTheWeakMod",
        name: "Cull the Weak",
        wikiSlug: "Cull_the_Weak",
        vendor: "teasonai",
        tagSummary: "5 Rogue Condroc Tags + 5 Emperor Condroc Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagCondrocUncommon", count: 5 },
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagCondrocRare", count: 5 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/BeastDisablingConditioningMod",
        name: "Disabling Conditioning",
        wikiSlug: "Disabling_Conditioning",
        vendor: "business",
        tagSummary: "3 Black-Banded Bolarola Tags + 3 Thorny Bolarola Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagBolarolaUncommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagBolarolaRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/BeastDrainingBiteMod",
        name: "Bloodthirst",
        wikiSlug: "Bloodthirst",
        vendor: "teasonai",
        tagSummary: "3 Ostia Vasca Kavat Tags + 3 Nephil Vasca Kavat Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagVampireKavatCommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagVampireKavatRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/BeastKnockdownWeaponMod",
        name: "Bell Ringer",
        wikiSlug: "Bell_Ringer",
        vendor: "son",
        tagSummary: "3 Purple Velocipod Tags + 3 White Velocipod Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedKdriveCommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedKdriveRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/BeastMagneticImpactMod",
        name: "Magnetic Strike",
        wikiSlug: "Magnetic_Strike",
        vendor: "son",
        tagSummary: "3 Sporule Avichaea Tags + 3 Panzer Vulpaphyla Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedMergooUncommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedCritterRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/BeastPrecisionConditioningMod",
        name: "Precision Conditioning",
        wikiSlug: "Precision_Conditioning",
        vendor: "teasonai",
        tagSummary: "3 Splendid Mergoo Tags + 3 Bau Vasca Kavat Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagMergooRare", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Eidolon/AnimalTagVampireKavatUncommon", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/BeastWeakenedImmunityMod",
        name: "Immunity Resistance",
        wikiSlug: "Immunity_Resistance",
        vendor: "son",
        tagSummary: "1 Amethyst Nexifera Tag + 1 Scarlet Nexifera Tag",
        competingTagQuote: "3 Amethyst Nexifera Tags + 1 Scarlet Nexifera Tag",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedNexiferaCommon", count: 1 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedNexiferaRare", count: 1 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/KubrowColdConversionMod",
        name: "Chilling Claws",
        wikiSlug: "Chilling_Claws",
        vendor: "business",
        tagSummary: "3 Alpine Monitor Sawgaw Tags + 3 Red-Crested Virmink Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagSawgawUncommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagVirminkRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/KubrowElectricConversionMod",
        name: "Shocking Claws",
        wikiSlug: "Shocking_Claws",
        vendor: "business",
        tagSummary: "5 Delicate Pobber Tags + 3 Horrasque Stormer Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagPobbersUncommon", count: 5 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagHorrasqueRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/KubrowHeatConversionMod",
        name: "Burning Claws",
        wikiSlug: "Burning_Claws",
        vendor: "business",
        tagSummary: "5 Fuming Dax Stover Tags + 3 Fire-Veined Stover Tags",
        competingTagQuote: "3 Fuming Dax Stover Tags + 3 Fire-Veined Stover Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagStoverUncommon", count: 5 },
            { itemId: "items:/Lotus/Types/Items/Solaris/AnimalTagStoverRare", count: 3 },
        ],
    },
    {
        rawPath: "/Lotus/Upgrades/Mods/Sentinel/Kubrow/BeastWeapon/KubrowToxicConversionMod",
        name: "Sepsis Claws",
        wikiSlug: "Sepsis_Claws",
        vendor: "son",
        tagSummary: "3 Pharaoh Predasite Tags + 3 Caustic Cryptilex Tags",
        inputs: [
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedPredatorUncommon", count: 3 },
            { itemId: "items:/Lotus/Types/Items/Deimos/AnimalTagInfestedMaggotRare", count: 3 },
        ],
    },
];

// ---------------------------------------------------------------------------
// n. Nightwave Cred Offerings (26 mods @ 20 Creds + Wolf Hood BP @ 35 Creds)
// ---------------------------------------------------------------------------
const NIGHTWAVE_CRED_OFFERING_REAUDIT_ITEMS: ReadonlyArray<
    readonly [rawPath: string, name: string, wikiSlug: string, credCost: 20 | 35, preferPrefix: "mods" | "items", tradable: boolean]
> = [
    ["/Lotus/Upgrades/Mods/Aura/EnemyShieldReductionAuraMod", "Shield Disruption", "Shield_Disruption", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Aura/PlayerEnergyHealthRegenAuraMod", "Dreamer's Bond", "Dreamer%27s_Bond", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Aura/PlayerSniperDamageAuraMod", "Dead Eye", "Dead_Eye", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Nightwave/BroncoNightwaveMod", "Dizzying Rounds", "Dizzying_Rounds", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Nightwave/GlaxionNightwaveMod", "Photon Overcharge", "Photon_Overcharge", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Nightwave/MagnusNightwaveMod", "Deadly Maneuvers", "Deadly_Maneuvers", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Nightwave/NightwaveLasSilencedPistolAugmentMod", "Leaded Gas", "Leaded_Gas", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Nightwave/NightwaveTC2024AK47AugmentMod", "Biotic Rounds", "Biotic_Rounds", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Nightwave/SobekNightwaveMod", "Clip Delegation", "Clip_Delegation", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Pistol/Event/Nightwave/NightwaveCatabolystAugmentMod", "Critical Mutation", "Critical_Mutation", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Pistol/Event/Nightwave/NightwaveOcucorAugmentMod", "Sentient Surge", "Sentient_Surge", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Arbitration/GrnAssaultRifleArbitrationMod", "Wild Frenzy", "Wild_Frenzy", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Arbitration/GrnGrenadeLauncherArbitrationMod", "Precision Strike", "Precision_Strike", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Arbitration/GrnHarpoonGunArbitrationMod", "Exposing Harpoon", "Exposing_Harpoon", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Arbitration/GrnSniperRifleArbitrationMod", "Meticulous Aim", "Meticulous_Aim", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Arbitration/InfCrpShockSwarmRifleArbitrationMod", "Bursting Mass", "Bursting_Mass", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveAkjagaraAugmentMod", "Range Advantage", "Range_Advantage", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveBattacorAugmentMod", "Sentient Barrage", "Sentient_Barrage", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveEmbolistAugmentMod", "Vile Discharge", "Vile_Discharge", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveGorgonAugmentMod", "Metamorphic Magazine", "Metamorphic_Magazine", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveSporothrixAugmentMod", "Volatile Variant", "Volatile_Variant", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveTiberonAugmentMod", "Critical Precision", "Critical_Precision", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveTigrisAugmentMod", "Combat Reload", "Combat_Reload", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/Event/Nightwave/NightwaveZylokAugmentMod", "Eximus Advantage", "Eximus_Advantage", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Rifle/GrenadeLauncherProjectileMod", "Napalm Grenades", "Napalm_Grenades", 20, "mods", true],
    ["/Lotus/Upgrades/Mods/Shotgun/Event/Arbitration/CrpSplitLaserArbitrationMod", "Efficient Beams", "Efficient_Beams", 20, "mods", true],
    ["/Lotus/Types/Recipes/OperatorArmour/Hood/RealOperatorWolfHoodBlueprint", "Wolf Hood Blueprint", "Wolf_Hood", 35, "items", false],
];

// ---------------------------------------------------------------------------
// s. Kuva Lich / Sisters of Parvos / Ergo Glast Foundry Delivery Blueprints (37)
// ---------------------------------------------------------------------------
const ADVERSARY_WEAPON_DELIVERY_BLUEPRINTS: Readonly<
    Record<string, { targetId: string; weaponName: string; wikiSlug: string; family: "kuva" | "tenet" | "ergo" }>
> = {
    "/Lotus/Types/Recipes/Weapons/CrpBigSlashBlueprint": { targetId: "items:/Lotus/Weapons/Tenno/Melee/Swords/CrpBigSlash/CrpBigSlash", weaponName: "Tenet Exec", wikiSlug: "Tenet_Exec", family: "ergo" },
    "/Lotus/Types/Recipes/Weapons/CrpBriefcase2HKatanaBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/Melee/CrpBriefcase2HKatana/CrpBriefcase2HKatana", weaponName: "Tenet Livia", wikiSlug: "Tenet_Livia", family: "ergo" },
    "/Lotus/Types/Recipes/Weapons/CrpHammerShieldBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/Melee/ShieldAndSword/CrpHammerShield/CrpHammerShield", weaponName: "Tenet Agendus", wikiSlug: "Tenet_Agendus", family: "ergo" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/GrnHeavyGrenadeLauncherBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/HeavyWeapons/GrnHeavyGrenadeLauncher", weaponName: "Kuva Ayanga", wikiSlug: "Kuva_Ayanga", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/GrnKuvaLichRifleWeaponBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/LongGuns/GrnKuvaLichRifle/GrnKuvaLichRifleWeapon", weaponName: "Kuva Chakkhurr", wikiSlug: "Kuva_Chakkhurr", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/GrnKuvaLichScytheBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/Melee/GrnKuvaLichScythe/GrnKuvaLichScytheWeapon", weaponName: "Kuva Shildeg", wikiSlug: "Kuva_Shildeg", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaBrakkBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Brakk/KuvaBrakk", weaponName: "Kuva Brakk", wikiSlug: "Kuva_Brakk", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaDrakgoonBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Drakgoon/KuvaDrakgoon", weaponName: "Kuva Drakgoon", wikiSlug: "Kuva_Drakgoon", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGhoulSawBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/Melee/Ghoulsaw/KuvaGhoulSaw", weaponName: "Kuva Ghoulsaw", wikiSlug: "Kuva_Ghoulsaw", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGrattlerBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/HeavyWeapons/Grattler/KuvaGrattler", weaponName: "Kuva Grattler", wikiSlug: "Kuva_Grattler", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGrnBowBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/Bows/GrnBow/GrnBowWeapon", weaponName: "Kuva Bramma", wikiSlug: "Kuva_Bramma", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaHekBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hek/KuvaHekWeapon", weaponName: "Kuva Hek", wikiSlug: "Kuva_Hek", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaHindBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hind/KuvaHind", weaponName: "Kuva Hind", wikiSlug: "Kuva_Hind", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaKarakBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Karak/KuvaKarak", weaponName: "Kuva Karak", wikiSlug: "Kuva_Karak", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaKohmBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Kohm/KuvaKohm", weaponName: "Kuva Kohm", wikiSlug: "Kuva_Kohm", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaKrakenBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Kraken/KuvaKraken", weaponName: "Kuva Kraken", wikiSlug: "Kuva_Kraken", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaNukorBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Nukor/KuvaNukor", weaponName: "Kuva Nukor", wikiSlug: "Kuva_Nukor", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaOgrisBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Ogris/KuvaOgris", weaponName: "Kuva Ogris", wikiSlug: "Kuva_Ogris", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaQuartakkBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Quartakk/KuvaQuartakk", weaponName: "Kuva Quartakk", wikiSlug: "Kuva_Quartakk", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaSeerBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Seer/KuvaSeer", weaponName: "Kuva Seer", wikiSlug: "Kuva_Seer", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaSobekBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Sobek/KuvaSobek", weaponName: "Kuva Sobek", wikiSlug: "Kuva_Sobek", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaStubbaBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Stubba/KuvaStubba", weaponName: "Kuva Twin Stubbas", wikiSlug: "Kuva_Twin_Stubbas", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaTonkorBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Tonkor/KuvaTonkor", weaponName: "Kuva Tonkor", wikiSlug: "Kuva_Tonkor", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaZarrBlueprint": { targetId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Zarr/KuvaZarr", weaponName: "Kuva Zarr", wikiSlug: "Kuva_Zarr", family: "kuva" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEArcaPlasmorBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEArcaPlasmor/CrpBEArcaPlasmor", weaponName: "Tenet Arca Plasmor", wikiSlug: "Tenet_Arca_Plasmor", family: "tenet" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBECycronBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/BoardExec/Secondary/CrpBECycron/CrpBECycron", weaponName: "Tenet Cycron", wikiSlug: "Tenet_Cycron", family: "tenet" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEDetronBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/BoardExec/Secondary/CrpBEDetron/CrpBEDetron", weaponName: "Tenet Detron", wikiSlug: "Tenet_Detron", family: "tenet" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEFerroxBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEFerrox/CrpBEFerrox", weaponName: "Tenet Ferrox", wikiSlug: "Tenet_Ferrox", family: "ergo" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEFluxRifleBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEFluxRifle/CrpBEFluxRifle", weaponName: "Tenet Flux Rifle", wikiSlug: "Tenet_Flux_Rifle", family: "tenet" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEGlaxionBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEGlaxion/CrpBEGlaxion", weaponName: "Tenet Glaxion", wikiSlug: "Tenet_Glaxion", family: "tenet" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEPlinxBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/BoardExec/Secondary/CrpBEPlinx/CrpBEPlinxWeapon", weaponName: "Tenet Plinx", wikiSlug: "Tenet_Plinx", family: "tenet" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEQuantaBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEQuanta/CrpBEQuanta", weaponName: "Tenet Quanta", wikiSlug: "Tenet_Quanta", family: "tenet" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBETetraBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBETetra/CrpBETetra", weaponName: "Tenet Tetra", wikiSlug: "Tenet_Tetra", family: "tenet" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBriefcaseAkimboPistolBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/Pistols/CrpBriefcaseAkimbo/CrpBriefcaseAkimboPistol", weaponName: "Tenet Diplos", wikiSlug: "Tenet_Diplos", family: "tenet" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBriefcaseLauncherBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/LongGuns/CrpBriefcaseLauncher/CrpBriefcaseLauncher", weaponName: "Tenet Envoy", wikiSlug: "Tenet_Envoy", family: "tenet" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBriefcaseScytheBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/Melee/CrpBriefcaseScythe/CrpBriefcaseScythe", weaponName: "Tenet Grigori", wikiSlug: "Tenet_Grigori", family: "ergo" },
    "/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpIgniterPistolBlueprint": { targetId: "items:/Lotus/Weapons/Corpus/Pistols/CrpIgniterPistol/CrpIgniterPistol", weaponName: "Tenet Spirex", wikiSlug: "Tenet_Spirex", family: "tenet" },
};

const STORE_WRAPPER_REAUDIT_DISPOSITIONS: Readonly<
    Record<string, { targetId: string; itemName: string; wikiSlug: string; explanation: string }>
> = {
    "/Lotus/StoreItems/Types/Items/FusionTreasures/OroFusexF": {
        targetId: "items:/Lotus/Types/Items/FusionTreasures/OroFusexF",
        itemName: "Ayatan Anasa Sculpture",
        wikiSlug: "Ayatan_Treasures",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants the canonical Ayatan Anasa Sculpture.",
    },
    "/Lotus/StoreItems/Types/Items/MiscItems/Kuva": {
        targetId: "items:/Lotus/Types/Items/MiscItems/Kuva",
        itemName: "Kuva",
        wikiSlug: "Kuva",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants canonical Kuva directly into inventory.",
    },
    "/Lotus/StoreItems/Types/Items/MiscItems/UtilityUnlocker": {
        targetId: "items:/Lotus/Types/Items/MiscItems/UtilityUnlocker",
        itemName: "Exilus Warframe Adapter",
        wikiSlug: "Exilus_Warframe_Adapter",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants the canonical Exilus Warframe Adapter.",
    },
    "/Lotus/StoreItems/Types/Recipes/Components/OrokinCatalystBlueprint": {
        targetId: "items:/Lotus/Types/Recipes/Components/OrokinCatalystBlueprint",
        itemName: "Orokin Catalyst Blueprint",
        wikiSlug: "Orokin_Catalyst",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants the canonical Orokin Catalyst Blueprint.",
    },
    "/Lotus/StoreItems/Types/Recipes/Components/OrokinReactorBlueprint": {
        targetId: "items:/Lotus/Types/Recipes/Components/OrokinReactorBlueprint",
        itemName: "Orokin Reactor Blueprint",
        wikiSlug: "Orokin_Reactor",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants the canonical Orokin Reactor Blueprint.",
    },
    "/Lotus/Types/StoreItems/Boosters/AffinityBoosterStoreItem": {
        targetId: "items:/Lotus/Types/Boosters/AffinityBooster",
        itemName: "Affinity Booster",
        wikiSlug: "Affinity_Booster",
        explanation: "Market/reward StoreItem wrapper that activates the canonical Affinity Booster timed effect.",
    },
    "/Lotus/Types/StoreItems/Boosters/ModDropChanceBoosterStoreItem": {
        targetId: "items:/Lotus/Types/Boosters/ModDropChanceBooster",
        itemName: "Mod Drop Chance Booster",
        wikiSlug: "Mod_Drop_Chance_Booster",
        explanation: "Baro Ki'Teer / reward StoreItem wrapper that activates the canonical Mod Drop Chance Booster timed effect.",
    },
    "/Lotus/Types/StoreItems/Boosters/ResourceDropChanceBoosterStoreItem": {
        targetId: "items:/Lotus/Types/Boosters/ResourceDropChanceBooster",
        itemName: "Resource Drop Chance Booster",
        wikiSlug: "Resource_Drop_Chance_Booster",
        explanation: "Market/reward StoreItem wrapper that activates the canonical Resource Drop Chance Booster timed effect.",
    },
};

const RETIRED_COMPANION_PRECEPTS: Readonly<
    Record<
        string,
        {
            name: string;
            wikiSlug: string;
            formerCompanion: string;
            replacement: string;
            update: string;
            patchSlug: string;
            label: string;
        }
    >
> = {
    "/Lotus/Types/Sentinels/SentinelPrecepts/SwiftDeth": {
        name: "Swift Deth",
        wikiSlug: "Swift_Deth",
        formerCompanion: "Dethcube",
        replacement: "Assault Mode",
        update: "Update 24.0",
        patchSlug: "24-0-0",
        label: "Retired Sentinel Precept",
    },
    "/Lotus/Types/Sentinels/SentinelPrecepts/BoomStick": {
        name: "Striker",
        wikiSlug: "Striker",
        formerCompanion: "Carrier",
        replacement: "Assault Mode",
        update: "Update 24.0",
        patchSlug: "24-0-0",
        label: "Retired Sentinel Precept",
    },
    "/Lotus/Types/Sentinels/SentinelPrecepts/TnCrossAttack": {
        name: "Retarget",
        wikiSlug: "Retarget",
        formerCompanion: "Taxon",
        replacement: "Assault Mode",
        update: "Update 24.0",
        patchSlug: "24-0-0",
        label: "Retired Sentinel Precept",
    },
    "/Lotus/Types/Sentinels/SentinelPrecepts/Warrior": {
        name: "Warrior",
        wikiSlug: "Warrior",
        formerCompanion: "Wyrm",
        replacement: "Assault Mode",
        update: "Update 24.0",
        patchSlug: "24-0-0",
        label: "Retired Sentinel Precept",
    },
    "/Lotus/Upgrades/Mods/Sentinel/Kubrow/ChargerFinisherMod": {
        name: "Helminth Ferocity",
        wikiSlug: "Helminth_Ferocity",
        formerCompanion: "Helminth Charger",
        replacement: "Proboscis",
        update: "Update 20.0",
        patchSlug: "20-0-0",
        label: "Retired Companion Precept",
    },
};

/**
 * Confirmed active Companion Precepts verified against ExportSentinels.json
 * `defaultUpgrades` and Warframe Wiki acquisition pages (exact parent companion /
 * modular MOA Model / Sister of Parvos Hound component).
 */
const CONFIRMED_COMPANION_PRECEPTS: Readonly<
    Record<string, { name: string; wikiSlug: string; parent: string }>
> = {
    // Sentinel precepts (ExportSentinels.json defaultUpgrades)
    "/Lotus/Types/Sentinels/SentinelPrecepts/SentinelAttack": { name: "Assault Mode", wikiSlug: "Assault_Mode", parent: "Carrier, Dethcube, Nautilus, Oxylus, Taxon, or Wyrm (and Prime variants)" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/UniversalVacuum": { name: "Vacuum", wikiSlug: "Vacuum", parent: "any Sentinel (granted automatically upon claiming any Sentinel)" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/CrowdDispersion": { name: "Crowd Dispersion", wikiSlug: "Crowd_Dispersion", parent: "Wyrm or Wyrm Prime" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/ShieldVampire": { name: "Molecular Conversion", wikiSlug: "Molecular_Conversion", parent: "Taxon" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/Revenge": { name: "Revenge", wikiSlug: "Revenge", parent: "Shade, Prisma Shade, or Shade Prime" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/Ghost": { name: "Ghost", wikiSlug: "Ghost", parent: "Shade, Prisma Shade, or Shade Prime" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/LocateCreatures": { name: "Scan Aquatic Lifeforms", wikiSlug: "Scan_Aquatic_Lifeforms", parent: "Oxylus" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/LocateResources": { name: "Scan Matter", wikiSlug: "Scan_Matter", parent: "Oxylus" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/ThrowGlaivePrecept": { name: "Targeting Receptor", wikiSlug: "Targeting_Receptor", parent: "Helios or Helios Prime" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/CodexScannerPrecept": { name: "Investigator", wikiSlug: "Investigator", parent: "Helios or Helios Prime" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/Vaporize": { name: "Vaporize", wikiSlug: "Vaporize", parent: "Dethcube or Dethcube Prime" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/ItemVacum": { name: "Ammo Case", wikiSlug: "Ammo_Case", parent: "Carrier or Carrier Prime" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/RepairShip": { name: "Auto Omni", wikiSlug: "Auto_Omni", parent: "Nautilus or Nautilus Prime" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/GatherEnemies": { name: "Cordon", wikiSlug: "Cordon", parent: "Nautilus or Nautilus Prime" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/Bait": { name: "Fatal Attraction", wikiSlug: "Fatal_Attraction", parent: "Djinn" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/Thumper": { name: "Thumper", wikiSlug: "Thumper", parent: "Djinn" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/ArcTrap": { name: "Arc Coil", wikiSlug: "Arc_Coil", parent: "Diriga" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/TaserStun": { name: "Electro Pulse", wikiSlug: "Electro_Pulse", parent: "Diriga" },
    "/Lotus/Types/Sentinels/SentinelPrecepts/HeadShot": { name: "Calculated Shot", wikiSlug: "Calculated_Shot", parent: "Diriga" },
    // Kubrow / Helminth Charger precepts
    "/Lotus/Types/Sentinels/SentinelPrecepts/BeastUniversalVacuum": { name: "Fetch", wikiSlug: "Fetch", parent: "any Beast Companion (Kubrow, Kavat, Vulpaphyla, Predasite, or Helminth Charger)" },
    "/Lotus/Types/Friendly/Pets/KubrowPetPrecepts/KubrowLootPrecept": { name: "Retrieve", wikiSlug: "Retrieve", parent: "Chesa Kubrow" },
    "/Lotus/Types/Friendly/Pets/KubrowPetPrecepts/KubrowDisarmPrecept": { name: "Neutralize", wikiSlug: "Neutralize", parent: "Chesa Kubrow" },
    "/Lotus/Types/Friendly/Pets/KubrowPetPrecepts/KubrowVipChasePrecept": { name: "Unleashed", wikiSlug: "Unleashed", parent: "Sunika Kubrow" },
    "/Lotus/Upgrades/Mods/Sentinel/Kubrow/KubrowClonedFinisherMod": { name: "Savagery", wikiSlug: "Savagery", parent: "Sunika Kubrow" },
    "/Lotus/Types/Friendly/Pets/KubrowPetPrecepts/KubrowShieldPrecept": { name: "Protect", wikiSlug: "Protect", parent: "Raksa Kubrow" },
    "/Lotus/Types/Friendly/Pets/KubrowPetPrecepts/KubrowFearPrecept": { name: "Howl", wikiSlug: "Howl", parent: "Raksa Kubrow" },
    "/Lotus/Types/Friendly/Pets/KubrowPetPrecepts/KubrowCloakPrecept": { name: "Stalk", wikiSlug: "Stalk", parent: "Huras Kubrow" },
    "/Lotus/Types/Friendly/Pets/KubrowPetPrecepts/KubrowChargePrecept": { name: "Hunt", wikiSlug: "Hunt", parent: "Huras Kubrow" },
    "/Lotus/Types/Friendly/Pets/KubrowPetPrecepts/ChargerChargePrecept": { name: "Trample", wikiSlug: "Trample", parent: "Helminth Charger" },
    "/Lotus/Types/Friendly/Pets/KubrowPetPrecepts/KubrowGrabPrecept": { name: "Proboscis", wikiSlug: "Proboscis", parent: "Helminth Charger" },
    "/Lotus/Types/Friendly/Pets/KubrowPetPrecepts/KubrowDigPrecept": { name: "Dig", wikiSlug: "Dig", parent: "Sahasa Kubrow" },
    "/Lotus/Upgrades/Mods/Sentinel/Kubrow/KubrowFinisherMod": { name: "Ferocity", wikiSlug: "Ferocity", parent: "Sahasa Kubrow" },
    // Kavat precepts
    "/Lotus/Types/Friendly/Pets/CatbrowPetPrecepts/CatbrowVampireBitePrecept": { name: "Draining Bite", wikiSlug: "Draining_Bite", parent: "Vasca Kavat" },
    "/Lotus/Types/Friendly/Pets/CatbrowPetPrecepts/CatbrowTransfusionPrecept": { name: "Transfusion", wikiSlug: "Transfusion", parent: "Vasca Kavat" },
    "/Lotus/Types/Friendly/Pets/CatbrowPetPrecepts/CatbrowCatsEyePrecept": { name: "Cat's Eye", wikiSlug: "Cat%27s_Eye", parent: "Adarza Kavat" },
    "/Lotus/Types/Friendly/Pets/CatbrowPetPrecepts/CatbrowReflectPrecept": { name: "Reflect", wikiSlug: "Reflect", parent: "Adarza Kavat" },
    "/Lotus/Types/Friendly/Pets/CatbrowPetPrecepts/CatbrowDistractPrecept": { name: "Mischief", wikiSlug: "Mischief", parent: "Smeeta Kavat" },
    "/Lotus/Types/Friendly/Pets/CatbrowPetPrecepts/CatbrowLuckPrecept": { name: "Charm", wikiSlug: "Charm", parent: "Smeeta Kavat" },
    // Vulpaphyla & Predasite precepts
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/InfestedCatbrowEvasionBuffPrecept": { name: "Survival Instinct", wikiSlug: "Survival_Instinct", parent: "Sly Vulpaphyla" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/VulpineInfestedCatbrowRespawn": { name: "Sly Devolution", wikiSlug: "Sly_Devolution", parent: "Sly Vulpaphyla" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/InfestedPredatorHealingSporesPrecept": { name: "Iatric Mycelium", wikiSlug: "Iatric_Mycelium", parent: "Vizier Predasite" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/InfestedPredatorSpitAcidPrecept": { name: "Acidic Spittle", wikiSlug: "Acidic_Spittle", parent: "Vizier Predasite" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/InfestedPredatorBuffSporesPrecept": { name: "Anabolic Pollination", wikiSlug: "Anabolic_Pollination", parent: "Pharaoh Predasite" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/InfestedPredatorSpitParasitePrecept": { name: "Endoparasitic Vector", wikiSlug: "Endoparasitic_Vector", parent: "Pharaoh Predasite" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/InfestedPredatorInfectiousBitePrecept": { name: "Infectious Bite", wikiSlug: "Infectious_Bite", parent: "Medjay Predasite" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/InfestedPredatorFinisherSporesPrecept": { name: "Paralytic Spores", wikiSlug: "Paralytic_Spores", parent: "Medjay Predasite" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/InfestedCatbrowGoreTossPrecept": { name: "Crescent Charge", wikiSlug: "Crescent_Charge", parent: "Crescent Vulpaphyla" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/HornedInfestedCatbrowRespawn": { name: "Crescent Devolution", wikiSlug: "Crescent_Devolution", parent: "Crescent Vulpaphyla" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/InfestedKavatViralQuillsPrecept": { name: "Viral Quills", wikiSlug: "Viral_Quills", parent: "Panzer Vulpaphyla" },
    "/Lotus/Types/Friendly/Pets/CreaturePets/CreaturePrecepts/ArmoredInfestedCatbrowRespawn": { name: "Panzer Devolution", wikiSlug: "Panzer_Devolution", parent: "Panzer Vulpaphyla" },
    // Modular MOA precepts (exact Legs / Fortuna Model)
    "/Lotus/Types/Friendly/Pets/MoaPets/MoaPetPrecept/MoaChargePrecept": { name: "Blast Shield", wikiSlug: "Blast_Shield", parent: "MOA built with the Nychus Model (Legs, Fortuna)" },
    "/Lotus/Upgrades/Mods/Sentinel/Moa/MoaMeleeMod": { name: "Hard Engage", wikiSlug: "Hard_Engage", parent: "MOA built with the Nychus Model (Legs, Fortuna)" },
    "/Lotus/Types/Friendly/Pets/MoaPets/MoaPetPrecept/MoaHackerPrecept": { name: "Security Override", wikiSlug: "Security_Override", parent: "MOA built with the Oloro Model (Legs, Fortuna)" },
    "/Lotus/Types/Friendly/Pets/MoaPets/MoaPetPrecept/MoaTractorBeamPrecept": { name: "Tractor Beam", wikiSlug: "Tractor_Beam", parent: "MOA built with the Oloro Model (Legs, Fortuna)" },
    "/Lotus/Types/Friendly/Pets/MoaPets/MoaPetPrecept/MoaLiftBombPrecept": { name: "Anti-Grav Grenade", wikiSlug: "Anti-Grav_Grenade", parent: "MOA built with the Para Model (Legs, Fortuna)" },
    "/Lotus/Types/Friendly/Pets/MoaPets/MoaPetPrecept/MoaTetherVaccumMinePrecept": { name: "Whiplash Mine", wikiSlug: "Whiplash_Mine", parent: "MOA built with the Para Model (Legs, Fortuna)" },
    "/Lotus/Types/Friendly/Pets/MoaPets/MoaPetPrecept/MoaShockwavePrecept": { name: "Shockwave Actuators", wikiSlug: "Shockwave_Actuators", parent: "MOA built with the Lambeo Model (Legs, Fortuna)" },
    "/Lotus/Types/Friendly/Pets/MoaPets/MoaPetPrecept/MoaStasisFieldPrecept": { name: "Stasis Field", wikiSlug: "Stasis_Field", parent: "MOA built with the Lambeo Model (Legs, Fortuna)" },
    // Sister of Parvos Hound precepts (exact Model / Bracket / Stabilizer)
    "/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetPrecepts/ZanukaPetAntiMeleePrecept": { name: "Equilibrium Audit", wikiSlug: "Equilibrium_Audit", parent: "Hound built with the Hec Model" },
    "/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetPrecepts/ZanukaPetDisarmPulsePrecept": { name: "Repo Audit", wikiSlug: "Repo_Audit", parent: "Hound built with the Dorma Model" },
    "/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetPrecepts/ZanukaPetStealEximusPrecept": { name: "Null Audit", wikiSlug: "Null_Audit", parent: "Hound built with the Bhaira Model" },
    "/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetPrecepts/ZanukaPetClonePrecept": { name: "Diversified Denial", wikiSlug: "Diversified_Denial", parent: "Hound built with the Urga Bracket" },
    "/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetPrecepts/ZanukaPetEvasionPrecept": { name: "Evasive Denial", wikiSlug: "Evasive_Denial", parent: "Hound built with the Zubb Bracket" },
    "/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetPrecepts/ZanukaPetMagneticRepulsePrecept": { name: "Reflex Denial", wikiSlug: "Reflex_Denial", parent: "Hound built with the Cela Bracket" },
    "/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetPrecepts/ZanukaPetMegaLaserPrecept": { name: "Focused Prospectus", wikiSlug: "Focused_Prospectus", parent: "Hound built with the Frak Stabilizer" },
    "/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetPrecepts/ZanukaPetPhotonStrikePrecept": { name: "Aerial Prospectus", wikiSlug: "Aerial_Prospectus", parent: "Hound built with the Wanz Stabilizer" },
    "/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetPrecepts/ZanukaPetTeslaShotPrecept": { name: "Synergized Prospectus", wikiSlug: "Synergized_Prospectus", parent: "Hound built with the Hinta Stabilizer" },
};

const CHROMA_BEACON_LABELS: Readonly<Record<string, string>> = {
    "/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconABlueprint": "Scorched Beacon Blueprint",
    "/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconAComponent": "Scorched Beacon",
    "/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconBBlueprint": "Chroma Signal Blueprint",
    "/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconBComponent": "Chroma Signal",
    "/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconCBlueprint": "Chroma Mark Blueprint",
    "/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconCComponent": "Chroma Mark",
};

const PROSECUTOR_BEACON_NAMES: Readonly<Record<string, { name: string; tradable: boolean }>> = {
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentA": { name: "Delta Beacon", tradable: true },
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentB": { name: "Gamma Beacon", tradable: true },
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentC": { name: "Kappa Beacon", tradable: true },
    "/Lotus/Types/Items/MiscItems/VayHekCoordinateFragmentD": { name: "Omega Beacon", tradable: true },
    "/Lotus/Types/Items/MiscItems/HekNavCode": { name: "Vay Hek Nav Coordinate", tradable: false },
};

const RETIRED_RANDOM_MOD_PACK_PATHS: Readonly<Record<string, true>> = {
    "/Lotus/Types/BoosterPacks/CommonArtifactPack": true,
    "/Lotus/Types/BoosterPacks/UncommonArtifactPack": true,
    "/Lotus/Types/BoosterPacks/RareArtifactPack": true,
    "/Lotus/Types/BoosterPacks/PremiumUncommonArtifactPack": true,
    "/Lotus/Types/BoosterPacks/PremiumRareArtifactPack": true,
    "/Lotus/Types/BoosterPacks/SingleCommonArtifact": true,
    "/Lotus/Types/BoosterPacks/SingleRareArtifact": true,
};

const RETIRED_FUSION_PACK_PATHS: Readonly<Record<string, true>> = {
    "/Lotus/Types/BoosterPacks/CommonFusionPack": true,
    "/Lotus/Types/BoosterPacks/UncommonFusionPack": true,
    "/Lotus/Types/BoosterPacks/RareFusionPack": true,
    "/Lotus/Types/BoosterPacks/PremiumUncommonFusionPack": true,
    "/Lotus/Types/BoosterPacks/PremiumRareFusionPack": true,
    "/Lotus/Types/BoosterPacks/UltraRareFusionPack": true,
};

const RETIRED_VOID_KEY_PACK_PATH = "/Lotus/Types/BoosterPacks/RandomKey";

export const REAUDIT_EXTRA_DISPOSITION_IDS: readonly string[] = [
    "items:/Lotus/Types/StoreItems/SlotItems/PvPLoadoutSlotItem",
    "items:/Lotus/Types/BoosterPacks/TransmutePack",
    ...Object.keys(RETIRED_RANDOM_MOD_PACK_PATHS).map((p) => `items:${p}`),
    ...Object.keys(RETIRED_FUSION_PACK_PATHS).map((p) => `items:${p}`),
    `items:${RETIRED_VOID_KEY_PACK_PATH}`,
];

const RETIRED_SLING_STONE_CORRUPTOR_PATHS: Readonly<Record<string, true>> = {
    "/Lotus/Types/Restoratives/Consumable/AlphaCorruptor": true,
    "/Lotus/Types/Restoratives/Consumable/BetaCorruptor": true,
    "/Lotus/Types/Restoratives/Consumable/StableCorruptor": true,
    "/Lotus/Types/Items/MiscItems/AlphaCorruptorResource": true,
    "/Lotus/Types/Items/MiscItems/BetaCorruptorResource": true,
    "/Lotus/Types/Items/MiscItems/StableCorruptorResource": true,
};

function makeReauditRoute(args: {
    catalog: Readonly<Record<string, ReauditCatalogRecordLite>>;
    sourceIndex: Readonly<Record<string, unknown>>;
    rewardItemId: string;
    sourceId: string;
    sourceKind: AcquisitionRoute["sourceKind"];
    alias: string;
    evidence: readonly SourceEvidence[];
    context?: AcquisitionRoute["context"];
    quantityMin?: number | null;
    quantityMax?: number | null;
    chance?: AcquisitionRoute["chance"];
    inputDisposition?: AcquisitionRoute["inputDisposition"];
    inputs?: AcquisitionRoute["inputs"];
    costsDisposition?: AcquisitionRoute["costsDisposition"];
    costs?: AcquisitionRoute["costs"];
    prerequisitesDisposition?: AcquisitionRoute["prerequisitesDisposition"];
    prerequisites?: CraftingPrerequisite[];
    availability?: AcquisitionRoute["availability"];
    tradeEligibility?: AcquisitionRoute["tradeEligibility"];
    repeatability?: AcquisitionRoute["repeatability"];
    disagreements?: AcquisitionRoute["disagreements"];
    suffix?: string;
}): AcquisitionRoute | null {
    if (isNonPlayableCatalogRecord(args.rewardItemId)) return null;
    if (!args.catalog[args.rewardItemId] || !args.sourceIndex[args.sourceId] || args.evidence.length === 0) {
        return null;
    }
    for (const input of args.inputs ?? []) {
        if (!args.catalog[input.itemId]) return null;
    }
    const primary = args.evidence[0]!;
    const hash = createHash("sha256")
        .update(`${args.rewardItemId}|${args.sourceId}|${args.suffix ?? ""}`)
        .digest("hex")
        .slice(0, 24);
    return AcquisitionRouteSchema.parse({
        id: `route:reaudit-v2/${hash}`,
        rewardItemId: args.rewardItemId,
        rewardAlias: {
            value: args.alias,
            scope: "exact-source",
            sourceDataset: primary.dataset,
            rationale: "Independently verified Pass A primary-source acquisition route.",
            evidence: primary,
        },
        sourceId: args.sourceId,
        sourceKind: args.sourceKind,
        context: args.context ?? {},
        quantityMin: args.quantityMin !== undefined ? args.quantityMin : 1,
        quantityMax: args.quantityMax !== undefined ? args.quantityMax : 1,
        chance: args.chance ?? { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: args.inputDisposition ?? (args.inputs && args.inputs.length > 0 ? "known" : "none"),
        inputs: args.inputs ?? [],
        costsDisposition: args.costsDisposition ?? (args.costs && args.costs.length > 0 ? "known" : "none"),
        costs: args.costs ?? [],
        prerequisitesDisposition: args.prerequisitesDisposition ?? (args.prerequisites && args.prerequisites.length > 0 ? "known" : "none"),
        prerequisites: args.prerequisites ?? [],
        availability: args.availability ?? "available",
        ...(args.tradeEligibility ? { tradeEligibility: args.tradeEligibility } : {}),
        ...(args.repeatability ? { repeatability: args.repeatability } : {}),
        ...(args.disagreements ? { disagreements: args.disagreements } : {}),
        evidence: [...args.evidence],
    });
}

/**
 * Pure, zero-circular-ledger builder emitting independently verified AcquisitionRoutes
 * for all Pass A active acquisition corrections.
 */
export function buildVerifiedReauditAcquisitionRoutes(args: {
    existingRoutes: readonly AcquisitionRoute[];
    catalog: Readonly<Record<string, ReauditCatalogRecordLite>>;
    sourceIndex: Readonly<Record<string, unknown>>;
    certifiedItems?: ReadonlySet<string>;
}): AcquisitionRoute[] {
    const emitted: AcquisitionRoute[] = [];
    const seenKeys = new Set(
        args.existingRoutes.map((route) => `${route.rewardItemId}|${route.sourceId}|${route.context.stageLabel ?? ""}`),
    );

    const emit = (route: AcquisitionRoute | null): void => {
        if (!route) return;
        if (args.certifiedItems?.has(route.rewardItemId)) return;
        const key = `${route.rewardItemId}|${route.sourceId}|${route.context.stageLabel ?? ""}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        emitted.push(route);
    };

    // a. Daily Tribute Primed Mods (Days 200 / 400 / 600 / 900; Primed Sure Footed enters at Day 400+)
    for (const mod of DAILY_TRIBUTE_PRIMED_MODS) {
        const rewardItemId = resolveCatalogId(args.catalog, mod.rawPath, "mods");
        if (!rewardItemId) continue;
        const milestoneNote = mod.firstMilestoneDay === 400
            ? "Guaranteed choice pool at cumulative Daily Tribute login milestones (enters pool at Day 400+; available at Days 400, 600, and 900). Once chosen it is permanently removed from future milestones (one-time per account, no Cephalon Simaris replacement, untradeable, unsellable from Inventory since Update 36.0)."
            : "Guaranteed choice pool at cumulative Daily Tribute login milestones (Days 200, 400, 600, and 900). Once chosen it is permanently removed from future milestones (one-time per account, no Cephalon Simaris replacement, untradeable, unsellable from Inventory since Update 36.0).";
        emit(
            makeReauditRoute({
                catalog: args.catalog,
                sourceIndex: args.sourceIndex,
                rewardItemId,
                sourceId: REAUDIT_SOURCE_IDS.DAILY_TRIBUTE,
                sourceKind: "other",
                alias: mod.name,
                context: {
                    locationLabel: "Daily Tribute Login Milestones (Days 200 / 400 / 600 / 900)",
                    stageLabel: mod.firstMilestoneDay === 400
                        ? "Day 400 / 600 / 900 Milestone Cache"
                        : "Day 200 / 400 / 600 / 900 Milestone Cache",
                    variant: milestoneNote,
                },
                tradeEligibility: "untradable",
                repeatability: "one-time",
                evidence: [
                    patchNotesEv("36-0-0", "Update 36.0", "Daily Tribute Primed Mods made unsellable from Inventory; one-time untradeable milestone choice"),
                    wikiEv("Daily_Tribute", `${mod.name} milestone choice pool (Day ${mod.firstMilestoneDay}+; Days 200/400/600/900)`, "Daily Tribute"),
                    fandomEv("Daily_Tribute", `${mod.name} cumulative login milestone pool`, "Daily Tribute"),
                    wikiEv(mod.wikiSlug, `${mod.name} Daily Tribute acquisition`),
                ],
                suffix: "daily-tribute",
            }),
        );
    }

    // b. Magnetic Might — The Hex quest completion Inbox reward
    {
        const rewardItemId = resolveCatalogId(
            args.catalog,
            "/Lotus/Upgrades/Mods/Pistol/DualStat/MagneticCritDamagePistolMod",
            "mods",
        );
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.QUEST_THE_HEX,
                    sourceKind: "quest",
                    alias: "Magnetic Might",
                    context: {
                        locationLabel: "The Hex Quest Completion (Inbox)",
                        stageLabel: "Quest Completion Inbox Reward",
                        variant: "Guaranteed one-time Inbox reward upon completing The Hex (no duplicate on replay, no Cephalon Simaris replacement, untradeable)",
                    },
                    prerequisitesDisposition: "known",
                    prerequisites: [
                        { kind: "quest", id: PR.DUVIRI_PARADOX },
                        { kind: "quest", id: PR.THE_LOTUS_EATERS },
                    ],
                    tradeEligibility: "untradable",
                    repeatability: "one-time",
                    evidence: [
                        patchNotesEv("38-0-0", "Update 38.0", "Magnetic Might introduced as The Hex quest completion Inbox reward"),
                        wikiEv("Magnetic_Might", "Guaranteed one-time Inbox reward upon completing The Hex"),
                        wikiEv("The_Hex_(Quest)", "The Hex quest completion rewards and prerequisites (The Duviri Paradox, The Lotus Eaters)", "The Hex (Quest)", "Rewards"),
                        fandomEv("Magnetic_Might", "The Hex quest Inbox reward; untradeable"),
                    ],
                    suffix: "the-hex",
                }),
            );
        }
    }

    // c. All 7 Lua Halls of Ascension Drift Mods
    for (const drift of LUA_DRIFT_MODS) {
        const rewardItemId = resolveCatalogId(args.catalog, drift.rawPath, "mods");
        if (!rewardItemId) continue;
        const stageParts = [
            `Guaranteed reward after solving the ${drift.roomName} and entering its treasure portal/chamber on Lua.`,
            ...(drift.note ? [drift.note] : []),
            "Spawns on non-Defense Lua nodes (e.g. Plato, Copernicus, Grimaldi, Yuvarium/Circulus; does not spawn on Stöfler Defense). Repeatable and tradeable.",
        ];
        emit(
            makeReauditRoute({
                catalog: args.catalog,
                sourceIndex: args.sourceIndex,
                rewardItemId,
                sourceId: REAUDIT_SOURCE_IDS.LUA_CHALLENGE_ROOM,
                sourceKind: "mission",
                alias: drift.name,
                context: {
                    locationLabel: `Lua — Halls of Ascension (${drift.roomName})`,
                    stageLabel: drift.roomName,
                    variant: stageParts.join(" "),
                },
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.SECOND_DREAM }],
                tradeEligibility: "tradable",
                repeatability: "repeatable",
                evidence: [
                    patchNotesEv("18-0-0", "Update 18.0", `Halls of Ascension (${drift.roomName}) introduced on Lua with guaranteed ${drift.name} reward`),
                    wikiEv(drift.roomSlug, `${drift.name} guaranteed treasure portal reward from ${drift.roomName}`, `Orokin Moon/${drift.roomName}`),
                    wikiEv(drift.modSlug, `${drift.name} obtained from Lua ${drift.roomName}; tradeable`),
                    wikiEv("Orokin_Moon", `Halls of Ascension ${drift.roomName} puzzle and non-Defense Lua node spawn rules`, "Orokin Moon", "Halls_of_Ascension"),
                    fandomEv(drift.modSlug, `${drift.name} Lua ${drift.roomName} reward and tradability`),
                ],
                suffix: drift.roomSlug,
            }),
        );
    }

    // e. Truth's Flame — Aspirant Zorba (Relays, post-Chains of Harrow) for 360 Atramentum
    {
        const rewardItemId = resolveCatalogId(
            args.catalog,
            "/Lotus/Upgrades/EmpoweredHeavyMelee/CursedSyndicateEmpoweredHeavyMeleeMod",
            "mods",
        );
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.VENDOR_ASPIRANT_ZORBA,
                    sourceKind: "vendor",
                    alias: "Truth's Flame",
                    context: {
                        vendorId: REAUDIT_SOURCE_IDS.VENDOR_ASPIRANT_ZORBA,
                        locationLabel: "Aspirant Zorba (Tenno Relays)",
                        stageLabel: "Purchase for 360 Atramentum (farmed from Follie's Hunt at Vesper Relay, Venus); tradeable",
                    },
                    inputDisposition: "known",
                    inputs: [{ itemId: ITEM_ATRAMENTUM, count: 360 }],
                    prerequisitesDisposition: "known",
                    prerequisites: [
                        { kind: "quest", id: PR.CHAINS_HARROW },
                        { kind: "other", id: PR.HUB_RELAY },
                    ],
                    tradeEligibility: "tradable",
                    repeatability: "repeatable",
                    evidence: [
                        patchNotesEv("42-0-0", "Update 42.0", "Truth's Flame sold by Aspirant Zorba in Relays for 360 Atramentum"),
                        wikiEv("Aspirant_Zorba", "Aspirant Zorba Relay offerings (360 Atramentum; post-Chains of Harrow)", "Aspirant Zorba", "Offerings"),
                        wikiEv("Truth%27s_Flame", "Truth's Flame vendor cost (360 Atramentum from Follie's Hunt, Vesper Relay, Venus)", "Truth's Flame"),
                    ],
                    suffix: "aspirant-zorba",
                }),
            );
        }
    }

    // f. Mentor's Legacy — Whispers in the Walls quest reward (Update 35.0; untradeable, unsellable)
    {
        const rewardItemId = resolveCatalogId(args.catalog, "/Lotus/Upgrades/EmpoweredHeavyMelee/TennokaiBaseMod", "mods");
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.QUEST_WHISPERS_WALL,
                    sourceKind: "quest",
                    alias: "Mentor's Legacy",
                    context: {
                        locationLabel: "Whispers in the Walls Quest Reward",
                        stageLabel: "Quest Completion Inbox Reward",
                        variant: "Guaranteed reward upon completing Whispers in the Walls (Update 35.0; untradeable, unsellable)",
                    },
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "quest", id: PR.WHISPERS_WALL }],
                    tradeEligibility: "untradable",
                    repeatability: "one-time",
                    evidence: [
                        patchNotesEv("35-0-0", "Update 35.0", "Mentor's Legacy Tennokai mod granted on completing Whispers in the Walls"),
                        wikiEv("Mentor%27s_Legacy", "Granted upon completing Whispers in the Walls; untradeable and unsellable", "Mentor's Legacy"),
                        wikiEv("Whispers_in_the_Walls", "Whispers in the Walls quest completion rewards", "Whispers in the Walls", "Rewards"),
                    ],
                    suffix: "whispers-in-the-walls",
                }),
            );
        }
    }

    // g. Kinbound Hornet Strike & Kinbound Gunslinger — Jade Shadows: Constellations quest Inbox reward
    for (const [rawPath, name, slug] of [
        ["/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModA", "Kinbound Hornet Strike", "Kinbound_Hornet_Strike"],
        ["/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModB", "Kinbound Gunslinger", "Kinbound_Gunslinger"],
    ] as const) {
        const rewardItemId = resolveCatalogId(args.catalog, rawPath, "mods");
        if (!rewardItemId) continue;
        emit(
            makeReauditRoute({
                catalog: args.catalog,
                sourceIndex: args.sourceIndex,
                rewardItemId,
                sourceId: REAUDIT_SOURCE_IDS.QUEST_JADE_CONSTELLATIONS,
                sourceKind: "quest",
                alias: name,
                context: {
                    locationLabel: "Jade Shadows: Constellations Quest Reward (Inbox)",
                    stageLabel: "Quest Completion Reward",
                    variant: "Guaranteed one-time Inbox reward upon completing Jade Shadows: Constellations (untradeable)",
                },
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.JADE_SHADOWS }],
                tradeEligibility: "untradable",
                repeatability: "one-time",
                evidence: [
                    wikiEv("Kinbound_Set", `${name} delivered via Inbox upon completing Jade Shadows: Constellations`),
                    wikiEv(slug, `${name} Jade Shadows: Constellations completion reward; untradeable`),
                ],
                suffix: "jade-shadows-constellations",
            }),
        );
    }

    // h. Galvanized Steel, Galvanized Reflex, Galvanized Elementalist — Arbitration Honors (20 Vitus Essence)
    for (const mod of GALVANIZED_MELEE_MODS) {
        const rewardItemId = resolveCatalogId(args.catalog, mod.rawPath, "mods");
        if (!rewardItemId) continue;
        emit(
            makeReauditRoute({
                catalog: args.catalog,
                sourceIndex: args.sourceIndex,
                rewardItemId,
                sourceId: REAUDIT_SOURCE_IDS.VENDOR_ARBITRATION_HONORS,
                sourceKind: "vendor",
                alias: mod.name,
                context: {
                    vendorId: REAUDIT_SOURCE_IDS.VENDOR_ARBITRATION_HONORS,
                    locationLabel: "Arbitration Honors (Arbiters of Hexis, any Relay)",
                    stageLabel: "Purchase for 20 Vitus Essence (repeatable, no Arbiters of Hexis Syndicate rank required, tradeable)",
                },
                inputDisposition: "known",
                inputs: [{ itemId: ITEM_VITUS_ESSENCE, count: 20 }],
                prerequisitesDisposition: "known",
                prerequisites: [
                    { kind: "other", id: PR.ACTIVITY_ARBITRATIONS },
                    { kind: "other", id: PR.HUB_RELAY },
                ],
                tradeEligibility: "tradable",
                repeatability: "repeatable",
                evidence: [
                    patchNotesEv("37-0-0", "Update 37.0", `${mod.name} added to Arbitration Honors for 20 Vitus Essence`),
                    wikiEv("Arbitrations", "Arbitration Honors Galvanized Mod offerings (20 Vitus Essence; no Syndicate rank required)", "Arbitrations", "Arbitration_Honors"),
                    wikiEv(mod.wikiSlug, `${mod.name} sold at Arbitration Honors for 20 Vitus Essence; tradeable`),
                ],
                suffix: "arbitration-honors",
            }),
        );
    }

    // i. Genuine Iron Wake Flawed Mods (103 exact mods at Steel Meridian Surplus)
    if (args.sourceIndex[REAUDIT_SOURCE_IDS.VENDOR_IRON_WAKE_SURPLUS]) {
        for (const [rawPath, flawedName, rarity, creditCost] of IRON_WAKE_FLAWED_MODS) {
            const rewardItemId = resolveCatalogId(args.catalog, rawPath, "mods");
            if (!rewardItemId) continue;
            const antitoxinNote = rawPath === FLAWED_ANTITOXIN_PATH
                ? " Hotfix 34.0.1 fixed Flawed Antitoxin to 10k Credits."
                : "";
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.VENDOR_IRON_WAKE_SURPLUS,
                    sourceKind: "vendor",
                    alias: flawedName,
                    context: {
                        vendorId: REAUDIT_SOURCE_IDS.VENDOR_IRON_WAKE_SURPLUS,
                        locationLabel: "Steel Meridian Surplus (Mod Storage Box beside Cressa Tal, Iron Wake, Earth)",
                        stageLabel: `${rarity.charAt(0)}${rarity.slice(1).toLowerCase()} Flawed Mod sold for ${creditCost.toLocaleString()} Credits at Iron Wake (untradeable; cannot be dissolved for Endo or Transmuted).${antitoxinNote}`,
                    },
                    costsDisposition: "known",
                    costs: [{ currencyId: "currency:credits", amount: creditCost }],
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "quest", id: PR.CHAINS_HARROW }],
                    tradeEligibility: "untradable",
                    repeatability: "repeatable",
                    evidence: [
                        patchNotesEv("34-0-0", "Update 34.0", "103 Flawed Mods moved to the Mod Storage Box in Iron Wake"),
                        patchNotesEv("42-0-0", "Update 42.0", "Canonical spelling: Cressa Tal (Iron Wake)"),
                        ...(rawPath === FLAWED_ANTITOXIN_PATH
                            ? [patchNotesEv("34-0-1", "Hotfix 34.0.1", "Flawed Antitoxin Credit cost fixed to 10k Credits")]
                            : []),
                        wikiEv("Flawed_Mods", `${flawedName} (${rarity}) sold for ${creditCost.toLocaleString()} Credits at Iron Wake; untradeable, non-transmutable`, "Flawed Mods", "Details"),
                        wikiEv("Iron_Wake", "Mod Storage Box beside Cressa Tal (permanent hub unlock requires Chains of Harrow)"),
                    ],
                    suffix: "iron-wake-surplus",
                }),
            );
        }
    }

    // j1. Repair Kit — Domestik Drone (Corpus Gas City / Corpus Ship)
    {
        const rewardItemId = resolveCatalogId(args.catalog, "/Lotus/Upgrades/Mods/Sentinel/SentinelRepairKitMod", "mods");
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.ENEMY_DOMESTIK_DRONE,
                    sourceKind: "enemy",
                    alias: "Repair Kit",
                    context: {
                        enemyId: REAUDIT_SOURCE_IDS.ENEMY_DOMESTIK_DRONE,
                        locationLabel: "Domestik Drone",
                        stageLabel: "Drops when destroying Domestik Drones in Corpus Gas City (Jupiter) and Corpus Ship tilesets; tradeable",
                    },
                    chance: { kind: "unknown", reason: "Domestik Drone mod drop probability is not listed as a single official table row." },
                    tradeEligibility: "tradable",
                    repeatability: "repeatable",
                    evidence: [
                        wikiEv("Repair_Kit", "Drops from Domestik Drones in Corpus Gas City / Corpus Ship missions; tradeable"),
                        wikiEv("Domestik_Drone", "Domestik Drone spawn locations and Repair Kit drop"),
                    ],
                    suffix: "domestik-drone",
                }),
            );
        }
    }

    // j2. Archwing Augments (Afterburner, Energy Field, Cold Snap) — Eximus units in Archwing missions
    if (args.sourceIndex[REAUDIT_SOURCE_IDS.ENEMY_ARCHWING_EXIMUS]) {
        for (const aug of ARCHWING_EXIMUS_AUGMENTS) {
            const rewardItemId = resolveCatalogId(args.catalog, aug.rawPath, "mods");
            if (!rewardItemId) continue;
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.ENEMY_ARCHWING_EXIMUS,
                    sourceKind: "enemy",
                    alias: aug.name,
                    context: {
                        enemyId: REAUDIT_SOURCE_IDS.ENEMY_ARCHWING_EXIMUS,
                        locationLabel: "Eximus Units (Archwing Missions)",
                        stageLabel: `${aug.archwing} augment dropped by Eximus units in Archwing missions (added in Update 19; tradeable)`,
                    },
                    chance: { kind: "unknown", reason: "Archwing Eximus augment drop rate varies by Eximus unit table." },
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "quest", id: PR.ARCHWING }],
                    tradeEligibility: "tradable",
                    repeatability: "repeatable",
                    evidence: [
                        wikiEv(aug.wikiSlug, `${aug.name} drops from Eximus units in Archwing missions (Update 19); tradeable`),
                        wikiEv("Eximus", "Archwing Eximus augment mod drops"),
                    ],
                    suffix: "archwing-eximus",
                }),
            );
        }
    }

    // j3. Currently Active Nightwave Augments (Nightwave: Amir's Shockwave)
    for (const nw of ACTIVE_NIGHTWAVE_AUGMENTS) {
        const rewardItemId = resolveCatalogId(args.catalog, nw.rawPath, "mods");
        if (!rewardItemId) continue;
        emit(
            makeReauditRoute({
                catalog: args.catalog,
                sourceIndex: args.sourceIndex,
                rewardItemId,
                sourceId: REAUDIT_SOURCE_IDS.NIGHTWAVE_RANK_REWARD,
                sourceKind: "nightwave",
                alias: nw.name,
                context: {
                    locationLabel: "Nightwave: Amir's Shockwave",
                    stageLabel: `Rank ${nw.rank} Reward (${nw.standing}) for ${nw.weapon}; tradeable`,
                    availabilityWindow: "Active Nightwave: Amir's Shockwave series",
                },
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }],
                tradeEligibility: "tradable",
                repeatability: "one-time",
                evidence: [
                    wikiEv(nw.wikiSlug, `${nw.name} earned at Rank ${nw.rank} during Nightwave: Amir's Shockwave; tradeable`),
                    wikiEv("Nightwave/Amir%27s_Shockwave", `Rank ${nw.rank} (${nw.standing}) reward: ${nw.name}`, "Nightwave/Amir's Shockwave", "Ranking_Rewards"),
                ],
                suffix: `amirs-shockwave-rank-${nw.rank}`,
            }),
        );
    }

    // k. Baro Ki'Teer Mods (71 mods from Module:Baro/data) + Corrupted Heavy Gunner Specter (5x)
    for (const [rawPath, name, wikiSlug, ducats, credits] of BARO_KI_TEER_REAUDIT_MODS) {
        const rewardItemId = resolveCatalogId(args.catalog, rawPath, "mods");
        if (!rewardItemId) continue;
        emit(
            makeReauditRoute({
                catalog: args.catalog,
                sourceIndex: args.sourceIndex,
                rewardItemId,
                sourceId: REAUDIT_SOURCE_IDS.VENDOR_BARO_KI_TEER,
                sourceKind: "vendor",
                alias: name,
                context: {
                    vendorId: REAUDIT_SOURCE_IDS.VENDOR_BARO_KI_TEER,
                    locationLabel: "Baro Ki'Teer (Tenno Relay)",
                    stageLabel: `Rotating biweekly Void Trader offering (${ducats.toLocaleString()} Ducats + ${credits.toLocaleString()} Credits; tradeable)`,
                    availabilityWindow: "Rotating biweekly Baro Ki'Teer visit",
                },
                costsDisposition: "known",
                costs: [
                    { currencyId: ITEM_OROKIN_DUCATS, amount: ducats },
                    { currencyId: "currency:credits", amount: credits },
                ],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: PR.HUB_RELAY }],
                tradeEligibility: "tradable",
                repeatability: "repeatable",
                evidence: [
                    wikiEv(wikiSlug, `${name} sold by Baro Ki'Teer for ${ducats.toLocaleString()} Ducats and ${credits.toLocaleString()} Credits`, name),
                    wikiEv("Baro_Ki%27Teer", `Module:Baro/data offering: ${name} (${ducats} Ducats + ${credits} Credits)`, "Baro Ki'Teer", "Offerings"),
                ],
                suffix: "baro-ki-teer",
            }),
        );
    }
    {
        const rewardItemId = resolveCatalogId(args.catalog, "/Lotus/Types/Restoratives/Consumable/CorruptedHeavyGunnerBall", "items");
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.VENDOR_BARO_KI_TEER,
                    sourceKind: "vendor",
                    alias: "5 x Corrupted Heavy Gunner Specter",
                    quantityMin: 5,
                    quantityMax: 5,
                    context: {
                        vendorId: REAUDIT_SOURCE_IDS.VENDOR_BARO_KI_TEER,
                        locationLabel: "Baro Ki'Teer (Tenno Relay)",
                        stageLabel: "Rotating biweekly Void Trader offering: 5x pack for 100 Ducats + 40,000 Credits (untradeable)",
                        availabilityWindow: "Rotating biweekly Baro Ki'Teer visit",
                    },
                    costsDisposition: "known",
                    costs: [
                        { currencyId: ITEM_OROKIN_DUCATS, amount: 100 },
                        { currencyId: "currency:credits", amount: 40000 },
                    ],
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "other", id: PR.HUB_RELAY }],
                    tradeEligibility: "untradable",
                    repeatability: "repeatable",
                    evidence: [
                        wikiEv("Baro_Ki%27Teer", "Module:Baro/data offering: 5 x Corrupted Heavy Gunner Specter (100 Ducats + 40,000 Credits)", "Baro Ki'Teer", "Offerings"),
                        wikiEv("Specter", "Corrupted Heavy Gunner Specter obtainable from Baro Ki'Teer", "Specter", "Baro_Ki'Teer"),
                    ],
                    suffix: "baro-ki-teer",
                }),
            );
        }
    }

    // l. Arbitration Honors (17 additional mods: 20 or 30 Vitus Essence)
    for (const [rawPath, name, wikiSlug, vitusCost] of ARBITRATION_HONORS_REAUDIT_MODS) {
        const rewardItemId = resolveCatalogId(args.catalog, rawPath, "mods");
        if (!rewardItemId) continue;
        emit(
            makeReauditRoute({
                catalog: args.catalog,
                sourceIndex: args.sourceIndex,
                rewardItemId,
                sourceId: REAUDIT_SOURCE_IDS.VENDOR_ARBITRATION_HONORS,
                sourceKind: "vendor",
                alias: name,
                context: {
                    vendorId: REAUDIT_SOURCE_IDS.VENDOR_ARBITRATION_HONORS,
                    locationLabel: "Arbitration Honors (Arbiters of Hexis, any Relay)",
                    stageLabel: `Purchase for ${vitusCost} Vitus Essence (repeatable, no Arbiters of Hexis Syndicate rank required, tradeable)`,
                },
                inputDisposition: "known",
                inputs: [{ itemId: ITEM_VITUS_ESSENCE, count: vitusCost }],
                prerequisitesDisposition: "known",
                prerequisites: [
                    { kind: "other", id: PR.ACTIVITY_ARBITRATIONS },
                    { kind: "other", id: PR.HUB_RELAY },
                ],
                tradeEligibility: "tradable",
                repeatability: "repeatable",
                evidence: [
                    wikiEv(wikiSlug, `${name} sold at Arbitration Honors for ${vitusCost} Vitus Essence; tradeable`, name),
                    wikiEv("Arbitrations", `Arbitration Honors offering: ${name} (${vitusCost} Vitus Essence)`, "Arbitrations", "Arbitration_Honors"),
                ],
                suffix: "arbitration-honors",
            }),
        );
    }

    // m. Update 37 Conservation Vendor Beast Companion Mods (21 mods: Master Teasonai, The Business, Son)
    for (const mod of CONSERVATION_BEAST_MODS) {
        const rewardItemId = resolveCatalogId(args.catalog, mod.rawPath, "mods");
        if (!rewardItemId) continue;
        const vmeta = CONSERVATION_VENDOR_META[mod.vendor];
        const priceDescription = `${mod.name} purchased from ${vmeta.vendorLabel} for ${mod.tagSummary}`;
        const vendorPriceEvidence: SourceEvidence | null = mod.competingTagQuote ? {
            source: "warframe-wiki",
            dataset: "Warframe Wiki: Module:Vendors/data",
            sourceUrl: `${WIKI}Module:Vendors/data?oldid=2834596`,
            sourceRevision: "revid:2834596",
            locator: `Module:Vendors/data#Vendors[${vmeta.vendorLabel}]`,
            field: priceDescription,
            authorityLabel: "Warframe Wiki",
            confidence: "verified",
        } : null;
        emit(
            makeReauditRoute({
                catalog: args.catalog,
                sourceIndex: args.sourceIndex,
                rewardItemId,
                sourceId: vmeta.sourceId,
                sourceKind: "vendor",
                alias: mod.name,
                context: {
                    vendorId: vmeta.sourceId,
                    locationLabel: vmeta.locationLabel,
                    stageLabel: `Trade Conservation Tags (${mod.tagSummary}; Update 37.0, tradeable)`,
                },
                inputDisposition: "known",
                inputs: [...mod.inputs],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: vmeta.prereqId }],
                tradeEligibility: "tradable",
                repeatability: "repeatable",
                ...(mod.competingTagQuote && vendorPriceEvidence ? { disagreements: [{
                    field: "Conservation Tag price",
                    acceptedValue: mod.tagSummary,
                    acceptedAuthority: vendorPriceEvidence.dataset,
                    competingValue: mod.competingTagQuote,
                    competingSources: [`${WIKI}${mod.wikiSlug}#Acquisition`],
                    rationale: "The pinned named-vendor table, which supplies the mod's vendor infobox, supersedes the older acquisition prose for this fixed purchase.",
                    reviewedDate: "2026-12-24",
                }] } : {}),
                evidence: [
                    vendorPriceEvidence ?? wikiEv(mod.wikiSlug, priceDescription, mod.name),
                    wikiEv(vmeta.vendorWikiSlug, `${vmeta.vendorLabel} Conservation Tag Beast Companion mod offerings`, vmeta.vendorLabel, "Offerings"),
                ],
                suffix: `conservation-${mod.vendor}`,
            }),
        );
    }
    // Balanced Posture is also awarded from completing Howl of the Kubrow
    {
        const rewardItemId = resolveCatalogId(args.catalog, "/Lotus/Types/Friendly/Pets/BeastWeapons/Stances/BeastNeutralStance", "mods");
        if (rewardItemId && args.sourceIndex[REAUDIT_SOURCE_IDS.QUEST_HOWL_OF_THE_KUBROW]) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.QUEST_HOWL_OF_THE_KUBROW,
                    sourceKind: "quest",
                    alias: "Balanced Posture",
                    context: {
                        locationLabel: "Howl of the Kubrow Quest Reward",
                        stageLabel: "Guaranteed reward upon completing the Howl of the Kubrow quest (additional copies sold by Master Teasonai)",
                    },
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "quest", id: PR.HOWL_KUBROW }],
                    tradeEligibility: "tradable",
                    repeatability: "one-time",
                    evidence: [
                        wikiEv("Balanced_Posture", "Awarded from completing the Howl of the Kubrow quest", "Balanced Posture"),
                        wikiEv("Howl_of_the_Kubrow", "Howl of the Kubrow quest completion rewards", "Howl of the Kubrow", "Rewards"),
                    ],
                    suffix: "howl-of-the-kubrow",
                }),
            );
        }
    }

    // n. Nightwave Cred Offerings (26 mods @ 20 Creds + Wolf Hood BP @ 35 Creds) + Earth->Venus Junction for Dreamer's Bond
    for (const [rawPath, name, wikiSlug, credCost, preferPrefix, tradable] of NIGHTWAVE_CRED_OFFERING_REAUDIT_ITEMS) {
        const rewardItemId = resolveCatalogId(args.catalog, rawPath, preferPrefix);
        if (!rewardItemId) continue;
        emit(
            makeReauditRoute({
                catalog: args.catalog,
                sourceIndex: args.sourceIndex,
                rewardItemId,
                sourceId: REAUDIT_SOURCE_IDS.NIGHTWAVE_CRED_OFFERINGS,
                sourceKind: "nightwave",
                alias: name,
                context: {
                    vendorId: REAUDIT_SOURCE_IDS.NIGHTWAVE_CRED_OFFERINGS,
                    locationLabel: "Nightwave Cred Offerings",
                    stageLabel: credCost != null
                        ? `Rotating weekly Cred Offering for ${credCost} Nightwave Creds (${tradable ? "tradeable" : "untradeable"})`
                        : `Rotating weekly Nightwave Cred Offering (${tradable ? "tradeable" : "untradeable"})`,
                    availabilityWindow: "Weekly rotating Nightwave Cred Offerings",
                },
                costsDisposition: credCost != null ? "known" : "unknown",
                costs: credCost != null ? [{ currencyId: "currency:nightwave-cred", amount: credCost }] : [],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }],
                tradeEligibility: tradable ? "tradable" : "untradable",
                repeatability: "repeatable",
                evidence: [
                    wikiEv(wikiSlug, credCost != null ? `${name} available for ${credCost} Nightwave Creds in the Nightwave Cred Offerings store` : `${name} available in the Nightwave Cred Offerings store`, name),
                    wikiEv("Nightwave", credCost != null ? `Nightwave Cred Offerings rotation (${credCost} Creds): ${name}` : `Nightwave Cred Offerings rotation: ${name}`, "Nightwave", "Cred_Offerings"),
                ],
                suffix: "nightwave-cred-offerings",
            }),
        );
    }
    {
        const rewardItemId = resolveCatalogId(args.catalog, "/Lotus/Upgrades/Mods/Aura/PlayerEnergyHealthRegenAuraMod", "mods");
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.JUNCTION_EARTH_VENUS,
                    sourceKind: "other",
                    alias: "Dreamer's Bond",
                    context: {
                        locationLabel: "Venus Junction (Earth → Venus)",
                        stageLabel: "Guaranteed completion reward from the Earth to Venus Junction (added in Update 35.1; tradeable)",
                    },
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "other", id: PR.JUNCTION_VENUS_EARTH }],
                    tradeEligibility: "tradable",
                    repeatability: "one-time",
                    evidence: [
                        wikiEv("Dreamer%27s_Bond", "Awarded from completing the Earth to Venus Junction (and sold in Nightwave Cred Offerings for 20 Creds)", "Dreamer's Bond"),
                    ],
                    suffix: "venus-junction",
                }),
            );
        }
    }

    // o. Higasa Serration — Koumei's Shrine (Cetus, 150 Fate Pearls, requires Steel Path access)
    {
        const rewardItemId = resolveCatalogId(args.catalog, "/Lotus/Weapons/Tenno/LongGuns/Gunbrella/ShrineMaidenGunbrellaAugment", "mods");
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.VENDOR_KOUMEI_SHRINE,
                    sourceKind: "vendor",
                    alias: "Higasa Serration",
                    context: {
                        vendorId: REAUDIT_SOURCE_IDS.VENDOR_KOUMEI_SHRINE,
                        locationLabel: "Koumei's Shrine (Cetus, Earth)",
                        stageLabel: "Purchase for 150 Fate Pearls (appears in shop once The Steel Path is unlocked; tradeable)",
                    },
                    inputDisposition: "known",
                    inputs: [{ itemId: ITEM_FATE_PEARL, count: 150 }],
                    prerequisitesDisposition: "known",
                    prerequisites: [
                        { kind: "other", id: PR.HUB_CETUS },
                        { kind: "other", id: PR.ACTIVITY_STEEL_PATH },
                    ],
                    tradeEligibility: "tradable",
                    repeatability: "repeatable",
                    evidence: [
                        wikiEv("Higasa_Serration", "Purchased from Koumei's Shrine on Cetus, Earth for 150 Fate Pearls (requires Steel Path access)", "Higasa Serration"),
                        wikiEv("Koumei%27s_Shrine", "Koumei's Shrine offerings: Higasa Serration (150 Fate Pearls)", "Koumei's Shrine", "Offerings"),
                    ],
                    suffix: "koumei-shrine",
                }),
            );
        }
    }

    // Bishamo Helmet Blueprint (Hawk Bishamo Helmet) — Teshin's Steel Path Honors (20 Steel Essence, grounds TeshinArmourHead recipe)
    {
        const rewardItemId = resolveCatalogId(args.catalog, "/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinHeadBlueprint", "items");
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.VENDOR_STEEL_PATH_TESHIN,
                    sourceKind: "vendor",
                    alias: "Bishamo Helmet Blueprint",
                    context: {
                        vendorId: REAUDIT_SOURCE_IDS.VENDOR_STEEL_PATH_TESHIN,
                        locationLabel: "Teshin's Steel Path Honors (any Relay)",
                        stageLabel: "Purchase for 20 Steel Essence (repeatable)",
                    },
                    inputDisposition: "known",
                    inputs: [{ itemId: ITEM_STEEL_ESSENCE, count: 20 }],
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "other", id: PR.ACTIVITY_STEEL_PATH_HONORS }],
                    tradeEligibility: "untradable",
                    repeatability: "repeatable",
                    evidence: [
                        wikiEv("The_Steel_Path", "Steel Path Honors offerings: Bishamo Helmet Blueprint (20 Steel Essence)", "The Steel Path", "Steel_Path_Honors"),
                        {
                            source: "public-export",
                            dataset: "Warframe Public Export: ExportRecipes.json",
                            recordPath: "/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinHeadBlueprint",
                            field: "Bishamo Helmet crafting blueprint",
                            locator: "ExportRecipes.json#/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinHeadBlueprint",
                            authorityLabel: "DE Public Export",
                            confidence: "verified",
                        },
                    ],
                    suffix: "steel-path-honors-bishamo-head-bp",
                }),
            );
        }
    }

    // p. Counterbalance — Teshin's Steel Path Honors (35 Steel Essence)
    {
        const rewardItemId = resolveCatalogId(args.catalog, "/Lotus/Upgrades/Mods/Shotgun/WeaponRecoilReductionMod", "mods");
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.VENDOR_STEEL_PATH_TESHIN,
                    sourceKind: "vendor",
                    alias: "Counterbalance",
                    context: {
                        vendorId: REAUDIT_SOURCE_IDS.VENDOR_STEEL_PATH_TESHIN,
                        locationLabel: "Teshin's Steel Path Honors (any Relay)",
                        stageLabel: "Purchase for 35 Steel Essence (repeatable; tradeable)",
                    },
                    inputDisposition: "known",
                    inputs: [{ itemId: ITEM_STEEL_ESSENCE, count: 35 }],
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "other", id: PR.ACTIVITY_STEEL_PATH_HONORS }],
                    tradeEligibility: "tradable",
                    repeatability: "repeatable",
                    evidence: [
                        wikiEv("Counterbalance", "Purchased from Teshin's Steel Path Honors for 35 Steel Essence", "Counterbalance"),
                        wikiEv("The_Steel_Path", "Steel Path Honors offerings: Counterbalance (35 Steel Essence)", "The Steel Path", "Steel_Path_Honors"),
                    ],
                    suffix: "steel-path-honors",
                }),
            );
        }
    }

    // q. Redline Barrage (Gauss) & Undying Rampage (Inaros) — Arbiters of Hexis (Maxim) & The Perrin Sequence (Partner), 25,000 Standing
    for (const [rawPath, name, wikiSlug, warframe] of [
        ["/Lotus/Powersuits/Runner/RunnerRedlineAugmentCard", "Redline Barrage", "Redline_Barrage", "Gauss"],
        ["/Lotus/Powersuits/Sandman/SandmanPassiveAugmentCard", "Undying Rampage", "Undying_Rampage", "Inaros"],
    ] as const) {
        const rewardItemId = resolveCatalogId(args.catalog, rawPath, "mods");
        if (!rewardItemId) continue;
        for (const [sourceId, currencyId, synName, rankLabel, rankId, synSlug, suffix] of [
            [REAUDIT_SOURCE_IDS.VENDOR_ARBITERS_OF_HEXIS, "currency:standing/arbiters-of-hexis", "Arbiters of Hexis", "Rank 5 (Maxim)", "syndicate_arbiters_of_hexis_rank5", "Arbiters_of_Hexis", "arbiters-of-hexis"],
            [REAUDIT_SOURCE_IDS.VENDOR_PERRIN_SEQUENCE, "currency:standing/the-perrin-sequence", "The Perrin Sequence", "Rank 5 (Partner)", "syndicate_perrin_sequence_rank5", "The_Perrin_Sequence", "the-perrin-sequence"],
        ] as const) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId,
                    sourceKind: "vendor",
                    alias: name,
                    context: {
                        vendorId: sourceId,
                        locationLabel: `${synName} (${rankLabel})`,
                        stageLabel: `${warframe} Warframe Augment sold for 25,000 Standing at ${rankLabel} (tradeable)`,
                    },
                    costsDisposition: "known",
                    costs: [{ currencyId, amount: 25000 }],
                    prerequisitesDisposition: "known",
                    prerequisites: [
                        { kind: "other", id: PR.HUB_RELAY },
                        { kind: "syndicate-rank", id: rankId },
                    ],
                    tradeEligibility: "tradable",
                    repeatability: "repeatable",
                    evidence: [
                        wikiEv(wikiSlug, `${name} acquired from ${synName} (${rankLabel}) for 25,000 Standing`, name),
                        wikiEv(synSlug, `${synName} Warframe Augment offerings (25,000 Standing): ${name}`, synName, "Offerings"),
                    ],
                    suffix,
                }),
            );
        }
    }

    // r. Clan Dojo & Market Blueprints / Gear: Loc-Pin BP (Tenno Lab), K-Drive Scrawl BPs (Ventkids' Bash Lab), Starburst (Market Credits)
    {
        const rewardItemId = resolveCatalogId(args.catalog, "/Lotus/Types/StoreItems/Consumables/Restoratives/MapMarkerBlueprint", "items");
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.CLAN_TENNO_LAB,
                    sourceKind: "clan",
                    alias: "Loc-Pin Blueprint",
                    context: {
                        vendorId: REAUDIT_SOURCE_IDS.CLAN_TENNO_LAB,
                        locationLabel: "Clan Dojo — Tenno Research Lab",
                        stageLabel: "Reusable Loc-Pin Blueprint replicated from Tenno Lab after Clan research for 5,000 Credits",
                    },
                    costsDisposition: "known",
                    costs: [{ currencyId: "currency:credits", amount: 5000 }],
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "other", id: PR.CLAN_DOJO }],
                    tradeEligibility: "untradable",
                    repeatability: "repeatable",
                    evidence: [
                        wikiEv("Loc-Pin", "Researched in Clan Dojo Tenno Research Lab; reusable blueprint purchased for 5,000 Credits", "Loc-Pin"),
                    ],
                    suffix: "tenno-lab",
                }),
            );
        }
    }
    for (const [rawPath, scrawlName] of [
        ["/Lotus/Types/Recipes/WeaponSkins/HoverboardStickerPromoBBlueprint", "Greedy Milk"],
        ["/Lotus/Types/Recipes/WeaponSkins/HoverboardStickerPromoCBlueprint", "Hang Tenno"],
        ["/Lotus/Types/Recipes/WeaponSkins/HoverboardStickerPromoDBlueprint", "Puppeteer"],
    ] as const) {
        const rewardItemId = resolveCatalogId(args.catalog, rawPath, "items");
        if (!rewardItemId) continue;
        emit(
            makeReauditRoute({
                catalog: args.catalog,
                sourceIndex: args.sourceIndex,
                rewardItemId,
                sourceId: REAUDIT_SOURCE_IDS.DOJO_BASH_LAB,
                sourceKind: "clan",
                alias: `${scrawlName} Scrawl Blueprint`,
                context: {
                    vendorId: REAUDIT_SOURCE_IDS.DOJO_BASH_LAB,
                    locationLabel: "Clan Dojo — Ventkids' Bash Lab",
                    stageLabel: `K-Drive Scrawl blueprint researched and replicated in Ventkids' Bash Lab (10,000 Credits; originally 6th Anniversary Twitch Drop)`,
                },
                costsDisposition: "known",
                costs: [{ currencyId: "currency:credits", amount: 10000 }],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: PR.CLAN_DOJO }],
                tradeEligibility: "untradable",
                repeatability: "repeatable",
                evidence: [
                    wikiEv("K-Drive", `${scrawlName} K-Drive Scrawl blueprint available in Clan Dojo Ventkids' Bash Lab`, "K-Drive", "Scrawl"),
                    wikiEv("Research", `Module:Research/data Ventkids' Bash Lab research entry: ${scrawlName} (10,000 Credits)`, "Research", "Ventkids'_Bash_Lab"),
                ],
                suffix: "ventkids-bash-lab",
            }),
        );
    }
    {
        const rewardItemId = resolveCatalogId(args.catalog, "/Lotus/Types/Restoratives/Consumable/FireWorksSingle", "items");
        if (rewardItemId) {
            emit(
                makeReauditRoute({
                    catalog: args.catalog,
                    sourceIndex: args.sourceIndex,
                    rewardItemId,
                    sourceId: REAUDIT_SOURCE_IDS.MARKET_CREDITS,
                    sourceKind: "market",
                    alias: "Starburst",
                    context: {
                        vendorId: REAUDIT_SOURCE_IDS.MARKET_CREDITS,
                        locationLabel: "In-Game Market",
                        stageLabel: "Single-use cosmetic firework gear item sold in the Market for 5,000 Credits (ExportGear.json)",
                    },
                    costsDisposition: "known",
                    costs: [{ currencyId: "currency:credits", amount: 5000 }],
                    tradeEligibility: "untradable",
                    repeatability: "repeatable",
                    evidence: [
                        wikiEv("Starburst", "Starburst cosmetic firework sold through the Market for 5,000 Credits", "Starburst", "Overview"),
                    ],
                    suffix: "market-credits",
                }),
            );
        }

    }
    return emitted;
}

/**
 * Audit Iron Wake Flawed Mod routes against the 103-item Credit-cost oracle,
 * verified Cressa Tal spelling, and strict authoritative citation host allowlist.
 */
export function auditIronWakeFlawedRoutes(routes: readonly AcquisitionRoute[]): void {
    const ironWakeRoutes = routes.filter((route) => route.sourceId === REAUDIT_SOURCE_IDS.VENDOR_IRON_WAKE_SURPLUS);
    for (const route of ironWakeRoutes) {
        const rawPath = route.rewardItemId.replace(/^[a-z_]+:/i, "");
        const expected = IRON_WAKE_FLAWED_BY_PATH.get(rawPath);
        if (!expected) {
            throw new Error(
                `Iron Wake Flawed Mod route ${route.id} (${route.rewardItemId}) is not in the 103-item credit cost oracle`,
            );
        }
        const [, flawedName, , expectedCost] = expected;
        const creditCost = route.costs.length === 1 && route.costs[0]?.currencyId === "currency:credits"
            ? route.costs[0].amount
            : null;
        if (route.costsDisposition !== "known" || creditCost !== expectedCost) {
            throw new Error(
                `Iron Wake Flawed Mod route ${route.id} (${flawedName}, ${route.rewardItemId}) has invalid credit cost: expected currency:credits=${expectedCost} with costsDisposition="known"`,
            );
        }
        const textSurface = [
            route.context.locationLabel ?? "",
            route.context.stageLabel ?? "",
            ...route.evidence.map((ev) => `${ev.dataset} ${ev.field ?? ""} ${ev.locator ?? ""}`),
        ].join(" ");
        if (/cressa\s+tel\b/i.test(textSurface) || !(route.context.locationLabel ?? "").includes("Cressa Tal")) {
            throw new Error(
                `Iron Wake Flawed Mod route ${route.id} (${flawedName}, ${route.rewardItemId}) must preserve verified Cressa Tal spelling`,
            );
        }
        for (const ev of route.evidence) {
            if (!ev.sourceUrl) continue;
            let host = "";
            try {
                host = new URL(ev.sourceUrl).hostname.toLowerCase();
            } catch {
                throw new Error(
                    `Iron Wake Flawed Mod route ${route.id} (${flawedName}, ${route.rewardItemId}) has malformed citation URL: ${ev.sourceUrl}`,
                );
            }
            if (!AUTHORITATIVE_EVIDENCE_HOSTS[host]) {
                throw new Error(
                    `Iron Wake Flawed Mod route ${route.id} (${flawedName}, ${route.rewardItemId}) cites non-authoritative scraper URL: ${ev.sourceUrl}`,
                );
            }
        }
    }
}

const RETIRED_RAILJACK_RESOURCES: Readonly<Record<string, readonly [name: string, revision: number] | undefined>> = {
    Bracoid: ["Bracoid", 2679031], Copernics: ["Copernics", 2679035], Fresnels: ["Fresnels", 2679036],
    Kesslers: ["Kesslers", 2679034], Pustrels: ["Pustrels", 2679033], Trachons: ["Trachons", 2679030],
};

const RETIRED_QUEST_UNLOCK_RECIPE_NAMES: Readonly<Record<string, string | undefined>> = {
    "/Lotus/Types/Keys/LimboQuestKeyBlueprint": "The Limbo Theorem",
    "/Lotus/Types/Keys/MirageQuestKeyBlueprint": "Hidden Messages",
    "/Lotus/Types/Keys/PatientZeroKeyBlueprint": "Patient Zero",
    "/Lotus/Types/Keys/GolemQuestKeyBlueprint": "The Jordas Precept",
};

function retiredLegacyDisposition(rawPath: string): VerifiedReauditDispositionSpec | null {
    if (/^\/Lotus\/Types\/Game\/SpectreArmies\/(?:Bronze|Silver|Gold|Platinum)SpectreArmy$/.test(rawPath)) {
        const url = `${WIKI}Research/Orokin_Lab?oldid=2724945`;
        return { status: "retired", label: "Retired Solar Rail Research",
            reason: "Clans could research Specter Regiments for Solar Rail Conflicts. The Update 16 armistice stopped research; Update 29.10 removed it from the Orokin Lab menu.",
            wikiUrl: url, originalRoute: "Orokin Lab Solar Rail research", changedIn: "Update 29.10",
            evidenceLinks: [{ label: "Warframe Wiki (Orokin Lab Solar Rail research)", url, locator: "Research/Orokin Lab#Solar_Rail_Research" }],
        };
    }
    const quest = RETIRED_QUEST_UNLOCK_RECIPE_NAMES[rawPath];
    if (quest) {
        const jordas = quest === "The Jordas Precept";
        const url = jordas ? `${WIKI}Junction?oldid=2824150` : `${WIKI}Update_22?oldid=2824047`;
        return { status: "retired", label: "Retired Quest Unlock Blueprint",
            reason: jordas ? "The Eris Junction no longer awards The Jordas Precept Blueprint. The server grants the quest itself instead."
                : `Update 22 removed the ${quest} quest unlock blueprint and granted the quest directly to players who held it.`,
            wikiUrl: url, originalRoute: jordas ? "Eris Junction reward" : `Former blueprint to unlock ${quest}`,
            changedIn: jordas ? "Specters of the Rail 1" : "Update 22",
            evidenceLinks: [{ label: jordas ? "Warframe Wiki (Junction patch history)" : "Warframe Wiki (Update 22)",
                url, locator: jordas ? "Junction#Patch_History" : "Update 22#Lead" }],
        };
    }
    const railjack = /^\/Lotus\/Types\/Items\/RailjackMiscItems\/(.+)RailjackItem$/.exec(rawPath)?.[1];
    const resource = railjack && Object.hasOwn(RETIRED_RAILJACK_RESOURCES, railjack) && RETIRED_RAILJACK_RESOURCES[railjack];
    if (resource) {
        const [name, revision] = resource;
        const url = `${WIKI}${name}?oldid=${revision}`;
        return { status: "retired", label: "Retired Railjack Resource",
            reason: `${name} was a Railjack resource. Update 29.10 removed its drops; existing stock remained in inventory.`,
            wikiUrl: url, originalRoute: "Empyrean resource drops", changedIn: "Update 29.10",
            evidenceLinks: [{ label: `Warframe Wiki (${name})`, url, locator: `${name}#Patch_History` }],
        };
    }
    const bait = rawPath === "/Lotus/Types/Items/Fish/Eidolon/Boosters/AnglerVisionBlueprint" ? ["Luminous Dye", "Luminous_Dye", 2723778]
        : rawPath === "/Lotus/Types/Items/Fish/Eidolon/Boosters/SoftTouchBlueprint" ? ["Pharoma", "Pharoma", 2723779] : null;
    if (bait) {
        const [name, article, revision] = bait;
        const url = `${WIKI}${article}?oldid=${revision}`;
        return { status: "retired", label: "Retired Fishing Blueprint",
            reason: `Fisher Hai-Luk sold this reusable ${name} Blueprint before Update 24.6; the current offering is the premade consumable.`,
            wikiUrl: url, originalRoute: "Fisher Hai-Luk in Cetus", changedIn: "Update 24.6",
            evidenceLinks: [{ label: `Warframe Wiki (${name})`, url, locator: `${name}#Trivia` },
                { label: "DE Official Patch Notes (Update 24.6)", url: `${PATCH_NOTES}24-6-0`, locator: "PoE / Cetus Economy Remaster Lite" }],
        };
    }
    if (rawPath === "/Lotus/Types/PickUps/Nightwave/CephalonFissureTimePointItem") {
        const url = `${WIKI}Nightwave/Series_3?oldid=2815298`;
        return { status: "retired", label: "Retired Nightwave Series 3 Pickup",
            reason: "Cephalite Resonance dropped from glassed enemies during Nightwave: Series 3 — Glassmaker and is no longer obtainable after the season ended.",
            wikiUrl: url, originalRoute: "Glassed enemies during Nightwave: Series 3 — Glassmaker", changedIn: "End of Nightwave: Series 3 — Glassmaker",
            evidenceLinks: [
                { label: "Warframe Wiki (Nightwave/Series 3 Mechanics)", url, locator: "Nightwave/Series 3#Mechanics" },
                { label: "Warframe Wiki (Nightwave/Series 3 Lead)", url, locator: "Nightwave/Series 3#Lead" },
            ],
        };
    }
    if (rawPath === "/Lotus/Types/Recipes/Components/StalkerBallBlueprint") {
        const nwUrl = `${WIKI}Nightwave/Nora's_Mix_Volume_7?oldid=2815355`;
        const opUrl = `${WIKI}Operation:_Belly_of_the_Beast?oldid=2824461`;
        return { status: "retired", label: "Historical Nightwave & Event Blueprint",
            reason: "Awarded at Rank 6 in Nora's Mix Volume 7 and sold for 40 Volatile Motes in Operation: Belly of the Beast. Those distributions ended. An owned reusable blueprint still works in the Foundry.",
            wikiUrl: nwUrl, originalRoute: "Nightwave: Nora's Mix Volume 7 Rank 6 / Operation: Belly of the Beast",
            evidenceLinks: [
                { label: "Warframe Wiki (Nora's Mix Volume 7 Ranking Rewards)", url: nwUrl, locator: "Nightwave/Nora's Mix Volume 7#Ranking_Rewards" },
                { label: "Warframe Wiki (Operation: Belly of the Beast)", url: opUrl, locator: "Operation: Belly of the Beast#Commit_Volatile_Motes" },
            ],
        };
    }
    return null;
}

/**
 * Pure, zero-circular-ledger disposition overrides for independently verified
 * non-route items, Beast Companion Weapons, Companion Precepts, retired Flawed/Precept/
 * Beacon/Market-Pack/Corruptor records, active Chroma Beacons, Conclave Loadout Slot,
 * ended Nightwave augments, and fallback dispositions when optional SOURCE_INDEX entries
 * (`data:vendor/iron-wake/steel-meridian-surplus`, `data:enemy/archwing-eximus`) are absent.
 */
export function getVerifiedReauditDispositionOverride(
    catalogId: string,
    rawPathInput?: string,
): VerifiedReauditDispositionSpec | null {
    const rawPath = rawPathInput ?? catalogId.replace(/^[a-z_]+:/i, "");
    const retiredLegacy = retiredLegacyDisposition(rawPath);
    if (retiredLegacy) return retiredLegacy;

    // d. All 17 Beast Companion Weapons (Claws (Beast)) — NEVER "Companion Precept"!
    const beastWeapon = BEAST_COMPANION_WEAPONS[rawPath];
    if (beastWeapon) {
        const links: Array<{ label: string; url: string; locator?: string }> = [
            { label: "Official DE Patch Notes (Update 37.0)", url: `${PATCH_NOTES}37-0-0`, locator: "Update 37.0#Companion_Rework" },
            { label: "Warframe Wiki (Claws (Beast))", url: `${WIKI}Claws_(Beast)`, locator: "Claws (Beast)#Overview" },
        ];
        if (beastWeapon.wikiSlug) {
            links.push({
                label: `Warframe Wiki (${beastWeapon.parentCompanion})`,
                url: `${WIKI}${beastWeapon.wikiSlug}`,
                locator: `${beastWeapon.parentCompanion}#Overview`,
            });
        }
        return {
            status: "auto-granted",
            label: "Beast Companion Weapon",
            reason: `${beastWeapon.weaponName} is the built-in natural Beast Companion Weapon automatically granted with ${beastWeapon.parentCompanion} since Update 37.0 (zero inventory slot or resource cost, built-in Orokin Catalyst, 0 Mastery Rank XP, untradeable).`,
            wikiUrl: `${WIKI}Claws_(Beast)`,
            evidenceLinks: links,
            tradableNote: "Untradeable bound companion weapon.",
        };
    }

    // i (retired). Flawed Ammo Drum — sole Flawed Mod NOT sold at Iron Wake
    if (rawPath === FLAWED_AMMO_DRUM_PATH) {
        return {
            status: "retired",
            label: "Retired Event Flawed Mod",
            reason: "Flawed Ammo Drum was awarded exclusively by the April Fools 2016 1-hour Survival alert and is the sole Flawed Mod NOT sold at Iron Wake's Steel Meridian Surplus per Update 34.0.",
            wikiUrl: `${WIKI}Flawed_Mods`,
            changedIn: "Update 34.0",
            originalRoute: "April Fools 2016 1-hour Survival Alert",
            tradableNote: "Untradeable Flawed Mod.",
            evidenceLinks: [
                { label: "Official DE Patch Notes (Update 34.0)", url: `${PATCH_NOTES}34-0-0`, locator: "Update 34.0#Flawed_Mods" },
                { label: "Warframe Wiki (Flawed Mods)", url: `${WIKI}Flawed_Mods`, locator: "Flawed Mods#Acquisition" },
                { label: "Warframe Wiki (Ammo Drum)", url: `${WIKI}Ammo_Drum`, locator: "Ammo Drum#Flawed" },
            ],
        };
    }

    // i (fallback when data:vendor/iron-wake/steel-meridian-surplus is not yet in SOURCE_INDEX)
    const ironWakeFlawed = IRON_WAKE_FLAWED_BY_PATH.get(rawPath);
    if (ironWakeFlawed) {
        const [, flawedName, rarity, creditCost] = ironWakeFlawed;
        const antitoxinNote = rawPath === FLAWED_ANTITOXIN_PATH
            ? " (priced at 10,000 Credits per Hotfix 34.0.1)"
            : "";
        return {
            status: "auto-granted",
            label: "Iron Wake Flawed Mod",
            reason: `${flawedName} (${rarity.charAt(0)}${rarity.slice(1).toLowerCase()}) is sold for ${creditCost.toLocaleString()} Credits${antitoxinNote} at Steel Meridian Surplus (the Mod Storage Box beside Cressa Tal in Iron Wake, Earth; requires Chains of Harrow; untradeable; cannot be dissolved for Endo or Transmuted).`,
            wikiUrl: `${WIKI}Flawed_Mods`,
            tradableNote: "Untradeable; cannot be dissolved for Endo or Transmuted.",
            evidenceLinks: [
                { label: "Official DE Patch Notes (Update 34.0)", url: `${PATCH_NOTES}34-0-0`, locator: "Update 34.0#Flawed_Mods" },
                ...(rawPath === FLAWED_ANTITOXIN_PATH
                    ? [{ label: "Official DE Patch Notes (Hotfix 34.0.1)", url: `${PATCH_NOTES}34-0-1`, locator: "Hotfix 34.0.1#Fixes" }]
                    : []),
                { label: "Warframe Wiki (Flawed Mods)", url: `${WIKI}Flawed_Mods`, locator: "Flawed Mods#Acquisition" },
                { label: "Warframe Wiki (Iron Wake)", url: `${WIKI}Iron_Wake`, locator: "Iron Wake#Steel_Meridian_Surplus" },
            ],
        };
    }

    // j2 (fallback when data:enemy/archwing-eximus is not yet in SOURCE_INDEX)
    const archwingAug = ARCHWING_EXIMUS_BY_PATH.get(rawPath);
    if (archwingAug) {
        return {
            status: "auto-granted",
            label: "Archwing Eximus Drop",
            reason: `${archwingAug.name} (${archwingAug.archwing} augment) drops from Eximus units in Archwing missions (added in Update 19; requires The Archwing quest).`,
            wikiUrl: `${WIKI}${archwingAug.wikiSlug}`,
            tradableNote: "Tradable between players.",
            evidenceLinks: [
                { label: `Warframe Wiki (${archwingAug.name})`, url: `${WIKI}${archwingAug.wikiSlug}`, locator: `${archwingAug.name}#Acquisition` },
                { label: "Warframe Wiki (Eximus)", url: `${WIKI}Eximus`, locator: "Eximus#Drops" },
            ],
        };
    }

    // j. Chroma Beacons (active quest crafting steps in The New Strange — NOT retired!)
    const chromaBeaconName = CHROMA_BEACON_LABELS[rawPath];
    if (chromaBeaconName) {
        return {
            status: "quest-one-time",
            label: "Active Quest Crafting Step",
            reason: `${chromaBeaconName} is an active Foundry crafting step during The New Strange quest (Update 35.0 reduced crafting time to 10 seconds with 0 Platinum rush).`,
            wikiUrl: `${WIKI}The_New_Strange`,
            tradableNote: "Untradeable quest progression item.",
            evidenceLinks: [
                { label: "Official DE Patch Notes (Update 35.0)", url: `${PATCH_NOTES}35-0-0`, locator: "Update 35.0#Quest_Improvements" },
                { label: "Warframe Wiki (The New Strange)", url: `${WIKI}The_New_Strange`, locator: "The New Strange#Walkthrough" },
            ],
        };
    }

    // j. 5 Retired Sentinel / Helminth Charger Precepts
    const retiredPrecept = RETIRED_COMPANION_PRECEPTS[rawPath];
    if (retiredPrecept) {
        return {
            status: "retired",
            label: retiredPrecept.label,
            reason: `${retiredPrecept.name} (former ${retiredPrecept.formerCompanion} precept) was retired and replaced by ${retiredPrecept.replacement} in ${retiredPrecept.update}.`,
            wikiUrl: `${WIKI}${retiredPrecept.wikiSlug}`,
            changedIn: retiredPrecept.update,
            originalRoute: `Granted upon acquiring ${retiredPrecept.formerCompanion} prior to ${retiredPrecept.update}`,
            tradableNote: "Untradeable retired precept.",
            evidenceLinks: [
                { label: `Official DE Patch Notes (${retiredPrecept.update})`, url: `${PATCH_NOTES}${retiredPrecept.patchSlug}`, locator: `${retiredPrecept.update}#Companions` },
                { label: `Warframe Wiki (${retiredPrecept.name})`, url: `${WIKI}${retiredPrecept.wikiSlug}`, locator: `${retiredPrecept.name}#Overview` },
            ],
        };
    }

    // j. Confirmed Active Companion Precepts (exact parent companion / MOA Model / Hound part)
    const activePrecept = CONFIRMED_COMPANION_PRECEPTS[rawPath];
    if (activePrecept) {
        return {
            status: "auto-granted",
            label: "Companion Precept",
            reason: `${activePrecept.name} is automatically granted upon acquiring or incubating ${activePrecept.parent}.`,
            wikiUrl: `${WIKI}${activePrecept.wikiSlug}`,
            tradableNote: "Companion precept mods are tradable between players.",
            evidenceLinks: [
                { label: `Warframe Wiki (${activePrecept.name})`, url: `${WIKI}${activePrecept.wikiSlug}`, locator: `${activePrecept.name}#Acquisition` },
            ],
        };
    }

    // j. 6 Ended Nightwave Series Augments (exact series & rank)
    const endedNw = ENDED_NIGHTWAVE_AUGMENTS[rawPath];
    if (endedNw) {
        return {
            status: "event-or-promo",
            label: "Ended Nightwave Series Augment",
            reason: `${endedNw.name} (${endedNw.weapon} augment) was awarded at Rank ${endedNw.rank} during the concluded ${endedNw.series} series and is eligible to return in future Nightwave mixes or Cred Offerings.`,
            wikiUrl: `${WIKI}${endedNw.wikiSlug}`,
            originalRoute: `${endedNw.series} — Rank ${endedNw.rank}`,
            tradableNote: "Tradable between players.",
            evidenceLinks: [
                { label: `Warframe Wiki (${endedNw.name})`, url: `${WIKI}${endedNw.wikiSlug}`, locator: `${endedNw.name}#Acquisition` },
                { label: `Warframe Wiki (${endedNw.series})`, url: `${WIKI}${endedNw.seriesSlug}`, locator: `${endedNw.series}#Ranking_Rewards` },
            ],
        };
    }

    // j. PvPLoadoutSlotItem — Conclave Loadout Slot (NOT "Conclave Vendor / Match Mod"!)
    if (rawPath === "/Lotus/Types/StoreItems/SlotItems/PvPLoadoutSlotItem") {
        return {
            status: "market-cosmetic",
            label: "Conclave Loadout Slot",
            reason: "Conclave Loadout Slot purchased in the in-game Market / Conclave Arsenal for 20 Platinum (additional slots also unlock with Mastery Rank progression).",
            wikiUrl: `${WIKI}Loadout`,
            tradableNote: "Untradeable account slot unlock.",
            evidenceLinks: [
                { label: "Warframe Wiki (Loadout)", url: `${WIKI}Loadout`, locator: "Loadout#Loadout_Slots" },
                { label: "Warframe Wiki (Conclave)", url: `${WIKI}Conclave`, locator: "Conclave#Loadouts" },
            ],
        };
    }

    // Active In-Game Market bundle: Transmute Core Pack (75 Platinum in ExportBoosterPacks.json; not retired)
    if (rawPath === "/Lotus/Types/BoosterPacks/TransmutePack") {
        return {
            status: "market-cosmetic",
            label: "In-Game Market Bundle (75 Platinum)",
            reason: "Active In-Game Market bundle sold for 75 Platinum (ExportBoosterPacks.json, not excluded from Market) granting four random Transmute Cores (Madurai, Vazarin, or Naramon). Individual Transmute Cores can also be purchased from Cephalon Simaris for 5,000 Standing each.",
            wikiUrl: `${WIKI}Transmutation`,
            tradableNote: "Untradeable Market bundle.",
            evidenceLinks: [
                { label: "Warframe Wiki (Transmutation)", url: `${WIKI}Transmutation`, locator: "Transmutation#Use" },
            ],
        };
    }

    // j. Prosecutor Beacons & Vay Hek Nav Coordinate — Update 15.13 (2015-02-05), 4 Beacons tradable!
    const beacon = PROSECUTOR_BEACON_NAMES[rawPath];
    if (beacon) {
        return {
            status: "retired",
            label: "Retired Prosecutor Beacon",
            reason: `${beacon.name} was retired in Update 15.13 (2015-02-05) when Councilor Vay Hek's assassination mission on Oro, Earth opened without requiring a Vay Hek Frequency Triangulator key.`,
            wikiUrl: `${WIKI}Beacons_(Prosecutor)`,
            changedIn: "Update 15.13 (2015-02-05)",
            originalRoute: "Grineer Prosecutors on Ceres prior to Update 15.13",
            tradableNote: beacon.tradable
                ? "Existing copies remain tradable between players (and sellable for 750 Credits)."
                : "Untradeable retired key component.",
            evidenceLinks: [
                { label: "Official DE Patch Notes (Update 15.13)", url: `${PATCH_NOTES}15-13-0`, locator: "Update 15.13#Vay_Hek" },
                { label: "Warframe Wiki (Beacons (Prosecutor))", url: `${WIKI}Beacons_(Prosecutor)`, locator: "Beacons (Prosecutor)#Notes" },
            ],
        };
    }

    // j. Retired Market Packs — distinguish Random Mod Packs (U25), Fusion Packs (U19 Silver Grove -> Endo), Void Key Pack (U19 -> Void Relics)
    if (RETIRED_RANDOM_MOD_PACK_PATHS[rawPath]) {
        return {
            status: "retired",
            label: "Retired Random Mod Pack",
            reason: "Legacy Market random Mod Pack retired in Update 25.0 and replaced by transparent, non-random Essential Mod Bundles.",
            wikiUrl: `${WIKI}Mod_Pack`,
            changedIn: "Update 25.0",
            originalRoute: "In-game Market Platinum random Mod Pack",
            evidenceLinks: [
                { label: "Official DE Patch Notes (Update 25.0)", url: `${PATCH_NOTES}25-0-0`, locator: "Update 25.0#Market" },
                { label: "Warframe Wiki (Mod Pack)", url: `${WIKI}Mod_Pack`, locator: "Mod Pack#Overview" },
            ],
        };
    }
    if (RETIRED_FUSION_PACK_PATHS[rawPath]) {
        return {
            status: "retired",
            label: "Retired Fusion Core Pack",
            reason: "Legacy Market Fusion Core Pack retired in Update 19.0 (The Silver Grove) when Endo replaced Fusion Cores.",
            wikiUrl: `${WIKI}Fusion_Pack`,
            changedIn: "Update 19.0 (The Silver Grove)",
            originalRoute: "In-game Market Platinum Fusion Core Pack",
            evidenceLinks: [
                { label: "Official DE Patch Notes (Update 19.0)", url: `${PATCH_NOTES}19-0-0`, locator: "The Silver Grove#Endo" },
                { label: "Warframe Wiki (Fusion Pack)", url: `${WIKI}Fusion_Pack`, locator: "Fusion Pack#Patch_History" },
            ],
        };
    }
    if (rawPath === RETIRED_VOID_KEY_PACK_PATH) {
        return {
            status: "retired",
            label: "Retired Void Key Pack",
            reason: "Legacy Market and Syndicate Void Key Pack retired in Update 19.0 (Specters of the Rail) when Void Relics replaced Orokin Void Tower Keys.",
            wikiUrl: `${WIKI}Void_Key_Pack`,
            changedIn: "Update 19.0 (Specters of the Rail)",
            originalRoute: "In-game Market (75 Platinum) or Syndicate Offerings (15,000 Standing) prior to Specters of the Rail",
            evidenceLinks: [
                { label: "Official DE Patch Notes (Update 19.0)", url: `${PATCH_NOTES}19-0-0`, locator: "Specters of the Rail#Void_Relics" },
                { label: "Warframe Wiki (Void Key Pack)", url: `${WIKI}Void_Key_Pack`, locator: "Void Key Pack#Overview" },
            ],
        };
    }

    // j. Alpha / Beta / Stable Corruptor Consumables & Resources (Operation: Sling-Stone, Update 9.3)
    if (RETIRED_SLING_STONE_CORRUPTOR_PATHS[rawPath]) {
        return {
            status: "retired",
            label: "Retired Event Corruptor",
            reason: "Historical Operation: Sling-Stone (Update 9.3) Fomorian reactor corruptor dropped by Infested enemies during the concluded July 2013 event.",
            wikiUrl: `${WIKI}Corruptor`,
            changedIn: "Update 9.3 (Operation: Sling-Stone)",
            originalRoute: "Infested drops during Operation: Sling-Stone (Update 9.3)",
            evidenceLinks: [
                { label: "Warframe Wiki (Corruptor)", url: `${WIKI}Corruptor`, locator: "Corruptor#Overview" },
                { label: "Warframe Wiki (Operation: Sling-Stone)", url: `${WIKI}Operation:_Sling-Stone`, locator: "Operation: Sling-Stone#Overview" },
            ],
        };
    }

    // s. Kuva Lich / Sisters of Parvos / Ergo Glast Adversary Weapon Foundry Delivery Blueprints (37)
    const adversaryBp = ADVERSARY_WEAPON_DELIVERY_BLUEPRINTS[rawPath];
    if (adversaryBp) {
        const systemMeta =
            adversaryBp.family === "kuva"
                ? { slug: "Kuva_Lich", label: "Kuva Lich", desc: "vanquishing a Kuva Lich" }
                : adversaryBp.family === "ergo"
                    ? { slug: "Ergo_Glast", label: "Ergo Glast", desc: "purchasing from Ergo Glast for 40 Corrupted Holokeys" }
                    : { slug: "Sisters_of_Parvos", label: "Sisters of Parvos", desc: "vanquishing a Sister of Parvos" };
        return {
            status: "wrapper-redirect",
            label: "Adversary Weapon Delivery Blueprint",
            reason: `Internal Foundry delivery wrapper for ${adversaryBp.weaponName} (${adversaryBp.targetId}), delivered pre-built in the Foundry upon ${systemMeta.desc} rather than crafted from a standalone blueprint.`,
            wikiUrl: `${WIKI}${adversaryBp.wikiSlug}`,
            redirectTargetId: adversaryBp.targetId,
            evidenceLinks: [
                { label: `Warframe Wiki (${adversaryBp.weaponName})`, url: `${WIKI}${adversaryBp.wikiSlug}`, locator: `${adversaryBp.weaponName}#Acquisition` },
                { label: `Warframe Wiki (${systemMeta.label})`, url: `${WIKI}${systemMeta.slug}`, locator: `${systemMeta.label}#Rewards` },
            ],
        };
    }

    // t. StoreItem Delivery Wrappers (Ayatan Anasa, Kuva, Exilus Adapter, Catalyst/Reactor BP, Boosters)
    const storeWrapper = STORE_WRAPPER_REAUDIT_DISPOSITIONS[rawPath];
    if (storeWrapper) {
        return {
            status: "wrapper-redirect",
            label: "Store Delivery Wrapper",
            reason: `${storeWrapper.explanation} Verified acquisition routes are indexed under ${storeWrapper.targetId}.`,
            wikiUrl: `${WIKI}${storeWrapper.wikiSlug}`,
            redirectTargetId: storeWrapper.targetId,
            evidenceLinks: [
                { label: `Warframe Wiki (${storeWrapper.itemName})`, url: `${WIKI}${storeWrapper.wikiSlug}`, locator: `${storeWrapper.itemName}#Acquisition` },
            ],
        };
    }

    // u. Orion & Sirius — Inherent alternate form of Sirius & Orion (Update 43: Jade Shadows: Constellations)
    if (rawPath === "/Lotus/Powersuits/SiriusOrion/OrionSuit") {
        return {
            status: "inherent",
            label: "Inherent Alternate Warframe Form",
            reason: "Orion & Sirius is the built-in alternate form of the dual-form Warframe Sirius & Orion (items:/Lotus/Powersuits/SiriusOrion/SiriusSuit, crafted via SiriusOrionBlueprint, introduced in Update 43: Jade Shadows: Constellations).",
            wikiUrl: `${WIKI}Sirius_%26_Orion`,
            redirectTargetId: "items:/Lotus/Powersuits/SiriusOrion/SiriusSuit",
            tradableNote: "Untradeable inherent Warframe form.",
            evidenceLinks: [
                { label: "Warframe Wiki (Sirius & Orion)", url: `${WIKI}Sirius_%26_Orion`, locator: "Sirius & Orion#Acquisition" },
                { label: "Official DE Patch Notes (Update 43.0)", url: `${PATCH_NOTES}43-0-0`, locator: "Update 43.0#Sirius_and_Orion" },
            ],
        };
    }

    // v. Liset — Default starter Landing Craft granted automatically during Awakening
    if (rawPath === "/Lotus/Types/Items/Ships/DefaultShip") {
        return {
            status: "auto-granted",
            label: "Starter Landing Craft",
            reason: "Liset is the default starter Landing Craft automatically granted to every Tenno during the Awakening introduction quest.",
            wikiUrl: `${WIKI}Liset`,
            tradableNote: "Untradeable starter Landing Craft.",
            evidenceLinks: [
                { label: "Warframe Wiki (Liset)", url: `${WIKI}Liset`, locator: "Liset#Overview" },
                { label: "Warframe Wiki (Awakening)", url: `${WIKI}Awakening`, locator: "Awakening#Walkthrough" },
            ],
        };
    }

    // w. Mote Scaffold & Mote Brace — Built-in inseparable parts of the starter Mote Amp
    if (
        rawPath === "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingChassis"
        || rawPath === "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingGrip"
    ) {
        const partName = rawPath.endsWith("Chassis") ? "Mote Scaffold" : "Mote Brace";
        return {
            status: "inherent",
            label: "Built-In Mote Amp Part",
            reason: `${partName} is an inseparable built-in component of the starter Mote Amp automatically granted by Quill Onkko in Cetus after completing Saya's Vigil and The War Within.`,
            wikiUrl: `${WIKI}Mote_Amp`,
            tradableNote: "Untradeable built-in starter Amp component.",
            evidenceLinks: [
                { label: "Warframe Wiki (Mote Amp)", url: `${WIKI}Mote_Amp`, locator: "Mote Amp#Overview" },
            ],
        };
    }

    // x. /Lotus/Upgrades/Tau/HealthPickupGivesArmourMax — Internal Tau placeholder copy of Health Conversion
    if (rawPath === "/Lotus/Upgrades/Tau/HealthPickupGivesArmourMax") {
        return {
            status: "unreleased",
            label: "Internal Tau Mod Placeholder",
            reason: "Unreferenced Tau-directory placeholder copy of Health Conversion with unresolved |ARMOUR|/|STACKS|/|DURATION| description tokens and Unairu polarity in ExportUpgrades.json; distinct from Cephalon Simaris's released Health Conversion (mods:/Lotus/Upgrades/Mods/Warframe/HealthPickupGivesArmourMod).",
            wikiUrl: `${WIKI}Health_Conversion`,
            tradableNote: "Internal engine placeholder record; not issued to players.",
            evidenceLinks: [
                { label: "Warframe Wiki (Health Conversion)", url: `${WIKI}Health_Conversion`, locator: "Health Conversion#Acquisition" },
            ],
        };
    }

    return null;
}
