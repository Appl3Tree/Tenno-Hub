import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

import { getCanonicalCatalogId } from "../src/domain/catalog/catalogIdentity";
import { FULL_CATALOG, type CatalogId, type FullCatalog } from "../src/domain/catalog/loadFullCatalog";
import {
    SYNDICATE_VENDOR_CATALOG,
    type SyndicateCostLine,
    type SyndicateOffering,
    type SyndicateVendorEntry,
} from "../src/domain/catalog/syndicates/syndicateVendorCatalog";
import { buildCatalogAcquisitionAliases } from "./lib/catalogAcquisitionAliases";
import { citrineBlueprints } from "./lib/citrineBlueprints";
import { normalizeOfficialMissionRows, type OfficialRow } from "./lib/officialDropTables";
import {
    buildNamedModIndex,
    resolveNamedModIdentity,
    resolveVerifiedOfficialIdentity,
    resolveVerifiedStandardModIdentity,
    type NamedModIndex,
} from "./lib/officialRewardIdentityOverrides";
import { writeFileAtomically } from "./lib/warframeItemsData";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");

export const INDEPENDENT_INVENTORY_OUTPUT_PATH = path.join(
    REPO_ROOT,
    "scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz",
);
export const INDEPENDENT_SUMMARY_OUTPUT_PATH = path.join(
    REPO_ROOT,
    "src/data/_generated/independent-sources-summary.v1.auto.json",
);

export type ResolutionStatus =
    | "resolved_exact"
    | "resolved_multi_variant_explicit"
    | "ambiguous_candidates"
    | "unmatched_label";

export type UnmatchedReason =
    | "currency_endo"
    | "currency_credits"
    | "currency_standing_or_other"
    | "placeholder_regional_pool"
    | "mission_only_pickup_or_lore"
    | "internal_engine_or_delivery_item"
    | "retired_or_historical_entry"
    | "missing_catalog_entry";

export type IndependentSourceDataset =
    | "official_drop_tables"
    | "public_export_regions"
    | "public_export_syndicates"
    | "public_export_recipes"
    | "public_export_relics"
    | "public_export_market"
    | "wiki_circuit_rewards"
    | "syndicate_vendor_catalog";

export interface ParsedRewardQuantity {
    quantity: number;
    baseLabel: string;
    bundleMultiplier?: number;
    unitQuantity?: number;
    vendorAnnotation?: string;
    batchRecipeQuantity?: number;
}

export interface OccurrenceCost {
    kind: "credits" | "platinum" | "standing" | "ducats" | "item" | "currency" | "other";
    currencyOrItemId: string | null;
    rawLabel: string;
    amount: number | null;
    consumed: boolean;
}

export interface OccurrenceEntryFee {
    itemPath: string;
    canonicalItemId: string | null;
    count: number;
    consumed: boolean;
}

export interface OccurrenceRecipeMeta {
    blueprintPath: string;
    blueprintCanonicalId: string | null;
    resultPath: string;
    outputCount: number;
    buildPrice: number;
    buildTimeSeconds: number;
    consumeOnUse: boolean;
    isClanResearch: boolean;
    clanLabSourceId?: string;
    ingredients: Array<{ itemPath: string; canonicalId: string | null; count: number }>;
    secretIngredients?: Array<{ itemPath: string; canonicalId: string | null; count: number }>;
}

export type ChanceSemantics =
    | "table_slot"
    | "enemy_trigger_x_conditional_slot"
    | "independent_roll"
    | "relic_refinement_slot"
    | "deterministic"
    | "vendor_offer"
    | "recipe_craft"
    | "market_offer"
    | "entry_fee_gate";

export interface IndependentOpportunityOccurrence {
    occurrenceId: string;
    dataset: IndependentSourceDataset;
    section: string;
    rawSection: string;
    rowIndex: number;
    sourceId: string;
    sourceLabel?: string;
    vendorSubId?: string;
    rawReward: string;
    unwrappedPath?: string;
    parsed: ParsedRewardQuantity;
    rotation?: string;
    stage?: string;
    gameMode?: string;
    isEvent?: boolean;
    refinement?: "intact" | "exceptional" | "flawless" | "radiant";
    tableFingerprint?: string;
    chance: number | null;
    triggerChance?: number | null;
    effectiveChance?: number | null;
    chanceSemantics: ChanceSemantics;
    poolKey: string;
    slotIndex: number;
    slotCount: number;
    standingCost?: number;
    rankRequired?: number;
    rankUpReward?: boolean;
    entryFee?: OccurrenceEntryFee | null;
    costs?: OccurrenceCost[];
    recipeMeta?: OccurrenceRecipeMeta;
    resolutionStatus: ResolutionStatus;
    canonicalId: string | null;
    candidateIds: string[];
    currencyId?: string;
    resolutionNote: string;
    unmatchedReason?: UnmatchedReason;
}

export interface IndependentSourcesSummary {
    schemaVersion: 1;
    generatedBy: "scripts/buildIndependentSourcesToItemsInventory.ts";
    sourceMetadata: {
        officialDropTablesSha256: string;
        publicExportCommitSha: string;
        wikiCircuitRevision: number;
        wikiNormalCircuitRevision: number;
    };
    totalOccurrences: number;
    distinctResolvedExactItems: number;
    countsByDataset: Record<IndependentSourceDataset, number>;
    countsBySection: Record<string, number>;
    countsByResolutionStatus: Record<ResolutionStatus, number>;
    countsByDatasetAndResolutionStatus: Record<IndependentSourceDataset, Record<ResolutionStatus, number>>;
    countsByUnmatchedReason: Record<UnmatchedReason, number>;
    slotMultiplicity: {
        totalPools: number;
        singleSlotOccurrences: number;
        multiSlotOccurrences: number;
        multiSlotGroups: number;
        maxSlotCountInSinglePool: number;
        countsBySlotMultiplicity: Record<string, number>;
        sampleMultiSlotPools: Array<{
            dataset: IndependentSourceDataset;
            section: string;
            sourceId: string;
            rotation: string | null;
            stage: string | null;
            gameMode: string | null;
            rawReward: string;
            canonicalId: string | null;
            slotCount: number;
            slotChances: Array<number | null>;
        }>;
    };
}

export interface IndependentSourcesToItemsInventory {
    schemaVersion: 1;
    generatedBy: "scripts/buildIndependentSourcesToItemsInventory.ts";
    sourceMetadata: IndependentSourcesSummary["sourceMetadata"];
    summary: IndependentSourcesSummary;
    occurrences: IndependentOpportunityOccurrence[];
}

interface ExportCountedItem {
    ItemType?: string;
    ItemCount?: number;
}

interface ExportRegionEntry {
    name?: string;
    systemName?: string;
    nodeType?: number;
    missionType?: string;
    miscItemFee?: ExportCountedItem;
    missionReward?: {
        credits?: number;
        items?: string[];
        countedItems?: ExportCountedItem[];
    };
}

interface ExportSyndicateFavour {
    storeItem?: string;
    standingCost?: number;
    creditsCost?: number;
    requiredLevel?: number;
    rankUpReward?: boolean;
}

interface ExportSyndicateEntry {
    name?: string;
    initiationReward?: string;
    favours?: ExportSyndicateFavour[];
}

interface ExportVendorManifestItem {
    storeItem?: string;
    quantity?: number;
    probability?: number;
    itemPrices?: ExportCountedItem[];
}

interface ExportVendorManifest {
    items?: ExportVendorManifestItem[];
}

interface ExportBoosterPackDef {
    name?: string;
    components?: Array<{ Item?: string; Amount?: number; Rarity?: string }>;
}

interface ExportRecipeDef {
    name?: string;
    resultType?: string;
    num?: number;
    buildPrice?: number;
    buildTime?: number;
    skipBuildTimePrice?: number;
    consumeOnUse?: boolean;
    creditsCost?: number;
    platinumCost?: number;
    primeSellingPrice?: number;
    purchaseQuantity?: number;
    excludeFromMarket?: boolean;
    ingredients?: ExportCountedItem[];
    secretIngredients?: ExportCountedItem[];
}

interface PublicExportMarketRecord {
    name?: string;
    creditsCost?: number;
    platinumCost?: number;
    primeSellingPrice?: number;
    purchaseQuantity?: number;
    excludeFromMarket?: boolean;
}

interface ExportRelicDef {
    era?: string;
    category?: string;
    quality?: string;
    rewardManifest?: string;
}

interface ExportRewardDeckSlot {
    type?: string;
    rarity?: string;
    itemCount?: number;
}

interface WfcdRelicEntry {
    uniqueName?: string;
    name?: string;
    rewards?: Array<{
        chance?: number;
        rarity?: string;
        item?: {
            name?: string;
            uniqueName?: string;
        };
    }>;
}

interface WfcdAllItemEntry {
    uniqueName?: string;
    name?: string;
    marketCost?: number;
    bpCost?: number;
    ducats?: number;
    components?: Array<{
        uniqueName?: string;
        name?: string;
    }>;
}

interface SigilByAvatarFile {
    sigilByAvatar?: Array<{
        _id?: string;
        source?: string;
        sigilDropChance?: number;
        items?: Array<{
            item?: string;
            chance?: number;
        }>;
    }>;
}

interface WfcdSyndicatesFile {
    syndicates?: Record<
        string,
        Array<{
            item?: string;
            standing?: number;
            place?: string;
        }>
    >;
}

interface OverframeItemRecord {
    data?: {
        ResearchIngredients?: ExportCountedItem[];
    };
}

interface WikiSpCircuitFile {
    revision?: number;
    rewards?: Array<{
        name?: string;
        week?: number;
    }>;
}

interface WikiNormalCircuitFile {
    revision?: number;
    rewards?: Array<{
        week?: number;
        warframe?: string;
        augment?: string;
    }>;
}

const ALL_DATASETS: readonly IndependentSourceDataset[] = [
    "official_drop_tables",
    "public_export_regions",
    "public_export_syndicates",
    "public_export_recipes",
    "public_export_relics",
    "public_export_market",
    "wiki_circuit_rewards",
    "syndicate_vendor_catalog",
] as const;

const ALL_RESOLUTION_STATUSES: readonly ResolutionStatus[] = [
    "resolved_exact",
    "resolved_multi_variant_explicit",
    "ambiguous_candidates",
    "unmatched_label",
] as const;

const ALL_UNMATCHED_REASONS: readonly UnmatchedReason[] = [
    "currency_endo",
    "currency_credits",
    "currency_standing_or_other",
    "placeholder_regional_pool",
    "mission_only_pickup_or_lore",
    "internal_engine_or_delivery_item",
    "retired_or_historical_entry",
    "missing_catalog_entry",
] as const;

const OFFICIAL_SECTION_MAP: Readonly<Record<string, string>> = {
    Missions: "Missions",
    Relics: "Relics",
    Keys: "Keys",
    "Dynamic Location Rewards": "Transient",
    Sorties: "Sorties",
    "Cetus Bounty Rewards": "CetusBounties",
    "Orb Vallis Bounty Rewards": "SolarisBounties",
    "Cambion Drift Bounty Rewards": "DeimosBounties",
    "Zariman Bounty Rewards": "ZarimanBounties",
    "Albrecht's Laboratories Bounty Rewards": "EntratiLabBounties",
    "Hex Bounty Rewards": "HexBounties",
    "Mod Drops by Source": "ModByAvatar",
    "Blueprint/Item Drops by Source": "BlueprintByAvatar",
    "Resource Drops by Source": "ResourceByAvatar",
    "Sigil Drops by Source": "SigilByAvatar",
    "Additional Item Drops by Source": "AdditionalItemByAvatar",
};

const GENERIC_COMPONENT_SLOTS: Readonly<Record<string, true>> = {
    chassis: true,
    neuroptics: true,
    systems: true,
    harness: true,
    wings: true,
    carapace: true,
    cerebrum: true,
    avionics: true,
    engines: true,
    fuselage: true,
    barrel: true,
    receiver: true,
    stock: true,
    blade: true,
    blades: true,
    handle: true,
    hilt: true,
    gauntlet: true,
    "left gauntlet": true,
    "right gauntlet": true,
    link: true,
    string: true,
    grip: true,
    "lower limb": true,
    "upper limb": true,
    limbs: true,
    pouch: true,
    stars: true,
    disc: true,
    head: true,
    motor: true,
    ornament: true,
    guard: true,
    boot: true,
    subcortex: true,
    heatsink: true,
    aegis: true,
    chain: true,
    band: true,
    buckle: true,
    core: true,
    casing: true,
    pod: true,
    engine: true,
    "weapon pod": true,
};

const DOJO_LAB_SOURCES: Readonly<Record<string, string>> = {
    Bio: "data:dojo/bio-lab",
    Chemical: "data:dojo/chem-lab",
    Energy: "data:dojo/energy-lab",
    Orokin: "data:dojo/orokin-lab",
    Tenno: "data:clan/tenno-lab",
    VentKids: "data:dojo/ventkids-bash-lab",
};

const SYNDICATE_TAG_TO_ID: Readonly<Record<string, string>> = {
    ArbitersSyndicate: "syndicate_arbiters_of_hexis",
    CephalonSudaSyndicate: "syndicate_cephalon_suda",
    ConclaveSyndicate: "syndicate_conclave",
    EntratiSyndicate: "syndicate_entrati",
    NecraloidSyndicate: "syndicate_necraloid",
    EntratiLabSyndicate: "syndicate_cavia",
    EventSyndicate: "syndicate_operational_supply",
    HexSyndicate: "syndicate_the_hex",
    KahlSyndicate: "syndicate_kahls_garrison",
    LibrarySyndicate: "syndicate_cephalon_simaris",
    NewLokaSyndicate: "syndicate_new_loka",
    NightcapJournalSyndicate: "syndicate_nightcap",
    CetusSyndicate: "syndicate_ostron",
    QuillsSyndicate: "syndicate_the_quills",
    PerrinSyndicate: "syndicate_the_perrin_sequence",
    RedVeilSyndicate: "syndicate_red_veil",
    SolarisSyndicate: "syndicate_solaris_united",
    VentKidsSyndicate: "syndicate_ventkids",
    VoxSyndicate: "syndicate_vox_solaris",
    SteelMeridianSyndicate: "syndicate_steel_meridian",
    ZarimanSyndicate: "syndicate_the_holdfasts",
};

const FACTION_SYNDICATE_KEYS: Readonly<Record<string, true>> = {
    syndicate_steel_meridian: true,
    syndicate_arbiters_of_hexis: true,
    syndicate_cephalon_suda: true,
    syndicate_the_perrin_sequence: true,
    syndicate_red_veil: true,
    syndicate_new_loka: true,
    "data:vendor/syndicate/steel-meridian": true,
    "data:vendor/syndicate/arbiters-of-hexis": true,
    "data:vendor/syndicate/cephalon-suda": true,
    "data:vendor/syndicate/the-perrin-sequence": true,
    "data:vendor/syndicate/red-veil": true,
    "data:vendor/syndicate/new-loka": true,
};

function normKey(value: string): string {
    return value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

function slugToken(value: string): string {
    return value
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function stripLocalizationTokens(value: string): string {
    return value
        .replace(/\|[A-Z0-9_]+\|/g, "")
        .replace(/<[^>]+>/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function resolveDictString(keyOrLiteral: string | undefined, dict: Readonly<Record<string, string>>): string | null {
    if (!keyOrLiteral || !keyOrLiteral.trim()) return null;
    const raw = keyOrLiteral.trim();
    const lookedUp = typeof dict[raw] === "string" ? dict[raw] : raw.startsWith("/Lotus/Language/") ? null : raw;
    if (!lookedUp) return null;
    const cleaned = stripLocalizationTokens(lookedUp);
    return cleaned.length > 0 ? cleaned : null;
}

/**
 * Unwraps DE StoreItems wrapper paths to candidate canonical Lotus paths while
 * retaining `/Lotus/Types/StoreItems/...` and `/Lotus/StoreItems/...` fallbacks
 * for records stored directly under StoreItems in FULL_CATALOG (e.g. LegendaryModFuser).
 */
export function unwrapStoreItemPaths(rawPath: string): { primaryUnwrapped: string; candidates: string[] } {
    const trimmed = rawPath.trim();
    const out: string[] = [];
    const withoutOuterStore = trimmed.replace(/^\/Lotus\/StoreItems\//, "/Lotus/");
    const withoutNestedStore = withoutOuterStore.replace(/^\/Lotus\/Types\/StoreItems\//, "/Lotus/Types/");
    const withOuterStore = withoutOuterStore.replace(/^\/Lotus\//, "/Lotus/StoreItems/");
    for (const candidate of [withoutNestedStore, withoutOuterStore, trimmed, withOuterStore]) {
        if (candidate && !out.includes(candidate)) out.push(candidate);
    }
    return { primaryUnwrapped: withoutOuterStore, candidates: out };
}

/**
 * Parses leading/trailing/inline quantities and vendor annotations without losing
 * bundle-count semantics (e.g. `3X 1,500 Credits Cache`, `50X Endo`, `Faceted Tiametrite X10 Blueprint`, `Fish Oil (Hai-Luk)`).
 */
export function parseRewardQuantity(rawLabel: string, notes?: string): ParsedRewardQuantity {
    let working = rawLabel.replace(/\s+/g, " ").trim();
    let quantity = 1;
    let bundleMultiplier: number | undefined;
    let unitQuantity: number | undefined;
    let batchRecipeQuantity: number | undefined;
    let vendorAnnotation: string | undefined;

    if (notes && /\bblueprint\b/i.test(notes) && !/\bblueprint\b/i.test(working)) {
        working = `${working} Blueprint`;
    }

    // 0. Index credit payout syntax: "Return: 105,000"
    const indexReturnMatch = working.match(/^Return:\s*([\d,]+)$/i);
    if (indexReturnMatch) {
        const q = Number(indexReturnMatch[1]!.replace(/,/g, ""));
        if (Number.isSafeInteger(q) && q > 0) {
            return { quantity: q, baseLabel: "Credits" };
        }
    }

    // 1. Bundle x unit cache/currency: "3X 1,500 Credits Cache", "4X 10,000 Bits Cache"
    const bundleMatch = working.match(/^([\d,]+)\s*[xX]\s+([\d,]+)\s+(.+)$/);
    if (bundleMatch) {
        const b = Number(bundleMatch[1]!.replace(/,/g, ""));
        const u = Number(bundleMatch[2]!.replace(/,/g, ""));
        const rest = bundleMatch[3]!.trim();
        if (Number.isSafeInteger(b) && b > 0 && Number.isSafeInteger(u) && u > 0 && rest) {
            bundleMultiplier = b;
            unitQuantity = u;
            quantity = b * u;
            working = rest;
        }
    } else {
        // 2. Blueprint batch prefix: "100x Cipher Blueprint", "10x Squad Energy Restore (Large) Blueprint"
        const bpPrefixMatch = working.match(/^([\d,]+)\s*[xX]\s+(.+\bBlueprint(?:\s*\([^)]*\))?)$/i);
        if (bpPrefixMatch) {
            const batch = Number(bpPrefixMatch[1]!.replace(/,/g, ""));
            if (Number.isSafeInteger(batch) && batch > 1) {
                batchRecipeQuantity = batch;
                quantity = 1;
                working = bpPrefixMatch[2]!.trim();
            }
        } else {
            // 3. Explicit multiplier prefix: "50X Endo", "100X Oxium", "1,200X Kuva"
            const multMatch = working.match(/^([\d,]+)\s*[xX]\s+(.+)$/);
            if (multMatch) {
                const q = Number(multMatch[1]!.replace(/,/g, ""));
                const rest = multMatch[2]!.trim();
                if (Number.isSafeInteger(q) && q > 0 && rest) {
                    quantity = q;
                    working = rest;
                }
            } else {
                // 4. Bare number before currency / cache / countable reward: "1,500 Credits Cache", "10,000 Höllars Cache", "400 Endo"
                const bareCurrencyMatch = working.match(
                    /^([\d,]+)\s+((?:Credits|Bits|H[oö]llars)(?:\s+Cache)?|Endo|Vosfor|Kuva|Void Traces|Aya|Ducats|Standing\b.*)$/i,
                );
                if (bareCurrencyMatch) {
                    const q = Number(bareCurrencyMatch[1]!.replace(/,/g, ""));
                    if (Number.isSafeInteger(q) && q > 0) {
                        quantity = q;
                        working = bareCurrencyMatch[2]!.trim();
                    }
                }
            }
        }
    }

    // 5. Trailing parenthetical quantity `(x20)` / `(200x)` / `(20)` or vendor annotation `(Hai-Luk)`
    const trailingParen = working.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
    if (trailingParen) {
        const stem = trailingParen[1]!.trim();
        const inside = trailingParen[2]!.trim();
        const qtyInside = inside.match(/^[xX]?\s*([\d,]+)$/) ?? inside.match(/^([\d,]+)\s*[xX]$/);
        if (qtyInside && stem) {
            const n = Number(qtyInside[1]!.replace(/,/g, ""));
            if (Number.isSafeInteger(n) && n > 0) {
                if (/\bblueprint\b/i.test(stem)) {
                    batchRecipeQuantity = n;
                } else if (quantity === 1) {
                    quantity = n;
                }
                working = stem;
            }
        } else if (
            stem &&
            !/^(?:Intact|Exceptional|Flawless|Radiant|Small|Medium|Large|Light|Mid|Dark|Bright)$/i.test(inside)
        ) {
            vendorAnnotation = inside;
        }
    }

    // 6. Inline batch before Blueprint: "Faceted Tiametrite X10 Blueprint", "Vapor Specter x10 Blueprint"
    const inlineBatchBp = working.match(/^(.+?)\s+[xX](\d+)\s+Blueprint$/i);
    if (inlineBatchBp) {
        const batch = Number(inlineBatchBp[2]!);
        if (Number.isSafeInteger(batch) && batch > 1) {
            batchRecipeQuantity = batch;
            working = `${inlineBatchBp[1]!.trim()} Blueprint`;
        }
    }

    if (/^vosfor cache$/i.test(working)) {
        working = "Vosfor";
    }

    return {
        quantity,
        baseLabel: working,
        ...(bundleMultiplier !== undefined ? { bundleMultiplier } : {}),
        ...(unitQuantity !== undefined ? { unitQuantity } : {}),
        ...(vendorAnnotation !== undefined ? { vendorAnnotation } : {}),
        ...(batchRecipeQuantity !== undefined ? { batchRecipeQuantity } : {}),
    };
}

export interface CatalogResolutionResult {
    resolutionStatus: ResolutionStatus;
    canonicalId: string | null;
    candidateIds: string[];
    currencyId?: string;
    resolutionNote: string;
    unmatchedReason?: UnmatchedReason;
}

export interface CatalogResolverContext {
    catalog: FullCatalog;
    toCanonicalId: (id: string) => string;
    resolvePath: (rawPath: string) => CatalogResolutionResult;
    resolveLabel: (
        rawLabel: string,
        options?: {
            notes?: string;
            officialRow?: OfficialRow;
            preferredNamespace?: "mods" | "items";
            sourceKey?: string;
        },
    ) => { parsed: ParsedRewardQuantity; resolution: CatalogResolutionResult };
    recipeNumByCanonicalBpId: ReadonlyMap<string, number>;
    syndicateSubVendorByPath: ReadonlyMap<string, { syndicateId: string; vendorSubId: string; vendorName: string }>;
}

export function createCatalogResolverContext(params: {
    catalog: FullCatalog;
    dict: Readonly<Record<string, string>>;
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>;
    exportBoosterPacks: Readonly<Record<string, ExportBoosterPackDef>>;
    exportCustoms: Readonly<Record<string, PublicExportMarketRecord>>;
    exportFlavour: Readonly<Record<string, PublicExportMarketRecord>>;
    publicExportItemMaps: ReadonlyArray<{ file: string; map: Readonly<Record<string, { name?: string }>> }>;
    namedMods: NamedModIndex;
    syndicateVendorCatalog: readonly SyndicateVendorEntry[];
}): CatalogResolverContext {
    const {
        catalog,
        dict,
        exportRecipes,
        exportBoosterPacks,
        exportCustoms,
        exportFlavour,
        publicExportItemMaps,
        namedMods,
        syndicateVendorCatalog,
    } = params;

    const acqAliases = buildCatalogAcquisitionAliases(catalog.recordsById);
    const toCanonicalId = (id: string): string => {
        const c1 = getCanonicalCatalogId(id);
        return acqAliases[c1] ?? acqAliases[id] ?? c1;
    };

    const lookupSinglePathInCatalog = (lotusPath: string): string[] => {
        const hits = new Set<string>();
        for (const prefix of ["mods", "items", "rivens", "modsets"] as const) {
            const candidate = `${prefix}:${lotusPath}` as CatalogId;
            if (catalog.recordsById[candidate]) {
                hits.add(toCanonicalId(candidate));
            }
        }
        return [...hits];
    };

    const resolveBoosterPackPath = (lotusPath: string): string[] | null => {
        const pack = exportBoosterPacks[lotusPath];
        if (!pack || !Array.isArray(pack.components) || pack.components.length === 0) return null;
        const resolved = new Set<string>();
        for (const comp of pack.components) {
            if (typeof comp.Item !== "string") continue;
            const { candidates } = unwrapStoreItemPaths(comp.Item);
            for (const p of candidates) {
                for (const id of lookupSinglePathInCatalog(p)) {
                    resolved.add(id);
                }
            }
        }
        return resolved.size > 0 ? [...resolved].sort() : null;
    };

    const resolvePath = (rawPath: string): CatalogResolutionResult => {
        const { candidates } = unwrapStoreItemPaths(rawPath);
        for (const p of candidates) {
            const hits = lookupSinglePathInCatalog(p);
            if (hits.length === 1) {
                return {
                    resolutionStatus: "resolved_exact",
                    canonicalId: hits[0]!,
                    candidateIds: hits,
                    resolutionNote:
                        p === rawPath ? "Exact Lotus path match." : `Unwrapped StoreItems path ${rawPath} -> ${p}.`,
                };
            }
            if (hits.length > 1) {
                const nonEnemy = hits.filter((id) => !id.includes(":/Lotus/Types/Enemies/"));
                if (nonEnemy.length === 1) {
                    return {
                        resolutionStatus: "resolved_exact",
                        canonicalId: nonEnemy[0]!,
                        candidateIds: nonEnemy,
                        resolutionNote: `Resolved Lotus path ${p} excluding enemy avatar namespace.`,
                    };
                }
                const sorted = [...hits].sort();
                return {
                    resolutionStatus: "ambiguous_candidates",
                    canonicalId: null,
                    candidateIds: sorted,
                    resolutionNote: `Multiple catalog records matched path ${p}.`,
                };
            }
        }

        for (const p of candidates) {
            const packIds = resolveBoosterPackPath(p);
            if (packIds && packIds.length === 1) {
                return {
                    resolutionStatus: "resolved_exact",
                    canonicalId: packIds[0]!,
                    candidateIds: packIds,
                    resolutionNote: `Booster pack ${p} unwraps to single explicit reward ${packIds[0]!}.`,
                };
            }
            if (packIds && packIds.length > 1) {
                return {
                    resolutionStatus: "resolved_multi_variant_explicit",
                    canonicalId: null,
                    candidateIds: packIds,
                    resolutionNote: `Booster/Relic pack ${p} explicitly enumerates ${packIds.length} reward variants in ExportBoosterPacks.json.`,
                };
            }
        }

        const isInternalWrapper =
            /\/EmailItems\/|\/Packages\/|\/SlotItems\/|FakeItem$|\/NeutralCreatures\/ErsatzHorse\//i.test(rawPath);
        return {
            resolutionStatus: "unmatched_label",
            canonicalId: null,
            candidateIds: [],
            resolutionNote: isInternalWrapper
                ? `Internal engine wrapper, package, slot, or inbox item path (${rawPath}) is not a standalone catalog record.`
                : `Lotus path ${rawPath} is absent from FULL_CATALOG.`,
            unmatchedReason: isInternalWrapper ? "internal_engine_or_delivery_item" : "missing_catalog_entry",
        };
    };

    const aliasIndex = new Map<string, Set<string>>();
    const addAlias = (label: string, id: string) => {
        const key = normKey(label);
        if (!key) return;
        const canonical = toCanonicalId(id);
        if (canonical.startsWith("items:/Lotus/Types/Enemies/")) return;
        const bucket = aliasIndex.get(key) ?? new Set<string>();
        bucket.add(canonical);
        aliasIndex.set(key, bucket);
    };

    for (const [id, rec] of Object.entries(catalog.recordsById)) {
        const dn = rec.displayName?.trim();
        if (!dn || dn.startsWith("Untranslated ")) continue;
        addAlias(dn, id);
    }

    const localizedNameByPath = new Map<string, string>();
    for (const { map } of publicExportItemMaps) {
        for (const [lotusPath, rawRec] of Object.entries(map)) {
            if (!rawRec) continue;
            const locName = resolveDictString(rawRec.name, dict);
            if (!locName) continue;
            localizedNameByPath.set(lotusPath, locName);
            for (const id of lookupSinglePathInCatalog(lotusPath)) {
                addAlias(locName, id);
            }
        }
    }

    // Build non-cosmetic parent equipment map from ExportRecipes.json for generic slot disambiguation
    const equipmentParentsByIngredient = new Map<string, Set<string>>();
    for (const rec of Object.values(exportRecipes)) {
        const resultType = rec.resultType;
        if (!resultType || exportCustoms[resultType] || exportFlavour[resultType]) continue;
        for (const ing of rec.ingredients ?? []) {
            if (!ing.ItemType) continue;
            const parents = equipmentParentsByIngredient.get(ing.ItemType) ?? new Set<string>();
            parents.add(resultType);
            equipmentParentsByIngredient.set(ing.ItemType, parents);
        }
    }

    const derivedComponentNameByPath = new Map<string, string>();
    for (const [ingPath, parentSet] of equipmentParentsByIngredient.entries()) {
        if (parentSet.size !== 1) continue;
        const parentPath = [...parentSet][0]!;
        const parentIds = lookupSinglePathInCatalog(parentPath);
        const ingIds = lookupSinglePathInCatalog(ingPath);
        if (parentIds.length !== 1 || ingIds.length !== 1) continue;
        const parentName =
            localizedNameByPath.get(parentPath) ?? catalog.recordsById[parentIds[0]! as CatalogId]?.displayName?.trim();
        const rawSlotName =
            localizedNameByPath.get(ingPath) ?? catalog.recordsById[ingIds[0]! as CatalogId]?.displayName?.trim();
        if (!parentName || !rawSlotName) continue;
        if (GENERIC_COMPONENT_SLOTS[normKey(rawSlotName)]) {
            const fullSlotName = `${parentName} ${rawSlotName}`;
            derivedComponentNameByPath.set(ingPath, fullSlotName);
            addAlias(fullSlotName, ingIds[0]!);
        }
    }

    const recipeNumByCanonicalBpId = new Map<string, number>();
    const exactRecipeBpAliasIndex = new Map<string, Set<string>>();
    const addRecipeBpAlias = (label: string, bpCanonicalId: string) => {
        const key = normKey(label);
        if (!key) return;
        const s = exactRecipeBpAliasIndex.get(key) ?? new Set<string>();
        s.add(bpCanonicalId);
        exactRecipeBpAliasIndex.set(key, s);
        addAlias(label, bpCanonicalId);
    };

    for (const [bpPath, rec] of Object.entries(exportRecipes)) {
        const bpIds = lookupSinglePathInCatalog(bpPath);
        if (bpIds.length !== 1 || !rec.resultType) continue;
        const bpId = bpIds[0]!;
        const outputNum = typeof rec.num === "number" && rec.num > 0 ? rec.num : 1;
        recipeNumByCanonicalBpId.set(bpId, outputNum);

        const resIds = lookupSinglePathInCatalog(rec.resultType);
        const candidateResultNames = new Set<string>();
        const locRes = localizedNameByPath.get(rec.resultType);
        if (locRes && !GENERIC_COMPONENT_SLOTS[normKey(locRes)]) {
            candidateResultNames.add(locRes);
        }
        if (resIds.length === 1) {
            const catRes = catalog.recordsById[resIds[0]! as CatalogId]?.displayName?.trim();
            if (catRes && !catRes.startsWith("Untranslated ") && !GENERIC_COMPONENT_SLOTS[normKey(catRes)]) {
                candidateResultNames.add(catRes);
            }
        }
        const dagRes = derivedComponentNameByPath.get(rec.resultType);
        if (dagRes) candidateResultNames.add(dagRes);

        for (const rName of candidateResultNames) {
            if (/\bblueprint$/i.test(rName)) continue;
            if (/ConvertBlueprint$/i.test(bpPath)) continue;
            addRecipeBpAlias(`${rName} Blueprint`, bpId);
            if (outputNum > 1) {
                addRecipeBpAlias(`${rName} x${outputNum} Blueprint`, bpId);
                addRecipeBpAlias(`${outputNum}x ${rName} Blueprint`, bpId);
                addRecipeBpAlias(`${rName} Blueprint (x${outputNum})`, bpId);
            }
        }
    }

    const boosterPackByLabel = new Map<string, string[]>();
    for (const [packPath, pack] of Object.entries(exportBoosterPacks)) {
        const locName = resolveDictString(pack.name, dict);
        const ids = resolveBoosterPackPath(packPath);
        if (!ids || ids.length < 2) continue;
        if (locName && !["Relic", "Riven", "Mod Fuser"].includes(locName)) {
            const k = normKey(locName);
            const existing = boosterPackByLabel.get(k) ?? [];
            boosterPackByLabel.set(k, [...new Set([...existing, ...ids])].sort());
        }
        if (packPath.endsWith("/RandomSyndicateProjectionPack")) {
            boosterPackByLabel.set("relic pack", ids);
            boosterPackByLabel.set("syndicate relic pack", ids);
            boosterPackByLabel.set("relic pack (3 x random void relics)", ids);
            boosterPackByLabel.set("syndicate relic pack (3 x random void relics)", ids);
        }
    }

    const narrowCandidates = (
        label: string,
        candidates: string[],
        options?: {
            batchRecipeQuantity?: number;
            vendorAnnotation?: string;
            sourceKey?: string;
            officialRow?: OfficialRow;
            preferredNamespace?: "mods" | "items";
        },
    ): { narrowed: string[]; multiVariantExplicit?: boolean; note?: string } => {
        let current = [...new Set(candidates)];
        if (current.length <= 1) return { narrowed: current };

        // 1. Filter by batchRecipeQuantity when explicitly specified (e.g. X10 / x20 / 100x Blueprint)
        if (options?.batchRecipeQuantity !== undefined) {
            const matchingBatch = current.filter(
                (id) => recipeNumByCanonicalBpId.get(id) === options.batchRecipeQuantity,
            );
            if (matchingBatch.length >= 1 && matchingBatch.length < current.length) {
                current = matchingBatch;
                if (current.length === 1) {
                    return {
                        narrowed: current,
                        note: `Disambiguated blueprint by batch output quantity (${options.batchRecipeQuantity}).`,
                    };
                }
            }
        }

        // 2. Vendor/Syndicate contextual disambiguations (e.g. Faction 10x Restore Blueprints, Hai-Luk Cetus trophies, Nightwave Statless helmets)
        if (options?.sourceKey && FACTION_SYNDICATE_KEYS[options.sourceKey]) {
            const tenPackRestore = current.filter((id) => id.includes("/SyndicateTeam") && id.endsWith("TenPackBlueprint"));
            if (tenPackRestore.length === 1) {
                return { narrowed: tenPackRestore, note: "Disambiguated faction syndicate 10x Squad Restore blueprint." };
            }
        }
        if (
            options?.vendorAnnotation &&
            /^hai-luk$/i.test(options.vendorAnnotation)
        ) {
            const cetusOnly = current.filter((id) => id.includes("/Eidolon/"));
            if (cetusOnly.length === 1) {
                return { narrowed: cetusOnly, note: "Disambiguated Cetus (Hai-Luk) trophy blueprint." };
            }
        }
        if (options?.sourceKey && /nightwave/.test(options.sourceKey)) {
            const statlessHelmet = current.filter((id) => !id.includes("/Conversion"));
            if (statlessHelmet.length === 1) {
                return { narrowed: statlessHelmet, note: "Selected Nightwave statless alternate helmet blueprint over legacy Arcane conversion." };
            }
        }

        // 3. Official drop row verified overrides
        if (options?.officialRow) {
            const officialOverride = resolveVerifiedOfficialIdentity(label, options.officialRow, current);
            if (officialOverride) {
                return { narrowed: [officialOverride.id], note: `Disambiguated via ${officialOverride.evidence.dataset}.` };
            }
        }

        // 4. Standard mod disambiguation via Overframe & Wiki Module:Mods/data
        const stdMod = resolveVerifiedStandardModIdentity(label, current);
        if (stdMod) {
            return { narrowed: [stdMod.id], note: "Disambiguated standard mod from Beginner/Expert internal variants." };
        }
        const namedMod = resolveNamedModIdentity(label, current, namedMods);
        if (namedMod) {
            return { narrowed: [namedMod.id], note: "Disambiguated exact mod path via Overframe mod catalog." };
        }

        // 5. Exclude Beginner/Intermediate/Expert/AugmentCardBase mod copies when standard mod path exists
        if (!/\b(?:flawed|beginner|damaged|expert|intermediate)\b/i.test(label)) {
            const nonTieredMods = current.filter(
                (id) =>
                    !id.startsWith("mods:") ||
                    (!/\/(?:Beginner|Intermediate|Expert)\//.test(id) && !id.endsWith("AugmentCardBase")),
            );
            if (nonTieredMods.length === 1) {
                return {
                    narrowed: nonTieredMods,
                    note: "Excluded internal Beginner/Intermediate/Expert/AugmentCardBase mod variants.",
                };
            }
        }

        // 6. Exclude Focus Lens ConvertBlueprint when standard Blueprint is present
        const nonConvertLens = current.filter((id) => !id.endsWith("ConvertBlueprint"));
        if (nonConvertLens.length === 1) {
            return { narrowed: nonConvertLens, note: "Selected primary Lens Blueprint over conversion recipe." };
        }

        // 7. Exclude BaseSuit / Unlock*Anims internal records
        const nonInternalDuplicate = current.filter(
            (id) => !/BaseSuit$|\/Unlock[A-Za-z]+(?:Agile|Noble)$/.test(id),
        );
        if (nonInternalDuplicate.length === 1) {
            return { narrowed: nonInternalDuplicate, note: "Excluded internal BaseSuit/UnlockAnims duplicate." };
        }

        // 8. Exclude StoreItems wrapper duplicates if canonical non-StoreItems path is present
        const nonStoreWrapper = current.filter(
            (id) => !id.includes(":/Lotus/StoreItems/") && !id.includes(":/Lotus/Types/StoreItems/"),
        );
        if (nonStoreWrapper.length === 1) {
            return { narrowed: nonStoreWrapper, note: "Selected non-StoreItems canonical record." };
        }

        // 9. Preferred namespace hint (e.g. ModByAvatar -> mods:)
        if (options?.preferredNamespace) {
            const nsFiltered = current.filter((id) => id.startsWith(`${options.preferredNamespace}:`));
            if (nsFiltered.length === 1) {
                return { narrowed: nsFiltered, note: `Selected ${options.preferredNamespace}: namespace record.` };
            }
        }

        // 10. Veiled Riven Mod families (`Lotus*RandomModRare` + `Raw*RandomMod` in rivens:/mods:)
        if (/\briven mod$/i.test(label)) {
            const rivenOnly = current.filter((id) => id.includes("/Upgrades/Mods/Randomized/"));
            if (rivenOnly.length >= 2) {
                return {
                    narrowed: rivenOnly.sort(),
                    multiVariantExplicit: true,
                    note: "Veiled Riven Mod family spans explicit veiled/raw randomized Riven catalog variants.",
                };
            }
        }

        return { narrowed: current.sort() };
    };

    const resolveRelicLabel = (label: string): string[] | null => {
        const m = label
            .trim()
            .match(/^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)\s+Relic(?:\s*\((Intact|Exceptional|Flawless|Radiant)\))?$/i);
        if (!m) return null;
        const tier = m[1]!;
        const code = m[2]!;
        const ref = m[3] ? m[3] : "Intact";
        if (normKey(code) === "eterna") {
            return [...(aliasIndex.get("requiem eterna relic") ?? [])];
        }
        const lookupKey = normKey(`${tier} ${code} ${ref}`);
        const hits = [...(aliasIndex.get(lookupKey) ?? [])];
        return hits.length > 0 ? hits : null;
    };

    const classifyUnmatchedLabel = (
        rawLabel: string,
        baseLabel: string,
    ): {
        reason: UnmatchedReason;
        currencyId?: string;
        note: string;
    } => {
        if (/^endo$/i.test(baseLabel)) {
            return {
                reason: "currency_endo",
                currencyId: "currency:endo",
                note: "Endo is an account currency rather than a FULL_CATALOG item record.",
            };
        }
        if (/^(?:credits|bits|h[oö]llars)(?:\s+cache)?$/i.test(baseLabel)) {
            return {
                reason: "currency_credits",
                currencyId: "currency:credits",
                note: "Credits/Bits/Höllars cache is an account currency payout rather than a FULL_CATALOG item record.",
            };
        }
        if (/\b(?:ducats|standing|intrinsics|focus|nightwave cred)\b/i.test(baseLabel)) {
            return {
                reason: "currency_standing_or_other",
                currencyId: `currency:${slugToken(baseLabel)}`,
                note: `Currency or standing reward (${rawLabel}) is tracked outside FULL_CATALOG item records.`,
            };
        }
        if (/^region resource$/i.test(baseLabel)) {
            return {
                reason: "placeholder_regional_pool",
                note: "DE placeholder row representing the active planet/region's regional resource drop pool.",
            };
        }
        if (
            /^(?:powercell|gas can|encrypted journal fragment|zanuka hunter beacon|grustrag three beacon|stalker beacon|lohk embrace|universal medallion|ayatan amber star|ayatan cyan star)$/i.test(
                baseLabel,
            ) ||
            /\b(?:somachord|frame fighter|kuria|cephalon fragment|partnership fragment|thousand-year fish)\b/i.test(baseLabel)
        ) {
            return {
                reason: "mission_only_pickup_or_lore",
                note: `Mission pickup, scan, or lore object (${rawLabel}) has no standalone FULL_CATALOG record.`,
            };
        }
        if (/\b(?:ancient fusion core|void key|tower [i1-4]|raid|trial|arcane helmet)\b/i.test(baseLabel)) {
            return {
                reason: "retired_or_historical_entry",
                note: `Retired or historical Warframe reward (${rawLabel}) absent from current FULL_CATALOG.`,
            };
        }
        return {
            reason: "missing_catalog_entry",
            note: `No matching record found in FULL_CATALOG for "${rawLabel}" (normalized "${baseLabel}").`,
        };
    };

    const resolveLabel: CatalogResolverContext["resolveLabel"] = (rawLabel, options) => {
        const parsed = parseRewardQuantity(rawLabel, options?.notes);
        const candidatesToTry: string[] = [parsed.baseLabel];
        if (parsed.vendorAnnotation) {
            const stripped = parsed.baseLabel.replace(/\s*\([^()]+\)\s*$/, "").trim();
            if (stripped && !candidatesToTry.includes(stripped)) {
                candidatesToTry.push(stripped);
            }
        }
        const camelSpaced = candidatesToTry[candidatesToTry.length - 1]!.replace(/([a-z])([A-Z])/g, "$1 $2");
        if (camelSpaced && !candidatesToTry.includes(camelSpaced)) {
            candidatesToTry.push(camelSpaced);
        }

        for (const candidateLabel of candidatesToTry) {
            const normalized = normKey(candidateLabel);

            const packHits = boosterPackByLabel.get(normalized);
            if (packHits && packHits.length >= 2) {
                return {
                    parsed,
                    resolution: {
                        resolutionStatus: "resolved_multi_variant_explicit",
                        canonicalId: null,
                        candidateIds: packHits,
                        resolutionNote: `Explicit multi-variant pack "${candidateLabel}" resolved to ${packHits.length} ExportBoosterPacks components.`,
                    },
                };
            }

            const relicHits = resolveRelicLabel(candidateLabel);
            if (relicHits) {
                const narrowedRelics = [...new Set(relicHits.map(toCanonicalId))];
                if (narrowedRelics.length === 1) {
                    return {
                        parsed,
                        resolution: {
                            resolutionStatus: "resolved_exact",
                            canonicalId: narrowedRelics[0]!,
                            candidateIds: narrowedRelics,
                            resolutionNote: `Resolved relic label "${candidateLabel}" to ${narrowedRelics[0]!}.`,
                        },
                    };
                }
                return {
                    parsed,
                    resolution: {
                        resolutionStatus: "ambiguous_candidates",
                        canonicalId: null,
                        candidateIds: narrowedRelics.sort(),
                        resolutionNote: `Relic label "${candidateLabel}" matched multiple catalog IDs.`,
                    },
                };
            }

            const exactBpHits = exactRecipeBpAliasIndex.get(normalized);
            const rawHits = exactBpHits?.size ? [...exactBpHits] : [...(aliasIndex.get(normalized) ?? [])];
            if (rawHits.length === 0) continue;

            const { narrowed, multiVariantExplicit, note } = narrowCandidates(candidateLabel, rawHits, {
                batchRecipeQuantity: parsed.batchRecipeQuantity,
                vendorAnnotation: parsed.vendorAnnotation,
                sourceKey: options?.sourceKey,
                officialRow: options?.officialRow,
                preferredNamespace: options?.preferredNamespace,
            });

            if (narrowed.length === 1) {
                return {
                    parsed,
                    resolution: {
                        resolutionStatus: "resolved_exact",
                        canonicalId: narrowed[0]!,
                        candidateIds: narrowed,
                        resolutionNote: note ?? `Exact label match on "${candidateLabel}".`,
                    },
                };
            }
            if (multiVariantExplicit && narrowed.length >= 2) {
                return {
                    parsed,
                    resolution: {
                        resolutionStatus: "resolved_multi_variant_explicit",
                        canonicalId: null,
                        candidateIds: narrowed,
                        resolutionNote: note ?? `Resolved explicit multi-variant reward "${candidateLabel}".`,
                    },
                };
            }
            return {
                parsed,
                resolution: {
                    resolutionStatus: "ambiguous_candidates",
                    canonicalId: null,
                    candidateIds: narrowed,
                    resolutionNote: `Ambiguous label "${candidateLabel}" matched ${narrowed.length} distinct catalog candidates.`,
                },
            };
        }

        const unmatched = classifyUnmatchedLabel(rawLabel, parsed.baseLabel);
        return {
            parsed,
            resolution: {
                resolutionStatus: "unmatched_label",
                canonicalId: null,
                candidateIds: [],
                ...(unmatched.currencyId ? { currencyId: unmatched.currencyId } : {}),
                resolutionNote: unmatched.note,
                unmatchedReason: unmatched.reason,
            },
        };
    };

    const syndicateSubVendorByPath = new Map<string, { syndicateId: string; vendorSubId: string; vendorName: string }>();
    for (const synd of syndicateVendorCatalog) {
        for (const vendor of synd.vendors ?? []) {
            for (const offering of vendor.offerings) {
                const resolvedId =
                    offering.catalogId ??
                    resolveLabel(offering.name, { notes: offering.notes, sourceKey: synd.id }).resolution.canonicalId;
                if (!resolvedId) continue;
                const rec = catalog.recordsById[resolvedId as CatalogId];
                if (rec?.path) {
                    syndicateSubVendorByPath.set(`${synd.id}::${rec.path}`, {
                        syndicateId: synd.id,
                        vendorSubId: vendor.id,
                        vendorName: vendor.name,
                    });
                }
            }
        }
    }

    return {
        catalog,
        toCanonicalId,
        resolvePath,
        resolveLabel,
        recipeNumByCanonicalBpId,
        syndicateSubVendorByPath,
    };
}

/**
 * Assigns exact `slotIndex` and `slotCount` within each `(dataset, poolKey, rawRewardNorm)` group
 * without ever collapsing or discarding repeated slots.
 */
export function assignExactSlotMultiplicity(occurrences: IndependentOpportunityOccurrence[]): void {
    const groups = new Map<string, IndependentOpportunityOccurrence[]>();
    for (const occ of occurrences) {
        const key = `${occ.dataset}|${occ.poolKey}|${normKey(occ.rawReward)}`;
        const list = groups.get(key);
        if (list) {
            list.push(occ);
        } else {
            groups.set(key, [occ]);
        }
    }
    for (const list of groups.values()) {
        const count = list.length;
        for (let i = 0; i < count; i++) {
            list[i]!.slotIndex = i;
            list[i]!.slotCount = count;
        }
    }
}

export function enumerateOfficialDropTableOccurrences(params: {
    rows: readonly OfficialRow[];
    sigilByAvatarRaw?: SigilByAvatarFile;
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { sigilByAvatarRaw, resolver } = params;
    const normalizedRows = normalizeOfficialMissionRows([...params.rows]);
    const out: IndependentOpportunityOccurrence[] = [];
    let hasSigilSection = false;

    for (let rowIndex = 0; rowIndex < normalizedRows.length; rowIndex++) {
        const row = normalizedRows[rowIndex]!;
        const section = OFFICIAL_SECTION_MAP[row.section] ?? row.section;
        if (section === "SigilByAvatar") hasSigilSection = true;
        const preferredNamespace = section === "ModByAvatar" ? "mods" : undefined;
        const { parsed, resolution } = resolver.resolveLabel(row.label, {
            officialRow: row,
            preferredNamespace,
            sourceKey: row.sourceId,
        });

        const hasTrigger = row.trigger !== undefined && row.trigger !== null;
        const chanceSemantics: ChanceSemantics = hasTrigger ? "enemy_trigger_x_conditional_slot" : "table_slot";
        const effectiveChance = hasTrigger ? Number((row.trigger! * row.chance).toPrecision(12)) : row.chance;
        const poolKey = JSON.stringify([
            section,
            row.sourceId,
            row.gameMode ?? null,
            row.isEvent ?? false,
            row.rotation ?? null,
            row.stage ?? null,
            row.refinement ?? null,
            row.tableFingerprint ?? null,
        ]);

        out.push({
            occurrenceId: `official:${section}:${rowIndex}`,
            dataset: "official_drop_tables",
            section,
            rawSection: row.section,
            rowIndex,
            sourceId: row.sourceId,
            rawReward: row.label,
            parsed,
            ...(row.rotation ? { rotation: row.rotation } : {}),
            ...(row.stage ? { stage: row.stage } : {}),
            ...(row.gameMode ? { gameMode: row.gameMode } : {}),
            ...(row.isEvent !== undefined ? { isEvent: row.isEvent } : {}),
            ...(row.refinement ? { refinement: row.refinement } : {}),
            ...(row.tableFingerprint ? { tableFingerprint: row.tableFingerprint } : {}),
            chance: row.chance,
            ...(hasTrigger ? { triggerChance: row.trigger } : {}),
            effectiveChance,
            chanceSemantics,
            poolKey,
            slotIndex: 0,
            slotCount: 1,
            ...resolution,
        });
    }

    if (!hasSigilSection && Array.isArray(sigilByAvatarRaw?.sigilByAvatar)) {
        let sigilRowIndex = 0;
        for (const avatarEntry of sigilByAvatarRaw.sigilByAvatar) {
            if (!avatarEntry || typeof avatarEntry.source !== "string" || !Array.isArray(avatarEntry.items)) {
                continue;
            }
            const sourceName = avatarEntry.source.trim();
            const sourceId = `data:sigilbyavatar/${slugToken(sourceName)}`;
            const rawTrigger =
                typeof avatarEntry.sigilDropChance === "number" ? avatarEntry.sigilDropChance / 100 : 1;
            const poolKey = JSON.stringify([
                "SigilByAvatar",
                sourceId,
                null,
                false,
                null,
                null,
                null,
                typeof avatarEntry._id === "string" ? avatarEntry._id : null,
            ]);
            for (const itemRow of avatarEntry.items) {
                if (!itemRow || typeof itemRow.item !== "string" || typeof itemRow.chance !== "number") {
                    continue;
                }
                const condChance = itemRow.chance / 100;
                const { parsed, resolution } = resolver.resolveLabel(itemRow.item, { sourceKey: sourceId });
                out.push({
                    occurrenceId: `official:SigilByAvatar:${sigilRowIndex}`,
                    dataset: "official_drop_tables",
                    section: "SigilByAvatar",
                    rawSection: "Sigil Drops by Source",
                    rowIndex: sigilRowIndex,
                    sourceId,
                    sourceLabel: sourceName,
                    rawReward: itemRow.item,
                    parsed,
                    chance: condChance,
                    triggerChance: rawTrigger,
                    effectiveChance: Number((rawTrigger * condChance).toPrecision(12)),
                    chanceSemantics: "enemy_trigger_x_conditional_slot",
                    poolKey,
                    slotIndex: 0,
                    slotCount: 1,
                    ...resolution,
                });
                sigilRowIndex++;
            }
        }
    }

    assignExactSlotMultiplicity(out);
    return out;
}

function enumerateExportRegionsOccurrences(params: {
    exportRegions: Readonly<Record<string, ExportRegionEntry>>;
    dict: Readonly<Record<string, string>>;
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { exportRegions, dict, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    let rowIndex = 0;

    for (const [nodeTag, rawNode] of Object.entries(exportRegions)) {
        if (!rawNode) continue;
        const nodeName = resolveDictString(rawNode.name, dict) ?? nodeTag;
        const systemName = resolveDictString(rawNode.systemName, dict) ?? String(rawNode.systemName ?? "");
        const sourceLabel = systemName ? `${systemName} / ${nodeName}` : nodeName;
        const isJunction = rawNode.nodeType === 7 || rawNode.missionType === "MT_JUNCTION";
        const isArena = rawNode.missionType === "MT_ARENA";

        let parsedFee: OccurrenceEntryFee | null = null;
        if (
            rawNode.miscItemFee &&
            typeof rawNode.miscItemFee.ItemType === "string" &&
            typeof rawNode.miscItemFee.ItemCount === "number"
        ) {
            const feePath = rawNode.miscItemFee.ItemType;
            const feeRes = resolver.resolvePath(feePath);
            parsedFee = {
                itemPath: feePath,
                canonicalItemId: feeRes.canonicalId,
                count: rawNode.miscItemFee.ItemCount,
                consumed: !isArena,
            };

            const { primaryUnwrapped } = unwrapStoreItemPaths(feePath);
            out.push({
                occurrenceId: `export-regions:fee:${nodeTag}:${rowIndex}`,
                dataset: "public_export_regions",
                section: "RegionMiscItemFees",
                rawSection: "ExportRegions.json#miscItemFee",
                rowIndex: rowIndex++,
                sourceId: nodeTag,
                sourceLabel,
                ...(typeof rawNode.missionType === "string" ? { gameMode: rawNode.missionType } : {}),
                rawReward: feePath,
                unwrappedPath: primaryUnwrapped,
                parsed: { quantity: rawNode.miscItemFee.ItemCount, baseLabel: nodeName },
                chance: null,
                chanceSemantics: "entry_fee_gate",
                poolKey: JSON.stringify(["RegionMiscItemFees", nodeTag]),
                slotIndex: 0,
                slotCount: 1,
                entryFee: parsedFee,
                ...feeRes,
            });
        }

        const mr = rawNode.missionReward;
        if (!mr) continue;
        const rewardSection = isJunction ? "JunctionRewards" : "RegionMissionRewards";

        if (Array.isArray(mr.items)) {
            for (const rawItemPath of mr.items) {
                if (typeof rawItemPath !== "string") continue;
                const { primaryUnwrapped } = unwrapStoreItemPaths(rawItemPath);
                const res = resolver.resolvePath(rawItemPath);
                out.push({
                    occurrenceId: `export-regions:${rewardSection}:${nodeTag}:item:${rowIndex}`,
                    dataset: "public_export_regions",
                    section: rewardSection,
                    rawSection: "ExportRegions.json#missionReward.items",
                    rowIndex: rowIndex++,
                    sourceId: nodeTag,
                    sourceLabel,
                    ...(typeof rawNode.missionType === "string" ? { gameMode: rawNode.missionType } : {}),
                    rawReward: rawItemPath,
                    unwrappedPath: primaryUnwrapped,
                    parsed: { quantity: 1, baseLabel: primaryUnwrapped },
                    chance: 1,
                    effectiveChance: 1,
                    chanceSemantics: "deterministic",
                    poolKey: JSON.stringify([rewardSection, nodeTag, "items"]),
                    slotIndex: 0,
                    slotCount: 1,
                    ...(parsedFee ? { entryFee: parsedFee } : {}),
                    ...res,
                });
            }
        }

        if (Array.isArray(mr.countedItems)) {
            for (const ci of mr.countedItems) {
                if (!ci || typeof ci.ItemType !== "string" || typeof ci.ItemCount !== "number") continue;
                const { primaryUnwrapped } = unwrapStoreItemPaths(ci.ItemType);
                const res = resolver.resolvePath(ci.ItemType);
                const effectiveEntryFee: OccurrenceEntryFee | null =
                    parsedFee ??
                    (isArena
                        ? {
                              itemPath: ci.ItemType,
                              canonicalItemId: res.canonicalId,
                              count: 0,
                              consumed: false,
                          }
                        : null);
                out.push({
                    occurrenceId: `export-regions:${rewardSection}:${nodeTag}:counted:${rowIndex}`,
                    dataset: "public_export_regions",
                    section: rewardSection,
                    rawSection: "ExportRegions.json#missionReward.countedItems",
                    rowIndex: rowIndex++,
                    sourceId: nodeTag,
                    sourceLabel,
                    ...(typeof rawNode.missionType === "string" ? { gameMode: rawNode.missionType } : {}),
                    rawReward: ci.ItemType,
                    unwrappedPath: primaryUnwrapped,
                    parsed: { quantity: ci.ItemCount, baseLabel: primaryUnwrapped },
                    chance: 1,
                    effectiveChance: 1,
                    chanceSemantics: "deterministic",
                    poolKey: JSON.stringify([rewardSection, nodeTag, "countedItems"]),
                    slotIndex: 0,
                    slotCount: 1,
                    entryFee: effectiveEntryFee,
                    ...res,
                });
            }
        }

        if (typeof mr.credits === "number" && mr.credits > 0) {
            out.push({
                occurrenceId: `export-regions:${rewardSection}:${nodeTag}:credits:${rowIndex}`,
                dataset: "public_export_regions",
                section: rewardSection,
                rawSection: "ExportRegions.json#missionReward.credits",
                rowIndex: rowIndex++,
                sourceId: nodeTag,
                sourceLabel,
                ...(typeof rawNode.missionType === "string" ? { gameMode: rawNode.missionType } : {}),
                rawReward: `${mr.credits} Credits`,
                parsed: { quantity: mr.credits, baseLabel: "Credits" },
                chance: 1,
                effectiveChance: 1,
                chanceSemantics: "deterministic",
                poolKey: JSON.stringify([rewardSection, nodeTag, "credits"]),
                slotIndex: 0,
                slotCount: 1,
                ...(parsedFee ? { entryFee: parsedFee } : {}),
                resolutionStatus: "unmatched_label",
                canonicalId: null,
                candidateIds: [],
                currencyId: "currency:credits",
                resolutionNote: "Deterministic mission/junction Credits payout.",
                unmatchedReason: "currency_credits",
            });
        }
    }

    assignExactSlotMultiplicity(out);
    return out;
}

function enumerateExportSyndicatesOccurrences(params: {
    exportSyndicates: Readonly<Record<string, ExportSyndicateEntry>>;
    exportVendors: Readonly<Record<string, ExportVendorManifest>> | null;
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>;
    dict: Readonly<Record<string, string>>;
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { exportSyndicates, exportVendors, exportRecipes, dict, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    let rowIndex = 0;

    for (const [syndTag, rawSynd] of Object.entries(exportSyndicates)) {
        if (!rawSynd) continue;
        const syndName = resolveDictString(rawSynd.name, dict) ?? syndTag;
        const mappedSyndId = SYNDICATE_TAG_TO_ID[syndTag];

        if (typeof rawSynd.initiationReward === "string" && rawSynd.initiationReward.trim()) {
            const rawPath = rawSynd.initiationReward.trim();
            const { primaryUnwrapped } = unwrapStoreItemPaths(rawPath);
            const res = resolver.resolvePath(rawPath);
            out.push({
                occurrenceId: `export-syndicates:init:${syndTag}:${rowIndex}`,
                dataset: "public_export_syndicates",
                section: "SyndicateInitiationRewards",
                rawSection: "ExportSyndicates.json#initiationReward",
                rowIndex: rowIndex++,
                sourceId: syndTag,
                sourceLabel: syndName,
                rawReward: rawPath,
                unwrappedPath: primaryUnwrapped,
                parsed: { quantity: 1, baseLabel: primaryUnwrapped },
                chance: 1,
                effectiveChance: 1,
                chanceSemantics: "deterministic",
                poolKey: JSON.stringify(["SyndicateInitiationRewards", syndTag]),
                slotIndex: 0,
                slotCount: 1,
                standingCost: 0,
                rankRequired: 0,
                ...res,
            });
        }

        if (!Array.isArray(rawSynd.favours)) continue;
        for (const fav of rawSynd.favours) {
            if (!fav || typeof fav.storeItem !== "string") continue;
            const rawPath = fav.storeItem;
            const { primaryUnwrapped: rawUnwrapped } = unwrapStoreItemPaths(rawPath);
            const candidateBpPath = /^\/Lotus\/Types\/Recipes\/WarframeRecipes\/.+Component$/.test(rawUnwrapped)
                ? rawUnwrapped.replace(/Component$/, "Blueprint")
                : null;
            const primaryUnwrapped =
                candidateBpPath && exportRecipes[candidateBpPath]?.resultType === rawUnwrapped
                    ? candidateBpPath
                    : rawUnwrapped;
            const res = resolver.resolvePath(primaryUnwrapped);
            const standingCost = typeof fav.standingCost === "number" ? fav.standingCost : 0;
            const creditsCost = typeof fav.creditsCost === "number" ? fav.creditsCost : 0;
            const requiredLevel = typeof fav.requiredLevel === "number" ? fav.requiredLevel : 0;
            const rankUpReward = Boolean(fav.rankUpReward);

            const canonicalRec = res.canonicalId
                ? resolver.catalog.recordsById[res.canonicalId as CatalogId]
                : undefined;
            const subVendor =
                mappedSyndId && canonicalRec?.path
                    ? resolver.syndicateSubVendorByPath.get(`${mappedSyndId}::${canonicalRec.path}`)
                    : undefined;
            const effectiveLabel = subVendor ? `${syndName} (${subVendor.vendorName})` : syndName;

            const costs: OccurrenceCost[] = [];
            if (standingCost > 0) {
                costs.push({
                    kind: "standing",
                    currencyOrItemId: `currency:standing/${slugToken(syndName)}`,
                    rawLabel: `${syndName} Standing`,
                    amount: standingCost,
                    consumed: true,
                });
            }
            if (creditsCost > 0) {
                costs.push({
                    kind: "credits",
                    currencyOrItemId: "currency:credits",
                    rawLabel: "Credits",
                    amount: creditsCost,
                    consumed: true,
                });
            }

            const batchQty = res.canonicalId ? resolver.recipeNumByCanonicalBpId.get(res.canonicalId) : undefined;
            out.push({
                occurrenceId: `export-syndicates:favour:${syndTag}:${rowIndex}`,
                dataset: "public_export_syndicates",
                section: "SyndicateFavours",
                rawSection: "ExportSyndicates.json#favours",
                rowIndex: rowIndex++,
                sourceId: syndTag,
                sourceLabel: effectiveLabel,
                ...(subVendor ? { vendorSubId: subVendor.vendorSubId } : {}),
                rawReward: rawPath,
                unwrappedPath: primaryUnwrapped,
                parsed: {
                    quantity: 1,
                    baseLabel: primaryUnwrapped,
                    ...(batchQty && batchQty > 1 ? { batchRecipeQuantity: batchQty } : {}),
                },
                chance: null,
                chanceSemantics: "vendor_offer",
                poolKey: JSON.stringify(["SyndicateFavours", syndTag, requiredLevel]),
                slotIndex: 0,
                slotCount: 1,
                standingCost,
                rankRequired: requiredLevel,
                rankUpReward,
                costs,
                ...res,
            });
        }
    }

    if (exportVendors) {
        for (const [manifestPath, rawManifest] of Object.entries(exportVendors)) {
            if (!rawManifest || !Array.isArray(rawManifest.items)) continue;
            for (const item of rawManifest.items) {
                if (!item || typeof item.storeItem !== "string") continue;
                const rawPath = item.storeItem;
                const { primaryUnwrapped } = unwrapStoreItemPaths(rawPath);
                const res = resolver.resolvePath(rawPath);
                const qty = typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : 1;
                const costs: OccurrenceCost[] = [];
                if (Array.isArray(item.itemPrices)) {
                    for (const ip of item.itemPrices) {
                        if (!ip || typeof ip.ItemType !== "string" || typeof ip.ItemCount !== "number") continue;
                        const ipRes = resolver.resolvePath(ip.ItemType);
                        costs.push({
                            kind: "item",
                            currencyOrItemId: ipRes.canonicalId,
                            rawLabel: ip.ItemType,
                            amount: ip.ItemCount,
                            consumed: true,
                        });
                    }
                }
                out.push({
                    occurrenceId: `export-vendors:${manifestPath}:${rowIndex}`,
                    dataset: "public_export_syndicates",
                    section: "ExportVendorManifests",
                    rawSection: "ExportVendors.json#items",
                    rowIndex: rowIndex++,
                    sourceId: manifestPath,
                    rawReward: rawPath,
                    unwrappedPath: primaryUnwrapped,
                    parsed: { quantity: qty, baseLabel: primaryUnwrapped },
                    chance: typeof item.probability === "number" ? item.probability : null,
                    chanceSemantics: "vendor_offer",
                    poolKey: JSON.stringify(["ExportVendorManifests", manifestPath]),
                    slotIndex: 0,
                    slotCount: 1,
                    costs,
                    ...res,
                });
            }
        }
    }

    assignExactSlotMultiplicity(out);
    return out;
}

function enumerateExportRecipesOccurrences(params: {
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>;
    overframeItems: Readonly<Record<string, OverframeItemRecord>>;
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { exportRecipes, overframeItems, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    let rowIndex = 0;

    for (const [blueprintPath, rec] of Object.entries(exportRecipes)) {
        if (!rec.resultType) continue;
        const bpRes = resolver.resolvePath(blueprintPath);
        const resultRes = resolver.resolvePath(rec.resultType);
        const outputCount = typeof rec.num === "number" && rec.num > 0 ? rec.num : 1;
        const buildPrice = typeof rec.buildPrice === "number" ? rec.buildPrice : 0;
        const buildTimeSeconds = typeof rec.buildTime === "number" ? rec.buildTime : 0;
        const consumeOnUse = Boolean(rec.consumeOnUse);

        const overframeResearch = overframeItems[blueprintPath]?.data?.ResearchIngredients;
        const hasResearchIngredients = Array.isArray(overframeResearch) && overframeResearch.length > 0;
        const clanTechMatch = blueprintPath.match(/\/ClanTech\/([^/]+)\//)?.[1];
        const isClanResearch = Boolean(rec.excludeFromMarket) && Boolean(clanTechMatch || hasResearchIngredients);
        const clanLabSourceId = isClanResearch
            ? (clanTechMatch && DOJO_LAB_SOURCES[clanTechMatch]) || "data:dojo/research"
            : undefined;

        const ingredients = (rec.ingredients ?? [])
            .filter((ing): ing is { ItemType: string; ItemCount: number } =>
                typeof ing?.ItemType === "string" && typeof ing?.ItemCount === "number",
            )
            .map((ing) => ({
                itemPath: ing.ItemType,
                canonicalId: resolver.resolvePath(ing.ItemType).canonicalId,
                count: ing.ItemCount,
            }));

        const secretIngredients = (rec.secretIngredients ?? [])
            .filter((ing): ing is { ItemType: string; ItemCount: number } =>
                typeof ing?.ItemType === "string" && typeof ing?.ItemCount === "number",
            )
            .map((ing) => ({
                itemPath: ing.ItemType,
                canonicalId: resolver.resolvePath(ing.ItemType).canonicalId,
                count: ing.ItemCount,
            }));

        const recipeMeta: OccurrenceRecipeMeta = {
            blueprintPath,
            blueprintCanonicalId: bpRes.canonicalId,
            resultPath: rec.resultType,
            outputCount,
            buildPrice,
            buildTimeSeconds,
            consumeOnUse,
            isClanResearch,
            ...(clanLabSourceId ? { clanLabSourceId } : {}),
            ingredients,
            ...(secretIngredients.length > 0 ? { secretIngredients } : {}),
        };

        const craftCosts: OccurrenceCost[] = [];
        if (buildPrice > 0) {
            craftCosts.push({
                kind: "credits",
                currencyOrItemId: "currency:credits",
                rawLabel: "Credits",
                amount: buildPrice,
                consumed: true,
            });
        }
        if (bpRes.canonicalId) {
            craftCosts.push({
                kind: "item",
                currencyOrItemId: bpRes.canonicalId,
                rawLabel: blueprintPath,
                amount: 1,
                consumed: consumeOnUse,
            });
        }
        for (const ing of ingredients) {
            craftCosts.push({
                kind: "item",
                currencyOrItemId: ing.canonicalId,
                rawLabel: ing.itemPath,
                amount: ing.count,
                consumed: true,
            });
        }

        const section = isClanResearch ? "ClanResearchRecipes" : "FoundryRecipes";
        out.push({
            occurrenceId: `export-recipes:craft:${blueprintPath}:${rowIndex}`,
            dataset: "public_export_recipes",
            section,
            rawSection: "ExportRecipes.json",
            rowIndex: rowIndex++,
            sourceId: blueprintPath,
            rawReward: rec.resultType,
            unwrappedPath: rec.resultType,
            parsed: { quantity: outputCount, baseLabel: rec.resultType },
            chance: 1,
            effectiveChance: 1,
            chanceSemantics: "recipe_craft",
            poolKey: JSON.stringify([section, blueprintPath]),
            slotIndex: 0,
            slotCount: 1,
            costs: craftCosts,
            recipeMeta,
            ...resultRes,
        });

        if (isClanResearch && clanLabSourceId) {
            out.push({
                occurrenceId: `export-recipes:dojo-bp:${blueprintPath}:${rowIndex}`,
                dataset: "public_export_recipes",
                section: "ClanDojoBlueprintReplication",
                rawSection: "ExportRecipes.json#ClanTech",
                rowIndex: rowIndex++,
                sourceId: clanLabSourceId,
                rawReward: blueprintPath,
                unwrappedPath: blueprintPath,
                parsed: {
                    quantity: 1,
                    baseLabel: blueprintPath,
                    ...(outputCount > 1 ? { batchRecipeQuantity: outputCount } : {}),
                },
                chance: null,
                chanceSemantics: "vendor_offer",
                poolKey: JSON.stringify(["ClanDojoBlueprintReplication", clanLabSourceId]),
                slotIndex: 0,
                slotCount: 1,
                recipeMeta,
                ...bpRes,
            });
        }
    }

    assignExactSlotMultiplicity(out);
    return out;
}

const RELIC_QUALITY_PROBS: Readonly<
    Record<
        string,
        { refinement: "intact" | "exceptional" | "flawless" | "radiant"; COMMON: number; UNCOMMON: number; RARE: number }
    >
> = {
    VPQ_BRONZE: { refinement: "intact", COMMON: 0.2533, UNCOMMON: 0.11, RARE: 0.02 },
    VPQ_SILVER: { refinement: "exceptional", COMMON: 0.2333, UNCOMMON: 0.13, RARE: 0.04 },
    VPQ_GOLD: { refinement: "flawless", COMMON: 0.2, UNCOMMON: 0.17, RARE: 0.06 },
    VPQ_PLATINUM: { refinement: "radiant", COMMON: 0.1667, UNCOMMON: 0.2, RARE: 0.1 },
};

function enumerateExportRelicsOccurrences(params: {
    exportRelics: Readonly<Record<string, ExportRelicDef>> | null;
    exportRewards: Readonly<Record<string, ExportRewardDeckSlot[][]>> | null;
    wfcdRelicsRaw: readonly WfcdRelicEntry[];
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { exportRelics, exportRewards, wfcdRelicsRaw, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    let rowIndex = 0;

    if (exportRelics && exportRewards) {
        for (const [relicPath, rawRelic] of Object.entries(exportRelics)) {
            if (!rawRelic || typeof rawRelic.rewardManifest !== "string") continue;
            const qualityKey = typeof rawRelic.quality === "string" ? rawRelic.quality : "VPQ_BRONZE";
            const tierProbs = RELIC_QUALITY_PROBS[qualityKey] ?? RELIC_QUALITY_PROBS.VPQ_BRONZE!;
            const era = typeof rawRelic.era === "string" ? rawRelic.era : "Void";
            const category = typeof rawRelic.category === "string" ? rawRelic.category : "";
            const relicLabel = `${era} ${category} (${tierProbs.refinement})`.trim();
            const deck = exportRewards[rawRelic.rewardManifest];
            const tiers = Array.isArray(deck) ? deck.flat() : [];
            const poolKey = JSON.stringify(["RelicManifests", relicPath, tierProbs.refinement]);

            for (const slot of tiers) {
                if (!slot || typeof slot.type !== "string") continue;
                const rarity = typeof slot.rarity === "string" ? slot.rarity.toUpperCase() : "COMMON";
                const slotChance =
                    tiers.length === 8
                        ? 0.095
                        : rarity === "RARE"
                          ? tierProbs.RARE
                          : rarity === "UNCOMMON"
                            ? tierProbs.UNCOMMON
                            : tierProbs.COMMON;
                const itemCount = typeof slot.itemCount === "number" && slot.itemCount > 0 ? slot.itemCount : 1;
                const { primaryUnwrapped } = unwrapStoreItemPaths(slot.type);
                const res = resolver.resolvePath(slot.type);

                out.push({
                    occurrenceId: `export-relics:${relicPath}:${rowIndex}`,
                    dataset: "public_export_relics",
                    section: "RelicManifests",
                    rawSection: "ExportRelics.json",
                    rowIndex: rowIndex++,
                    sourceId: relicPath,
                    sourceLabel: relicLabel,
                    refinement: tierProbs.refinement,
                    rawReward: slot.type,
                    unwrappedPath: primaryUnwrapped,
                    parsed: { quantity: itemCount, baseLabel: primaryUnwrapped },
                    chance: slotChance,
                    effectiveChance: slotChance,
                    chanceSemantics: "relic_refinement_slot",
                    poolKey,
                    slotIndex: 0,
                    slotCount: 1,
                    ...res,
                });
            }
        }
        assignExactSlotMultiplicity(out);
        return out;
    }

    for (const relic of wfcdRelicsRaw) {
        if (!relic || typeof relic.uniqueName !== "string" || !Array.isArray(relic.rewards)) continue;
        if (relic.rewards.length === 0) continue;
        const relicName = typeof relic.name === "string" ? relic.name.trim() : relic.uniqueName;
        const refMatch = relicName.match(/\b(Intact|Exceptional|Flawless|Radiant)$/i);
        const refinement = (refMatch ? refMatch[1]!.toLowerCase() : "intact") as
            | "intact"
            | "exceptional"
            | "flawless"
            | "radiant";
        const poolKey = JSON.stringify(["RelicManifests", relic.uniqueName, refinement]);

        for (const rewardSlot of relic.rewards) {
            if (!rewardSlot || typeof rewardSlot.chance !== "number" || !rewardSlot.item) {
                continue;
            }
            const itemObj = rewardSlot.item;
            const itemPath = typeof itemObj.uniqueName === "string" ? itemObj.uniqueName : null;
            const itemName = typeof itemObj.name === "string" ? itemObj.name : itemPath ?? "Unknown";
            const slotChance = Number((rewardSlot.chance / 100).toPrecision(12));

            let parsed: ParsedRewardQuantity;
            let res: CatalogResolutionResult;
            if (itemPath) {
                parsed = parseRewardQuantity(itemName);
                res = resolver.resolvePath(itemPath);
                if (res.resolutionStatus === "unmatched_label") {
                    const byLabel = resolver.resolveLabel(itemName);
                    parsed = byLabel.parsed;
                    res = byLabel.resolution;
                }
            } else {
                const byLabel = resolver.resolveLabel(itemName);
                parsed = byLabel.parsed;
                res = byLabel.resolution;
            }

            out.push({
                occurrenceId: `export-relics:${relic.uniqueName}:${rowIndex}`,
                dataset: "public_export_relics",
                section: "RelicManifests",
                rawSection: "Relics.json#ProjectionManifest",
                rowIndex: rowIndex++,
                sourceId: relic.uniqueName,
                sourceLabel: relicName,
                refinement,
                rawReward: itemPath ?? itemName,
                ...(itemPath ? { unwrappedPath: unwrapStoreItemPaths(itemPath).primaryUnwrapped } : {}),
                parsed,
                chance: slotChance,
                effectiveChance: slotChance,
                chanceSemantics: "relic_refinement_slot",
                poolKey,
                slotIndex: 0,
                slotCount: 1,
                ...res,
            });
        }
    }

    assignExactSlotMultiplicity(out);
    return out;
}

function enumeratePublicExportMarketOccurrences(params: {
    marketExportFiles: ReadonlyArray<{ file: string; map: Readonly<Record<string, PublicExportMarketRecord>> }>;
    exportBoosterPacks: Readonly<Record<string, ExportBoosterPackDef>>;
    wfcdAllRaw: readonly WfcdAllItemEntry[];
    dict: Readonly<Record<string, string>>;
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { marketExportFiles, exportBoosterPacks, wfcdAllRaw, dict, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    let rowIndex = 0;

    const seenMarketCredits = new Set<string>();
    const seenMarketPlat = new Set<string>();
    const seenPrimeDucats = new Set<string>();
    const excludedMarketPaths = new Set<string>();

    for (const { file, map } of marketExportFiles) {
        for (const [itemPath, rawRec] of Object.entries(map)) {
            if (!rawRec) continue;
            const excluded = Boolean(rawRec.excludeFromMarket);
            if (excluded) excludedMarketPaths.add(itemPath);
            const qty =
                typeof rawRec.purchaseQuantity === "number" && rawRec.purchaseQuantity > 0
                    ? rawRec.purchaseQuantity
                    : 1;
            const res = resolver.resolvePath(itemPath);
            const locName = resolveDictString(rawRec.name, dict) ?? itemPath;

            if (!excluded && typeof rawRec.creditsCost === "number" && rawRec.creditsCost > 0) {
                seenMarketCredits.add(itemPath);
                out.push({
                    occurrenceId: `export-market:credits:${file}:${rowIndex}`,
                    dataset: "public_export_market",
                    section: "MarketCredits",
                    rawSection: `${file}#creditsCost`,
                    rowIndex: rowIndex++,
                    sourceId: "data:market/credits",
                    sourceLabel: "In-Game Market (Credits)",
                    rawReward: itemPath,
                    unwrappedPath: itemPath,
                    parsed: { quantity: qty, baseLabel: locName },
                    chance: null,
                    chanceSemantics: "market_offer",
                    poolKey: JSON.stringify(["MarketCredits", file]),
                    slotIndex: 0,
                    slotCount: 1,
                    costs: [
                        {
                            kind: "credits",
                            currencyOrItemId: "currency:credits",
                            rawLabel: "Credits",
                            amount: rawRec.creditsCost,
                            consumed: true,
                        },
                    ],
                    ...res,
                });
            }

            if (!excluded && typeof rawRec.platinumCost === "number" && rawRec.platinumCost > 0) {
                seenMarketPlat.add(itemPath);
                out.push({
                    occurrenceId: `export-market:platinum:${file}:${rowIndex}`,
                    dataset: "public_export_market",
                    section: "MarketPlatinum",
                    rawSection: `${file}#platinumCost`,
                    rowIndex: rowIndex++,
                    sourceId: "data:market/platinum",
                    sourceLabel: "In-Game Market (Platinum)",
                    rawReward: itemPath,
                    unwrappedPath: itemPath,
                    parsed: { quantity: qty, baseLabel: locName },
                    chance: null,
                    chanceSemantics: "market_offer",
                    poolKey: JSON.stringify(["MarketPlatinum", file]),
                    slotIndex: 0,
                    slotCount: 1,
                    costs: [
                        {
                            kind: "platinum",
                            currencyOrItemId: "currency:platinum",
                            rawLabel: "Platinum",
                            amount: rawRec.platinumCost,
                            consumed: true,
                        },
                    ],
                    ...res,
                });
            }

            if (typeof rawRec.primeSellingPrice === "number" && rawRec.primeSellingPrice > 0) {
                seenPrimeDucats.add(itemPath);
                out.push({
                    occurrenceId: `export-market:ducats:${file}:${rowIndex}`,
                    dataset: "public_export_market",
                    section: "PrimeSellingDucats",
                    rawSection: `${file}#primeSellingPrice`,
                    rowIndex: rowIndex++,
                    sourceId: "data:kiosk/ducats",
                    sourceLabel: `Orokin Ducat Kiosk (${rawRec.primeSellingPrice} Ducats)`,
                    rawReward: itemPath,
                    unwrappedPath: itemPath,
                    parsed: { quantity: rawRec.primeSellingPrice, baseLabel: locName },
                    chance: null,
                    chanceSemantics: "market_offer",
                    poolKey: JSON.stringify(["PrimeSellingDucats", file]),
                    slotIndex: 0,
                    slotCount: 1,
                    ...res,
                });
            }
        }
    }

    for (const item of wfcdAllRaw) {
        if (!item || typeof item.uniqueName !== "string") continue;
        const uPath = item.uniqueName;
        const itemName = typeof item.name === "string" ? item.name : uPath;

        if (typeof item.marketCost === "number" && item.marketCost > 0 && !seenMarketPlat.has(uPath) && !excludedMarketPaths.has(uPath)) {
            seenMarketPlat.add(uPath);
            const res = resolver.resolvePath(uPath);
            out.push({
                occurrenceId: `export-market:wfcd-plat:${rowIndex}`,
                dataset: "public_export_market",
                section: "MarketPlatinum",
                rawSection: "All.json#marketCost",
                rowIndex: rowIndex++,
                sourceId: "data:market/platinum",
                sourceLabel: "In-Game Market (Platinum, All.json)",
                rawReward: uPath,
                unwrappedPath: uPath,
                parsed: { quantity: 1, baseLabel: itemName },
                chance: null,
                chanceSemantics: "market_offer",
                poolKey: JSON.stringify(["MarketPlatinum", "All.json"]),
                slotIndex: 0,
                slotCount: 1,
                costs: [
                    {
                        kind: "platinum",
                        currencyOrItemId: "currency:platinum",
                        rawLabel: "Platinum",
                        amount: item.marketCost,
                        consumed: true,
                    },
                ],
                ...res,
            });
        }

        if (typeof item.bpCost === "number" && item.bpCost > 0) {
            const bpComp = Array.isArray(item.components)
                ? item.components.find(
                      (c) => typeof c?.uniqueName === "string" && c.uniqueName.endsWith("Blueprint"),
                  )
                : undefined;
            const bpTargetPath = typeof bpComp?.uniqueName === "string" ? bpComp.uniqueName : null;
            if (bpTargetPath && !seenMarketCredits.has(bpTargetPath) && !excludedMarketPaths.has(bpTargetPath)) {
                seenMarketCredits.add(bpTargetPath);
                const res = resolver.resolvePath(bpTargetPath);
                out.push({
                    occurrenceId: `export-market:wfcd-bp:${rowIndex}`,
                    dataset: "public_export_market",
                    section: "MarketCredits",
                    rawSection: "All.json#bpCost",
                    rowIndex: rowIndex++,
                    sourceId: "data:market/credits",
                    sourceLabel: "In-Game Market Blueprint (Credits, All.json)",
                    rawReward: bpTargetPath,
                    unwrappedPath: bpTargetPath,
                    parsed: { quantity: 1, baseLabel: `${itemName} Blueprint` },
                    chance: null,
                    chanceSemantics: "market_offer",
                    poolKey: JSON.stringify(["MarketCredits", "All.json#bpCost"]),
                    slotIndex: 0,
                    slotCount: 1,
                    costs: [
                        {
                            kind: "credits",
                            currencyOrItemId: "currency:credits",
                            rawLabel: "Credits",
                            amount: item.bpCost,
                            consumed: true,
                        },
                    ],
                    ...res,
                });
            }
        }

        if (typeof item.ducats === "number" && item.ducats > 0 && !seenPrimeDucats.has(uPath)) {
            seenPrimeDucats.add(uPath);
            const res = resolver.resolvePath(uPath);
            out.push({
                occurrenceId: `export-market:wfcd-ducats:${rowIndex}`,
                dataset: "public_export_market",
                section: "PrimeSellingDucats",
                rawSection: "All.json#ducats",
                rowIndex: rowIndex++,
                sourceId: "data:kiosk/ducats",
                sourceLabel: `Orokin Ducat Kiosk (${item.ducats} Ducats)`,
                rawReward: uPath,
                unwrappedPath: uPath,
                parsed: { quantity: item.ducats, baseLabel: itemName },
                chance: null,
                chanceSemantics: "market_offer",
                poolKey: JSON.stringify(["PrimeSellingDucats", "All.json"]),
                slotIndex: 0,
                slotCount: 1,
                ...res,
            });
        }
    }

    for (const [packPath, pack] of Object.entries(exportBoosterPacks)) {
        if (!Array.isArray(pack.components) || pack.components.length === 0) continue;
        const packName = resolveDictString(pack.name, dict) ?? packPath;
        const poolKey = JSON.stringify(["BoosterPacks", packPath]);
        for (const comp of pack.components) {
            if (!comp || typeof comp.Item !== "string") continue;
            const { primaryUnwrapped } = unwrapStoreItemPaths(comp.Item);
            const isTimedBooster = /\/Boosters\//.test(primaryUnwrapped);
            // ExportBoosterPacks encodes timed booster duration in seconds (e.g. 86400 = 24h) in Amount; the reward count is 1 booster.
            const amount = !isTimedBooster && typeof comp.Amount === "number" && comp.Amount > 0 ? comp.Amount : 1;
            const res = resolver.resolvePath(comp.Item);
            out.push({
                occurrenceId: `export-market:pack:${packPath}:${rowIndex}`,
                dataset: "public_export_market",
                section: "BoosterPacks",
                rawSection: "ExportBoosterPacks.json#components",
                rowIndex: rowIndex++,
                sourceId: packPath,
                sourceLabel: packName,
                rawReward: comp.Item,
                unwrappedPath: primaryUnwrapped,
                parsed: { quantity: amount, baseLabel: primaryUnwrapped },
                chance: null,
                chanceSemantics: "table_slot",
                poolKey,
                slotIndex: 0,
                slotCount: 1,
                ...res,
            });
        }
    }

    assignExactSlotMultiplicity(out);
    return out;
}

function enumerateWikiCircuitOccurrences(params: {
    spCircuitRaw: WikiSpCircuitFile;
    normalCircuitRaw: WikiNormalCircuitFile;
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { spCircuitRaw, normalCircuitRaw, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    let rowIndex = 0;

    for (const entry of spCircuitRaw.rewards ?? []) {
        if (!entry || typeof entry.name !== "string" || typeof entry.week !== "number") continue;
        const rotation = `Week ${entry.week}`;
        const { parsed, resolution } = resolver.resolveLabel(entry.name);

        out.push({
            occurrenceId: `wiki-circuit:sp:${entry.week}:${rowIndex}`,
            dataset: "wiki_circuit_rewards",
            section: "CircuitSteelPathIncarnons",
            rawSection: "wiki-circuit-rewards.v1.json#SteelPath",
            rowIndex: rowIndex++,
            sourceId: "data:duviri/circuit/steel-path",
            sourceLabel: `The Circuit (Steel Path, ${rotation})`,
            rotation,
            stage: "Tier 5 or Tier 10",
            gameMode: "The Circuit (Steel Path)",
            rawReward: entry.name,
            parsed,
            chance: 1,
            effectiveChance: 1,
            chanceSemantics: "deterministic",
            poolKey: JSON.stringify(["CircuitSteelPathIncarnons", rotation]),
            slotIndex: 0,
            slotCount: 1,
            ...resolution,
        });

        out.push({
            occurrenceId: `wiki-circuit:cavalero:${entry.week}:${rowIndex}`,
            dataset: "wiki_circuit_rewards",
            section: "CircuitIncarnonMarket",
            rawSection: "wiki-circuit-rewards.v1.json#CavaleroIncarnonMarket",
            rowIndex: rowIndex++,
            sourceId: "data:vendor/zariman/cavalero/incarnon-market",
            sourceLabel: `Cavalero Incarnon Market (${rotation})`,
            rotation,
            rawReward: entry.name,
            parsed,
            chance: null,
            chanceSemantics: "vendor_offer",
            poolKey: JSON.stringify(["CircuitIncarnonMarket", rotation]),
            slotIndex: 0,
            slotCount: 1,
            costs: [
                {
                    kind: "platinum",
                    currencyOrItemId: "currency:platinum",
                    rawLabel: "Platinum",
                    amount: 120,
                    consumed: true,
                },
            ],
            ...resolution,
        });
    }

    const trackMilestones: ReadonlyArray<{ tier: string; suffix: string | null }> = [
        { tier: "Tier 2", suffix: "Neuroptics Blueprint" },
        { tier: "Tier 5", suffix: "Chassis Blueprint" },
        { tier: "Tier 7", suffix: null },
        { tier: "Tier 8", suffix: "Systems Blueprint" },
        { tier: "Tier 10", suffix: "Blueprint" },
    ];

    for (const entry of normalCircuitRaw.rewards ?? []) {
        if (!entry || typeof entry.warframe !== "string" || typeof entry.week !== "number") continue;
        const rotation = `Week ${entry.week}`;
        for (const milestone of trackMilestones) {
            const label =
                milestone.suffix === null
                    ? typeof entry.augment === "string"
                        ? entry.augment
                        : null
                    : `${entry.warframe} ${milestone.suffix}`;
            if (!label) continue;
            const { parsed, resolution } = resolver.resolveLabel(label, {
                preferredNamespace: milestone.suffix === null ? "mods" : "items",
            });
            out.push({
                occurrenceId: `wiki-circuit:normal:${entry.week}:${milestone.tier}:${rowIndex}`,
                dataset: "wiki_circuit_rewards",
                section: "CircuitNormalWarframes",
                rawSection: "wiki-normal-circuit-augments.v1.json",
                rowIndex: rowIndex++,
                sourceId: "data:duviri/circuit/normal",
                sourceLabel: `The Circuit (Normal, ${rotation} — ${entry.warframe})`,
                rotation,
                stage: milestone.tier,
                gameMode: "The Circuit",
                rawReward: label,
                parsed,
                chance: 1,
                effectiveChance: 1,
                chanceSemantics: "deterministic",
                poolKey: JSON.stringify(["CircuitNormalWarframes", rotation, entry.warframe]),
                slotIndex: 0,
                slotCount: 1,
                ...resolution,
            });
        }
    }

    assignExactSlotMultiplicity(out);
    return out;
}

function mapSyndicateCostLines(
    costs: readonly SyndicateCostLine[],
    syndicateName: string,
    resolver: CatalogResolverContext,
): { mappedCosts: OccurrenceCost[]; standingCost?: number } {
    const mappedCosts: OccurrenceCost[] = [];
    let standingCost: number | undefined;

    for (const c of costs) {
        if (c.kind === "standing") {
            standingCost = (standingCost ?? 0) + c.amount;
            mappedCosts.push({
                kind: "standing",
                currencyOrItemId: `currency:standing/${slugToken(syndicateName)}`,
                rawLabel: `${syndicateName} Standing`,
                amount: c.amount,
                consumed: true,
            });
        } else if (c.kind === "credits") {
            mappedCosts.push({
                kind: "credits",
                currencyOrItemId: "currency:credits",
                rawLabel: "Credits",
                amount: c.amount,
                consumed: true,
            });
        } else if (c.kind === "item") {
            const itemRes = resolver.resolveLabel(c.name);
            mappedCosts.push({
                kind: "item",
                currencyOrItemId: itemRes.resolution.canonicalId ?? itemRes.resolution.currencyId ?? null,
                rawLabel: c.name,
                amount: c.qty,
                consumed: true,
            });
        } else if (c.kind === "currency") {
            const itemRes = resolver.resolveLabel(c.name);
            mappedCosts.push({
                kind: "currency",
                currencyOrItemId: itemRes.resolution.canonicalId ?? itemRes.resolution.currencyId ?? null,
                rawLabel: c.name,
                amount: c.amount,
                consumed: true,
            });
        } else {
            mappedCosts.push({
                kind: "other",
                currencyOrItemId: null,
                rawLabel: c.label,
                amount: c.amount ?? null,
                consumed: true,
            });
        }
    }
    return { mappedCosts, ...(standingCost !== undefined ? { standingCost } : {}) };
}

function enumerateSyndicateVendorCatalogOccurrences(params: {
    syndicateVendorCatalog: readonly SyndicateVendorEntry[];
    wfcdSyndicatesRaw: WfcdSyndicatesFile;
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>;
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { syndicateVendorCatalog, wfcdSyndicatesRaw, exportRecipes, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    let rowIndex = 0;

    const pushVendorOffering = (
        synd: SyndicateVendorEntry,
        vendorSubId: string | null,
        vendorName: string,
        offering: SyndicateOffering,
    ) => {
        const sourceId = vendorSubId ? `${synd.id}/${vendorSubId}` : synd.id;
        const sourceLabel = vendorSubId ? `${synd.name} / ${vendorName}` : synd.name;
        const { mappedCosts, standingCost } = mapSyndicateCostLines(offering.costs, synd.name, resolver);

        let parsed: ParsedRewardQuantity;
        let resolution: CatalogResolutionResult;
        if (offering.catalogId && resolver.catalog.recordsById[offering.catalogId as CatalogId]) {
            parsed = parseRewardQuantity(offering.name, offering.notes);
            if (offering.quantityGranted && offering.quantityGranted > 1) {
                parsed.quantity = offering.quantityGranted;
            }
            const canonical = resolver.toCanonicalId(offering.catalogId);
            resolution = {
                resolutionStatus: "resolved_exact",
                canonicalId: canonical,
                candidateIds: [canonical],
                resolutionNote: "Explicit catalogId on SYNDICATE_VENDOR_CATALOG offering.",
            };
        } else {
            const byLabel = resolver.resolveLabel(offering.name, { notes: offering.notes, sourceKey: synd.id });
            parsed = byLabel.parsed;
            if (offering.quantityGranted && offering.quantityGranted > 1) {
                parsed.quantity = offering.quantityGranted;
            }
            resolution = byLabel.resolution;
        }

        out.push({
            occurrenceId: `vendor-catalog:${sourceId}:${rowIndex}`,
            dataset: "syndicate_vendor_catalog",
            section: "SyndicateVendorOfferings",
            rawSection: "SYNDICATE_VENDOR_CATALOG",
            rowIndex: rowIndex++,
            sourceId,
            sourceLabel,
            ...(vendorSubId ? { vendorSubId } : {}),
            rawReward: offering.name,
            parsed,
            chance: null,
            chanceSemantics: "vendor_offer",
            poolKey: JSON.stringify(["SyndicateVendorOfferings", sourceId, offering.rankRequired ?? 0]),
            slotIndex: 0,
            slotCount: 1,
            ...(standingCost !== undefined ? { standingCost } : {}),
            ...(offering.rankRequired !== undefined ? { rankRequired: offering.rankRequired } : {}),
            costs: mappedCosts,
            ...resolution,
        });
    };

    for (const synd of syndicateVendorCatalog) {
        for (const offering of synd.offerings ?? []) {
            pushVendorOffering(synd, null, synd.name, offering);
        }
        for (const subVendor of synd.vendors ?? []) {
            for (const offering of subVendor.offerings) {
                pushVendorOffering(synd, subVendor.id, subVendor.name, offering);
            }
        }
    }

    const belricPath = "/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal";
    const raniaPath = "/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal";
    const belricId = resolver.resolvePath(belricPath).canonicalId;
    const raniaId = resolver.resolvePath(raniaPath).canonicalId;

    for (const entry of citrineBlueprints) {
        const bpPath = `/Lotus/Types/Recipes/WarframeRecipes/${entry.stem}Blueprint`;
        const label = `${entry.label} Blueprint`;
        const res = resolver.resolvePath(bpPath);
        out.push({
            occurrenceId: `vendor-catalog:otak-citrine:${entry.stem}:${rowIndex}`,
            dataset: "syndicate_vendor_catalog",
            section: "OtakCitrineExchange",
            rawSection: "citrineBlueprints#UnearthCitrine",
            rowIndex: rowIndex++,
            sourceId: "data:vendor/deimos/otak",
            sourceLabel: "Entrati / Otak (Unearth Citrine, Deimos)",
            vendorSubId: "otak",
            rawReward: label,
            unwrappedPath: bpPath,
            parsed: { quantity: 1, baseLabel: label },
            chance: 1,
            effectiveChance: 1,
            chanceSemantics: "vendor_offer",
            poolKey: JSON.stringify(["OtakCitrineExchange", "data:vendor/deimos/otak"]),
            slotIndex: 0,
            slotCount: 1,
            rankRequired: 0,
            costs: [
                {
                    kind: "item",
                    currencyOrItemId: belricId,
                    rawLabel: "Belric Crystal Fragment",
                    amount: entry.belric,
                    consumed: true,
                },
                {
                    kind: "item",
                    currencyOrItemId: raniaId,
                    rawLabel: "Rania Crystal Fragment",
                    amount: entry.rania,
                    consumed: true,
                },
            ],
            ...res,
        });
    }

    const syndRoot = wfcdSyndicatesRaw?.syndicates;
    if (syndRoot) {
        for (const [syndName, rows] of Object.entries(syndRoot)) {
            if (!Array.isArray(rows)) continue;
            const sourceId = `data:vendor/syndicate/${slugToken(syndName)}`;
            for (const row of rows) {
                if (!row || typeof row.item !== "string") continue;
                const { parsed, resolution: rawResolution } = resolver.resolveLabel(row.item, { sourceKey: sourceId });
                const compPath = rawResolution.canonicalId?.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/") && rawResolution.canonicalId.endsWith("Component")
                    ? rawResolution.canonicalId.slice("items:".length)
                    : null;
                const bpRedirectPath = compPath ? compPath.replace(/Component$/, "Blueprint") : null;
                const resolution =
                    bpRedirectPath && exportRecipes[bpRedirectPath]?.resultType === compPath
                        ? resolver.resolvePath(bpRedirectPath)
                        : rawResolution;
                const standing = typeof row.standing === "number" ? row.standing : undefined;
                const place = typeof row.place === "string" ? row.place : undefined;
                const costs: OccurrenceCost[] = [];
                if (standing !== undefined && standing > 0) {
                    costs.push({
                        kind: "standing",
                        currencyOrItemId: `currency:standing/${slugToken(syndName)}`,
                        rawLabel: `${syndName} Standing`,
                        amount: standing,
                        consumed: true,
                    });
                }
                out.push({
                    occurrenceId: `vendor-catalog:wfcd-synd:${slugToken(syndName)}:${rowIndex}`,
                    dataset: "syndicate_vendor_catalog",
                    section: "WfcdSyndicates",
                    rawSection: "external/warframe-drop-data/raw/syndicates.json",
                    rowIndex: rowIndex++,
                    sourceId,
                    sourceLabel: place ? `${syndName} (${place})` : syndName,
                    ...(parsed.vendorAnnotation ? { vendorSubId: slugToken(parsed.vendorAnnotation) } : {}),
                    rawReward: row.item,
                    parsed,
                    ...(place ? { stage: place } : {}),
                    chance: null,
                    chanceSemantics: "vendor_offer",
                    poolKey: JSON.stringify(["WfcdSyndicates", sourceId, place ?? null]),
                    slotIndex: 0,
                    slotCount: 1,
                    ...(standing !== undefined ? { standingCost: standing } : {}),
                    costs,
                    ...resolution,
                });
            }
        }
    }

    assignExactSlotMultiplicity(out);
    return out;
}

export function computeIndependentSourcesSummary(
    occurrences: readonly IndependentOpportunityOccurrence[],
    sourceMetadata: IndependentSourcesSummary["sourceMetadata"],
): IndependentSourcesSummary {
    const countsByDataset = Object.fromEntries(ALL_DATASETS.map((d) => [d, 0])) as Record<
        IndependentSourceDataset,
        number
    >;
    const countsBySection: Record<string, number> = {};
    const countsByResolutionStatus = Object.fromEntries(ALL_RESOLUTION_STATUSES.map((s) => [s, 0])) as Record<
        ResolutionStatus,
        number
    >;
    const countsByDatasetAndResolutionStatus = Object.fromEntries(
        ALL_DATASETS.map((d) => [
            d,
            Object.fromEntries(ALL_RESOLUTION_STATUSES.map((s) => [s, 0])) as Record<ResolutionStatus, number>,
        ]),
    ) as Record<IndependentSourceDataset, Record<ResolutionStatus, number>>;
    const countsByUnmatchedReason = Object.fromEntries(ALL_UNMATCHED_REASONS.map((r) => [r, 0])) as Record<
        UnmatchedReason,
        number
    >;

    const distinctItems = new Set<string>();
    const pools = new Set<string>();
    const multiSlotGroupsMap = new Map<string, IndependentOpportunityOccurrence[]>();
    const countsBySlotMultiplicity: Record<string, number> = {};
    let singleSlotOccurrences = 0;
    let multiSlotOccurrences = 0;
    let maxSlotCountInSinglePool = 0;

    for (const occ of occurrences) {
        countsByDataset[occ.dataset]++;
        countsBySection[occ.section] = (countsBySection[occ.section] ?? 0) + 1;
        countsByResolutionStatus[occ.resolutionStatus]++;
        countsByDatasetAndResolutionStatus[occ.dataset][occ.resolutionStatus]++;

        if (occ.resolutionStatus === "resolved_exact" && occ.canonicalId) {
            distinctItems.add(occ.canonicalId);
        }
        if (occ.resolutionStatus === "unmatched_label" && occ.unmatchedReason) {
            countsByUnmatchedReason[occ.unmatchedReason]++;
        }

        pools.add(`${occ.dataset}|${occ.poolKey}`);
        const multKey = String(occ.slotCount);
        countsBySlotMultiplicity[multKey] = (countsBySlotMultiplicity[multKey] ?? 0) + 1;
        if (occ.slotCount > maxSlotCountInSinglePool) {
            maxSlotCountInSinglePool = occ.slotCount;
        }
        if (occ.slotCount >= 2) {
            multiSlotOccurrences++;
            const groupKey = `${occ.dataset}|${occ.poolKey}|${normKey(occ.rawReward)}`;
            const arr = multiSlotGroupsMap.get(groupKey);
            if (arr) arr.push(occ);
            else multiSlotGroupsMap.set(groupKey, [occ]);
        } else {
            singleSlotOccurrences++;
        }
    }

    const sortedSections = Object.fromEntries(
        Object.entries(countsBySection).sort(([a], [b]) => a.localeCompare(b, "en")),
    );
    const sortedMultiplicity = Object.fromEntries(
        Object.entries(countsBySlotMultiplicity).sort(([a], [b]) => Number(a) - Number(b)),
    );

    const sampleMultiSlotPools = [...multiSlotGroupsMap.values()]
        .filter((group) => group[0]?.dataset === "official_drop_tables")
        .sort((a, b) => b.length - a.length || a[0]!.occurrenceId.localeCompare(b[0]!.occurrenceId, "en"))
        .slice(0, 20)
        .map((group) => {
            const first = group[0]!;
            return {
                dataset: first.dataset,
                section: first.section,
                sourceId: first.sourceId,
                rotation: first.rotation ?? null,
                stage: first.stage ?? null,
                gameMode: first.gameMode ?? null,
                rawReward: first.rawReward,
                canonicalId: first.canonicalId,
                slotCount: first.slotCount,
                slotChances: group.map((g) => g.chance),
            };
        });

    return {
        schemaVersion: 1,
        generatedBy: "scripts/buildIndependentSourcesToItemsInventory.ts",
        sourceMetadata,
        totalOccurrences: occurrences.length,
        distinctResolvedExactItems: distinctItems.size,
        countsByDataset,
        countsBySection: sortedSections,
        countsByResolutionStatus,
        countsByDatasetAndResolutionStatus,
        countsByUnmatchedReason,
        slotMultiplicity: {
            totalPools: pools.size,
            singleSlotOccurrences,
            multiSlotOccurrences,
            multiSlotGroups: multiSlotGroupsMap.size,
            maxSlotCountInSinglePool,
            countsBySlotMultiplicity: sortedMultiplicity,
            sampleMultiSlotPools,
        },
    };
}

export function buildIndependentSourcesToItemsInventory(
    repoRoot = REPO_ROOT,
): IndependentSourcesToItemsInventory {
    const peDir = path.join(repoRoot, "external/warframe-public-export-plus/raw");
    const wfItemsDir = path.join(repoRoot, "external/warframe-items/raw");
    const wfDropDir = path.join(repoRoot, "external/warframe-drop-data/raw");

    const dict = JSON.parse(readFileSync(path.join(peDir, "dict.en.json"), "utf8")) as Record<string, string>;
    const lastSync = JSON.parse(readFileSync(path.join(peDir, ".last-sync.json"), "utf8")) as {
        sourceCommitSha?: string;
    };
    const exportRegions = JSON.parse(readFileSync(path.join(peDir, "ExportRegions.json"), "utf8")) as Record<
        string,
        ExportRegionEntry
    >;
    const exportSyndicates = JSON.parse(readFileSync(path.join(peDir, "ExportSyndicates.json"), "utf8")) as Record<
        string,
        ExportSyndicateEntry
    >;
    const exportRecipes = JSON.parse(readFileSync(path.join(peDir, "ExportRecipes.json"), "utf8")) as Record<
        string,
        ExportRecipeDef
    >;
    const exportBoosterPacks = JSON.parse(
        readFileSync(path.join(peDir, "ExportBoosterPacks.json"), "utf8"),
    ) as Record<string, ExportBoosterPackDef>;
    const exportWarframes = JSON.parse(readFileSync(path.join(peDir, "ExportWarframes.json"), "utf8")) as Record<
        string,
        PublicExportMarketRecord
    >;
    const exportWeapons = JSON.parse(readFileSync(path.join(peDir, "ExportWeapons.json"), "utf8")) as Record<
        string,
        PublicExportMarketRecord
    >;
    const exportSentinels = JSON.parse(readFileSync(path.join(peDir, "ExportSentinels.json"), "utf8")) as Record<
        string,
        PublicExportMarketRecord
    >;
    const exportGear = JSON.parse(readFileSync(path.join(peDir, "ExportGear.json"), "utf8")) as Record<
        string,
        PublicExportMarketRecord
    >;
    const exportCustoms = JSON.parse(readFileSync(path.join(peDir, "ExportCustoms.json"), "utf8")) as Record<
        string,
        PublicExportMarketRecord
    >;
    const exportFlavour = JSON.parse(readFileSync(path.join(peDir, "ExportFlavour.json"), "utf8")) as Record<
        string,
        PublicExportMarketRecord
    >;
    const exportResources = JSON.parse(readFileSync(path.join(peDir, "ExportResources.json"), "utf8")) as Record<
        string,
        PublicExportMarketRecord
    >;
    const exportUpgrades = JSON.parse(readFileSync(path.join(peDir, "ExportUpgrades.json"), "utf8")) as Record<
        string,
        { name?: string }
    >;
    const exportArcanes = JSON.parse(readFileSync(path.join(peDir, "ExportArcanes.json"), "utf8")) as Record<
        string,
        { name?: string }
    >;
    const exportAvionics = JSON.parse(readFileSync(path.join(peDir, "ExportAvionics.json"), "utf8")) as Record<
        string,
        { name?: string }
    >;
    const exportKeys = JSON.parse(readFileSync(path.join(peDir, "ExportKeys.json"), "utf8")) as Record<
        string,
        { name?: string }
    >;
    const exportDrones = JSON.parse(readFileSync(path.join(peDir, "ExportDrones.json"), "utf8")) as Record<
        string,
        PublicExportMarketRecord
    >;
    const exportRailjackWeapons = JSON.parse(
        readFileSync(path.join(peDir, "ExportRailjackWeapons.json"), "utf8"),
    ) as Record<string, PublicExportMarketRecord>;
    const exportAnimals = JSON.parse(readFileSync(path.join(peDir, "ExportAnimals.json"), "utf8")) as Record<
        string,
        { name?: string }
    >;
    const exportBoosters = JSON.parse(readFileSync(path.join(peDir, "ExportBoosters.json"), "utf8")) as Record<
        string,
        PublicExportMarketRecord
    >;

    const exportRelicsPath = path.join(peDir, "ExportRelics.json");
    const exportRewardsPath = path.join(peDir, "ExportRewards.json");
    const exportVendorsPath = path.join(peDir, "ExportVendors.json");
    const exportRelics = existsSync(exportRelicsPath)
        ? (JSON.parse(readFileSync(exportRelicsPath, "utf8")) as Record<string, ExportRelicDef>)
        : null;
    const exportRewards = existsSync(exportRewardsPath)
        ? (JSON.parse(readFileSync(exportRewardsPath, "utf8")) as Record<string, ExportRewardDeckSlot[][]>)
        : null;
    const exportVendors = existsSync(exportVendorsPath)
        ? (JSON.parse(readFileSync(exportVendorsPath, "utf8")) as Record<string, ExportVendorManifest>)
        : null;

    const overframeMods = JSON.parse(
        readFileSync(path.join(repoRoot, "external/overframe-gg/mods.json"), "utf8"),
    ) as unknown;
    const overframeItems = JSON.parse(
        readFileSync(path.join(repoRoot, "external/overframe-gg/items.json"), "utf8"),
    ) as Record<string, OverframeItemRecord>;
    const wfcdRelicsRaw = JSON.parse(readFileSync(path.join(wfItemsDir, "Relics.json"), "utf8")) as WfcdRelicEntry[];
    const wfcdAllRaw = JSON.parse(readFileSync(path.join(wfItemsDir, "All.json"), "utf8")) as WfcdAllItemEntry[];
    const sigilByAvatarRaw = JSON.parse(
        readFileSync(path.join(wfDropDir, "sigilByAvatar.json"), "utf8"),
    ) as SigilByAvatarFile;
    const wfcdSyndicatesRaw = JSON.parse(
        readFileSync(path.join(wfDropDir, "syndicates.json"), "utf8"),
    ) as WfcdSyndicatesFile;

    const spCircuitRaw = JSON.parse(
        readFileSync(path.join(repoRoot, "scripts/data/wiki-circuit-rewards.v1.json"), "utf8"),
    ) as WikiSpCircuitFile;
    const normalCircuitRaw = JSON.parse(
        readFileSync(path.join(repoRoot, "scripts/data/wiki-normal-circuit-augments.v1.json"), "utf8"),
    ) as WikiNormalCircuitFile;

    const officialGz = readFileSync(path.join(repoRoot, "scripts/data/official-drop-rows.current.v1.json.gz"));
    const officialParsed = JSON.parse(gunzipSync(officialGz).toString("utf8")) as {
        sha256: string;
        rows: OfficialRow[];
    };

    const publicExportItemMaps: Array<{ file: string; map: Readonly<Record<string, { name?: string }>> }> = [
        { file: "ExportWarframes.json", map: exportWarframes },
        { file: "ExportWeapons.json", map: exportWeapons },
        { file: "ExportSentinels.json", map: exportSentinels },
        { file: "ExportGear.json", map: exportGear },
        { file: "ExportCustoms.json", map: exportCustoms },
        { file: "ExportFlavour.json", map: exportFlavour },
        { file: "ExportResources.json", map: exportResources },
        { file: "ExportUpgrades.json", map: exportUpgrades },
        { file: "ExportArcanes.json", map: exportArcanes },
        { file: "ExportAvionics.json", map: exportAvionics },
        { file: "ExportKeys.json", map: exportKeys },
        { file: "ExportDrones.json", map: exportDrones },
        { file: "ExportRailjackWeapons.json", map: exportRailjackWeapons },
        { file: "ExportAnimals.json", map: exportAnimals },
        { file: "ExportBoosters.json", map: exportBoosters },
    ];

    const resolver = createCatalogResolverContext({
        catalog: FULL_CATALOG,
        dict,
        exportRecipes,
        exportBoosterPacks,
        exportCustoms,
        exportFlavour,
        publicExportItemMaps,
        namedMods: buildNamedModIndex(overframeMods),
        syndicateVendorCatalog: SYNDICATE_VENDOR_CATALOG,
    });

    const marketExportFiles: Array<{ file: string; map: Readonly<Record<string, PublicExportMarketRecord>> }> = [
        { file: "ExportWarframes.json", map: exportWarframes },
        { file: "ExportWeapons.json", map: exportWeapons },
        { file: "ExportSentinels.json", map: exportSentinels },
        { file: "ExportGear.json", map: exportGear },
        { file: "ExportCustoms.json", map: exportCustoms },
        { file: "ExportFlavour.json", map: exportFlavour },
        { file: "ExportRecipes.json", map: exportRecipes },
        { file: "ExportResources.json", map: exportResources },
        { file: "ExportBoosters.json", map: exportBoosters },
        { file: "ExportDrones.json", map: exportDrones },
        { file: "ExportRailjackWeapons.json", map: exportRailjackWeapons },
    ];

    const occurrences: IndependentOpportunityOccurrence[] = [
        ...enumerateOfficialDropTableOccurrences({
            rows: officialParsed.rows,
            sigilByAvatarRaw,
            resolver,
        }),
        ...enumerateExportRegionsOccurrences({
            exportRegions,
            dict,
            resolver,
        }),
        ...enumerateExportSyndicatesOccurrences({
            exportSyndicates,
            exportVendors,
            exportRecipes,
            dict,
            resolver,
        }),
        ...enumerateExportRecipesOccurrences({
            exportRecipes,
            overframeItems,
            resolver,
        }),
        ...enumerateExportRelicsOccurrences({
            exportRelics,
            exportRewards,
            wfcdRelicsRaw,
            resolver,
        }),
        ...enumeratePublicExportMarketOccurrences({
            marketExportFiles,
            exportBoosterPacks,
            wfcdAllRaw,
            dict,
            resolver,
        }),
        ...enumerateWikiCircuitOccurrences({
            spCircuitRaw,
            normalCircuitRaw,
            resolver,
        }),
        ...enumerateSyndicateVendorCatalogOccurrences({
            syndicateVendorCatalog: SYNDICATE_VENDOR_CATALOG,
            wfcdSyndicatesRaw,
            exportRecipes,
            resolver,
        }),
    ];

    const sourceMetadata: IndependentSourcesSummary["sourceMetadata"] = {
        officialDropTablesSha256: officialParsed.sha256,
        publicExportCommitSha: typeof lastSync.sourceCommitSha === "string" ? lastSync.sourceCommitSha : "unknown",
        wikiCircuitRevision: typeof spCircuitRaw.revision === "number" ? spCircuitRaw.revision : 0,
        wikiNormalCircuitRevision: typeof normalCircuitRaw.revision === "number" ? normalCircuitRaw.revision : 0,
    };

    const summary = computeIndependentSourcesSummary(occurrences, sourceMetadata);
    return {
        schemaVersion: 1,
        generatedBy: "scripts/buildIndependentSourcesToItemsInventory.ts",
        sourceMetadata,
        summary,
        occurrences,
    };
}

async function writeGzipAtomicallyIfChanged(targetPath: string, jsonText: string): Promise<void> {
    const rawBuffer = Buffer.from(jsonText, "utf8");
    if (existsSync(targetPath)) {
        try {
            const existing = gunzipSync(readFileSync(targetPath));
            if (existing.equals(rawBuffer)) return;
        } catch {
            // Overwrite corrupted or unreadable archive
        }
    }
    await writeFileAtomically(targetPath, gzipSync(rawBuffer, { level: 6 }));
}

async function main(): Promise<void> {
    const inventory = buildIndependentSourcesToItemsInventory(REPO_ROOT);
    const summaryJson = JSON.stringify(inventory.summary, null, 2) + "\n";
    const fullJson = JSON.stringify(inventory) + "\n";

    await writeGzipAtomicallyIfChanged(INDEPENDENT_INVENTORY_OUTPUT_PATH, fullJson);
    await writeFileAtomically(INDEPENDENT_SUMMARY_OUTPUT_PATH, summaryJson);

    console.log(
        [
            `Independent Sources-to-Items Inventory built:`,
            `  Total occurrences: ${inventory.summary.totalOccurrences}`,
            `  Distinct exact catalog items: ${inventory.summary.distinctResolvedExactItems}`,
            `  Resolution statuses: ${JSON.stringify(inventory.summary.countsByResolutionStatus)}`,
            `  Multi-slot groups: ${inventory.summary.slotMultiplicity.multiSlotGroups} (${inventory.summary.slotMultiplicity.multiSlotOccurrences} occurrences, max=${inventory.summary.slotMultiplicity.maxSlotCountInSinglePool})`,
        ].join("\n"),
    );
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
    main().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
