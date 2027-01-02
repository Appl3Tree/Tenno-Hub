import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

import { PREREQ_REGISTRY, type PrereqDef } from "../src/catalog/prereqs/prereqRegistry";
import inventoryMetaJson from "../src/data/_generated/inventory-item-meta.auto.json";
import { CONCLAVE_STRIKE_VARIANTS, DELIVERY_REDIRECT_WRAPPERS } from "../src/domain/catalog/acquisitionEligibility";
import { getAdversaryBlueprintWrapperInfo } from "../src/domain/catalog/adversaryBlueprintWrappers";
import { getCanonicalCatalogId } from "../src/domain/catalog/catalogIdentity";
import { seedInventoryMeta, type InventoryMetaRecord } from "../src/domain/catalog/inventoryMetaLoader";
import { FULL_CATALOG, type CatalogId, type CatalogRecordBase } from "../src/domain/catalog/loadFullCatalog";
import { getResourceRewardInventoryId } from "../src/domain/catalog/resourceRewardRecords";
import { SYNDICATE_VENDOR_CATALOG } from "../src/domain/catalog/syndicates/syndicateVendorCatalog";
import { getNonPlayableRecordInfo, isInternalRelicTemplate, isRecordUnresolvedReleaseHold } from "../src/domain/catalog/unreleasedCatalogRecords";
import type { CodexIndexEntry } from "../src/domain/codex/codexTypes";
import { getSyndicateDisplayName } from "../src/domain/ids/syndicateIds";
import {
    getAbilityOverrideResult,
    isInherentFarmingRecord,
} from "../src/domain/items/internalFarmingRecord";
import { LITH_G12_PAIRS } from "../src/domain/items/lithG12Identity";
import { PRODUCTION_CRAFTING_RECIPES } from "../src/domain/items/productionFarmingRecipes";
import { TIMED_BOOSTER_EFFECT_IDS, TIMED_BOOSTER_EFFECTS } from "../src/domain/items/timedBoosterEffects";
import { getCatalogSearchEntries } from "../src/domain/search/globalSearch";
import { EXCLUDED_INVENTORY_PATHS } from "../src/pages/inventory/inventoryClassification";
import { classifyExclusionReason } from "./generate/generateCodexReleaseIndex";
import type { ProviderEvidenceRecord } from "./lib/acquisitionReauditSchema";
import { loadOnlineAcquisitionCorpus } from "./lib/onlineAcquisitionCorpus";
import { buildPassBReleaseCorroboration } from "./lib/passBReleaseCorroboration";
import { loadPassBNonPlayableEvidence, type PassBNonPlayableEvidenceLookup } from "./lib/passBRetiredAndExcerpts";
import {
    collectExportedCodexScanIdentities,
    type CodexExport,
    type EnemyExport,
} from "./lib/codexScanDiscovery";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");

export const CANONICAL_ID_PREFIXES = [
    "items:",
    "mods:",
    "modsets:",
    "rivens:",
    "relic:",
    "enemy:",
    "scan:",
    "ability:",
    "challenge:",
    "syndicate:",
    "quest:",
    "starchart:",
    "focus:",
    "currency:",
    "prereq:",
] as const;

export type CanonicalIdPrefix = (typeof CANONICAL_ID_PREFIXES)[number];

export const UI_SURFACES = [
    "codex",
    "inventory",
    "mods",
    "arcanes",
    "relics",
    "search",
    "dossier",
    "goals",
    "requirements",
    "mastery",
    "syndicates",
    "prereqs",
    "starchart",
    "challenges",
    "profile",
    "build_planner",
] as const;

export type UiSurfaceId = (typeof UI_SURFACES)[number];

export const SOURCE_FAMILIES = [
    "missions",
    "bounties_open_world",
    "enemies_containers_gathering",
    "relics_prime",
    "shops_vendors_syndicates",
    "quests_progression",
    "crafting_research_conversions",
    "specialist_systems",
    "market_cosmetics_bundles_promos",
] as const;

export type SourceFamilyId = (typeof SOURCE_FAMILIES)[number];

export type CanonicalEntityKind =
    | "item"
    | "arcane"
    | "mod"
    | "modset"
    | "riven_template"
    | "relic_base"
    | "enemy"
    | "codex_scan"
    | "ability"
    | "challenge"
    | "syndicate"
    | "quest"
    | "star_chart_body"
    | "focus_school"
    | "currency"
    | "prereq";

export type TradableClassification =
    | "tradable"
    | "untradable"
    | "part_or_bp_only"
    | "not_applicable";

export type CanonicalScopeDecision =
    | "acquisition_bearing"
    | "inherent_or_base"
    | "redirected_wrapper"
    | "excluded_internal";

export interface ExclusionEvidence {
    ruleId: string;
    pathOrFlagRule: string;
    explanation: string;
    sourceDatasets: string[];
    sourceProof?: ProviderEvidenceRecord;
}

export interface CanonicalEntryRecord {
    canonicalId: string;
    gamePath: string;
    displayName: string;
    entityKind: CanonicalEntityKind;
    category: string;
    subcategory: string;
    tradable: TradableClassification;
    aliases: string[];
    aliasIds: string[];
    localizedNames: string[];
    scopeDecision: Exclude<CanonicalScopeDecision, "excluded_internal">;
    inherentRationale?: string;
    redirectTargetId?: string;
    redirectExplanation?: string;
    uiSurfaces: UiSurfaceId[];
    applicableSourceFamilies: SourceFamilyId[];
    inapplicableSourceFamilyReasons: Partial<Record<SourceFamilyId, string>>;
    wikiCandidateTitles: string[];
    sourceDatasets: string[];
}

export interface CanonicalAliasRecord {
    aliasId: string;
    canonicalId: string;
    aliasKind:
        | "items_mods_counterpart"
        | "relic_data_source_id"
        | "lith_g12_pair"
        | "display_alias_duplicate"
        | "store_item_favour_path"
        | "export_syndicate_tag"
        | "currency_item_counterpart"
        | "catalog_entity_mirror";
    reason: string;
    sourceDatasets: string[];
}

export interface ExcludedInternalRecord {
    id: string;
    gamePath: string;
    displayName: string;
    entityKind: CanonicalEntityKind;
    category: string;
    scopeDecision: "excluded_internal";
    exclusionEvidence: ExclusionEvidence;
}

export interface CanonicalAcquisitionScopeInventory {
    schemaVersion: 1;
    upstreamCommits: {
        warframeItems: string;
        publicExportPlus: string;
    };
    rawInputIds: string[];
    rawInputCountByDataset: Record<string, number>;
    canonicalEntries: CanonicalEntryRecord[];
    aliases: Record<string, CanonicalAliasRecord>;
    excludedInternal: ExcludedInternalRecord[];
}

export interface AcquisitionScopeSummary {
    schemaVersion: 1;
    inventorySha256: string;
    upstreamCommits: {
        warframeItems: string;
        publicExportPlus: string;
    };
    totalRawInputIds: number;
    rawInputCountByDataset: Record<string, number>;
    accounting: {
        canonicalEntries: number;
        aliases: number;
        excludedInternal: number;
        totalAccounted: number;
        unaccountedCount: number;
        duplicateAccountingCount: number;
    };
    byEntityKind: Record<string, number>;
    allRecordsByEntityKind: Record<string, number>;
    byCategory: Record<string, number>;
    byScopeDecision: Record<CanonicalScopeDecision, number>;
    byTradable: Record<TradableClassification, number>;
    byUiSurface: Record<UiSurfaceId, number>;
    byApplicableSourceFamily: Record<SourceFamilyId, number>;
}

const GENERIC_SLOT_BP_RE =
    /^(?:Chassis|Neuroptics|Helmet|Systems|Harness|Wings|Carapace|Cerebrum|Fuselage|Engines|Avionics|Barrel|Receiver|Stock|Blade|Handle|Hilt|Gauntlet|Disc|Link|Lower Limb|Upper Limb|Grip|String|Pouch|Stars|Head|Motor|Guard|Ornament|Chain|Boot|Band|Buckle|Subcortex|Shell|Blueprint)\s+Blueprint$/i;

const COMPONENT_SUFFIX_RE =
    /\s+(?:Chassis|Neuroptics|Helmet|Systems|Harness|Wings|Carapace|Cerebrum|Fuselage|Engines|Avionics|Barrel|Receiver|Stock|Blade|Handle|Hilt|Gauntlet|Disc|Link|Lower Limb|Upper Limb|Limb|Grip|String|Pouch|Stars|Head|Motor|Casing|Core|Guard|Ornament|Chain|Boot|Band|Buckle|Subcortex|Shell|Pod)(?:\s+Blueprint)?$/i;

const EXPORT_SYNDICATE_TAG_TO_CANONICAL_ID: Readonly<Record<string, string>> = {
    ArbitersSyndicate: "syndicate:syndicate_arbiters_of_hexis",
    CephalonSudaSyndicate: "syndicate:syndicate_cephalon_suda",
    ConclaveSyndicate: "syndicate:syndicate_conclave",
    EntratiSyndicate: "syndicate:syndicate_entrati",
    NecraloidSyndicate: "syndicate:syndicate_necraloid",
    EntratiLabSyndicate: "syndicate:syndicate_cavia",
    EventSyndicate: "syndicate:syndicate_operational_supply",
    HexSyndicate: "syndicate:syndicate_hex_1999",
    KahlSyndicate: "syndicate:syndicate_kahls_garrison",
    LibrarySyndicate: "syndicate:syndicate_cephalon_simaris",
    NewLokaSyndicate: "syndicate:syndicate_new_loka",
    NightcapJournalSyndicate: "syndicate:syndicate_nightcap",
    CetusSyndicate: "syndicate:syndicate_ostron",
    QuillsSyndicate: "syndicate:syndicate_quills",
    PerrinSyndicate: "syndicate:syndicate_perrin_sequence",
    RedVeilSyndicate: "syndicate:syndicate_red_veil",
    SolarisSyndicate: "syndicate:syndicate_solaris_united",
    VentKidsSyndicate: "syndicate:syndicate_ventkids",
    VoxSyndicate: "syndicate:syndicate_vox_solaris",
    SteelMeridianSyndicate: "syndicate:syndicate_steel_meridian",
    ZarimanSyndicate: "syndicate:syndicate_holdfasts",
};

const CURATED_SYNDICATE_OFFERING_FALLBACKS: Readonly<Record<string, string>> = {
    "syndicate_fornax_alliance::garvon::Trade-in: Fornax Alliance Joker Card": "currency:standing",
    "syndicate_fornax_alliance::garvon::Trade-in: Fornax Alliance Jack Card": "currency:standing",
    "syndicate_fornax_alliance::garvon::Trade-in: Fornax Alliance Queen Card": "currency:standing",
    "syndicate_fornax_alliance::garvon::Trade-in: Fornax Alliance King Card": "currency:standing",
    "syndicate_fornax_alliance::garvon::Trade-in: Fornax Alliance Ace Card": "currency:standing",
    "syndicate_fornax_alliance::natahgasa::3 Day Affinity Booster": "items:/Lotus/Types/Boosters/AffinityBooster",
    "syndicate_fornax_alliance::natahgasa::3 Day Credit Booster": "items:/Lotus/Types/Boosters/CreditBooster",
    "syndicate_fornax_alliance::natahgasa::3 Day Mod Drop Chance Booster": "items:/Lotus/Types/Boosters/ModDropChanceBooster",
    "syndicate_cleaving_glaive::catulast::Trade-in: Coleoptera Lashalus": "currency:standing",
    "syndicate_cleaving_glaive::catulast::Trade-in: Coprophage Feaster": "currency:standing",
    "syndicate_cleaving_glaive::catulast::Trade-in: Blattodea Skitter": "currency:standing",
    "syndicate_cleaving_glaive::catulast::Trade-in: Mantodea Imperatrix": "currency:standing",
    "syndicate_cleaving_glaive::catulast::Trade-in: Apexis Gouger": "currency:standing",
    "syndicate_cleaving_glaive::catulast::Trade-in: Vespidae Lashalus": "currency:standing",
    "syndicate_steel_meridian::main::Syndicate Relic Pack (3 X Random Void Relics)": "items:/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack",
    "syndicate_steel_meridian::main::Meridian Armor Set": "items:/Lotus/Types/StoreItems/Packages/SyndicateArmorPackSM",
    "syndicate_arbiters_of_hexis::main::Syndicate Relic Pack (3 x Random Void Relics)": "items:/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack",
    "syndicate_arbiters_of_hexis::main::Hexis Armor Set": "items:/Lotus/Types/StoreItems/Packages/SyndicateArmorPackAH",
    "syndicate_cephalon_suda::main::Syndicate Relic Pack (3 x Random Void Relics)": "items:/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack",
    "syndicate_cephalon_suda::main::Suda Armor Set": "items:/Lotus/Types/StoreItems/Packages/SyndicateArmorPackCS",
    "syndicate_perrin_sequence::main::Syndicate Relic Pack (3 X Random Void Relics)": "items:/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack",
    "syndicate_perrin_sequence::main::Perrin Armor Set": "items:/Lotus/Types/StoreItems/Packages/SyndicateArmorPackPS",
    "syndicate_red_veil::main::Syndicate Relic Pack (3 x Random Void Relics)": "items:/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack",
    "syndicate_red_veil::main::Red Veil Armor Set": "items:/Lotus/Types/StoreItems/Packages/SyndicateArmorPackRV",
    "syndicate_new_loka::main::Syndicate Relic Pack (3 X Random Void Relics)": "items:/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack",
    "syndicate_new_loka::main::Lokan Armor Set": "items:/Lotus/Types/StoreItems/Packages/SyndicateArmorPackNL",
    "syndicate_solaris_united::zuud::Solaris Armor Set": "items:/Lotus/Types/StoreItems/Packages/SyndicateArmorPackSolaris",
    "syndicate_solaris_united::smokefinger::Relic Pack (3 x Random Void Relics)": "items:/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack",
    "syndicate_entrati::otak::Relic Pack (3 x Random Void Relics)": "items:/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack",
    "syndicate_cavia::loid::Trade-in: Shrill Voca": "currency:standing",
    "syndicate_cavia::loid::Trade-in: Bellow Voca": "currency:standing",
    "syndicate_cavia::loid::Trade-in: Echo Voca": "currency:standing",
    "syndicate_cavia::loid::Trade-in: Universal Medallion": "currency:standing",
    "syndicate_cavia::loid::Arcane Collection: Cavia": "items:/Lotus/Types/BoosterPacks/EntratiLabsArcanePackAlbrechtsLaboratories",
    "syndicate_cavia::loid::Arcane Collection: Duviri": "items:/Lotus/Types/BoosterPacks/EntratiLabsArcanePackDuviri",
    "syndicate_cavia::loid::Arcane Collection: Eidolon": "items:/Lotus/Types/BoosterPacks/EntratiLabsArcanePackPlainsOfEidolon",
    "syndicate_cavia::loid::Arcane Collection: Holdfasts": "items:/Lotus/Types/BoosterPacks/EntratiLabsArcanePackZarimanAndLua",
    "syndicate_cavia::loid::Arcane Collection: Höllvania": "items:/Lotus/Types/BoosterPacks/EntratiLabsArcanePackHollvania",
    "syndicate_cavia::loid::Arcane Collection: Necralisk": "items:/Lotus/Types/BoosterPacks/EntratiLabsArcanePackMarsAndDeimos",
    "syndicate_cavia::loid::Arcane Collection: Ostron": "items:/Lotus/Types/BoosterPacks/EntratiLabsArcanePackCetus",
    "syndicate_cavia::loid::Arcane Collection: Solaris": "items:/Lotus/Types/BoosterPacks/EntratiLabsArcanePackFortuna",
    "syndicate_cavia::loid::Arcane Collection: Steel": "items:/Lotus/Types/BoosterPacks/EntratiLabsArcanePackSteelPathAndArbitrations",
    "syndicate_cavia::loid::Sanctum Simulacrum": "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileEntrati",
    "syndicate_cavia::loid::100,000 Credits": "currency:credits",
    "syndicate_hex_1999::kaya::Peely Pak": "items:/Lotus/Types/BoosterPacks/1999StickersPackEchoesArchimedea",
    "syndicate_conclave::main::Syndicate Void Relic Pack (3 X Random Void Relics)": "items:/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack",
    "syndicate_conclave::main::Conclave Loadout Slot": "items:/Lotus/Types/StoreItems/SlotItems/PvPLoadoutSlotItem",
    "syndicate_nightwave::main::Nora Night Glyph Pack": "items:/Lotus/Types/StoreItems/Packages/NoraNightGlyphPack",
};

const SYNTHETIC_PACKAGE_LABELS: Readonly<Record<string, { name: string; category: string; subcategory: string }>> = {
    "/Lotus/Types/StoreItems/Packages/SyndicateArmorPackSM": { name: "Meridian Armor Set", category: "skins", subcategory: "Armor Bundle" },
    "/Lotus/Types/StoreItems/Packages/SyndicateArmorPackAH": { name: "Hexis Armor Set", category: "skins", subcategory: "Armor Bundle" },
    "/Lotus/Types/StoreItems/Packages/SyndicateArmorPackCS": { name: "Suda Armor Set", category: "skins", subcategory: "Armor Bundle" },
    "/Lotus/Types/StoreItems/Packages/SyndicateArmorPackPS": { name: "Perrin Armor Set", category: "skins", subcategory: "Armor Bundle" },
    "/Lotus/Types/StoreItems/Packages/SyndicateArmorPackRV": { name: "Red Veil Armor Set", category: "skins", subcategory: "Armor Bundle" },
    "/Lotus/Types/StoreItems/Packages/SyndicateArmorPackNL": { name: "Lokan Armor Set", category: "skins", subcategory: "Armor Bundle" },
    "/Lotus/Types/StoreItems/Packages/SyndicateArmorPackSolaris": { name: "Solaris Armor Set", category: "skins", subcategory: "Armor Bundle" },
    "/Lotus/Types/StoreItems/Packages/SyndicateArmorPackOstron": { name: "Ostron Armor Set", category: "skins", subcategory: "Armor Bundle" },
    "/Lotus/Types/StoreItems/Packages/SyndicateVosforPack": { name: "Vosfor Cache", category: "resources", subcategory: "Pack" },
    "/Lotus/Types/StoreItems/Packages/ColorPackB": { name: "Color Pack: Beta", category: "skins", subcategory: "Color Palette Bundle" },
    "/Lotus/Types/StoreItems/Packages/NoraNightGlyphPack": { name: "Nora Night Glyph Pack", category: "glyphs_sigils", subcategory: "Glyph Pack" },
    "/Lotus/Types/StoreItems/SlotItems/PvPLoadoutSlotItem": { name: "Conclave Loadout Slot", category: "gear", subcategory: "Slot Unlocker" },
    "/Lotus/Types/Items/ShipDecos/ZarimanApartment/ZARxMomPortrait": { name: "Zariman Lotus Portrait", category: "decorations", subcategory: "Decoration" },
};

const STORE_WRAPPER_REDIRECTS: Readonly<Record<string, { targetId: string; explanation: string }>> = {
    ...Object.fromEntries([...DELIVERY_REDIRECT_WRAPPERS].map(([id, { redirectTargetId, reason }]) => [id, {
        targetId: redirectTargetId, explanation: reason,
    }])),
    "items:/Lotus/Types/StoreItems/Boosters/AffinityBoosterStoreItem": {
        targetId: "items:/Lotus/Types/Boosters/AffinityBooster",
        explanation: "Market/reward store wrapper that activates the canonical Affinity Booster timed effect.",
    },
    "items:/Lotus/Types/StoreItems/Boosters/CreditBoosterStoreItem": {
        targetId: "items:/Lotus/Types/Boosters/CreditBooster",
        explanation: "Market/reward store wrapper that activates the canonical Credit Booster timed effect.",
    },
    "items:/Lotus/Types/StoreItems/Boosters/ModDropChanceBoosterStoreItem": {
        targetId: "items:/Lotus/Types/Boosters/ModDropChanceBooster",
        explanation: "Market/reward store wrapper that activates the canonical Mod Drop Chance Booster timed effect.",
    },
    "items:/Lotus/Types/StoreItems/Boosters/ResourceBoosterStoreItem": {
        targetId: "items:/Lotus/Types/Boosters/ResourceAmountBooster",
        explanation: "Market/reward store wrapper that activates the canonical Resource Booster timed effect.",
    },
    "items:/Lotus/Types/StoreItems/Boosters/ResourceAmountBoosterStoreItem": {
        targetId: "items:/Lotus/Types/Boosters/ResourceAmountBooster",
        explanation: "Market/reward store wrapper that activates the canonical Resource Booster timed effect.",
    },
    "items:/Lotus/Types/StoreItems/Boosters/ResourceDropChanceBoosterStoreItem": {
        targetId: "items:/Lotus/Types/Boosters/ResourceDropChanceBooster",
        explanation: "Market/reward store wrapper that activates the canonical Resource Drop Chance Booster timed effect.",
    },
    "items:/Lotus/StoreItems/Types/Items/MiscItems/Kuva": {
        targetId: "items:/Lotus/Types/Items/MiscItems/Kuva",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants canonical Kuva directly into inventory.",
    },
    "items:/Lotus/Types/Items/Deimos/InfestedWyrmBlood": {
        targetId: "items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA",
        explanation: "Duplicate internal Deimos wyrm-residue record redirecting to canonical Fass Residue (items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA).",
    },
    "items:/Lotus/StoreItems/Types/Recipes/Components/OrokinCatalystBlueprint": {
        targetId: "items:/Lotus/Types/Recipes/Components/OrokinCatalystBlueprint",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants the canonical Orokin Catalyst Blueprint.",
    },
    "items:/Lotus/StoreItems/Types/Items/MiscItems/UtilityUnlocker": {
        targetId: "items:/Lotus/Types/Items/MiscItems/UtilityUnlocker",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants the canonical Exilus Warframe Adapter.",
    },
    "items:/Lotus/StoreItems/Upgrades/Mods/Randomized/RawMeleeRandomMod": {
        targetId: "rivens:/Lotus/Upgrades/Mods/Randomized/RawMeleeRandomMod",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants a veiled Melee Riven Mod.",
    },
    "items:/Lotus/StoreItems/Upgrades/Mods/Randomized/RawModularMeleeRandomMod": {
        targetId: "rivens:/Lotus/Upgrades/Mods/Randomized/RawModularMeleeRandomMod",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants a veiled Zaw Riven Mod.",
    },
    "items:/Lotus/StoreItems/Upgrades/Mods/Randomized/RawModularPistolRandomMod": {
        targetId: "rivens:/Lotus/Upgrades/Mods/Randomized/RawModularPistolRandomMod",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants a veiled Kitgun Riven Mod.",
    },
    "items:/Lotus/StoreItems/Upgrades/Mods/Randomized/RawPistolRandomMod": {
        targetId: "rivens:/Lotus/Upgrades/Mods/Randomized/RawPistolRandomMod",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants a veiled Pistol Riven Mod.",
    },
    "items:/Lotus/StoreItems/Upgrades/Mods/Randomized/RawRifleRandomMod": {
        targetId: "rivens:/Lotus/Upgrades/Mods/Randomized/RawRifleRandomMod",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants a veiled Rifle Riven Mod.",
    },
    "items:/Lotus/StoreItems/Upgrades/Mods/Randomized/RawShotgunRandomMod": {
        targetId: "rivens:/Lotus/Upgrades/Mods/Randomized/RawShotgunRandomMod",
        explanation: "Digital Extremes StoreItem delivery wrapper that grants a veiled Shotgun Riven Mod.",
    },
    "items:/Lotus/Types/BoosterPacks/SingleSentinelRandomArtifact": {
        targetId: "rivens:/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod",
        explanation: "Cephalon Simaris booster-pack wrapper that delivers a veiled Companion Weapon Riven Mod.",
    },
};

const EXCLUSION_RULE_DESCRIPTIONS: Readonly<Record<string, { pathOrFlagRule: string; explanation: string }>> = {
    non_displayable: {
        pathOrFlagRule: "FULL_CATALOG.isDisplayable === false (raw Lotus path lacks player-facing display string)",
        explanation: "Internal engine base class or placeholder asset with no localized player-facing name.",
    },
    internal_untranslated: {
        pathOrFlagRule: "displayName matches /^Untranslated/i, '????', '[', or empty string",
        explanation: "Unlocalized Digital Extremes engine stub never exposed as a player collectible.",
    },
    helminth_ability_override_script: {
        pathOrFlagRule: "path starts with /Lotus/Types/Recipes/AbilityOverrides/ and resultItemType targets an Ability",
        explanation: "Internal Helminth infusion recipe script; Helminth abilities are tracked as ability:* records.",
    },
    challenge_record: {
        pathOrFlagRule: "path starts with /Lotus/Types/Challenges/ and hidden === true or seasonal challenge script",
        explanation: "Hidden or seasonal Nightwave challenge script definition rather than a collectible item or visible achievement.",
    },
    mission_node: {
        pathOrFlagRule: "category === 'Node' or SortieKey mission launch path",
        explanation: "Star Chart mission node launch record rather than an inventory reward or collectible.",
    },
    enemy_avatar: {
        pathOrFlagRule: "path starts with /Lotus/Types/Enemies/ without enemy:* codex entry",
        explanation: "Internal NPC avatar definition not separately collectible as an item.",
    },
    quest_record: {
        pathOrFlagRule: "path matches /QuestKeyChain|QuestBaseKey|QuestHubKey/i without standalone quest:* entry",
        explanation: "Internal quest-stage progression key chain rather than the canonical quest entry.",
    },
    level_key_wrapper: {
        pathOrFlagRule: "categories includes 'LevelKeys' on quest-stage, test, demo, or internal mission-launch key",
        explanation: "Internal LevelKey mission-launch descriptor not awarded or stored as player inventory.",
    },
    excluded_internal_feature: {
        pathOrFlagRule: "EXCLUDED_INVENTORY_PATHS ship-feature / internal state flag",
        explanation: "Internal Orbiter feature toggle or state flag rather than a collectible item.",
    },
    generic_relic_template: {
        pathOrFlagRule: "isInternalRelicTemplate(path) for exact projection templates",
        explanation: "Abstract engine base class for Void/Requiem Relic projections rather than a named Relic.",
    },
    internal_dev_resource: {
        pathOrFlagRule: "INTERNAL_DEV_RESOURCE_PATHS (*DogTag base, PlantItem base, GenericDojoColorPigment)",
        explanation: "Abstract parent resource/medallion/pigment base class never obtainable by players.",
    },
    internal_farming_record: {
        pathOrFlagRule: "isInternalFarmingRecord(id) || isMissionLaunchDescriptor(id) || /^[\\[HC\\]]/i",
        explanation: "Internal engine token, gilding script blueprint, captured adversary state token, or [HC] dev stub.",
    },
    internal_focus_or_set_header: {
        pathOrFlagRule: "path starts with /Lotus/Upgrades/Focus/ or matches /\\/Sets\\/.*SetMod$|CosmeticEnhancer$|PvPVariantTip/",
        explanation: "Focus node upgrade script or mod-set header stub (Focus schools and modsets have dedicated canonical IDs).",
    },
    unreleased_non_playable: {
        pathOrFlagRule: "getNonPlayableRecordInfo(path).status === 'unreleased_unverified'",
        explanation: "Confirmed unreleased / no-public-release-verified catalog record excluded from playable acquisition scope.",
    },
    retrieved_unobtainable: {
        pathOrFlagRule: "getNonPlayableRecordInfo(path).status === 'retrieved_unobtainable'",
        explanation: "Historically leaked and retrieved unobtainable mod excluded from playable acquisition scope.",
    },
    internal_engine_record: {
        pathOrFlagRule: "getNonPlayableRecordInfo(path).status === 'internal_engine_record'",
        explanation: "Internal Warframe engine template, animation tree, or duplicate path excluded from playable acquisition scope.",
    },
    internal_training_mod_duplicate: {
        pathOrFlagRule: "Mod path matches /\\/intermediate\\/|Intermediate$/i or /\\/expert\\/|Expert$/i with an exact same-name standard mod counterpart (preserving released Primed and Galvanized mods)",
        explanation: "Unused internal Intermediate/Expert training-tier duplicate mod record sharing the exact name of a standard mod.",
    },
    internal_gild_or_pvp_wrapper: {
        pathOrFlagRule: "path matches /PvPVariantTip|LotusGild.*Blueprint$/i",
        explanation: "Internal vendor gilding action script or Conclave weapon-tip internal stat wrapper.",
    },
    internal_ui_or_mesh_wrapper: {
        pathOrFlagRule: "CustomUI cursor, BodyTypes mesh customization, internal exalted weapon mesh, or MeleeTree script",
        explanation: "Engine UI asset, body-rig customization slot, or internal exalted weapon rig not owned separately.",
    },
    internal_engine_base_or_quest_wrapper: {
        pathOrFlagRule: "Inheritance *BaseSuit/*PowerSuit/*WeaponBase, random-incubation internal recipe, or quest loaner weapon",
        explanation: "Object-oriented DE inheritance base class, random pet-breeding internal script, or temporary quest weapon.",
    },
    store_wrapper_unmapped: {
        pathOrFlagRule: "path starts with /Lotus/StoreItems/ or ends with StoreItem without distinct collectible identity",
        explanation: "Internal store SKU wrapper with no standalone collectible identity.",
    },
};

export interface BaselineArchiveEntry {
    canonicalId: string;
    rawPathOrKey: string;
    displayName: string;
    entityKind: string;
    category: string;
    sources: string[];
    aliases: string[];
}

export interface BaselineArchiveDoc {
    entries: BaselineArchiveEntry[];
    reverseAliasToCanonical: Record<string, string>;
    excludedNonPlayerRecords: Array<{ id: string; reason: string }>;
}

function readJson<T>(filePath: string): T {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function resolveLocalizedString(raw: unknown, dict: Record<string, unknown>): string | null {
    if (typeof raw !== "string" || !raw.trim()) return null;
    const key = raw.trim();
    const localized = dict[key];
    if (typeof localized === "string" && localized.trim()) {
        return localized.replace(/\|[A-Z0-9_]+\|/g, "").replace(/<[^>]+>/g, "").trim();
    }
    return key.startsWith("/Lotus/Language/") ? null : key;
}

function humanizeLeaf(pathStr: string): string {
    const leaf = pathStr.split("/").filter(Boolean).pop() ?? pathStr;
    return leaf
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/[_-]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function isArcaneCatalogRecord(pathStr: string, categories: readonly string[]): boolean {
    if (pathStr.includes("/CosmeticEnhancers/Peculiars/")) return false;
    return categories.includes("Arcanes") || pathStr.includes("/CosmeticEnhancers/");
}

function extractRelicProjectionMeta(uniqueName: string): { isRelicProjection: boolean; isPrimeRelated: boolean } {
    if (isInternalRelicTemplate(uniqueName)) {
        return { isRelicProjection: false, isPrimeRelated: false };
    }
    const isProj = /^\/Lotus\/Types\/Game\/Projections\/.+?(?:Bronze|Silver|Gold|Platinum)$/.test(uniqueName);
    return { isRelicProjection: isProj, isPrimeRelated: isProj };
}

function mapExportSyndicateTag(synTag: string): string {
    const direct = EXPORT_SYNDICATE_TAG_TO_CANONICAL_ID[synTag];
    if (direct) return direct;
    if (/^RadioLegion/i.test(synTag)) return "syndicate:syndicate_nightwave";
    throw new Error(`Unmapped ExportSyndicates tag: ${synTag}`);
}

function sortRecordKeys<T>(input: Record<string, T>): Record<string, T> {
    const out: Record<string, T> = {};
    for (const key of Object.keys(input).sort((a, b) => a.localeCompare(b))) {
        out[key] = input[key]!;
    }
    return out;
}

function buildWikiCandidateTitles(args: {
    displayName: string;
    entityKind: CanonicalEntityKind;
    category: string;
    subcategory: string;
    gamePath: string;
    parentEquipmentName?: string | null;
}): string[] {
    const candidates: string[] = [];
    const seen = new Set<string>();
    const push = (title: string | null | undefined) => {
        if (!title) return;
        const cleaned = title
            .replace(/^\d+\s*x\s+/i, "")
            .replace(/\s+/g, " ")
            .trim();
        if (!cleaned || /^Untranslated/i.test(cleaned) || cleaned.startsWith("/Lotus/")) return;
        if (seen.has(cleaned)) return;
        seen.add(cleaned);
        candidates.push(cleaned);
    };

    const { displayName, entityKind, category, subcategory, gamePath, parentEquipmentName } = args;

    if (entityKind === "relic_base") {
        const strippedRelic = displayName.replace(/\s+Relic$/i, "").trim();
        push(strippedRelic);
        push(displayName);
        push(strippedRelic.startsWith("Requiem ") ? "Requiem Relic" : "Void Relic");
        push("Void Relic/ByRelic");
        return candidates;
    }

    const relicRefinementMatch = displayName.match(
        /^((?:Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+[A-Za-z0-9]+)\s+(?:Relic\s*)?\(?(?:Intact|Exceptional|Flawless|Radiant)\)?$/i,
    );
    if (relicRefinementMatch) {
        push(relicRefinementMatch[1]);
        push(`${relicRefinementMatch[1]} Relic`);
        push(relicRefinementMatch[1]!.toLowerCase().startsWith("requiem ") ? "Requiem Relic" : "Void Relic");
        return candidates;
    }

    push(displayName);
    if (displayName !== args.displayName.trim()) {
        push(args.displayName.trim());
    }

    if (/\s+Blueprint$/i.test(displayName)) {
        const withoutBp = displayName.replace(/\s+Blueprint$/i, "").trim();
        push(withoutBp);
        if (COMPONENT_SUFFIX_RE.test(withoutBp)) {
            push(withoutBp.replace(COMPONENT_SUFFIX_RE, "").trim());
        }
    } else if (COMPONENT_SUFFIX_RE.test(displayName)) {
        push(displayName.replace(COMPONENT_SUFFIX_RE, "").trim());
    }

    if (parentEquipmentName) {
        push(parentEquipmentName);
    }

    // Strip size suffixes on Open-World Fish
    if (gamePath.includes("/Fish/")) {
        const baseFish = displayName.replace(/\s*\((?:Small|Medium|Large|Basic|Adorned|Magnificent)\)\s*$/i, "").trim();
        push(baseFish);
        push("Fishing");
    }

    if (gamePath.includes("/Gems/")) {
        push("Mining");
    }

    if (gamePath === "/Lotus/Types/Items/MiscItems/KelaArenaToken") {
        push("Rathuum");
        push("Kela De Thaym");
    }
    if (gamePath.includes("/LastWishItems/")) {
        push("Mirror Defense");
        push("Citrine");
    }

    // Variant base-item & adversary system fallbacks
    const strippedParent = (candidates[0] ?? displayName)
        .replace(/\s+Blueprint$/i, "")
        .replace(COMPONENT_SUFFIX_RE, "")
        .trim();
    if (/\bPrime\b/i.test(strippedParent)) {
        push(strippedParent.replace(/\s+Prime\b/i, "").trim());
    } else if (/^Kuva\s+/i.test(strippedParent)) {
        push("Kuva Lich/Rewards");
        push(strippedParent.replace(/^Kuva\s+/i, "").trim());
    } else if (/^Tenet\s+/i.test(strippedParent)) {
        push("Sisters of Parvos/Rewards");
        push("Ergo Glast");
        push(strippedParent.replace(/^Tenet\s+/i, "").trim());
    } else if (/^Coda\s+/i.test(strippedParent)) {
        push("Technocyte Coda");
        push(strippedParent.replace(/^Coda\s+/i, "").trim());
    } else if (/^Prisma\s+/i.test(strippedParent)) {
        push("Baro Ki'Teer");
        push(strippedParent.replace(/^Prisma\s+/i, "").trim());
    } else if (/\s+(?:Wraith|Vandal)$/i.test(strippedParent)) {
        push("Invasion");
        push(strippedParent.replace(/\s+(?:Wraith|Vandal)$/i, "").trim());
    }

    // Modular equipment family pages
    if (gamePath.includes("/ModularMelee") || gamePath.includes("/Ostron/Melee/")) push("Zaw");
    if (gamePath.includes("/SolarisUnited/")) push("Kitgun");
    if (gamePath.includes("/OperatorAmplifiers/")) push("Amp");
    if (gamePath.includes("/Hoverboard/")) push("K-Drive");
    if (gamePath.includes("/MoaPets/")) push("MOA (Companion)");
    if (gamePath.includes("/ZanukaPets/")) push("Hound (Companion)");
    if (/Predasite/i.test(displayName)) push("Predasite");
    if (/Vulpaphyla/i.test(displayName)) push("Vulpaphyla");

    // Cosmetic, Glyph, Sigil, Honoria, Captura, Decoration list pages
    const catLower = category.toLowerCase();
    const subLower = subcategory.toLowerCase();
    if (subLower.includes("glyph") || gamePath.includes("/AvatarImages/")) {
        push("Glyph");
        push("Promo Codes");
    } else if (subLower.includes("sigil") || gamePath.includes("/Sigils/")) {
        push("Sigil");
    } else if (catLower === "honoria" || gamePath.includes("/Titles/")) {
        push("Honoria");
    } else if (subLower.includes("captura") || gamePath.includes("/PhotoBooth/")) {
        push("Captura");
    } else if (subLower.includes("syandana") || gamePath.includes("/Scarves/")) {
        push("Syandana");
    } else if (subLower.includes("ephemera")) {
        push("Ephemera");
    } else if (subLower.includes("armor") || gamePath.includes("/Armor/") || gamePath.includes("/Armour/")) {
        push("Armor (Cosmetic)");
    } else if (subLower.includes("animation")) {
        const wf = displayName.replace(/\s+(?:Agile|Noble)\s+Animation\s+Set$/i, "").trim();
        push(wf);
    } else if (subLower.includes("helmet")) {
        const wf = displayName.replace(/\s+Helmet(?:\s+Blueprint)?$/i, "").trim();
        push(wf);
        push("Warframe Cosmetics");
    } else if (catLower === "skins") {
        push("Warframe Cosmetics");
        push("Weapon Cosmetics");
    } else if (catLower === "decorations" || gamePath.includes("/ShipDecos/")) {
        push("Orbiter");
        push("Decorations");
    } else if (gamePath.includes("/Stickers/")) {
        push("Peely Pix");
        push("Temporal Archimedea");
    } else if (gamePath.includes("/DangerRoom/")) {
        push("Simulacrum");
    }

    // Entity-kind fallback pages
    switch (entityKind) {
        case "mod":
            push("Mods");
            break;
        case "arcane":
            push("Arcane Enhancement");
            break;
        case "modset":
            push("Set Mods");
            break;
        case "riven_template":
            push("Riven Mods");
            break;
        case "ability":
            push("Abilities");
            break;
        case "enemy":
            push("Enemies");
            break;
        case "codex_scan":
            push("Codex");
            push("Fragments");
            break;
        case "quest":
            push("Quest");
            break;
        case "syndicate":
            push("Syndicates");
            break;
        case "challenge":
            push("Challenge");
            break;
        case "focus_school":
            push("Focus");
            break;
        case "star_chart_body":
            push("Star Chart");
            break;
        case "currency":
            push("Currency");
            break;
        case "prereq":
            push(category === "Quests" || category === "SideQuests" ? "Quest" : "Orbiter");
            break;
        default:
            break;
    }

    if (candidates.length === 0) {
        candidates.push(humanizeLeaf(gamePath) || "Warframe");
    }
    return candidates;
}

function computeApplicableSourceFamilies(args: {
    canonicalId: string;
    entityKind: CanonicalEntityKind;
    category: string;
    subcategory: string;
    gamePath: string;
    displayName: string;
    scopeDecision: Exclude<CanonicalScopeDecision, "excluded_internal">;
    isRelicRewardItem: boolean;
    isPrimeRelated: boolean;
    hasCraftingOrConversion: boolean;
    isRequiemMod: boolean;
}): {
    applicable: SourceFamilyId[];
    inapplicableReasons: Partial<Record<SourceFamilyId, string>>;
} {
    const applicableSet = new Set<SourceFamilyId>();
    const reasons: Partial<Record<SourceFamilyId, string>> = {};

    const finalize = (defaultReason: string) => {
        const applicable = SOURCE_FAMILIES.filter((fam) => applicableSet.has(fam));
        for (const fam of SOURCE_FAMILIES) {
            if (!applicableSet.has(fam) && !reasons[fam]) {
                reasons[fam] = defaultReason;
            }
        }
        return { applicable, inapplicableReasons: reasons };
    };

    if (args.scopeDecision === "inherent_or_base") {
        if (args.gamePath.includes("/PowersuitAbilities/Helminth")) {
            applicableSet.add("quests_progression");
            applicableSet.add("specialist_systems");
        } else if (args.entityKind === "star_chart_body" || args.gamePath.includes("DefaultShip") || args.gamePath.includes("SentTrainingAmplifier")) {
            applicableSet.add("quests_progression");
        }
        return finalize(
            "Inherent/default base record granted automatically with account initialization or parent equipment; not independently dropped, crafted, or sold.",
        );
    }

    if (args.scopeDecision === "redirected_wrapper") {
        if (args.canonicalId.includes("/KuvaWeapons/") || args.canonicalId.includes("/LawyerWeapons/") || args.canonicalId.includes("/Crp")) {
            applicableSet.add("specialist_systems");
            applicableSet.add("shops_vendors_syndicates");
        } else if (args.canonicalId.includes("JunctionReward") || args.canonicalId.includes("Tutorial")) {
            applicableSet.add("quests_progression");
            applicableSet.add("missions");
        } else {
            applicableSet.add("missions");
            applicableSet.add("shops_vendors_syndicates");
            applicableSet.add("quests_progression");
            applicableSet.add("specialist_systems");
            applicableSet.add("market_cosmetics_bundles_promos");
        }
        return finalize(
            "Delivery wrapper delegates player-facing acquisition to its redirectTargetId; wrapper SKU itself is not earned through this family.",
        );
    }

    switch (args.entityKind) {
        case "enemy":
        case "codex_scan":
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("enemies_containers_gathering");
            applicableSet.add("quests_progression");
            applicableSet.add("specialist_systems");
            return finalize(
                "Codex enemy/object scans are recorded by scanning in-mission/open-world encounters rather than Relic fissures, vendor shops, Foundry crafting, or Market bundles.",
            );

        case "ability":
            applicableSet.add("quests_progression");
            applicableSet.add("specialist_systems");
            return finalize(
                "Abilities unlock via Warframe/Helminth progression rather than item drop tables, Relics, vendor purchases, or Market bundles.",
            );

        case "challenge":
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("enemies_containers_gathering");
            applicableSet.add("quests_progression");
            applicableSet.add("specialist_systems");
            return finalize(
                "Achievements/Challenges unlock by completing in-game milestones rather than Void Relics, vendor shops, Foundry crafting, or Market purchases.",
            );

        case "focus_school":
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("enemies_containers_gathering");
            applicableSet.add("quests_progression");
            applicableSet.add("specialist_systems");
            return finalize(
                "Focus Schools unlock via quest progression and earn Focus via Lenses/Eidolon Shards/Thrax rather than Void Relics, vendor shops, Foundry recipes, or Market bundles.",
            );

        case "star_chart_body":
            applicableSet.add("missions");
            applicableSet.add("quests_progression");
            applicableSet.add("specialist_systems");
            return finalize(
                "Star Chart planets, hubs, and regions unlock through Junctions, quests, or Railjack/Duviri progression rather than item drop tables, Relics, vendors, crafting, or Market offers.",
            );

        case "syndicate":
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("shops_vendors_syndicates");
            applicableSet.add("quests_progression");
            applicableSet.add("specialist_systems");
            return finalize(
                "Syndicate access and standing progression come from quests, hubs, bounties, pledges, and token turn-ins rather than Void Relics, enemy item drops, Foundry crafting, or Market bundles.",
            );

        case "quest":
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("enemies_containers_gathering");
            applicableSet.add("shops_vendors_syndicates");
            applicableSet.add("quests_progression");
            applicableSet.add("crafting_research_conversions");
            applicableSet.add("specialist_systems");
            applicableSet.add("market_cosmetics_bundles_promos");
            reasons.relics_prime = "Story and Warframe quests are never awarded from Void or Requiem Relic fissure pools.";
            return finalize("Quests are never Void Relic fissure drops.");

        case "prereq":
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("shops_vendors_syndicates");
            applicableSet.add("quests_progression");
            applicableSet.add("crafting_research_conversions");
            applicableSet.add("specialist_systems");
            if (args.category === "Necramech" || args.category === "Railjack" || args.category === "Segments") {
                applicableSet.add("enemies_containers_gathering");
                applicableSet.add("market_cosmetics_bundles_promos");
            }
            reasons.relics_prime = "Progression prerequisites, Orbiter segments, quests, and hub unlocks are never Void Relic drops.";
            return finalize("Progression gate is not awarded through this item-only source family.");

        case "currency":
            if (args.canonicalId === "currency:platinum") {
                applicableSet.add("market_cosmetics_bundles_promos");
                return finalize(
                    "Platinum is a premium currency acquired via official store packs/promotions (player trading is excluded from farming routes by project rule).",
                );
            }
            if (args.canonicalId === "currency:regal-aya") {
                applicableSet.add("relics_prime");
                applicableSet.add("shops_vendors_syndicates");
                applicableSet.add("market_cosmetics_bundles_promos");
                return finalize("Regal Aya is a Prime Resurgence premium currency not dropped in missions or crafted in the Foundry.");
            }
            if (args.canonicalId === "currency:nightwave-cred") {
                applicableSet.add("shops_vendors_syndicates");
                applicableSet.add("quests_progression");
                applicableSet.add("specialist_systems");
                return finalize("Nightwave Creds are earned exclusively from Nightwave tier progression and prestige ranks.");
            }
            if (args.canonicalId === "currency:standing") {
                applicableSet.add("missions");
                applicableSet.add("bounties_open_world");
                applicableSet.add("enemies_containers_gathering");
                applicableSet.add("shops_vendors_syndicates");
                applicableSet.add("specialist_systems");
                return finalize("Syndicate Standing is earned via pledges, bounties, scans, conservation, and token turn-ins rather than Relics, Foundry recipes, or Market packs.");
            }
            // Credits & Endo
            for (const fam of SOURCE_FAMILIES) {
                if (fam !== "relics_prime") applicableSet.add(fam);
            }
            reasons.relics_prime = "Credits and Endo are never inside Void or Requiem Relic fissure reward tables.";
            return finalize("Not applicable to currency.");

        case "relic_base":
            for (const fam of SOURCE_FAMILIES) {
                if (fam !== "crafting_research_conversions") applicableSet.add(fam);
            }
            reasons.crafting_research_conversions =
                "Void/Requiem/Vanguard Relics are refined with Void Traces at the Relic Segment rather than crafted via Foundry blueprints or Clan Research.";
            return finalize("Not applicable to Relics.");

        case "riven_template":
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("shops_vendors_syndicates");
            applicableSet.add("quests_progression");
            applicableSet.add("crafting_research_conversions");
            applicableSet.add("specialist_systems");
            applicableSet.add("market_cosmetics_bundles_promos");
            reasons.relics_prime =
                "Veiled Riven Mods do not drop directly from Void/Requiem Relics (Requiem Relics drop Riven Slivers, tracked separately).";
            reasons.enemies_containers_gathering = "Veiled Riven Mods do not drop from regular enemy or container tables.";
            return finalize("Not applicable to veiled Riven templates.");

        case "modset":
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("enemies_containers_gathering");
            applicableSet.add("shops_vendors_syndicates");
            applicableSet.add("quests_progression");
            applicableSet.add("specialist_systems");
            reasons.relics_prime = "Mod Set definitions and Set Mods never drop from Void Relics.";
            reasons.crafting_research_conversions = "Mod Sets are not crafted in the Foundry.";
            reasons.market_cosmetics_bundles_promos = "Mod Set bonus headers are not standalone cosmetic or bundle SKUs.";
            return finalize("Not applicable to Mod Set definitions.");

        case "mod":
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("enemies_containers_gathering");
            applicableSet.add("shops_vendors_syndicates");
            applicableSet.add("quests_progression");
            applicableSet.add("crafting_research_conversions");
            applicableSet.add("specialist_systems");
            applicableSet.add("market_cosmetics_bundles_promos");
            if (args.isRequiemMod || args.isRelicRewardItem) {
                applicableSet.add("relics_prime");
            } else {
                reasons.relics_prime =
                    "Only Requiem Mods drop from Requiem Relics; standard Warframe, weapon, companion, Archwing, Necramech, and Railjack mods never appear in Relic reward pools.";
            }
            return finalize("Not applicable to Mods.");

        case "arcane":
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("enemies_containers_gathering");
            applicableSet.add("shops_vendors_syndicates");
            applicableSet.add("quests_progression");
            applicableSet.add("crafting_research_conversions");
            applicableSet.add("specialist_systems");
            applicableSet.add("market_cosmetics_bundles_promos");
            if (args.isRelicRewardItem) {
                applicableSet.add("relics_prime");
            } else {
                reasons.relics_prime = "Arcane Enhancements never appear in Void, Requiem, or Vanguard Relic reward pools.";
            }
            return finalize("Not applicable to Arcanes.");

        case "item": {
            const { isRelicProjection } = extractRelicProjectionMeta(args.gamePath);
            if (isRelicProjection) {
                for (const fam of SOURCE_FAMILIES) {
                    if (fam !== "crafting_research_conversions") applicableSet.add(fam);
                }
                reasons.crafting_research_conversions =
                    "Individual Relic refinements are upgraded with Void Traces rather than crafted via Foundry blueprints.";
                return finalize("Not applicable to Relic projections.");
            }

            if (args.isRelicRewardItem || args.isPrimeRelated) {
                applicableSet.add("relics_prime");
            } else {
                reasons.relics_prime =
                    "Item is neither a Void/Requiem/Vanguard Relic, a Relic fissure reward, nor a Prime Access / Prime Resurgence offering.";
            }

            if (args.hasCraftingOrConversion) {
                applicableSet.add("crafting_research_conversions");
            } else {
                reasons.crafting_research_conversions =
                    "Item has no Foundry recipe in ExportRecipes.json or production crafting/conversion tables.";
            }

            const catLower = args.category.toLowerCase();
            const isBuiltPrimeEquipment =
                args.isPrimeRelated &&
                (catLower === "warframes" || catLower === "weapons" || catLower === "companions" || catLower === "vehicles") &&
                !/\bBlueprint$/i.test(args.displayName);

            if (isBuiltPrimeEquipment) {
                applicableSet.add("shops_vendors_syndicates");
                applicableSet.add("quests_progression");
                applicableSet.add("specialist_systems");
                applicableSet.add("market_cosmetics_bundles_promos");
                reasons.missions = "Finished built Prime equipment is crafted from Relic parts or purchased via Prime Access/Resurgence, never dropped pre-built from mission tables.";
                reasons.bounties_open_world = "Finished built Prime equipment never drops pre-built from open-world bounties (bounties drop Relics or Aya instead).";
                reasons.enemies_containers_gathering = "Finished built Prime equipment never drops pre-built from enemies or containers.";
                return finalize("Finished Prime equipment is not awarded directly from this family.");
            }

            // General gameplay, blueprint, component, resource, gear, cosmetic, decoration, and title items:
            // keep all genuinely plausible Warframe families open for online 3-source verification.
            applicableSet.add("missions");
            applicableSet.add("bounties_open_world");
            applicableSet.add("enemies_containers_gathering");
            applicableSet.add("shops_vendors_syndicates");
            applicableSet.add("quests_progression");
            applicableSet.add("specialist_systems");
            applicableSet.add("market_cosmetics_bundles_promos");
            return finalize("Not applicable to this item category.");
        }
    }
}

export function buildCanonicalAcquisitionScopeInventory(
    options?: { baselineArchiveOverride?: BaselineArchiveDoc },
): CanonicalAcquisitionScopeInventory {
    seedInventoryMeta(inventoryMetaJson as InventoryMetaRecord[]);

    const wfcdSync = readJson<{ sourceCommitSha: string }>(path.join(ROOT, "external/warframe-items/raw/.last-sync.json"));
    const peSync = readJson<{ sourceCommitSha: string; syncedAt: string }>(path.join(ROOT, "external/warframe-public-export-plus/raw/.last-sync.json"));

    const rawDatasetsById = new Map<string, Set<string>>();
    const datasetRawIdSets = new Map<string, Set<string>>();
    const recordRawInput = (rawId: string, dataset: string): void => {
        if (!rawId) return;
        let ds = rawDatasetsById.get(rawId);
        if (!ds) {
            ds = new Set<string>();
            rawDatasetsById.set(rawId, ds);
        }
        ds.add(dataset);

        let idSet = datasetRawIdSets.get(dataset);
        if (!idSet) {
            idSet = new Set<string>();
            datasetRawIdSets.set(dataset, idSet);
        }
        idSet.add(rawId);
    };

    // Load Public Export & WFCD reference files (NEVER reading acquisition-routes.v2 or acquisition-route-sources.v2!)
    const rawPeDir = path.join(ROOT, "external/warframe-public-export-plus/raw");
    const dictEn = readJson<Record<string, unknown>>(path.join(rawPeDir, "dict.en.json"));
    const exportRecipes = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportRecipes.json"));
    const exportCustoms = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportCustoms.json"));
    const exportFlavour = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportFlavour.json"));
    const exportResources = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportResources.json"));
    const exportGear = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportGear.json"));
    const exportWarframes = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportWarframes.json"));
    const weaponSourceFiles = ["ExportVirtuals.json", "ExportWeapons.json", "ExportRecipes.json", "dict.en.json"].map(name => ({
        name, text: fs.readFileSync(path.join(rawPeDir, name), "utf8"),
    }));
    const exportWeapons = JSON.parse(weaponSourceFiles[1]!.text) as Record<string, Record<string, unknown>>;
    const exportSentinels = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportSentinels.json"));
    const exportUpgrades = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportUpgrades.json"));
    const exportSyndicates = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportSyndicates.json"));
    const exportArcanes = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportArcanes.json"));
    const exportAvionics = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportAvionics.json"));
    const exportBoosterPacks = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportBoosterPacks.json"));
    const exportBoosters = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportBoosters.json"));

    const exportRelicsOptionalPath = path.join(rawPeDir, "ExportRelics.json");
    const exportRelicsOptional = fs.existsSync(exportRelicsOptionalPath)
        ? readJson<Record<string, Record<string, unknown>>>(exportRelicsOptionalPath)
        : null;

    const wfcdAll = readJson<Array<Record<string, unknown>>>(path.join(ROOT, "external/warframe-items/raw/All.json"));
    const wfcdRelics = readJson<Array<Record<string, unknown>>>(path.join(ROOT, "external/warframe-items/raw/Relics.json"));
    const relicsLean = readJson<Array<{ tier?: string; relicName?: string; state?: string }>>(
        path.join(ROOT, "src/data/_generated/relics-lean.auto.json"),
    );
    const farmingRelics = readJson<Array<{ key: string; tier: string; relicName: string; displayName: string; baseRelicId: string; rewards: Array<{ catalogId: string }> }>>(
        path.join(ROOT, "src/data/_generated/farming-relics.v1.auto.json"),
    );
    const syndicateOfferingIdentities = readJson<Record<string, string>>(
        path.join(ROOT, "src/data/_generated/syndicate-offering-identities.auto.json"),
    );

    const wfcdByPath = new Map<string, Record<string, unknown>>();
    const wfcdParentEquipmentByCompPath = new Map<string, string>();
    for (const row of wfcdAll) {
        const u = typeof row.uniqueName === "string" ? row.uniqueName.trim() : "";
        const parentName = typeof row.name === "string" ? row.name.trim() : "";
        if (u) wfcdByPath.set(u, row);
        if (Array.isArray(row.components)) {
            for (const comp of row.components) {
                if (!comp || typeof comp !== "object") continue;
                const cu = typeof (comp as Record<string, unknown>).uniqueName === "string"
                    ? String((comp as Record<string, unknown>).uniqueName).trim()
                    : "";
                if (!cu) continue;
                if (!wfcdByPath.has(cu)) wfcdByPath.set(cu, comp as Record<string, unknown>);
                if (parentName && !wfcdParentEquipmentByCompPath.has(cu)) {
                    wfcdParentEquipmentByCompPath.set(cu, parentName);
                }
            }
        }
    }

    // Relic reward item IDs for exact relics_prime source-family scoping
    const relicRewardItemIds = new Set<string>([
        "items:/Lotus/Types/Items/MiscItems/Luminous", // Void Traces
        "items:/Lotus/Types/Items/MiscItems/PrimeBucks", // Aya
    ]);
    for (const relic of farmingRelics) {
        for (const rew of relic.rewards ?? []) {
            if (rew.catalogId) relicRewardItemIds.add(getCanonicalCatalogId(rew.catalogId));
        }
    }

    // -----------------------------------------------------------------------
    // 1. Enumerate all 8 dataset families into rawInputIds
    // -----------------------------------------------------------------------

    // (1) Codex Index
    const codexDoc = JSON.parse(
        zlib.gunzipSync(fs.readFileSync(path.join(ROOT, "public/data/codex-index.v1.auto.json.gz"))).toString("utf8"),
    ) as { entries: CodexIndexEntry[] };
    const codexByCid = new Map<string, CodexIndexEntry>();
    for (const c of codexDoc.entries) {
        codexByCid.set(c.cid, c);
        recordRawInput(c.cid, "codex-index.v1");
    }

    // (2) FULL_CATALOG
    for (const rec of Object.values(FULL_CATALOG.recordsById)) {
        recordRawInput(rec.id, "full-catalog");
    }

    // (3) Catalog Search
    const searchEntries = getCatalogSearchEntries();
    const searchPathSet = new Set<string>();
    for (const s of searchEntries) {
        searchPathSet.add(s.id);
        const modCid = `mods:${s.id}` as CatalogId;
        const itemCid = `items:${s.id}` as CatalogId;
        const rawSearchId =
            s.kind === "mod" && FULL_CATALOG.recordsById[modCid]
                ? modCid
                : FULL_CATALOG.recordsById[itemCid]
                    ? itemCid
                    : FULL_CATALOG.recordsById[modCid]
                        ? modCid
                        : `items:${s.id}`;
        recordRawInput(rawSearchId, "catalog-search");
    }

    // (4) PRODUCTION_CRAFTING_RECIPES (outputs, blueprints, nested ingredients)
    const recipeOutputIds = new Set<string>();
    const recipeBlueprintIds = new Set<string>();
    const recipeIngredientIds = new Set<string>();
    for (const rows of Object.values(PRODUCTION_CRAFTING_RECIPES)) {
        for (const recipe of rows) {
            recipeOutputIds.add(recipe.outputItemId);
            recordRawInput(recipe.outputItemId, "production-crafting-recipes");
            for (const bp of recipe.blueprints) {
                recipeBlueprintIds.add(bp.itemId);
                recordRawInput(bp.itemId, "production-crafting-recipes");
            }
            for (const ing of recipe.ingredients) {
                recipeIngredientIds.add(ing.itemId);
                recordRawInput(ing.itemId, "production-crafting-recipes");
            }
        }
    }

    // (5) SYNDICATE_VENDOR_CATALOG & ExportSyndicates.json
    const syndicateOfferedIds = new Set<string>();
    for (const syn of SYNDICATE_VENDOR_CATALOG) {
        recordRawInput(`syndicate:${syn.id}`, "syndicate-vendor-catalog");
        const allOfferings: Array<{ vendorId: string; name: string; catalogId?: string }> = [
            ...(syn.offerings ?? []).map((o) => ({ vendorId: "main", name: o.name, catalogId: o.catalogId })),
            ...(syn.vendors ?? []).flatMap((v) =>
                (v.offerings ?? []).map((o) => ({ vendorId: v.id, name: o.name, catalogId: o.catalogId })),
            ),
        ];
        for (const off of allOfferings) {
            const compositeKey = `${syn.id}::${off.vendorId}::${off.name}`;
            const resolvedId =
                off.catalogId ??
                syndicateOfferingIdentities[compositeKey] ??
                CURATED_SYNDICATE_OFFERING_FALLBACKS[compositeKey];
            if (!resolvedId) {
                throw new Error(`Unresolved SyndicateVendorCatalog offering: ${compositeKey}`);
            }
            syndicateOfferedIds.add(resolvedId);
            recordRawInput(resolvedId, "syndicate-vendor-catalog");
        }
    }

    const storeItemFavourPaths = new Set<string>();
    for (const [synTag, synRaw] of Object.entries(exportSyndicates)) {
        recordRawInput(`export-syndicate:${synTag}`, "public-export:ExportSyndicates");
        const favours = Array.isArray(synRaw.favours) ? (synRaw.favours as Array<Record<string, unknown>>) : [];
        for (const fav of favours) {
            const storeItem = typeof fav.storeItem === "string" ? fav.storeItem.trim() : "";
            if (!storeItem) continue;
            const rawFavourId = `items:${storeItem}`;
            storeItemFavourPaths.add(storeItem);
            syndicateOfferedIds.add(rawFavourId);
            syndicateOfferedIds.add(`items:${storeItem.replace(/^\/Lotus\/StoreItems\//, "/Lotus/")}`);
            syndicateOfferedIds.add(`mods:${storeItem.replace(/^\/Lotus\/StoreItems\//, "/Lotus/")}`);
            recordRawInput(rawFavourId, "public-export:ExportSyndicates");
        }
        const sacrifices = Array.isArray(synRaw.sacrifices) ? (synRaw.sacrifices as Array<Record<string, unknown>>) : [];
        for (const sac of sacrifices) {
            const sacItems = Array.isArray(sac.items) ? (sac.items as Array<Record<string, unknown>>) : [];
            for (const item of sacItems) {
                const itemType = typeof item.ItemType === "string" ? item.ItemType.trim() : "";
                if (itemType) {
                    syndicateOfferedIds.add(`items:${itemType}`);
                    recordRawInput(`items:${itemType}`, "public-export:ExportSyndicates");
                }
            }
        }
    }

    // (6) catalog-entry-inventory.baseline.json (+ fullInventoryArchive)
    const baselineArchive: BaselineArchiveDoc = options?.baselineArchiveOverride ?? (() => {
        const baselineSummary = readJson<{ fullInventoryArchive: string }>(
            path.join(ROOT, "docs/product/evidence/catalog-entry-inventory.baseline.json"),
        );
        return JSON.parse(
            zlib.gunzipSync(fs.readFileSync(path.join(ROOT, baselineSummary.fullInventoryArchive))).toString("utf8"),
        ) as BaselineArchiveDoc;
    })();
    const baselineEntryIds = new Set<string>();
    for (const e of baselineArchive.entries) {
        baselineEntryIds.add(e.canonicalId);
        recordRawInput(e.canonicalId, "catalog-entry-inventory.baseline");
    }
    for (const aliasKey of Object.keys(baselineArchive.reverseAliasToCanonical)) {
        recordRawInput(aliasKey, "catalog-entry-inventory.baseline");
    }
    for (const excl of baselineArchive.excludedNonPlayerRecords) {
        recordRawInput(excl.id, "catalog-entry-inventory.baseline");
    }

    // Decouple blind research scope from runtime release-hold filtering:
    // catalog-entry-inventory.baseline.json tracks playable media surfaces,
    // which intentionally omit quarantined scans and hidden held challenges.
    // Re-register any raw exported scans and held challenges absent from the
    // baseline so Pass B continues auditing them without leaking to runtime.
    const supplementalBaselineEntries: BaselineArchiveEntry[] = [];
    const exportEnemies = readJson<EnemyExport>(path.join(rawPeDir, "ExportEnemies.json"));
    const exportCodex = readJson<CodexExport>(path.join(rawPeDir, "ExportCodex.json"));
    const rawScanIdentities = collectExportedCodexScanIdentities(exportEnemies, exportCodex, {
        excludeUnresolvedReleaseHolds: false,
    });
    for (const [scanPath, meta] of Object.entries(rawScanIdentities)) {
        if (
            baselineEntryIds.has(`enemy:${scanPath}`) ||
            baselineEntryIds.has(`items:${scanPath}`) ||
            baselineEntryIds.has(`scan:${scanPath}`)
        ) {
            continue;
        }
        const cid = `scan:${scanPath}`;
        baselineEntryIds.add(cid);
        recordRawInput(
            cid,
            meta.source === "codex-object" ? "public-export:ExportCodex" : "public-export:ExportEnemies",
        );
        supplementalBaselineEntries.push({
            canonicalId: cid,
            rawPathOrKey: scanPath,
            displayName: scanPath,
            entityKind: "codex_scan",
            category: "codex-object",
            sources: ["PublicExport:Scans"],
            aliases: [scanPath],
        });
    }

    const challengesLean = readJson<Record<string, { uniqueName?: string; name?: string; hidden?: boolean }>>(
        path.join(ROOT, "src/data/_generated/challenges-lean.auto.json"),
    );
    for (const chal of Object.values(challengesLean)) {
        const uniqueName = typeof chal.uniqueName === "string" ? chal.uniqueName.trim() : "";
        const name = typeof chal.name === "string" ? chal.name.trim() : "";
        if (!uniqueName || !name) continue;
        if (chal.hidden && !isRecordUnresolvedReleaseHold(uniqueName)) continue;
        const cid = `challenge:${uniqueName}`;
        if (baselineEntryIds.has(cid)) continue;
        baselineEntryIds.add(cid);
        recordRawInput(cid, "challenges-lean");
        supplementalBaselineEntries.push({
            canonicalId: cid,
            rawPathOrKey: uniqueName,
            displayName: name,
            entityKind: "challenge",
            category: "Challenges",
            sources: ["Challenges"],
            aliases: [uniqueName],
        });
    }
    const effectiveBaselineEntries = supplementalBaselineEntries.length > 0
        ? [...baselineArchive.entries, ...supplementalBaselineEntries]
        : baselineArchive.entries;

    // (7) prereqRegistry.ts
    const prereqReferencedIds = new Set<string>();
    for (const def of PREREQ_REGISTRY) {
        recordRawInput(`prereq:${def.id}`, "prereq-registry");
        for (const cond of def.conditions ?? []) {
            if (cond.type === "item_owned" || cond.type === "resource_owned") {
                prereqReferencedIds.add(cond.catalogId);
                recordRawInput(cond.catalogId, "prereq-registry");
            } else if (cond.type === "item_owned_any") {
                for (const cid of cond.catalogIds) {
                    prereqReferencedIds.add(cid);
                    recordRawInput(cid, "prereq-registry");
                }
            } else if (cond.type === "syndicate_rank") {
                const sid = `syndicate:${cond.syndicateId}`;
                prereqReferencedIds.add(sid);
                recordRawInput(sid, "prereq-registry");
            } else if (cond.type === "planet_unlock") {
                const pid = `starchart:${cond.planetId}`;
                prereqReferencedIds.add(pid);
                recordRawInput(pid, "prereq-registry");
            }
        }
    }

    // (8) External Public Export + Relics
    const baseRelicMap = new Map<string, { tier: string; relicName: string; displayName: string }>();
    for (const r of relicsLean) {
        if (r.state && r.state !== "Intact") continue;
        const tier = String(r.tier ?? "").trim();
        const relicName = String(r.relicName ?? "").trim();
        if (!tier || !relicName) continue;
        const slug = `${tier.toLowerCase()}/${relicName.toLowerCase()}`;
        baseRelicMap.set(slug, { tier, relicName, displayName: `${tier} ${relicName} Relic` });
        recordRawInput(`relic:${slug}`, "relics-catalog");
        recordRawInput(`data:relic/${slug}`, "relics-catalog");
    }
    for (const r of wfcdRelics) {
        const u = typeof r.uniqueName === "string" ? r.uniqueName.trim() : "";
        if (u) recordRawInput(`items:${u}`, "relics-catalog");
        const name = typeof r.name === "string" ? r.name.trim() : "";
        const m = name.match(/^([A-Za-z]+)\s+([A-Za-z0-9]+)\s+Intact$/i);
        if (m) {
            const tier = m[1]!;
            const relicName = m[2]!;
            const slug = `${tier.toLowerCase()}/${relicName.toLowerCase()}`;
            if (!baseRelicMap.has(slug)) {
                baseRelicMap.set(slug, { tier, relicName, displayName: `${tier} ${relicName} Relic` });
            }
            recordRawInput(`relic:${slug}`, "relics-catalog");
            recordRawInput(`data:relic/${slug}`, "relics-catalog");
        }
    }
    if (exportRelicsOptional) {
        for (const pathKey of Object.keys(exportRelicsOptional)) {
            recordRawInput(`items:${pathKey}`, "public-export:ExportRelics");
        }
    }

    const itemExportDatasets: ReadonlyArray<readonly [string, Record<string, Record<string, unknown>>]> = [
        ["public-export:ExportRecipes", exportRecipes],
        ["public-export:ExportCustoms", exportCustoms],
        ["public-export:ExportFlavour", exportFlavour],
        ["public-export:ExportResources", exportResources],
        ["public-export:ExportGear", exportGear],
        ["public-export:ExportWarframes", exportWarframes],
        ["public-export:ExportWeapons", exportWeapons],
        ["public-export:ExportSentinels", exportSentinels],
        ["public-export:ExportBoosterPacks", exportBoosterPacks],
        ["public-export:ExportBoosters", exportBoosters],
    ];
    for (const [datasetName, mapObj] of itemExportDatasets) {
        for (const pathKey of Object.keys(mapObj)) {
            recordRawInput(`items:${pathKey}`, datasetName);
        }
    }

    // ExportRecipes resultType & ingredients
    const exportRecipeResultTypeByBp = new Map<string, string>();
    const exportRecipeBpPathsByOutput = new Map<string, string[]>();
    for (const [bpPath, recObj] of Object.entries(exportRecipes)) {
        const resultType = typeof recObj.resultType === "string" ? recObj.resultType.trim() : "";
        if (resultType) {
            exportRecipeResultTypeByBp.set(bpPath, resultType);
            const list = exportRecipeBpPathsByOutput.get(resultType) ?? [];
            list.push(bpPath);
            exportRecipeBpPathsByOutput.set(resultType, list);
            if (resultType.includes("/Abilities/") || /\/PowersuitAbilities\/Helminth.+Ability$/.test(resultType)) {
                recordRawInput(`ability:${resultType}`, "public-export:ExportRecipes");
            } else {
                recordRawInput(`items:${resultType}`, "public-export:ExportRecipes");
            }
        }
        const ings = Array.isArray(recObj.ingredients) ? (recObj.ingredients as Array<Record<string, unknown>>) : [];
        for (const ing of ings) {
            const it = typeof ing.ItemType === "string" ? ing.ItemType.trim() : "";
            if (it) recordRawInput(`items:${it}`, "public-export:ExportRecipes");
        }
    }

    // ExportWarframes abilities
    const warframeParentByAbilityPath = new Map<string, string>();
    const exportAbilityMetaByPath = new Map<string, { name: string; parentWarframeName: string | null }>();
    for (const [wfPath, wfObj] of Object.entries(exportWarframes)) {
        const wfName =
            FULL_CATALOG.recordsById[`items:${wfPath}` as CatalogId]?.displayName ??
            resolveLocalizedString(wfObj.name, dictEn) ??
            humanizeLeaf(wfPath);
        const abilities = Array.isArray(wfObj.abilities) ? (wfObj.abilities as Array<Record<string, unknown>>) : [];
        for (const ab of abilities) {
            const abPath = String(ab.abilityUniqueName ?? ab.uniqueName ?? "").trim();
            if (!abPath) continue;
            const abName = resolveLocalizedString(ab.abilityName ?? ab.name, dictEn) ?? humanizeLeaf(abPath);
            warframeParentByAbilityPath.set(abPath, wfName);
            exportAbilityMetaByPath.set(abPath, { name: abName, parentWarframeName: wfName });
            recordRawInput(`ability:${abPath}`, "public-export:ExportWarframes");
        }
    }

    // ExportAbilities.json (for Helminth abilities referenced by ExportRecipes)
    const exportAbilitiesFile = readJson<Record<string, Record<string, unknown>>>(path.join(rawPeDir, "ExportAbilities.json"));
    for (const [abPath, abObj] of Object.entries(exportAbilitiesFile)) {
        if (!exportAbilityMetaByPath.has(abPath)) {
            const abName = resolveLocalizedString(abObj.abilityName ?? abObj.name, dictEn) ?? humanizeLeaf(abPath);
            exportAbilityMetaByPath.set(abPath, { name: abName, parentWarframeName: "Helminth" });
        }
    }

    // ExportUpgrades, ExportArcanes, ExportAvionics
    for (const pathKey of Object.keys(exportUpgrades)) {
        const rawId = pathKey.includes("/Randomized/") ? `rivens:${pathKey}` : `mods:${pathKey}`;
        recordRawInput(rawId, "public-export:ExportUpgrades");
    }
    for (const pathKey of Object.keys(exportArcanes)) {
        recordRawInput(`items:${pathKey}`, "public-export:ExportArcanes");
    }
    for (const pathKey of Object.keys(exportAvionics)) {
        recordRawInput(`mods:${pathKey}`, "public-export:ExportAvionics");
    }

    // -----------------------------------------------------------------------
    // 2. Partition all rawInputIds into canonicalEntries, aliases, excludedInternal
    // -----------------------------------------------------------------------

    const canonicalMap = new Map<string, CanonicalEntryRecord>();
    const aliasesMap = new Map<string, CanonicalAliasRecord>();
    const excludedMap = new Map<string, ExcludedInternalRecord>();
    const extraLocalizedNamesByCanonical = new Map<string, Set<string>>();

    const addLocalizedName = (cid: string, candidateName: string | null | undefined): void => {
        if (!candidateName) return;
        const trimmed = candidateName.trim();
        if (!trimmed || trimmed.startsWith("/Lotus/") || /^Untranslated/i.test(trimmed)) return;
        let set = extraLocalizedNamesByCanonical.get(cid);
        if (!set) {
            set = new Set<string>();
            extraLocalizedNamesByCanonical.set(cid, set);
        }
        set.add(trimmed);
    };

    const registerAlias = (
        aliasId: string,
        canonicalId: string,
        aliasKind: CanonicalAliasRecord["aliasKind"],
        reason: string,
    ): void => {
        if (aliasId === canonicalId) return;
        const ds = [...(rawDatasetsById.get(aliasId) ?? ["derived"])].sort();
        aliasesMap.set(aliasId, {
            aliasId,
            canonicalId,
            aliasKind,
            reason,
            sourceDatasets: ds,
        });
    };

    const weaponBaseProofs = new Map<string, ProviderEvidenceRecord>();
    const weaponBaseReview = buildPassBReleaseCorroboration({ identities: [], publicExport: { ...peSync, files: weaponSourceFiles } });
    for (const gamePath of Object.keys(JSON.parse(weaponSourceFiles[0]!.text))) {
        const info = getNonPlayableRecordInfo(gamePath);
        if (info?.label !== "Internal Weapon Base Class") continue;
        const canonicalId = `items:${gamePath}`;
        const proof = weaponBaseReview.find({ canonicalId, gamePath, displayName: info.label });
        if (proof.kind !== "internal_engine_record" || wfcdByPath.has(gamePath)) {
            throw new Error(`Weapon base exclusion must be reviewed against the current exports: ${gamePath}`);
        }
        weaponBaseProofs.set(gamePath, proof.record);
        recordRawInput(canonicalId, "public-export:ExportVirtuals");
    }

    let reviewNonPlayableExclusion: PassBNonPlayableEvidenceLookup | undefined;
    const registerExclusion = (
        id: string,
        gamePath: string,
        displayName: string,
        entityKind: CanonicalEntityKind,
        category: string,
        ruleId: string,
        customExplanation?: string,
    ): void => {
        const ds = [...(rawDatasetsById.get(id) ?? ["derived"])].sort();
        const heldId = isRecordUnresolvedReleaseHold(id);
        const held = heldId || isRecordUnresolvedReleaseHold(gamePath);
        // An excluded alias can have the target's path here. Do not let that
        // obscure an explicit hold or a separate registry entry on the raw ID.
        const declared = getNonPlayableRecordInfo(id) ?? getNonPlayableRecordInfo(gamePath);
        gamePath = heldId ? id.slice(id.indexOf(":") + 1) : declared?.path ?? gamePath;
        displayName ||= gamePath;
        let sourceProof: ProviderEvidenceRecord | null = null;
        if (declared && !held) {
            sourceProof = weaponBaseProofs.get(gamePath) ?? null;
            if (!sourceProof) {
                reviewNonPlayableExclusion ??= loadPassBNonPlayableEvidence(ROOT, loadOnlineAcquisitionCorpus());
                sourceProof = reviewNonPlayableExclusion({ canonicalId: id, gamePath, displayName }, declared);
            }
            ruleId = declared.status === "unreleased_unverified" ? "unreleased_non_playable" : declared.status;
            customExplanation = `${declared.reason} (${declared.evidenceLabel}: ${declared.evidenceUrl})`;
        }
        if (held || (declared && !sourceProof)) {
            // A policy label is not a proof of non-release. Keep the record in
            // the blind research inventory without asserting a playable UI surface.
            const scopeDecision = "acquisition_bearing" as const;
            const fam = computeApplicableSourceFamilies({
                canonicalId: id, entityKind, category, subcategory: category, gamePath, displayName, scopeDecision,
                isRelicRewardItem: relicRewardItemIds.has(id), isPrimeRelated: /\bPrime\b/.test(displayName),
                hasCraftingOrConversion: Boolean(exportRecipes[gamePath]) || entityKind === "mod" || entityKind === "arcane",
                isRequiemMod: entityKind === "mod" && /\/Immortal\//.test(gamePath),
            });
            canonicalMap.set(id, {
                canonicalId: id, gamePath, displayName, entityKind, category, subcategory: category,
                tradable: "not_applicable", aliases: [], aliasIds: [], localizedNames: [], scopeDecision, uiSurfaces: [],
                applicableSourceFamilies: fam.applicable,
                inapplicableSourceFamilyReasons: fam.inapplicableReasons,
                wikiCandidateTitles: buildWikiCandidateTitles({ displayName, entityKind, category, subcategory: category, gamePath }),
                sourceDatasets: ds,
            });
            return;
        }
        const meta = EXCLUSION_RULE_DESCRIPTIONS[ruleId] ?? EXCLUSION_RULE_DESCRIPTIONS.internal_farming_record!;
        excludedMap.set(id, {
            id,
            gamePath,
            displayName,
            entityKind,
            category: category || "Internal",
            scopeDecision: "excluded_internal",
            exclusionEvidence: {
                ruleId,
                pathOrFlagRule: meta.pathOrFlagRule,
                explanation: customExplanation ?? meta.explanation,
                sourceDatasets: ds,
                ...(sourceProof && { sourceProof }),
            },
        });
    };

    // Index non-item baseline entities first (enemy, scan, ability, challenge, syndicate, quest, starchart, focus, currency)
    const baselineByCid = new Map<string, BaselineArchiveEntry>();
    const enemyByPath = new Map<string, string>();
    const questByPath = new Map<string, string>();
    const challengeByPath = new Map<string, string>();

    for (const b of effectiveBaselineEntries) {
        baselineByCid.set(b.canonicalId, b);
        if (b.entityKind === "enemy") enemyByPath.set(b.rawPathOrKey, b.canonicalId);
        if (b.entityKind === "quest") questByPath.set(b.rawPathOrKey, b.canonicalId);
        if (b.entityKind === "challenge") challengeByPath.set(b.rawPathOrKey, b.canonicalId);
    }

    // Helper: determine tradable status for items/mods/arcanes
    const determineTradable = (
        cid: string,
        pathStr: string,
        entityKind: CanonicalEntityKind,
        displayName: string,
    ): TradableClassification => {
        if (
            entityKind === "ability" ||
            entityKind === "challenge" ||
            entityKind === "codex_scan" ||
            entityKind === "enemy" ||
            entityKind === "focus_school" ||
            entityKind === "modset" ||
            entityKind === "prereq" ||
            entityKind === "quest" ||
            entityKind === "star_chart_body" ||
            entityKind === "syndicate"
        ) {
            return "not_applicable";
        }
        if (entityKind === "currency") {
            return cid === "currency:platinum" ? "tradable" : "untradable";
        }
        if (entityKind === "relic_base" || entityKind === "riven_template") {
            return "tradable";
        }

        // Check Public Export authoritative tradable booleans first
        const peItem =
            exportRecipes[pathStr] ??
            exportWeapons[pathStr] ??
            exportUpgrades[pathStr] ??
            exportCustoms[pathStr];
        const wfcdItem = wfcdByPath.get(pathStr);

        // Crafted Warframe / Archwing / Necramech / Sentinel components (*ChassisComponent, *HelmetComponent, *SystemsComponent)
        // are NEVER directly tradable in Warframe (only their Blueprints are tradable for Prime sets).
        if (
            entityKind === "item" &&
            /(?:Chassis|Helmet|Systems)Component$/.test(pathStr) &&
            !pathStr.includes("/WeaponParts/")
        ) {
            const bps = exportRecipeBpPathsByOutput.get(pathStr) ?? [];
            const anyBpTradable = bps.some((bp) => exportRecipes[bp]?.tradable === true);
            return anyBpTradable ? "part_or_bp_only" : "untradable";
        }

        const directTradable =
            typeof peItem?.tradable === "boolean"
                ? peItem.tradable
                : entityKind === "arcane"
                    ? true
                    : typeof wfcdItem?.tradable === "boolean"
                        ? wfcdItem.tradable
                        : false;

        if (directTradable) return "tradable";

        // Check if a built equipment item has tradable blueprints or tradable Prime/invasion weapon parts
        const prodRecipes = PRODUCTION_CRAFTING_RECIPES[cid] ?? [];
        const hasTradablePartOrBp = prodRecipes.some(
            (r) =>
                r.blueprints.some((bp) => {
                    const bpPath = bp.itemId.replace(/^items:/, "");
                    return exportRecipes[bpPath]?.tradable === true || wfcdByPath.get(bpPath)?.tradable === true;
                }) ||
                r.ingredients.some((ing) => {
                    const ingPath = ing.itemId.replace(/^items:/, "");
                    if (/\/MiscItems\//.test(ingPath)) return false;
                    if (/(?:Chassis|Helmet|Systems)Component$/.test(ingPath)) {
                        const subBps = exportRecipeBpPathsByOutput.get(ingPath) ?? [];
                        return subBps.some((bp) => exportRecipes[bp]?.tradable === true);
                    }
                    return wfcdByPath.get(ingPath)?.tradable === true;
                }),
        );
        if (hasTradablePartOrBp) return "part_or_bp_only";

        if (/\bPrime\b/i.test(displayName) && !/\b(?:Skin|Helmet|Armor|Syandana|Glyph|Sigil|Noggle|Scene|Ephemera|Adornments)\b/i.test(displayName)) {
            const comps = Array.isArray(wfcdItem?.components) ? (wfcdItem.components as Array<Record<string, unknown>>) : [];
            if (comps.some((c) => c.tradable === true)) return "part_or_bp_only";
        }

        return "untradable";
    };

    // Helper: resolve clean displayName (fixing the 280 generic "Chassis Blueprint" / "Geode Chassis Blueprint" cases via ExportRecipes.resultType)
    const resolveCleanDisplayName = (cid: string, pathStr: string, rawDisplayName: string): string => {
        const codexEntry = codexByCid.get(cid);
        const resultType = exportRecipeResultTypeByBp.get(pathStr);
        if (resultType) {
            const resultRec = FULL_CATALOG.recordsById[`items:${resultType}` as CatalogId];
            const resultCodex = codexByCid.get(`items:${resultType}`);
            const bestResultName = resultCodex?.name ?? (resultRec?.isDisplayable ? resultRec.displayName : null);
            if (bestResultName && !GENERIC_SLOT_BP_RE.test(bestResultName)) {
                const expectedBpName = /\bBlueprint$/i.test(bestResultName) ? bestResultName : `${bestResultName} Blueprint`;
                const codexHasInternalStem =
                    codexEntry &&
                    bestResultName.split(" ")[0] !== codexEntry.name.split(" ")[0] &&
                    pathStr.toLowerCase().includes(codexEntry.name.split(" ")[0]!.toLowerCase());
                if (GENERIC_SLOT_BP_RE.test(rawDisplayName) || /^Untranslated recipe:/i.test(rawDisplayName) || codexHasInternalStem) {
                    addLocalizedName(cid, rawDisplayName);
                    if (codexEntry?.name) addLocalizedName(cid, codexEntry.name);
                    return expectedBpName;
                }
            }
        }
        if (cid === "items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA") {
            return "Fass Residue";
        }
        if (codexEntry?.name) {
            if (rawDisplayName && rawDisplayName !== codexEntry.name) {
                addLocalizedName(cid, rawDisplayName);
            }
            return codexEntry.name;
        }
        return rawDisplayName;
    };

    // Helper: compute UI surfaces for an entry
    const computeUiSurfaces = (args: {
        cid: string;
        pathStr: string;
        entityKind: CanonicalEntityKind;
        category: string;
        codexEntry?: CodexIndexEntry;
        catalogRec?: CatalogRecordBase;
    }): UiSurfaceId[] => {
        const set = new Set<UiSurfaceId>();
        const { cid, pathStr, entityKind, category, codexEntry, catalogRec } = args;

        if (codexEntry) set.add("codex");
        if (catalogRec?.isInventoryItem && !EXCLUDED_INVENTORY_PATHS.has(pathStr)) set.add("inventory");
        if (entityKind === "mod" || entityKind === "modset" || entityKind === "riven_template") set.add("mods");
        if (entityKind === "arcane") set.add("arcanes");

        const { isRelicProjection } = extractRelicProjectionMeta(pathStr);
        const isPrime = codexEntry?.primeState === 1 || /\bPrime\b/.test(catalogRec?.displayName ?? "");
        if (
            entityKind === "relic_base" ||
            isRelicProjection ||
            isPrime ||
            relicRewardItemIds.has(cid) ||
            cid === "currency:regal-aya"
        ) {
            set.add("relics");
        }

        if (searchPathSet.has(pathStr)) set.add("search");
        if (
            searchPathSet.has(pathStr) ||
            Boolean(codexEntry) ||
            Boolean(catalogRec?.isInventoryItem) ||
            entityKind === "mod" ||
            entityKind === "arcane" ||
            recipeOutputIds.has(cid) ||
            recipeBlueprintIds.has(cid) ||
            recipeIngredientIds.has(cid)
        ) {
            set.add("dossier");
        }

        if (
            codexEntry?.goalEligible ||
            catalogRec?.isInventoryItem ||
            entityKind === "mod" ||
            entityKind === "arcane" ||
            entityKind === "relic_base"
        ) {
            set.add("goals");
        }

        if (
            recipeOutputIds.has(cid) ||
            recipeBlueprintIds.has(cid) ||
            recipeIngredientIds.has(cid) ||
            catalogRec?.isInventoryItem ||
            entityKind === "mod" ||
            entityKind === "arcane" ||
            entityKind === "relic_base" ||
            entityKind === "currency"
        ) {
            set.add("requirements");
        }

        const catLower = category.toLowerCase();
        const isMasteryEquipment =
            codexEntry?.ownMode === "equipment_mastery" ||
            (entityKind === "item" &&
                (catLower === "warframes" || catLower === "weapons" || catLower === "companions" || catLower === "vehicles") &&
                !/\bBlueprint$/i.test(catalogRec?.displayName ?? ""));
        if (isMasteryEquipment) set.add("mastery");

        if (entityKind === "syndicate" || syndicateOfferedIds.has(cid)) set.add("syndicates");
        if (entityKind === "prereq" || entityKind === "quest" || prereqReferencedIds.has(cid)) set.add("prereqs");
        if (entityKind === "star_chart_body") set.add("starchart");
        if (entityKind === "challenge") set.add("challenges");

        if (
            entityKind === "enemy" ||
            entityKind === "codex_scan" ||
            entityKind === "ability" ||
            entityKind === "focus_school" ||
            entityKind === "syndicate" ||
            entityKind === "challenge" ||
            isMasteryEquipment ||
            catLower === "honoria" ||
            pathStr.includes("/Titles/")
        ) {
            set.add("profile");
        }

        if (
            entityKind === "mod" ||
            entityKind === "modset" ||
            entityKind === "arcane" ||
            entityKind === "riven_template" ||
            (entityKind === "item" && catLower === "weapons" && !/\bBlueprint$/i.test(catalogRec?.displayName ?? ""))
        ) {
            set.add("build_planner");
        }

        return UI_SURFACES.filter((s) => set.has(s));
    };

    // -----------------------------------------------------------------------
    // Step 2A: Non-FULL_CATALOG canonical domains (relic, enemy, scan, ability, challenge, syndicate, quest, starchart, focus, currency, prereq)
    // -----------------------------------------------------------------------

    // Base Relics: canonicalId = `relic:<era>/<code>`, reverse alias = `data:relic/<era>/<code>`
    for (const [slug, meta] of baseRelicMap.entries()) {
        const canonicalId = `relic:${slug}`;
        const legacyDataId = `data:relic/${slug}`;
        registerAlias(
            legacyDataId,
            canonicalId,
            "relic_data_source_id",
            "Source-catalog Relic identifier mapped to canonical relic:<era>/<code> identity.",
        );
        const fam = computeApplicableSourceFamilies({
            canonicalId,
            entityKind: "relic_base",
            category: "Relics",
            subcategory: `${meta.tier} Relic`,
            gamePath: slug,
            displayName: meta.displayName,
            scopeDecision: "acquisition_bearing",
            isRelicRewardItem: false,
            isPrimeRelated: true,
            hasCraftingOrConversion: false,
            isRequiemMod: false,
        });
        const ds = new Set<string>([
            ...(rawDatasetsById.get(canonicalId) ?? []),
            ...(rawDatasetsById.get(legacyDataId) ?? []),
        ]);
        canonicalMap.set(canonicalId, {
            canonicalId,
            gamePath: slug,
            displayName: meta.displayName,
            entityKind: "relic_base",
            category: "Relics",
            subcategory: `${meta.tier} Relic`,
            tradable: "tradable",
            aliases: [],
            aliasIds: [],
            localizedNames: [],
            scopeDecision: "acquisition_bearing",
            uiSurfaces: computeUiSurfaces({ cid: canonicalId, pathStr: slug, entityKind: "relic_base", category: "Relics" }),
            applicableSourceFamilies: fam.applicable,
            inapplicableSourceFamilyReasons: fam.inapplicableReasons,
            wikiCandidateTitles: buildWikiCandidateTitles({
                displayName: meta.displayName,
                entityKind: "relic_base",
                category: "Relics",
                subcategory: `${meta.tier} Relic`,
                gamePath: slug,
            }),
            sourceDatasets: [...ds].sort(),
        });
    }

    // Baseline non-item entities (enemy, scan, ability, challenge, syndicate, quest, starchart, focus, currency)
    for (const b of effectiveBaselineEntries) {
        if (
            b.entityKind === "item" ||
            b.entityKind === "mod" ||
            b.entityKind === "arcane" ||
            b.entityKind === "modset" ||
            b.entityKind === "riven_template" ||
            b.entityKind === "relic_base"
        ) {
            continue;
        }

        if (b.entityKind === "codex_scan" && getNonPlayableRecordInfo(b.rawPathOrKey)) {
            registerExclusion(b.canonicalId, b.rawPathOrKey, b.displayName, "codex_scan", b.category, "internal_engine_record");
            continue;
        }

        // `currency:judgement-points` represents the exact same player token as `items:/Lotus/Types/Items/MiscItems/KelaArenaToken`
        if (b.canonicalId === "currency:judgement-points") {
            registerAlias(
                "currency:judgement-points",
                "items:/Lotus/Types/Items/MiscItems/KelaArenaToken",
                "currency_item_counterpart",
                "Route-cost/prerequisite currency token for Judgement Points resolved to canonical inventory item KelaArenaToken.",
            );
            continue;
        }

        const entityKind = b.entityKind as CanonicalEntityKind;
        const displayName =
            entityKind === "syndicate" ? getSyndicateDisplayName(b.rawPathOrKey) : b.displayName;
        const isInherentAbility =
            entityKind === "ability" && !b.rawPathOrKey.includes("/PowersuitAbilities/Helminth");
        const isStarterPlanet = b.canonicalId === "starchart:planet:earth";
        const scopeDecision: Exclude<CanonicalScopeDecision, "excluded_internal"> =
            isInherentAbility || isStarterPlanet ? "inherent_or_base" : "acquisition_bearing";

        const inherentRationale = isInherentAbility
            ? "Innate Warframe/vehicle ability unlocked automatically when equipping its parent Warframe or vehicle."
            : isStarterPlanet
                ? "Starter planet accessible immediately upon beginning Vor's Prize on a new Warframe account."
                : undefined;

        const parentWf = entityKind === "ability" ? warframeParentByAbilityPath.get(b.rawPathOrKey) ?? null : null;
        const subcategory =
            entityKind === "star_chart_body"
                ? b.category
                : entityKind === "codex_scan"
                    ? b.category
                    : entityKind === "ability" && parentWf
                        ? `${parentWf} Ability`
                        : b.category;

        const fam = computeApplicableSourceFamilies({
            canonicalId: b.canonicalId,
            entityKind,
            category: b.category,
            subcategory,
            gamePath: b.rawPathOrKey,
            displayName,
            scopeDecision,
            isRelicRewardItem: false,
            isPrimeRelated: false,
            hasCraftingOrConversion: entityKind === "quest",
            isRequiemMod: false,
        });

        canonicalMap.set(b.canonicalId, {
            canonicalId: b.canonicalId,
            gamePath: b.rawPathOrKey,
            displayName,
            entityKind,
            category: b.category,
            subcategory,
            tradable: determineTradable(b.canonicalId, b.rawPathOrKey, entityKind, displayName),
            aliases: [],
            aliasIds: [],
            localizedNames: entityKind === "syndicate" && b.displayName !== displayName ? [b.displayName] : [],
            scopeDecision,
            ...(inherentRationale ? { inherentRationale } : {}),
            uiSurfaces: computeUiSurfaces({
                cid: b.canonicalId,
                pathStr: b.rawPathOrKey,
                entityKind,
                category: b.category,
            }),
            applicableSourceFamilies: fam.applicable,
            inapplicableSourceFamilyReasons: fam.inapplicableReasons,
            wikiCandidateTitles: buildWikiCandidateTitles({
                displayName,
                entityKind,
                category: b.category,
                subcategory,
                gamePath: b.rawPathOrKey,
                parentEquipmentName: parentWf,
            }),
            sourceDatasets: [...(rawDatasetsById.get(b.canonicalId) ?? ["catalog-entry-inventory.baseline"])].sort(),
        });
    }

    // Additional abilities from ExportWarframes / ExportRecipes (Archwing, Necramech, Helminth abilities not in WFCD Warframes.json)
    for (const [abPath, meta] of exportAbilityMetaByPath.entries()) {
        const cid = `ability:${abPath}`;
        if (canonicalMap.has(cid) || !rawDatasetsById.has(cid)) continue;
        const isHelminth = abPath.includes("/PowersuitAbilities/Helminth");
        const scopeDecision: Exclude<CanonicalScopeDecision, "excluded_internal"> = isHelminth
            ? "acquisition_bearing"
            : "inherent_or_base";
        const subcategory = meta.parentWarframeName ? `${meta.parentWarframeName} Ability` : "Abilities";
        const fam = computeApplicableSourceFamilies({
            canonicalId: cid,
            entityKind: "ability",
            category: "Abilities",
            subcategory,
            gamePath: abPath,
            displayName: meta.name,
            scopeDecision,
            isRelicRewardItem: false,
            isPrimeRelated: false,
            hasCraftingOrConversion: false,
            isRequiemMod: false,
        });
        canonicalMap.set(cid, {
            canonicalId: cid,
            gamePath: abPath,
            displayName: meta.name,
            entityKind: "ability",
            category: "Abilities",
            subcategory,
            tradable: "not_applicable",
            aliases: [],
            aliasIds: [],
            localizedNames: [],
            scopeDecision,
            ...(scopeDecision === "inherent_or_base"
                ? {
                      inherentRationale:
                          "Innate Archwing/Necramech/Warframe ability granted automatically when equipping its parent vehicle or suit.",
                  }
                : {}),
            uiSurfaces: ["profile"],
            applicableSourceFamilies: fam.applicable,
            inapplicableSourceFamilyReasons: fam.inapplicableReasons,
            wikiCandidateTitles: buildWikiCandidateTitles({
                displayName: meta.name,
                entityKind: "ability",
                category: "Abilities",
                subcategory,
                gamePath: abPath,
                parentEquipmentName: meta.parentWarframeName,
            }),
            sourceDatasets: [...(rawDatasetsById.get(cid) ?? [])].sort(),
        });
    }

    // ExportSyndicates raw syndicate tags -> alias to canonical `syndicate:*`
    for (const synTag of Object.keys(exportSyndicates)) {
        const rawTagId = `export-syndicate:${synTag}`;
        const targetSyndId = mapExportSyndicateTag(synTag);
        registerAlias(
            rawTagId,
            targetSyndId,
            "export_syndicate_tag",
            `Public Export ExportSyndicates.json syndicate tag ${synTag} mapped to ${targetSyndId}.`,
        );
    }

    // PrereqRegistry entries -> `prereq:<id>`
    for (const def of PREREQ_REGISTRY as PrereqDef[]) {
        const cid = `prereq:${def.id}`;
        const isStarter = def.prerequisites.length === 0 && (def.conditions ?? []).length === 0 && def.id === "quest_vors_prize";
        const scopeDecision: Exclude<CanonicalScopeDecision, "excluded_internal"> = isStarter
            ? "inherent_or_base"
            : "acquisition_bearing";
        const fam = computeApplicableSourceFamilies({
            canonicalId: cid,
            entityKind: "prereq",
            category: def.category,
            subcategory: def.category,
            gamePath: def.id,
            displayName: def.label,
            scopeDecision,
            isRelicRewardItem: false,
            isPrimeRelated: false,
            hasCraftingOrConversion: def.category === "Segments" || def.category === "Necramech" || def.category === "Railjack",
            isRequiemMod: false,
        });
        canonicalMap.set(cid, {
            canonicalId: cid,
            gamePath: def.id,
            displayName: def.label,
            entityKind: "prereq",
            category: def.category,
            subcategory: def.category,
            tradable: "not_applicable",
            aliases: [],
            aliasIds: [],
            localizedNames: [],
            scopeDecision,
            ...(isStarter
                ? { inherentRationale: "Opening tutorial quest unlocked automatically upon starting Warframe." }
                : {}),
            uiSurfaces: ["prereqs"],
            applicableSourceFamilies: fam.applicable,
            inapplicableSourceFamilyReasons: fam.inapplicableReasons,
            wikiCandidateTitles: buildWikiCandidateTitles({
                displayName: def.label,
                entityKind: "prereq",
                category: def.category,
                subcategory: def.category,
                gamePath: def.id,
            }),
            sourceDatasets: [...(rawDatasetsById.get(cid) ?? ["prereq-registry"])].sort(),
        });
    }

    // -----------------------------------------------------------------------
    // Step 2B: FULL_CATALOG records (items, mods, modsets, rivens)
    // -----------------------------------------------------------------------
    const lithAlternateSet = new Set(LITH_G12_PAIRS.map((p) => p.alternate));
    for (const gamePath of weaponBaseProofs.keys()) {
        const id = `items:${gamePath}` as CatalogId;
        const record = FULL_CATALOG.recordsById[id];
        registerExclusion(id, gamePath, record?.displayName ?? "Internal Weapon Base Class", "item", record?.categories[0] ?? "Weapons", "internal_engine_record");
    }

    for (const rec of Object.values(FULL_CATALOG.recordsById)) {
        const id = String(rec.id);
        const pathStr = rec.path;
        if (excludedMap.has(id)) continue;

        // 1. Lith G12 alternate projection paths -> alias to primary
        if (lithAlternateSet.has(id)) {
            const targetId = getCanonicalCatalogId(id);
            registerAlias(
                id,
                targetId,
                "lith_g12_pair",
                "Alternate Lith G12 Void Projection path sharing exact reward table and stock with primary Lith G12 identity.",
            );
            continue;
        }

        // 2. Explicit displayAliasOf duplicates
        if (rec.displayAliasOf) {
            const targetId = getCanonicalCatalogId(id);
            registerAlias(
                id,
                targetId,
                "display_alias_duplicate",
                `Catalog displayAliasOf duplicate mapped to canonical ${targetId}.`,
            );
            continue;
        }

        // 3. Enemy, Quest, and visible Challenge mirrors in FULL_CATALOG (`items:<path>` -> `enemy:<path>` / `quest:<path>` / `challenge:<path>`)
        if (rec.source === "items") {
            const enemyCid = enemyByPath.get(pathStr);
            if (enemyCid) {
                registerAlias(
                    id,
                    enemyCid,
                    "catalog_entity_mirror",
                    `WFCD All.json Enemy entry in FULL_CATALOG mapped to canonical ${enemyCid}.`,
                );
                continue;
            }
            const questCid = questByPath.get(pathStr);
            if (questCid) {
                registerAlias(
                    id,
                    questCid,
                    "catalog_entity_mirror",
                    `WFCD All.json Quest entry in FULL_CATALOG mapped to canonical ${questCid}.`,
                );
                continue;
            }
            const chalCid = challengeByPath.get(pathStr);
            if (chalCid) {
                registerAlias(
                    id,
                    chalCid,
                    "catalog_entity_mirror",
                    `WFCD All.json Challenge entry in FULL_CATALOG mapped to canonical ${chalCid}.`,
                );
                continue;
            }
        }

        const isArcane = isArcaneCatalogRecord(pathStr, rec.categories);
        const entityKind: CanonicalEntityKind =
            rec.source === "rivens"
                ? "riven_template"
                : rec.source === "modsets"
                    ? "modset"
                    : isArcane
                        ? "arcane"
                        : rec.source === "mods"
                            ? "mod"
                            : "item";

        // 4. items:<path> <-> mods:<path> counterpart deduplication (unless target counterpart is excluded)
        if (isArcane && rec.source === "mods" && FULL_CATALOG.recordsById[`items:${pathStr}` as CatalogId]) {
            registerAlias(
                id,
                `items:${pathStr}`,
                "items_mods_counterpart",
                "Arcane mods:* mirror mapped to canonical items:* Arcane identity.",
            );
            continue;
        }
        if (!isArcane && rec.source === "items" && FULL_CATALOG.recordsById[`mods:${pathStr}` as CatalogId]) {
            const modCounterpartId = `mods:${pathStr}`;
            const modRec = FULL_CATALOG.recordsById[modCounterpartId as CatalogId]!;
            // Keep counterpart resolution exact and let the canonical mod's
            // registry proof determine whether both mirrors can be excluded.
            const modExcl = getNonPlayableRecordInfo(pathStr) || isRecordUnresolvedReleaseHold(pathStr)
                ? null : !modRec.isDisplayable ? "non_displayable"
                    : classifyExclusionReason(modCounterpartId, pathStr, modRec.displayName, undefined, modRec.categories);
            if (!modExcl) {
                registerAlias(
                    id,
                    modCounterpartId,
                    "items_mods_counterpart",
                    "Mod items:* mirror mapped to canonical mods:* Mod identity.",
                );
                continue;
            }
            // Both mirrors represent an internal non-collectible mod record
            registerExclusion(id, pathStr, rec.displayName, "mod", "Mods", modExcl);
            continue;
        }

        // The exact ExportWeapons parent is the collectible Zaw strike. The
        // Conclave projection only carries its presentation, not its own reward.
        const conclaveStrike = CONCLAVE_STRIKE_VARIANTS.get(id);
        if (conclaveStrike) {
            registerAlias(id, conclaveStrike.redirectTargetId, "catalog_entity_mirror", `${conclaveStrike.reason} (${conclaveStrike.wikiUrl})`);
            continue;
        }

        // 5. Redirected wrappers (Adversary blueprint wrappers, Resource reward wrappers, StoreItem wrappers)
        const adversaryWrapper = getAdversaryBlueprintWrapperInfo(id);
        const resourceRewardTarget = getResourceRewardInventoryId(id);
        const storeWrapperTarget = STORE_WRAPPER_REDIRECTS[id];

        if (adversaryWrapper || resourceRewardTarget || storeWrapperTarget) {
            const redirectTargetId =
                adversaryWrapper?.parentWeaponId ??
                resourceRewardTarget ??
                storeWrapperTarget!.targetId;
            const targetDisplayName =
                redirectTargetId === "currency:endo"
                    ? "Endo"
                    : TIMED_BOOSTER_EFFECTS.find((b) => `items:${b.path}` === redirectTargetId)?.label ??
                      FULL_CATALOG.recordsById[redirectTargetId as CatalogId]?.displayName ??
                      null;
            const redirectExplanation =
                adversaryWrapper?.rationale ??
                (resourceRewardTarget
                    ? `Quest or Junction reward bundle wrapper that directly grants canonical ${targetDisplayName ?? "resource"} into player inventory.`
                    : storeWrapperTarget!.explanation);
            const cleanName = adversaryWrapper
                ? `${adversaryWrapper.weaponName} Blueprint (Delivery Wrapper)`
                : storeWrapperTarget && targetDisplayName
                    ? `${targetDisplayName} (Store Delivery Wrapper)`
                    : resourceRewardTarget && targetDisplayName
                        ? `${targetDisplayName} (${humanizeLeaf(pathStr)})`
                        : resolveCleanDisplayName(id, pathStr, rec.displayName);
            const category = "wrappers";
            const fam = computeApplicableSourceFamilies({
                canonicalId: id,
                entityKind,
                category,
                subcategory: "Delivery Wrapper",
                gamePath: pathStr,
                displayName: cleanName,
                scopeDecision: "redirected_wrapper",
                isRelicRewardItem: false,
                isPrimeRelated: false,
                hasCraftingOrConversion: false,
                isRequiemMod: false,
            });
            canonicalMap.set(id, {
                canonicalId: id,
                gamePath: pathStr,
                displayName: cleanName,
                entityKind,
                category,
                subcategory: "Delivery Wrapper",
                tradable: "not_applicable",
                aliases: [],
                aliasIds: [],
                localizedNames: rec.displayName !== cleanName ? [rec.displayName] : [],
                scopeDecision: "redirected_wrapper",
                redirectTargetId,
                redirectExplanation,
                uiSurfaces: computeUiSurfaces({ cid: id, pathStr, entityKind, category, catalogRec: rec }),
                applicableSourceFamilies: fam.applicable,
                inapplicableSourceFamilyReasons: fam.inapplicableReasons,
                wikiCandidateTitles: buildWikiCandidateTitles({
                    displayName: adversaryWrapper?.weaponName ?? cleanName,
                    entityKind,
                    category,
                    subcategory: "Delivery Wrapper",
                    gamePath: pathStr,
                }),
                sourceDatasets: [...(rawDatasetsById.get(id) ?? ["full-catalog"])].sort(),
            });
            continue;
        }

        // 6. Player-acquirable timed booster effects, slot unlockers, Focus Lenses & Legendary Core (kept as acquisition_bearing even though outside Codex timeline!)
        const isTimedBooster = TIMED_BOOSTER_EFFECT_IDS.includes(id as never);
        const isSlotUnlocker =
            pathStr === "/Lotus/Types/Items/MiscItems/CustomizationSlotUnlocker" ||
            pathStr === "/Lotus/Types/Items/MiscItems/ModSlotUnlocker";
        const isLegendaryCore = id === "items:/Lotus/StoreItems/Upgrades/Mods/Fusers/LegendaryModFuser";
        const isFocusLensItem =
            rec.source === "items" &&
            /^\/Lotus\/Upgrades\/Focus\/(?:Attack|Defense|Power|Tactic|Ward)Lens(?:Greater|Ostron|Lua)?$/.test(pathStr);

        // 6b. Drop declared non-playable records from research only with pinned proof.
        if (getNonPlayableRecordInfo(pathStr)) {
            registerExclusion(id, pathStr, rec.displayName, entityKind, rec.categories[0] ?? "Internal", "internal_engine_record");
            continue;
        }

        // 6c. Unreferenced Tau placeholder mod record with unresolved |ARMOUR|/|STACKS|/|DURATION| tokens
        //     (distinct from Cephalon Simaris's released Health Conversion at /Lotus/Upgrades/Mods/Warframe/HealthPickupGivesArmourMod)
        if (pathStr === "/Lotus/Upgrades/Tau/HealthPickupGivesArmourMax") {
            registerExclusion(
                id,
                pathStr,
                rec.displayName,
                entityKind,
                rec.categories[0] ?? "Mods",
                "internal_engine_record",
                "Unreferenced Tau placeholder copy of Health Conversion with unresolved |ARMOUR|/|STACKS|/|DURATION| localization tokens and Unairu polarity in ExportUpgrades.json; distinct from released Health Conversion (/Lotus/Upgrades/Mods/Warframe/HealthPickupGivesArmourMod).",
            );
            continue;
        }

        // 7. Internal exclusions. A release hold must remain in research scope
        // even when the released-only Codex omits its exact record.
        if (
            !isRecordUnresolvedReleaseHold(pathStr) &&
            !codexByCid.has(id) &&
            !isTimedBooster &&
            !isSlotUnlocker &&
            !isFocusLensItem &&
            !isLegendaryCore &&
            rec.source !== "rivens" &&
            rec.source !== "modsets"
        ) {
            const exclReason = !rec.isDisplayable
                ? "non_displayable"
                : classifyExclusionReason(id, pathStr, rec.displayName, undefined, rec.categories);
            if (exclReason) {
                const mappedRule = exclReason === "store_wrapper" ? "store_wrapper_unmapped" : exclReason;
                registerExclusion(id, pathStr, rec.displayName, entityKind, rec.categories[0] ?? "Internal", mappedRule);
                continue;
            }
        }

        // 8. Canonical legitimate entry (acquisition_bearing or inherent_or_base)
        const codexEntry = codexByCid.get(id);
        const boosterMeta = TIMED_BOOSTER_EFFECTS.find((b) => `items:${b.path}` === id);
        const focusLensCleanName = isFocusLensItem
            ? resolveLocalizedString(exportUpgrades[pathStr]?.name ?? exportResources[pathStr]?.name, dictEn) ??
              rec.displayName.replace(/^(?:Eidolon|Greater)\s+(?:Madurai|Vazarin|Zenurik|Naramon|Unairu)\s+Lens\s+/, "")
            : null;
        if (focusLensCleanName && focusLensCleanName !== rec.displayName) {
            addLocalizedName(id, rec.displayName);
        }
        const modsetCleanName =
            entityKind === "modset"
                ? resolveLocalizedString(exportUpgrades[pathStr]?.name, dictEn) ??
                  `${humanizeLeaf(pathStr).replace(/\s+Set\s+Mod$/i, "")} Mod Set`
                : null;
        if (modsetCleanName && modsetCleanName !== rec.displayName) {
            addLocalizedName(id, rec.displayName);
        }
        const cleanDisplayName =
            boosterMeta?.label ??
            focusLensCleanName ??
            modsetCleanName ??
            resolveCleanDisplayName(id, pathStr, rec.displayName);

        const peCustom = exportCustoms[pathStr];
        const isDefaultInnateCosmetic =
            peCustom?.alwaysAvailable === true && peCustom?.excludeFromMarket === true;
        const isInternalArcaneListener = /\/CosmeticEnhancers\/.*Listener$/i.test(pathStr);
        const isExplicitStarterOrAltForm =
            pathStr === "/Lotus/Powersuits/SiriusOrion/OrionSuit"
            || pathStr === "/Lotus/Types/Items/Ships/DefaultShip"
            || pathStr === "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingChassis"
            || pathStr === "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingGrip";
        const isInherent =
            isInherentFarmingRecord(id)
            || isExplicitStarterOrAltForm
            || isDefaultInnateCosmetic
            || isInternalArcaneListener;
        const scopeDecision: Exclude<CanonicalScopeDecision, "excluded_internal"> = isInherent
            ? "inherent_or_base"
            : "acquisition_bearing";

        const customUnlockReq = typeof peCustom?.requirement === "string" ? peCustom.requirement.trim() : "";
        const inherentRationale = (isInherentFarmingRecord(id) || isExplicitStarterOrAltForm)
            ? "Inherent starter item or alternate Warframe form automatically available with account or parent Warframe."
            : isInternalArcaneListener
                ? "Internal runtime ability-trigger listener script attached when its parent Arcane activates; not an obtainable item."
                : isDefaultInnateCosmetic
                    ? customUnlockReq
                        ? `Default Warframe animation set equipped innately on its parent Warframe (ExportCustoms alwaysAvailable=true, excludeFromMarket=true); cross-Warframe unlock is tracked separately as items:${customUnlockReq}.`
                        : "Default innate cosmetic/helmet/skin/armor automatically equipped with its parent Warframe, Archwing, or Operator (ExportCustoms alwaysAvailable=true, excludeFromMarket=true)."
                    : undefined;

        const category =
            codexEntry?.cat ??
            (isTimedBooster || isSlotUnlocker
                ? "gear"
                : isFocusLensItem
                    ? "components"
                    : isLegendaryCore
                        ? "mods"
                        : entityKind === "modset"
                            ? "modsets"
                            : entityKind === "riven_template"
                                ? "rivens"
                                : rec.categories[0] ?? "Misc");
        const subcategory =
            codexEntry?.subcat ??
            (isTimedBooster
                ? "Booster"
                : isSlotUnlocker
                    ? "Slot Unlocker"
                    : entityKind === "riven_template"
                        ? "Riven Mod"
                        : entityKind === "modset"
                            ? "Mod Set"
                            : rec.categories[1] ?? rec.categories[0] ?? "Item");

        const isPrimeRelated =
            codexEntry?.primeState === 1 ||
            /\bPrime\b/.test(cleanDisplayName) ||
            extractRelicProjectionMeta(pathStr).isPrimeRelated;
        const hasCraftingOrConversion =
            recipeOutputIds.has(id) ||
            Boolean(exportRecipes[pathStr]) ||
            exportRecipeBpPathsByOutput.has(pathStr) ||
            pathStr.includes("/Fish/") ||
            pathStr.includes("/Gems/") ||
            entityKind === "mod" ||
            entityKind === "arcane";
        const isRequiemMod = entityKind === "mod" && /\/Immortal\//.test(pathStr);

        const fam = computeApplicableSourceFamilies({
            canonicalId: id,
            entityKind,
            category,
            subcategory,
            gamePath: pathStr,
            displayName: cleanDisplayName,
            scopeDecision,
            isRelicRewardItem: relicRewardItemIds.has(id),
            isPrimeRelated,
            hasCraftingOrConversion,
            isRequiemMod,
        });

        canonicalMap.set(id, {
            canonicalId: id,
            gamePath: pathStr,
            displayName: cleanDisplayName,
            entityKind,
            category,
            subcategory,
            tradable: determineTradable(id, pathStr, entityKind, cleanDisplayName),
            aliases: [],
            aliasIds: [],
            localizedNames: [],
            scopeDecision,
            ...(inherentRationale ? { inherentRationale } : {}),
            uiSurfaces: computeUiSurfaces({ cid: id, pathStr, entityKind, category, codexEntry, catalogRec: rec }),
            applicableSourceFamilies: fam.applicable,
            inapplicableSourceFamilyReasons: fam.inapplicableReasons,
            wikiCandidateTitles: buildWikiCandidateTitles({
                displayName: cleanDisplayName,
                entityKind,
                category,
                subcategory,
                gamePath: pathStr,
                parentEquipmentName: wfcdParentEquipmentByCompPath.get(pathStr) ?? null,
            }),
            sourceDatasets: [...(rawDatasetsById.get(id) ?? ["full-catalog"])].sort(),
        });
    }

    // -----------------------------------------------------------------------
    // Step 2C: Remaining Public Export & Syndicate raw IDs not in FULL_CATALOG
    // Pass 1: non-`/Lotus/StoreItems/` records (BoosterPacks, Boosters, Syndicate packages, Mote Amp, etc.)
    // Pass 2: `/Lotus/StoreItems/...` syndicate favour paths so their stripped targets exist first.
    // -----------------------------------------------------------------------
    const remainingRawIds = [...rawDatasetsById.keys()].filter(
        (rawId) => !canonicalMap.has(rawId) && !aliasesMap.has(rawId) && !excludedMap.has(rawId),
    );
    const orderedRemainingRawIds = [
        ...remainingRawIds.filter((rawId) => !rawId.startsWith("items:/Lotus/StoreItems/")),
        ...remainingRawIds.filter((rawId) => rawId.startsWith("items:/Lotus/StoreItems/")),
    ];

    for (const rawId of orderedRemainingRawIds) {
        if (canonicalMap.has(rawId) || aliasesMap.has(rawId) || excludedMap.has(rawId)) {
            continue;
        }

        // Handle `/Lotus/StoreItems/...` syndicate favour paths by resolving to their stripped `/Lotus/...` canonical target
        if (rawId.startsWith("items:/Lotus/StoreItems/")) {
            const storePath = rawId.slice("items:".length);
            const strippedPath = storePath.replace(/^\/Lotus\/StoreItems\//, "/Lotus/");
            const targetItemCid = `items:${strippedPath}`;
            const targetModCid = `mods:${strippedPath}`;

            if (canonicalMap.has(targetItemCid)) {
                registerAlias(
                    rawId,
                    targetItemCid,
                    "store_item_favour_path",
                    `ExportSyndicates StoreItem path ${storePath} mapped to canonical ${targetItemCid}.`,
                );
                continue;
            }
            if (canonicalMap.has(targetModCid)) {
                registerAlias(
                    rawId,
                    targetModCid,
                    "store_item_favour_path",
                    `ExportSyndicates StoreItem path ${storePath} mapped to canonical ${targetModCid}.`,
                );
                continue;
            }
            const viaExistingAlias = aliasesMap.get(targetItemCid)?.canonicalId ?? aliasesMap.get(targetModCid)?.canonicalId;
            if (viaExistingAlias && canonicalMap.has(viaExistingAlias)) {
                registerAlias(
                    rawId,
                    viaExistingAlias,
                    "store_item_favour_path",
                    `ExportSyndicates StoreItem path ${storePath} mapped via counterpart to canonical ${viaExistingAlias}.`,
                );
                continue;
            }
            // If stripped target is a known synthetic package or redirect wrapper not yet registered
            if (SYNTHETIC_PACKAGE_LABELS[strippedPath] && !canonicalMap.has(targetItemCid)) {
                const pkgMeta = SYNTHETIC_PACKAGE_LABELS[strippedPath]!;
                const fam = computeApplicableSourceFamilies({
                    canonicalId: rawId,
                    entityKind: "item",
                    category: pkgMeta.category,
                    subcategory: pkgMeta.subcategory,
                    gamePath: strippedPath,
                    displayName: pkgMeta.name,
                    scopeDecision: "acquisition_bearing",
                    isRelicRewardItem: false,
                    isPrimeRelated: false,
                    hasCraftingOrConversion: false,
                    isRequiemMod: false,
                });
                canonicalMap.set(rawId, {
                    canonicalId: rawId,
                    gamePath: strippedPath,
                    displayName: pkgMeta.name,
                    entityKind: "item",
                    category: pkgMeta.category,
                    subcategory: pkgMeta.subcategory,
                    tradable: "untradable",
                    aliases: [],
                    aliasIds: [],
                    localizedNames: [],
                    scopeDecision: "acquisition_bearing",
                    uiSurfaces: ["syndicates"],
                    applicableSourceFamilies: fam.applicable,
                    inapplicableSourceFamilyReasons: fam.inapplicableReasons,
                    wikiCandidateTitles: buildWikiCandidateTitles({
                        displayName: pkgMeta.name,
                        entityKind: "item",
                        category: pkgMeta.category,
                        subcategory: pkgMeta.subcategory,
                        gamePath: strippedPath,
                    }),
                    sourceDatasets: [...(rawDatasetsById.get(rawId) ?? [])].sort(),
                });
                continue;
            }
        }

        if (rawId.startsWith("items:")) {
            const pathStr = rawId.slice("items:".length);

            // Check explicit StoreWrapper redirects (e.g. SingleSentinelRandomArtifact, BoosterStoreItems)
            const storeRedirect = STORE_WRAPPER_REDIRECTS[rawId];
            if (storeRedirect && canonicalMap.has(storeRedirect.targetId)) {
                const peRec = exportBoosterPacks[pathStr] ?? exportBoosters[pathStr];
                const label = resolveLocalizedString(peRec?.name, dictEn) ?? humanizeLeaf(pathStr);
                const fam = computeApplicableSourceFamilies({
                    canonicalId: rawId,
                    entityKind: "item",
                    category: "wrappers",
                    subcategory: "Delivery Wrapper",
                    gamePath: pathStr,
                    displayName: label,
                    scopeDecision: "redirected_wrapper",
                    isRelicRewardItem: false,
                    isPrimeRelated: false,
                    hasCraftingOrConversion: false,
                    isRequiemMod: false,
                });
                canonicalMap.set(rawId, {
                    canonicalId: rawId,
                    gamePath: pathStr,
                    displayName: label,
                    entityKind: "item",
                    category: "wrappers",
                    subcategory: "Delivery Wrapper",
                    tradable: "not_applicable",
                    aliases: [],
                    aliasIds: [],
                    localizedNames: [],
                    scopeDecision: "redirected_wrapper",
                    redirectTargetId: storeRedirect.targetId,
                    redirectExplanation: storeRedirect.explanation,
                    uiSurfaces: syndicateOfferedIds.has(rawId) ? ["syndicates"] : [],
                    applicableSourceFamilies: fam.applicable,
                    inapplicableSourceFamilyReasons: fam.inapplicableReasons,
                    wikiCandidateTitles: buildWikiCandidateTitles({
                        displayName: label,
                        entityKind: "item",
                        category: "wrappers",
                        subcategory: "Delivery Wrapper",
                        gamePath: pathStr,
                    }),
                    sourceDatasets: [...(rawDatasetsById.get(rawId) ?? [])].sort(),
                });
                continue;
            }

            // BoosterPacks (Relic Pack, Peely Pak, Void Surplus, Arcane Collections, Mod Packs)
            const boosterPack = exportBoosterPacks[pathStr];
            if (boosterPack) {
                const packName = resolveLocalizedString(boosterPack.name, dictEn) ?? humanizeLeaf(pathStr);
                // Internal fixed/free auto-open script variants of Peely Pak, ModFuserResult, or Daily Tribute random relic roll container
                if (/Fixed$|Free$|ModFuserResult$|LoginRewardRandomProjection$/.test(pathStr)) {
                    registerExclusion(
                        rawId,
                        pathStr,
                        packName,
                        "item",
                        "BoosterPacks",
                        "internal_farming_record",
                    );
                    continue;
                }
                const fam = computeApplicableSourceFamilies({
                    canonicalId: rawId,
                    entityKind: "item",
                    category: "packs",
                    subcategory: "Booster Pack",
                    gamePath: pathStr,
                    displayName: packName,
                    scopeDecision: "acquisition_bearing",
                    isRelicRewardItem: false,
                    isPrimeRelated: /Projection|Relic/i.test(pathStr),
                    hasCraftingOrConversion: false,
                    isRequiemMod: false,
                });
                canonicalMap.set(rawId, {
                    canonicalId: rawId,
                    gamePath: pathStr,
                    displayName: packName,
                    entityKind: "item",
                    category: "packs",
                    subcategory: "Booster Pack",
                    tradable: "untradable",
                    aliases: [],
                    aliasIds: [],
                    localizedNames: [],
                    scopeDecision: "acquisition_bearing",
                    uiSurfaces: syndicateOfferedIds.has(rawId) ? ["syndicates", "requirements"] : ["requirements"],
                    applicableSourceFamilies: fam.applicable,
                    inapplicableSourceFamilyReasons: fam.inapplicableReasons,
                    wikiCandidateTitles: buildWikiCandidateTitles({
                        displayName: packName,
                        entityKind: "item",
                        category: "packs",
                        subcategory: "Booster Pack",
                        gamePath: pathStr,
                    }),
                    sourceDatasets: [...(rawDatasetsById.get(rawId) ?? [])].sort(),
                });
                continue;
            }

            // ExportBoosters (Relay Blessings & unmapped StoreItem boosters)
            const boosterObj = exportBoosters[pathStr];
            if (boosterObj) {
                const bName = resolveLocalizedString(boosterObj.name, dictEn) ?? humanizeLeaf(pathStr);
                if (/BlessingStoreItem$/i.test(pathStr)) {
                    const fam = computeApplicableSourceFamilies({
                        canonicalId: rawId,
                        entityKind: "item",
                        category: "gear",
                        subcategory: "True Master Blessing",
                        gamePath: pathStr,
                        displayName: bName,
                        scopeDecision: "acquisition_bearing",
                        isRelicRewardItem: false,
                        isPrimeRelated: false,
                        hasCraftingOrConversion: false,
                        isRequiemMod: false,
                    });
                    canonicalMap.set(rawId, {
                        canonicalId: rawId,
                        gamePath: pathStr,
                        displayName: bName,
                        entityKind: "item",
                        category: "gear",
                        subcategory: "True Master Blessing",
                        tradable: "not_applicable",
                        aliases: [],
                        aliasIds: [],
                        localizedNames: [],
                        scopeDecision: "acquisition_bearing",
                        uiSurfaces: ["starchart"],
                        applicableSourceFamilies: fam.applicable,
                        inapplicableSourceFamilyReasons: fam.inapplicableReasons,
                        wikiCandidateTitles: [bName, "True Master's Font", "Relay"],
                        sourceDatasets: [...(rawDatasetsById.get(rawId) ?? [])].sort(),
                    });
                    continue;
                }
                registerExclusion(rawId, pathStr, bName, "item", "Boosters", "store_wrapper_unmapped");
                continue;
            }

            // Syndicate packages, Armor Sets, Loadout Slot, Zariman Portrait
            const pkgMeta = SYNTHETIC_PACKAGE_LABELS[pathStr];
            if (pkgMeta) {
                const fam = computeApplicableSourceFamilies({
                    canonicalId: rawId,
                    entityKind: "item",
                    category: pkgMeta.category,
                    subcategory: pkgMeta.subcategory,
                    gamePath: pathStr,
                    displayName: pkgMeta.name,
                    scopeDecision: "acquisition_bearing",
                    isRelicRewardItem: false,
                    isPrimeRelated: false,
                    hasCraftingOrConversion: false,
                    isRequiemMod: false,
                });
                canonicalMap.set(rawId, {
                    canonicalId: rawId,
                    gamePath: pathStr,
                    displayName: pkgMeta.name,
                    entityKind: "item",
                    category: pkgMeta.category,
                    subcategory: pkgMeta.subcategory,
                    tradable: pathStr.includes("SyndicateArmorPack") ? "tradable" : "untradable",
                    aliases: [],
                    aliasIds: [],
                    localizedNames: [],
                    scopeDecision: "acquisition_bearing",
                    uiSurfaces: syndicateOfferedIds.has(rawId) ? ["syndicates"] : [],
                    applicableSourceFamilies: fam.applicable,
                    inapplicableSourceFamilyReasons: fam.inapplicableReasons,
                    wikiCandidateTitles: buildWikiCandidateTitles({
                        displayName: pkgMeta.name,
                        entityKind: "item",
                        category: pkgMeta.category,
                        subcategory: pkgMeta.subcategory,
                        gamePath: pathStr,
                    }),
                    sourceDatasets: [...(rawDatasetsById.get(rawId) ?? [])].sort(),
                });
                continue;
            }

            // Remaining unmapped ExportRecipes resultTypes / Export items (e.g. OperatorTrainingAmpWeapon, ImprintedTraitPrint)
            if (pathStr === "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon") {
                const fam = computeApplicableSourceFamilies({
                    canonicalId: rawId,
                    entityKind: "item",
                    category: "weapons",
                    subcategory: "Amp",
                    gamePath: pathStr,
                    displayName: "Mote Amp",
                    scopeDecision: "acquisition_bearing",
                    isRelicRewardItem: false,
                    isPrimeRelated: false,
                    hasCraftingOrConversion: true,
                    isRequiemMod: false,
                });
                canonicalMap.set(rawId, {
                    canonicalId: rawId,
                    gamePath: pathStr,
                    displayName: "Mote Amp",
                    entityKind: "item",
                    category: "weapons",
                    subcategory: "Amp",
                    tradable: "untradable",
                    aliases: [],
                    aliasIds: [],
                    localizedNames: [],
                    scopeDecision: "acquisition_bearing",
                    uiSurfaces: ["mastery", "syndicates"],
                    applicableSourceFamilies: fam.applicable,
                    inapplicableSourceFamilyReasons: fam.inapplicableReasons,
                    wikiCandidateTitles: ["Mote Amp", "Mote Prism", "Amp"],
                    sourceDatasets: [...(rawDatasetsById.get(rawId) ?? [])].sort(),
                });
                continue;
            }

            const peAny =
                exportCustoms[pathStr] ??
                exportFlavour[pathStr] ??
                exportResources[pathStr] ??
                exportGear[pathStr] ??
                exportWarframes[pathStr] ??
                exportWeapons[pathStr] ??
                exportSentinels[pathStr] ??
                exportRecipes[pathStr];
            const fallbackLabel = resolveLocalizedString(peAny?.name, dictEn) ?? humanizeLeaf(pathStr);
            const rawFallbackExcl =
                getAbilityOverrideResult(rawId, { data: { ProductCategory: "Recipes", resultItemType: peAny?.resultType } })
                    ? "helminth_ability_override_script"
                    : classifyExclusionReason(rawId, pathStr, fallbackLabel, undefined, []) ?? "internal_engine_base_or_quest_wrapper";
            const fallbackExcl = rawFallbackExcl === "store_wrapper" ? "store_wrapper_unmapped" : rawFallbackExcl;
            registerExclusion(
                rawId,
                pathStr,
                fallbackLabel,
                "item",
                "Internal",
                fallbackExcl,
            );
            continue;
        }

        if (rawId.startsWith("mods:")) {
            const pathStr = rawId.slice("mods:".length);
            const itemMirror = `items:${pathStr}`;
            if (canonicalMap.has(itemMirror)) {
                registerAlias(
                    rawId,
                    itemMirror,
                    "items_mods_counterpart",
                    `Upgrade mods:* path mapped to canonical ${itemMirror}.`,
                );
                continue;
            }
            const upg = exportUpgrades[pathStr] ?? exportAvionics[pathStr];
            const upgName = resolveLocalizedString(upg?.name, dictEn) ?? humanizeLeaf(pathStr);
            const excl = classifyExclusionReason(rawId, pathStr, upgName, "Mods", ["Mods"]) ?? "internal_untranslated";
            registerExclusion(
                rawId,
                pathStr,
                upgName,
                "mod",
                "Mods",
                excl,
            );
            continue;
        }

        if (rawId.startsWith("rivens:")) {
            const pathStr = rawId.slice("rivens:".length);
            const upg = exportUpgrades[pathStr];
            const upgName = resolveLocalizedString(upg?.name, dictEn) ?? humanizeLeaf(pathStr);
            registerExclusion(rawId, pathStr, upgName, "riven_template", "Rivens", "internal_untranslated");
            continue;
        }

        // Any baseline non-FULL_CATALOG entry (e.g. `arcane:*`, `item:*`, `mod:*` from baseline CatalogSearch if present)
        const baseColon = rawId.indexOf(":");
        if (baseColon > 0) {
            const pathPart = rawId.slice(baseColon + 1);
            const candidateTargets = [`items:${pathPart}`, `mods:${pathPart}`, `enemy:${pathPart}`, `quest:${pathPart}`];
            const hit = candidateTargets.find((c) => canonicalMap.has(c));
            if (hit) {
                registerAlias(rawId, hit, "catalog_entity_mirror", `Baseline ${rawId} mapped to canonical ${hit}.`);
                continue;
            }
            const viaExcl = candidateTargets.find((c) => excludedMap.has(c));
            if (viaExcl) {
                const orig = excludedMap.get(viaExcl)!;
                registerExclusion(
                    rawId,
                    orig.gamePath,
                    orig.displayName,
                    orig.entityKind,
                    orig.category,
                    orig.exclusionEvidence.ruleId,
                    orig.exclusionEvidence.explanation,
                );
                continue;
            }
        }

        throw new Error(`Unhandled raw input ID during scope partitioning: ${rawId}`);
    }

    // -----------------------------------------------------------------------
    // Step 3: Reconcile any aliases whose target landed in excludedMap, and attach reverse aliases + localized names
    // -----------------------------------------------------------------------
    for (const [aliasId, aliasRec] of [...aliasesMap.entries()]) {
        // Resolve transitive aliases (e.g. a displayAlias pointing to an items: mirror that aliased to mods:)
        let resolvedTarget = aliasRec.canonicalId;
        const visited = new Set<string>([aliasId]);
        while (aliasesMap.has(resolvedTarget) && !visited.has(resolvedTarget)) {
            visited.add(resolvedTarget);
            resolvedTarget = aliasesMap.get(resolvedTarget)!.canonicalId;
        }
        if (resolvedTarget !== aliasRec.canonicalId) {
            aliasesMap.set(aliasId, { ...aliasRec, canonicalId: resolvedTarget });
        }

        if (!canonicalMap.has(resolvedTarget)) {
            const exclTarget = excludedMap.get(resolvedTarget);
            aliasesMap.delete(aliasId);
            if (exclTarget) {
                registerExclusion(
                    aliasId,
                    exclTarget.gamePath,
                    exclTarget.displayName,
                    exclTarget.entityKind,
                    exclTarget.category,
                    exclTarget.exclusionEvidence.ruleId,
                    exclTarget.exclusionEvidence.explanation,
                );
            } else {
                throw new Error(`Alias ${aliasId} points to missing canonical target ${resolvedTarget}`);
            }
        }
    }

    // Attach reverse aliasIds, localizedNames, and merged sourceDatasets onto each CanonicalEntryRecord
    for (const aliasRec of aliasesMap.values()) {
        const entry = canonicalMap.get(aliasRec.canonicalId);
        if (!entry) continue;
        entry.aliasIds.push(aliasRec.aliasId);
        const mergedDs = new Set([...entry.sourceDatasets, ...aliasRec.sourceDatasets]);
        entry.sourceDatasets = [...mergedDs].sort();
    }

    for (const entry of canonicalMap.values()) {
        // Collect distinct localized/legacy names from dict.en.json and WFCD All.json
        const pathStr = entry.gamePath;
        const wfcdRec = wfcdByPath.get(pathStr);
        if (typeof wfcdRec?.name === "string") addLocalizedName(entry.canonicalId, wfcdRec.name);
        const peAny =
            exportCustoms[pathStr] ??
            exportFlavour[pathStr] ??
            exportResources[pathStr] ??
            exportGear[pathStr] ??
            exportWarframes[pathStr] ??
            exportWeapons[pathStr] ??
            exportSentinels[pathStr] ??
            exportUpgrades[pathStr] ??
            exportArcanes[pathStr] ??
            exportAvionics[pathStr];
        const peLocalized = resolveLocalizedString(peAny?.name, dictEn);
        if (peLocalized) addLocalizedName(entry.canonicalId, peLocalized);

        const extraNames = extraLocalizedNamesByCanonical.get(entry.canonicalId);
        const allLocalized = new Set<string>(entry.localizedNames);
        if (extraNames) {
            for (const n of extraNames) {
                if (n !== entry.displayName && !GENERIC_SLOT_BP_RE.test(n)) {
                    allLocalized.add(n);
                } else if (n !== entry.displayName && entry.canonicalId.includes("WarframeRecipes/Geode")) {
                    allLocalized.add(n);
                }
            }
        }

        entry.aliasIds.sort((a, b) => a.localeCompare(b));
        entry.localizedNames = [...allLocalized].sort((a, b) => a.localeCompare(b));
        entry.aliases = [...new Set([...entry.aliasIds, ...entry.localizedNames])];
    }

    const rawInputIds = [...rawDatasetsById.keys()].sort((a, b) => a.localeCompare(b));
    const rawInputCountByDataset: Record<string, number> = {};
    for (const dsKey of [...datasetRawIdSets.keys()].sort((a, b) => a.localeCompare(b))) {
        rawInputCountByDataset[dsKey] = datasetRawIdSets.get(dsKey)!.size;
    }

    const canonicalEntries = [...canonicalMap.values()].sort((a, b) => a.canonicalId.localeCompare(b.canonicalId));
    const aliasesObj: Record<string, CanonicalAliasRecord> = {};
    for (const key of [...aliasesMap.keys()].sort((a, b) => a.localeCompare(b))) {
        aliasesObj[key] = aliasesMap.get(key)!;
    }
    const excludedInternal = [...excludedMap.values()].sort((a, b) => a.id.localeCompare(b.id));

    return {
        schemaVersion: 1,
        upstreamCommits: {
            warframeItems: wfcdSync.sourceCommitSha,
            publicExportPlus: peSync.sourceCommitSha,
        },
        rawInputIds,
        rawInputCountByDataset,
        canonicalEntries,
        aliases: aliasesObj,
        excludedInternal,
    };
}

export function validateCanonicalAcquisitionScopeAccounting(inventory: CanonicalAcquisitionScopeInventory): {
    unaccountedIds: string[];
    duplicateIds: string[];
    orphanOutputIds: string[];
    brokenAliases: string[];
    brokenRedirects: string[];
    invalidPrefixes: string[];
    missingExclusionEvidence: string[];
} {
    const canonicalSet = new Set<string>();
    const aliasSet = new Set<string>();
    const excludedSet = new Set<string>();
    const duplicateIds: string[] = [];

    for (const entry of inventory.canonicalEntries) {
        if (canonicalSet.has(entry.canonicalId)) duplicateIds.push(entry.canonicalId);
        canonicalSet.add(entry.canonicalId);
    }
    for (const aliasId of Object.keys(inventory.aliases)) {
        if (canonicalSet.has(aliasId) || aliasSet.has(aliasId)) duplicateIds.push(aliasId);
        aliasSet.add(aliasId);
    }
    for (const excl of inventory.excludedInternal) {
        if (canonicalSet.has(excl.id) || aliasSet.has(excl.id) || excludedSet.has(excl.id)) {
            duplicateIds.push(excl.id);
        }
        excludedSet.add(excl.id);
    }

    const rawSet = new Set(inventory.rawInputIds);
    const unaccountedIds: string[] = [];
    for (const rawId of inventory.rawInputIds) {
        const count =
            (canonicalSet.has(rawId) ? 1 : 0) +
            (aliasSet.has(rawId) ? 1 : 0) +
            (excludedSet.has(rawId) ? 1 : 0);
        if (count === 0) unaccountedIds.push(rawId);
        if (count > 1 && !duplicateIds.includes(rawId)) duplicateIds.push(rawId);
    }

    const orphanOutputIds: string[] = [];
    for (const id of [...canonicalSet, ...aliasSet, ...excludedSet]) {
        if (!rawSet.has(id)) orphanOutputIds.push(id);
    }

    const brokenAliases: string[] = [];
    for (const [aliasId, rec] of Object.entries(inventory.aliases)) {
        if (!canonicalSet.has(rec.canonicalId)) {
            brokenAliases.push(`${aliasId} -> ${rec.canonicalId}`);
        }
    }

    const canonicalById = new Map(inventory.canonicalEntries.map((e) => [e.canonicalId, e]));
    const brokenRedirects: string[] = [];
    const invalidPrefixes: string[] = [];
    for (const entry of inventory.canonicalEntries) {
        if (!CANONICAL_ID_PREFIXES.some((prefix) => entry.canonicalId.startsWith(prefix))) {
            invalidPrefixes.push(entry.canonicalId);
        }
        if (entry.scopeDecision === "redirected_wrapper") {
            const target = entry.redirectTargetId ? canonicalById.get(entry.redirectTargetId) : undefined;
            if (
                !entry.redirectTargetId ||
                !target ||
                target.scopeDecision === "redirected_wrapper" ||
                !entry.redirectExplanation ||
                entry.redirectExplanation.trim().length < 10
            ) {
                brokenRedirects.push(`${entry.canonicalId} -> ${String(entry.redirectTargetId)}`);
            }
        }
    }

    const missingExclusionEvidence: string[] = [];
    for (const excl of inventory.excludedInternal) {
        if (
            excl.scopeDecision !== "excluded_internal" ||
            isRecordUnresolvedReleaseHold(excl.id) || isRecordUnresolvedReleaseHold(excl.gamePath) ||
            ((getNonPlayableRecordInfo(excl.id) || getNonPlayableRecordInfo(excl.gamePath)) && !excl.exclusionEvidence?.sourceProof) ||
            !excl.exclusionEvidence?.ruleId ||
            !excl.exclusionEvidence?.pathOrFlagRule ||
            !excl.exclusionEvidence?.explanation ||
            excl.exclusionEvidence.sourceDatasets.length === 0
        ) {
            missingExclusionEvidence.push(excl.id);
        }
    }

    return {
        unaccountedIds,
        duplicateIds,
        orphanOutputIds,
        brokenAliases,
        brokenRedirects,
        invalidPrefixes,
        missingExclusionEvidence,
    };
}

export function buildAcquisitionScopeSummary(
    inventory: CanonicalAcquisitionScopeInventory,
    inventoryJsonBytes: Buffer,
): AcquisitionScopeSummary {
    const validation = validateCanonicalAcquisitionScopeAccounting(inventory);
    if (
        validation.unaccountedIds.length > 0 ||
        validation.duplicateIds.length > 0 ||
        validation.orphanOutputIds.length > 0 ||
        validation.brokenAliases.length > 0 ||
        validation.brokenRedirects.length > 0 ||
        validation.invalidPrefixes.length > 0 ||
        validation.missingExclusionEvidence.length > 0
    ) {
        throw new Error(
            `Canonical acquisition scope validation failed: ${JSON.stringify({
                unaccounted: validation.unaccountedIds.slice(0, 10),
                duplicates: validation.duplicateIds.slice(0, 10),
                orphans: validation.orphanOutputIds.slice(0, 10),
                brokenAliases: validation.brokenAliases.slice(0, 10),
                brokenRedirects: validation.brokenRedirects.slice(0, 10),
                invalidPrefixes: validation.invalidPrefixes.slice(0, 10),
                missingExclusionEvidence: validation.missingExclusionEvidence.slice(0, 10),
            })}`,
        );
    }

    const byEntityKind: Record<string, number> = {};
    const allRecordsByEntityKind: Record<string, number> = {};
    const byCategory: Record<string, number> = {};
    const byScopeDecision: Record<CanonicalScopeDecision, number> = {
        acquisition_bearing: 0,
        inherent_or_base: 0,
        redirected_wrapper: 0,
        excluded_internal: inventory.excludedInternal.length,
    };
    const byTradable: Record<TradableClassification, number> = {
        tradable: 0,
        untradable: 0,
        part_or_bp_only: 0,
        not_applicable: 0,
    };
    const byUiSurface: Record<UiSurfaceId, number> = Object.fromEntries(
        UI_SURFACES.map((s) => [s, 0]),
    ) as Record<UiSurfaceId, number>;
    const byApplicableSourceFamily: Record<SourceFamilyId, number> = Object.fromEntries(
        SOURCE_FAMILIES.map((f) => [f, 0]),
    ) as Record<SourceFamilyId, number>;

    for (const entry of inventory.canonicalEntries) {
        byEntityKind[entry.entityKind] = (byEntityKind[entry.entityKind] ?? 0) + 1;
        allRecordsByEntityKind[entry.entityKind] = (allRecordsByEntityKind[entry.entityKind] ?? 0) + 1;
        byCategory[entry.category] = (byCategory[entry.category] ?? 0) + 1;
        byScopeDecision[entry.scopeDecision] += 1;
        byTradable[entry.tradable] += 1;
        for (const surf of entry.uiSurfaces) {
            byUiSurface[surf] += 1;
        }
        for (const fam of entry.applicableSourceFamilies) {
            byApplicableSourceFamily[fam] += 1;
        }
    }

    for (const excl of inventory.excludedInternal) {
        allRecordsByEntityKind[excl.entityKind] = (allRecordsByEntityKind[excl.entityKind] ?? 0) + 1;
    }

    const aliasCount = Object.keys(inventory.aliases).length;
    const totalAccounted = inventory.canonicalEntries.length + aliasCount + inventory.excludedInternal.length;

    return {
        schemaVersion: 1,
        inventorySha256: createHash("sha256").update(inventoryJsonBytes).digest("hex"),
        upstreamCommits: inventory.upstreamCommits,
        totalRawInputIds: inventory.rawInputIds.length,
        rawInputCountByDataset: sortRecordKeys(inventory.rawInputCountByDataset),
        accounting: {
            canonicalEntries: inventory.canonicalEntries.length,
            aliases: aliasCount,
            excludedInternal: inventory.excludedInternal.length,
            totalAccounted,
            unaccountedCount: validation.unaccountedIds.length,
            duplicateAccountingCount: validation.duplicateIds.length,
        },
        byEntityKind: sortRecordKeys(byEntityKind),
        allRecordsByEntityKind: sortRecordKeys(allRecordsByEntityKind),
        byCategory: sortRecordKeys(byCategory),
        byScopeDecision,
        byTradable,
        byUiSurface,
        byApplicableSourceFamily,
    };
}

export function writeCanonicalAcquisitionScopeArtifacts(rootDir = ROOT): AcquisitionScopeSummary {
    const inventory = buildCanonicalAcquisitionScopeInventory();
    const inventoryJsonBytes = Buffer.from(`${JSON.stringify(inventory, null, 2)}\n`, "utf8");
    const summary = buildAcquisitionScopeSummary(inventory, inventoryJsonBytes);

    const outInventoryPath = path.join(
        rootDir,
        "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz",
    );
    const outSummaryPath = path.join(
        rootDir,
        "src/data/_generated/acquisition-scope-summary.v1.auto.json",
    );

    fs.mkdirSync(path.dirname(outInventoryPath), { recursive: true });
    fs.mkdirSync(path.dirname(outSummaryPath), { recursive: true });

    fs.writeFileSync(outInventoryPath, zlib.gzipSync(inventoryJsonBytes, { level: 9 }));
    fs.writeFileSync(outSummaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");

    return summary;
}

const isDirectCliExecution =
    process.argv[1] !== undefined &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectCliExecution) {
    const summary = writeCanonicalAcquisitionScopeArtifacts();
    console.log(JSON.stringify(summary, null, 2));
}
