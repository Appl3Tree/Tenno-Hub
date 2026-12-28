import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

import inventoryMetaJson from "../../src/data/_generated/inventory-item-meta.auto.json";
import { MANUAL_RELEASE_DATES_BY_UNIQUE_NAME } from "../../src/catalog/items/manualReleaseDates";
import { PR } from "../../src/domain/ids/prereqIds";
import { getStandaloneCatalogRedirect, isImmediatelyAppliedFoundryResult } from "../../src/domain/catalog/acquisitionEligibility";
import { isAdversaryBlueprintWrapperId } from "../../src/domain/catalog/adversaryBlueprintWrappers";
import { seedInventoryMeta, type InventoryMetaRecord } from "../../src/domain/catalog/inventoryMetaLoader";
import RELICS_RAW from "../../src/data/_generated/relics-lean.auto.json";
import missionIndexRaw from "../../src/data/_generated/relic-missionRewards-index.auto.json";
import { FULL_CATALOG, type CatalogId } from "../../src/domain/catalog/loadFullCatalog";
import { getEquipmentMasteryScale } from "../../src/domain/catalog/masteryEquipment";
import {
    isAmpPrismPath,
    isKDriveDeckPath,
    isModularNonMasteryCompanionPartPath,
    isZawNonStrikeComponentPath,
} from "../../src/domain/catalog/modularParts";
import { getPrimeAvailabilityStatus, isItemPrime } from "../../src/domain/catalog/primeAvailability";
import { getResourceRewardInventoryId } from "../../src/domain/catalog/resourceRewardRecords";
import { PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH } from "../../src/domain/catalog/primeInheritedParents";
import { getNonPlayableRecordInfo, isNonPlayableCatalogRecord, isRecordUnresolvedReleaseHold } from "../../src/domain/catalog/unreleasedCatalogRecords";
import type {
    CodexCategoryKey,
    CodexIndexEntry,
    CodexOwnershipMode,
    CodexPrimeStateCode,
    CodexProvenanceEntry,
} from "../../src/domain/codex/codexTypes";
import {
    compareVersionSegments,
    parseNumericVersionSegments,
    type CodexReleasePrecision,
    type CodexReleaseRecord,
} from "../../src/domain/codex/releaseVersion";

export type { CodexCategoryKey, CodexIndexEntry, CodexOwnershipMode, CodexProvenanceEntry };
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../../src/domain/items/internalFarmingRecord";
import { TIMED_BOOSTER_EFFECT_IDS } from "../../src/domain/items/timedBoosterEffects";
import { getCatalogSearchEntries } from "../../src/domain/search/globalSearch";
import { EXCLUDED_INVENTORY_PATHS, classifyFromRecord } from "../../src/pages/inventory/inventoryClassification";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "../..");

const CURATED_FILE = path.join(ROOT, "scripts/data/codex-releases/curated-historical-introductions.v1.json");
const PUBLIC_EXPORT_LEDGER_FILE = path.join(ROOT, "scripts/data/codex-releases/public-export-first-seen.v1.json");
const RAW_ITEMS_DIR = path.join(ROOT, "external/warframe-items/raw");
const RAW_PATCHLOGS_FILE = path.join(ROOT, "external/warframe-patchlogs/raw/patchlogs.json");

const OUT_TIMELINE = path.join(ROOT, "src/data/_generated/codex-release-timeline.v1.auto.json");
const OUT_RECONCILIATION = path.join(ROOT, "src/data/_generated/codex-identity-reconciliation.v1.auto.json");
const OUT_META = path.join(ROOT, "src/data/_generated/codex-index.v1.meta.json");
const OUT_RESURGENCE_INDEX = path.join(ROOT, "src/data/_generated/codex-resurgence-index.v1.auto.json");
const OUT_INDEX_GZ = path.join(ROOT, "public/data/codex-index.v1.auto.json.gz");
const OUT_PROVENANCE_DIR = path.join(ROOT, "public/data/codex-provenance/v1");
const PROVENANCE_BUCKETS = 64;


const NAMED_2016_SUBORDER: Record<string, number> = {
    "u19.lunaro": 1,
    "u19.sotr": 2,
    "u19.tsg": 3,
    "u19.tvw": 4,
    "u19.index": 5,
    "u19.rn": 6,
    "u19.rd": 7,
};

function escapeRegExp(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function fnv1aBucket(id: string, bucketCount: number): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < id.length; i += 1) {
        hash ^= id.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0) % bucketCount;
}

function normalizeIntroVersionId(name: string, parent?: string): { id: string; segments: number[] | null; major: number; officialName: string; isHotfix: boolean; isMajorLaunch: boolean; isNamedMidCycle: boolean } | null {
    const trimmed = name.trim();
    if (!trimmed || trimmed === "TBA") return null;
    if (/^vanilla$/i.test(trimmed)) {
        return { id: "u0.0", segments: [0, 0], major: 0, officialName: "Vanilla", isHotfix: false, isMajorLaunch: true, isNamedMidCycle: false };
    }
    // 2016 named Path-to-War-Within updates (never invent fake numeric 18.20 IDs)
    if (/lunaro/i.test(trimmed)) {
        const hm = trimmed.match(/(?:hotfix|update|u)\s*#?(\d+(?:\.\d+)*)/i) ?? trimmed.match(/(\d+(?:\.\d+)*)$/);
        const sub = hm ? hm[1] : "0";
        return { id: `u19.lunaro.${sub}`, segments: null, major: 19, officialName: trimmed, isHotfix: /hotfix/i.test(trimmed), isMajorLaunch: false, isNamedMidCycle: !/hotfix/i.test(trimmed) };
    }
    if (/specters of the rail/i.test(trimmed)) {
        const hotfixMatch = trimmed.match(/hotfix\s*#?(\d+(?:\.\d+)*)/i);
        const updateMatch = trimmed.match(/(?:update|u)\s*#?(\d+(?:\.\d+)*)/i) ?? trimmed.match(/\b(\d+(?:\.\d+)+)\b/);
        let sub = "0";
        if (hotfixMatch) {
            const h = hotfixMatch[1]!;
            sub = h.includes(".") ? h : `0.${h}`;
        } else if (updateMatch && updateMatch[1] !== "0.0") {
            sub = updateMatch[1]!.replace(/\.0$/, "");
        }
        return { id: `u19.sotr.${sub}`, segments: null, major: 19, officialName: sub === "0" ? "Update: Specters of the Rail 0.0" : trimmed, isHotfix: /hotfix/i.test(trimmed), isMajorLaunch: false, isNamedMidCycle: !/hotfix/i.test(trimmed) };
    }
    if (/silver grove/i.test(trimmed)) {
        const hotfixMatch = trimmed.match(/hotfix\s*#?(\d+(?:\.\d+)*)/i);
        const updateMatch = trimmed.match(/(?:update|u)\s*#?(\d+(?:\.\d+)*)/i) ?? trimmed.match(/\b(\d+\.\d+(?:\.\d+)*)\b/);
        let sub = "0";
        if (hotfixMatch) {
            const h = hotfixMatch[1]!;
            sub = h.includes(".") ? h : `0.${h}`;
        } else if (updateMatch) {
            sub = updateMatch[1]!.replace(/\.0$/, "");
        }
        return { id: `u19.tsg.${sub}`, segments: null, major: 19, officialName: trimmed, isHotfix: /hotfix/i.test(trimmed), isMajorLaunch: false, isNamedMidCycle: !/hotfix/i.test(trimmed) };
    }
    if (/vacuum within/i.test(trimmed)) {
        const hm = trimmed.match(/(?:hotfix|update|u)\s*#?(\d+(?:\.\d+)*)/i) ?? trimmed.match(/(\d+(?:\.\d+)*)$/);
        return { id: `u19.tvw.${hm ? hm[1] : "0"}`, segments: null, major: 19, officialName: trimmed, isHotfix: /hotfix/i.test(trimmed), isMajorLaunch: false, isNamedMidCycle: !/hotfix/i.test(trimmed) };
    }
    if (/index preview/i.test(trimmed)) {
        const hm = trimmed.match(/(?:hotfix|update|u)\s*#?(\d+(?:\.\d+)*)/i) ?? trimmed.match(/(\d+(?:\.\d+)*)$/);
        return { id: `u19.index.${hm ? hm[1] : "0"}`, segments: null, major: 19, officialName: trimmed, isHotfix: /hotfix/i.test(trimmed), isMajorLaunch: false, isNamedMidCycle: !/hotfix/i.test(trimmed) };
    }
    if (/recurring nightmares/i.test(trimmed)) {
        const hm = trimmed.match(/(?:hotfix|update|u)\s*#?(\d+(?:\.\d+)*)/i);
        return { id: `u19.rn.${hm ? hm[1] : "0"}`, segments: null, major: 19, officialName: trimmed, isHotfix: /hotfix/i.test(trimmed), isMajorLaunch: false, isNamedMidCycle: !/hotfix/i.test(trimmed) };
    }
    if (/recurring dreams/i.test(trimmed)) {
        const hm = trimmed.match(/(?:hotfix|update|u)\s*#?(\d+(?:\.\d+)*)/i) ?? trimmed.match(/(\d+(?:\.\d+)*)$/);
        return { id: `u19.rd.${hm ? hm[1] : "0"}`, segments: null, major: 19, officialName: trimmed, isHotfix: /hotfix/i.test(trimmed), isMajorLaunch: false, isNamedMidCycle: !/hotfix/i.test(trimmed) };
    }

    // Extract standard numeric version (e.g. "Update 42.0", "Hotfix 42.0.6", "Update 38: Warframe: 1999")
    // Never treat a 4-digit title year like "Warframe: 1999" or "TennoCon 2026" as an update number!
    const explicitPrefixed = trimmed.match(/\b(?:update|hotfix|patch)\s+#?(\d{1,3}(?:\.\d+)*)\b/i);
    const dottedVersion = trimmed.match(/\b(\d{1,3}\.\d+(?:\.\d+)*)\b/);
    const parentVersion = parent ? parent.match(/^(\d{1,3}(?:\.\d+)*)$/) : null;
    const numMatch = explicitPrefixed ?? dottedVersion ?? parentVersion;
    if (!numMatch) return null;

    const rawSegs = numMatch[1]!.split(".").map((n) => Number.parseInt(n, 10));
    if (rawSegs.some((n) => !Number.isFinite(n))) return null;
    const major = rawSegs[0]!;
    if (major > 200) return null;
    // Normalize canonical ID: e.g. [42] or [42,0] or [42,0,0] -> "u42.0", [43,5] or [43,5,0] -> "u43.5", [42,0,6] -> "u42.0.6"
    const normalizedSegs = [...rawSegs];
    while (normalizedSegs.length > 2 && normalizedSegs[normalizedSegs.length - 1] === 0) {
        normalizedSegs.pop();
    }
    if (normalizedSegs.length === 1) normalizedSegs.push(0);

    const id = `u${normalizedSegs.join(".")}`;
    const isMajorLaunch = normalizedSegs.length === 2 && normalizedSegs[1] === 0 && major >= 1;
    const isHotfix = normalizedSegs.length >= 3 || /hotfix/i.test(trimmed);
    const isNamedMidCycle = !isMajorLaunch && !isHotfix && normalizedSegs.length === 2 && normalizedSegs[1]! > 0;
    const officialName = isMajorLaunch
        ? major <= 4 ? `Update ${major}` : `Update ${major}.0`
        : isHotfix
            ? `Hotfix ${normalizedSegs.join(".")}`
            : `Update ${normalizedSegs.join(".")}`;
    return {
        id,
        segments: rawSegs.length >= normalizedSegs.length ? rawSegs : normalizedSegs,
        major,
        officialName,
        isHotfix,
        isMajorLaunch,
        isNamedMidCycle,
    };
}

function compareReleaseSortKey(a: CodexReleaseRecord, b: CodexReleaseRecord): number {
    if (a.majorFamily !== b.majorFamily) return a.majorFamily - b.majorFamily;

    // Inside majorFamily 19, 2016 named Path-to-War-Within updates precede 19.0!
    const aNamedPrefix = Object.keys(NAMED_2016_SUBORDER).find((p) => a.id.startsWith(`${p}.`));
    const bNamedPrefix = Object.keys(NAMED_2016_SUBORDER).find((p) => b.id.startsWith(`${p}.`));
    if (aNamedPrefix && !bNamedPrefix) return -1;
    if (!aNamedPrefix && bNamedPrefix) return 1;
    if (aNamedPrefix && bNamedPrefix) {
        const diff = NAMED_2016_SUBORDER[aNamedPrefix]! - NAMED_2016_SUBORDER[bNamedPrefix]!;
        if (diff !== 0) return diff;
        const dateDiff = a.date.localeCompare(b.date);
        if (dateDiff !== 0) return dateDiff;
        const aTail = parseNumericVersionSegments(a.id.slice(aNamedPrefix.length + 1)) ?? [0];
        const bTail = parseNumericVersionSegments(b.id.slice(bNamedPrefix.length + 1)) ?? [0];
        const segDiff = compareVersionSegments(aTail, bTail);
        if (segDiff !== 0) return segDiff;
        return a.id.localeCompare(b.id);
    }

    if (a.segments && b.segments) {
        const segDiff = compareVersionSegments(a.segments, b.segments);
        if (segDiff !== 0) return segDiff;
    }
    return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
}

const GENERIC_RELIC_TEMPLATE_PATHS = new Set<string>([
    "/Lotus/Types/Game/Projections/T0VoidProjection",
    "/Lotus/Types/Game/Projections/T1VoidProjection",
    "/Lotus/Types/Game/Projections/T2VoidProjection",
    "/Lotus/Types/Game/Projections/T3VoidProjection",
    "/Lotus/Types/Game/Projections/T4VoidProjection",
    "/Lotus/Types/Game/Projections/T5VoidProjectionImmortal",
]);

const INTERNAL_DEV_RESOURCE_PATHS = new Set<string>([
    "/Lotus/Types/Items/Plants/MiscItems/OroFungusAPlantItem",
    "/Lotus/Types/Items/Plants/MiscItems/OroPorcelainBushAPlantItem",
    "/Lotus/Types/Items/Plants/MiscItems/IresPlantItem",
    "/Lotus/Types/Items/Plants/MiscItems/PlantItem",
    "/Lotus/Types/Items/Deimos/EntratiFragmentBase",
    "/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLabDogTag",
    "/Lotus/Types/Gameplay/1999Wf/Resources/HexSyndicateDogTag",
    "/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxDogTagBase",
    "/Lotus/Types/Gameplay/Zariman/Resources/ZarimanDogTag",
    "/Lotus/Types/Items/Research/DojoColors/GenericDojoColorPigment",
]);

const UI_SLOT_UNLOCKER_PATHS = new Set<string>([
    "/Lotus/Types/Items/MiscItems/CustomizationSlotUnlocker",
    "/Lotus/Types/Items/MiscItems/ModSlotUnlocker",
    "/Lotus/Types/Items/MiscItems/WeaponSlotItem",
    "/Lotus/Types/Items/MiscItems/SuitSlotItem",
    "/Lotus/Types/Items/MiscItems/SentinelSlotItem",
    "/Lotus/Types/Items/MiscItems/CompanionSlotItem",
    "/Lotus/Types/Items/MiscItems/MechSlotItem",
    "/Lotus/Types/Items/MiscItems/CrewShipSlotItem",
    "/Lotus/Types/Items/MiscItems/CrewMemberSlotItem",
    "/Lotus/Types/Items/MiscItems/LoadoutSlotItem",
    "/Lotus/Types/Items/MiscItems/RivenModSlotItem",
]);

function extractRelicStem(uniqueName: string): string | null {
    if (GENERIC_RELIC_TEMPLATE_PATHS.has(uniqueName)) return null;
    const m = uniqueName.match(/^\/Lotus\/Types\/Game\/Projections\/T[1-5]VoidProjection(.+?)(Bronze|Silver|Gold|Platinum)$/)
        ?? uniqueName.match(/^\/Lotus\/Types\/Game\/Projections\/(.+?)(Bronze|Silver|Gold|Platinum)$/);
    if (!m) return null;
    return m[1]!.replace(/[A-Z]$/, "");
}

const ALLOWED_COLLECTIBLE_KEY_AND_EXALTED_PATHS = new Set<string>([
    "/Lotus/Types/Enemies/Orokin/Entrati/EntratiTech/NechroTech/ExaltedArtilleryWeapon",
    "/Lotus/Types/Enemies/Orokin/Entrati/EntratiTech/NechroTech/AbilitySword/NechroTechSwordWeapon",
    "/Lotus/Types/Friendly/PlayerControllable/Weapons/DuviriDualSwordsWeapon",
    "/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem",
    "/Lotus/Types/Keys/GrendelKeyA",
    "/Lotus/Types/Keys/GrendelKeyB",
    "/Lotus/Types/Keys/GrendelKeyC",
    "/Lotus/Types/Keys/AssassinateVayHekKey",
    "/Lotus/Types/Keys/Nightwave/GlassmakerBossFightKey",
    "/Lotus/Types/Keys/VeyHekKey",
    "/Lotus/Types/Keys/NightmareKeyShipyardsRetrieval",
    "/Lotus/Types/Keys/CorpusCaptureKey",
]);

function isHistoricalOrokinVoidKey(pathStr: string): boolean {
    return /^\/Lotus\/Types\/Keys\/(?:Orokin(?:Capture|Defense|MobileDefense|TowerSurvival)?Key[A-E]|OrokinTowerKeys\/OrokinTower[A-Za-z]+Tier[1-4]Key|OrokinTowerSurvivalT3Key)$/.test(pathStr);
}

let cachedStandardModNamesLower: Set<string> | null = null;

function getStandardNonExpertModNamesLower(): ReadonlySet<string> {
    if (cachedStandardModNamesLower) return cachedStandardModNamesLower;
    const names = new Set<string>();
    for (const rec of Object.values(FULL_CATALOG.recordsById)) {
        if (rec.source !== "mods" || !rec.isDisplayable) continue;
        const p = rec.path;
        if (
            /\/(?:beginner|intermediate|expert)\//i.test(p)
            || /(?:Beginner|Intermediate|Expert)$/i.test(p)
        ) {
            continue;
        }
        const trimmed = rec.displayName?.trim().toLowerCase();
        if (trimmed) names.add(trimmed);
    }
    cachedStandardModNamesLower = names;
    return names;
}

export function classifyExclusionReason(
    cid: string,
    pathStr: string,
    name: string,
    rawCategory: string | undefined,
    categories: readonly string[],
): string | null {
    const rec = FULL_CATALOG.recordsById[cid as CatalogId];
    if (rec?.displayAliasOf) return "display_alias_duplicate";
    const nonPlayable = getNonPlayableRecordInfo(pathStr);
    if (nonPlayable) {
        return nonPlayable.status === "retrieved_unobtainable"
            ? "retrieved_unobtainable"
            : nonPlayable.status === "internal_engine_record"
                ? "internal_engine_record"
                : "unreleased_non_playable";
    }
    if (!name || name === "[" || name === "????" || /^Untranslated/i.test(name)) return "internal_untranslated";
    if (pathStr.startsWith("/Lotus/Types/Recipes/AbilityOverrides/")) return "helminth_ability_override_script";
    if (ALLOWED_COLLECTIBLE_KEY_AND_EXALTED_PATHS.has(pathStr) || isHistoricalOrokinVoidKey(pathStr)) return null;
    if (pathStr.startsWith("/Lotus/Types/Challenges/")) return "challenge_record";
    if (rawCategory === "Node" || categories.includes("Node") || /^\/Lotus\/Types\/Keys\/.*SortieKey/i.test(pathStr)) return "mission_node";
    if (rawCategory === "Enemy" || categories.includes("Enemy") || pathStr.startsWith("/Lotus/Types/Enemies/")) return "enemy_avatar";
    if (rawCategory === "Quests" || categories.includes("Quests") || /QuestKeyChain|QuestBaseKey|QuestHubKey/i.test(pathStr)) return "quest_record";
    if (rawCategory === "LevelKeys" || categories.includes("LevelKeys") || pathStr === "/Lotus/Types/Keys/DevilTower/DevilTowerKey") return "level_key_wrapper";
    if (TIMED_BOOSTER_EFFECT_IDS.includes(cid as never) || rawCategory === "Timed effects") return "timed_booster_effect";
    // Hotfix 32.2.9 confirms that crafting the release removes the bolt immediately. Only its blueprint is collectible.
    if (isImmediatelyAppliedFoundryResult(pathStr)) return "immediately_applied_foundry_result";
    if (pathStr.startsWith("/Lotus/StoreItems/") || /StoreItem$/i.test(pathStr)) return "store_wrapper";
    if (EXCLUDED_INVENTORY_PATHS.has(pathStr)) return "excluded_internal_feature";
    if (UI_SLOT_UNLOCKER_PATHS.has(pathStr)) return "ui_slot_unlocker";
    if (GENERIC_RELIC_TEMPLATE_PATHS.has(pathStr)) return "generic_relic_template";
    if (INTERNAL_DEV_RESOURCE_PATHS.has(pathStr)) return "internal_dev_resource";
    if (isAdversaryBlueprintWrapperId(cid) || isAdversaryBlueprintWrapperId(pathStr)) return "adversary_blueprint_wrapper";
    if (getResourceRewardInventoryId(cid) || getResourceRewardInventoryId(pathStr)) return "resource_reward_duplicate";
    if (isInternalFarmingRecord(cid, name) || isMissionLaunchDescriptor(cid, categories)) return "internal_farming_record";
    if (
        pathStr.startsWith("/Lotus/Upgrades/Focus/") ||
        /\/Sets\/.*SetMod$/i.test(pathStr) ||
        /CosmeticEnhancer$/i.test(pathStr) ||
        /PvPVariantTip/i.test(pathStr) ||
        pathStr.includes("/SampleAntiqueUpgrade") ||
        pathStr === "/Lotus/Upgrades/Mods/Melee/WeaponMeleeDamageOnHeavyKillMod"
    ) {
        return "internal_focus_or_set_header";
    }
    // Exclude internal Intermediate training mods and unused /Expert/ duplicates that share the exact display name
    // of a standard non-expert mod (e.g. Sundering Strike Expert vs Sundering Strike), while preserving released
    // Primed mods and Update 37 Melee Galvanized mods (Galvanized Steel, Galvanized Reflex, Galvanized Elementalist).
    if (cid.startsWith("mods:") || rawCategory === "Mods") {
        if (/\/intermediate\//i.test(pathStr) || /Intermediate$/i.test(pathStr)) {
            return "internal_training_mod_duplicate";
        }
        if (/\/expert\//i.test(pathStr) || /Expert$/i.test(pathStr)) {
            const normName = name.trim().toLowerCase();
            if (normName && getStandardNonExpertModNamesLower().has(normName)) {
                return "internal_training_mod_duplicate";
            }
        }
    }
    if (/PvPVariantTip/i.test(pathStr) || /LotusGild.*Blueprint$/i.test(pathStr)) return "internal_gild_or_pvp_wrapper";
    if (
        pathStr.startsWith("/Lotus/Interface/Graphics/CustomUI/Cursors/") ||
        pathStr.includes("/BodyTypes/") ||
        name === "Helmet Or Syandana" ||
        (pathStr.startsWith("/Lotus/Types/Game/Lotus") && pathStr.endsWith("Customization")) ||
        /^\/Lotus\/Upgrades\/Skins\/Operator\/(?:Heads|Bodies|AnimationSets\/BaseOperatorAnims|OperatorCustomization)\b/.test(pathStr) ||
        /ProjectileSkin$/i.test(pathStr) ||
        /\/(?:FrostPrime(?:Body|Legs)Coat|LisetSkinFlavourItemDefault|HarrowGeminiHelmetForHat|LibraryScannerUpgrade|SolarisMiningToolUpgrade|BarterEmote|OperatorSuit|PlayerPowerSuit|ArchonCrystal)$/i.test(pathStr) ||
        /^(?:WARFRAME|COMPANION|Sentinel|Archwing|Necramech|Kubrow|Archon Shard)$/.test(name) ||
        /^\/Lotus\/Powersuits\/[^/]+\/(?:SlingerPistols|BryskoRevolver|ExaltedSniper|BaseFlightPistols|BaseFlightSword|FlightPistols|FlightSword|MonkeyKingStaff(?:Base)?|BoardSuit|PacifistFist|GaraShankWeapon|KhoraWhipclawWeapon|GarudaClaws|BerserkerMelee|DoomSword(?:Prime|Umbra)?|ExaltedBow|AtlasPunchWeapon|ExaltedBook|BalefirePrime|ExaltedPrime|WispHarnessAbility)$/i.test(pathStr) ||
        /^\/Lotus\/Weapons\/Tenno\/Melee\/MeleeTrees\/(?:AtlasPunch|DoomSword|GaraShank|KhoraWhipclaw|MonkeyKingStaff|NinjaStorm)MeleeTree(?:Rework)?$/i.test(pathStr) ||
        /^\/Lotus\/Weapons\/Tenno\/Shotgun\/(?:LotusShotgun|LotusStandardShotgun)$/.test(pathStr)
    ) {
        return "internal_ui_or_mesh_wrapper";
    }
    // Internal DE inheritance base classes, China-build exclusives, and quest/breeding script wrappers
    if (
        /(?:BaseSuit|BasePowerSuit|BaseInfestedCatbrowPetPowerSuit|BasePredatorKubrowPetPowerSuit|BaseCatbrowPetPowerSuit|BaseClaws|PistolsBase|SniperBase|BookBase|BowBase|GuitarBase|DaggerBase|ShotgunBase|WeaponBase|BaseStaff|BaseTennoSniperRifle|CardBase|BaseMod|BaseDamageBias(?:Melee|Pistol|Rifle|Shotgun)Mod|LotusSpeargunRifle|DefaultUpgrade|InnateUpdate)$/i.test(pathStr) ||
        /\/(?:DarkExcalibur|DoomSwordCYUmbra|VorBoltRemoverFakeItem|LotusMeleeWeapon|LotusWeapon|PetPowerSuit|RoboticPetPowerSuit|CatbrowPetPowerSuit|StandardCatbrowPetPowerSuit|VariantCatbrowPetPowerSuit|MoaPetPowerSuit|ZanukaPetPowerSuit|BeastPetMeleeWeaponBase|CatbrowPetMeleeWeapon|KubrowPetMeleeWeapon|ZanukaPetMeleeWeapon|LotusArtifactUpgrade|RawRandomizedArtifactUpgrade|KubrowPoisonMod)$/i.test(pathStr) ||
        /^\/Lotus\/Weapons\/(?:Tenno|ClanTech|Ostron|Sentients)\/(?:Melee|Bows|Rifle|Pistol|Archwing\/Melee|OperatorAmplifiers)\/(?:Lotus[A-Z][A-Za-z]+|HeavyScytheWeapon|PlayerMeleeWeapon|OperatorAmpWeapon|ArchMeleeWeapon)$/.test(pathStr) ||
        /^\/Lotus\/Types\/Game\/(?:CatbrowPet|KubrowPet)\/(?:Catbrow|Kubrow)(?:Pet|QuestPet)?(?:Upgraded)?Recipe$/.test(pathStr) ||
        /^\/Lotus\/Types\/Recipes\/AbilityOverrides\/Helminth.*Blueprint$/i.test(pathStr) ||
        /^\/Lotus\/Types\/Friendly\/PlayerControllable\/Weapons\//.test(pathStr) ||
        /^\/Lotus\/Weapons\/(?:Archon\/Melee\/.*\/Archon(?:DualDaggers|Trident|Whip)Wep|Tenno\/Bows\/Omicrus\/OmicrusWep|Operator\/Melee\/DrifterTazer\/DrifterTazerWep|Lasria\/LasGooSickle\/LasGooSickleWeapon|Grineer\/GrineerPistol\/GrnScopedPistol)$/.test(pathStr) ||
        /^\/Lotus\/Weapons\/Tenno\/Melee\/(?:Hammer\/DaxDuviriHammer|Swords\/DaxDuviriKatana)\/.*PlayerWeapon$/.test(pathStr) ||
        pathStr === "/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignatureStarterPack"
    ) {
        return "internal_engine_base_or_quest_wrapper";
    }
    return null;
}

export async function generateCodexReleaseArtifacts(options?: {
    checkOnly?: boolean;
    extraReleases?: CodexReleaseRecord[];
    extraPathOverrides?: Record<string, { precision: CodexReleasePrecision; releaseId: string | null; evidenceUrl: string; section: string; conflictResolution?: string }>;
}): Promise<{
    timelineCount: number;
    collectibleCount: number;
    excludedCount: number;
    countsByPrecision: Record<CodexReleasePrecision, number>;
    countsByCategory: Record<CodexCategoryKey, number>;
}> {
    seedInventoryMeta(inventoryMetaJson as InventoryMetaRecord[]);

    const curated = JSON.parse(await readFile(CURATED_FILE, "utf8")) as {
        reviewDate: string;
        majorAndNamedReleases: Array<Partial<CodexReleaseRecord> & { id: string; majorFamily: number; officialName: string; date: string }>;
        relicBatchStems: Record<string, { releaseId: string; evidenceUrl: string; note: string }>;
        exactPathOverrides: Record<string, { precision: CodexReleasePrecision; releaseId: string | null; evidenceUrl: string; section: string; conflictResolution?: string }>;
    };

    const publicExportDoc = JSON.parse(await readFile(PUBLIC_EXPORT_LEDGER_FILE, "utf8")) as {
        recipeOutputs?: Record<string, string>;
        entries: Record<string, { firstSeenVersion: string; firstSeenDate: string; commitSha: string; isBaselineSnapshot?: boolean; baselineMaxVersion?: string }>;
    };
    const publicExportEntries = publicExportDoc.entries;
    const publicExportRecipeOutputs = publicExportDoc.recipeOutputs ?? {};

    const allJson = JSON.parse(await readFile(path.join(RAW_ITEMS_DIR, "All.json"), "utf8")) as Array<Record<string, unknown>>;
    const rawPatchlogs = JSON.parse(await readFile(RAW_PATCHLOGS_FILE, "utf8")) as Array<{
        name: string;
        url: string;
        date: string;
        additions?: string;
        changes?: string;
        fixes?: string;
    }>;

    const cleanPatchlogs = rawPatchlogs
        .filter((p) => !String(p.url ?? "").endsWith("/tags/PC/"))
        .slice()
        .reverse();

    // 1. Build merged release timeline
    const releaseMap = new Map<string, CodexReleaseRecord>();

    for (const r of curated.majorAndNamedReleases) {
        releaseMap.set(r.id, {
            id: r.id,
            segments: r.segments ?? null,
            majorFamily: r.majorFamily,
            chronologicalOrder: 0,
            officialName: r.officialName,
            updateTitle: r.updateTitle ?? null,
            aliases: r.aliases ?? [],
            date: r.date,
            platformScope: r.platformScope ?? "PC",
            patchNotesUrl: r.patchNotesUrl ?? null,
            wikiUrl: r.wikiUrl ?? null,
            isMajorLaunch: Boolean(r.isMajorLaunch),
            isNamedMidCycle: Boolean(r.isNamedMidCycle),
            isHotfix: Boolean(r.isHotfix),
        });
    }

    for (const item of allJson) {
        const intro = item.introduced as { name?: string; url?: string; aliases?: string[]; parent?: string; date?: string } | undefined;
        if (!intro?.name || intro.name === "TBA" || !intro.date || intro.date === "0000-00-00") continue;
        const norm = normalizeIntroVersionId(intro.name, intro.parent);
        if (!norm) continue;
        const existing = releaseMap.get(norm.id);
        if (existing) {
            const mergedAliases = Array.from(new Set([...existing.aliases, ...(intro.aliases ?? []), intro.name]));
            releaseMap.set(norm.id, {
                ...existing,
                aliases: mergedAliases,
                wikiUrl: existing.wikiUrl ?? intro.url ?? null,
            });
        } else {
            releaseMap.set(norm.id, {
                id: norm.id,
                segments: norm.segments,
                majorFamily: norm.major,
                chronologicalOrder: 0,
                officialName: norm.officialName,
                updateTitle: null,
                aliases: Array.from(new Set([intro.name, ...(intro.aliases ?? [])])),
                date: intro.date,
                platformScope: "PC",
                patchNotesUrl: norm.major >= 35 && norm.segments
                    ? `https://www.warframe.com/en/patch-notes/pc/${norm.segments.slice(0, 3).join("-")}${norm.segments.length === 2 ? "-0" : ""}`
                    : null,
                wikiUrl: intro.url ?? null,
                isMajorLaunch: norm.isMajorLaunch,
                isNamedMidCycle: norm.isNamedMidCycle,
                isHotfix: norm.isHotfix,
            });
        }
    }

    for (const pl of cleanPatchlogs) {
        // Strip "+ 42.0.7.1" combined suffix to get primary release
        const primaryTitle = pl.name.replace(/\s*\+\s*(?:hotfix\s*)?\d+(?:\.\d+)*\s*$/i, "").trim();
        const norm = normalizeIntroVersionId(primaryTitle);
        if (!norm) continue;
        const day = pl.date.slice(0, 10);
        const existing = releaseMap.get(norm.id);
        if (existing) {
            releaseMap.set(norm.id, {
                ...existing,
                patchNotesUrl: existing.patchNotesUrl ?? pl.url,
                aliases: Array.from(new Set([...existing.aliases, primaryTitle])),
            });
        } else {
            releaseMap.set(norm.id, {
                id: norm.id,
                segments: norm.segments,
                majorFamily: norm.major,
                chronologicalOrder: 0,
                officialName: norm.officialName,
                updateTitle: null,
                aliases: [primaryTitle],
                date: day,
                platformScope: "PC",
                patchNotesUrl: pl.url,
                wikiUrl: `https://wiki.warframe.com/w/Update_${norm.major}`,
                isMajorLaunch: norm.isMajorLaunch,
                isNamedMidCycle: norm.isNamedMidCycle,
                isHotfix: norm.isHotfix,
            });
        }
    }

    for (const pe of Object.values(publicExportEntries)) {
        const norm = normalizeIntroVersionId(`Hotfix ${pe.firstSeenVersion}`);
        if (!norm || releaseMap.has(norm.id)) continue;
        releaseMap.set(norm.id, {
            id: norm.id,
            segments: norm.segments,
            majorFamily: norm.major,
            chronologicalOrder: 0,
            officialName: norm.officialName,
            updateTitle: null,
            aliases: [pe.firstSeenVersion],
            date: pe.firstSeenDate,
            platformScope: "PC",
            patchNotesUrl: norm.segments
                ? `https://www.warframe.com/en/patch-notes/pc/${norm.segments.slice(0, 3).join("-")}${norm.segments.length === 2 ? "-0" : ""}`
                : null,
            wikiUrl: `https://wiki.warframe.com/w/Update_${norm.major}`,
            isMajorLaunch: norm.isMajorLaunch,
            isNamedMidCycle: norm.isNamedMidCycle,
            isHotfix: norm.isHotfix,
        });
    }

    for (const extraRel of options?.extraReleases ?? []) {
        releaseMap.set(extraRel.id, extraRel);
    }

    const orderedReleases = [...releaseMap.values()]
        .sort(compareReleaseSortKey)
        .map((rel, idx) => ({ ...rel, chronologicalOrder: idx }));
    const releaseById = new Map(orderedReleases.map((r) => [r.id, r]));

    // Map releaseDate -> earliest release on that date (for manualReleaseDates fallback)
    const releaseByExactDate = new Map<string, CodexReleaseRecord>();
    for (const rel of orderedReleases) {
        const prev = releaseByExactDate.get(rel.date);
        if (!prev || (rel.isMajorLaunch && !prev.isMajorLaunch) || (rel.isNamedMidCycle && prev.isHotfix)) {
            releaseByExactDate.set(rel.date, rel);
        }
    }

    // 2. Index raw All.json + Prime stem lookups + Exclusive Parent Component lookups
    const allByPath = new Map<string, Record<string, unknown>>();
    const primeReleaseByStem = new Map<string, { releaseId: string; evidenceUrl: string; name: string }>();
    const exclusiveParentsByChildPath = new Map<string, Array<{ parentName: string; parentPath: string; releaseId: string; evidenceUrl: string }>>();
    const frameReleaseByFolder = new Map<string, { frameName: string; releaseId: string; evidenceUrl: string }>();

    for (const row of allJson) {
        const u = typeof row.uniqueName === "string" ? row.uniqueName : "";
        if (!u) continue;
        allByPath.set(u, row);

        const intro = row.introduced as { name?: string; url?: string; parent?: string } | undefined;
        if (intro?.name && intro.name !== "TBA") {
            const norm = normalizeIntroVersionId(intro.name, intro.parent);
            if (norm && releaseById.has(norm.id)) {
                const stemKey = String(row.name ?? "").replace(/[^A-Za-z0-9]/g, "");
                if (stemKey && !primeReleaseByStem.has(stemKey)) {
                    primeReleaseByStem.set(stemKey, {
                        releaseId: norm.id,
                        evidenceUrl: intro.url ?? releaseById.get(norm.id)!.wikiUrl ?? "https://wiki.warframe.com/",
                        name: String(row.name ?? ""),
                    });
                }
                if (row.category === "Warframes" && !String(row.name ?? "").includes("Prime")) {
                    const folderMatch = u.match(/^\/Lotus\/Powersuits\/([^/]+)\//);
                    if (folderMatch) {
                        frameReleaseByFolder.set(folderMatch[1]!.toLowerCase(), {
                            frameName: String(row.name ?? ""),
                            releaseId: norm.id,
                            evidenceUrl: intro.url ?? `https://wiki.warframe.com/w/${encodeURIComponent(String(row.name ?? "").replace(/ /g, "_"))}`,
                        });
                    }
                }
                const comps = row.components;
                if (Array.isArray(comps)) {
                    for (const comp of comps) {
                        if (!comp || typeof comp !== "object") continue;
                        const cu = String((comp as Record<string, unknown>).uniqueName ?? "");
                        if (!cu) continue;
                        // Skip generic multi-weapon resources like Orokin Cell, Forma, Fieldron, etc.
                        if (cu.startsWith("/Lotus/Types/Items/MiscItems/") || cu.startsWith("/Lotus/Types/Items/Research/")) continue;
                        const list = exclusiveParentsByChildPath.get(cu) ?? [];
                        list.push({
                            parentName: String(row.name ?? ""),
                            parentPath: u,
                            releaseId: norm.id,
                            evidenceUrl: intro.url ?? releaseById.get(norm.id)!.wikiUrl ?? "https://wiki.warframe.com/",
                        });
                        exclusiveParentsByChildPath.set(cu, list);
                    }
                }
            }
        }
    }

    // Also register ExportRecipes -> resultType exclusive parent relationships so historical Warframe/Weapon/Gear blueprints inherit verified parent introductions and names
    for (const [recipePath, resultPath] of Object.entries(publicExportRecipeOutputs)) {
        const parentRow = allByPath.get(resultPath);
        const parentIntro = parentRow?.introduced as { name?: string; url?: string; parent?: string } | undefined;
        const parentCatalogRec = FULL_CATALOG.recordsById[`items:${resultPath}` as CatalogId];
        const parentDisplayName = String(parentRow?.name ?? parentCatalogRec?.displayName ?? "").trim();
        if (!parentDisplayName || parentDisplayName === resultPath) continue;

        let resolvedParentRelId: string | null = null;
        let resolvedParentUrl = "https://wiki.warframe.com/";
        const curatedParent = curated.exactPathOverrides[resultPath];
        if (curatedParent?.releaseId && releaseById.has(curatedParent.releaseId)) {
            resolvedParentRelId = curatedParent.releaseId;
            resolvedParentUrl = curatedParent.evidenceUrl;
        } else if (parentIntro?.name && parentIntro.name !== "TBA") {
            const norm = normalizeIntroVersionId(parentIntro.name, parentIntro.parent);
            if (norm && releaseById.has(norm.id)) {
                resolvedParentRelId = norm.id;
                resolvedParentUrl = parentIntro.url ?? releaseById.get(norm.id)!.wikiUrl ?? "https://wiki.warframe.com/";
            }
        }
        if (resolvedParentRelId) {
            const list = exclusiveParentsByChildPath.get(recipePath) ?? [];
            if (!list.some((p) => p.parentPath === resultPath)) {
                list.push({
                    parentName: parentDisplayName,
                    parentPath: resultPath,
                    releaseId: resolvedParentRelId,
                    evidenceUrl: resolvedParentUrl,
                });
                exclusiveParentsByChildPath.set(recipePath, list);
            }
        }
    }

    const maxPreExportPatchOrder = releaseById.get("u35.0.7")?.chronologicalOrder ?? releaseById.get("u35.0")!.chronologicalOrder;

    // Prepare bounded DE patchlog addition matcher (strictly <= 35.0.7, explicit additions + verified cosmetic additions, word-boundary guarded)
    const additionPatchlogs = cleanPatchlogs
        .map((pl) => {
            const primaryTitle = pl.name.replace(/\s*\+\s*(?:hotfix\s*)?\d+(?:\.\d+)*\s*$/i, "").trim();
            const norm = normalizeIntroVersionId(primaryTitle);
            if (!norm) return null;
            const rel = releaseById.get(norm.id);
            if (!rel || rel.chronologicalOrder > maxPreExportPatchOrder) return null;
            const addSection = String(pl.additions ?? "");
            const chgLines = String(pl.changes ?? "")
                .split("\n")
                .filter((line) =>
                    /(?:^|\b)(?:new customizations|tennogen|added .* (?:skin|syandana|helmet|glyph|sigil) to the market)/i.test(line) &&
                    !/^(?:fixed|adjusted|increased|reduced|lowered|removed|vaulted|changed|updated|reworked)/i.test(line.trim()),
                )
                .join("\n");
            const combined = `${addSection}\n${chgLines}`.toLowerCase();
            if (combined.trim().length < 4) return null;
            return {
                releaseId: norm.id,
                url: pl.url,
                title: primaryTitle,
                textLower: combined,
            };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

    // 3. Enumerate candidate universe across FULL_CATALOG + Search + Inventory + Mods + Arcanes
    const searchEntries = getCatalogSearchEntries();
    const searchByPath = new Map(searchEntries.map((e) => [e.id, e]));

    const candidateCids = new Set<string>();
    for (const id of FULL_CATALOG.displayableItemIds) candidateCids.add(id);
    for (const id of FULL_CATALOG.displayableIdsBySource.mods) candidateCids.add(id);
    for (const e of searchEntries) {
        const cid = e.kind === "mod" ? `mods:${e.id}` : `items:${e.id}`;
        if (FULL_CATALOG.recordsById[cid as CatalogId]) candidateCids.add(cid);
        else if (FULL_CATALOG.recordsById[`items:${e.id}` as CatalogId]) candidateCids.add(`items:${e.id}`);
        else if (FULL_CATALOG.recordsById[`mods:${e.id}` as CatalogId]) candidateCids.add(`mods:${e.id}`);
    }

    const excludedByReason: Record<string, number> = {};
    const pathOverrides = {
        ...curated.exactPathOverrides,
        ...(options?.extraPathOverrides ?? {}),
    };

    function resolveCollectibleCategory(
        cid: string,
        pathStr: string,
        name: string,
        rawRow: Record<string, unknown> | undefined,
        recCategories: readonly string[],
    ): { cat: CodexCategoryKey; subcat: string; detailKind: "item" | "mod" | "arcane"; ownMode: CodexOwnershipMode; goalEligible: boolean } {
        const rawCat = String(rawRow?.category ?? recCategories[0] ?? "");
        const rawType = String(rawRow?.type ?? "");

        if (
            rawCat === "Arcanes" ||
            recCategories.includes("Arcanes") ||
            (pathStr.includes("/CosmeticEnhancers/") && !pathStr.includes("/Antiques/") && !pathStr.includes("/Peculiars/"))
        ) {
            return {
                cat: "arcanes",
                subcat: rawType && !rawType.startsWith("/Lotus/") ? rawType : "Arcane Enhancement",
                detailKind: "arcane",
                ownMode: "rank_collection",
                goalEligible: true,
            };
        }
        if (cid.startsWith("mods:") || rawCat === "Mods") {
            const isRealAugment = /Augment(?:[0-9]+|Two)?(?:Mod|Card)$|DisablePassiveMod$/i.test(pathStr);
            const rawCompat = String(rawRow?.compatName ?? "").trim();
            const normalizedCompat = /^WARFRAME$/i.test(rawCompat) ? "Warframe Mod" : rawCompat;
            const sub = isRealAugment
                ? "Augment Mod"
                : pathStr.includes("/Mods/Aura/") || /^AURA$/i.test(rawCompat)
                    ? "Aura Mod"
                    : pathStr.includes("/Mods/Warframe/") || pathStr.includes("/Mods/Nemesis/")
                        ? "Warframe Mod"
                        : rawType && !rawType.startsWith("/Lotus/") && rawType !== "Warframe Mod"
                            ? rawType
                            : (normalizedCompat || "Mod");
            return { cat: "mods", subcat: sub || "Mod", detailKind: "mod", ownMode: "rank_collection", goalEligible: true };
        }
        if (rawCat === "Relics" || pathStr.startsWith("/Lotus/Types/Game/Projections/")) {
            const tier = name.split(" ")[0] ?? "Void";
            return { cat: "relics", subcat: `${tier} Relic`, detailKind: "item", ownMode: "stock_balance", goalEligible: true };
        }
        if (rawCat === "Honoria" || pathStr.includes("/Items/Titles/")) {
            return { cat: "honoria", subcat: "Honoria Title", detailKind: "item", ownMode: "cosmetic_untracked", goalEligible: false };
        }
        if (rawCat === "Glyphs" || pathStr.includes("/AvatarImages/")) {
            return { cat: "glyphs_sigils", subcat: "Glyph", detailKind: "item", ownMode: "cosmetic_untracked", goalEligible: false };
        }
        if (rawCat === "Sigils" || pathStr.includes("/Skins/Sigils/") || pathStr.includes("/Skins/Clan/")) {
            const sub = pathStr.includes("/Skins/Clan/") ? "Emblem" : "Sigil";
            return { cat: "glyphs_sigils", subcat: sub, detailKind: "item", ownMode: "cosmetic_untracked", goalEligible: false };
        }
        if (rawCat === "Peely Pix" || pathStr.includes("PeelyPix") || pathStr.startsWith("/Lotus/Upgrades/Stickers/")) {
            return { cat: "decorations", subcat: "Peely Pix", detailKind: "item", ownMode: "cosmetic_untracked", goalEligible: false };
        }
        if (pathStr.includes("/SongItems/")) {
            return { cat: "decorations", subcat: "Somachord Tone", detailKind: "item", ownMode: "cosmetic_untracked", goalEligible: false };
        }
        if (
            pathStr.includes("/ShipDecos/") ||
            pathStr.includes("/LoreCards/") ||
            pathStr.includes("/PhotoBooth/") ||
            pathStr.includes("/CapturaDates/") ||
            /PhotoboothTileDate|Scene$|BobbleHead|Floof|Plushy|Poster|Relief|Ornament/i.test(pathStr) ||
            /Scene$/i.test(name)
        ) {
            const sub = /PhotoBooth|PhotoboothTileDate|CapturaDates|Scene$/i.test(pathStr) || /Scene$/i.test(name)
                ? "Captura Scene"
                : /Plush|Floof/i.test(pathStr)
                    ? "Floof"
                    : "Decoration";
            return { cat: "decorations", subcat: sub, detailKind: "item", ownMode: "cosmetic_untracked", goalEligible: false };
        }
        if (/SyndicateMedallion/i.test(pathStr)) {
            return { cat: "resources", subcat: "Syndicate Medallion", detailKind: "item", ownMode: "stock_balance", goalEligible: true };
        }
        if (pathStr === "/Lotus/Types/Items/MiscItems/VoidTearDrop" || pathStr === "/Lotus/Types/Items/MiscItems/Luminous") {
            return { cat: "resources", subcat: "Resource", detailKind: "item", ownMode: "stock_balance", goalEligible: false };
        }
        if (pathStr.startsWith("/Lotus/Types/Items/ShipFeatureItems/") && !/Blueprint$/i.test(pathStr) && !/Blueprint$/i.test(name)) {
            const isRetiredNavSegment = /NavigationFeatureItem$/i.test(pathStr);
            return {
                cat: "components",
                subcat: "Orbiter Segment",
                detailKind: "item",
                ownMode: isRetiredNavSegment ? "cosmetic_untracked" : "stock_balance",
                goalEligible: false,
            };
        }
        if (pathStr === "/Lotus/Weapons/Tenno/LotusLongGun") {
            return {
                cat: "components",
                subcat: "Component",
                detailKind: "item",
                ownMode: "cosmetic_untracked",
                goalEligible: false,
            };
        }
        if (
            rawCat === "Skins" ||
            rawCat === "WeaponSkins" ||
            rawCat === "FlavourItems" ||
            pathStr.startsWith("/Lotus/Upgrades/Skins/") ||
            pathStr.includes("/SuitCustomizations/") ||
            pathStr.includes("/CustomUI/") ||
            pathStr.includes("/KubrowPet/Colors/") ||
            pathStr.includes("/CatbrowPet/Colors/")
        ) {
            const sub = pathStr.includes("ColourPicker")
                ? "Color Palette"
                : pathStr.includes("/Scarves/")
                    ? "Syandana"
                    : pathStr.includes("/Effects/")
                        ? "Ephemera"
                        : pathStr.includes("/Crowns/")
                            ? "Signa"
                            : pathStr.includes("/Armor/")
                                ? "Armor"
                                : /Helmet/i.test(name)
                                    ? "Helmet"
                                    : /Animation Set/i.test(name)
                                        ? "Animation Set"
                                        : "Skin & Cosmetic";
            return { cat: "skins", subcat: sub, detailKind: "item", ownMode: "cosmetic_untracked", goalEligible: false };
        }
        const isMasterableEquip = getEquipmentMasteryScale(pathStr) !== undefined;
        const equipOwnMode: CodexOwnershipMode = isMasterableEquip ? "equipment_mastery" : "stock_balance";

        if (pathStr.includes("/AnimalTag")) {
            return { cat: "resources", subcat: "Conservation Tag", detailKind: "item", ownMode: "stock_balance", goalEligible: true };
        }
        if (pathStr === "/Lotus/Types/Items/MiscItems/WeaponAmpArcaneUnlocker") {
            return { cat: "components", subcat: "Arcane Adapter", detailKind: "item", ownMode: "stock_balance", goalEligible: true };
        }
        if (isKDriveDeckPath(pathStr) && !/Blueprint$/i.test(name)) {
            return { cat: "vehicles", subcat: "K-Drive", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
        }
        if (pathStr === "/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit") {
            return { cat: "vehicles", subcat: "K-Drive", detailKind: "item", ownMode: "stock_balance", goalEligible: true };
        }
        if (pathStr === "/Lotus/Powersuits/Yareli/BoardPrimeSuit") {
            // Exalted board (Yareli Prime's Merulina Prime) is never a masterable K-Drive.
            return { cat: "vehicles", subcat: "Exalted K-Drive", detailKind: "item", ownMode: "stock_balance", goalEligible: true };
        }
        if (pathStr === "/Lotus/Powersuits/Wraith/SevagothShadowPrime") {
            return { cat: "warframes", subcat: "Warframe", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
        }
        if (
            (
                isAmpPrismPath(pathStr) ||
                pathStr === "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon" ||
                pathStr === "/Lotus/Weapons/Operator/Pistols/DrifterPistol/DrifterPistolPlayerWeapon"
            ) &&
            !/Blueprint$/i.test(name)
        ) {
            return { cat: "weapons", subcat: "Amp", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
        }
        if (isModularNonMasteryCompanionPartPath(pathStr) && !/Blueprint$/i.test(name)) {
            return { cat: "components", subcat: "Companion Part", detailKind: "item", ownMode: "stock_balance", goalEligible: true };
        }
        if (isZawNonStrikeComponentPath(pathStr) && !/Blueprint$/i.test(name)) {
            return { cat: "components", subcat: "Zaw Part", detailKind: "item", ownMode: "stock_balance", goalEligible: true };
        }
        if (rawCat === "Railjack" || rawCat === "CrewShipWeapons" || pathStr.includes("/CrewShip/")) {
            return { cat: "railjack", subcat: rawType || "Railjack Equipment", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
        }
        if (rawCat === "Gear" || pathStr.startsWith("/Lotus/Types/Restoratives/") || pathStr.includes("/FishBait/")) {
            const sub = pathStr.includes("/FishBait/") ? "Fish Bait" : (rawType || "Gear");
            return { cat: "gear", subcat: sub, detailKind: "item", ownMode: "stock_balance", goalEligible: true };
        }
        if (rawCat === "Resources" || rawCat === "Fish" || pathStr.includes("/Items/Fish/") || pathStr.includes("/Items/Gems/")) {
            const isFish = rawCat === "Fish" || (pathStr.includes("/Fish/") && !/Blueprint$/i.test(pathStr));
            if (!/Blueprint$/i.test(name)) {
                return { cat: "resources", subcat: isFish ? "Fish" : "Resource", detailKind: "item", ownMode: "stock_balance", goalEligible: true };
            }
        }
        if (/Blueprint$/i.test(name) || rawCat === "Recipes" || rawCat === "blueprint") {
            return { cat: "blueprints", subcat: "Blueprint", detailKind: "item", ownMode: "stock_balance", goalEligible: true };
        }

        const rec = FULL_CATALOG.recordsById[cid as CatalogId];
        if (rec) {
            const cls = classifyFromRecord(cid, rec);
            if (cls.groups.has("warframesVehicles")) {
                if (cls.warframesVehiclesSub.has("archwings")) {
                    return { cat: "vehicles", subcat: "Archwing", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
                }
                if (cls.warframesVehiclesSub.has("necramechs")) {
                    return { cat: "vehicles", subcat: "Necramech", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
                }
                return { cat: "warframes", subcat: "Warframe", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
            }
            if (cls.groups.has("companions")) {
                const sub = cls.companionsSub.has("sentinel")
                    ? "Sentinel"
                    : cls.companionsSub.has("kubrow")
                        ? "Kubrow"
                        : cls.companionsSub.has("kavat")
                            ? "Kavat"
                            : cls.companionsSub.has("vulpaphyla")
                                ? "Vulpaphyla"
                                : cls.companionsSub.has("predasite")
                                    ? "Predasite"
                                    : cls.companionsSub.has("hound")
                                        ? "Hound"
                                        : cls.companionsSub.has("moa")
                                            ? "MOA"
                                            : "Companion";
                return { cat: "companions", subcat: sub, detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
            }
            if (cls.groups.has("weapons") || rawCat === "Primary" || rawCat === "Secondary" || rawCat === "Melee" || rawCat === "Arch-Gun" || rawCat === "Arch-Melee" || rawCat === "SentinelWeapons") {
                const sub = rawCat === "Primary" || cls.weaponClasses.has("primary")
                    ? "Primary"
                    : rawCat === "Secondary" || cls.weaponClasses.has("secondary")
                        ? "Secondary"
                        : rawCat === "Melee" || cls.weaponClasses.has("melee")
                            ? "Melee"
                            : rawCat === "Arch-Gun"
                                ? "Arch-Gun"
                                : rawCat === "Arch-Melee"
                                    ? "Arch-Melee"
                                    : "Companion Weapon";
                return { cat: "weapons", subcat: sub, detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
            }
            if (pathStr.includes("/Items/Ships/")) {
                return { cat: "vehicles", subcat: "Landing Craft", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
            }
            if (cls.specialSub.has("companionClaws") || pathStr.includes("/BeastWeapons/")) {
                return { cat: "weapons", subcat: "Beast Claws", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
            }
            if (cls.specialSub.has("archonShards")) {
                return { cat: "resources", subcat: "Archon Shard", detailKind: "item", ownMode: "stock_balance", goalEligible: true };
            }
        }

        if (rawCat === "Warframes" || rawCat === "warframe") {
            return { cat: "warframes", subcat: "Warframe", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
        }
        if (rawCat === "Archwing") {
            return { cat: "vehicles", subcat: "Archwing", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
        }
        if (rawCat === "Sentinels" || rawCat === "Pets" || rawCat === "MoaPets") {
            return { cat: "companions", subcat: rawCat === "Sentinels" ? "Sentinel" : "Companion", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
        }
        if (pathStr.includes("/BeastWeapons/") || pathStr.includes("/Powersuits/Temple/ExaltedGuitar") || rawCat === "DrifterMelee") {
            return { cat: "weapons", subcat: rawCat === "DrifterMelee" ? "Melee" : "Exalted / Companion Weapon", detailKind: "item", ownMode: equipOwnMode, goalEligible: true };
        }
        return {
            cat: "components",
            subcat: pathStr.includes("/IncarnonAdapters/") ? "Incarnon Genesis" : "Component",
            detailKind: "item",
            ownMode: equipOwnMode,
            goalEligible: true,
        };
    }

    const activeMissionRelicKeys = new Set<string>(
        (missionIndexRaw as Array<{ relicKey?: string }>)
            .map((r) => String(r.relicKey ?? "").trim().toLowerCase())
            .filter(Boolean),
    );
    const relicKeysByRewardName = new Map<string, string[]>();
    for (const rel of RELICS_RAW as Array<{ tier?: string; relicName?: string; rewards?: Array<{ itemName?: string }> }>) {
        if (!rel.tier || !rel.relicName) continue;
        const rk = `${rel.tier.toLowerCase()} ${rel.relicName.toLowerCase()}`;
        for (const rw of rel.rewards ?? []) {
            const nm = String(rw.itemName ?? "").trim();
            if (!nm) continue;
            let list = relicKeysByRewardName.get(nm);
            if (!list) {
                list = [];
                relicKeysByRewardName.set(nm, list);
            }
            if (!list.includes(rk)) list.push(rk);
        }
    }

    function resolveCodexPrimeState(
        cid: string,
        pathStr: string,
        name: string,
        cat: CodexCategoryKey,
        groupKey: string,
    ): CodexPrimeStateCode {
        // Mods (including Baro/Login "Primed ..." Mods), Arcanes, Void Relics, Resources ("Ascaris Prime"),
        // Gear, Railjack, Honoria, Skins, Glyphs/Sigils, and Decorations/Noggles are Non-Prime.
        if (
            cat === "mods" ||
            cat === "arcanes" ||
            cat === "relics" ||
            cat === "resources" ||
            cat === "gear" ||
            cat === "railjack" ||
            cat === "skins" ||
            cat === "glyphs_sigils" ||
            cat === "decorations" ||
            cat === "honoria"
        ) {
            return 0;
        }

        // Cosmetic skin blueprint (sold permanently by Chief Neressh on Tau)
        if (pathStr === "/Lotus/Types/Recipes/LandingCraftRecipes/GrineerShip/SkautPrimeBlueprint") {
            return 0;
        }

        // Prime Exalted Weapons, Venari Prime, Merulina Prime, Sevagoth Prime's Shadow, and Prime Sentinel Weapons
        // inherit their exact availability from their parent Prime Warframe or Prime Sentinel.
        const inheritedParentPath = PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH[pathStr];
        if (inheritedParentPath) {
            return getPrimeAvailabilityStatus(inheritedParentPath, null) === "vaulted" ? 2 : 1;
        }

        // Finished equipment (Warframes, Weapons, Companions, Vehicles)
        if (cat === "warframes" || cat === "weapons" || cat === "companions" || cat === "vehicles") {
            if (!isItemPrime(cid)) return 0;
            return getPrimeAvailabilityStatus(cid, null) === "vaulted" ? 2 : 1;
        }

        // Blueprints & Components
        if (!/\bPrime\b/i.test(name)) {
            return 0;
        }

        // Dark Refractory (The Perita Rebellion) permanently farmable Prime weapon blueprints & parts
        if (/^\/Lotus\/Types\/Recipes\/Weapons\/(?:WeaponParts\/)?(?:GalariakPrime|SagekPrime)/i.test(pathStr)) {
            return 1;
        }

        // Retired Prime Access / Regal Aya Prime Extractors (+ Blueprints)
        if (
            pathStr === "/Lotus/Types/Recipes/Drones/AdvancedResourceDroneBlueprint" ||
            pathStr === "/Lotus/Types/Recipes/Drones/AdvancedUcResourceDroneBlueprint" ||
            pathStr === "/Lotus/Types/Ship/AdvancedResourceDrone" ||
            pathStr === "/Lotus/Types/Ship/AdvancedUcResourceDrone"
        ) {
            return 2;
        }

        // Individual Prime Blueprints & Prime Parts resolve from their own relic reward availability
        const rks = relicKeysByRewardName.get(name) ?? relicKeysByRewardName.get(`${name} Blueprint`);
        if (rks && rks.length > 0) {
            return rks.some((k) => activeMissionRelicKeys.has(k)) ? 1 : 2;
        }

        if (groupKey.startsWith("equip:")) {
            const parentPath = groupKey.slice("equip:".length);
            if (isItemPrime(parentPath)) {
                return getPrimeAvailabilityStatus(parentPath, null) === "vaulted" ? 2 : 1;
            }
        }

        return 3;
    }

    function resolveResourceOrGearRule(
        pathStr: string,
        name: string,
        cat: CodexCategoryKey,
    ): { releaseId: string; evidenceUrl: string; section: string; derivation: string } | null {
        // Resources & Fish
        if (cat === "resources" || pathStr.includes("/Items/Fish/") || pathStr.includes("/Items/Gems/")) {
            if (/^\/Lotus\/Types\/Items\/MiscItems\/(AlloyPlate|Ferrite|PolymerBundle|Plastids|NanoSpores|Salvage|Rubedo|Circuits|ControlModule|Gallium|Morphics|NeuralSensor|Neurode|OrokinCell)$/.test(pathStr)) {
                return { releaseId: "u0.0", evidenceUrl: "https://wiki.warframe.com/w/Closed_Beta_Updates", section: "Vanilla Planetary Resources", derivation: "wiki_resource_group" };
            }
            if (/^\/Lotus\/Types\/Items\/MiscItems\/Forma$|^\/Lotus\/Types\/Items\/Research\/(EnergyComponent|ChemComponent|BioComponent|EnergyFragment|ChemFragment|BioFragment)$/.test(pathStr)) {
                return { releaseId: "u8.0", evidenceUrl: "https://wiki.warframe.com/w/Forma", section: "Update 8.0: Rise of the Warlords — Dojo Research & Forma", derivation: "wiki_resource_group" };
            }
            if (/CipherPlus|DataMassPlus/.test(pathStr)) {
                return { releaseId: "u9.5", evidenceUrl: "https://wiki.warframe.com/w/Corpus_Cipher", section: "Update 9.5: Operation: Arid Fear", derivation: "wiki_resource_group" };
            }
            if (/Dragonlily|Jadeleaf|Threshcone|Toxins\/.*Antitoxin/i.test(pathStr) || /Dragonlily|Jadeleaf|Threshcone/i.test(name)) {
                return { releaseId: "u11.5", evidenceUrl: "https://wiki.warframe.com/w/The_Cicero_Crisis", section: "Update 11.5: The Cicero Crisis", derivation: "wiki_resource_group" };
            }
            if (/OxiumAlloy/.test(pathStr)) {
                return { releaseId: "u11.9", evidenceUrl: "https://wiki.warframe.com/w/Oxium", section: "Update 11.9: Oxium Espionage", derivation: "wiki_resource_group" };
            }
            if (/ArgonCrystal/.test(pathStr)) {
                return { releaseId: "u13.0", evidenceUrl: "https://wiki.warframe.com/w/Argon_Crystal", section: "Update 13.0: Dark Sectors", derivation: "wiki_resource_group" };
            }
            if (/Cryotic/.test(pathStr)) {
                return { releaseId: "u14.5", evidenceUrl: "https://wiki.warframe.com/w/Cryotic", section: "Update 14.5: Operation: Cryotic Front", derivation: "wiki_resource_group" };
            }
            if (/Tellurium/.test(pathStr)) {
                return { releaseId: "u15.7.2", evidenceUrl: "https://wiki.warframe.com/w/Tellurium", section: "Hotfix 15.7.2: Tellurium", derivation: "wiki_resource_group" };
            }
            if (/Alertium/.test(pathStr)) {
                return { releaseId: "u17.12", evidenceUrl: "https://wiki.warframe.com/w/Nitain_Extract", section: "Update 17.12: Nitain Extract", derivation: "wiki_resource_group" };
            }
            if (/LuminousItem|VoidTearDrop/.test(pathStr) || name === "Void Traces") {
                return { releaseId: "u19.sotr.0", evidenceUrl: "https://wiki.warframe.com/w/Void_Traces", section: "Update: Specters of the Rail 0.0", derivation: "wiki_resource_group" };
            }
            if (/Endo|Sarracenia|Frostleaf|LunarPitcher|RuksClaw|VestanMoss|MossGroundCover|PitcherPlant|CobraLotus|IceFlower|Tumbleweed/i.test(pathStr) || name === "Endo") {
                return { releaseId: "u19.tsg.0", evidenceUrl: "https://wiki.warframe.com/w/The_Silver_Grove", section: "Update: The Silver Grove", derivation: "wiki_resource_group" };
            }
            if (/Kuva$/.test(pathStr) || name === "Kuva") {
                return { releaseId: "u19.0", evidenceUrl: "https://wiki.warframe.com/w/Kuva", section: "Update 19.0: The War Within", derivation: "wiki_resource_group" };
            }
            if (/GrnFlameSpearPart/.test(pathStr)) {
                return { releaseId: "u19.4", evidenceUrl: "https://wiki.warframe.com/w/Javlok_Capacitor", section: "Update 19.4: Javlok Capacitor", derivation: "wiki_resource_group" };
            }
            if (/AmbulasDataFragment/.test(pathStr)) {
                return { releaseId: "u20.4", evidenceUrl: "https://wiki.warframe.com/w/Operation:_Ambulas_Reborn", section: "Update 20.4: Operation: Ambulas Reborn", derivation: "wiki_resource_group" };
            }
            if (/RazorbackCipherPart/.test(pathStr)) {
                return { releaseId: "u20.5.2", evidenceUrl: "https://wiki.warframe.com/w/Razorback_Cipher", section: "Hotfix 20.5.2: Cryptographic ALU", derivation: "wiki_resource_group" };
            }
            if (/SentientSecretItem/.test(pathStr)) {
                return { releaseId: "u22.12", evidenceUrl: "https://wiki.warframe.com/w/Update_22#Update_22.12", section: "Update 22.12: Shrine of the Eidolon — Riven Transmuter", derivation: "wiki_resource_group" };
            }
            if (/Eidolon\/|Gems\/Eidolon|Fish\/Eidolon|Quills\/|SentientShard/i.test(pathStr)) {
                return { releaseId: "u22.0", evidenceUrl: "https://wiki.warframe.com/w/Update_22", section: "Update 22.0: Plains of Eidolon", derivation: "wiki_resource_group" };
            }
            if (/PyrusEssence|RelayReconstruction|TremberaEssence/i.test(pathStr) || /Pyrus Essence|Relay Strut|Trembera/i.test(name)) {
                return { releaseId: "u23.6", evidenceUrl: "https://wiki.warframe.com/w/The_Pyrus_Project", section: "Update 23.6: The Pyrus Project", derivation: "wiki_resource_group" };
            }
            if (/Elitium|VitusEssence/i.test(pathStr) || name === "Vitus Essence") {
                return { releaseId: "u23.10", evidenceUrl: "https://wiki.warframe.com/w/Vitus_Essence", section: "Update 23.10: Chimera Prologue", derivation: "wiki_resource_group" };
            }
            if (/CorpusWidget[ABC]Item|CrismaToroid| ArachnoidCamper/i.test(pathStr) || /^(?:Atmo|Gyromag|Repeller) Systems$|^Crisma Toroid$/.test(name)) {
                return { releaseId: "u24.2", evidenceUrl: "https://wiki.warframe.com/w/Crisma_Toroid", section: "Update 24.2: The Profit-Taker", derivation: "wiki_resource_group" };
            }
            if (/UmbraForma/i.test(pathStr) || name === "Umbra Forma") {
                return { releaseId: "u24.3", evidenceUrl: "https://wiki.warframe.com/w/Umbra_Forma", section: "Update 24.3: Nightwave Series 1", derivation: "wiki_resource_group" };
            }
            if (/LazuliteToroid|ExploiterOrb/i.test(pathStr) || name === "Lazulite Toroid") {
                return { releaseId: "u24.4", evidenceUrl: "https://wiki.warframe.com/w/Lazulite_Toroid", section: "Update 24.4: Operation: Buried Debts", derivation: "wiki_resource_group" };
            }
            if (/AuraForma/i.test(pathStr) && !/Omni/i.test(name)) {
                return { releaseId: "u24.8", evidenceUrl: "https://wiki.warframe.com/w/Aura_Forma", section: "Update 24.8", derivation: "wiki_resource_group" };
            }
            if (/Solaris\/|Venus\/|Fish\/Solaris|Gems\/Solaris/i.test(pathStr)) {
                return { releaseId: "u24.0", evidenceUrl: "https://wiki.warframe.com/w/Update_24", section: "Update 24.0: Fortuna", derivation: "wiki_resource_group" };
            }
            if (/Hexenon/i.test(pathStr) || name === "Hexenon") {
                return { releaseId: "u25.0", evidenceUrl: "https://wiki.warframe.com/w/Update_25", section: "Update 25.0: The Jovian Concord", derivation: "wiki_resource_group" };
            }
            if (/RivenSliver|CapturedGrineerLichToken/i.test(pathStr) || name === "Riven Sliver") {
                return { releaseId: "u26.0", evidenceUrl: "https://wiki.warframe.com/w/Update_26", section: "Update 26.0: The Old Blood", derivation: "wiki_resource_group" };
            }
            if (/^(?:Carbides|Copernics|Cubic Diodes|Pustrels)$/.test(name)) {
                return { releaseId: "u26.1", evidenceUrl: "https://wiki.warframe.com/w/Carbides", section: "Update 26.1: Rising Tide", derivation: "wiki_resource_group" };
            }
            if (/SentientAnomalyItem/i.test(pathStr) || name === "Anomaly Shard") {
                return { releaseId: "u27.0.12", evidenceUrl: "https://wiki.warframe.com/w/Anomaly_Shard", section: "Hotfix 27.0.12: Sentient Anomaly", derivation: "wiki_resource_group" };
            }
            if (/StanceForma/i.test(pathStr) || name === "Stance Forma") {
                return { releaseId: "u27.3", evidenceUrl: "https://wiki.warframe.com/w/Stance_Forma", section: "Update 27.3: Operation: Scarlet Spear", derivation: "wiki_resource_group" };
            }
            if (/CephalonFissureTimePointItem/i.test(pathStr) || name === "Cephalite Resonance") {
                return { releaseId: "u27.5", evidenceUrl: "https://wiki.warframe.com/w/Cephalite_Resonance", section: "Update 27.5: Nightwave Series 3", derivation: "wiki_resource_group" };
            }
            if (/RailjackMiscItems/i.test(pathStr)) {
                return { releaseId: "u27.0", evidenceUrl: "https://wiki.warframe.com/w/Update_27", section: "Update 27.0: Empyrean", derivation: "wiki_resource_group" };
            }
            if (/GranumCrown|Crowns\/Crown/i.test(pathStr) || /Granum Crown/i.test(name)) {
                return { releaseId: "u28.0", evidenceUrl: "https://wiki.warframe.com/w/Granum_Crown", section: "Update 28.0: The Deadlock Protocol", derivation: "wiki_resource_group" };
            }
            if (/SteelEssence/i.test(pathStr) || name === "Steel Essence") {
                return { releaseId: "u28.1", evidenceUrl: "https://wiki.warframe.com/w/Steel_Essence", section: "Update 28.1: The Steel Path", derivation: "wiki_resource_group" };
            }
            if (/ThanomechPart|NecramechWeapon|Bonewidow|Morgha/i.test(pathStr) || /^(?:Bonewidow|Morgha|Damaged Necramech Weapon)/.test(name)) {
                return { releaseId: "u29.5", evidenceUrl: "https://wiki.warframe.com/w/Update_29#Update_29.5", section: "Update 29.5: Deimos: Arcana", derivation: "wiki_resource_group" };
            }
            if (/Deimos\/|InfestedMicroplanet\/|Fish\/Deimos|Gems\/Deimos/i.test(pathStr)) {
                return { releaseId: "u29.0", evidenceUrl: "https://wiki.warframe.com/w/Update_29", section: "Update 29.0: Heart of Deimos", derivation: "wiki_resource_group" };
            }
            if (/CorruptedHolokey|CapturedCorpusLichToken/i.test(pathStr) || name === "Corrupted Holokey") {
                return { releaseId: "u30.5", evidenceUrl: "https://wiki.warframe.com/w/Corrupted_Holokey", section: "Update 30.5: Sisters of Parvos", derivation: "wiki_resource_group" };
            }
            if (/PrimeResurgence|^Aya$|^Regal Aya$/i.test(name) || /VaultTraderCurrency/i.test(pathStr)) {
                return { releaseId: "u30.9.4", evidenceUrl: "https://wiki.warframe.com/w/Aya", section: "Hotfix 30.9.4: Prime Resurgence", derivation: "wiki_resource_group" };
            }
            if (/ArchonCrystal(?:Green|Orange|Violet)/i.test(pathStr) || /\b(?:Emerald|Topaz|Violet) Archon Shard\b/i.test(name)) {
                return { releaseId: "u35.0", evidenceUrl: "https://wiki.warframe.com/w/Archon_Shard", section: "Update 35.0: Whispers in the Walls — Coalescent Archon Shards", derivation: "wiki_resource_group" };
            }
            if (/NarmerIsoplast|ArchonCrystal/i.test(pathStr) || name === "Narmer Isoplast") {
                return { releaseId: /ArchonCrystal/i.test(pathStr) ? "u32.0" : "u31.0", evidenceUrl: /ArchonCrystal/i.test(pathStr) ? "https://wiki.warframe.com/w/Archon_Shard" : "https://wiki.warframe.com/w/Update_31", section: /ArchonCrystal/i.test(pathStr) ? "Update 32.0: Veilbreaker — Archon Shards" : "Update 31.0: The New War", derivation: "wiki_resource_group" };
            }
            if (/Zariman\//i.test(pathStr) && !/EntropicKuva/i.test(pathStr)) {
                return { releaseId: "u31.5", evidenceUrl: "https://wiki.warframe.com/w/Update_31#Update_31.5", section: "Update 31.5: Angels of the Zariman", derivation: "wiki_resource_group" };
            }
            if (name === "Stock" || /KahlCurrency/i.test(pathStr)) {
                return { releaseId: "u32.0", evidenceUrl: "https://wiki.warframe.com/w/Update_32", section: "Update 32.0: Veilbreaker", derivation: "wiki_resource_group" };
            }
            if (/LuaThraxPlasm/i.test(pathStr) || name === "Lua Thrax Plasm") {
                return { releaseId: "u32.2", evidenceUrl: "https://wiki.warframe.com/w/Lua_Thrax_Plasm", section: "Update 32.2: Lua's Prey", derivation: "wiki_resource_group" };
            }
            if (/Belric|Rania|MirrorDefenseCrystal/i.test(pathStr) || /Crystal Fragment$/i.test(name)) {
                return { releaseId: "u32.3", evidenceUrl: "https://wiki.warframe.com/w/Update_32#Update_32.3", section: "Update 32.3: Citrine's Last Wish", derivation: "wiki_resource_group" };
            }
            if (/KullervosBane/i.test(pathStr) || name === "Kullervo's Bane") {
                return { releaseId: "u33.5", evidenceUrl: "https://wiki.warframe.com/w/Update_33#Update_33.5", section: "Update 33.5: The Seven Crimes of Kullervo", derivation: "wiki_resource_group" };
            }
            if (/Duviri\//i.test(pathStr)) {
                return { releaseId: "u33.0", evidenceUrl: "https://wiki.warframe.com/w/The_Duviri_Paradox", section: "Update 33.0: The Duviri Paradox", derivation: "wiki_resource_group" };
            }
            if (/Gargoyle|GrotesqueSplinter|CurseOf/i.test(pathStr) || /Grotesque Splinter|Curse Of/i.test(name)) {
                return { releaseId: "u35.0.3", evidenceUrl: "https://wiki.warframe.com/w/Grotesque_Splinter", section: "Hotfix 35.0.3: Operation: Gargoyle's Cry", derivation: "wiki_resource_group" };
            }
            if (/VesselCapillaries/i.test(pathStr) || name === "Vessel Capillaries") {
                return { releaseId: "u35.5", evidenceUrl: "https://wiki.warframe.com/w/Vessel_Capillaries", section: "Update 35.5: Dante Unbound", derivation: "wiki_resource_group" };
            }
            if (/EntratiLab\//i.test(pathStr)) {
                return { releaseId: "u35.0", evidenceUrl: "https://wiki.warframe.com/w/Stela", section: "Update 35.0: Whispers in the Walls", derivation: "wiki_resource_group" };
            }
            if (/JadeShadowsPart2/i.test(pathStr)) {
                return { releaseId: "u43.0", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/43-0-0", section: "Update 43.0: Jade Shadows: Constellations", derivation: "de_patch_notes" };
            }
            if (/JadeShadows\//i.test(pathStr)) {
                return { releaseId: "u36.0", evidenceUrl: "https://wiki.warframe.com/w/Update_36:_Jade_Shadows", section: "Update 36.0: Jade Shadows", derivation: "wiki_resource_group" };
            }
            if (/FatePearl|ShrineDefense/i.test(pathStr) || name === "Fate Pearl") {
                return { releaseId: "u37.0", evidenceUrl: "https://wiki.warframe.com/w/Fate_Pearl", section: "Update 37.0: Koumei & the Five Fates", derivation: "wiki_resource_group" };
            }
            if (/1999ResourceDefense|CapturedInfestedLichToken|OmniForma/i.test(pathStr) || name === "Beating Heartstrings" || name === "Omni Forma") {
                return { releaseId: "u38.5", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/38-5-0", section: "Update 38.5: Techrot Encore", derivation: "de_patch_notes" };
            }
            if (/1999Wf\//i.test(pathStr)) {
                return { releaseId: "u38.0", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/38-0-0", section: "Update 38.0: Warframe: 1999", derivation: "de_patch_notes" };
            }
            if (/NokkoColony|Deepmines|Fergolyte/i.test(pathStr) || name === "Fergolyte") {
                return { releaseId: "u40.0", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/40-0-0", section: "Update 40.0: The Vallis Undermind", derivation: "de_patch_notes" };
            }
            if (/TauFornax\/|TauPerita\//i.test(pathStr)) {
                return { releaseId: "u45.0", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/45-0-0", section: "Update 45.0: Warframe: Tau", derivation: "de_patch_notes" };
            }
            if (/Tau\/Resources\/Twelve|CoHResource/i.test(pathStr)) {
                return { releaseId: "u41.0", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/41-0-0", section: "Update 41.0: The Old Peace", derivation: "de_patch_notes" };
            }
        }

        // Railjack equipment
        if (cat === "railjack") {
            if (/IceSniper|ShrapnelShotgun|ElectricTether|Glazio|Laith|Talyn|Vort/i.test(pathStr) || /^(?:Glazio|Laith|Talyn|Vort)\b/i.test(name)) {
                return { releaseId: "u29.10", evidenceUrl: "https://wiki.warframe.com/w/Update_29#Update_29.10", section: "Update 29.10: Corpus Proxima & The New Railjack", derivation: "wiki_railjack" };
            }
            if (/CrewShip\//i.test(pathStr)) {
                return { releaseId: "u27.0", evidenceUrl: "https://wiki.warframe.com/w/Update_27", section: "Update 27.0: Empyrean", derivation: "wiki_railjack" };
            }
        }

        // Incarnon Genesis Adapters
        if (pathStr.includes("/IncarnonAdapters/")) {
            if (/Boar|Gammacor|Angstrum|Gorgon|Anku/i.test(pathStr)) {
                return { releaseId: "u33.6", evidenceUrl: "https://wiki.warframe.com/w/Update_33#Update_33.6", section: "Update 33.6: Echoes of Duviri — Incarnon Genesis Wave 2", derivation: "wiki_incarnon" };
            }
            return { releaseId: "u33.0", evidenceUrl: "https://wiki.warframe.com/w/The_Duviri_Paradox", section: "Update 33.0: The Duviri Paradox — Circuit Incarnon Genesis", derivation: "wiki_incarnon" };
        }

        // Beast Claws, Lizzie, Vinquibus, Tauron Antiques, Sevagoth's Shadow, Peely Pix, Landing Crafts & Precepts
        if (pathStr === "/Lotus/Types/Enemies/Orokin/Entrati/EntratiTech/NechroTech/ExaltedArtilleryWeapon") {
            return { releaseId: "u29.0", evidenceUrl: "https://wiki.warframe.com/w/Arquebex", section: "Update 29.0: Heart of Deimos — Voidrig Arquebex", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Types/Enemies/Orokin/Entrati/EntratiTech/NechroTech/AbilitySword/NechroTechSwordWeapon") {
            return { releaseId: "u29.5", evidenceUrl: "https://wiki.warframe.com/w/Ironbride", section: "Update 29.5: Deimos: Arcana — Bonewidow Ironbride", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Types/Friendly/PlayerControllable/Weapons/DuviriDualSwordsWeapon") {
            return { releaseId: "u33.0", evidenceUrl: "https://wiki.warframe.com/w/Sun_%26_Moon", section: "Update 33.0: The Duviri Paradox — Sun & Moon", derivation: "wiki_equipment" };
        }
        if (/^\/Lotus\/Weapons\/Archon\/Melee\/.*PlayerWep$/.test(pathStr)) {
            return { releaseId: "u31.0", evidenceUrl: "https://wiki.warframe.com/w/Update_31", section: "Update 31.0: The New War — Archon Melee Weapons", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem") {
            return { releaseId: "u34.0", evidenceUrl: "https://wiki.warframe.com/w/Abyssal_Zone", section: "Update 34.0: Abyss of Dagath — Abyssal Beacon", derivation: "wiki_gear" };
        }
        if (/^\/Lotus\/Types\/Keys\/GrendelKey[ABC]$/.test(pathStr)) {
            return { releaseId: "u26.0", evidenceUrl: "https://wiki.warframe.com/w/Grendel", section: "Update 26.0: The Old Blood — Grendel Locators", derivation: "wiki_gear" };
        }
        if (pathStr === "/Lotus/Types/Keys/AssassinateVayHekKey") {
            return { releaseId: "u15.5", evidenceUrl: "https://wiki.warframe.com/w/Mutalist_Alad_V_Assassinate_Key", section: "Update 15.5: Mutalist Incursions", derivation: "wiki_gear" };
        }
        if (pathStr === "/Lotus/Types/Keys/Nightwave/GlassmakerBossFightKey") {
            return { releaseId: "u29.2", evidenceUrl: "https://wiki.warframe.com/w/Nihil", section: "Update 29.2: Nihil's Oubliette Key", derivation: "wiki_gear" };
        }
        if (pathStr === "/Lotus/Types/Keys/VeyHekKey") {
            return { releaseId: "u13.0", evidenceUrl: "https://wiki.warframe.com/w/Vay_Hek_Frequency_Triangulator", section: "Update 13.0: Dark Sectors — Vay Hek Frequency Triangulator", derivation: "wiki_gear" };
        }
        if (pathStr === "/Lotus/Types/Keys/NightmareKeyShipyardsRetrieval") {
            return { releaseId: "u12.4", evidenceUrl: "https://wiki.warframe.com/w/Tethra%27s_Doom", section: "Update 12.4: Tethra's Doom — Tethra Shield Cipher", derivation: "wiki_gear" };
        }
        if (pathStr === "/Lotus/Types/Keys/CorpusCaptureKey") {
            return { releaseId: "u9.5", evidenceUrl: "https://wiki.warframe.com/w/Corpus_Void_Key", section: "Update 9.5: Operation: Arid Fear — Corpus Void Key", derivation: "wiki_gear" };
        }
        if (isHistoricalOrokinVoidKey(pathStr)) {
            const isTier4 = /Tier4/i.test(pathStr);
            return {
                releaseId: isTier4 ? "u13.7" : "u8.0",
                evidenceUrl: "https://wiki.warframe.com/w/Void_Keys",
                section: isTier4 ? "Update 13.7: Tower IV Void Keys (retired in SotR)" : "Update 8.0: Rise of the Warlords — Orokin Tower Void Keys (retired in SotR)",
                derivation: "wiki_historical_key",
            };
        }
        if (pathStr.includes("/BeastWeapons/")) {
            return { releaseId: "u37.0", evidenceUrl: "https://wiki.warframe.com/w/Update_37", section: "Update 37.0: Companion Rework Part 2 — Beast Claws", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Powersuits/Temple/ExaltedGuitar") {
            return { releaseId: "u38.5", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/38-5-0", section: "Update 38.5: Techrot Encore — Temple & Lizzie", derivation: "de_patch_notes" };
        }
        if (pathStr === "/Lotus/Weapons/Tenno/Bayonet/TnBayonetMeleeWeapon" || pathStr.includes("/CosmeticEnhancers/Antiques/")) {
            return { releaseId: "u41.0", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/41-0-0", section: "Update 41.0: The Old Peace", derivation: "de_patch_notes" };
        }
        if (pathStr === "/Lotus/Powersuits/Yareli/BoardPrimeSuit") {
            return { releaseId: "u38.6", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/38-6-0", section: "Update 38.6: Yareli Prime — Merulina Prime", derivation: "de_patch_notes" };
        }
        if (pathStr === "/Lotus/Types/Game/ShipScenes/NidusPrimeScene") {
            return { releaseId: "u30.7", evidenceUrl: "https://wiki.warframe.com/w/Nidus/Prime", section: "Update 30.7: Nidus Prime — Infested Orbiter Decorations", derivation: "wiki_expansion_set" };
        }
        if (pathStr === "/Lotus/Types/Game/ShipScenes/ChristmasScene") {
            return { releaseId: "u15.6", evidenceUrl: "https://wiki.warframe.com/w/Festive_Interior_Decorations", section: "Update 15.6: Festive Interior Decorations", derivation: "wiki_expansion_set" };
        }
        if (pathStr === "/Lotus/Types/Game/ShipScenes/HalloweenScene") {
            return { releaseId: "u29.2.3", evidenceUrl: "https://wiki.warframe.com/w/Orbiter", section: "Hotfix 29.2.3: Nights of Naberus — Haunted Interior Decorations", derivation: "wiki_expansion_set" };
        }
        if (pathStr === "/Lotus/Types/Game/ShipScenes/ChineseNewYearScene") {
            return { releaseId: "u29.8", evidenceUrl: "https://wiki.warframe.com/w/Lunar_Renewal", section: "Update 29.8: Lunar Renewal — Spring Festival Interior Decorations", derivation: "wiki_expansion_set" };
        }
        if (pathStr === "/Lotus/Types/Game/ShipScenes/PrimeLisetFiligreeScene") {
            return { releaseId: "u19.2", evidenceUrl: "https://wiki.warframe.com/w/Filigree_Prime_Decoration", section: "Update 19.2: Valkyr Prime Access — Filigree Prime Decoration", derivation: "wiki_expansion_set" };
        }
        if (pathStr === "/Lotus/Types/Game/ShipScenes/CorpusShipScene") {
            return { releaseId: "u28.0", evidenceUrl: "https://wiki.warframe.com/w/Update_28", section: "Update 28.0: The Deadlock Protocol — Corpus Interior Decorations", derivation: "wiki_expansion_set" };
        }
        if (pathStr === "/Lotus/Weapons/Tenno/HackingDevices/TnHackingDevice/TnHackingDeviceWeapon") {
            return { releaseId: "u26.0", evidenceUrl: "https://wiki.warframe.com/w/Parazon", section: "Update 26.0: The Old Blood — Parazon", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Types/Recipes/Components/FormaBlueprint") {
            return { releaseId: "u8.0", evidenceUrl: "https://wiki.warframe.com/w/Forma", section: "Update 8.0: Rise of the Warlords — Forma Blueprint", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Types/Items/Emotes/GeminiEmote") {
            return { releaseId: "u38.0", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/38-0-0", section: "Update 38.0: Warframe: 1999 — Gemini Emotes", derivation: "de_patch_notes" };
        }
        if (pathStr === "/Lotus/Powersuits/Wraith/Reaper" || pathStr === "/Lotus/Weapons/Tenno/Melee/MeleeTrees/ReaperMeleeTree") {
            return { releaseId: "u30.0", evidenceUrl: "https://wiki.warframe.com/w/Update_30", section: "Update 30.0: Call of the Tempestarii — Sevagoth's Shadow", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Weapons/Tenno/Melee/MeleeTrees/PacifistMeleeTree") {
            return { releaseId: "u24.2", evidenceUrl: "https://wiki.warframe.com/w/Update_24#Update_24.2", section: "Update 24.2: The Profit-Taker — Baruuk Serene Storm", derivation: "wiki_equipment" };
        }
        if (pathStr.includes("PeelyPix") || pathStr.startsWith("/Lotus/Upgrades/Stickers/")) {
            return { releaseId: "u38.5", evidenceUrl: "https://www.warframe.com/en/patch-notes/pc/38-5-0", section: "Update 38.5: Techrot Encore — Temporal Archimedea Peely Pix", derivation: "de_patch_notes" };
        }
        if (/WildGingerBPlantItem/i.test(pathStr)) {
            return { releaseId: "u19.tsg.0", evidenceUrl: "https://wiki.warframe.com/w/Frostleaf", section: "Update: The Silver Grove — Frostleaf", derivation: "wiki_resource_group" };
        }
        if (pathStr === "/Lotus/Types/Items/Ships/DefaultShip") {
            return { releaseId: "u14.0", evidenceUrl: "https://wiki.warframe.com/w/Liset", section: "Update 14.0: The Mad Cephalon — Liset", derivation: "wiki_equipment" };
        }
        if (/LandingCraftRecipes\/Mantys\/|\/Ships\/MantysShip$/i.test(pathStr)) {
            return { releaseId: "u17.5", evidenceUrl: "https://wiki.warframe.com/w/Mantis", section: "Update 17.5: The Jordas Precept — Mantis Landing Craft", derivation: "wiki_equipment" };
        }
        if (/LandingCraftRecipes\/BlueSky\/|\/Ships\/BlueSkyShip$/i.test(pathStr)) {
            return { releaseId: "u18.0", evidenceUrl: "https://wiki.warframe.com/w/Scimitar", section: "Update 18.0: The Second Dream — Scimitar Landing Craft", derivation: "wiki_equipment" };
        }
        if (/LandingCraftRecipes\/Gyroscope\/|\/Ships\/GyroscopeShip$/i.test(pathStr)) {
            return { releaseId: "u18.5", evidenceUrl: "https://wiki.warframe.com/w/Xiphos", section: "Update 18.5: Sands of Inaros — Xiphos Landing Craft", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Types/Items/Ships/GrineerShip") {
            return { releaseId: "u32.1", evidenceUrl: "https://wiki.warframe.com/w/Skaut", section: "Update 32.1: Echoes of Veilbreaker — Skaut Landing Craft", derivation: "wiki_equipment" };
        }
        if (/LandingCraftRecipes\/ZarimanShip\/|\/Ships\/ZarimanShip$/i.test(pathStr)) {
            return { releaseId: "u31.6", evidenceUrl: "https://wiki.warframe.com/w/Parallax", section: "Update 31.6: Echoes of the Zariman — Parallax Landing Craft", derivation: "wiki_equipment" };
        }
        if (/LandingCraftRecipes\/NightwaveShip\//i.test(pathStr)) {
            return { releaseId: "u27.5", evidenceUrl: "https://wiki.warframe.com/w/Nightwave_(Landing_Craft)", section: "Update 27.5: Nightwave Series 3 — Nightwave Landing Craft", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Types/Items/RelayRebuild/PhaseOneClanItemBlueprint") {
            return { releaseId: "u23.6", evidenceUrl: "https://wiki.warframe.com/w/The_Pyrus_Project", section: "Update 23.6: The Pyrus Project", derivation: "wiki_resource_group" };
        }
        if (pathStr === "/Lotus/Types/Recipes/Railjack/RailjackCephalonBlueprint") {
            return { releaseId: "u26.1", evidenceUrl: "https://wiki.warframe.com/w/Update_26#Update_26.1", section: "Update 26.1: Rising Tide — Cephalon Cy", derivation: "wiki_railjack" };
        }
        if (/EventSnipetronBlueprint|WeaponParts\/Snipetron/i.test(pathStr)) {
            return { releaseId: "u0.0", evidenceUrl: "https://wiki.warframe.com/w/Snipetron", section: "Closed Beta / Vanilla — Snipetron", derivation: "wiki_equipment" };
        }
        if (/Upgrades\/Skins\/Horse\/Horse.*Drapery/i.test(pathStr) || /Gameplay\/Duviri\//i.test(pathStr)) {
            return { releaseId: "u33.0", evidenceUrl: "https://wiki.warframe.com/w/The_Duviri_Paradox", section: "Update 33.0: The Duviri Paradox", derivation: "wiki_expansion_set" };
        }
        if (/SentientShards\/LephantisShardItem/i.test(pathStr)) {
            return { releaseId: "u22.3", evidenceUrl: "https://wiki.warframe.com/w/Operation:_Plague_Star", section: "Update 22.3: Operation: Plague Star — Hemocyte Cystolith", derivation: "wiki_resource_group" };
        }
        if (/SentientShards\/SentientShard/i.test(pathStr) || /Game\/FishBait\/(?:Both|Night|Day|Generic)/i.test(pathStr)) {
            return { releaseId: "u22.0", evidenceUrl: "https://wiki.warframe.com/w/Update_22", section: "Update 22.0: Plains of Eidolon", derivation: "wiki_resource_group" };
        }
        if (/Items\/Deimos\/AnimalTag/i.test(pathStr)) {
            return { releaseId: "u29.0", evidenceUrl: "https://wiki.warframe.com/w/Update_29", section: "Update 29.0: Heart of Deimos — Conservation Tags", derivation: "wiki_expansion_set" };
        }
        if (/Gameplay\/EntratiLab\/Quest\/GargoyleMiscItem/i.test(pathStr)) {
            return { releaseId: "u35.0.3", evidenceUrl: "https://wiki.warframe.com/w/Grotesque_Splinter", section: "Hotfix 35.0.3: Operation: Gargoyle's Cry — Jahu Gargoyle", derivation: "wiki_expansion_set" };
        }
        if (pathStr === "/Lotus/Types/Sentinels/SentinelPrecepts/SwiftDeth") {
            return { releaseId: "u8.0", evidenceUrl: "https://wiki.warframe.com/w/Dethcube", section: "Update 8.0: Rise of the Warlords — Dethcube Swift Deth", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Types/Sentinels/SentinelPrecepts/BoomStick" || pathStr === "/Lotus/Upgrades/Mods/Warframe/AvatarPowerToHealthOnDeathMod" || pathStr === "/Lotus/Upgrades/Mods/Warframe/AvatarSlideBoostMod") {
            return { releaseId: "u10.0", evidenceUrl: "https://wiki.warframe.com/w/Update_10", section: "Update 10.0: Shadows of the Dead", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Weapons/Tenno/Melee/MeleeTrees/StaffCmbOneMeleeTree") {
            return { releaseId: "u13.0", evidenceUrl: "https://wiki.warframe.com/w/Update_13", section: "Update 13.0: Dark Sectors — Melee 2.0 Stances", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Types/Sentinels/SentinelPrecepts/LocateCreatures") {
            return { releaseId: "u24.0", evidenceUrl: "https://wiki.warframe.com/w/Oxylus", section: "Update 24.0: Fortuna — Oxylus Precept", derivation: "wiki_equipment" };
        }
        if (pathStr === "/Lotus/Types/Sentinels/SentinelPrecepts/TnCrossAttack") {
            return { releaseId: "u19.10", evidenceUrl: "https://wiki.warframe.com/w/Taxon", section: "Update 19.10: Taxon Retarget Precept", derivation: "wiki_equipment" };
        }
        if (/NightwaveAkjagaraAugmentMod|NightwaveTigrisAugmentMod/i.test(pathStr)) {
            return { releaseId: "u31.2", evidenceUrl: "https://wiki.warframe.com/w/Nightwave/Nora%27s_Mix_Volume_1", section: "Update 31.2: Nora's Mix Vol. 1", derivation: "wiki_equipment" };
        }
        if (/NightwaveGorgonAugmentMod|NightwaveZylokAugmentMod/i.test(pathStr)) {
            return { releaseId: "u32.2", evidenceUrl: "https://wiki.warframe.com/w/Update_32#Update_32.2", section: "Update 32.2: Nora's Mix Vol. 3", derivation: "wiki_equipment" };
        }
        if (/Game\/KubrowPet\//i.test(pathStr)) {
            return { releaseId: "u14.0", evidenceUrl: "https://wiki.warframe.com/w/Update_14", section: "Update 14.0: The Mad Cephalon — Kubrows", derivation: "wiki_equipment" };
        }
        if (/Game\/CatbrowPet\/CatbrowGeneticSignature/i.test(pathStr)) {
            return { releaseId: "u19.sotr.0", evidenceUrl: "https://wiki.warframe.com/w/Update_19#Update:_Specters_of_the_Rail", section: "Update: Specters of the Rail — Kavats", derivation: "wiki_equipment" };
        }
        if (/HoverboardParts/i.test(pathStr)) {
            const isDeimos = /Infested|Fever|Gristle|Nodulite|Steeba/i.test(pathStr) || /Feverspine|Gristlebuck|Nodulite|Steeba/i.test(name);
            return {
                releaseId: isDeimos ? "u29.0" : "u24.0",
                evidenceUrl: isDeimos ? "https://wiki.warframe.com/w/Update_29" : "https://wiki.warframe.com/w/Update_24",
                section: isDeimos ? "Update 29.0: Heart of Deimos — Infested K-Drive" : "Update 24.0: Fortuna — K-Drive Parts",
                derivation: "wiki_modular",
            };
        }
        if (/SUModularSecondarySet1|InfKitGun/i.test(pathStr)) {
            const isDeimos = /InfKitGun/i.test(pathStr);
            const isPrimary = /PrimaryGrip|Brash|Shrewd|Steadyslam|Tremor/i.test(pathStr);
            return {
                releaseId: isDeimos ? "u29.5" : isPrimary ? "u28.0" : "u24.0",
                evidenceUrl: isDeimos ? "https://wiki.warframe.com/w/Update_29#Update_29.5" : isPrimary ? "https://wiki.warframe.com/w/Update_28" : "https://wiki.warframe.com/w/Update_24",
                section: isDeimos ? "Update 29.5: Deimos: Arcana — Infested Kitguns" : isPrimary ? "Update 28.0: The Deadlock Protocol — Primary Kitgun Grips" : "Update 24.0: Fortuna — Kitguns",
                derivation: "wiki_modular",
            };
        }
        if (/OperatorAmplifiers\/Set1|Corpus\/OperatorAmplifiers/i.test(pathStr)) {
            const isFortuna = /Corpus\/OperatorAmplifiers/i.test(pathStr);
            return {
                releaseId: isFortuna ? "u24.2" : "u22.0",
                evidenceUrl: isFortuna ? "https://wiki.warframe.com/w/Update_24#Update_24.2" : "https://wiki.warframe.com/w/Update_22",
                section: isFortuna ? "Update 24.2: The Profit-Taker — Little Duck Amp Parts" : "Update 22.0: Plains of Eidolon — Quills Amp Parts",
                derivation: "wiki_modular",
            };
        }

        // Expansion-scoped Gear, Decorations, Scenes & Sigils
        if (/ZarimanApartment|PhotoBooth\/Zariman/i.test(pathStr)) {
            return { releaseId: "u31.5", evidenceUrl: "https://wiki.warframe.com/w/Update_31#Update_31.5", section: "Update 31.5: Angels of the Zariman — Dormizone & Scenes", derivation: "wiki_expansion_set" };
        }
        if (/ShipDecos\/Duviri|Props\/LisetPropDUV/i.test(pathStr)) {
            return { releaseId: "u33.0", evidenceUrl: "https://wiki.warframe.com/w/The_Duviri_Paradox", section: "Update 33.0: The Duviri Paradox — Decorations", derivation: "wiki_expansion_set" };
        }
        if (/ShipDecos\/NewWar|NewWar2021/i.test(pathStr)) {
            return { releaseId: "u31.0", evidenceUrl: "https://wiki.warframe.com/w/Update_31", section: "Update 31.0: The New War", derivation: "wiki_expansion_set" };
        }
        if (/CorpusGreedRelief/i.test(pathStr)) {
            return { releaseId: "u28.0", evidenceUrl: "https://wiki.warframe.com/w/Update_28", section: "Update 28.0: The Deadlock Protocol — Tenets of Parvos Reliefs", derivation: "wiki_expansion_set" };
        }
        if (/ScarletSpear/i.test(pathStr)) {
            return { releaseId: "u27.3", evidenceUrl: "https://wiki.warframe.com/w/Update_27#Update_27.3", section: "Update 27.3: Operation: Scarlet Spear", derivation: "wiki_expansion_set" };
        }
        if (/ShipDecos\/Deimos|PhotoBooth\/Entrati|Conservation\/Deimos|FishBait\/Infested/i.test(pathStr)) {
            return { releaseId: "u29.0", evidenceUrl: "https://wiki.warframe.com/w/Update_29", section: "Update 29.0: Heart of Deimos", derivation: "wiki_expansion_set" };
        }
        if (/ShipDecos\/Venus|FishBait\/Venus|Conservation\/.*Snow/i.test(pathStr)) {
            return { releaseId: "u24.0", evidenceUrl: "https://wiki.warframe.com/w/Update_24", section: "Update 24.0: Fortuna", derivation: "wiki_expansion_set" };
        }
        if (/SyndicateSigil(?:SteelMeridian|ArbitersOfHexis|CephalonSuda|PerrinSequence|RedVeil|NewLoka)/i.test(pathStr)) {
            return { releaseId: "u15.0", evidenceUrl: "https://wiki.warframe.com/w/Update_15", section: "Update 15.0: Archwing — Relay Syndicates & Sigils", derivation: "wiki_expansion_set" };
        }
        if (/SyndicateSigilConclave/i.test(pathStr)) {
            return { releaseId: "u16.0", evidenceUrl: "https://wiki.warframe.com/w/Update_16", section: "Update 16.0: Sanctuary — Conclave Syndicate Sigils", derivation: "wiki_expansion_set" };
        }
        if (/Upgraded\/(?:Health|Shield|Damage|Speed)DebuffKey/i.test(pathStr)) {
            return { releaseId: "u10.3", evidenceUrl: "https://wiki.warframe.com/w/Update_10", section: "Update 10.3: Orokin Vaults — Dragon Keys", derivation: "wiki_gear" };
        }

        return null;
    }

    const indexEntries: CodexIndexEntry[] = [];
    const provenanceEntries: CodexProvenanceEntry[] = [];
    const additionCountsByReleaseId: Record<string, number> = {};
    const familyOnlyCountsByMajor: Record<number, number> = {};
    const countsByPrecision: Record<CodexReleasePrecision, number> = {
        exact: 0,
        family: 0,
        interval: 0,
        date_only: 0,
        unverified: 0,
    };
    const countsByCategory: Record<CodexCategoryKey, number> = {
        warframes: 0,
        weapons: 0,
        companions: 0,
        vehicles: 0,
        mods: 0,
        arcanes: 0,
        blueprints: 0,
        components: 0,
        relics: 0,
        resources: 0,
        gear: 0,
        railjack: 0,
        skins: 0,
        glyphs_sigils: 0,
        decorations: 0,
        honoria: 0,
    };

    const u0Order = releaseById.get("u0.0")!.chronologicalOrder;
    const sotrOrder = releaseById.get("u19.sotr.0")!.chronologicalOrder;
    const u35BaselineOrder = releaseById.get("u35.0.7")?.chronologicalOrder ?? releaseById.get("u35.0")!.chronologicalOrder;

    for (const cid of [...candidateCids].sort()) {
        const rec = FULL_CATALOG.recordsById[cid as CatalogId];
        if (!rec) continue;
        const pathStr = rec.path;
        const rawRow = allByPath.get(pathStr);
        const rawCat = typeof rawRow?.category === "string" ? rawRow.category : undefined;
        const isArcaneRecord =
            rawCat === "Arcanes" ||
            rec.categories.includes("Arcanes") ||
            (pathStr.includes("/CosmeticEnhancers/") && !pathStr.includes("/Antiques/") && !pathStr.includes("/Peculiars/"));

        const searchEntry = searchByPath.get(pathStr);
        let name = (searchEntry?.name ?? rec.displayName ?? String(rawRow?.name ?? "")).trim();

        // A release hold is not an internal-record exclusion in Pass A scope.
        const exclReason = isRecordUnresolvedReleaseHold(pathStr) ? "unresolved_release_hold"
            : getStandaloneCatalogRedirect(pathStr) ? "redirected_wrapper"
                : classifyExclusionReason(cid, pathStr, name, rawCat, rec.categories);
        if (exclReason) {
            excludedByReason[exclReason] = (excludedByReason[exclReason] ?? 0) + 1;
            continue;
        }

        // Arcanes are canonical under items:<path>; Mods are canonical under mods:<path>.
        if (isArcaneRecord && cid.startsWith("mods:") && FULL_CATALOG.recordsById[`items:${pathStr}` as CatalogId]) {
            excludedByReason["duplicate_arcane_mod_mirror"] = (excludedByReason["duplicate_arcane_mod_mirror"] ?? 0) + 1;
            continue;
        }
        if (!isArcaneRecord && cid.startsWith("items:") && FULL_CATALOG.recordsById[`mods:${pathStr}` as CatalogId]) {
            excludedByReason["duplicate_mod_item_mirror"] = (excludedByReason["duplicate_mod_item_mirror"] ?? 0) + 1;
            continue;
        }

        // Disambiguate Flawed Beginner mods, Fish size tiers, and bare generic Blueprint names
        if ((cid.startsWith("mods:") || rawCat === "Mods") && (/\/beginner\//i.test(pathStr) || /Beginner$/i.test(pathStr)) && !/\(Flawed\)/i.test(name)) {
            name = `${name} (Flawed)`;
        } else if (pathStr.includes("/Items/Fish/") && !/Blueprint$/i.test(pathStr)) {
            if (/Large(?:Item)?$/i.test(pathStr) && !/\(Large\)/i.test(name)) name = `${name} (Large)`;
            else if (/Medium(?:Item)?$/i.test(pathStr) && !/\(Medium\)/i.test(name)) name = `${name} (Medium)`;
            else if (/Small(?:Item)?$/i.test(pathStr) && !/\(Small\)/i.test(name)) name = `${name} (Small)`;
        } else if (/^(?:(?:Barrel|Blade|Receiver|Stock|Hilt|Handle|Link|String|Grip|Limbs|Pouch|Stars|Gauntlet|Disc|Boot|Head|Carapace|Cerebrum|Systems|Chassis|Neuroptics|Harness|Wings|Fuselage|Engine)\s+)?Blueprint$/i.test(name)) {
            const outputPath = publicExportRecipeOutputs[pathStr];
            const outputRec = outputPath ? FULL_CATALOG.recordsById[`items:${outputPath}` as CatalogId] : undefined;
            const outputRaw = outputPath ? allByPath.get(outputPath) : undefined;
            const outputName = String(outputRaw?.name ?? outputRec?.displayName ?? "").trim();
            const parentInfo = exclusiveParentsByChildPath.get(pathStr)?.[0];
            const contextName =
                outputName && outputName !== outputPath && !/^blueprint$/i.test(outputName)
                    ? outputName
                    : parentInfo?.parentName ?? "";
            if (contextName && !name.toLowerCase().startsWith(contextName.toLowerCase())) {
                name = name.toLowerCase() === "blueprint"
                    ? `${contextName} Blueprint`
                    : `${contextName} ${name}`;
            } else if (name.toLowerCase() === "blueprint") {
                // Unlabeled internal trophy/dummy recipe without a player-facing craftable output
                excludedByReason["internal_unlabeled_recipe_template"] = (excludedByReason["internal_unlabeled_recipe_template"] ?? 0) + 1;
                continue;
            } else {
                const stem = pathStr.split("/").pop()?.replace(/Blueprint$/i, "") ?? "";
                const humanized = stem.replace(/([a-z])([A-Z])/g, "$1 $2").trim();
                if (humanized && humanized.toLowerCase() !== name.replace(/\s*Blueprint$/i, "").toLowerCase()) {
                    name = `${humanized} Blueprint`;
                }
            }
        }

        if (/^[A-Z]{3,}(?:\s+[A-Z0-9-]+)+$/.test(name)) {
            name = name
                .toLowerCase()
                .replace(/\b([a-z])/g, (_, ch: string) => ch.toUpperCase());
        }

        const catInfo = resolveCollectibleCategory(cid, pathStr, name, rawRow, rec.categories);

        // Resolve introduction provenance
        let precision = "unverified" as CodexReleasePrecision;
        let releaseId: string | null = null;
        let majorFamily: number | null = null;
        let minOrd: number | null = null;
        let maxOrd: number | null = null;
        let relLabel = "Release unverified";
        let relDate: string | null = null;
        let updateTitle: string | null = null;
        let sourceAuthority: CodexProvenanceEntry["sourceAuthority"] = "wfcd";
        let evidenceUrl = "https://wiki.warframe.com/";
        let sourceSection = "Unresolved historical record";
        let derivation = "unverified";
        let conflictResolution: string | null = null;
        let investigationNote: string | null = null;

        const applyExactRelease = (
            targetRelId: string,
            auth: CodexProvenanceEntry["sourceAuthority"],
            evUrl: string,
            sec: string,
            deriv: string,
            conflict?: string | null,
        ): boolean => {
            const rel = releaseById.get(targetRelId);
            if (!rel) return false;
            precision = "exact";
            releaseId = rel.id;
            majorFamily = rel.majorFamily;
            minOrd = rel.chronologicalOrder;
            maxOrd = rel.chronologicalOrder;
            relLabel = rel.officialName;
            relDate = rel.date;
            updateTitle = rel.updateTitle;
            sourceAuthority = auth;
            evidenceUrl = evUrl || rel.patchNotesUrl || rel.wikiUrl || "https://wiki.warframe.com/";
            sourceSection = sec;
            derivation = deriv;
            conflictResolution = conflict ?? null;
            return true;
        };

        // Priority 1: Curated primary path overrides (authoritative; never overwritten by lower priorities)
        const override = pathOverrides[pathStr];
        const hasExplicitOverride = Boolean(override);
        if (override) {
            if (override.precision === "unverified" || !override.releaseId) {
                precision = "unverified";
                relLabel = "Unreleased / Unverified";
                sourceAuthority = "warframe_wiki";
                evidenceUrl = override.evidenceUrl;
                sourceSection = override.section;
                derivation = "curated_unverified_tba";
                conflictResolution = override.conflictResolution ?? null;
                investigationNote = override.section;
            } else {
                applyExactRelease(
                    override.releaseId,
                    override.evidenceUrl.includes("warframe.com/en/") ? "digital_extremes" : "warframe_wiki",
                    override.evidenceUrl,
                    override.section,
                    "curated_primary_override",
                    override.conflictResolution,
                );
            }
        }

        // Priority 2: WFCD Wiki introduced
        if (!hasExplicitOverride && rawRow?.introduced && typeof rawRow.introduced === "object") {
            const intro = rawRow.introduced as { name?: string; url?: string; parent?: string; date?: string };
            if (intro.name && intro.name !== "TBA") {
                const norm = normalizeIntroVersionId(intro.name, intro.parent);
                if (norm) {
                    applyExactRelease(
                        norm.id,
                        "warframe_wiki",
                        intro.url ?? "",
                        `Warframe Wiki Introduced: ${intro.name}`,
                        "wfcd_wiki_introduced",
                    );
                }
            }
        }

        // Priority 3: Void Relic projection batch stem
        if (!hasExplicitOverride && precision === "unverified" && catInfo.cat === "relics") {
            const stem = extractRelicStem(pathStr);
            if (stem !== null) {
                const curatedStem = curated.relicBatchStems[stem];
                if (curatedStem) {
                    applyExactRelease(
                        curatedStem.releaseId,
                        "warframe_wiki",
                        curatedStem.evidenceUrl,
                        curatedStem.note,
                        "relic_projection_batch_stem",
                    );
                } else {
                    const primeMatch = primeReleaseByStem.get(stem);
                    if (primeMatch) {
                        applyExactRelease(
                            primeMatch.releaseId,
                            "warframe_wiki",
                            primeMatch.evidenceUrl,
                            `${primeMatch.name} Prime Access Relic Wave`,
                            "relic_prime_access_stem",
                        );
                    }
                }
            }
        }

        // Preloaded future seasonal items (e.g. LNY2027) must remain unverified until publicly live
        const isPreloadedFutureItem = /LNY2027/i.test(pathStr);
        if (!hasExplicitOverride && isPreloadedFutureItem) {
            precision = "unverified";
            relLabel = "Unreleased / Preloaded";
            sourceAuthority = "public_export";
            evidenceUrl = "https://www.warframe.com/en/patch-notes/pc";
            sourceSection = "Preloaded future seasonal asset in client export; not yet publicly released";
            derivation = "preloaded_unreleased_asset";
            investigationNote = "Preloaded LNY2027 asset; keep unverified until official public activation.";
        }

        // Priority 4: Exclusive single-parent Equipment Blueprints, Parts & Default Suit Skins/Anims/Glyphs
        if (!hasExplicitOverride && !isPreloadedFutureItem && precision === "unverified") {
            const parents = exclusiveParentsByChildPath.get(pathStr);
            if (parents && parents.length > 0) {
                const uniqueRels = new Set(parents.map((p) => p.releaseId));
                if (uniqueRels.size === 1) {
                    const p = parents[0]!;
                    applyExactRelease(
                        p.releaseId,
                        "warframe_wiki",
                        p.evidenceUrl,
                        `Exclusive crafting component/blueprint of ${p.parentName}`,
                        "exclusive_parent_co_release",
                    );
                }
            }
        }

        if (!hasExplicitOverride && !isPreloadedFutureItem && precision === "unverified" && (catInfo.cat === "skins" || catInfo.cat === "glyphs_sigils")) {
            const defaultSuitSkin = pathStr.match(/^\/Lotus\/Upgrades\/Skins\/([^/]+)\/\1(?:Helmet|Skin|NobleAnims|AgileAnims)$/i);
            if (defaultSuitSkin) {
                const f = frameReleaseByFolder.get(defaultSuitSkin[1]!.toLowerCase());
                if (f) {
                    applyExactRelease(f.releaseId, "warframe_wiki", f.evidenceUrl, `Default ${f.frameName} customization`, "default_warframe_customization");
                }
            }
            const primeSkinOrGlyph = name.match(/^([A-Za-z0-9' -]+? Prime) (?:Helmet|Skin|Armor|Glyph - Bright|Glyph - Dark)$/i);
            if (precision === "unverified" && primeSkinOrGlyph) {
                const pStem = primeSkinOrGlyph[1]!.replace(/[^A-Za-z0-9]/g, "");
                const pm = primeReleaseByStem.get(pStem);
                if (pm) {
                    applyExactRelease(pm.releaseId, "warframe_wiki", pm.evidenceUrl, `${pm.name} default Prime customization/glyph`, "prime_default_customization");
                }
            }
        }

        // Priority 5: Verified Resource, Fish, Railjack, Modular, Gear, Incarnon & Expansion Rules
        if (!hasExplicitOverride && !isPreloadedFutureItem && precision === "unverified") {
            const rule = resolveResourceOrGearRule(pathStr, name, catInfo.cat);
            if (rule) {
                applyExactRelease(
                    rule.releaseId,
                    rule.evidenceUrl.includes("warframe.com/en/") ? "digital_extremes" : "warframe_wiki",
                    rule.evidenceUrl,
                    rule.section,
                    rule.derivation,
                );
            }
        }

        // Priority 6: Post-35.0.7 Public Export exact-patch additions (with launch-day 45.0.1 -> 45.0 reconciliation)
        if (!hasExplicitOverride && !isPreloadedFutureItem && precision === "unverified") {
            const pe = publicExportEntries[pathStr];
            if (pe && !pe.isBaselineSnapshot) {
                // Hotfix 45.0.1 shipped on 2026-12-09 (same day as Update 45.0: Warframe: Tau) with zero content additions in patchlogs;
                // Public Export first snapshotted Update 45.0's payload at 45.0.1.
                const effectiveExportVersion = pe.firstSeenVersion === "45.0.1" ? "45.0.0" : pe.firstSeenVersion;
                const norm = normalizeIntroVersionId(`Update ${effectiveExportVersion}`);
                if (norm) {
                    const rel = releaseById.get(norm.id);
                    applyExactRelease(
                        norm.id,
                        pe.firstSeenVersion === "45.0.1" ? "digital_extremes" : "public_export",
                        rel?.patchNotesUrl ?? rel?.wikiUrl ?? "https://github.com/calamity-inc/warframe-public-export",
                        pe.firstSeenVersion === "45.0.1"
                            ? "Update 45.0: Warframe: Tau launch payload (first snapshotted in same-day Hotfix 45.0.1 export)"
                            : `DE Public Export patch ${pe.firstSeenVersion} (${pe.commitSha})`,
                        "public_export_exact_patch",
                    );
                }
            }
        }

        // Priority 7: manualReleaseDates fallback mapped to exact release (NEVER verify non-playable/unreleased records!)
        if (!hasExplicitOverride && precision === "unverified" && !isNonPlayableCatalogRecord(pathStr)) {
            const manualDate = MANUAL_RELEASE_DATES_BY_UNIQUE_NAME[pathStr]
                ?? (typeof rawRow?.releaseDate === "string" && rawRow.releaseDate !== "0000-00-00" ? rawRow.releaseDate : undefined);
            if (manualDate) {
                const matchedRel = releaseByExactDate.get(manualDate);
                if (matchedRel) {
                    applyExactRelease(
                        matchedRel.id,
                        "warframe_wiki",
                        matchedRel.wikiUrl ?? "https://wiki.warframe.com/",
                        `Verified release date ${manualDate} (${matchedRel.officialName})`,
                        "manual_release_date_crosswalk",
                    );
                } else {
                    // Date-only placement bounded between surrounding releases
                    let low = u0Order;
                    let high = orderedReleases[orderedReleases.length - 1]!.chronologicalOrder;
                    for (const r of orderedReleases) {
                        if (r.date <= manualDate) low = r.chronologicalOrder;
                        if (r.date >= manualDate && r.chronologicalOrder < high) high = r.chronologicalOrder;
                    }
                    precision = "date_only";
                    minOrd = Math.min(low, high);
                    maxOrd = Math.max(low, high);
                    relLabel = manualDate;
                    relDate = manualDate;
                    sourceAuthority = "warframe_wiki";
                    sourceSection = `Date-only historical record (${manualDate})`;
                    derivation = "date_only_fallback";
                }
            }
        }

        // Priority 8: DE Official Patchlog Additions Match (strictly <= 35.0.7, word-boundary guarded)
        if (!hasExplicitOverride && !isPreloadedFutureItem && !isNonPlayableCatalogRecord(pathStr) && precision === "unverified" && name.length >= 6) {
            const nameLower = name.toLowerCase();
            const wordRe = new RegExp(`(?<![a-z0-9])${escapeRegExp(nameLower)}(?![a-z0-9])`);
            const plHit = additionPatchlogs.find((pl) => pl.textLower.includes(nameLower) && wordRe.test(pl.textLower));
            if (plHit) {
                applyExactRelease(
                    plHit.releaseId,
                    "digital_extremes",
                    plHit.url,
                    `DE Official Patchlog Additions: ${plHit.title}`,
                    "de_patchlog_addition_match",
                );
            }
        }

        // Priority 9: Public Export Baseline Interval vs Unverified
        if (!hasExplicitOverride && !isPreloadedFutureItem && precision === "unverified") {
            const pe = publicExportEntries[pathStr];
            if (pe?.isBaselineSnapshot) {
                const lowerBoundOrder = catInfo.cat === "glyphs_sigils" && catInfo.subcat === "Glyph" ? sotrOrder : u0Order;
                const lowerLabel = lowerBoundOrder === sotrOrder ? "SotR" : "Vanilla";
                const maxVerNorm = pe.baselineMaxVersion ? normalizeIntroVersionId(`Update ${pe.baselineMaxVersion}`) : null;
                const maxRel = maxVerNorm ? releaseById.get(maxVerNorm.id) : undefined;
                const effectiveUpperOrder = maxRel ? maxRel.chronologicalOrder : u35BaselineOrder;
                const upperLabel = maxRel ? `U${maxRel.majorFamily}.0` : "U35.0";
                precision = "interval";
                minOrd = lowerBoundOrder;
                maxOrd = effectiveUpperOrder;
                relLabel = `${lowerLabel} – ${upperLabel}`;
                sourceAuthority = "public_export";
                evidenceUrl = "https://github.com/calamity-inc/warframe-public-export";
                sourceSection = `Present in initial Public Export file snapshot (<= ${pe.baselineMaxVersion ?? "35.0.7"})`;
                derivation = "public_export_baseline_interval";
                investigationNote = `Present in initial DE Public Export snapshot (<= ${pe.baselineMaxVersion ?? "35.0.7"}) without individual patchlog addition string.`;
            } else {
                investigationNote = "Absent from WFCD introduced, DE patchlog additions, and post-35.0.7 Public Export diffs; kept unverified for manual wiki review.";
            }
        }

        countsByPrecision[precision] += 1;
        countsByCategory[catInfo.cat] += 1;
        if (precision === "exact" && releaseId) {
            additionCountsByReleaseId[releaseId] = (additionCountsByReleaseId[releaseId] ?? 0) + 1;
        } else if (precision === "family" && majorFamily !== null) {
            familyOnlyCountsByMajor[majorFamily] = (familyOnlyCountsByMajor[majorFamily] ?? 0) + 1;
        }

        // Grouping metadata
        let groupKey = cid;
        let groupLabel = name;
        let isGroupRoot = true;
        if (catInfo.cat === "relics") {
            const baseRelicName = name.replace(/\s+(?:Intact|Exceptional|Flawless|Radiant)$/i, "").trim();
            groupKey = `relic:${baseRelicName.toLowerCase()}`;
            groupLabel = `${baseRelicName} Relic`;
            isGroupRoot = /\bIntact$/i.test(name) || !/\b(?:Exceptional|Flawless|Radiant)$/i.test(name);
        } else if (catInfo.cat === "blueprints" || catInfo.cat === "components") {
            const parents = exclusiveParentsByChildPath.get(pathStr);
            if (parents && parents.length === 1) {
                groupKey = `equip:${parents[0]!.parentPath}`;
                groupLabel = parents[0]!.parentName;
                isGroupRoot = false;
            }
        } else if (catInfo.cat === "warframes" || catInfo.cat === "weapons" || catInfo.cat === "companions" || catInfo.cat === "vehicles") {
            groupKey = `equip:${pathStr}`;
            groupLabel = name;
            isGroupRoot = true;
        }

        // Spoiler gating (reconciled 1:1 with farmingPlannerAccess.ts & spoilerRegionAccess.ts)
        let spoilerPrereq: string | null = null;
        if (/\/Operator\/|Amplifier|FocusLens/i.test(pathStr)) spoilerPrereq = PR.SECOND_DREAM;
        else if (/KuvaLich|Requiem/i.test(pathStr)) spoilerPrereq = PR.WAR_WITHIN;
        else if (/Zariman/i.test(pathStr) && majorFamily === 31) spoilerPrereq = PR.ANGELS_ZARIMAN;
        else if (/Gameplay\/Duviri\/|ShipDecos\/Duviri|Props\/LisetPropDUV/i.test(pathStr)) spoilerPrereq = PR.DUVIRI_PARADOX;
        else if (/EntratiLab/i.test(pathStr)) spoilerPrereq = PR.WHISPERS_WALL;
        else if (/1999Wf|CapturaDates\/Hex|PhotoboothTileDate(?:Amir|Aoi|Arthur|Eleanor|Lettie|Quincy)/i.test(pathStr)) spoilerPrereq = PR.THE_HEX;
        else if (/TauFornax|TauPerita|TauHighMoon/i.test(pathStr)) spoilerPrereq = PR.TAU_QUEST;
        else if (/Tau\/|CoHResource|PhotoboothTileDate(?:Lyon|Marie|Roathe)|\/Powersuits\/DemonFrame\/|\/Weapons\/Tenno\/Bayonet\/|\/WarframeRecipes\/DemonFrame|\/WeaponParts\/TnBayonet/i.test(pathStr)) spoilerPrereq = PR.THE_OLD_PEACE;

        const primeState = resolveCodexPrimeState(cid, pathStr, name, catInfo.cat, groupKey);
        const mr = typeof rawRow?.masteryReq === "number" ? rawRow.masteryReq : null;

        const subtitle = searchEntry?.subtitle ?? `${catInfo.subcat}${relLabel && precision === "exact" ? "" : ""}`;
        const kw = Array.from(
            new Set(
                [
                    ...(searchEntry?.keywords ?? []),
                    catInfo.subcat,
                    relLabel,
                    updateTitle ?? "",
                    ...(typeof rawRow?.compatName === "string" ? [rawRow.compatName] : []),
                ].filter(Boolean),
            ),
        );

        indexEntries.push({
            cid,
            path: pathStr,
            detailKind: catInfo.detailKind,
            name,
            subtitle,
            cat: catInfo.cat,
            subcat: catInfo.subcat,
            ownMode: catInfo.ownMode,
            groupKey,
            groupLabel,
            isGroupRoot,
            prec: precision,
            relId: releaseId,
            major: majorFamily,
            minOrd,
            maxOrd,
            relLabel,
            relDate,
            mr,
            primeState,
            goalEligible: catInfo.goalEligible,
            spoilerPrereq,
            kw,
        });

        const fpInput = `${cid}|${precision}|${releaseId ?? ""}|${relDate ?? ""}|${evidenceUrl}|${derivation}`;
        provenanceEntries.push({
            cid,
            precision,
            releaseId,
            majorFamily,
            releaseLabel: relLabel,
            updateTitle,
            releaseDate: relDate,
            sourceAuthority,
            evidenceUrl,
            sourceSection,
            derivation,
            reviewDate: curated.reviewDate,
            conflictResolution,
            investigationNote,
            fingerprint: createHash("sha256").update(fpInput).digest("hex").slice(0, 16),
        });
    }

    const finalTimeline: CodexReleaseRecord[] = orderedReleases.map((r) => ({
        ...r,
        additionCount: additionCountsByReleaseId[r.id] ?? 0,
    }));

    const indexJsonText = JSON.stringify({
        schemaVersion: 1,
        entries: indexEntries,
    });
    const indexBytes = Buffer.from(indexJsonText, "utf8");
    const indexSha256 = createHash("sha256").update(indexBytes).digest("hex");

    const timelineText = `${JSON.stringify(finalTimeline, null, 2)}\n`;
    const metaDoc = {
        schemaVersion: 1,
        releaseCount: finalTimeline.length,
        collectibleCount: indexEntries.length,
        excludedCount: Object.values(excludedByReason).reduce((a, b) => a + b, 0),
        countsByPrecision,
        countsByCategory,
        familyOnlyCountsByMajor,
        displayAliasById: Object.fromEntries(
            Object.entries(FULL_CATALOG.recordsById)
                .filter(([, r]) => Boolean(r?.displayAliasOf))
                .map(([id, r]) => [id, r!.displayAliasOf!]),
        ),
        indexUncompressedBytes: indexBytes.length,
        indexSha256,
    };
    const metaText = `${JSON.stringify(metaDoc, null, 2)}\n`;

    const reconciliationDoc = {
        schemaVersion: 1,
        fullCatalogTotal: FULL_CATALOG.stats.totalCount,
        fullCatalogDisplayable: FULL_CATALOG.stats.totalDisplayableCount,
        globalSearchEntries: searchEntries.length,
        codexCollectibleCount: indexEntries.length,
        excludedByReason,
        countsByPrecision,
        countsByCategory,
    };
    const reconciliationText = `${JSON.stringify(reconciliationDoc, null, 2)}\n`;

    // Build compact integer-pooled Prime Resurgence lookup index (~100 KB) so Codex never loads
    // the 3.8 MB prime-availability.auto.json, 1.45 MB relics-lean.auto.json, or 19,715-entry index on main thread.
    const primeCandidates = indexEntries.filter((e) => e.primeState === 1 || e.primeState === 2);
    const resurgenceCidPool: string[] = [];
    const cidToPoolIdx = new Map<string, number>();
    const internCid = (cid: string): number => {
        let idx = cidToPoolIdx.get(cid);
        if (idx === undefined) {
            idx = resurgenceCidPool.length;
            resurgenceCidPool.push(cid);
            cidToPoolIdx.set(cid, idx);
        }
        return idx;
    };

    const byRelicKey: Record<string, number[]> = {};
    for (const rel of RELICS_RAW as Array<{ tier?: string; relicName?: string; rewards?: Array<{ itemName?: string }> }>) {
        if (!rel.tier || !rel.relicName) continue;
        const rk = `${rel.tier.toLowerCase()} ${rel.relicName.toLowerCase()}`;
        if (activeMissionRelicKeys.has(rk)) continue;
        const rewardSet = new Set<string>();
        for (const rw of rel.rewards ?? []) {
            const nm = String(rw.itemName ?? "").trim();
            if (nm) rewardSet.add(nm);
        }
        const ws = {
            vaultTrader: {
                id: "gen-resurgence",
                character: "Varzia",
                location: "Maroo's Bazaar",
                active: true,
                activation: "",
                expiry: "",
                inventory: [{ item: `${rel.tier} ${rel.relicName} Relic` }],
            },
        };
        const promoted: number[] = [];
        for (const e of primeCandidates) {
            if (e.cat === "blueprints" || e.cat === "components") {
                const parentPath = PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH[e.path];
                if (parentPath) {
                    if (getPrimeAvailabilityStatus(parentPath, ws) === "prime_resurgence") {
                        promoted.push(internCid(e.cid));
                    }
                    continue;
                }
                if (rewardSet.has(e.name) || rewardSet.has(`${e.name} Blueprint`)) {
                    promoted.push(internCid(e.cid));
                }
                continue;
            }
            if (
                e.cat === "warframes" ||
                e.cat === "weapons" ||
                e.cat === "companions" ||
                e.cat === "vehicles"
            ) {
                const targetPath = PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH[e.path] ?? e.path;
                if (getPrimeAvailabilityStatus(targetPath, ws) === "prime_resurgence") {
                    promoted.push(internCid(e.cid));
                }
            }
        }
        if (promoted.length > 0) {
            byRelicKey[rk] = promoted;
        }
    }

    const byDirectPathMap = new Map<string, Set<number>>();
    const addDirect = (p: string, cid: string) => {
        let s = byDirectPathMap.get(p);
        if (!s) {
            s = new Set<number>();
            byDirectPathMap.set(p, s);
        }
        s.add(internCid(cid));
    };
    for (const e of primeCandidates) {
        addDirect(e.path, e.cid);
        const inheritedParent = PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH[e.path];
        if (inheritedParent) {
            addDirect(inheritedParent, e.cid);
        }
    }
    const byDirectPath: Record<string, number[]> = {};
    for (const [k, s] of [...byDirectPathMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        byDirectPath[k] = [...s].sort((a, b) => a - b);
    }
    const resurgenceIndexText = `${JSON.stringify({ schemaVersion: 1, cids: resurgenceCidPool, byRelicKey, byDirectPath })}\n`;

    if (options?.checkOnly) {
        const curTimeline = await readFile(OUT_TIMELINE, "utf8");
        const curMeta = await readFile(OUT_META, "utf8");
        const curResurgence = await readFile(OUT_RESURGENCE_INDEX, "utf8");
        const curIndex = gunzipSync(await readFile(OUT_INDEX_GZ));
        if (
            curTimeline !== timelineText ||
            curMeta !== metaText ||
            curResurgence !== resurgenceIndexText ||
            !curIndex.equals(indexBytes)
        ) {
            throw new Error("Codex release index artifacts are stale. Run `npm run generate:codex-releases`.");
        }
    } else {
        await mkdir(path.dirname(OUT_TIMELINE), { recursive: true });
        await mkdir(path.dirname(OUT_INDEX_GZ), { recursive: true });
        await mkdir(OUT_PROVENANCE_DIR, { recursive: true });

        await writeFile(OUT_TIMELINE, timelineText, "utf8");
        await writeFile(OUT_META, metaText, "utf8");
        await writeFile(OUT_RECONCILIATION, reconciliationText, "utf8");
        await writeFile(OUT_RESURGENCE_INDEX, resurgenceIndexText, "utf8");
        await writeFile(OUT_INDEX_GZ, gzipSync(indexBytes, { level: 9 }));

        const buckets: Array<Record<string, CodexProvenanceEntry>> = Array.from(
            { length: PROVENANCE_BUCKETS },
            () => ({}),
        );
        for (const prov of provenanceEntries) {
            const b = fnv1aBucket(prov.cid, PROVENANCE_BUCKETS);
            buckets[b]![prov.cid] = prov;
        }
        await Promise.all(
            buckets.map((bucketObj, idx) => {
                const fname = `bucket-${String(idx).padStart(3, "0")}.json`;
                return writeFile(path.join(OUT_PROVENANCE_DIR, fname), `${JSON.stringify(bucketObj)}\n`, "utf8");
            }),
        );
    }

    return {
        timelineCount: finalTimeline.length,
        collectibleCount: indexEntries.length,
        excludedCount: metaDoc.excludedCount,
        countsByPrecision,
        countsByCategory,
    };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const checkOnly = process.argv.includes("--check");
    generateCodexReleaseArtifacts({ checkOnly })
        .then((summary) => {
            console.log(
                checkOnly ? "Codex release artifacts are current:" : "Generated Codex release artifacts:",
                JSON.stringify(summary, null, 2),
            );
        })
        .catch((err) => {
            console.error(err);
            process.exitCode = 1;
        });
}
