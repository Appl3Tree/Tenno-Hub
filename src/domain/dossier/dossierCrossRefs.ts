import DOSSIER_CROSSREF_RAW from "../../data/_generated/dossier-crossref.v1.auto.json";
import { getDossierDisplayName, stripDossierCatalogPrefix as stripCatalogPrefix } from "./dossierIdentity";
import WFCD_MODS_RAW from "../../data/_generated/wfcd-mods-catalog.auto.json";
import MODS_LEAN_RAW from "../../data/_generated/mods-lean.auto.json";
import WEAPONS_LEAN_RAW from "../../data/_generated/weapons-lean.auto.json";
import RELIC_REWARD_IDS_RAW from "../../data/_generated/relic-reward-identities.v2.auto.json";
import ACQUISITION_INPUTS_RAW from "../../data/_generated/farming-acquisition-inputs.v1.auto.json";
import ARCANES_RAW from "../../../external/warframe-items/raw/Arcanes.json";

import { buildRouteHref } from "../../app/routeHash";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { DEFAULT_FARMING_PLANNER_PREFERENCES, type FarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import type { VaultTrader } from "../../lib/worldStateCache";
import { isFreshTimedWorldStateEntry } from "../../lib/worldStateFreshness";
import { encodeSharedBuild, type SharedBuildPayloadV1 } from "../../pages/tools/modBuilderShare";
import {
    evaluateCatalogRecordEligibility,
    isRecordPlannerEligible,
} from "../catalog/acquisitionEligibility";
import { isAdversaryBlueprintWrapperId } from "../catalog/adversaryBlueprintWrappers";
import {
    buildArcaneBrowseEntries,
    type ArcaneBrowseCategory,
    type ArcaneBrowseEntry,
    type ArcaneBrowseSource,
} from "../catalog/arcaneBrowseCatalog";
import {
    getArcaneCatalog,
    getArcanesForWeapon,
    type ArcaneEntry,
    type ArcaneWeaponType,
} from "../catalog/arcaneCatalog";
import { getCanonicalCatalogId, getRecordedOwnedStock } from "../catalog/catalogIdentity";
import {
    getIncarnonRecordForWeapon,
    type IncarnonTierEntry,
} from "../catalog/incarnonCatalog";
import {
    getFastSafeToSellProtectionKeys,
    getFastWeaponIngredientIndex,
} from "../catalog/inventoryFastIndex";
import {
    FULL_CATALOG,
    type CatalogId,
    type CatalogRecordBase,
} from "../catalog/loadFullCatalog";
import {
    getWikiMeleeStanceCombo,
    WIKI_MELEE_STANCE_SOURCE_URL,
    type WikiMeleeStanceCombo,
} from "../catalog/meleeStanceCombos";
import {
    filterBuilderExpertVariants,
    getModsForWeapon,
    getStancesForWeapon,
    isHiddenModPath,
    type ModEntry,
} from "../catalog/modCatalog";
import { isOverLevelWeapon } from "../catalog/overLevelWeapons";
import { PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH } from "../catalog/primeInheritedParents";
import type { RelicAvailabilityStatus } from "../catalog/relicAvailability";
import {
    getAllRelics,
    getRelicByKey,
    type RelicEntry,
    type RelicMission,
    type RelicRarity,
} from "../catalog/relicCatalog";
import { SYNDICATE_VENDOR_CATALOG, type SyndicateCostLine } from "../catalog/syndicates/syndicateVendorCatalog";
import {
    getNonPlayableRecordInfo,
    isNonPlayableCatalogRecord,
    isRecordUnresolvedReleaseHold,
} from "../catalog/unreleasedCatalogRecords";
import {
    getWeaponCatalog,
    supportsStanceLikeMods,
    type ModCompatName,
    type WeaponEntry,
} from "../catalog/weaponCatalog";
import { getOwnedCountForCatalogId } from "../goals/catalogGoals";
import { SY } from "../ids/syndicateIds";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../items/internalFarmingRecord";
import { canonicalLithG12Id } from "../items/lithG12Identity";
import { PRODUCTION_CRAFTING_RECIPES } from "../items/productionFarmingRecipes";
import { getOwnedRelicCount, getRelicInventoryIds } from "../items/relicInventory";
import { getReconciledRelicAvailabilityStatus } from "../logic/acquisitionAvailability";
import {
    arcaneCopiesForRank,
    getHighestOwnedArcaneRank,
} from "../logic/arcaneInventory";
import { canShowFarmingCatalogItem } from "../logic/farmingPlannerAccess";
import { getModRankInventorySnapshot } from "../logic/modInventory";
import {
    REFINEMENT_DEFINITIONS,
    type RefinementTier,
} from "../logic/relicEfficiency";
import {
    SAFE_TO_SELL_PROTECTION_META,
    type SafeToSellProtectionKey,
} from "../logic/safeToSell";
import { buildCatalogSharedRequirementPlan } from "../logic/sharedRequirementCatalog";
import type { AcquisitionInputOption, RequirementRecipe, SharedRequirementPlan } from "../logic/sharedRequirementEngine";
import { deriveCompletedMap } from "../logic/syndicatePrereqs";
import type { UserStateV2 } from "../models/userState";
import { CURRENT_RIVEN_STAT_MULTIPLIER } from "../rivens";
import { getCatalogIdForPath, getSearchDetailRefForCatalogId } from "../search/catalogDetailRef";
import type { SearchDetailRef } from "../search/searchDetailHash";
import { exactOfferingIdentity } from "../syndicates/offeringIdentityCandidates";
import {
    isConsumableOfferingName,
    resolveOfferingIdentity,
} from "../syndicates/offeringOwnership";
import { canonicalizeVendorSourceId, SYNDICATE_SOURCE_IDS } from "../syndicates/vendorSourceCanonical";
import { calculateModFusionCost, type ModFusionCost } from "./modFusionCost";

// ---------------------------------------------------------------------------
// Generated Cross-Reference Index Contract
// ---------------------------------------------------------------------------

export interface SubsumedAbility {
    name: string;
    description?: string;
}

export interface HelminthSnackEntry {
    secretion: string;
    count: number;
    gain: number;
}

export interface SyndicateSacrificeEntry {
    syndicate: string;
    rank: number;
    rankTitle: string;
    count: number;
    credits: number;
}

export interface CompanionLinkEntry {
    defaultWeaponPath?: string;
    exaltedWeaponPaths?: string[];
    preceptModPaths?: string[];
    signatureWeaponPaths?: string[];
}

export interface WarframeLinkEntry {
    exaltedWeaponPaths?: string[];
    helmetAndSkinPaths?: string[];
    subsumedAbility?: SubsumedAbility;
    alternateSubsumedAbilities?: SubsumedAbility[];
    signatureWeaponPaths?: string[];
}

export interface DossierCrossRefIndex {
    ducatsByItemId: Record<string, number>;
    arcaneVosforByPath: Record<string, number>;
    helminthSnacksByPath: Record<string, HelminthSnackEntry>;
    syndicateSacrificesByItemPath: Record<string, SyndicateSacrificeEntry[]>;
    companionLinksByPath: Record<string, CompanionLinkEntry>;
    warframeLinksByPath: Record<string, WarframeLinkEntry>;
    modSetBonusesByPath?: Record<string, string[]>;
}

const CROSSREF_INDEX = DOSSIER_CROSSREF_RAW as DossierCrossRefIndex;

export type DossierInventoryState = UserStateV2["inventory"] & {
    hasInventorySnapshot?: boolean;
};

export type DossierUserState = Partial<
    Omit<
        Pick<
            UserStateV2,
            | "goals"
            | "mastery"
            | "syndicates"
            | "prereqs"
            | "player"
            | "missions"
            | "intrinsics"
            | "accountObservations"
            | "vendorAcquisitionEvidence"
        >,
        never
    >
> & {
    inventory?: DossierInventoryState;
};

export type DossierEntityKind = "item" | "mod" | "arcane";

export interface DossierVariantSibling {
    catalogId: CatalogId;
    ref: SearchDetailRef | null;
    name: string;
    isCurrent: boolean;
    isRetired?: boolean;
}

// ---------------------------------------------------------------------------
// Display Name & Shared Variant Sibling Helpers
// ---------------------------------------------------------------------------

const VARIANT_PREFIX_RE =
    /^(?:mk1-|mk1\s+|kuva\s+|tenet\s+|dual\s+coda\s+|coda\s+|dex\s+|prisma\s+|vaykor\s+|telos\s+|synoid\s+|secura\s+|rakta\s+|sancti\s+|mara\s+|carmine\s+|mutalist\s+|umbra\s+|umbral\s+|primed\s+|flawed\s+|galvanized\s+|amalgam\s+|archon\s+)/i;
const VARIANT_SUFFIX_RE = /(?:\s*\(flawed\)|\s+(?:prime|umbra|wraith|vandal))$/i;

/**
 * Strips equipment & mod variant affixes so Base / Prime / Umbra / Kuva / Tenet /
 * Coda / Wraith / Vandal / Prisma / Dex / MK1 and Base / Primed / Flawed /
 * Galvanized / Amalgam / Archon / Umbral group under a shared normalized root.
 */
export function stripVariantAffixes(name: string): string {
    let base = String(name ?? "").trim();
    for (let i = 0; i < 4; i += 1) {
        const next = base.replace(VARIANT_PREFIX_RE, "").replace(VARIANT_SUFFIX_RE, "").trim();
        if (next === base) break;
        base = next;
    }
    return base.toLowerCase();
}

function isBlueprintDisplayName(name: string | null | undefined): boolean {
    return typeof name === "string" && name.trim().toLowerCase().endsWith(" blueprint");
}

const VARIANT_EQUIP_CATEGORIES: Readonly<Record<string, true>> = {
    Warframes: true,
    Primary: true,
    Secondary: true,
    Melee: true,
    Archwing: true,
    "Arch-Gun": true,
    "Arch-Melee": true,
    Sentinels: true,
    Pets: true,
    Companions: true,
    Necramechs: true,
};

interface RawWfcdModRecord {
    uniqueName?: string;
    name?: string;
    compatName?: string;
    type?: string;
    rarity?: string;
    polarity?: string;
    baseDrain?: number;
    fusionLimit?: number;
    modSet?: string;
    isAugment?: boolean;
    isExilus?: boolean;
    levelStats?: Array<{ stats?: string[] }>;
}

interface RawLeanModMeta {
    path?: string;
    name?: string;
    parent?: string;
    parents?: string[];
    categories?: string[];
    data?: {
        CompatibilityTags?: string[];
        IncompatibilityTags?: string[];
        ItemCompatibility?: string;
        FusionLimit?: number | string;
        Rarity?: string;
    };
}

interface ModLookupIndex {
    wfcdByPath: Map<string, RawWfcdModRecord>;
    leanMetaByPath: Map<string, RawLeanModMeta>;
    membersBySetPath: Map<string, RawWfcdModRecord[]>;
    augmentsByCompatLower: Map<string, RawWfcdModRecord[]>;
    companionModsByCompatLower: Map<string, RawWfcdModRecord[]>;
    companionModsByItemCompatPath: Map<string, RawWfcdModRecord[]>;
}

let _modLookupIndex: ModLookupIndex | null = null;

function getModLookupIndex(): ModLookupIndex {
    if (_modLookupIndex) return _modLookupIndex;

    const wfcdByPath = new Map<string, RawWfcdModRecord>();
    const membersBySetPath = new Map<string, RawWfcdModRecord[]>();
    const augmentsByCompatLower = new Map<string, RawWfcdModRecord[]>();
    const companionModsByCompatLower = new Map<string, RawWfcdModRecord[]>();

    for (const raw of WFCD_MODS_RAW as RawWfcdModRecord[]) {
        const path = raw.uniqueName;
        if (!path || typeof raw.name !== "string" || !raw.name.trim()) continue;
        const existing = wfcdByPath.get(path);
        if (!existing || (raw.levelStats?.length ?? 0) > (existing.levelStats?.length ?? 0)) {
            wfcdByPath.set(path, raw);
        }
    }

    const leanMetaByPath = new Map<string, RawLeanModMeta>();
    for (const [key, meta] of Object.entries(MODS_LEAN_RAW as Record<string, RawLeanModMeta>)) {
        const path = meta?.path ?? key;
        if (path) leanMetaByPath.set(path, meta);
    }

    const companionModsByItemCompatPath = new Map<string, RawWfcdModRecord[]>();
    for (const [path, mod] of wfcdByPath.entries()) {
        const suppressed = isNonPlayableCatalogRecord(path) || isRecordUnresolvedReleaseHold(path) || isHiddenModPath(path);
        if (mod.modSet && !suppressed) {
            const list = membersBySetPath.get(mod.modSet) ?? [];
            list.push(mod);
            membersBySetPath.set(mod.modSet, list);
        }
        if (mod.isAugment && mod.compatName && !suppressed) {
            const key = mod.compatName.trim().toLowerCase();
            const list = augmentsByCompatLower.get(key) ?? [];
            list.push(mod);
            augmentsByCompatLower.set(key, list);
        }
        const isCompanionPreceptOrMod =
            mod.type === "Companion Mod" ||
            /Precept/i.test(path) ||
            /\/(?:SentinelPrecepts|CatbrowPetPrecepts|KubrowPetPrecepts|MoaPetPrecept|ZanukaPetPrecepts)\//i.test(path);
        if (isCompanionPreceptOrMod && !suppressed) {
            if (mod.compatName) {
                const key = mod.compatName.trim().toLowerCase();
                const list = companionModsByCompatLower.get(key) ?? [];
                list.push(mod);
                companionModsByCompatLower.set(key, list);
            }
            const itemCompat = leanMetaByPath.get(path)?.data?.ItemCompatibility;
            if (itemCompat) {
                const list = companionModsByItemCompatPath.get(itemCompat) ?? [];
                list.push(mod);
                companionModsByItemCompatPath.set(itemCompat, list);
            }
        }
    }

    const sortMods = (list: RawWfcdModRecord[]) =>
        list.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "") || (a.uniqueName ?? "").localeCompare(b.uniqueName ?? ""));
    for (const list of membersBySetPath.values()) sortMods(list);
    for (const list of augmentsByCompatLower.values()) sortMods(list);
    for (const list of companionModsByCompatLower.values()) sortMods(list);
    for (const list of companionModsByItemCompatPath.values()) sortMods(list);

    _modLookupIndex = {
        wfcdByPath,
        leanMetaByPath,
        membersBySetPath,
        augmentsByCompatLower,
        companionModsByCompatLower,
        companionModsByItemCompatPath,
    };
    return _modLookupIndex;
}

function modVariantScopeBucket(path: string): string {
    const wfcd = getModLookupIndex().wfcdByPath.get(path);
    const modType = (wfcd?.type ?? "").toLowerCase();
    const compat = (wfcd?.compatName ?? "").toLowerCase();
    if (modType.includes("warframe") || compat === "warframe" || compat === "aura" || /\/warframe\//i.test(path) || /^\/Lotus\/Powersuits\//i.test(path)) {
        return "warframe";
    }
    if (modType.includes("shotgun") || compat === "shotgun" || /\/shotgun\//i.test(path)) {
        return "shotgun";
    }
    if (
        modType.includes("primary") ||
        compat === "primary" ||
        compat === "rifle" ||
        compat === "assault rifle" ||
        compat === "sniper" ||
        compat === "bow" ||
        /\/rifle\//i.test(path)
    ) {
        return "primary";
    }
    if (modType.includes("secondary") || compat === "pistol" || compat === "secondary" || compat === "thrown" || /\/pistol\//i.test(path)) {
        return "secondary";
    }
    if (modType.includes("stance") || modType.includes("posture")) {
        return "stance";
    }
    if (modType.includes("arch-gun") || compat === "arch-gun") return "archgun";
    if (modType.includes("arch-melee") || compat === "arch-melee") return "archmelee";
    if (modType.includes("archwing") || compat === "archwing") return "archwing";
    if (modType.includes("companion") || compat === "companion" || compat === "sentinel" || compat === "beast" || compat === "robotic" || /\/sentinel\//i.test(path)) {
        return "companion";
    }
    if (modType.includes("melee") || compat === "melee" || /\/melee\//i.test(path)) {
        return "melee";
    }
    return modType || compat || "other";
}

interface VariantIndex {
    modsByScopeAndBase: Map<string, Array<{ catalogId: CatalogId; path: string; displayName: string }>>;
    arcanesByBase: Map<string, Array<{ catalogId: CatalogId; path: string; displayName: string }>>;
    itemsByEquipCatAndBase: Map<string, Array<{ catalogId: CatalogId; path: string; displayName: string; categories: string[] }>>;
}

let _variantIndex: VariantIndex | null = null;

function getVariantIndex(): VariantIndex {
    if (_variantIndex) return _variantIndex;

    const modsByPath = new Map<string, CatalogRecordBase>();
    const arcanesByPath = new Map<string, CatalogRecordBase>();
    const itemRecords: CatalogRecordBase[] = [];

    for (const record of Object.values(FULL_CATALOG.recordsById) as CatalogRecordBase[]) {
        if (!record.isDisplayable || record.displayAliasOf) continue;
        if (getNonPlayableRecordInfo(record.path)) continue;
        if (isInternalFarmingRecord(record.id, record.displayName)) continue;
        if (isMissionLaunchDescriptor(record.id, record.categories)) continue;
        if (isBlueprintDisplayName(record.displayName)) continue;

        const ref = getSearchDetailRefForCatalogId(record.id);
        if (!ref) continue;

        if (ref.kind === "mod") {
            if (/\/intermediate\//i.test(record.path) || /Intermediate$/i.test(record.path)) continue;
            if (isHiddenModPath(record.path)) continue;
            const prev = modsByPath.get(record.path);
            if (!prev || record.id.startsWith("mods:")) {
                modsByPath.set(record.path, record);
            }
        } else if (ref.kind === "arcane") {
            const prev = arcanesByPath.get(record.path);
            if (!prev || record.id.startsWith("mods:")) {
                arcanesByPath.set(record.path, record);
            }
        } else if (record.source === "items") {
            if (record.categories.includes("Mods") || record.categories.includes("Arcanes") || record.categories.includes("Skins")) {
                continue;
            }
            if (record.categories.some((cat) => VARIANT_EQUIP_CATEGORIES[cat])) {
                itemRecords.push(record);
            }
        }
    }

    const modsByScopeAndBase = new Map<string, Array<{ catalogId: CatalogId; path: string; displayName: string }>>();
    for (const record of modsByPath.values()) {
        const displayName = getDossierDisplayName(record.displayName, record.path, "mod");
        const baseKey = stripVariantAffixes(displayName);
        if (baseKey.length < 2) continue;
        const key = `${modVariantScopeBucket(record.path)}||${baseKey}`;
        const list = modsByScopeAndBase.get(key) ?? [];
        list.push({ catalogId: record.id, path: record.path, displayName });
        modsByScopeAndBase.set(key, list);
    }

    const arcanesByBase = new Map<string, Array<{ catalogId: CatalogId; path: string; displayName: string }>>();
    for (const record of arcanesByPath.values()) {
        const baseKey = stripVariantAffixes(record.displayName);
        if (baseKey.length < 2) continue;
        const list = arcanesByBase.get(baseKey) ?? [];
        list.push({ catalogId: record.id, path: record.path, displayName: record.displayName });
        arcanesByBase.set(baseKey, list);
    }

    const itemsByEquipCatAndBase = new Map<
        string,
        Array<{ catalogId: CatalogId; path: string; displayName: string; categories: string[] }>
    >();
    for (const record of itemRecords) {
        const baseKey = stripVariantAffixes(record.displayName);
        if (baseKey.length < 2) continue;
        for (const cat of record.categories) {
            if (!VARIANT_EQUIP_CATEGORIES[cat]) continue;
            const key = `${cat}||${baseKey}`;
            const list = itemsByEquipCatAndBase.get(key) ?? [];
            list.push({
                catalogId: record.id,
                path: record.path,
                displayName: record.displayName,
                categories: record.categories,
            });
            itemsByEquipCatAndBase.set(key, list);
        }
    }

    _variantIndex = { modsByScopeAndBase, arcanesByBase, itemsByEquipCatAndBase };
    return _variantIndex;
}

function resolveRecordAndKind(
    catalogIdOrPath: CatalogId | string,
    explicitKind?: DossierEntityKind,
): { catalogId: CatalogId; record: CatalogRecordBase; kind: DossierEntityKind } | null {
    const raw = String(catalogIdOrPath ?? "").trim();
    if (!raw) return null;
    const directId = raw.includes(":") ? (raw as CatalogId) : null;
    let record = directId ? FULL_CATALOG.recordsById[directId] : undefined;
    if (!record) {
        const path = stripCatalogPrefix(raw);
        if (explicitKind === "mod" || explicitKind === "arcane") {
            record = FULL_CATALOG.recordsById[`mods:${path}` as CatalogId] ?? FULL_CATALOG.recordsById[`items:${path}` as CatalogId];
        } else {
            const resolvedId = getCatalogIdForPath(path);
            if (resolvedId) record = FULL_CATALOG.recordsById[resolvedId];
        }
    }
    if (!record) return null;
    const ref = getSearchDetailRefForCatalogId(record.id);
    const kind: DossierEntityKind = explicitKind ?? ref?.kind ?? "item";
    if (kind === "mod" && !record.id.startsWith("mods:")) {
        const modRecord = FULL_CATALOG.recordsById[`mods:${record.path}` as CatalogId];
        if (modRecord) record = modRecord;
    }
    return { catalogId: record.id, record, kind };
}

/**
 * Returns playable variant siblings for an item, mod, or arcane.
 * Non-playable/unreleased records (e.g. Primed Blunderbuss) are strictly excluded.
 */
export function findVariantSiblings(
    catalogId: CatalogId | string,
    kind?: DossierEntityKind,
    userState?: DossierUserState | null,
): DossierVariantSibling[] {
    const resolved = resolveRecordAndKind(catalogId, kind);
    if (!resolved) return [];
    const { record, kind: effectiveKind } = resolved;
    const currentDisplay = getDossierDisplayName(record.displayName, record.path, effectiveKind);
    if (!currentDisplay || isBlueprintDisplayName(currentDisplay)) return [];

    const baseKey = stripVariantAffixes(currentDisplay);
    if (!baseKey || baseKey.length < 2) return [];

    const index = getVariantIndex();
    const candidates = new Map<string, DossierVariantSibling>();
    const currentIsPlayable = evaluateCatalogRecordEligibility(catalogId).isPlayable;

    const addCandidate = (id: CatalogId, path: string, displayName: string) => {
        const eligibility = evaluateCatalogRecordEligibility(id);
        if (!eligibility.isPlayable || isAdversaryBlueprintWrapperId(id)) return;
        const isCurrent = currentIsPlayable && path === record.path;
        const isRetired = eligibility.releaseStatus === "retired_legacy_owned";
        if (isRetired && !isCurrent && getOwnedCountForCatalogId(id, userState?.inventory) <= 0) {
            return;
        }
        const nameKey = displayName.toLowerCase();
        const existing = candidates.get(nameKey);
        if (!existing || isCurrent) {
            candidates.set(nameKey, {
                catalogId: id,
                ref: getSearchDetailRefForCatalogId(id),
                name: displayName,
                isCurrent,
                ...(isRetired ? { isRetired: true } : {}),
            });
        }
    };

    if (effectiveKind === "mod") {
        const group = index.modsByScopeAndBase.get(`${modVariantScopeBucket(record.path)}||${baseKey}`) ?? [];
        for (const entry of group) addCandidate(entry.catalogId, entry.path, entry.displayName);
    } else if (effectiveKind === "arcane") {
        const group = index.arcanesByBase.get(baseKey) ?? [];
        for (const entry of group) addCandidate(entry.catalogId, entry.path, entry.displayName);
    } else {
        const equipCats = record.categories.filter((cat) => Boolean(VARIANT_EQUIP_CATEGORIES[cat]));
        if (equipCats.length === 0) return [];
        for (const cat of equipCats) {
            for (const entry of index.itemsByEquipCatAndBase.get(`${cat}||${baseKey}`) ?? []) {
                addCandidate(entry.catalogId, entry.path, entry.displayName);
            }
        }
    }

    // When viewing a playable item, suppress singletons; when viewing a non-playable
    // item (e.g. Primed Blunderbuss), still return any playable siblings so the user
    // can navigate to the real playable version(s) without including the non-playable one.
    if (currentIsPlayable && candidates.size <= 1) return [];
    if (!currentIsPlayable && candidates.size === 0) return [];

    return [...candidates.values()].sort((a, b) => {
        const aIsBase = a.name.toLowerCase() === baseKey;
        const bIsBase = b.name.toLowerCase() === baseKey;
        if (aIsBase !== bIsBase) return aIsBase ? -1 : 1;
        return a.name.localeCompare(b.name);
    });
}

// ---------------------------------------------------------------------------
// Shared State & Build Planner Deep-Link Helpers
// ---------------------------------------------------------------------------

function isCatalogItemMastered(catalogId: string, userState?: DossierUserState | null): boolean {
    if (!userState?.mastery) return false;
    const canonical = getCanonicalCatalogId(catalogId);
    const path = stripCatalogPrefix(canonical);
    const mastered = userState.mastery.mastered ?? {};
    const overLevel = userState.mastery.overLevelMastered ?? {};
    if (isOverLevelWeapon(path)) {
        return Boolean(overLevel[canonical] || overLevel[catalogId] || mastered[canonical] || mastered[catalogId]);
    }
    return Boolean(mastered[canonical] || mastered[catalogId] || mastered[`items:${path}`]);
}

type ActiveGoalDemandState = {
    directGoalIds: Set<string>;
    neededItemIds: Set<string>;
    demandByItemId: Map<string, number>;
    plan: SharedRequirementPlan | null;
};

const EMPTY_GOAL_DEMAND_STATE: ActiveGoalDemandState = {
    directGoalIds: new Set<string>(),
    neededItemIds: new Set<string>(),
    demandByItemId: new Map<string, number>(),
    plan: null,
};

const _goalDemandByState = new WeakMap<DossierUserState, FarmingPlannerPreferences & {
    vaultTrader: VaultTrader | null;
    result: ActiveGoalDemandState;
}>();

export function getActiveGoalDemandState(
    userState?: DossierUserState | null,
    trader?: VaultTrader | null,
    { accessibilityMode, spoilerProtection } = DEFAULT_FARMING_PLANNER_PREFERENCES,
): ActiveGoalDemandState {
    if (!userState?.goals?.length) return EMPTY_GOAL_DEMAND_STATE;
    const vaultTrader = trader && isFreshTimedWorldStateEntry(trader) ? trader : null;
    const cached = _goalDemandByState.get(userState);
    if (cached?.vaultTrader === vaultTrader && cached.accessibilityMode === accessibilityMode &&
        cached.spoilerProtection === spoilerProtection) return cached.result;

    const explicitCompletedPrereqs = userState.prereqs?.completed ?? {};
    const activeGoals = userState.goals.filter((goal) => goal && goal.isActive !== false &&
        canShowFarmingCatalogItem(goal.catalogId, explicitCompletedPrereqs, spoilerProtection));
    if (activeGoals.length === 0) return EMPTY_GOAL_DEMAND_STATE;

    const directGoalIds = new Set<string>();
    const neededItemIds = new Set<string>();
    const demandByItemId = new Map<string, number>();

    for (const goal of activeGoals) {
        const canonical = getCanonicalCatalogId(goal.catalogId);
        directGoalIds.add(canonical);
        directGoalIds.add(goal.catalogId);
    }

    const rawInventory = userState.inventory;
    const rawCounts = rawInventory?.counts ?? {};
    let counts = rawCounts;
    if (rawInventory?.arcaneRankCounts || rawInventory?.arcaneUnknownRankCounts) {
        for (const goal of activeGoals) {
            const canonical = getCanonicalCatalogId(goal.catalogId);
            if (Object.hasOwn(counts, canonical)) continue;
            const path = stripCatalogPrefix(canonical);
            if (
                (rawInventory.arcaneRankCounts && Object.hasOwn(rawInventory.arcaneRankCounts, path)) ||
                (rawInventory.arcaneUnknownRankCounts && Object.hasOwn(rawInventory.arcaneUnknownRankCounts, path))
            ) {
                if (counts === rawCounts) counts = { ...rawCounts };
                counts[canonical] = getOwnedCountForCatalogId(canonical, rawInventory);
            }
        }
    }
    // Provenance for a sparse count records that item only, not an entire inventory.
    if (rawInventory?.quantitySources && !rawInventory.hasInventorySnapshot) {
        for (const id in rawInventory.quantitySources) {
            if (Object.hasOwn(counts, id)) continue;
            if (counts === rawCounts) counts = { ...rawCounts };
            counts[id] = 0;
        }
    }

    const syndicates = userState.syndicates ?? [];
    const completedPrereqs = deriveCompletedMap(
        explicitCompletedPrereqs,
        syndicates,
        userState.player?.masteryRank,
        userState.missions?.nodeCompleted,
        userState.intrinsics?.railjack,
        counts,
        userState.accountObservations,
        userState.missions?.steelPathNodeCompleted,
        userState.intrinsics?.duviri,
        userState.mastery?.mastered,
    );

    const syndicatesById: Record<string, NonNullable<UserStateV2["syndicates"]>[number]> = {};
    for (const syn of syndicates) {
        if (syn?.id) syndicatesById[syn.id] = syn;
    }

    const planInventory = {
        counts,
        credits: rawInventory?.credits,
        arcaneRanks: rawInventory?.arcaneRanks,
        arcaneRankCounts: rawInventory?.arcaneRankCounts,
        arcaneUnknownRankCounts: rawInventory?.arcaneUnknownRankCounts,
        hasInventorySnapshot: rawInventory?.hasInventorySnapshot,
    };

    const plan = buildCatalogSharedRequirementPlan({
        goals: activeGoals.map((goal) => ({
            id: goal.id,
            type: goal.type,
            catalogId: goal.catalogId,
            qty: Math.max(1, Math.floor(goal.qty || 1)),
            isActive: true,
            priority: goal.priority,
        })),
        inventory: planInventory,
        completedPrereqs,
        explicitCompletedPrereqs,
        syndicates: syndicatesById,
        vaultTrader,
        accessibilityMode,
        spoilerProtection,
    });

    for (const need of plan.itemNeeds) {
        const canonical = getCanonicalCatalogId(need.itemId);
        demandByItemId.set(canonical, (demandByItemId.get(canonical) ?? 0) + need.totalDemand);
        if (need.totalDemand > 0) {
            neededItemIds.add(canonical);
            neededItemIds.add(need.itemId);
        }
    }

    for (const currencyNeed of plan.currencyNeeds) {
        demandByItemId.set(
            currencyNeed.currencyId,
            (demandByItemId.get(currencyNeed.currencyId) ?? 0) + currencyNeed.totalDemand,
        );
        if (currencyNeed.totalDemand > 0) {
            neededItemIds.add(currencyNeed.currencyId);
        }
    }

    const result: ActiveGoalDemandState = { directGoalIds, neededItemIds, demandByItemId, plan };
    _goalDemandByState.set(userState, { vaultTrader, accessibilityMode, spoilerProtection, result });
    return result;
}

const UTF8_ENCODER = new TextEncoder();

function toBase64UrlSync(bytes: Uint8Array): string {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function encodeBuildPlannerUrlSync(payload: SharedBuildPayloadV1): string {
    const encoded = `u1.${toBase64UrlSync(UTF8_ENCODER.encode(JSON.stringify(payload)))}`;
    const locationLike =
        typeof window === "undefined"
            ? { origin: "", pathname: "", search: "" }
            : window.location;
    return buildRouteHref("build_planner", { b: encoded }, locationLike);
}

async function encodeCompressedBuildPlannerUrl(payload: SharedBuildPayloadV1): Promise<string> {
    const locationLike =
        typeof window === "undefined"
            ? { origin: "", pathname: "", search: "" }
            : window.location;
    return buildRouteHref("build_planner", { b: await encodeSharedBuild(payload) }, locationLike);
}

// ---------------------------------------------------------------------------
// 1. Relics Dossier Data
// ---------------------------------------------------------------------------

export type RelicDossierAvailabilityLabel =
    | "Active"
    | "Vaulted"
    | "Prime Resurgence"
    | "Available via Palladino"
    | "Baro"
    | "Retired"
    | "Availability unverified";

const RELIC_AVAILABILITY_LABELS: Record<RelicAvailabilityStatus, RelicDossierAvailabilityLabel> = {
    available: "Active",
    prime_resurgence: "Prime Resurgence",
    baro: "Baro",
    retired: "Retired",
    vaulted: "Vaulted",
    unknown: "Availability unverified",
};

export interface RelicParentPrimeInfo {
    catalogId: CatalogId;
    ref: SearchDetailRef | null;
    name: string;
    owned: boolean;
    mastered: boolean;
    inActiveGoals: boolean;
}

export interface RelicDossierRewardSlot {
    itemName: string;
    quantity: number;
    catalogId: CatalogId | null;
    ref: SearchDetailRef | null;
    rarity: RelicRarity;
    ducats: number;
    oddsByRefinement: Record<RefinementTier, { solo: number; squad4: number }>;
    partOwnedCount: number;
    partInActiveGoals: boolean;
    parentPrime: RelicParentPrimeInfo | null;
}

export interface RelicDossierData {
    key: string;
    tier: string;
    relicName: string;
    displayName: string;
    isRefinable: boolean;
    availability: RelicDossierAvailabilityLabel;
    rawAvailabilityStatus: RelicAvailabilityStatus;
    stockRecorded: boolean;
    ownedRelicCount: number;
    ownedByRefinement: Record<RefinementTier, number>;
    rewards: RelicDossierRewardSlot[];
    rewardsByRarity: Record<RelicRarity, RelicDossierRewardSlot[]>;
    expectedDucatsByRefinement: Record<RefinementTier, number>;
    missions: RelicMission[];
}

interface RelicCrossRefCache {
    relicKeyByProjectionIdOrPath: Map<string, string>;
    parentPrimeByPartId: Map<string, CatalogId>;
    oddsTable: Record<RelicRarity, Record<RefinementTier, { solo: number; squad4: number }>>;
    exactRewardIdBySourceAndLabel: Map<string, CatalogId>;
    globalUnambiguousRewardIdByLabel: Map<string, CatalogId>;
    immortalModIdByLabel: Map<string, CatalogId>;
}

const RELIC_TIER_RE = "(?:Lith|Meso|Neo|Axi|Requiem|Vanguard)";
const RELIC_REFINEMENT_SUFFIX_RE =
    "(?:\\s+Relic)?(?:\\s*(?:\\((?:Intact|Exceptional|Flawless|Radiant)\\)|Intact|Exceptional|Flawless|Radiant))?";
const RELIC_PROJECTION_DISPLAY_RE = new RegExp(`\\b(${RELIC_TIER_RE})\\s+([A-Za-z0-9]+)\\b`, "i");
const RELIC_QUERY_NAME_RE = new RegExp(`^(${RELIC_TIER_RE})\\s+([A-Za-z0-9]+)${RELIC_REFINEMENT_SUFFIX_RE}$`, "i");
const STANDARD_COMMON_SLOT_RATES: Readonly<Record<RefinementTier, number>> = {
    Intact: 0.76 / 3,
    Exceptional: 0.70 / 3,
    Flawless: 0.60 / 3,
    Radiant: 0.50 / 3,
};


function parseRelicRewardLabelAndQuantity(
    rawItemName: string,
    explicitQuantity?: number,
): { itemName: string; quantity: number } {
    const trimmed = String(rawItemName ?? "").trim();
    const prefixMatch = trimmed.match(/^(\d+)X\s+(.+)$/i);
    if (prefixMatch) {
        const parsedQty = Math.max(1, Math.floor(Number(prefixMatch[1]) || 1));
        const cleanLabel = prefixMatch[2]!.trim();
        return {
            itemName: cleanLabel,
            quantity:
                typeof explicitQuantity === "number" && explicitQuantity > 1
                    ? Math.floor(explicitQuantity)
                    : parsedQty,
        };
    }
    return {
        itemName: trimmed,
        quantity:
            typeof explicitQuantity === "number" && Number.isFinite(explicitQuantity) && explicitQuantity > 1
                ? Math.floor(explicitQuantity)
                : 1,
    };
}

function buildUniformOddsByRefinement(soloProbability: number): Record<RefinementTier, { solo: number; squad4: number }> {
    const entry = {
        solo: soloProbability,
        squad4: 1 - Math.pow(1 - soloProbability, 4),
    };
    return {
        Intact: entry,
        Exceptional: entry,
        Flawless: entry,
        Radiant: entry,
    };
}

let _relicCache: RelicCrossRefCache | null = null;

function getRelicCrossRefCache(): RelicCrossRefCache {
    if (_relicCache) return _relicCache;

    const relicKeyByProjectionIdOrPath = new Map<string, string>();
    for (const relic of getAllRelics()) {
        const [tier, name] = relic.key.split(/\s+/);
        if (!tier || !name) continue;
        const sourceId = `data:relic/${tier}/${name}`;
        relicKeyByProjectionIdOrPath.set(sourceId, relic.key);
        for (const invId of getRelicInventoryIds(sourceId)) {
            relicKeyByProjectionIdOrPath.set(invId, relic.key);
            relicKeyByProjectionIdOrPath.set(stripCatalogPrefix(invId), relic.key);
        }
    }

    const immortalModIdByLabel = new Map<string, CatalogId>();
    for (const record of Object.values(FULL_CATALOG.recordsById) as CatalogRecordBase[]) {
        if (record.path.includes("/Projections/")) {
            const match = record.displayName.match(RELIC_PROJECTION_DISPLAY_RE);
            if (match) {
                const relicKey = `${match[1]!.toLowerCase()} ${match[2]!.toLowerCase()}`;
                if (getRelicByKey(relicKey)) {
                    relicKeyByProjectionIdOrPath.set(record.id, relicKey);
                    relicKeyByProjectionIdOrPath.set(record.path, relicKey);
                }
            }
        }
        if (
            record.source === "mods" &&
            /^\/Lotus\/Upgrades\/Mods\/Immortal\/Immortal[A-Za-z]+Mod$/i.test(record.path) &&
            !record.displayAliasOf
        ) {
            immortalModIdByLabel.set(
                record.displayName.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase(),
                record.id,
            );
        }
    }

    const bySourceAndLabel = new Map<string, Set<CatalogId>>();
    const byGlobalLabel = new Map<string, Set<CatalogId>>();
    for (const row of RELIC_REWARD_IDS_RAW as Array<[string, string, string]>) {
        if (!Array.isArray(row) || row.length !== 3) continue;
        const [sourceId, alias, rewardId] = row;
        if (!sourceId || !alias || !rewardId || !FULL_CATALOG.recordsById[rewardId as CatalogId]) continue;
        const catalogId = rewardId as CatalogId;
        const normAlias = alias.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
        const scopedKey = `${sourceId.toLowerCase()}\0${normAlias}`;
        const scopedSet = bySourceAndLabel.get(scopedKey) ?? new Set<CatalogId>();
        scopedSet.add(catalogId);
        bySourceAndLabel.set(scopedKey, scopedSet);
        const globalSet = byGlobalLabel.get(normAlias) ?? new Set<CatalogId>();
        globalSet.add(catalogId);
        byGlobalLabel.set(normAlias, globalSet);
    }

    const exactRewardIdBySourceAndLabel = new Map<string, CatalogId>();
    for (const [k, ids] of bySourceAndLabel.entries()) {
        if (ids.size === 1) exactRewardIdBySourceAndLabel.set(k, ids.values().next().value!);
    }
    const globalUnambiguousRewardIdByLabel = new Map<string, CatalogId>();
    for (const [k, ids] of byGlobalLabel.entries()) {
        if (ids.size === 1) globalUnambiguousRewardIdByLabel.set(k, ids.values().next().value!);
    }

    const parentPrimeByPartId = new Map<string, CatalogId>();
    const isPrimeRootOutput = (id: string): id is CatalogId => {
        const rec = FULL_CATALOG.recordsById[id as CatalogId];
        if (!rec || !rec.isDisplayable || isBlueprintDisplayName(rec.displayName)) return false;
        if (/\bforma\b/i.test(rec.displayName)) return false;
        if (
            rec.categories.includes("Components") ||
            /\/(?:WarframeRecipes|WeaponParts)\//i.test(rec.path) ||
            /(?:Component|Chassis|Neuroptics|Systems)$/i.test(rec.path)
        ) {
            return false;
        }
        const isEquipOrCollar =
            rec.categories.some((cat) => Boolean(VARIANT_EQUIP_CATEGORIES[cat])) ||
            /PrimeKubrowCollar/i.test(rec.path);
        if (!isEquipOrCollar) return false;
        return /\bprime\b/i.test(rec.displayName) || rec.path.toLowerCase().includes("prime");
    };

    for (const relic of getAllRelics()) {
        for (const reward of relic.rewards) {
            if (!reward.catalogId || parentPrimeByPartId.has(reward.catalogId)) continue;
            if (/forma\s+blueprint/i.test(reward.itemName)) continue;

            const canonicalPart = getCanonicalCatalogId(reward.catalogId);
            const craftingGraph = getCraftingGraphCache();
            const hop1Outputs = craftingGraph.directOutputsByInputId.get(canonicalPart) ?? [];

            let foundParent: CatalogId | null = null;
            for (const out1 of hop1Outputs) {
                if (isPrimeRootOutput(out1)) {
                    foundParent = out1;
                    break;
                }
            }
            if (!foundParent) {
                for (const out1 of hop1Outputs) {
                    for (const out2 of craftingGraph.directOutputsByInputId.get(out1) ?? []) {
                        if (isPrimeRootOutput(out2)) {
                            foundParent = out2;
                            break;
                        }
                    }
                    if (foundParent) break;
                }
            }
            if (foundParent) {
                const inheritedParentPath = PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH[stripCatalogPrefix(foundParent)];
                const inheritedId = inheritedParentPath ? (`items:${inheritedParentPath}` as CatalogId) : null;
                parentPrimeByPartId.set(
                    reward.catalogId,
                    inheritedId && FULL_CATALOG.recordsById[inheritedId] ? inheritedId : foundParent,
                );
            }
        }
    }

    const rarities: RelicRarity[] = ["Common", "Uncommon", "Rare"];
    const oddsTable = {} as Record<RelicRarity, Record<RefinementTier, { solo: number; squad4: number }>>;
    for (const rarity of rarities) {
        oddsTable[rarity] = {} as Record<RefinementTier, { solo: number; squad4: number }>;
        for (const def of REFINEMENT_DEFINITIONS) {
            const solo = rarity === "Common" ? STANDARD_COMMON_SLOT_RATES[def.tier] : def.rates[rarity];
            oddsTable[rarity][def.tier] = {
                solo,
                squad4: 1 - Math.pow(1 - solo, 4),
            };
        }
    }

    _relicCache = {
        relicKeyByProjectionIdOrPath,
        parentPrimeByPartId,
        oddsTable,
        exactRewardIdBySourceAndLabel,
        globalUnambiguousRewardIdByLabel,
        immortalModIdByLabel,
    };
    return _relicCache;
}

function resolveRelicEntry(relicKeyOrCatalogId: string): RelicEntry | null {
    const trimmed = String(relicKeyOrCatalogId ?? "").trim();
    if (!trimmed) return null;

    const direct = getRelicByKey(trimmed);
    if (direct) return direct;

    const relicUriMatch = trimmed.match(/^(?:relic|data:relic)\/([a-z0-9]+)\/([a-z0-9]+)$/i) ??
        trimmed.match(/^relic:([a-z0-9]+)\/([a-z0-9]+)$/i);
    if (relicUriMatch) {
        const byUri = getRelicByKey(`${relicUriMatch[1]!.toLowerCase()} ${relicUriMatch[2]!.toLowerCase()}`);
        if (byUri) return byUri;
    }

    const nameMatch = trimmed.match(RELIC_QUERY_NAME_RE);
    if (nameMatch) {
        const byParsed = getRelicByKey(`${nameMatch[1]!.toLowerCase()} ${nameMatch[2]!.toLowerCase()}`);
        if (byParsed) return byParsed;
    }

    const canonical = canonicalLithG12Id(trimmed) ?? trimmed;
    const cache = getRelicCrossRefCache();
    const mappedKey =
        cache.relicKeyByProjectionIdOrPath.get(canonical) ??
        cache.relicKeyByProjectionIdOrPath.get(stripCatalogPrefix(canonical)) ??
        cache.relicKeyByProjectionIdOrPath.get(canonical.toLowerCase());
    return mappedKey ? getRelicByKey(mappedKey) ?? null : null;
}

const REFINEMENT_BY_SUFFIX: ReadonlyArray<{ suffix: string; tier: RefinementTier }> = [
    { suffix: "Bronze", tier: "Intact" },
    { suffix: "Silver", tier: "Exceptional" },
    { suffix: "Gold", tier: "Flawless" },
    { suffix: "Platinum", tier: "Radiant" },
];

export function getRelicDossierData(
    relicKeyOrCatalogId: string,
    userState?: DossierUserState | null,
    vaultTrader?: VaultTrader | null,
    preferences?: FarmingPlannerPreferences,
): RelicDossierData | null {
    const relic = resolveRelicEntry(relicKeyOrCatalogId);
    if (!relic) return null;

    const cache = getRelicCrossRefCache();
    const goalState = getActiveGoalDemandState(userState, vaultTrader, preferences);
    const inventory = userState?.inventory;

    const [tierLower, nameLower] = relic.key.split(/\s+/);
    const sourceId = tierLower && nameLower ? `data:relic/${tierLower}/${nameLower}` : "";
    const invIds = sourceId ? getRelicInventoryIds(sourceId) : [];
    const isRefinable =
        relic.key !== "requiem eterna" &&
        (invIds.length === 0 || invIds.some((id) => REFINEMENT_BY_SUFFIX.some((entry) => id.endsWith(entry.suffix))));

    let stockRecorded = inventory?.hasInventorySnapshot === true;
    const ownedByRefinement: Record<RefinementTier, number> = {
        Intact: 0,
        Exceptional: 0,
        Flawless: 0,
        Radiant: 0,
    };
    const seenCanonicalRelicIds = new Set<string>();
    for (const invId of invIds) {
        const canonicalInvId = canonicalLithG12Id(invId) ?? invId;
        if (seenCanonicalRelicIds.has(canonicalInvId)) continue;
        seenCanonicalRelicIds.add(canonicalInvId);
        const qty = getRecordedOwnedStock(canonicalInvId, inventory);
        if (qty === null) continue;
        stockRecorded = true;
        if (qty === 0) continue;
        const matched = REFINEMENT_BY_SUFFIX.find((entry) => canonicalInvId.endsWith(entry.suffix));
        const tier: RefinementTier = matched?.tier ?? "Intact";
        ownedByRefinement[tier] += qty;
    }

    const ownedRelicCount = isRefinable
        ? ownedByRefinement.Intact +
          ownedByRefinement.Exceptional +
          ownedByRefinement.Flawless +
          ownedByRefinement.Radiant
        : Math.max(
              ownedByRefinement.Intact,
              getOwnedRelicCount(relic.key, inventory?.counts ?? {}),
          );

    const isEterna = relic.key === "requiem eterna";
    const rawAvailabilityStatus = isEterna ? "available" : getReconciledRelicAvailabilityStatus(relic.key, vaultTrader);
    const availability = /^requiem\s+(?:i|ii|iii|iv)$/i.test(relic.key) ? "Available via Palladino" : RELIC_AVAILABILITY_LABELS[rawAvailabilityStatus];

    const rewardsByRarity: Record<RelicRarity, RelicDossierRewardSlot[]> = {
        Common: [],
        Uncommon: [],
        Rare: [],
    };

    // Eterna has a verified uniform eight-mod table; other relics must not inherit that assumption.
    const eternaOdds = isEterna ? buildUniformOddsByRefinement(1 / 8) : null;

    const rewards: RelicDossierRewardSlot[] = relic.rewards.map((rw) => {
        const { itemName, quantity } = parseRelicRewardLabelAndQuantity(rw.itemName, rw.quantity);
        const normRaw = rw.itemName.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
        const normClean = itemName.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
        const resolvedId =
            (rw.catalogId && FULL_CATALOG.recordsById[rw.catalogId as CatalogId]
                ? (rw.catalogId as CatalogId)
                : null) ??
            (sourceId
                ? (cache.exactRewardIdBySourceAndLabel.get(`${sourceId}\0${normRaw}`) ??
                   cache.exactRewardIdBySourceAndLabel.get(`${sourceId}\0${normClean}`))
                : undefined) ??
            cache.immortalModIdByLabel.get(normClean) ??
            cache.globalUnambiguousRewardIdByLabel.get(normRaw) ??
            cache.globalUnambiguousRewardIdByLabel.get(normClean) ??
            null;

        const canonicalPart = resolvedId ? getCanonicalCatalogId(resolvedId) : null;
        const ducats =
            canonicalPart !== null
                ? (CROSSREF_INDEX.ducatsByItemId?.[canonicalPart] ??
                   CROSSREF_INDEX.ducatsByItemId?.[resolvedId!] ??
                   0)
                : 0;
        const partOwnedCount = resolvedId ? getOwnedCountForCatalogId(resolvedId, userState?.inventory) : 0;
        const partInActiveGoals = Boolean(
            canonicalPart && (goalState.directGoalIds.has(canonicalPart) || goalState.neededItemIds.has(canonicalPart)),
        );

        const parentId = resolvedId ? cache.parentPrimeByPartId.get(resolvedId) ?? null : null;
        const parentRec = parentId ? FULL_CATALOG.recordsById[parentId] : undefined;
        const parentPrime: RelicParentPrimeInfo | null =
            parentId && parentRec
                ? {
                    catalogId: parentId,
                    ref: getSearchDetailRefForCatalogId(parentId),
                    name: parentRec.displayName,
                    owned: getOwnedCountForCatalogId(parentId, userState?.inventory) > 0,
                    mastered: isCatalogItemMastered(parentId, userState),
                    inActiveGoals:
                        goalState.directGoalIds.has(getCanonicalCatalogId(parentId)) ||
                        goalState.neededItemIds.has(getCanonicalCatalogId(parentId)),
                }
                : null;

        const slotOdds = eternaOdds ?? (isRefinable ? cache.oddsTable[rw.rarity] : buildUniformOddsByRefinement(rw.chance / 100));
        const slot: RelicDossierRewardSlot = {
            itemName,
            quantity,
            catalogId: resolvedId,
            ref: resolvedId ? getSearchDetailRefForCatalogId(resolvedId) : null,
            rarity: rw.rarity,
            ducats,
            oddsByRefinement: slotOdds,
            partOwnedCount,
            partInActiveGoals,
            parentPrime,
        };
        rewardsByRarity[rw.rarity].push(slot);
        return slot;
    });

    const computeExpectedDucats = (tier: RefinementTier): number =>
        rewards.reduce(
            (sum, slot) => sum + slot.oddsByRefinement[tier].solo * slot.ducats * slot.quantity,
            0,
        );
    const expectedDucatsByRefinement: Record<RefinementTier, number> = {
        Intact: computeExpectedDucats("Intact"),
        Exceptional: computeExpectedDucats("Exceptional"),
        Flawless: computeExpectedDucats("Flawless"),
        Radiant: computeExpectedDucats("Radiant"),
    };

    return {
        key: relic.key,
        tier: relic.tier,
        relicName: relic.relicName,
        displayName: relic.displayName,
        isRefinable,
        availability,
        rawAvailabilityStatus,
        stockRecorded,
        ownedRelicCount,
        ownedByRefinement,
        rewards,
        rewardsByRarity,
        expectedDucatsByRefinement,
        missions: relic.missions,
    };
}

// ---------------------------------------------------------------------------
// 2. Resources, Components, Blueprints, Currencies & Tokens Dossier Data
// ---------------------------------------------------------------------------

export type ResourceSinkKind =
    | "foundry"
    | "blueprint"
    | "syndicate_sacrifice"
    | "helminth"
    | "dojo_research";

export interface DossierLinkedCatalogTarget {
    catalogId: CatalogId;
    ref: SearchDetailRef | null;
    name: string;
    owned: boolean;
    mastered: boolean;
    inActiveGoal: boolean;
}

export interface BlueprintProductLink {
    role: "blueprint" | "crafted_product";
    targets: DossierLinkedCatalogTarget[];
}

export interface UsedInSinkEntry {
    id: string;
    sinkKind: ResourceSinkKind;
    targetCatalogId: CatalogId | null;
    ref: SearchDetailRef | null;
    name: string;
    category: string;
    countNeeded: number;
    outputQuantity: number;
    recipeLabel?: string;
    ownedOutput: boolean;
    masteredOutput: boolean;
    inActiveGoal: boolean;
    syndicate?: string;
    rank?: number;
    rankTitle?: string;
    credits?: number;
    secretion?: string;
    gain?: number;
}

export interface ResourceDemandRollup {
    ownedOnHand: number | null;
    inventoryRecorded: boolean;
    neededForActiveGoals: number;
    neededForAllRemaining: number;
    surplusOrDeficitGoals: number | null;
    surplusOrDeficitAll: number | null;
}

export interface VendorSpendOffering {
    offeringName: string;
    catalogId: CatalogId | null;
    ref: SearchDetailRef | null;
    vendorId: string;
    vendorName: string;
    syndicateId?: string;
    rankRequired?: number;
    priceAmount: number;
    currencyLabel: string;
    additionalCosts: Array<{ label: string; amount: number }>;
    quantityGranted: number;
    repeatable: boolean;
    owned: boolean;
    mastered: boolean;
    needed: boolean;
    inActiveGoal: boolean;
}

export interface ResourceAndCraftingDossierData {
    catalogId: string;
    name: string;
    blueprintLink: BlueprintProductLink | null;
    usedInEntries: UsedInSinkEntry[];
    demandRollup: ResourceDemandRollup;
    vendorSpendOfferings: VendorSpendOffering[];
}

interface StaticVendorSpendTemplate {
    offeringName: string;
    catalogId: CatalogId | null;
    vendorId: string;
    vendorName: string;
    syndicateId?: string;
    rankRequired?: number;
    priceAmount: number;
    currencyLabel: string;
    additionalCosts: Array<{ label: string; amount: number }>;
    quantityGranted: number | null;
    repeatable: boolean;
}

interface IndexedCraftingUse {
    recipeId: string;
    outputCatalogId: CatalogId;
    count: number;
    outputQuantity: number;
    sinkKind: "foundry" | "blueprint";
    recipeLabel?: string;
}

interface CraftingGraphCache {
    usesByInputId: Map<string, IndexedCraftingUse[]>;
    blueprintsByOutputId: Map<string, CatalogId[]>;
    outputsByBlueprintId: Map<string, CatalogId[]>;
    directOutputsByInputId: Map<string, CatalogId[]>;
    canonicalRecipeByOutputId: Map<CatalogId, RequirementRecipe>;
    parentDemandsByOutputId: Map<CatalogId, Array<{ parentId: CatalogId; parentOutputQuantity: number; countPerCraft: number }>>;
    outputDemandKindById: Map<CatalogId, "collectible" | "subcomponent" | "repeatable">;
}

interface ResourceCrossRefCache {
    vendorSpendByCurrencyKey: Map<string, StaticVendorSpendTemplate[]>;
    currencyAliasesByCatalogId: Map<string, string[]>;
}

let _craftingGraphCache: CraftingGraphCache | null = null;

function isEligibleCraftingCatalogId(id: string): boolean {
    if (!id || isAdversaryBlueprintWrapperId(id) || !isRecordPlannerEligible(id)) return false;
    const rec = FULL_CATALOG.recordsById[id as CatalogId];
    if (!rec || !rec.isDisplayable) return false;
    if (isInternalFarmingRecord(rec.id, rec.displayName) || isMissionLaunchDescriptor(rec.id, rec.categories)) {
        return false;
    }
    return true;
}

function isConversionRecipe(recipe: RequirementRecipe): boolean {
    return (
        /ConvertBlueprint$/i.test(recipe.id) ||
        recipe.blueprints.some((bp) => /(?:\/Conversion|ConvertBlueprint$)/i.test(bp.itemId))
    );
}

function pickCanonicalPrimaryRecipe(recipes: readonly RequirementRecipe[]): RequirementRecipe {
    const sorted = [...recipes].sort((a, b) => {
        const convDiff = Number(isConversionRecipe(a)) - Number(isConversionRecipe(b));
        if (convDiff !== 0) return convDiff;
        const aQty = Math.max(1, Math.floor(a.outputQuantity ?? 1));
        const bQty = Math.max(1, Math.floor(b.outputQuantity ?? 1));
        const aIsUnit = aQty === 1 ? 0 : 1;
        const bIsUnit = bQty === 1 ? 0 : 1;
        if (aIsUnit !== bIsUnit) return aIsUnit - bIsUnit;
        if (aQty !== bQty) return aQty - bQty;
        return a.id.localeCompare(b.id);
    });
    return sorted[0]!;
}

function classifyCraftOutputForRemainingDemand(
    record: CatalogRecordBase,
    hasParentConsumers: boolean,
): "collectible" | "subcomponent" | "repeatable" {
    const cats = record.categories;
    const path = record.path;
    if (
        cats.some((c) => /^(?:Resources?|Gear|Relics|Arcanes|Mods)$/i.test(c)) ||
        isConsumableOfferingName(record.displayName) ||
        /\/(?:Focus|FusionTreasures)\//i.test(path) ||
        /\/MiscItems\/(?:Forma|OrokinCatalyst|OrokinReactor|UtilityUnlocker|WeaponUtilityUnlocker|HeavyWeaponCatalyst|UmbraEchoes|FocusLens)/i.test(path) ||
        /\/KubrowPet\/(?:BlankTraitPrint|EggHatcher)$/i.test(path) ||
        /\/Eidolon\/InfestedEvent/i.test(path) ||
        /AssassinateInfestedAladVKey$/i.test(path)
    ) {
        return "repeatable";
    }
    if (cats.some((cat) => Boolean(VARIANT_EQUIP_CATEGORIES[cat])) || cats.includes("Skins")) {
        return "collectible";
    }
    if (
        hasParentConsumers &&
        (cats.includes("Components") ||
            cats.includes("component") ||
            /\/(?:WarframeRecipes|ArchwingRecipes|WeaponParts|LandingCraft)\//i.test(path))
    ) {
        return "subcomponent";
    }
    return "collectible";
}

function getCraftingGraphCache(): CraftingGraphCache {
    if (_craftingGraphCache) return _craftingGraphCache;

    const usesByInputId = new Map<string, IndexedCraftingUse[]>();
    const blueprintsByOutputSet = new Map<string, Set<CatalogId>>();
    const outputsByBlueprintSet = new Map<string, Set<CatalogId>>();
    const directOutputsByInputSet = new Map<string, Set<CatalogId>>();
    const canonicalRecipeByOutputId = new Map<CatalogId, RequirementRecipe>();
    const parentDemandsByOutputId = new Map<CatalogId, Array<{ parentId: CatalogId; parentOutputQuantity: number; countPerCraft: number }>>();

    const pushUse = (inputId: string, use: IndexedCraftingUse) => {
        const list = usesByInputId.get(inputId) ?? [];
        list.push(use);
        usesByInputId.set(inputId, list);
        const outSet = directOutputsByInputSet.get(inputId) ?? new Set<CatalogId>();
        outSet.add(use.outputCatalogId);
        directOutputsByInputSet.set(inputId, outSet);
    };

    for (const [rawOutputId, rawRecipes] of Object.entries(PRODUCTION_CRAFTING_RECIPES)) {
        const outId = getCanonicalCatalogId(rawOutputId) as CatalogId;
        if (!isEligibleCraftingCatalogId(outId)) continue;

        const eligibleRecipes = rawRecipes.filter(
            (recipe) =>
                isEligibleCraftingCatalogId(getCanonicalCatalogId(recipe.outputItemId)) &&
                recipe.ingredients.every((ing) => isEligibleCraftingCatalogId(getCanonicalCatalogId(ing.itemId))) &&
                recipe.blueprints.every((bp) => isEligibleCraftingCatalogId(getCanonicalCatalogId(bp.itemId))),
        );
        if (eligibleRecipes.length === 0) continue;

        const canonicalRecipe = pickCanonicalPrimaryRecipe(eligibleRecipes);
        canonicalRecipeByOutputId.set(outId, canonicalRecipe);

        // Deduplicate per-(sinkKind, input, outputQuantity, count, recipeLabel) across recipes of this output
        const seenForOut = new Set<string>();
        const distinctBatchQtys = new Set(
            eligibleRecipes.map((r) => Math.max(1, Math.floor(r.outputQuantity ?? 1))),
        );

        for (const recipe of eligibleRecipes) {
            const outQty = Math.max(1, Math.floor(recipe.outputQuantity ?? 1));
            const isConv = isConversionRecipe(recipe);
            const recipeLabel =
                outQty > 1
                    ? `${outQty}× batch`
                    : isConv && eligibleRecipes.length > 1
                        ? "Conversion"
                        : distinctBatchQtys.size > 1
                            ? "1× craft"
                            : undefined;

            for (const ing of recipe.ingredients) {
                const canonInput = getCanonicalCatalogId(ing.itemId);
                if (canonInput === outId || ing.count <= 0) continue;
                const dedup = `foundry|${canonInput}|${outQty}|${ing.count}|${recipeLabel ?? ""}`;
                if (seenForOut.has(dedup)) continue;
                seenForOut.add(dedup);
                pushUse(canonInput, {
                    recipeId: recipe.id,
                    outputCatalogId: outId,
                    count: ing.count,
                    outputQuantity: outQty,
                    sinkKind: "foundry",
                    ...(recipeLabel ? { recipeLabel } : {}),
                });
            }

            for (const bp of recipe.blueprints) {
                const canonBp = getCanonicalCatalogId(bp.itemId) as CatalogId;
                if (canonBp === outId || bp.count <= 0) continue;
                const bpSet = blueprintsByOutputSet.get(outId) ?? new Set<CatalogId>();
                bpSet.add(canonBp);
                blueprintsByOutputSet.set(outId, bpSet);

                const outByBp = outputsByBlueprintSet.get(canonBp) ?? new Set<CatalogId>();
                outByBp.add(outId);
                outputsByBlueprintSet.set(canonBp, outByBp);

                const dedup = `blueprint|${canonBp}|${outQty}|${bp.count}|${recipeLabel ?? ""}`;
                if (seenForOut.has(dedup)) continue;
                seenForOut.add(dedup);
                pushUse(canonBp, {
                    recipeId: recipe.id,
                    outputCatalogId: outId,
                    count: bp.count,
                    outputQuantity: outQty,
                    sinkKind: "blueprint",
                    ...(recipeLabel ? { recipeLabel } : {}),
                });
            }
        }
    }

    for (const [parentId, recipe] of canonicalRecipeByOutputId.entries()) {
        const parentOutputQuantity = Math.max(1, Math.floor(recipe.outputQuantity ?? 1));
        for (const ing of recipe.ingredients) {
            const canonIng = getCanonicalCatalogId(ing.itemId) as CatalogId;
            if (canonIng === parentId || !canonicalRecipeByOutputId.has(canonIng)) continue;
            const list = parentDemandsByOutputId.get(canonIng) ?? [];
            list.push({ parentId, parentOutputQuantity, countPerCraft: ing.count });
            parentDemandsByOutputId.set(canonIng, list);
        }
    }

    const outputDemandKindById = new Map<CatalogId, "collectible" | "subcomponent" | "repeatable">();
    for (const outId of canonicalRecipeByOutputId.keys()) {
        const rec = FULL_CATALOG.recordsById[outId];
        if (!rec) continue;
        const hasParents = (parentDemandsByOutputId.get(outId)?.length ?? 0) > 0;
        outputDemandKindById.set(outId, classifyCraftOutputForRemainingDemand(rec, hasParents));
    }

    const blueprintsByOutputId = new Map<string, CatalogId[]>();
    for (const [k, s] of blueprintsByOutputSet.entries()) blueprintsByOutputId.set(k, [...s]);
    const outputsByBlueprintId = new Map<string, CatalogId[]>();
    for (const [k, s] of outputsByBlueprintSet.entries()) outputsByBlueprintId.set(k, [...s]);
    const directOutputsByInputId = new Map<string, CatalogId[]>();
    for (const [k, s] of directOutputsByInputSet.entries()) directOutputsByInputId.set(k, [...s]);

    _craftingGraphCache = {
        usesByInputId,
        blueprintsByOutputId,
        outputsByBlueprintId,
        directOutputsByInputId,
        canonicalRecipeByOutputId,
        parentDemandsByOutputId,
        outputDemandKindById,
    };
    return _craftingGraphCache;
}

const _remainingDemandByState = new WeakMap<object, Map<string, number>>();
let _remainingDemandNullState: Map<string, number> | null = null;

function getRemainingDirectIngredientDemandMap(userState?: DossierUserState | null): Map<string, number> {
    if (!userState && _remainingDemandNullState) return _remainingDemandNullState;
    if (userState) {
        const cached = _remainingDemandByState.get(userState);
        if (cached) return cached;
    }

    const graph = getCraftingGraphCache();
    const craftsNeededByOutput = new Map<CatalogId, number>();
    const visiting = new Set<CatalogId>();

    const resolveCraftsNeeded = (outputId: CatalogId): number => {
        const memo = craftsNeededByOutput.get(outputId);
        if (memo !== undefined) return memo;
        if (visiting.has(outputId)) return 0;

        const kind = graph.outputDemandKindById.get(outputId);
        if (!kind) {
            craftsNeededByOutput.set(outputId, 0);
            return 0;
        }

        visiting.add(outputId);
        let parentCopiesRequired = 0;
        for (const { parentId, parentOutputQuantity, countPerCraft } of graph.parentDemandsByOutputId.get(outputId) ?? []) {
            const parentCopies = resolveCraftsNeeded(parentId);
            if (parentCopies > 0) {
                parentCopiesRequired += Math.ceil(parentCopies / parentOutputQuantity) * countPerCraft;
            }
        }
        visiting.delete(outputId);

        const intrinsicCopies = kind === "collectible" && !isCatalogItemMastered(outputId, userState) ? 1 : 0;
        const requiredCopies = Math.max(parentCopiesRequired, intrinsicCopies);
        const craftsNeeded = requiredCopies > 0
            ? Math.max(0, requiredCopies - getOwnedCountForCatalogId(outputId, userState?.inventory))
            : 0;

        craftsNeededByOutput.set(outputId, craftsNeeded);
        return craftsNeeded;
    };

    const demandByInputId = new Map<string, number>();
    for (const [outId, recipe] of graph.canonicalRecipeByOutputId.entries()) {
        const craftsNeeded = resolveCraftsNeeded(outId);
        if (craftsNeeded <= 0) continue;
        const outQty = Math.max(1, Math.floor(recipe.outputQuantity ?? 1));
        const batches = Math.ceil(craftsNeeded / outQty);

        for (const ing of recipe.ingredients) {
            const canonIng = getCanonicalCatalogId(ing.itemId);
            demandByInputId.set(canonIng, (demandByInputId.get(canonIng) ?? 0) + batches * ing.count);
        }
        for (const bp of recipe.blueprints) {
            const canonBp = getCanonicalCatalogId(bp.itemId);
            const bpCopiesNeeded = bp.consumption === "reusable" ? bp.count : batches * bp.count;
            demandByInputId.set(canonBp, (demandByInputId.get(canonBp) ?? 0) + bpCopiesNeeded);
        }
    }

    if (userState) {
        _remainingDemandByState.set(userState, demandByInputId);
    } else {
        _remainingDemandNullState = demandByInputId;
    }
    return demandByInputId;
}

let _resourceCache: ResourceCrossRefCache | null = null;

const KNOWN_CURRENCY_NAME_TO_CATALOG_ID: Readonly<Record<string, string>> = {
    "aya": "items:/Lotus/Types/Items/MiscItems/SchismKey",
    "regal aya": "currency:regal-aya",
    "ducats": "items:/Lotus/Types/Items/MiscItems/PrimeBucks",
    "orokin ducats": "items:/Lotus/Types/Items/MiscItems/PrimeBucks",
    "steel essence": "items:/Lotus/Types/Items/MiscItems/SteelEssence",
    "vitus essence": "items:/Lotus/Types/Items/MiscItems/Elitium",
    "corrupted holokey": "items:/Lotus/Types/Items/MiscItems/GranumBucks",
    "corrupted holokeys": "items:/Lotus/Types/Items/MiscItems/GranumBucks",
    "riven sliver": "items:/Lotus/Types/Items/MiscItems/RivenFragment",
    "riven slivers": "items:/Lotus/Types/Items/MiscItems/RivenFragment",
    "stock": "items:/Lotus/Types/Items/MiscItems/KahlCreds",
    "kahl stock": "items:/Lotus/Types/Items/MiscItems/KahlCreds",
    "vosfor": "items:/Lotus/Types/Items/MiscItems/IncarnonAdapters/ArcaneDust",
    "vessel capillaries": "items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLabDefenseItem",
    "credits": "currency:credits",
    "platinum": "currency:platinum",
    "nightwave cred": "currency:nightwave-cred",
    "nightwave creds": "currency:nightwave-cred",
};

function normalizeCurrencyLookupKey(label: string): string {
    return label.normalize("NFKC").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
}

function resolveCurrencyCostCatalogKeys(cost: SyndicateCostLine, syndicateId: string): {
    keys: string[];
    amount: number;
    label: string;
} | null {
    if (cost.kind === "credits") {
        if (cost.amount <= 0) return null;
        return { keys: ["currency:credits", "name:credits"], amount: cost.amount, label: "Credits" };
    }
    if (cost.kind === "standing") {
        if (cost.amount <= 0) return null;
        return {
            keys: [`currency:standing/${syndicateId}`, `standing:${syndicateId}`],
            amount: cost.amount,
            label: "Standing",
        };
    }
    if (cost.kind === "item" || cost.kind === "currency") {
        const amount = cost.kind === "item" ? cost.qty : cost.amount;
        if (!Number.isFinite(amount) || amount <= 0) return null;
        const norm = normalizeCurrencyLookupKey(cost.name);
        const keys = new Set<string>([`name:${norm}`]);
        const mapped = KNOWN_CURRENCY_NAME_TO_CATALOG_ID[norm];
        if (mapped) keys.add(mapped);
        const exact = exactOfferingIdentity(cost.name);
        if (exact) keys.add(getCanonicalCatalogId(exact));
        for (const candidateId of FULL_CATALOG.nameIndex[norm] ?? []) {
            const rec = FULL_CATALOG.recordsById[candidateId];
            if (rec && rec.isDisplayable && !rec.displayAliasOf) {
                keys.add(getCanonicalCatalogId(candidateId));
            }
        }
        return { keys: [...keys], amount, label: cost.name };
    }
    if (cost.kind === "other" && typeof cost.amount === "number" && cost.amount > 0) {
        const norm = normalizeCurrencyLookupKey(cost.label);
        const keys = new Set<string>([`name:${norm}`]);
        const mapped = KNOWN_CURRENCY_NAME_TO_CATALOG_ID[norm];
        if (mapped) keys.add(mapped);
        return { keys: [...keys], amount: cost.amount, label: cost.label };
    }
    return null;
}

function cleanVendorDisplayLabel(sourceId: string, rawLabel: string | undefined): string {
    if (!rawLabel) return sourceId;
    return rawLabel
        .replace(/^Buy\s+(?:.+?\s+)?from\s+/i, "")
        .replace(/^Syndicate Vendor:\s*/i, "")
        .trim();
}

const SYNDICATE_SUBVENDOR_SOURCE_IDS: Readonly<Record<string, string>> = {
    [`${SY.THE_HEX}:kaya`]: "data:vendor/hollvania/peely-pak",
};

function getSyndicateVendorSourceId(syndicateId: string, vendorId: string): string {
    const scopedId = `${syndicateId}:${vendorId}`;
    const explicitSource = SYNDICATE_SUBVENDOR_SOURCE_IDS[scopedId];
    if (explicitSource) return canonicalizeVendorSourceId(explicitSource);
    const mainSource = SYNDICATE_SOURCE_IDS[syndicateId];
    if (mainSource) {
        if (vendorId === "main") return canonicalizeVendorSourceId(mainSource);
        const vendorSource = canonicalizeVendorSourceId(`${mainSource.slice(0, mainSource.lastIndexOf("/") + 1)}${vendorId}`);
        if (Object.hasOwn(SOURCE_INDEX, vendorSource)) return vendorSource;
    }
    return scopedId;
}

function resolveOfferingBlueprint(offeringName: string, catalogId: CatalogId): CatalogId {
    if (!/\sBlueprint$/i.test(offeringName) || !catalogId.endsWith("Component")) return catalogId;
    let blueprintId: CatalogId | undefined;
    for (const recipe of PRODUCTION_CRAFTING_RECIPES[catalogId] ?? []) {
        for (const blueprint of recipe.blueprints) {
            if (!blueprint.itemId.endsWith("Blueprint")) continue;
            const exactId = getCanonicalCatalogId(blueprint.itemId) as CatalogId;
            if (blueprintId && blueprintId !== exactId) return catalogId;
            blueprintId = exactId;
        }
    }
    return blueprintId ?? catalogId;
}

function vendorSpendPriceKey(template: StaticVendorSpendTemplate): string {
    const { vendorId, catalogId, offeringName, priceAmount, additionalCosts } = template;
    const coCosts = additionalCosts.length ? additionalCosts.map(({ label, amount }) =>
        `${normalizeCurrencyLookupKey(label)}:${amount}`,
    ).sort().join("|") : "";
    return `${vendorId}\0${catalogId ?? offeringName}\0${priceAmount}\0${coCosts}`;
}

function getResourceCrossRefCache(): ResourceCrossRefCache {
    if (_resourceCache) return _resourceCache;

    const vendorSpendByCurrencyKey = new Map<string, StaticVendorSpendTemplate[]>();
    const offersByTerms = new Map<string, StaticVendorSpendTemplate[]>();
    const seenSpendDedup = new Set<string>();

    const registerTemplate = (keys: readonly string[], template: StaticVendorSpendTemplate) => {
        const currency = keys.find((key) => !key.startsWith("name:")) ?? keys[0]!;
        const terms = `${currency}\0${vendorSpendPriceKey(template)}`;
        let offers = offersByTerms.get(terms);
        if (!offers) offersByTerms.set(terms, offers = []);
        let index = offers.findIndex((offer) => offer.quantityGranted === template.quantityGranted);
        if (index < 0) {
            index = offers.findIndex((offer) => offer.quantityGranted === null || template.quantityGranted === null);
        }
        if (index < 0) {
            index = offers.length;
            offers.push(template);
        } else {
            const registered = offers[index]!;
            // A catalog rank gate and a published bundle size describe the same offer.
            registered.quantityGranted ??= template.quantityGranted;
            registered.rankRequired ??= template.rankRequired;
            registered.syndicateId ??= template.syndicateId;
            template = registered;
        }
        for (const key of keys) {
            const dedup = `${key}\0${terms}\0${index}`;
            if (seenSpendDedup.has(dedup)) continue;
            seenSpendDedup.add(dedup);
            const list = vendorSpendByCurrencyKey.get(key);
            if (list) list.push(template);
            else vendorSpendByCurrencyKey.set(key, [template]);
        }
    };

    function registerOffer(
        template: Omit<StaticVendorSpendTemplate, "priceAmount" | "currencyLabel" | "additionalCosts">,
        costs: readonly { keys: readonly string[]; label: string; amount: number }[],
    ) {
        for (let index = 0; index < costs.length; index += 1) {
            const primary = costs[index]!;
            registerTemplate(primary.keys, {
                ...template,
                priceAmount: primary.amount,
                currencyLabel: primary.label,
                additionalCosts: costs.filter((_, other) => other !== index).map(({ label, amount }) => ({ label, amount })),
            });
        }
    }

    for (const syndicate of SYNDICATE_VENDOR_CATALOG) {
        const subVendors = syndicate.vendors?.length
            ? syndicate.vendors
            : [{ id: "main", name: syndicate.name, offerings: syndicate.offerings ?? [] }];

        for (const vendor of subVendors) {
            const vendorId = getSyndicateVendorSourceId(syndicate.id, vendor.id);
            const sourceLabel = SOURCE_INDEX[vendorId as keyof typeof SOURCE_INDEX]?.label;
            const vendorLabel = sourceLabel ? cleanVendorDisplayLabel(vendorId, sourceLabel)
                : vendor.name && vendor.name !== syndicate.name ? `${syndicate.name} — ${vendor.name}`
                : syndicate.name;

            for (const offering of vendor.offerings) {
                if (offering.detailsUnverified) continue;
                const resolvedId =
                    resolveOfferingIdentity(offering, vendor.id, syndicate.id) ??
                    exactOfferingIdentity(offering.name);
                const catalogId =
                    resolvedId && FULL_CATALOG.recordsById[resolvedId as CatalogId]
                        ? resolveOfferingBlueprint(offering.name, getCanonicalCatalogId(resolvedId) as CatalogId)
                        : null;
                const rec = catalogId ? FULL_CATALOG.recordsById[catalogId] : undefined;
                if (catalogId && (!rec?.isDisplayable || !evaluateCatalogRecordEligibility(catalogId).isPlayable
                    || isAdversaryBlueprintWrapperId(catalogId) || isInternalFarmingRecord(rec.id, rec.displayName))) continue;

                const parsedCosts = offering.costs
                    .map((cost) => resolveCurrencyCostCatalogKeys(cost, syndicate.id))
                    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
                const repeatable =
                    offering.repeatable ??
                    (isConsumableOfferingName(offering.name) ||
                        Boolean(rec?.categories.some((c) => /^(?:resources?|consumables?|relics?|gear)$/i.test(c))));

                registerOffer({
                    offeringName: offering.name,
                    catalogId,
                    vendorId,
                    vendorName: vendorLabel,
                    syndicateId: syndicate.id,
                    rankRequired: offering.rankRequired ?? vendor.rankRequired,
                    quantityGranted: offering.quantityGranted ?? null,
                    repeatable,
                }, parsedCosts);
            }
        }
    }

    const acqInputs: Record<string, Record<string, Array<AcquisitionInputOption & { creditCost?: number }>>> = ACQUISITION_INPUTS_RAW;
    for (const [targetRawId, bySource] of Object.entries(acqInputs)) {
        const canonicalTarget = getCanonicalCatalogId(targetRawId) as CatalogId;
        const targetRec = FULL_CATALOG.recordsById[canonicalTarget];
        if (!targetRec || !targetRec.isDisplayable || !evaluateCatalogRecordEligibility(canonicalTarget).isPlayable) continue;
        if (isAdversaryBlueprintWrapperId(canonicalTarget) || isInternalFarmingRecord(targetRec.id, targetRec.displayName)) continue;

        for (const [sourceId, options] of Object.entries(bySource)) {
            const vendorId = canonicalizeVendorSourceId(sourceId);
            const sourceMeta = SOURCE_INDEX[vendorId as keyof typeof SOURCE_INDEX];
            const isVendorSource =
                sourceMeta?.type === "vendor" ||
                sourceId.startsWith("data:vendor/") ||
                sourceId.startsWith("data:baro/") ||
                sourceId.startsWith("data:syndicate/");
            if (!isVendorSource) continue;

            const vendorName = cleanVendorDisplayLabel(vendorId, sourceMeta?.label);
            const repeatable = Boolean(
                isConsumableOfferingName(targetRec.displayName) ||
                    targetRec.categories.some((c) => /^(?:resources?|consumables?|relics?|gear)$/i.test(c)),
            );

            for (const opt of options) {
                const costs = (opt.inputs ?? []).filter(input => Number.isFinite(input.count) && input.count > 0).map(input => {
                    const canonicalCurrency = getCanonicalCatalogId(input.itemId);
                    const name = FULL_CATALOG.recordsById[canonicalCurrency as CatalogId]?.displayName;
                    return {
                        keys: name ? [canonicalCurrency, `name:${normalizeCurrencyLookupKey(name)}`] : [canonicalCurrency],
                        label: name ?? stripCatalogPrefix(canonicalCurrency),
                        amount: input.count,
                    };
                });
                if (opt.creditCost != null && opt.creditCost > 0) {
                    costs.push({ keys: ["currency:credits"], label: "Credits", amount: opt.creditCost });
                }
                registerOffer({
                    offeringName: getDossierDisplayName(targetRec.displayName, targetRec.path),
                    catalogId: canonicalTarget,
                    vendorId,
                    vendorName,
                    quantityGranted: opt.outputQuantity,
                    repeatable,
                }, costs);
            }
        }
    }

    for (const list of vendorSpendByCurrencyKey.values()) {
        list.sort(
            (a, b) =>
                a.vendorName.localeCompare(b.vendorName) ||
                a.priceAmount - b.priceAmount ||
                a.offeringName.localeCompare(b.offeringName),
        );
    }

    const currencyAliasesByCatalogId = new Map<string, string[]>();
    for (const [alias, id] of Object.entries(KNOWN_CURRENCY_NAME_TO_CATALOG_ID)) {
        const list = currencyAliasesByCatalogId.get(id) ?? [];
        list.push(`name:${alias}`);
        currencyAliasesByCatalogId.set(id, list);
    }

    _resourceCache = {
        vendorSpendByCurrencyKey,
        currencyAliasesByCatalogId,
    };
    return _resourceCache;
}

function formatPrimaryItemCategory(record: CatalogRecordBase | undefined): string {
    if (!record) return "Item";
    const preferred = [
        "Warframes",
        "Primary",
        "Secondary",
        "Melee",
        "Archwing",
        "Arch-Gun",
        "Arch-Melee",
        "Sentinels",
        "Pets",
        "Companions",
        "Necramechs",
        "Arcanes",
        "Mods",
        "Relics",
        "Gear",
        "Skins",
        "Resources",
        "Components",
        "Misc",
    ];
    for (const cat of preferred) {
        if (record.categories.includes(cat)) return cat;
    }
    return record.categories[0] ?? "Item";
}

function hasSyndicateReachedRank(
    syndicateName: string,
    requiredRank: number,
    userState?: DossierUserState | null,
): boolean {
    if (!userState?.syndicates?.length) return false;
    const normTarget = syndicateName.trim().toLowerCase();
    for (const synState of userState.syndicates) {
        const vendorEntry = SYNDICATE_VENDOR_CATALOG.find((e) => e.id === synState.id);
        if (!vendorEntry || vendorEntry.name.trim().toLowerCase() !== normTarget) continue;
        if (requiredRank === 0) return synState.initiated === true || synState.rank >= 1;
        if (requiredRank > 0) return synState.rank >= requiredRank;
    }
    return false;
}

export function getResourceAndCraftingDossierData(
    catalogId: CatalogId | string,
    userState?: DossierUserState | null,
    vaultTrader?: VaultTrader | null,
    preferences?: FarmingPlannerPreferences,
): ResourceAndCraftingDossierData | null {
    const rawKey = String(catalogId ?? "").trim();
    if (!rawKey) return null;

    const isSyntheticCurrency = rawKey.startsWith("currency:");
    const resolved = isSyntheticCurrency ? null : resolveRecordAndKind(rawKey, "item");
    if (!isSyntheticCurrency && !resolved) return null;

    if (!isSyntheticCurrency && isAdversaryBlueprintWrapperId(resolved!.catalogId)) {
        return null;
    }
    const canonicalId = isSyntheticCurrency ? rawKey : getCanonicalCatalogId(resolved!.catalogId);
    if (!isSyntheticCurrency && isAdversaryBlueprintWrapperId(canonicalId)) {
        return null;
    }
    const record = resolved?.record;
    const rawPath = record ? record.path : rawKey;
    const displayName = record
        ? getDossierDisplayName(record.displayName, record.path, "item")
        : rawKey === "currency:regal-aya"
            ? "Regal Aya"
            : rawKey === "currency:credits"
                ? "Credits"
                : rawKey === "currency:platinum"
                    ? "Platinum"
                    : rawKey === "currency:nightwave-cred"
                        ? "Nightwave Cred"
                        : rawKey.replace(/^currency:/, "");

    const cache = getResourceCrossRefCache();
    const craftingGraph = getCraftingGraphCache();
    const goalState = getActiveGoalDemandState(userState, vaultTrader, preferences);

    const buildLinkedTarget = (targetId: CatalogId): DossierLinkedCatalogTarget | null => {
        if (!isEligibleCraftingCatalogId(targetId)) return null;
        const targetRec = FULL_CATALOG.recordsById[targetId];
        if (!targetRec) return null;
        const canonTarget = getCanonicalCatalogId(targetId);
        return {
            catalogId: targetId,
            ref: getSearchDetailRefForCatalogId(targetId),
            name: getDossierDisplayName(targetRec.displayName, targetRec.path),
            owned: getOwnedCountForCatalogId(targetId, userState?.inventory) > 0,
            mastered: isCatalogItemMastered(targetId, userState),
            inActiveGoal: goalState.directGoalIds.has(canonTarget) || goalState.neededItemIds.has(canonTarget),
        };
    };

    let blueprintLink: BlueprintProductLink | null = null;
    if (!isSyntheticCurrency) {
        const bpOutputs = craftingGraph.outputsByBlueprintId.get(canonicalId) ?? [];
        if (bpOutputs.length > 0) {
            const targets = bpOutputs
                .map(buildLinkedTarget)
                .filter((t): t is DossierLinkedCatalogTarget => t !== null)
                .sort((a, b) => a.name.localeCompare(b.name));
            if (targets.length > 0) {
                blueprintLink = { role: "blueprint", targets };
            }
        } else {
            const outputBps = craftingGraph.blueprintsByOutputId.get(canonicalId) ?? [];
            if (outputBps.length > 0) {
                const targets = outputBps
                    .map(buildLinkedTarget)
                    .filter((t): t is DossierLinkedCatalogTarget => t !== null)
                    .sort((a, b) => a.name.localeCompare(b.name));
                if (targets.length > 0) {
                    blueprintLink = { role: "crafted_product", targets };
                }
            }
        }
    }

    const usedInEntries: UsedInSinkEntry[] = [];
    if (!isSyntheticCurrency) {
        const rawUses = craftingGraph.usesByInputId.get(canonicalId) ?? [];
        const usesPerOutput = new Map<CatalogId, number>();
        for (const use of rawUses) {
            usesPerOutput.set(use.outputCatalogId, (usesPerOutput.get(use.outputCatalogId) ?? 0) + 1);
        }

        for (const use of rawUses) {
            const outId = use.outputCatalogId;
            const outRec = FULL_CATALOG.recordsById[outId];
            if (!outRec) continue;
            const ownedOutput = getOwnedCountForCatalogId(outId, userState?.inventory) > 0;
            const masteredOutput = isCatalogItemMastered(outId, userState);
            const inActiveGoal =
                goalState.directGoalIds.has(outId) || goalState.neededItemIds.has(outId);
            const hasMulti = (usesPerOutput.get(outId) ?? 0) > 1;
            const idSuffix =
                use.outputQuantity > 1 || hasMulti
                    ? `:x${use.outputQuantity}:${use.recipeId}`
                    : "";

            usedInEntries.push({
                id: `${use.sinkKind}:${outId}${idSuffix}`,
                sinkKind: use.sinkKind,
                targetCatalogId: outId,
                ref: getSearchDetailRefForCatalogId(outId),
                name: getDossierDisplayName(outRec.displayName, outRec.path),
                category: formatPrimaryItemCategory(outRec),
                countNeeded: use.count,
                outputQuantity: use.outputQuantity,
                ...(use.recipeLabel ? { recipeLabel: use.recipeLabel } : {}),
                ownedOutput,
                masteredOutput,
                inActiveGoal,
            });
        }
    }

    usedInEntries.sort(
        (a, b) =>
            a.name.localeCompare(b.name) ||
            a.outputQuantity - b.outputQuantity ||
            a.id.localeCompare(b.id),
    );

    let remainingSyndicateSacrificeNeed = 0;
    for (const sac of CROSSREF_INDEX.syndicateSacrificesByItemPath[rawPath] ?? []) {
        const completed = hasSyndicateReachedRank(sac.syndicate, sac.rank, userState);
        if (sac.rank >= 0 && !completed) {
            remainingSyndicateSacrificeNeed += sac.count;
        }
        usedInEntries.push({
            id: `syndicate_sacrifice:${sac.syndicate}:${sac.rank}`,
            sinkKind: "syndicate_sacrifice",
            targetCatalogId: null,
            ref: null,
            name: `${sac.syndicate} — Rank ${sac.rank} (${sac.rankTitle})`,
            category: "Syndicate Sacrifice",
            countNeeded: sac.count,
            outputQuantity: 1,
            ownedOutput: completed,
            masteredOutput: false,
            inActiveGoal: false,
            syndicate: sac.syndicate,
            rank: sac.rank,
            rankTitle: sac.rankTitle,
            credits: sac.credits,
        });
    }

    const helminthSnack = CROSSREF_INDEX.helminthSnacksByPath[rawPath];
    if (helminthSnack) {
        usedInEntries.push({
            id: `helminth:${rawPath}`,
            sinkKind: "helminth",
            targetCatalogId: null,
            ref: null,
            name: `Helminth — ${helminthSnack.secretion} (+${Math.round(helminthSnack.gain * 100)}%)`,
            category: "Helminth Secretion",
            countNeeded: helminthSnack.count,
            outputQuantity: 1,
            ownedOutput: false,
            masteredOutput: false,
            inActiveGoal: false,
            secretion: helminthSnack.secretion,
            gain: helminthSnack.gain,
        });
    }

    const inventory = userState?.inventory;
    const ownedOnHand = canonicalId === "currency:credits" ? inventory?.credits ?? null
        : canonicalId === "currency:platinum" ? inventory?.platinum ?? null
        : isSyntheticCurrency ? null
        : getRecordedOwnedStock(canonicalId, inventory);

    const neededForActiveGoals = goalState.demandByItemId.get(canonicalId) ?? 0;
    const neededForAllRemaining = isSyntheticCurrency
        ? 0
        : (getRemainingDirectIngredientDemandMap(userState).get(canonicalId) ?? 0) +
          remainingSyndicateSacrificeNeed;

    const demandRollup: ResourceDemandRollup = {
        ownedOnHand,
        inventoryRecorded: ownedOnHand !== null,
        neededForActiveGoals,
        neededForAllRemaining,
        surplusOrDeficitGoals: ownedOnHand !== null ? ownedOnHand - neededForActiveGoals : null,
        surplusOrDeficitAll: ownedOnHand !== null ? ownedOnHand - neededForAllRemaining : null,
    };

    // Vendor Spend Offerings ("Spend / Exchange For")
    const lookupKeys = new Set<string>([
        canonicalId,
        `name:${normalizeCurrencyLookupKey(displayName)}`,
        ...(cache.currencyAliasesByCatalogId.get(canonicalId) ?? []),
    ]);

    const seenTemplates = new Set<StaticVendorSpendTemplate>();
    const vendorSpendOfferings: VendorSpendOffering[] = [];
    for (const key of lookupKeys) {
        for (const tpl of cache.vendorSpendByCurrencyKey.get(key) ?? []) {
            if (seenTemplates.has(tpl)) continue;
            seenTemplates.add(tpl);
            const owned = tpl.catalogId
                ? getOwnedCountForCatalogId(tpl.catalogId, userState?.inventory) > 0
                : false;
            const mastered = tpl.catalogId ? isCatalogItemMastered(tpl.catalogId, userState) : false;
            const inActiveGoal = Boolean(
                tpl.catalogId &&
                    (goalState.directGoalIds.has(tpl.catalogId) || goalState.neededItemIds.has(tpl.catalogId)),
            );
            const needed = inActiveGoal || (!tpl.repeatable && Boolean(tpl.catalogId) && !owned && !mastered);

            vendorSpendOfferings.push({
                offeringName: tpl.offeringName,
                catalogId: tpl.catalogId,
                ref: tpl.catalogId ? getSearchDetailRefForCatalogId(tpl.catalogId) : null,
                vendorId: tpl.vendorId,
                vendorName: tpl.vendorName,
                syndicateId: tpl.syndicateId,
                rankRequired: tpl.rankRequired,
                priceAmount: tpl.priceAmount,
                currencyLabel: tpl.currencyLabel,
                additionalCosts: tpl.additionalCosts,
                quantityGranted: tpl.quantityGranted ?? 1,
                repeatable: tpl.repeatable,
                owned,
                mastered,
                needed,
                inActiveGoal,
            });
        }
    }

    return {
        catalogId: canonicalId,
        name: displayName,
        blueprintLink,
        usedInEntries,
        demandRollup,
        vendorSpendOfferings,
    };
}

// ---------------------------------------------------------------------------
// 3. Warframes Dossier Data
// ---------------------------------------------------------------------------

export interface WarframeExaltedWeaponLink {
    catalogId: CatalogId;
    ref: SearchDetailRef | null;
    name: string;
    weaponCategory: string | null;
    buildPlannerUrl: string | null;
}

export interface WarframeAugmentModLink {
    catalogId: CatalogId;
    ref: SearchDetailRef | null;
    name: string;
    polarity: string;
    rarity: string;
    fusionLimit: number;
    maxStatsSummary: string;
    isPvp: boolean;
    owned: boolean;
    highestOwnedRank: number | null;
}

export interface WarframeCosmeticLink {
    catalogId: CatalogId;
    ref: SearchDetailRef | null;
    name: string;
    kind: "helmet" | "skin";
    owned: boolean;
}

export interface WarframeVariantSibling extends DossierVariantSibling {
    owned: boolean;
    mastered: boolean;
}

export interface WarframeProtectionSummary {
    safeToSellKeys: SafeToSellProtectionKey[];
    protections: Array<{ key: SafeToSellProtectionKey; label: string; description: string }>;
    canSubsumeToHelminth: boolean;
    helminthWarning: string | null;
}

export interface WarframeDossierData {
    catalogId: CatalogId;
    name: string;
    exaltedWeapons: WarframeExaltedWeaponLink[];
    signatureWeapons: DossierLinkedCatalogTarget[];
    subsumedAbility: {
        name: string;
        description?: string;
        isBaseSubsumable: boolean;
        alternateAbilities?: SubsumedAbility[];
    } | null;
    augmentMods: WarframeAugmentModLink[];
    helmetsAndSkins: WarframeCosmeticLink[];
    variantSiblings: WarframeVariantSibling[];
    protection: WarframeProtectionSummary;
}

interface WeaponLookupCache {
    byUniqueName: Map<string, WeaponEntry>;
    bySourceUniqueName: Map<string, WeaponEntry>;
    masteryReqByPath: Map<string, number>;
    incarnonAdapterByFamilyLower: Map<string, CatalogId>;
    defaultPlayableWeaponByModPath: Map<string, WeaponEntry | null>;
    defaultPlayableWeaponByArcanePath: Map<string, WeaponEntry | null>;
    inheritedChildrenByParentPath: Map<string, string[]>;
}

let _weaponCache: WeaponLookupCache | null = null;

function getWeaponLookupCache(): WeaponLookupCache {
    if (_weaponCache) return _weaponCache;

    const byUniqueName = new Map<string, WeaponEntry>();
    const bySourceUniqueName = new Map<string, WeaponEntry>();
    for (const w of getWeaponCatalog()) {
        if (!byUniqueName.has(w.uniqueName)) byUniqueName.set(w.uniqueName, w);
        if (w.sourceUniqueName && !bySourceUniqueName.has(w.sourceUniqueName)) {
            bySourceUniqueName.set(w.sourceUniqueName, w);
        }
    }

    const masteryReqByPath = new Map<string, number>();
    for (const raw of WEAPONS_LEAN_RAW as Array<{ uniqueName?: string; masteryReq?: number }>) {
        if (raw.uniqueName && typeof raw.masteryReq === "number" && Number.isFinite(raw.masteryReq)) {
            masteryReqByPath.set(raw.uniqueName, Math.max(0, Math.floor(raw.masteryReq)));
        }
    }

    const incarnonAdapterByFamilyLower = new Map<string, CatalogId>();
    for (const rec of Object.values(FULL_CATALOG.recordsById) as CatalogRecordBase[]) {
        if (rec.source !== "items" || !rec.isDisplayable || rec.displayAliasOf) continue;
        const match = rec.displayName.match(/^(.+?)\s+Incarnon\s+Genesis$/i);
        if (match) {
            incarnonAdapterByFamilyLower.set(match[1]!.trim().toLowerCase(), rec.id);
        }
    }

    const inheritedChildrenByParentPath = new Map<string, string[]>();
    for (const [childPath, parentPath] of Object.entries(PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH)) {
        const list = inheritedChildrenByParentPath.get(parentPath) ?? [];
        list.push(childPath);
        inheritedChildrenByParentPath.set(parentPath, list);
    }

    _weaponCache = {
        byUniqueName,
        bySourceUniqueName,
        masteryReqByPath,
        incarnonAdapterByFamilyLower,
        defaultPlayableWeaponByModPath: new Map(),
        defaultPlayableWeaponByArcanePath: new Map(),
        inheritedChildrenByParentPath,
    };
    return _weaponCache;
}

function getOwnedModRankStatus(
    modPath: string,
    fusionLimit: number,
    userState?: DossierUserState | null,
): { owned: boolean; ownedCount: number; highestOwnedRank: number | null } {
    const modCatalogId = `mods:${modPath}` as CatalogId;
    const ownedCount = getOwnedCountForCatalogId(modCatalogId, userState?.inventory);
    const snapshot = getModRankInventorySnapshot(
        modPath,
        ownedCount,
        fusionLimit,
        userState?.inventory?.modRanks?.[modPath],
        userState?.inventory?.modRankCounts,
        userState?.inventory?.modUnknownRankCounts,
    );
    return {
        owned: snapshot.totalCount > 0,
        ownedCount: snapshot.totalCount,
        highestOwnedRank: snapshot.highestOwnedRank,
    };
}

export function getWarframeDossierData(
    catalogId: CatalogId | string,
    userState?: DossierUserState | null,
): WarframeDossierData | null {
    const resolved = resolveRecordAndKind(catalogId, "item");
    if (!resolved) return null;
    const { catalogId: canonicalItemCatalogId, record } = resolved;

    const wfLinks = CROSSREF_INDEX.warframeLinksByPath[record.path];
    if (!record.categories.includes("Warframes") && !wfLinks) return null;

    const weaponCache = getWeaponLookupCache();
    const modIndex = getModLookupIndex();
    const goalState = getActiveGoalDemandState(userState);

    const exaltedPaths = new Set<string>([
        ...(wfLinks?.exaltedWeaponPaths ?? []),
        ...(weaponCache.inheritedChildrenByParentPath.get(record.path) ?? []).filter(
            (childPath) =>
                weaponCache.byUniqueName.has(childPath) ||
                Boolean(FULL_CATALOG.recordsById[`items:${childPath}` as CatalogId]?.categories.includes("weapon")),
        ),
    ]);

    const exaltedWeapons: WarframeExaltedWeaponLink[] = [];
    for (const exPath of [...exaltedPaths].sort()) {
        if (getNonPlayableRecordInfo(exPath)) continue;
        const exId = `items:${exPath}` as CatalogId;
        const exRec = FULL_CATALOG.recordsById[exId];
        const wep = weaponCache.byUniqueName.get(exPath) ?? weaponCache.bySourceUniqueName.get(exPath);
        if (!exRec && !wep) continue;
        const name = exRec ? exRec.displayName : wep!.name;
        const buildPlannerUrl = wep
            ? encodeBuildPlannerUrlSync({
                v: 1,
                w: wep.uniqueName,
                a: 0,
                c: true,
                e: false,
                ms: [],
            })
            : null;
        exaltedWeapons.push({
            catalogId: exId,
            ref: exRec ? getSearchDetailRefForCatalogId(exId) : null,
            name,
            weaponCategory: wep?.category ?? null,
            buildPlannerUrl,
        });
    }

    const signatureWeapons: DossierLinkedCatalogTarget[] = [];
    for (const sigPath of wfLinks?.signatureWeaponPaths ?? []) {
        if (getNonPlayableRecordInfo(sigPath)) continue;
        const sigId = `items:${sigPath}` as CatalogId;
        const sigRec = FULL_CATALOG.recordsById[sigId];
        if (!sigRec || !sigRec.isDisplayable) continue;
        const canonSig = getCanonicalCatalogId(sigId);
        signatureWeapons.push({
            catalogId: sigId,
            ref: getSearchDetailRefForCatalogId(sigId),
            name: getDossierDisplayName(sigRec.displayName, sigRec.path),
            owned: getOwnedCountForCatalogId(sigId, userState?.inventory) > 0,
            mastered: isCatalogItemMastered(sigId, userState),
            inActiveGoal: goalState.directGoalIds.has(canonSig) || goalState.neededItemIds.has(canonSig),
        });
    }
    signatureWeapons.sort((a, b) => a.name.localeCompare(b.name));

    const isPrimeOrUmbra = /\s+(?:Prime|Umbra)$/i.test(record.displayName);
    const subsumedAbility = wfLinks?.subsumedAbility
        ? {
            name: wfLinks.subsumedAbility.name,
            description: wfLinks.subsumedAbility.description,
            isBaseSubsumable: !isPrimeOrUmbra,
            ...(wfLinks.alternateSubsumedAbilities?.length
                ? { alternateAbilities: wfLinks.alternateSubsumedAbilities }
                : {}),
        }
        : null;

    const exactNameLower = record.displayName.trim().toLowerCase();
    const baseNameLower = stripVariantAffixes(record.displayName);
    const augMap = new Map<string, RawWfcdModRecord>();
    for (const key of new Set([baseNameLower, exactNameLower])) {
        for (const mod of modIndex.augmentsByCompatLower.get(key) ?? []) {
            if (mod.uniqueName) augMap.set(mod.uniqueName, mod);
        }
    }

    const augmentMods: WarframeAugmentModLink[] = [];
    for (const [modPath, mod] of augMap.entries()) {
        const modCatalogId = `mods:${modPath}` as CatalogId;
        if (!FULL_CATALOG.recordsById[modCatalogId]) continue;
        const fl = Math.max(0, Math.floor(mod.fusionLimit ?? 3));
        const maxStats = mod.levelStats?.[fl]?.stats ?? mod.levelStats?.[mod.levelStats.length - 1]?.stats ?? [];
        const rankState = getOwnedModRankStatus(modPath, fl, userState);
        augmentMods.push({
            catalogId: modCatalogId,
            ref: getSearchDetailRefForCatalogId(modCatalogId),
            name: getDossierDisplayName(mod.name ?? modPath, modPath, "mod"),
            polarity: mod.polarity ?? "",
            rarity: mod.rarity ?? "Rare",
            fusionLimit: fl,
            maxStatsSummary: maxStats.join(" ").replace(/<[^>]+>/g, "").trim(),
            isPvp: /PvP/i.test(modPath),
            owned: rankState.owned,
            highestOwnedRank: rankState.highestOwnedRank,
        });
    }
    augmentMods.sort((a, b) => Number(a.isPvp) - Number(b.isPvp) || a.name.localeCompare(b.name));

    const helmetsAndSkins: WarframeCosmeticLink[] = [];
    for (const skinPath of wfLinks?.helmetAndSkinPaths ?? []) {
        if (getNonPlayableRecordInfo(skinPath)) continue;
        const skinId = `items:${skinPath}` as CatalogId;
        const skinRec = FULL_CATALOG.recordsById[skinId];
        if (!skinRec || !skinRec.isDisplayable) continue;
        helmetsAndSkins.push({
            catalogId: skinId,
            ref: getSearchDetailRefForCatalogId(skinId),
            name: skinRec.displayName,
            kind: /\bhelmet$/i.test(skinRec.displayName) ? "helmet" : "skin",
            owned: getOwnedCountForCatalogId(skinId, userState?.inventory) > 0,
        });
    }
    helmetsAndSkins.sort((a, b) => a.name.localeCompare(b.name));

    const variantSiblings: WarframeVariantSibling[] = findVariantSiblings(canonicalItemCatalogId, "item", userState).map(
        (sib) => ({
            ...sib,
            owned: getOwnedCountForCatalogId(sib.catalogId, userState?.inventory) > 0,
            mastered: isCatalogItemMastered(sib.catalogId, userState),
        }),
    );

    const safeToSellKeys = getFastSafeToSellProtectionKeys(canonicalItemCatalogId);
    const canSubsumeToHelminth = !isPrimeOrUmbra && Boolean(subsumedAbility);
    const protection: WarframeProtectionSummary = {
        safeToSellKeys,
        protections: safeToSellKeys.map((key) => ({
            key,
            label: SAFE_TO_SELL_PROTECTION_META[key].label,
            description: SAFE_TO_SELL_PROTECTION_META[key].description,
        })),
        canSubsumeToHelminth,
        helminthWarning: canSubsumeToHelminth
            ? `Standard ${record.displayName} can be subsumed to Helminth to unlock ${subsumedAbility!.name}.`
            : null,
    };

    return {
        catalogId: canonicalItemCatalogId,
        name: getDossierDisplayName(record.displayName, record.path, "item"),
        exaltedWeapons,
        signatureWeapons,
        subsumedAbility,
        augmentMods,
        helmetsAndSkins,
        variantSiblings,
        protection,
    };
}

// ---------------------------------------------------------------------------
// 4. Weapons Dossier Data
// ---------------------------------------------------------------------------

export interface WeaponVariantSiblingSummary extends DossierVariantSibling {
    owned: boolean;
    mastered: boolean;
    masteryReq: number | null;
    critChance: number | null;
    critMultiplier: number | null;
    statusChance: number | null;
    fireRateOrAttackSpeed: number | null;
    isMelee: boolean;
    totalDamage: number | null;
}

export interface WeaponIncarnonSummary {
    kind: "genesis" | "native";
    familyName: string;
    wikiUrl: string;
    incarnonAmmoCapacity?: number;
    adapterCatalogId: CatalogId | null;
    adapterRef: SearchDetailRef | null;
    adapterName: string | null;
    adapterOwned: boolean;
    tiers: IncarnonTierEntry[];
}

export interface WeaponExclusiveModLink {
    catalogId: CatalogId;
    ref: SearchDetailRef | null;
    name: string;
    compatName: string;
    polarity: string;
    rarity: string;
    fusionLimit: number;
    statsLabel: string;
    owned: boolean;
    highestOwnedRank: number | null;
}

export interface WeaponMeleeStanceSummary {
    catalogId: CatalogId | null;
    ref: SearchDetailRef | null;
    name: string;
    polarity: string;
    isBuiltIn: boolean;
    owned: boolean;
    wikiCombo: WikiMeleeStanceCombo | null;
    wikiSourceUrl: string;
}

export interface WeaponIngredientConsumerLink extends DossierLinkedCatalogTarget {
    count: number;
    minCount: number;
    maxCount: number;
}

export interface WeaponDossierData {
    catalogId: CatalogId;
    name: string;
    weapon: WeaponEntry | null;
    variantSiblings: WeaponVariantSiblingSummary[];
    incarnon: WeaponIncarnonSummary | null;
    exclusiveMods: WeaponExclusiveModLink[];
    meleeStances: WeaponMeleeStanceSummary[];
    rivenDisposition: {
        eligible: boolean;
        statMultiplier: number;
        label: string;
        legacyOmegaAttenuation: number | null;
    };
    safeToSell: {
        protectionKeys: SafeToSellProtectionKey[];
        protections: Array<{ key: SafeToSellProtectionKey; label: string; description: string }>;
        usedAsCraftingIngredientIn: WeaponIngredientConsumerLink[];
    };
    buildPlannerPayload: SharedBuildPayloadV1 | null;
    buildPlannerUrl: string | null;
    getCompressedBuildPlannerUrl: (() => Promise<string>) | null;
}

const GENERIC_WEAPON_MOD_COMPATS: Readonly<Record<string, true>> = {
    primary: true,
    rifle: true,
    "assault rifle": true,
    sniper: true,
    shotgun: true,
    bow: true,
    secondary: true,
    pistol: true,
    thrown: true,
    melee: true,
    "arch-gun": true,
    archgun: true,
    "arch-melee": true,
    archmelee: true,
    sentinel: true,
    companion: true,
    claws: true,
    "kavat claws": true,
    "kubrow claws": true,
    "helminth claws": true,
    any: true,
    warframe: true,
    aura: true,
    swords: true,
    nikana: true,
    polearms: true,
    staves: true,
    "heavy blade": true,
    hammers: true,
    "dual swords": true,
    daggers: true,
    "dual daggers": true,
    fists: true,
    sparring: true,
    glaives: true,
    whips: true,
    machetes: true,
    scythes: true,
    tonfas: true,
    "blade and whip": true,
    gunblade: true,
    nunchaku: true,
    rapiers: true,
    "sword and shield": true,
    "two-handed nikana": true,
    warfans: true,
    "assault saw": true,
    "heavy scythe": true,
};

const GENERIC_ITEM_COMPATIBILITY_PATHS: Readonly<Record<string, true>> = {
    "/Lotus/Weapons/Tenno/LotusLongGun": true,
    "/Lotus/Weapons/Tenno/Rifle/LotusRifle": true,
    "/Lotus/Weapons/Tenno/Shotgun/LotusShotgun": true,
    "/Lotus/Weapons/Tenno/Pistol/LotusPistol": true,
    "/Lotus/Weapons/Tenno/Bows/LotusBow": true,
    "/Lotus/Weapons/Tenno/Rifle/LotusSniperRifle": true,
    "/Lotus/Types/Game/LotusMeleeWeapon": true,
    "/Lotus/Weapons/Tenno/Melee/PlayerMeleeWeapon": true,
    "/Lotus/Types/Sentinels/SentinelWeapons/SentinelWeapon": true,
    "/Lotus/Types/Friendly/Pets/BeastPetMeleeWeaponBase": true,
    "/Lotus/Types/Friendly/Pets/CatbrowPetMeleeWeapon": true,
    "/Lotus/Types/Friendly/Pets/KubrowPetMeleeWeapon": true,
    "/Lotus/Weapons/Tenno/Archwing/Primary/ArchGun": true,
    "/Lotus/Weapons/Tenno/Archwing/Melee/ArchMelee": true,
    "/Lotus/Types/Game/LotusPistol": true,
    "/Lotus/Types/Game/LotusLongGun": true,
};

function isWeaponExclusiveMod(mod: ModEntry): boolean {
    if (mod.isStance || mod.isAura) return false;
    const rawCompatLower = mod.rawCompatName.trim().toLowerCase();
    if (mod.compatBucket === "Augment" && rawCompatLower && !GENERIC_WEAPON_MOD_COMPATS[rawCompatLower]) {
        return true;
    }
    if (mod.itemCompatibilityPath && !GENERIC_ITEM_COMPATIBILITY_PATHS[mod.itemCompatibilityPath]) {
        return true;
    }
    return false;
}

export function getWeaponDossierData(
    catalogId: CatalogId | string,
    userState?: DossierUserState | null,
): WeaponDossierData | null {
    const resolved = resolveRecordAndKind(catalogId, "item");
    if (!resolved) return null;
    const { catalogId: canonicalItemCatalogId, record } = resolved;

    const weaponCache = getWeaponLookupCache();
    const weapon =
        weaponCache.byUniqueName.get(record.path) ??
        weaponCache.bySourceUniqueName.get(record.path) ??
        null;

    const isWeaponRec =
        Boolean(weapon) ||
        record.categories.some((cat) =>
            /^(?:Primary|Secondary|Melee|Arch-Gun|Arch-Melee|weapon)$/i.test(cat),
        );
    if (!isWeaponRec) return null;

    const nonPlayable = Boolean(getNonPlayableRecordInfo(record.path));
    const goalState = getActiveGoalDemandState(userState);

    const variantSiblings: WeaponVariantSiblingSummary[] = findVariantSiblings(
        canonicalItemCatalogId,
        "item",
        userState,
    ).map((sib) => {
        const sibPath = stripCatalogPrefix(sib.catalogId);
        const sibWep =
            weaponCache.byUniqueName.get(sibPath) ??
            weaponCache.bySourceUniqueName.get(sibPath) ??
            null;
        const isMelee = sibWep ? sibWep.category === "Melee" || sibWep.category === "Arch-Melee" : false;
        return {
            ...sib,
            owned: getOwnedCountForCatalogId(sib.catalogId, userState?.inventory) > 0,
            mastered: isCatalogItemMastered(sib.catalogId, userState),
            masteryReq: weaponCache.masteryReqByPath.get(sibPath) ?? null,
            critChance: sibWep ? sibWep.critChance : null,
            critMultiplier: sibWep ? sibWep.critMultiplier : null,
            statusChance: sibWep ? sibWep.statusChance : null,
            fireRateOrAttackSpeed: sibWep ? sibWep.fireRate : null,
            isMelee,
            totalDamage: sibWep ? sibWep.damage.total : null,
        };
    });

    const incRecord = getIncarnonRecordForWeapon(weapon ?? record.displayName);
    let incarnon: WeaponIncarnonSummary | null = null;
    if (incRecord) {
        const adapterId =
            incRecord.kind === "genesis"
                ? (weaponCache.incarnonAdapterByFamilyLower.get(incRecord.familyName.trim().toLowerCase()) ?? null)
                : null;
        const adapterRec = adapterId ? FULL_CATALOG.recordsById[adapterId] : undefined;
        incarnon = {
            kind: incRecord.kind,
            familyName: incRecord.familyName,
            wikiUrl: incRecord.wikiUrl,
            incarnonAmmoCapacity: incRecord.incarnonAmmoCapacity,
            adapterCatalogId: adapterId,
            adapterRef: adapterId ? getSearchDetailRefForCatalogId(adapterId) : null,
            adapterName: adapterRec?.displayName ?? null,
            adapterOwned: adapterId
                ? getOwnedCountForCatalogId(adapterId, userState?.inventory) > 0
                : false,
            tiers: incRecord.tiers,
        };
    }

    const exclusiveMods: WeaponExclusiveModLink[] = [];
    if (weapon && !nonPlayable) {
        for (const mod of getModsForWeapon(weapon)) {
            if (!isWeaponExclusiveMod(mod) || isNonPlayableCatalogRecord(mod.path) || isRecordUnresolvedReleaseHold(mod.path)) continue;
            const modCatalogId = `mods:${mod.path}` as CatalogId;
            if (!FULL_CATALOG.recordsById[modCatalogId]) continue;
            const rankState = getOwnedModRankStatus(mod.path, mod.fusionLimit, userState);
            exclusiveMods.push({
                catalogId: modCatalogId,
                ref: getSearchDetailRefForCatalogId(modCatalogId),
                name: getDossierDisplayName(mod.name, mod.path, "mod"),
                compatName: mod.rawCompatName,
                polarity: mod.polarity,
                rarity: mod.rarity,
                fusionLimit: mod.fusionLimit,
                statsLabel: mod.statsLabel,
                owned: rankState.owned,
                highestOwnedRank: rankState.highestOwnedRank,
            });
        }
        exclusiveMods.sort((a, b) => a.name.localeCompare(b.name));
    }

    const meleeStances: WeaponMeleeStanceSummary[] = [];
    if (weapon && supportsStanceLikeMods(weapon)) {
        for (const stance of getStancesForWeapon(weapon)) {
            if (isNonPlayableCatalogRecord(stance.path) || isRecordUnresolvedReleaseHold(stance.path)) continue;
            const modCatalogId = `mods:${stance.path}` as CatalogId;
            const existsInCatalog = Boolean(FULL_CATALOG.recordsById[modCatalogId]);
            const rankState = existsInCatalog
                ? getOwnedModRankStatus(stance.path, stance.fusionLimit, userState)
                : { owned: Boolean(stance.isBuiltIn), ownedCount: 0, highestOwnedRank: null };
            meleeStances.push({
                catalogId: existsInCatalog ? modCatalogId : null,
                ref: existsInCatalog ? getSearchDetailRefForCatalogId(modCatalogId) : null,
                name: stance.name,
                polarity: stance.polarity,
                isBuiltIn: Boolean(stance.isBuiltIn),
                owned: Boolean(stance.isBuiltIn) || rankState.owned,
                wikiCombo: getWikiMeleeStanceCombo(stance.name),
                wikiSourceUrl: WIKI_MELEE_STANCE_SOURCE_URL,
            });
        }
    }

    const rivenEligible = Boolean(
        weapon &&
            !nonPlayable &&
            !weapon.isExalted &&
            weapon.category !== "Arch-Melee" &&
            !record.path.includes("/BeastWeapons/") &&
            Number.isFinite(weapon.disposition) &&
            weapon.disposition > 0,
    );

    const protectionKeys = getFastSafeToSellProtectionKeys(canonicalItemCatalogId);
    const ingredientUses = getFastWeaponIngredientIndex().get(canonicalItemCatalogId) ?? [];
    const usedAsCraftingIngredientIn: WeaponIngredientConsumerLink[] = [];
    for (const use of ingredientUses) {
        const outId = use.outputCatalogId as CatalogId;
        if (isAdversaryBlueprintWrapperId(outId) || !evaluateCatalogRecordEligibility(outId).isPlayable) continue;
        const outRec = FULL_CATALOG.recordsById[outId];
        if (!outRec) continue;
        const canonOut = getCanonicalCatalogId(outId);
        usedAsCraftingIngredientIn.push({
            catalogId: outId,
            ref: getSearchDetailRefForCatalogId(outId),
            name: use.outputName,
            count: use.count,
            minCount: use.minCount,
            maxCount: use.maxCount,
            owned: getOwnedCountForCatalogId(outId, userState?.inventory) > 0,
            mastered: isCatalogItemMastered(outId, userState),
            inActiveGoal: goalState.directGoalIds.has(canonOut) || goalState.neededItemIds.has(canonOut),
        });
    }

    const buildPlannerPayload: SharedBuildPayloadV1 | null =
        weapon && !nonPlayable
            ? {
                v: 1,
                w: weapon.uniqueName,
                a: 0,
                c: true,
                e: false,
                ms: [],
            }
            : null;

    return {
        catalogId: canonicalItemCatalogId,
        name: getDossierDisplayName(record.displayName, record.path, "item"),
        weapon,
        variantSiblings,
        incarnon,
        exclusiveMods,
        meleeStances,
        rivenDisposition: {
            eligible: rivenEligible,
            statMultiplier: CURRENT_RIVEN_STAT_MULTIPLIER,
            label: `${CURRENT_RIVEN_STAT_MULTIPLIER.toFixed(2)}× shared factor (Hotfix 44.1.3)`,
            legacyOmegaAttenuation: weapon && Number.isFinite(weapon.disposition) ? weapon.disposition : null,
        },
        safeToSell: {
            protectionKeys,
            protections: protectionKeys.map((key) => ({
                key,
                label: SAFE_TO_SELL_PROTECTION_META[key].label,
                description: SAFE_TO_SELL_PROTECTION_META[key].description,
            })),
            usedAsCraftingIngredientIn,
        },
        buildPlannerPayload,
        buildPlannerUrl: buildPlannerPayload ? encodeBuildPlannerUrlSync(buildPlannerPayload) : null,
        getCompressedBuildPlannerUrl: buildPlannerPayload
            ? () => encodeCompressedBuildPlannerUrl(buildPlannerPayload)
            : null,
    };
}

// ---------------------------------------------------------------------------
// 5. Mods Dossier Data
// ---------------------------------------------------------------------------

export interface ModSetSiblingLink {
    catalogId: CatalogId;
    ref: SearchDetailRef | null;
    name: string;
    compatName: string;
    polarity: string;
    rarity: string;
    isCurrent: boolean;
    owned: boolean;
    highestOwnedRank: number | null;
}

export interface ModSetDossierSummary {
    setBonusPath: string;
    setName: string;
    bonusStatsByPieceCount: string[];
    siblingMods: ModSetSiblingLink[];
}

export interface ModDossierData {
    catalogId: CatalogId;
    path: string;
    displayName: string;
    isNonPlayable: boolean;
    modSet: ModSetDossierSummary | null;
    compatibility: {
        compatLabel: string;
        modType: string;
        isAugment: boolean;
        isAura: boolean;
        isExilus: boolean;
        isStance: boolean;
        triggerRestriction?: string;
        exclusiveTargets: DossierLinkedCatalogTarget[];
    };
    upgradeCost: {
        rarity: string;
        fusionLimit: number;
        ownedCount: number;
        highestOwnedRank: number | null;
        fromCurrentToMax: ModFusionCost | null;
        fromZeroToMax: ModFusionCost | null;
    };
    variantSiblings: DossierVariantSibling[];
    buildPlannerPayload: SharedBuildPayloadV1 | null;
    buildPlannerUrl: string | null;
    getCompressedBuildPlannerUrl: (() => Promise<string>) | null;
}

function formatModSetName(setBonusPath: string, members: RawWfcdModRecord[]): string {
    const firstWord = members[0]?.name?.split(/\s+/)[0]?.replace(/'s$/i, "");
    if (firstWord && members.length >= 2 && members.every((m) => (m.name ?? "").startsWith(firstWord))) {
        return `${firstWord} Set`;
    }
    const folder = setBonusPath.split("/").slice(-2, -1)[0] ?? setBonusPath.split("/").pop() ?? "Mod";
    const mappedFolder: Record<string, string> = {
        Sacrifice: "Sacrificial",
        Spider: "Proton",
        Hawk: "Aero",
        Raptor: "Motus",
        Ashen: "Amar",
        Azure: "Boreal",
        Crimson: "Nira",
        Boneblade: "Carnis",
        Femur: "Jugulus",
        Carapace: "Saxum",
        Kubrow: "Mecha",
        Kavat: "Tek",
        Sentinel: "Synth",
    };
    return `${mappedFolder[folder] ?? folder} Set`;
}

let _builderFilteredModsByWeapon: Map<string, { mods: ModEntry[]; stances: ModEntry[] }> | null = null;

function getBuilderModPoolForWeapon(weapon: WeaponEntry): { mods: ModEntry[]; stances: ModEntry[] } {
    if (!_builderFilteredModsByWeapon) _builderFilteredModsByWeapon = new Map();
    const cached = _builderFilteredModsByWeapon.get(weapon.uniqueName);
    if (cached) return cached;
    const entry = {
        mods: filterBuilderExpertVariants(getModsForWeapon(weapon)),
        stances: supportsStanceLikeMods(weapon)
            ? filterBuilderExpertVariants(getStancesForWeapon(weapon))
            : [],
    };
    _builderFilteredModsByWeapon.set(weapon.uniqueName, entry);
    return entry;
}

function findDefaultPlayableWeaponForMod(modPath: string): { weapon: WeaponEntry; mod: ModEntry } | null {
    if (getNonPlayableRecordInfo(modPath) || isHiddenModPath(modPath)) return null;
    if (/^\/Lotus\/Powersuits\//i.test(modPath)) return null;
    const wfcd = getModLookupIndex().wfcdByPath.get(modPath);
    if (
        wfcd?.type &&
        /^(?:Warframe|Aura|Companion|Archwing|K-Drive|Parazon|Necramech|Plexus|Railjack|Tektolyst)\b/i.test(wfcd.type)
    ) {
        return null;
    }

    for (const weapon of getWeaponCatalog()) {
        if (getNonPlayableRecordInfo(weapon.uniqueName) || (weapon.sourceUniqueName && getNonPlayableRecordInfo(weapon.sourceUniqueName))) {
            continue;
        }
        const pool = getBuilderModPoolForWeapon(weapon);
        const matched = pool.mods.find((m) => m.path === modPath || m.uniqueName === modPath);
        if (matched) return { weapon, mod: matched };
        const stance = pool.stances.find((s) => s.path === modPath || s.uniqueName === modPath);
        if (stance) return { weapon, mod: stance };
    }
    return null;
}

const _modWeaponMatchCache = new Map<string, { weapon: WeaponEntry; mod: ModEntry } | null>();

function getCachedPlayableWeaponForMod(modPath: string): { weapon: WeaponEntry; mod: ModEntry } | null {
    if (_modWeaponMatchCache.has(modPath)) return _modWeaponMatchCache.get(modPath) ?? null;
    const resolved = findDefaultPlayableWeaponForMod(modPath);
    _modWeaponMatchCache.set(modPath, resolved);
    return resolved;
}

function resolveExclusiveEquipmentTargetsForMod(
    modPath: string,
    wfcdMod: RawWfcdModRecord | undefined,
    leanMeta: RawLeanModMeta | undefined,
    userState?: DossierUserState | null,
): DossierLinkedCatalogTarget[] {
    const goalState = getActiveGoalDemandState(userState);
    const weaponCache = getWeaponLookupCache();
    const targetIds = new Set<CatalogId>();

    const itemCompat = leanMeta?.data?.ItemCompatibility;
    if (
        itemCompat &&
        !GENERIC_ITEM_COMPATIBILITY_PATHS[itemCompat] &&
        !/(?:BaseSuit|BasePowerSuit)$/i.test(itemCompat)
    ) {
        const directId = `items:${itemCompat}` as CatalogId;
        const directRec = FULL_CATALOG.recordsById[directId];
        if (directRec && directRec.isDisplayable && !directRec.displayAliasOf && !getNonPlayableRecordInfo(itemCompat)) {
            targetIds.add(directId);
            // Expand variant siblings ONLY when ItemCompatibility points to a base-name variant
            // (never when ItemCompatibility is already variant-scoped like Excalibur Umbra or Soma Prime).
            if (stripVariantAffixes(directRec.displayName) === directRec.displayName.trim().toLowerCase()) {
                for (const sib of findVariantSiblings(directId, "item", userState)) {
                    targetIds.add(sib.catalogId);
                }
            }
        }
    }

    const compatName = wfcdMod?.compatName?.trim() ?? "";
    const compatLower = compatName.toLowerCase();
    if (compatName && !GENERIC_WEAPON_MOD_COMPATS[compatLower] && !["beast", "robotic", "predasite", "vulpaphyla", "kavat", "kubrow", "k-drive", "parazon", "necramech", "plexus"].includes(compatLower)) {
        for (const candidateId of FULL_CATALOG.nameIndex[compatLower] ?? []) {
            const rec = FULL_CATALOG.recordsById[candidateId];
            if (!rec || rec.source !== "items" || !rec.isDisplayable || rec.displayAliasOf) continue;
            if (getNonPlayableRecordInfo(rec.path) || isBlueprintDisplayName(rec.displayName)) continue;
            targetIds.add(candidateId);
            if (stripVariantAffixes(compatName) === compatLower) {
                for (const sib of findVariantSiblings(candidateId, "item", userState)) {
                    targetIds.add(sib.catalogId);
                }
            }
        }
    }

    const isStanceMod = wfcdMod?.type === "Stance Mod" || wfcdMod?.type === "Posture Mod";
    const weaponSupportsMod = (weapon: WeaponEntry): boolean => {
        if (isStanceMod) {
            return getStancesForWeapon(weapon).some((s) => s.path === modPath || s.uniqueName === modPath);
        }
        return getModsForWeapon(weapon).some((m) => m.path === modPath || m.uniqueName === modPath);
    };

    const targetsByName = new Map<string, { target: DossierLinkedCatalogTarget; isInventory: boolean }>();
    for (const id of targetIds) {
        const rec = FULL_CATALOG.recordsById[id];
        if (!rec || !rec.isDisplayable || rec.displayAliasOf || getNonPlayableRecordInfo(rec.path)) continue;
        if (isAdversaryBlueprintWrapperId(id)) continue;
        if (/(?:BaseSuit|BasePowerSuit|Base)$/i.test(rec.path) && !rec.isInventoryItem) continue;

        const wep = weaponCache.byUniqueName.get(rec.path) ?? weaponCache.bySourceUniqueName.get(rec.path);
        const isWeaponCandidate =
            Boolean(wep) ||
            rec.categories.some((c) => /^(?:Primary|Secondary|Melee|Arch-Gun|Arch-Melee|weapon)$/i.test(c));
        if (isWeaponCandidate) {
            if (!wep || !weaponSupportsMod(wep)) continue;
        }

        const canon = getCanonicalCatalogId(id);
        const name = getDossierDisplayName(rec.displayName, rec.path, "item");
        const nameKey = name.toLowerCase();
        const isInv = Boolean(rec.isInventoryItem);
        const prev = targetsByName.get(nameKey);
        if (prev && (prev.isInventory || !isInv)) continue;
        targetsByName.set(nameKey, {
            isInventory: isInv,
            target: {
                catalogId: id,
                ref: getSearchDetailRefForCatalogId(id),
                name,
                owned: getOwnedCountForCatalogId(id, userState?.inventory) > 0,
                mastered: isCatalogItemMastered(id, userState),
                inActiveGoal: goalState.directGoalIds.has(canon) || goalState.neededItemIds.has(canon),
            },
        });
    }
    return [...targetsByName.values()]
        .map((entry) => entry.target)
        .sort((a, b) => a.name.localeCompare(b.name));
}

export function getModDossierData(
    catalogId: CatalogId | string,
    userState?: DossierUserState | null,
): ModDossierData | null {
    const resolved = resolveRecordAndKind(catalogId, "mod");
    if (!resolved) return null;
    const { catalogId: canonicalModCatalogId, record } = resolved;

    const path = record.path;
    const modIndex = getModLookupIndex();
    const wfcdMod = modIndex.wfcdByPath.get(path);
    const leanMeta = modIndex.leanMetaByPath.get(path);

    const isModRecord =
        Boolean(wfcdMod) ||
        record.source === "mods" ||
        record.source === "rivens" ||
        record.categories.includes("Mods") ||
        record.categories.includes("mod");
    if (!isModRecord) return null;

    const isNonPlayable = Boolean(getNonPlayableRecordInfo(path));
    const displayName = getDossierDisplayName(wfcdMod?.name ?? record.displayName, path, "mod");

    let modSet: ModSetDossierSummary | null = null;
    if (wfcdMod?.modSet) {
        const members = modIndex.membersBySetPath.get(wfcdMod.modSet) ?? [];
        const bonusStats = CROSSREF_INDEX.modSetBonusesByPath?.[wfcdMod.modSet] ?? [];
        const siblingMods: ModSetSiblingLink[] = [];
        for (const member of members) {
            if (!member.uniqueName || getNonPlayableRecordInfo(member.uniqueName)) continue;
            const memberId = `mods:${member.uniqueName}` as CatalogId;
            if (!FULL_CATALOG.recordsById[memberId]) continue;
            const fl = Math.max(0, Math.floor(member.fusionLimit ?? 5));
            const rankState = getOwnedModRankStatus(member.uniqueName, fl, userState);
            siblingMods.push({
                catalogId: memberId,
                ref: getSearchDetailRefForCatalogId(memberId),
                name: getDossierDisplayName(member.name ?? member.uniqueName, member.uniqueName, "mod"),
                compatName: member.compatName ?? "",
                polarity: member.polarity ?? "",
                rarity: member.rarity ?? "Common",
                isCurrent: member.uniqueName === path,
                owned: rankState.owned,
                highestOwnedRank: rankState.highestOwnedRank,
            });
        }
        modSet = {
            setBonusPath: wfcdMod.modSet,
            setName: formatModSetName(wfcdMod.modSet, members),
            bonusStatsByPieceCount: bonusStats,
            siblingMods,
        };
    }

    const modType = wfcdMod?.type ?? "Mod";
    const compatLabel = wfcdMod?.compatName ?? modType.replace(/\s+Mod$/i, "");
    const isStance = modType === "Stance Mod" || modType === "Posture Mod";
    const isAura = compatLabel.toUpperCase() === "AURA" || modType === "Aura Mod";
    const isExilus = Boolean(wfcdMod?.isExilus);
    const isAugment = Boolean(wfcdMod?.isAugment);

    const rarity = wfcdMod?.rarity ?? leanMeta?.data?.Rarity ?? "Common";
    const rawFl = wfcdMod?.fusionLimit ?? Number(leanMeta?.data?.FusionLimit ?? 5);
    const fusionLimit = Number.isFinite(rawFl) ? Math.max(0, Math.floor(rawFl)) : 5;
    const rankState = getOwnedModRankStatus(path, fusionLimit, userState);

    let fromCurrentToMax: ModFusionCost | null = null;
    let fromZeroToMax: ModFusionCost | null = null;
    try {
        fromZeroToMax = calculateModFusionCost({
            rarity,
            fusionLimit,
            fromRank: 0,
            toRank: fusionLimit,
        });
        fromCurrentToMax = calculateModFusionCost({
            rarity,
            fusionLimit,
            fromRank: rankState.highestOwnedRank ?? 0,
            toRank: fusionLimit,
        });
    } catch {
        fromZeroToMax = null;
        fromCurrentToMax = null;
    }

    const weaponMatch = !isNonPlayable ? getCachedPlayableWeaponForMod(path) : null;
    let buildPlannerPayload: SharedBuildPayloadV1 | null = null;
    if (weaponMatch && !isNonPlayable) {
        const slotRank = Math.min(
            weaponMatch.mod.fusionLimit,
            rankState.highestOwnedRank ?? weaponMatch.mod.fusionLimit,
        );
        if (weaponMatch.mod.isStance) {
            buildPlannerPayload = {
                v: 1,
                w: weaponMatch.weapon.uniqueName,
                a: 0,
                c: true,
                e: false,
                ms: [],
                st: [weaponMatch.mod.uniqueName, slotRank],
            };
        } else if (weaponMatch.mod.isExilus) {
            buildPlannerPayload = {
                v: 1,
                w: weaponMatch.weapon.uniqueName,
                a: 0,
                c: true,
                e: true,
                ms: [],
                ex: [weaponMatch.mod.uniqueName, slotRank],
            };
        } else {
            buildPlannerPayload = {
                v: 1,
                w: weaponMatch.weapon.uniqueName,
                a: 0,
                c: true,
                e: false,
                ms: [[weaponMatch.mod.uniqueName, slotRank]],
            };
        }
    }

    return {
        catalogId: canonicalModCatalogId,
        path,
        displayName,
        isNonPlayable,
        modSet,
        compatibility: {
            compatLabel,
            modType,
            isAugment,
            isAura,
            isExilus,
            isStance,
            triggerRestriction: weaponMatch?.mod.triggerRestriction,
            exclusiveTargets: resolveExclusiveEquipmentTargetsForMod(path, wfcdMod, leanMeta, userState),
        },
        upgradeCost: {
            rarity,
            fusionLimit,
            ownedCount: rankState.ownedCount,
            highestOwnedRank: rankState.highestOwnedRank,
            fromCurrentToMax,
            fromZeroToMax,
        },
        variantSiblings: findVariantSiblings(canonicalModCatalogId, "mod", userState),
        buildPlannerPayload,
        buildPlannerUrl: buildPlannerPayload ? encodeBuildPlannerUrlSync(buildPlannerPayload) : null,
        getCompressedBuildPlannerUrl: buildPlannerPayload
            ? () => encodeCompressedBuildPlannerUrl(buildPlannerPayload)
            : null,
    };
}

// ---------------------------------------------------------------------------
// 6. Arcanes Dossier Data
// ---------------------------------------------------------------------------

export interface ArcaneRankProgressionRow {
    rank: number;
    stats: string[];
    cumulativeCopiesRequired: number;
}

export interface ArcaneDossierData {
    catalogId: CatalogId;
    path: string;
    name: string;
    rarity: string;
    maxRank: number;
    rankProgression: ArcaneRankProgressionRow[];
    unrankedCopiesRequiredForMax: number;
    ownedEquivalentUnrankedCopies: number;
    totalOwnedEquivalentUnrankedCopies: number;
    unrankedCopiesRemainingToMax: number;
    highestOwnedRank: number | null;
    hasUnknownRankCopies: boolean;
    unknownRankCopyCount: number;
    equipSlot: {
        category: ArcaneBrowseCategory | null;
        label: string;
        rawType: string;
        weaponType?: ArcaneWeaponType;
        compatibleModCompats?: ModCompatName[];
        requiresKitgun?: boolean;
    };
    vosforValue: number | null;
    vosforAtMaxRank: number | null;
    buildPlannerPayload: SharedBuildPayloadV1 | null;
    buildPlannerUrl: string | null;
    getCompressedBuildPlannerUrl: (() => Promise<string>) | null;
}

interface RawWfcdArcaneRecord extends ArcaneBrowseSource {
    uniqueName?: string;
    name?: string;
    rarity?: string;
    type?: string;
    levelStats?: Array<{ stats?: string[] }>;
}

interface ArcaneLookupCache {
    wfcdByPath: Map<string, RawWfcdArcaneRecord>;
    browseByPath: Map<string, ArcaneBrowseEntry>;
    weaponArcaneByPath: Map<string, ArcaneEntry>;
    defaultWeaponByArcanePath: Map<string, WeaponEntry | null>;
}

let _arcaneCache: ArcaneLookupCache | null = null;

function getArcaneLookupCache(): ArcaneLookupCache {
    if (_arcaneCache) return _arcaneCache;

    const wfcdList = ARCANES_RAW as RawWfcdArcaneRecord[];
    const wfcdByPath = new Map<string, RawWfcdArcaneRecord>();
    for (const entry of wfcdList) {
        if (typeof entry.uniqueName === "string") {
            wfcdByPath.set(entry.uniqueName, entry);
        }
    }

    const browseEntries = buildArcaneBrowseEntries(
        MODS_LEAN_RAW as Record<string, unknown>,
        wfcdList,
    );
    const browseByPath = new Map(browseEntries.map((entry) => [entry.path, entry]));
    const weaponArcaneByPath = new Map(getArcaneCatalog().map((entry) => [entry.uniqueName, entry]));

    _arcaneCache = {
        wfcdByPath,
        browseByPath,
        weaponArcaneByPath,
        defaultWeaponByArcanePath: new Map(),
    };
    return _arcaneCache;
}

const ARCANE_SLOT_LABELS: Record<ArcaneBrowseCategory, string> = {
    warframe: "Warframe Arcane",
    operator: "Operator Arcane",
    amps: "Amp Arcane",
    tektolyst: "Tektolyst Arcane",
    primary: "Primary Weapon Arcane",
    secondary: "Secondary Weapon Arcane",
    melee: "Melee Weapon Arcane",
    kitguns: "Kitgun Arcane",
    zaws: "Zaw Arcane",
};

function findDefaultPlayableWeaponForArcane(arcanePath: string): WeaponEntry | null {
    const cache = getArcaneLookupCache();
    if (cache.defaultWeaponByArcanePath.has(arcanePath)) {
        return cache.defaultWeaponByArcanePath.get(arcanePath) ?? null;
    }
    if (getNonPlayableRecordInfo(arcanePath)) {
        cache.defaultWeaponByArcanePath.set(arcanePath, null);
        return null;
    }
    const weaponArcane = cache.weaponArcaneByPath.get(arcanePath);
    if (!weaponArcane) {
        cache.defaultWeaponByArcanePath.set(arcanePath, null);
        return null;
    }

    let found: WeaponEntry | null = null;
    for (const weapon of getWeaponCatalog()) {
        if (getNonPlayableRecordInfo(weapon.uniqueName) || (weapon.sourceUniqueName && getNonPlayableRecordInfo(weapon.sourceUniqueName))) {
            continue;
        }
        if (getArcanesForWeapon(weapon).some((entry) => entry.uniqueName === arcanePath)) {
            found = weapon;
            break;
        }
    }
    cache.defaultWeaponByArcanePath.set(arcanePath, found);
    return found;
}

export function getArcaneDossierData(
    catalogId: CatalogId | string,
    userState?: DossierUserState | null,
): ArcaneDossierData | null {
    const resolved = resolveRecordAndKind(catalogId, "arcane");
    const path = resolved ? resolved.record.path : stripCatalogPrefix(String(catalogId ?? "").trim());
    if (!path) return null;

    const cache = getArcaneLookupCache();
    const wfcd = cache.wfcdByPath.get(path);
    const browse = cache.browseByPath.get(path);
    const weaponArcane = cache.weaponArcaneByPath.get(path);

    if (!wfcd && !browse && !weaponArcane && !resolved?.record.categories.includes("Arcanes")) {
        return null;
    }

    const effectiveCatalogId: CatalogId =
        resolved?.catalogId ??
        FULL_CATALOG.recordsById[`mods:${path}` as CatalogId]?.id ??
        FULL_CATALOG.recordsById[`items:${path}` as CatalogId]?.id ??
        (`mods:${path}` as CatalogId);

    const isNonPlayable = Boolean(getNonPlayableRecordInfo(path));
    const name = wfcd?.name ?? browse?.name ?? weaponArcane?.name ?? resolved?.record.displayName ?? path;
    const rarity = wfcd?.rarity ?? weaponArcane?.rarity ?? "Common";

    const rawLevelStats = wfcd?.levelStats ?? [];
    const maxRank =
        rawLevelStats.length > 0
            ? rawLevelStats.length - 1
            : (browse?.maxRank ?? weaponArcane?.maxRank ?? 5);

    const rankProgression: ArcaneRankProgressionRow[] = [];
    for (let r = 0; r <= maxRank; r += 1) {
        const stats =
            rawLevelStats[r]?.stats?.map((line) => line.replace(/\\n/g, " ").replace(/<[^>]+>/g, "").trim()) ??
            (weaponArcane?.statsByRank[r] ? [weaponArcane.statsByRank[r]!] : []);
        rankProgression.push({
            rank: r,
            stats,
            cumulativeCopiesRequired: arcaneCopiesForRank(r),
        });
    }

    const unrankedCopiesRequiredForMax = arcaneCopiesForRank(maxRank);

    // Owned arcane rank & unranked-fusion copy math
    const countsMap = userState?.inventory?.counts;
    const modCountKey = `mods:${path}`;
    const itemCountKey = `items:${path}`;
    const hasExplicitFlatKey = Boolean(
        countsMap &&
            (Object.hasOwn(countsMap, modCountKey) ||
                Object.hasOwn(countsMap, itemCountKey) ||
                Object.hasOwn(countsMap, path)),
    );
    const flatCount = Math.max(
        0,
        Math.floor(
            Number(
                countsMap?.[modCountKey] ??
                    countsMap?.[itemCountKey] ??
                    countsMap?.[path] ??
                    0,
            ) || 0,
        ),
    );

    const exactRankCounts = userState?.inventory?.arcaneRankCounts?.[path];
    const unknownCopies = Math.max(
        0,
        Math.floor(Number(userState?.inventory?.arcaneUnknownRankCounts?.[path] ?? 0) || 0),
    );
    const legacyRanks = userState?.inventory?.arcaneRanks?.[path];

    const hasExactPositiveEntries =
        exactRankCounts !== undefined &&
        Object.values(exactRankCounts).some((c) => Math.floor(Number(c) || 0) > 0);
    const explicitZeroOverridesLegacy =
        hasExplicitFlatKey && flatCount === 0 && !hasExactPositiveEntries && unknownCopies === 0;

    let highestOwnedRank: number | null = null;
    let rank0Count = 0;
    let totalOwnedEquivalentUnrankedCopies = 0;

    if (explicitZeroOverridesLegacy) {
        highestOwnedRank = null;
        totalOwnedEquivalentUnrankedCopies = 0;
    } else if (hasExactPositiveEntries || unknownCopies > 0) {
        for (const [rawRank, rawCount] of Object.entries(exactRankCounts ?? {})) {
            const count = Math.max(0, Math.floor(Number(rawCount) || 0));
            if (count <= 0) continue;
            const rank = Math.max(0, Math.min(maxRank, Math.floor(Number(rawRank) || 0)));
            totalOwnedEquivalentUnrankedCopies += count * arcaneCopiesForRank(rank);
            if (rank === 0) rank0Count += count;
            if (highestOwnedRank === null || rank > highestOwnedRank) {
                highestOwnedRank = rank;
            }
        }
        // Unknown-rank copies are NOT coerced to Rank 0; each counts as at least 1 unranked copy for Vosfor/lower-bound.
        totalOwnedEquivalentUnrankedCopies += unknownCopies;
    } else if (legacyRanks && Object.values(legacyRanks).some((c) => Math.floor(Number(c) || 0) > 0)) {
        for (const [rawRank, rawCount] of Object.entries(legacyRanks)) {
            const count = Math.max(0, Math.floor(Number(rawCount) || 0));
            if (count <= 0) continue;
            const rank = Math.max(0, Math.min(maxRank, Math.floor(Number(rawRank) || 0)));
            totalOwnedEquivalentUnrankedCopies += count * arcaneCopiesForRank(rank);
            if (rank === 0) rank0Count += count;
        }
        const legacyHighest = getHighestOwnedArcaneRank(legacyRanks);
        highestOwnedRank = legacyHighest !== null ? Math.min(maxRank, legacyHighest) : null;
    } else if (flatCount > 0) {
        // Legacy inventories treat a flat count as unranked unless rank is explicitly unknown.
        highestOwnedRank = 0;
        rank0Count = flatCount;
        totalOwnedEquivalentUnrankedCopies = flatCount;
    }

    // Warframe Arcane fusion rule: upgrading sacrifices Rank 0 copies only;
    // duplicate ranked Arcanes CANNOT be fused together.
    const investedInTarget = highestOwnedRank !== null && highestOwnedRank > 0 ? arcaneCopiesForRank(highestOwnedRank) : 0;
    const unrankedCopiesRemainingToMax = Math.max(0, unrankedCopiesRequiredForMax - investedInTarget - rank0Count);
    const ownedEquivalentUnrankedCopies = Math.max(
        0,
        unrankedCopiesRequiredForMax - unrankedCopiesRemainingToMax,
    );
    const hasUnknownRankCopies = unknownCopies > 0;

    const browseCat = browse?.arcaneCategory ?? null;
    const rawType = typeof wfcd?.type === "string" && wfcd.type.trim() ? wfcd.type.trim() : "";
    const slotLabel = browseCat
        ? ARCANE_SLOT_LABELS[browseCat]
        : rawType || (weaponArcane ? `${weaponArcane.weaponType} Weapon Arcane` : "Arcane");

    const vosforValue = CROSSREF_INDEX.arcaneVosforByPath[path] ?? null;
    const vosforAtMaxRank =
        vosforValue !== null ? vosforValue * unrankedCopiesRequiredForMax : null;

    const targetWeapon = !isNonPlayable ? findDefaultPlayableWeaponForArcane(path) : null;
    const buildPlannerPayload: SharedBuildPayloadV1 | null =
        targetWeapon && weaponArcane && !isNonPlayable
            ? {
                v: 1,
                w: targetWeapon.uniqueName,
                a: 0,
                c: true,
                e: false,
                ms: [],
                ar: [path, Math.min(maxRank, highestOwnedRank ?? maxRank)],
            }
            : null;

    return {
        catalogId: effectiveCatalogId,
        path,
        name,
        rarity,
        maxRank,
        rankProgression,
        unrankedCopiesRequiredForMax,
        ownedEquivalentUnrankedCopies,
        totalOwnedEquivalentUnrankedCopies,
        unrankedCopiesRemainingToMax,
        highestOwnedRank,
        hasUnknownRankCopies,
        unknownRankCopyCount: unknownCopies,
        equipSlot: {
            category: browseCat,
            label: slotLabel,
            rawType: rawType || slotLabel,
            ...(weaponArcane
                ? {
                    weaponType: weaponArcane.weaponType,
                    compatibleModCompats: weaponArcane.compatibleModCompats,
                    requiresKitgun: weaponArcane.requiresKitgun,
                }
                : {}),
        },
        vosforValue,
        vosforAtMaxRank,
        buildPlannerPayload,
        buildPlannerUrl: buildPlannerPayload ? encodeBuildPlannerUrlSync(buildPlannerPayload) : null,
        getCompressedBuildPlannerUrl: buildPlannerPayload
            ? () => encodeCompressedBuildPlannerUrl(buildPlannerPayload)
            : null,
    };
}

// ---------------------------------------------------------------------------
// 7. Companions, Sentinels, Beasts & Robotics Dossier Data
// ---------------------------------------------------------------------------

export interface CompanionPreceptModLink {
    catalogId: CatalogId;
    ref: SearchDetailRef | null;
    name: string;
    polarity: string;
    rarity: string;
    fusionLimit: number;
    isDefaultPrecept: boolean;
    isRetired?: boolean;
    owned: boolean;
    highestOwnedRank: number | null;
}

export interface CompanionWeaponLink {
    catalogId: CatalogId;
    ref: SearchDetailRef | null;
    name: string;
    linkKind: "weapon";
    weaponSubKind: "sentinel_weapon" | "beast_claws" | "hound_weapon";
    owned: boolean;
    mastered: boolean;
    buildPlannerUrl: string | null;
}

export interface CompanionDossierData {
    catalogId: CatalogId;
    name: string;
    preceptMods: CompanionPreceptModLink[];
    companionWeapons: CompanionWeaponLink[];
    signatureWeapons: DossierLinkedCatalogTarget[];
    variantSiblings: DossierVariantSibling[];
}

function isCompanionWeaponPath(path: string): boolean {
    if (path.includes("/BeastWeapons/") || path.includes("/SentinelWeapons/") || path.includes("PetMeleeWeapon") || path.includes("ZanukaPetMeleeWeapon")) {
        return true;
    }
    const itemRec = FULL_CATALOG.recordsById[`items:${path}` as CatalogId];
    return Boolean(itemRec?.categories.includes("weapon"));
}

export function getCompanionDossierData(
    catalogId: CatalogId | string,
    userState?: DossierUserState | null,
): CompanionDossierData | null {
    const resolved = resolveRecordAndKind(catalogId, "item");
    if (!resolved) return null;
    const { catalogId: canonicalCompanionId, record } = resolved;

    const compLink = CROSSREF_INDEX.companionLinksByPath[record.path];
    const isModularMoaHead = /\/MoaPets\/MoaPetParts\/MoaPetHead/i.test(record.path);
    const isModularHoundHead = /\/ZanukaPets\/ZanukaPetParts\/ZanukaPetPartHead/i.test(record.path);
    const isCompanionCategory = record.categories.some((c) =>
        /^(?:Sentinels|Pets|Companions|pet|pet-sentinel)$/i.test(c),
    );

    // Exclude non-companion crafting parts (mutagens, antigens, stabilizers, brackets, gyros, cores)
    if (!compLink && !isModularMoaHead && !isModularHoundHead) {
        if (!isCompanionCategory) return null;
        if (/\/(?:CreaturePetParts|MoaPetParts|ZanukaPetParts)\//i.test(record.path)) return null;
    }

    const modIndex = getModLookupIndex();
    const weaponCache = getWeaponLookupCache();
    const goalState = getActiveGoalDemandState(userState);

    // 1. Companion Weapons / Beast Claws (strictly tagged linkKind: "weapon", NEVER precept mod!)
    const weaponPaths = new Set<string>();
    if (compLink?.defaultWeaponPath) weaponPaths.add(compLink.defaultWeaponPath);
    for (const exPath of compLink?.exaltedWeaponPaths ?? []) weaponPaths.add(exPath);
    for (const childPath of weaponCache.inheritedChildrenByParentPath.get(record.path) ?? []) {
        if (isCompanionWeaponPath(childPath)) weaponPaths.add(childPath);
    }

    const companionWeapons: CompanionWeaponLink[] = [];
    for (const wepPath of [...weaponPaths].sort()) {
        if (getNonPlayableRecordInfo(wepPath)) continue;
        const wepId = `items:${wepPath}` as CatalogId;
        const wepRec = FULL_CATALOG.recordsById[wepId];
        const wepEntry =
            weaponCache.byUniqueName.get(wepPath) ??
            weaponCache.bySourceUniqueName.get(wepPath) ??
            null;
        if (!wepRec && !wepEntry) continue;

        const subKind: CompanionWeaponLink["weaponSubKind"] = wepPath.includes("/BeastWeapons/")
            ? "beast_claws"
            : wepPath.includes("/ZanukaPets/")
                ? "hound_weapon"
                : "sentinel_weapon";

        const buildPlannerUrl = wepEntry
            ? encodeBuildPlannerUrlSync({
                v: 1,
                w: wepEntry.uniqueName,
                a: 0,
                c: true,
                e: false,
                ms: [],
            })
            : null;

        companionWeapons.push({
            catalogId: wepId,
            ref: wepRec ? getSearchDetailRefForCatalogId(wepId) : null,
            name: wepRec ? wepRec.displayName : wepEntry!.name,
            linkKind: "weapon",
            weaponSubKind: subKind,
            owned: getOwnedCountForCatalogId(wepId, userState?.inventory) > 0,
            mastered: isCatalogItemMastered(wepId, userState),
            buildPlannerUrl,
        });
    }
    companionWeapons.sort((a, b) => a.name.localeCompare(b.name));

    // 2. Precept Mods (defaultUpgrades + ItemCompatibility/compatName matches, strictly excluding weapons!)
    const defaultPreceptSet = new Set<string>(compLink?.preceptModPaths ?? []);
    const candidatePreceptPaths = new Set<string>(defaultPreceptSet);

    const exactNameLower = record.displayName.trim().toLowerCase();
    const baseNameLower = stripVariantAffixes(record.displayName);
    const compatKeys = new Set<string>([exactNameLower, baseNameLower]);
    if (isModularMoaHead || record.path.includes("/MoaPets/")) compatKeys.add("moa");
    if (isModularHoundHead || record.path.includes("/ZanukaPets/")) compatKeys.add("hound");

    for (const key of compatKeys) {
        for (const mod of modIndex.companionModsByCompatLower.get(key) ?? []) {
            if (mod.uniqueName) candidatePreceptPaths.add(mod.uniqueName);
        }
    }

    const rawItem = record.raw as { parent?: string; parents?: string[] } | undefined;
    const compatLineagePaths = new Set<string>([
        record.path,
        ...(typeof rawItem?.parent === "string" ? [rawItem.parent] : []),
        ...(Array.isArray(rawItem?.parents) ? rawItem.parents : []),
    ]);
    for (const lineagePath of compatLineagePaths) {
        if (/\/(?:PetPowerSuit|RoboticPetPowerSuit|SentinelPowerSuit|StandardCatbrowPetPowerSuit|BaseCatbrowPetPowerSuit|CatbrowPetPowerSuit|KubrowPetPowerSuit)$/i.test(lineagePath)) {
            continue;
        }
        for (const mod of modIndex.companionModsByItemCompatPath.get(lineagePath) ?? []) {
            if (mod.uniqueName) candidatePreceptPaths.add(mod.uniqueName);
        }
    }

    const preceptMods: CompanionPreceptModLink[] = [];
    for (const modPath of candidatePreceptPaths) {
        if (isCompanionWeaponPath(modPath) || weaponPaths.has(modPath)) continue;
        if (getNonPlayableRecordInfo(modPath) || isHiddenModPath(modPath)) continue;
        const modCatalogId = `mods:${modPath}` as CatalogId;
        const modRec = FULL_CATALOG.recordsById[modCatalogId];
        const wfcdMod = modIndex.wfcdByPath.get(modPath);
        if (!modRec && !wfcdMod) continue;

        const fl = Math.max(0, Math.floor(wfcdMod?.fusionLimit ?? 5));
        const rankState = getOwnedModRankStatus(modPath, fl, userState);
        const isRetired = evaluateCatalogRecordEligibility(modCatalogId).releaseStatus === "retired_legacy_owned";
        if (isRetired && !rankState.owned) continue;
        preceptMods.push({
            catalogId: modCatalogId,
            ref: modRec ? getSearchDetailRefForCatalogId(modCatalogId) : { kind: "mod", id: modPath },
            name: getDossierDisplayName(wfcdMod?.name ?? modRec?.displayName ?? modPath, modPath, "mod"),
            polarity: wfcdMod?.polarity ?? "",
            rarity: wfcdMod?.rarity ?? "Common",
            fusionLimit: fl,
            isDefaultPrecept: defaultPreceptSet.has(modPath),
            ...(isRetired ? { isRetired: true } : {}),
            owned: rankState.owned,
            highestOwnedRank: rankState.highestOwnedRank,
        });
    }
    preceptMods.sort(
        (a, b) => Number(b.isDefaultPrecept) - Number(a.isDefaultPrecept) || a.name.localeCompare(b.name),
    );

    const signatureWeapons: DossierLinkedCatalogTarget[] = [];
    for (const sigPath of compLink?.signatureWeaponPaths ?? []) {
        if (getNonPlayableRecordInfo(sigPath)) continue;
        const sigId = `items:${sigPath}` as CatalogId;
        const sigRec = FULL_CATALOG.recordsById[sigId];
        if (!sigRec || !sigRec.isDisplayable) continue;
        const canonSig = getCanonicalCatalogId(sigId);
        signatureWeapons.push({
            catalogId: sigId,
            ref: getSearchDetailRefForCatalogId(sigId),
            name: getDossierDisplayName(sigRec.displayName, sigRec.path),
            owned: getOwnedCountForCatalogId(sigId, userState?.inventory) > 0,
            mastered: isCatalogItemMastered(sigId, userState),
            inActiveGoal: goalState.directGoalIds.has(canonSig) || goalState.neededItemIds.has(canonSig),
        });
    }
    signatureWeapons.sort((a, b) => a.name.localeCompare(b.name));

    return {
        catalogId: canonicalCompanionId,
        name: getDossierDisplayName(record.displayName, record.path, "item"),
        preceptMods,
        companionWeapons,
        signatureWeapons,
        variantSiblings: findVariantSiblings(canonicalCompanionId, "item", userState),
    };
}

