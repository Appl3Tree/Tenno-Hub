import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

import { getCanonicalCatalogId } from "../src/domain/catalog/catalogIdentity";
import { FACTION_INITIATIONS } from "../src/domain/catalog/syndicates/factionAugmentRanks";
import { FULL_CATALOG, type CatalogId, type FullCatalog } from "../src/domain/catalog/loadFullCatalog";
import { isNonPlayableCatalogRecord, isRecordUnresolvedReleaseHold } from "../src/domain/catalog/unreleasedCatalogRecords";
import { isExcludedFoundryBlueprintId, isNonFoundryOutputCatalogId } from "../src/domain/items/foundryRecipePolicy";
import { PR } from "../src/domain/ids/prereqIds";
import { SY } from "../src/domain/ids/syndicateIds";
import { PIX_CHIP_ACCESS, PIX_CHIP_ID, PIX_CHIP_PATH } from "../src/domain/items/pixChipPayoutScope";
import { PIX_CHIP_PAYOUT_SECTION, readPixChipPayouts } from "./lib/pixChipPayouts";
import type { CraftingPrerequisite } from "../src/domain/items/normalizedFarmingData";
import { TIMED_BOOSTER_EFFECTS } from "../src/domain/items/timedBoosterEffects";
import { CETUS_DAYLIGHT_WINDOW, getThumperResourceFaction, isTuskThumperDaylightProof,
    NARMER_BOUNTIES_ALL_DAY, NARMER_THUMPER_ENCOUNTER } from "../src/domain/items/thumperResourceAccess";
import type { OpportunityAvailability } from "./buildAcquisitionVerificationLedgers";
import {
    readExportSyndicatePackQuantity,
    readWikiVendorListing,
    wikiVendorCostAlias,
    wikiVendorGate,
    wikiVendorListingLocator,
    wikiVendorStock,
    wikiVendorTableId,
    WIKI_VENDOR_MODULE,
    type WikiVendorStock,
    type WikiVendorTable,
} from "../src/domain/items/wikiVendorOfferFacts";
import { buildCatalogAcquisitionAliases } from "./lib/catalogAcquisitionAliases";
import { readIndependentRegionalBossCellPayouts, readIndependentRegionalEnemyResourcePayouts, readIndependentRegionalMissionPickups,
    readIndependentSalvageContainerPayouts, REGIONAL_MISSION_PICKUP_STAGE, type RegionalEnemyResourceEvidence,
    type RegionalBossCellEvidence, type RegionalMissionPickupEvidence } from "./lib/independentRegionalEnemyResources";
import {
    extractSupplementalPrimaryOccurrences,
    preparePassBIndependentOccurrences,
    thumperEncounterStage,
    type DailyTributeWeaponBlueprintSnapshot,
    type MarketWarframeBlueprintSnapshot,
    type PassBPrimarySourceRef,
} from "./lib/passBRouteOpportunityBridge";
import type { TennoGenSyandanaResearch } from "./lib/tennogenSyandanaResearch";
import { dataSourceId } from "./lib/normalizedAcquisitionRoutes";
import { sha256SourceText } from "./lib/sourceTextHash";
import { readRegionResourceSlot, type RegionResourceSlot } from "./lib/validateReauditReceipts";
import { quoteRegionalResourceRow, readPublishedRegionalResourceTables } from "./lib/regionalResourceDropTables";
import { JUDGEMENT_POINTS_ITEM_ID, JUDGEMENT_POINTS_LOTUS_PATH, MERROW_ENTRY_BALANCE, MERROW_NET_CONSUMED_POINTS,
    MERROW_STAGE_LABEL } from "./lib/judgementPointsAcquisition";
import {
    combineHallowedFlameItemSlots,
    combineVerifiedMissionSlots,
    normalizeOfficialMissionRows,
    parseOfficialDropTables,
    type OfficialRow,
    type PrintedOfficialTableRange,
} from "./lib/officialDropTables";
import { linkOfficialModTables, OFFICIAL_MOD_TABLE_DUPLICATE_ALIASES } from "./lib/officialModTableCrosswalk";
import { normalizeCannonBatteryResourceRows } from "./lib/cannonBatteryResources";
import {
    loadOnlineAcquisitionCorpus,
    parseWikitextTables,
    stripWikitextMarkup,
    type DeOfficialDropRowObservation,
    type OnlineAcquisitionCorpus,
    type WikiLuaModuleObservation,
    type WikiPageObservation,
} from "./lib/onlineAcquisitionCorpus";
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

export const IRON_WAKE_FLAWED_EVIDENCE_PATH = path.join(
    REPO_ROOT,
    "scripts/data/wiki-iron-wake-flawed-mods.v1.json",
);

export interface IronWakeFlawedWikiSource {
    provider: "warframe_wiki";
    title: string;
    section: string;
    revid: number;
    revTimestamp: string;
    url: string;
    permanentUrl: string;
    pageSha256?: string;
    excerptSha256: string;
    excerpt: string;
}

export interface IronWakeFlawedPatchNoteSource {
    provider: "de_official";
    slug: string;
    title: string;
    publishedDate: string;
    section: string;
    url: string;
    excerptSha256: string;
    excerpt: string;
}

export interface IronWakeFlawedEvidenceFile {
    schemaVersion: 1;
    description: string;
    sources: {
        wikiFlawedModsDetails: IronWakeFlawedWikiSource;
        wikiFlawedModsNotes: IronWakeFlawedWikiSource;
        dePatchNotesHotfix3401: IronWakeFlawedPatchNoteSource;
        wikiIronWakeLead: IronWakeFlawedWikiSource;
    };
}

export interface ParsedIronWakeFlawedPricing {
    tierCreditsByRarity: {
        common: number;
        uncommon: number;
        rare: number;
    };
    antitoxinOverride: {
        modName: string;
        internalName: string;
        credits: number;
        patchSlug: string;
        patchUrl: string;
    };
    excludedModName: string;
    accessQuest: string;
    detailsRevid: number;
    detailsPermanentUrl: string;
    ironWakeRevid: number;
    ironWakePermanentUrl: string;
}

const FLAWED_ANTITOXIN_INTERNAL_NAME =
    "/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarDamageResistancePoisonBeginner";
const FLAWED_AMMO_DRUM_INTERNAL_NAME =
    "/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponAmmoMaxModBeginner";

function verifySourceExcerptDigest(label: string, excerpt: unknown, expectedSha256: unknown): string {
    if (typeof excerpt !== "string" || excerpt.trim().length === 0) {
        throw new Error(`Iron Wake Flawed Mods evidence (${label}) is missing a non-empty verbatim excerpt.`);
    }
    if (typeof expectedSha256 !== "string" || !/^[0-9a-f]{64}$/i.test(expectedSha256)) {
        throw new Error(`Iron Wake Flawed Mods evidence (${label}) is missing a valid SHA-256 excerpt digest.`);
    }
    const actualSha256 = createHash("sha256").update(excerpt, "utf8").digest("hex");
    if (actualSha256 !== expectedSha256.toLowerCase()) {
        throw new Error(
            `Iron Wake Flawed Mods evidence (${label}) excerpt SHA-256 mismatch: expected ${expectedSha256}, got ${actualSha256}.`,
        );
    }
    return excerpt;
}

function parsePositiveCreditAmount(rawNumber: string, suffix?: string): number {
    const cleaned = rawNumber.replace(/,/g, "");
    const base = Number(cleaned);
    const mult = suffix && suffix.toLowerCase() === "k" ? 1000 : 1;
    const total = Math.round(base * mult);
    if (!Number.isFinite(base) || !Number.isInteger(total) || total <= 0) {
        throw new Error(`Invalid Iron Wake Flawed Mods Credit amount: "${rawNumber}${suffix ?? ""}"`);
    }
    return total;
}

export function parseIronWakeFlawedPricingEvidence(
    raw: unknown,
    corpus?: OnlineAcquisitionCorpus | null,
): ParsedIronWakeFlawedPricing {
    if (!raw || typeof raw !== "object") {
        throw new Error("Iron Wake Flawed Mods independent evidence file is missing or not a JSON object.");
    }
    const file = raw as Partial<IronWakeFlawedEvidenceFile>;
    if (file.schemaVersion !== 1 || !file.sources || typeof file.sources !== "object") {
        throw new Error("Iron Wake Flawed Mods independent evidence file has invalid schemaVersion or missing sources.");
    }

    const { wikiFlawedModsDetails, wikiFlawedModsNotes, dePatchNotesHotfix3401, wikiIronWakeLead } = file.sources;
    if (!wikiFlawedModsDetails || !wikiFlawedModsNotes || !dePatchNotesHotfix3401 || !wikiIronWakeLead) {
        throw new Error("Iron Wake Flawed Mods independent evidence file is missing one or more required primary sources.");
    }

    if (
        wikiFlawedModsDetails.provider !== "warframe_wiki" ||
        typeof wikiFlawedModsDetails.revid !== "number" ||
        !Number.isInteger(wikiFlawedModsDetails.revid) ||
        wikiFlawedModsDetails.revid <= 0 ||
        typeof wikiFlawedModsDetails.permanentUrl !== "string" ||
        !wikiFlawedModsDetails.permanentUrl.includes(`oldid=${wikiFlawedModsDetails.revid}`)
    ) {
        throw new Error("Iron Wake Flawed Mods wikiFlawedModsDetails source lacks a pinned warframe_wiki revid/permanentUrl.");
    }

    if (
        wikiIronWakeLead.provider !== "warframe_wiki" ||
        typeof wikiIronWakeLead.revid !== "number" ||
        !Number.isInteger(wikiIronWakeLead.revid) ||
        wikiIronWakeLead.revid <= 0 ||
        typeof wikiIronWakeLead.permanentUrl !== "string" ||
        !wikiIronWakeLead.permanentUrl.includes(`oldid=${wikiIronWakeLead.revid}`)
    ) {
        throw new Error("Iron Wake Flawed Mods wikiIronWakeLead source lacks a pinned warframe_wiki revid/permanentUrl.");
    }

    if (
        dePatchNotesHotfix3401.provider !== "de_official" ||
        typeof dePatchNotesHotfix3401.slug !== "string" ||
        dePatchNotesHotfix3401.slug.trim().length === 0 ||
        typeof dePatchNotesHotfix3401.url !== "string" ||
        !dePatchNotesHotfix3401.url.startsWith("https://www.warframe.com/")
    ) {
        throw new Error("Iron Wake Flawed Mods dePatchNotesHotfix3401 source lacks a valid official DE patch notes URL/slug.");
    }

    const detailsExcerpt = verifySourceExcerptDigest(
        "wikiFlawedModsDetails",
        wikiFlawedModsDetails.excerpt,
        wikiFlawedModsDetails.excerptSha256,
    );
    const notesExcerpt = verifySourceExcerptDigest(
        "wikiFlawedModsNotes",
        wikiFlawedModsNotes.excerpt,
        wikiFlawedModsNotes.excerptSha256,
    );
    const hotfixExcerpt = verifySourceExcerptDigest(
        "dePatchNotesHotfix3401",
        dePatchNotesHotfix3401.excerpt,
        dePatchNotesHotfix3401.excerptSha256,
    );
    const ironWakeExcerpt = verifySourceExcerptDigest(
        "wikiIronWakeLead",
        wikiIronWakeLead.excerpt,
        wikiIronWakeLead.excerptSha256,
    );

    const tierMatch = detailsExcerpt.match(
        /([\d,]+)\s+Credits\s+for\s+common\s+rarity,\s*([\d,]+)\s+Credits\s+for\s+uncommon\s+and\s+([\d,]+)\s+Credits\s+for\s+rare/i,
    );
    if (!tierMatch) {
        throw new Error(
            "Unable to parse Common/Uncommon/Rare Iron Wake Credit tiers from Flawed_Mods#Details evidence excerpt.",
        );
    }
    const commonCredits = parsePositiveCreditAmount(tierMatch[1]!);
    const uncommonCredits = parsePositiveCreditAmount(tierMatch[2]!);
    const rareCredits = parsePositiveCreditAmount(tierMatch[3]!);

    const antitoxinMatch = hotfixExcerpt.match(
        /Fixed\s+the\s+(Flawed\s+Antitoxin)\s+Mod\s+being\s+[\d.,]+k?\s+Platinum\s+instead\s+of\s+([\d.,]+)(k)?\s+Credits\s+in\s+the\s+Steel\s+Meridian\s+Surplus/i,
    );
    if (!antitoxinMatch) {
        throw new Error(
            "Unable to parse Flawed Antitoxin Hotfix 34.0.1 Credit override from official DE patch notes excerpt.",
        );
    }
    const antitoxinModName = antitoxinMatch[1]!.replace(/\s+/g, " ").trim();
    const antitoxinCredits = parsePositiveCreditAmount(antitoxinMatch[2]!, antitoxinMatch[3]);

    const excludedMatch = notesExcerpt.match(
        /(Flawed\s+Ammo\s+Drum)\b[\s\S]*?only\s+Flawed\s+Mod\s+that\s+cannot\s+be\s+purchased\s+at\s+Iron\s+Wake/i,
    );
    if (!excludedMatch) {
        throw new Error(
            "Unable to parse Flawed Ammo Drum Iron Wake exclusion from Flawed_Mods#Notes evidence excerpt.",
        );
    }
    const excludedModName = excludedMatch[1]!.replace(/\s+/g, " ").trim();

    const questMatch = ironWakeExcerpt.match(
        /accessed\s+during\s+and\s+after\s+completion\s+of\s+the\s+(Chains\s+of\s+Harrow)\s+quest/i,
    );
    if (!questMatch) {
        throw new Error("Unable to parse Chains of Harrow access gate from Iron_Wake#Lead evidence excerpt.");
    }
    const accessQuest = questMatch[1]!.replace(/\s+/g, " ").trim();

    if (corpus) {
        const corpusFlawed = corpus.getPageWithSubpages("warframe_wiki", "Flawed Mods")?.primary;
        if (corpusFlawed) {
            const patchSec = corpusFlawed.fullAcquisitionSections.find((s) => /Patch History/i.test(s.headingPath));
            if (patchSec && !/Flawed\s+Antitoxin\s+Mod\s+being\s+10k\s+Platinum\s+instead\s+of\s+10k\s+Credits/i.test(patchSec.plainText)) {
                throw new Error(
                    "Pinned corpus Flawed Mods#Patch History does not corroborate Hotfix 34.0.1 Flawed Antitoxin 10k Credits fix.",
                );
            }
        }
        const corpusIronWake = corpus.getPageWithSubpages("warframe_wiki", "Iron Wake")?.primary;
        if (corpusIronWake) {
            const leadSec = corpusIronWake.fullAcquisitionSections.find((s) => /^Lead$/i.test(s.headingPath));
            if (leadSec && !/Chains\s+of\s+Harrow/i.test(leadSec.plainText)) {
                throw new Error("Pinned corpus Iron Wake#Lead does not corroborate Chains of Harrow access gate.");
            }
        }
    }

    return {
        tierCreditsByRarity: {
            common: commonCredits,
            uncommon: uncommonCredits,
            rare: rareCredits,
        },
        antitoxinOverride: {
            modName: antitoxinModName,
            internalName: FLAWED_ANTITOXIN_INTERNAL_NAME,
            credits: antitoxinCredits,
            patchSlug: dePatchNotesHotfix3401.slug,
            patchUrl: dePatchNotesHotfix3401.url,
        },
        excludedModName,
        accessQuest,
        detailsRevid: wikiFlawedModsDetails.revid,
        detailsPermanentUrl: wikiFlawedModsDetails.permanentUrl,
        ironWakeRevid: wikiIronWakeLead.revid,
        ironWakePermanentUrl: wikiIronWakeLead.permanentUrl,
    };
}

export function resolveIronWakeFlawedModOfferCost(params: {
    modName: string;
    internalName: string | null;
    rarity: unknown;
    pricing: ParsedIronWakeFlawedPricing;
}): {
    amount: number;
    rarityLabel: string;
    isAntitoxinOverride: boolean;
    rawSection: string;
} {
    const { modName, internalName, rarity, pricing } = params;
    if (typeof rarity !== "string" || rarity.trim().length === 0) {
        throw new Error(
            `Iron Wake Flawed Mod "${modName}" (${internalName ?? "unknown"}) is missing Rarity in Module:Mods/data; refusing to emit empty costs.`,
        );
    }
    const rarityLabel = rarity.trim();
    const rarityKey = rarityLabel.toLowerCase();
    if (rarityKey !== "common" && rarityKey !== "uncommon" && rarityKey !== "rare") {
        throw new Error(
            `Iron Wake Flawed Mod "${modName}" (${internalName ?? "unknown"}) has unmapped Rarity "${rarityLabel}" in Module:Mods/data; refusing to emit empty costs.`,
        );
    }

    const isAntitoxinOverride =
        modName === pricing.antitoxinOverride.modName ||
        internalName === pricing.antitoxinOverride.internalName;
    const amount = isAntitoxinOverride
        ? pricing.antitoxinOverride.credits
        : pricing.tierCreditsByRarity[rarityKey];

    const rawSection = isAntitoxinOverride
        ? `Module:Mods/data#IsFlawed (${rarityLabel}) + Flawed_Mods?oldid=${pricing.detailsRevid}#Details + DE Patch Notes ${pricing.antitoxinOverride.patchSlug} (${pricing.antitoxinOverride.modName} ${amount.toLocaleString("en-US")} Credits) + Iron_Wake?oldid=${pricing.ironWakeRevid}#Lead (${pricing.accessQuest})`
        : `Module:Mods/data#IsFlawed (${rarityLabel}) + Flawed_Mods?oldid=${pricing.detailsRevid}#Details + Iron_Wake?oldid=${pricing.ironWakeRevid}#Lead (${pricing.accessQuest})`;

    return {
        amount,
        rarityLabel,
        isAntitoxinOverride,
        rawSection,
    };
}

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
    | "syndicate_vendor_catalog"
    | "wiki_primary_mechanics";

export interface ParsedRewardQuantity {
    quantity: number;
    /** When the payout varies, quantity is its lower bound and quantityMax is its upper bound. */
    quantityMax?: number;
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

type WikiVendorRowReference = {
    vendorKey: string;
    listingIndex: number;
    revision: number;
    url: string;
    sha256: string;
    retrievedAtUtc: string;
};

function wikiVendorRowReference(module: WikiLuaModuleObservation | null, vendorKey: string, listingIndex: number): WikiVendorRowReference | undefined {
    return module?.resolvedTitle === WIKI_VENDOR_MODULE && module.revid && module.permanentUrl && module.sha256
        ? { vendorKey, listingIndex, revision: module.revid, url: module.permanentUrl, sha256: module.sha256,
            retrievedAtUtc: module.retrievedAtUtc }
        : undefined;
}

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
    refinement?: "intact" | "exceptional" | "flawless" | "radiant" | "unrefinable";
    tableFingerprint?: string;
    sourceTableId?: string;
    duplicateOfOccurrenceId?: string;
    /** A conflicting raw price or rank retained alongside its verified storefront replacement. */
    supersededByOccurrenceId?: string;
    /** Printed alternatives retained as evidence for one unresolved method, not two chances. */
    unresolvedRateOfOccurrenceId?: string;
    combinedSlotChances?: number[];
    chance: number | null;
    triggerChance?: number | null;
    effectiveChance?: number | null;
    /** DE prints an integer number of resource rolls, not a per-kill probability. */
    publishedResourceRolls?: { count: number; slotChance: number };
    rewardDurationSeconds?: number;
    chanceSemantics: ChanceSemantics;
    poolKey: string;
    slotIndex: number;
    slotCount: number;
    standingCost?: number;
    rankRequired?: number;
    rankUpReward?: boolean;
    entryFee?: OccurrenceEntryFee | null;
    costs?: OccurrenceCost[];
    /** An observed shop offer with no published price is not a free payout. */
    costsDisposition?: "known" | "unknown";
    recipeMeta?: OccurrenceRecipeMeta;
    regionalResourceEvidence?: Omit<RegionalEnemyResourceEvidence, "regionId"> & { regionId: string };
    regionalMissionEvidence?: RegionalMissionPickupEvidence;
    primarySources?: readonly PassBPrimarySourceRef[];
    publishedRows?: readonly { locator: string; excerpt: string }[];
    exportRecipePricePath?: string;
    availability?: OpportunityAvailability;
    /** Retained source data, not an independently expected active payout. */
    archiveOnly?: "ended_operation" | "ended_nightwave_season" | "legacy_nightwave_favour";
    /** The export grants access to the quest, not an inventory item. */
    questUnlockOnly?: true;
    /** Exact, source-side context for payouts whose source ID is shared. */
    sourceLocation?: string;
    sourceNodeId?: string;
    sourceVariant?: string;
    availabilityWindow?: string;
    /** The source identifies the payout but does not publish its quantity. */
    unknownQuantity?: true;
    acquisitionParentId?: string;
    exportLocator?: string;
    patchSource?: { url: string; revision: string; locator: string; sha256: string; excerpt: string };
    prerequisiteIds?: readonly string[];
    regionalBossCellEvidence?: RegionalBossCellEvidence;
    wikiVendorPackQuantityEvidence?: WikiVendorRowReference;
    wikiVendorOffer?: WikiVendorRowReference & {
        gate?: CraftingPrerequisite;
        unresolvedPrerequisite?: number | string;
        stock?: WikiVendorStock & { window: string };
        priceAliasCorroborated?: true;
    };
    marketBundleTitle?: string;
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

interface ExportQuestKey {
    name?: string;
    rewards?: Array<{ itemType?: string; amount?: number; rewardType?: string }>;
    chainStages?: Array<{
        key?: string;
        itemsToGiveWhenTriggered?: string[];
        messageToSendWhenTriggered?: { attachments?: string[]; countedAttachments?: ExportCountedItem[] };
    }>;
    missionReward?: { items?: string[]; countedItems?: ExportCountedItem[] };
}

interface ExportRegionEntry {
    name?: string;
    systemName?: string;
    nodeType?: number;
    missionType?: string;
    missionName?: string;
    tileset?: string;
    levelOverride?: string;
    hidden?: boolean;
    questReqs?: string[];
    questReq?: string;
    masteryReq?: number;
    miscItemFee?: ExportCountedItem;
    vipAgent?: string;
    challenges?: string[];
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
    initiationSacrifice?: { credits?: number; items?: ExportCountedItem[] };
    medallions?: Array<{ itemType: string; standing: number }>;
    favours?: ExportSyndicateFavour[];
    titles?: Array<{ level?: number; reward?: ExportCountedItem; storeItemReward?: string }>;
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
    components?: Array<{ Item: string; Amount?: number; Rarity?: string; Probability?: number; PityIncreaseRate?: number }>;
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
    parentName?: string;
    productCategory?: string;
    variantType?: string;
    creditsCost?: number;
    platinumCost?: number;
    primeSellingPrice?: number;
    purchaseQuantity?: number;
    excludeFromMarket?: boolean;
    defaultWeapon?: string;
    fillRate?: number;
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

interface WikiRelicDrop {
    Item?: string;
    Part?: string;
    Rarity?: string;
    ItemCount?: number;
}

interface WikiVoidModule {
    RelicData?: Record<string, { Drops?: WikiRelicDrop[] }>;
}

interface WfcdRelicEntry {
    uniqueName?: string;
    name?: string;
    codexSecret?: boolean;
    drops?: Array<{ location?: string }>;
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
    description?: string;
    codexSecret?: boolean;
    marketCost?: number;
    bpCost?: number;
    ducats?: number;
    components?: Array<{
        uniqueName?: string;
        name?: string;
        drops?: Array<{ type?: string }>;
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
            cost?: number;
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
    "wiki_primary_mechanics",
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
    PerrinSyndicate: SY.THE_PERRIN_SEQUENCE,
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
    [SY.THE_PERRIN_SEQUENCE]: true,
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
            !/^(?:Intact|Exceptional|Flawless|Radiant|Small|Medium|Large|Light|Mid|Dark|Bright|Flawed)$/i.test(inside)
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

type WikiVendorLuaRecord = WikiVendorTable;

const WIKI_SUB_VENDOR_TO_SYNDICATE: Readonly<
    Record<string, { syndicateId: string; vendorSubId: string; vendorName: string }>
> = {
    Otak: { syndicateId: "syndicate_entrati", vendorSubId: "otak", vendorName: "Otak" },
    "Unearth Citrine": { syndicateId: "syndicate_entrati", vendorSubId: "otak", vendorName: "Otak" },
    Son: { syndicateId: "syndicate_entrati", vendorSubId: "son", vendorName: "Son" },
    Daughter: { syndicateId: "syndicate_entrati", vendorSubId: "daughter", vendorName: "Daughter" },
    Father: { syndicateId: "syndicate_entrati", vendorSubId: "father", vendorName: "Father" },
    Grandmother: { syndicateId: "syndicate_entrati", vendorSubId: "grandmother", vendorName: "Grandmother" },
    "Fisher Hai-Luk": { syndicateId: "syndicate_ostron", vendorSubId: "hai-luk", vendorName: "Fisher Hai-Luk" },
    "Old Man Suumbaat": { syndicateId: "syndicate_ostron", vendorSubId: "suumbaat", vendorName: "Old Man Suumbaat" },
    "Master Teasonai": { syndicateId: "syndicate_ostron", vendorSubId: "teasonai", vendorName: "Master Teasonai" },
    Hok: { syndicateId: "syndicate_ostron", vendorSubId: "hok", vendorName: "Hok" },
    "The Business": { syndicateId: "syndicate_solaris_united", vendorSubId: "the-business", vendorName: "The Business" },
    Smokefinger: { syndicateId: "syndicate_solaris_united", vendorSubId: "smokefinger", vendorName: "Smokefinger" },
    "Rude Zuud": { syndicateId: "syndicate_solaris_united", vendorSubId: "rude-zuud", vendorName: "Rude Zuud" },
    Legs: { syndicateId: "syndicate_solaris_united", vendorSubId: "legs", vendorName: "Legs" },
    "Archimedean Yonta": { syndicateId: "syndicate_holdfasts", vendorSubId: "yonta", vendorName: "Archimedean Yonta" },
    Cavalero: { syndicateId: "syndicate_holdfasts", vendorSubId: "cavalero", vendorName: "Cavalero" },
    Hombask: { syndicateId: "syndicate_holdfasts", vendorSubId: "hombask", vendorName: "Hombask" },
    "Bird 3": { syndicateId: "syndicate_cavia", vendorSubId: "bird-3", vendorName: "Bird 3" },
    Amir: { syndicateId: "syndicate_the_hex", vendorSubId: "amir", vendorName: "Amir" },
    Aoi: { syndicateId: "syndicate_the_hex", vendorSubId: "aoi", vendorName: "Aoi" },
    Eleanor: { syndicateId: "syndicate_the_hex", vendorSubId: "eleanor", vendorName: "Eleanor" },
    Quincy: { syndicateId: "syndicate_the_hex", vendorSubId: "quincy", vendorName: "Quincy" },
    Flare: { syndicateId: "syndicate_the_hex", vendorSubId: "flare", vendorName: "Flare" },
    Kaya: { syndicateId: "syndicate_the_hex", vendorSubId: "kaya", vendorName: "Kaya" },
    Minerva: { syndicateId: "syndicate_the_hex", vendorSubId: "minerva", vendorName: "Minerva" },
    Velimir: { syndicateId: "syndicate_the_hex", vendorSubId: "velimir", vendorName: "Velimir" },
};

export function createCatalogResolverContext(params: {
    catalog: FullCatalog;
    dict: Readonly<Record<string, string>>;
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>;
    exportBoosterPacks: Readonly<Record<string, ExportBoosterPackDef>>;
    exportCustoms: Readonly<Record<string, PublicExportMarketRecord>>;
    exportFlavour: Readonly<Record<string, PublicExportMarketRecord>>;
    publicExportItemMaps: ReadonlyArray<{ file: string; map: Readonly<Record<string, { name?: string }>> }>;
    wfcdItems?: readonly WfcdAllItemEntry[];
    namedMods: NamedModIndex;
    wikiVendorsData?: Readonly<Record<string, WikiVendorLuaRecord>> | null;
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
        wikiVendorsData,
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
        // The internal Beginner variant can share the standard mod's display
        // name in the catalog. The wiki offer explicitly says Flawed.
        if (id.startsWith("mods:") && /\/Beginner\/|Beginner$/.test(rec.path)) {
            const baseName = dn.replace(/^Flawed\s+/i, "").replace(/\s*\(Flawed\)$/i, "");
            addAlias(`Flawed ${baseName}`, id);
        }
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

    // WFCD components sometimes carry both a finished part's path and the exact
    // published drop label for the separate blueprint. A component name by
    // itself does not identify a blueprint, or its parent weapon.
    for (const item of params.wfcdItems ?? []) {
        if (!item.name || !item.uniqueName) continue;
        for (const component of item.components ?? []) {
            if (!component.uniqueName || !component.name || !GENERIC_COMPONENT_SLOTS[normKey(component.name)]) continue;
            const label = `${item.name} ${component.name} Blueprint`;
            if (!component.drops?.some(({ type }) => type && normKey(type) === normKey(label))) continue;
            const [blueprintId, ...otherIds] = lookupSinglePathInCatalog(`${component.uniqueName}Blueprint`);
            if (blueprintId && otherIds.length === 0) addRecipeBpAlias(label, blueprintId);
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
    if (wikiVendorsData) {
        for (const [vendorName, vendorDef] of Object.entries(wikiVendorsData)) {
            const mapped = WIKI_SUB_VENDOR_TO_SYNDICATE[vendorName];
            if (!mapped || !Array.isArray(vendorDef?.Offerings)) continue;
            for (const rawOff of vendorDef.Offerings) {
                const itemName = Array.isArray(rawOff)
                    ? typeof rawOff[0] === "string"
                        ? rawOff[0]
                        : null
                    : rawOff && typeof rawOff === "object" && "1" in rawOff && typeof rawOff["1"] === "string"
                      ? rawOff["1"]
                      : null;
                if (!itemName) continue;
                const resolvedId = resolveLabel(itemName, { sourceKey: mapped.syndicateId }).resolution.canonicalId;
                if (!resolvedId) continue;
                const rec = catalog.recordsById[resolvedId as CatalogId];
                if (rec?.path) {
                    syndicateSubVendorByPath.set(`${mapped.syndicateId}::${rec.path}`, mapped);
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
        if (occ.duplicateOfOccurrenceId) continue;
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
    printedTables?: readonly PrintedOfficialTableRange[];
    sigilByAvatarRaw?: SigilByAvatarFile;
    wfcdRelicsRaw?: readonly WfcdRelicEntry[];
    wikiRelicData?: WikiVoidModule["RelicData"];
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { sigilByAvatarRaw, resolver, printedTables } = params;
    const normalizedRows = normalizeOfficialMissionRows([...params.rows]);
    const printedTableByRow = new Map<number, PrintedOfficialTableRange>();
    for (const range of printedTables ?? []) {
        for (let i = range.start; i < range.start + range.length; i++) printedTableByRow.set(i, range);
    }
    const combinedRows = combineHallowedFlameItemSlots(combineVerifiedMissionSlots(normalizedRows, printedTableByRow), printedTableByRow);
    const relicInputs = new Map<string, OccurrenceCost[]>();
    for (const relic of params.wfcdRelicsRaw ?? []) {
        const match = relic.name?.match(/^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+(\S+)\s+(Intact|Exceptional|Flawless|Radiant)$/i);
        if (!match) continue;
        const cost = consumedRelic(relic.uniqueName, relic.name!, resolver);
        if (!cost) continue;
        const key = `${dataSourceId(["relic", match[1]!, match[2]!])}|${match[3]!.toLowerCase()}`;
        const known = relicInputs.get(key);
        if (!known) relicInputs.set(key, [cost]);
        else if (!known.some(({ currencyOrItemId }) => currencyOrItemId === cost.currencyOrItemId)) known.push(cost);
    }
    const wikiSlotsBySourceId = new Map<string, WikiRelicDrop[]>();
    for (const [name, value] of Object.entries(params.wikiRelicData ?? {})) {
        const match = name.match(/^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+(\S+)$/i);
        if (match && value.Drops) wikiSlotsBySourceId.set(dataSourceId(["relic", match[1]!, match[2]!]), value.Drops);
    }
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

        // The published relic label normally counts blueprint copies. When the
        // Wiki identifies the same reward at this exact refinement/rarity, use
        // its slot count to reconcile mislabeled cells (e.g. Meso D1's common slot).
        if (section === "Relics" && parsed.batchRecipeQuantity !== undefined && resolution.canonicalId
            && resolver.recipeNumByCanonicalBpId.get(resolution.canonicalId) === 1) {
            const rates = Object.values(RELIC_QUALITY_PROBS).find(({ refinement }) => refinement === row.refinement);
            const candidateCounts = new Set(wikiSlotsBySourceId.get(row.sourceId)?.flatMap(({ Item, Part, Rarity, ItemCount }) => {
                if (normKey(`${Item ?? ""} ${Part ?? ""}`) !== normKey(parsed.baseLabel) || !rates) return [];
                const rate = rates[(Rarity ?? "").toUpperCase() as "COMMON" | "UNCOMMON" | "RARE"];
                return rate !== undefined && Math.abs(row.chance - rate) < 1e-9 ? [ItemCount ?? 1] : [];
            }));
            parsed.quantity = candidateCounts.size === 1 ? candidateCounts.values().next().value! : parsed.batchRecipeQuantity;
            delete parsed.batchRecipeQuantity;
        }
        const isEvent = row.isEvent ?? (section === "Transient" && /^data:transient\/hallowed-flame-/.test(row.sourceId) ? true : undefined);
        const hasTrigger = row.trigger !== undefined && row.trigger !== null;
        const chanceSemantics: ChanceSemantics = hasTrigger ? "enemy_trigger_x_conditional_slot" : "table_slot";
        const effectiveChance = hasTrigger ? Number((row.trigger! * row.chance).toPrecision(12)) : row.chance;
        const relicCosts = section === "Relics" ? relicInputs.get(`${row.sourceId}|${row.refinement}`) : undefined;
        const printedTable = printedTableByRow.get(rowIndex);
        const primaryRow = printedTable?.duplicateOfStart === undefined ? undefined : printedTable.duplicateOfStart + rowIndex - printedTable.start;
        const distinctStart = printedTable?.distinctTable ? printedTable.start : undefined;
        const duplicateOfOccurrenceId = primaryRow === undefined ? undefined : `official:${section}:${primaryRow}`;
        const combinedSlotChances = duplicateOfOccurrenceId ? undefined : combinedRows[rowIndex]?.combinedSlotChances;
        const poolKey = JSON.stringify([
            section,
            row.sourceId,
            row.gameMode ?? null,
            isEvent ?? false,
            row.rotation ?? null,
            row.stage ?? null,
            row.refinement ?? null,
            row.tableFingerprint ?? (distinctStart !== undefined ? `table:${distinctStart}` : null),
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
            ...(isEvent !== undefined ? { isEvent } : {}),
            ...(row.refinement ? { refinement: row.refinement } : {}),
            ...(row.tableFingerprint ? { tableFingerprint: row.tableFingerprint } : {}),
            ...(row.sourceTableId ? { sourceTableId: row.sourceTableId } : {}),
            ...(duplicateOfOccurrenceId ? { duplicateOfOccurrenceId } : {}),
            ...(combinedSlotChances ? { combinedSlotChances } : {}),
            ...(relicCosts?.length === 1 ? { costs: relicCosts } : {}),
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
        const seenTables = new Map<string, number>();
        for (const avatarEntry of sigilByAvatarRaw.sigilByAvatar) {
            if (!avatarEntry || typeof avatarEntry.source !== "string" || !Array.isArray(avatarEntry.items)) {
                continue;
            }
            const sourceName = avatarEntry.source.trim();
            const sourceId = `data:sigilbyavatar/${slugToken(sourceName)}`;
            const rawTrigger =
                typeof avatarEntry.sigilDropChance === "number" ? avatarEntry.sigilDropChance / 100 : 1;
            const tableKey = JSON.stringify([sourceName, rawTrigger, avatarEntry.items]);
            const start = sigilRowIndex;
            const duplicateStart = seenTables.get(tableKey);
            if (duplicateStart === undefined) seenTables.set(tableKey, start);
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
                    ...(duplicateStart === undefined ? {} : { duplicateOfOccurrenceId: `official:SigilByAvatar:${duplicateStart + sigilRowIndex - start}` }),
                    poolKey,
                    slotIndex: 0,
                    slotCount: 1,
                    ...resolution,
                });
                sigilRowIndex++;
            }
        }
    }

    reconcileCannonBatteryCopies(out, normalizedRows);
    assignExactSlotMultiplicity(out);
    annotateRepeatedCategoricalSlots(out);
    for (const table of printedTables ?? []) {
        if (table.duplicateOfStart === undefined) continue;
        for (let slot = 0; slot < table.length; slot++) {
            const copy = out[table.start + slot]!;
            const primary = out[table.duplicateOfStart + slot]!;
            copy.poolKey = primary.poolKey;
            copy.slotIndex = primary.slotIndex;
            copy.slotCount = primary.slotCount;
        }
    }
    return out;
}

function reconcileCannonBatteryCopies(occurrences: readonly IndependentOpportunityOccurrence[], rows: readonly OfficialRow[]): void {
    const pools = new Map<string, IndependentOpportunityOccurrence[]>();
    const related = /^(?:data:enemymod\/(?:mutalist-|bladeswarm-)?cannon-battery|data:resourcebyavatar\/(?:dreg|(?:mutalist-|bladeswarm-)?cannon-battery))$/;
    for (const occ of occurrences) {
        if (!related.test(occ.sourceId) || occ.duplicateOfOccurrenceId) continue;
        const table = pools.get(occ.poolKey);
        if (table) table.push(occ); else pools.set(occ.poolKey, [occ]);
        // An unlabeled Railjack resource cell does not publish the stack size.
        if (occ.section === "ResourceByAvatar" && /^data:resourcebyavatar\/(?:bladeswarm-)?cannon-battery$/.test(occ.sourceId)
            && occ.canonicalId?.startsWith("items:/Lotus/Types/Items/RailjackMiscItems/") && !/^\d+\s*X\b/i.test(occ.rawReward)) {
            occ.unknownQuantity = true;
        }
    }
    const tables = [...pools.values()];
    for (const table of tables) {
        if (!table.every(occ => rows[occ.rowIndex]?.suppressedDuplicate)) continue;
        const first = table[0]!;
        const alias = OFFICIAL_MOD_TABLE_DUPLICATE_ALIASES.find(entry => entry.duplicateSourceId === first.sourceId && entry.fingerprint === first.tableFingerprint);
        const matches = tables.filter(other => other[0]!.sourceId !== first.sourceId && (!alias || other[0]!.sourceId === alias.canonicalSourceId)
            && other[0]!.section === first.section && table.length === other.length && !rows[other[0]!.rowIndex]?.suppressedDuplicate
            && table.every((occ, i) => occ.rawReward === other[i]!.rawReward && occ.chance === other[i]!.chance
                && occ.triggerChance === other[i]!.triggerChance && occ.canonicalId === other[i]!.canonicalId));
        if (matches.length === 1) {
            for (const [index, occ] of table.entries()) occ.duplicateOfOccurrenceId = matches[0]![index]!.occurrenceId;
        }
    }
}

/** Two copies of a reward inside one complete categorical table are two slots,
 * unlike an identical second printing of the entire table. */
function annotateRepeatedCategoricalSlots(occurrences: readonly IndependentOpportunityOccurrence[]): void {
    const tables = new Map<string, IndependentOpportunityOccurrence[]>();
    for (const occurrence of occurrences) {
        if (occurrence.duplicateOfOccurrenceId || (occurrence.section !== "ModByAvatar" && occurrence.section !== "Keys")) continue;
        const table = tables.get(occurrence.poolKey);
        if (table) table.push(occurrence);
        else tables.set(occurrence.poolKey, [occurrence]);
    }
    for (const table of tables.values()) {
        if (!table.some(slot => slot.slotCount > 1 && slot.resolutionStatus === "resolved_exact")) continue;
        if (table.some(slot => slot.chance == null || slot.chance <= 0 || slot.triggerChance !== table[0]!.triggerChance)
            || Math.abs(table.reduce((sum, slot) => sum + slot.chance!, 0) - 1) > table.length * 0.00005001) continue;
        const repeats = new Map<string, IndependentOpportunityOccurrence[]>();
        for (const slot of table) {
            if (slot.slotCount < 2 || slot.resolutionStatus !== "resolved_exact") continue;
            const group = repeats.get(slot.rawReward);
            if (group) group.push(slot);
            else repeats.set(slot.rawReward, [slot]);
        }
        for (const group of repeats.values()) {
            const first = group[0]!;
            if (group.length !== first.slotCount || group.some((slot, index) => slot.slotIndex !== index
                || slot.slotCount !== group.length || slot.canonicalId !== first.canonicalId
                || slot.parsed.quantity !== first.parsed.quantity || slot.parsed.quantityMax !== first.parsed.quantityMax)) continue;
            const chances = group.map(slot => slot.chance!);
            if (chances.reduce((sum, chance) => sum + chance, 0) <= 1) {
                for (const slot of group) slot.combinedSlotChances = chances;
            }
        }
    }
}

type RegionalInventoryInputs = {
    corpus: OnlineAcquisitionCorpus | null;
    officialRows: readonly OfficialRow[];
    officialSha256: string;
    resolver: Pick<CatalogResolverContext, "resolveLabel">;
};

function regionalRewardCandidates(resolver: RegionalInventoryInputs["resolver"], label: string): readonly string[] {
    const { resolution } = resolver.resolveLabel(label, { preferredNamespace: "items" });
    return resolution.resolutionStatus === "resolved_exact" || resolution.resolutionStatus === "ambiguous_candidates"
        ? resolution.candidateIds : [];
}

/** The published slot applies only after a regional resource roll, whose rate is unknown here. */
export function enumerateIndependentRegionalMissionPickups(params: Pick<RegionalInventoryInputs, "corpus" | "resolver"> & {
    exportRegions: Readonly<Record<string, ExportRegionEntry>>;
    dict: Readonly<Record<string, string>>;
}): IndependentOpportunityOccurrence[] {
    const candidates = new Map<string, readonly string[]>();
    return readIndependentRegionalMissionPickups({ ...params, resolveRewardCandidateIds: (label) => {
        const cached = candidates.get(label);
        if (cached) return cached;
        const ids = regionalRewardCandidates(params.resolver, label);
        candidates.set(label, ids);
        return ids;
    } }).map(({ sourceId, gameMode, reward, rewardItemId, quantityMin, quantityMax, chance, rowIndex, evidence }): IndependentOpportunityOccurrence => {
        const entry = evidence.itemEntry;
        return {
            occurrenceId: `regional-mission-pickup:${evidence.nodeTag}:${rewardItemId}`,
            dataset: "wiki_primary_mechanics",
            section: "RegionalMissionPickups",
            rawSection: `${evidence.membership.locator} + ${evidence.selection.locator}`,
            rowIndex, sourceId, sourceLabel: evidence.locationLabel, stage: entry ? MERROW_STAGE_LABEL : REGIONAL_MISSION_PICKUP_STAGE, gameMode,
            rawReward: reward, unwrappedPath: rewardItemId.slice("items:".length),
            parsed: { quantity: quantityMin, quantityMax, baseLabel: reward },
            chance, triggerChance: null, effectiveChance: null, chanceSemantics: "table_slot",
            poolKey: JSON.stringify(["RegionalMissionPickups", evidence.nodeTag, rewardItemId]), slotIndex: 0, slotCount: 1,
            regionalMissionEvidence: evidence, resolutionStatus: "resolved_exact", canonicalId: rewardItemId, candidateIds: [rewardItemId],
            ...(entry ? {
                availability: "current",
                entryFee: { itemPath: entry.itemId.slice("items:".length), canonicalItemId: entry.itemId, count: entry.minimumHeld, consumed: false },
                costs: [{ kind: "item", currencyOrItemId: entry.itemId, rawLabel: "Judgement Points", amount: entry.consumedOnCompletion, consumed: true }],
                exportLocator: `ExportRegions.json#${evidence.nodeTag}.miscItemFee`,
                primarySources: [{ ...entry.evidence, url: entry.evidence.permanentUrl }],
            } : {}),
            resolutionNote: "Exact exported ground mission and Wiki regional selection cell; the outer enemy/container roll remains unknown.",
        };
    });
}

/** Compose the independent DE roll and Wiki regional slot; neither alone identifies the payout. */
export function enumerateIndependentRegionalEnemyResourceOccurrences(params: RegionalInventoryInputs): IndependentOpportunityOccurrence[] {
    const inputs = { ...params, resolveRewardCandidateIds: (label: string) => regionalRewardCandidates(params.resolver, label) };
    const payouts = readIndependentRegionalEnemyResourcePayouts(inputs);
    payouts.push(...readIndependentSalvageContainerPayouts(inputs));
    return payouts.map(({ sourceId, enemy, rewardItemId, reward, quantityMin, quantityMax, chance, triggerChance, rowIndex, evidence }) => {
        const section = evidence.containerTable ? "RegionalEnemyContainerResources" : "RegionalEnemyResources";
        const prefix = evidence.containerTable ? "regional-container-resource" : "regional-enemy-resource";
        return {
            occurrenceId: `${prefix}:${evidence.regionId}:${sourceId.slice("data:resourcebyavatar/".length)}:${slugToken(reward)}`,
            dataset: "wiki_primary_mechanics",
            section,
            rawSection: `${evidence.outerRoll.locator} + ${evidence.selection.locator} + ${evidence.membership.locator}`,
            rowIndex,
            sourceId,
            sourceLabel: `${enemy} (${evidence.locationLabel})`,
            stage: evidence.stageLabel ?? (evidence.minimumMissionLevel === 30 ? "Defeat the enemy in a level 30+ Void mission"
                : evidence.excludedGameMode === "Survival" ? "Defeat the enemy in an applicable non-Survival mission"
                    : "Defeat the enemy where it spawns"),
            rawReward: reward,
            unwrappedPath: rewardItemId.slice("items:".length),
            parsed: quantityMin === quantityMax ? { quantity: quantityMin, baseLabel: reward }
                : { quantity: quantityMin, quantityMax, baseLabel: reward },
            chance,
            triggerChance,
            effectiveChance: Number((triggerChance * chance).toPrecision(12)),
            chanceSemantics: "enemy_trigger_x_conditional_slot",
            poolKey: JSON.stringify([section, sourceId, evidence.regionId]),
            slotIndex: 0,
            slotCount: 1,
            regionalResourceEvidence: evidence,
            resolutionStatus: "resolved_exact",
            canonicalId: rewardItemId,
            candidateIds: [rewardItemId],
            resolutionNote: "Exact Region Resource selection cell and catalog path for the documented source and region.",
        };
    });
}

export function enumerateIndependentRegionalBossCellOccurrences(params: RegionalInventoryInputs): IndependentOpportunityOccurrence[] {
    const section = "RegionalBossEnemyCells";
    return readIndependentRegionalBossCellPayouts({
        ...params, resolveRewardCandidateIds: label => regionalRewardCandidates(params.resolver, label),
    }).map(({ sourceId, sourceHeader, rewardItemId, reward, quantityMin, chance, triggerChance, slotIndex, evidence }) => ({
        occurrenceId: `regional-boss-cell:${sourceId}:${evidence.nodeId}:${slotIndex}`,
        dataset: "wiki_primary_mechanics",
        section,
        rawSection: [evidence.table[slotIndex].locator, evidence.mission.locator, ...(evidence.selection ? [evidence.selection.locator] : [])].join(" + "),
        rowIndex: slotIndex,
        sourceId,
        sourceLabel: `${sourceHeader} (${evidence.locationLabel})`,
        stage: "Regional resource drop",
        rawReward: reward,
        unwrappedPath: rewardItemId.slice("items:".length),
        parsed: { quantity: quantityMin, baseLabel: reward },
        chance,
        triggerChance,
        effectiveChance: Number((triggerChance * chance).toPrecision(12)),
        chanceSemantics: "enemy_trigger_x_conditional_slot",
        poolKey: JSON.stringify([section, sourceId, evidence.nodeId]),
        slotIndex,
        slotCount: 2,
        regionalBossCellEvidence: evidence,
        resolutionStatus: "resolved_exact",
        canonicalId: rewardItemId,
        candidateIds: [rewardItemId],
        resolutionNote: slotIndex === 1 ? "Direct Cell slot in the exact boss resource table and assassination encounter."
            : "Separate Region Resource slot and exact Orokin Cell cell in the encounter's regional pool.",
    }));
}

function enumerateExportRegionsOccurrences(params: {
    exportRegions: Readonly<Record<string, ExportRegionEntry>>;
    exportKeys: Readonly<Record<string, ExportQuestKey>>;
    corpus: OnlineAcquisitionCorpus | null;
    dict: Readonly<Record<string, string>>;
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { exportRegions, exportKeys, corpus, dict, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    const junction = wikiSection(corpus, "Junction", "Mechanics");
    const questUnlock = junction?.wikitext.split("\n").find(line => line.startsWith("In addition to Star Chart progression, completing a Junction grants ")
        && line.includes("and/or [[Quest]]s."));
    const unlockProof = junction && questUnlock ? [wikiSource(junction.page, junction.locator, questUnlock)] : undefined;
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
            for (const [index, rawItemPath] of mr.items.entries()) {
                if (typeof rawItemPath !== "string") continue;
                const { primaryUnwrapped } = unwrapStoreItemPaths(rawItemPath);
                const res = resolver.resolvePath(rawItemPath);
                const quest = exportKeys[primaryUnwrapped];
                const questUnlockOnly = isJunction && !!quest?.name && !!quest.chainStages?.length
                    && (res.canonicalId === `quest:${primaryUnwrapped}` || res.canonicalId === `items:${primaryUnwrapped}`);
                out.push({
                    ...(questUnlockOnly ? { questUnlockOnly: true as const, primarySources: unlockProof,
                        exportLocator: `ExportRegions.json#${nodeTag}.missionReward.items[${index}]` } : {}),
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
    wikiVendorsData: Readonly<Record<string, WikiVendorTable>> | null;
    wikiVendorModule: WikiLuaModuleObservation | null;
}): IndependentOpportunityOccurrence[] {
    const { exportSyndicates, exportVendors, exportRecipes, dict, resolver, wikiVendorsData, wikiVendorModule } = params;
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
        const nightwave = /^RadioLegion(?:[23]|Intermission(?:[2-9]|1[0-6])?)?Syndicate$/.test(syndTag);
        for (const [favourIndex, fav] of rawSynd.favours.entries()) {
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

            const isEventSyndicate = /^RadioLegion.*Syndicate$/.test(syndTag) || syndTag === "EventSyndicate";
            // These legacy favours are copied between Radio Legion records. The
            // actual season track is titles[level]; even a rankUpReward flag in
            // favours does not authorize a different reward from that rank.
            const trackRank = nightwave && rawSynd.titles?.find(({ level }) => level === requiredLevel);
            const actualTrackPath = trackRank ? trackRank.storeItemReward || trackRank.reward?.ItemType : undefined;
            const isLegacyFavour = !!actualTrackPath && standingCost === 0 && creditsCost === 0
                && unwrapStoreItemPaths(actualTrackPath).primaryUnwrapped !== rawUnwrapped
                && (requiredLevel === 1 && !rankUpReward && rawUnwrapped === "/Lotus/Upgrades/Skins/Sigils/LoginSigilA"
                    || requiredLevel === 3 && rankUpReward && rawUnwrapped === "/Lotus/Upgrades/Skins/Camo/DesertMarelokSkin");
            const batchQty = res.canonicalId ? resolver.recipeNumByCanonicalBpId.get(res.canonicalId) : undefined;
            const pack = wikiVendorsData && wikiVendorModule && readExportSyndicatePackQuantity(wikiVendorsData,
                `${syndTag}:${rawPath}`, standingCost, creditsCost, requiredLevel);
            const packQuantityEvidence = pack ? wikiVendorRowReference(wikiVendorModule, pack.vendorKey, pack.listingIndex) : undefined;
            out.push({
                occurrenceId: `export-syndicates:favour:${syndTag}:${rowIndex}`,
                dataset: "public_export_syndicates",
                section: "SyndicateFavours",
                rawSection: "ExportSyndicates.json#favours",
                exportLocator: `ExportSyndicates.json#${syndTag}.favours[${favourIndex}]`,
                rowIndex: rowIndex++,
                sourceId: syndTag,
                sourceLabel: effectiveLabel,
                ...(subVendor ? { vendorSubId: subVendor.vendorSubId } : {}),
                ...(isEventSyndicate ? { isEvent: true } : {}),
                ...(isLegacyFavour ? { archiveOnly: "legacy_nightwave_favour", availability: "historical",
                    exportLocator: `ExportSyndicates.json#${syndTag}.favours[${favourIndex}] and .titles[level=${requiredLevel}]` } : {}),
                rawReward: rawPath,
                unwrappedPath: primaryUnwrapped,
                parsed: {
                    quantity: pack && packQuantityEvidence ? pack.quantity : 1,
                    baseLabel: primaryUnwrapped,
                    ...(batchQty && batchQty > 1 ? { batchRecipeQuantity: batchQty } : {}),
                },
                ...(packQuantityEvidence ? { wikiVendorPackQuantityEvidence: packQuantityEvidence } : {}),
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
        const overframeResearch = overframeItems[blueprintPath]?.data?.ResearchIngredients;
        const hasResearchIngredients = Array.isArray(overframeResearch) && overframeResearch.length > 0;
        const clanTechMatch = blueprintPath.match(/\/ClanTech\/([^/]+)\//)?.[1];
        // Stubba (GrnUziBlueprint) and Quartakk (GrnFourBarrelRifleBlueprint) live under /ClanTech/Chemical/
        // in DE's file layout but are Ghoul Purge bounty/enemy drops, NOT Clan Dojo Chem Lab research.
        const isNonDojoGhoulBlueprint =
            blueprintPath === "/Lotus/Weapons/ClanTech/Chemical/GrnUziBlueprint"
            || blueprintPath === "/Lotus/Weapons/ClanTech/Chemical/GrnFourBarrelRifleBlueprint";
        const isClanResearch =
            !isNonDojoGhoulBlueprint
            && Boolean(rec.excludeFromMarket)
            && Boolean(clanTechMatch || hasResearchIngredients);
        const clanLabSourceId = isClanResearch
            ? (clanTechMatch && DOJO_LAB_SOURCES[clanTechMatch]) || "data:dojo/research"
            : undefined;
        const craftRowIndex = rowIndex++;
        const replicationRowIndex = clanLabSourceId ? rowIndex++ : null;
        const bpId = `items:${blueprintPath}`;
        const outId = `items:${rec.resultType}`;
        if (isExcludedFoundryBlueprintId(bpId) || isNonFoundryOutputCatalogId(outId)
            || isNonPlayableCatalogRecord(bpId) || isRecordUnresolvedReleaseHold(bpId)
            || isNonPlayableCatalogRecord(outId) || isRecordUnresolvedReleaseHold(outId)) continue;

        const bpRes = resolver.resolvePath(blueprintPath);
        const resultRes = resolver.resolvePath(rec.resultType);
        const outputCount = typeof rec.num === "number" && rec.num > 0 ? rec.num : 1;
        const buildPrice = typeof rec.buildPrice === "number" ? rec.buildPrice : 0;
        const buildTimeSeconds = typeof rec.buildTime === "number" ? rec.buildTime : 0;
        const consumeOnUse = Boolean(rec.consumeOnUse);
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
            occurrenceId: `export-recipes:craft:${blueprintPath}:${craftRowIndex}`,
            dataset: "public_export_recipes",
            section,
            rawSection: "ExportRecipes.json",
            rowIndex: craftRowIndex,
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

        if (clanLabSourceId && replicationRowIndex !== null) {
            const replicationCredits = rec.creditsCost;
            out.push({
                occurrenceId: `export-recipes:dojo-bp:${blueprintPath}:${replicationRowIndex}`,
                dataset: "public_export_recipes",
                section: "ClanDojoBlueprintReplication",
                rawSection: "ExportRecipes.json#ClanTech",
                rowIndex: replicationRowIndex,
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
                ...(replicationCredits !== undefined && Number.isSafeInteger(replicationCredits) && replicationCredits >= 0
                    ? { costs: replicationCredits === 0 ? [] : [{
                        kind: "credits" as const, currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: replicationCredits, consumed: true,
                    }] }
                    : {}),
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

function consumedRelic(path: string | undefined, name: string, resolver: CatalogResolverContext): OccurrenceCost | undefined {
    const canonicalId = path ? resolver.resolvePath(path).canonicalId : null;
    return canonicalId ? { kind: "item", currencyOrItemId: canonicalId, rawLabel: name, amount: 1, consumed: true } : undefined;
}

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
            const input = consumedRelic(relicPath, relicLabel, resolver);
            const costs = input ? [input] : undefined;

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
                    ...(costs ? { costs } : {}),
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
        const input = consumedRelic(relic.uniqueName, relicName, resolver);
        const costs = input ? [input] : undefined;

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
                ...(costs ? { costs } : {}),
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
        // Only BaroTreasureBox (Void Surplus) is a direct purchasable vendor loot-box table;
        // ModFuserResult (random Mod Transmutation roll pool), Arcane Dissolution packs,
        // Peely Pak sticker pools, 1999 Calendar packs, and generic Relic/Riven pack pools
        // are random container/transmutation tables rather than direct per-item Market routes.
        if (packPath !== "/Lotus/Types/BoosterPacks/BaroTreasureBox") continue;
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
                sourceId: "data:duviri/circuit/warframe-rewards",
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

const HISTORICAL_WIKI_OPERATION_VENDORS: Readonly<Record<string, string>> = {
    "Belly of the Beast": "Operation: Belly of the Beast",
    "Blood of Perita": "Operation: Blood of Perita",
    "Orphix Venom": "Operation: Orphix Venom",
    "Scarlet Spear": "Operation: Scarlet Spear",
    Taubound: "Epoch Operation: Taubound",
    "Eight Claw": "Operation: Eight Claw",
    "Ambulas Reborn": "Operation: Ambulas Reborn",
};

const WIKI_VENDOR_SOURCE_ID_OVERRIDES: Readonly<Record<string, string>> = {
    Market: "data:market/platinum",
    "Arbitration Honors": "data:vendor/arbitrations/galatea",
    "The Steel Path Honors": "data:vendor/steel-path/teshin",
    "Cephalon Simaris": "data:vendor/simaris",
    Varzia: "data:vendor/relay/varzia",
    Acrithis: "data:vendor/duviri/acrithis",
    "Exchange Scuttler Husks": "data:vendor/duviri/acrithis",
    "Enigma Archives": "data:vendor/duviri/acrithis",
    "Kullervo's Archive": "data:vendor/duviri/acrithis",
    "Ergo Glast Merchandise": "data:vendor/relay/ergo-glast",
    Atramentum: "data:vendor/relay/aspirant-zorba",
    "Unearth Citrine": "data:vendor/deimos/otak",
    Otak: "data:vendor/deimos/otak",
    Son: "data:vendor/deimos/son",
    Daughter: "data:vendor/deimos/daughter",
    "Nights of Naberus": "data:vendor/deimos/daughter",
    Father: "data:vendor/deimos/father",
    Grandmother: "data:vendor/deimos/grandmother",
    "Fisher Hai-Luk": "data:vendor/cetus/hai-luk",
    "Old Man Suumbaat": "data:vendor/cetus/suumbaat",
    "Master Teasonai": "data:vendor/cetus/teasonai",
    "Dog Days": "data:vendor/cetus/nakak/dog-days",
    "Koumei's Shrine": "data:vendor/cetus/koumei-shrine",
    Hok: "data:vendor/syndicate/ostron",
    "The Business": "data:vendor/fortuna/business",
    Smokefinger: "data:vendor/fortuna/smokefinger",
    "Rude Zuud": "data:vendor/syndicate/solaris-united",
    Legs: "data:vendor/syndicate/solaris-united",
    Ticker: "data:vendor/fortuna/ticker",
    "Star Days": "data:vendor/fortuna/ticker",
    Hombask: "data:vendor/syndicate/the-holdfasts",
    Cavalero: "data:vendor/syndicate/the-holdfasts",
    "Archimedean Yonta": "data:vendor/zariman/yonta",
    "Archimedean Supplies": "data:vendor/zariman/yonta",
    "Bird 3": "data:vendor/sanctum/cavia",
    "Research Dante": "data:vendor/sanctum/loid",
    "Release Vestigial Motes": "data:vendor/earth/ordis/vestigial-motes",
    Palladino: "data:vendor/iron-wake/palladino",
    Roathe: "data:vendor/roathe/la-cathedrale",
    "Chief Neressh": "data:vendor/tau/chief-neressh",
    Amir: "data:vendor/syndicate/the-hex",
    Aoi: "data:vendor/syndicate/the-hex",
    Eleanor: "data:vendor/syndicate/the-hex",
    Quincy: "data:vendor/syndicate/the-hex",
    Velimir: "data:vendor/hollvania/the-hex",
    Minerva: "data:vendor/hollvania/the-hex",
    Flare: "data:vendor/hollvania/flare",
    Kaya: "data:vendor/hollvania/peely-pak",
    Nightwave: "data:nightwave/cred-offerings",
    "Arbiters of Hexis": "data:vendor/syndicate/arbiters-of-hexis",
    "Cephalon Suda": "data:vendor/syndicate/cephalon-suda",
    "New Loka": "data:vendor/syndicate/new-loka",
    "The Perrin Sequence": "data:vendor/syndicate/the-perrin-sequence",
    "Red Veil": "data:vendor/syndicate/red-veil",
    "Steel Meridian": "data:vendor/syndicate/steel-meridian",
    Conclave: "data:vendor/syndicate/conclave",
    Necraloid: "data:vendor/syndicate/necraloid",
    "The Quills": "data:vendor/syndicate/the-quills",
    "Vox Solaris": "data:vendor/syndicate/vox-solaris",
    Ventkids: "data:vendor/syndicate/ventkids",
    "Kahl's Garrison": "data:vendor/syndicate/kahls-garrison",
    "Operational Supply": "data:vendor/syndicate/operational-supply",
    Nightcap: "data:vendor/fortuna/nightcap",
};

const SYNDICATE_ID_TO_STANDING_CURRENCY: Readonly<Record<string, string>> = {
    syndicate_arbiters_of_hexis: "currency:standing/arbiters-of-hexis",
    syndicate_cephalon_suda: "currency:standing/cephalon-suda",
    syndicate_conclave: "currency:standing/conclave",
    syndicate_entrati: "currency:standing/entrati",
    syndicate_necraloid: "currency:standing/necraloid",
    syndicate_cavia: "currency:standing/cavia",
    syndicate_operational_supply: "currency:standing/operational-supply",
    syndicate_the_hex: "currency:standing/the-hex",
    syndicate_kahls_garrison: "items:/Lotus/Types/Items/MiscItems/KahlCreds",
    syndicate_cephalon_simaris: "currency:standing/cephalon-simaris",
    syndicate_new_loka: "currency:standing/new-loka",
    syndicate_nightcap: "currency:standing/nightcap",
    syndicate_ostron: "currency:standing/ostron",
    syndicate_the_quills: "currency:standing/the-quills",
    [SY.THE_PERRIN_SEQUENCE]: "currency:standing/the-perrin-sequence",
    syndicate_red_veil: "currency:standing/red-veil",
    syndicate_solaris_united: "currency:standing/solaris-united",
    syndicate_ventkids: "currency:standing/ventkids",
    syndicate_vox_solaris: "currency:standing/vox-solaris",
    syndicate_steel_meridian: "currency:standing/steel-meridian",
    syndicate_holdfasts: "currency:standing/the-holdfasts",
    syndicate_the_holdfasts: "currency:standing/the-holdfasts",
};

function resolveCanonicalVendorStandingCurrency(vendorName: string): { kind: OccurrenceCost["kind"]; currencyOrItemId: string } {
    if (vendorName === "Chief Neressh") return { kind: "standing", currencyOrItemId: "currency:standing/cleaving-glaive" };
    if (vendorName === "Kahl's Garrison" || vendorName === "Chipper") {
        return { kind: "item", currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/KahlCreds" };
    }
    const sub = WIKI_SUB_VENDOR_TO_SYNDICATE[vendorName];
    if (sub && SYNDICATE_ID_TO_STANDING_CURRENCY[sub.syndicateId]) {
        const id = SYNDICATE_ID_TO_STANDING_CURRENCY[sub.syndicateId]!;
        return { kind: id.startsWith("items:") ? "item" : "standing", currencyOrItemId: id };
    }
    return { kind: "standing", currencyOrItemId: `currency:standing/${slugToken(vendorName)}` };
}

function parseWikiVendorCost(
    rawCost: unknown,
    defaultCurrency: string | readonly string[] | undefined,
    vendorName: string,
    itemName: string,
    resolver: CatalogResolverContext,
): { costs: OccurrenceCost[]; standingCost?: number; priceAliasCorroborated?: true } {
    const costs: OccurrenceCost[] = [];
    let standingCost: number | undefined;
    let priceAliasCorroborated: true | undefined;
    const pushSingleCost = (label: string, amount: number) => {
        if (amount === 0) return;
        const scopedAlias = wikiVendorCostAlias(vendorName, itemName, label);
        if (scopedAlias) {
            costs.push({ kind: "item", currencyOrItemId: scopedAlias, rawLabel: label, amount, consumed: true });
            priceAliasCorroborated = true;
            return;
        }
        const lower = label.trim().toLowerCase();
        if (lower === "stock" && (vendorName === "Kahl's Garrison" || vendorName === "Chipper")) {
            costs.push({
                kind: "item",
                currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/KahlCreds",
                rawLabel: "Stock",
                amount,
                consumed: true,
            });
            return;
        }
        if (lower.includes("standing")) {
            const canonical = resolveCanonicalVendorStandingCurrency(vendorName);
            if (canonical.kind === "standing") standingCost = (standingCost ?? 0) + amount;
            costs.push({
                kind: canonical.kind,
                currencyOrItemId: canonical.currencyOrItemId,
                rawLabel: label === "Standing" ? `${vendorName} Standing` : label,
                amount,
                consumed: true,
            });
            return;
        }
        if (lower.includes("credit")) {
            costs.push({
                kind: "credits",
                currencyOrItemId: "currency:credits",
                rawLabel: "Credits",
                amount,
                consumed: true,
            });
            return;
        }
        if (lower.includes("platinum")) {
            costs.push({
                kind: "platinum",
                currencyOrItemId: "currency:platinum",
                rawLabel: "Platinum",
                amount,
                consumed: true,
            });
            return;
        }
        if (lower.includes("ducat")) {
            costs.push({
                kind: "ducats",
                currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks",
                rawLabel: "Ducats",
                amount,
                consumed: true,
            });
            return;
        }
        if (lower === "steel essence") {
            costs.push({
                kind: "item",
                currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/SteelEssence",
                rawLabel: "Steel Essence",
                amount,
                consumed: true,
            });
            return;
        }
        if (lower === "nakak pearl" || lower === "nakak pearls") {
            costs.push({
                kind: "item",
                currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/WaterFightBucks",
                rawLabel: "Nakak Pearl",
                amount,
                consumed: true,
            });
            return;
        }
        if (lower.includes("nora") && lower.includes("cred")) {
            costs.push({
                kind: "currency",
                currencyOrItemId: "currency:nightwave-cred",
                rawLabel: label,
                amount,
                consumed: true,
            });
            return;
        }
        if (lower === "regal aya") {
            costs.push({
                kind: "currency",
                currencyOrItemId: "currency:regal-aya",
                rawLabel: "Regal Aya",
                amount,
                consumed: true,
            });
            return;
        }
        const wikiCostItemAliases: Readonly<Record<string, string>> = {
            "nano spore": "items:/Lotus/Types/Items/MiscItems/Nanospores",
            "nano spores": "items:/Lotus/Types/Items/MiscItems/Nanospores",
            "nav coordinate": "items:/Lotus/Types/Items/MiscItems/NavCode",
            "nav coordinates": "items:/Lotus/Types/Items/MiscItems/NavCode",
            "river sliver": "items:/Lotus/Types/Items/MiscItems/RivenFragment",
            "riven sliver": "items:/Lotus/Types/Items/MiscItems/RivenFragment",
            "familial debt bond": "items:/Lotus/Types/Items/Solaris/DebtTokenE",
            "stormer horrasque tag": "items:/Lotus/Types/Items/Solaris/AnimalTagHorrasqueRare",
            "stock (kahl)": "items:/Lotus/Types/Items/MiscItems/KahlCreds",
            salvage: "items:/Lotus/Types/Items/MiscItems/Salvage",
        };
        const aliasedCostId = wikiCostItemAliases[lower];
        if (aliasedCostId) {
            costs.push({
                kind: "item",
                currencyOrItemId: aliasedCostId,
                rawLabel: label,
                amount,
                consumed: true,
            });
            return;
        }
        const resolved = resolver.resolveLabel(label);
        costs.push({
            kind: resolved.resolution.canonicalId ? "item" : "currency",
            currencyOrItemId: resolved.resolution.canonicalId ?? resolved.resolution.currencyId ?? null,
            rawLabel: label,
            amount,
            consumed: true,
        });
    };

    if (typeof rawCost === "number") {
        if (typeof defaultCurrency === "string" && defaultCurrency.trim()) {
            pushSingleCost(defaultCurrency, rawCost);
        } else if (rawCost > 0) {
            // A vendor table listing multiple currencies does not identify which currency a bare number prices.
            costs.push({
                kind: "currency",
                currencyOrItemId: null,
                rawLabel: Array.isArray(defaultCurrency) ? defaultCurrency.join(" / ") : "Unresolved vendor currency",
                amount: rawCost,
                consumed: true,
            });
        }
    } else if (rawCost && typeof rawCost === "object" && !Array.isArray(rawCost)) {
        for (const [label, amt] of Object.entries(rawCost as Record<string, unknown>)) {
            if (typeof amt === "number") {
                pushSingleCost(label, amt);
            }
        }
    }
    return { costs, standingCost, priceAliasCorroborated };
}

function ostronOfferKey(occ: IndependentOpportunityOccurrence, rank: string): string | undefined {
    const cost = occ.costs?.[0];
    if (!occ.canonicalId || occ.resolutionStatus !== "resolved_exact" || occ.costs?.length !== 1 || cost?.kind !== "standing"
        || !cost.consumed || cost.currencyOrItemId !== "currency:standing/ostron" || cost.amount == null) return undefined;
    const { quantity, quantityMax = quantity } = occ.parsed;
    return JSON.stringify([occ.canonicalId, rank, cost.amount, quantity, quantityMax]);
}

/** Keep the raw previews for audit, but do not turn copied NPC headings into offers. */
function markWfcdOstronStorefrontCopies(
    wikiOffers: readonly IndependentOpportunityOccurrence[],
    wfcdRows: readonly IndependentOpportunityOccurrence[],
    vendorTables: Readonly<Record<string, WikiVendorLuaRecord>>,
) {
    const listedItems = new Map<string, Set<string>>();
    const provenOffers = new Map<string, IndependentOpportunityOccurrence | null>();
    for (const occ of wikiOffers) {
        const listing = occ.wikiVendorOffer;
        if (!listing || WIKI_SUB_VENDOR_TO_SYNDICATE[listing.vendorKey]?.syndicateId !== "syndicate_ostron") continue;
        let items = listedItems.get(listing.vendorKey);
        if (!items) listedItems.set(listing.vendorKey, items = new Set());
        // Even an ambiguous listing at this NPC may be a distinct offer.
        items.add(normKey(occ.parsed.baseLabel));
        if (occ.canonicalId) items.add(occ.canonicalId);
        for (const id of occ.candidateIds) items.add(id);
        if (listing.unresolvedPrerequisite !== undefined || occ.rankRequired === undefined) continue;
        const rank = vendorTables[listing.vendorKey]?.Ranks?.[occ.rankRequired];
        const key = rank && ostronOfferKey(occ, rank);
        if (key) provenOffers.set(key, provenOffers.has(key) ? null : occ);
    }

    const previews = new Map<string, { row: IndependentOpportunityOccurrence; vendor: string }[]>();
    for (const row of wfcdRows) {
        const place = /^Ostron \(([^()]+)\), ([^,]+)$/.exec(row.stage ?? "");
        if (!place) continue;
        const [, vendor, rank] = place;
        if (!listedItems.has(vendor!)) continue;
        const annotation = row.parsed.vendorAnnotation;
        // An annotated row can witness the original only if it names the same NPC as the heading.
        if (annotation && normKey(annotation) !== normKey(vendor!)
            && normKey(annotation) !== WIKI_SUB_VENDOR_TO_SYNDICATE[vendor!]?.vendorSubId) continue;
        const key = ostronOfferKey(row, rank!);
        if (!key || !provenOffers.get(key)) continue;
        const entry = { row, vendor: vendor! };
        const group = previews.get(key);
        if (group) group.push(entry);
        else previews.set(key, [entry]);
    }

    for (const [key, rows] of previews) {
        const proof = provenOffers.get(key)!;
        const owner = proof.wikiVendorOffer!.vendorKey;
        // The same exact price, rank and quantity must also occur under the proven owner in WFCD.
        if (!rows.some(({ vendor }) => vendor === owner)) continue;
        for (const { row, vendor } of rows) {
            const items = listedItems.get(vendor)!;
            if (vendor === owner || row.parsed.vendorAnnotation || items.has(row.canonicalId!) || items.has(normKey(row.parsed.baseLabel))) continue;
            row.duplicateOfOccurrenceId = proof.occurrenceId;
        }
    }
}

export function enumeratePrimaryWikiVendorAndCitrineOccurrences(params: {
    wikiVendorsData: Readonly<Record<string, WikiVendorLuaRecord>> | null;
    wikiVendorModule: WikiLuaModuleObservation | null;
    wikiBaroData: Readonly<Record<string, unknown>> | null;
    wikiBaroModule: WikiLuaModuleObservation | null;
    wfcdSyndicatesRaw: WfcdSyndicatesFile;
    wfcdRelicsRaw: readonly WfcdRelicEntry[];
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>;
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { wikiVendorsData, wikiVendorModule, wikiBaroData, wikiBaroModule, wfcdSyndicatesRaw, wfcdRelicsRaw, exportRecipes, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    let rowIndex = 0;

    // 1. Primary Warframe Wiki Module:Vendors/data (all 70 vendors including Unearth Citrine, Otak, Arbitration Honors, Varzia, Atramentum)
    if (wikiVendorsData) {
        for (const [vendorName, vendorDef] of Object.entries(wikiVendorsData)) {
            if (!vendorDef || !Array.isArray(vendorDef.Offerings)) continue;
            const mappedSub = WIKI_SUB_VENDOR_TO_SYNDICATE[vendorName];
            const primarySourceId =
                WIKI_VENDOR_SOURCE_ID_OVERRIDES[vendorName] ??
                (mappedSub ? `${mappedSub.syndicateId}/${mappedSub.vendorSubId}` : `data:vendor/wiki/${slugToken(vendorName)}`);

            for (const [index, rawOff] of vendorDef.Offerings.entries()) {
                const listing = readWikiVendorListing(rawOff, vendorDef.Ranks);
                if (!listing) continue;
                const { name: itemName, type: itemType, price: rawCost, quantity, prerequisite } = listing;
                const rankRequired = typeof prerequisite === "number" ? prerequisite : undefined;

                const isSomachord = /somachord/i.test(itemType);
                const preferredNamespace: "mods" | "items" | undefined =
                    /mod|arcane/i.test(itemType) ? "mods" : isSomachord ? "items" : undefined;
                const { parsed, resolution: rawRes } = isSomachord && itemName.toLowerCase() === "crash course"
                    ? { parsed: { quantity: 1, baseLabel: itemName }, resolution: resolver.resolvePath("/Lotus/Types/Items/SongItems/CrashCourseSongItem") }
                    : resolver.resolveLabel(itemName, {
                          sourceKey: mappedSub?.syndicateId ?? primarySourceId,
                          ...(preferredNamespace ? { preferredNamespace } : {}),
                      });
                parsed.quantity = quantity;

                // Filter false cross-planet trophy / Conclave Steel Meridian sigil label collisions
                if (
                    rawRes.canonicalId && (
                        (rawRes.canonicalId.includes("/Eidolon/TrophyBlueprints/") && (primarySourceId.includes("/fortuna/") || primarySourceId.includes("/solaris")))
                        || (rawRes.canonicalId.includes("/Solaris/TrophyBlueprints/") && (primarySourceId.includes("/cetus/") || primarySourceId.includes("/ostron")))
                        || (rawRes.canonicalId.startsWith("items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilSteelMeridian") && primarySourceId === "data:vendor/syndicate/conclave")
                    )
                ) {
                    continue;
                }

                // Redirect Warframe *Component to *Blueprint when ExportRecipes marks it as a craftable component blueprint
                const compPath =
                    rawRes.canonicalId?.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/") &&
                    rawRes.canonicalId.endsWith("Component")
                        ? rawRes.canonicalId.slice("items:".length)
                        : null;
                const bpRedirectPath = compPath ? compPath.replace(/Component$/, "Blueprint") : null;
                const resolution =
                    bpRedirectPath && exportRecipes[bpRedirectPath]?.resultType === compPath
                        ? resolver.resolvePath(bpRedirectPath)
                        : rawRes;

                const { costs, standingCost, priceAliasCorroborated } = parseWikiVendorCost(rawCost, vendorDef.Currency, vendorName, itemName, resolver);
                const effectiveSourceId =
                    vendorName === "Market" && costs.length > 0 && costs.every((c) => c.kind === "credits")
                        ? "data:market/credits"
                        : primarySourceId;
                const stock = wikiVendorStock(vendorName, listing);
                const isHistoricalVendor = Boolean(HISTORICAL_WIKI_OPERATION_VENDORS[vendorName]);
                const isEventVendor = isHistoricalVendor || stock?.repeatability === "event-limited";
                const listingIndex = index + 1;
                const locator = wikiVendorListingLocator(vendorName, listingIndex);
                const tableId = wikiVendorTableId(vendorName, listingIndex);
                const gate = wikiVendorGate(vendorName, prerequisite);
                const rowRef = vendorName !== "Market" ? wikiVendorRowReference(wikiVendorModule, vendorName, listingIndex) : undefined;
                const unresolvedPrerequisite = !gate && (prerequisite || stock?.unmodeledPrerequisite);
                const wikiVendorOffer: IndependentOpportunityOccurrence["wikiVendorOffer"] = rowRef ? { ...rowRef,
                    ...(gate ? { gate } : {}), ...(unresolvedPrerequisite ? { unresolvedPrerequisite } : {}),
                    ...(stock ? { stock } : {}), ...(priceAliasCorroborated ? { priceAliasCorroborated } : {}) } : undefined;

                if (vendorName === "Unearth Citrine") {
                    out.push({
                        occurrenceId: `vendor-lua:otak-citrine:${slugToken(itemName)}:${rowIndex}`,
                        dataset: "syndicate_vendor_catalog",
                        section: "OtakCitrineExchange",
                        rawSection: wikiVendorOffer ? locator : "Module:Vendors/data#Unearth Citrine",
                        ...(wikiVendorOffer ? { wikiVendorOffer, sourceTableId: tableId } : {}),
                        rowIndex: rowIndex++,
                        sourceId: "data:vendor/deimos/otak",
                        sourceLabel: "Entrati / Otak (Unearth Citrine, Deimos)",
                        vendorSubId: "otak",
                        rawReward: itemName,
                        parsed,
                        chance: 1,
                        effectiveChance: 1,
                        chanceSemantics: "vendor_offer",
                        poolKey: JSON.stringify(wikiVendorOffer ? ["OtakCitrineExchange", tableId] : ["OtakCitrineExchange", "data:vendor/deimos/otak"]),
                        slotIndex: 0,
                        slotCount: 1,
                        rankRequired: 0,
                        costs,
                        ...resolution,
                    });
                    continue;
                }

                const section =
                    vendorName === "Varzia"
                        ? "PrimeResurgenceVarzia"
                        : vendorName === "Arbitration Honors"
                          ? "ArbitrationHonors"
                          : "SyndicateVendorOfferings";
                out.push({
                    occurrenceId: `vendor-lua:${slugToken(vendorName)}:${rowIndex}`,
                    dataset: "syndicate_vendor_catalog",
                    section,
                    rawSection: wikiVendorOffer ? locator : `${WIKI_VENDOR_MODULE}#${vendorName}`,
                    ...(wikiVendorOffer ? { wikiVendorOffer, sourceTableId: tableId } : {}),
                    rowIndex: rowIndex++,
                    sourceId: effectiveSourceId,
                    sourceLabel: mappedSub ? `${vendorName} (${mappedSub.syndicateId})` : vendorName,
                    ...(mappedSub ? { vendorSubId: mappedSub.vendorSubId } : {}),
                    ...(isEventVendor ? { isEvent: true } : {}),
                    rawReward: itemName,
                    parsed,
                    chance: null,
                    chanceSemantics: "vendor_offer",
                    poolKey: JSON.stringify(wikiVendorOffer ? [section, tableId] : [section, effectiveSourceId, rankRequired ?? 0]),
                    slotIndex: 0,
                    slotCount: 1,
                    ...(standingCost !== undefined ? { standingCost } : {}),
                    ...(rankRequired !== undefined ? { rankRequired } : {}),
                    costs,
                    ...resolution,
                });
            }
        }
    }

    // 2. Primary Warframe Wiki Module:Baro/data (Baro Ki'Teer Void Trader)
    const baroItems =
        wikiBaroData && typeof wikiBaroData.Items === "object" && wikiBaroData.Items !== null
            ? (wikiBaroData.Items as Record<string, unknown>)
            : null;
    if (baroItems && wikiBaroModule?.resolvedTitle === "Module:Baro/data" && wikiBaroModule.revid
        && wikiBaroModule.permanentUrl && wikiBaroModule.sha256) {
        for (const [rawName, rawVal] of Object.entries(baroItems)) {
            if (!rawVal || typeof rawVal !== "object") continue;
            const rec = rawVal as Record<string, unknown>;
            const ducats = typeof rec.DucatCost === "number" ? rec.DucatCost : null;
            const credits = typeof rec.CreditCost === "number" ? rec.CreditCost : null;
            const baroTypeStr = typeof rec.Type === "string" ? rec.Type : "";
            const { parsed, resolution } = resolver.resolveLabel(rawName, {
                preferredNamespace: /\b(?:mod|arcane)\b/i.test(baroTypeStr) ? "mods" : undefined,
            });
            const costs: OccurrenceCost[] = [];
            if (ducats !== null && ducats > 0) {
                costs.push({
                    kind: "ducats",
                    currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks",
                    rawLabel: "Ducats",
                    amount: ducats,
                    consumed: true,
                });
            }
            if (credits !== null && credits > 0) {
                costs.push({
                    kind: "credits",
                    currencyOrItemId: "currency:credits",
                    rawLabel: "Credits",
                    amount: credits,
                    consumed: true,
                });
            }
            const locator = `${wikiBaroModule.resolvedTitle}#Items[${rawName}]`;
            out.push({
                occurrenceId: `baro-lua:${slugToken(parsed.baseLabel)}:${rowIndex}`,
                dataset: "syndicate_vendor_catalog",
                section: "BaroVoidTrader",
                rawSection: locator,
                primarySources: [{ url: wikiBaroModule.permanentUrl, revision: wikiBaroModule.revid, locator,
                    sha256: wikiBaroModule.sha256, retrievedAtUtc: wikiBaroModule.retrievedAtUtc }],
                rowIndex: rowIndex++,
                sourceId: "data:baro/void-trader",
                sourceLabel: "Baro Ki'Teer (Void Trader)",
                rawReward: rawName,
                parsed,
                chance: null,
                chanceSemantics: "vendor_offer",
                poolKey: JSON.stringify(["BaroVoidTrader", locator]),
                slotIndex: 0,
                slotCount: 1,
                costs,
                ...resolution,
            });
        }
    }

    // 3. Prime Resurgence Varzia relic offers from Relics.json (for vaulted resurgence relics not currently in active rotation)
    const seenVarziaRelics = new Set<string>(
        out
            .filter((o) => o.sourceId === "data:vendor/relay/varzia" && o.canonicalId)
            .map((o) => o.canonicalId!),
    );
    const ayaId = resolver.resolvePath("/Lotus/Types/Items/MiscItems/SchismKey").canonicalId;
    for (const relic of wfcdRelicsRaw) {
        if (!relic || typeof relic.uniqueName !== "string" || typeof relic.name !== "string") continue;
        if (!/\bIntact$/i.test(relic.name)) continue;
        const hasVarziaDrop =
            Array.isArray(relic.drops) &&
            relic.drops.some(
                (d) => typeof d?.location === "string" && /varzia|prime resurgence/i.test(d.location),
            );
        if (!hasVarziaDrop) continue;
        const res = resolver.resolvePath(relic.uniqueName);
        if (!res.canonicalId || seenVarziaRelics.has(res.canonicalId)) continue;
        seenVarziaRelics.add(res.canonicalId);
        const baseName = relic.name.replace(/\s+Intact$/i, " Relic").trim();
        out.push({
            occurrenceId: `varzia-relic:${slugToken(baseName)}:${rowIndex}`,
            dataset: "syndicate_vendor_catalog",
            section: "PrimeResurgenceVarzia",
            rawSection: "external/warframe-items/raw/Relics.json#Varzia",
            rowIndex: rowIndex++,
            sourceId: "data:vendor/relay/varzia",
            sourceLabel: "Varzia (Prime Resurgence, Maroo's Bazaar)",
            rawReward: baseName,
            unwrappedPath: relic.uniqueName,
            parsed: { quantity: 1, baseLabel: baseName },
            chance: null,
            chanceSemantics: "vendor_offer",
            poolKey: JSON.stringify(["PrimeResurgenceVarzia", "data:vendor/relay/varzia"]),
            slotIndex: 0,
            slotCount: 1,
            costs: [
                {
                    kind: "item",
                    currencyOrItemId: ayaId,
                    rawLabel: "Aya",
                    amount: 1,
                    consumed: true,
                },
            ],
            ...res,
        });
    }

    // 4. WFCD Syndicates (external/warframe-drop-data/raw/syndicates.json)
    const syndRoot = wfcdSyndicatesRaw?.syndicates;
    const ostronPreviews: IndependentOpportunityOccurrence[] = [];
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
                    const isKahlStock = syndName === "Kahl's Garrison";
                    costs.push({
                        kind: isKahlStock ? "item" : "standing",
                        currencyOrItemId: isKahlStock
                            ? "items:/Lotus/Types/Items/MiscItems/KahlCreds"
                            : `currency:standing/${slugToken(syndName)}`,
                        rawLabel: isKahlStock ? "Stock" : `${syndName} Standing`,
                        amount: standing,
                        consumed: true,
                    });
                }
                const isEventSyndicate = sourceId === "data:vendor/syndicate/operational-supply";
                const occurrence: IndependentOpportunityOccurrence = {
                    occurrenceId: `vendor-catalog:wfcd-synd:${slugToken(syndName)}:${rowIndex}`,
                    dataset: "syndicate_vendor_catalog",
                    section: "WfcdSyndicates",
                    rawSection: "external/warframe-drop-data/raw/syndicates.json",
                    rowIndex: rowIndex++,
                    sourceId,
                    sourceLabel: place ? `${syndName} (${place})` : syndName,
                    ...(parsed.vendorAnnotation ? { vendorSubId: slugToken(parsed.vendorAnnotation) } : {}),
                    ...(isEventSyndicate ? { isEvent: true } : {}),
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
                };
                out.push(occurrence);
                if (syndName === "Ostron" && row.cost === undefined) ostronPreviews.push(occurrence);
            }
        }
    }

    if (wikiVendorsData && ostronPreviews.length) markWfcdOstronStorefrontCopies(out, ostronPreviews, wikiVendorsData);
    assignExactSlotMultiplicity(out);
    return out;
}

type PinnedWikiObservation = (WikiPageObservation | WikiLuaModuleObservation) & {
    revid: number;
    permanentUrl: string;
    sha256: string;
};

function isPinnedWikiObservation<T extends WikiPageObservation | WikiLuaModuleObservation>(
    page: T | null | undefined, title: string,
): page is T & PinnedWikiObservation {
    return page?.resolvedTitle === title && !!page.revid && !!page.permanentUrl && !!page.sha256
        && (!("fullAcquisitionSections" in page) || (!page.missing && !page.isExternalOrInterwikiRedirect));
}

function wikiSource(page: PinnedWikiObservation, locator: string, excerpt?: string): PassBPrimarySourceRef {
    return { url: page.permanentUrl, revision: page.revid, sha256: page.sha256, retrievedAtUtc: page.retrievedAtUtc,
        locator, ...(excerpt !== undefined ? { excerpt } : {}) };
}

function wikiSection(corpus: OnlineAcquisitionCorpus | null, title: string, headingPath: string) {
    const page = corpus?.getPageObservation("warframe_wiki", title);
    if (!isPinnedWikiObservation(page, title)) return;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === headingPath);
    if (section) return { page, ...section, wikitext: section.wikitext.replace(/<!--[\s\S]*?-->/g, "") };
}

/** The identical raw Riven names also label internal Raw* templates. A named
 * storefront or published payout buys the Riven recorded by the Mods module. */
function resolvePinnedRivenPayouts(occurrences: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const title = "Module:Mods/data";
    const module = corpus?.getLuaModule("warframe_wiki", title);
    if (!isPinnedWikiObservation(module, title)) return;
    const mods = corpus?.getParsedLuaModule<{ Mods?: Record<string, { Name?: string; InternalName?: string }> }>("warframe_wiki", title)?.Mods;
    if (!mods) return;
    for (const occ of occurrences) {
        const vendor = occ.wikiVendorOffer?.vendorKey;
        const chamber = occ.dataset === "official_drop_tables" && occ.section === "Transient"
            && occ.sourceId === "data:transient/the-icebind-crested-frozen-chests";
        if (!/^(?:Melee|Pistol|Rifle|Kitgun|Zaw|Shotgun|Archgun) Riven Mod$/.test(occ.parsed.baseLabel)
            || (!chamber && vendor !== "Acrithis" && vendor !== "Arbitration Honors")) continue;
        const name = occ.parsed.baseLabel;
        const record = mods[name];
        const path = record?.InternalName;
        if (record?.Name !== name || !path?.startsWith("/Lotus/Upgrades/Mods/Randomized/") || !path.endsWith("RandomModRare")) continue;
        const exact = resolver.resolvePath(path);
        if (exact.resolutionStatus !== "resolved_exact" || !exact.canonicalId || !occ.candidateIds.includes(exact.canonicalId)) continue;
        Object.assign(occ, exact, { unwrappedPath: path,
            primarySources: [...(occ.primarySources ?? []), wikiSource(module, `${title}#Mods[${name}].InternalName`, JSON.stringify({ Name: name, InternalName: path }))],
        });
    }
}

function reconcilePinnedStorefronts(occurrences: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    vendorTables: Readonly<Record<string, WikiVendorLuaRecord>> | null): void {
    const ostron = wikiSection(corpus, "Ostron", "Offerings");
    const evergreen = wikiSection(corpus, "Varzia", "Offerings > Evergreen Cosmetics");
    const vestigial = wikiSection(corpus, "Vestigial Motes", "Usage");
    const loid = wikiSection(corpus, "Loid (Original)", "Offerings > Research Dante");
    const simaris = wikiSection(corpus, "Cephalon Simaris", "Offerings");
    const lavos = wikiSection(corpus, "Lavos/Main", "Acquisition");
    const cyte = wikiSection(corpus, "Cyte-09/Main", "Lead");
    const ward = wikiSection(corpus, "Arbitrations", "Lead");
    const cyteRule = cyte?.wikitext.split("\n").find(line => line.includes("Cyte-09's blueprints can be purchased from [[Amir]]")
        && line.includes("{{sc|20,000}}") && line.includes("{{sc|50,000}}"));
    const lavosRule = lavos?.wikitext.split("\n").find(line => line.startsWith("Lavos's main and component blueprints are available from [[Father]]")
        && line.includes("Rank 2 - Acquaintance") && line.includes("Rank 3 - Associate") && line.includes("{{sc|5,000}}"));
    const prices = (occ: IndependentOpportunityOccurrence) => occ.costs && JSON.stringify(occ.costs.map(cost => [cost.currencyOrItemId, cost.amount, cost.consumed]).sort());
    const exactOffer = (occ: IndependentOpportunityOccurrence) => JSON.stringify([occ.canonicalId, occ.sourceId, occ.stage ?? null, occ.isEvent ?? false,
        occ.parsed.quantity, occ.parsed.quantityMax ?? occ.parsed.quantity, prices(occ)]);
    const gallery = new Map<string, IndependentOpportunityOccurrence | null>();
    const lua = new Map<string, IndependentOpportunityOccurrence[]>();
    const namedOstron = new Map<string, IndependentOpportunityOccurrence[]>();
    const paracesis = new Map<string, IndependentOpportunityOccurrence>();
    for (const occ of occurrences) {
        if (occ.resolutionStatus !== "resolved_exact" || !occ.canonicalId || occ.duplicateOfOccurrenceId || occ.archiveOnly) continue;
        if (occ.section === "NightwaveCredOfferings" && occ.primarySources?.some(ref => ref.sha256 && ref.excerpt && ref.locator.startsWith("Nightwave/Offerings#"))) {
            const key = exactOffer(occ);
            gallery.set(key, gallery.has(key) ? null : occ);
        }
        if (occ.section === "SimarisDocumentedOffers" && occ.rawReward === "Paracesis Sheath" && occ.primarySources?.length) paracesis.set(occ.canonicalId, occ);
        if (occ.wikiVendorOffer) {
            const group = lua.get(occ.canonicalId);
            if (group) group.push(occ); else lua.set(occ.canonicalId, [occ]);
            const vendor = occ.wikiVendorOffer.vendorKey;
            if ((vendor === "Old Man Suumbaat" || vendor === "Master Teasonai") && occ.costs?.length === 1 && occ.parsed.quantity === 1
                && occ.costs[0]!.currencyOrItemId === "currency:standing/ostron") {
                const key = JSON.stringify([vendor, occ.rawReward, occ.rankRequired, occ.costs[0]!.amount]);
                const matches = namedOstron.get(key);
                if (matches) matches.push(occ); else namedOstron.set(key, [occ]);
            }
        }
    }
    const decorations = new Map<string, { offer: IndependentOpportunityOccurrence; ref: PassBPrimarySourceRef }>();
    if (ostron) {
        for (const [line, item, npc, price, rank] of ostron.wikitext.matchAll(/^\{\{SynOfferBox\|[^|]+\|(?:Orbiter#Decorations|Conservation#Equipment)\|([^|]+?)<br\s*\/>\((Old Man Suumbaat|Teasonai)\)\|([\d,]+)\|Rank (\d+): [^|}\n]+\}\}$/gm)) {
            const vendor = npc === "Teasonai" ? "Master Teasonai" : npc;
            const amount = Number(price!.replaceAll(",", ""));
            const candidates = namedOstron.get(JSON.stringify([vendor, item, Number(rank), amount]));
            if (candidates?.length === 1) decorations.set(candidates[0]!.canonicalId!, { offer: candidates[0]!, ref: wikiSource(ostron.page, ostron.locator, line) });
        }
    }
    const currentOrdis: IndependentOpportunityOccurrence[] = [];
    for (const occ of occurrences) {
        if (occ.resolutionStatus !== "resolved_exact" || !occ.canonicalId || occ.duplicateOfOccurrenceId || occ.archiveOnly) continue;
        const listing = occ.wikiVendorOffer;
        const vendor = listing?.vendorKey;
        const target = decorations.get(occ.canonicalId);
        if (target && occ.costs?.length === 1 && occ.costs[0]!.currencyOrItemId === "currency:standing/ostron" && occ.parsed.quantity === 1) {
            const rank = target.offer.rankRequired!;
            const seller = target.offer.wikiVendorOffer!.vendorKey;
            const rankTitle = vendorTables?.[seller]?.Ranks?.[rank];
            if (occ === target.offer) occ.primarySources = [...(occ.primarySources ?? []), target.ref];
            else if ((occ.section === "SyndicateFavours" && occ.sourceId === "CetusSyndicate" && occ.rankRequired === rank && occ.vendorSubId === target.offer.vendorSubId)
                || (occ.section === "WfcdSyndicates" && occ.sourceId === "data:vendor/syndicate/ostron" && occ.rawReward === target.offer.rawReward
                    && rankTitle && (occ.stage === `Ostron (${seller}), ${rankTitle}` || seller === "Old Man Suumbaat" && occ.stage === `Ostron (Hok), ${rankTitle}`))) {
                if (prices(occ) !== prices(target.offer)) {
                    occ.supersededByOccurrenceId = target.offer.occurrenceId;
                    occ.primarySources = [target.ref];
                    continue;
                }
            }
        }
        if (vendor === "Nightwave") {
            const current = gallery.get(exactOffer(occ));
            if (current) { occ.duplicateOfOccurrenceId = current.occurrenceId; continue; }
        }
        // Neutral is not a rank gate, and the item count belongs to the purchased bundle.
        if (occ.section === "SyndicateFavours" && occ.sourceId === "LibrarySyndicate" && occ.rankRequired === 0 && !occ.rankUpReward) {
            const sameOffer = lua.get(occ.canonicalId)?.filter(other => other.wikiVendorOffer?.vendorKey === "Cephalon Simaris"
                && other.wikiVendorOffer.gate === undefined && other.wikiVendorOffer.unresolvedPrerequisite === undefined
                && other.parsed.quantity === occ.parsed.quantity && other.parsed.quantityMax === occ.parsed.quantityMax
                && prices(other) === prices(occ));
            if (sameOffer?.length === 1 && /^(?:Synthesis Scanner|Kinetic Siphon Trap)s?$/.test(sameOffer[0]!.rawReward)) {
                occ.duplicateOfOccurrenceId = sameOffer[0]!.occurrenceId;
                continue;
            }
        }
        if (vendor === "Varzia" && evergreen && occ.costs?.length === 1 && occ.costs[0]!.currencyOrItemId === "currency:regal-aya"
            && occ.parsed.quantity === 1 && occ.rawReward.endsWith(" Prime Syandana")) {
            const row = evergreen.wikitext.split("\n").find(line => line.endsWith(`|${occ.rawReward}<br />${occ.costs![0]!.amount} {{Resource|Regal Aya}}`));
            const dedicated = wikiSection(corpus, occ.rawReward, "Acquisition");
            const now = dedicated?.wikitext.split("\n").find(line => /Now purchas(?:e)?able from \[\[Varzia\]\] for /.test(line)
                && line.endsWith(`${occ.costs![0]!.amount} {{Resource|Regal Aya}}.`));
            if (row && dedicated && now) Object.assign(occ, { availability: "current", sourceVariant: "Evergreen cosmetic", prerequisiteIds: [PR.HUB_RELAY],
                primarySources: [wikiSource(evergreen.page, evergreen.locator, row), wikiSource(dedicated.page, dedicated.locator, now)] });
        }
        if (vendor === "Research Dante" && loid && occ.costs?.length === 1) {
            const material = occ.costs[0]!;
            const row = loid.wikitext.split("\n").find(line => line.endsWith(`|${occ.rawReward}|Vessel Capillaries|${material.amount}}}`));
            if (row && material.currencyOrItemId === "items:/Lotus/Types/Gameplay/EntratiLab/Resources/VesselCapillaries")
                occ.primarySources = [wikiSource(loid.page, loid.locator, row)];
        }
        if (vendor === "Arbitration Honors" && ward && occ.costs?.length === 1 && occ.costs[0]!.currencyOrItemId === "items:/Lotus/Types/Items/MiscItems/Elitium") {
            const item = wikiSection(corpus, occ.rawReward, "Acquisition");
            const row = item?.wikitext.split("\n").find(line => line.includes(`for ${occ.costs![0]!.amount} {{Resource|Vitus Essence}}`)
                && line.includes("[[Arbitrations]]"));
            if (item && row) occ.primarySources = [wikiSource(item.page, item.locator, row)];
        }
        const grant = occ.rawReward === "Paracesis Sheath" && paracesis.get(occ.canonicalId);
        if (vendor === "Cephalon Simaris" && grant && simaris && prices(occ) !== prices(grant)) {
            const row = simaris.wikitext.split("\n").find(line => line.includes("|Paracesis Sheath|") && line.endsWith("|Complete Chimera Prologue}}"));
            if (row) {
                occ.supersededByOccurrenceId = grant.occurrenceId;
                occ.primarySources = [wikiSource(simaris.page, simaris.locator, row)];
            }
        }
        if (vendor === "Release Vestigial Motes" && vestigial && occ.costs?.length === 1
            && occ.costs[0]!.currencyOrItemId === "items:/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionResourceItem") {
            const current = [...vestigial.wikitext.matchAll(/^\{\{OfferingsBox\|[^|]+\|[^|]+\|([^|]+)\|Vestigial Motes\|(\d+)\|blueprint=t\}\}$/gm)]
                .filter(([, name]) => name === occ.rawReward);
            const row = current.length === 1 && current[0];
            if (row && Number(row[2]) !== occ.costs[0]!.amount) {
                const ref = wikiSource(vestigial.page, vestigial.locator, row[0]);
                appendWikiOccurrence(currentOrdis, { section: "OrdisVestigialMoteOffers", sourceId: occ.sourceId, sourceLabel: "Ordis",
                    sourceLocation: "Ordis (Drifter's Camp)", rawReward: occ.rawReward, chance: 1, chanceSemantics: "vendor_offer", availability: "current",
                    costs: [{ ...occ.costs[0]!, amount: Number(row[2]) }], prerequisiteIds: [PR.JADE_SHADOWS], primarySources: [ref],
                }, { canonicalId: occ.canonicalId, candidateIds: [occ.canonicalId], resolutionStatus: "resolved_exact", resolutionNote: occ.resolutionNote });
                occ.supersededByOccurrenceId = currentOrdis.at(-1)!.occurrenceId;
                occ.primarySources = [ref];
            }
        }
        if (!listing && (occ.section === "SyndicateFavours" && occ.sourceId === "HexSyndicate" && occ.vendorSubId === "amir" && cyte && cyteRule
            || occ.section === "WfcdSyndicates" && occ.stage?.startsWith("Entrati (Father), ") && lavos && lavosRule)) {
            const isCyte = occ.sourceId === "HexSyndicate";
            const candidates = lua.get(occ.canonicalId)?.filter(other => other.wikiVendorOffer?.vendorKey === (isCyte ? "Amir" : "Father")
                && (isCyte ? other.rawReward.startsWith("Cyte-09 ") : other.rawReward.startsWith("Lavos "))
                && other.parsed.quantity === occ.parsed.quantity && prices(other) === prices(occ) && (isCyte ? other.rankRequired === occ.rankRequired
                    : occ.stage === `Entrati (Father), ${other.rawReward === "Lavos Blueprint" ? "Acquaintance" : "Associate"}`));
            if (candidates?.length === 1) {
                const source = isCyte ? cyte! : lavos!;
                const primary = candidates[0]!;
                primary.primarySources = [wikiSource(source.page, source.locator, isCyte ? cyteRule! : lavosRule!)];
                occ.duplicateOfOccurrenceId = primary.occurrenceId;
            }
        }
    }
    for (const occ of currentOrdis) occurrences.push(occ);
}

function markEndedOperationListings(occurrences: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null): void {
    const ended = new Map<string, PassBPrimarySourceRef>();
    for (const [vendor, title] of Object.entries(HISTORICAL_WIKI_OPERATION_VENDORS)) {
        const lead = wikiSection(corpus, title, "Lead");
        const endedNotice = lead?.wikitext.split("\n").find(line => /^\{\{EventOver(?:\|[^{}]+)?\}\}$/.test(line));
        if (lead && endedNotice) ended.set(vendor, wikiSource(lead.page, lead.locator, endedNotice));
    }
    for (const occ of occurrences) {
        const vendor = occ.wikiVendorOffer?.vendorKey;
        const expiration = vendor && ended.get(vendor);
        if (!expiration) continue;
        occ.availability = "historical";
        occ.archiveOnly = "ended_operation";
        occ.primarySources = [expiration];
    }
}

type InferredOccurrenceFields = "occurrenceId" | "dataset" | "rawSection" | "rowIndex" | "parsed" | "poolKey" | "slotIndex" | "slotCount";
type MechanicFact = Omit<IndependentOpportunityOccurrence, keyof CatalogResolutionResult | InferredOccurrenceFields>
    & { quantity?: number; quantityMax?: number };
type WikiMechanicFact = MechanicFact & { primarySources: readonly [PassBPrimarySourceRef, ...PassBPrimarySourceRef[]] };
type PatchMechanicFact = MechanicFact & { patchSource: NonNullable<IndependentOpportunityOccurrence["patchSource"]> };

function appendWikiOccurrence(out: IndependentOpportunityOccurrence[], fact: WikiMechanicFact | PatchMechanicFact, resolution: CatalogResolutionResult,
    occurrenceId?: string): void {
    if (resolution.resolutionStatus !== "resolved_exact" || !resolution.canonicalId) return;
    const { quantity = 1, quantityMax, ...source } = fact;
    const rawSection = source.primarySources?.[0]?.locator ?? source.patchSource!.locator;
    const payout: unknown[] = [source.section, source.sourceId, rawSection, source.stage, source.rotation,
        source.marketBundleTitle, source.prerequisiteIds, source.costs?.map(c => [c.currencyOrItemId, c.amount])];
    if (source.sourceLocation || source.sourceNodeId || source.sourceVariant || source.availabilityWindow || source.acquisitionParentId) {
        payout.push([source.sourceLocation, source.sourceNodeId, source.sourceVariant, source.availabilityWindow, source.acquisitionParentId]);
    }
    const poolKey = JSON.stringify(payout);
    occurrenceId ??= `wiki:${source.section}:${createHash("sha256").update(JSON.stringify([poolKey, resolution.canonicalId])).digest("hex").slice(0, 24)}`;
    out.push({ ...resolution, ...source, occurrenceId, dataset: "wiki_primary_mechanics",
        rawSection, rowIndex: out.length, parsed: { baseLabel: fact.rawReward, quantity, ...(quantityMax === undefined ? {} : { quantityMax }) },
        poolKey, slotIndex: 0, slotCount: 1 });
}

const REGION_ACCESS: Readonly<Record<string, readonly [wording: string, gate?: string]>> = {
    Earth: ["the first planet players can access"],
    Venus: ["Venus Junction]] on [[Earth]]", PR.JUNCTION_VENUS_EARTH],
    Mercury: ["Mercury Junction]] on [[Venus]]", PR.JUNCTION_MERCURY_VENUS],
    Mars: ["Mars Junction]] on [[Earth]]", PR.JUNCTION_EARTH_MARS],
    Phobos: ["Phobos Junction]] on [[Mars]]", PR.JUNCTION_MARS_PHOBOS],
    Deimos: ["Deimos becomes accessible after clearing War, [[Mars]]", PR.JUNCTION_EARTH_MARS],
    Ceres: ["Ceres Junction]] on [[Mars]]", PR.JUNCTION_MARS_CERES],
    Jupiter: ["Jupiter Junction]] on [[Deimos]]", PR.JUNCTION_CERES_JUPITER],
    Europa: ["Europa Junction]] on [[Jupiter]]", PR.JUNCTION_JUPITER_EUROPA],
    Saturn: ["Saturn Junction]] on [[Jupiter]]", PR.JUNCTION_EUROPA_SATURN],
    Uranus: ["Uranus Junction]] on [[Saturn]]", PR.JUNCTION_SATURN_URANUS],
    Neptune: ["Neptune Junction]] on [[Uranus]]", PR.JUNCTION_URANUS_NEPTUNE],
    Pluto: ["Pluto Junction]] on [[Neptune]]", PR.JUNCTION_NEPTUNE_PLUTO],
    Eris: ["Eris Junction]] on [[Pluto]]", PR.JUNCTION_PLUTO_SEDNA],
    Sedna: ["Sedna Junction]] on [[Eris]]", PR.JUNCTION_SEDNA_ERIS],
    Lua: ["Lua can only be unlocked after a player completes [[The Second Dream]]", PR.SECOND_DREAM],
    "Kuva Fortress": ["Permanent access to Kuva Fortress is gained after completion of [[The War Within]]", PR.WAR_WITHIN],
    Void: ["accessed via connections from [[Europa]], [[Neptune]], [[Phobos]], and [[Sedna]]", PR.JUNCTION_EARTH_MARS],
    "Zariman Ten Zero": ["Permanent access to the Zariman Ten Zero is gained after completion of the [[Angels of the Zariman]]", PR.ANGELS_ZARIMAN],
};

function readRegionAccess(corpus: OnlineAcquisitionCorpus | null, region: string) {
    const rule = REGION_ACCESS[region];
    if (!rule) return;
    const wiki = wikiSection(corpus, region, "Lead");
    const quote = wiki?.wikitext.split("\n").find(line => line.includes(rule[0]));
    if (wiki && quote) return { ref: regionalWikiRef(wiki.page, wiki.locator, quote), gate: rule[1] };
}

function readWikiRegionRows(corpus: OnlineAcquisitionCorpus | null) {
    const page = wikiSection(corpus, "Region Resource", "List > Calculated Drop Chances");
    const byRegion = new Map<string, Array<RegionResourceSlot & { excerpt: string }>>();
    for (const line of page?.wikitext.split("\n") ?? []) {
        const slot = readRegionResourceSlot(line);
        if (!slot || slot.chance <= 0 || slot.chance > 1) continue;
        const region = slot.region === "Zariman" ? "Zariman Ten Zero" : slot.region;
        const row = { ...slot, excerpt: line.trim() };
        const group = byRegion.get(region);
        if (group) group.push(row);
        else byRegion.set(region, [row]);
    }
    return { page, byRegion };
}

type WikiMissionIdentity = { InternalName: string; Name: string; Planet: string; Type: string; Boss?: string; Link?: string;
    IsTracked?: boolean; IsArchwing?: boolean; IsRailjack?: boolean; Tileset?: string; Requirements?: string; PreviousNodes?: string[];
    ExtraDropTableAlias?: string };
type WikiMissionData = {
    RegionResources?: Record<string, string[]>;
    MissionDetails?: WikiMissionIdentity[];
};
type WikiEnemyProfile = { Name?: string; Link?: string; Type?: string; InternalName?: string; Planets?: string[];
    TileSets?: string[]; Missions?: string[] };
const MISSIONS_DATA_PAGE = "Module:Missions/data";
const RESOURCES_DATA_PAGE = "Module:Resources/data";

type WikiResourceData = { Resources?: Record<string, { Name?: string; Type?: string; InternalName?: string }> };

const EXTRA_GROUND_MODES: Readonly<Record<string, true>> = {
    Capture: true, Exterminate: true, Survival: true, Defense: true, "Mobile Defense": true, Spy: true, Sabotage: true, Rescue: true,
    Hijack: true, Interception: true, Excavation: true, Disruption: true, Assassination: true, Defection: true, Hive: true,
    Alchemy: true, Assault: true, "Mirror Defense": true, "Void Cascade": true, "Void Flood": true, "Void Armageddon": true,
};
const GROUND_QUEST_GATES: Readonly<Record<string, string>> = {
    "Saya's Vigil": PR.SAYA_VIGIL, "Heart of Deimos": PR.HEART_OF_DEIMOS, Natah: PR.NATAH,
    "Chimera Prologue": PR.CHIMERA_PROLOGUE, "The War Within": PR.WAR_WITHIN,
    "The Second Dream": PR.SECOND_DREAM, "Angels of the Zariman": PR.ANGELS_ZARIMAN,
};
const GROUND_MASTERY_GATES: Readonly<Record<number, string>> = { 3: PR.MR_3, 4: PR.MR_4, 5: PR.MR_5, 7: PR.MR_7, 8: PR.MR_8 };

interface RegionalScope {
    access: RegionalWikiRef;
    gate?: string;
    pool: string[];
    slots: Array<{ slot: RegionResourceSlot & { excerpt: string }; resolution: CatalogResolutionResult }>;
    completeOdds: boolean;
}

/** Establish the complete regional receiving pool once, independently of any encounter. */
function readRegionalScopes(corpus: OnlineAcquisitionCorpus, resolver: Pick<CatalogResolverContext, "resolvePath">) {
    const { page, byRegion } = readWikiRegionRows(corpus);
    const missionModule = corpus.getLuaModule("warframe_wiki", MISSIONS_DATA_PAGE);
    const payloadModule = corpus.getLuaModule("warframe_wiki", RESOURCES_DATA_PAGE);
    if (!page || !isPinnedWikiObservation(missionModule, MISSIONS_DATA_PAGE) || !isPinnedWikiObservation(payloadModule, RESOURCES_DATA_PAGE)) return;
    const data = corpus.getParsedLuaModule<WikiMissionData>("warframe_wiki", MISSIONS_DATA_PAGE);
    const resources = corpus.getParsedLuaModule<WikiResourceData>("warframe_wiki", RESOURCES_DATA_PAGE)?.Resources;
    if (!data?.MissionDetails || !data.RegionResources || !resources) return;
    const scopes = new Map<string, RegionalScope>();
    for (const [region, rows] of byRegion) {
        const access = readRegionAccess(corpus, region);
        const pool = data.RegionResources[region];
        if (!access || !pool || pool.length !== rows.length || new Set(rows.map(slot => slot.reward)).size !== rows.length
            || !rows.every(row => pool.includes(row.reward))) continue;
        // Pool membership and each verbatim conditional slot can be attested
        // independently of whether the publisher's displayed odds sum to one.
        // Preserve the exact printed rate; never normalize away the discrepancy.
        const completeOdds = Math.abs(rows.reduce((sum, slot) => sum + slot.chance, 0) - 1) <= rows.length * .00005 + Number.EPSILON;
        const slots = rows.flatMap(slot => {
            const reward = resources[slot.reward];
            if (reward?.Name !== slot.reward || !reward.InternalName || (reward.Type !== "Resource" && reward.Type !== "Research")) return [];
            const resolution = resolver.resolvePath(reward.InternalName);
            return resolution.resolutionStatus === "resolved_exact" && resolution.canonicalId ? [{ slot, resolution }] : [];
        });
        if (slots.length === rows.length) scopes.set(region, { access: access.ref, gate: access.gate, pool, slots, completeOdds });
    }
    return { page, missionModule, missions: data.MissionDetails, scopes };
}

function voidBranchPath(mission: WikiMissionIdentity, byName: ReadonlyMap<string, WikiMissionIdentity | null>): WikiMissionIdentity[] | undefined {
    const chain: WikiMissionIdentity[] = [];
    const visited = new Set<string>();
    let cursor: WikiMissionIdentity | null | undefined = mission;
    while (cursor && !visited.has(cursor.InternalName)) {
        chain.push(cursor);
        if (cursor.Planet !== "Void") return chain;
        visited.add(cursor.InternalName);
        if (cursor.PreviousNodes?.length !== 1) break;
        cursor = byName.get(cursor.PreviousNodes[0]!);
    }
    return undefined;
}

function appendAdditionalRegionalMissionPickups(out: IndependentOpportunityOccurrence[], params: {
    corpus: OnlineAcquisitionCorpus | null; resolver: CatalogResolverContext; existing: readonly IndependentOpportunityOccurrence[];
    exportRegions: Readonly<Record<string, ExportRegionEntry>>; exportKeys: Readonly<Record<string, { name?: string }>>; dict: Readonly<Record<string, string>>;
}): void {
    const { corpus, resolver, existing, exportRegions, exportKeys, dict } = params;
    if (!corpus) return;
    const regional = readRegionalScopes(corpus, resolver);
    if (!regional) return;
    const { missionModule, missions, page, scopes } = regional;
    const uranus = wikiSection(corpus, "Uranus", "Lead");
    const sealab = uranus?.wikitext.split("\n").find(line => line.includes("Submersible [[Archwing]] mode")
        && line.includes("change between ground combat and Archwing gameplay in a mission"));
    const flight = wikiSection(corpus, "Region Resource", "List");
    const replacement = flight?.wikitext.split("\n").find(line => line.startsWith("All enemies in [[Archwing]] (and Submersible) missions on any planet may drop 1x {{Resource|Tellurium}} (Rare) in place of their \"Rare\" region resource."));
    const flightProof = flight && replacement ? wikiSource(flight.page, flight.locator, replacement) : undefined;
    const sabotage = wikiSection(corpus, "Sabotage", "Variants > Hive Sabotage");
    const hive = sabotage?.wikitext.split("\n").find(line => line.startsWith("Missions taking place onboard [[Infested Ship]]s require players to destroy three [[Infested Hive]]s"));
    const included = new Set(existing.flatMap(occ => occ.regionalMissionEvidence ? [occ.regionalMissionEvidence.nodeTag] : []));
    const nodesByName = new Map<string, WikiMissionIdentity | null>();
    for (const mission of missions) nodesByName.set(mission.Name, nodesByName.has(mission.Name) ? null : mission);
    for (const mission of missions) {
        const { InternalName, Name, Planet, Type, Requirements } = mission;
        const region = Planet === "Zariman" ? "Zariman Ten Zero" : Planet;
        const scope = scopes.get(region);
        const node = exportRegions[InternalName];
        const exportMode = resolveDictString(node?.missionName, dict);
        const hybridSealab = !!sealab && Planet === "Uranus" && mission.Tileset === "Grineer Sealab"
            && /^GrineerOceanTileset(?:Anywhere)?$/.test(node?.tileset ?? "");
        const hiveMode = !!hive && Planet === "Eris" && Type === "Sabotage" && exportMode === "HIVE"
            && mission.Tileset === "Infested Ship" && node?.tileset === "InfestedCorpusShipTileset";
        const archwing = !!flightProof && mission.IsArchwing === true && node?.tileset?.startsWith("Archwing")
            && (mission.Tileset === "Free Space" || mission.Tileset?.endsWith(" (Archwing)"));
        // The Ropalolyst arena is not a regional ground pickup source.
        if (!scope || InternalName === "SolNode740" || included.has(InternalName) || !node || node.hidden || !mission.IsTracked || mission.IsRailjack
            || !/^(?:SolNode|SettlementNode|ClanNode)\d+$/.test(InternalName) || (node.nodeType !== 0 && node.nodeType !== 4)
            || (!archwing && (mission.IsArchwing || node.tileset?.startsWith("Archwing") || mission.Tileset === "Free Space"
                || mission.Tileset?.endsWith(" (Archwing)") || (!hybridSealab && /Space|Archwing|Sharkwing/i.test(node.levelOverride ?? ""))))
            || (!hybridSealab && /GrineerOceanTileset/.test(node.tileset ?? ""))
            || (!Object.hasOwn(EXTRA_GROUND_MODES, Type) && !(archwing && Type === "Interception")) || resolveDictString(node.name, dict) !== Name
            || ![Planet, region].includes(resolveDictString(node.systemName, dict) ?? "")
            || (!hiveMode && exportMode?.toLowerCase() !== Type.toLowerCase()
                && !(Planet === "Lua" && Type === "Survival" && exportMode === "CONJUNCTION SURVIVAL"))) continue;
        const nodeGate = /^Must (?:have |complete )?\[\[([^\]|]+)(?:\|[^\]]+)?\]\](?: completed)? to access$/.exec(Requirements ?? "")?.[1]
            ?.replace(/ \(Quest\)$/, "");
        const wikiQuestGate = nodeGate && GROUND_QUEST_GATES[nodeGate];
        const tags = [...(node.questReqs ?? []), ...(node.questReq ? [node.questReq] : [])];
        const exportQuestGates = tags.map(tag => {
            const title = resolveDictString(exportKeys[tag]?.name, dict);
            return title && GROUND_QUEST_GATES[title];
        });
        if (exportQuestGates.some(gate => !gate || (gate !== wikiQuestGate && gate !== scope.gate))) continue;
        const mr = /^Must be \[\[Mastery Rank\]\] ([1-9]\d*) or higher to access$/.exec(Requirements ?? "")?.[1];
        const requiredMr = node.masteryReq || (mr ? Number(mr) : 0);
        const mrGate = requiredMr ? GROUND_MASTERY_GATES[requiredMr] : undefined;
        if ((mr && Number(mr) !== requiredMr) || (requiredMr > 0 && !mrGate) || node.miscItemFee
            || (Requirements && !wikiQuestGate && !mrGate)) continue;
        const branch = Planet === "Void" ? voidBranchPath(mission, nodesByName) : undefined;
        const entrance = branch?.at(-1)?.Planet;
        const branchFlight = entrance && ["Phobos", "Europa", "Neptune", "Sedna"].includes(entrance) ? readRegionAccess(corpus, entrance) : undefined;
        if (Planet === "Void" && !branchFlight?.gate) continue;
        const prerequisiteIds = [...new Set([branchFlight?.gate ?? scope.gate, wikiQuestGate || undefined, mrGate,
            archwing ? PR.ARCHWING : undefined].filter((id): id is string => !!id))];
        const gameMode = hiveMode ? "Hive" : exportMode === "CONJUNCTION SURVIVAL" ? "Conjunction Survival" : Type;
        const modeProof = archwing ? flightProof : hiveMode && sabotage && hive ? wikiSource(sabotage.page, sabotage.locator, hive)
            : hybridSealab && uranus && sealab ? wikiSource(uranus.page, uranus.locator, sealab) : undefined;
        const sourceId = dataSourceId(["node", Planet === "Eris" ? "Eris Mortem" : Planet, Name]);
        const membership = regionalWikiRef(missionModule, `${MISSIONS_DATA_PAGE} :: MissionDetails (${InternalName}) / RegionResources.${region}`,
            JSON.stringify({ Name, Planet, Type, InternalName, Requirements, RegionResources: { [region]: scope.pool },
                ...(archwing ? { IsArchwing: mission.IsArchwing, Tileset: mission.Tileset } : {}),
                ...(branch ? { branch: branch.map(n => [n.InternalName, n.Name, n.Planet, n.PreviousNodes]) } : {}) }));
        for (const { slot, resolution } of scope.slots) {
            if (archwing && slot.excerpt.split("||")[3]?.trim() === "Rare") continue;
            const selection = regionalWikiRef(page.page, page.locator, slot.excerpt);
            out.push({ ...resolution, occurrenceId: `regional-mission-pickup:${InternalName}:${resolution.canonicalId}`, dataset: "wiki_primary_mechanics",
                section: "RegionalMissionPickups", rawSection: `${membership.locator} + ${selection.locator}`, rowIndex: out.length,
                sourceId, sourceLabel: Planet, stage: REGIONAL_MISSION_PICKUP_STAGE, gameMode, rawReward: slot.reward,
                parsed: { quantity: slot.quantityMin, quantityMax: slot.quantityMax, baseLabel: slot.reward }, chance: slot.chance, triggerChance: null,
                effectiveChance: null, chanceSemantics: "table_slot", availability: "unknown", exportLocator: `ExportRegions.json#${InternalName}`,
                poolKey: JSON.stringify(["RegionalMissionPickups", InternalName, resolution.canonicalId]), slotIndex: 0, slotCount: 1,
                ...(modeProof ? { primarySources: [modeProof] } : {}),
                regionalMissionEvidence: { nodeTag: InternalName, locationLabel: Planet, prerequisiteIds, access: branchFlight?.ref ?? scope.access, membership, selection },
                ...(!scope.completeOdds ? { resolutionNote: "Exact printed receiving cell and geographic membership; the displayed distribution does not sum to 100% and is not normalized." } : {}),
            });
        }
    }
}

export function appendAdditionalRegionalEnemyResources(out: IndependentOpportunityOccurrence[], params: Omit<RegionalInventoryInputs, "resolver"> & {
    resolver: Pick<CatalogResolverContext, "resolvePath">; existing: readonly IndependentOpportunityOccurrence[];
}): void {
    const { corpus, resolver, officialRows, officialSha256, existing } = params;
    if (!corpus) return;
    const regional = readRegionalScopes(corpus, resolver);
    const tables = readPublishedRegionalResourceTables(corpus, officialRows, officialSha256);
    if (!regional || !tables) return;
    const readTables = tables;
    const { scopes, page, missionModule, missions } = regional;
    const ambulas = wikiSection(corpus, "Ambulas", "Lead");
    const ambulasNotes = wikiSection(corpus, "Ambulas", "Notes");
    const deployed = ambulas?.wikitext.split("\n").find(line => line.startsWith("Ambulas units are dispatched by [[Condor Dropship]]s on any [[Corpus Outpost]] mission on Pluto;"));
    const neverHades = ambulasNotes?.wikitext.split("\n").find(line => line.includes("Ambulas proxies encountered during the assassination mission on Hades Pluto do not drop items."));
    const pluto = scopes.get("Pluto");
    const ambulasSource = "data:resourcebyavatar/ambulas";
    const ambulasTables = readTables(ambulasSource, "Ambulas");
    const ambulasTable = ambulasTables?.length === 1 && ambulasTables[0];
    const relative = ambulasTable && ambulasTable.rows.length === 2 && ambulasTable.rows.find(row => row.rawItemCell === "Region Resource");
    if (pluto && ambulas && ambulasNotes && deployed && neverHades && ambulasTable && relative && relative.chanceFraction !== null) {
        const outerRoll = { ...quoteRegionalResourceRow(relative, officialSha256), printedCopies: ambulasTable.printedCopies };
        const membership = regionalWikiRef(ambulas.page, ambulas.locator, deployed);
        const encounter = regionalWikiRef(ambulasNotes.page, ambulasNotes.locator, neverHades);
        const prerequisiteIds = pluto.gate ? [pluto.gate] : [];
        for (const { slot, resolution } of pluto.slots) {
            const chance = relative.chanceFraction * slot.chance;
            appendWikiOccurrence(out, { section: "RegionalEnemyResources", sourceId: ambulasSource, sourceLabel: "Condor-deployed Ambulas",
                sourceLocation: "Pluto", stage: "Defeat a Condor Dropship deployment in a Corpus Outpost mission. Hades does not drop these resources.",
                rawReward: slot.reward, quantity: slot.quantityMin, quantityMax: slot.quantityMax, chance, triggerChance: ambulasTable.triggerChance,
                effectiveChance: ambulasTable.triggerChance * chance, chanceSemantics: "enemy_trigger_x_conditional_slot", availability: "current",
                regionalResourceEvidence: { regionId: "planet:pluto", locationLabel: "Pluto", prerequisiteIds, membership, encounter,
                    access: pluto.access, outerRoll, selection: regionalWikiRef(page.page, page.locator, slot.excerpt) },
                primarySources: [wikiSource(page.page, page.locator, slot.excerpt), wikiSource(ambulasNotes.page, ambulasNotes.locator, neverHades)],
            }, resolution);
        }
    }
    const seen = new Set(existing.filter(occ => occ.section === "RegionalEnemyResources" && occ.regionalResourceEvidence)
        .map(occ => `${occ.sourceId}|${occ.regionalResourceEvidence!.locationLabel}|${occ.canonicalId}`));
    function addEnemy(key: string, planet: string, scope: RegionalScope, membership: RegionalWikiRef, extraGate?: string,
        mission?: RegionalWikiRef, minimumMissionLevel?: number, excludedGameMode?: "Survival"): void {
        const sourceId = dataSourceId(["resource-by-avatar", key]);
        const windows = readTables(sourceId, key);
        if (windows?.length !== 1) return;
        const { rows, printedCopies, triggerChance } = windows[0]!;
        if (rows.length !== 1 || rows[0]!.rawItemCell !== "Region Resource" || rows[0]!.chanceFraction !== 1
            || (triggerChance !== .07 && triggerChance !== .1 && triggerChance !== .15) || (printedCopies !== 1 && !mission)) return;
        const prerequisites = [scope.gate, extraGate].filter((id): id is string => !!id);
        const outerRoll = { ...quoteRegionalResourceRow(rows[0]!, officialSha256), printedCopies };
        const locationLabel = planet === "Zariman Ten Zero" ? "Zariman" : planet;
        const stage = minimumMissionLevel ? `Defeat the enemy in a level ${minimumMissionLevel}+ Void mission`
            : excludedGameMode ? "Defeat the enemy in an applicable non-Survival mission" : "Defeat the enemy where it spawns";
        const regionId = planet === "Void" ? "region:void" : planet === "Kuva Fortress" ? "region:kuva_fortress" : `planet:${slugToken(locationLabel)}`;
        for (const { slot, resolution } of scope.slots) {
            const unique = `${sourceId}|${locationLabel}|${resolution.canonicalId}`;
            if (seen.has(unique)) continue;
            seen.add(unique);
            const proof = regionalWikiRef(page.page, page.locator, slot.excerpt);
            appendWikiOccurrence(out, { section: "RegionalEnemyResources", sourceId, sourceLabel: `${key} (${locationLabel})`, sourceLocation: locationLabel,
                stage, rawReward: slot.reward, quantity: slot.quantityMin, quantityMax: slot.quantityMax, chance: slot.chance, triggerChance,
                effectiveChance: triggerChance * slot.chance, chanceSemantics: "enemy_trigger_x_conditional_slot", availability: "current",
                regionalResourceEvidence: { regionId, locationLabel, prerequisiteIds: prerequisites,
                    access: scope.access, membership, ...(mission ? { mission } : {}), ...(minimumMissionLevel ? { minimumMissionLevel } : {}),
                    ...(excludedGameMode ? { excludedGameMode } : {}), outerRoll, selection: proof }, primarySources: [wikiSource(page.page, page.locator, slot.excerpt)],
            }, scope.completeOdds ? resolution : { ...resolution, resolutionNote: "Published regional slot and exact DE trigger; displayed regional probabilities are not normalized." },
            `regional-enemy-resource:${regionId}:${sourceId.slice("data:resourcebyavatar/".length)}:${slugToken(slot.reward)}`);
        }
    }
    const coreRegions: Readonly<Record<string, readonly string[]>> = {
        Mercury: ["Grineer"], Venus: ["Corpus"], Mars: ["Grineer"], Phobos: ["Corpus"], Deimos: ["Infested"],
        Ceres: ["Grineer"], Jupiter: ["Corpus"], Europa: ["Corpus"], Saturn: ["Grineer"], Uranus: ["Grineer"], Neptune: ["Corpus"],
        Pluto: ["Corpus"], Sedna: ["Grineer"], Eris: ["Infested"], "Kuva Fortress": ["Grineer"], Lua: ["Corpus", "Grineer"],
        "Zariman Ten Zero": ["Grineer", "Corpus"], Void: ["All nodes", "Level 30+ Only", "Level 40+ Only"],
    };
    for (const [region, allowed] of Object.entries(coreRegions)) {
        const scope = scopes.get(region);
        const section = wikiSection(corpus, region, "Enemies");
        const table = section?.wikitext.match(/^\{\|[^\n]*\bbigmodtable\b[^\n]*\n([\s\S]+?)^\|\}/m)?.[1];
        if (!scope || !section || !table) continue;
        const cut = table.lastIndexOf("\n|-\n");
        if (cut < 0) continue;
        const header = table.slice(0, cut);
        const columns = table.slice(cut).split(/^\| style=[^\n]*?\|/m).slice(1);
        const survivalNote = section.wikitext.split("\n").find(line => /(?:do not apply to \[\[Survival\]\] missions|\[\[Survival\]\] Missions:.*do not apply to Survival missions)/.test(line));
        const titles = region === "Void" ? [...header.matchAll(/^![^\n]*\| '''([^'\n]+)'''\s*$/gm)]
            : [...header.matchAll(/^!.*?\{\{Faction\|([^|}]+)\}\}[^\n]*$/gm)];
        if (columns.length !== titles.length) continue;
        // The region names an exact enemy for this faction. Invasion-only factions
        // are deliberately not in the supported regional column set.
        for (const [i, heading] of titles.entries()) {
            if (!allowed.includes(heading[1]!)) continue;
            const level = region === "Void" ? /^Level (\d+)\+ Only$/.exec(heading[1]!)?.[1] : undefined;
            for (const line of columns[i]!.split("\n")) {
                if (!line.startsWith("*{{E|")) continue;
                const member = regionalWikiRef(section.page, section.locator, [survivalNote, heading[0], line].filter(Boolean).join("\n"));
                for (const [, name] of line.matchAll(/\{\{E\|([^|}]+)(?:\|[^}]+)?\}\}/g)) {
                    addEnemy(name!, region, scope, member, undefined, undefined, level ? Number(level) : undefined, survivalNote ? "Survival" : undefined);
                }
            }
        }
    }
    const fieldContexts = [
        { faction: "corpus", planet: "Venus", tileset: "Orb Vallis", gate: PR.VOX_SOLARIS, prefix: "Terra " },
        { faction: "corpus", planet: "Jupiter", tileset: "Corpus Gas City", gate: undefined, prefix: "Vapos " },
        { faction: "infestation", planet: "Deimos", tileset: "Cambion Drift", gate: PR.HEART_OF_DEIMOS, prefix: "Deimos " },
    ] as const;
    for (const { faction, planet, tileset, gate, prefix } of fieldContexts) {
        const title = `Module:Enemies/data/${faction}`;
        const enemies = corpus.getLuaModule("warframe_wiki", title);
        const scope = scopes.get(planet);
        if (!scope || !isPinnedWikiObservation(enemies, title)) continue;
        const terrain = missions.find(m => m.Planet === planet && m.Tileset === tileset && (gate ? m.Type === "Free Roam" : m.IsTracked && !m.IsArchwing && !m.IsRailjack));
        if (!terrain) continue;
        const definitions = corpus.getParsedLuaModule<Record<string, { General?: WikiEnemyProfile }>>("warframe_wiki", title);
        for (const [key, { General: member }] of Object.entries(definitions ?? {})) {
            if (member?.Name !== key || !key.startsWith(prefix) || !member.InternalName || member.Type === "Boss"
                || member.Planets?.length !== 1 || member.Planets[0] !== planet || member.TileSets?.length !== 1 || member.TileSets[0] !== tileset
                || member.Missions?.length) continue;
            const memberProof = regionalWikiRef(enemies, `${title} :: ${key} :: General`, JSON.stringify(member));
            const missionProof = regionalWikiRef(missionModule, `${MISSIONS_DATA_PAGE} :: MissionDetails (${terrain.InternalName}) / RegionResources.${planet}`,
                JSON.stringify({ Name: terrain.Name, Planet: terrain.Planet, Tileset: terrain.Tileset, RegionResources: { [planet]: scope.pool } }));
            addEnemy(key, planet, scope, memberProof, gate, missionProof);
        }
    }
}

export function appendExtractorRegionPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportDrones: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const extractor = wikiSection(corpus, "Extractor", "Resources Rarity Rates");
    const estimates = wikiSection(corpus, "Extractor", "Resource Drop Rate and Quantity Table");
    const modules = corpus?.getLuaModule("warframe_wiki", MISSIONS_DATA_PAGE);
    const resourceModule = corpus?.getLuaModule("warframe_wiki", RESOURCES_DATA_PAGE);
    const { page, byRegion } = readWikiRegionRows(corpus);
    if (!extractor || !estimates || !page || !isPinnedWikiObservation(modules, MISSIONS_DATA_PAGE)
        || !isPinnedWikiObservation(resourceModule, RESOURCES_DATA_PAGE)) return;
    const poolReference = extractor.wikitext.split("\n").find(line => line === "See [[Region Resource]] for a list of resources by rarity.");
    const table = parseWikitextTables(estimates.wikitext, estimates.locator).find(({ headers }) => headers[0] === "Resource" && headers[1] === "Resource type");
    if (!poolReference || !table) return;
    const extractorRef = wikiSource(extractor.page, extractor.locator, poolReference);
    const wikiPools = corpus?.getParsedLuaModule<WikiMissionData>("warframe_wiki", MISSIONS_DATA_PAGE)?.RegionResources;
    const resources = corpus?.getParsedLuaModule<WikiResourceData>("warframe_wiki", RESOURCES_DATA_PAGE)?.Resources;
    if (!wikiPools || !resources) return;
    const types = ["/Lotus/Types/Ship/BasicResourceDrone", "/Lotus/Types/Ship/BasicUcResourceDrone"].flatMap(path => {
        const drone = exportDrones[path];
        const label = resolveDictString(drone?.name, dict);
        const id = resolver.resolvePath(path).canonicalId;
        return label && id && drone?.fillRate && Number.isSafeInteger(drone.fillRate)
            && extractor.wikitext.split("\n").some(line => line === `!${label}` || line === `!${label}s`)
            ? [{ label, id, path, hours: drone.fillRate }] : [];
    });
    if (!types.length) return;
    for (const header of table.headers.slice(2)) {
        // These are explicitly spelled differently in the retained extractor table.
        const region = header === "Europe" ? "Europa" : header === "Fortress Kuva" ? "Kuva Fortress"
            : header === "Zariman" ? "Zariman Ten Zero" : header;
        const access = readRegionAccess(corpus, region);
        const slots = byRegion.get(region);
        const pool = wikiPools[region];
        if (!access || !slots || !pool || slots.length !== new Set(pool).size
            || new Set(slots.map(slot => slot.reward)).size !== slots.length || !slots.every(slot => pool.includes(slot.reward))) continue;
        const poolRef = wikiSource(modules, `${MISSIONS_DATA_PAGE}#RegionResources[${region}]`, JSON.stringify(pool));
        const accessRef = { ...access.ref, url: access.ref.permanentUrl };
        const headerRef = wikiSource(estimates.page, estimates.locator, `!${header}`);
        const sourceId = dataSourceId(["extractor", header === "Zariman" ? "Zariman" : region]);
        for (const slot of slots) {
            const item = resources[slot.reward];
            if (item?.Name !== slot.reward || !item.InternalName || (item.Type !== "Resource" && item.Type !== "Research")) continue;
            const resource = resolver.resolvePath(item.InternalName);
            const slotRef = wikiSource(page.page, page.locator, slot.excerpt);
            const regionGate = region === "Deimos" ? PR.DEIMOS_ACCESS : access.gate;
            for (const drone of types) {
                appendWikiOccurrence(out, { section: "ExtractorRegionPayouts", sourceId, sourceLabel: `${drone.label} (${region})`,
                    sourceLocation: region, sourceVariant: drone.label, availabilityWindow: `${drone.hours}-hour deployment`,
                    rawReward: slot.reward, chance: null, effectiveChance: null, unknownQuantity: true, chanceSemantics: "table_slot",
                    availability: "current", prerequisiteIds: regionGate ? [drone.id, regionGate] : [drone.id],
                    exportLocator: `ExportDrones.json#${drone.path}.fillRate`,
                    primarySources: [slotRef, extractorRef, headerRef, poolRef, accessRef],
                }, resource);
            }
        }
    }
}

/** Reconcile the exact boss variant, its exported encounter, the full DE roll and its regional receiving slot. */
export function appendBossRegionalPayouts(out: IndependentOpportunityOccurrence[], params: Omit<RegionalInventoryInputs, "resolver"> & {
    resolver: Pick<CatalogResolverContext, "resolvePath">;
    exportRegions: Readonly<Record<string, ExportRegionEntry>>;
    dict: Readonly<Record<string, string>>;
    specialized: readonly IndependentOpportunityOccurrence[];
}): void {
    const { corpus, officialRows, officialSha256, resolver, exportRegions, dict, specialized } = params;
    if (!corpus) return;
    const { page, byRegion } = readWikiRegionRows(corpus);
    const missionModule = corpus.getLuaModule("warframe_wiki", MISSIONS_DATA_PAGE);
    const resourcesModule = corpus.getLuaModule("warframe_wiki", RESOURCES_DATA_PAGE);
    if (!page || !isPinnedWikiObservation(missionModule, MISSIONS_DATA_PAGE) || !isPinnedWikiObservation(resourcesModule, RESOURCES_DATA_PAGE)) return;
    const missions = corpus.getParsedLuaModule<WikiMissionData>("warframe_wiki", MISSIONS_DATA_PAGE);
    const resources = corpus.getParsedLuaModule<WikiResourceData>("warframe_wiki", RESOURCES_DATA_PAGE)?.Resources;
    const tables = readPublishedRegionalResourceTables(corpus, officialRows, officialSha256);
    if (!missions?.MissionDetails || !missions.RegionResources || !resources || !tables) return;
    const profiles = new Map<string, Array<{ member: WikiEnemyProfile; ref: RegionalWikiRef }>>();
    for (const faction of ["grineer", "corpus", "infestation", "sentient"]) {
        const title = `Module:Enemies/data/${faction}`;
        const module = corpus.getLuaModule("warframe_wiki", title);
        if (!isPinnedWikiObservation(module, title)) continue;
        const enemies = corpus.getParsedLuaModule<Record<string, { General?: WikiEnemyProfile }>>("warframe_wiki", title);
        for (const [label, { General: member }] of Object.entries(enemies ?? {})) {
            if (!member?.Link || !member.Name || !member.Missions?.length || !member.Planets?.length) continue;
            // A multipart boss heading does not identify the avatar paying the roll.
            // Naamah's three explicitly identified Raptors are its own encounter family.
            const raptor = /^Raptors#(?:MT|NS|RV)$/.test(member.Link) && !!member.InternalName
                && member.Missions.includes("Naamah") && member.Planets.includes("Europa");
            const boss = raptor ? "Raptors" : member.Link;
            if (!raptor && (boss.includes("#") || (!member.Missions.includes("Assassination") && member.Type !== "Boss"))) continue;
            const ref = regionalWikiRef(module, `${title}#${label}.General`, JSON.stringify(member));
            const candidates = profiles.get(boss);
            if (candidates) candidates.push({ member, ref });
            else profiles.set(boss, [{ member, ref }]);
        }
    }
    const prior = new Set(specialized.filter(occ => occ.regionalBossCellEvidence?.selection).map(occ =>
        `${occ.sourceId}|${occ.regionalBossCellEvidence!.nodeId}|${occ.canonicalId}`));
    const janus = wikiSection(corpus, "Janus Captain Vor", "Lead");
    const janusEncounter = janus?.wikitext.split("\n").find(line => line.startsWith("'''Janus Captain Vor''' is a")
        && line.includes("[[The Steel Path]] version of [[Tolstoj]], [[Mercury]]") && line.includes("secret version of [[Captain Vor]]"));
    const rathuum = wikiSection(corpus, "Rathuum", "Locations");
    const feeRule = rathuum?.wikitext.split("\n").find(line => line.includes(`Entering [[Merrow]], Sedna to fight Kela requires ${MERROW_ENTRY_BALANCE} points owned`)
        && line.includes(`successfully completing the mission will cost each player ${MERROW_NET_CONSUMED_POINTS} points.`));
    const jordas = wikiSection(corpus, "Jordas Golem", "Lead");
    const jordasGate = jordas?.wikitext.split("\n").find(line => line.startsWith("It is found in its own [[Assassination]] node on Eris after a player has completed [[the Jordas Precept]] [[Quest]]."));
    const mutalist = wikiSection(corpus, "Mutalist Alad V Assassinate", "Notes");
    const mutalistGate = mutalist?.wikitext.split("\n").find(line => line === "*Host must have [[Mutalist Alad V Assassinate Key]] in inventory to access mission. Only host's key will be consumed.");
    const keyPath = "/Lotus/Types/Keys/InfestedAladVQuest/AssassinateInfestedAladVKey";
    const keyId = mutalistGate ? resolver.resolvePath(keyPath).canonicalId : null;
    for (const mission of missions.MissionDetails) {
        const { InternalName, Name, Planet, Type, Boss, Link, Requirements } = mission;
        const exported = exportRegions[InternalName];
        const jordasEncounter = Planet === "Eris" && InternalName === "SolNode701" && Boss === "Jordas Golem"
            && Link === "Jordas Golem Assassinate" && Requirements === "Must complete [[The Jordas Precept]] to access" && jordas && jordasGate;
        const mutalistEncounter = Planet === "Eris" && InternalName === "SolNode705" && Boss === "Mutalist Alad V"
            && Link === "Mutalist Alad V Assassinate" && Requirements === "Must have [[Mutalist Alad V Assassinate Key]] to access"
            && mutalist && mutalistGate && keyId;
        if ((!mission.IsTracked && !jordasEncounter && !mutalistEncounter) || mission.IsArchwing || mission.IsRailjack || Type !== "Assassination" || !Boss || !Link || !exported
            || exported.hidden || exported.missionType !== "MT_ASSASSINATION" || resolveDictString(exported.name, dict) !== Name
            || resolveDictString(exported.systemName, dict) !== Planet || exported.questReq || exported.questReqs?.length) continue;
        const access = readRegionAccess(corpus, Planet);
        const slots = byRegion.get(Planet);
        const pool = missions.RegionResources[Planet];
        if (!access || !slots || !pool || slots.length !== new Set(pool).size || !slots.every(slot => pool.includes(slot.reward))
            || new Set(slots.map(slot => slot.reward)).size !== slots.length) continue;
        const gate = Requirements === "Must be [[Mastery Rank]] 5 or higher to access" ? PR.MR_5
            : Requirements === "Must complete [[Chimera Prologue]] to access" ? PR.CHIMERA_PROLOGUE
            : jordasEncounter ? PR.JORDAS_PRECEPT : undefined;
        const merrow = InternalName === "SolNode193" && Name === "Merrow" && Planet === "Sedna" && Boss === "Kela De Thaym"
            && exported.vipAgent === "/Lotus/Types/Enemies/Grineer/Vip/KelaDeThaym/KelaDeThaymAgent"
            && exported.miscItemFee?.ItemType === JUDGEMENT_POINTS_LOTUS_PATH && exported.miscItemFee.ItemCount === MERROW_ENTRY_BALANCE
            && !!feeRule && !!rathuum;
        if ((Requirements && !gate && !merrow && !mutalistEncounter) || (exported.miscItemFee && !merrow) || (exported.masteryReq && gate !== PR.MR_5)) continue;
        const nodeId = dataSourceId(["node", Planet, Name]);
        const missionRef = regionalWikiRef(missionModule, `${MISSIONS_DATA_PAGE}#MissionDetails[${InternalName}]`,
            JSON.stringify({ InternalName, Name, Planet, Type, Boss, Requirements }));
        const bossNames = Boss.split(" & ");
        if (InternalName === "SolNode108" && Boss === "Captain Vor" && Planet === "Mercury" && janusEncounter) bossNames.push("Janus Captain Vor");
        for (const boss of bossNames) {
            for (const { member, ref } of profiles.get(boss) ?? []) {
                const mutalistAlias = mutalistEncounter && member.Name === Boss && member.Missions!.includes("Mutalist Alad V Assassination");
                if ((!member.Missions!.includes(Link) && !member.Missions!.includes(Name) && !mutalistAlias) || !member.Planets!.includes(Planet)) continue;
                const raptor = boss === "Raptors";
                const steelPath = boss === "Janus Captain Vor";
                // Profiles that omit the generic mission kind require the exported VIP path. A
                // selected Raptor or secret Steel Path boss uses its own pinned variant proof.
                const nativeVip = !!member.InternalName && member.InternalName === exported.vipAgent;
                if (!nativeVip && !raptor && !steelPath && !merrow && !jordasEncounter && !mutalistAlias
                    && !(member.InternalName && member.Missions!.includes("Assassination"))) continue;
                const prerequisites = [access.gate, gate, steelPath ? PR.ACTIVITY_STEEL_PATH : undefined]
                    .filter((id): id is string => id !== undefined);
                const sourceId = dataSourceId(["resource-by-avatar", member.Name!]);
                const windows = tables(sourceId, member.Name!);
                if (windows?.length !== 1) continue;
                const table = windows[0]!;
                const regionalRows = table.rows.filter(row => row.rawItemCell === "Region Resource");
                const regional = regionalRows[0];
                if (regionalRows.length !== 1 || !regional?.chanceFraction || (!raptor && table.triggerChance !== 1)) continue;
                const outerRoll = { ...quoteRegionalResourceRow(regional, officialSha256), printedCopies: table.printedCopies };
                const encounter = steelPath && janus && janusEncounter ? regionalWikiRef(janus.page, janus.locator, janusEncounter)
                    : merrow && rathuum && feeRule ? regionalWikiRef(rathuum.page, rathuum.locator, feeRule)
                    : jordasEncounter ? regionalWikiRef(jordas!.page, jordas!.locator, jordasEncounter)
                    : mutalistEncounter ? regionalWikiRef(mutalist!.page, mutalist!.locator, mutalistGate!) : undefined;
                for (const slot of slots) {
                    const item = resources[slot.reward];
                    if (item?.Name !== slot.reward || !item.InternalName || (item.Type !== "Resource" && item.Type !== "Research")) continue;
                    const resolution = resolver.resolvePath(item.InternalName);
                    if (!resolution.canonicalId || prior.has(`${sourceId}|${nodeId}|${resolution.canonicalId}`)) continue;
                    const selection = regionalWikiRef(page.page, page.locator, slot.excerpt);
                    const chance = regional.chanceFraction * slot.chance;
                    appendWikiOccurrence(out, { section: raptor ? "RegionalRaptorResourceSlots" : mutalistEncounter || (gate && !steelPath)
                        ? "RegionalQuestBossResourceSlots" : "RegionalBossResourceSlots", sourceId, sourceLabel: member.Name,
                        sourceNodeId: nodeId, sourceLocation: Planet, stage: merrow ? MERROW_STAGE_LABEL : "Regional resource drop", rawReward: slot.reward,
                        ...(mutalistEncounter ? { entryFee: { itemPath: keyPath, canonicalItemId: keyId, count: 1, consumed: true },
                            availabilityWindow: "Host supplies and consumes one Mutalist Alad V Assassinate Key" } : {}),
                        ...(merrow ? { entryFee: { itemPath: JUDGEMENT_POINTS_LOTUS_PATH, canonicalItemId: JUDGEMENT_POINTS_ITEM_ID,
                            count: MERROW_ENTRY_BALANCE, consumed: false }, costs: [{ kind: "item" as const, currencyOrItemId: JUDGEMENT_POINTS_ITEM_ID,
                            rawLabel: "Judgement Points", amount: MERROW_NET_CONSUMED_POINTS, consumed: true }],
                            exportLocator: `ExportRegions.json#${InternalName}.miscItemFee` } : {}),
                        quantity: slot.quantityMin, quantityMax: slot.quantityMax, chance, triggerChance: table.triggerChance,
                        effectiveChance: table.triggerChance * chance, chanceSemantics: "enemy_trigger_x_conditional_slot", availability: "current",
                        regionalResourceEvidence: { regionId: `planet:${slugToken(Planet)}`, locationLabel: Planet,
                            prerequisiteIds: prerequisites, outerRoll, selection, membership: ref, mission: missionRef,
                            ...(encounter ? { encounter } : {}), access: access.ref },
                        primarySources: [wikiSource(page.page, page.locator, slot.excerpt)],
                    }, resolution);
                }
            }
        }
    }
}

type RegionalWikiRef = RegionalEnemyResourceEvidence["membership"];

function regionalWikiRef(page: PinnedWikiObservation, locator: string, excerpt: string): RegionalWikiRef {
    return { permanentUrl: page.permanentUrl, revision: page.revid, sha256: page.sha256,
        retrievedAtUtc: page.retrievedAtUtc, locator, excerpt };
}

function appendJunctionTaskRewards(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportRegions: Readonly<Record<string, ExportRegionEntry>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const mechanics = wikiSection(corpus, "Junction", "Mechanics");
    const oneTime = mechanics?.wikitext.split("\n").find(line => line.includes("Each task provides an award") && line.includes("can only be obtained once"));
    if (!mechanics || !oneTime) return;
    const proof = wikiSource(mechanics.page, mechanics.locator, oneTime);
    const resourceModule = corpus?.getLuaModule("warframe_wiki", RESOURCES_DATA_PAGE);
    const resourceData = isPinnedWikiObservation(resourceModule, RESOURCES_DATA_PAGE)
        ? corpus?.getParsedLuaModule<WikiResourceData>("warframe_wiki", RESOURCES_DATA_PAGE)?.Resources : undefined;
    const taskKeys: Readonly<Record<string, string>> = {
        ESKillBossAmbulas: "ambulas", JSCodexScan: "scan-enemies", JSDissolveFiveMods: "dissolve-mods",
        MCVoidProjectionUpgrade: "refine-relic", NPCompleteFactionInvasionMission: "invasion",
        PETheWarWithin: "war-within", SUTitanSurvival: "survival-titan", UNCompleteCaliban: "rescue-caliban",
    };
    for (const [tag, node] of Object.entries(exportRegions)) {
        const destination = /^[A-Z][a-z]+To([A-Z][a-z]+)Junction$/.exec(tag)?.[1];
        if (!destination || node.missionType !== "MT_JUNCTION" || !node.challenges?.length) continue;
        const title = `${destination} Junction`;
        if (normKey(resolveDictString(node.name, dict) ?? "") !== normKey(title)) continue;
        const tasks = wikiSection(corpus, title, "Junction Tasks");
        const planet = resolveDictString(node.systemName, dict);
        if (!tasks || !planet || !tasks.wikitext.includes(`| [[${planet}]]`)) continue;
        const rows = tasks.wikitext.split(/^\|-[ \t]*$/m);
        // The Rewards column after the separate Task and Hint columns is the
        // payout, never the item required by the task or the final guardian award.
        const body = rows.slice(2).flatMap(row => {
            const match = /^\s*\|([^\n]+)\n\|[^\n]*(?:\n[^|\n][^\n]*)*?\n\|[ \t]*\n([\s\S]+?)\s*$/.exec(row);
            return match ? [{ row: match[0].trim(), task: match[1]!.trim(), rewards: match[2]! }] : [];
        });
        if (body.at(-1)?.task !== "Complete the Junction") continue;
        const challenges = node.challenges.flatMap((path, index) => {
            const key = path.split("/").at(-1)!;
            // One common invasion objective and three faction-specific aliases.
            return /^NPCompleteFactionInvasionMission(?:Corpus|Grineer|Infested)$/.test(key) ? [] : [{ key, index }];
        });
        if (body.length !== challenges.length + 1) continue;
        for (const [i, { key, index }] of challenges.entries()) {
            const { row, task, rewards } = body[i]!;
            const defaultKey = key.slice(2).replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
            const sourceId = `${dataSourceId(["junction", "task", destination])}/${taskKeys[key] ?? defaultKey}`;
            for (const line of rewards.split("\n")) {
                const match = /^\*\s*(?:([\d,]+)\s+)?\{\{(M|Resource|WF|Gear|Weapon|Companion)\|([^|}]+)(?:\|([^|}]+))?\}\}(?:\s+((?:\w+\s+)*Blueprint)|\s*\(unranked\))?\s*$/i.exec(line);
                const segment = line === "*[[Void Relic Segment]]";
                if (!match && !segment) continue;
                const [, count, type, label, alias, blueprint] = match ?? [undefined, undefined, undefined, "Void Relic Segment"];
                // A named alternate (e.g. Zetki Apoc MK I) is the actual item;
                // a resource's plural caption is not a different resource.
                const base = type?.toLowerCase() === "resource" ? label! : alias ?? label!;
                const rawReward = blueprint ? `${base} ${blueprint.replace(/blueprint$/i, "Blueprint")}` : base;
                const quantity = count ? Number(count.replaceAll(",", "")) : 1;
                if (!Number.isSafeInteger(quantity) || quantity <= 0) continue;
                let resolution = segment ? resolver.resolvePath("/Lotus/Types/Items/ShipFeatureItems/VoidProjectionFeatureItem")
                    : resolver.resolveLabel(rawReward, { preferredNamespace: type?.toLowerCase() === "m" ? "mods" : "items" }).resolution;
                const primarySources: [PassBPrimarySourceRef, ...PassBPrimarySourceRef[]] = [wikiSource(tasks.page, tasks.locator, row), proof];
                if (resolution.resolutionStatus === "ambiguous_candidates" && type?.toLowerCase() === "resource") {
                    const item = resourceData?.[rawReward];
                    if (item?.Type === "Resource" && item.Name === rawReward && item.InternalName && isPinnedWikiObservation(resourceModule, RESOURCES_DATA_PAGE)) {
                        const candidate = resolver.resolvePath(item.InternalName);
                        if (candidate.canonicalId && resolution.candidateIds.includes(candidate.canonicalId)) {
                            resolution = candidate;
                            primarySources.push(wikiSource(resourceModule, `${RESOURCES_DATA_PAGE}#Resources[${rawReward}].InternalName`,
                                `InternalName = ${JSON.stringify(item.InternalName)}`));
                        }
                    }
                }
                appendWikiOccurrence(out, { section: "JunctionTaskRewards", sourceId, sourceLabel: title, sourceLocation: planet,
                    stage: stripWikitextMarkup(task), availabilityWindow: "Once per task", rawReward, quantity,
                    chance: 1, chanceSemantics: "deterministic", availability: "current",
                    exportLocator: `ExportRegions.json#${tag}.challenges[${index}]`, primarySources,
                }, resolution);
            }
        }
    }
}

function appendFactionInitiationRewards(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    syndicates: Readonly<Record<string, ExportSyndicateEntry>>, customs: Readonly<Record<string, PublicExportMarketRecord>>,
    resources: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    for (const [tag, syndicate] of Object.entries(syndicates)) {
        const faction = FACTION_INITIATIONS.find(entry => entry.syndicateId === SYNDICATE_TAG_TO_ID[tag]);
        const sacrifice = syndicate.initiationSacrifice;
        if (!faction || !sacrifice?.credits || sacrifice.items?.length !== 1) continue;
        const name = resolveDictString(syndicate.name, dict);
        if (!name) continue;
        const ranks = wikiSection(corpus, name, "Ranks");
        const row = ranks?.wikitext.match(/^\|\[\[File:([^|]+)Sigil\(SxWhite\)\.png\|[^\n]+0 - '''Initiation'''\n\|([\d,]+) \{\{Resource\|([^}|]+)\}\}\n\|\{\{cc\|([\d,]+)\}\}\n\|Access to ([^\n]+) \[\[Sigil\]\]$/mi);
        if (!ranks || !row || row[5] !== name) continue;
        const item = sacrifice.items[0]!;
        const amount = Number(row[2]!.replaceAll(",", ""));
        const credits = Number(row[4]!.replaceAll(",", ""));
        if (!item.ItemType || item.ItemCount !== amount || sacrifice.credits !== credits) continue;
        const costId = resolver.resolvePath(item.ItemType).canonicalId;
        if (!costId || resolveDictString(resources[item.ItemType]?.name, dict) !== row[3]) continue;
        const rawReward = `${name.replace(/^The /, "")} Sigil`;
        // Favours link the named sigil to its Lotus identity. Do not use their
        // standing price: the page and initiationSacrifice price this grant.
        const sigils = new Set(syndicate.favours?.flatMap(({ storeItem }) => {
            if (!storeItem) return [];
            const path = unwrapStoreItemPaths(storeItem).primaryUnwrapped;
            return path.startsWith("/Lotus/Upgrades/Skins/Sigils/")
                && normKey(resolveDictString(customs[path]?.name, dict) ?? "") === normKey(rawReward) ? [path] : [];
        }));
        if (sigils.size !== 1) continue;
        const path = sigils.values().next().value!;
        const resolution = resolver.resolvePath(path);
        appendWikiOccurrence(out, { section: "FactionInitiationRewards", sourceId: `data:syndicate/first-initiation/${slugToken(name)}`,
            sourceLabel: `${name} Initiation`, sourceLocation: "Relay", rawReward, unwrappedPath: path, chance: 1, chanceSemantics: "deterministic",
            availability: "current", availabilityWindow: "First initiation", prerequisiteIds: [faction.firstInitiationId],
            costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: credits, consumed: true },
                { kind: "item", currencyOrItemId: costId, rawLabel: row[3]!, amount, consumed: true }],
            exportLocator: `ExportSyndicates.json#${tag}.initiationSacrifice`, primarySources: [wikiSource(ranks.page, ranks.locator, row[0])],
        }, resolution);
    }
}

function appendSyndicateMedallionSpawns(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    syndicates: Readonly<Record<string, ExportSyndicateEntry>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const types = wikiSection(corpus, "Syndicate Medallions", "Types > Faction Medallions");
    const daily = types?.wikitext.split("\n").find(line => line.includes("can be found on the daily") && line.includes("up to 8 to collect per mission"));
    const distribution = types?.wikitext.match(/^\*1 medallion will be guaranteed rare, rewarding \{\{sc\|5,000\}\}\.\n\*2 medallions will be guaranteed uncommon, rewarding \{\{sc\|1,000\}\} each\.\n\*The remaining 5 medallions will have a 75% chance to be common \(rewarding \{\{sc\|500\}\} each\) and a 25% chance to be uncommon\./m);
    if (!types || !daily || !distribution) return;
    for (const [tag, syndicate] of Object.entries(syndicates)) {
        const id = SYNDICATE_TAG_TO_ID[tag];
        if (!id || !FACTION_SYNDICATE_KEYS[id] || !syndicate.medallions) continue;
        const name = resolveDictString(syndicate.name, dict);
        if (!name) continue;
        const rows = types.wikitext.split(/^\|-[ \t]*$/m).filter(row => row.trimStart().startsWith(`|{{Faction|${name}}}\n`));
        if (rows.length !== 1) continue;
        const row = rows[0]!.trim();
        const labels = [...row.matchAll(/^\|\[\[File:[^\n]+?\]\]<br\s*\/?>\s*([^\n]+)$/gm)].map(([, label]) => label!.trim());
        if (labels.length !== 3) continue;
        const sourceId = dataSourceId(["syndicate", `${name} medallions`]);
        const primary = wikiSource(types.page, types.locator, `${daily}\n${distribution[0]}\n${row}`);
        for (const [i, standing] of [500, 1000, 5000].entries()) {
            const rawReward = labels[i]!;
            const byLabel = resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution;
            const known = syndicate.medallions.flatMap(({ itemType, standing: value }, index) => {
                if (value !== standing || !itemType.startsWith("/Lotus/Types/Items/SyndicateDogTags/")
                    || !byLabel.canonicalId || resolver.resolvePath(itemType).canonicalId !== byLabel.canonicalId) return [];
                return [{ itemType, index }];
            });
            if (known.length !== 1) continue; // Do not substitute the Universal or event medallion at the same value.
            const { itemType, index } = known[0]!;
            const payouts = i === 2 ? [{ stage: "Guaranteed rare medallion", chance: 1, quantity: 1 }]
                : [ ...(i === 1 ? [{ stage: "Two guaranteed uncommon medallions", chance: 1, quantity: 2 }] : []),
                    ...Array.from({ length: 5 }, (_, n) => ({ stage: `Additional medallion ${n + 1} of 5`, chance: i === 1 ? .25 : .75, quantity: 1 }))];
            for (const { stage, chance, quantity } of payouts) {
                appendWikiOccurrence(out, { section: "FactionMedallionSpawns", sourceId, sourceLabel: `${name} Syndicate Alert`,
                    stage, availabilityWindow: "In an alert with eight medallion spawns", rawReward, unwrappedPath: itemType, quantity,
                    chance, effectiveChance: chance, chanceSemantics: chance === 1 ? "deterministic" : "table_slot", availability: "current",
                    exportLocator: `ExportSyndicates.json#${tag}.medallions[${index}]`, primarySources: [primary],
                }, byLabel);
            }
        }
    }
}

/** Distinguish the first and repeat tables introduced under the same printed Phase 3 header. */
function annotateProfitTakerPhaseThree(occurrences: IndependentOpportunityOccurrence[], rows: readonly DeOfficialDropRowObservation[],
    corpus: OnlineAcquisitionCorpus | null): void {
    const scope = wikiSection(corpus, "Heist", "Lead");
    const gate = scope?.wikitext.split("\n").find(line => line.includes("To perform heists, the player must have first reached the rank of '''Rank 5 (Old Mate)''' with [[Solaris United]]"));
    if (!scope || !gate) return;
    const header = "Level 40 - 60 PROFIT-TAKER - PHASE 3";
    const section = "Orb Vallis Bounty Rewards";
    const print = rows.filter(row => row.section === section && row.sourceHeader === header && row.rotationOrStage === "Final Stage");
    const first = occurrences.filter(occ => occ.section === "SolarisBounties" && occ.sourceId === "data:bounty/solaris/first-completion");
    const repeat = occurrences.filter(occ => occ.section === "SolarisBounties" && occ.sourceId === "data:bounty/solaris/subsequent-completions");
    if (first.length !== 1 || first[0]!.rawReward !== "Gravimag" || first[0]!.chance !== 1
        || repeat.length === 0 || print.length !== repeat.length + 1
        || [first[0]!, ...repeat].some((occ, i) => occ.stage !== "Final Stage" || occ.rawReward !== print[i]!.rawItemCell || occ.chance !== print[i]!.chanceFraction)) return;
    const ref = wikiSource(scope.page, scope.locator, gate);
    const sourceId = dataSourceId(["bounty", "solaris", header]);
    for (const [i, occ] of [first[0]!, ...repeat].entries()) {
        const { locator, rawItemCell, rarityAndChanceCell } = print[i]!;
        const window = i === 0 ? "First Completion" : "Subsequent Completions";
        occ.sourceLabel = header;
        occ.prerequisiteIds = [PR.SYNDICATE_SOLARIS_RANK5];
        occ.publishedRows = [{ locator, excerpt: `${header} | ${window} | Final Stage | ${rawItemCell} — ${rarityAndChanceCell}` }];
        occ.primarySources = [ref];
        if (i !== 0) {
            occ.sourceId = sourceId;
            occ.availabilityWindow = window;
            occ.availability = "current";
        }
    }
}

function appendPlutoAndVallisEncounterDrops(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext): void {
    const ambulas = wikiSection(corpus, "Ambulas", "Lead");
    const hack = ambulas?.wikitext.split("\n").find(line => line.startsWith("Ambulas units are dispatched by [[Condor Dropship]]s on any [[Corpus Outpost]] mission on Pluto;")
        && line.includes("disabling and hacking into these units award {{Resource|Animo Nav Beacon|Animo Nav Beacons}}"));
    if (ambulas && hack) {
        appendWikiOccurrence(out, { section: "EnemyEncounterRewards", sourceId: "data:enemy/ambulas-units", sourceLabel: "Ambulas units",
            sourceLocation: "Corpus Outpost, Pluto", stage: "Disable and hack an Ambulas unit", rawReward: "Animo Nav Beacon",
            unknownQuantity: true, chance: null, effectiveChance: null, chanceSemantics: "independent_roll", availability: "current",
            prerequisiteIds: [PR.JUNCTION_NEPTUNE_PLUTO], primarySources: [wikiSource(ambulas.page, ambulas.locator, hack)],
        }, resolver.resolvePath("/Lotus/Types/Items/Events/AmbulasDataFragment"));
    }
    const exploiter = wikiSection(corpus, "Exploiter Orb", "Lead");
    const scene = exploiter?.wikitext.split("\n").find(line => line.startsWith("[[Captura|Deck 12 Captura Scene]] ?%"));
    const thermia = wikiSection(corpus, "Diluted Thermia", "Usage");
    const fee = thermia?.wikitext.match(/^It is used to trigger the \[\[Exploiter Orb\]\] boss fight in \[\[Deck 12\]\].+consume 1 Diluted Thermia.+\n\nDiluted Thermia is only used from the player who triggers the fight\./m);
    const heist = wikiSection(corpus, "Heist", "Lead");
    const oldMate = heist?.wikitext.split("\n").find(line => line.includes("To perform heists, the player must have first reached the rank of '''Rank 5 (Old Mate)''' with [[Solaris United]]"));
    const module = corpus?.getLuaModule("warframe_wiki", RESOURCES_DATA_PAGE);
    const resources = isPinnedWikiObservation(module, RESOURCES_DATA_PAGE)
        ? corpus?.getParsedLuaModule<{ Resources?: Record<string, { Name?: string; InternalName?: string; Amount?: number[] }> }>(
            "warframe_wiki", RESOURCES_DATA_PAGE)?.Resources : undefined;
    const thermiaItem = resources?.["Diluted Thermia"];
    const itemPath = thermiaItem?.Name === "Diluted Thermia" ? thermiaItem.InternalName : undefined;
    const feeId = fee && itemPath ? resolver.resolvePath(itemPath).canonicalId : null;
    const dropTitle = "Module:DropTables/data";
    const dropModule = corpus?.getLuaModule("warframe_wiki", dropTitle);
    const loot = isPinnedWikiObservation(dropModule, dropTitle)
        ? corpus?.getParsedLuaModule<{ Enemies?: Record<string, { Name?: string; ResourceChance?: number; Resources?: readonly unknown[][] }> }>(
            "warframe_wiki", dropTitle)?.Enemies : undefined;
    for (const [rawReward, orb, sourceId] of [["Crisma Toroid", "Profit-Taker Orb", "data:heist/profit-taker"],
        ["Lazulite Toroid", "Exploiter Orb", "data:orb-vallis/exploiter-deck-12"]] as const) {
        const isExploiter = orb === "Exploiter Orb";
        const row = resources?.[rawReward];
        const page = wikiSection(corpus, rawReward, "Lead");
        const drop = page?.wikitext.split("\n").find(line => line.startsWith(`Earn ${rawReward}s by defeating the ${orb}.`));
        if (!module || !isPinnedWikiObservation(module, RESOURCES_DATA_PAGE) || !page || !drop || !row || row.Name !== rawReward
            || !row.InternalName || row.Amount?.length !== 2 || row.Amount.some(qty => qty !== 1)) continue;
        const scope = isExploiter && thermia && fee && feeId ? wikiSource(thermia.page, thermia.locator, fee[0])
            : !isExploiter && heist && oldMate ? wikiSource(heist.page, heist.locator, oldMate) : undefined;
        if (!scope) continue;
        const sourceLocation = isExploiter ? "Deck 12, Orb Vallis" : "Orb Vallis";
        const stage = `Defeat the ${orb}`;
        const entryFee = isExploiter && itemPath && feeId ? { itemPath, canonicalItemId: feeId, count: 1, consumed: true } : undefined;
        const common = { sourceId, sourceLabel: orb, sourceLocation, stage, entryFee, availability: "current" as const,
            prerequisiteIds: isExploiter ? [PR.HUB_FORTUNA] : [PR.HUB_FORTUNA, PR.SYNDICATE_SOLARIS_RANK5],
            ...(entryFee ? { availabilityWindow: "Only the player triggering the fight consumes one Diluted Thermia" } : {}),
        };
        const pool = loot?.[orb];
        const slot = pool?.Resources?.length === 1 ? pool.Resources[0] : undefined;
        if (pool?.Name === orb && pool.ResourceChance === 100 && slot?.[0] === rawReward && slot[1] === "Resource" && slot[2] === 100
            && isPinnedWikiObservation(dropModule, dropTitle)) {
            appendWikiOccurrence(out, { ...common, section: "EnemyEncounterRewards", rawReward, unwrappedPath: row.InternalName,
                chance: 1, effectiveChance: 1, chanceSemantics: "deterministic",
                primarySources: [wikiSource(page.page, page.locator, drop), wikiSource(module, `${RESOURCES_DATA_PAGE}#Resources[${rawReward}]`, JSON.stringify(row)),
                    wikiSource(dropModule, `${dropTitle}#Enemies[${orb}].Resources`, JSON.stringify({ ResourceChance: pool.ResourceChance, Resources: pool.Resources })), scope],
            }, resolver.resolvePath(row.InternalName));
        }
        if (isExploiter && exploiter && scene) {
            const rawReward = "Deck 12 Scene";
            appendWikiOccurrence(out, { ...common, section: "EnemyEncounterRewards", rawReward, chance: null,
                effectiveChance: null, chanceSemantics: "independent_roll", primarySources: [wikiSource(exploiter.page, exploiter.locator, scene), scope],
            }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
        }
    }
}

function appendHeistInboxReward(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext): void {
    const source = wikiSection(corpus, "Archgun Deployer", "Acquisition");
    const inbox = source?.wikitext.split("\n").find(line => line === "The Archgun Deployer is obtained from a player's '''Inbox''' after completing the third phase of the [[Profit-Taker Orb]] [[Heist]].");
    const heist = wikiSection(corpus, "Heist", "Lead");
    const gate = heist?.wikitext.split("\n").find(line => line.includes("To perform heists, the player must have first reached the rank of '''Rank 5 (Old Mate)''' with [[Solaris United]]"));
    if (!source || !inbox || !heist || !gate) return;
    const rawReward = "Archgun Deployer";
    appendWikiOccurrence(out, { section: "ProfitTakerInboxRewards", sourceId: "data:bounty/solaris/level-40-60-profittaker-phase-3",
        sourceLabel: "Profit-Taker Orb Heist", sourceLocation: "Orb Vallis", stage: "First completion inbox", rawReward,
        chance: 1, chanceSemantics: "deterministic", availability: "current", availabilityWindow: "First completion of Phase 3",
        prerequisiteIds: [PR.SYNDICATE_SOLARIS_RANK5], primarySources: [wikiSource(source.page, source.locator, inbox), wikiSource(heist.page, heist.locator, gate)],
    }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
}

function appendLocalEnemyPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext): void {
    const fragment = wikiSection(corpus, "Antiserum Injector Fragment", "Lead");
    const location = wikiSection(corpus, "Antiserum Injector Fragment", "Farming Locations");
    const drop = fragment?.wikitext.match(/It is dropped by enemies during Infested Salvage mission\. Found in quantities of (\d+)\./);
    const access = readRegionAccess(corpus, "Eris");
    if (!fragment || !location || !drop || !access?.gate || !location.wikitext.includes("{{MissionTable|Oestrus}}")) return;
    const path = "/Lotus/Types/Items/MiscItems/SyringeComponent";
    appendWikiOccurrence(out, { section: "EnemyEncounterRewards", sourceId: "data:node/eris-mortem/oestrus", sourceLabel: "Oestrus (Eris)",
        sourceNodeId: "data:node/eris-mortem/oestrus", sourceLocation: "Eris", gameMode: "Infested Salvage",
        stage: "Defeat an enemy", rawReward: "Antiserum Injector Fragment", unwrappedPath: path, quantity: Number(drop[1]),
        chance: null, chanceSemantics: "independent_roll", availability: "current", prerequisiteIds: [access.gate],
        primarySources: [wikiSource(fragment.page, fragment.locator, drop[0]), wikiSource(location.page, location.locator, location.wikitext),
            { ...access.ref, url: access.ref.permanentUrl }],
    }, resolver.resolvePath(path));
}

function appendSentinelDefaultWeapons(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportSentinels: Readonly<Record<string, PublicExportMarketRecord>>, exportWeapons: Readonly<Record<string, PublicExportMarketRecord>>,
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const weapons = wikiSection(corpus, "Sentinel", "Robotic Weapons");
    const rule = weapons?.wikitext.split("\n").find(line => line.includes("the only way to get another sentinel's weapon is to craft that particular sentinel to retrieve their specific weapon"));
    if (!weapons || !rule) return;
    const ref = wikiSource(weapons.page, weapons.locator, rule);
    const sentinelRecipes = new Map<string, string>();
    for (const [path, recipe] of Object.entries(exportRecipes)) {
        if (recipe.resultType?.startsWith("/Lotus/Types/Sentinels/SentinelPowersuits/")) sentinelRecipes.set(recipe.resultType, path);
    }
    for (const [parentPath, sentinel] of Object.entries(exportSentinels)) {
        const recipe = sentinelRecipes.get(parentPath);
        const weaponPath = sentinel.defaultWeapon;
        if (!parentPath.startsWith("/Lotus/Types/Sentinels/SentinelPowersuits/") || !weaponPath) continue;
        const oxylusMultron = parentPath === "/Lotus/Types/Sentinels/SentinelPowersuits/RadarPowerSuit"
            && weaponPath === "/Lotus/Types/Friendly/Pets/MoaPets/MoaPetComponents/HextraWeapon";
        if (!oxylusMultron && !weaponPath.startsWith("/Lotus/Types/Sentinels/SentinelWeapons/")) continue;
        const parent = resolver.resolvePath(parentPath);
        const label = resolveDictString(exportWeapons[weaponPath]?.name, dict);
        const name = resolveDictString(sentinel.name, dict);
        if (!label || !name || parent.resolutionStatus !== "resolved_exact" || parent.canonicalId !== `items:${parentPath}`) continue;
        const prisma = !recipe && name === "Prisma Shade" && label === "Prisma Burst Laser" ? wikiSection(corpus, label, "Acquisition") : undefined;
        const included = prisma?.wikitext.split("\n").find(line => line.startsWith("The Prisma Burst Laser is automatically acquired upon purchasing {{Companion|Prisma Shade}} from [[Baro Ki'Teer]]"));
        const multron = oxylusMultron ? wikiSection(corpus, "Multron", "Acquisition") : undefined;
        const multronGrant = multron?.wikitext.split("\n").find(line => /^The Multron is automatically acquired upon obtaining \{\{Companion\|Oxylus\}\}\.(?:\s|$)/.test(line));
        const proof = oxylusMultron ? (multron && multronGrant ? wikiSource(multron.page, multron.locator, multronGrant) : undefined)
            : recipe ? ref : prisma && included ? wikiSource(prisma.page, prisma.locator, included) : undefined;
        if (!proof) continue;
        appendWikiOccurrence(out, { section: "SentinelDefaultWeapons", sourceId: "data:sentinel/inherent", sourceLabel: `${name} default weapon`,
            sourceVariant: "Sentinel default weapon", acquisitionParentId: parent.canonicalId, rawReward: label, unwrappedPath: weaponPath,
            chance: 1, chanceSemantics: "deterministic", availability: "current",
            exportLocator: `ExportSentinels.json#${parentPath}.defaultWeapon${recipe ? ` + ExportRecipes.json#${recipe}.resultType` : ""}`,
            primarySources: [proof],
        }, resolver.resolvePath(weaponPath));
    }
}

/** Replay direct completion grants, never treating unlocked access or a crafted result as the reward. */
function appendExportedQuestGrants(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    keys: Readonly<Record<string, ExportQuestKey>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext,
    catalogItems: readonly WfcdAllItemEntry[], existing: readonly IndependentOpportunityOccurrence[]): void {
    const keyRows = Object.entries(keys).filter(([tag, key]) => /\/[^/]*KeyChain(?:Item)?$/.test(tag) && !!key.chainStages?.length);
    const directPaths = new Set<string>();
    for (const [, key] of keyRows) {
        const inbox = key.chainStages?.at(-1)?.messageToSendWhenTriggered;
        for (const row of key.rewards ?? []) if (row.itemType) directPaths.add(unwrapStoreItemPaths(row.itemType).primaryUnwrapped);
        for (const path of inbox?.attachments ?? []) directPaths.add(unwrapStoreItemPaths(path).primaryUnwrapped);
        for (const row of inbox?.countedAttachments ?? []) if (row.ItemType) directPaths.add(unwrapStoreItemPaths(row.ItemType).primaryUnwrapped);
    }
    const byPath = new Map<string, string | null>();
    for (const { uniqueName, name } of catalogItems) {
        if (uniqueName && directPaths.has(uniqueName) && name && name !== "Blueprint") {
            byPath.set(uniqueName, byPath.has(uniqueName) && byPath.get(uniqueName) !== name ? null : name);
        }
    }
    const known = new Set<string>();
    for (const group of [existing, out]) {
        for (const occ of group) {
            if (occ.sourceId.startsWith("data:quest/") && occ.canonicalId) known.add(`${occ.sourceId}|${occ.canonicalId}`);
        }
    }
    for (const [tag, key] of keyRows) {
        const inbox = key.chainStages?.at(-1)?.messageToSendWhenTriggered;
        if (!key.rewards?.length && !inbox?.attachments?.length && !inbox?.countedAttachments?.length) continue;
        const title = resolveDictString(key.name, dict);
        if (!title) continue;
        const lead = wikiSection(corpus, `${title} (Quest)`, "Lead") ?? wikiSection(corpus, title, "Lead");
        const infobox = lead?.wikitext.match(/\{\{QuestInfobox\b([\s\S]+?)^\}\}/m)?.[1];
        const reward = infobox?.match(/^\|\s*reward[ \t]*=([^\n]*(?:\n(?!\|)[^\n]*)*)/mi);
        if (!lead || !reward) continue;
        const labels = new Map<string, number | null>();
        for (const raw of reward[1]!.replace(/<\/?div\b[^>]*>/g, "").split(/<br\s*\/?>|^\*+/mi)) {
            const cell = raw.trim();
            if (!cell || /^(?:Access to|Unlocks?|Starter) /i.test(cell)) continue;
            const payout = /^(?:(\d[\d,]*)\s+)?(.+)$/.exec(cell);
            if (!payout) continue;
            const form = payout[2]!.replace(/\{\{(?:WF|Weapon|Gear|Resource|M|Cosmetic)\|([^|}]+)(?:\|[^}]+)?\}\}/g, "$1")
                .replace(/\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/g, (_, link: string, caption: string | undefined) => caption ?? link);
            if (/[{}<>\n]/.test(form)) continue;
            const label = normKey(form);
            const qty = payout[1] ? Number(payout[1].replaceAll(",", "")) : 1;
            if (qty > 0 && Number.isSafeInteger(qty)) labels.set(label, labels.has(label) ? null : qty);
        }
        const rewardRows = [
            ...(key.rewards ?? []).flatMap((row, index) => row.itemType && /^(?:RT_RECIPE|RT_STORE_ITEM|RT_RESOURCE)$/.test(row.rewardType ?? "")
                ? [{ path: row.itemType, count: row.amount ?? 1, locator: `rewards[${index}]` }] : []),
            ...(inbox?.attachments ?? []).map((path, index) => ({ path, count: 1, locator: `chainStages[-1].messageToSendWhenTriggered.attachments[${index}]` })),
            ...(inbox?.countedAttachments ?? []).flatMap((row, index) => row.ItemType && row.ItemCount
                ? [{ path: row.ItemType, count: row.ItemCount, locator: `chainStages[-1].messageToSendWhenTriggered.countedAttachments[${index}]` }] : []),
        ];
        const sourceId = dataSourceId(["quest", title]);
        for (const { path, count, locator } of rewardRows) {
            const unwrapped = unwrapStoreItemPaths(path).primaryUnwrapped;
            if (/QuestKeyChain(?:Item)?$/.test(unwrapped) || /\/(?:Packages|EmailItems)\//.test(unwrapped)) continue;
            const name = byPath.get(unwrapped);
            if (!name || labels.get(normKey(name)) !== count) continue;
            const resolution = resolver.resolvePath(unwrapped);
            if (resolution.resolutionStatus !== "resolved_exact" || !resolution.canonicalId) continue;
            const signature = `${sourceId}|${resolution.canonicalId}`;
            if (known.has(signature)) continue;
            known.add(signature);
            appendWikiOccurrence(out, { section: "QuestExportedCompletionRewards", sourceId, sourceLabel: `Quest: ${title}`,
                availabilityWindow: "First quest completion", rawReward: name, unwrappedPath: unwrapped,
                quantity: count, chance: 1, chanceSemantics: "deterministic", availability: "current",
                exportLocator: `ExportKeys.json#${tag}.${locator}`, primarySources: [wikiSource(lead.page, lead.locator, reward[0].trim())] }, resolution);
        }
    }
}

/** Staged grants are native grants tied to a quest step, not the result of installing or crafting the item. */
function appendQuestWalkthroughGrants(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    keys: Readonly<Record<string, ExportQuestKey>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const rules: ReadonlyArray<readonly [title: string, pathSuffix: string, itemPage: string, heading: string, wording: string, label?: string, stageKey?: string]> = [
        ["Howl of the Kubrow", "/KubrowPetCollarItem", "Kubrow", "Notes", "After the defense task during the Howl of the Kubrow Quest for your first Kubrow, you will always have a collar", "Nai-Zhen Kubrow Collar"],
        ["Howl of the Kubrow", "/GeneticFoundryFeatureItem", "Howl of the Kubrow", "Walkthrough > Acquire the Incubator Segment: Unda, Venus",
            "one of their bases on Venus so that a Tenno Operative may steal it", "Incubator Segment", "/Lotus/Types/Keys/KubrowQuest/MissionOne"],
        ["Sands of Inaros", "/MummyArtifact01GearItem", "Sands of Inaros", "Walkthrough > Explore the tomb on Desert Tomb, Mars", "the Sacred Vessel &mdash; lies at its feet, which players must take", "Sacred Vessel", "/Lotus/Types/Keys/MummyQuest/MummyInitialKey"],
        ["Rising Tide", "/RailjackCephalonBlueprint", "Rising Tide", "Walkthrough", "The inbox message contains the '''Railjack Cephalon''' blueprint", "Railjack Cephalon Blueprint"],
        ["Vor's Prize", "/ArsenalFeatureItem", "Vor's Prize", "Walkthrough > Interlude I: The Orbiter, Earth Orbit", "along with the Arsenal system (after restoring its functionality)", "Arsenal Segment"],
        ["Vor's Prize", "/SocialMenuFeatureItem", "Vor's Prize", "Walkthrough > Outreach: E Prime, Earth", "hack the console to retrieve the module", "Comms Segment"],
        ["Vor's Prize", "/FoundryFeatureItem", "Vor's Prize", "Walkthrough > Oppression: Mantle, Earth", "retrieve the Foundry module", "Foundry Segment"],
        ["Vor's Prize", "/MercuryNavigationFeatureItem", "Vor's Prize", "Walkthrough > Navigation Recovery: Pacific, Earth", "retrieve a navigation segment held within a storage cell", "Galleon Nav Coordinates"],
        ["Vor's Prize", "/VorBoltRemoverBlueprint", "Vor's Prize", "Walkthrough > Interlude III: The Orbiter, Earth Orbit", "rewards the player with an [[Ascaris Negator]] blueprint", "Ascaris Negator Blueprint"],
        ["Vor's Prize", "/BurstonRifleBlueprint", "Vor's Prize", "Walkthrough > Epilogue I: The Orbiter, Earth Orbit", "Darvo will also send the blueprint for the {{Weapon|Burston}}", "Burston Blueprint"],
        ["The Archwing", "/StandardArchwingBlueprint", "The Archwing", "Walkthrough > The Time is Now", "send an inbox transmission to the player along with an {{WF|Odonata}} [[blueprint]]", "Odonata Blueprint"],
        ...([ ["Wings", "Wings", "Two"], ["Chassis", "Harness", "Three"], ["Systems", "Systems", "Four"] ] as const)
            .map(([slot, part, key]) => ["The Archwing", `/StandardArchwing${slot}Blueprint`, "The Archwing",
                "Walkthrough > Excavation for Odonata Components Blueprints", "Once all three blueprint parts of the Odonata (Wings, Harness and Systems) have been obtained",
                `Odonata ${part} Blueprint`, `/Lotus/Types/Keys/ArchwingQuest/Mission${key}`] as const),
        ["The Limbo Theorem", "/LimboHelmetKeyBlueprint", "The Limbo Theorem", "Walkthrough > Nonsense: Syrtis, Mars", "The message contains a blueprint for the [[Limbo Theorem|Limbo Neuroptics Theorem Key]]", "Limbo Neuroptics Theorem Blueprint"],
        ["The Limbo Theorem", "/LimboSystemsKeyBlueprint", "The Limbo Theorem", "Walkthrough > Rift Plane: Cambria, Earth", "Upon returning to the Orbiter, Ordis discovers a [[Limbo Theorem|Limbo Systems Theorem]]", "Limbo Systems Theorem Blueprint"],
        ["The Limbo Theorem", "/LimboChassisKeyBlueprint", "The Limbo Theorem", "Walkthrough > Magician of Math: Martialis, Mars", "After completing the mission, the player will receive a [[Limbo Theorem|Limbo Chassis Theorem]]", "Limbo Chassis Theorem Blueprint"],
        ["Octavia's Anthem", "/BardQuestSequencerBlueprint", "Octavia's Anthem", "Walkthrough > Collect the Mandachord Components: Sao, Neptune", "the player will receive a blueprint for the '''Mandachord'''", "Mandachord Blueprint"],
        ...([ ["A", "Body"], ["B", "Fret"], ["C", "Bridge"] ] as const).map(([key, part]) => ["Octavia's Anthem", `/BardQuestSequencerPart${key}`,
            "Octavia's Anthem", "Walkthrough > Collect the Mandachord Components: Sao, Neptune", "Once the Mandachord Body, Fret, and Bridge have been collected", `Mandachord ${part}`] as const),
        ["The Silver Grove", "/SpecterSummonKnaveLokiBlueprint", "The Silver Grove", "Walkthrough > Nightfall Apothic", "players will receive a blueprint for a '''Nightfall Apothic'''", "Nightfall Apothic Blueprint"],
        ["The Silver Grove", "/SpecterSummonOrphidSarynBlueprint", "The Silver Grove", "Walkthrough > Twilight Apothic", "On receiving the blueprint for the '''Twilight Apothic'''", "Twilight Apothic Blueprint"],
        ["The Silver Grove", "/SpecterSummonFeyarchOberonBlueprint", "The Silver Grove", "Walkthrough > Twilight Apothic", "players will receive the '''Titania Chassis Blueprint''', and the final Apothic blueprint", "Sunrise Apothic Blueprint"],
        ["The Sacrifice", "/ExcaliburUmbraBlueprint", "Excalibur/Umbra", "Acquisition", "The blueprint for Excalibur Umbra is given to players upon completing the first mission", "Excalibur Umbra Blueprint"],
        ["Chimera Prologue", "/BallasSwordBlueprint", "Chimera Prologue", "Walkthrough > Epilogue", "They find themselves armed with the blueprint for the {{Weapon|Paracesis}}.", "Paracesis Blueprint"],
        ["The Duviri Paradox", "/DuviriDualSwordsBlueprint", "The Duviri Paradox", "Walkthrough > Conclusion", "containing the {{Weapon|Sun & Moon}} blueprint", "Sun & Moon Blueprint"],
        ["The Jordas Precept", "/InfestedIrradiatedBaitBallBlueprint", "The Jordas Precept", "Walkthrough > Test the Pherliac Pods on Infested: Isos, Eris", "he has sent them a blueprint for an irradiated Pod", "Potent Pherliac Pods Blueprint"],
        ["Jade Shadows: Constellations", "/SiriusOrionBlueprint", "Jade Shadows: Constellations", "Walkthrough > Conclusion", "awarding the {{WF|Sirius & Orion}} blueprint", "Sirius & Orion Blueprint"],
        ["Whispers in the Walls", "/GargoyleRecipeItem", "Whispers in the Walls", "Walkthrough > Construct Albrecht's Blueprint", 'The Tenno receives "Albrecht\'s Blueprint"', "Jahu Gargoyle Blueprint"],
        ["Whispers in the Walls", "/TnGrimoire", "Whispers in the Walls", "Lead", "*{{Weapon|Grimoire}} (Rank 30, Catalyst pre-installed)", "Grimoire"],
        ["The Hex", "/MotorcycleSummon", "The Hex (Quest)", "Lead", "*{{Gear|Atomicycle Summon}}", "Atomicycle Summon"],
        ["Veilbreaker", "/InfestedFoundryArchonShardBlueprint", "Veilbreaker", "Lead", "*[[Helminth Archon Shard Segment Blueprint]]", "Helminth Archon Shard Segment Blueprint"],
        ["The War Within", "/PersonalQuartersFeatureBlueprint", "The War Within", "Lead", "[[Orbiter Segments#Personal Quarters Segment|Personal Quarters Segment Blueprint]]", "Personal Quarters Segment Blueprint"],
        ["Patient Zero", "/InfestedAladKeyBlueprint", "Mutalist Alad V Assassinate Key", "Lead", "is built from a blueprint awarded upon completion of the [[Patient Zero]] quest", "Mutalist Alad V Assassinate Blueprint"],
        ["The Deadlock Protocol", "/PhotoboothTilePurgatory", "The Deadlock Protocol", "Lead", "Granum Void Scene", "Granum Void Scene"],
    ];
    type Grant = { path: string; quantity: number; locator: string; stage?: string };
    const grants = new Map<string, Grant[]>();
    const titles = new Set(rules.map(([title]) => title));
    for (const [path, key] of Object.entries(keys)) {
        if (!key.chainStages?.length || !/\/[^/]*KeyChain(?:Item)?$/.test(path)) continue;
        const title = resolveDictString(key.name, dict);
        if (!title || !titles.has(title)) continue;
        const rows: Grant[] = [];
        for (const [i, row] of (key.rewards ?? []).entries()) {
            if (!row.itemType || !/^(?:RT_STORE_ITEM|RT_RECIPE|RT_RESOURCE)$/.test(row.rewardType ?? "")) continue;
            rows.push({ path: unwrapStoreItemPaths(row.itemType).primaryUnwrapped, quantity: row.amount ?? 1,
                locator: `ExportKeys.json#${path}.rewards[${i}]`, stage: "Quest completion" });
        }
        for (const [i, row] of key.chainStages.entries()) {
            const prefix = `${path}.chainStages[${i}]`;
            const stageKey = row.key && keys[row.key];
            const stage = stageKey ? resolveDictString(stageKey.name, dict) ?? undefined : undefined;
            const seen = new Set<string>();
            function record(raw: string, field: string, count = 1) {
                const path = unwrapStoreItemPaths(raw).primaryUnwrapped;
                const key = `${path}:${count}`;
                if (seen.has(key)) return;
                seen.add(key);
                rows.push({ path, quantity: count, locator: `ExportKeys.json#${field}`, stage });
            }
            row.messageToSendWhenTriggered?.attachments?.forEach((raw, j) => record(raw, `${prefix}.messageToSendWhenTriggered.attachments[${j}]`));
            row.messageToSendWhenTriggered?.countedAttachments?.forEach(({ ItemType, ItemCount }, j) => {
                if (ItemType && ItemCount) record(ItemType, `${prefix}.messageToSendWhenTriggered.countedAttachments[${j}]`, ItemCount);
            });
            row.itemsToGiveWhenTriggered?.forEach((raw, j) => record(raw, `${prefix}.itemsToGiveWhenTriggered[${j}]`));
            if (stageKey) {
                stageKey.missionReward?.items?.forEach((raw, j) => record(raw, `${row.key}.missionReward.items[${j}]`));
                stageKey.rewards?.forEach(({ itemType, amount, rewardType }, j) => {
                    if (itemType && /^(?:RT_STORE_ITEM|RT_RECIPE|RT_RESOURCE)$/.test(rewardType ?? "")) record(itemType, `${row.key}.rewards[${j}]`, amount);
                });
            }
        }
        grants.set(title, rows);
    }
    const already = new Set(out.flatMap(occ => occ.sourceId.startsWith("data:quest/") && occ.canonicalId ? [`${occ.sourceId}|${occ.canonicalId}`] : []));
    function add(title: string, row: Grant, source: PassBPrimarySourceRef, stage: string, label?: string): void {
        const resolution = resolver.resolvePath(row.path);
        const sourceId = dataSourceId(["quest", title]);
        if (!resolution.canonicalId || already.has(`${sourceId}|${resolution.canonicalId}`)) return;
        const rawReward = label ?? resolver.catalog.recordsById[resolution.canonicalId as CatalogId]?.displayName;
        if (!rawReward) return;
        appendWikiOccurrence(out, { section: "QuestStageGrants", sourceId, sourceLabel: `Quest: ${title}`, stage,
            availabilityWindow: "First playthrough", rawReward, unwrappedPath: row.path, quantity: row.quantity,
            chance: 1, chanceSemantics: "deterministic", availability: "current", exportLocator: row.locator,
            primarySources: [source],
        }, resolution);
        already.add(`${sourceId}|${resolution.canonicalId}`);
    }
    for (const [title, suffix, wikiTitle, heading, wording, label, stageKey] of rules) {
        const page = wikiSection(corpus, wikiTitle, heading);
        const excerpt = page?.wikitext.split("\n").find(line => line.includes(wording));
        const rows = grants.get(title)?.filter(row => row.path.endsWith(suffix) && row.quantity === 1
            && (!stageKey || row.locator.startsWith(`ExportKeys.json#${stageKey}.`)));
        if (page && excerpt && rows?.length === 1) {
            add(title, rows[0]!, wikiSource(page.page, page.locator, excerpt), rows[0]!.stage ?? heading.replace(/^Walkthrough > /, ""), label);
        }
    }
    const repair = corpus?.getPageObservation("warframe_wiki", "Rising Tide");
    if (!isPinnedWikiObservation(repair, "Rising Tide")) return;
    const repairSections = new Map(repair.fullAcquisitionSections.filter(s => s.heading.startsWith("Recover the "))
        .map(s => [normKey(s.heading.split(":")[0]!.replace(/railjack(?:'s)? /i, "")), s.headingPath]));
    for (const row of grants.get("Rising Tide") ?? []) {
        if (!row.locator.includes(".missionReward.items[") || !row.stage?.startsWith("Recover the ")
            || !row.path.startsWith("/Lotus/Types/Items/ShipFeatureItems/Railjack/")) continue;
        const heading = repairSections.get(normKey(row.stage.replace(/railjack(?:'s)? /i, "")));
        const section = heading && wikiSection(corpus, "Rising Tide", heading);
        if (!section) continue;
        add("Rising Tide", row, wikiSource(section.page, section.locator, section.wikitext.split("\n\n")[0]!), row.stage);
    }

    const hunt = wikiSection(corpus, "Rising Tide", "Walkthrough > Railjack Key Mission");
    const tag = "/Lotus/Types/Keys/RailjackKeyHuntMission";
    const reward = keys[tag]?.missionReward?.items;
    const claim = hunt?.wikitext.split("\n").find(line => line.includes("This triggers a simple snatch-and-grab mission to collect a [[Void Key]] on [[Lua]] and extract"));
    if (!hunt || !claim || reward?.length !== 1) return;
    const path = unwrapStoreItemPaths(reward[0]!).primaryUnwrapped;
    if (path !== "/Lotus/Types/Items/ShipFeatureItems/RailjackKeyShipFeatureItem") return;
    appendWikiOccurrence(out, { section: "QuestStageGrants", sourceId: "data:quest/rising-tide", sourceLabel: "Rising Tide — Railjack Key Mission",
        sourceLocation: "Lua", stage: "Railjack Key Mission", availabilityWindow: "Post-quest, before activating the Reliquary Drive",
        rawReward: "Reliquary Key", unwrappedPath: path, chance: 1, chanceSemantics: "deterministic", prerequisiteIds: [PR.RISING_TIDE],
        exportLocator: `ExportKeys.json#${tag}.missionReward.items[0]`, primarySources: [wikiSource(hunt.page, hunt.locator, claim)],
    }, resolver.resolvePath(path));
}

function appendQuestWarframeBlueprints(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportKeys: Readonly<Record<string, { name?: string }>>, exportRecipes: Readonly<Record<string, ExportRecipeDef>>,
    exportWarframes: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const mainBlueprints = new Map<string, string | null>();
    for (const [path, recipe] of Object.entries(exportRecipes)) {
        if (!path.startsWith("/Lotus/Types/Recipes/WarframeRecipes/") || !path.endsWith("Blueprint") || !recipe.resultType) continue;
        const frame = exportWarframes[recipe.resultType];
        if (frame?.productCategory !== "Suits" || frame.variantType !== "VT_NORMAL") continue;
        const name = resolveDictString(frame.name, dict);
        if (name) mainBlueprints.set(name, mainBlueprints.has(name) ? null : path);
    }
    const seen = new Set<string>();
    for (const [key, record] of Object.entries(exportKeys)) {
        if (!/\/[^/]*QuestKeyChain(?:Item)?$/.test(key)) continue;
        const title = resolveDictString(record.name, dict);
        if (!title || seen.has(title)) continue;
        seen.add(title);
        const lead = wikiSection(corpus, `${title} (Quest)`, "Lead") ?? wikiSection(corpus, title, "Lead");
        const infobox = lead?.wikitext.match(/\{\{QuestInfobox\b([\s\S]+?)^\}\}/m)?.[1];
        const reward = infobox?.match(/^\|\s*reward\s*=([^\n]*(?:\n(?!\|)[^\n]*)*)/mi);
        if (!lead || !reward) continue;
        for (const cell of reward[1]!.split(/<br\s*\/?>|^\*+/mi)) {
            const match = /^\s*(?:\{\{WF\|([^|}]+)\}\}|\[\[([^|\]]+)\]\])\s+(?:Blueprint\b|\[\[Blueprint\]\])/i.exec(cell);
            const frame = match?.[1] ?? match?.[2];
            const path = frame && mainBlueprints.get(frame);
            if (!path) continue;
            const sourceId = dataSourceId(["quest", title]);
            appendWikiOccurrence(out, { section: "QuestBlueprintRewards", sourceId, sourceLabel: `Quest: ${title}`,
                availabilityWindow: "First quest completion", rawReward: `${frame} Blueprint`, unwrappedPath: path,
                chance: 1, chanceSemantics: "deterministic", availability: "current", exportLocator: `ExportRecipes.json#${path}.resultType`,
                primarySources: [wikiSource(lead.page, lead.locator, reward[0].trim())],
            }, resolver.resolvePath(path));
        }
    }
}

const SOMACHORD_VENDORS: Readonly<Record<string, { id: string; gate: readonly string[]; rotating?: true }>> = {
    Varzia: { id: "data:vendor/relay/varzia", gate: [], rotating: true },
    "Baro Ki'Teer": { id: "data:baro/void-trader", gate: [PR.HUB_RELAY], rotating: true },
    Aoi: { id: "data:vendor/syndicate/the-hex", gate: [PR.THE_HEX] },
    "Amir, Höllvandeim": { id: "data:vendor/hollvania/amir", gate: [PR.THE_HEX_FINALE, PR.SYNDICATE_HEX_RANK5] },
    Praghasa: { id: "data:vendor/tau/praghasa", gate: [] },
    "Koumei's Shrine": { id: "data:vendor/cetus/koumei-shrine", gate: [] },
    Teshin: { id: "data:vendor/steel-path/teshin", gate: [PR.ACTIVITY_STEEL_PATH] },
    "Aspirant Zorba": { id: "data:vendor/relay/aspirant-zorba", gate: [PR.CHAINS_HARROW] },
    "Pontis Tower (Hunhow)": { id: "data:vendor/uranus-proxima/hunhow", gate: [PR.JADE_SHADOWS_CONSTELLATIONS] },
    "Cephalon Melica, Yuvan Peak or Chrysalith": { id: "data:vendor/zariman/cephalon-melica", gate: [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL] },
};

function songKey(label: string): string {
    // The catalogue and article can use different punctuation around the subtitle.
    return normKey(label).replace(/["“”]/g, "").replace(/\s'([^']+)'$/, " $1").replace(/\?$/, "");
}

export function appendSomachordVendorSongs(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportResources: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>,
    resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">,
    existing: readonly IndependentOpportunityOccurrence[], catalogItems: readonly WfcdAllItemEntry[]): void {
    const parent = corpus?.getPageObservation("warframe_wiki", "Somachord");
    const section = wikiSection(corpus, "Somachord/Tones", "Purchased from Vendors");
    if (!isPinnedWikiObservation(parent, "Somachord") || !parent.transcludedSubpages.includes("Somachord/Tones") || !section) return;
    const byName = new Map<string, string | null>();
    for (const [path, item] of Object.entries(exportResources)) {
        if (!path.startsWith("/Lotus/Types/Items/SongItems/")) continue;
        const name = resolveDictString(item.name, dict);
        if (name) {
            const key = songKey(name);
            byName.set(key, byName.has(key) ? null : path);
        }
    }
    // The retained storefront titles are newer than the public export's reused
    // Fables display token. Use the raw exact item identity only for this series.
    const fablesIds = new Map<string, string | null>();
    for (const { name, uniqueName, codexSecret } of catalogItems) {
        if (!name || !uniqueName || codexSecret !== false
            || !/^\/Lotus\/Types\/Items\/SongItems\/Nightwave(?:FablesSong(?:ByteSize)?|RunningLateSong)Item$/.test(uniqueName)) continue;
        const key = songKey(name);
        fablesIds.set(key, fablesIds.has(key) ? null : uniqueName);
    }
    const fables = wikiSection(corpus, "Fables & Frontiers", "Lead");
    const fablesAccess = fables?.wikitext.match(/^Accessing the Fables & Frontiers campaign requires:\n\* Completion of \[\[The Hex \(Quest\)#Finale\|The Hex Finale\]\]\n\* Rank 5 - Pizza Party with \{\{Faction\|The Hex\}\}\n\* \[\[KIM\|Chemistry\]\] Rank 5 - Close with \[\[Amir\]\]$/m)?.[0];
    const taubound = wikiSection(corpus, "Epoch Operation: Taubound", "Lead");
    const ended = taubound?.wikitext.split("\n").find(line => line === "{{EventOver}}");
    const knownPrices = new Set(existing.filter(occ => occ.canonicalId?.startsWith("items:/Lotus/Types/Items/SongItems/") && occ.costs)
        .map(occ => JSON.stringify([occ.canonicalId, occ.sourceId, occ.rankRequired ?? 0, occ.costs!.map(c => [c.currencyOrItemId, c.amount]).sort()])));
    for (const line of section.wikitext.split("\n")) {
        const row = /^\|\s*(.+?)\s*\|\|\s*\[\[([^\]]+)\]\]\s*\|\|\s*(.+?)\s*\|\|\s*(.*)$/.exec(line);
        if (!row) continue;
        const vendor = stripWikitextMarkup(row[1]!);
        const scope = SOMACHORD_VENDORS[vendor];
        const label = row[2]!.split("|").at(-1)!;
        const isFables = vendor === "Amir, Höllvandeim";
        const path = (isFables ? fablesIds : byName).get(songKey(label));
        if (!scope || !path) continue;
        const condition = row[4]!.trim();
        const archived = vendor === "Praghasa" && condition === "Available during [[Epoch Operation: Taubound]]" && !!taubound && !!ended;
        if (vendor === "Praghasa" && !archived) continue;
        const itemCost = /^(\d[\d,]*) \{\{Resource\|([^|}]+)\}\}$/.exec(row[3]!);
        const baro = /^\{\{cc\|(\d[\d,]*)\}\} and \{\{dc\|(\d[\d,]*)\}\}$/.exec(row[3]!);
        const rank = /^''Rank ([1-5]) - [^']+'' with \{\{Faction\|The Hex\}\}$/.exec(condition);
        const standing = /^\{\{sc\|(\d[\d,]*)\}\}(?: \(\{\{Faction\|The Hex\}\}\))?$/.exec(row[3]!);
        const amount = (text: string) => Number(text.replaceAll(",", ""));
        let costs: OccurrenceCost[];
        let rankRequired: number | undefined;
        if (baro && vendor === "Baro Ki'Teer" && !condition) {
            costs = [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: amount(baro[1]!), consumed: true },
                { kind: "ducats", currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", rawLabel: "Ducats", amount: amount(baro[2]!), consumed: true }];
        } else if (standing && rank && vendor === "Aoi") {
            rankRequired = Number(rank[1]);
            costs = [{ kind: "standing", currencyOrItemId: "currency:standing/the-hex", rawLabel: "The Hex Standing", amount: amount(standing[1]!), consumed: true }];
        } else if (standing && isFables && fablesAccess && condition === "[[Fables & Frontiers]] unlocked") {
            costs = [{ kind: "standing", currencyOrItemId: "currency:standing/the-hex", rawLabel: "The Hex Standing", amount: amount(standing[1]!), consumed: true }];
        } else if (itemCost && (!condition || archived || / (?:unlocked|complete)$/.test(condition))) {
            const cost = parsedItemCost(resolver, itemCost[2]!, amount(itemCost[1]!));
            if (!cost) continue;
            costs = [cost];
        } else continue;
        const resolution = resolver.resolvePath(path);
        const signature = JSON.stringify([resolution.canonicalId, scope.id, rankRequired ?? 0, costs.map(c => [c.currencyOrItemId, c.amount]).sort()]);
        if (knownPrices.has(signature)) continue;
        knownPrices.add(signature);
        const sources: [PassBPrimarySourceRef, ...PassBPrimarySourceRef[]] = [wikiSource(section.page, section.locator, line)];
        if (isFables && fables && fablesAccess) sources.push(wikiSource(fables.page, fables.locator, fablesAccess));
        if (archived && taubound && ended) sources.push(wikiSource(taubound.page, taubound.locator, ended));
        appendWikiOccurrence(out, { section: "SomachordVendorOffers", sourceId: scope.id, sourceLabel: vendor,
            rawReward: label, unwrappedPath: path, chance: 1, chanceSemantics: "vendor_offer",
            availability: archived ? "historical" : scope.rotating ? "rotating" : "current",
            ...(archived ? { archiveOnly: "ended_operation", isEvent: true } : {}),
            ...(isFables ? { sourceLocation: "Höllvandeim", stage: "Fables & Frontiers unlocked" } : {}),
            ...(rankRequired ? { rankRequired } : {}), costs, prerequisiteIds: scope.gate,
            ...(!isFables ? { exportLocator: `ExportResources.json#${path}.name` } : {}), primarySources: sources,
        }, resolution);
    }
    const other = wikiSection(corpus, "Somachord/Tones", "Other");
    const skin = wikiSection(corpus, "Sevagoth Glaukus Skin", "Notes");
    const collection = wikiSection(corpus, "Sevagoth Glaukus Collection", "Acquisition");
    const bundle = "Sevagoth Glaukus Collection";
    const title = "Sevagoth's Lullaby";
    const song = byName.get(songKey(title));
    const payout = skin?.wikitext.split("\n").find(line => line.startsWith(`*Owning the [[${bundle}]] unlocks '''${title}'''`)
        && line.endsWith("also exists as a [[Somachord]]."));
    const price = collection?.wikitext.match(/^The '''\{\{PAGENAME\}\}''' can be bought from the \[\[Market\]\] for \{\{pc\|(\d+)\}\}\.$/m);
    const row = other?.wikitext.split("\n").find(line => line.includes(`|${title}]]`) && line.includes(`[[${bundle}]] {{pc|${price?.[1]}}}`));
    if (song && row && other && payout && skin && price && collection) appendWikiOccurrence(out, {
        section: "SomachordMarketOffers", sourceId: "data:market/platinum", sourceLabel: `In-Game Market — ${bundle}`,
        marketBundleTitle: bundle, rawReward: title, unwrappedPath: song, chance: 1, chanceSemantics: "market_offer", availability: "current",
        costs: [{ kind: "platinum", currencyOrItemId: "currency:platinum", rawLabel: "Platinum", amount: Number(price[1]), consumed: true }],
        exportLocator: `ExportResources.json#${song}.name`, primarySources: [wikiSource(other.page, other.locator, row),
            wikiSource(skin.page, skin.locator, payout), wikiSource(collection.page, collection.locator, price[0])],
    }, resolver.resolvePath(song));
}

export function appendMiningPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    rawResources: readonly WfcdAllItemEntry[], exported: Readonly<Record<string, PublicExportMarketRecord>>,
    dict: Readonly<Record<string, string>>, resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const gear = wikiSection(corpus, "Mining", "Mechanics > Gear Acquisition");
    const requiresTool = gear?.wikitext.split("\n").find(line => line.startsWith("Before players can begin mining, they must first acquire")
        && line.includes("Nosam Cutter") && line.includes("Sunpoint Plasma Drill"));
    if (!gear || !requiresTool) return;
    const tool = wikiSource(gear.page, gear.locator, requiresTool);
    const regions = [
        { location: "Plains of Eidolon", sourceId: "data:openworld/cetus/mining", subtree: "Eidolon", gate: PR.HUB_CETUS },
        { location: "Orb Vallis", sourceId: "data:openworld/fortuna/mining", subtree: "Solaris", gate: PR.HUB_FORTUNA },
        { location: "Cambion Drift", sourceId: "data:openworld/deimos/mining", subtree: "Deimos", gate: PR.HUB_NECRALISK },
    ] as const;
    const resources = new Map<string, string | null>();
    for (const item of rawResources) {
        const region = /^\/Lotus\/Types\/Items\/Gems\/(Eidolon|Solaris|Deimos)\//.exec(item.uniqueName ?? "")?.[1];
        if (!region || !item.uniqueName || !item.name || resolveDictString(exported[item.uniqueName]?.name, dict) !== item.name) continue;
        const key = `${region}|${item.name}`;
        resources.set(key, resources.has(key) ? null : item.uniqueName);
    }
    for (const heading of ["Ores", "Gems"] as const) {
        const section = wikiSection(corpus, "Mining", heading);
        const rule = section?.wikitext.split("\n").find(line => line.startsWith(`${heading} can be mined from`));
        const table = section?.wikitext.match(/^\{\|[^\n]*\bwikitable\b[^\n]*\n([\s\S]+?)^\|\}/m)?.[1];
        if (!section || !rule || !table) continue;
        const [headers, ...rows] = table.split(/^\|-\s*$/m);
        const scopeHeaders = [...headers!.matchAll(/^!scope="colgroup" colspan="2" \|\s*(.+?)\s*$/gm)].map(match => match[1]);
        if (scopeHeaders.length !== regions.length || regions.some(({ location }, i) => scopeHeaders[i] !== location)) continue;
        for (const row of rows) {
            const cells = [...row.matchAll(/^\|(?:(.*?)\|\s*)?(\[\[File:[^\n]+?\]\]<br\s*\/?>(?:\s*)\{\{Resource\|([^|}\n]+)\}\})\s*$/gmi)];
            if (!cells.length) continue;
            const widths = cells.map(([, attrs]) => attrs?.includes('colspan="2"') ? 2 : 1);
            if (widths.reduce((a, b) => a + b, 0) !== regions.length * 2) continue;
            let offset = 0;
            for (const [i, [cell, , markup, label]] of cells.entries()) {
                const start = offset;
                offset += widths[i]!;
                const region = regions[Math.floor(start / 2)];
                if (!region || Math.floor((offset - 1) / 2) !== Math.floor(start / 2) || !markup!.includes(`|link=${label}|`)) continue;
                const path = resources.get(`${region.subtree}|${label}`);
                if (!path) continue;
                // Vein prevalence is not an item payout probability. Do not copy it.
                const stage = heading === "Gems" ? region.subtree === "Deimos" ? "Teal Mining Lesions" : "Blue Mining Veins"
                    : region.subtree === "Deimos" ? "Yellow Mining Lesions" : "Red Mining Veins";
                appendWikiOccurrence(out, { section: "LandscapeMiningPayouts", sourceId: region.sourceId, sourceLabel: "Mining",
                    sourceLocation: region.location, rawReward: label!, stage, unwrappedPath: path,
                    chance: null, effectiveChance: null, unknownQuantity: true, chanceSemantics: "table_slot", availability: "current",
                    prerequisiteIds: [region.gate], exportLocator: `ExportResources.json#${path}.name`,
                    primarySources: [wikiSource(section.page, section.locator, `${rule}\n! ${region.location}\n${cell}`), tool],
                }, resolver.resolvePath(path));
            }
        }
    }
}

function appendLaboratoryGathering(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext): void {
    const title = "Albrecht's Laboratories";
    const labs = wikiSection(corpus, title, "Lead");
    const access = labs?.wikitext.split("\n").find(line => line === "Access to this tileset is available upon completion of [[Whispers in the Walls]].");
    if (!labs || !access) return;
    const ref = wikiSource(labs.page, labs.locator, access);
    const module = corpus?.getLuaModule("warframe_wiki", RESOURCES_DATA_PAGE);
    const records = corpus?.getParsedLuaModule<WikiResourceData>("warframe_wiki", RESOURCES_DATA_PAGE)?.Resources;
    if (!isPinnedWikiObservation(module, RESOURCES_DATA_PAGE) || !records) return;
    for (const label of ["Entrati Obols", "Necracoil", "Stela"]) {
        const item = records[label];
        if (item?.Name !== label || !item.InternalName) continue;
        const page = wikiSection(corpus, label, "Lead");
        const line = page?.wikitext.split("\n").find(line => line.startsWith(`{{Resource|${label}}}`) && line.includes(`[[${title}]]`));
        if (!page || !line) continue;
        const options = label === "Stela" ? [
            ["Murmur Fragments and Constructs", "occasionally acquired from {{Faction|The Murmur}} Fragments and Constructs (but not from Rogue Necramechs)", null],
            ["Murmur Sarcophage", "a guaranteed drop from Murmur Sarcophage containers", 1],
        ] as const : [["Enemy and container pickups", "can be acquired from enemies and", null]] as const;
        for (const [stage, proof, chance] of options) {
            if (!line.includes(proof)) continue;
            const locations = wikiSource(page.page, page.locator, line);
            appendWikiOccurrence(out, { section: "LaboratoryResourcePickups", sourceId: "data:openworld/deimos/entrati-lab",
                sourceLabel: title, sourceLocation: title, stage, rawReward: label, unwrappedPath: item.InternalName,
                chance, effectiveChance: chance, unknownQuantity: true, chanceSemantics: chance === 1 ? "deterministic" : "independent_roll",
                availability: "current", prerequisiteIds: [PR.WHISPERS_WALL], primarySources: [locations, ref],
            }, resolver.resolvePath(item.InternalName));
        }
    }
}

function appendArmatusCapillaryDrops(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext): void {
    const source = wikiSection(corpus, "Vessel Capillaries", "Acquisition");
    const module = corpus?.getLuaModule("warframe_wiki", MISSIONS_DATA_PAGE);
    if (!source || !isPinnedWikiObservation(module, MISSIONS_DATA_PAGE)) return;
    const mission = corpus?.getParsedLuaModule<WikiMissionData>("warframe_wiki", MISSIONS_DATA_PAGE)?.MissionDetails
        ?.find(m => m.InternalName === "SolNode721" && m.Name === "Armatus" && m.Planet === "Deimos" && m.Type === "Disruption"
            && m.Requirements === "Must have [[The Deadlock Protocol]] and [[Whispers in the Walls]] completed to access");
    const encounter = source.wikitext.split("\n").find(line => line.endsWith("that appear after activating a Conduit in Disruption; specifically in [[Armatus]], [[Deimos]].")
        && line.startsWith("*Dropped by "));
    if (!mission || !encounter) return;
    const node = wikiSource(module, `${MISSIONS_DATA_PAGE}#MissionDetails[SolNode721]`, JSON.stringify(mission));
    const rawReward = "Vessel Capillaries";
    const resolution = resolver.resolvePath("/Lotus/Types/Gameplay/EntratiLab/Resources/VesselCapillaries");
    for (const [, enemy] of encounter.matchAll(/\{\{E\|(Demolisher [^}|]+)\}\}/g)) {
        for (const [line, mode, low, high] of source.wikitext.matchAll(/^\*\*(Normal|\[\[The Steel Path\]\]): (\d+)-(\d+) \{\{Resource\|Vessel Capillaries\}\}$/gm)) {
            const steel = mode !== "Normal";
            appendWikiOccurrence(out, { section: "LaboratoryDemolisherDrops", sourceId: dataSourceId(["activity", "armatus", enemy!]),
                sourceLabel: `${enemy} (Armatus)`, sourceLocation: "Deimos", sourceNodeId: "data:node/deimos/armatus", gameMode: "Disruption",
                stage: "Defeat the Demolisher after activating a Conduit", sourceVariant: steel ? "Steel Path" : "Normal", rawReward,
                quantity: Number(low), quantityMax: Number(high), chance: null, effectiveChance: null, chanceSemantics: "independent_roll",
                availability: "current", prerequisiteIds: steel ? [PR.DEADLOCK_PROTOCOL, PR.WHISPERS_WALL, PR.ACTIVITY_STEEL_PATH]
                    : [PR.DEADLOCK_PROTOCOL, PR.WHISPERS_WALL], primarySources: [wikiSource(source.page, source.locator, `${encounter}\n${line}`), node],
            }, resolution);
        }
    }
}

function appendGargoyleCryPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportResources: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const operation = "Operation: Gargoyle's Cry";
    const event = wikiSection(corpus, operation, "Lead");
    const ended = event?.wikitext.split("\n").find(line => line === "{{EventOver}}");
    if (!event || !ended) return;
    const endRef = wikiSource(event.page, event.locator, ended);
    for (const [path, item] of Object.entries(exportResources)) {
        if (!/^\/Lotus\/Types\/Gameplay\/EntratiLab\/Resources\/EntratiEvent(?:CurseItem[ABC]|OctopedeItem)$/.test(path)) continue;
        const label = resolveDictString(item.name, dict);
        if (!label) continue;
        const page = wikiSection(corpus, label, "Acquisition");
        const lead = wikiSection(corpus, label, "Lead");
        if (!page || !lead?.wikitext.includes(`one of the event currencies of [[${operation}]]`)) continue;
        for (const line of page.wikitext.split("\n")) {
            const defeat = /^\* Defeating (?:any variants of )?\[\[(The Fragmented[^\]|]*)\]\](?: boss| \[\[superboss\]\]) in \[\[Effervo\]\], \[\[Deimos\]\] during the Operation; which will drop /.exec(line);
            if (!defeat) continue;
            const payout = /^(\d+)(?:-(\d+))? \{\{Resource\|(?:\{\{PAGENAME\}\}|Grotesque Splinter)\}\}(?:, or (\d+)(?:-(\d+))? on \[\[Steel Path\]\])?\.$/.exec(line.slice(defeat[0].length));
            if (!payout) continue;
            const win = wikiSource(page.page, page.locator, line);
            const modes = payout[3] ? [["Normal", payout[1], payout[2]], ["Steel Path", payout[3], payout[4]]] as const
                : [["Superboss", payout[1], payout[2]]] as const;
            for (const [mode, min, max] of modes) {
                appendWikiOccurrence(out, { section: "GargoyleCryBossPayouts", sourceId: "data:node/deimos/effervo", sourceLabel: operation,
                    sourceLocation: "Effervo, Deimos", stage: `Defeat ${defeat[1]}`, sourceVariant: mode, rawReward: label, unwrappedPath: path,
                    quantity: Number(min), quantityMax: Number(max ?? min), chance: 1, chanceSemantics: "deterministic",
                    archiveOnly: "ended_operation", availability: "historical", isEvent: true, exportLocator: `ExportResources.json#${path}.name`,
                    primarySources: [win, endRef],
                }, resolver.resolvePath(path));
            }
        }
    }
}

export function appendKinematicDateScenes(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportResources: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const section = wikiSection(corpus, "Kinemantik Instant Messenger", "Romance & Relationship > Chemistry > Dating");
    const condition = section?.wikitext.split("\n").find(line => line.startsWith('After reaching "Loved"')
        && line.includes("The romanced Devil's Triad member can also send up to 5 [[Captura]] Date Scenes per member"));
    const table = section?.wikitext.match(/^\{\|[^\n]*data-tableid="Dark Refactory Captura Date Scene Checklist"[^\n]*\n([\s\S]*?)^\|\}/m)?.[1];
    if (!condition || !section || !table) return;
    const byLabel = new Map<string, string | null>();
    for (const [path, data] of Object.entries(exportResources)) {
        if (!/^\/Lotus\/Types\/Items\/MiscItems\/PhotoboothTileDate(?:Lyon|Marie|Roathe)[A-Z]/.test(path)) continue;
        const label = resolveDictString(data.name, dict);
        if (label) byLabel.set(label, byLabel.has(label) ? null : path);
    }
    for (const [line, title, member] of table.matchAll(/^\|\s*data-rowid="((Lyon|Marie|Roathe)'s [^"\n]+ Date)"\s*\|.*$/gm)) {
        const path = byLabel.get(title!);
        if (!path || !line.endsWith(title!) || !path.startsWith(`/Lotus/Types/Items/MiscItems/PhotoboothTileDate${member}`)) continue;
        appendWikiOccurrence(out, { section: "KinematicDateScenes", sourceId: dataSourceId(["kim", "date scene", member!]),
            sourceLabel: `Kinemantik Instant Messenger — ${member}`, sourceLocation: "La Cathédrale", stage: "Loved",
            rawReward: title!, unwrappedPath: path, chance: null, effectiveChance: null, chanceSemantics: "independent_roll", availability: "current",
            exportLocator: `ExportResources.json#${path}.name`, primarySources: [wikiSource(section.page, section.locator, `${condition}\n${line}`)],
        }, resolver.resolvePath(path));
    }
}

export function appendKinematicGiftOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportResources: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const title = "Kinemantik Instant Messenger";
    const lead = wikiSection(corpus, title, "Lead");
    const profiles = wikiSection(corpus, title, "Romance & Relationship > KIM Profiles");
    const history = wikiSection(corpus, title, "Patch History");
    const access = lead?.wikitext.split("\n").find(line => line.endsWith("It is available after completing [[The Hex (Quest)|The Hex]] quest."));
    const shop = history?.wikitext.split("\n").find(line => line.includes("items from the DirectGiftz Shop"));
    if (!access || !shop || !lead || !profiles || !history) return;
    const confirmed = new Map<string, string>();
    for (const [line, label] of profiles.wikitext.matchAll(/^\*\s*'''(.+?)''' grants \d+ Chemistry\s*$/gm)) {
        confirmed.set(normKey(label!.replaceAll("™", "")), line.trim());
    }
    const entries = new Map<string, { path: string; rawReward: string } | null>();
    for (const [path, resource] of Object.entries(exportResources)) {
        if (!path.startsWith("/Lotus/Types/Gameplay/1999Wf/Gifts/")) continue;
        const rawReward = resolveDictString(resource.name, dict);
        if (!rawReward) continue;
        const key = normKey(rawReward);
        if (confirmed.has(key)) entries.set(key, entries.has(key) ? null : { path, rawReward });
    }
    const gate = wikiSource(lead.page, lead.locator, access);
    const storefront = wikiSource(history.page, history.locator, shop);
    for (const [key, item] of entries) {
        if (!item) continue;
        const { rawReward, path } = item;
        appendWikiOccurrence(out, { section: "KinematicGiftOffers", sourceId: "data:vendor/hollvania/directgiftz",
            sourceLabel: "DIRECTGIFTZ (Kinemantik Instant Messenger)", sourceLocation: "Pom-2", rawReward,
            unwrappedPath: path, exportLocator: `ExportResources.json#${path}.name`, chance: 1, chanceSemantics: "vendor_offer",
            availability: "current", costsDisposition: "unknown", prerequisiteIds: [PR.THE_HEX],
            primarySources: [wikiSource(profiles.page, profiles.locator, confirmed.get(key)!), storefront, gate],
        }, resolver.resolvePath(path));
    }
}

/** DE supplies the actual payout cells; the Wiki maps the published pools to research requirements. */
export function annotateTemporalArchimedea(occurrences: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    rows: readonly DeOfficialDropRowObservation[]): void {
    const lead = wikiSection(corpus, "Temporal Archimedea", "Lead");
    const rewards = wikiSection(corpus, "Temporal Archimedea", "Rewards");
    const gate = lead?.wikitext.split("\n").find(line => line.includes("requires completion of [[The Hex (Quest)|The Hex]] quest and being '''Rank 5 - Pizza Party'''"));
    const cadence = rewards?.wikitext.split("\n").find(line => line.includes("Each reward can only be earned '''once''' per week."));
    if (!lead || !rewards || !gate || !cadence) return;
    const byPool = new Map<string, { header: string; proof: PassBPrimarySourceRef }>();
    const rewardLines = rewards.wikitext.split("\n");
    for (const [published, wikiName, slot] of [["Silver", "Uncommon", "A"], ["Gold", "Rare", "B"], ["Legendary", "Legendary", "C"]]) {
        const lines = rewardLines.filter(line => new RegExp(`^\\*\\d+ Points(?: \\(Elite\\))?: .* ${wikiName} Reward Pool \\(${slot}\\)$`).test(line));
        const header = `Temporal Archimedea ${published} Rewards`;
        if (lines.length) byPool.set(dataSourceId(["transient", header]), { header,
            proof: wikiSource(rewards.page, rewards.locator, `${cadence}\n${lines.join("\n")}`) });
    }
    const byRow = new Map<string, DeOfficialDropRowObservation | null>();
    for (const row of rows) {
        if (row.section !== "Dynamic Location Rewards" || !row.sourceHeader.startsWith("Temporal Archimedea ") || row.rotationOrStage || row.sourceDropChanceText) continue;
        const key = JSON.stringify([row.sourceHeader, row.rawItemCell, row.chanceFraction]);
        byRow.set(key, byRow.has(key) ? null : row);
    }
    const access = wikiSource(lead.page, lead.locator, gate);
    for (const occ of occurrences) {
        if (occ.dataset !== "official_drop_tables" || occ.section !== "Transient" || occ.duplicateOfOccurrenceId) continue;
        const pool = byPool.get(occ.sourceId);
        const row = pool && byRow.get(JSON.stringify([pool.header, occ.rawReward, occ.chance]));
        if (!row || !pool) continue;
        occ.primarySources = [pool.proof, access];
        occ.publishedRows = [{ locator: row.locator, excerpt: `${row.section} | ${row.sourceHeader} | ${row.rawItemCell} — ${row.rarityAndChanceCell}` }];
        occ.availability = "rotating";
        occ.prerequisiteIds = [PR.THE_HEX, PR.SYNDICATE_HEX_RANK5];
    }
}

type PatchLogEntry = { name?: string; url?: string; additions?: string; fixes?: string; changes?: string };
type PinnedPatchLogs = { patchLogs: PatchLogEntry[]; sha256: string };

function readPinnedPatchLogs(repoRoot: string): PinnedPatchLogs | null {
    const rawPath = path.join(repoRoot, "external/warframe-patchlogs/raw/patchlogs.json");
    if (!existsSync(rawPath)) return null;
    const raw = readFileSync(rawPath);
    return {
        patchLogs: JSON.parse(raw.toString("utf8")) as PatchLogEntry[],
        sha256: sha256SourceText(raw),
    };
}

function appendTauPatchEntries(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus,
    resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">, catalogItems: readonly WfcdAllItemEntry[],
    patchLogs: readonly PatchLogEntry[], sha256: string): void {
    const official = corpus.getDePatchNotes().find(row => row.status === "ok" && row.slug === "45-0-0" && row.title === "Warframe: Update 45: Tau");
    const matching = patchLogs.filter(row => row.name === "Update 45: Tau" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    if (!official || matching.length !== 1 || !matching[0]?.fixes) return;
    const patch = { url: matching[0].url!, revision: `patch-notes/pc/${official.slug}`, sha256 };
    const lines = matching[0].fixes.split("\n");

    const wiki = wikiSection(corpus, "Fornax", "Lead");
    const access = wiki?.wikitext.split("\n").find(line => line === "Access to Fornax requires completion of the [[Tau (Quest)|Tau]] quest.");
    const resourceLine = wiki?.wikitext.split("\n").find(line => /^\|\s*resources\s*=/.test(line));
    const ruleIndex = lines.findIndex(line => line.startsWith("The following resources, with the exception of Chips and Hive-Drowned cores, are acquired in Fornax missions/bounties"));
    const labels = ruleIndex === -1 ? undefined : /^Image Description: Closeups of five Fornax resources\. From left to right: (.+)\.$/.exec(lines[ruleIndex + 1] ?? "")?.[1];
    const names = labels?.split(/, (?:and )?/);
    if (wiki && access && resourceLine && names?.length === 5 && new Set(names).size === names.length
        && names.every(name => resourceLine.includes(`{{Resource|${name}}}`))) {
        const patchSource = { ...patch, locator: "Update 45: Tau#Fornax Resources", excerpt: lines.slice(ruleIndex, ruleIndex + 2).join("\n") };
        const ref = wikiSource(wiki.page, wiki.locator, `${resourceLine}\n${access}`);
        for (const rawReward of names) {
            const { resolution } = resolver.resolveLabel(rawReward, { preferredNamespace: "items" });
            appendWikiOccurrence(out, { section: "FornaxResourcePickups", sourceId: "data:activity/fornax/gathering", sourceLabel: "Fornax missions and bounties",
                sourceLocation: "Fornax", rawReward, chance: null, effectiveChance: null, unknownQuantity: true,
                chanceSemantics: "independent_roll", availability: "current", prerequisiteIds: [PR.TAU_QUEST], patchSource,
                primarySources: [ref],
            }, resolution);
        }
    }

    const tau = wikiSection(corpus, "Tau (Quest)", "Walkthrough > Conclusion");
    const brysko = tau?.wikitext.split("\n").find(line => line.includes("The player receives the {{WF|Brysko}} Blueprint,"));
    const inbox = lines.findIndex(line => line.trim() === "Inbox Message Rewards:");
    if (tau && brysko && inbox >= 0 && lines[inbox + 1] === "Brysko’s Blueprint") {
        appendWikiOccurrence(out, { section: "QuestRewards", sourceId: "data:quest/tau", sourceLabel: "Quest: Tau",
            stage: "Quest completion inbox", rawReward: "Brysko Blueprint", chance: 1, chanceSemantics: "deterministic", availability: "current",
            patchSource: { ...patch, url: official.requestedUrl, locator: "Update 45: Tau#Inbox Message Rewards", excerpt: lines.slice(inbox, inbox + 2).join("\n") },
            primarySources: [wikiSource(tau.page, tau.locator, brysko)],
        }, resolver.resolvePath("/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoBlueprint"));
    }
    appendHexDateScenesFromPatch(out, corpus, catalogItems, resolver, patch, lines);
}

/** Extract Update 45 Fornax resource pickups and Hex KIM date scenes without catalog-wide Dagath/Nightwave scans. */
export function appendTauPatchAcquisition(out: IndependentOpportunityOccurrence[], repoRoot: string, corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">, catalogItems: readonly WfcdAllItemEntry[]): void {
    const pinned = corpus ? readPinnedPatchLogs(repoRoot) : null;
    if (!corpus || !pinned) return;
    appendTauPatchEntries(out, corpus, resolver, catalogItems, pinned.patchLogs, pinned.sha256);
}

function appendDagathsHollowFromPatch(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus,
    resolver: Pick<CatalogResolverContext, "resolvePath">, exportRecipes: Readonly<Record<string, ExportRecipeDef>>,
    lookupDisplayName: (id: string) => string | undefined, patchLogs: readonly PatchLogEntry[], sha256: string): void {
    const update = patchLogs.find(row => row.name === "Abyss of Dagath: Update 34" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    const hollow = wikiSection(corpus, "Research/Dagath's Hollow", "Lead");
    const unlocked = hollow?.wikitext.split("\n").find(line => line === "Unlike other Clan Dojo Lab, Dagath's Hollow research is already completed and can be replicated immediately following the room's construction.");
    if (!update?.url || !update.fixes || !hollow || !unlocked) return;
    const room = wikiSource(hollow.page, hollow.locator, unlocked);
    const lines = update.fixes.split("\n");
    const recipes = Object.entries(exportRecipes);
    const priceTitle = "Module:Blueprints/data";
    const priceModule = corpus.getLuaModule("warframe_wiki", priceTitle);
    const pinnedPrices = isPinnedWikiObservation(priceModule, priceTitle) ? priceModule : undefined;
    const prices = pinnedPrices ? corpus.getParsedLuaModule<Record<string, Record<string, {
        Name?: string; Result?: string; BPCost?: number; Credits?: number; Time?: number;
    }>>>("warframe_wiki", priceTitle) : null;
    for (const [result, label, group, wording] of [
        ["/Lotus/Powersuits/Dagath/Dagath", "Dagath", "Suits", "her Blueprints can be collected from the new “Dagath’s Hollow” Dojo Room"],
        ["/Lotus/Weapons/Tenno/Melee/Swords/TnDagathBladeWhip/TnDagathBladeWhip", "Dorrclave", "Blueprints", "Acquire Dorrclave’s Blueprints from the new Dagath’s Hollow Dojo Room"],
    ] as const) {
        const line = lines.find(text => text.includes(wording));
        const main = recipes.filter(([, recipe]) => recipe.resultType === result && recipe.excludeFromMarket === true);
        if (!line || main.length !== 1) continue;
        const deliverables = new Set<string>([result]);
        for (const { ItemType } of main[0]![1].ingredients ?? []) {
            if (ItemType?.startsWith("/Lotus/Types/Recipes/")) deliverables.add(ItemType);
        }
        const patchSource = { url: update.url, revision: "patch-notes/pc/34-0-0", sha256,
            locator: `Abyss of Dagath: Update 34#${label}`, excerpt: line };
        for (const [path, recipe] of recipes) {
            if (recipe.excludeFromMarket !== true || !recipe.resultType || !deliverables.has(recipe.resultType)
                || !path.startsWith("/Lotus/Types/Recipes/") || !path.endsWith("Blueprint")) continue;
            const resolution = resolver.resolvePath(path);
            const name = resolution.canonicalId && lookupDisplayName(resolution.canonicalId);
            if (!name?.endsWith(" Blueprint")) continue;
            const rawReward = name.startsWith(`${label} `) ? name : `${label} ${name}`;
            const resultLabel = rawReward.slice(0, -" Blueprint".length);
            const identity = prices?.[group]?.[resultLabel];
            const price = identity?.Name === rawReward && identity.Result === resultLabel
                && identity.Credits === recipe.buildPrice && identity.Time === recipe.buildTime ? identity.BPCost : undefined;
            const amount = price ?? recipe.creditsCost;
            if (amount === undefined || !Number.isSafeInteger(amount) || amount <= 0) continue;
            const priceRef = pinnedPrices && price !== undefined
                ? wikiSource(pinnedPrices, `${priceTitle}#${group}[${resultLabel}]`, JSON.stringify(identity))
                : undefined;
            appendWikiOccurrence(out, { section: "WikiClanResearch", sourceId: "data:dojo/dagaths-hollow", sourceLabel: "Dagath's Hollow",
                rawReward, unwrappedPath: path, chance: 1, chanceSemantics: "vendor_offer", availability: "current",
                costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount, consumed: true }],
                prerequisiteIds: [PR.CLAN_DOJO], ...(priceRef ? { exportLocator: `ExportRecipes.json#${path}.resultType` } : { exportRecipePricePath: path }),
                primarySources: priceRef ? [room, priceRef] : [room], patchSource,
            }, resolution);
        }
    }
}

export function appendDagathsHollowOffers(out: IndependentOpportunityOccurrence[], repoRoot: string, corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">, exportRecipes: Readonly<Record<string, ExportRecipeDef>>,
    lookupDisplayName: (id: string) => string | undefined): void {
    const pinned = corpus ? readPinnedPatchLogs(repoRoot) : null;
    if (corpus && pinned) appendDagathsHollowFromPatch(out, corpus, resolver, exportRecipes, lookupDisplayName, pinned.patchLogs, pinned.sha256);
}

function appendSisterHoundBlueprintsFromPatch(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus,
    resolver: CatalogResolverContext, exportRecipes: Readonly<Record<string, ExportRecipeDef>>,
    patchLogs: readonly PatchLogEntry[], sha256: string): void {
    const hounds = wikiSection(corpus, "Hound (Companion)", "Lead");
    const houndRoll = hounds?.wikitext.split("\n").find(line => line.includes("Vanquished Sisters are also guaranteed to drop one random Hound component blueprint"));
    const u305 = patchLogs.find(row => row.name === "Update 30.5: Sisters of Parvos" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    const patchQuote = u305?.changes?.split("\n").find(line => line.startsWith("Hound Component Blueprints are tradeable."));
    if (hounds && houndRoll && u305?.url && patchQuote) {
        const partGroups: Record<string, readonly [title: string, form: string]> = {
            Head: ["Model", "Hound"], Body: ["Core (Component)", "Core"],
            Legs: ["Bracket", "Bracket"], Tail: ["Stabilizer (Component)", "Stabilizer"],
        };
        for (const [path, recipe] of Object.entries(exportRecipes)) {
            const family = /^\/Lotus\/Types\/Recipes\/ZanukaPetParts\/ZanukaPetPart(Body|Head|Legs|Tail)[ABC]Blueprint$/.exec(path)?.[1];
            if (!family || recipe.num !== 1 || !recipe.resultType?.startsWith("/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/")) continue;
            const resolution = resolver.resolvePath(path);
            const label = resolution.canonicalId && resolver.catalog.recordsById[resolution.canonicalId as CatalogId]?.displayName;
            if (!label?.endsWith(" Blueprint")) continue;
            const [title, form] = partGroups[family]!;
            const name = label.slice(0, -` ${form} Blueprint`.length);
            if (label !== `${name} ${form} Blueprint`) continue;
            const part = wikiSection(corpus, title, `Hound Types > ${name}`);
            const cell = part?.wikitext.split("\n").find(line => line.startsWith(`The '''${name}''' blueprint can be earned by `)
                && /(?:vanquishing|killing)\b/.test(line) && line.includes("[[Sisters of Parvos"));
            if (!part || !cell) continue;
            appendWikiOccurrence(out, { section: "SisterHoundBlueprints", sourceId: "data:lich/tenet", sourceLabel: "Sisters of Parvos",
                rawReward: label, unwrappedPath: path, stage: "Vanquish the Sister", chance: null, effectiveChance: null,
                chanceSemantics: "table_slot", availability: "current", prerequisiteIds: [PR.ACTIVITY_SISTER_PARVOS],
                exportLocator: `ExportRecipes.json#${path}.resultType`,
                patchSource: { url: u305.url, revision: "patch-notes/pc/30-5-0", sha256, locator: "Update 30.5: Sisters of Parvos#Hound Component Blueprints", excerpt: patchQuote },
                primarySources: [wikiSource(hounds.page, hounds.locator, houndRoll), wikiSource(part.page, part.locator, cell)],
            }, resolution);
        }
    }
}

function appendSisterHoundBlueprints(out: IndependentOpportunityOccurrence[], repoRoot: string, corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext, exportRecipes: Readonly<Record<string, ExportRecipeDef>>): void {
    const pinned = corpus ? readPinnedPatchLogs(repoRoot) : null;
    if (corpus && pinned) appendSisterHoundBlueprintsFromPatch(out, corpus, resolver, exportRecipes, pinned.patchLogs, pinned.sha256);
}

function readPinnedMelicaClassroomSceneRow(corpus: OnlineAcquisitionCorpus | null, rawReward: string,
    resolver: CatalogResolverContext): { cost: OccurrenceCost; source: PassBPrimarySourceRef } | undefined {
    const section = wikiSection(corpus, "Cephalon Melica", "Classroom Supplies");
    if (!section) return undefined;
    let match: { amount: number; row: string } | undefined;
    for (const [row, label, price] of section.wikitext.matchAll(/^\{\{OfferingsBox\|[^|\r\n]+\|Captura\|([^|\r\n]+)\|Entropic Kuva\|([1-9]\d*)\}\}\r?$/gm)) {
        if (label!.replaceAll("’", "'") !== rawReward) continue;
        if (match) return undefined; // Different listings must not choose a price for each other.
        const amount = Number(price);
        if (!Number.isSafeInteger(amount)) return undefined;
        match = { amount, row: row.trim() };
    }
    if (!match) return undefined;
    const cost = parsedItemCost(resolver, "Entropic Kuva", match.amount);
    return cost ? { cost, source: wikiSource(section.page, section.locator, match.row) } : undefined;
}

function readPinnedMelicaAccessGate(corpus: OnlineAcquisitionCorpus | null): PassBPrimarySourceRef | undefined {
    const narin = wikiSection(corpus, "Narin/Main", "Lead");
    const narinOffers = narin?.wikitext.match(/^Alternatively, they can be purchased from \[\[Cephalon Melica\]\] on \[\[Yuvan Peak\]\], or near the entrance of the \[\[Chrysalith\]\], for \{\{Resource\|Entropic Kuva\}\}, .+, (\d+) for the each component blueprint and (\d+) for the warframe blueprint, (\d+) in total\. Access to \[\[Cephalon Melica\]\]'s wares requires the completion of \[\[Angels of the Zariman\]\] and \[\[Whispers in the Walls\]\]\./m);
    return narin && narinOffers ? wikiSource(narin.page, narin.locator, narinOffers[0]) : undefined;
}

function appendPatchDocumentedPayouts(out: IndependentOpportunityOccurrence[], resolver: CatalogResolverContext,
    patchLogs: readonly PatchLogEntry[], sha256: string, exportWeapons: Readonly<Record<string, PublicExportMarketRecord>>,
    dict: Readonly<Record<string, string>>, corpus: OnlineAcquisitionCorpus | null = null): void {
    const deimos = patchLogs.find(row => row.name === "Heart of Deimos: Update 29" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    const rescue = deimos?.fixes?.split("\n").find(line => line.startsWith("First you must tranq and capture a Vulpaphyla or Presadite in a wounded state")
        && line.includes("The captured Vulpaphyla or Presadite is then transported to the Necralisk."));
    if (deimos?.url && rescue) {
        for (const [path, row] of Object.entries(exportWeapons)) {
            if (!/^\/Lotus\/Types\/Items\/Deimos\/WoundedInfested(?:Critter|Predator)(?:Common|Uncommon|Rare)RewardItem$/.test(path)
                || !/^\/Lotus\/Types\/Items\/Conservation\/(?:Critter|Predator)WoundedAnimalRewardItem$/.test(row.parentName ?? "")) continue;
            const name = resolveDictString(row.name, dict);
            if (!name) continue;
            appendWikiOccurrence(out, { section: "CambionWoundedCaptures", sourceId: "data:activity/deimos/conservation", sourceLabel: "Cambion Drift Conservation",
                sourceLocation: "Cambion Drift", stage: "Capture the wounded animal", rawReward: `Weakened ${name}`, unwrappedPath: path,
                chance: 1, chanceSemantics: "deterministic", prerequisiteIds: [PR.HEART_OF_DEIMOS], exportLocator: `ExportWeapons.json#${path}.parentName`,
                patchSource: { url: deimos.url, revision: "patch-notes/pc/29-0-0", sha256, locator: `${deimos.name}#Revivification`, excerpt: rescue },
            }, resolver.resolvePath(path));
        }
    }
    const coda = patchLogs.find(row => row.name === "Update 38.5: Techrot Encore" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    const codaRewards = coda?.changes?.match(/^(Each Technocyte Coda will reward one item from each of the following two reward pools after Vanquishing\/Converting\.[^\n]*)\n[\s\S]*?^(Coda Dance Emotes\n[^\n]+\n[^\n]+\n[^\n]+\n[^\n]+\n[^\n]+\nTechnocyte Coda Stadium Scene)$/m);
    if (coda?.url && codaRewards) {
        appendWikiOccurrence(out, { section: "AdversaryBonusPayouts", sourceId: "data:lich/infested-coda", sourceLabel: "Technocyte Coda",
            sourceLocation: "Technocyte Coda Stadium", stage: "Post-extraction inbox after vanquishing or converting",
            rawReward: "Technocyte Coda Stadium Scene", chance: null, chanceSemantics: "table_slot",
            prerequisiteIds: [PR.ACTIVITY_TECHNOCYTE_CODA], patchSource: { url: coda.url, revision: "patch-notes/pc/38-5-0", sha256,
                locator: `${coda.name}#Technocyte Coda Rewards`, excerpt: `${codaRewards[1]}\n${codaRewards[2]}` },
        }, resolver.resolvePath("/Lotus/Types/Items/PhotoBooth/PhotoboothTileRJLasXStadiumBossArena"));
    }
    const melicaGate = readPinnedMelicaAccessGate(corpus);
    const emitMelicaScene = (rawReward: string, path: string,
        patchSource: NonNullable<IndependentOpportunityOccurrence["patchSource"]>) => {
        const classroomRow = readPinnedMelicaClassroomSceneRow(corpus, rawReward, resolver);
        const primarySources = [...(classroomRow ? [classroomRow.source] : []), ...(melicaGate ? [melicaGate] : [])];
        appendWikiOccurrence(out, { section: "MelicaSceneOffers", sourceId: "data:vendor/zariman/cephalon-melica", sourceLabel: "Cephalon Melica",
            sourceLocation: "Yuvan Peak, Earth or Chrysalith, Zariman Ten Zero", sourceVariant: "Classroom Supplies", rawReward,
            chance: 1, chanceSemantics: "vendor_offer", availability: "current",
            ...(classroomRow ? { costsDisposition: "known" as const, costs: [classroomRow.cost] }
                : { costsDisposition: "unknown" as const, unknownQuantity: true as const }),
            prerequisiteIds: [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL], patchSource,
            ...(primarySources.length ? { primarySources } : {}),
        }, resolver.resolvePath(path));
    };
    const n = patchLogs.find(row => row.name === "Update 44: Iceblade of Narin" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    const supplies = n?.fixes?.match(/^You may chat with Cephalon Melica at either Yuvan Peak or in the Chrysalith [^\n]+Classroom Supplies and see what she offers:\n[\s\S]*?^New Captura Scenes:\nMelica’s Laboratory Scene\nYuvan Peak Scene$/m)?.[0];
    if (n?.url && supplies) {
        const u44Patch = { url: n.url, revision: "patch-notes/pc/44-0-0", sha256,
            locator: `${n.name}#New Vendor: Cephalon Melica`, excerpt: supplies };
        emitMelicaScene("Melica's Laboratory Scene", "/Lotus/Types/Items/PhotoBooth/Zariman/PhotoboothTileZarMelicaLab", u44Patch);
        emitMelicaScene("Yuvan Peak Scene", "/Lotus/Types/Items/MiscItems/PhotoboothTileTWWMountainPeakHub", u44Patch);
    }
    const icebind = patchLogs.find(row => row.name === "Update 44.1.0: Iceblade of Narin: The Icebind" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    const glacial = icebind?.additions?.match(/^Added the following items to Cephalon Melica[’']s Classroom Supplies:\r?\nGlacial Laboratory Captura Scene$/m)?.[0];
    if (icebind?.url && glacial) {
        emitMelicaScene("Glacial Laboratory Scene", "/Lotus/Types/Items/PhotoBooth/Zariman/PhotoboothTileZarMelicaLabTreasureRoom", {
            url: icebind.url, revision: "patch-notes/pc/44-1-0", sha256,
            locator: `${icebind.name}#Classroom Supplies`, excerpt: glacial,
        });
    }
    const u40 = patchLogs.find(row => row.name === "Update 40: The Vallis Undermind" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    if (!u40?.url) return;
    const stock = u40.additions?.match(/^Grandmother in the Necralisk:\s*\nVitrific Outcrop Decoration and Orokin Tree Planter$/m)?.[0];
    if (stock) {
        for (const rawReward of ["Vitrific Outcrop Decoration", "Orokin Tree Planter"]) {
            appendWikiOccurrence(out, { section: "GrandmotherDocumentedOffers", sourceId: "data:vendor/deimos/grandmother", sourceLabel: "Grandmother",
                sourceLocation: "Necralisk", rawReward, chance: 1, chanceSemantics: "vendor_offer", costsDisposition: "unknown", unknownQuantity: true,
                prerequisiteIds: [PR.HEART_OF_DEIMOS], patchSource: { url: u40.url, revision: "patch-notes/pc/40-0-0", sha256,
                    locator: `${u40.name}#Decoration Vendors`, excerpt: stock },
            }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
        }
    }
    const shrine = u40.additions?.split("\n").find(line => line.includes("Five Fates Captura Scene to Koumei’s Fate Pearls offerings."));
    if (shrine) {
        appendWikiOccurrence(out, { section: "KoumeiDocumentedOffers", sourceId: "data:vendor/cetus/koumei-shrine", sourceLabel: "Koumei's Shrine",
            sourceLocation: "Cetus", rawReward: "Five Fates Scene", chance: 1, chanceSemantics: "vendor_offer", costsDisposition: "unknown", unknownQuantity: true,
            prerequisiteIds: [PR.HUB_CETUS], patchSource: { url: u40.url, revision: "patch-notes/pc/40-0-0", sha256,
                locator: `${u40.name}#Captura Scenes`, excerpt: shrine.trim() },
        }, resolver.resolvePath("/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothFiveFates"));
    }
}

function appendClanMembershipRewards(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>, resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const clanKey = wikiSection(corpus, "Clan Key", "Acquisition");
    const grant = clanKey?.wikitext.split("\n").find(line => line.startsWith("Upon starting or joining a [[Clan]], the blueprint for the Clan Key will be automatically added to the player's inventory"));
    const keyPath = "/Lotus/Types/Keys/DojoKeyBlueprint";
    if (clanKey && grant && exportRecipes[keyPath]?.resultType === "/Lotus/Types/Keys/DojoKey") {
        appendWikiOccurrence(out, { section: "ClanMembershipRewards", sourceId: "data:clan/join", sourceLabel: "Join or start a clan",
            rawReward: "Clan Key Blueprint", unwrappedPath: keyPath, chance: 1, chanceSemantics: "deterministic",
            availability: "current", exportLocator: `ExportRecipes.json#${keyPath}.resultType`, primarySources: [wikiSource(clanKey.page, clanKey.locator, grant)],
        }, resolver.resolvePath(keyPath));
    }
}

function appendOfficialPatchAcquisition(out: IndependentOpportunityOccurrence[], pinned: PinnedPatchLogs | null, corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext, catalogItems: readonly WfcdAllItemEntry[], exportRecipes: Readonly<Record<string, ExportRecipeDef>>,
    exportWeapons: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>): void {
    if (!corpus || !pinned) return;
    const { patchLogs, sha256 } = pinned;
    const notes = corpus.getDePatchNotes();
    appendPatchDocumentedPayouts(out, resolver, patchLogs, sha256, exportWeapons, dict, corpus);
    appendSisterHoundBlueprintsFromPatch(out, corpus, resolver, exportRecipes, patchLogs, sha256);
    const lookupDisplayName = (id: string) => resolver.catalog.recordsById[id as CatalogId]?.displayName;
    appendDagathsHollowFromPatch(out, corpus, resolver, exportRecipes, lookupDisplayName, patchLogs, sha256);
    appendClanMembershipRewards(out, corpus, exportRecipes, resolver);
    const permanent = patchLogs.filter(row => row.name === "Update 43.5: Amir's Shockwave" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    const note = notes.find(row => row.status === "ok" && row.slug === "43-5-0");
    const craft = wikiSection(corpus, "Nightwave (Landing Craft)", "Acquisition");
    const stock = permanent.length === 1 && permanent[0]?.changes?.split("\n").find(line => line.includes("permanent store resources")
        && line.includes("blueprints (Nightwave Landing Craft & Vauban)"));
    const offer = craft?.wikitext.match(/^The main blueprint and all component blueprints can be purchased from \[\[Nightwave#Cred_Offerings\|Nightwave Cred Offerings\]\] for \{\{Nc\|(\d+)\}\} each\.$/m);
    if (note && stock && craft && offer) {
        const patchSource = { url: permanent[0]!.url!, revision: `patch-notes/pc/${note.slug}`, sha256,
            locator: "Update 43.5: Amir's Shockwave#Cred Offerings Store", excerpt: stock };
        const ref = wikiSource(craft.page, craft.locator, offer[0]);
        const prefix = "/Lotus/Types/Recipes/LandingCraftRecipes/NightwaveShip/NoraShip";
        for (const part of ["", "Avionics", "Engines", "Fuselage"]) {
            const path = `${prefix}${part}Blueprint`;
            const expectedResult = part ? `${prefix}${part}Component` : "/Lotus/Types/Items/Ships/NoraShip";
            if (exportRecipes[path]?.resultType !== expectedResult || (part && !craft.wikitext.includes(`|${part.toLowerCase()}build1`))) continue;
            appendWikiOccurrence(out, { section: "NightwaveCraftOfferings", sourceId: "data:nightwave/cred-offerings", sourceLabel: "Nightwave Cred Offerings",
                rawReward: `Nightwave${part ? ` ${part}` : ""} Blueprint`, unwrappedPath: path, chance: 1, chanceSemantics: "vendor_offer",
                availability: "current", prerequisiteIds: [PR.ACTIVITY_NIGHTWAVE],
                costs: [{ kind: "currency", currencyOrItemId: "currency:nightwave-cred", rawLabel: "Nightwave Cred", amount: Number(offer[1]), consumed: true }],
                exportLocator: `ExportRecipes.json#${path}.resultType`, patchSource, primarySources: [ref],
            }, resolver.resolvePath(path));
        }
    }
    appendTauPatchEntries(out, corpus, resolver, catalogItems, patchLogs, sha256);
}

/** Parse the Hex date cadence from an already verified DE Update 45 snapshot. */
export function appendHexDateScenesFromPatch(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    catalogItems: readonly WfcdAllItemEntry[], resolver: Pick<CatalogResolverContext, "resolvePath">,
    patch: { url: string; revision: string; sha256: string }, lines: readonly string[]): void {
    const captura = wikiSection(corpus, "Captura", "Patch History");
    const marker = ";THE HEX CAPTURA SCENE DATES";
    const dateGateIndex = lines.findIndex(line => line.startsWith("Once you have reached Loved (Rank 7 in the KIM) with your Protoframe from The Hex, they will send you a Captura Date Scene to your inbox every week."));
    const count = dateGateIndex < 0 ? undefined : /^Each member of The Hex has five Dates that will be sent to you in the weekly inbox\./.exec(lines[dateGateIndex + 1] ?? "");
    if (!captura || !captura.wikitext.split("\n").includes(marker) || !count) return;
    const groups = new Map<string, Map<string, string>>();
    for (const { uniqueName, name, codexSecret, description } of catalogItems) {
        const member = /^\/Lotus\/Types\/Items\/MiscItems\/CapturaDates\/Hex\/PhotoboothTileDate(Amir|Aoi|Arthur|Eleanor|Lettie|Quincy)[A-Z]/.exec(uniqueName ?? "")?.[1];
        if (!member || !uniqueName || codexSecret !== false || !name?.startsWith(`${member}'s `) || !name.endsWith(" Date")
            || description !== `Relive the memory of a date with ${member}.`) continue;
        const group = groups.get(member) ?? new Map<string, string>();
        group.set(uniqueName, name);
        groups.set(member, group);
    }
    const patchSource = { ...patch, locator: "Update 45: Tau#The Hex Captura Scene Dates", excerpt: lines.slice(dateGateIndex, dateGateIndex + 2).join("\n") };
    const ref = wikiSource(captura.page, captura.locator, marker);
    for (const [member, scenes] of groups) {
        if (scenes.size !== 5 || new Set(scenes.values()).size !== 5) continue;
        for (const [itemPath, rawReward] of scenes) {
            appendWikiOccurrence(out, { section: "KinematicDateScenes", sourceId: dataSourceId(["kim", "date scene", member]),
                sourceLabel: `Kinemantik Instant Messenger — ${member}`, sourceLocation: "Höllvania", stage: "Loved",
                availabilityWindow: "One inbox scene per week", rawReward, unwrappedPath: itemPath,
                chance: null, effectiveChance: null, chanceSemantics: "independent_roll", availability: "current", prerequisiteIds: [PR.THE_HEX],
                patchSource, primarySources: [ref],
            }, resolver.resolvePath(itemPath));
        }
    }
}

export function appendSigmaRailjackArmaments(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportRailjackWeapons: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>,
    resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">): void {
    const overview = wikiSection(corpus, "Railjack/Armaments", "Lead");
    const dryDock = wikiSection(corpus, "Research/Dry Dock", "Lead");
    const rule = overview?.wikitext.split("\n").find(line => line.startsWith("'''Sigma''' versions of armaments can be [[Research/Dry Dock|researched and purchased]]")
        && line.includes("These have no build time once all the resources needed to build them are contributed."));
    if (!overview || !dryDock || !rule) return;
    const overviewRef = wikiSource(overview.page, overview.locator, rule);
    const resourceModule = corpus?.getLuaModule("warframe_wiki", RESOURCES_DATA_PAGE);
    const pinnedResources = isPinnedWikiObservation(resourceModule, RESOURCES_DATA_PAGE) ? resourceModule : undefined;
    const resources = pinnedResources ? corpus?.getParsedLuaModule<WikiResourceData>("warframe_wiki", RESOURCES_DATA_PAGE)?.Resources : undefined;
    const equipment = new Map<string, string | null>();
    for (const [path, row] of Object.entries(exportRailjackWeapons)) {
        if (!path.startsWith("/Lotus/Weapons/CrewShip/") || row.productCategory !== "CrewShipWeapons") continue;
        const label = resolveDictString(row.name, dict);
        if (label) {
            const key = normKey(label);
            equipment.set(key, equipment.has(key) ? null : path);
        }
    }
    const techTree = new Map<string, string>();
    for (const [line, label] of dryDock.wikitext.matchAll(/^\*{1,3} \{\{Weapon\|([^|}\n]+ Mk I{1,3})\}\}$/gm)) {
        if (equipment.get(normKey(label!))) techTree.set(normKey(label!), line);
    }
    const weaponPages = new Set([...techTree.keys()].map(label => label.replace(/ mk i{1,3}$/, "")));
    for (const [key, path] of equipment) {
        if (!path) continue;
        const parsed = /^(.+?) mk (i{1,3})$/.exec(key);
        if (parsed ? !techTree.has(key) : !weaponPages.has(key)) continue;
        const label = resolveDictString(exportRailjackWeapons[path]?.name, dict)!;
        const title = parsed ? label.replace(/ Mk I{1,3}$/i, "") : label;
        const page = wikiSection(corpus, title, "Acquisition");
        if (!page) continue;
        if (!parsed) {
            const starter = page.wikitext.split("\n").find(line => line === `The base '''${label}''' is included in the Railjack's initial loadout after it has been repaired in the [[Rising Tide]] quest. It cannot be scrapped, and additional copies cannot be built.`);
            if (starter) {
                appendWikiOccurrence(out, { section: "RailjackQuestArmaments", sourceId: "data:quest/rising-tide", sourceLabel: "Rising Tide",
                    stage: "Railjack's initial loadout", rawReward: label, unwrappedPath: path, chance: 1, chanceSemantics: "deterministic",
                    availability: "current", exportLocator: `ExportRailjackWeapons.json#${path}.name`,
                    primarySources: [wikiSource(page.page, page.locator, starter)],
                }, resolver.resolvePath(path));
                continue;
            }
        }
        const sections = page.wikitext.matchAll(/^([^\n]+)\n\{\{BuildRequire\n([\s\S]+?)^\}\}/gm);
        for (const [excerpt, text, build] of sections) {
            const opening = parsed
                ? /^The '''([^']+)''' is researched in the \[\[Clan Dojo\]\]'s Dry Dock\.$/.exec(text)
                : /^The base '''([^']+)''' blueprint is unlocked by default in the \[\[Clan Dojo\]\]'s Dry Dock\.$/.exec(text);
            if (!opening || normKey(opening[1]!) !== key) continue;
            const fields = new Map([...build.matchAll(/^\|([a-z0-9]+)[ \t]*=([^\n]*)$/gm)].map(([, field, value]) => [field!, value!.trim()]));
            const credits = fields.get("buildcredits");
            // The pinned overview explicitly says all Sigma installations are instant.
            const buildtime = fields.get("buildtime");
            if ((buildtime && buildtime !== "0") || !credits || !/^\d[\d,]*$/.test(credits)) continue;
            const amount = Number(credits.replaceAll(",", ""));
            const costs: OccurrenceCost[] = amount > 0 ? [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount, consumed: true }] : [];
            const identityProofs: PassBPrimarySourceRef[] = [];
            for (let i = 1; i <= 4; i++) {
                const item = fields.get(`build${i}`);
                if (!item) continue;
                const qty = Number(fields.get(`build${i}amount`)?.replaceAll(",", ""));
                let price = parsedItemCost(resolver, item, qty);
                if (!price && pinnedResources && Number.isSafeInteger(qty) && qty > 0) {
                    // A map node and an install material can have the same display name (Isos).
                    const resource = resources?.[item];
                    if (resource?.Name === item && resource.Type === "Resource" && resource.InternalName?.startsWith("/Lotus/Types/Items/RailjackMiscItems/")) {
                        const { canonicalId } = resolver.resolvePath(resource.InternalName);
                        if (canonicalId) {
                            price = { kind: "item", currencyOrItemId: canonicalId, rawLabel: item, amount: qty, consumed: true };
                            identityProofs.push(wikiSource(pinnedResources, `${RESOURCES_DATA_PAGE}#Resources[${item}].InternalName`));
                        }
                    }
                }
                if (!price) { costs.length = 0; break; }
                costs.push(price);
            }
            if (costs.length === 0) continue;
            const tree = techTree.get(key);
            appendWikiOccurrence(out, { section: "SigmaRailjackArmaments", sourceId: "data:dojo/dry-dock", sourceLabel: "Clan Dojo Dry Dock",
                sourceLocation: "Dry Dock", sourceVariant: "Sigma", rawReward: label, unwrappedPath: path, chance: 1, chanceSemantics: "vendor_offer",
                availability: "current", costs, exportLocator: `ExportRailjackWeapons.json#${path}.name`, primarySources: [
                    wikiSource(page.page, page.locator, excerpt), overviewRef, ...(tree ? [wikiSource(dryDock.page, dryDock.locator, tree)] : []), ...identityProofs,
                ],
            }, resolver.resolvePath(path));
            break;
        }
    }
}

/** The duration belongs to the payout, not to the number of booster items rolled. */
function annotateCircuitBoosterRewards(occurrences: readonly IndependentOpportunityOccurrence[], rows: readonly DeOfficialDropRowObservation[],
    corpus: OnlineAcquisitionCorpus | null, resolver: CatalogResolverContext): void {
    const circuit = wikiSection(corpus, "The Circuit", "Rewards > Tiers and Weekly Rewards > The Steel Path Circuit");
    const duration = circuit?.wikitext.split("\n").find(line => line === "*3-day Booster");
    if (!circuit || !duration) return;
    const found = new Map<string, DeOfficialDropRowObservation | null>();
    for (const row of rows) {
        const tier = /^Duviri\/Endless: Tier (\d+) \(Hard\)$/.exec(row.sourceHeader)?.[1];
        if (row.section !== "Missions" || !tier || !/^3 Day (?:Affinity|Resource Drop Chance|Mod Drop Chance) Booster$/.test(row.rawItemCell)) continue;
        const key = JSON.stringify([tier, row.rawItemCell, row.chanceFraction]);
        found.set(key, found.has(key) ? null : row);
    }
    for (const occ of occurrences) {
        if (occ.section !== "Missions" || occ.gameMode !== "Hard" || occ.canonicalId || occ.duplicateOfOccurrenceId) continue;
        const tier = /^data:node\/duviri\/endless-tier-(\d+)(?:-hard)?$/.exec(occ.sourceId)?.[1];
        if (!tier) continue;
        const row = found.get(JSON.stringify([tier, occ.rawReward, occ.chance]));
        if (!row) continue;
        const label = row.rawItemCell.slice("3 Day ".length);
        const path = `/Lotus/Types/Boosters/${label.replaceAll(" ", "")}`;
        const resolution = resolver.resolvePath(path);
        if (resolution.resolutionStatus !== "resolved_exact" || resolution.canonicalId !== `items:${path}`) continue;
        delete occ.unmatchedReason;
        Object.assign(occ, resolution, { sourceLabel: row.sourceHeader, rewardDurationSeconds: 3 * 24 * 60 * 60,
            unwrappedPath: path, prerequisiteIds: [PR.ACTIVITY_CIRCUIT_STEEL_PATH],
            publishedRows: [{ locator: row.locator, excerpt: `${row.sourceHeader} | ${row.rawItemCell} — ${row.rarityAndChanceCell}` }],
            primarySources: [wikiSource(circuit.page, circuit.locator, duration)],
        });
    }
}

/** A duration describes a booster effect; a pool's printed percent is not its activation chance. */
function annotateDynamicBoosters(occurrences: readonly IndependentOpportunityOccurrence[], rows: readonly DeOfficialDropRowObservation[],
    corpus: OnlineAcquisitionCorpus | null, resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const scopes = [
        { title: "The Icebind", heading: "Rewards > Frozen Chests", header: "The Icebind: Frozen Chests",
            sourceId: "data:transient/the-icebind-frozen-chests", rotation: "A" },
        { title: "The Descendia", heading: "Rewards", header: "The Descendia: Uncommon Rewards (Steel Path)",
            sourceId: "data:transient/the-descendia-uncommon-rewards-steel-path", stage: "Infernums 4 and 11" },
    ];
    for (const scope of scopes) {
        const page = wikiSection(corpus, scope.title, scope.heading);
        if (!page) continue;
        for (const [line, days, label] of page.wikitext.matchAll(/^\*+[ \t]*(\d+) Day \{\{Resource\|([^|}]+ Booster)\}\}$/gm)) {
            const effect = TIMED_BOOSTER_EFFECTS.find(value => value.label === label);
            if (!effect || !Number.isSafeInteger(Number(days)) || Number(days) <= 0) continue;
            const rawReward = `${days} Day ${label}`;
            const printed = rows.filter(row => row.section === "Dynamic Location Rewards" && row.sourceHeader === scope.header
                && row.rawItemCell === rawReward && row.chanceFraction !== null
                && (row.rotationOrStage ?? undefined) === (scope.rotation ? `Rotation ${scope.rotation}` : undefined));
            if (printed.length !== 1) continue;
            const row = printed[0]!;
            const candidates = occurrences.filter(occ => occ.dataset === "official_drop_tables" && occ.section === "Transient"
                && occ.sourceId === scope.sourceId && occ.rawReward === row.rawItemCell && occ.chance === row.chanceFraction && occ.rotation === scope.rotation
                && !occ.duplicateOfOccurrenceId && !occ.canonicalId);
            const resolution = resolver.resolvePath(effect.path);
            if (candidates.length !== 1 || resolution.canonicalId !== `items:${effect.path}` || resolution.resolutionStatus !== "resolved_exact") continue;
            const occ = candidates[0]!;
            delete occ.unmatchedReason;
            Object.assign(occ, resolution, { sourceLabel: row.sourceHeader, stage: scope.stage, availability: "rotating",
                unwrappedPath: effect.path, rewardDurationSeconds: Number(days) * 86400,
                publishedRows: [{ locator: row.locator, excerpt: `${row.sourceHeader} | ${row.rawItemCell} — ${row.rarityAndChanceCell}` }],
                primarySources: [wikiSource(page.page, page.locator, line)],
            });
        }
    }
}

export function readDescendiaBossDeck(rows: readonly DeOfficialDropRowObservation[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel">): IndependentOpportunityOccurrence[] {
    const rewards = wikiSection(corpus, "The Descendia", "Rewards");
    const rule = rewards?.wikitext.split("\n").find(line => line.startsWith("Infernum 21 is guaranteed to drop a {{WF|Uriel}} component")
        && line.includes("Vinquibus (Primary)") && line.includes("blueprint/component") && line.includes("fight Roathe for the parts"));
    if (!rewards || !rule) return [];
    const header = "The Descendia: Roathe";
    const sourceId = "data:transient/the-descendia-roathe";
    const slots = rows.filter(row => row.section === "Dynamic Location Rewards" && row.sourceHeader === header && !row.rotationOrStage);
    if (!slots.length || slots.some(row => !(row.chanceFraction !== null && row.chanceFraction > 0 && row.chanceFraction <= 1))
        || new Set(slots.map(row => row.rawItemCell)).size !== slots.length || Math.abs(slots.reduce((sum, row) => sum + row.chanceFraction!, 0) - 1) > .001) return [];
    const proof = wikiSource(rewards.page, rewards.locator, rule);
    return slots.map(row => {
        const { parsed, resolution } = resolver.resolveLabel(row.rawItemCell, { sourceKey: sourceId, preferredNamespace: "items" });
        return { ...resolution, occurrenceId: `official:${row.locator}`, dataset: "official_drop_tables", section: "Transient", rawSection: row.section,
            rowIndex: row.rowIndex, sourceId, sourceLabel: header, sourceLocation: "The Descendia (Dark Refractory)", gameMode: "The Descendia",
            stage: "Defeat Roathe on Infernium 21", rawReward: row.rawItemCell, parsed, chance: row.chanceFraction, chanceSemantics: "table_slot",
            availability: "current", isEvent: false, poolKey: header, slotIndex: 0, slotCount: 1, prerequisiteIds: [PR.THE_OLD_PEACE],
            primarySources: [proof], publishedRows: [{ locator: row.locator, excerpt: `${header} | ${row.rawItemCell} — ${row.rarityAndChanceCell}` }],
        };
    });
}

const DE_QUOTED_SOURCE_PREFIX: Readonly<Record<string, readonly string[]>> = {
    "Cetus Bounty Rewards": ["bounty", "cetus"],
    "Cambion Drift Bounty Rewards": ["bounty", "deimos"],
    "Albrecht's Laboratories Bounty Rewards": ["bounty", "entrati-lab"],
    "Mod Drops by Source": ["enemy-mod"],
    "Blueprint/Item Drops by Source": ["enemy-drop"],
    "Resource Drops by Source": ["resource-by-avatar"],
    "Additional Item Drops by Source": ["additional-item-by-avatar"],
};

function annotatePrintedPayouts(occurrences: readonly IndependentOpportunityOccurrence[], rows: readonly DeOfficialDropRowObservation[],
    corpus: OnlineAcquisitionCorpus | null): void {
    const exact = new Map<string, DeOfficialDropRowObservation | null>();
    for (const row of rows) {
        const prefix = DE_QUOTED_SOURCE_PREFIX[row.section];
        if (!prefix || row.chanceFraction === null) continue;
        const context = row.rotationOrStage?.match(/^(?:Rotation ([A-Z])(?: \/ )?)?(.*)$/);
        const trigger = row.sourceDropChanceText?.match(/ Drop Chance: (\d+(?:\.\d+)?)%$/)?.[1];
        if (row.sourceDropChanceText && !trigger) continue;
        const key = JSON.stringify([row.section, dataSourceId([...prefix, row.sourceHeader]), row.rawItemCell,
            context?.[1] ?? null, context?.[2] || null, row.chanceFraction, trigger === undefined ? null : Number(trigger) / 100]);
        exact.set(key, exact.has(key) ? null : row);
    }
    const armaments = wikiSection(corpus, "Railjack/Armaments", "Turrets > Drop Sources");
    const rule = armaments?.wikitext.split("\n").find(line => line === "*All Turret wreckage of the same Tier and House share the same sources and drop chance.");
    const factions = rule && armaments?.wikitext.split("\n").filter(line => /^\*\*\[\[(?:Grineer|Corpus)\]\] enemies drop /.test(line));
    for (const occ of occurrences) {
        if (occ.dataset !== "official_drop_tables" || !DE_QUOTED_SOURCE_PREFIX[occ.rawSection] || occ.duplicateOfOccurrenceId
            || occ.resolutionStatus !== "resolved_exact" || occ.tableFingerprint) continue;
        const key = JSON.stringify([occ.rawSection, occ.sourceId, occ.rawReward, occ.rotation ?? null, occ.stage ?? null, occ.chance, occ.triggerChance ?? null]);
        const row = exact.get(key);
        if (!row) continue;
        occ.sourceLabel = row.sourceHeader;
        occ.publishedRows = [{ locator: row.locator, excerpt: [row.section, row.sourceHeader, row.sourceDropChanceText ?? row.rotationOrStage,
            `${row.rawItemCell} — ${row.rarityAndChanceCell}`].filter(Boolean).join(" | ") }];
        if (!armaments || !factions || occ.section !== "BlueprintByAvatar" || !occ.canonicalId?.startsWith("items:/Lotus/Weapons/CrewShip/")) continue;
        const item = /^(?:Lavan|Vidar|Zetki) (.+) Mk [IV]+$/i.exec(row.rawItemCell)?.[1];
        const faction = item && factions.find(line => line.includes(`[[${item}]]`));
        if (faction && rule) occ.primarySources = [wikiSource(armaments.page, armaments.locator, `${rule}\n${faction}`)];
    }
}

/** Two differently printed triggers are not mutually exclusive reward slots. */
function reconcilePherliacPayout(occurrences: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null): void {
    const article = wikiSection(corpus, "Pherliac Pod", "Acquisition");
    const conflict = article?.wikitext.match(/The blueprint currently has a bugged '''(\d+)%''' drop chance from Deimos Juggernaut\. DE has stated that it is intended to be only a '''(\d+)%''' drop chance/);
    if (!article || !conflict) return;
    const sourceId = "data:enemydrop/deimos-juggernaut";
    const item = "items:/Lotus/Types/Recipes/Components/InfestedBaitBallBlueprint";
    const alternatives = occurrences.filter(occ => occ.dataset === "official_drop_tables" && occ.section === "BlueprintByAvatar"
        && occ.sourceId === sourceId && occ.canonicalId === item && !occ.duplicateOfOccurrenceId && occ.chance === 1 && occ.parsed.quantity === 1
        && occ.publishedRows?.length === 1 && occ.sourceLabel === "Deimos Juggernaut");
    if (alternatives.length !== 2 || ![conflict[1], conflict[2]].every(percent => alternatives.some(occ => occ.triggerChance === Number(percent) / 100))) return;
    const occurrenceId = "official:BlueprintByAvatar:deimos-juggernaut-unresolved-trigger";
    for (const alternative of alternatives) alternative.unresolvedRateOfOccurrenceId = occurrenceId;
    const first = alternatives[0]!;
    occurrences.push({ ...first, occurrenceId, unresolvedRateOfOccurrenceId: undefined,
        section: "PublishedConflictingAvatarPayouts", chance: null, effectiveChance: null, triggerChance: null, availability: "current",
        poolKey: JSON.stringify([first.section, sourceId, "unresolved trigger"]), slotIndex: 0, slotCount: 1,
        publishedRows: alternatives.flatMap(occ => occ.publishedRows!), primarySources: [wikiSource(article.page, article.locator, conflict[0])],
    });
}

function annotateOlympusGhoulPayouts(occurrences: readonly IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null): void {
    const sourceId = "data:node/mars/olympus";
    const sources = new Map<string, PassBPrimarySourceRef>();
    for (const weapon of ["Tonkkatt", "Tak & Lug"]) {
        const page = wikiSection(corpus, weapon, "Patch History");
        const source = page?.wikitext.split("\n").find(line => line.includes("you can now earn these weapons by encountering them")
            && line.includes("during regularly scheduled Ghoul Purge and in Olympus, Mars."));
        if (page && source) sources.set(weapon, wikiSource(page.page, page.locator, source));
    }
    for (const occ of occurrences) {
        if (occ.dataset !== "official_drop_tables" || occ.section !== "BlueprintByAvatar" || !occ.publishedRows?.length
            || !/^data:enemydrop\/ghoul-(auger|devourer|expired|rictus)$/.test(occ.sourceId)) continue;
        const proof = sources.get(occ.rawReward.startsWith("Tonkkatt ") ? "Tonkkatt" : occ.rawReward.startsWith("Tak & Lug ") ? "Tak & Lug" : "");
        if (proof) Object.assign(occ, { sourceNodeId: sourceId, availability: "current", primarySources: [proof], isEvent: false });
    }
}

function annotateSagekBarrels(occurrences: readonly IndependentOpportunityOccurrence[], rows: readonly DeOfficialDropRowObservation[],
    corpus: OnlineAcquisitionCorpus | null, recipes: Readonly<Record<string, ExportRecipeDef>>,
    resources: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const perita = wikiSection(corpus, "The Perita Rebellion", "Lead");
    const access = perita?.wikitext.split("\n").find(line => line.includes("Access to this mission requires completion of [[The Old Peace]] quest."));
    if (!perita || !access) return;
    const barrel = "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeBarrel";
    const path = `${barrel}Blueprint`;
    if (resolveDictString(resources[barrel]?.name, dict) !== "Sagek Prime Barrel" || recipes[path]?.resultType !== barrel
        || !recipes["/Lotus/Types/Recipes/Weapons/SagekPrimeBlueprint"]?.ingredients?.some(part => part.ItemType === barrel)) return;
    const resolution = resolver.resolvePath(path);
    if (resolution.resolutionStatus !== "resolved_exact") return;
    const reward = "Sagek Prime Barrel Blueprint";
    const published = new Map<string, DeOfficialDropRowObservation>();
    for (const row of rows) {
        const node = /^Dark Refractory, Deimos\/(Recall: (?:Hunhullus|Dactolyst|Vanguard)|The Guilty) \(The Perita Rebellion\)$/.exec(row.sourceHeader)?.[1];
        if (row.section === "Missions" && row.rawItemCell === reward && row.rotationOrStage === "Rotation A" && node) {
            published.set(dataSourceId(["node", "Dark Refractory, Deimos", node]), row);
        }
    }
    const exportLocator = `ExportRecipes.json#${path}.resultType`;
    for (const occ of occurrences) {
        if (occ.rawReward !== reward || !occ.candidateIds.includes(resolution.canonicalId!)) continue;
        if (occ.wikiVendorOffer?.vendorKey === "Roathe" && occ.sourceId === "data:vendor/roathe/la-cathedrale"
            && occ.costs?.length === 1 && occ.costs[0]!.currencyOrItemId === "items:/Lotus/Types/Gameplay/Tau/Resources/CoHResourceRareItem") {
            Object.assign(occ, resolution, { unwrappedPath: path, exportLocator });
            continue;
        }
        if (occ.section !== "Missions" || occ.gameMode !== "The Perita Rebellion" || occ.rotation !== "A") continue;
        const row = published.get(occ.sourceId);
        if (!row || row.chanceFraction !== occ.chance) continue;
        Object.assign(occ, resolution, { sourceLabel: row.sourceHeader, sourceNodeId: occ.sourceId, unwrappedPath: path,
            exportLocator, prerequisiteIds: [PR.THE_OLD_PEACE], availability: "current",
            publishedRows: [{ locator: row.locator, excerpt: `${row.sourceHeader} | ${row.rotationOrStage} | ${row.rawItemCell} — ${row.rarityAndChanceCell}` }],
            primarySources: [wikiSource(perita.page, perita.locator, access)] });
    }
}

function appendPublishedSigils(out: IndependentOpportunityOccurrence[], rows: readonly DeOfficialDropRowObservation[],
    resolver: Pick<CatalogResolverContext, "resolveLabel">, reclassifiedTables: ReadonlySet<string>) {
    const tables: DeOfficialDropRowObservation[][] = [];
    for (const row of rows) {
        if (row.section !== "Sigil Drops by Source") continue;
        if (row.rowIndex === 0) tables.push([row]);
        else tables.at(-1)?.push(row);
    }
    const printed = new Map<string, IndependentOpportunityOccurrence[]>();
    let rowIndex = 0;
    for (const table of tables) {
        const first = table[0]!;
        if (table.every(row => reclassifiedTables.has(row.locator))) {
            rowIndex += table.length;
            continue;
        }
        const trigger = /^Sigil Drop Chance: ([\d.]+)%$/.exec(first.sourceDropChanceText ?? "");
        const triggerChance = trigger ? Number(trigger[1]) / 100 : NaN;
        // Values over 100% are multi-roll tables, not a probability of triggering a single slot.
        if (!(triggerChance >= 0 && triggerChance <= 1)
            || table.some((row, i) => row.rowIndex !== i || row.sourceHeader !== first.sourceHeader || row.chanceFraction === null)) continue;
        // The published subheading is Profit-Taker (not Profittaker); preserve
        // that encounter's separated name in the normalized source key.
        const sourceId = first.sourceHeader === "Profit-Taker" ? "data:sigilbyavatar/profit-taker" : dataSourceId(["sigil-by-avatar", first.sourceHeader]);
        const signature = JSON.stringify([first.sourceHeader, first.sourceDropChanceText, table.map(row => [row.rawItemCell, row.rarityAndChanceCell])]);
        const prior = printed.get(signature);
        const slots: IndependentOpportunityOccurrence[] = [];
        for (const row of table) {
            const chance = row.chanceFraction!;
            const { resolution, parsed } = resolver.resolveLabel(row.rawItemCell, { sourceKey: sourceId });
            const previous = prior?.[row.rowIndex];
            slots.push({ ...resolution, occurrenceId: `official:SigilByAvatar:${rowIndex}`, dataset: "official_drop_tables",
                section: "SigilByAvatar", rawSection: row.section, rowIndex: rowIndex++, sourceId, sourceLabel: row.sourceHeader,
                rawReward: row.rawItemCell, parsed, chance, triggerChance, effectiveChance: Number((triggerChance * chance).toPrecision(12)),
                chanceSemantics: "enemy_trigger_x_conditional_slot", poolKey: signature, slotIndex: previous?.slotIndex ?? 0, slotCount: previous?.slotCount ?? 1,
                ...(previous ? { duplicateOfOccurrenceId: previous.occurrenceId } : {}),
                publishedRows: [{ locator: row.locator, excerpt: `${row.sourceHeader} | ${row.sourceDropChanceText} | ${row.rawItemCell} — ${row.rarityAndChanceCell}` }],
            });
        }
        if (!prior) {
            assignExactSlotMultiplicity(slots);
            printed.set(signature, slots);
        }
        out.push(...slots);
    }
}

function readThumperEncounter(corpus: OnlineAcquisitionCorpus | null, name: string, faction: "tusk" | "narmer"): PassBPrimarySourceRef[] | undefined {
    if (faction === "tusk") {
        const lead = wikiSection(corpus, name, "Lead");
        const line = lead?.wikitext.split("\n").find(text => isTuskThumperDaylightProof(name, text.trimEnd()));
        if (lead && line) return [wikiSource(lead.page, lead.locator, line.trimEnd())];
        return undefined;
    }
    const encounter = wikiSection(corpus, "Tusk Thumper", "Patch History");
    const access = wikiSection(corpus, "Bounty", "Narmer Bounties");
    const schedule = wikiSection(corpus, "Bounty", "Patch History");
    const gate = access?.wikitext.split("\n").find(line => line.startsWith("'''Narmer Bounties''' are variations of [[Cetus]] and [[Fortuna]] field bounties")
        && line.endsWith("They are available after completion of [[The New War]]."));
    if (!encounter?.wikitext.split("\n").some(line => line.trimEnd() === NARMER_THUMPER_ENCOUNTER)
        || !access || !gate || !schedule?.wikitext.split("\n").includes(NARMER_BOUNTIES_ALL_DAY)) return undefined;
    return [wikiSource(encounter.page, encounter.locator, NARMER_THUMPER_ENCOUNTER), wikiSource(access.page, access.locator, gate),
        wikiSource(schedule.page, schedule.locator, NARMER_BOUNTIES_ALL_DAY)];
}

function appendPublishedMultiRollResources(out: IndependentOpportunityOccurrence[], rows: readonly DeOfficialDropRowObservation[],
    corpus: OnlineAcquisitionCorpus | null, resolver: Pick<CatalogResolverContext, "resolveLabel">): ReadonlySet<string> {
    const reclassified = new Set<string>();
    const title = "Module:DropTables/data";
    const module = corpus?.getLuaModule("warframe_wiki", title);
    if (!isPinnedWikiObservation(module, title)) return reclassified;
    type ResourcePool = { Name?: string; ResourceChance?: number; Resources?: readonly unknown[][]; SigilChance?: number; Sigils?: readonly unknown[][] };
    const pools = corpus?.getParsedLuaModule<{ Enemies?: Record<string, ResourcePool>; Containers?: Record<string, ResourcePool> }>("warframe_wiki", title);
    const thumperAccess = new Map<string, PassBPrimarySourceRef[] | undefined>();
    for (const row of rows) {
        const sigil = row.section === "Sigil Drops by Source";
        if ((!sigil && row.section !== "Resource Drops by Source") || row.chanceFraction === null) continue;
        const trigger = /^(?:Resource|Sigil) Drop Chance: (\d+)(?:\.0+)?%$/.exec(row.sourceDropChanceText ?? "");
        const printed = Number(trigger?.[1]);
        const count = printed / 100;
        // For these two avatars the entire nominal Sigil pool is a resource drop.
        const singleRoll = sigil && count === 1 && /^(?:Tusk|Narmer) Thumper Bull$/.test(row.sourceHeader);
        if (!singleRoll && (!Number.isSafeInteger(count) || count <= 1)) continue;
        const group = pools?.Enemies?.[row.sourceHeader] ? "Enemies" : "Containers";
        if (group === "Containers" && row.sourceHeader.endsWith(" Storage Container")) continue; // Reconcile complete, variant-scoped prints below.
        const pool = pools?.[group]?.[row.sourceHeader];
        const field = sigil ? "Sigils" : "Resources";
        const slots = pool?.[field];
        if (!slots || pool.Name !== row.sourceHeader || (sigil ? pool.SigilChance : pool.ResourceChance) !== printed
            || (singleRoll && (slots.length !== 4 || !slots.every(([, kind, chance]) => kind === "Resource" && chance === 25)))) continue;
        // A printed 'Sigil' table can actually contain resources; check the item type as well as the cell.
        const i = slots.findIndex(([item, kind, chance]) => item === row.rawItemCell && kind === "Resource"
            && typeof chance === "number" && Number(chance.toFixed(2)) === row.chancePercent);
        if (i < 0) continue;
        const sourceId = dataSourceId([sigil ? "enemy-drop" : "resource-by-avatar", row.sourceHeader]);
        const faction = getThumperResourceFaction(sourceId);
        if (faction && !thumperAccess.has(row.sourceHeader)) thumperAccess.set(row.sourceHeader, readThumperEncounter(corpus, row.sourceHeader, faction));
        const access = faction ? thumperAccess.get(row.sourceHeader) : undefined;
        const { resolution, parsed } = resolver.resolveLabel(row.rawItemCell, { sourceKey: sourceId, preferredNamespace: "items" });
        if (resolution.resolutionStatus !== "resolved_exact") continue;
        out.push({ ...resolution, occurrenceId: `official-supplemental:${row.locator}`, dataset: "official_drop_tables",
            section: "ResourceByAvatar", rawSection: row.section, sourceId, sourceLabel: row.sourceHeader, rowIndex: row.rowIndex,
            rawReward: row.rawItemCell, parsed, unknownQuantity: true,
            ...(singleRoll ? { chance: row.chanceFraction, effectiveChance: row.chanceFraction, triggerChance: 1,
                chanceSemantics: "enemy_trigger_x_conditional_slot" as const }
                : { chance: null, effectiveChance: null, chanceSemantics: "table_slot" as const }),
            publishedResourceRolls: { count, slotChance: row.chanceFraction },
            availability: faction ? !access ? "unknown" : faction === "tusk" ? "rotating" : "current" : "current",
            ...(access ? { sourceLocation: "Plains of Eidolon", stage: thumperEncounterStage(row.sourceHeader),
                prerequisiteIds: faction === "narmer" ? [PR.HUB_CETUS, PR.NEW_WAR] : [PR.HUB_CETUS],
                ...(faction === "tusk" ? { availabilityWindow: CETUS_DAYLIGHT_WINDOW } : {}) } : {}),
            poolKey: JSON.stringify([row.section, row.sourceHeader, row.sourceDropChanceText]), slotIndex: 0, slotCount: 1,
            publishedRows: [{ locator: row.locator, excerpt: `${row.sourceHeader} | ${row.sourceDropChanceText} | ${row.rawItemCell} — ${row.rarityAndChanceCell}` }],
            primarySources: [wikiSource(module, `${title}#${group}[${row.sourceHeader}].${field}[${i}]`, JSON.stringify(slots[i])), ...(access ?? [])],
        });
        if (singleRoll) reclassified.add(row.locator);
    }
    return reclassified;
}

function appendPublishedContainerRolls(out: IndependentOpportunityOccurrence[], rows: readonly DeOfficialDropRowObservation[],
    corpus: OnlineAcquisitionCorpus | null, resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const dropTitle = "Module:DropTables/data";
    const dropModule = corpus?.getLuaModule("warframe_wiki", dropTitle);
    const resourceModule = corpus?.getLuaModule("warframe_wiki", RESOURCES_DATA_PAGE);
    if (!isPinnedWikiObservation(dropModule, dropTitle) || !isPinnedWikiObservation(resourceModule, RESOURCES_DATA_PAGE)) return;
    type Pool = { Name?: string; Link?: string; ResourceChance?: number; Resources?: readonly unknown[][] };
    const containers = corpus?.getParsedLuaModule<{ Containers?: Record<string, Pool> }>("warframe_wiki", dropTitle)?.Containers;
    const resources = corpus?.getParsedLuaModule<WikiResourceData>("warframe_wiki", RESOURCES_DATA_PAGE)?.Resources;
    if (!containers || !resources) return;
    const variants = new Map<string, Pool[]>();
    for (const [key, pool] of Object.entries(containers)) {
        const base = key.replace(/ \([2-9]\d*\)$/, "");
        if (pool.Name !== key || pool.Link !== "Storage Container" || !base.endsWith(" Storage Container") || !pool.ResourceChance || pool.ResourceChance <= 100) continue;
        const group = variants.get(base);
        if (group) group.push(pool); else variants.set(base, [pool]);
    }
    const tables: DeOfficialDropRowObservation[][] = [];
    let active: DeOfficialDropRowObservation[] | undefined;
    for (const row of rows) {
        if (row.section !== "Resource Drops by Source" || !variants.has(row.sourceHeader)) {
            active = undefined;
            continue;
        }
        if (row.rowIndex === 0) tables.push(active = []);
        active?.push(row);
    }
    const verified = new Map<string, { poolKey: string; table: DeOfficialDropRowObservation[]; count: number; pool: Pool } | null>();
    for (const table of tables) {
        const first = table[0]!;
        const trigger = /^Resource Drop Chance: (\d+)\.00%$/.exec(first.sourceDropChanceText ?? "")?.[1];
        const count = Number(trigger) / 100;
        if (!Number.isSafeInteger(count) || count <= 1 || table.some((row, i) => row.rowIndex !== i || row.sourceHeader !== first.sourceHeader
            || row.sourceDropChanceText !== first.sourceDropChanceText || !row.chanceFraction)) continue;
        const labels = table.map(row => row.rawItemCell).sort();
        const matches = variants.get(first.sourceHeader)!.filter(pool => pool.ResourceChance === Number(trigger) && pool.Resources?.length === labels.length
            && pool.Resources.every(([reward, kind]) => typeof reward === "string" && kind === "Resource")
            && pool.Resources.map(([name]) => name).sort().every((name, i) => name === labels[i]));
        const pool = matches.length === 1 ? matches[0]! : undefined;
        if (!pool?.Name) continue;
        // The complete membership identifies the variant. DE provides the
        // printed percentages (some Wiki container rates are stale).
        const poolKey = JSON.stringify([first.section, pool.Name, count, table.map(row => [row.rawItemCell, row.chancePercent])]);
        const prior = verified.get(pool.Name);
        if (prior === undefined) verified.set(pool.Name, { poolKey, table, count, pool });
        else if (prior?.poolKey !== poolKey) verified.set(pool.Name, null);
    }
    for (const [variant, selected] of verified) {
        if (!selected) continue;
        const { poolKey, table, count, pool } = selected;
        const first = table[0]!;
        const sourceId = dataSourceId(["resource-by-avatar", first.sourceHeader]);
        const poolRef = wikiSource(dropModule, `${dropTitle}#Containers[${variant}].Resources`, JSON.stringify(pool.Resources));
        for (const row of table) {
            const item = resources[row.rawItemCell];
            if (item?.Name !== row.rawItemCell || item.Type !== "Resource" || !item.InternalName) continue;
            const resolution = resolver.resolvePath(item.InternalName);
            if (resolution.resolutionStatus !== "resolved_exact" || !resolution.canonicalId) continue;
            out.push({ ...resolution, occurrenceId: `official-container:${variant}:${row.rowIndex}`, dataset: "official_drop_tables",
                section: "ResourceByAvatar", rawSection: row.section, sourceId, sourceLabel: row.sourceHeader, sourceVariant: variant,
                rowIndex: row.rowIndex, rawReward: row.rawItemCell, unwrappedPath: item.InternalName, parsed: { quantity: 1, baseLabel: row.rawItemCell },
                chance: null, effectiveChance: null, unknownQuantity: true, chanceSemantics: "table_slot",
                publishedResourceRolls: { count, slotChance: row.chanceFraction! }, poolKey, slotIndex: 0, slotCount: 1, availability: "current",
                publishedRows: [{ locator: row.locator, excerpt: `${row.sourceHeader} | ${row.sourceDropChanceText} | ${row.rawItemCell} — ${row.rarityAndChanceCell}` }],
                primarySources: [poolRef, wikiSource(resourceModule, `${RESOURCES_DATA_PAGE}#Resources[${row.rawItemCell}].InternalName`)],
            });
        }
    }
}

const CONCLAVE_MATCH_HEADERS = ["Cephalon Capture", "Team Annihilation", "Annihilation", "Lunaro Arena"]
    .map(mode => `Saturn/${mode} (Conclave)`);

/** The DE print says Neuroptics; the exact Lotus recipe for that component has the Helmet suffix. */
function readFornaxBlueprintIdentities(corpus: OnlineAcquisitionCorpus | null, resolver: Pick<CatalogResolverContext, "resolvePath">) {
    const bounty = wikiSection(corpus, "Bounty", "Fornax Alliance Bounties (Fornax) > Rewards");
    const rule = bounty?.wikitext.split("\n").find(line => line === "The three part Blueprints for {{WF|Brysko}} are only available from different Bounty starting locations:");
    const title = "Module:Blueprints/data";
    const module = corpus?.getLuaModule("warframe_wiki", title);
    const identities = new Map<string, { deck: string; resolution: CatalogResolutionResult; refs: readonly PassBPrimarySourceRef[] }>();
    if (!bounty || !rule || !isPinnedWikiObservation(module, title)) return identities;
    const recipes = corpus?.getParsedLuaModule<{ Suits?: Record<string, { Name?: string; Result?: string; Parts?: Array<{ Name?: string; Type?: string }> }> }>(
        "warframe_wiki", title)?.Suits;
    if (recipes?.Brysko?.Result !== "Brysko" || !recipes.Brysko.Parts) return identities;
    for (const [deck, slot, suffix] of [["Docks", "Systems", "Systems"], ["Junkyard", "Chassis", "Chassis"], ["Casino", "Neuroptics", "Helmet"]] as const) {
        const result = `Brysko ${slot}`;
        const rawReward = `${result} Blueprint`;
        const recipe = recipes[result];
        if (recipe?.Name !== rawReward || recipe.Result !== result || !recipes.Brysko.Parts.some(({ Name, Type }) => Name === slot && Type === "Item")) continue;
        const row = bounty.wikitext.split("\n").find(line => line.startsWith(`| ${slot} || `));
        const hub = row?.split(" / ").at(-1);
        if (!row || !hub) continue;
        const pools = wikiSection(corpus, `${hub}/Rewards`, "Lead");
        const alias = new RegExp(`\\{\\{Rewards\\|Fornax${deck}Bounty[1-4]\\}\\}`, "g");
        if (!pools || new Set(pools.wikitext.match(alias)).size !== 4) continue;
        const path = `/Lotus/Types/Recipes/WarframeRecipes/Brysko/Brysko${suffix}Blueprint`;
        const resolution = resolver.resolvePath(path);
        if (resolution.resolutionStatus !== "resolved_exact" || resolution.canonicalId !== `items:${path}`) continue;
        identities.set(rawReward, { deck, resolution, refs: [wikiSource(bounty.page, bounty.locator, `${rule}\n${row}`),
            wikiSource(pools.page, pools.locator, pools.wikitext), wikiSource(module, `${title}#Suits[${result}]`, JSON.stringify(recipe))] });
    }
    return identities;
}

function readRopalolystExtraPool(corpus: OnlineAcquisitionCorpus | null): PassBPrimarySourceRef | undefined {
    const module = corpus?.getLuaModule("warframe_wiki", MISSIONS_DATA_PAGE);
    if (!isPinnedWikiObservation(module, MISSIONS_DATA_PAGE)) return undefined;
    const row = corpus?.getParsedLuaModule<WikiMissionData>("warframe_wiki", MISSIONS_DATA_PAGE)?.MissionDetails?.find(mission =>
        mission.InternalName === "SolNode740" && mission.Name === "The Ropalolyst" && mission.Planet === "Jupiter"
        && mission.Type === "Assassination" && mission.ExtraDropTableAlias === "RopalolystExtra"
        && mission.Requirements === "Must complete [[Chimera Prologue]] to access");
    const quote = row && module.content.split("\n").find(line => line.includes('InternalName = "SolNode740"')
        && line.includes('ExtraDropTableAlias = "RopalolystExtra"'))?.trim();
    if (quote) return wikiSource(module, `${MISSIONS_DATA_PAGE}#MissionDetails[SolNode740].ExtraDropTableAlias`, quote);
}

/** Read printed pools the ordinary mission parser cannot represent, without importing a secondary mirror. */
export function enumeratePublishedSupplementalOccurrences(params: {
    rows: readonly DeOfficialDropRowObservation[];
    corpus: OnlineAcquisitionCorpus | null;
    resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">;
}): IndependentOpportunityOccurrence[] {
    const { rows, corpus, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    const reclassifiedSigils = appendPublishedMultiRollResources(out, rows, corpus, resolver);
    appendPublishedSigils(out, rows, resolver, reclassifiedSigils);
    appendPublishedContainerRolls(out, rows, corpus, resolver);
    const pools = new Map<string, DeOfficialDropRowObservation[]>();
    const resourceTitle = "Module:Resources/data";
    const resourceModule = corpus?.getLuaModule("warframe_wiki", resourceTitle);
    const resourceIdentities = isPinnedWikiObservation(resourceModule, resourceTitle)
        ? corpus?.getParsedLuaModule<{ Resources?: Record<string, { Name?: string; Type?: string; InternalName?: string }> }>("warframe_wiki", resourceTitle)?.Resources
        : undefined;
    const fornaxBlueprints = readFornaxBlueprintIdentities(corpus, resolver);
    const follie = wikiSection(corpus, "Follie's Hunt", "Rewards");
    const steelHunt = follie?.wikitext.split("\n").find(line => line === "|-|Steel Path={{Rewards|Follie's Hunt Extra}}");
    const ropalolyst = readRopalolystExtraPool(corpus);
    function add({ sourceId, section, row, gameMode, isEvent, references, primarySources, print = 0, firstPrint = print, availabilityWindow,
        sourceNodeId, prerequisiteIds }: {
        sourceId: string; section: string; row: DeOfficialDropRowObservation; gameMode?: string; isEvent: boolean;
        references?: readonly DeOfficialDropRowObservation[]; primarySources?: readonly PassBPrimarySourceRef[];
        print?: number; firstPrint?: number; availabilityWindow?: string; sourceNodeId?: string; prerequisiteIds?: readonly string[];
    }) {
        if (row.chanceFraction === null) return;
        const rotation = /^Rotation ([A-Z])$/.exec(row.rotationOrStage ?? "")?.[1];
        const stage = row.rotationOrStage && !rotation ? row.rotationOrStage : undefined;
        const lookup = resolver.resolveLabel(row.rawItemCell, { sourceKey: sourceId });
        let { resolution } = lookup;
        const { parsed } = lookup;
        if (section === "TauFornaxBounties") {
            const deck = / Tau Fornax (Docks|Junkyard|Casino) Bounty$/.exec(row.sourceHeader)?.[1];
            const identity = fornaxBlueprints.get(row.rawItemCell);
            if (identity && identity.deck === deck && parsed.quantity === 1) {
                resolution = identity.resolution;
                primarySources = identity.refs;
            }
        }
        if ((gameMode === "Skirmish" || section === "ConclaveMatchRewards") && resolution.resolutionStatus === "ambiguous_candidates") {
            const resource = resourceIdentities?.[parsed.baseLabel];
            if (resource?.Name === parsed.baseLabel && resource.Type === "Resource" && resource.InternalName
                && (section === "ConclaveMatchRewards" || resource.InternalName.startsWith("/Lotus/Types/Items/RailjackMiscItems/"))
                && isPinnedWikiObservation(resourceModule, resourceTitle)) {
                const candidate = resolver.resolvePath(resource.InternalName);
                if (candidate.canonicalId && resolution.candidateIds.includes(candidate.canonicalId)) {
                    resolution = candidate;
                    primarySources = [...(primarySources ?? []), wikiSource(resourceModule, `${resourceTitle}#Resources[${parsed.baseLabel}].InternalName`,
                        `InternalName = ${JSON.stringify(resource.InternalName)}`)];
                }
            }
        }
        const id = `official-supplemental:${row.locator}`;
        const poolKey = JSON.stringify(firstPrint ? [section, row.sourceHeader, row.rotationOrStage, firstPrint] : [section, row.sourceHeader, row.rotationOrStage]);
        out.push({ ...resolution, occurrenceId: print ? `${id} :: table[${print}]` : id, dataset: "official_drop_tables",
            section, rawSection: row.section, sourceId, sourceLabel: row.sourceHeader, rowIndex: row.rowIndex,
            ...(gameMode ? { gameMode } : {}), isEvent, ...(rotation ? { rotation } : {}), ...(stage ? { stage } : {}),
            rawReward: row.rawItemCell, parsed, chance: row.chanceFraction, effectiveChance: row.chanceFraction,
            chanceSemantics: "table_slot", poolKey, slotIndex: 0, slotCount: 1,
            ...(availabilityWindow ? { availability: "conditional", availabilityWindow } : isEvent ? {} : { availability: "current" }),
            ...(sourceNodeId ? { sourceNodeId } : {}), ...(prerequisiteIds ? { prerequisiteIds } : {}),
            ...(firstPrint !== print ? { duplicateOfOccurrenceId: firstPrint ? `${id} :: table[${firstPrint}]` : id } : {}),
            ...(primarySources ? { primarySources } : {}),
            publishedRows: (references ?? [row]).map(proof => ({ locator: proof.locator,
                excerpt: `${proof.sourceHeader} | ${proof.rotationOrStage ?? ""} | ${proof.rawItemCell} — ${proof.rarityAndChanceCell}` })),
        });
    }
    const fornaxTables: DeOfficialDropRowObservation[][] = [];
    let fornaxTable: DeOfficialDropRowObservation[] | undefined;
    const lanthorn = wikiSection(corpus, "Entrati Lanthorn", "Acquisition");
    const afterCap = lanthorn?.wikitext.split("\n").find(line => line === "*Guaranteed drop from [[Netracells|Netracell]] runs. Will still drop after the limit of 5 weekly runs is completed.");
    for (const row of rows) {
        if (row.section === "Additional Item Drops by Source" && row.sourceHeader === "Entrati Netracell Coffer"
            && row.rawItemCell === "Entrati Lanthorn" && row.sourceDropChanceText === "Additional Item Drop Chance: 100.00%"
            && row.chanceFraction === 1 && row.quantity === 1 && lanthorn && afterCap) {
            // This is the independently printed coffer bonus, not the weekly
            // main cache's mutually exclusive shard/Arcane pool.
            appendWikiOccurrence(out, { section: "NetracellCofferGrants", sourceId: "data:additionalitembyavatar/entrati-netracell-coffer",
                sourceLabel: "Entrati Netracell Coffer", rawReward: row.rawItemCell, chance: 1, chanceSemantics: "deterministic",
                stage: "Open the Netracell coffer", availability: "current", prerequisiteIds: [PR.WHISPERS_WALL],
                publishedRows: [{ locator: row.locator, excerpt: `${row.sourceHeader} | ${row.sourceDropChanceText} | ${row.rawItemCell} — ${row.rarityAndChanceCell}` }],
                primarySources: [wikiSource(lanthorn.page, lanthorn.locator, afterCap)],
            }, resolver.resolvePath("/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB"));
        }
        if (row.section === "Tau Fornax Bounty Rewards" && row.sectionAnchor === "tauRewards"
            && /^Level \d+ - \d+ Tau Fornax (?:Docks|Junkyard|Casino) Bounty$/.test(row.sourceHeader)
            && row.rotationOrStage === "Final stage" && row.sourceDropChanceText === null) {
            if (row.rowIndex === 0) fornaxTables.push(fornaxTable = []);
            fornaxTable?.push(row);
            continue;
        }
        fornaxTable = undefined;
        if (row.section !== "Missions") continue;
        if (CONCLAVE_MATCH_HEADERS.includes(row.sourceHeader)) {
            const pool = pools.get(row.sourceHeader);
            if (pool) pool.push(row); else pools.set(row.sourceHeader, [row]);
            continue;
        }
        if (!row.sourceHeader.endsWith(") Extra")) continue;
        const match = /^(Event:\s*)?([^/]+)\/(.+?)\s+\(([^()]+)\) Extra$/.exec(row.sourceHeader);
        if (!match || match[4] === "Conclave") continue;
        const sourceNodeId = dataSourceId(["node", match[2]!, match[3]!]);
        const sourceId = dataSourceId(["node", match[2]!, `${match[3]} Extra`]);
        const scope = row.sourceHeader === "Venus/Vesper Relay (Follie's Hunt) Extra" && follie && steelHunt
            ? { sourceNodeId, prerequisiteIds: [PR.ACTIVITY_STEEL_PATH], primarySources: [wikiSource(follie.page, follie.locator, steelHunt)] }
            : row.sourceHeader === "Jupiter/The Ropalolyst (Assassination) Extra" && ropalolyst
                ? { sourceNodeId, prerequisiteIds: [PR.CHIMERA_PROLOGUE], primarySources: [ropalolyst] } : undefined;
        add({ row, section: "MissionExtraRewards", sourceId: sourceNodeId === "data:node/jupiter/the-ropalolyst" && scope ? sourceNodeId : sourceId,
            gameMode: match[4]!, isEvent: !!match[1], ...scope });
    }
    const questStage = "Earn 1,000,000 Chips, then Visit Albrecht";
    const tau = wikiSection(corpus, "Tau (Quest)", `Walkthrough > ${questStage}`);
    const tutorial = tau?.wikitext.match(/^\* Accept \[\[Bounty\|bounties\]\] from .*Each of them has a single active bounty, each of which is worth ([\d,]+) Chips:$/m);
    const printCounts = new Map<string, number>();
    const firstPrintByTable = new Map<string, number>();
    for (const table of fornaxTables) {
        const header = table[0]!.sourceHeader;
        const print = printCounts.get(header) ?? 0;
        printCounts.set(header, print + 1);
        // A fresh row[0] is a fresh printed table. Only identical complete
        // tables corroborate one payout; the quest pool is not a normal roll.
        const signature = JSON.stringify([header, table.map(row => [row.rawItemCell, row.rarityAndChanceCell])]);
        const firstPrint = firstPrintByTable.get(signature) ?? print;
        if (firstPrint === print) firstPrintByTable.set(signature, print);
        const questProof = tau && tutorial && table.length === 1 && table[0]!.chanceFraction === 1
            && table[0]!.rawItemCell === `${tutorial[1]!.replaceAll(",", "")}X Chips`;
        const sourceId = dataSourceId(["bounty", "fornax", header]);
        for (const row of table) add({ row, section: "TauFornaxBounties", sourceId, isEvent: false, print, firstPrint,
            ...(questProof ? { availabilityWindow: `Tau quest — ${questStage}`, primarySources: [wikiSource(tau.page, tau.locator, tutorial[0])] } : {}),
        });
    }
    const conclave = wikiSection(corpus, "Conclave/Rewards", "Lead");
    const shared = conclave?.wikitext.split("\n").find(line => line.includes("These rewards are offered to players at the end of any Conclave match."));
    if (conclave && shared && CONCLAVE_MATCH_HEADERS.every(header => pools.has(header))) {
        const [first, ...others] = CONCLAVE_MATCH_HEADERS.map(header => pools.get(header)!);
        const primarySources = [wikiSource(conclave.page, conclave.locator, shared)];
        for (const rotation of ["Rotation A", "Rotation B"]) {
            const slotOrder = (pool: readonly DeOfficialDropRowObservation[]) => pool.filter(row => row.rotationOrStage === rotation)
                .map(row => ({ row, key: JSON.stringify([row.rawItemCell, row.rarityAndChanceCell]) }))
                .sort((a, b) => a.key.localeCompare(b.key, "en"));
            const slots = slotOrder(first!);
            const modes = others.map(slotOrder);
            // Identical complete multisets, not merely a matching name or percentage.
            if (!slots.length || modes.some(mode => mode.length !== slots.length || mode.some(({ key }, i) => key !== slots[i]!.key))) continue;
            for (const [i, { row }] of slots.entries()) {
                const references = [row, ...modes.map(mode => mode[i]!.row)];
                add({ row, sourceId: "data:conclave", section: "ConclaveMatchRewards", gameMode: "Conclave", isEvent: false,
                    references, primarySources });
            }
        }
    }
    assignExactSlotMultiplicity(out);
    return out;
}

function appendCrystalFragments(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null, resolver: CatalogResolverContext) {
    const wiki = wikiSection(corpus, "Crystal Fragment", "Acquisition");
    const rewards = wikiSection(corpus, "Mirror Defense", "Rewards > Tyana Pass");
    if (!wiki || !rewards) return;
    const names = wiki.wikitext.match(/^\{\{Resource\|([^|}]+)\|Belric\}\} and \{\{Resource\|([^|}]+)\|Rania\}\} Crystal Fragments can be acquired from \[\[Mirror Defense\]\] at \[\[Tyana Pass\]\] on \[\[Mars\]\]\. A \[\[Mastery Rank\]\] of 3 is required to access Tyana Pass\.$/m);
    const reward = wiki.wikitext.match(/^\*Each completed \[\[Rotation\]\] \(defending each crystal once\) awards '''(\d+)''' Crystal Fragments of both types \('''(\d+)''' on \[\[The Steel Path\]\]\)\.$/m);
    if (!names || !reward) return;
    const remnants = wiki.wikitext.match(/^\*Collecting (\d+) Citrine's Remnants awards '''(\d+)''' Crystal Fragments \('''(\d+)''' on \[\[The Steel Path\]\]\), alternating between Belric's and Rania's Crystals each time\.$/m);
    const rewardLines = rewards.wikitext.split("\n");
    const rotationProof = rewardLines.find(line => line === `*Completing a rotation awards ${reward[1]} of both fragments (${reward[2]} on The Steel Path).`);
    const remnantProof = remnants && rewardLines.find(line => line === `*Collecting ${remnants[1]} Citrine's Remnants awards ${remnants[2]} fragments (${remnants[3]} on [[The Steel Path]]), cycling between the two types.`);
    if (!rotationProof) return;
    for (const rawReward of [names[1]!, names[2]!]) {
        const { resolution } = resolver.resolveLabel(rawReward, { preferredNamespace: "items" });
        for (const steelPath of [false, true]) {
            const prerequisiteIds = steelPath ? [PR.HEART_OF_DEIMOS, PR.MR_3, PR.ACTIVITY_STEEL_PATH] : [PR.HEART_OF_DEIMOS, PR.MR_3];
            const method = { section: "MirrorDefenseCrystalFragments", sourceId: "data:node/mars/tyana-pass",
                sourceNodeId: "data:node/mars/tyana-pass", sourceLabel: "Tyana Pass, Mars", gameMode: "Mirror Defense", rawReward,
                availability: "current" as const, prerequisiteIds };
            appendWikiOccurrence(out, { ...method, stage: "Completed rotation", quantity: Number(reward[steelPath ? 2 : 1]),
                chance: 1, chanceSemantics: "deterministic",
                primarySources: [wikiSource(wiki.page, wiki.locator, `${names[0]}\n${reward[0]}`), wikiSource(rewards.page, rewards.locator, rotationProof)],
            }, resolution);
            if (remnants && remnantProof) appendWikiOccurrence(out, { ...method, stage: "Citrine's Remnants", quantity: Number(remnants[steelPath ? 3 : 2]),
                // The two payouts alternate; this is certain only at the corresponding collection milestone, not a random choice.
                chance: 1, chanceSemantics: "deterministic",
                sourceVariant: `Collect ${remnants[1]} Citrine's Remnants to earn ${remnants[steelPath ? 3 : 2]} fragments. Awarded fragment type alternates between Belric and Rania.`,
                primarySources: [wikiSource(wiki.page, wiki.locator, `${names[0]}\n${remnants[0]}`), wikiSource(rewards.page, rewards.locator, remnantProof)],
            }, resolution);
        }
    }
}

export function appendDojoGearReplication(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>, resolver: Pick<CatalogResolverContext, "resolvePath">) {
    const title = "Module:Research/data";
    const module = corpus?.getLuaModule("warframe_wiki", title);
    const resources = corpus?.getParsedLuaModule<{ Resources?: Record<string, { InternalName?: string; Type?: string }> }>("warframe_wiki", "Module:Resources/data");
    if (!isPinnedWikiObservation(module, title) || !resources?.Resources) return;
    const research = corpus?.getParsedLuaModule<{ Research?: Record<string, { Lab?: string }> }>("warframe_wiki", title)?.Research;
    const gear = new Map<string, string>();
    for (const [name, item] of Object.entries(resources.Resources)) {
        if (item.Type === "Gear" && item.InternalName) gear.set(item.InternalName, name);
    }
    for (const [path, recipe] of Object.entries(exportRecipes)) {
        const name = recipe.resultType && gear.get(recipe.resultType);
        if (!name || !recipe.excludeFromMarket) continue;
        const hundredCipher = name === "Cipher" && recipe.num === 100;
        const researchKey = hundredCipher ? "Cipher x 100" : name;
        const lab = research?.[researchKey]?.Lab;
        const sourceId = lab && DOJO_LAB_SOURCES[lab === "Corpus" ? "Energy" : lab];
        if (!sourceId) continue;
        const researchRef = wikiSource(module, `${title}#Research[${researchKey}].Lab`);
        let amount: number | undefined;
        let priceRef: PassBPrimarySourceRef | undefined;
        const priceSection = / Dragon Key$/.test(name) ? wikiSection(corpus, "Dragon Key", "Acquisition")
            : wikiSection(corpus, name, "Acquisition");
        const priceBlock = hundredCipher ? priceSection?.wikitext.split("'''+100x Cipher'''")[1] : priceSection?.wikitext;
        const priceText = priceBlock?.match(/^\|blueprint\s*=\s*([\d,]+)\s*$/m)
            ?? priceBlock?.match(/\bblueprint can then be purchased for \{\{cc\|([\d,]+)\}\}/i);
        if (priceSection && priceText) {
            amount = Number(priceText[1]!.replaceAll(",", ""));
            priceRef = wikiSource(priceSection.page, priceSection.locator, hundredCipher ? `'''+100x Cipher'''\n${priceText[0]}` : priceText[0]);
        } else if (recipe.creditsCost !== undefined) {
            // Public Export lists the price of this non-Market blueprint, not the clan research or Foundry contribution.
            amount = recipe.creditsCost;
        }
        if (amount === undefined || !Number.isSafeInteger(amount) || amount <= 0) continue;
        appendWikiOccurrence(out, { section: "WikiClanResearch", sourceId, sourceLabel: `Clan Dojo (${lab} Lab)`,
            rawReward: `${hundredCipher ? "100x Cipher" : name} Blueprint`, unwrappedPath: path, chance: 1, chanceSemantics: "vendor_offer",
            costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount, consumed: true }],
            prerequisiteIds: [PR.CLAN_DOJO], ...(priceRef ? {} : { exportRecipePricePath: path }),
            primarySources: priceRef ? [researchRef, priceRef] : [researchRef],
        }, resolver.resolvePath(path));
    }
}

function appendBashLabScrawls(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>, exportCustoms: Readonly<Record<string, PublicExportMarketRecord>>,
    dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const lab = wikiSection(corpus, "Research/Ventkids' Bash Lab", "Lead");
    const research = wikiSection(corpus, "Research", "Lead");
    const replication = research?.wikitext.split("\n").find(line => line.includes("Once research is complete, Tenno will be able to purchase the [[Blueprints]]"));
    if (!lab || !research || !replication) return;
    const scrawls = new Map([...lab.wikitext.matchAll(/^! rowspan="\d+" \| \[\[File:[^\n]+\]\]<br \/>\[\[K-Drive#Scrawl\|([^\]]+)\]\]$/gm)]
        .map(([line, label]) => [normKey(label!), { line, label: label! }]));
    for (const [path, recipe] of Object.entries(exportRecipes)) {
        if (!path.startsWith("/Lotus/Types/Recipes/WeaponSkins/HoverboardSticker") || !recipe.excludeFromMarket || !recipe.resultType) continue;
        const output = resolveDictString(exportCustoms[recipe.resultType]?.name, dict);
        const scrawl = output && scrawls.get(normKey(output));
        if (!scrawl) continue;
        appendWikiOccurrence(out, { section: "WikiClanResearch", sourceId: "data:dojo/bash-lab", sourceLabel: "Ventkids' Bash Lab",
            rawReward: `${scrawl.label} Blueprint`, unwrappedPath: path, chance: 1, chanceSemantics: "vendor_offer", availability: "current",
            costsDisposition: "unknown", prerequisiteIds: [PR.CLAN_DOJO], exportLocator: `ExportRecipes.json#${path}.resultType`,
            primarySources: [wikiSource(lab.page, lab.locator, scrawl.line), wikiSource(research.page, research.locator,
                "Once research is complete, Tenno will be able to purchase the [[Blueprints]]")],
        }, resolver.resolvePath(path));
    }
}

function appendSimarisDocumentedOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext, existing: readonly IndependentOpportunityOccurrence[]): void {
    const shop = wikiSection(corpus, "Cephalon Simaris", "Offerings");
    if (!shop) return;
    const sourceId = "data:vendor/simaris";
    for (const [line, item, amount, requirement, form] of shop.wikitext.matchAll(/^\{\{SynOfferBox\|[^|]+\|[^|]+\|([^|]+)\|([\d,]+)\|(Unlock through Teshin's Cave|Complete Chimera Prologue|Complete Octavia's Anthem)(?:\|blueprint\s*=\s*(t|1))?\}\}$/gm)) {
        const rawReward = form && !item!.endsWith(" Blueprint") ? `${item} Blueprint` : item!;
        const price = Number(amount!.replaceAll(",", ""));
        const { resolution } = resolver.resolveLabel(rawReward, { sourceKey: sourceId, preferredNamespace: "items" });
        if (!resolution.canonicalId || !Number.isSafeInteger(price) || price <= 0) continue;
        const cave = requirement === "Unlock through Teshin's Cave";
        const gate = cave ? PR.DUVIRI_PARADOX : requirement === "Complete Octavia's Anthem" ? PR.OCTAVIA_ANTHEM : PR.CHIMERA_PROLOGUE;
        if (existing.some(occ => occ.canonicalId === resolution.canonicalId && occ.sourceId === sourceId && occ.prerequisiteIds?.includes(gate)
            && occ.costs?.length === 1 && occ.costs[0]!.amount === price)) continue;
        appendWikiOccurrence(out, { section: "SimarisDocumentedOffers", sourceId, sourceLabel: "Cephalon Simaris", sourceLocation: "Relay",
            rawReward, chance: 1, chanceSemantics: "vendor_offer", availability: "current", costsDisposition: "known",
            ...(cave ? { sourceVariant: requirement, availabilityWindow: "After unlocking the weapon through Teshin's Cave" } : {}),
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/cephalon-simaris", rawLabel: "Simaris Standing", amount: price, consumed: true }],
            prerequisiteIds: [PR.HUB_RELAY, gate], primarySources: [wikiSource(shop.page, shop.locator, line)],
        }, resolution);
    }
}

function appendSyandanaOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext, exportCustoms: Readonly<Record<string, PublicExportMarketRecord>>,
    patches: PinnedPatchLogs | null) {
    const tau = patches?.patchLogs.find(patch => patch.name === "Update 45: Tau" && patch.url?.startsWith("https://forums.warframe.com/topic/"));
    const tauLines = tau?.fixes?.split("\n").map(line => line.trimEnd()) ?? [];
    const replacement = tauLines.find(line => line.startsWith("Now that Kullervo Prime Access is available, the following items have been added to the Prime Vault"));
    const legendStart = tauLines.indexOf("Note: Individual Accessories can also be purchased individually!");
    const legendEnd = tauLines.findIndex((line, index) => index > legendStart && line.startsWith("Tau Steel Path"));
    const legendStore = tauLines.find(line => line.startsWith("Varzia has a new Prime Legends store where you can purchase Packs and more with Regal Aya."));
    const legendItems = new Map(legendStart >= 0 && legendEnd > legendStart && legendStore
        ? tauLines.slice(legendStart + 1, legendEnd).filter(line => line.endsWith(" Prime Syandana")).map(name => [normKey(name), name]) : []);
    const patchRef = tau?.url && patches ? { url: tau.url, revision: "patch-notes/pc/45-0-0", sha256: patches.sha256 } : undefined;
    const dayOfDeadBundles = ["Day of the Dead Threads", "Day of the Dead Threads II"].map(title => [title, wikiSection(corpus, title, "Lead")] as const);
    for (const heading of ["Market", "Market > Bundle-exclusive", "Prime Access/Resurgence"]) {
        const section = wikiSection(corpus, "Syandana", heading);
        if (!section) continue;
        for (const table of parseWikitextTables(section.wikitext, section.locator)) {
            if (table.headers.length !== 3 || table.headers[0] !== "Syandana" || table.headers[1] !== "Flavor Text"
                || table.headers[2] !== (heading === "Market > Bundle-exclusive" ? "Bundle" : "Acquisition")) continue;
            for (const row of table.rows) {
                const itemCell = row.rawCells[0]?.trim();
                const label = itemCell?.match(/^\[\[File:[^\n]+\]\]<br\s*\/?\s*>\s*\[\[([^\]|]+)(?:\|[^\]]+)?\]\]$/i)?.[1];
                const listing = row.rawCells[2]?.trim();
                if (!label || !listing) continue;
                const { resolution } = resolver.resolveLabel(label, { preferredNamespace: "items" });
                if (!resolution.canonicalId?.startsWith("items:/Lotus/")) continue;
                if (!exportCustoms[resolution.canonicalId.slice("items:".length)] && (heading === "Prime Access/Resurgence"
                    || !resolution.canonicalId.startsWith("items:/Lotus/Upgrades/Skins/Scarves/"))) continue;
                const primarySources = [wikiSource(section.page, row.locator, `${itemCell}\n${listing}`)] as const;
                if (heading === "Prime Access/Resurgence") {
                    const prime = /^Acquired by purchasing \[\[Prime Access#([^|]+)\|\1 Access\]\], or from \[\[Prime Resurgence\]\] for (\d+) \{\{Resource\|Regal Aya\}\} when it is in rotation\.$/.exec(listing);
                    if (!prime?.[1]?.endsWith(" Prime") || !section.wikitext.includes("Originally available exclusively through their respective Warframes' [[Prime Access]] bundles")) continue;
                    const accessLabel = `${prime[1]} Access`;
                    const legendName = legendItems.get(normKey(label));
                    const legend = patchRef && legendName && legendStore;
                    appendWikiOccurrence(out, { section: "PrimeSyandanaResurgence", sourceId: "data:vendor/relay/varzia", sourceLabel: "Varzia (Prime Resurgence)",
                        rawReward: label, chance: 1, chanceSemantics: "vendor_offer", availability: legend ? "current" : "rotating", prerequisiteIds: [PR.HUB_RELAY],
                        ...(legend ? { sourceVariant: "Prime Legends", patchSource: { ...patchRef!, locator: "Update 45: Tau#Prime Legends",
                            excerpt: `${legendStore}\n${tauLines[legendStart]}\n${legendName}` } } : {}),
                        costs: [{ kind: "currency", currencyOrItemId: "currency:regal-aya", rawLabel: "Regal Aya", amount: Number(prime[2]), consumed: true }],
                        primarySources }, resolution);
                    if (patchRef && replacement && accessLabel !== "Kullervo Prime Access") appendWikiOccurrence(out, {
                        section: "PrimeSyandanaAccess", sourceId: "data:market/prime-access", sourceLabel: accessLabel,
                        sourceVariant: `${accessLabel} · Accessories`, availabilityWindow: "Original Prime Access ended",
                        rawReward: label, chance: 1, chanceSemantics: "market_offer", availability: "conditional", isEvent: true, primarySources,
                        patchSource: { ...patchRef, locator: "Update 45: Tau#Kullervo Prime Access", excerpt: replacement },
                    }, resolution);
                    continue;
                }
                // A season gate applies to both prices, but the bundle's price is not the direct price of the component.
                const season = /\[\[(Halloween|Tennobaum)\]\]/.exec(listing)?.[1];
                const unavailable = listing.startsWith("Not available.");
                const dayOfDead = season === "Halloween" && /Day Of The Dead/i.test(label) && !unavailable;
                const dedicated = dayOfDead ? wikiSection(corpus, label.replace(/Day Of The Dead/i, "Day of the Dead"), "Acquisition") : undefined;
                const exactSale = dedicated?.wikitext.split("\n").find(line => line.startsWith("Sold during [[Halloween]] only. Purchaseable from the [[Market]] for "));
                const seasonal = season ? { availability: unavailable ? "historical" as const : "rotating" as const,
                    availabilityWindow: dayOfDead && exactSale ? "Day of the Dead Market, when the event offer returns" : `${unavailable ? "Originally during" : "During"} ${season}`,
                    isEvent: true } : {};
                const proofs = dedicated && exactSale ? [...primarySources, wikiSource(dedicated.page, dedicated.locator, exactSale)] as const : primarySources;
                const direct = /(?:[Pp]urchaseable from the \[\[Market\]\](?: during \[\[Tennobaum\]\])?|[Pp]urchaseable during \[\[Tennobaum\]\] from the \[\[Market\]\]) for \{\{pc\|([\d,]+)\}\}/.exec(listing);
                if (season && direct?.[1]) {
                    appendWikiOccurrence(out, { ...seasonal, section: "SeasonalMarketSyandanas", sourceId: "data:market/platinum",
                        sourceLabel: "In-Game Market", rawReward: label, chance: 1, chanceSemantics: "market_offer",
                        costs: [{ kind: "platinum", currencyOrItemId: "currency:platinum", rawLabel: "Platinum", amount: Number(direct[1].replaceAll(",", "")), consumed: true }],
                        primarySources: proofs }, resolution);
                }
                const offer = direct ? /, or as a bundled item from \[\[([^\]|]+)\]\] for \{\{pc\|([\d,]+)\}\}\.$/i.exec(listing)
                    : /^Only obtainable by purchasing the \[\[([^\]|]+)\]\] from the \[\[Market\]\] for \{\{pc\|([\d,]+)\}\}\.$/i.exec(listing);
                const addBundle = (bundle: string, amount: number, sources: typeof proofs | readonly [PassBPrimarySourceRef, ...PassBPrimarySourceRef[]]) => {
                    appendWikiOccurrence(out, { ...seasonal, section: "SyandanaMarketBundles", sourceId: "data:market/platinum", sourceLabel: `In-Game Market — ${bundle}`,
                        rawReward: label, chance: 1, chanceSemantics: "market_offer", marketBundleTitle: bundle,
                        costs: [{ kind: "platinum", currencyOrItemId: "currency:platinum", rawLabel: "Platinum", amount, consumed: true }],
                        primarySources: sources }, resolution);
                };
                if (offer) addBundle(offer[1]!, Number(offer[2]!.replaceAll(",", "")), proofs);
                else {
                    const accessories = /, or as a bundled item from \[\[([^\]|]+)\]\] for \{\{pc\|([\d,]+)\}\} for the accessory pack\.$/.exec(listing);
                    if (accessories) {
                        const source = wikiSection(corpus, accessories[1]!, "Lead");
                        const price = source?.wikitext.match(/^A '''([^'\n]+ Accessories Bundle)''' that omits .+ is also available for \{\{pc\|([\d,]+)\}\}\.$/m);
                        if (source && price && price[2] === accessories[2]) addBundle(price[1]!, Number(price[2]!.replaceAll(",", "")),
                            [...proofs, wikiSource(source.page, source.locator, price[0])]);
                    }
                    // The Syandana table sometimes only links the collection; the
                    // named collection must actually list this component and price.
                    for (const [, bundle] of listing.matchAll(/\[\[([^|\]]+ Collection)(?:\|[^\]]+)?\]\]/g)) {
                        const lead = wikiSection(corpus, bundle!, "Lead");
                        const sale = wikiSection(corpus, bundle!, "Acquisition");
                        const includes = lead?.wikitext.split("\n").find(line => /^\|\s*Includes\s*=/.test(line) && line.includes(`{{Cosmetic|${label}}}`));
                        const price = sale?.wikitext.match(/^The '''\{\{PAGENAME\}\}''' can be (?:bought|purchased) from the \[\[Market\]\] for \{\{pc\|([\d,]+)\}\}\.$/m);
                        if (lead && sale && includes && price) addBundle(bundle!, Number(price[1]!.replaceAll(",", "")),
                            [...proofs, wikiSource(lead.page, lead.locator, includes), wikiSource(sale.page, sale.locator, price[0])]);
                    }
                }
                if (dayOfDead && exactSale) {
                    const illustration = /^\[\[File:([^\n\]|]+?)(?:\|[^\n]+)?\]\]/i.exec(itemCell ?? "")?.[1];
                    if (!illustration) continue;
                    for (const [bundle, source] of dayOfDeadBundles) {
                        if (!source || bundle === offer?.[1] || !source.wikitext.includes(`The '''${bundle}''' bundle can be purchased for a limited time from the [[Market]].`)) continue;
                        const membership = source.wikitext.split("\n").find(line => normKey(line.split("|", 1)[0]!) === normKey(illustration));
                        const price = source.wikitext.match(/^\|'''Bundle Price''' \|\| \{\{pc\|(\d+)\}\}/m);
                        if (membership && price) addBundle(bundle, Number(price[1]), [...proofs, wikiSource(source.page, source.locator, `${price[0]}\n${membership}`)]);
                    }
                }
            }
        }
    }
    // An individually offered cosmetic may document its collection only on its own page.
    const aculea = wikiSection(corpus, "Aculea Syandana", "Acquisition");
    const collection = aculea?.wikitext.match(/^Purchased from the \[\[Market\]\] for \{\{pc\|\d+\}\} or as part of the \[\[([^|\]]+ Collection)\]\]\.$/m);
    if (aculea && collection) {
        const rawReward = aculea.page.resolvedTitle;
        const marketBundleTitle = collection[1]!;
        const lead = wikiSection(corpus, marketBundleTitle, "Lead");
        const sale = wikiSection(corpus, marketBundleTitle, "Acquisition");
        const includes = lead?.wikitext.split("\n").find(line => /^\|\s*Includes\s*=/.test(line) && line.includes(`{{Cosmetic|${rawReward}}}`));
        const price = sale?.wikitext.match(/^The '''\{\{PAGENAME\}\}''' can be (?:bought|purchased) from the \[\[Market\]\] for \{\{pc\|([\d,]+)\}\}\.$/m);
        const { resolution } = resolver.resolveLabel(rawReward, { preferredNamespace: "items" });
        if (lead && sale && includes && price && resolution.canonicalId
            && !out.some(occ => occ.canonicalId === resolution.canonicalId && occ.marketBundleTitle === marketBundleTitle)) {
            appendWikiOccurrence(out, { section: "SyandanaMarketBundles", sourceId: "data:market/platinum", sourceLabel: `In-Game Market — ${marketBundleTitle}`,
                rawReward, marketBundleTitle, chance: 1, chanceSemantics: "market_offer", availability: "current",
                costs: [{ kind: "platinum", currencyOrItemId: "currency:platinum", rawLabel: "Platinum", amount: Number(price[1]!.replaceAll(",", "")), consumed: true }],
                primarySources: [wikiSource(aculea.page, aculea.locator, collection[0]), wikiSource(lead.page, lead.locator, includes), wikiSource(sale.page, sale.locator, price[0])],
            }, resolution);
        }
    }
    const current = wikiSection(corpus, "Laenta Prime Syandana", "Acquisition");
    const currentIdentity = resolver.resolvePath("/Lotus/Upgrades/Skins/Scarves/KullervoPrimeSyandana");
    const laenta = current?.wikitext.split("\n").find(line => line.startsWith("Acquired by purchasing the [[Prime Access#Kullervo Prime|Kullervo Prime Access]],"));
    const accessory = tauLines.find(line => line.startsWith("Image Description: Kullervo Prime backs us as he models the Laenta Prime Syandana."));
    if (current && laenta && accessory && replacement && patchRef) {
        const rawReward = current.page.resolvedTitle;
        if (currentIdentity.canonicalId && resolver.catalog.recordsById[currentIdentity.canonicalId as CatalogId]?.displayName === rawReward) {
            appendWikiOccurrence(out, { section: "PrimeSyandanaAccess", sourceId: "data:market/prime-access", sourceLabel: "Kullervo Prime Access",
                sourceVariant: "Kullervo Prime Access · Accessories", rawReward, chance: 1, chanceSemantics: "market_offer", availability: "current", isEvent: true,
                patchSource: { ...patchRef, locator: "Update 45: Tau#Kullervo Prime Access", excerpt: `${accessory}\n${replacement}` },
                primarySources: [wikiSource(current.page, current.locator, laenta)],
            }, currentIdentity);
        }
    }
}

/** The price column is Regal Aya, not an equipment quantity or the price of the whole pack. */
function appendVarziaEquipmentOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    drones: Readonly<Record<string, PublicExportMarketRecord>>, flavour: Readonly<Record<string, PublicExportMarketRecord>>,
    dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const wares = wikiSection(corpus, "Prime Resurgence", "Details > Current Rewards");
    const lead = wikiSection(corpus, "Prime Resurgence", "Lead");
    const cadence = lead?.wikitext.split("\n").find(line => line.startsWith("Varzia's Prime wares from the '''[[Prime Vault]]''' change on a monthly basis"));
    if (!wares || !lead || !cadence) return;
    const targets = new Map<string, { path: string; exportLocator: string }>();
    for (const [label, path, file, rows] of [
        ["Titan Extractor Prime", "/Lotus/Types/Ship/AdvancedResourceDrone", "ExportDrones.json", drones],
        ["Distilling Extractor Prime", "/Lotus/Types/Ship/AdvancedUcResourceDrone", "ExportDrones.json", drones],
        ["Infested Orbiter Decorations", "/Lotus/Types/Game/ShipScenes/NidusPrimeScene", "ExportFlavour.json", flavour],
    ] as const) {
        if (resolveDictString(rows[path]?.name, dict) === label) targets.set(label, { path, exportLocator: `${file}#${path}.name` });
    }
    const observed = new Map<string, { price: number; proof: PassBPrimarySourceRef } | null>();
    for (const [i, [, table]] of [...wares.wikitext.matchAll(/^\{\|[^\n]*data-tableid="CollectedPrimes"[^\n]*\n([\s\S]*?)^\|\}/gm)].entries()) {
        const column = table?.split("\n").find(line => line.startsWith("!") && line.endsWith("|{{Resource|Regal Aya}}"));
        if (!table || !column) continue;
        for (const [line, cell, amount] of table.matchAll(/^\|- data-rowid="[^"\n]+"\n\|(\[\[[^\n]+\]\])\n\|(?:Equipment|Accessory)\n\|(\d+)$/gm)) {
            const label = stripWikitextMarkup(cell!);
            if (!targets.has(label)) continue;
            const price = Number(amount);
            const other = observed.get(label);
            if (other === undefined) observed.set(label, { price, proof: wikiSource(wares.page, `${wares.locator} :: CollectedPrimes[${i + 1}] :: ${label}`, `${column}\n${line}`) });
            else if (other && other.price !== price) observed.set(label, null);
        }
    }
    const rotation = wikiSource(lead.page, lead.locator, cadence);
    for (const [rawReward, offer] of observed) {
        if (!offer) continue;
        const { path, exportLocator } = targets.get(rawReward)!;
        appendWikiOccurrence(out, { section: "VarziaEquipmentOffers", sourceId: "data:vendor/relay/varzia", sourceLabel: "Varzia (Prime Resurgence)",
            rawReward, unwrappedPath: path, chance: 1, chanceSemantics: "vendor_offer", availability: "rotating", availabilityWindow: "When in rotation",
            costs: [{ kind: "currency", currencyOrItemId: "currency:regal-aya", rawLabel: "Regal Aya", amount: offer.price, consumed: true }],
            prerequisiteIds: [PR.HUB_RELAY], exportLocator, primarySources: [offer.proof, rotation],
        }, resolver.resolvePath(path));
    }
}

/** Keep the reusable blueprint entitlement separate from the pre-built drone.
 * The Prime Legends pack sections are not projected in the retained corpus. */
export function appendPrimeLegendsExtractorBlueprintOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    patches: PinnedPatchLogs | null, recipes: Readonly<Record<string, ExportRecipeDef>>,
    drones: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const title = "Prime Legends";
    const page = corpus?.getPageObservation("warframe_wiki", title);
    if (!isPinnedWikiObservation(page, title) || page.revid !== 2835000
        || page.sha256 !== "5fe5eb9cb62431bbe5d9966ad85fb9fd3212aa8dc292f9dd3b268ffe8bbbc3e1") return;
    const patch = patches?.patchLogs.find(row => row.name === "Update 45: Tau")?.fixes;
    const store = patch?.match(/^Varzia has a new Prime Legends store where you can purchase Packs and more with Regal Aya\.[^\n]+$/m)?.[0];
    const complete = patch?.match(/^Complete Pack: Contains the Strike and Accessories pack contents and 10,000 Endo$/m)?.[0];
    if (!patches || !store || !complete) return;

    const sourceId = "data:vendor/relay/varzia";
    const includeBlueprints = "** Frost, Mag, Ember and Rhino's Accessories Packs also include the Titan or Distilling Extractors and their blueprints.";
    const packPrices = "Varzia offers three packs for each Warframe that is part of the Prime legends program. Unlike Varzia's [[Prime Resurgence]] wares, Prime Legends packs are reduced in price if some items are already owned.";
    const packRule = wikiSource(page, `${title}#Varzia`, `${packPrices}\n${includeBlueprints}`);
    const patchSource = { url: "https://www.warframe.com/en/patch-notes/pc/45-0-0", revision: "patch-notes/pc/45-0-0",
        sha256: patches.sha256, locator: "Update 45: Tau#Prime Legends", excerpt: `${store}\n${complete}` };
    for (const [drone, name, frames] of [
        ["AdvancedResourceDrone", "Titan Extractor", ["Ember Prime", "Frost Prime"]],
        ["AdvancedUcResourceDrone", "Distilling Extractor", ["Mag Prime", "Rhino Prime"]],
    ] as const) {
        const path = `/Lotus/Types/Recipes/Drones/${drone}Blueprint`;
        const result = `/Lotus/Types/Ship/${drone}`;
        const recipe = recipes[path];
        if (recipe?.resultType !== result || recipe.consumeOnUse !== false || recipe.num !== 1
            || resolveDictString(drones[result]?.name, dict) !== `${name} Prime`) continue;
        const resolution = resolver.resolvePath(path);
        for (const frame of frames) {
            const listing = wikiSource(page, `${title}#Prime_Legends`, `* {{WF|${frame}}}\n** [[${name}]] Prime`);
            for (const pack of ["Accessories Pack", "Complete Pack"]) {
                appendWikiOccurrence(out, { section: "VarziaEquipmentOffers", sourceId, sourceLabel: "Varzia (Prime Legends)",
                    sourceVariant: "Prime Legends", sourceLocation: "Maroo's Bazaar", stage: `${frame} ${pack}`,
                    rawReward: `${name} Prime Blueprint`, unwrappedPath: path, chance: 1, chanceSemantics: "vendor_offer",
                    availability: "current", costsDisposition: "unknown", prerequisiteIds: [PR.HUB_RELAY],
                    exportLocator: `ExportRecipes.json#${path}.resultType`, primarySources: [packRule, listing], patchSource,
                }, resolution);
            }
        }
    }
}

function appendConclavePromotions(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null, resolver: CatalogResolverContext) {
    const ranks = wikiSection(corpus, "Conclave", "Ranks");
    const offers = wikiSection(corpus, "Conclave", "Offerings > Rank 3: Tempest");
    const perk = ranks?.wikitext.match(/^\|.*\bOne free Tempest-rank \[\[Mod\]\] or \[\[Sigil\]\]$/m)?.[0];
    if (!ranks || !offers || !perk) return;
    const perkRef = wikiSource(ranks.page, ranks.locator, perk);
    for (const match of offers.wikitext.matchAll(/^\{\{SynOfferBox\|[^|]+\|([^|]+)\|([^|]+)\|[\d,]+\|Rank 3: Tempest\}\}$/gm)) {
        const rawReward = match[2]!;
        const { resolution } = resolver.resolveLabel(rawReward, { preferredNamespace: match[1] === "Sigils" ? "items" : "mods" });
        if (!(resolution.canonicalId?.startsWith("mods:/Lotus/") || (match[1] === "Sigils" && resolution.canonicalId?.startsWith("items:/Lotus/")))) continue;
        appendWikiOccurrence(out, { section: "ConclavePromotionChoices", sourceId: "data:conclave/tempest", sourceLabel: "Conclave", rawReward,
            stage: "Rank 3 promotion", chance: 1, chanceSemantics: "deterministic", availability: "unknown", costs: [], prerequisiteIds: [PR.SYNDICATE_CONCLAVE_RANK3],
            primarySources: [wikiSource(offers.page, offers.locator, match[0]), perkRef],
        }, resolution);
    }
}

function parsedItemCost(resolver: Pick<CatalogResolverContext, "resolveLabel">, label: string, amount: number): OccurrenceCost | undefined {
    const { resolution } = resolver.resolveLabel(label, { preferredNamespace: "items" });
    if (resolution.resolutionStatus === "resolved_exact" && resolution.canonicalId?.startsWith("items:/Lotus/")
        && Number.isSafeInteger(amount) && amount > 0) {
        return { kind: "item", currencyOrItemId: resolution.canonicalId, rawLabel: label, amount, consumed: true };
    }
}

export function appendHunhowOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel">) {
    const tower = wikiSection(corpus, "Pontis Tower", "Rooms > Hunhow");
    const access = wikiSection(corpus, "Pontis Tower", "Lead");
    const accessRule = access?.wikitext.split("\n").find(line => line.includes("available upon completion of [[Jade Shadows: Constellations]]"));
    if (!tower || !access || !accessRule || !tower.wikitext.includes("[[Hunhow]] sells various items for {{Resource|Emerald Talent}} and {{Resource|Crimson Talent}}")) return;
    const gate = wikiSource(access.page, access.locator, accessRule);
    const sourceId = "data:vendor/uranus-proxima/hunhow";
    const emitted = new Set<string>();
    function add(rawReward: string, costs: OccurrenceCost[], proof: PassBPrimarySourceRef) {
        const { resolution } = resolver.resolveLabel(rawReward, { sourceKey: sourceId });
        if (resolution.resolutionStatus !== "resolved_exact") return;
        const signature = JSON.stringify([resolution.canonicalId, costs.map(cost => [cost.currencyOrItemId, cost.amount])]);
        if (emitted.has(signature)) return;
        emitted.add(signature);
        appendWikiOccurrence(out, { section: "HunhowTalentOffers", sourceId, sourceLabel: "Hunhow, Pontis Tower", rawReward,
            chance: 1, chanceSemantics: "vendor_offer", costs, prerequisiteIds: [PR.JADE_SHADOWS_CONSTELLATIONS], primarySources: [proof, gate],
        }, resolution);
    }
    // Read the two currencies as alternative prices except for the explicit two-currency Trinket purchase.
    for (const table of parseWikitextTables(tower.wikitext, tower.locator)) {
        if (JSON.stringify(table.headers) !== JSON.stringify(["Item", "Type", "Crimson Talent", "Emerald Talent"])) continue;
        for (const row of table.rows) {
            const reward = stripWikitextMarkup(row.rawCells[0] ?? "");
            if (!reward || reward === "Hunhow's Trinket") continue;
            for (const [i, currency] of ["Crimson Talent", "Emerald Talent"].entries()) {
                const cell = /^\{\{StoreTableCell\|([\d,]+)\|([^|}]+)\}\}$/.exec(row.rawCells[i + 2]?.trim() ?? "");
                if (cell?.[2] !== currency) continue;
                const cost = parsedItemCost(resolver, currency, Number(cell[1]!.replaceAll(",", "")));
                if (cost) add(reward, [cost], wikiSource(tower.page, row.locator, row.rawCells.join(" || ")));
            }
        }
    }
    const trinket = wikiSection(corpus, "Hunhow's Trinket", "Acquisition");
    const trinketPrice = trinket?.wikitext.match(/^Hunhow's Trinket blueprint can be acquired after completing \[\[Jade Shadows: Constellations\]\], bought from .* for (\d+) \{\{Resource\|Emerald Talent\}\} and (\d+) \{\{Resource\|Crimson Talent\}\}\./m);
    if (trinket && trinketPrice) {
        const emerald = parsedItemCost(resolver, "Emerald Talent", Number(trinketPrice[1]));
        const crimson = parsedItemCost(resolver, "Crimson Talent", Number(trinketPrice[2]));
        if (emerald && crimson) add("Hunhow's Trinket Blueprint", [emerald, crimson], wikiSource(trinket.page, trinket.locator, trinketPrice[0]));
    }
    const warframe = wikiSection(corpus, "Sirius & Orion/Main", "Lead");
    const price = warframe?.wikitext.match(/^Alternatively, the blueprints can also be purchased from \[\[Hunhow\]\] in \[\[Pontis Tower\]\] with \{\{Resource\|Emerald Talent\}\} or \{\{Resource\|Crimson Talent\}\}, .+ Each component blueprint requires (\d+) and the main blueprint requires (\d+), totaling \d+ Emerald\/Crimson Talents\./m);
    if (warframe && price) {
        const proof = wikiSource(warframe.page, warframe.locator, price[0]);
        for (const component of ["", " Chassis", " Neuroptics", " Systems"]) {
            for (const currency of ["Crimson Talent", "Emerald Talent"]) {
                const cost = parsedItemCost(resolver, currency, Number(price[component ? 1 : 2]));
                if (cost) add(`Sirius & Orion${component} Blueprint`, [cost], proof);
            }
        }
    }
    for (const currency of ["Crimson Talent", "Emerald Talent"]) {
        const checklist = wikiSection(corpus, currency, `Item Checklist for ${currency}`);
        if (!checklist) continue;
        for (const table of parseWikitextTables(checklist.wikitext, checklist.locator)) {
            for (const row of table.rows) {
                const name = /^(\{\{Weapon\|(?:Pride|Wrath)\}\} (?:Blueprint|Handle|Blade))(?: \((?:Pride|Wrath)\))?$/.exec(row.rawCells[0]?.trim() ?? "");
                const costCell = /^\{\{StoreTableCell\|(\d+)\|([^|}]+)\}\}$/.exec(row.rawCells[2]?.trim() ?? "");
                if (!name || costCell?.[2] !== currency || row.cells[1] !== "Component") continue;
                // A parenthetical names the weapon that uses the component, not the component itself.
                const label = stripWikitextMarkup(name[1]!).replace(/ (Blade|Handle)$/, " $1 Blueprint");
                const cost = parsedItemCost(resolver, currency, Number(costCell[1]));
                if (cost) add(label, [cost], wikiSource(checklist.page, row.locator, row.rawCells.join(" || ")));
            }
        }
    }
}

/** Teshin sells the Drifter unlock together with the Warframe blueprint, not a second built Warframe weapon. */
function appendTeshinCaveBlueprints(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext): void {
    const cave = wikiSection(corpus, "Teshin's Cave", "Lead");
    const access = cave?.wikitext.split("\n").find(line => line.startsWith("It is accessible after completion of [[The Duviri Paradox]] [[quest]]."));
    if (!cave || !access) return;
    const gate = wikiSource(cave.page, cave.locator, access);
    for (const name of ["Sampotes", "Syam", "Argo & Vel", "Edun", "Azothane"]) {
        const stock = wikiSection(corpus, name, "Acquisition");
        const price = stock?.wikitext.match(/^The Blueprint for .+ can be purchased in \[\[Teshin's Cave\]\] for (\d+) \{\{Resource\|Pathos Clamp\}\} or \{\{pc\|(\d+)\}\}\. Purchasing using the former will unlock the \[\[Drifter\]\]-compatible version and the (?:blueprint for a \[\[Warframes\|Warframe\]\]-compatible version|\[\[Warframes\|Warframe\]\]-compatible blueprint); purchasing using the latter will unlock both versions\.$/m);
        if (!stock || !price) continue;
        const cost = parsedItemCost(resolver, "Pathos Clamp", Number(price[1]));
        if (!cost) continue;
        const rawReward = `${name} Blueprint`;
        const resolution = resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution;
        if (!resolution.canonicalId?.startsWith("items:/Lotus/Types/Recipes/Weapons/")) continue;
        appendWikiOccurrence(out, { section: "TeshinCaveBlueprintOffers", sourceId: "data:vendor/duviri/teshins-cave", sourceLabel: "Teshin's Cave",
            sourceLocation: "Teshin's Cave", rawReward, chance: 1, chanceSemantics: "vendor_offer", costs: [cost],
            availabilityWindow: "First unlock of the Drifter weapon", prerequisiteIds: [PR.DUVIRI_PARADOX],
            primarySources: [wikiSource(stock.page, stock.locator, price[0]), gate],
        }, resolution);
    }
}

function appendDocumentedHubOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext, existing: readonly IndependentOpportunityOccurrence[]): void {
    const inventory = new Set<string>();
    for (const group of [existing, out]) {
        for (const occ of group) {
            if (occ.chanceSemantics !== "vendor_offer" || occ.resolutionStatus !== "resolved_exact" || !occ.canonicalId || occ.duplicateOfOccurrenceId) continue;
            inventory.add(JSON.stringify([occ.sourceId, occ.canonicalId, occ.costs?.map(c => [c.currencyOrItemId, c.amount])]));
        }
    }
    function add(fact: Omit<WikiMechanicFact, "chance" | "chanceSemantics">, path?: string) {
        const resolution = path ? resolver.resolvePath(path) : resolver.resolveLabel(fact.rawReward, { preferredNamespace: "items", sourceKey: fact.sourceId }).resolution;
        if (!resolution.canonicalId || resolution.resolutionStatus !== "resolved_exact") return;
        const key = JSON.stringify([fact.sourceId, resolution.canonicalId, fact.costs?.map(c => [c.currencyOrItemId, c.amount])]);
        if (inventory.has(key)) return;
        inventory.add(key);
        appendWikiOccurrence(out, { ...fact, chance: 1, chanceSemantics: "vendor_offer" }, resolution);
    }
    const zorba = wikiSection(corpus, "Aspirant Zorba", "Wares");
    const kuvaCaps = wikiSection(corpus, "Kuva (Resource)", "Acquisition > Vendor Sources > Capped");
    const zorbaKuva = kuvaCaps?.wikitext.match(/^\*\{\{kc\|([\d,]+)\}\} can be purchased for (\d+) \{\{Resource\|Atramentum\}\} from \[\[Aspirant Zorba\]\] in \[\[Relays\]\], with a purchase limit of (\d+) per week, for a total of \{\{kc\|([\d,]+)\}\}\.$/m);
    const hunt = wikiSection(corpus, "Follie's Hunt", "Lead");
    const huntAccess = hunt?.wikitext.split("\n").find(line => line === "Access to this mission requires the completion of the [[Chains of Harrow]] quest.");
    if (zorba && hunt && huntAccess) {
        for (const [line, rawReward, price] of zorba.wikitext.matchAll(/^\{\{SynOfferBoxM\|[^|\n]+\|[^|\n]+\|([^|\n]+)\|Atramentum\|(\d+)(?:\|blueprint = t)?\}\}$/gm)) {
            const cost = parsedItemCost(resolver, "Atramentum", Number(price));
            if (!cost) continue;
            const kuva = /^Kuva \(([\d,]+)\)$/.exec(rawReward!);
            const { quantity, baseLabel } = parseRewardQuantity(rawReward!);
            const primarySources: [PassBPrimarySourceRef, ...PassBPrimarySourceRef[]] = [
                wikiSource(zorba.page, zorba.locator, line), wikiSource(hunt.page, hunt.locator, huntAccess),
            ];
            let availabilityWindow: string | undefined;
            if (kuva && kuvaCaps && zorbaKuva && zorbaKuva[1] === kuva[1] && Number(zorbaKuva[2]) === cost.amount
                && Number(kuva[1]!.replaceAll(",", "")) * Number(zorbaKuva[3]) === Number(zorbaKuva[4]!.replaceAll(",", ""))) {
                availabilityWindow = `Weekly limit ${zorbaKuva[3]}`;
                primarySources.push(wikiSource(kuvaCaps.page, kuvaCaps.locator, zorbaKuva[0]));
            }
            add({ section: "AspirantZorbaOffers", sourceId: "data:vendor/relay/aspirant-zorba", sourceLabel: "Aspirant Zorba",
                sourceLocation: "Relay", availabilityWindow, rawReward: kuva ? "Kuva" : baseLabel,
                quantity: kuva ? Number(kuva[1]!.replaceAll(",", "")) : quantity, costs: [cost], prerequisiteIds: [PR.HUB_RELAY, PR.CHAINS_HARROW],
                primarySources,
            }, kuva ? "/Lotus/Types/Items/MiscItems/Kuva" : undefined);
        }
    }
    const nightcap = wikiSection(corpus, "Nightcap", "Offerings > Wares");
    const nightcapLead = wikiSection(corpus, "Nightcap", "Lead");
    const deepmines = nightcapLead?.wikitext.split("\n").find(line => line.includes("whose access requires completion of [[The New War]]"));
    if (nightcap && nightcapLead && deepmines) {
        for (const [line, rawReward, price, rank] of nightcap.wikitext.matchAll(/^\{\{SynOfferBoxF\|[^|\n]+\|[^|\n]+\|(Shooms(?: Poster)?)\|(\d+)\|Rank (\d+): [^|}]+\}\}$/gm)) {
            const cost = parsedItemCost(resolver, "Fergolyte", Number(price));
            if (!cost) continue;
            add({ section: "NightcapDocumentedOffers", sourceId: "data:vendor/fortuna/nightcap", sourceLabel: "Nightcap",
                sourceLocation: "Fortuna — The Airlock", rawReward: rawReward!, costs: [cost],
                prerequisiteIds: [PR.NEW_WAR, `syndicate_nightcap_rank${rank}`],
                primarySources: [wikiSource(nightcap.page, nightcap.locator, line), wikiSource(nightcapLead.page, nightcapLead.locator, deepmines)],
            });
        }
        const vapor = nightcap.wikitext.match(/^\{\{SynOfferBoxF\|VaporSpecter\.png\|Vapor Specter\|Vapor Specter X (\d+) Blueprint\|(\d+)\|Rank (\d+): [^|}]+\|blueprint = t\}\}$/m);
        const cap = nightcap.wikitext.match(/^.+the \[\[Vapor Specter\]\] has a purchase limit of (\d+) per week\.$/m);
        const cost = vapor && parsedItemCost(resolver, "Fergolyte", Number(vapor[2]));
        if (vapor && cap && cost) add({ section: "NightcapDocumentedOffers", sourceId: "data:vendor/fortuna/nightcap", sourceLabel: "Nightcap",
            sourceLocation: "Fortuna — The Airlock", rawReward: `Vapor Specter x${vapor[1]} Blueprint`, costs: [cost],
            availability: "current", availabilityWindow: `Weekly limit ${cap[1]}`, prerequisiteIds: [PR.NEW_WAR, `syndicate_nightcap_rank${vapor[3]}`],
            primarySources: [wikiSource(nightcap.page, nightcap.locator, `${vapor[0]}\n${cap[0]}`), wikiSource(nightcapLead.page, nightcapLead.locator, deepmines)],
        }, "/Lotus/Types/Recipes/Components/BronzeSpectreBlueprint");
    }
    const amir = wikiSection(corpus, "Amir", "Offerings > Fables & Frontiers Store");
    const shop = amir?.wikitext.split("\n").find(line => line.startsWith("After opening Höllvandeim in the [[Höllvania Central Mall]], Amir sells items"));
    if (amir && shop) for (const [line, rawReward, amount] of amir.wikitext.matchAll(/^DominionOfHöllvandeimScene\.png\|\[\[Captura\|(Dominion of Höllvandeim Scene)\]\]<br \/ >\{\{sc\|([\d,]+)\}\}$/gm)) {
        add({ section: "AmirFablesOffers", sourceId: "data:vendor/hollvania/the-hex", sourceLabel: "Amir Beckett", rawReward: rawReward!,
            sourceLocation: "Amir Beckett, Höllvania Central Mall", prerequisiteIds: [PR.THE_HEX],
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/the-hex", rawLabel: "Hex Standing", amount: Number(amount!.replaceAll(",", "")), consumed: true }],
            primarySources: [wikiSource(amir.page, amir.locator, `${shop}\n${line}`)],
        });
    }
    for (const component of ["Casing", "Engine", "Pod", "Weapon Pod"]) {
        const rawReward = `Damaged Necramech ${component}`;
        const page = wikiSection(corpus, rawReward, "Acquisition");
        const price = page?.wikitext.match(/^\* Can be purchased from \[\[Father\]\] for \{\{sc\|([\d,]+)\}\} \{\{Faction\|Entrati\}\} \[\[Standing\]\]\.$/m);
        const history = wikiSection(corpus, rawReward, "Patch History");
        const move = history?.wikitext.split("\n").find(line => line === "*Moved Damaged Necramech pieces from Necraloid’s offerings in the Necralisk to Father.");
        if (!page || !price || !history || !move) continue;
        add({ section: "FatherDamagedNecramechOffers", sourceId: "data:vendor/deimos/father", sourceLabel: "Father",
            sourceLocation: "Necralisk", rawReward, prerequisiteIds: [PR.HEART_OF_DEIMOS],
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/entrati", rawLabel: "Entrati Standing", amount: Number(price[1]!.replaceAll(",", "")), consumed: true }],
            primarySources: [wikiSource(page.page, page.locator, price[0]), wikiSource(history.page, history.locator, move)],
        });
    }
    const claws = wikiSection(corpus, "Keratinos", "Acquisition");
    const clawsPrice = claws?.wikitext.match(/^Keratinos are acquired by reaching '''Rank 0 - Neutral''' with the \[\[Entrati\]\]\. \[\[Father\]\] sells the main blueprint for \{\{sc\|[\d,]+\}\} and component blueprints for \{\{sc\|([\d,]+)\}\};/m);
    if (claws && clawsPrice) {
        add({ section: "FatherBlueprintOffers", sourceId: "data:vendor/deimos/father", sourceLabel: "Father", sourceLocation: "Necralisk",
            rawReward: "Keratinos Blades Blueprint", prerequisiteIds: [PR.HEART_OF_DEIMOS],
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/entrati", rawLabel: "Entrati Standing", amount: Number(clawsPrice[1]!.replaceAll(",", "")), consumed: true }],
            primarySources: [wikiSource(claws.page, claws.locator, clawsPrice[0])],
        }, "/Lotus/Types/Recipes/Weapons/WeaponParts/InfTransformClawsWeaponBladeBlueprint");
    }
    const arcane = wikiSection(corpus, "Arcane Steadfast", "Effect");
    const crystals = arcane?.wikitext.match(/^\{\{Acquisition\|.*purchased from \[\[Otak\]\] for (\d+) \{\{Resource\|Belric Crystal Fragment\}\} and \{\{Resource\|Rania Crystal Fragment\}\} each,.*$/m);
    if (arcane && crystals) {
        const costs = ["Belric Crystal Fragment", "Rania Crystal Fragment"].map(label => parsedItemCost(resolver, label, Number(crystals[1])));
        if (costs.every(cost => cost !== undefined)) {
            add({ section: "OtakDocumentedOffers", sourceId: "data:vendor/deimos/otak", sourceLabel: "Otak — Unearth Citrine",
                sourceLocation: "Necralisk", rawReward: "Arcane Steadfast", costs, prerequisiteIds: [PR.HEART_OF_DEIMOS],
                primarySources: [wikiSource(arcane.page, arcane.locator, crystals[0])],
            }, "/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast");
        }
    }
    const dogDays = wikiSection(corpus, "Dog Days", "Offerings");
    const dogDaysLead = wikiSection(corpus, "Dog Days", "Lead");
    const recurring = dogDaysLead?.wikitext.split("\n").find(line => line.startsWith("'''Dog Days''' is an annual [[Tactical Alert]] event"));
    if (dogDays && dogDaysLead && recurring && dogDays.wikitext.includes("which can be traded to [[Nakak]] in [[Cetus]] for rewards")) {
        const event = wikiSource(dogDaysLead.page, dogDaysLead.locator, recurring);
        for (const [line, rawReward, price] of dogDays.wikitext.matchAll(/^\| (Dog Days Night Scene|Hydroid's Relay Scene) \|\| \[\[Captura\]\] \|\| \{\{StoreTableCell\|(\d+)\|Nakak Pearl\}\}$/gm)) {
            const cost = parsedItemCost(resolver, "Nakak Pearls", Number(price));
            if (!cost) continue;
            add({ section: "NakakDogDaysOffers", sourceId: "data:vendor/cetus/nakak/dog-days", sourceLabel: "Nakak — Dog Days",
                sourceLocation: "Cetus", rawReward: rawReward!, costs: [cost], availability: "rotating", isEvent: true,
                availabilityWindow: "Dog Days", prerequisiteIds: [PR.HUB_CETUS], primarySources: [wikiSource(dogDays.page, dogDays.locator, line), event],
            });
        }
    }
    const naberus = wikiSection(corpus, "Nights of Naberus", "Previous Dates");
    const dates = naberus?.wikitext.match(/^\|October 1, 2026 @ 11:00 a\.m\. ET \(all platforms\).*\n\|November 2, 2026 @ 11:00 a\.m\. ET \(all platforms\)$/m)?.[0];
    const year = naberus?.wikitext.split("{{CustomCollapsible|2026 Offerings|2026}}")[1]?.split("{{CustomCollapsible/End}}", 1)[0];
    if (naberus && dates && year) {
        for (const [image, rawReward, price, path] of [
            ["NaberusEphemera.png", "Naberus Ephemera Blueprint", "45", "/Lotus/Types/Recipes/WarframeSkins/AvatarBatBlueprint"],
            ["Basmu.png", "Basmu Blueprint", "125", undefined],
            ["Sheev.png", "Sheev Blueprint", "125", "/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeSortieBlueprint"],
            ["CetiLacera.png", "Ceti Lacera Blueprint", "125", "/Lotus/Types/Recipes/Weapons/OperationsLaceraBlueprint"],
            ["BallroomSimulacrum.png", "The Ballroom Simulacrum", "55", "/Lotus/Types/Items/DangerRoom/DangerRoomTileArena"],
            ["MonarcierroDayoftheDeadSyandana.png", "Monarcierro Day of the Dead Syandana", "125", undefined],
        ] as const) {
            const line = year.split("\n").find(row => row.startsWith(`${image} `) && row.endsWith(`<br>(${price} {{Resource|Mother Token}})`));
            if (!line) continue;
            const paidFor = stripWikitextMarkup(line.split("|").slice(2).join("|").split("<br>")[0]!).replace(/^The /, "");
            if (!normKey(rawReward).endsWith("ephemera blueprint") && normKey(paidFor) !== normKey(rawReward.replace(/^The /, ""))) continue;
            const cost = parsedItemCost(resolver, "Mother Token", Number(price));
            if (!cost) continue;
            add({ section: "NaberusSeasonalOffers", sourceId: "data:vendor/deimos/daughter", sourceLabel: "Daughter — Nights of Naberus",
                sourceLocation: "Necralisk", rawReward, costs: [cost], availability: "historical", isEvent: true,
                availabilityWindow: "October 1 – November 2, 2026", prerequisiteIds: [PR.HEART_OF_DEIMOS],
                primarySources: [wikiSource(naberus.page, naberus.locator, `${dates}\n${line}`)],
            }, path);
        }
    }
    const fosfor = wikiSection(corpus, "Fosfor", "Acquisition");
    const synthicator = fosfor?.wikitext.match(/^The reusable Fosfor blueprints can be bought from \[\[Nakak\]\] in \[\[Cetus\]\]\. The actual price of buying the blueprints changes daily, though the payment will always be in \[\[Plains of Eidolon\]\]-exclusive resources\.$/m);
    if (fosfor && synthicator) {
        const proof = wikiSource(fosfor.page, fosfor.locator, synthicator[0]);
        for (const [variant, suffix] of [["Blau", "Blue"], ["Rahd", "Red"]] as const) {
            add({ section: "NakakSynthicatorOffers", sourceId: "data:vendor/cetus/nakak/synthicator-blueprints", sourceLabel: "Nakak — Synthicator Blueprints",
                sourceLocation: "Cetus", rawReward: `Fosfor ${variant} Blueprint`, costsDisposition: "unknown",
                availability: "rotating", availabilityWindow: "Daily resource price", prerequisiteIds: [PR.HUB_CETUS], primarySources: [proof],
            }, `/Lotus/Types/Recipes/SynthicatorRecipes/Flare${suffix}Blueprint`);
        }
    }
    const glast = wikiSection(corpus, "Adversary System/Weapons", "Tenet Acquisition (Ergo Glast)");
    const owned = wikiSection(corpus, "Tenet Ferrox", "Acquisition");
    const glastCost = glast?.wikitext.match(/^\{\{PAGENAME\}\} is purchased from \[\[Ergo Glast\]\] of \{\{Faction\|The Perrin Sequence\}\} in any \[\[Relay\]\] for (\d+) \{\{Resource\|Corrupted Holokey\}\} .+ cycled every (\d+) days\.$/m);
    if (glast && owned && glastCost && owned.wikitext.trim() === "{{Transclude|Adversary System/Weapons#Tenet Acquisition (Ergo Glast)}}") {
        const cost = parsedItemCost(resolver, "Corrupted Holokey", Number(glastCost[1]));
        if (cost) add({ section: "GlastDocumentedOffers", sourceId: "data:vendor/relay/ergo-glast", sourceLabel: "Ergo Glast",
            sourceLocation: "Relay", rawReward: "Tenet Ferrox", costs: [cost], availability: "rotating", availabilityWindow: `Stock cycles every ${glastCost[2]} days`,
            prerequisiteIds: [PR.HUB_RELAY], primarySources: [wikiSource(owned.page, owned.locator, owned.wikitext.trim()), wikiSource(glast.page, glast.locator, glastCost[0])],
        });
    }
}

function appendAcrithisOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext, existing: readonly IndependentOpportunityOccurrence[]) {
    const sourceId = "data:vendor/duviri/acrithis";
    const known = new Set(existing.filter(occ => occ.sourceId === sourceId && occ.canonicalId && occ.costs)
        .map(occ => JSON.stringify([occ.canonicalId, occ.costs!.map(cost => [cost.currencyOrItemId, cost.amount])])));
    const wares = wikiSection(corpus, "Acrithis", "Offerings > Wares");
    const stock = wares?.wikitext.match(/^;Weekly Rotation \(5 of below\)\nResets every Monday 0:00 UTC$/m)?.[0];
    if (wares && stock) {
        const weekly = wares.wikitext.split(/^;Daily Rotation$/m, 1)[0]!;
        for (const [line, display, currency, price] of weekly.matchAll(/^\{\{AcrithisOffering\|image=[^|\n]+\|link=[^|\n]+\|display=([^|\n]+)\|match=[^|\n]+\|currency=([^|\n]+)\|cost=(\d+)(?:\|blueprint=t)?\}\}$/gm)) {
            const { parsed, resolution } = resolver.resolveLabel(display!, { sourceKey: sourceId });
            const cost = parsedItemCost(resolver, currency!, Number(price));
            if (!resolution.canonicalId || !cost) continue;
            const signature = JSON.stringify([resolution.canonicalId, [[cost.currencyOrItemId, cost.amount]]]);
            if (known.has(signature)) continue;
            known.add(signature);
            appendWikiOccurrence(out, { section: "AcrithisWeeklyOffers", sourceId, sourceLabel: "Acrithis", rawReward: display!,
                quantity: parsed.quantity, chance: 1, chanceSemantics: "vendor_offer", availability: "rotating", costs: [cost],
                availabilityWindow: "Weekly stock", prerequisiteIds: [PR.DUVIRI_PARADOX],
                primarySources: [wikiSource(wares.page, wares.locator, `${stock}\n${line}`)],
            }, resolution);
        }
    }
    for (const heading of ["Wares", "Enigma Archives", "Kullervo's Archive", "Exchange Scuttler Husks"]) {
        const offers = wikiSection(corpus, "Acrithis", `Offerings > ${heading}`);
        if (!offers) continue;
        const listings = heading === "Wares"
            ? (offers.wikitext.split(/^;;Other/m)[1] ?? "").split("\n").flatMap(line => {
                const row = /^[^|]+\.png\|link=[^|]+\|(.+?)((?:<br\s*\/?>\d+ \{\{Resource\|[^|}]+\}\})+)$/i.exec(line);
                if (!row) return [];
                return [{ label: stripWikitextMarkup(row[1]!).replace(/^Permanent upgrade for the Drifter:\s*/, ""), line,
                    payments: [...row[2]!.matchAll(/(\d+) \{\{Resource\|([^|}]+)\}\}/g)].map(([, amount, name]) => [name!, Number(amount)] as const) }];
            })
            : [...offers.wikitext.matchAll(/^\{\{OfferingsBox\|[^|\n]+\|[^|\n]+\|([^|\n]+)\|([^|\n]+)\|(\d+)(?:\|blueprint=t)?\}\}$/gm)]
                .map(([line, label, currency, amount]) => ({ line, label: label!, payments: [[currency!, Number(amount)]] as const }));
        for (const { label, line, payments } of listings) {
            const bundleKuva = /^Kuva \(([\d,]+)\)$/.exec(label);
            const rawReward = bundleKuva ? "Kuva" : label;
            const resolution = bundleKuva ? resolver.resolvePath("/Lotus/Types/Items/MiscItems/Kuva")
                : resolver.resolveLabel(rawReward, { sourceKey: sourceId }).resolution;
            const costs = payments.map(([currency, amount]) => parsedItemCost(resolver, currency, amount));
            if (!resolution.canonicalId || !costs.length || !costs.every(cost => cost !== undefined)) continue;
            const signature = JSON.stringify([resolution.canonicalId, costs.map(cost => [cost.currencyOrItemId, cost.amount])]);
            if (known.has(signature)) continue;
            const primarySources: [PassBPrimarySourceRef, ...PassBPrimarySourceRef[]] = [wikiSource(offers.page, offers.locator, line)];
            let scope: Pick<WikiMechanicFact, "sourceLocation" | "availabilityWindow" | "prerequisiteIds"> = { prerequisiteIds: [PR.DUVIRI_PARADOX] };
            const quantity = bundleKuva ? Number(bundleKuva[1]!.replaceAll(",", "")) : undefined;
            if (heading === "Exchange Scuttler Husks" && resolution.canonicalId === "items:/Lotus/Types/Items/MiscItems/Kuva"
                && quantity === 14_000 && costs.length === 1 && costs[0]?.rawLabel === "Scuttler Husk" && costs[0].amount === 25) {
                const cap = wikiSection(corpus, "Kuva (Resource)", "Acquisition > Vendor Sources > Capped");
                const rule = cap?.wikitext.split("\n").find(text => text.startsWith("*{{kc|14,000}} can be purchased for 25 {{Resource|Scuttler Husk}} from [[Acrithis]] in the [[Dormizone]] after completing [[The Hex (Quest)|The Hex]] quest,")
                    && text.includes("purchase limit of 3 per week"));
                const dormizone = offers.wikitext.split("\n").find(text => text.includes("'''only''' exchange Scuttler Husks in the Dormizone."));
                if (!cap || !rule || !dormizone) continue;
                primarySources[0] = wikiSource(offers.page, offers.locator, `${dormizone}\n${line}`);
                primarySources.push(wikiSource(cap.page, cap.locator, rule));
                scope = { sourceLocation: "Dormizone", availabilityWindow: "Weekly limit 3", prerequisiteIds: [PR.THE_HEX] };
            }
            known.add(signature);
            appendWikiOccurrence(out, { section: "AcrithisFixedOffers", sourceId, sourceLabel: "Acrithis", rawReward, quantity,
                chance: 1, chanceSemantics: "vendor_offer", costs, primarySources, ...scope,
            }, resolution);
        }
    }
}

export function appendFishingCatches(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportResources: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>,
    resolver: Pick<CatalogResolverContext, "resolvePath">) {
    const regions = [["Plains of Eidolon", "Eidolon"], ["Orb Vallis", "Solaris"], ["Cambion Drift", "Deimos"]] as const;
    const regionPaths = new Map(regions.map(([, region]) => [region, new Map<string, string[]>()]));
    for (const [path, resource] of Object.entries(exportResources)) {
        const fish = /^\/Lotus\/Types\/Items\/Fish\/(Eidolon|Solaris|Deimos)\/[a-z\d]+(?:Item|ItemLarge|ItemMedium)$/i.exec(path);
        const label = fish && resolveDictString(resource.name, dict);
        if (!label) continue;
        const byName = regionPaths.get(fish[1]! as typeof regions[number][1])!;
        const paths = byName.get(label);
        if (paths) paths.push(path); else byName.set(label, [path]);
    }
    for (const [region, exportRegion] of regions) {
        const observed = wikiSection(corpus, "Fishing", `Fishing Locations and Biomes > ${region}`);
        if (!observed) continue;
        let habitat = "", habitatLine = "";
        for (const line of observed.wikitext.split("\n")) {
            if (/^\*[^*]/.test(line)) {
                habitatLine = line;
                habitat = /^\*(?:Caves\b)/i.test(line) ? "caves" : /^\*Surface\b/.test(line) ? "surface"
                    : /\bponds\b/.test(line) ? "ponds" : /\bthe large lake\b/.test(line) ? "lakes" : "";
                continue;
            }
            const catchRow = /^\*\*\s*\[\[([^|\]]+)\]\] \(([^)]+)\)$/.exec(line);
            if (!catchRow || !habitat) continue;
            const rawReward = catchRow[1]!, condition = catchRow[2]!;
            const weather = /\bin (warm|cold) weather\b/.exec(condition)?.[1];
            if (exportRegion === "Solaris" && habitat !== "caves" && !weather) continue;
            const sourceId = exportRegion === "Deimos" ? `data:fishing/deimos/${habitat}` : exportRegion === "Eidolon"
                ? dataSourceId(["fishing", "cetus", rawReward]) : `data:fishing/fortuna/${habitat === "caves" ? habitat : `${weather}-${habitat}`}`;
            const timed = exportRegion === "Deimos" ? !condition.includes("Fass and Vome") : exportRegion === "Solaris" ? weather !== undefined
                : !condition.includes("night and day");
            // Each catalog grade shares this species and habitat, but a fishing attempt does not guarantee a grade.
            for (const path of regionPaths.get(exportRegion)?.get(rawReward) ?? []) {
                appendWikiOccurrence(out, { section: "FishingCatches", sourceId, sourceLabel: `${region} fishing (${habitat})`, rawReward,
                    unwrappedPath: path, chance: null, chanceSemantics: "independent_roll",
                    availability: timed ? "rotating" : "current",
                    primarySources: [wikiSource(observed.page, observed.locator, `${habitatLine}\n${line}`)],
                }, resolver.resolvePath(path));
            }
        }
    }
}

function appendConservationTags(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null, resolver: CatalogResolverContext) {
    const title = "Module:Conservation/data", resourceTitle = "Module:Resources/data";
    const animalsModule = corpus?.getLuaModule("warframe_wiki", title);
    const itemModule = corpus?.getLuaModule("warframe_wiki", resourceTitle);
    const mechanics = wikiSection(corpus, "Conservation", "Mechanics > Tranq Rifle > Rewards");
    const history = wikiSection(corpus, "Conservation", "Patch History");
    const rule = mechanics?.wikitext.split("\n").find(line => line.includes("is awarded [[Standing]] (if applicable) and species-specific tags"));
    const amountRule = history?.wikitext.split("\n").find(line => line.includes("provide 2 animal capture Tags instead of 1") && line.includes("captures will award 3 Tags"));
    if (!corpus || !isPinnedWikiObservation(animalsModule, title) || !isPinnedWikiObservation(itemModule, resourceTitle)
        || !mechanics || !history || !rule || !amountRule) return;
    const animals = corpus.getParsedLuaModule<{ Animals?: Record<string, { Origin?: string }> }>("warframe_wiki", title)?.Animals;
    const items = corpus.getParsedLuaModule<{ Resources?: Record<string, { InternalName?: string; Type?: string }> }>("warframe_wiki", resourceTitle)?.Resources;
    const regionIds: Readonly<Record<string, string>> = { "Plains of Eidolon": "cetus", "Orb Vallis": "fortuna", "Cambion Drift": "deimos" };
    const mech = wikiSource(mechanics.page, mechanics.locator, rule);
    const quantity = wikiSource(history.page, history.locator, amountRule);
    for (const [animal, info] of Object.entries(animals ?? {})) {
        const rawReward = `${animal} Tag`, item = items?.[rawReward];
        const origin = info.Origin, regionId = origin && regionIds[origin];
        if (!regionId || item?.Type !== "Conservation" || !item.InternalName) continue;
        appendWikiOccurrence(out, { section: "ConservationCaptureTags", sourceId: `data:activity/${regionId}/conservation`,
            sourceLabel: `${origin} Conservation`, rawReward, stage: `Capture a ${animal}`, quantity: 1, quantityMax: 3,
            chance: 1, chanceSemantics: "deterministic", primarySources: [wikiSource(animalsModule, `${title}#Animals[${animal}].Origin`),
                wikiSource(itemModule, `${resourceTitle}#Resources[${rawReward}].InternalName`), mech, quantity],
        }, resolver.resolvePath(item.InternalName));
    }
}

function appendCambionRaceBlueprints(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>, resolver: CatalogResolverContext): void {
    for (const [name, slot] of [["Feverspine", "Deck"], ["Gristlebuck", "Engine"], ["Nodulite", "Front"], ["Steeba", "Jet"]] as const) {
        const page = wikiSection(corpus, name, "Acquisition");
        const race = page?.wikitext.match(/^The blueprint can be acquired by completing the \[\[K-Drive Race\]\] '''"([^"]+)"''' on the \[\[Cambion Drift\]\]\. Note: Active races rotate on a daily basis and thus it is not available every day\.$/m);
        const repeat = page?.wikitext.split("\n").find(line => line.startsWith("Blueprints can be reacquired by repeating the relevant race after the blueprint is sold or consumed."));
        const part = `/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/HoverboardInfestedB/HoverboardInfestedB${slot}`;
        const path = `${part}Blueprint`;
        if (!page || !race?.[1] || !repeat || exportRecipes[path]?.resultType !== part) continue;
        appendWikiOccurrence(out, { section: "CambionRaceBlueprints", sourceId: "data:activity/deimos/k-drive-races", sourceLabel: "Cambion Drift K-Drive races",
            sourceLocation: "Cambion Drift", stage: race[1], availabilityWindow: "Daily race rotation; only if the blueprint is not owned",
            rawReward: `${name} Blueprint`, unwrappedPath: path, chance: 1, chanceSemantics: "deterministic", availability: "rotating",
            prerequisiteIds: [PR.HEART_OF_DEIMOS], exportLocator: `ExportRecipes.json#${path}.resultType`,
            primarySources: [wikiSource(page.page, page.locator, `${race[0]}\n${repeat}`)],
        }, resolver.resolvePath(path));
    }
}

function appendDuviriActivityPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resources: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const sourceId = "data:openworld/duviri";
    const location = { sourceId, sourceLabel: "Duviri", sourceLocation: "Duviri" };
    const clamp = wikiSection(corpus, "Pathos Clamp", "Acquisition");
    const clampRewards = clamp?.wikitext.match(/^\*Looted from the chest reward after defeating an \[\[Orowyrm\]\], the final boss in each Duviri cycle, in quantities of (\d+) \((\d+) in \[\[The Steel Path\]\]\)\./m);
    const stages = wikiSection(corpus, "Duviri", "Main Features > Mood Spirals > Stage Types");
    const stageRule = stages?.wikitext.split("\n").find(line => line.includes("Defeating the Orowyrm awards") && line.includes("{{Resource|Pathos Clamp}}"));
    if (clamp && clampRewards && stages && stageRule) {
        for (const [i, variant] of ["Normal", "Steel Path"].entries()) {
            appendWikiOccurrence(out, { ...location, section: "DuviriLandscapePayouts", sourceVariant: variant,
                stage: "Orowyrm reward chest", rawReward: "Pathos Clamp", quantity: Number(clampRewards[i + 1]),
                chance: 1, chanceSemantics: "deterministic", prerequisiteIds: [i ? PR.ACTIVITY_DUVIRI_STEEL_PATH : PR.DUVIRI_PARADOX],
                primarySources: [wikiSource(clamp.page, clamp.locator, clampRewards[0]), wikiSource(stages.page, stages.locator, stageRule)],
            }, resolver.resolvePath("/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem"));
        }
    }
    const feeding = wikiSection(corpus, "Fishing", "Mechanics > Maw Feeding");
    const condition = feeding?.wikitext.split("\n").find(line => line.includes("Catching a minimum of 10 fish awards fishing resources")
        && line.includes("a live version of the fish that can be placed"));
    if (!feeding || !condition) return;
    const ref = wikiSource(feeding.page, feeding.locator, condition);
    for (const [path, item] of Object.entries(resources)) {
        // The alternative ExportResources paths under Types/Items/Fish are
        // same-named records, not a second award from the Maw.
        const fish = /^\/Lotus\/Types\/Gameplay\/Duviri\/Resource\/Fish\/(DuviriFish[A-Z]Item|GenericDuviriFishPart[A-Z]Item)$/.exec(path);
        if (!fish) continue;
        const rawReward = resolveDictString(item.name, dict);
        if (!rawReward) continue;
        if (fish[1]!.startsWith("DuviriFish")) {
            const species = wikiSection(corpus, rawReward, "Lead");
            const identity = species?.wikitext.split("\n").find(line => line.startsWith(`'''${rawReward}''' is a species of fish in [[Duviri]].`));
            const live = /If (\d+) fish are caught during the first time fishing in the current Duviri run, a live version of the fish/.exec(condition);
            if (!species || !identity || !live) continue;
            appendWikiOccurrence(out, { ...location, section: "DuviriMawFeeding", gameMode: "The Duviri Experience",
                stage: `Catch ${live[1]} fish on the first Maw Feeding attempt of the run`, rawReward, unwrappedPath: path,
                quantity: 1, chance: null, chanceSemantics: "table_slot", availability: "current",
                prerequisiteIds: [PR.DUVIRI_PARADOX], exportLocator: `ExportResources.json#${path}.name`,
                primarySources: [wikiSource(species.page, species.locator, identity), ref],
            }, resolver.resolvePath(path));
            continue;
        }
        const wiki = wikiSection(corpus, rawReward, "Acquisition");
        const rule = wiki?.wikitext.split("\n").find(line => /^Acquired via the (?:\[\[Fishing#Maw Feeding\|Maw Feeding\]\]|Maw Feeding) activity/i.test(line));
        if (!wiki || !rule) continue;
        appendWikiOccurrence(out, { ...location, section: "DuviriMawFeeding", gameMode: "The Duviri Experience",
            stage: "Catch at least 10 fish", rawReward, unwrappedPath: path, unknownQuantity: true, chance: null, chanceSemantics: "table_slot",
            prerequisiteIds: [PR.DUVIRI_PARADOX], exportLocator: `ExportResources.json#${path}.name`,
            primarySources: [wikiSource(wiki.page, wiki.locator, rule), ref],
        }, resolver.resolvePath(path));
    }
}

interface CintaEnigmaPayout {
    path: string;
    rawReward: string;
    sourceVariant: string;
    chance: number;
    triggerChance: number;
    primarySources: WikiMechanicFact["primarySources"];
}

/** A Cinta blueprint is selected within a separately rolled Enigma deck. */
export function readCintaEnigmaPayouts(corpus: OnlineAcquisitionCorpus | null): CintaEnigmaPayout[] {
    const title = "Module:DropTables/data";
    const module = corpus?.getLuaModule("warframe_wiki", title);
    const reward = wikiSection(corpus, "Duviri Enigma", "Rewards");
    const quote = reward?.wikitext.split("\n").find(line => line.startsWith("Completion of Enigma puzzles award ")
        && line.includes("a chance of a {{Weapon|Cinta}} main or part blueprint."));
    if (!reward || !quote || !isPinnedWikiObservation(module, title)) return [];
    const out: CintaEnigmaPayout[] = [];
    const quest = wikiSource(reward.page, reward.locator, quote);
    for (const [row, pool, chance, slots] of module.content.matchAll(/^\s*\["(Duviri Enigma \((?:Archarbor|Multiplayer|Single Player)\))"\] = \{\s*BlueprintChance = (\d+),\s*Blueprints = \{([\s\S]*?)\n\s*\},\s*Name = "\1",/gm)) {
        const blueprints = [...slots!.matchAll(/\{ "(Cinta(?: (Grip|Lower Limb|String|Upper Limb))? Blueprint)", "Blueprint", (\d+) \}/g)];
        if (blueprints.length !== 5 || new Set(blueprints.map(slot => slot[1])).size !== 5
            || blueprints.reduce((n, slot) => n + Number(slot[3]), 0) !== 100) continue;
        const triggerChance = Number(chance) / 100;
        if (triggerChance <= 0 || triggerChance > 1) continue;
        const table = wikiSource(module, `${title}#Containers[${pool}].Blueprints`, row.trim());
        for (const [, rawReward, part, weight] of blueprints) out.push({
            path: `/Lotus/Types/Recipes/Weapons/${part ? "WeaponParts/" : ""}DaxDuviriAsymmetricalLongBow${part?.replaceAll(" ", "") ?? "PlayerWeapon"}Blueprint`,
            sourceVariant: pool!, rawReward: rawReward!, chance: Number(weight) / 100, triggerChance, primarySources: [table, quest],
        });
    }
    return out;
}

export const CINTA_ENIGMA_SOURCE = "data:duviri/enigma";
export const CINTA_ENIGMA_STAGE = "Solve an Enigma puzzle";

function appendCintaEnigmaPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    for (const { path, ...payout } of readCintaEnigmaPayouts(corpus)) appendWikiOccurrence(out, {
        ...payout, section: "DuviriEnigmaBlueprints", sourceId: CINTA_ENIGMA_SOURCE, sourceLabel: payout.sourceVariant,
        sourceLocation: "Duviri", stage: CINTA_ENIGMA_STAGE, unwrappedPath: path, effectiveChance: payout.chance * payout.triggerChance,
        chanceSemantics: "enemy_trigger_x_conditional_slot", availability: "current", prerequisiteIds: [PR.DUVIRI_PARADOX],
    }, resolver.resolvePath(path));
}

/** Cave Art plans are interaction rewards; the cost in the same table is for Foundry crafting. */
export function appendDeepminesCaveArt(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    recipes: Readonly<Record<string, ExportRecipeDef>>, resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">): void {
    const cave = wikiSection(corpus, "Deepmines", "Features > Cave Art and Somachords");
    const award = cave?.wikitext.split("\n").find(line => line.includes("Sprodlings can be found in fixed locations throughout the Deepmines, interacting with them awards a Cave Art [[decoration]] blueprint."));
    if (!cave || !award) return;
    const sourceId = "data:deepmines/gathering";
    const blueprints = new Map<string, string | null>();
    for (const [path, recipe] of Object.entries(recipes)) {
        if (!/^\/Lotus\/Types\/Recipes\/SolarisRecipes\/Nokko\/NokkoMushroomScrawl[A-Z]Blueprint$/.test(path)
            || !recipe.resultType?.startsWith("/Lotus/Types/Items/ShipDecos/NokkoMushroomScrawlPoster")) continue;
        blueprints.set(recipe.resultType, blueprints.has(recipe.resultType) ? null : path);
    }
    let tile: string | undefined;
    let tileLine: string | undefined;
    for (const line of cave.wikitext.split("\n")) {
        const heading = /^!(?:rowspan="\d+"\|)?([^!|]+)$/.exec(line)?.[1];
        if (heading) { tile = heading.trim(); tileLine = line; }
        const art = /^\|[^|]*\|\[\[File:[^\]]+\]\]<br\s*\/?>\[\[Orbiter Decorations#Posters\|([^\]]+ Cave Art)\]\]$/.exec(line)?.[1];
        if (!art || !tile || !tileLine) continue;
        const { resolution } = resolver.resolveLabel(art, { preferredNamespace: "items" });
        const path = resolution.resolutionStatus === "resolved_exact" && resolution.canonicalId && blueprints.get(resolution.canonicalId.slice("items:".length));
        if (!path) continue;
        appendWikiOccurrence(out, { section: "DeepminesCaveArt", sourceId, sourceLabel: "Deepmines Sprodlings", sourceLocation: tile,
            rawReward: `${art} Blueprint`, unwrappedPath: path, stage: "Interact with the Sprodling", chance: 1,
            chanceSemantics: "deterministic", availability: "current", prerequisiteIds: [PR.HUB_FORTUNA, PR.NEW_WAR],
            exportLocator: `ExportRecipes.json#${path}.resultType`, primarySources: [wikiSource(cave.page, cave.locator, `${award}\n${tileLine}\n${line}`)],
        }, resolver.resolvePath(path));
    }
}

export function readKavatScanPayout(corpus: OnlineAcquisitionCorpus | null) {
    const acquisition = wikiSection(corpus, "Kavat Genetic Code", "Acquisition");
    const quote = acquisition?.wikitext.match(/^Kavat Genetic Codes can be earned when scanning '''alive''' \[\[Feral Kavat\]\]s at a ([\d.]+)% chance \(while their corpses may be scanned too for \{\{Faction\|Cephalon Simaris\}\} standing - yet this will not award any codes\)\./m);
    const chance = quote && Number(quote[1]) / 100;
    if (!acquisition || !quote || !chance || chance > 1) return;
    return { section: "KavatScans", sourceId: "data:activity/deimos/conservation", sourceLabel: "Feral Kavat scans",
        sourceLocation: "Deimos", stage: "Scan a living Feral Kavat", rawReward: "Kavat Genetic Code", quantity: 1,
        chance, chanceSemantics: "independent_roll", availability: "current",
        primarySources: [wikiSource(acquisition.page, acquisition.locator, quote[0])],
    } as const satisfies WikiMechanicFact;
}

/** Affirmative evidence for a false direct weapon award: the weapon page must
 * delegate to the exact method that the shared primary page describes. */
export function readCodaWeaponOffer(corpus: OnlineAcquisitionCorpus | null, label: string): PassBPrimarySourceRef | undefined {
    const inventory = wikiSection(corpus, "Adversary System/Weapons", "Coda Acquisition");
    const payment = inventory?.wikitext.match(/^\{\{PAGENAME\}\} is purchased from \[\[Eleanor\]\] of \{\{Faction\|The Hex\}\} in the \[\[Höllvania Central Mall\]\] for 10 \{\{Resource\|Live Heartcell\}\} obtained from vanquishing a \[\[Technocyte Coda\]\]\./m);
    const weapon = wikiSection(corpus, label, "Acquisition");
    if (!inventory || !payment || !weapon) return;
    const link = /^\{\{Transclude\|(Adversary System\/Weapons|Lich System\/Weapons)#Coda Acquisition\}\}$/.exec(weapon.wikitext.trim())?.[1];
    if (!link) return;
    if (link !== inventory.page.resolvedTitle) {
        const redirect = corpus?.getPageObservation("warframe_wiki", link);
        if (!isPinnedWikiObservation(redirect, inventory.page.resolvedTitle) || redirect.sha256 !== inventory.page.sha256) return;
    }
    return wikiSource(inventory.page, inventory.locator, payment[0]);
}

export function appendOullPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const drops = wikiSection(corpus, "Requiem Mods", "Drop Locations");
    const quote = drops?.wikitext.match(/^\| ([\d.]+)%<ref>https:\/\/forums\.warframe\.com\/topic\/1269749-update-305-sisters-of-parvos\/<\/ref> drop chance when the \[\[Kuva Lich\]\] or \[\[Sisters of Parvos\]\] flees after using the correct Requiem Sequence\. This Requiem only drops for the person whose Lich\/Sister is downed\./m);
    const chance = quote && Number(quote[1]) / 100;
    if (!drops || !quote || !chance || chance > 1 || !drops.wikitext.includes("Oull (Possibility)")) return;
    const resolution = resolver.resolvePath("/Lotus/Upgrades/Mods/Immortal/ImmortalWildcardMod");
    for (const [family, label, gate] of [["kuva", "Kuva Lich", PR.ACTIVITY_KUVA_LICH], ["tenet", "Sister of Parvos", PR.ACTIVITY_SISTER_PARVOS]] as const) {
        appendWikiOccurrence(out, { section: "AdversaryBonusPayouts", sourceId: `data:lich/${family}`, sourceLabel: label, sourceLocation: label,
            rawReward: "Oull", stage: "Drive your adversary to Proxima with the correct Requiem Sequence", quantity: 1,
            chance, chanceSemantics: "independent_roll", availability: "current", prerequisiteIds: [gate],
            primarySources: [wikiSource(drops.page, drops.locator, quote[0])],
        }, resolution);
    }
}

export function appendVoidTracePayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const traces = wikiSection(corpus, "Void Traces", "Acquisition");
    if (!traces) return;
    const rawReward = "Void Traces";
    const resolution = resolver.resolvePath("/Lotus/Types/Items/MiscItems/VoidTearDrop");
    const fissure = { section: "VoidTracePayouts", rawReward, sourceLabel: "Void Fissures", chance: 1,
        chanceSemantics: "deterministic", availability: "rotating", prerequisiteIds: ["activity/void-fissure"],
    } as const;
    const reactant = traces.wikitext.match(/^\*Void Traces are primarily obtained by collecting '''Reactant''' in \[\[Void Fissure\]\] missions, which drops from \[\[Corrupted\]\] enemies, awarding '''(\d+)-(\d+)''' Void Traces upon collection of the 10th Reactant\. Players are not required to have a \[\[Void Relic\]\] equipped to obtain Traces\.$/m);
    if (reactant && Number(reactant[1]) > 0 && Number(reactant[2]) >= Number(reactant[1])) {
        appendWikiOccurrence(out, { ...fissure, sourceId: "data:activity/void-fissure", sourceLocation: "Void Fissures and Void Storms",
            stage: "Collect 10 Reactant and complete the mission. A relic is optional. Base yield before boosters.",
            quantity: Number(reactant[1]), quantityMax: Number(reactant[2]), primarySources: [wikiSource(traces.page, traces.locator, reactant[0])],
        }, resolution);
    }
    const selection = traces.wikitext.match(/^\*When selecting opened Void Relic rewards, the player owning an opened relic gains '''(\d+)''' bonus Void Traces per teammate \(excluding self\) who picks the reward that came from their own relic\. Thus, up to a total of '''(\d+)''' bonus Traces are obtained if the rest of the team picks their reward\.$/m);
    if (selection && Number(selection[1]) > 0 && Number(selection[2]) === Number(selection[1]) * 3) {
        appendWikiOccurrence(out, { ...fissure, sourceId: "data:activity/void-fissure/relic-selection", sourceLocation: "Void Fissure squad reward selection",
            stage: `Receive ${selection[1]} per squadmate choosing the reward from your opened relic, excluding yourself. Up to ${selection[2]} per selection screen.`,
            quantity: Number(selection[1]), primarySources: [wikiSource(traces.page, traces.locator, selection[0])],
        }, resolution);
    }
    const vault = wikiSection(corpus, "Isolation Vault", "Rewards > Miscellaneous");
    const line = traces.wikitext.split("\n").find(s => s === "*[[Isolation Vault]]s contain storage containers that, when broken, may drop Void Traces.");
    if (line && vault?.wikitext.split("\n").includes("*{{Resource|Void Traces}}")) {
        appendWikiOccurrence(out, { section: "VoidTracePayouts", rawReward, sourceId: "data:container/deimos/isolation-vault",
            sourceLabel: "Isolation Vault storage containers", sourceLocation: "Isolation Vault, Deimos",
            stage: "Break storage containers inside Isolation Vaults. The Trace chance and quantity are unpublished.",
            unknownQuantity: true, chance: null, chanceSemantics: "table_slot", availability: "current", prerequisiteIds: [PR.HEART_OF_DEIMOS],
            primarySources: [wikiSource(traces.page, traces.locator, line), wikiSource(vault.page, vault.locator, "*{{Resource|Void Traces}}")],
        }, resolution);
    }
}

export function appendNamedEquipmentOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>, resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">,
    existing: readonly IndependentOpportunityOccurrence[]): void {
    const resolve = (label: string) => resolver.resolveLabel(label, { preferredNamespace: "items" }).resolution;
    const owned = new Set(existing.filter(occ => occ.canonicalId && !occ.archiveOnly && !occ.duplicateOfOccurrenceId
        && occ.resolutionStatus === "resolved_exact" && occ.chanceSemantics === "vendor_offer" && occ.costs?.length)
        .map(occ => `${occ.sourceId}|${occ.canonicalId}|${occ.costs!.map(cost => `${cost.currencyOrItemId}:${cost.amount}`).sort().join(",")}`));
    function add(fact: Omit<WikiMechanicFact, "chance" | "chanceSemantics">, resolution = resolve(fact.rawReward)) {
        const key = `${fact.sourceId}|${resolution.canonicalId}|${fact.costs?.map(cost => `${cost.currencyOrItemId}:${cost.amount}`).sort().join(",")}`;
        if (!owned.has(key)) appendWikiOccurrence(out, { ...fact, chance: 1, chanceSemantics: "vendor_offer" }, resolution);
    }
    const section = "NamedEquipmentOffers";
    const varzia = wikiSection(corpus, "Varzia", "Offerings > Other Items");
    if (varzia) {
        const aya = (amount: number) => ({ kind: "item" as const, currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/SchismKey", rawLabel: "Aya", amount, consumed: true });
        const sourceId = "data:vendor/relay/varzia";
        const sourceLabel = "Varzia";
        const sourceLocation = "Varzia, Maroo's Bazaar";
        const decoration = varzia.wikitext.match(/^CorpusInteriorDecorations\.png\|link=Decorations\|Corpus Interior Decorations<br\s*\/?>\s*(\d+) \{\{Resource\|Aya\}\}$/m);
        if (decoration) add({ section, sourceId, sourceLabel, sourceLocation, rawReward: "Corpus Interior Decorations", availability: "rotating",
            costs: [aya(Number(decoration[1]))], primarySources: [wikiSource(varzia.page, varzia.locator, decoration[0])],
        });
        const trace = varzia.wikitext.match(/^VoidTraces\.png\|(\d+)x \{\{Resource\|Void Traces\}\}<br\s*\/?>\s*(\d+) \{\{Resource\|Aya\}\}$/m);
        if (trace) {
            // Compare the actual output quantity, not the Module's displayed trade-in quantity.
            const [, quantity, price] = trace;
            const rawReward = "Void Traces";
            const identity = resolver.resolvePath("/Lotus/Types/Items/MiscItems/VoidTearDrop");
            const costs = [aya(Number(price))];
            if (Number(quantity) > 0 && costs[0]!.amount > 0) appendWikiOccurrence(out, {
                section, sourceId, sourceLabel, sourceLocation, rawReward, quantity: Number(quantity), costs, chance: 1,
                chanceSemantics: "vendor_offer", availability: "current", stage: `Exchange ${price} Aya for ${quantity} Void Traces.`,
                prerequisiteIds: [PR.HUB_RELAY], primarySources: [wikiSource(varzia.page, varzia.locator, trace[0])],
            }, identity);
        }
    }
    const riven = wikiSection(corpus, "Riven Sliver", "Usage");
    const palladino = riven?.wikitext.split("\n").find(line => line.startsWith("{{Resource|Riven Sliver}}s can be traded to [[Palladino]] in [[Iron Wake]] on [[Earth]] after completion of [[Chains of Harrow]]."));
    const ironWake = riven?.wikitext.match(/^\{\{OfferingsBox\|[^|\n]+\|Captura\|Iron Wake Scene\|Riven Sliver\|(\d+)\}\}$/m);
    if (riven && palladino && ironWake) {
        const cost = parsedItemCost(resolver, "Riven Sliver", Number(ironWake[1]));
        if (cost) add({ section, sourceId: "data:vendor/iron-wake/palladino", sourceLabel: "Palladino", sourceLocation: "Palladino, Iron Wake (Earth)",
            rawReward: "Iron Wake Scene", costs: [cost], availability: "current", prerequisiteIds: [PR.CHAINS_HARROW],
            primarySources: [wikiSource(riven.page, riven.locator, `${palladino}\n${ironWake[0]}`)],
        });
    }
    const iron = "Rewards > Steel Essence > Teshin's Steel Path Honors shop - ";
    const steelEssence = resolver.resolvePath("/Lotus/Types/Items/MiscItems/SteelEssence").canonicalId;
    const essencePrice = (amount: number): OccurrenceCost | undefined => steelEssence && Number.isSafeInteger(amount) && amount > 0
        ? { kind: "item", currencyOrItemId: steelEssence, rawLabel: "Steel Essence", amount, consumed: true } : undefined;
    const shop = wikiSection(corpus, "The Steel Path", `${iron}Evergreen Items`);
    if (shop) {
        for (const [line, part, amount] of shop.wikitext.matchAll(/^\{\{OfferingsBox\|HawkBishamo[^|\n]+\|Bishamo Armor Set\|Bishamo (Pauldrons|Cuirass|Helmet|Greaves) Blueprint Set\|Steel Essence\|(\d+)\|blueprint = t\}\}$/gm)) {
            const slot = { Pauldrons: "Arms", Cuirass: "Body", Helmet: "Head", Greaves: "Legs" }[part!];
            const path = `/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshin${slot}Blueprint`;
            if (exportRecipes[path]?.resultType !== `/Lotus/Upgrades/Skins/Operator/Armour/Teshin/TeshinArmour${slot}`) continue;
            const cost = essencePrice(Number(amount));
            if (!cost) continue;
            add({ section, sourceId: "data:vendor/steel-path/teshin", sourceLabel: "Teshin's Steel Path Honors",
                rawReward: `Bishamo ${part} Blueprint`, unwrappedPath: path, costs: [cost], availability: "current",
                prerequisiteIds: [PR.ACTIVITY_STEEL_PATH], exportLocator: `ExportRecipes.json#${path}.resultType`,
                primarySources: [wikiSource(shop.page, shop.locator, line)],
            }, resolver.resolvePath(path));
        }
        const counter = shop.wikitext.match(/^\{\{OfferingsBox\|[^|\n]+\|Counterbalance\|Counterbalance\|Steel Essence\|(\d+)\}\}$/m);
        if (counter) {
            const cost = essencePrice(Number(counter[1]));
            const identity = resolver.resolveLabel("Counterbalance", { preferredNamespace: "mods" }).resolution;
            if (cost) add({ section, sourceId: "data:vendor/steel-path/teshin", sourceLabel: "Teshin's Steel Path Honors", rawReward: "Counterbalance",
                costs: [cost], availability: "current", prerequisiteIds: [PR.ACTIVITY_STEEL_PATH],
                primarySources: [wikiSource(shop.page, shop.locator, counter[0])],
            }, identity);
        }
    }
    const rotating = wikiSection(corpus, "The Steel Path", `${iron}Weekly Rotating Offer`);
    const cadence = rotating?.wikitext.match(/^Only one reward is available per week and it can only be bought once that week\. Every week, the (\d+) offerings will rotate from left to right, which takes \1 weeks for a full loop\.$/m);
    if (rotating && cadence) {
        for (const [name, path, pattern] of [
            ["Forma", "/Lotus/Types/Items/MiscItems/Forma", /^\{\{OfferingsBox\|Forma\.png\|Forma\|(\d+) x Forma\|Steel Essence\|(\d+)\|styleoverride=.*$/m],
            ["Umbra Forma", "/Lotus/Types/Recipes/Components/UmbraFormaBlueprint", /^\{\{OfferingsBox\|UmbraForma\.png\|Umbra Forma\|Umbra Forma Blueprint\|Steel Essence\|(\d+)\|blueprint = t\|styleoverride=.*$/m],
        ] as const) {
            const row = rotating.wikitext.match(pattern);
            if (!row) continue;
            const built = name === "Forma";
            const cost = essencePrice(Number(row[built ? 2 : 1]));
            if (cost) add({ section, sourceId: "data:vendor/steel-path/teshin", sourceLabel: "Teshin's Steel Path Honors",
                rawReward: built ? name : `${name} Blueprint`, quantity: built ? Number(row[1]) : 1, costs: [cost], availability: "rotating",
                sourceLocation: "Teshin, Relay", availabilityWindow: `Once during the ${name} week of the ${cadence[1]}-week rotation`,
                prerequisiteIds: [PR.ACTIVITY_STEEL_PATH_HONORS], primarySources: [wikiSource(rotating.page, rotating.locator, `${cadence[0]}\n${row[0]}`)],
            }, resolver.resolvePath(path));
        }
    }
    // These named shops print a multi-currency row, not a standing value or a bundle count.
    for (const [vendor, heading, table, sourceId] of [
        ["Roathe", "Offerings > Browse Surplus", "Roathe", "data:vendor/roathe/la-cathedrale"],
        ["Lyon", "Offerings", "Lyon", "data:vendor/lyon/la-cathedrale"],
    ] as const) {
        const wares = wikiSection(corpus, vendor, heading);
        if (!wares) continue;
        for (const [line, label, a, amountA, b, amountB] of wares.wikitext.matchAll(/^\{\{SynOfferBoxM\|[^|\n]+\|(?:Captura|Simulacrum)\|([^|\n]+)\|([^|\n]+)\|(\d+)(?:\|([^|\n]+)\|(\d+))?\}\}$/gm)) {
            const resolution = resolve(label!);
            // This supplements the exact standalone rows that the older Lua
            // listing does not identify by their initialized in-game label.
            if (vendor === "Roathe" && !/^(?:Roathe's Oblivion Arena|Perita Manifestation Scene)$/.test(label!)) continue;
            const first = parsedItemCost(resolver, a!, Number(amountA));
            const second = b && parsedItemCost(resolver, b, Number(amountB));
            if (!first || b && !second) continue;
            add({ section, sourceId, sourceLabel: table, sourceLocation: `${vendor}, La Cathédrale`, rawReward: label!,
                costs: second ? [first, second] : [first], availability: "current", prerequisiteIds: [PR.THE_OLD_PEACE],
                primarySources: [wikiSource(wares.page, wares.locator, line)],
            }, resolution);
        }
    }
}

function appendIcebindFirstCompletion(out: IndependentOpportunityOccurrence[], patches: PinnedPatchLogs | null,
    corpus: OnlineAcquisitionCorpus | null, resolver: Pick<CatalogResolverContext, "resolvePath">) {
    const rewards = wikiSection(corpus, "The Icebind", "Rewards");
    const wiki = rewards?.wikitext.split("\n").find(line => line === "The first completion awards the {{Cosmetic|Cryobell Sumdali}}");
    const patch = patches?.patchLogs.find(entry => entry.name === "Update 44.1.0: Iceblade of Narin: The Icebind"
        && entry.url === "https://forums.warframe.com/topic/1527298-update-4410-iceblade-of-narin-the-icebind/");
    const quote = patch?.fixes?.match(/^Completing The Icebind for the first time also rewards players with a Cryobell Sumdali, as proof that they have overcome the Binds of a force not of this plane\.$/m);
    const common = { sourceId: "data:activity/the-icebind", sourceLabel: "The Icebind", sourceLocation: "Yuvan Peak, Earth",
        availabilityWindow: "3 Cryobells weekly, up to 6 stored; spent on successful extraction", sourceVariant: "Requires Elite Deep or Temporal Archimedea access.",
        chance: 1, chanceSemantics: "deterministic", prerequisiteIds: [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL],
    } as const;
    if (rewards && wiki && patch?.url && quote && patches) appendWikiOccurrence(out, { ...common, section: "IcebindFirstCompletion",
        stage: "First completion", rawReward: "Cryobell Sumdali", availability: "unknown", primarySources: [wikiSource(rewards.page, rewards.locator, wiki)],
        patchSource: { url: patch.url, revision: "patch-notes/pc/44-1-0", sha256: patches.sha256,
            locator: "Update 44.1.0: Iceblade of Narin: The Icebind#First completion", excerpt: quote[0] },
    }, resolver.resolvePath("/Lotus/Upgrades/Skins/Liset/CryobellHoodOrnament"));
    const chest = wikiSection(corpus, "The Icebind", "Rewards > Crested Frozen Chests");
    const guaranteed = chest?.wikitext.match(/^All players will receive a Crested Frozen Key[^\n]*\n\n;Guaranteed rewards:\n\* \{\{Resource\|Riven Splicer\}\}$/m);
    if (chest && guaranteed) appendWikiOccurrence(out, { ...common, section: "IcebindCrestedChestGrant",
        stage: "Open the Crested Frozen Chest", rawReward: "Riven Splicer", availability: "rotating",
        primarySources: [wikiSource(chest.page, chest.locator, guaranteed[0])],
    }, resolver.resolvePath("/Lotus/Types/Items/MiscItems/RivenSplicer"));
}

function appendFormaProgressionPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const calendar = wikiSection(corpus, "1999 Calendar", "Mechanics > Progress > Prizes");
    const cadence = calendar?.wikitext.split("\n").find(line => line.includes("Each in-game month has two prizes to select per month") && line.includes("selection between two items"));
    if (calendar && cadence) {
        const base = { section: "CalendarFormaPrizes", sourceId: "data:activity/1999-calendar", sourceLabel: "1999 Calendar", sourceLocation: "Pom-2 PC",
            sourceVariant: "Complete a To Do challenge and select the offered prize", availabilityWindow: "Monthly prizes within the current season",
            chance: null, chanceSemantics: "table_slot", availability: "rotating", prerequisiteIds: [PR.THE_HEX],
        } as const;
        for (const [rule, payouts] of [
            ["*{{Resource|Forma}} (built or blueprint)", [["Forma", "/Lotus/Types/Items/MiscItems/Forma"], ["Forma Blueprint", "/Lotus/Types/Recipes/Components/FormaBlueprint"]]],
            ["*{{Resource|Omni Forma}} Blueprint", [["Omni Forma Blueprint", "/Lotus/Types/Recipes/Components/FormaAuraBlueprint"]]],
        ] as const) {
            if (!calendar.wikitext.split("\n").includes(rule)) continue;
            const proof = wikiSource(calendar.page, calendar.locator, `${cadence}\n${rule}`);
            for (const [rawReward, path] of payouts) appendWikiOccurrence(out, { ...base, rawReward, primarySources: [proof] }, resolver.resolvePath(path));
        }
    }
    const evergreen = wikiSection(corpus, "Daily Tribute", "Milestones > Evergreen");
    const choice = evergreen?.wikitext.match(/^\| rowspan=3 \| A\n\| Forma Cache\n\|style="text-align:left;"\| (\d+)x \{\{Resource\|Forma\}\}$/m);
    const loginCadence = evergreen?.wikitext.split("\n").find(line => line.includes("for '''1050''' Days and every '''50''' days after") && line.includes("A-B-C pattern"));
    const sourceId = "data:system/daily-tribute";
    if (evergreen && loginCadence && choice) appendWikiOccurrence(out, {
        section: "DailyTributeForma", sourceId, sourceLabel: "Daily Tribute", sourceLocation: "Daily Tribute", rawReward: "Forma",
        quantity: Number(choice[1]), rotation: "Evergreen choices A", availabilityWindow: "Evergreen milestone after day 1000",
        sourceVariant: `Choose ${Number(choice[1]) === 3 ? "three" : choice[1]} built Forma`, chance: 1, chanceSemantics: "deterministic", availability: "rotating",
        primarySources: [wikiSource(evergreen.page, evergreen.locator, `${loginCadence}\n${choice[0]}`)],
    }, resolver.resolvePath("/Lotus/Types/Items/MiscItems/Forma"));
    const daily = wikiSection(corpus, "Daily Tribute", "Rewards");
    const history = wikiSection(corpus, "Daily Tribute", "Patch History");
    const scaled = daily?.wikitext.match(/^\|\{\{Resource\|Forma\}\} \[\[Blueprint\]\]\|\|Rounded\(1\{\{Plus\}\}''Day''\/(\d+)\) \|\| (\d+)$/m);
    const rule = history?.wikitext.split("\n").find(line => line.includes("non-Milestone Days") && line.includes("Forma Blueprints"));
    const cap = daily?.wikitext.match(/^''Rewards scale based on days accumulated up to (\d+) days\.''/m);
    if (daily && history && scaled && rule && cap) appendWikiOccurrence(out, {
        section: "DailyTributeForma", sourceId, sourceLabel: "Daily Tribute", sourceLocation: "Daily Tribute", rawReward: "Forma Blueprint",
        quantity: 1, quantityMax: Number(scaled[2]), availabilityWindow: "Non-milestone login",
        sourceVariant: `Quantity scales as rounded (1 + login day / ${scaled[1]}), capped at day ${cap[1]}`,
        chance: null, chanceSemantics: "table_slot", availability: "current",
        primarySources: [wikiSource(daily.page, daily.locator, `${cap[0]}\n${scaled[0]}`), wikiSource(history.page, history.locator, rule)],
    }, resolver.resolvePath("/Lotus/Types/Recipes/Components/FormaBlueprint"));
    const builtOmni = resolver.resolvePath("/Lotus/Types/Items/MiscItems/FormaAura");
    const omni = wikiSection(corpus, "Omni Forma", "Acquisition > Completed > Expired");
    const ended = omni?.wikitext.split("\n");
    if (omni && ended) {
        for (const [quote, sourceId, location, context] of [
            ["*Built [[Omni Forma]] as potential reward from [[1999 Calendar]]. (See Patch History Update 38.5)", "data:activity/1999-calendar", "1999 Calendar",
                { sourceVariant: "Superseded built prize", availabilityWindow: "Before Hotfix 38.5.2", prerequisiteIds: [PR.THE_HEX] }],
            ["**[[Nightwave/Intermission|Intermission I]] as the Rank 14 reward", "data:nightwave/intermission-i/rank-14", "Nightwave: Intermission I", { rotation: "Rank 14" }],
            ["**[[Nightwave/Nora's Mix Volume 5|Nora's Mix Volume 5]] as the Rank 26 reward", "data:nightwave/noras-mix-5/rank-26", "Nora's Mix Vol. 5", { rotation: "Rank 26" }],
            ["*Obtained from [[Operation: Hostile Mergers]] Mission 3", "data:operation/hostile-mergers/mission-3", "Operation: Hostile Mergers", { sourceVariant: "Mission 3", isEvent: true }],
        ] as const) {
            if (!ended.includes(quote)) continue;
            appendWikiOccurrence(out, { section: "RetiredBuiltOmniForma", sourceId, sourceLabel: location, sourceLocation: location,
                rawReward: "Omni Forma", chance: 1, chanceSemantics: "deterministic", availability: "retired", ...context,
                primarySources: [wikiSource(omni.page, omni.locator, quote)],
            }, builtOmni);
        }
    }
    const weekly = wikiSection(corpus, "Clan Weekly Initiatives", "Possible Rewards");
    const tiers = weekly?.wikitext.match(/^! Tier 1 - 25%<br \/>\n! Tier 2 - 50%<br \/>\n! Tier 3 - 75%<br \/>\n! Tier 4 - 100%$/m);
    const tierFour = weekly?.wikitext.match(/^\|-\n(?:\|[^\n]+\n){3}\| \{\{Gear\|Omni Forma\}\} \(Built\)$/m);
    const clan = wikiSection(corpus, "Clan Weekly Initiatives", "Lead");
    const contribution = clan?.wikitext.split("\n").find(line => line.includes("by completing missions with fellow clan members")
        && line.includes("contribute towards the '''Personal Reward''' track"));
    if (weekly && tiers && tierFour && clan && contribution) appendWikiOccurrence(out, { section: "WeeklyBuiltOmniForma",
        sourceId: "data:activity/clan-weekly-initiatives", sourceLabel: "Clan Weekly Initiatives", sourceLocation: "Clan menu", rawReward: "Omni Forma",
        rotation: "Tier 4", sourceVariant: "Reach 100% personal progress by completing missions with clanmates", availabilityWindow: "Weekly personal rewards",
        chance: null, chanceSemantics: "table_slot", availability: "rotating", prerequisiteIds: [PR.CLAN_DOJO],
        primarySources: [wikiSource(weekly.page, weekly.locator, `${tiers[0]}\n${tierFour[0]}`), wikiSource(clan.page, clan.locator, contribution)],
    }, builtOmni);
    const section = "FormaMarketBundles";
    for (const [name, path, pattern] of [
        ["Forma", "/Lotus/Types/Items/MiscItems/Forma", /^\*From the Market as a three-Forma bundle for \{\{pc\|(\d+)\}\}\.$/m],
        ["Omni Forma", "/Lotus/Types/Items/MiscItems/FormaAura", /^\*Purchased from the \[\[Market\]\][^\n]*\n(?:\*\*[^\n]+\n)*?\*\*3x bundle for \{\{pc\|(\d+)\}\}$/m],
    ] as const) {
        const page = wikiSection(corpus, name, "Acquisition > Completed");
        const quote = page?.wikitext.match(pattern);
        if (!page || !quote || Number(quote[1]) <= 0) continue;
        appendWikiOccurrence(out, { section, sourceId: "data:market/platinum", sourceLabel: "In-Game Market", rawReward: name,
            sourceVariant: `Three ${name} bundle`, quantity: 3, chance: 1, chanceSemantics: "market_offer", availability: "current",
            costs: [{ kind: "platinum", currencyOrItemId: "currency:platinum", rawLabel: "Platinum", amount: Number(quote[1]), consumed: true }],
            primarySources: [wikiSource(page.page, page.locator, quote[0])],
        }, resolver.resolvePath(path));
    }
}

function appendAbyssalSteelPathPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel">) {
    const rewards = wikiSection(corpus, "Abyssal Zone", "Rewards");
    const amounts = rewards?.wikitext.match(/^Abyssal Zone awards [\d, ]+or \d+ \{\{Resource\|Vainthorn\}\} \((\d+), (\d+), or (\d+) on \[\[The Steel Path\]\], in addition to \d+ \{\{Resource\|Steel Essence\}\}\) upon completion of the mission\./m);
    if (!rewards || !amounts) return;
    const sourceId = "data:key/abyssal-beacon";
    const resolution = resolver.resolveLabel("Vainthorn", { preferredNamespace: "items" }).resolution;
    const quantities = amounts.slice(1).map(Number);
    if (new Set(quantities).size !== quantities.length || quantities.some(amount => amount <= 0)) return;
    for (const quantity of quantities) {
        appendWikiOccurrence(out, { section: "AbyssalSteelPathPayouts", sourceId, sourceLabel: "Steel Path Abyssal Zone", sourceLocation: "Abyssal Zone, Ceres",
            sourceTableId: "abyssal-zone/steel-path", rawReward: `${quantity}X Vainthorn`, quantity, chance: null, chanceSemantics: "table_slot",
            availability: "current", prerequisiteIds: [PR.ACTIVITY_ABYSSAL_ZONE, PR.ACTIVITY_STEEL_PATH],
            primarySources: [wikiSource(rewards.page, `${rewards.locator}[Steel Path ×${quantity}]`, amounts[0])],
        }, resolution);
    }
}

function appendLandscapePickupPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">): void {
    for (const [rawReward, sourceId, stage, rule] of [
        ["Tasoma Extract", "data:duviri/tasoma-caves", "Collect Tasoma plants inside Duviri caves", /is a rare resource that can be found in \[\[Duviri\]\] and only found inside caves\./],
        ["Silphsela", "data:duviri/sun-silph", "Collect from Sun Silph on Duviri hills", /are acquired from Sun Silphs that are typically found on hill slopes within Duviri\./],
    ] as const) {
        const source = wikiSection(corpus, rawReward, "Acquisition");
        const quote = source?.wikitext.split("\n").find(line => rule.test(line));
        if (!source || !quote) continue;
        appendWikiOccurrence(out, { section: "LandscapePickupPayouts", sourceId, sourceLabel: "Duviri", stage, rawReward, unknownQuantity: true,
            chance: null, chanceSemantics: "table_slot", availability: "current", primarySources: [wikiSource(source.page, source.locator, quote)],
        }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
    }
    const angel = wikiSection(corpus, "Voidplume Pinion", "Acquisition");
    const guaranteed = angel?.wikitext.split("\n").find(line => line.startsWith("*[[Void Angel]]s found in a dormant state in any [[Zariman Ten Zero]] mission except [[Oro Works]]")
        && line.includes("are guaranteed to drop a Voidplume Pinion upon death as an interactable pickup."));
    if (angel && guaranteed) appendWikiOccurrence(out, { section: "LandscapePickupPayouts", sourceId: "data:zariman/dormant-void-angel",
        sourceLabel: "Dormant Void Angel", stage: "Collect the pickup after defeating a Dormant Void Angel", rawReward: "Voidplume Pinion",
        chance: 1, chanceSemantics: "deterministic", availability: "current", primarySources: [wikiSource(angel.page, angel.locator, guaranteed)],
    }, resolver.resolvePath("/Lotus/Types/Gameplay/Zariman/Resources/VoidAngelItem"));
}

function appendLandscapeContainerPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel">): void {
    for (const rawReward of ["Phasmin", "Noctrul", "Travoride", "Axidite", "Amarast", "Hesperon", "Venerol"]) {
        const heading = rawReward === "Phasmin" || rawReward === "Noctrul" || rawReward === "Amarast" ? "Acquisition" : "Lead";
        const page = wikiSection(corpus, rawReward, heading);
        const quote = page?.wikitext.split("\n").find(line => /^\*Dropped from storage containers found in Orb Vallis,/.test(line)
            || /(?:can|Can) also drop from any container in \[\[Orb Vallis\]\]\./.test(line));
        if (!page || !quote) continue;
        appendWikiOccurrence(out, { section: "LandscapeContainerPickups", sourceId: "data:container/fortuna/resource-containers",
            sourceLabel: "Orb Vallis storage containers", sourceLocation: "Orb Vallis", stage: "Open resource containers", rawReward,
            chance: null, chanceSemantics: "table_slot", unknownQuantity: true, availability: "current", prerequisiteIds: [PR.HUB_FORTUNA],
            primarySources: [wikiSource(page.page, page.locator, quote)],
        }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
    }
    for (const [rawReward, container, pattern] of [
        ["Pustulite", "Gravid Blastema", /It is found in Gravid Blastemas/],
        ["Ganglion", "Haptic Frond", /They are found on Haptic Fronds/],
        ["Lucent Teroglobe", "Vitrific Outcrop", /They can be retrieved from Vitrific Outcrops/],
    ] as const) {
        const page = wikiSection(corpus, rawReward, "Lead");
        const quote = page?.wikitext.split("\n").find(line => line.includes("[[Cambion Drift]]") && pattern.test(line));
        if (!page || !quote) continue;
        appendWikiOccurrence(out, { section: "LandscapeContainerPickups", sourceId: "data:container/deimos/cambion-drift",
            sourceLabel: container, sourceLocation: "Cambion Drift, Deimos", stage: `Break a ${container}`, rawReward,
            chance: null, chanceSemantics: "table_slot", unknownQuantity: true, availability: "current", prerequisiteIds: [PR.HEART_OF_DEIMOS],
            primarySources: [wikiSource(page.page, page.locator, quote)],
        }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
    }
}

function appendHexTreasurePayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const type = wikiSection(corpus, "Hex Treasure", "Types");
    const locations = wikiSection(corpus, "Hex Treasure", "Acquisition");
    const spawn = locations?.wikitext.split("\n").find(line => /^\*All \[\[Höllvania\]\] missions can spawn a total of \d+ Hex Treasures\.$/.test(line));
    if (!type || !locations || !spawn) return;
    for (const [rawReward, path, proofPattern, rank] of [
        ["35mm Film", "/Lotus/Types/Gameplay/1999Wf/Resources/HexDogTagQuincy", /^\*\*The remaining six will spawn as the \{\{sc\|750\}\} treasures, with the type selected at random\.$/, "750"],
        ["Argon Burger Meal", "/Lotus/Types/Gameplay/1999Wf/Resources/HexDogTagUncommon", /^\*\*One is guaranteed to be an \{\{Resource\|Argon Burger Meal\}\}\.$/, undefined],
    ] as const) {
        const payout = locations.wikitext.split("\n").find(line => proofPattern.test(line));
        const tableRow = [...type.wikitext.matchAll(/^\|\{\{Resource\|([^}]+)\}\}\n\|\{\{sc\|([\d,]+)\}\}$/gm)]
            .find(row => row[1] === rawReward && (!rank || rank === row[2]));
        if (!payout || !tableRow) continue;
        appendWikiOccurrence(out, { section: "HollvaniaHexTreasures", sourceId: "data:1999/resources", sourceLabel: "Höllvania Hex Treasures",
            rawReward, unwrappedPath: path, sourceLocation: "Höllvania", stage: "Höllvania Hex Treasure pickup",
            chance: null, chanceSemantics: "table_slot", unknownQuantity: true, availability: "current",
            primarySources: [wikiSource(type.page, type.locator, tableRow[0]), wikiSource(locations.page, locations.locator, `${spawn}\n${payout}`)],
        }, resolver.resolvePath(path));
    }
}

function appendGrendelLocatorPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel">, existing: readonly IndependentOpportunityOccurrence[]): void {
    const acquisition = wikiSection(corpus, "Grendel/Main", "Acquisition");
    const offer = acquisition?.wikitext.match(/^.*Locators''', which can be purchased from the \[\[Arbitration Honors\]\] vendor found in any Relay for (\d+) \{\{Resource\|Vitus Essence\}\} each\.$/m);
    const guarantee = acquisition?.wikitext.split("\n").find(line => line.startsWith("Each mission is guaranteed to award the associated Grendel component blueprint if successfully completed"));
    const access = acquisition?.wikitext.split("\n").find(line => line.includes("only the player who selects the mission requires a Locator, while all squad members receive the component reward upon completion."));
    if (!acquisition || !offer || !guarantee || !access) return;
    const cost = parsedItemCost(resolver, "Vitus Essence", Number(offer[1]));
    if (!cost) return;
    const shop = "data:vendor/arbitrations/galatea";
    for (const [line, part, mission] of acquisition.wikitext.matchAll(/^\*The \{\{Resource\|Grendel (Chassis|Neuroptics|Systems) Locator\}\} unlocks the '''\[\[([^|\]]+)\]\]''',/gm)) {
        const locatorLabel = `Grendel ${part} Locator`;
        const locator = resolver.resolveLabel(locatorLabel, { preferredNamespace: "items" }).resolution;
        const offerExists = existing.some(occ => occ.sourceId === shop && occ.canonicalId === locator.canonicalId
            && occ.resolutionStatus === "resolved_exact" && !occ.duplicateOfOccurrenceId && occ.costs?.length === 1
            && occ.costs[0]?.currencyOrItemId === cost.currencyOrItemId && occ.costs[0]?.amount === cost.amount);
        if (!offerExists) appendWikiOccurrence(out, { section: "GrendelLocatorOffers", sourceId: shop, sourceLabel: "Arbitration Honors",
            rawReward: locatorLabel, stage: `Arbitration Honors, ${cost.amount} Vitus Essence`, chance: 1, chanceSemantics: "vendor_offer", costs: [cost],
            availability: "current", primarySources: [wikiSource(acquisition.page, acquisition.locator, `${line}\n${offer[0]}`)],
        }, locator);
        const rawReward = `Grendel ${part} Blueprint`;
        appendWikiOccurrence(out, { section: "GrendelLocatorMissions", sourceId: dataSourceId(["grendel", mission!]), sourceLabel: mission,
            stage: `Requires ${locatorLabel} or a squad host with one`, rawReward, chance: 1, chanceSemantics: "deterministic", availability: "current",
            primarySources: [wikiSource(acquisition.page, acquisition.locator, `${line}\n${guarantee}\n${access}`)],
        }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
    }
}

export function readAridFearBlueprintOffer(corpus: OnlineAcquisitionCorpus | null) {
    const arid = wikiSection(corpus, "Corpus Void Key", "Acquisition");
    const closed = arid?.wikitext.split("\n").find(line => line.includes("Neither the Key, nor its blueprint or components were removed from the player's inventory after Operation: Arid Fear ended."));
    const price = arid?.wikitext.match(/^The Corpus Void Key's blueprint was obtained from the \[\[Market\]\] for \{\{cc\|([\d,]+)\}\}\. It used a \[\[Corpus Cipher\]\] and \[\[Corpus Datamass\]\], both components that could only be gained from \[\[Alerts\]\] during the event\.$/m);
    if (!arid || !closed || !price) return;
    const amount = Number(price[1]!.replaceAll(",", ""));
    if (amount <= 0) return;
    return { amount, proof: wikiSource(arid.page, arid.locator, `${price[0]}\n${closed}`) };
}

function appendFactionDeathSquadBlueprints(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    recipes: Readonly<Record<string, ExportRecipeDef>>, resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">): void {
    const specters = wikiSection(corpus, "Specter", "Syndicate Specters");
    const source = wikiSection(corpus, "Syndicate", "Notes");
    const award = specters?.wikitext.split("\n").find(line => line === "Their blueprints can also be acquired from Syndicate death squads, with the type of blueprint awarded depending on their respective Syndicates.");
    const access = source?.wikitext.split("\n").find(line => line.startsWith("*Having a negative rank with a syndicate will summon Eximus death squads"));
    if (!specters || !source || !award || !access) return;
    for (const [line, enemy, faction] of specters.wikitext.matchAll(/^\|\{\{E\|([^|}]+)\}\}<br \/>[^\n]+ \[\[Eximus\]\] Specter<br \/>\(\{\{Faction\|([^|}]+)\}\}\)\s*$/gm)) {
        const label = `${enemy === "MOA" ? "Moa" : enemy} Specter Blueprint`;
        const { resolution: res } = resolver.resolveLabel(label, { preferredNamespace: "items" });
        const path = res.canonicalId?.slice("items:".length);
        if (!path?.startsWith("/Lotus/Types/Recipes/Components/") || !path.endsWith("BallBlueprint")) continue;
        const recipe = recipes[path];
        if (!recipe || recipe.consumeOnUse !== true || recipe.resultType !== `/Lotus/Types/Restoratives/Consumable/${path.split("/").at(-1)!.replace(/Blueprint$/, "")}`) continue;
        const group = slugToken(faction!);
        appendWikiOccurrence(out, { section: "FactionDeathSquadBlueprints", sourceId: `data:syndicate/death-squad/${group}`, sourceLabel: `${faction} death squad`,
            rawReward: label, unwrappedPath: path, sourceVariant: "Random death squad encounter", chance: null,
            chanceSemantics: "independent_roll", availability: "current",
            prerequisiteIds: [`syndicate_${group.replace(/^the-/, "").replaceAll("-", "_")}_disfavor`],
            exportLocator: `ExportRecipes.json#${path}.resultType`, primarySources: [wikiSource(specters.page, specters.locator, `${award}\n${line}`),
                wikiSource(source.page, source.locator, access)],
        }, resolver.resolvePath(path));
    }
}

function appendArchivedEventPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">): void {
    // Historical notes only count when they name both the actual payout and
    // the closure of its specific event or storefront.
    const operation = wikiSection(corpus, "Operation Sling-Stone", "Lead");
    const corruptors = wikiSection(corpus, "Operation Sling-Stone", "Event mission details");
    const end = operation?.wikitext.split("\n").find(line => line.includes("ended with the destruction of the last ship on Sunday night."));
    const drop = corruptors?.wikitext.split("\n").find(line => line.includes("the Alpha corruptor, and the Beta Corruptor.")
        && line.includes("Corruptors are gained by killing [[Infested]]"));
    if (operation && corruptors && end && drop) {
        for (const type of ["Alpha", "Beta"] as const) {
            appendWikiOccurrence(out, { section: "ArchivedOperationPayouts", sourceId: "data:unobtainable/legacy", sourceLabel: "Operation Sling-Stone",
                rawReward: `${type} Corruptor`, unknownQuantity: true, chance: null, chanceSemantics: "table_slot", availability: "retired",
                primarySources: [wikiSource(corruptors.page, corruptors.locator, drop), wikiSource(operation.page, operation.locator, end)],
            }, resolver.resolvePath(`/Lotus/Types/Restoratives/Consumable/${type}Corruptor`));
        }
    }
    const arid = readAridFearBlueprintOffer(corpus);
    if (arid) {
        const sourceId = "data:events/arid-fear";
        const common = { section: "ArchivedOperationPayouts", sourceId, sourceLabel: "Operation: Arid Fear", isEvent: true, availability: "retired",
            primarySources: [arid.proof],
        } as const;
        appendWikiOccurrence(out, { ...common, rawReward: "Corpus Cipher", unknownQuantity: true, chance: null, chanceSemantics: "table_slot" },
            resolver.resolveLabel("Corpus Cipher", { preferredNamespace: "items" }).resolution);
        // Crafting the key does not provide a separate payout of the built key.
        appendWikiOccurrence(out, { ...common, rawReward: "Corpus Void Key Blueprint", chance: 1, chanceSemantics: "market_offer",
            costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: arid.amount, consumed: true }],
        }, resolver.resolvePath("/Lotus/Types/Items/Research/CaptureKeyBlueprint"));
    }
    const scarlet = wikiSection(corpus, "Operation: Scarlet Spear", "Lead");
    const window = scarlet?.wikitext.split("\n").find(line => /^'''Operation: Scarlet Spear''' is an event released on .* and ended on /.test(line));
    const scoring = wikiSection(corpus, "Operation: Scarlet Spear", "Scarlet Credits/Scoring");
    const credits = scoring?.wikitext.split("\n").find(line => line.startsWith("Scarlet Credits are a unique event-exclusive currency that can be gained by completing Ground Assaults or Murex Raids."));
    if (scarlet && window && scoring && credits) appendWikiOccurrence(out, {
        section: "ArchivedOperationPayouts", sourceId: "data:events/scarlet-spear", sourceLabel: "Operation: Scarlet Spear",
        rawReward: "Scarlet Credits", isEvent: true, unknownQuantity: true, chance: null, chanceSemantics: "table_slot", availability: "retired",
        primarySources: [wikiSource(scoring.page, scoring.locator, credits), wikiSource(scarlet.page, scarlet.locator, window)],
    }, resolver.resolvePath("/Lotus/Types/Items/Events/OperationsCredits"));
    const oplink = wikiSection(corpus, "OpLink", "Acquisition");
    const purchase = oplink?.wikitext.match(/^It can be purchased during \[\[Operation: Scarlet Spear\]\] from \[\[Little Duck\]\] aboard a Scarlet Spear Flotilla for \{\{cc\|([\d,]+)\}\}\.$/m);
    if (scarlet && window && oplink && purchase) appendWikiOccurrence(out, { section: "ArchivedOperationPayouts", sourceId: "data:events/scarlet-spear",
        sourceLabel: "Little Duck — Operation: Scarlet Spear", sourceLocation: "Scarlet Spear Flotilla", rawReward: "OpLink", isEvent: true,
        chance: 1, chanceSemantics: "vendor_offer", availability: "retired",
        costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: Number(purchase[1]!.replaceAll(",", "")), consumed: true }],
        primarySources: [wikiSource(oplink.page, oplink.locator, purchase[0]), wikiSource(scarlet.page, scarlet.locator, window)],
    }, resolver.resolvePath("/Lotus/Types/Restoratives/ScenarioBeacon"));

    const archive = wikiSection(corpus, "Tactical Alert/Archive", "Lead");
    const wolf = archive?.wikitext.match(/^\|alert = Wolf Hunt \(2019\)\n[\s\S]+?<section end="tacalert_alert_WolfHunt2019" \/>/m)?.[0];
    const nitain = wolf?.match(/^\|success = '''Completing the first mission:'''\n[\s\S]+?^:''Attached: \{\{Resource\|Nitain Extract\}\} \((\d+)x\)''$/m);
    const availability = wolf && [...wolf.matchAll(/^! style="text-align:center;"\|(\d{4}-\d{2}-\d{2})$/gm)];
    const access = wolf?.match(/^\|mechanics = Requires \[\[Nightwave\]\] Rank (\d+) to participate in this tactical alert\.$/m);
    if (archive && nitain && availability?.length === 2 && access) appendWikiOccurrence(out, { section: "ArchivedOperationPayouts",
        sourceId: "data:alert/wolf-hunt-2019-1", sourceLabel: "Wolf Hunt (2019)", sourceLocation: "The Wolf Hunt: Tactical Alert #1",
        stage: "First mission completion inbox", sourceVariant: `Nightwave Rank ${access[1]}`, rawReward: "Nitain Extract", quantity: Number(nitain[1]),
        availabilityWindow: `${availability[0]![1]} – ${availability[1]![1]}`, chance: 1, chanceSemantics: "deterministic", availability: "retired", isEvent: true,
        primarySources: [wikiSource(archive.page, `${archive.locator}[tacalert_alert_WolfHunt2019]`,
            `${access[0]}\n${nitain[0]}\n${availability[0]![0]}\n${availability[1]![0]}`)],
    }, resolver.resolvePath("/Lotus/Types/Items/MiscItems/Alertium"));

    const glassmaker = wikiSection(corpus, "Nightwave/Series 3", "Lead");
    const glassEnd = glassmaker?.wikitext.split("\n").find(line => line.includes("Nightwave Series 3: Glassmaker began on ") && line.includes(" and ended on "));
    const cephalites = wikiSection(corpus, "Nightwave/Series 3", "Mechanics");
    const resonance = cephalites?.wikitext.match(/^\*\*These glassed enemies[^\n]+had a chance to drop (\d+) \[\[Cephalite Resonance\]\],[^\n]+$/m);
    if (glassmaker && glassEnd && cephalites && resonance) appendWikiOccurrence(out, { section: "ArchivedOperationPayouts", sourceId: "data:nightwave/glassmaker",
        sourceLabel: "Nightwave: Series 3 — Glassmaker", stage: "Defeat a glassed enemy", rawReward: "Cephalite Resonance", quantity: Number(resonance[1]),
        chance: null, chanceSemantics: "independent_roll", availability: "retired", archiveOnly: "ended_nightwave_season", isEvent: true,
        primarySources: [wikiSource(cephalites.page, cephalites.locator, resonance[0]), wikiSource(glassmaker.page, glassmaker.locator, glassEnd)],
    }, resolver.resolvePath("/Lotus/Types/PickUps/Nightwave/CephalonFissureTimePointItem"));

    const bait = wikiSection(corpus, "Fishing", "Gear > Bait");
    const oldRecipes = bait?.wikitext.split("\n").find(line => line.startsWith("Prior to {{ver|24.6}}, Fisher Hai-Luk sold reusable bait blueprints, which have since been changed to pre-crafted baits."));
    const history = wikiSection(corpus, "Fishing", "Patch History");
    const replaced = history?.wikitext.split("\n").find(line => line.startsWith("*Replaced Bait Blueprints with Baits in Fisher Hai-Luk’s Offerings."));
    if (!bait || !oldRecipes || !history || !replaced) return;
    const sourceId = "data:vendor/cetus/hai-luk";
    for (const [label, name] of [["Peppered Bait", "GenericFishBait"], ["Twilight Bait", "BothUncommonFishBait"],
        ["Murkray Bait", "BothRareFishBaitA"], ["Norg Bait", "NightRareFishBaitA"], ["Cuthol Bait", "NightRareFishBaitB"], ["Glappid Bait", "NightLegendaryFishBait"]] as const) {
        const offer = bait.wikitext.split("\n").find(line => line === `| ${label}`);
        if (!offer) continue;
        appendWikiOccurrence(out, { section: "RetiredCetusBaitOffers", sourceId, sourceLabel: "Fisher Hai-Luk", rawReward: `${label} Blueprint`,
            unknownQuantity: true, chance: null, chanceSemantics: "table_slot", availability: "retired", availabilityWindow: "Before Update 24.6",
            costsDisposition: "unknown", primarySources: [wikiSource(bait.page, bait.locator, `${offer}\n${oldRecipes}`),
                wikiSource(history.page, history.locator, replaced)],
        }, resolver.resolvePath(`/Lotus/Types/Recipes/Fishing/FishBaits/${name}Blueprint`));
    }
}

/** Update 36 put these five separate inventory cards in the relay, not in Simaris's shop. */
export function readKroniaPrexPickups(corpus: OnlineAcquisitionCorpus | null) {
    const history = wikiSection(corpus, "Decorations", "Patch History");
    const listing = history?.wikitext.match(/^;New Prex Cards\n+(There’s word that several Prex Cards have been strewn about the '''Kronia Relay on Saturn'''[^\n]+)\n((?:\*[A-Za-z-]+ Prex Card\n)+)/m);
    if (!history || !listing) return [];
    return Array.from(listing[2]!.matchAll(/^\*([A-Za-z-]+) Prex Card$/gm), ([line, frame]) => ({
        path: `/Lotus/Types/PickUps/LoreCards/LoreCardItem/LoreCard${frame}Item`, rawReward: `${frame} Prex`,
        sourceId: "data:relay/kronia", sourceLocation: "Kronia Relay, Saturn", stage: "Collect the hidden Prex card",
        proof: wikiSource(history.page, history.locator, `${listing[1]}\n${line}`),
    }));
}

export interface ObservedPlayerPayout {
    path: string;
    rawReward: string;
    sourceId: string;
    sourceKind: "other" | "mission" | "enemy" | "vendor" | "event" | "quest" | "market";
    sourceLocation?: string;
    stage: string;
    difficulty?: "Normal" | "Steel Path";
    quantity?: number;
    quantityMax?: number;
    chance: number | null;
    chanceSemantics: "deterministic" | "independent_roll" | "vendor_offer" | "table_slot";
    availability: OpportunityAvailability;
    isEvent?: true;
    prerequisiteIds?: readonly string[];
    costs?: OccurrenceCost[];
    primarySources: readonly [PassBPrimarySourceRef, ...PassBPrimarySourceRef[]];
}

/** Captura's scene tabs are absent from the corpus section projection. Each
 * reviewed row below comes from the exact full wikitext at the retained digest. */
export function readReviewedCapturaPayouts(corpus: OnlineAcquisitionCorpus | null): ObservedPlayerPayout[] {
    const page = corpus?.getPageObservation("warframe_wiki", "Captura");
    if (!isPinnedWikiObservation(page, "Captura") || page.revid !== 2836881
        || page.sha256 !== "6ec51a48e5dffbfb664b9eb4f93442a2f435c71b5bc718eb06d5a279a51f18f6") return [];
    const out: ObservedPlayerPayout[] = [];
    for (const [name, asset] of [["Cenote", "Cenote"], ["Crypt", "BurialChamber"], ["Depths", "Calamity"],
        ["Forsaken", "Forsaken"], ["Heart", "Heart"], ["Membrane", "Schism"], ["Verge", "Spawn"]] as const) {
        const rawReward = `Deimos ${name} Scene`;
        out.push({ path: `/Lotus/Types/Items/MiscItems/PhotoboothTileDeimos${asset}`, rawReward, sourceKind: "other",
            sourceId: "data:container/deimos/isolation-vault", sourceLocation: "Isolation Vaults, Cambion Drift", stage: "Open a Deimos Captura Container in an Isolation Vault",
            chance: null, chanceSemantics: "table_slot", availability: "unknown", prerequisiteIds: [PR.HEART_OF_DEIMOS],
            primarySources: [wikiSource(page, `Captura#Scenes[${rawReward}]`,
                `{{SceneBox|Deimos${name}Scene.png|Deimos|${rawReward}||Yes|Dropped from [[Storage Container#Misc|Deimos Captura Container]] in [[Isolation Vault#Secrets|Isolation Vaults]]|}}`)],
        });
    }
    out.push({ path: "/Lotus/Types/Items/MiscItems/PhotoboothTileDeimosHub", rawReward: "Deimos Necralisk Scene", sourceKind: "quest",
        sourceId: "data:quest/heart-of-deimos", stage: "Complete Heart of Deimos", quantity: 1, chance: 1, chanceSemantics: "deterministic", availability: "current",
        primarySources: [wikiSource(page, "Captura#Scenes[Deimos Necralisk Scene]",
            "{{SceneBox|DeimosNecraliskScene.png|Necralisk|Deimos Necralisk Scene|||Unlocked after completing <br> the [[Heart of Deimos]] quest|}}")],
    });
    for (const [name, asset] of [["Altar", "IntReverence"], ["Balcony", "ConTallJunctionOne"], ["Basin", "IntCaveDescent"],
        ["Concourse", "IntDescent"], ["Fountain", "ConTransitionPlusOne"]] as const) {
        const rawReward = `Sentient ${name} Scene`;
        out.push({ path: `/Lotus/Types/Items/PhotoBooth/PhotoboothTileSentient${asset}`, rawReward, sourceKind: "vendor",
            sourceId: "data:vendor/fortuna/vox-solaris", sourceLocation: "Little Duck, Fortuna Backroom", stage: "Little Duck's Exotic Goods",
            quantity: 1, chance: 1, chanceSemantics: "vendor_offer", availability: "current",
            prerequisiteIds: [PR.WAR_WITHIN, PR.RISING_TIDE, PR.SYSTEM_PROXIMA_VEIL_ACCESS],
            costs: [{ kind: "item", currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/SentientFragmentLootItem", rawLabel: "Anomaly Shard", amount: 10, consumed: true }],
            primarySources: [wikiSource(page, `Captura#Scenes[${rawReward}]`,
                `{{SceneBox|Sentient${name}Scene.png|Sentient|${rawReward}| {{Resource|Anomaly Shard|icon=only}}10|Yes|Purchased from [[Little Duck]]'s [[Little Duck#Exotic Goods|Exotic Goods]]<br> must have [[The War Within]] and [[Rising Tide]] quests completed with [[Veil Proxima]] unlocked|}}`)],
        });
    }
    return out;
}

/** Reconstruct the historical awards behind the old inventory-only labels.
 * A retired record is not evidence that it previously dropped or was sold. */
export function readRetiredPlayerPayouts(corpus: OnlineAcquisitionCorpus | null): ObservedPlayerPayout[] {
    const out: ObservedPlayerPayout[] = [];
    const common = { sourceId: "data:unobtainable/legacy", availability: "retired", chance: 1, chanceSemantics: "deterministic" } as const;
    const pyrus = wikiSection(corpus, "The Pyrus Project", "Lead");
    const pyrusEnd = pyrus?.wikitext.split("\n").find(line => line.startsWith("'''The Pyrus Project''' is a limited time event")
        && line.includes("active until September 13th, 2018"));
    if (pyrus && pyrusEnd) for (const [rawReward, path, page, rule, stage] of [
        ["Trembera Essence", "/Lotus/Types/Items/RelayRebuild/PhaseThreeEarthEssence", "Trembera Essence",
            /^Trembera can be gained on either \[\[Earth\]\], \[\[Mercury\]\], \[\[Ceres\]\], or \[\[Saturn\]\] by breaking open containers and killing enemies\.$/,
            "Defeat enemies or break containers during The Pyrus Project"],
        ["Relay Strut Component Blueprint", "/Lotus/Types/Recipes/Components/RelayThermicStrutBlueprint", "Relay Strut Component",
            /^The Blueprint for the \{\{PAGENAME\}\} is attached in a message from Cressa Tal to the player in their inbox and is reusable\.$/,
            "Receive Cressa Tal's inbox message"],
    ] as const) {
        const source = wikiSection(corpus, page, "Acquisition");
        const award = source?.wikitext.split("\n").find(line => rule.test(line));
        if (!source || !award) continue;
        const blueprint = rawReward.endsWith(" Blueprint");
        out.push({ path, sourceId: "data:events/pyrus-project", rawReward, sourceKind: "event", isEvent: true,
            stage, ...(blueprint ? { quantity: 1 } : {}), chance: blueprint ? 1 : null,
            chanceSemantics: blueprint ? "deterministic" : "independent_roll", availability: "retired",
            primarySources: [wikiSource(source.page, source.locator, award), wikiSource(pyrus.page, pyrus.locator, pyrusEnd)],
        });
    }
    if (pyrus && pyrusEnd) for (const [rawReward, leaf, title, stage, pattern] of [
        ["Pyrus Essence", "PhaseOneFireElement", "Pyrus Essence", "Capture a Pyrus Essence Carrier during The Pyrus Project", /^\{\{Resource\|Pyrus Essence\}\} can be gained on either/],
        ["Relay Strut Component Blueprint", "PhaseOneClanItemBlueprint", "Relay Strut Component", "Receive Cressa Tal's inbox during The Pyrus Project", /^The Blueprint for the \{\{PAGENAME\}\} is attached in a message from Cressa Tal/],
    ] as const) {
        const page = wikiSection(corpus, title, "Acquisition");
        const award = page?.wikitext.split("\n").find(line => pattern.test(line));
        const quantities = leaf === "PhaseOneFireElement" ? page?.wikitext.match(/^The amount of Pyrus Essence gained per capture depends on the planet,[^\n]+dropping (\d+), \d+, \d+, and (\d+) Pyrus Essence respectively\.$/m) : null;
        if (!page || !award || leaf === "PhaseOneFireElement" && !quantities) continue;
        out.push({ ...common, path: `/Lotus/Types/Items/RelayRebuild/${leaf}`, rawReward, sourceKind: "other", stage,
            quantity: quantities ? Number(quantities[1]) : 1, quantityMax: quantities ? Number(quantities[2]) : 1,
            primarySources: [wikiSource(page.page, page.locator, quantities ? `${award}\n${quantities[0]}` : award), wikiSource(pyrus.page, pyrus.locator, pyrusEnd)],
        });
    }
    const gargoyle = wikiSection(corpus, "Operation: Gargoyle's Cry", "Lead");
    const gargoyleEnd = gargoyle?.wikitext.split("\n").find(line => /^The event lasted from December 18, 2023.*January 15, 2024/.test(line));
    if (gargoyle && gargoyleEnd) for (const [rawReward, leaf, boss] of [
        ["Curse of Knowing", "EntratiEventCurseItemA", "The Fragmented Suzerain"], ["Curse of Hearing", "EntratiEventCurseItemB", "The Fragmented Zelator"],
        ["Curse of Seeing", "EntratiEventCurseItemC", "The Fragmented Anchorite"], ["Grotesque Splinter", "EntratiEventOctopedeItem", "The Fragmented"],
    ] as const) {
        const page = wikiSection(corpus, rawReward, "Acquisition");
        const award = page?.wikitext.split("\n").find(line => line.startsWith("* Defeating ") && line.includes(`[[${boss}]]`)
            && line.includes("during the Operation; which will drop "));
        const min = award?.match(/which will drop (\d+)(?:-\d+)? \{\{Resource\|/);
        const max = award?.match(/, or (?:\d+-)?(\d+) on \[\[Steel Path\]\]\./);
        if (!page || !award || !min || !max) continue;
        out.push({ ...common, path: `/Lotus/Types/Gameplay/EntratiLab/Resources/${leaf}`, rawReward, sourceKind: "other",
            stage: `Defeat ${boss} during Operation: Gargoyle's Cry`, quantity: Number(min[1]), quantityMax: Number(max[1]),
            primarySources: [wikiSource(page.page, page.locator, award), wikiSource(gargoyle.page, gargoyle.locator, gargoyleEnd)],
        });
    }
    const tethra = wikiSection(corpus, "Tethra's Doom", "Lead");
    const tethraEnd = tethra?.wikitext.split("\n").find(line => line.includes("and ended at 12 PM EDT on Wednesday, March 12, 2014."));
    if (tethra && tethraEnd) {
        const closure = wikiSource(tethra.page, tethra.locator, tethraEnd);
        const fragments = wikiSection(corpus, "Tethra Data Fragments", "Acquisition");
        const finish = fragments?.wikitext.match(/^Upon completing the Tethra's Doom \[\[Interception\]\] mission on Earth, players will be awarded two fragments regardless of how long they play per session\.$/m);
        if (fragments && finish) out.push({ ...common, path: "/Lotus/Types/Items/MiscItems/DataFragment", rawReward: "Tethra Data Fragments",
            sourceKind: "event", stage: "Complete the Tethra's Doom Interception mission on Earth", quantity: 2, isEvent: true,
            primarySources: [wikiSource(fragments.page, fragments.locator, finish[0]), closure],
        });
        const grant = tethra.wikitext.split("\n").find(line => line.includes("using the Tethra Cipher Blueprint I have sent you."));
        if (grant) out.push({ ...common, path: "/Lotus/Types/Keys/NightmareRetrievalKeyBlueprint", rawReward: "Tethra Shield Cipher Blueprint",
            sourceKind: "event", stage: "Receive the Lotus's blueprint during Tethra's Doom", quantity: 1, isEvent: true,
            primarySources: [wikiSource(tethra.page, tethra.locator, grant), closure],
        });
    }
    for (const [tier, name] of [["Small", "Humble"], ["Medium", "Faithful"], ["Large", "Passionate"]] as const) {
        const rawReward = `${name} Void Offering`;
        const page = wikiSection(corpus, rawReward, "Acquisition");
        const sale = page?.wikitext.match(new RegExp(`^The ${rawReward} could be purchased for \\{\\{cc\\|([\\d,]+)\\}\\} from the \\[\\[Market\\]\\], found under '''Equipment''', subsection '''Gear'''\\. However, it was discontinued after the event officially ended\\.$`, "m"));
        if (page && sale) out.push({ ...common, path: `/Lotus/Types/Restoratives/Consumable/CreditChip${tier}`, rawReward,
            sourceKind: "market", stage: "Purchase an individual charge during Operation: False Profit", quantity: 1, isEvent: true,
            chanceSemantics: "vendor_offer", costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: Number(sale[1]!.replaceAll(",", "")), consumed: true }],
            primarySources: [wikiSource(page.page, page.locator, sale[0])],
        });
    }
    const rathuum = wikiSection(corpus, "Operation: Rathuum", "Lead");
    const rathuumEnd = rathuum?.wikitext.split("\n").find(line => line.startsWith("This event began on Friday, April 29th, 2016 and ended Monday, May 9th, 2016 on PC."));
    // The original rules are in an unprojected subsection of this harvested revision.
    if (rathuum && rathuumEnd && rathuum.page.revid === 2658463
        && rathuum.page.sha256 === "346d9a85dee49ebf40de870d145d68075bc60078c0ac0480b39485d98fb29160") {
        const award = "***Defeating Kela for the first time also awards players with the coordinates of the defectors' location. Once the players are back on the landing craft, they will receive a message from [[Steel Meridian]], requesting that they turn over the coordinates to them so they can rescue the defectors.";
        out.push({ ...common, path: "/Lotus/Types/Items/SyndicateDogTags/KelaEventDogTag", rawReward: "Rathuum Prisoner Coordinates", sourceKind: "other",
            stage: "Defeat Kela De Thaym for the first time during Operation: Rathuum", quantity: 1, isEvent: true,
            primarySources: [wikiSource(rathuum.page, "Operation: Rathuum#Assassinating_Kela_De_Thaym", award), wikiSource(rathuum.page, rathuum.locator, rathuumEnd)],
        });
    }
    const nezha = wikiSection(corpus, "Nezha/Main", "Acquisition");
    const market = nezha?.wikitext.match(/^Prior to \{\{ver\|(19)\}\}, Nezha's main blueprint could be purchased from the \[\[Market\]\] for \{\{cc\|([\d,]+)\}\}.+$/m);
    if (nezha && market) out.push({ ...common, sourceId: "data:market/credits", sourceKind: "market",
        path: "/Lotus/Types/Recipes/WarframeRecipes/NezhaBlueprint", rawReward: "Nezha Blueprint", quantity: 1,
        stage: `Before Update ${market[1]}.0`, chanceSemantics: "vendor_offer",
        costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: Number(market[2]!.replaceAll(",", "")), consumed: true }],
        primarySources: [wikiSource(nezha.page, nezha.locator, market[0])],
    });
    const dna = wikiSection(corpus, "DNA Stabilizer", "Acquisition > History");
    const dnaLead = wikiSection(corpus, "DNA Stabilizer", "Lead");
    const dnaEnd = dnaLead?.wikitext.split("\n").find(line => line.includes("this item has been removed from the [[Market]]"));
    const dnaPrice = dna?.wikitext.match(/^Previously, DNA Stabilizers could be bought from the Market in the ''Companions'' section, costing \{\{cc\|([\d,]+)\}\} for a pack of six stabilizers\. Installing the \[\[Nutrio Incubator Upgrade Segment\]\] would reduce this cost to \{\{cc\|([\d,]+)\}\}\./m);
    if (dna && dnaLead && dnaEnd && dnaPrice) for (const [i, stage] of [[1, "Purchase a pack of six DNA Stabilizers"], [2, "Purchase a discounted pack with the Nutrio Incubator Upgrade Segment"]] as const) {
        out.push({ ...common, path: "/Lotus/Types/Game/KubrowPet/KubrowPetFood", rawReward: "DNA Stabilizers", sourceKind: "market", stage,
            chanceSemantics: "vendor_offer", quantity: 6, costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits",
                amount: Number(dnaPrice[i]!.replaceAll(",", "")), consumed: true }],
            primarySources: [wikiSource(dna.page, dna.locator, dnaPrice[0]), wikiSource(dnaLead.page, dnaLead.locator, dnaEnd)],
        });
    }
    return out;
}

/** The operation announcement prices the reusable recipes, not the charge
 * listings or the Credits consumed each time a charge is crafted. */
export function appendFalseProfitBlueprintOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    recipes: Readonly<Record<string, ExportRecipeDef>>, gear: Readonly<Record<string, PublicExportMarketRecord>>,
    dict: Readonly<Record<string, string>>, resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const operation = wikiSection(corpus, "Operation: False Profit", "Lead");
    const closure = operation?.wikitext.split("\n").find(line => line.startsWith("{{archived}}{{EventConclude}}"));
    if (!operation || !closure) return;
    const sha256 = "2901bbacc21324f1e64aba21c4741cdaf30c57669d624a700f8da64771f27a02";
    const patchSource = {
        url: "https://www.warframe.com/en/news/operation-false-profit-0",
        sha256,
        revision: `sha256:${sha256}`,
        locator: "OPERATION FALSE PROFIT#HERE'S WHAT YOU'LL NEED TO DO",
        excerpt: "Blueprints for three Void Offerings are available in the Market: Humble Void Offering (1,000 Credits), Faithful Void Offering (10,000 Credits) and Passionate Void Offering (100,000 Credits).",
    };
    const prices = new Map([...patchSource.excerpt.matchAll(/\b(\w+ Void Offering) \(([\d,]+) Credits\)/g)]
        .map(([, name, amount]) => [name!, Number(amount!.replaceAll(",", ""))]));
    for (const [tier, name] of [["Small", "Humble"], ["Medium", "Faithful"], ["Large", "Passionate"]] as const) {
        const charge = `${name} Void Offering`;
        const result = `/Lotus/Types/Restoratives/Consumable/CreditChip${tier}`;
        const path = `/Lotus/Types/StoreItems/Consumables/Restoratives/CreditChip${tier}Blueprint`;
        const recipe = recipes[path];
        const amount = prices.get(charge);
        if (!amount || recipe?.resultType !== result || recipe.consumeOnUse !== false || recipe.num !== 1
            || resolveDictString(gear[result]?.name, dict) !== charge) continue;
        const page = wikiSection(corpus, charge, "Acquisition");
        const archival = page?.wikitext.split("\n").find(line => line.startsWith("*Void Offerings were mistakenly released prior to the event as reusable [[blueprints]], rather than individual charges.")
            && line.endsWith("players who purchased these blueprints can continue to craft charges despite the event's conclusion."));
        if (!page || !archival) continue;
        appendWikiOccurrence(out, { section: "FalseProfitBlueprintOffers", sourceId: "data:market/credits", sourceLabel: "In-Game Market",
            rawReward: `${charge} Blueprint`, unwrappedPath: path, stage: "Purchase the reusable blueprint during Operation: False Profit",
            chance: 1, chanceSemantics: "vendor_offer", availability: "retired", isEvent: true, availabilityWindow: "Operation: False Profit (retired)",
            costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount, consumed: true }],
            exportLocator: `ExportRecipes.json#${path}.resultType`, patchSource,
            primarySources: [wikiSource(page.page, page.locator, archival), wikiSource(operation.page, operation.locator, closure)],
        }, resolver.resolvePath(path));
    }
}

function appendRetiredPlayerPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    for (const row of readRetiredPlayerPayouts(corpus)) {
        const { path, ...payout } = row;
        const cleaned: Omit<typeof payout, "sourceKind" | "difficulty"> & { sourceKind?: unknown; difficulty?: unknown } = { ...payout };
        delete cleaned.sourceKind;
        delete cleaned.difficulty;
        appendWikiOccurrence(out, { ...cleaned, section: "ArchivedPersonalPayouts", sourceLabel: payout.stage, unwrappedPath: path,
            ...(payout.quantity === undefined ? { unknownQuantity: true } : {}),
        }, resolver.resolvePath(path));
    }
}

export function appendReviewedCapturaPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    for (const row of readReviewedCapturaPayouts(corpus)) {
        const { path, sourceKind, ...payout } = row;
        const cleaned: Omit<typeof payout, "difficulty"> & { difficulty?: unknown } = { ...payout };
        delete cleaned.difficulty;
        appendWikiOccurrence(out, { ...cleaned, section: `Captura${sourceKind === "vendor" ? "ExoticGoods" : sourceKind === "quest" ? "QuestUnlocks" : "ContainerPickups"}`,
            sourceLabel: payout.sourceLocation ?? payout.stage, unwrappedPath: path, ...(payout.quantity ? {} : { unknownQuantity: true }),
        }, resolver.resolvePath(path));
    }
}

/** These mechanics are separate from the mission decks: completion ranges,
 * enemy pickups, and ended currency windows must not share a generic slot. */
export function readResourceAndOperationPayouts(corpus: OnlineAcquisitionCorpus | null): ObservedPlayerPayout[] {
    const out: ObservedPlayerPayout[] = [];
    for (const [rawReward, path, sourceId, sourceLocation, rule, stage, gates] of [
        ["Beating Heartstrings", "/Lotus/Types/Gameplay/1999Wf/Resources/1999ResourceDefense", "data:node/hollvania/solstice-square", "Solstice Square, Höllvania",
            /^\*Completing a rotation of \[\[Stage Defense\]\] missions \(3 waves\) in \[\[Solstice Square\]\], \[\[Höllvania\]\], awarded in quantities of '''(\d+) - (\d+)''' \('''(\d+) - (\d+)''' in \[\[The Steel Path\]\]\)\.$/m,
            "Complete a three-wave Stage Defense rotation", [PR.THE_HEX]],
        ["Vestigial Motes", "/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionResourceItem", "data:node/uranus/brutus", "Brutus, Uranus",
            /^\*Completing \[\[Ascension\]\] missions on \[\[Brutus\]\], \[\[Uranus\]\], awarded in quantities of (\d+)-(\d+) \((\d+)-(\d+) on \[\[The Steel Path\]\]\)\.$/m,
            "Complete the Ascension mission", [PR.JADE_SHADOWS]],
    ] as const) {
        const source = wikiSection(corpus, rawReward, "Acquisition");
        const payout = source?.wikitext.match(rule);
        if (!source || !payout) continue;
        const proof = wikiSource(source.page, source.locator, payout[0]);
        for (const [i, difficulty] of (["Normal", "Steel Path"] as const).entries()) out.push({ path, sourceId, rawReward, sourceLocation, stage,
            difficulty, sourceKind: "mission", quantity: Number(payout[1 + 2 * i]), quantityMax: Number(payout[2 + 2 * i]),
            chance: 1, chanceSemantics: "deterministic", availability: "current", prerequisiteIds: i ? [...gates, PR.ACTIVITY_STEEL_PATH] : gates,
            primarySources: [proof],
        });
    }
    const entropic = wikiSection(corpus, "Entropic Kuva", "Acquisition");
    const supply = entropic?.wikitext.match(/^Entropic Kuva can be obtained by defeating \[\[Entropic Eximus\]\] units found exclusively on the \[\[Zariman Ten Zero\]\]\. When defeated, Entropic Eximus units can drop between (\d+) and (\d+) Entropic Kuva, unaffected by \[\[Resource Booster\]\]s\.$/m);
    if (entropic && supply) out.push({ path: "/Lotus/Types/Gameplay/Zariman/Resources/EntropicKuvaItem", rawReward: "Entropic Kuva",
        sourceId: "data:openworld/zariman", sourceLocation: "Zariman Ten Zero", sourceKind: "enemy", stage: "Defeat an Entropic Eximus",
        quantity: Number(supply[1]), quantityMax: Number(supply[2]), chance: null, chanceSemantics: "independent_roll", availability: "unknown",
        prerequisiteIds: [PR.ANGELS_ZARIMAN], primarySources: [wikiSource(entropic.page, entropic.locator, supply[0])],
    });
    const razorback = wikiSection(corpus, "Razorback", "Razorback Cipher");
    const alu = razorback?.wikitext.split("\n").find(line => line.startsWith("{{Resource|Cryptographic ALU}} can only be found during the Razorback Armada event,"));
    if (razorback && alu) out.push({ path: "/Lotus/Types/Items/MiscItems/RazorbackCipherPart", rawReward: "Cryptographic Alu",
        sourceId: "data:events/razorback-armada", sourceKind: "event", sourceLocation: "Corpus Archwing missions", stage: "Enemy drop during Razorback Armada",
        chance: null, chanceSemantics: "independent_roll", availability: "rotating", isEvent: true,
        primarySources: [wikiSource(razorback.page, razorback.locator, alu)],
    });
    for (const [path, rawReward, operation, slug, pattern, recurring] of [
        ["/Lotus/Types/Gameplay/Tau/Resources/TwelveResourceCurrencyItem", "Marks of Valiance", "Operation: Blood of Perita", "blood-of-perita", /^\* Completing any of the three \[\[Perita Rebellion\]\] game modes/, false],
        ["/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionEventResourceItem", "Volatile Motes", "Operation: Belly of the Beast", "belly-of-the-beast", /^\* Completing the operation variant of \[\[Brutus\]\]/, true],
        ["/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemEvent", "Dominus Aureus", "Operation: Eight Claw", "eight-claw", /^\* Completing \[\[Isleweaver\]\] game mode/, false],
    ] as const) {
        const event = wikiSection(corpus, operation, "Lead");
        const currency = wikiSection(corpus, rawReward, "Acquisition");
        const award = currency?.wikitext.split("\n").find(line => pattern.test(line));
        const window = event?.wikitext.split("\n").find(line => recurring ? line.startsWith(`'''${operation}''' is a recurring event`) : line.startsWith("The event lasted from "));
        if (!event || !currency || !award || !window || !event.wikitext.split("\n").includes("{{EventOver}}")) continue;
        const quantity = award.match(/reward (\d+)-(\d+) \{\{Resource\|/)?.slice(1).map(Number);
        // The documented event completion is the payout, not a generic "unobtainable" source.
        if (!quantity) continue;
        out.push({ path, rawReward, sourceId: `data:events/${slug}`, sourceKind: "event", stage: `Complete a ${operation} mission on Normal`,
            quantity: quantity[0], quantityMax: quantity[1], chance: 1, chanceSemantics: "deterministic", availability: recurring ? "rotating" : "retired", isEvent: true,
            primarySources: [wikiSource(currency.page, currency.locator, award), wikiSource(event.page, event.locator, window)],
        });
    }
    const vinquibus = wikiSection(corpus, "Vinquibus", "Lead");
    const paired = vinquibus?.wikitext.split("\n").find(line => line.includes("functions as both a primary semi-automatic [[rifle]] and a melee [[bayonet]] weapon."));
    const characteristics = wikiSection(corpus, "Vinquibus", "Characteristics");
    const slots = characteristics?.wikitext.split("\n").find(line => line === "*Equipping Vinquibus will occupy both primary and melee weapon slots.");
    if (vinquibus && paired && characteristics && slots && vinquibus.wikitext.includes("{{WeaponInfoboxAutomatic|name=Vinquibus (Melee)}}")) {
        out.push({ path: "/Lotus/Weapons/Tenno/Bayonet/TnBayonetMeleeWeapon", rawReward: "Vinquibus (Melee)", sourceKind: "other",
            sourceId: "data:weapon/vinquibus", stage: "Use the melee form of the built Vinquibus", quantity: 1,
            chance: 1, chanceSemantics: "deterministic", availability: "unknown",
            primarySources: [wikiSource(vinquibus.page, vinquibus.locator, paired), wikiSource(characteristics.page, characteristics.locator, slots)],
        });
    }
    const taubound = wikiSection(corpus, "Epoch Operation: Taubound", "Lead");
    const ended = taubound?.wikitext.split("\n").find(line => line.startsWith("The event lasted from ") && line.includes("'''will not return'''."));
    if (!taubound || !ended) return out;
    const closure = wikiSource(taubound.page, taubound.locator, ended);
    const moonflesh = wikiSection(corpus, "Moonflesh", "Acquisition");
    const reward = moonflesh?.wikitext.match(/^\*\*Each Alert offers '''(\d+)''' \{\{Resource\|Moonflesh\}\} \('''(\d+)''' on \[\[Steel Path\]\]\) as a completion reward\./m);
    const drop = moonflesh?.wikitext.match(/^\*\*Defeat \[\[Infested\]\] in missions on Eris \(\{\{E\|Maggot\|Maggots\}\} not included\) for a '''([\d.]+)%''' chance for them to drop '''(\d+)''' \{\{Resource\|Moonflesh\}\} \('''(\d+)''' on \[\[Steel Path\]\]\)\./m);
    const path = "/Lotus/Types/Gameplay/Events/RoadToTauEvent/RoadToTauEventResource";
    if (moonflesh) {
        for (const [stage, rule, chance, semantics, weights] of [
            ["Complete an Operation Alert on Eris", reward, 1, "deterministic", reward?.slice(1)],
            ["Defeat an eligible Infested enemy on Eris", drop, Number(drop?.[1]) / 100, "independent_roll", drop?.slice(2)],
        ] as const) {
            if (!rule || !weights) continue;
            for (const [i, difficulty] of (["Normal", "Steel Path"] as const).entries()) out.push({ path, rawReward: "Moonflesh",
                sourceId: "data:events/taubound", sourceKind: "event", sourceLocation: "Eris (Epoch Operation: Taubound)", stage, difficulty,
                quantity: Number(weights[i]), chance, chanceSemantics: semantics, availability: "retired", isEvent: true,
                primarySources: [wikiSource(moonflesh.page, moonflesh.locator, rule[0]), closure],
            });
        }
    }
    const haalvu = wikiSection(corpus, "Haalvu", "Acquisition > History");
    const sale = haalvu?.wikitext.match(/^\*Haalvu could previously be purchased during \[\[Epoch Operation: Taubound\]\] from \[\[Praghasa\]\] for (\d+) \{\{Resource\|Moonflesh\}\}\.$/m);
    if (haalvu && sale) out.push({ path: "/Lotus/Weapons/Sentients/SentOctaMiniGun/SentOctaMiniGun", rawReward: "Haalvu",
        sourceId: "data:vendor/tau/praghasa", sourceKind: "vendor", sourceLocation: "Praghasa, Epoch Operation: Taubound", stage: "Purchase during Taubound",
        quantity: 1, chance: 1, chanceSemantics: "vendor_offer", availability: "retired", isEvent: true,
        costs: [{ kind: "item", currencyOrItemId: `items:${path}`, rawLabel: "Moonflesh", amount: Number(sale[1]), consumed: true }],
        primarySources: [wikiSource(haalvu.page, haalvu.locator, sale[0]), closure],
    });
    return out;
}

function appendResourceAndOperationPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    for (const { path, sourceKind, difficulty, ...payout } of readResourceAndOperationPayouts(corpus)) {
        appendWikiOccurrence(out, { ...payout, section: "ResourceAndOperationPayouts", sourceLabel: payout.sourceLocation ?? payout.stage,
            unwrappedPath: path, sourceVariant: difficulty, ...(!payout.quantity ? { unknownQuantity: true } : {}),
            ...(sourceKind === "mission" ? { sourceNodeId: payout.sourceId } : {}),
        }, resolver.resolvePath(path));
    }
}

export function readHemocyteCystolithPayout(corpus: OnlineAcquisitionCorpus | null) {
    const enemy = wikiSection(corpus, "Hemocyte", "Lead");
    const event = wikiSection(corpus, "Operation: Plague Star", "Event Rewards > Hemocyte Drops");
    const chance = enemy?.wikitext.split("\n").find(line => line === "|other_drops = {{Resource|Hemocyte Cystolith}} 100%}}");
    const award = event?.wikitext.split("\n").find(line => line.startsWith("*Additionally, the Hemocyte will also drop a {{Resource|Hemocyte Cystolith}},"));
    if (!enemy || !event || !chance || !award) return;
    return { path: "/Lotus/Types/Gameplay/Eidolon/Resources/SentientShards/LephantisShardItem", rawReward: "Hemocyte Cystolith",
        sourceId: "data:events/plague-star", stage: "Defeat a Hemocyte during Operation: Plague Star",
        primarySources: [wikiSource(event.page, event.locator, award), wikiSource(enemy.page, enemy.locator, chance)] as const };
}

export function readFlareTourPosterOffer(corpus: OnlineAcquisitionCorpus | null) {
    const history = wikiSection(corpus, "The Hex (Syndicate)", "Patch History");
    const offer = history?.wikitext.split("\n").find(line => line.startsWith("*Added the '''Temple and the Rippers Tour Poster''' to Flare’s Memorabilia for Beating Heartstrings."));
    if (!history || !offer) return;
    return { path: "/Lotus/Types/Items/ShipDecos/1999FlareBandPoster", rawReward: "Temple And The Rippers Tour Poster", sourceId: "data:vendor/hollvania/flare",
        stage: "Purchase from Flare's Memorabilia", proof: wikiSource(history.page, history.locator, offer) };
}

export function readNihilKeyOffer(corpus: OnlineAcquisitionCorpus | null) {
    const notes = wikiSection(corpus, "Nihil", "Patch History");
    const offer = notes?.wikitext.split("\n").find(line => line === "The Nihil Key grants you one fight against Nihil, at which you’ll need to acquire another Key to go again. Nora Night will offer the Nihil Key in her Cred Offerings periodically.");
    if (!notes || !offer) return;
    return { path: "/Lotus/Types/Keys/Nightwave/GlassmakerBossFightKey", rawReward: "Enter Nihil's Oubliette", sourceId: "data:nightwave/cred-offerings",
        stage: "Purchase when the Nihil Key rotates into Cred Offerings", proof: wikiSource(notes.page, notes.locator, offer) };
}

export function readGrustragBoltPayout(corpus: OnlineAcquisitionCorpus | null) {
    const title = "The Grustrag Three";
    const page = corpus?.getPageObservation("warframe_wiki", title);
    // Defeat is absent from the acquisition-section projection. This is the
    // verbatim passage from action=raw at the retained page's exact hash.
    if (!isPinnedWikiObservation(page, title) || page.revid !== 2797414
        || page.sha256 !== "5ce6c725283cb7db08ba17c8d32c4283325586e9b268d643afb3107384f0bdd9") return;
    const attachment = "Upon returning to the Orbiter, the player will receive an inbox message from the Lotus stating the Grustrag Three have attached a Grustrag Bolt to their Warframe, reducing that Warframe's damage against all Grineer by 50%. Attached is a bolt release blueprint, which will automatically apply upon claiming from the Foundry.";
    return { path: "/Lotus/Types/Recipes/Components/BrandRemovalBlueprint", rawReward: "Grustrag Bolt Release Blueprint",
        sourceId: "data:inbox/grustrag-bolt", stage: "Lotus inbox on return to the Orbiter after the Grustrag Three attach a Grustrag Bolt",
        proof: wikiSource(page, `${title}#Defeat`, attachment) };
}

function appendCollectibleGrants(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    for (const { path, proof, ...payout } of readKroniaPrexPickups(corpus)) appendWikiOccurrence(out, {
        section: "KroniaRelayPrexPickups", sourceLabel: "Kronia Relay", ...payout, unwrappedPath: path,
        chance: 1, chanceSemantics: "deterministic", availability: "unknown", primarySources: [proof],
    }, resolver.resolvePath(path));
    const hemocyte = readHemocyteCystolithPayout(corpus);
    if (hemocyte) {
        const { path, ...payout } = hemocyte;
        appendWikiOccurrence(out, { section: "HemocyteCystolith", sourceLabel: "Operation: Plague Star", ...payout, unwrappedPath: path,
            chance: 1, chanceSemantics: "deterministic", availability: "rotating", isEvent: true, prerequisiteIds: [PR.HUB_CETUS],
        }, resolver.resolvePath(path));
    }
    const poster = readFlareTourPosterOffer(corpus);
    if (poster) {
        const { path, proof, ...payout } = poster;
        appendWikiOccurrence(out, { section: "FlareMemorabilia", sourceLabel: "Flare's Memorabilia", ...payout, unwrappedPath: path,
            chance: 1, chanceSemantics: "vendor_offer", availability: "current", costsDisposition: "unknown", prerequisiteIds: [PR.THE_HEX],
            primarySources: [proof],
        }, resolver.resolvePath(path));
    }
    const nihilsKey = readNihilKeyOffer(corpus);
    if (nihilsKey) {
        const { path, proof, ...payout } = nihilsKey;
        appendWikiOccurrence(out, { section: "NihilKeyCredOffer", sourceLabel: "Nightwave Cred Offerings", ...payout,
            unwrappedPath: path, chance: 1, chanceSemantics: "vendor_offer", costsDisposition: "unknown", availability: "rotating",
            prerequisiteIds: [PR.ACTIVITY_NIGHTWAVE], primarySources: [proof],
        }, resolver.resolvePath(path));
    }
    const bolt = readGrustragBoltPayout(corpus);
    if (bolt) {
        const { path, proof, ...payout } = bolt;
        appendWikiOccurrence(out, { section: "GrustragBoltInboxGrant", sourceLabel: "Grustrag Bolt inbox", ...payout,
            // The inbox is guaranteed after capture; a player's capture/mark state is not known.
            unwrappedPath: path, chance: 1, chanceSemantics: "deterministic", availability: "unknown", primarySources: [proof],
        }, resolver.resolvePath(path));
    }
}

export function readCompanionPayouts(corpus: OnlineAcquisitionCorpus | null): ObservedPlayerPayout[] {
    const out: ObservedPlayerPayout[] = [];
    const title = "Module:Companions/data";
    const companions = corpus?.getLuaModule("warframe_wiki", title);
    if (!isPinnedWikiObservation(companions, title)) return out;
    const records = corpus?.getParsedLuaModule<{ Companions?: Record<string, { Name?: string; InternalName?: string }> }>("warframe_wiki", title)?.Companions;
    if (!records) return out;
    const powerCore: OccurrenceCost = { kind: "item", currencyOrItemId: "items:/Lotus/Types/Game/KubrowPet/EggHatcher", rawLabel: "Incubator Power Core", amount: 1, consumed: true };
    const egg: OccurrenceCost = { kind: "item", currencyOrItemId: "items:/Lotus/Types/Game/KubrowPet/Eggs/KubrowEgg", rawLabel: "Kubrow Egg", amount: 1, consumed: true };
    for (const [animal, sourceId, stage, prerequisiteIds] of [
        ["Kubrow", "data:pets/kubrow", "Random Kubrow incubation", [PR.HOWL_KUBROW, PR.SEGMENT_INCUBATOR]],
        ["Kavat", "data:pets/kavat", "Random Kavat incubation", [PR.SEGMENT_INCUBATOR]],
    ] as const) {
        const incubation = wikiSection(corpus, animal, "Acquisition > Incubation");
        const random = wikiSection(corpus, animal, "Acquisition > Incubation > Random");
        const line = incubation?.wikitext.split("\n").find(text => text.includes("are acquired through '''Incubation'''."));
        const rule = random?.wikitext.split("\n").find(text => text.includes("offers no guarantees on the resulting"));
        if (!incubation || !line || !random || !rule || !line.includes("[[Incubator Power Core]]")) continue;
        const codes = /each breeding attempt requires (\d+) Kavat Genetic Codes/.exec(line);
        if (animal === "Kubrow" ? !line.includes("[[Kubrow Egg]]") : !codes) continue;
        const costs = animal === "Kubrow" ? [egg, powerCore] : [{ kind: "item" as const, currencyOrItemId: "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignature",
            rawLabel: "Kavat Genetic Code", amount: Number(codes![1]), consumed: true }, powerCore];
        for (const [, rawReward] of line.matchAll(new RegExp(`\\{\\{Companion\\|([A-Za-z]+ ${animal})\\}\\}`, "g"))) {
            const record = records[rawReward!];
            if (record?.Name !== rawReward || !record.InternalName) continue;
            out.push({ sourceId, sourceKind: "other", sourceLocation: "Orbiter Incubator", stage,
                rawReward: rawReward!, path: record.InternalName, quantity: 1, chance: null, chanceSemantics: "table_slot", costs,
                availability: "current", prerequisiteIds, primarySources: [wikiSource(incubation.page, incubation.locator, line),
                    wikiSource(random.page, random.locator, rule), wikiSource(companions, `${title}#Companions[${rawReward}].InternalName`, record.InternalName)],
            });
        }
    }
    const vasca = wikiSection(corpus, "Vasca Kavat", "Acquisition");
    const vascaPet = records["Vasca Kavat"];
    const vascaRule = vasca?.wikitext.match(/^To incubate a Vasca Kavat, players need (\d+) \[\[Incubator Power Core\]\], (\d+) \[\[Kavat Genetic Code\]\]s, as well as 2 kavat \[\[Genetic Code Template\]\] imprints .+ for a (\d+)% chance at receiving a Vasca Kavat, or 2 such imprints for a (\d+)% chance\.$/m);
    if (vasca && vascaRule && vascaPet?.Name === "Vasca Kavat" && vascaPet.InternalName) {
        const primarySources = [wikiSource(vasca.page, vasca.locator, vascaRule[0]),
            wikiSource(companions, `${title}#Companions[Vasca Kavat].InternalName`, vascaPet.InternalName)] as const;
        for (const [count, chance] of [[1, Number(vascaRule[3]) / 100], [2, Number(vascaRule[4]) / 100]]) {
            out.push({ sourceId: "data:pets/kavat", sourceKind: "other", sourceLocation: "Orbiter Incubator", rawReward: vascaPet.Name,
                path: vascaPet.InternalName, stage: `Incubate with ${count} Vasca ${count === 1 ? "Imprint" : "Imprints"}`, quantity: 1, chance,
                chanceSemantics: chance === 1 ? "deterministic" : "table_slot", availability: "current",
                prerequisiteIds: [PR.HOWL_KUBROW, PR.SEGMENT_INCUBATOR], primarySources,
            });
        }
    }
    const charger = wikiSection(corpus, "Helminth Charger", "Acquisition");
    const drain = charger?.wikitext.split("\n").find(line => line.startsWith("While using the infected Warframe with a fully matured cyst,"));
    const pet = records["Helminth Charger"];
    const regular = out.find(payout => payout.sourceId === "data:pets/kubrow");
    if (charger && drain && regular && pet?.Name === "Helminth Charger" && pet.InternalName) out.push({
        sourceId: "data:pets/helminth-charger", sourceKind: "other", sourceLocation: "Orbiter Incubator",
        stage: "Incubate a Kubrow egg with a fully matured Helminth Cyst", rawReward: pet.Name, path: pet.InternalName,
        quantity: 1, chance: 1, chanceSemantics: "deterministic", availability: "current", costs: regular.costs,
        prerequisiteIds: [PR.HOWL_KUBROW, PR.SEGMENT_INCUBATOR],
        primarySources: [wikiSource(charger.page, charger.locator, drain), regular.primarySources[0],
            wikiSource(companions, `${title}#Companions[Helminth Charger].InternalName`, pet.InternalName)],
    });
    const venari = wikiSection(corpus, "Kavat", "Acquisition > Venari");
    const passive = venari?.wikitext.split("\n").find(line => line.includes("{{Companion|Venari}}/{{Companion|Venari Prime}} is {{WF|Khora}}/{{WF|Khora Prime}}'s companion")
        && line.includes("Venari cannot be separated from Khora."));
    if (venari && passive) for (const [rawReward, sourceId] of [["Venari", "data:warframe/khora"], ["Venari Prime", "data:warframe/khora-prime"]] as const) {
        const record = records[rawReward];
        if (record?.Name !== rawReward || !record.InternalName) continue;
        out.push({ sourceId, sourceKind: "other", stage: rawReward === "Venari" ? "Obtain Khora" : "Obtain Khora Prime",
            rawReward, path: record.InternalName, quantity: 1, chance: 1, chanceSemantics: "deterministic", availability: "current",
            primarySources: [wikiSource(venari.page, venari.locator, passive), wikiSource(companions, `${title}#Companions[${rawReward}].InternalName`, record.InternalName)],
        });
    }
    for (const [rawReward, leaf] of [["Batoten", "IP"], ["Lacerten", "IS"], ["Akaten", "PS"]] as const) {
        const weapon = wikiSection(corpus, rawReward, "Acquisition");
        const grant = weapon?.wikitext.match(new RegExp(`^The ${rawReward} is automatically acquired upon claiming a \\[\\[Hound \\(Companion\\)\\|Hound\\]\\] configured with the \\[\\[Model#([A-Za-z]+)\\|\\1 Model\\]\\]\\.`, "m"));
        if (!weapon || !grant) continue;
        const model = grant[1]!;
        out.push({ sourceId: dataSourceId(["companions", `Hound ${model}`]), sourceKind: "other", stage: `Claim a Hound with the ${model} model`, rawReward,
            path: `/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetMeleeWeapon${leaf}`, quantity: 1, chance: 1, chanceSemantics: "deterministic",
            availability: "current", prerequisiteIds: [PR.ACTIVITY_SISTER_PARVOS], primarySources: [wikiSource(weapon.page, weapon.locator, grant[0])],
        });
    }
    for (const [rawReward, path, heading, sourceId, stage, pattern] of [
        ["Arquebex", "/Lotus/Types/Enemies/Orokin/Entrati/EntratiTech/NechroTech/ExaltedArtilleryWeapon", "Lead", "data:necramech/arquebex-archgun", "Unlock Guard Mode on Voidrig", /functioning as the \{\{WF\|Voidrig\}\} \[\[Necramech\]\]'s \[\[Archgun\]\] \[\[Exalted Weapon\]\]\. It can only be utilized through using the \{\{A\|Guard Mode\}\} ability/],
        ["Mausolon", "/Lotus/Weapons/Tenno/Archwing/Primary/ThanoTechArchLongGun/ThanoTechLongGun", "Acquisition", "data:necramech/first-claim", "Claim Voidrig or Bonewidow from the Foundry", /^A built Mausolon is automatically acquired upon claiming any \[\[Necramech\]\], either the \[\[Voidrig\]\] or the \[\[Bonewidow\]\], from the \[\[Foundry\]\]\./],
    ] as const) {
        const page = wikiSection(corpus, rawReward, heading);
        const line = page?.wikitext.split("\n").find(text => pattern.test(text));
        if (page && line) out.push({ sourceId, sourceKind: "other", stage, rawReward, path, quantity: 1, chance: 1, chanceSemantics: "deterministic",
            availability: "current", prerequisiteIds: [PR.NECRAMECH_UNLOCKED], primarySources: [wikiSource(page.page, page.locator, line)],
        });
    }
    return out;
}

function appendCompanionAcquisitions(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    for (const row of readCompanionPayouts(corpus)) {
        const { path, ...payout } = row;
        const cleaned: Omit<typeof payout, "sourceKind" | "difficulty"> & { sourceKind?: unknown; difficulty?: unknown } = { ...payout };
        delete cleaned.sourceKind;
        delete cleaned.difficulty;
        appendWikiOccurrence(out, { ...cleaned, section: payout.sourceId.startsWith("data:pets/") ? "CompanionIncubation" : "CompanionParentGrants",
            sourceLabel: payout.sourceLocation ?? payout.stage, unwrappedPath: path,
            ...(payout.rawReward === "Vasca Kavat" ? { costsDisposition: "unknown" as const } : {}),
        }, resolver.resolvePath(path));
    }
}

function appendSolsticeCommunityPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel">): void {
    for (const [rawReward, year] of [["Solstice Vanquished Banner", 2016], ["Izvara Solstice Syandana", 2017], ["Kuva Solstice Cloak", 2020]] as const) {
        const acquisition = wikiSection(corpus, rawReward, "Acquisition");
        const quote = acquisition?.wikitext.split("\n").find(line => line.startsWith(`Obtained as [[Tennobaum#${year}|Tennobaum ${year}]] Ultimate Goal Reward.`));
        if (!acquisition || !quote) continue;
        appendWikiOccurrence(out, { section: "SolsticeCommunityRewards", sourceId: "data:event/tennobaum", sourceLabel: `Tennobaum ${year}`,
            availabilityWindow: `Tennobaum ${year} community goal`, rawReward, chance: 1, chanceSemantics: "deterministic", isEvent: true,
            availability: "retired", primarySources: [wikiSource(acquisition.page, acquisition.locator, quote)],
        }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
    }
    const centuria = wikiSection(corpus, "Solstice Centuria Syandana", "Acquisition");
    const alert = centuria?.wikitext.match(/^Obtained from a \[\[Gift from the Lotus\]\] alert, last seen in (December 20, 2019)\{\{Cite\}\}\./m);
    if (centuria && alert) appendWikiOccurrence(out, { section: "SolsticeCommunityRewards", sourceId: "data:event/gift-from-the-lotus",
        sourceLabel: "Gift from the Lotus", availabilityWindow: `Holiday Gift from the Lotus alert, ${alert[1]}`, rawReward: "Solstice Centuria Syandana",
        chance: 1, chanceSemantics: "deterministic", isEvent: true, availability: "retired", primarySources: [wikiSource(centuria.page, centuria.locator, alert[0])],
    }, resolver.resolveLabel("Solstice Centuria Syandana", { preferredNamespace: "items" }).resolution);
    const winter = wikiSection(corpus, "Tennobaum", "History > 2025");
    const broca = winter?.wikitext.split("\n").find(line => line === "BrocaSolsticeSyandana.png|[[Broca Solstice Syandana]]");
    const grant = winter?.wikitext.split("\n").find(line => line.includes("The below rewards were also unlocked for players after each milestone."));
    if (winter && grant && broca) appendWikiOccurrence(out, { section: "SolsticeCommunityRewards", sourceId: "data:event/tennobaum", sourceLabel: "Tennobaum 2025",
        rawReward: "Broca Solstice Syandana", chance: 1, chanceSemantics: "deterministic", isEvent: true, availability: "retired",
        primarySources: [wikiSource(winter.page, winter.locator, `${grant}\n${broca}`)],
    }, resolver.resolveLabel("Broca Solstice Syandana", { preferredNamespace: "items" }).resolution);
}

export function appendPixChipPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    patches: PinnedPatchLogs | null, resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const resolution = resolver.resolvePath(PIX_CHIP_PATH);
    if (resolution.canonicalId !== PIX_CHIP_ID) return;
    for (const { slot, primarySources, patchSource } of readPixChipPayouts(corpus, patches && { entries: patches.patchLogs, sha256: patches.sha256 })) {
        const actionable = slot.sourceKind === "mission";
        appendWikiOccurrence(out, { section: PIX_CHIP_PAYOUT_SECTION, sourceId: slot.sourceId, sourceLabel: slot.sourceName,
            sourceTableId: slot.context.tableId, sourceLocation: slot.context.locationLabel, stage: slot.context.stageLabel,
            sourceVariant: slot.context.variant, availabilityWindow: slot.context.availabilityWindow, prerequisiteIds: PIX_CHIP_ACCESS,
            rawReward: "Pix Chip", quantity: slot.quantity, chance: actionable ? 1 : null, chanceSemantics: "deterministic",
            availability: actionable ? "rotating" : "unknown", primarySources, patchSource,
        }, resolution);
    }
}

function appendRecordedActivityPayouts(out: IndependentOpportunityOccurrence[], patches: PinnedPatchLogs | null,
    corpus: OnlineAcquisitionCorpus | null, resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">): void {
    const nightwalk = wikiSection(corpus, "Nightwalk", "Rewards");
    const inbox = nightwalk?.wikitext.match(/^The first time a Nightwalk to \[\[([^\]]+)\]\], \[\[([^\]]+)\]\] or \[\[([^\]]+)\]\] is completed, the player will receive an inbox message from the \[\[Fonties\]\] with the \[\[([^\]]+ Scene)\]\], \[\[([^\]]+ Scene)\]\], or \[\[([^\]]+ Scene)\]\] respectively\.$/m);
    if (nightwalk && inbox) for (let i = 1; i <= 3; i += 1) {
        const rawReward = inbox[i + 3]!;
        appendWikiOccurrence(out, { section: "FornaxNightwalkScenes", sourceId: "data:activity/tau/fornax-resources",
            sourceLabel: `First Nightwalk to ${inbox[i]}`, sourceLocation: "Nightwalk, Fornax (Tau System)", rawReward,
            chance: 1, chanceSemantics: "deterministic", availability: "unknown", prerequisiteIds: [PR.TAU_QUEST],
            primarySources: [wikiSource(nightwalk.page, nightwalk.locator, inbox[0])],
        }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
    }
    const garnet = patches?.patchLogs.find(row => row.name === "Update 45: Tau" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    const access = garnet?.fixes?.match(/^Garnet is unlocked once players have completed all other missions Perita\.[^\n]+$/m);
    const amounts = garnet?.fixes?.match(/^Guaranteed rewards for defeating the Ancient Thumper include:\n(\d+) Distilled Lashali \((\d+) on Steel Path\)$/m);
    if (patches && garnet?.url && access && amounts) for (const [i, requirement] of [[1, []], [2, [PR.ACTIVITY_STEEL_PATH]]] as const) {
        const sourceId = "data:node/perita/garnet";
        appendWikiOccurrence(out, { section: "GarnetCompletionRewards", sourceId, sourceNodeId: sourceId, sourceLabel: "Garnet, Perita",
            sourceLocation: "Garnet, Perita", gameMode: "Assassination", rawReward: "Distilled Lashali", quantity: Number(amounts[i]),
            chance: 1, chanceSemantics: "deterministic", availability: "current", prerequisiteIds: [PR.TAU_QUEST, ...requirement], isEvent: false,
            patchSource: { url: garnet.url, revision: "patch-notes/pc/45-0-0", sha256: patches.sha256, locator: "Update 45: Tau#Garnet: Assassination",
                excerpt: `${access[0]}\n${amounts[0]}` },
        }, resolver.resolvePath("/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon"));
    }
    const amp = wikiSection(corpus, "Mote Amp", "Lead");
    const first = amp?.wikitext.match(/^The Mote Amp is automatically given by the \[\[Quills\]\] upon a player first visiting their chamber in \[\[Plains of Eidolon#Cetus\|Cetus\]\]\./m);
    const quills = wikiSection(corpus, "The Quills", "Patch History");
    const accessRule = quills?.wikitext.split("\n").find(line => line.includes("removes the requirement to play Saya’s Vigil to receive their Mote Amp from Onkko"));
    if (amp && first && quills && accessRule) appendWikiOccurrence(out, { section: "FirstAmpGrant", sourceId: "data:operator/amp-starter",
        sourceLabel: "Quill Onkko", sourceLocation: "Cetus", stage: "First visit to Quill Onkko", rawReward: "Mote Amp", chance: 1,
        chanceSemantics: "deterministic", availability: "current", prerequisiteIds: [PR.WAR_WITHIN, PR.HUB_CETUS],
        primarySources: [wikiSource(amp.page, amp.locator, first[0]), wikiSource(quills.page, quills.locator, accessRule)],
    }, resolver.resolvePath("/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon"));
    const fass = wikiSection(corpus, "Fass Residue", "Acquisition");
    const residue = fass?.wikitext.match(/^After \[\[Vome \(Deimos\)\|Vome\]\] kills \[\[Fass \(Deimos\)\|Fass\]\][^\n]+can be destroyed to acquire (\d+) Fass Residue each\.$/m);
    if (fass && residue) appendWikiOccurrence(out, { section: "FassResidueDeposits", sourceId: "data:openworld/deimos/fass-residue",
        sourceLabel: "Fass Residue deposits", sourceLocation: "Cambion Drift, Deimos", stage: "Destroy a Fass Residue deposit",
        rawReward: "Fass Residue", quantity: Number(residue[1]), chance: 1, chanceSemantics: "deterministic", availability: "rotating",
        availabilityWindow: "Cambion Drift Vome cycle", prerequisiteIds: [PR.HEART_OF_DEIMOS], primarySources: [wikiSource(fass.page, fass.locator, residue[0])],
    }, resolver.resolvePath("/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA"));
    const lens = wikiSection(corpus, "Greater Lens", "Acquisition");
    const sale = lens?.wikitext.match(/^Blueprints can be bought with credits from the '''Components''' section of the \[\[Market\]\] upon completing \[\[The Second Dream\]\] quest, with complete Greater Lenses purchasable for \{\{pc\|(\d+)\}\}\./m);
    if (lens && sale) appendWikiOccurrence(out, { section: "GreaterLensMarket", sourceId: "data:market/platinum", sourceLabel: "In-Game Market",
        rawReward: "Greater Focus Lens", chance: 1, chanceSemantics: "market_offer", availability: "current", prerequisiteIds: [PR.SECOND_DREAM],
        costs: [{ kind: "platinum", currencyOrItemId: "currency:platinum", rawLabel: "Platinum", amount: Number(sale[1]), consumed: true }],
        primarySources: [wikiSource(lens.page, lens.locator, sale[0])],
    }, resolver.resolvePath("/Lotus/Types/Items/MiscItems/FocusLensGreater"));
    const eterna = wikiSection(corpus, "Void Relic", "Requiem Relics > Acquisition");
    if (eterna) {
        const rawReward = "Requiem Eterna Relic";
        const resolution = resolver.resolvePath("/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA");
        const drops = eterna.wikitext.match(/^\*\*\[\[Kuva Lich\]\]'s Thralls or \[\[Sisters of Parvos\]\]'s \[\[Hound\]\]s have a ([\d.]+)% chance to drop a Requiem Eterna Relic\.$/m);
        if (drops) for (const [id, sourceLocation, prerequisite] of [
            ["thralls", "Kuva Lich Thralls", PR.ACTIVITY_KUVA_LICH], ["hounds", "Sister of Parvos Hounds", PR.ACTIVITY_SISTER_PARVOS],
        ] as const) {
            appendWikiOccurrence(out, { section: "EternaAdversaryDrops", sourceId: `data:activity/requiem/${id}`, sourceLabel: sourceLocation,
                sourceLocation, rawReward, chance: Number(drops[1]) / 100, chanceSemantics: "independent_roll", availability: "current",
                prerequisiteIds: [prerequisite], primarySources: [wikiSource(eterna.page, eterna.locator, drops[0])],
            }, resolution);
        }
        const pack = eterna.wikitext.match(/^\*\*Bought from the \[\[Market\]\] via the (Requiem Eterna Relic Pack) for \{\{pc\|(\d+)\}\}, containing (\d+) Requiem Eterna Relics\.$/m);
        if (pack) appendWikiOccurrence(out, { section: "EternaMarketPack", sourceId: "data:market/platinum", sourceLabel: "In-Game Market",
            rawReward, marketBundleTitle: pack[1], quantity: Number(pack[3]), chance: 1, chanceSemantics: "market_offer", availability: "current",
            costs: [{ kind: "platinum", currencyOrItemId: "currency:platinum", rawLabel: "Platinum", amount: Number(pack[2]), consumed: true }],
            primarySources: [wikiSource(eterna.page, eterna.locator, pack[0])],
        }, resolution);
    }
    const requiem = wikiSection(corpus, "Requiem Mods", "Patch History");
    const login = requiem?.wikitext.match(/^\*Players who have unlocked Kuva Liches \(completed The War Within and have reached Mastery Rank (\d+)\) will receive (\d+) Requiem Eterna Relics via inbox message on login\.$/m);
    if (requiem && login && Number(login[1]) === 5) appendWikiOccurrence(out, { section: "EternaLoginGrant", sourceId: "data:activity/requiem/eterna-inbox",
        sourceLabel: "Requiem Eterna update inbox", sourceLocation: "Update 42 login inbox", availabilityWindow: "One-time eligibility and claim state",
        rawReward: "Requiem Eterna Relic", quantity: Number(login[2]), chance: 1, chanceSemantics: "deterministic", availability: "unknown",
        prerequisiteIds: [PR.WAR_WITHIN, PR.MR_5], primarySources: [wikiSource(requiem.page, requiem.locator, login[0])],
    }, resolver.resolvePath("/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA"));
}

function appendEntratiTokenPayouts(out: IndependentOpportunityOccurrence[], patches: PinnedPatchLogs | null,
    corpus: OnlineAcquisitionCorpus | null, resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const family = wikiSection(corpus, "Entrati Family Tokens", "Acquisition");
    const entrati = wikiSection(corpus, "Entrati", "Lead");
    const access = entrati?.wikitext.split("\n").find(line => line === "To fully access this Syndicate, the player must complete the [[Heart of Deimos]] quest.");
    const path = "/Lotus/Types/Items/Deimos/EntratiFragment";
    if (family && entrati && access) for (const [member, suffix, type] of [
        ["Otak", "CommonA", "Mining"], ["Son", "CommonB", "Conservation"], ["Daughter", "CommonC", "Fishing"], ["Father", "UncommonA", "Cambion Drift"],
    ] as const) {
        const rawReward = `${member} Token`;
        const quote = family.wikitext.split("\n").find(line => line.startsWith(`*{{Resource|${rawReward}|${rawReward}s}} are earned by trading in`)
            && line.includes(`[[${type}`) && line.endsWith(`to [[${member}]].`));
        if (!quote) continue;
        appendWikiOccurrence(out, { section: "EntratiTokenTrades", sourceId: `data:vendor/deimos/${member.toLowerCase()}`,
            sourceLabel: member, sourceLocation: "Necralisk, Deimos", rawReward, chance: 1, chanceSemantics: "vendor_offer", availability: "current", unknownQuantity: true,
            costsDisposition: "unknown", prerequisiteIds: [PR.HEART_OF_DEIMOS],
            primarySources: [wikiSource(family.page, family.locator, quote), wikiSource(entrati.page, entrati.locator, access)],
        }, resolver.resolvePath(path + suffix));
    }
    const grandmother = wikiSection(corpus, "Grandmother Token", "Acquisition");
    const rule = grandmother?.wikitext.match(/^#Trading other \[\[Entrati Family Tokens\| Family member tokens\]\] with \[\[Grandmother\]\]\. The Grandmother Token is always worth 50% more than the other tokens used to trade for it\.$/m);
    const patch = patches?.patchLogs.find(row => row.name === "Update 41: The Old Peace" && row.url?.startsWith("https://forums.warframe.com/topic/"));
    const price = patch?.changes?.match(/^(Son Token: increased from [\d,]+ to ([\d,]+) Standing\nGrandmother Token: increased from [\d,]+ to ([\d,]+) Standing\n[^\n]+\nAdjusted Exchange Family Token conversion ratios to maintain Standing Ratio as follows:\nReduced required Father, Daughter, and Otak Tokens from \d+ to (\d+)\nIncreased required Mother Tokens from \d+ to (\d+)\nNote: Exchanging Tokens gives players ([\d.]+)x extra Standing in Grandmother Tokens\.[^\n]+)$/m);
    if (!grandmother || !rule || !patches || !patch?.url || !price) return;
    const son = Number(price[3]!.replaceAll(",", "")) / Number(price[2]!.replaceAll(",", "")) / Number(price[6]);
    if (!Number.isSafeInteger(son) || son <= 0) return;
    for (const [member, suffix, amount] of [
        ["Otak", "CommonA", Number(price[4])], ["Son", "CommonB", son], ["Daughter", "CommonC", Number(price[4])],
        ["Father", "UncommonA", Number(price[4])], ["Mother", "UncommonB", Number(price[5])],
    ] as const) {
        const currency = resolver.resolvePath(path + suffix);
        if (!currency.canonicalId) continue;
        const variant = `${amount} ${member} Tokens`;
        appendWikiOccurrence(out, { section: "GrandmotherTokenTrades", sourceId: "data:tokens/deimos/grandmother", sourceLabel: "Grandmother",
            rawReward: "Grandmother Token", stage: `Exchange ${variant} with Grandmother`, sourceVariant: variant, chance: 1, chanceSemantics: "vendor_offer",
            availability: "current", costs: [{ kind: "item", currencyOrItemId: currency.canonicalId, rawLabel: `${member} Token`, amount, consumed: true }],
            primarySources: [wikiSource(grandmother.page, grandmother.locator, rule[0])],
            patchSource: { url: patch.url, revision: "patch-notes/pc/41-0-0", sha256: patches.sha256, locator: "Update 41: The Old Peace#Entrati Syndicate", excerpt: price[0] },
        }, resolver.resolvePath(path + "RareA"));
    }
}

/** Resource grants whose quantity or eligibility is not represented by a mission deck. */
function appendDocumentedActivityPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath" | "resolveLabel">): void {
    const kuva = wikiSection(corpus, "Kuva (Resource)", "Acquisition > Mission Sources");
    const kuvaAccess = wikiSection(corpus, "Kuva Siphon", "Lead");
    const siphonGate = kuvaAccess?.wikitext.split("\n").find(line => line.includes("Kuva Siphon missions become accessible only after completing [[The War Within]] quest and obtaining [[Mastery Rank]] 5."));
    const kuvaId = resolver.resolvePath("/Lotus/Types/Items/MiscItems/Kuva");
    if (kuva && kuvaAccess && siphonGate) for (const [line, method, low, high] of kuva.wikitext.matchAll(/^\*\*'''(Kuva Siphon|Kuva Flood)''' \(mission level \d+-\d+\) awards \{\{kc\|([\d,]+)-([\d,]+)\}\}\.$/gm)) {
        const sourceId = dataSourceId(["activity", method!]);
        appendWikiOccurrence(out, { section: "KuvaHarvestRewards", sourceId, sourceLabel: method, rawReward: "Kuva",
            stage: `Successfully harvest a ${method} (yield varies)`, quantity: Number(low!.replaceAll(",", "")), quantityMax: Number(high!.replaceAll(",", "")),
            chance: 1, chanceSemantics: "deterministic", availability: "current", prerequisiteIds: [PR.WAR_WITHIN, PR.MR_5],
            primarySources: [wikiSource(kuva.page, kuva.locator, line), wikiSource(kuvaAccess.page, kuvaAccess.locator, siphonGate)],
        }, kuvaId);
    }
    const survival = wikiSection(corpus, "Survival", "Variants > Kuva Survival");
    const taveuni = survival?.wikitext.split("\n").find(line => line.includes("Access to this node requires completion of [[The War Within]]."));
    const harvester = kuva?.wikitext.match(/^\*\[\[Survival#Kuva Survival\|Kuva Survival\]\] on Taveuni, Kuva Fortress rewards \{\{kc\|(\d+)\}\} for converting a Life Support Capsule into a Kuva Harvester and then defending it\.$/m);
    if (kuva && survival && taveuni && harvester) appendWikiOccurrence(out, { section: "KuvaHarvestRewards", sourceId: "data:activity/kuva-survival",
        sourceLabel: "Kuva Survival", sourceLocation: "Taveuni, Kuva Fortress", rawReward: "Kuva", stage: "Defend a converted Life Support Capsule on Taveuni",
        quantity: Number(harvester[1]), chance: 1, chanceSemantics: "deterministic", availability: "current", prerequisiteIds: [PR.WAR_WITHIN],
        primarySources: [wikiSource(kuva.page, kuva.locator, harvester[0]), wikiSource(survival.page, survival.locator, taveuni)],
    }, kuvaId);

    const rows = wikiSection(corpus, "Archon Hunt", "Rewards");
    const final = rows?.wikitext.split("\n").find(line => line.includes("{{Resource|Forma}} being given in amounts of 3") && line.includes("after the final mission"));
    const title = "Module:DropTables/data";
    const module = corpus?.getLuaModule("warframe_wiki", title);
    if (rows && final && isPinnedWikiObservation(module, title)) {
        const pool = /\n\t\tArchonHunt = \{\n\s*Alias = "ArchonHunt",\n\s*InternalName = "\/Lotus\/Types\/Game\/MissionDecks\/ArchonSortieRewards",\n\s*Link = "Archon Hunt",\n\s*Name = "Archon Hunt",\n\s*Rewards = \{\n\s*A = \{\n([\s\S]+?)\n\s*\}\n\s*\},\n\s*Tier = "Archon Hunt",/.exec(module.content)?.[1];
        const slot = pool?.match(/^\s*(\{ "Forma", "Resource", ([\d.]+), (\d+) \}),?$/m);
        if (slot && Number(slot[3]) === 3) appendWikiOccurrence(out, { section: "ArchonHuntCompletionRewards", sourceId: "data:activity/archon-hunt",
            sourceLabel: "Archon Hunt", sourceLocation: "Archon Hunt", rawReward: "Forma", quantity: Number(slot[3]), chance: Number(slot[2]) / 100,
            chanceSemantics: "table_slot", availability: "rotating", availabilityWindow: "Weekly reward", prerequisiteIds: [PR.VEILBREAKER],
            primarySources: [wikiSource(module, `${title}#ArchonHunt.Rewards.A[Forma]`, slot[1]), wikiSource(rows.page, rows.locator, final)],
        }, resolver.resolvePath("/Lotus/Types/Items/MiscItems/Forma"));
    }

    const quill = wikiSection(corpus, "Voidplume Quill", "Acquisition");
    const bounty = quill?.wikitext.match(/^\*\[\[Bounty\|Bounties\]\] from \[\[Quinn\]\] award (\d+)-(\d+) Voidplume Quills depending on tier \((\d+)-(\d+) in steel path\)\.$/m);
    const quillId = resolver.resolvePath("/Lotus/Types/Gameplay/Zariman/Resources/ZarimanDogTagBounty");
    if (quill && bounty) for (const [sourceVariant, minimum, maximum] of [["Normal", bounty[1], bounty[2]], ["Steel Path", bounty[3], bounty[4]]] as const) {
        appendWikiOccurrence(out, { section: "QuinnBountyQuills", sourceId: "data:zariman/quinn-bounties", sourceLabel: "Quinn",
            rawReward: "Voidplume Quill", stage: "Complete a Quinn bounty; quantity depends on tier", sourceVariant,
            quantity: Number(minimum), quantityMax: Number(maximum), chance: 1, chanceSemantics: "deterministic", availability: "current",
            prerequisiteIds: sourceVariant === "Steel Path" ? [PR.ANGELS_ZARIMAN, PR.ACTIVITY_STEEL_PATH] : [PR.ANGELS_ZARIMAN],
            primarySources: [wikiSource(quill.page, quill.locator, bounty[0])],
        }, quillId);
    }
    const exchange = quill?.wikitext.match(/^\*Finding a \[\[Zarium Accolade\]\] and delivering it to a \[\[Cephalon Melica\]\] Cache in any Zariman mission awards (\d+) Voidplume Quill\. Missions generally have two caches to find and unlock\.$/m);
    if (quill && exchange) {
        const cost = parsedItemCost(resolver, "Zarium Accolade", 1);
        appendWikiOccurrence(out, { section: "MelicaCachePayouts", sourceId: "data:zariman/melica-cache", sourceLabel: "Cephalon Melica Cache",
            rawReward: "Voidplume Quill", stage: "Deliver a Zarium Accolade to a Melica Cache", quantity: Number(exchange[1]),
            chance: 1, chanceSemantics: "deterministic", availability: "current", prerequisiteIds: [PR.ANGELS_ZARIMAN],
            ...(cost ? { costs: [cost] } : {}), primarySources: [wikiSource(quill.page, quill.locator, exchange[0])],
        }, quillId);
    }

    const fate = wikiSection(corpus, "Fate Pearl", "Acquisition");
    const tiers = fate?.wikitext.match(/^\*Granted when killing the \{\{E\|Infested Oni\}\} that appears at the end of \[\[Shrine Defense\]\] at Saya's Visions, Earth\.\n\*\*Normal: (\d+)-(\d+) \{\{Resource\|Fate Pearl\|Fate Pearls\}\}\n\*\*\[\[The Steel Path\]\]: (\d+)-(\d+) \{\{Resource\|Fate Pearl\|Fate Pearls\}\}$/m);
    if (fate && tiers) for (const [difficulty, minimum, maximum] of [["Normal", tiers[1], tiers[2]], ["Steel Path", tiers[3], tiers[4]]] as const) {
        appendWikiOccurrence(out, { section: "ShrineDefensePearls", sourceId: "data:activity/cetus/shrine-defense", sourceLabel: "Shrine Defense",
            gameMode: "Shrine Defense", rawReward: "Fate Pearl", sourceLocation: "Saya's Visions", sourceVariant: difficulty,
            quantity: Number(minimum), quantityMax: Number(maximum), chance: 1, chanceSemantics: "deterministic", availability: "current",
            prerequisiteIds: [PR.SAYA_VIGIL, PR.ONCE_AWAKE, ...(difficulty === "Steel Path" ? [PR.ACTIVITY_STEEL_PATH] : [])],
            primarySources: [wikiSource(fate.page, fate.locator, tiers[0])],
        }, resolver.resolvePath("/Lotus/Types/Items/MiscItems/ShrineFragment"));
    }

    const stock = wikiSection(corpus, "Stock", "Acquisition");
    const breakNarmer = wikiSection(corpus, "Break Narmer", "Lead");
    const challenges = stock?.wikitext.match(/^\*Stock is obtained from completing \[\[Break Narmer\]\]'s bonus challenges\. Rewards are one-time per week, resetting on Monday 00:00 UTC; a total of (\d+) Stock is obtainable per week\.$/m);
    const kahlAccess = breakNarmer?.wikitext.split("\n").find(line => line.includes("Access to these missions requires completion of the [[Veilbreaker]] quest."));
    if (stock && breakNarmer && challenges && kahlAccess) appendWikiOccurrence(out, { section: "BreakNarmerChallengeStock",
        sourceId: "data:activity/kahl-garrison/break-narmer", sourceLabel: "Break Narmer", gameMode: "Break Narmer", rawReward: "Stock",
        sourceLocation: "Kahl's Garrison, Drifter's Camp", stage: "Complete weekly Break Narmer mission challenges",
        unknownQuantity: true, chance: 1, chanceSemantics: "deterministic", availability: "rotating", prerequisiteIds: [PR.VEILBREAKER],
        availabilityWindow: `Up to ${challenges[1]} Stock across the weekly bonus challenges`,
        primarySources: [wikiSource(stock.page, stock.locator, challenges[0]), wikiSource(breakNarmer.page, breakNarmer.locator, kahlAccess)],
    }, resolver.resolvePath("/Lotus/Types/Items/MiscItems/KahlCreds"));

    const dogDays = wikiSection(corpus, "Dog Days", "Offerings");
    const missions = dogDays?.wikitext.match(/^Missions award '''\{\{Resource\|Nakak Pearl\|Nakak Pearls\}\}''' which can be traded to \[\[Nakak\]\] in \[\[Cetus\]\] for rewards:$/m);
    if (dogDays && missions) for (const [line, tier, amount, own, assisted] of dogDays.wikitext.matchAll(/^\*Mission ([1-4]): (\d+) Pearls(?: \+ (\d+) per personal kill \+ (\d+) per assisted kill)?$/gm)) {
        const resolution = resolver.resolvePath("/Lotus/Types/Items/MiscItems/WaterFightBucks");
        const drops = [[`Complete Dog Days mission ${tier}`, amount], [`Personal kill in Dog Days mission ${tier}`, own],
            [`Assisted kill in Dog Days mission ${tier}`, assisted]] as const;
        for (const [stage, quantity] of drops) if (quantity) appendWikiOccurrence(out, { section: "DogDaysMissionPearls", sourceId: "data:events/dog-days",
            sourceLabel: "Dog Days", rawReward: "Nakak Pearls", stage, quantity: Number(quantity), chance: 1, chanceSemantics: "deterministic",
            availability: "rotating", isEvent: true, primarySources: [wikiSource(dogDays.page, dogDays.locator, `${missions[0]}\n${line}`)],
        }, resolution);
    }
    const bombyx = wikiSection(corpus, "Bombyx Syandana", "Acquisition");
    const campaign = bombyx?.wikitext.match(/^(Available for a limited time as part of the) \[https:\/\/[^\s\]]+ (Level Up for St\. Jude 2026)\] (Childhood Cancer Awareness Month campaign\.)$/m);
    if (bombyx && campaign) appendWikiOccurrence(out, { section: "CommunityCampaignPayouts",
        sourceId: "data:event/level-up-for-st-jude-2026", sourceLabel: campaign[2], rawReward: "Bombyx Syandana", chance: 1,
        chanceSemantics: "deterministic", availability: "conditional", isEvent: true, availabilityWindow: campaign[2],
        primarySources: [wikiSource(bombyx.page, bombyx.locator, `${campaign[1]} ${campaign[2]} ${campaign[3]}`)],
    }, resolver.resolveLabel("Bombyx Syandana", { preferredNamespace: "items" }).resolution);
    const proofFragment = wikiSection(corpus, "Proof Fragment", "Acquisition");
    const questDrop = proofFragment?.wikitext.split("\n").find(line => line.startsWith("They can be obtained by killing the enemies from the quest"));
    const limbo = wikiSection(corpus, "The Limbo Theorem", "Walkthrough > Nonsense: Syrtis, Mars");
    const limboQuest = wikiSection(corpus, "The Limbo Theorem", "Lead");
    const limboUnlock = wikiSection(corpus, "The Limbo Theorem", "Walkthrough");
    const fragmentDrop = limbo?.wikitext.split("\n").find(line => line.includes("single round [[Archwing]] [[Interception]] mission")
        && line.includes("Proof Fragments that drop from killed enemies"));
    const fragmentWindow = limbo?.wikitext.split("\n").find(line => line.includes("repeat the mission until the quest is complete"));
    const europa = limboUnlock?.wikitext.split("\n").find(line => line.startsWith("In order to unlock this quest, the player must complete the [[Jupiter]] to [[Europa]] [[Junction]]"));
    if (proofFragment && questDrop && limbo && limboQuest && limboUnlock && fragmentDrop && fragmentWindow && europa
        && limboQuest.wikitext.includes("Obtain an [[Archwing]]") && /\|replayable\s*= f\b/.test(limboQuest.wikitext)) {
        appendWikiOccurrence(out, {
            section: "DocumentedActivityPayouts", sourceId: "data:quest/the-limbo-theorem", sourceLabel: "The Limbo Theorem",
            sourceLocation: "Syrtis, Mars", gameMode: "Archwing Interception", rawReward: "Proof Fragment",
            stage: "Defeat enemies in the Syrtis quest mission", availability: "unknown", availabilityWindow: "Only before completing The Limbo Theorem",
            chance: null, chanceSemantics: "independent_roll", unknownQuantity: true,
            prerequisiteIds: [PR.SYSTEM_ARCHWING_OWNED, PR.JUNCTION_JUPITER_EUROPA],
            primarySources: [wikiSource(proofFragment.page, proofFragment.locator, questDrop), wikiSource(limbo.page, limbo.locator, `${fragmentDrop}\n${fragmentWindow}`),
                wikiSource(limboQuest.page, limboQuest.locator, "|requirement = Obtain an [[Archwing]]"),
                wikiSource(limboUnlock.page, limboUnlock.locator, europa)],
        }, resolver.resolvePath("/Lotus/Types/Items/MiscItems/Beacon"));
    }
    const fables = wikiSection(corpus, "Fables & Frontiers", "Rewards");
    const fablesOverview = wikiSection(corpus, "Fables & Frontiers", "Overview");
    const fablesAward = fables?.wikitext.split("\n").find(line => line === '*Completion of the "Oops! All Eximus!" mission awards a blueprint for the [[Eximus#Surge|Surge Eximus]] [[Specter]].');
    const sessions = fablesOverview?.wikitext.split("\n").find(line => line.includes("six sessions, with one session available per day"));
    const shockwaveUrl = "https://www.warframe.com/en/patch-notes/pc/43-5-0";
    const shockwavePatch = corpus?.getDePatchNotes().find(patch => patch.status === "ok" && patch.finalUrl === shockwaveUrl);
    const unlocks = "Complete The Hex Quest & The Hex Finale Reach Rank 5 (Pizza Party) with The Hex Syndicate Reach Chemistry Rank 5 (Close) with Amir in the KIM system";
    // This exact section is not retained by the corpus's acquisition-section extractor.
    const weekly = "This special [[Exterminate]] mission features all {{Faction|Scaldra}} and {{Faction|Techrot}} enemies being [[Eximus#Surge|Surge Eximus]]. It can only be completed [[Reset|once per week]].";
    if (fables?.page.revid === 2825539 && fablesOverview && fablesAward && sessions && shockwavePatch?.sha256
        && shockwavePatch.textExcerpt?.includes(unlocks)) {
        appendWikiOccurrence(out, {
            section: "DocumentedActivityPayouts", sourceId: "data:activity/fables-frontiers/weekly-exterminate", sourceLabel: "Fables & Frontiers",
            sourceLocation: "Höllvandeim, Höllvania Central Mall", gameMode: "Exterminate", stage: "Oops! All Eximus!",
            rawReward: "Surge Eximus Specter Blueprint", availability: "rotating",
            availabilityWindow: "Requires Close with Amir and all six campaign sessions; once per week",
            chance: 1, chanceSemantics: "deterministic", prerequisiteIds: [PR.THE_HEX_FINALE, PR.SYNDICATE_HEX_RANK5],
            primarySources: [wikiSource(fables.page, fables.locator, fablesAward), wikiSource(fablesOverview.page, fablesOverview.locator, sessions),
                wikiSource(fables.page, "Fables & Frontiers#Oops!_All_Eximus!", weekly)],
            patchSource: { url: shockwaveUrl, revision: "patch-notes/pc/43-5-0", sha256: shockwavePatch.sha256,
                locator: "Update 43.5: Amir's Shockwave#Fables & Frontiers: Running Late / Prerequisites", excerpt: unlocks },
        }, resolver.resolvePath("/Lotus/Types/Recipes/Components/SurgeEximusBallBlueprint"));
    }

    const mechanics = [
        { page: "Hive-Drowned Core", heading: "Acquisition", rule: /^\{\{Resource\|\{\{PAGENAME\}\}\}\} can be found by killing Hive-Drowned enemies on \[\[Fornax\]\] in the \[\[Tau System\]\] during missions and bounties\.$/,
            sourceId: "data:enemy/tau/hive-drowned", sourceLabel: "Hive-Drowned enemies on Fornax", rawReward: "Hive-Drowned Core",
            path: "/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResourceHiveDrownedCore", chance: null, chanceSemantics: "independent_roll", unknownQuantity: true, prerequisiteIds: [PR.TAU_QUEST] },
        { page: "Javlok Capacitor", heading: "Acquisition", rule: /^\*\{\{Resource\|Javlok Capacitor\|Javlok Capacitors\}\} can only be acquired as a drop from \[\[Guardsman#Variant\|Prosecutors\]\], commonly found in the \[\[Grineer Shipyard\]\] tileset, with a 100% drop chance\.$/,
            sourceId: "data:enemy-item/prosecutors", sourceLabel: "Grineer Prosecutors", rawReward: "Javlok Capacitor", path: "/Lotus/Types/Items/MiscItems/GrnFlameSpearPart",
            chance: 1, chanceSemantics: "deterministic" },
        { page: "Orokin Vault", heading: "Unlocking the Vault", rule: /rewarding the entire squad with a random \[\[Corrupted Mods\|Corrupted Mod\]\] and an \[\[Orokin Cipher\]\] upon extraction\./,
            sourceId: "data:openworld/deimos/orokin-vault", sourceLabel: "Orokin Vault", rawReward: "Orokin Cipher", path: "/Lotus/Types/Items/MiscItems/MirageCode",
            stage: "Extract with the Corrupted Artifact", chance: 1, chanceSemantics: "deterministic" },
        { page: "Diluted Thermia", heading: "Acquisition", rule: /^Diluted Thermia is obtained by successfully closing Thermia fractures.+will yield one Diluted Thermia,/,
            sourceId: "data:events/thermia-fractures", sourceLabel: "Thermia Fractures", rawReward: "Diluted Thermia", path: "/Lotus/Types/Items/MiscItems/Fissureum",
            stage: "Fill a coolant canister", chance: 1, chanceSemantics: "deterministic", availability: "rotating", isEvent: true, prerequisiteIds: [PR.HUB_FORTUNA] },
        { page: "Omega Isotope", heading: "Lead", rule: /^\{\{Resource\|Omega Isotope\}\} is a resource exclusive to planets where \[\[Balor Fomorian\]\]s are present\..+active \[\[Fomorian Sabotage\]\] alert on it\.$/,
            sourceId: "data:events/fomorian-sabotage", sourceLabel: "Fomorian Sabotage", rawReward: "Omega Isotope", path: "/Lotus/Types/Items/MiscItems/OmegaIsotope",
            stage: "Defeat enemies in a non-Archwing mission on the threatened planet", chance: null, chanceSemantics: "independent_roll", unknownQuantity: true, availability: "rotating", isEvent: true },
        { page: "Anomaly Shard", heading: "Acquisition", rule: /^\*1 \{\{Resource\|Anomaly Shard\}\} is awarded for clearing a \[\[Murex\]\] ship by killing 20 \[\[Sentient\]\]s aboard\./,
            sourceId: "data:node/murex/20-sentients", sourceLabel: "Murex, Veil Proxima", rawReward: "Anomaly Shard", path: "/Lotus/Types/Items/MiscItems/SentientFragmentLootItem",
            stage: "Defeat 20 Sentients aboard the Murex", chance: 1, chanceSemantics: "deterministic", availability: "rotating", prerequisiteIds: [PR.RISING_TIDE, PR.SYSTEM_PROXIMA_VEIL_ACCESS] },
        { page: "Baro Void-Signal", heading: "Reward Checklist", rule: /^The mission rewards a guaranteed \[\[Desert Skate\]\] \[\[Specter\]\] and one reward in this order \(tracked separately for each player\):\s*$/,
            sourceId: "data:key/baro-voidsignal", sourceLabel: "Baro Void-Signal", rawReward: "Desert Skate Specter", path: "/Lotus/Types/Restoratives/Consumable/SkateBall",
            stage: "Complete Baro Void-Signal", chance: 1, chanceSemantics: "deterministic", availability: "rotating" },
        { page: "Razorback Cipher", heading: "Acquisition", rule: /^The respective blueprint is sent to the player with a message from the \[\[Lotus\]\] regarding the event and where to find its key component, the \[\[Cryptographic ALU\]\]\.$/,
            sourceId: "data:events/razorback-armada", sourceLabel: "Razorback Armada", rawReward: "Razorback Cipher Blueprint", path: "/Lotus/Types/StoreItems/Consumables/Restoratives/RazorbackCipherBlueprint",
            stage: "Receive the Lotus inbox message", chance: 1, chanceSemantics: "deterministic", availability: "rotating", isEvent: true },
        { page: "Ayatan Star", heading: "Acquisition", rule: /^\*They have a rare chance to drop from destroying \[\[Storage Container\]\]s or opening resource lockers\.$/,
            sourceId: "data:container/storage-containers", sourceLabel: "Storage containers and resource lockers", rawReward: "Ayatan Cyan Star",
            path: "/Lotus/Types/Items/FusionTreasures/OroFusexOrnamentA", chance: null, chanceSemantics: "independent_roll", unknownQuantity: true },
        { page: "Mother Token", heading: "Acquisition", rule: /^#Completing \[\[Bounty#Necralisk_Bounties\.C2\.A0\.28Cambion_Drift\.29\|Bounties\]\] given out by \[\[Mother\]\]\.$/,
            sourceId: "data:tokens/deimos/mother", sourceLabel: "Mother's bounties", rawReward: "Mother Token", path: "/Lotus/Types/Items/Deimos/EntratiFragmentUncommonB",
            stage: "Complete a Cambion Drift bounty from Mother", chance: 1, chanceSemantics: "deterministic", unknownQuantity: true, prerequisiteIds: [PR.HEART_OF_DEIMOS] },
    ] as const;
    for (const { page, heading, rule, path, ...fact } of mechanics) {
        const source = wikiSection(corpus, page, heading);
        const award = source?.wikitext.split("\n").find(line => rule.test(line));
        if (!source || !award) continue;
        appendWikiOccurrence(out, { section: "DocumentedActivityPayouts", availability: "current", ...fact,
            primarySources: [wikiSource(source.page, source.locator, award)],
        }, resolver.resolvePath(path));
    }
}

function appendAcquiredEquipmentUnlocks(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    gear: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const omniPath = "/Lotus/Types/Restoratives/Consumable/RepairTool";
    const archwing = wikiSection(corpus, "Update 27", "Lead");
    const omni = archwing?.wikitext.split("\n").find(line => line.startsWith("*Omni tool is now available as a Gear item in your Inventory (Archwing Quest completion required)!"));
    if (archwing && omni && resolveDictString(gear[omniPath]?.name, dict) === "Omni") {
        appendWikiOccurrence(out, { section: "QuestRewards", sourceId: "data:quest/the-archwing", sourceLabel: "The Archwing",
            stage: "Complete The Archwing", rawReward: "Omni", unwrappedPath: omniPath,
            chance: 1, chanceSemantics: "deterministic", availability: "current", prerequisiteIds: [PR.ARCHWING],
            exportLocator: `ExportGear.json#${omniPath}.name`, primarySources: [wikiSource(archwing.page, archwing.locator, omni)],
        }, resolver.resolvePath(omniPath));
    }
    const parent = "/Lotus/Types/Restoratives/LisetBaseAirSupportPower";
    const craftByAbility: Readonly<Record<string, string | undefined>> = {
        Override: "Liset", "Carpet Bomb": "Scimitar", "Orokin Eye": "Parallax", "Kahl Beacon": "Skaut",
        "Med-Tower": "Mantis", Dreamers: "Nightwave (Landing Craft)", "Sentry Gun": "Xiphos",
    };
    for (const [path, record] of Object.entries(gear)) {
        if (record.parentName !== parent) continue;
        const rawReward = resolveDictString(record.name, dict);
        const title = rawReward && craftByAbility[rawReward];
        if (!rawReward || !title) continue;
        const craft = title === "Nightwave (Landing Craft)" ? "Nightwave" : title;
        const source = wikiSection(corpus, title, "Lead");
        const award = source?.wikitext.split("\n").find(line => line.includes(`'''${craft}'''`) && line.includes(`with the ''${rawReward}''`));
        if (!source || !award) continue;
        appendWikiOccurrence(out, { section: "LandingCraftAirSupportUnlocks", sourceId: `data:landing-craft/${slugToken(craft)}`, sourceLabel: craft,
            stage: `Own the ${craft} landing craft`, rawReward, unwrappedPath: path, chance: 1, chanceSemantics: "deterministic", availability: "current",
            exportLocator: `ExportGear.json#${path}.parentName`, primarySources: [wikiSource(source.page, source.locator, award)],
        }, resolver.resolvePath(path));
    }
    for (const [rawReward, path, sourceId, stage, rule, prerequisiteIds] of [
        ["On Call Crew", "/Lotus/Types/Restoratives/Consumable/CrewmateBall", "data:railjack/intrinsics/command-9", "Reach Command Intrinsic Rank 9",
            /^An On Call Crew is automatically acquired upon reaching \[\[Command Intrinsic\]\] Rank 9\.$/, [PR.RISING_TIDE]],
        ["Kaithe Summon", "/Lotus/Types/Restoratives/ErsatzSummon", "data:duviri/intrinsics/riding-9", "Reach Riding Intrinsic Rank 9",
            /^A Kaithe Summon is automatically acquired upon acquisition of \[\[Drifter\/Intrinsics\|Drifter Intrinsics\]\] \[\[Drifter\/Intrinsics\/Riding\|Riding\]\] Rank 9\.$/, [PR.DUVIRI_PARADOX]],
        ["Necramech Summon", "/Lotus/Types/Restoratives/LoadoutTechSummon", "data:necramech/first-claim", "Build your first Necramech",
            /^A Necramech Summon is automatically acquired after the player builds their first Necramech\./, []],
    ] as const) {
        const source = wikiSection(corpus, rawReward, "Acquisition");
        const award = source?.wikitext.split("\n").find(line => rule.test(line));
        if (!source || !award || resolveDictString(gear[path]?.name, dict) !== rawReward) continue;
        appendWikiOccurrence(out, { section: "EquipmentUnlockGrants", sourceId, sourceLabel: rawReward, stage, rawReward, unwrappedPath: path,
            chance: 1, chanceSemantics: "deterministic", availability: "current", prerequisiteIds,
            exportLocator: `ExportGear.json#${path}.name`, primarySources: [wikiSource(source.page, source.locator, award)],
        }, resolver.resolvePath(path));
    }
}

function appendFoundersPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel">) {
    const program = wikiSection(corpus, "Founders", "Founders Program");
    const lead = wikiSection(corpus, "Founders", "Lead");
    const closure = lead?.wikitext.split("\n").find(line => line.includes("The Founders program has ended on") && line.includes("will not be available again."));
    if (!program || !lead || !closure) return;
    for (const [row, rawReward] of program.wikitext.matchAll(/^! scope="row" style="text-align:right;" \|\{\{(?:WF|Weapon)\|([^}]+ Prime)\}\}$/gm)) {
        if (!/^(?:Excalibur|Lato|Skana) Prime$/.test(rawReward!)) continue;
        const sourceId = "data:unobtainable/founders";
        appendWikiOccurrence(out, { section: "FoundersPayouts", sourceId, sourceLabel: "Founders Program", rawReward: rawReward!,
            unknownQuantity: true, chance: null, chanceSemantics: "table_slot", availability: "retired",
            primarySources: [wikiSource(program.page, program.locator, row), wikiSource(lead.page, lead.locator, closure)],
        }, resolver.resolveLabel(rawReward!, { preferredNamespace: "items" }).resolution);
    }
}

export function appendCambionRevivificationPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">) {
    const companionTitle = "Module:Companions/data";
    const module = corpus?.getLuaModule("warframe_wiki", companionTitle);
    if (!isPinnedWikiObservation(module, companionTitle)) return;
    const companions = corpus?.getParsedLuaModule<{ Companions?: Record<string, { InternalName?: string; Name?: string; Category?: string }> }>("warframe_wiki", companionTitle)?.Companions;
    for (const species of ["Predasite", "Vulpaphyla"]) {
        const family = wikiSection(corpus, species, "Lead");
        const assembly = family?.wikitext.split("\n").find(line => line.startsWith(`A ${species} companion needs three different components to be revivified,`)
            && line.includes("'''Weakened Subspecies'''") && line.includes("'''[[Mutagen]]'''") && line.includes("'''[[Antigen]]'''"));
        const shop = family?.wikitext.split("\n").find(line => line.includes("by lore they are not \"built\", but rather \"revivified\" through the use of [[Mutagen]]s and [[Antigen]]s from [[Son]]"));
        if (!family || !assembly || !shop) continue;
        for (const [rawReward, record] of Object.entries(companions ?? {})) {
            if (!rawReward.endsWith(` ${species}`) || record.Name !== rawReward || record.Category !== "Pets"
                || !record.InternalName?.startsWith("/Lotus/Types/Friendly/Pets/CreaturePets/")) continue;
            appendWikiOccurrence(out, { section: "CambionCompanionRevivification", sourceId: "data:vendor/deimos/son", sourceLabel: "Son's Revivification",
                rawReward, unwrappedPath: record.InternalName, sourceLocation: "Son, Necralisk", stage: "Revivify a weakened subspecies with one Mutagen and one Antigen",
                chance: 1, chanceSemantics: "deterministic", availability: "current", costsDisposition: "unknown",
                prerequisiteIds: [PR.HEART_OF_DEIMOS], primarySources: [wikiSource(family.page, family.locator, `${shop}\n${assembly}`),
                    wikiSource(module, `${companionTitle}#Companions[${rawReward}].InternalName`, record.InternalName)],
            }, resolver.resolvePath(record.InternalName));
        }
    }
}

export function appendFornaxCardPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const gain = wikiSection(corpus, "Fornax Alliance", "Standing Gain");
    const types = wikiSection(corpus, "Fornax Alliance Cards", "Types");
    const module = corpus?.getLuaModule("warframe_wiki", RESOURCES_DATA_PAGE);
    const acquisition = gain?.wikitext.split("\n").find(line => line.endsWith("turning in [[Fornax Alliance Portau Cards]] found in Fornax missions and [[Nightwalk]]."));
    if (!gain || !types || !acquisition || !isPinnedWikiObservation(module, RESOURCES_DATA_PAGE)) return;
    const resources = corpus?.getParsedLuaModule<WikiResourceData>("warframe_wiki", RESOURCES_DATA_PAGE)?.Resources;
    for (const [line, rank] of types.wikitext.matchAll(/^\|\[\[File:[^|\n]+\|link=Fornax Alliance (Ace|Jack|Joker|King|Queen) Card\|x\d+px\]\]<br>'''\[\[Fornax Alliance \1 Card\]\]'''<br>\{\{sc\|[\d,]+\}\}$/gm)) {
        const rawReward = `Fornax Alliance ${rank} Card`;
        const path = resources?.[rawReward]?.InternalName;
        if (path !== `/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxDogTag${rank}`) continue;
        appendWikiOccurrence(out, { section: "FornaxPortauCards", sourceId: "data:activity/tau/fornax-resources", sourceLabel: "Fornax Portau Card pickups",
            sourceLocation: "Tau (Fornax)", stage: "Collect in Tau (Fornax) missions for Fornax Alliance Standing",
            rawReward, unwrappedPath: path, unknownQuantity: true, chance: null, chanceSemantics: "table_slot", availability: "current",
            primarySources: [wikiSource(gain.page, gain.locator, acquisition), wikiSource(types.page, types.locator, line),
                wikiSource(module, `${RESOURCES_DATA_PAGE}#Resources[${rawReward}].InternalName`, path)],
        }, resolver.resolvePath(path));
    }
}

export function appendRecurringEventPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel">): void {
    const thermia = wikiSection(corpus, "Thermia Fractures", "Rewards");
    const once = thermia?.wikitext.split("\n").find(line => line.includes("The player can only obtain these rewards once."));
    const recurring = thermia?.wikitext.split("\n").find(line => line.includes("accumulate across multiple instances of Thermia Fractures"));
    if (thermia && once && recurring) {
        const sourceId = "data:events/thermia-fractures";
        const scope = { section: "ThermiaMilestones", sourceId, sourceLabel: "Thermia Fractures", sourceLocation: "Orb Vallis",
            availabilityWindow: "Recurring Thermia Fractures event", chance: 1, chanceSemantics: "deterministic", availability: "rotating",
            isEvent: true, prerequisiteIds: [PR.ACTIVITY_THERMIA_FRACTURES],
        } as const;
        for (const [line, points, items] of thermia.wikitext.matchAll(/^\*'''(\d+) Points:''' (.+)$/gm)) {
            for (const [, type, rawReward] of items!.matchAll(/\{\{(M|Weapon)\|([^|}]+)\}\}/g)) {
                const identity = resolver.resolveLabel(rawReward!, { preferredNamespace: type === "M" ? "mods" : "items" }).resolution;
                appendWikiOccurrence(out, { ...scope, rawReward: rawReward!, stage: `Reach the ${points}-point Thermia Fractures milestone`,
                    primarySources: [wikiSource(thermia.page, thermia.locator, `${recurring}\n${once}\n${line}`)],
                }, identity);
            }
        }
    }
    const anniversary = wikiSection(corpus, "Anniversary", "Lead");
    const frequency = anniversary?.wikitext.split("\n").find(line => line.includes("celebrates its '''Anniversary''' every year")
        && line.includes("rewards one of the [[Dex]] series weapons or skins"));
    const weapons = wikiSection(corpus, "Dex", "Dex Weapons");
    if (!anniversary || !frequency || !weapons) return;
    const sourceId = "data:events/anniversary";
    for (const [line, rawReward] of weapons.wikitext.matchAll(/^\|\{\{Weapon\|(Dex [^|}]+)\}\}\n\|\d+(?:st|nd|rd|th) \[\[Anniversary\]\][^\n]+$/gm)) {
        const id = resolver.resolveLabel(rawReward!, { preferredNamespace: "items" }).resolution;
        if (!id.canonicalId?.startsWith("items:/Lotus/Weapons/")) continue;
        appendWikiOccurrence(out, { section: "AnniversaryDexRewards", sourceId, sourceLabel: "Warframe Anniversary", rawReward: rawReward!, chance: 1,
            chanceSemantics: "deterministic", availability: "rotating", isEvent: true, availabilityWindow: "Recurring annual Warframe Anniversary event",
            primarySources: [wikiSource(weapons.page, weapons.locator, line), wikiSource(anniversary.page, anniversary.locator, frequency)],
        }, id);
    }
}

export function appendAirSupportBlueprintPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    recipes: Readonly<Record<string, ExportRecipeDef>>, resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const title = "Air Support Charges";
    const result = "/Lotus/Types/Restoratives/LisetAirSupport";
    const root = "/Lotus/Types/StoreItems/Consumables/LisetAirSupport";
    const automatic = wikiSection(corpus, title, "Acquisition > 10x Blueprint");
    const unlocked = automatic?.wikitext.match(/^The blueprint is automatically available in the \[\[Foundry\]\] and will craft (\d+) Charges, but players must possess a \[\[Landing Craft Foundry Segment\]\] before they can build Air Support Charges\.$/m);
    const path = `${root}Blueprint`;
    if (automatic && unlocked && recipes[path]?.resultType === result && recipes[path]?.num === Number(unlocked[1])) {
        appendWikiOccurrence(out, { section: "AirSupportDefaultBlueprint", sourceId: "data:foundry/air-support-blueprint", sourceLabel: "Foundry",
            rawReward: "Air Support Charges Blueprint", chance: 1, chanceSemantics: "deterministic", availability: "current",
            unwrappedPath: path, exportLocator: `ExportRecipes.json#${path}.resultType`,
            primarySources: [wikiSource(automatic.page, automatic.locator, unlocked[0])],
        }, resolver.resolvePath(path));
    }
    const research = wikiSection(corpus, title, "Acquisition > 100x Blueprint");
    const lab = research?.wikitext.match(/^The reusable blueprints for (\d+)x Air Support Charges can be acquired through research in a \[\[Dojo\]\]'s \[\[Tenno Lab\]\]$/m);
    const price = research?.wikitext.match(/^\|blueprint= ([\d,]+)$/m);
    const bulk = `${root}HundredBlueprint`;
    if (!research || !lab || !price || recipes[bulk]?.resultType !== result || recipes[bulk]?.num !== Number(lab[1])) return;
    const amount = Number(price[1]!.replaceAll(",", ""));
    if (amount <= 0) return;
    appendWikiOccurrence(out, { section: "WikiClanResearch", sourceId: "data:clan/tenno-lab", sourceLabel: "Tenno Lab", rawReward: `${lab[1]}x Air Support Charges Blueprint`,
        chance: 1, chanceSemantics: "vendor_offer", availability: "current", unwrappedPath: bulk,
        costs: [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount, consumed: true }],
        exportLocator: `ExportRecipes.json#${bulk}.resultType`, primarySources: [wikiSource(research.page, research.locator, `${lab[0]}\n${price[0]}`)],
    }, resolver.resolvePath(bulk));
}

/** Laika becomes available for customization with Brysko; she is not a second loot roll. */
export function readLaikaGrant(corpus: OnlineAcquisitionCorpus | null) {
    const passive = wikiSection(corpus, "Brysko/Abilities/Passive", "Lead");
    const proof = passive?.wikitext.split("\n").find(line => line === "*Laika automatically becomes available for customization in the Arsenal by default, when Brysko is equipped as the player's current Warframe.");
    if (!passive || !proof) return;
    return { section: "BryskoCompanionGrant", sourceId: "data:companions/precept-tau-pet", sourceLabel: "Brysko", stage: "Granted with Brysko",
        rawReward: "Laika", chance: 1, chanceSemantics: "deterministic", availability: "current",
        primarySources: [wikiSource(passive.page, passive.locator, proof)],
    } as const satisfies WikiMechanicFact;
}

function appendNightwaveAugmentOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    mods: Readonly<Record<string, Record<string, unknown>>> | null, resolver: CatalogResolverContext) {
    const shop = wikiSection(corpus, "Nightwave", "Mechanics > Cred Offerings");
    const rotation = shop?.wikitext.split("\n").find(line => line.includes("shop's items are on 7-day rotation"));
    if (!shop || !rotation) return;
    const cycle = wikiSource(shop.page, shop.locator, rotation);
    const sourceId = "data:nightwave/cred-offerings";
    for (const [label, mod] of Object.entries(mods ?? {})) {
        if (typeof mod.InternalName !== "string" || mod.Link !== label || (mod.IsWeaponAugment !== true && mod.Type !== "Aura"
            && !mod.InternalName.includes("/Nightwave/"))) continue;
        const acquisition = wikiSection(corpus, label, "Acquisition");
        if (!acquisition) continue;
        for (const line of acquisition.wikitext.split("\n")) {
            const price = /\{\{Nc\|(\d+)\}\}/i.exec(line) ?? /\bfor (\d+) Nightwave Creds\b/i.exec(line);
            const exactShop = /\[\[Nightwave(?:#Cred(?:%20|[ _])Offerings|\/Offerings)\|Nightwave Cred Offerings\]\]/i.test(line);
            const explicitlyRotates = /\b(?:on a rotational basis|from the rotating|when in rotation|rotating stock|weekly rotation|from the standard rotation)\b/i.test(line);
            const listed = /^\*Available for /i.test(line) || /^\*\* Beginning with \[\[Nightwave\/[^\]]+\]\], it was added to \[\[Nightwave\/Offerings/i.test(line);
            if (!price || !exactShop || (!listed && !(explicitlyRotates && /\b(?:sold|purchased|available|obtained)\b/i.test(line)))) continue;
            appendWikiOccurrence(out, { section: "NightwaveCredOfferings", sourceId, sourceLabel: "Nightwave Cred Offerings",
                rawReward: label, unwrappedPath: mod.InternalName, chance: 1, chanceSemantics: "vendor_offer", availability: "rotating",
                costs: [{ kind: "currency", currencyOrItemId: "currency:nightwave-cred", rawLabel: "Nightwave Cred", amount: Number(price[1]), consumed: true }],
                prerequisiteIds: [PR.ACTIVITY_NIGHTWAVE], primarySources: [wikiSource(acquisition.page, acquisition.locator, line), cycle],
            }, resolver.resolvePath(mod.InternalName));
            break;
        }
    }
}

function appendNightwaveCosmeticOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext): void {
    const rules = wikiSection(corpus, "Nightwave", "Mechanics > Cred Offerings");
    const rotation = rules?.wikitext.split("\n").find(line => line.includes("shop's items are on 7-day rotation"));
    if (!rules || !rotation) return;
    const sourceId = "data:nightwave/cred-offerings";
    const stock = wikiSource(rules.page, rules.locator, rotation);
    // The gallery omits Operator cosmetics; only add an item-specific priced line.
    for (const title of ["Wolf Hood"]) {
        const lead = wikiSection(corpus, title, "Lead");
        const offer = lead?.wikitext.match(/^Its \[\[Blueprint\]\] can be acquired as a \[\[Nightwave#Cred_Offerings\|Cred Offering\]\] for \{\{Nc\|(\d+)\}\}\.$/m);
        if (!lead || !offer) continue;
        const rawReward = `${title} Blueprint`;
        const { resolution } = resolver.resolveLabel(rawReward, { sourceKey: sourceId, preferredNamespace: "items" });
        appendWikiOccurrence(out, { section: "NightwaveCredOfferings", sourceId, sourceLabel: "Nightwave Cred Offerings", rawReward,
            chance: 1, chanceSemantics: "vendor_offer", availability: "rotating", prerequisiteIds: [PR.ACTIVITY_NIGHTWAVE],
            costs: [{ kind: "currency", currencyOrItemId: "currency:nightwave-cred", rawLabel: "Nightwave Cred", amount: Number(offer[1]), consumed: true }],
            primarySources: [wikiSource(lead.page, lead.locator, offer[0]), stock],
        }, resolution);
    }
}

function appendNightwaveGalleryOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext, existing: readonly IndependentOpportunityOccurrence[], exportRecipes: Readonly<Record<string, ExportRecipeDef>>): void {
    const rules = wikiSection(corpus, "Nightwave", "Mechanics > Cred Offerings");
    const rotation = rules?.wikitext.split("\n").find(line => line.includes("shop's items are on 7-day rotation"));
    if (!rules || !rotation) return;
    const sourceId = "data:nightwave/cred-offerings";
    const cycle = wikiSource(rules.page, rules.locator, rotation);
    const seen = new Set<string>();
    for (const list of [existing, out]) for (const occ of list) {
        if (occ.sourceId === sourceId && occ.canonicalId && !occ.duplicateOfOccurrenceId && !occ.archiveOnly
            && occ.costs?.length === 1 && occ.costs[0]!.currencyOrItemId === "currency:nightwave-cred") {
            seen.add(`${occ.canonicalId}|${occ.costs[0]!.amount}`);
        }
    }
    function add(rawReward: string, amount: number, stock: PassBPrimarySourceRef, permanent: boolean) {
        let resolution: CatalogResolutionResult;
        let exportLocator: string | undefined;
        if (rawReward === "Wukong Macak Helmet Blueprint") {
            // Both exports build the same helmet. The published Cred offer names the
            // Alloy Plate/Oxium recipe, not the distinct Plastids recipe.
            const article = wikiSection(corpus, "Wukong Macak Helmet", "Lead");
            const path = "/Lotus/Types/Recipes/Helmets/MonkeyKingAltBHelmetBlueprint";
            const recipe = exportRecipes[path];
            const ingredients = [
                ["Alloy Plate", "AlloyPlate", 2_000], ["Oxium", "OxiumAlloy", 1_000],
                ["Gallium", "Gallium", 2], ["Tellurium", "Tellurium", 2],
            ] as const;
            if (!article?.wikitext.includes("Its [[blueprint]] can be acquired as a [[Nightwave#Cred Offerings|Cred Offering]].")
                || recipe?.resultType !== "/Lotus/Upgrades/Skins/MonkeyKing/MonkeyKingAltHelmetB"
                || recipe.ingredients?.length !== ingredients.length
                || !ingredients.every(([name, leaf, count], i) => {
                    const idx = i + 1;
                    const text = article.wikitext;
                    return new RegExp(`^\\|build${idx}\\s*=\\s*${name}\\s*$`, "m").test(text)
                        && Number(new RegExp(`^\\|build${idx}amount\\s*=\\s*([\\d,]+)\\s*$`, "m").exec(text)?.[1]?.replaceAll(",", "")) === count
                        && recipe.ingredients!.some(row => row.ItemType === `/Lotus/Types/Items/MiscItems/${leaf}` && row.ItemCount === count);
                })) return;
            resolution = resolver.resolvePath(path);
            exportLocator = `ExportRecipes.json#${path}.resultType`;
        } else {
            resolution = resolver.resolveLabel(rawReward, { sourceKey: sourceId, preferredNamespace: "items" }).resolution;
        }
        if (!resolution.canonicalId || !Number.isSafeInteger(amount) || amount <= 0) return;
        const key = `${resolution.canonicalId}|${amount}`;
        if (seen.has(key)) return;
        seen.add(key);
        appendWikiOccurrence(out, { section: "NightwaveCredOfferings", sourceId, sourceLabel: "Nightwave Cred Offerings", rawReward,
            chance: 1, chanceSemantics: "vendor_offer", availability: permanent ? "current" : "rotating",
            ...(permanent ? { stage: "Always available" } : {}), costsDisposition: "known", prerequisiteIds: [PR.ACTIVITY_NIGHTWAVE],
            costs: [{ kind: "currency", currencyOrItemId: "currency:nightwave-cred", rawLabel: "Nightwave Cred", amount, consumed: true }],
            ...(exportLocator ? { exportLocator } : {}), primarySources: [stock, cycle],
        }, resolution);
    }
    const glyphs = wikiSection(corpus, "Glyph", "Nightwave Glyphs > Cred Offerings");
    for (const [line, label, amount] of glyphs?.wikitext.matchAll(/^\{\{GlyphBox\|[^|]+\|([^|]+ Glyph)\|\{\{Nc\|(\d+)\}\}\}\}$/gmi) ?? []) {
        add(label!, Number(amount), wikiSource(glyphs!.page, glyphs!.locator, line), false);
    }
    for (const heading of ["Alternate Helmets Blueprints (35 each)", "Weapon Blueprints (50 each)"]) {
        const stock = wikiSection(corpus, "Nightwave/Offerings", heading);
        const price = Number(/\((\d+) each\)$/.exec(heading)?.[1]);
        if (!stock) continue;
        const marksPermanent = /Names in '''bold''' indicate the item is always available/.test(stock.wikitext);
        const gallery = stock.wikitext.match(/<gallery\b[^>]*>([\s\S]*?)<\/gallery>/i)?.[1];
        if (!gallery) continue;
        for (const [line, link, caption] of gallery.matchAll(/^[^|\n]+\.png\s*\|link=([^|]+?)\s*\|([^\n]+)$/gm)) {
            const label = stripWikitextMarkup(caption!).trim();
            if (label !== `${link!.trim()} Blueprint`) continue;
            add(label, price, wikiSource(stock.page, stock.locator, `${heading}\n${line}`), marksPermanent && caption!.trim().startsWith("'''"));
        }
    }
}

function appendNightwaveRankRewards(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus,
    syndicates: Readonly<Record<string, ExportSyndicateEntry>>, resolver: CatalogResolverContext): void {
    const nightwave = corpus.getPageObservation("warframe_wiki", "Nightwave");
    if (!isPinnedWikiObservation(nightwave, "Nightwave")) return;
    const exports = new Map<string, { tag: string; index: number; path: string } | null>();
    for (const [tag, raw] of Object.entries(syndicates)) {
        if (!/^RadioLegion(?:[23]|Intermission\d*)?Syndicate$/.test(tag)) continue;
        for (const [index, title] of (raw.titles ?? []).entries()) {
            const path = title.storeItemReward || title.reward?.ItemType;
            if (!path || !title.level || title.level > 30) continue;
            const id = resolver.resolvePath(path).canonicalId;
            if (!id) continue;
            const key = JSON.stringify([title.level, title.reward?.ItemCount ?? 1, id]);
            // Multiple series can use the same exact rank reward. The Wiki
            // still identifies the series; don't attach a guessed export tag.
            exports.set(key, exports.has(key) ? null : { tag, index, path });
        }
    }
    const sourceId = "data:nightwave/rank-reward";
    for (const title of nightwave.transcludedSubpages) {
        if (!title.startsWith("Nightwave/")) continue;
        const name = title.slice("Nightwave/".length);
        const ranks = wikiSection(corpus, title, "Ranking Rewards");
        const lead = wikiSection(corpus, title, "Lead");
        const ended = lead?.wikitext.split("\n").find(line => line.includes(`${name} began on `) && / and ended on \w+ \d/.test(line));
        const current = lead?.wikitext.split("\n").find(line => line === `${name} began on August 12th, 2026.`)
            && name === "Amir's Shockwave" && lead.wikitext.includes("|CollapsedByDefault=0")
            && corpus.getDePatchNotes().some(note => note.status === "ok" && note.slug === "43-5-0" && note.title?.endsWith(name));
        if (!ranks || !lead || (!ended && !current)) continue;
        const window = wikiSource(lead.page, lead.locator, ended ?? `${name} began on August 12th, 2026.`);
        for (const [line, rank, reward] of ranks.wikitext.matchAll(/^\*''Rank (\d+) - \{\{sc\|[\d,]+\}\}: (.+?)''\s*$/gm)) {
            const item = /^((?:\{\{(?:M|Resource|Arcane|Cosmetic|Gear|Weapon)\|[^|}]+\}\}|\[\[[^\]]+\]\])(?: Blueprint)?)(?: x([\d,]+)| \(\{\{Weapon\|[^}]+\}\} Augment\))?$/i.exec(reward!);
            const named = /^(?:[A-Za-z][\w' -]* \[\[Specter\]\] Blueprint|[A-Za-z][\w' -]* \[\[Syandana\]\])$/.exec(reward!);
            if (!item && !named) continue;
            const rawReward = stripWikitextMarkup((item?.[1] ?? named![0])).trim();
            const quantity = item?.[2] ? Number(item[2].replaceAll(",", "")) : 1;
            const { resolution } = resolver.resolveLabel(rawReward, { sourceKey: sourceId });
            if (!resolution.canonicalId) continue;
            const published = exports.get(JSON.stringify([Number(rank), quantity, resolution.canonicalId]));
            if (published === undefined || (!ended && !published)) continue;
            appendWikiOccurrence(out, { section: "NightwaveSeasonRankRewards", sourceId, sourceLabel: `Nightwave: ${name}`,
                stage: `Rank ${rank}`, sourceVariant: name, availabilityWindow: name, rawReward, quantity,
                chance: 1, chanceSemantics: "deterministic", availability: ended ? "historical" : "current", isEvent: true,
                ...(ended ? { archiveOnly: "ended_nightwave_season" } : {}),
                ...(published ? { exportLocator: `ExportSyndicates.json#${published.tag}.titles[${published.index}]` } : {}),
                prerequisiteIds: [PR.ACTIVITY_NIGHTWAVE], primarySources: [wikiSource(ranks.page, ranks.locator, line), window],
            }, resolution);
        }
    }
}

function appendSteelPathSceneOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext): void {
    const heading = "Rewards > Steel Essence > Teshin's Steel Path Honors shop - Evergreen Items";
    const stock = wikiSection(corpus, "The Steel Path", heading);
    if (!stock) return;
    for (const [line, rawReward, amount] of stock.wikitext.matchAll(/^\{\{OfferingsBox\|[^|]+\|Captura\|([^|]+ Scene)\|Steel Essence\|(\d+)\}\}$/gm)) {
        const { costs } = parseWikiVendorCost(Number(amount), "Steel Essence", "Teshin", rawReward!, resolver);
        const { resolution } = resolver.resolveLabel(rawReward!, { preferredNamespace: "items" });
        appendWikiOccurrence(out, { section: "SteelPathSceneOffers", sourceId: "data:vendor/steel-path/teshin", sourceLabel: "Teshin's Steel Path Honors",
            rawReward: rawReward!, chance: 1, chanceSemantics: "vendor_offer", availability: "current", costsDisposition: "known",
            costs, prerequisiteIds: [PR.ACTIVITY_STEEL_PATH], primarySources: [wikiSource(stock.page, stock.locator, `${heading}\n${line}`)],
        }, resolution);
    }
}

function appendInvasionWeaponParts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportRecipes: Readonly<Record<string, ExportRecipeDef>>, resolver: CatalogResolverContext) {
    const invasion = wikiSection(corpus, "Invasion", "Aftermath > Rewards");
    const conditions = wikiSection(corpus, "Invasion", "Aftermath > Rewards > Chances");
    const battlePay = conditions?.wikitext.split("\n").find(line => line.includes("a particular reward for completing three missions for one side of conflicts"));
    if (!invasion || !conditions || !battlePay) return;
    // The conditions, not the linked historical scraper, establish battle pay.
    const rule = wikiSource(conditions.page, conditions.locator, battlePay.split("<ref", 1)[0]);
    const sourceId = "data:invasion/rewards";
    for (const entry of invasion.wikitext.matchAll(/^\*\*\{\{Weapon\|([^|}]+)\}\}$/gm)) {
        const weapon = entry[1]!;
        const page = corpus?.getPageObservation("warframe_wiki", weapon);
        if (!isPinnedWikiObservation(page, weapon)) continue;
        const scope = /^.*\bblueprints? and (?:parts|components)\b[^\n]*\[\[Invasion\]\][^\n]*\brewards?\b[^\n]*$/im;
        const acquisition = page.fullAcquisitionSections.find(section => (section.headingPath === "Acquisition" || section.headingPath === "Characteristics")
            && scope.test(section.wikitext));
        if (!acquisition) continue;
        const { resolution: identity } = resolver.resolveLabel(weapon, { preferredNamespace: "items" });
        if (identity.resolutionStatus !== "resolved_exact" || !identity.canonicalId?.startsWith("items:/Lotus/Weapons/")) continue;
        const outputPath = identity.canonicalId.slice(6);
        const excerpt = acquisition.wikitext.match(scope)![0];
        const primarySources = [wikiSource(page, acquisition.locator, excerpt), wikiSource(invasion.page, invasion.locator, entry[0]), rule] as const;
        // Recipes identify the actual component records; never match an unrelated same-name part.
        const observedParts = new Set<string>();
        const blueprints = new Set<string>();
        for (const [path, recipe] of Object.entries(exportRecipes)) {
            if (recipe.resultType !== outputPath || !path.startsWith("/Lotus/Types/Recipes/Weapons/") || !path.endsWith("Blueprint")) continue;
            const parts = (recipe.ingredients ?? []).flatMap(({ ItemType }) => ItemType?.startsWith("/Lotus/Types/Recipes/Weapons/WeaponParts/") ? [ItemType] : []);
            // The sourced blueprint assembles the separately distributed weapon parts, not raw materials alone.
            if (!parts.length) continue;
            blueprints.add(path);
            for (const part of parts) observedParts.add(part);
        }
        if (blueprints.size === 1) {
            const path = blueprints.values().next().value!;
            appendWikiOccurrence(out, { section: "InvasionBattlePay", sourceId, sourceLabel: "Invasion battle pay", rawReward: `${weapon} Blueprint`, unwrappedPath: path,
                chance: null, chanceSemantics: "table_slot", availability: "rotating", prerequisiteIds: [PR.ACTIVITY_INVASIONS],
                exportLocator: `ExportRecipes.json#${path}.resultType`, primarySources,
            }, resolver.resolvePath(path));
        }
        for (const path of observedParts) {
            const identity = resolver.resolvePath(path);
            const record = identity.canonicalId && resolver.catalog.recordsById[identity.canonicalId as CatalogId];
            if (!record) continue;
            const rawReward = record.displayName.startsWith(`${weapon} `) ? record.displayName : `${weapon} ${record.displayName}`;
            appendWikiOccurrence(out, { section: "InvasionBattlePay", sourceId, sourceLabel: "Invasion battle pay", rawReward, unwrappedPath: path,
                chance: null, chanceSemantics: "table_slot", availability: "rotating", prerequisiteIds: [PR.ACTIVITY_INVASIONS], primarySources,
            }, identity);
        }
    }
}

function appendAdversaryWeaponClaims(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportWeapons: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext) {
    const title = "Adversary System/Weapons";
    const families = [
        ["Kuva", "Kuva Acquisition", "data:lich/kuva", "Kuva Lich", "[[Kuva Lich]]", PR.ACTIVITY_KUVA_LICH],
        ["Tenet", "Tenet Acquisition (Sister)", "data:lich/tenet", "Sister", "[[Sisters of Parvos|Sister]]", PR.ACTIVITY_SISTER_PARVOS],
    ] as const;
    const mechanics = new Map<string, { heading: string; sourceId: string; sourceLabel: string; prerequisite: string; proof: PassBPrimarySourceRef }>();
    for (const [variant, heading, sourceId, name, link, prerequisite] of families) {
        const section = wikiSection(corpus, title, heading);
        const line = section?.wikitext.split("\n").find(text => text === `{{PAGENAME}} is obtained by vanquishing a ${link} who generated with one equipped. After the ${name === "Kuva Lich" ? "Lich" : name} is vanquished it will be in the player's [[Foundry]] ready to claim.`);
        if (section && line) mechanics.set(variant, { heading, sourceId, sourceLabel: name === "Sister" ? "Sisters of Parvos" : name,
            prerequisite, proof: wikiSource(section.page, section.locator, line) });
    }
    for (const [path, record] of Object.entries(exportWeapons)) {
        const rawReward = resolveDictString(record.name, dict);
        const observed = rawReward && mechanics.get(rawReward.split(" ", 1)[0]!);
        if (!rawReward || !observed) continue;
        const acquisition = wikiSection(corpus, rawReward, "Acquisition");
        const template = `{{Transclude|${title}#${observed.heading}}}`;
        if (!acquisition || acquisition.wikitext.trim() !== template) continue;
        appendWikiOccurrence(out, { section: "AdversaryWeaponClaims", sourceId: observed.sourceId, sourceLabel: observed.sourceLabel, rawReward,
            unwrappedPath: path, chance: 1, chanceSemantics: "deterministic", prerequisiteIds: [observed.prerequisite],
            primarySources: [wikiSource(acquisition.page, acquisition.locator, template), observed.proof],
        }, resolver.resolvePath(path));
    }
}

function appendGalleonInboxPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null, resolver: CatalogResolverContext): void {
    const sourceId = "data:key/galleon-of-ghouls";
    for (const [weapon, ordinal, dates, weekend] of [["Tonkkatt", "first", "May 2nd to May 5th, 2025", 1], ["Tak & Lug", "second", "May 9th to May 12th, 2025", 2]] as const) {
        const page = wikiSection(corpus, weapon, "Trivia");
        const quote = page?.wikitext.split("\n").find(line => line.includes("introduced in the Galleon of Ghouls [[Tactical Alert]]") && line.includes(dates)
            && line.includes(`The first completion of the ${ordinal} Alert awarded the main blueprint, attached to an inbox message`));
        if (!page || !quote) continue;
        const rawReward = `${weapon} Blueprint`;
        appendWikiOccurrence(out, { section: "GalleonOfGhoulsInbox", sourceId, sourceLabel: "Galleon of Ghouls", sourceLocation: "Galleon of Ghouls",
            stage: `Weekend ${weekend}`, sourceVariant: "First completion, inbox", rawReward, chance: 1, chanceSemantics: "deterministic",
            availability: "conditional", isEvent: true, primarySources: [wikiSource(page.page, page.locator, quote)],
        }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
    }
    const archive = wikiSection(corpus, "Tactical Alert/Archive", "Lead");
    const event = archive?.wikitext.match(/^\|alert = Galleon of Ghouls\n[\s\S]+?<section end="tacalert_alert_GalleonOfGhouls2025" \/>/m)?.[0];
    const award = event?.match(/^'''Completing the third alert:'''\n[\s\S]+?^:''Attached: \{\{Resource\|Orokin Catalyst\}\} & \{\{Resource\|Orokin Reactor\}\} & \[\[Stratos Emblem\]\]''$/m);
    const end = event?.match(/^! style="text-align:center;"\|2025-05-19$/m);
    if (archive && award && end) for (const rawReward of ["Orokin Catalyst", "Orokin Reactor"]) {
        appendWikiOccurrence(out, { section: "GalleonOfGhoulsInbox", sourceId, sourceLabel: "Galleon of Ghouls", sourceLocation: "Galleon of Ghouls",
            stage: "Weekend 3", sourceVariant: "First completion, inbox", rawReward, chance: 1, chanceSemantics: "deterministic",
            availability: "conditional", isEvent: true,
            primarySources: [wikiSource(archive.page, `${archive.locator}[tacalert_alert_GalleonOfGhouls2025]`, `${award[0]}\n${end[0]}`)],
        }, resolver.resolveLabel(rawReward, { preferredNamespace: "items", sourceKey: sourceId }).resolution);
    }
    const emblem = event?.match(/^\*Runs on three separate weekends\..+ Each rewards a \[\[Stratos Emblem\]\]\.$/m);
    if (archive && emblem && end) appendWikiOccurrence(out, { section: "GalleonOfGhoulsInbox", sourceId, sourceLabel: "Galleon of Ghouls",
        sourceLocation: "Galleon of Ghouls", stage: "Event access", sourceVariant: "Complete any weekend", rawReward: "Stratos Emblem",
        chance: 1, chanceSemantics: "deterministic", availability: "conditional", isEvent: true,
        primarySources: [wikiSource(archive.page, `${archive.locator}[tacalert_alert_GalleonOfGhouls2025]`, `${emblem[0]}\n${end[0]}`)],
    }, resolver.resolvePath("/Lotus/Upgrades/Skins/Clan/BountyHunterBadgeItem"));
    const skin = wikiSection(corpus, "Volatile Ogris Skin", "Acquisition > History");
    const gift = skin?.wikitext.split("\n").find(line => line === "*This skin was first obtained by logging in during the [[Galleon of Ghouls]] [[Tactical Alert]].");
    if (skin && gift) appendWikiOccurrence(out, { section: "GalleonOfGhoulsInbox", sourceId, sourceLabel: "Galleon of Ghouls", sourceLocation: "Galleon of Ghouls",
        stage: "Event access", sourceVariant: "Log in during a weekend Alert", rawReward: "Volatile Ogris Skin", chance: 1,
        chanceSemantics: "deterministic", availability: "conditional", isEvent: true, primarySources: [wikiSource(skin.page, skin.locator, gift)],
    }, resolver.resolveLabel("Volatile Ogris Skin", { preferredNamespace: "items" }).resolution);
}

function appendSteelEssencePayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    patches: PinnedPatchLogs | null, resolver: CatalogResolverContext): void {
    const source = wikiSection(corpus, "Steel Essence", "Acquisition");
    const rawReward = "Steel Essence";
    const resolution = resolver.resolvePath("/Lotus/Types/Items/MiscItems/SteelEssence");
    const common = { section: "SteelEssenceActivities", rawReward, chance: 1, chanceSemantics: "deterministic" as const };
    const steel = PR.ACTIVITY_STEEL_PATH;
    const duviri = PR.ACTIVITY_DUVIRI_STEEL_PATH;
    const perita = wikiSection(corpus, "The Perita Rebellion", "Rewards");
    const commandeered = perita?.wikitext.match(/^Commandeered Primes \(excluding the Vanguard\)[^\n]*are guaranteed to drop a Tektolyst \[\[Arcane Enhancement\]\] and (\d+) \{\{Resource\|Steel Essence\}\}\./m);
    if (perita && commandeered) appendWikiOccurrence(out, { ...common, sourceId: "data:activity/steel-path/perita-commandeered",
        sourceLabel: "Commandeered Prime Warframes", sourceLocation: "Commandeered Prime Warframes",
        stage: "Defeat a non-boss Commandeered Prime in Steel Path Perita", quantity: Number(commandeered[1]), availability: "current",
        prerequisiteIds: [steel, PR.THE_OLD_PEACE], primarySources: [wikiSource(perita.page, perita.locator, commandeered[0])],
    }, resolution);
    if (source) {
        const rows = source.wikitext.split("\n");
        const activities = [
            ["abyssal-zone", "Steel Path Abyssal Zone", "Complete the Abyssal Zone", /^(\d+) is awarded for clearing the \[\[Abyssal Zone\]\] on Steel Path\.$/, [steel, PR.ACTIVITY_ABYSSAL_ZONE]],
            ["fragmented-one", "The Fragmented One", "Defeat the Steel Path hardmode boss", /^(\d+) is awarded for beating \[\[The Fragmented One\]\] on Steel Path\.$/, [steel]],
            ["incursions", "Steel Path Incursions", "Complete an active Incursion", /^Every day, six Steel Path Incursion \[\[Alert\]\]s are available\. Each rewards (\d+) Steel Essence upon completion, to a total of \d+ Steel Essence per day\.$/, [steel], "Daily Incursions", "rotating"],
            ["orowyrm", "Steel Path Orowyrm", "Defeat the Orowyrm and open its chest", /^(\d+) are awarded upon opening the chest for defeating an \[\[Orowyrm\]\] on Steel Path\.\s*$/, [duviri]],
            ["undercroft", "Steel Path Duviri Undercroft portals", "Complete an extra Undercroft portal, up to three per run", /^(\d+) are awarded for each extra \[\[Undercroft\]\] portal completed in Steel Path \[\[Duviri\]\] Experience, a max of 6 per run\.$/, [duviri]],
            ["planet-completion", "Steel Path planet completion", "First completion of all eligible nodes on a planet", /^(\d+) are awarded upon fully clearing all of a planet's mission nodes\./, [steel], undefined, "unknown"],
            ["void-fissures", "Steel Path Void Fissures", "Open a Void Relic", /^(\d+) is rewarded upon opening a \[\[Void Relic\]\] in a Steel Path \[\[Void Fissure\]\] mission\.$/, [steel]],
        ] as const;
        for (const [slug, sourceLocation, stage, rule, prerequisiteIds, availabilityWindow, availability = "current"] of activities) {
            const line = rows.find(line => line.startsWith("**") && rule.test(line.slice(2)));
            const quantity = line && Number(rule.exec(line.slice(2))?.[1]);
            if (line && quantity) appendWikiOccurrence(out, { ...common, sourceId: `data:activity/steel-path/${slug}`, sourceLabel: sourceLocation,
                sourceLocation, stage, quantity, availability, availabilityWindow, prerequisiteIds,
                primarySources: [wikiSource(source.page, source.locator, line)],
            }, resolution);
        }
    }
    const railjack = wikiSection(corpus, "The Steel Path", "Patch History");
    const railjackRule = railjack?.wikitext.match(/^\*Steel Path Railjack missions now reward (\d+) Steel Essence upon mission completion\.$/m);
    if (railjack && railjackRule) appendWikiOccurrence(out, { ...common, sourceId: "data:activity/steel-path/railjack",
        sourceLabel: "Steel Path Railjack missions", sourceLocation: "Steel Path Railjack missions", stage: "Complete a Steel Path Railjack mission",
        quantity: Number(railjackRule[1]), availability: "current", prerequisiteIds: [steel, PR.RISING_TIDE],
        primarySources: [wikiSource(railjack.page, railjack.locator, railjackRule[0])],
    }, resolution);
    if (!patches) return;
    const additions = [
        ["deepmines", "Steel Path Deepmines bounties", "Complete a Deepmines bounty", "The Vallis Undermind: Hotfix 40.0.2", "40-0-2",
            /^Steel Path Deepmines Bounties now reward (\d+) Steel Essence upon completion!$/m, [steel]],
        ["fornax-bounties", "Steel Path Fornax bounties", "Complete a Steel Path Fornax bounty", "Update 45: Tau", "45-0-0",
            /The following rewards are guaranteed upon completing a Bounty \(from any hub\):\nFornax Alliance Standing\n[^\n]+\nSteel Path specific:[ \u00a0]*\nOne of the new Fornax Arcanes[^\n]*\n(?:[^\n]+\n){4}(\d+) Steel Essence(?=\n)/, [steel, PR.TAU_QUEST]],
        ["perita-completion", "Steel Path Perita Rebellion", "Complete a Perita Rebellion mission", "Update 41: The Old Peace", "41-0-0",
            /In addition to the listed rewards, players will receive (\d+) Steel Essence after completing any Steel Path mission in The Perita Rebellion\./, [steel, PR.THE_OLD_PEACE]],
    ] as const;
    for (const [slug, sourceLocation, stage, name, version, rule, prerequisiteIds] of additions) {
        const patch = patches.patchLogs.find(patch => patch.name === name && patch.url?.startsWith("https://forums.warframe.com/topic/"));
        const match = patch && [patch.additions, patch.changes, patch.fixes].map(text => rule.exec(text ?? "")).find(Boolean);
        if (patch?.url && match) appendWikiOccurrence(out, { ...common, sourceId: `data:activity/steel-path/${slug}`, sourceLabel: sourceLocation,
            sourceLocation, stage, quantity: Number(match[1]), availability: "current", prerequisiteIds,
            patchSource: { url: patch.url, revision: `patch-notes/pc/${version}`, sha256: patches.sha256, locator: `${name}#${sourceLocation}`, excerpt: match[0] },
        }, resolution);
    }
}

function appendEarthPlantPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    patches: PinnedPatchLogs | null, exportResources: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>,
    resolver: CatalogResolverContext): void {
    const forest = wikiSection(corpus, "Grineer Forest", "Patch History");
    const cycle = forest?.wikitext.split("\n").find(line => line.includes("Grineer Forest nodes now use the day/night Plains of Eidolon/Cetus cycle"));
    const patch = patches?.patchLogs.find(patch => patch.name === "Update 39: Isleweaver" && patch.url?.startsWith("https://forums.warframe.com/topic/"));
    const collect = patch?.changes?.match(/^Now, plants like Moonlight Dragonlily and Ruk’s Claw will have a “Hold to Collect” context action to pick them up in-mission\.[ \u00a0]*\nOxylus’ Botanist Precept has been changed to automatically pick any plants within[^\n]+$/m);
    if (!forest || !cycle || !patch?.url || !patches || !collect) return;
    const patchSource = { url: patch.url, revision: "patch-notes/pc/39-0-0", sha256: patches.sha256,
        locator: "Update 39: Isleweaver#Plant Extract gathering", excerpt: collect[0] };
    const missionModule = corpus?.getLuaModule("warframe_wiki", MISSIONS_DATA_PAGE);
    const missions = isPinnedWikiObservation(missionModule, MISSIONS_DATA_PAGE)
        ? corpus?.getParsedLuaModule<WikiMissionData>("warframe_wiki", MISSIONS_DATA_PAGE)?.MissionDetails : undefined;
    for (const [rawReward, tileset, regions] of [
        ["Ruk's Claw", "Grineer Settlement", ["Mars"]], ["Vestan Moss", "Grineer Asteroid", ["Mercury", "Sedna", "Saturn"]],
        ["Frostleaf", "Corpus Outpost", ["Neptune", "Pluto", "Venus"]], ["Dusklight Sarracenia", "Grineer Shipyard", ["Ceres"]],
        ["Lunar Pitcher", "Orokin Moon", ["Lua"]],
    ] as const) {
        const plant = wikiSection(corpus, rawReward, "Lead");
        const line = plant?.wikitext.split("\n").find(row => row.includes("found only") && row.includes(`[[${tileset}]]`));
        const identities = Object.keys(exportResources).filter(path => path.startsWith("/Lotus/Types/Items/Plants/")
            && resolveDictString(exportResources[path]?.name, dict) === rawReward);
        if (!plant || !line || identities.length !== 1) continue;
        const [path] = identities as [string];
        for (const region of regions) {
            const membership = missions?.find(row => row.Planet === region && row.Tileset === tileset && row.IsTracked && !row.IsArchwing && !row.IsRailjack);
            const regionRef = !line.includes(`[[${region}]]`) && membership && isPinnedWikiObservation(missionModule, MISSIONS_DATA_PAGE)
                ? wikiSource(missionModule, `${MISSIONS_DATA_PAGE}#MissionDetails[${membership.InternalName}]`,
                    JSON.stringify({ Name: membership.Name, Planet: membership.Planet, Tileset: membership.Tileset })) : undefined;
            if (!line.includes(`[[${region}]]`) && !regionRef) continue;
            const gate = readRegionAccess(corpus, region)?.gate;
            appendWikiOccurrence(out, { section: "LandscapePlantPickups", sourceId: dataSourceId(["plant", tileset, rawReward]),
                sourceLabel: `${region}, ${tileset}`, sourceLocation: `${region}, ${tileset}`,
                stage: "Hold to collect the plant. Oxylus with Botanist can collect automatically.", rawReward, unwrappedPath: path,
                chance: 1, chanceSemantics: "deterministic", availability: "current", prerequisiteIds: gate ? [gate] : [], patchSource,
                exportLocator: `ExportResources.json#${path}.name`, primarySources: [wikiSource(plant.page, plant.locator, line), ...(regionRef ? [regionRef] : [])],
            }, resolver.resolvePath(path));
        }
    }
    for (const [path, item] of Object.entries(exportResources)) {
        const rawReward = resolveDictString(item.name, dict);
        const plantType = rawReward?.match(/^(Sunlight|Moonlight) (?:Threshcone|Jadeleaf|Dragonlily)$/)?.[1];
        if (!plantType || !rawReward) continue;
        const plant = wikiSection(corpus, rawReward, "Lead");
        const time = plantType === "Sunlight" ? "daytime" : "nighttime";
        const line = plant?.wikitext.split("\n").find(line => line.includes("[[Plant]]s found only in [[Earth]]'s [[Grineer Forest]]s")
            && (line.includes(`during ${time}`) || line.includes(`during the ${time}`)));
        if (!plant || !line) continue;
        appendWikiOccurrence(out, { section: "EarthForestPlants", sourceId: "data:plant/earth/grineer-forest", sourceLabel: "Grineer Forest, Earth",
            sourceLocation: "Earth, Grineer Forest", stage: "Hold to collect the plant. Oxylus with Botanist can collect automatically.",
            availability: "rotating", availabilityWindow: `${time === "daytime" ? "Daytime" : "Nighttime"} in the Plains of Eidolon/Cetus cycle`,
            rawReward, unwrappedPath: path, chance: 1, chanceSemantics: "deterministic", patchSource, exportLocator: `ExportResources.json#${path}.name`,
            primarySources: [wikiSource(plant.page, plant.locator, line), wikiSource(forest.page, forest.locator, cycle)],
        }, resolver.resolvePath(path));
    }
}

function appendEidolonHuntPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null, resolver: CatalogResolverContext): void {
    const teralyst = wikiSection(corpus, "Eidolon Teralyst", "Lead");
    const window = teralyst?.wikitext.split("\n").find(line => line.includes("can be found aimlessly roaming around the [[Plains of Eidolon]] at night"));
    if (!teralyst || !window) return;
    const sourceLocation = "Plains of Eidolon";
    const sourceLabel = "Nighttime Eidolon hunts";
    const common = { section: "EidolonHuntPayouts", sourceLabel, sourceLocation,
        availabilityWindow: "Nighttime on Plains of Eidolon", availability: "rotating" as const, prerequisiteIds: [PR.HUB_CETUS],
        chance: 1, chanceSemantics: "deterministic" as const };
    const night = wikiSource(teralyst.page, teralyst.locator, window);
    const definitions = [
        ["Eidolon Shard", "data:eidolon/hunts", "Defeat or capture the Eidolon",
            /will drop one, three, and five Eidolon Shards respectively regardless of whether they are killed or captured\./,
            "1 Teralyst / 3 Gantulyst / 5 Hydrolyst", 1, 5],
        ["Brilliant Eidolon Shard", "data:eidolon/hunts", "Capture the Eidolon with charged Lures",
            /Teralyst\]\]s and \[\[Eidolon Gantulyst\]\]s will drop one Brilliant Eidolon Shard when captured[^\n]+\n[\s\S]*?Eidolon Hydrolyst\]\]s will drop two Brilliant Eidolon Shards when captured[^\n]+/,
            "1 Teralyst / 1 Gantulyst / 2 Hydrolyst", 1, 2],
        ["Radiant Eidolon Shard", "data:eidolon/tridolon", "Capture Gantulyst or Hydrolyst with charged Lures",
            /will drop one Radiant Shard while \[\[Eidolon Hydrolyst\]\]s will drop two Radiant Shards if they are captured with charged \[\[Eidolon Lure\]\]s/,
            "1 Gantulyst / 2 Hydrolyst", 1, 2],
        ["Riven Transmuter", "data:eidolon/tridolon", "Capture the Hydrolyst",
            /Two transmuters are guaranteed to drop upon capturing an \{\{E\|Eidolon Hydrolyst\}\}[^\n]+Killing the Hydrolyst will not drop Riven transmuters\./,
            undefined, 2, 2],
    ] as const;
    for (const [rawReward, sourceId, stage, rule, sourceVariant, quantity, quantityMax] of definitions) {
        const source = wikiSection(corpus, rawReward, "Acquisition");
        const quote = source?.wikitext.match(rule);
        if (!source || !quote) continue;
        appendWikiOccurrence(out, { ...common, sourceId, stage, sourceVariant, rawReward, quantity, quantityMax,
            primarySources: [wikiSource(source.page, source.locator, quote[0]), night],
        }, resolver.resolveLabel(rawReward, { preferredNamespace: "items" }).resolution);
    }
    const sentientCores = wikiSection(corpus, "Sentient Core", "Lead");
    const flawless = sentientCores?.wikitext.match(/A \{\{Resource\|Flawless Sentient Core\}\} is dropped upon successfully capturing \(not defeating\) an Eidolon through having them '''fully''' tethered by allied \{\{E\|Eidolon Lure\|Eidolon Lures\}\}/);
    if (sentientCores && flawless) appendWikiOccurrence(out, { ...common, sourceId: "data:eidolon/tridolon",
        stage: "Capture the Eidolon with charged Lures", rawReward: "Flawless Sentient Core", unknownQuantity: true,
        primarySources: [wikiSource(sentientCores.page, sentientCores.locator, flawless[0]), night],
    }, resolver.resolvePath("/Lotus/Types/Gameplay/Eidolon/Resources/QuillsRareDogTag"));
}

/** These are internal feeding balances, not drops from a named enemy or mission. */
function appendHelminthSecretions(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    exportResources: Readonly<Record<string, PublicExportMarketRecord>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const secretions = wikiSection(corpus, "Helminth", "Secretions");
    const conversion = secretions?.wikitext.split("\n").find(line => line.includes("converted into specific '''Secretions'''"));
    if (!secretions || !conversion) return;
    const rows = secretions.wikitext.split("\n");
    for (const [path, item] of Object.entries(exportResources)) {
        if (!path.startsWith("/Lotus/Types/Items/InfestedFoundry/Helminth")) continue;
        const rawReward = resolveDictString(item.name, dict);
        if (!rawReward) continue;
        const row = rows.find(line => line.startsWith(`! {{Anchor|${rawReward}}}`) && line.endsWith(`{{Resource|${rawReward}|icon=no}}`));
        if (!row) continue;
        appendWikiOccurrence(out, { section: "HelminthSecretions", sourceId: "data:system/helminth", sourceLabel: "Helminth feeding",
            rawReward, unwrappedPath: path, chance: null, chanceSemantics: "independent_roll", unknownQuantity: true,
            availability: "current", prerequisiteIds: [PR.SEGMENT_HELMINTH], exportLocator: `ExportResources.json#${path}.name`,
            primarySources: [wikiSource(secretions.page, secretions.locator, `${conversion}\n${row}`)],
        }, resolver.resolvePath(path));
    }
}

function appendSyndicateRelicPackAya(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    syndicates: Readonly<Record<string, ExportSyndicateEntry>>, dict: Readonly<Record<string, string>>, resolver: CatalogResolverContext): void {
    const source = wikiSection(corpus, "Aya", "Acquisition");
    const shop = wikiSection(corpus, "Relic Pack", "Acquisition > Three slot pack");
    const payout = source?.wikitext.split("\n").find(line => line.includes("occasionally appears as a [[Relic Pack]] reward"));
    const price = shop?.wikitext.match(/^\* Purchased for ([\d,]+) \{\{Resource\|Standing\}\} with the following \[\[Syndicates\]\]:$/m);
    if (!source || !shop || !payout || !price) return;
    const rawReward = "Aya";
    const resolution = resolver.resolvePath("/Lotus/Types/Items/MiscItems/SchismKey");
    const standing = Number(price[1]!.replaceAll(",", ""));
    const shopRows = shop.wikitext.split("\n");
    for (const [tag, syndicate] of Object.entries(syndicates)) {
        const id = SYNDICATE_TAG_TO_ID[tag];
        if (!id || !FACTION_SYNDICATE_KEYS[id]) continue;
        const name = resolveDictString(syndicate.name, dict);
        const faction = name && shopRows.find(line => line === `**{{Faction|${name}}}, at Rank 2`);
        const exportOffer = syndicate.favours?.findIndex(row => row.standingCost === standing && row.requiredLevel === 2
            && row.creditsCost === 0 && row.storeItem === "/Lotus/StoreItems/Types/BoosterPacks/RandomSyndicateProjectionPack") ?? -1;
        if (!name || !faction || exportOffer < 0) continue;
        appendWikiOccurrence(out, { section: "SyndicateRelicPackAya", sourceId: dataSourceId(["vendor", "syndicate", name]),
            sourceLabel: name, sourceVariant: "Syndicate Relic Pack", rawReward, chance: null, chanceSemantics: "table_slot",
            unknownQuantity: true, availability: "current", rankRequired: 2, exportLocator: `ExportSyndicates.json#${tag}.favours[${exportOffer}]`,
            costs: [{ kind: "standing", currencyOrItemId: `currency:standing/${slugToken(name)}`, rawLabel: `${name} Standing`, amount: standing, consumed: true }],
            primarySources: [wikiSource(source.page, source.locator, payout), wikiSource(shop.page, shop.locator, `${price[0]}\n${faction}`)],
        }, resolution);
    }
}

function appendDeepminesHarvestPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null, resolver: CatalogResolverContext): void {
    const harvest = wikiSection(corpus, "Deepmines", "Features > Mushroom Harvest");
    const deepmines = wikiSection(corpus, "Deepmines", "Lead");
    const gather = harvest?.wikitext.split("\n").find(line => line.startsWith("*Mushrooms can be harvested to provide both a buff and an acquired resource."));
    const access = deepmines?.wikitext.split("\n").find(line => line.includes("Bounties]] from {{Faction|Nightcap}} in [[Fortuna]], which requires completion of [[The New War]]."));
    const module = corpus?.getLuaModule("warframe_wiki", RESOURCES_DATA_PAGE);
    if (!deepmines || !harvest || !gather || !access || !isPinnedWikiObservation(module, RESOURCES_DATA_PAGE)) return;
    const data = corpus?.getParsedLuaModule<{ Resources?: Record<string, { InternalName?: string; Description?: string; Type?: string; Name?: string }> }>(
        "warframe_wiki", RESOURCES_DATA_PAGE)?.Resources;
    const harvestRows = harvest.wikitext.split("\n");
    for (const [rawReward, item] of Object.entries(data ?? {})) {
        if (item.Type !== "Resource" || item.Name !== rawReward || !item.InternalName?.startsWith("/Lotus/Types/Items/MushroomJournal/")
            || !/Location: Deepmines Bounties on Venus$/.test(item.Description ?? "")) continue;
        const cell = harvestRows.find(line => line.includes(`{{Resource|${rawReward}}}`));
        if (!cell) continue;
        appendWikiOccurrence(out, { section: "DeepminesMushroomPayouts", sourceId: "data:activity/souterrains/bounties", sourceLabel: "Deepmines bounties",
            rawReward, unwrappedPath: item.InternalName, chance: null, chanceSemantics: "independent_roll", unknownQuantity: true, availability: "current",
            prerequisiteIds: [PR.HUB_FORTUNA, PR.NEW_WAR], primarySources: [wikiSource(module, `${RESOURCES_DATA_PAGE}#Resources[${rawReward}]`, `${rawReward}\n${item.Description}`),
                wikiSource(harvest.page, harvest.locator, `${gather}\n${cell}`), wikiSource(deepmines.page, deepmines.locator, access)],
        }, resolver.resolvePath(item.InternalName));
    }
}

function appendAdversaryBonusPayouts(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext): void {
    const ultimatum = wikiSection(corpus, "Requiem Ultimatum", "Acquisition");
    const drop = ultimatum?.wikitext.match(/^A Requiem Ultimatum has a (\d+)% chance to drop upon converting or vanquishing a \[\[Kuva Lich\]\] or \[\[Sisters of Parvos\|Sister of Parvos\]\]\. It will only drop for their Progenitor player\./m);
    if (ultimatum && drop) {
        const proof = wikiSource(ultimatum.page, ultimatum.locator, drop[0]);
        for (const [sourceId, sourceLabel, gate] of [["data:lich/kuva", "Kuva Lich", PR.ACTIVITY_KUVA_LICH],
            ["data:lich/tenet", "Sisters of Parvos", PR.ACTIVITY_SISTER_PARVOS]] as const) {
            appendWikiOccurrence(out, { section: "AdversaryBonusPayouts", sourceId, sourceLabel,
                rawReward: "Requiem Ultimatum", stage: "Convert or vanquish your own Adversary", chance: Number(drop[1]) / 100,
                chanceSemantics: "independent_roll", prerequisiteIds: [gate], primarySources: [proof],
            }, resolver.resolvePath("/Lotus/Types/Restoratives/Consumable/NemesisBait"));
        }
    }
    const cells = wikiSection(corpus, "Live Heartcell", "Drop Locations");
    const vanquish = cells?.wikitext.match(/^\*(\d+)-(\d+) are earned from vanquishing a \[\[Technocyte Coda\]\]\.$/m);
    if (!cells || !vanquish) return;
    appendWikiOccurrence(out, { section: "AdversaryBonusPayouts", sourceId: "data:lich/infested-coda", sourceLabel: "Technocyte Coda",
        stage: "Vanquish the Technocyte Coda", rawReward: "Live Heartcell", quantity: Number(vanquish[1]), quantityMax: Number(vanquish[2]),
        chance: 1, chanceSemantics: "deterministic", prerequisiteIds: [PR.ACTIVITY_TECHNOCYTE_CODA],
        primarySources: [wikiSource(cells.page, cells.locator, vanquish[0])],
    }, resolver.resolvePath("/Lotus/Types/Items/MiscItems/CodaWeaponBucks"));
}

function appendPeritaVendorBlueprints(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: CatalogResolverContext) {
    const neressh = wikiSection(corpus, "Chief Neressh", "Offerings");
    const perita = wikiSection(corpus, "Perita", "Lead");
    const access = perita?.wikitext.split("\n").find(line => line.includes("Access to present-day Perita requires completion of the [[Tau (Quest)|Tau]] quest."));
    if (!neressh || !perita || !access) return;
    const sourceId = "data:vendor/tau/chief-neressh";
    const gate = wikiSource(perita.page, perita.locator, access);
    for (const [line, item, price, rank] of neressh.wikitext.matchAll(/^\{\{SynOfferBox\|[^|]+\|[^|]+\|([^|]+)\|([\d,]+)\|Rank ([1-5]): [^|]+\|blueprint=1\}\}$/gm)) {
        const rawReward = `${item} Blueprint`;
        const { resolution } = resolver.resolveLabel(rawReward, { preferredNamespace: "items", sourceKey: sourceId });
        if (!resolution.canonicalId?.startsWith("items:/Lotus/Types/Recipes/")) continue;
        appendWikiOccurrence(out, { section: "CleavingGlaiveBlueprintOffers", sourceId, sourceLabel: "Chief Neressh, Cleaving Glaive",
            rawReward, chance: 1, chanceSemantics: "vendor_offer",
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/cleaving-glaive", rawLabel: "Cleaving Glaive Standing",
                amount: Number(price!.replaceAll(",", "")), consumed: true }],
            prerequisiteIds: [PR.TAU_QUEST, `syndicate_cleaving_glaive_rank${rank}`], primarySources: [wikiSource(neressh.page, neressh.locator, line), gate],
        }, resolution);
    }
}

export function appendTauVendorOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">): void {
    const fornax = wikiSection(corpus, "Fornax", "Lead");
    const perita = wikiSection(corpus, "Perita", "Lead");
    const access = fornax?.wikitext.split("\n").find(line => line === "Access to Fornax requires completion of the [[Tau (Quest)|Tau]] quest.");
    const peritaAccess = perita?.wikitext.split("\n").find(line => line.includes("Access to present-day Perita requires completion of the [[Tau (Quest)|Tau]] quest."));
    const bryskoParts = access ? readFornaxBlueprintIdentities(corpus, resolver) : undefined;
    for (const [vendor, location, faction, gate] of [
        ["Vyathan", "Manifold 90-BF", "Fornax Alliance", fornax && access && wikiSource(fornax.page, fornax.locator, access)],
        ["Takkatamma", "Lastbloom Lounge", "Fornax Alliance", fornax && access && wikiSource(fornax.page, fornax.locator, access)],
        ["Catulast", "World-Seeder Oasis", "Cleaving Glaive", perita && peritaAccess && wikiSource(perita.page, perita.locator, peritaAccess)],
    ] as const) {
        const stock = wikiSection(corpus, vendor, "Offerings");
        if (!stock || !gate) continue;
        const factionKey = slugToken(faction);
        for (const [line, rawReward, price, rank] of stock.wikitext.matchAll(/^\{\{SynOfferBox\|[^|]+\|[^|]+\|([^|]+)\|([\d,]+)\|(?:Rank ([1-5]): [^|}]+)?\}\}$/gm)) {
            const isArcane = vendor === "Catulast" && !/ (?:Relic|Honoria)$/.test(rawReward!);
            const sourceId = vendor === "Catulast" ? `data:vendor/tau/catulast/${isArcane ? "arcanes" : "offerings"}` : dataSourceId(["vendor", "tau", vendor]);
            const bryskoPart = vendor === "Takkatamma" && /^Brysko (?:Chassis|Neuroptics|Systems) Blueprint$/.test(rawReward!);
            const part = bryskoPart ? bryskoParts?.get(rawReward!) : undefined;
            if (bryskoPart && !part) continue;
            const resolution = part?.resolution ?? resolver.resolveLabel(rawReward!, { sourceKey: sourceId }).resolution;
            appendWikiOccurrence(out, { section: "TauStandingOffers", sourceId, sourceLabel: vendor, sourceLocation: location,
                rawReward: rawReward!, chance: 1, chanceSemantics: "vendor_offer", availability: "current", costsDisposition: "known",
                costs: [{ kind: "standing", currencyOrItemId: `currency:standing/${factionKey}`, rawLabel: `${faction} Standing`,
                    amount: Number(price!.replaceAll(",", "")), consumed: true }],
                prerequisiteIds: rank ? [PR.TAU_QUEST, `syndicate_${factionKey.replaceAll("-", "_")}_rank${rank}`] : [PR.TAU_QUEST],
                primarySources: [wikiSource(stock.page, stock.locator, line), gate, ...(part?.refs ?? [])],
            }, resolution);
        }
    }
    const aya = wikiSection(corpus, "Catulast", "Offerings > Trade for Aya");
    const cadence = aya?.wikitext.split("\n").find(line => line.includes("purchase packs of {{Resource|Aya}}, which [[Reset|refresh]] weekly"));
    const limit = wikiSection(corpus, "Aya", "Acquisition");
    const once = limit?.wikitext.split("\n").find(line => line.includes("Each bundle can only be purchased once per week."));
    if (aya && cadence && limit && once && perita && peritaAccess) {
        const reward = resolver.resolveLabel("Aya", { preferredNamespace: "items" }).resolution;
        const bound = wikiSource(limit.page, limit.locator, once);
        const gate = wikiSource(perita.page, perita.locator, peritaAccess);
        for (const [line, quantity, price] of aya.wikitext.matchAll(/^\{\{OfferingsBox\|[^|]+\|Aya\|(\d+) Aya\|Distilled Lashali\|(\d+)\}\}$/gm)) {
            const cost = parsedItemCost(resolver, "Distilled Lashali", Number(price));
            if (!cost) continue;
            appendWikiOccurrence(out, { section: "CatulastAyaOffers", sourceId: "data:vendor/tau/catulast/aya", sourceLabel: "Catulast",
                sourceLocation: "World-Seeder Oasis", rawReward: "Aya", quantity: Number(quantity), chance: 1, chanceSemantics: "vendor_offer",
                availability: "current", availabilityWindow: "Once per bundle per week", prerequisiteIds: [PR.TAU_QUEST],
                costsDisposition: "known", costs: [cost], primarySources: [wikiSource(aya.page, aya.locator, `${cadence}\n${line}`), bound, gate],
            }, reward);
        }
    }
    const helamek = wikiSection(corpus, "Helamek", "Offerings");
    if (!fornax || !access || !helamek) return;
    const gate = wikiSource(fornax.page, fornax.locator, access);
    for (const [line, linked, reward, price] of helamek.wikitext.matchAll(/^.+?\.png\|(?:\[\[(?:[^\]|]+\|)?([^\]]+)\]\]|([^<|]+))<br>'''\{\{Resource\|Chips\|([\d,]+)\}\}'''$/gm)) {
        const rawReward = (linked ?? reward)!.trim();
        const cost = parsedItemCost(resolver, "Chips", Number(price!.replaceAll(",", "")));
        if (!cost) continue;
        const { resolution } = resolver.resolveLabel(rawReward, { preferredNamespace: "items" });
        appendWikiOccurrence(out, { section: "HelamekChipsOffers", sourceId: "data:vendor/tau/helamek", sourceLabel: "Helamek",
            sourceLocation: "Elder Rustgarden", rawReward, chance: 1, chanceSemantics: "vendor_offer", availability: "current",
            costsDisposition: "known", costs: [cost], prerequisiteIds: [PR.TAU_QUEST], primarySources: [wikiSource(helamek.page, helamek.locator, line), gate],
        }, resolution);
    }
}

function appendMelicaWeaponOffers(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null, resolver: CatalogResolverContext): void {
    const sourceId = "data:vendor/zariman/cephalon-melica";
    const narin = wikiSection(corpus, "Narin/Main", "Lead");
    const narinOffers = narin?.wikitext.match(/^Alternatively, they can be purchased from \[\[Cephalon Melica\]\] on \[\[Yuvan Peak\]\], or near the entrance of the \[\[Chrysalith\]\], for \{\{Resource\|Entropic Kuva\}\}, .+, (\d+) for the each component blueprint and (\d+) for the warframe blueprint, (\d+) in total\. Access to \[\[Cephalon Melica\]\]'s wares requires the completion of \[\[Angels of the Zariman\]\] and \[\[Whispers in the Walls\]\]\./m);
    const prerequisiteIds = [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL];
    const storefront = { sourceId, sourceLabel: "Cephalon Melica", sourceLocation: "Yuvan Peak, Earth or Chrysalith, Zariman Ten Zero",
        chance: 1, chanceSemantics: "vendor_offer" as const, availability: "current" as const, costsDisposition: "known" as const };
    const gate = narin && narinOffers ? wikiSource(narin.page, narin.locator, narinOffers[0]) : undefined;
    if (gate && Number(narinOffers![1]) * 3 + Number(narinOffers![2]) === Number(narinOffers![3])) {
        for (const part of ["", " Chassis", " Neuroptics", " Systems"]) {
            const rawReward = `Narin${part} Blueprint`;
            const cost = parsedItemCost(resolver, "Entropic Kuva", Number(narinOffers![part ? 1 : 2]));
            if (cost) appendWikiOccurrence(out, { ...storefront, section: "MelicaNarinOffers", rawReward, costs: [cost], prerequisiteIds,
                primarySources: [gate],
            }, resolver.resolveLabel(rawReward, { sourceKey: sourceId, preferredNamespace: "items" }).resolution);
        }
    }
    for (const item of ["Aksondol", "Nunchasa"]) {
        const acquisition = wikiSection(corpus, item, "Acquisition");
        const route = acquisition?.wikitext.split("\n").find(line => line.startsWith(`${item}'s blueprints can be purchased from [[Cephalon Melica]] on [[Yuvan Peak]], [[Earth]], or the [[Chrysalith]], [[Zariman Ten Zero]], for {{Resource|Entropic Kuva}}`));
        const price = acquisition?.wikitext.split("\n").find(line => line.startsWith("The main blueprint costs {{Resource|Entropic Kuva|"));
        if (!acquisition || !route || !price) continue;
        const match = item === "Aksondol"
            ? /^The main blueprint costs \{\{Resource\|Entropic Kuva\|(\d+)\}\}, while the barrel and receiver blueprints cost \{\{Resource\|Entropic Kuva\|(\d+)\}\} each and the link blueprint costs \{\{Resource\|Entropic Kuva\|(\d+)\}\},/.exec(price)
            : /^The main blueprint costs \{\{Resource\|Entropic Kuva\|(\d+)\}\}, while the limb, grip, and string blueprints cost \{\{Resource\|Entropic Kuva\|(\d+)\}\} each, requiring \{\{Resource\|Entropic Kuva\|(\d+)\}\} total\.$/.exec(price);
        if (!match || (item === "Nunchasa" && Number(match[1]) + 4 * Number(match[2]) !== Number(match[3]))) continue;
        const parts = item === "Aksondol" ? [["Barrel", match[2]], ["Receiver", match[2]], ["Link", match[3]]]
            : [["Lower Limb", match[2]], ["Upper Limb", match[2]], ["Grip", match[2]], ["String", match[2]]];
        const proof = wikiSource(acquisition.page, acquisition.locator, `${route}\n${price}`);
        for (const [part, amount] of [["", match[1]], ...parts]) {
            const rawReward = `${item}${part ? ` ${part}` : ""} Blueprint`;
            const cost = parsedItemCost(resolver, "Entropic Kuva", Number(amount));
            if (!cost) continue;
            const { resolution } = resolver.resolveLabel(rawReward, { sourceKey: sourceId, preferredNamespace: "items" });
            appendWikiOccurrence(out, { ...storefront, section: "MelicaWeaponOffers", rawReward, costs: [cost],
                ...(gate ? { prerequisiteIds } : {}), primarySources: [proof, ...(gate ? [gate] : [])],
            }, resolution);
        }
    }
}

/** Staged and end-of-quest grants must identify the item actually received, not a later Foundry output. */
function appendQuestSpecialRewards(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">): void {
    const questRewards = [
        { quest: "The Hex (Quest)", heading: "Walkthrough > Conclusion", form: /\{\{M\|Magnetic Might\}\}/, label: "Magnetic Might",
            stage: "Quest Completion Inbox Reward", path: "/Lotus/Upgrades/Mods/Pistol/DualStat/MagneticCritDamagePistolMod" },
        { quest: "Whispers in the Walls", heading: "Walkthrough > Conclusion", form: /a \[\[Orbiter Segments#Melee Upgrade Segment\|Melee Upgrade Segment\]\] to unlock Exilus slots for Melee weapons/,
            label: "Melee Upgrade Segment", stage: "Quest Completion Inbox Reward", path: "/Lotus/Types/Items/ShipFeatureItems/ArsenalMeleeFeatureItem" },
        { quest: "Whispers in the Walls", heading: "Walkthrough > Conclusion", form: /\{\{M\|Mentor's Legacy\}\}/, label: "Mentor's Legacy",
            stage: "Quest Completion Inbox Reward", path: "/Lotus/Upgrades/EmpoweredHeavyMelee/TennokaiBaseMod" },
        { quest: "Jade Shadows: Constellations", heading: "Walkthrough > Conclusion", form: /\{\{M\|Kinbound Hornet Strike\}\}/, label: "Kinbound Hornet Strike",
            stage: "Quest Completion Reward", path: "/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModA" },
        { quest: "Jade Shadows: Constellations", heading: "Walkthrough > Conclusion", form: /\{\{M\|Kinbound Gunslinger\}\}/, label: "Kinbound Gunslinger",
            stage: "Quest Completion Reward", path: "/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModB" },
        { quest: "The Old Peace", heading: "Walkthrough > Retribution", form: /^The quest concludes with an inbox message from the Lotus, which awards the \{\{WF\|Uriel\}\} main blueprint,/,
            label: "Uriel Blueprint", stage: "Quest completion inbox", path: "/Lotus/Types/Recipes/WarframeRecipes/UrielBlueprint", prerequisiteIds: [PR.THE_LOTUS_EATERS] },
        { quest: "The Deadlock Protocol", heading: "Lead", form: /^\|reward\s*=.*<br>Granum Void \[\[Captura\]\] Scene<br>/,
            label: "Granum Void Scene", stage: "Quest completion", path: "/Lotus/Types/Items/MiscItems/PhotoboothTilePurgatory" },
        { quest: "Howl of the Kubrow", heading: "Walkthrough > Defend your Kubrow in combat: Gaia, Earth",
            form: /On completion of the mission, a \[\[Taichen Kubrow Collar\]\] cosmetic and \{\{M\|Balanced Posture\}\} mod is rewarded, completing the quest\./,
            label: "Balanced Posture", stage: "Defend your Kubrow in combat", path: "/Lotus/Types/Friendly/Pets/BeastWeapons/Stances/BeastNeutralStance" },
        { quest: "The New Strange", heading: "Walkthrough > Paying with Synthesis: Mars", form: /give the player a blueprint for a '''Scorched Beacon'''/,
            label: "Scorched Beacon Blueprint", stage: "Paying with Synthesis", path: "/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconABlueprint" },
        { quest: "The New Strange", heading: "Walkthrough > Investigate the source of the transmission: Morax, Europa", form: /granting the blueprint for another '''Chroma Signal''' upon completion/,
            label: "Chroma Signal Blueprint", stage: "Morax, Europa", path: "/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconBBlueprint" },
        { quest: "The New Strange", heading: "Walkthrough > Revisit the Derelict: Alator, Mars", form: /receives the '''Chroma Mark''' blueprint as a reward/,
            label: "Chroma Mark Blueprint", stage: "Alator, Mars", path: "/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconCBlueprint" },
        { quest: "The Sacrifice", page: "Skiajati", heading: "Acquisition",
            form: /^This weapon, along with \{\{WF\|Excalibur Umbra\}\}, is given during the penultimate mission of \[\[The Sacrifice\]\] at max rank,.*\[\[Orokin Catalyst\]\].*A second Skiajati will not be given after replaying the quest\.$/,
            label: "Skiajati", stage: "Penultimate mission (built at max rank with Orokin Catalyst)",
            path: "/Lotus/Weapons/Tenno/Melee/Swords/UmbraKatana/UmbraKatana", prerequisiteIds: [PR.APOSTASY] },
    ];
    for (const { quest, page, heading, form, label, stage, path, prerequisiteIds } of questRewards) {
        const source = wikiSection(corpus, page ?? quest, heading);
        const rewardLine = source?.wikitext.split("\n").find(line => form.test(line));
        if (!source || !rewardLine) continue;
        const name = quest.replace(/ \(Quest\)$/, "");
        appendWikiOccurrence(out, { section: "QuestRewards", sourceId: dataSourceId(["quest", name]), sourceLabel: `Quest: ${name}`,
            rawReward: label, stage, unwrappedPath: path, chance: 1, chanceSemantics: "deterministic",
            ...(prerequisiteIds ? { prerequisiteIds } : {}),
            primarySources: [wikiSource(source.page, source.locator, rewardLine)],
        }, resolver.resolvePath(path));
    }
}

function appendDailyTributeMilestones(out: IndependentOpportunityOccurrence[], corpus: OnlineAcquisitionCorpus | null,
    resolver: Pick<CatalogResolverContext, "resolvePath">, rowIndex = 0): number {
    const milestonePaths: Readonly<Record<string, { stage?: string; path: string }>> = {
        "Primed Fury": { stage: "Day 200 / 400 / 600 / 900 Milestone Cache", path: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert" },
        "Primed Vigor": { stage: "Day 200 / 400 / 600 / 900 Milestone Cache", path: "/Lotus/Upgrades/Mods/Warframe/Expert/VigorModExpert" },
        "Primed Shred": { stage: "Day 200 / 400 / 600 / 900 Milestone Cache", path: "/Lotus/Upgrades/Mods/Rifle/DualStat/PrimedShredMod" },
        "Primed Sure Footed": { stage: "Day 400 / 600 / 900 Milestone Cache", path: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert" },
        Azima: { path: "/Lotus/Weapons/Tenno/Pistols/SundialGun/SundialPistol" },
        Zenistar: { path: "/Lotus/Weapons/Tenno/Melee/SunDialAxe/SundialAxeWeapon" },
        Zenith: { path: "/Lotus/Weapons/Tenno/LongGuns/LoginPrimary/SundialRifle" },
        "Sigma & Octantis": { path: "/Lotus/Weapons/Tenno/Melee/SwordsAndBoards/SundialSwordBoard/SundialBoardSword" },
    };
    const machete = wikiSection(corpus, "Machete", "Acquisition");
    const first = machete?.wikitext.split("\n").find(line => line.startsWith("First acquisition is through Daily Tribute. Then the Machete's blueprint can be bought"));
    const historyMachete = wikiSection(corpus, "Machete", "Patch History");
    const form = historyMachete?.wikitext.split("\n").find(line => line === "*The Machete is available as a login reward in the form of a blueprint.");
    if (machete && first && historyMachete && form) appendWikiOccurrence(out, { section: "DailyTributeFirstBlueprints", sourceId: "data:system/daily-tribute",
        sourceLabel: "Daily Tribute", rawReward: "Machete Blueprint", stage: "Random login reward before first acquisition", chance: null,
        chanceSemantics: "table_slot", availability: "current", primarySources: [wikiSource(machete.page, machete.locator, first),
            wikiSource(historyMachete.page, historyMachete.locator, form)],
    }, resolver.resolvePath("/Lotus/Types/Recipes/Weapons/MacheteBlueprint"));
    const title = "Module:GuaranteedRewards/data";
    const module = corpus?.getLuaModule("warframe_wiki", title);
    const lead = wikiSection(corpus, "Daily Tribute", "Lead");
    const history = wikiSection(corpus, "Daily Tribute", "Patch History");
    const milestone = lead?.wikitext.split("\n").find(line => line.includes("unlock a single guaranteed listed reward"));
    const choice = history?.wikitext.match(/^On the major Milestone days[^\n]+up to 3 Choices![\s\S]*?^3\. Weapons\. Days 100,300,500, etc\.$/m);
    if (!lead || !milestone || !isPinnedWikiObservation(module, title)) return rowIndex;
    const rewards = corpus?.getParsedLuaModule<{ "Daily Tribute"?: { Rewards?: unknown[][] } }>("warframe_wiki", title)?.["Daily Tribute"]?.Rewards;
    for (const row of rewards ?? []) {
        if (!Array.isArray(row) || typeof row[0] !== "string") continue;
        const rawReward = row[0];
        const meta = milestonePaths[rawReward];
        if (!meta) continue;
        const weapon = row[1] === "Weapon";
        if (weapon && (!history || !choice)) continue;
        const stage = weapon ? "Select a weapon at a Daily Tribute milestone" : meta.stage;
        out.push({ ...resolver.resolvePath(meta.path), occurrenceId: `daily-tribute:${slugToken(rawReward)}:${rowIndex}`,
            dataset: "wiki_primary_mechanics", section: "DailyTributeMilestones", rawSection: `${title}#Daily Tribute`, rowIndex: rowIndex++,
            sourceId: "data:system/daily-tribute", sourceLabel: "Daily Tribute (Evergreen Login Milestone)",
            ...(stage ? { stage } : {}), ...(weapon ? { availability: "unknown" as const } : {}),
            rawReward, unwrappedPath: meta.path, parsed: { quantity: 1, baseLabel: rawReward },
            chance: 1, effectiveChance: 1, chanceSemantics: "deterministic",
            poolKey: JSON.stringify(["DailyTributeMilestones", stage ?? "Milestone"]), slotIndex: 0, slotCount: 1,
            primarySources: [wikiSource(module, `${title}#Daily Tribute.Rewards[${rawReward}]`, JSON.stringify(row)),
                wikiSource(lead.page, lead.locator, milestone), ...(weapon ? [wikiSource(history!.page, history!.locator, choice![0])] : [])],
        });
    }
    return rowIndex;
}

function enumeratePrimaryMechanicAndPatchNoteOccurrences(params: {
    corpus: OnlineAcquisitionCorpus | null;
    wikiModsData: Readonly<Record<string, Record<string, unknown>>> | null;
    ironWakeFlawedPricing: ParsedIronWakeFlawedPricing | null;
    wfcdRelicsRaw: readonly WfcdRelicEntry[];
    catalogItems: readonly WfcdAllItemEntry[];
    resolver: CatalogResolverContext;
}): IndependentOpportunityOccurrence[] {
    const { corpus, wikiModsData, ironWakeFlawedPricing, wfcdRelicsRaw, catalogItems, resolver } = params;
    const out: IndependentOpportunityOccurrence[] = [];
    let rowIndex = 0;

    // 1. Refinement consumes a particular lower-tier relic and the difference
    // in traces paid for the two tiers. Read both rules from the pinned section.
    const refinement = wikiSection(corpus, "Void Relic", "Usage > Refinement");
    const refinementText = refinement?.plainText;
    const upgradeClause = refinementText?.match(/upgrade a single relic from "Intact" to "Exceptional" \((\d+) traces\), "Flawless" \((\d+) traces\), or "Radiant" \((\d+) traces\)/i);
    const stepUpAllowed = /Previously refined relics can also be refined to a higher level, in which case the amount of traces spend refining the relic to its current level is subtracted from the cost/i.test(refinementText ?? "");
    if (refinement && upgradeClause) {
        const traces = [0, Number(upgradeClause[1]), Number(upgradeClause[2]), Number(upgradeClause[3])];
        const segment = refinement.wikitext.split("\n").find(line => line.includes("install the [[Orbiter Segments|Void Relic Segment]]"));
        const refinementProof = refinement.wikitext.split("\n").find(line => line.includes(upgradeClause[0]));
        const tiers = ["Intact", "Exceptional", "Flawless", "Radiant"] as const;
        const traceCostId = resolver.resolvePath("/Lotus/Types/Items/MiscItems/VoidTearDrop").canonicalId;
        const byFamily = new Map<string, Map<string, WfcdRelicEntry>>();
        for (const relic of wfcdRelicsRaw) {
            const match = relic.name?.match(/^(.+) (Intact|Exceptional|Flawless|Radiant)$/);
            if (!match || !relic.uniqueName || relic.codexSecret === true) continue;
            const key = relic.uniqueName.replace(/(?:Bronze|Silver|Gold|Platinum)$/, "");
            const grades = byFamily.get(key) ?? new Map<string, WfcdRelicEntry>();
            grades.set(match[2]!, relic);
            byFamily.set(key, grades);
        }
        // This legacy relic was removed from drop tables, not from owned inventories.
        const v20 = wikiSection(corpus, "Meso V20", "Patch History");
        const kept = v20?.wikitext.split("\n").find(line => line.includes("If you acquired any Meso V20 Relics, you can keep them!"));
        const retiredFamily = "/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeA";
        if (v20 && kept && refinementProof && segment && !byFamily.has(retiredFamily)) {
            const grades = new Map<string, WfcdRelicEntry>();
            for (const item of catalogItems) {
                const grade = /^Meso V20 (Intact|Exceptional|Flawless|Radiant)$/.exec(item.name ?? "")?.[1];
                if (!grade || !item.uniqueName?.startsWith(retiredFamily) || !item.name) continue;
                const suffix = ({ Intact: "Bronze", Exceptional: "Silver", Flawless: "Gold", Radiant: "Platinum" } as const)[grade as typeof tiers[number]];
                if (item.uniqueName === retiredFamily + suffix) grades.set(grade, item);
            }
            if (grades.size === tiers.length) byFamily.set(retiredFamily, grades);
        }
        for (const [family, grades] of byFamily) {
            for (let to = 1; to < tiers.length; to++) {
                const target = grades.get(tiers[to]!);
                if (!target?.uniqueName || !target.name) continue;
                const resolution = resolver.resolvePath(target.uniqueName);
                if (resolution.resolutionStatus !== "resolved_exact") continue;
                for (let from = 0; from < (stepUpAllowed ? to : 1); from++) {
                    const input = grades.get(tiers[from]!);
                    if (!input?.name) continue;
                    const consumed = consumedRelic(input.uniqueName, input.name, resolver);
                    if (!consumed) continue;
                    const targetTier = tiers[to]!.toLowerCase() as NonNullable<IndependentOpportunityOccurrence["refinement"]>;
                    out.push({
                        occurrenceId: `relic-refinement:${slugToken(target.name)}:${tiers[from]!.toLowerCase()}:${rowIndex}`,
                        dataset: "wiki_primary_mechanics",
                        section: "RelicRefinement",
                        rawSection: "Void Relic#Refinement + Relics.json",
                        rowIndex: rowIndex++,
                        sourceId: "data:relic-refinement",
                        sourceLabel: "Void Relic Segment",
                        refinement: targetTier,
                        rawReward: target.name,
                        parsed: { quantity: 1, baseLabel: target.name },
                        chance: 1,
                        effectiveChance: 1,
                        chanceSemantics: "deterministic",
                        poolKey: JSON.stringify(["RelicRefinement", family, tiers[from], tiers[to]]),
                        slotIndex: 0,
                        slotCount: 1,
                        costs: [consumed, { kind: "item", currencyOrItemId: traceCostId, rawLabel: "Void Traces", amount: traces[to]! - traces[from]!, consumed: true }],
                        ...(family === retiredFamily && v20 && kept && refinementProof && segment ? {
                            prerequisiteIds: [PR.SEGMENT_VOID_RELIC], availability: "current" as const,
                            primarySources: [wikiSource(v20.page, v20.locator, kept), wikiSource(refinement.page, refinement.locator, `${segment}\n${refinementProof}`)],
                        } : {}),
                        ...resolution,
                    });
                }
            }
        }
    }

    rowIndex = appendDailyTributeMilestones(out, corpus, resolver, rowIndex);

    // 3. Lua Halls of Ascension — all 7 Drift Mods (Coaction Drift = Collaboration Test)
    const luaDriftMods: ReadonlyArray<{ name: string; testRoom: string; path: string }> = [
        { name: "Agility Drift", testRoom: "Agility Test", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModAgility" },
        { name: "Coaction Drift", testRoom: "Collaboration Test", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCollaboration" },
        { name: "Cunning Drift", testRoom: "Cunning Test", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCunning" },
        { name: "Endurance Drift", testRoom: "Endurance Test", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModEndurance" },
        { name: "Power Drift", testRoom: "Power Test", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModPower" },
        { name: "Speed Drift", testRoom: "Speed Test", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModSpeed" },
        { name: "Stealth Drift", testRoom: "Stealth Test", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModStealth" },
    ];
    for (const drift of luaDriftMods) {
        const res = resolver.resolvePath(drift.path);
        const wikiPage = corpus?.getPageWithSubpages("warframe_wiki", drift.name)?.primary;
        out.push({
            occurrenceId: `lua-hall:${slugToken(drift.name)}:${rowIndex}`,
            dataset: "wiki_primary_mechanics",
            section: "LuaHallsOfAscension",
            rawSection: wikiPage ? `${wikiPage.resolvedTitle}#Acquisition (revid:${wikiPage.revid ?? "local"})` : `Orokin Moon#${drift.testRoom}`,
            rowIndex: rowIndex++,
            sourceId: "data:lua/challenge-room",
            sourceLabel: `Lua — Halls of Ascension (${drift.testRoom})`,
            stage: drift.testRoom,
            rawReward: drift.name,
            unwrappedPath: drift.path,
            parsed: { quantity: 1, baseLabel: drift.name },
            chance: 1,
            effectiveChance: 1,
            chanceSemantics: "deterministic",
            poolKey: JSON.stringify(["LuaHallsOfAscension", drift.testRoom]),
            slotIndex: 0,
            slotCount: 1,
            ...res,
        });
    }

    // 4. Iron Wake Steel Meridian Surplus Flawed Mods (Module:Mods/data IsFlawed=true MINUS Flawed Ammo Drum)
    //    Costs derived from independently pinned Flawed_Mods?oldid=2794394#Details + DE Hotfix 34.0.1 + Iron_Wake?oldid=2816855#Lead.
    if (wikiModsData) {
        if (!ironWakeFlawedPricing) {
            throw new Error(
                "Missing verified independent Iron Wake Flawed Mods pricing evidence (scripts/data/wiki-iron-wake-flawed-mods.v1.json); refusing to emit IronWakeFlawedMods occurrences with empty costs.",
            );
        }
        for (const [modName, modRec] of Object.entries(wikiModsData)) {
            if (!modRec || modRec.IsFlawed !== true) continue;
            const internalName = typeof modRec.InternalName === "string" ? modRec.InternalName : null;
            if (
                modName === ironWakeFlawedPricing.excludedModName ||
                internalName === FLAWED_AMMO_DRUM_INTERNAL_NAME
            ) {
                continue;
            }
            const offerCost = resolveIronWakeFlawedModOfferCost({
                modName,
                internalName,
                rarity: modRec.Rarity,
                pricing: ironWakeFlawedPricing,
            });
            // Some Lua records retain obsolete internal paths. The explicit Flawed label
            // can identify the same mod, but never fall back to the unqualified base name.
            const byPath = internalName ? resolver.resolvePath(internalName) : null;
            const res = byPath?.canonicalId ? byPath : resolver.resolveLabel(modName, { preferredNamespace: "mods" }).resolution;
            if (res.canonicalId && !/^mods:.*(?:\/Beginner\/|Beginner$)/.test(res.canonicalId)) {
                throw new Error(`Iron Wake offer "${modName}" resolved to a non-Flawed record: ${res.canonicalId}`);
            }
            out.push({
                occurrenceId: `iron-wake-flawed:${slugToken(modName)}:${rowIndex}`,
                dataset: "wiki_primary_mechanics",
                section: "IronWakeFlawedMods",
                rawSection: offerCost.rawSection,
                rowIndex: rowIndex++,
                sourceId: "data:vendor/iron-wake/steel-meridian-surplus",
                sourceLabel: "Iron Wake (Earth) — Steel Meridian Surplus Mod Storage Box",
                rawReward: modName,
                ...(internalName ? { unwrappedPath: internalName } : {}),
                parsed: { quantity: 1, baseLabel: modName },
                chance: 1,
                effectiveChance: 1,
                chanceSemantics: "vendor_offer",
                poolKey: JSON.stringify(["IronWakeFlawedMods", "data:vendor/iron-wake/steel-meridian-surplus"]),
                slotIndex: 0,
                slotCount: 1,
                costs: [
                    {
                        kind: "credits",
                        currencyOrItemId: "currency:credits",
                        rawLabel: "Credits",
                        amount: offerCost.amount,
                        consumed: true,
                    },
                ],
                ...res,
            });
        }
    }

    appendQuestSpecialRewards(out, corpus, resolver);

    // 6. Aspirant Zorba -> Truth's Flame (Wiki Truth's Flame#Acquisition + DE Patch Notes 42.0)
    const atramentumId = resolver.resolveLabel("Atramentum").resolution.canonicalId;
    const truthsFlamePath = "/Lotus/Upgrades/EmpoweredHeavyMelee/CursedSyndicateEmpoweredHeavyMeleeMod";
    const hasU42Zorba =
        corpus?.getDePatchNotes().some((p) => p.slug === "42-0-0" && p.status === "ok") ?? false;
    out.push({
        occurrenceId: `aspirant-zorba:truths-flame:${rowIndex}`,
        dataset: "wiki_primary_mechanics",
        section: "AspirantZorbaOfferings",
        rawSection: hasU42Zorba
            ? "Truth's Flame#Acquisition + DE Patch Notes 42.0 (Aspirant Zorba)"
            : "Truth's Flame#Acquisition (Aspirant Zorba)",
        rowIndex: rowIndex++,
        sourceId: "data:vendor/relay/aspirant-zorba",
        sourceLabel: "Aspirant Zorba (Relays)",
        rawReward: "Truth's Flame",
        unwrappedPath: truthsFlamePath,
        parsed: { quantity: 1, baseLabel: "Truth's Flame" },
        chance: 1,
        effectiveChance: 1,
        chanceSemantics: "vendor_offer",
        poolKey: JSON.stringify(["AspirantZorbaOfferings", "data:vendor/relay/aspirant-zorba"]),
        slotIndex: 0,
        slotCount: 1,
        costs: [
            {
                kind: atramentumId ? "item" : "currency",
                currencyOrItemId: atramentumId,
                rawLabel: "Atramentum",
                amount: 360,
                consumed: true,
            },
        ],
        ...resolver.resolvePath(truthsFlamePath),
    });

    // The pinned source reports the drop, but does not publish its odds.
    const domestik = wikiSection(corpus, "Domestik Drone", "Notes");
    const drop = domestik?.wikitext.split("\n").find(line => /^\* Domestik Drones drop \{\{M\|Repair Kit\}\} occasionally\./.test(line));
    if (domestik && drop) {
        appendWikiOccurrence(out, { section: "EnemySpecialDrops", sourceId: "data:enemy/domestik-drone", sourceLabel: "Domestik Drone",
            rawReward: "Repair Kit", chance: null, effectiveChance: null, chanceSemantics: "independent_roll",
            primarySources: [wikiSource(domestik.page, domestik.locator, drop.trim())],
        }, resolver.resolvePath("/Lotus/Upgrades/Mods/Sentinel/SentinelRepairKitMod"));
    }

    // 8. Archwing Eximus -> Afterburner, Energy Field, Cold Snap
    const archwingEximusMods: ReadonlyArray<{ name: string; path: string }> = [
        { name: "Afterburner", path: "/Lotus/Powersuits/Archwing/DemolitionJetPack/ExhaustTrailAugmentCard" },
        { name: "Energy Field", path: "/Lotus/Powersuits/Archwing/StandardJetPack/FireShieldAugmentCard" },
        { name: "Cold Snap", path: "/Lotus/Powersuits/Archwing/StealthJetPack/GravInstabilityAugmentCard" },
    ];
    for (const awMod of archwingEximusMods) {
        out.push({
            occurrenceId: `archwing-eximus:${slugToken(awMod.name)}:${rowIndex}`,
            dataset: "wiki_primary_mechanics",
            section: "EnemySpecialDrops",
            rawSection: `${awMod.name}#Drop Locations (Archwing Eximus)`,
            rowIndex: rowIndex++,
            sourceId: "data:enemy/archwing-eximus",
            sourceLabel: "Archwing Eximus Units (Archwing Missions)",
            rawReward: awMod.name,
            unwrappedPath: awMod.path,
            parsed: { quantity: 1, baseLabel: awMod.name },
            chance: null,
            chanceSemantics: "independent_roll",
            poolKey: JSON.stringify(["EnemySpecialDrops", "data:enemy/archwing-eximus"]),
            slotIndex: 0,
            slotCount: 1,
            ...resolver.resolvePath(awMod.path),
        });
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

        if (!occ.duplicateOfOccurrenceId) {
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
    const exportKeys = JSON.parse(readFileSync(path.join(peDir, "ExportKeys.json"), "utf8")) as Record<string, ExportQuestKey>;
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
    const wfcdResourcesRaw = JSON.parse(readFileSync(path.join(wfItemsDir, "Resources.json"), "utf8")) as WfcdAllItemEntry[];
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
        printedTables?: PrintedOfficialTableRange[];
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

    const corpusDir = path.join(repoRoot, ".cache/online-acquisition-corpus");
    const corpus = existsSync(path.join(corpusDir, "corpus-manifest.v1.json"))
        ? loadOnlineAcquisitionCorpus(corpusDir)
        : null;
    const wikiVendorModule = corpus?.getLuaModule("warframe_wiki", WIKI_VENDOR_MODULE) ?? null;
    const wikiVendorsParsed = corpus?.getParsedLuaModule<{ Vendors?: Record<string, WikiVendorLuaRecord> }>("warframe_wiki", WIKI_VENDOR_MODULE);
    const wikiVendorsData = wikiVendorsParsed?.Vendors ?? null;
    const wikiBaroModule = corpus?.getLuaModule("warframe_wiki", "Module:Baro/data") ?? null;
    const wikiBaroData = corpus?.getParsedLuaModule<Record<string, unknown>>("warframe_wiki", "Module:Baro/data") ?? null;
    const wikiModsParsed = corpus?.getParsedLuaModule("warframe_wiki", "Module:Mods/data") as
        | { Mods?: Record<string, Record<string, unknown>> }
        | null;
    const wikiModsData = wikiModsParsed?.Mods ?? null;
    const ironWakeFlawedEvidencePath = path.join(repoRoot, "scripts/data/wiki-iron-wake-flawed-mods.v1.json");
    let ironWakeFlawedPricing: ParsedIronWakeFlawedPricing | null = null;
    if (wikiModsData) {
        if (!existsSync(ironWakeFlawedEvidencePath)) {
            throw new Error(
                `Missing required independent Iron Wake Flawed Mods evidence file at ${ironWakeFlawedEvidencePath} (Flawed_Mods#Details + DE Patch Notes 34-0-1).`,
            );
        }
        const ironWakeFlawedRaw = JSON.parse(readFileSync(ironWakeFlawedEvidencePath, "utf8")) as unknown;
        ironWakeFlawedPricing = parseIronWakeFlawedPricingEvidence(ironWakeFlawedRaw, corpus);
    }

    const resolver = createCatalogResolverContext({
        catalog: FULL_CATALOG,
        dict,
        exportRecipes,
        exportBoosterPacks,
        exportCustoms,
        exportFlavour,
        publicExportItemMaps,
        wfcdItems: wfcdAllRaw,
        namedMods: buildNamedModIndex(overframeMods),
        wikiVendorsData,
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

    const enemyModTables = JSON.parse(readFileSync(path.join(wfDropDir, "enemyModTables.json"), "utf8")) as unknown;
    const rawDeHtmlGzPath = path.join(corpusDir, "de_official/droptables.raw.html.gz");
    let officialTables: { rows: OfficialRow[]; printedTables?: PrintedOfficialTableRange[] } = officialParsed;
    if (existsSync(rawDeHtmlGzPath)) {
        const html = gunzipSync(readFileSync(rawDeHtmlGzPath)).toString("utf8");
        if (createHash("sha256").update(html).digest("hex") === officialParsed.sha256) {
            // Derive the row indexes and table boundaries from the same bytes.
            officialTables = parseOfficialDropTables(html);
        }
    }
    const regionalInputs = { corpus, officialRows: officialTables.rows, officialSha256: officialParsed.sha256, resolver };
    const bossCells = enumerateIndependentRegionalBossCellOccurrences(regionalInputs);
    const scopedDirectCells = new Set(bossCells.filter(({ slotIndex }) => slotIndex === 1).map(({ sourceId }) => sourceId));
    const publishedSupplemental = corpus?.getDeManifest()?.dropTables;
    const verifiedSupplementalRows = publishedSupplemental?.status === "ok" && publishedSupplemental.sha256 === officialParsed.sha256
        ? corpus!.getDeDropRows() : [];
    const roatheDeck = readDescendiaBossDeck(verifiedSupplementalRows, corpus, resolver);
    const baseOccurrences: IndependentOpportunityOccurrence[] = [
        ...enumerateOfficialDropTableOccurrences({
            rows: normalizeCannonBatteryResourceRows(linkOfficialModTables(officialTables.rows, enemyModTables)),
            printedTables: officialTables.printedTables,
            sigilByAvatarRaw: verifiedSupplementalRows.some(row => row.section === "Sigil Drops by Source") ? undefined : sigilByAvatarRaw,
            wfcdRelicsRaw,
            wikiRelicData: corpus?.getParsedLuaModule<WikiVoidModule>("warframe_wiki", "Module:Void/data")?.RelicData,
            resolver,
        // Each verified encounter preserves the raw direct row. Don't also
        // count a location-free opportunity for that same published payout.
        }).filter(occ => !(occ.section === "ResourceByAvatar" && occ.rawReward === "Orokin Cell" && scopedDirectCells.has(occ.sourceId))
            && !(roatheDeck.length && occ.section === "Transient" && occ.sourceId === roatheDeck[0]!.sourceId)),
        ...roatheDeck,
        ...enumeratePublishedSupplementalOccurrences({ rows: verifiedSupplementalRows, corpus, resolver }),
        ...enumerateIndependentRegionalEnemyResourceOccurrences(regionalInputs),
        ...enumerateIndependentRegionalMissionPickups({ corpus, resolver, exportRegions, dict }),
        ...bossCells,
        ...enumerateExportRegionsOccurrences({ exportRegions, exportKeys, corpus, dict, resolver }),
        ...enumerateExportSyndicatesOccurrences({
            exportSyndicates,
            exportVendors,
            exportRecipes,
            dict,
            resolver,
            wikiVendorsData,
            wikiVendorModule,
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
        ...enumeratePrimaryWikiVendorAndCitrineOccurrences({
            wikiVendorsData,
            wikiVendorModule,
            wikiBaroData,
            wikiBaroModule,
            wfcdSyndicatesRaw,
            wfcdRelicsRaw,
            exportRecipes,
            resolver,
        }),
        ...enumeratePrimaryMechanicAndPatchNoteOccurrences({
            corpus,
            wikiModsData,
            ironWakeFlawedPricing,
            wfcdRelicsRaw,
            catalogItems: wfcdAllRaw,
            resolver,
        }),
    ];

    function readResearch<T>(name: string): T | undefined {
        const file = path.join(repoRoot, "scripts/data/acquisition-overhaul", `${name}.v1.json`);
        return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as T : undefined;
    }
    const supplemental = extractSupplementalPrimaryOccurrences({
        corpus,
        resolver,
        existingOccurrences: baseOccurrences,
        exportRecipes,
        exportWeapons,
        exportWarframes,
        exportCustoms,
        dailyTributeWeaponSnapshot: readResearch<DailyTributeWeaponBlueprintSnapshot>("daily-tribute-weapon-blueprints"),
        marketWarframeSnapshot: readResearch<MarketWarframeBlueprintSnapshot>("market-warframe-blueprints"),
        tennoGenSnapshots: [
            readResearch<TennoGenSyandanaResearch>("tennogen-syandana-wiki-research"),
            readResearch<TennoGenSyandanaResearch>("tennogen-syandana-expanded-research"),
        ].filter((snapshot): snapshot is TennoGenSyandanaResearch => snapshot !== undefined),
    });
    // A cross-used Blade stays the same component in both weapon checklists.
    // DE ties candidate recipes to the named ingredient output, so neither
    // shared icons nor a parenthetical weapon name can select the other blade.
    const resolveBladeBlueprint = (label: string, lookup: { parsed: ParsedRewardQuantity; resolution: CatalogResolutionResult }) => {
        if (!/^(?:Pride|Wrath) Blade Blueprint$/.test(label) || lookup.resolution.resolutionStatus !== "ambiguous_candidates") return lookup;
        const candidates = lookup.resolution.candidateIds.filter(id => {
            const recipe = exportRecipes[id.slice("items:".length)];
            return !!recipe?.resultType && resolveDictString(exportResources[recipe.resultType]?.name, dict) === label.slice(0, -" Blueprint".length);
        });
        return candidates.length === 1 ? { ...lookup, resolution: resolver.resolvePath(candidates[0]!.slice("items:".length)) } : lookup;
    };
    for (const occ of baseOccurrences) {
        if (occ.section !== "Missions" || !/^data:node\/uranus\/(?:the-kuva-wytch|scorias-angel)$/.test(occ.sourceId)
            || !/^(?:Pride|Wrath) Blade Blueprint$/.test(occ.rawReward)) continue;
        const source = wikiSection(corpus, occ.rawReward.split(" ", 1)[0]!, "Acquisition");
        const mission = occ.sourceId.endsWith("the-kuva-wytch") ? "The Kuva Wytch" : "Scoria's Angel";
        const award = source?.wikitext.split("\n").find(line => line.startsWith("{{Acquisition|header=no|") && line.includes(`[[${mission}]]`)
            && line.includes("Access requires completion of [[Jade Shadows: Constellations]]."));
        const { resolution } = resolveBladeBlueprint(occ.rawReward, { parsed: occ.parsed, resolution: occ });
        if (!source || !award || !resolution.canonicalId || resolution === occ) continue;
        const path = resolution.canonicalId.slice("items:".length);
        Object.assign(occ, resolution, { exportLocator: `ExportRecipes.json#${path}.resultType`,
            primarySources: [wikiSource(source.page, source.locator, award)] });
    }
    const blueprintTitle = "Module:Blueprints/data";
    const blueprintModule = corpus?.getLuaModule("warframe_wiki", blueprintTitle);
    if (isPinnedWikiObservation(blueprintModule, blueprintTitle)) {
        type WikiCrafting = { Name?: string; Result?: string; InternalName?: string; Credits?: number; Time?: number };
        const blueprints = corpus?.getParsedLuaModule<{ Blueprints?: Record<string, WikiCrafting> }>("warframe_wiki", blueprintTitle)?.Blueprints;
        for (const occ of baseOccurrences) {
            if (occ.section !== "BlueprintByAvatar" || occ.resolutionStatus !== "ambiguous_candidates" || !occ.rawReward.endsWith(" Blueprint")) continue;
            const label = occ.rawReward.slice(0, -" Blueprint".length);
            const crafting = blueprints?.[label];
            if (crafting?.Name !== occ.rawReward || crafting.Result !== label || typeof crafting.Credits !== "number" || typeof crafting.Time !== "number") continue;
            // The result name alone is not enough: older recipes can build the very same weapon.
            const detron = label === "Detron" && occ.sourceId === "data:enemydrop/zanuka-hunter" ? wikiSection(corpus, "Detron", "Characteristics") : undefined;
            const detronDrop = detron?.wikitext.split("\n").find(line => line.startsWith("{{Acquisition|Blueprint and components are dropped by the [[Zanuka Hunter]]"));
            const matches = occ.candidateIds.filter(id => {
                if (!id.startsWith("items:/Lotus/Types/Recipes/")) return false;
                const path = id.slice("items:".length);
                const recipe = exportRecipes[path];
                if (!recipe?.resultType || recipe.buildPrice !== crafting.Credits || recipe.buildTime !== crafting.Time
                    || resolveDictString(exportWeapons[recipe.resultType]?.name, dict) !== label) return false;
                if (!crafting.InternalName || crafting.InternalName === path) return true;
                // The Detron article names separate component drops, whereas the module's stale InternalName points to the material-only recipe.
                return !!detronDrop && ["Detron Barrel", "Detron Receiver"].every(part => recipe.ingredients?.some(ingredient => ingredient.ItemCount === 1
                    && ingredient.ItemType && resolveDictString(exportResources[ingredient.ItemType]?.name, dict) === part));
            });
            if (matches.length === 1) {
                const path = matches[0]!.slice("items:".length);
                const primarySources = detron && detronDrop
                    ? [wikiSource(detron.page, detron.locator, detronDrop)]
                    : [wikiSource(blueprintModule, `${blueprintTitle}#Blueprints[${label}]`, JSON.stringify(crafting))];
                Object.assign(occ, resolver.resolvePath(path), { unwrappedPath: path, exportLocator: `ExportRecipes.json#${path}`, primarySources });
            }
        }
    }
    annotatePrintedPayouts(baseOccurrences, verifiedSupplementalRows, corpus);
    reconcilePherliacPayout(baseOccurrences, corpus);
    annotateOlympusGhoulPayouts(baseOccurrences, corpus);
    annotateCircuitBoosterRewards(baseOccurrences, verifiedSupplementalRows, corpus, resolver);
    annotateDynamicBoosters(baseOccurrences, verifiedSupplementalRows, corpus, resolver);
    annotateProfitTakerPhaseThree(baseOccurrences, verifiedSupplementalRows, corpus);
    annotateSagekBarrels(baseOccurrences, verifiedSupplementalRows, corpus, exportRecipes, exportResources, dict, resolver);
    annotateTemporalArchimedea(baseOccurrences, corpus, verifiedSupplementalRows);
    resolvePinnedRivenPayouts(baseOccurrences, corpus, resolver);
    const wikiPayouts: IndependentOpportunityOccurrence[] = [];
    appendJunctionTaskRewards(wikiPayouts, corpus, exportRegions, dict, resolver);
    appendFactionInitiationRewards(wikiPayouts, corpus, exportSyndicates, exportCustoms, exportResources, dict, resolver);
    appendSyndicateMedallionSpawns(wikiPayouts, corpus, exportSyndicates, dict, resolver);
    appendHeistInboxReward(wikiPayouts, corpus, resolver);
    appendLocalEnemyPayouts(wikiPayouts, corpus, resolver);
    appendPlutoAndVallisEncounterDrops(wikiPayouts, corpus, resolver);
    appendExtractorRegionPayouts(wikiPayouts, corpus, exportDrones, dict, resolver);
    appendBossRegionalPayouts(wikiPayouts, { ...regionalInputs, exportRegions, dict, specialized: bossCells });
    appendAdditionalRegionalMissionPickups(wikiPayouts, { corpus, resolver, existing: baseOccurrences, exportRegions, exportKeys, dict });
    appendAdditionalRegionalEnemyResources(wikiPayouts, { ...regionalInputs, existing: baseOccurrences });
    appendSentinelDefaultWeapons(wikiPayouts, corpus, exportSentinels, exportWeapons, exportRecipes, dict, resolver);
    appendQuestWarframeBlueprints(wikiPayouts, corpus, exportKeys, exportRecipes, exportWarframes, dict, resolver);
    appendExportedQuestGrants(wikiPayouts, corpus, exportKeys, dict, resolver, wfcdAllRaw, baseOccurrences);
    appendQuestWalkthroughGrants(wikiPayouts, corpus, exportKeys, dict, resolver);
    appendSomachordVendorSongs(wikiPayouts, corpus, exportResources, dict, resolver, baseOccurrences, wfcdAllRaw);
    appendLaboratoryGathering(wikiPayouts, corpus, resolver);
    appendArmatusCapillaryDrops(wikiPayouts, corpus, resolver);
    appendMiningPayouts(wikiPayouts, corpus, wfcdResourcesRaw, exportResources, dict, resolver);
    appendGargoyleCryPayouts(wikiPayouts, corpus, exportResources, dict, resolver);
    appendSigmaRailjackArmaments(wikiPayouts, corpus, exportRailjackWeapons, dict, resolver);
    appendKinematicDateScenes(wikiPayouts, corpus, exportResources, dict, resolver);
    appendKinematicGiftOffers(wikiPayouts, corpus, exportResources, dict, resolver);
    const retainedPatches = corpus ? readPinnedPatchLogs(repoRoot) : null;
    appendOfficialPatchAcquisition(wikiPayouts, retainedPatches, corpus, resolver, wfcdAllRaw, exportRecipes, exportWeapons, dict);
    appendVoidTracePayouts(wikiPayouts, corpus, resolver);
    appendLandscapePickupPayouts(wikiPayouts, corpus, resolver);
    appendLandscapeContainerPayouts(wikiPayouts, corpus, resolver);
    appendHexTreasurePayouts(wikiPayouts, corpus, resolver);
    appendGrendelLocatorPayouts(wikiPayouts, corpus, resolver, baseOccurrences);
    appendFactionDeathSquadBlueprints(wikiPayouts, corpus, exportRecipes, resolver);
    appendIcebindFirstCompletion(wikiPayouts, retainedPatches, corpus, resolver);
    appendFormaProgressionPayouts(wikiPayouts, corpus, resolver);
    appendAbyssalSteelPathPayouts(wikiPayouts, corpus, resolver);
    appendNamedEquipmentOffers(wikiPayouts, corpus, exportRecipes, resolver, baseOccurrences);
    appendCrystalFragments(wikiPayouts, corpus, resolver);
    appendDojoGearReplication(wikiPayouts, corpus, exportRecipes, resolver);
    appendBashLabScrawls(wikiPayouts, corpus, exportRecipes, exportCustoms, dict, resolver);
    appendSimarisDocumentedOffers(wikiPayouts, corpus, resolver, baseOccurrences);
    appendSyandanaOffers(wikiPayouts, corpus, resolver, exportCustoms, retainedPatches);
    appendVarziaEquipmentOffers(wikiPayouts, corpus, exportDrones, exportFlavour, dict, resolver);
    appendPrimeLegendsExtractorBlueprintOffers(wikiPayouts, corpus, retainedPatches, exportRecipes, exportDrones, dict, resolver);
    appendConclavePromotions(wikiPayouts, corpus, resolver);
    appendHunhowOffers(wikiPayouts, corpus, { resolveLabel: (label, options) => resolveBladeBlueprint(label, resolver.resolveLabel(label, options)) });
    appendAcrithisOffers(wikiPayouts, corpus, resolver, baseOccurrences);
    appendDocumentedHubOffers(wikiPayouts, corpus, resolver, baseOccurrences);
    appendTeshinCaveBlueprints(wikiPayouts, corpus, resolver);
    appendFishingCatches(wikiPayouts, corpus, exportResources, dict, resolver);
    appendConservationTags(wikiPayouts, corpus, resolver);
    appendCambionRaceBlueprints(wikiPayouts, corpus, exportRecipes, resolver);
    appendDuviriActivityPayouts(wikiPayouts, corpus, exportResources, dict, resolver);
    appendCintaEnigmaPayouts(wikiPayouts, corpus, resolver);
    appendDeepminesCaveArt(wikiPayouts, corpus, exportRecipes, resolver);
    const kavatScan = readKavatScanPayout(corpus);
    if (kavatScan) appendWikiOccurrence(wikiPayouts, kavatScan, resolver.resolvePath("/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignature"));
    appendOullPayouts(wikiPayouts, corpus, resolver);
    appendFoundersPayouts(wikiPayouts, corpus, resolver);
    appendArchivedEventPayouts(wikiPayouts, corpus, resolver);
    appendRetiredPlayerPayouts(wikiPayouts, corpus, resolver);
    appendFalseProfitBlueprintOffers(wikiPayouts, corpus, exportRecipes, exportGear, dict, resolver);
    appendCollectibleGrants(wikiPayouts, corpus, resolver);
    appendResourceAndOperationPayouts(wikiPayouts, corpus, resolver);
    appendReviewedCapturaPayouts(wikiPayouts, corpus, resolver);
    appendSolsticeCommunityPayouts(wikiPayouts, corpus, resolver);
    appendRecordedActivityPayouts(wikiPayouts, retainedPatches, corpus, resolver);
    appendPixChipPayouts(wikiPayouts, corpus, retainedPatches, resolver);
    appendDocumentedActivityPayouts(wikiPayouts, corpus, resolver);
    appendAcquiredEquipmentUnlocks(wikiPayouts, corpus, exportGear, dict, resolver);
    appendEntratiTokenPayouts(wikiPayouts, retainedPatches, corpus, resolver);
    appendCompanionAcquisitions(wikiPayouts, corpus, resolver);
    appendCambionRevivificationPayouts(wikiPayouts, corpus, resolver);
    appendFornaxCardPayouts(wikiPayouts, corpus, resolver);
    appendRecurringEventPayouts(wikiPayouts, corpus, resolver);
    appendAirSupportBlueprintPayouts(wikiPayouts, corpus, exportRecipes, resolver);
    const laika = readLaikaGrant(corpus);
    if (laika) appendWikiOccurrence(wikiPayouts, laika, resolver.resolvePath("/Lotus/Powersuits/Brysko/Hound/BryskoHoundSuit"));
    appendNightwaveAugmentOffers(wikiPayouts, corpus, wikiModsData, resolver);
    appendNightwaveCosmeticOffers(wikiPayouts, corpus, resolver);
    appendNightwaveGalleryOffers(wikiPayouts, corpus, resolver, baseOccurrences, exportRecipes);
    if (corpus) appendNightwaveRankRewards(wikiPayouts, corpus, exportSyndicates, resolver);
    appendSteelPathSceneOffers(wikiPayouts, corpus, resolver);
    appendInvasionWeaponParts(wikiPayouts, corpus, exportRecipes, resolver);
    appendAdversaryWeaponClaims(wikiPayouts, corpus, exportWeapons, dict, resolver);
    appendAdversaryBonusPayouts(wikiPayouts, corpus, resolver);
    appendGalleonInboxPayouts(wikiPayouts, corpus, resolver);
    appendSteelEssencePayouts(wikiPayouts, corpus, retainedPatches, resolver);
    appendEarthPlantPayouts(wikiPayouts, corpus, retainedPatches, exportResources, dict, resolver);
    appendEidolonHuntPayouts(wikiPayouts, corpus, resolver);
    appendHelminthSecretions(wikiPayouts, corpus, exportResources, dict, resolver);
    appendSyndicateRelicPackAya(wikiPayouts, corpus, exportSyndicates, dict, resolver);
    appendDeepminesHarvestPayouts(wikiPayouts, corpus, resolver);
    appendPeritaVendorBlueprints(wikiPayouts, corpus, resolver);
    appendTauVendorOffers(wikiPayouts, corpus, resolver);
    appendMelicaWeaponOffers(wikiPayouts, corpus, resolver);
    assignExactSlotMultiplicity(wikiPayouts);
    const exportFacts = { exportBoosterPacks, exportGear, exportSyndicates, exportCustoms, corpus };
    const occurrences = preparePassBIndependentOccurrences([...baseOccurrences, ...supplemental, ...wikiPayouts], officialParsed.sha256, exportFacts);
    markEndedOperationListings(occurrences, corpus);
    reconcilePinnedStorefronts(occurrences, corpus, wikiVendorsData);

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

export {
    annotateProfitTakerPhaseThree,
    appendAdditionalRegionalMissionPickups,
    appendArmatusCapillaryDrops,
    appendBashLabScrawls,
    appendExportedQuestGrants,
    appendFactionInitiationRewards,
    appendHeistInboxReward,
    appendJunctionTaskRewards,
    appendLocalEnemyPayouts,
    appendLaboratoryGathering,
    appendAdversaryBonusPayouts,
    appendAcrithisOffers,
    appendCambionRaceBlueprints,
    appendCrystalFragments,
    appendDocumentedHubOffers,
    appendDuviriActivityPayouts,
    appendPatchDocumentedPayouts,
    appendPlutoAndVallisEncounterDrops,
    appendQuestWarframeBlueprints,
    appendTeshinCaveBlueprints,
    appendVarziaEquipmentOffers,
    appendMelicaWeaponOffers,
    appendNightwaveAugmentOffers,
    appendNightwaveCosmeticOffers,
    appendNightwaveGalleryOffers,
    appendNightwaveRankRewards,
    appendQuestWalkthroughGrants,
    appendSimarisDocumentedOffers,
    appendSisterHoundBlueprints,
    appendSyndicateMedallionSpawns,
    appendSyandanaOffers,
    appendClanMembershipRewards,
    appendDailyTributeMilestones,
    appendGalleonInboxPayouts,
    appendInvasionWeaponParts,
    appendQuestSpecialRewards,
    appendRecordedActivityPayouts,
    appendDocumentedActivityPayouts,
    appendAcquiredEquipmentUnlocks,
    appendArchivedEventPayouts,
    appendSentinelDefaultWeapons,
    appendSteelEssencePayouts,
    readPinnedPatchLogs,
    readRopalolystExtraPool,
};

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
    main().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
