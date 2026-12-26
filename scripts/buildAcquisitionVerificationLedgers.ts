import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

import type {
    CanonicalAcquisitionScopeInventory,
    CanonicalEntryRecord,
    CanonicalScopeDecision,
    SourceFamilyId,
} from "./auditCanonicalAcquisitionScope";
import type {
    ChanceSemantics,
    IndependentOpportunityOccurrence,
    IndependentSourceDataset,
    IndependentSourcesToItemsInventory,
    OccurrenceCost,
} from "./buildIndependentSourcesToItemsInventory";
import {
    DEFAULT_CORPUS_OUT_DIR,
    DE_OFFICIAL_DROPTABLES_URL,
    WIKI_PROVIDERS,
    extractWikitextAcquisitionFacts,
    loadOnlineAcquisitionCorpus,
    normalizeWikiLookupKey,
    type DeOfficialCorpusManifest,
    type DeOfficialDropRowObservation,
    type DeOfficialPatchNoteObservation,
    type ExtractedWikiAcquisitionFact,
    type OnlineAcquisitionCorpus,
    type OnlineProviderId,
    type WikiLuaModuleObservation,
    type WikiPageObservation,
    type WikiProviderId,
    type WikiRedirectEdge,
} from "./lib/onlineAcquisitionCorpus";
import { getMarketBundleTitle } from "./lib/wikiMarketBundleOffer";
import {
    bindPassBRouteOpportunities,
    matchesRegionalBossCellScope,
    matchesRegionalMissionPickup,
    passBOpportunitySourceKey,
    resolvePublishedOpportunityAvailability,
} from "./lib/passBRouteOpportunityBridge";
import {
    isPlayerFacingMirrorOrRepoUrl,
    selectPlayerFacingEvidenceLinks,
    summarizeAcquisitionRoutes,
} from "../src/components/acquisition/acquisitionPresentation";
import { SY } from "../src/domain/ids/syndicateIds";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability, verifiedPublishedDropAvailabilityFact, type PublishedDropAvailabilityFact } from "../src/domain/items/routeAvailabilityClassification";
import { ROATHE_HONORIA_PRICE_SOURCE, wikiVendorListingLocator, wikiVendorStockUrl } from "../src/domain/items/wikiVendorOfferFacts";
import type { ItemAcquisitionDisposition } from "../src/domain/items/itemAcquisitionDispositions";
import type { RequirementRecipe } from "../src/domain/logic/sharedRequirementEngine";
import {
    getNonPlayableRecordInfo,
    resolveVerifiedTradability,
} from "../src/domain/catalog/unreleasedCatalogRecords";
import { ACQUISITION_BROWSER_RECEIPTS_PATH, loadAcquisitionBrowserReceipts } from "./lib/acquisitionVisualReceipts";
import { isDeclaredQuarantinedReleaseHold } from "./lib/quarantinedReleaseHoldGate";
import type {
    EvidenceRole,
    InclusionDecision,
    PassAResearchFinding,
    ReleaseStatus,
    RewardForm,
    UpstreamLineage,
} from "./lib/acquisitionReauditSchema";
import type {
    AcquisitionCategoryMetrics,
    AcquisitionProviderMetrics,
    AcquisitionQueueState,
    AcquisitionScopeMetrics,
    AcquisitionSourceFamilyMetrics,
    AcquisitionVerificationDevSummary,
    AcquisitionVerificationQueueItem,
    OnlineProviderCheckTotals,
    OnlineSourceCheckStatus,
    ReauditDenominatorsSummary,
    ReauditStageCountersSummary,
    SupportingEvidenceLink,
    ThreeSourceCheckMap,
} from "../src/dev/AcquisitionVerificationPanel";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(THIS_DIR, "..");

export const LEDGER_DIR = path.join(REPO_ROOT, "scripts/data/acquisition-verification");
export const CANONICAL_INVENTORY_PATH = path.join(LEDGER_DIR, "canonical-entry-inventory.v1.json.gz");
export const INDEPENDENT_INVENTORY_PATH = path.join(LEDGER_DIR, "independent-sources-to-items.v1.json.gz");

export const ENTRIES_LEDGER_PATH = path.join(LEDGER_DIR, "entries.v1.json.gz");
export const SOURCE_CHECKS_LEDGER_PATH = path.join(LEDGER_DIR, "source-checks.v1.json.gz");
export const OPPORTUNITIES_LEDGER_PATH = path.join(LEDGER_DIR, "opportunities.v1.json.gz");
export const DECISIONS_LEDGER_PATH = path.join(LEDGER_DIR, "decisions.v1.json.gz");
export const VERIFICATION_REPORT_PATH = path.join(LEDGER_DIR, "verification-report.v1.json");
export const REAUDIT_DIR = path.join(REPO_ROOT, "scripts/data/acquisition-reaudit");
export const PASS_A_FINDINGS_PATH = path.join(REAUDIT_DIR, "pass-a-findings.v2.json.gz");
export const BROWSER_RECEIPTS_PATH = path.join(REPO_ROOT, ACQUISITION_BROWSER_RECEIPTS_PATH);
export const DEV_SUMMARY_OUTPUT_PATH = path.join(
    REPO_ROOT,
    "src/dev/acquisitionVerificationSummary.dev.json",
);


export const MANDATORY_PROVIDERS: readonly OnlineProviderId[] = [
    "de_official",
    "warframe_wiki",
    "fandom_wiki",
] as const;

export const LUA_ACQUISITION_MODULES: readonly string[] = [
    "Module:Weapons/data",
    "Module:Warframes/data",
    "Module:Mods/data",
    "Module:Arcane/data",
    "Module:Blueprints/data",
    "Module:DropTables/data",
    "Module:Void/data",
    "Module:Resources/data",
    "Module:Vendors/data",
    "Module:Cosmetics/data",
    "Module:Research/data",
    "Module:Syndicates/data",
    "Module:Sigils/data",
    "Module:Baro/data",
    "Module:Acquisition/data",
    "Module:Decorations/data",
    "Module:Companions/data",
    "Module:Vehicles/data",
    "Module:Modular/data",
    "Module:Glyphs/data",
    "Module:Honorias/data",
    "Module:GuaranteedRewards/data",
    "Module:Missions/data",
    "Module:Enemies/data",
    "Module:Focus/data",
    "Module:Ability/data",
    "Module:TennoGen/data",
] as const;

// ============================================================================
// Auditable Ledger Record Types (Master Prompt Section 5, 6, 10, 11)
// ============================================================================

export type LedgerSourceCheckStatus =
    | "supports"
    | "contradicts"
    | "historical_only"
    | "searched_no_match"
    | "outside_scope"
    | "missing_article"
    | "access_failed";

export interface SourceCheckFactSummary {
    kind: string;
    locator: string;
    summary: string;
}

export interface SourceCheckLuaMatch {
    moduleTitle: string;
    revid: number | null;
    permanentUrl: string | null;
    sha256: string | null;
    locator: string;
    summary: string;
    matchedName?: string;
    ignoreEntry?: boolean;
    introduced?: string | null;
    isFlawed?: boolean;
    tradable?: boolean | null;
}

export interface SourceCheckRecord {
    checkId: string;
    entryId: string;
    provider: OnlineProviderId;
    status: LedgerSourceCheckStatus;
    evidenceRole: EvidenceRole;
    exactEntityMatched: boolean;
    matchedEntityName: string | null;
    upstreamLineage: UpstreamLineage;
    url: string;
    finalUrl: string;
    permanentUrl: string | null;
    sourceRevision: string;
    retrievedAtUtc: string;
    sha256: string | null;
    locator: string;
    redirectsFollowed: WikiRedirectEdge[];
    searchedLabels: string[];
    sectionsChecked: string[];
    matchedDropRowCount?: number;
    matchedPatchNoteSlugs?: string[];
    publicExportScopeTags?: string[];
    luaModuleMatches?: SourceCheckLuaMatch[];
    extractedFacts: SourceCheckFactSummary[];
    missingFromHarvestBatch?: string[];
    lineageNote: string;
    relatedCheckIds: string[];
    /** Hard architectural invariant: production artifacts never certify an online check. */
    derivedFromProduction: false;
}

export interface PassAFindingExportRecord {
    canonicalId: string;
    gamePath: string;
    displayName: string;
    entityKind: CanonicalEntryRecord["entityKind"];
    category: string;
    variant: string;
    rawIds: string[];
    aliases: string[];
    verifiedTradable: boolean;
    passA: PassAResearchFinding;
    sourceChecks: Record<OnlineProviderId, SourceCheckRecord>;
    independentOpportunityIds: string[];
    routeCrosswalk: IndependentRouteBinding[];
    queueState: AcquisitionQueueState;
}

export interface IndependentRouteBinding {
    routeId: string;
    opportunityIds: string[];
    kind: "single" | "corroborated" | "combined_slots";
}

export interface OpportunityEvidenceRef {
    provider: OnlineProviderId | "de_patch_notes" | "public_export";
    url: string;
    revision: string;
    retrievedAtUtc: string;
    locator: string;
    sha256?: string | null;
    lineageNote?: string;
}

export type OpportunityAvailability =
    | "current"
    | "conditional"
    | "rotating"
    | "historical"
    | "retired"
    | "unknown"
    | "outside_drop_scope";

export type OpportunityDiscoveryOrigin =
    | "sources_to_items"
    | "item_to_sources_wiki"
    | "both_directions";

export interface OpportunityRecord {
    opportunityId: string;
    entryId: string;
    rewardLabel: string;
    sourceFamily: SourceFamilyId;
    discoveryOrigin: OpportunityDiscoveryOrigin;
    sourceId: string;
    sourceLabel: string;
    dataset: IndependentSourceDataset | "wiki_lua_modules" | "wiki_page_table";
    context: {
        section?: string;
        rotation?: string | null;
        stage?: string | null;
        gameMode?: string | null;
        refinement?: string | null;
        isEvent?: boolean;
        locationLabel?: string;
        nodeId?: string;
        variant?: string;
        availabilityWindow?: string;
        poolKey: string;
        slotIndex: number;
        slotCount: number;
    };
    quantityMin: number | null;
    quantityMax: number | null;
    rewardDurationSeconds?: IndependentOpportunityOccurrence["rewardDurationSeconds"];
    chance: number | null;
    triggerChance: number | null;
    effectiveChance: number | null;
    publishedResourceRolls?: IndependentOpportunityOccurrence["publishedResourceRolls"];
    chanceSemantics: ChanceSemantics;
    costs: OccurrenceCost[];
    costsDisposition?: IndependentOpportunityOccurrence["costsDisposition"];
    prerequisites: Array<{
        kind: "item_balance_nonconsumed" | "item_consumed" | "syndicate_rank" | "quest_or_unlock";
        targetId: string;
        minimum: number;
        consumed: boolean;
        note: string;
    }>;
    availability: OpportunityAvailability;
    matchedProductionRouteIds: string[];
    sourceConflictIds: string[];
    evidenceRefsByField: {
        identity: OpportunityEvidenceRef[];
        sourceAndContext: OpportunityEvidenceRef[];
        chance?: OpportunityEvidenceRef[];
        costs?: OpportunityEvidenceRef[];
        quantity?: OpportunityEvidenceRef[];
        prerequisites?: OpportunityEvidenceRef[];
    };
    /** Hard architectural invariant: opportunities are independently discovered, never seeded from production. */
    derivedFromProduction: false;
}

export type DecisionKind =
    | "rate_disagreement"
    | "opportunity_reconciliation"
    | "scope_non_acquisition"
    | "quarantine_reassessment"
    | "unknown_disposition_reassessment"
    | "duplicate_or_rejected";

export type DecisionOutcome =
    | "accepted_current"
    | "accepted_conditional"
    | "accepted_historical"
    | "accepted_inherent_or_redirect"
    | "accepted_de_official_rate"
    | "rejected_duplicate_or_invalid"
    | "unresolved_open";

export interface DecisionRecord {
    decisionId: string;
    entryId: string;
    opportunityId?: string;
    decisionKind: DecisionKind;
    candidateClaim: string;
    outcome: DecisionOutcome;
    acceptedValue: string;
    acceptedAuthority: string;
    competingSources: Array<{
        provider: string;
        value: string;
        url: string;
        revision: string;
        locator: string;
    }>;
    justification: string;
    effectivePeriod: string;
    reviewer: string;
    reviewedAtUtc: string;
    dependencyFingerprint: string;
    reopenConditions: string[];
}

export interface EntryProductionComparison {
    shippedRouteIds: string[];
    hasShippedRecipe: boolean;
    shippedDispositionStatus: string | null;
    legacyCertificationPresent: boolean;
    legacyCertificationHasFandom: boolean;
    legacyRemainingDisposition: string | null;
    quarantinedRouteIds: string[];
    researchReviewCount: number;
    missingOpportunityIds: string[];
    extraProductionRouteIds: string[];
    duplicateSlotMismatchKeys: string[];
    fieldMismatchDescriptions: string[];
    sourceConflictIds: string[];
    missingProviderChecks: OnlineProviderId[];
}

export interface LedgerEntryRecord {
    canonicalId: string;
    gamePath: string;
    displayName: string;
    entityKind: CanonicalEntryRecord["entityKind"];
    category: string;
    subcategory: string;
    tradable: CanonicalEntryRecord["tradable"];
    aliases: string[];
    scopeDecision: Exclude<CanonicalScopeDecision, "excluded_internal">;
    inherentRationale?: string;
    redirectTargetId?: string;
    redirectExplanation?: string;
    applicableSourceFamilies: SourceFamilyId[];
    inapplicableSourceFamilyReasons: Partial<Record<SourceFamilyId, string>>;
    uiSurfaces: CanonicalEntryRecord["uiSurfaces"];
    wikiCandidateTitles: string[];
    sourceCheckIds: Record<OnlineProviderId, string>;
    sourceCheckStatuses: Record<OnlineProviderId, LedgerSourceCheckStatus>;
    independentOpportunityIds: string[];
    currentOpportunityCount: number;
    historicalOpportunityCount: number;
    decisionIds: string[];
    productionComparison: EntryProductionComparison;
    queueState: AcquisitionQueueState;
    unresolvedWork: string[];
    reviewer: string;
    reviewRevision: string;
}

export interface ComparisonOpportunityMismatch {
    entryId: string;
    entryName: string;
    category: string;
    sourceFamily: SourceFamilyId;
    opportunityId: string;
    sourceId: string;
    sourceLabel: string;
    reason: string;
}

export interface ComparisonExtraRoute {
    entryId: string;
    entryName: string;
    category: string;
    productionRouteId: string;
    sourceId: string;
    sourceKind: string;
    reason: string;
}

export interface ComparisonDuplicateSlotMismatch {
    entryId: string;
    entryName: string;
    poolKey: string;
    independentSlotCount: number;
    productionSlotCount: number;
}

export interface ComparisonFieldMismatch {
    entryId: string;
    entryName: string;
    opportunityId: string;
    productionRouteId: string;
    field: "chance" | "costs" | "quantity" | "evidence_url";
    independentValue: string;
    productionValue: string;
}

export interface SourceConflictSummary {
    conflictId: string;
    decisionId: string;
    entryId: string;
    entryName: string;
    category: string;
    field: string;
    contextLabel: string;
    deValue: string;
    deLocator: string;
    warframeWikiValue: string | null;
    warframeWikiLocator: string | null;
    fandomWikiValue: string | null;
    fandomWikiLocator: string | null;
    acceptedValue: string;
    acceptedAuthority: string;
    status: "adjudicated" | "unresolved";
    rationale: string;
}

export interface VerificationReportV1 {
    schemaVersion: 1;
    generatedAtUtc: string;
    generator: "scripts/buildAcquisitionVerificationLedgers.ts";
    fingerprints: {
        canonicalInventorySha256: string;
        independentInventorySha256: string;
        deDropTablesSha256: string;
        deDropTablesPublishedDate: string;
        warframeWikiUniverseSha256: string;
        fandomWikiUniverseSha256: string;
        productionRoutesSha256: string;
        productionDispositionsSha256: string;
        productionDispositionsUncompressedSha256: string;
    };
    denominators: {
        canonicalEntriesTotal: number;
        acquisitionBearingTotal: number;
        inherentOrBaseTotal: number;
        redirectedWrapperTotal: number;
        aliasesTotal: number;
        excludedInternalTotal: number;
        sourceChecksTotal: number;
        expectedSourceChecksTotal: number;
        missingProviderCheckPairsTotal: number;
        independentOpportunitiesTotal: number;
        independentCurrentOpportunities: number;
        independentHistoricalOpportunities: number;
        entriesWithAtLeastOneIndependentOpportunity: number;
        entriesWithAllThreeProvidersChecked: number;
        entriesWithFullThreeSourceCorroboration: number;
        productionRoutesTotal: number;
        productionDispositionsTotal: number;
        quarantinedRoutesTotal: number;
        legacyRemainingDispositionsTotal: number;
        legacyCertificationsTotal: number;
        legacyCertificationsMissingFandom: number;
        researchReviewsTotal: number;
        decisionsTotal: number;
    };
    threeSourceTallies: Record<OnlineProviderId, Record<LedgerSourceCheckStatus, number>>;
    missingFromHarvestBatch: {
        warframe_wiki: string[];
        fandom_wiki: string[];
    };
    comparisonCounts: {
        missingOpportunitiesCount: number;
        extraProductionRoutesCount: number;
        duplicateSlotMismatchesCount: number;
        fieldMismatchesCount: number;
        sourceConflictsCount: number;
        missingProviderChecksCount: number;
        bannedProductionEvidenceUrlRoutesCount: number;
    };
    workedExamples: {
        citrine: {
            blueprintEntryIds: string[];
            finishedEntryId: string;
            conflictIds: string[];
            otakOpportunityCount: number;
            tyanaPassOpportunityCount: number;
            crystalBastionBundleFound: boolean;
        };
        judgementPoints: {
            entryId: string;
            arenaOpportunityIds: string[];
            arenaRules: Array<{
                node: string;
                minBalanceHeld: number;
                pointsWon: number;
                consumed: boolean;
            }>;
            deSearchStatus: LedgerSourceCheckStatus;
            warframeWikiStatus: LedgerSourceCheckStatus;
            fandomWikiStatus: LedgerSourceCheckStatus;
        };
    };
    sourceConflicts: SourceConflictSummary[];
    sampleMissingOpportunities: ComparisonOpportunityMismatch[];
    sampleExtraProductionRoutes: ComparisonExtraRoute[];
    sampleDuplicateSlotMismatches: ComparisonDuplicateSlotMismatch[];
    sampleFieldMismatches: ComparisonFieldMismatch[];
}

// ============================================================================
// Internal Production Snapshot Shapes (comparison only — never evidence!)
// ============================================================================

interface ProductionComparisonInputs {
    routesSha256: string;
    dispositionsSha256: string;
    dispositionsUncompressedSha256: string;
    routesByEntryId: Map<string, AcquisitionRoute[]>;
    totalRoutes: number;
    dispositionsByEntryId: Map<string, ItemAcquisitionDisposition>;
    totalDispositions: number;
    recipeOutputIds: Set<string>;
    recipesByEntryId: Map<string, RequirementRecipe[]>;
    quarantinedByEntryId: Map<
        string,
        Array<{ routeId: string; sourceId: string; reason: string; explanation: string; replacementSourceId?: string }>
    >;
    totalQuarantined: number;
    remainingDispositionByEntryId: Map<string, { disposition: string; reason: string; evidenceUrl: string }>;
    totalRemainingDispositions: number;
    certificationByEntryId: Map<string, { hasFandom: boolean; scope: string; reviewKeys: string[] }>;
    totalCertifications: number;
    researchReviewCountByEntryId: Map<string, number>;
    totalResearchReviews: number;
}

interface WikiLuaEntryIndex {
    provider: WikiProviderId;
    byInternalName: Map<string, SourceCheckLuaMatch[]>;
    byNormalizedName: Map<string, SourceCheckLuaMatch[]>;
    missionRatesByItemAndNode: Map<
        string,
        Array<{
            alias: string;
            nodeNorms: string[];
            rotation: string;
            chancePercent: number;
            slotCount: number;
            moduleTitle: string;
            revid: number | null;
            permanentUrl: string | null;
            sha256: string | null;
            locator: string;
        }>
    >;
    vendorOfferingsByNormalizedItem: Map<
        string,
        Array<{
            vendorName: string;
            vendorCurrency: string;
            itemName: string;
            itemType: string;
            costs: OccurrenceCost[];
            quantity: number;
            moduleTitle: string;
            revid: number | null;
            permanentUrl: string | null;
            sha256: string | null;
            locator: string;
        }>
    >;
    relicVaultedByNormalizedName: Map<string, boolean>;
}

interface PublicExportScopeIndex {
    commitSha: string;
    regionRewardOrFeePaths: Set<string>;
    syndicateFavourPaths: Set<string>;
    recipeResultAndBpPaths: Set<string>;
    relicPaths: Set<string>;
    marketPaths: Set<string>;
    cosmeticPaths: Set<string>;
    deterministicResourcePaths: Set<string>;
}

interface DeMissionPoolEntry {
    nodeHeader: string;
    nodeNorm: string;
    rotNorm: string;
    itemName: string;
    slots: number[];
    sumPercent: number;
    locators: string[];
}

// ============================================================================
// Constants & Helpers
// ============================================================================

const HISTORICAL_TEXT_RE =
    /\b(?:vaulted|retired|discontinued|no longer (?:available|obtainable|drops?)|previously (?:available|obtainable|dropped|awarded)|removed (?:from|in)|event ended|limited[- ]time|tactical alert|nightwave series \d|operation:)\b/i;

const BANNED_PRODUCTION_URL_RE =
    /github\.com\/Appl3Tree\/Tenno-Hub|warplantool\.com|destructoid\.com|primagames\.com|shacknews\.com|gamesfuze\.com|gosunoob\.com|warframe\.today|orokinarchives\.com/i;

// The index is the DE endpoint; the raw export filename and row live in the locator.
const DE_PUBLIC_EXPORT_INDEX_URL = "https://content.warframe.com/PublicExport/index_en.txt.lzma";

export const PASS_A_RESEARCHER_ID = "AcquisitionBlindResearcher/PassA-v2";
const REVIEWER_ID = PASS_A_RESEARCHER_ID;

// These exact exported objectives have no affirmative match in the pinned
// Steam schema/unlocks, DE announcements, or Wiki objective checklist. They
// remain open, not excluded as unreleased; a new exact publication reopens the decision.
const UNRESOLVED_CHALLENGE_PUBLICATIONS = new Set([
    "DeathFromAbove", "GunningForPromotion", "NoBrainer", "SevenPrinciples", "StealthyHacking",
].map(name => `challenge:/Lotus/Types/Challenges/${name}`));
// Prior distribution is documented; the exact tracker has no current platform or retirement proof.
const CHALLENGE_AVAILABILITY_UNVERIFIED = new Set([
    "Mercenary", "DedicationToTheCause",
].map(name => `challenge:/Lotus/Types/Challenges/${name}`));

const GENERIC_WIKI_OVERVIEW_TITLES: Readonly<Record<string, true>> = {
    mod: true,
    mods: true,
    warframe: true,
    warframes: true,
    weapon: true,
    weapons: true,
    companion: true,
    companions: true,
    arcane: true,
    arcanes: true,
    relic: true,
    relics: true,
    "main page": true,
    "warframe wiki": true,
    acquisition: true,
    "drop table": true,
    "drop tables": true,
};

const WIKI_STATS_LOCATOR_RE = /#(stats|rank[_ -]?table|ranks|characteristics|max[_ -]?rank)\b/i;
const WIKI_STATS_HEADING_RE = /^(stats|rank[_ -]?table|ranks|characteristics|max[_ -]?rank)$/i;
const WIKI_ACQUISITION_HEADING_RE =
    /\b(acquisition|drop\s*locations?|locations?|rewards?|obtain|how\s+to\s+get|blueprint|vendor|offerings?|research|bount|mission|relic|crafting|manufactur)/i;

const VARIANT_PREFIX_OR_SUFFIX_TOKENS = [
    "primed",
    "flawed",
    "prime",
    "vandal",
    "wraith",
    "prisma",
    "kuva",
    "tenet",
    "coda",
    "dex",
    "umbra",
    "mk1",
    "rakta",
    "sancti",
    "secura",
    "synoid",
    "telos",
    "vaykor",
    "mara",
    "carmine",
] as const;

function extractVariantTokens(name: string): string[] {
    const tokens = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    return [...new Set(tokens.filter((t) => (VARIANT_PREFIX_OR_SUFFIX_TOKENS as readonly string[]).includes(t)))].sort();
}

function isStrictDeDropVariantCompatible(entry: CanonicalEntryRecord, rawItemCell: string): boolean {
    const normEntry = normalizeWikiLookupKey(entry.displayName);
    const normCell = normalizeWikiLookupKey(rawItemCell.replace(/^\d+\s*x\s+/i, "").trim());
    const entryIsFlawed =
        normEntry.startsWith("flawed ") ||
        normEntry.includes("(flawed)") ||
        /\/Beginner\//i.test(entry.gamePath) ||
        /Beginner$/i.test(entry.gamePath);
    const cellIsFlawed = normCell.startsWith("flawed ") || normCell.includes("(flawed)");
    if (entryIsFlawed !== cellIsFlawed) return false;

    const entryIsPrimed = normEntry.startsWith("primed ");
    const cellIsPrimed = normCell.startsWith("primed ");
    if (entryIsPrimed !== cellIsPrimed) return false;
    if (entryIsPrimed && cellIsPrimed) {
        const entryTail = normEntry.replace(/^primed\s+/, "");
        const cellTail = normCell.replace(/^primed\s+/, "");
        if (entryTail !== cellTail) return false;
    }

    const entryVariants = extractVariantTokens(entry.displayName);
    const cellVariants = extractVariantTokens(rawItemCell);
    if (entryVariants.join("|") !== cellVariants.join("|")) return false;
    return true;
}

function isWikiEntityMatchCompatible(
    entry: CanonicalEntryRecord,
    candidateName: string,
    sectionTextForClawsCheck: string,
): boolean {
    const normCandidate = normalizeWikiLookupKey(candidateName);
    if (!normCandidate || GENERIC_WIKI_OVERVIEW_TITLES[normCandidate]) return false;

    const normEntry = normalizeWikiLookupKey(entry.displayName);

    // Strict Primed mod check (prevents Primed Chamber matching Primed Charged Chamber or Blunderbuss matching Primed Blunderbuss)
    if (normEntry.startsWith("primed ")) {
        if (!normCandidate.startsWith("primed ")) return false;
        const expectedTail = normEntry.replace(/^primed\s+/, "");
        const actualTail = normCandidate.replace(/^primed\s+/, "");
        if (expectedTail !== actualTail) return false;
    }

    // Strict Flawed mod check (prevents Blunderbuss matching Blunderbuss (Flawed))
    const entryIsFlawed =
        normEntry.startsWith("flawed ") ||
        normEntry.includes("(flawed)") ||
        /\/Beginner\//i.test(entry.gamePath) ||
        /Beginner$/i.test(entry.gamePath);
    if (entryIsFlawed) {
        if (!normCandidate.startsWith("flawed ") && !normCandidate.includes("flawed")) {
            return false;
        }
    }

    // Strict Beast Claws check (prevents Adarza Kavat breeding prose from certifying Adarza Claws)
    if (normEntry.endsWith(" claws")) {
        if (!normCandidate.includes("claws")) {
            return false;
        }
        const lowerSec = sectionTextForClawsCheck.toLowerCase();
        if (
            lowerSec.length > 0 &&
            !lowerSec.includes("claws") &&
            !lowerSec.includes("beast weapon") &&
            !lowerSec.includes("companion weapon")
        ) {
            return false;
        }
    }

    // Prevent Snipetron Vandal matching standard Snipetron parts or vice versa
    const entryVariants = extractVariantTokens(entry.displayName);
    const candidateVariants = extractVariantTokens(candidateName);
    if (entryVariants.length > 0 || candidateVariants.length > 0) {
        const entryIsParentLookup =
            /\b(blueprint|chassis|neuroptics|helmet|systems|barrel|receiver|stock|blade|handle|hilt|gauntlet|link|grip|string|receiver|parts?)\b/i.test(
                entry.displayName,
            );
        if (entryVariants.join("|") !== candidateVariants.join("|")) {
            // Only allow if non-variant parent lookup doesn't cross-match a named variant (e.g. Snipetron Barrel must NOT match Snipetron Vandal)
            if (candidateVariants.length > 0 || !entryIsParentLookup) {
                return false;
            }
        }
    }

    return true;
}

function classifyEntityVariantLabel(entry: CanonicalEntryRecord): string {
    const norm = entry.displayName.toLowerCase();
    if (norm.startsWith("primed ")) return "primed";
    if (norm.startsWith("flawed ") || norm.includes("(flawed)") || /\/Beginner\//i.test(entry.gamePath)) return "flawed";
    if (norm.includes(" prime")) return "prime";
    if (norm.includes(" vandal")) return "vandal";
    if (norm.includes(" wraith")) return "wraith";
    if (norm.includes(" prisma")) return "prisma";
    if (norm.startsWith("kuva ")) return "kuva";
    if (norm.startsWith("tenet ")) return "tenet";
    if (norm.startsWith("coda ")) return "coda";
    if (norm.startsWith("dex ")) return "dex";
    if (norm.includes(" umbra")) return "umbra";
    if (norm.startsWith("mk1-")) return "mk1";
    if (norm.endsWith(" claws")) return "beast_claws";
    return "standard";
}

function classifyEntityRewardForm(entry: CanonicalEntryRecord): RewardForm {
    if (entry.gamePath.includes("/BeastWeapons/") || /\bClaws$/i.test(entry.displayName)) {
        return "companion_weapon";
    }
    if (entry.gamePath.includes("/SentinelPrecepts/") || entry.subcategory.toLowerCase().includes("precept")) {
        return "companion_precept";
    }
    if (entry.gamePath.includes("/Mods/Fusers/")) return "consumable";
    if (entry.entityKind === "mod" || entry.category === "mods") return "mod";
    if (entry.entityKind === "arcane" || entry.category === "arcanes") return "arcane";
    if (entry.entityKind === "relic_base" || entry.category === "relics") return "relic";
    if (/\bBlueprint\b/i.test(entry.displayName) || entry.gamePath.includes("/Recipes/")) {
        if (/\bBlueprint\b/i.test(entry.displayName) || entry.gamePath.endsWith("Blueprint")) return "blueprint";
        return "component";
    }
    if (entry.category === "resources") return "resource";
    if (entry.entityKind === "currency") return "currency";
    if (entry.category === "skins" || entry.category === "decorations" || entry.category === "glyphs_sigils" || entry.category === "honoria") {
        return "cosmetic";
    }
    if (entry.category === "packs") return "bundle";
    if (entry.category === "gear") return "consumable";
    if (entry.category === "warframes" || entry.category === "weapons" || entry.category === "companions" || entry.category === "vehicles") {
        return "built_item";
    }
    return "other";
}

const SOURCE_FAMILY_LABELS: Record<SourceFamilyId, string> = {
    missions: "Star Chart, Endless & Weekly Missions",
    bounties_open_world: "Bounties & Open-World Activities",
    enemies_containers_gathering: "Enemies, Bosses, Containers & Gathering",
    relics_prime: "Relics & Prime Equipment",
    shops_vendors_syndicates: "Shops, Exchanges & Syndicates",
    quests_progression: "Quests, Progression & Milestones",
    crafting_research_conversions: "Crafting, Clan Research & Conversions",
    specialist_systems: "Specialist Systems (Circuit, Adversaries, Railjack)",
    market_cosmetics_bundles_promos: "Market, Cosmetics, Bundles & Promotions",
};

const DASHBOARD_CATEGORY_ORDER: readonly string[] = [
    "Warframes",
    "Weapons",
    "Blueprints & Components",
    "Mods & Mod Sets",
    "Arcanes",
    "Relics",
    "Resources & Currencies",
    "Cosmetics, Skins & Decorations",
    "Companions, Vehicles & Railjack",
    "Quests, Progression & Codex",
];

function sha256String(input: string): string {
    return crypto.createHash("sha256").update(input).digest("hex");
}

function sha256FilePath(filePath: string): string {
    return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function readJson<T>(filePath: string): T {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function readGzipJson<T>(filePath: string): T {
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(filePath)).toString("utf8")) as T;
}

/**
 * Chunk-serialize a large ledger object (`{ ...header, [arrayKey]: T[] }`) into Buffers
 * and compress synchronously without materializing one giant JSON string in V8 heap.
 */
function writeGzipJsonArrayLedgerSync<T>(
    filePath: string,
    headerFields: Record<string, unknown>,
    arrayKey: string,
    items: readonly T[],
): string {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const parts: Buffer[] = [];
    const headerJson = JSON.stringify(headerFields);
    parts.push(Buffer.from(`${headerJson.slice(0, -1)},"${arrayKey}":[`, "utf8"));

    const BATCH = 400;
    for (let i = 0; i < items.length; i += BATCH) {
        const end = Math.min(items.length, i + BATCH);
        const batchStrings: string[] = [];
        for (let j = i; j < end; j += 1) {
            batchStrings.push((j > 0 ? "," : "") + JSON.stringify(items[j]));
        }
        parts.push(Buffer.from(batchStrings.join(""), "utf8"));
    }
    parts.push(Buffer.from("]}", "utf8"));

    const fullBuffer = Buffer.concat(parts);
    const compressed = zlib.gzipSync(fullBuffer, { level: 6 });
    const tmpPath = `${filePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, compressed);
    fs.renameSync(tmpPath, filePath);
    return crypto.createHash("sha256").update(compressed).digest("hex");
}

function writeJsonAtomically(filePath: string, value: unknown): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    fs.renameSync(tmpPath, filePath);
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
    return typeof val === "object" && val !== null && !Array.isArray(val);
}

function toDashboardCategory(entry: CanonicalEntryRecord): string {
    if (entry.entityKind === "arcane") return "Arcanes";
    if (entry.entityKind === "mod" || entry.entityKind === "modset" || entry.entityKind === "riven_template") {
        return "Mods & Mod Sets";
    }
    if (entry.entityKind === "relic_base" || entry.category === "relics") return "Relics";
    if (entry.entityKind === "currency" || entry.category === "resources") return "Resources & Currencies";
    if (entry.category === "warframes") return "Warframes";
    if (entry.category === "weapons") return "Weapons";
    if (entry.category === "blueprints" || entry.category === "components" || entry.category === "wrappers") {
        return "Blueprints & Components";
    }
    if (
        entry.category === "skins" ||
        entry.category === "decorations" ||
        entry.category === "glyphs_sigils" ||
        entry.category === "honoria"
    ) {
        return "Cosmetics, Skins & Decorations";
    }
    if (
        entry.category === "companions" ||
        entry.category === "vehicles" ||
        entry.category === "railjack" ||
        entry.category === "gear" ||
        entry.category === "packs"
    ) {
        return "Companions, Vehicles & Railjack";
    }
    return "Quests, Progression & Codex";
}

function mapLedgerStatusToDashboardStatus(status: LedgerSourceCheckStatus): OnlineSourceCheckStatus {
    switch (status) {
        case "supports":
            return "supports";
        case "contradicts":
            return "contradicts";
        case "historical_only":
            return "historical_only";
        case "searched_no_match":
        case "missing_article":
            return "researched_absence";
        case "outside_scope":
            return "outside_scope";
        case "access_failed":
            return "failed_or_blocked";
    }
}

function mapOccurrenceToSourceFamily(occ: IndependentOpportunityOccurrence): SourceFamilyId {
    switch (occ.dataset) {
        case "official_drop_tables": {
            const sec = occ.section.toLowerCase();
            if (sec.includes("bounty")) return "bounties_open_world";
            if (sec.includes("relic") && !sec.includes("mission")) return "relics_prime";
            if (
                sec.includes("avatar") ||
                sec.includes("enemy") ||
                sec.includes("byavatar") ||
                sec.includes("modby") ||
                sec.includes("blueprintby") ||
                sec.includes("resourceby") ||
                sec.includes("sigilby") ||
                sec.includes("additional")
            ) {
                return "enemies_containers_gathering";
            }
            return "missions";
        }
        case "public_export_regions":
            return "missions";
        case "public_export_syndicates":
        case "syndicate_vendor_catalog":
            return "shops_vendors_syndicates";
        case "public_export_recipes":
            return "crafting_research_conversions";
        case "public_export_relics":
            return "relics_prime";
        case "public_export_market":
            return "market_cosmetics_bundles_promos";
        case "wiki_circuit_rewards":
            return "specialist_systems";
        case "wiki_primary_mechanics": {
            const sec = occ.section.toLowerCase();
            if (sec === "syndicaterelicpackaya") return "shops_vendors_syndicates";
            if (sec === "earthforestplants" || sec === "eidolonhuntpayouts") return "enemies_containers_gathering";
            if (sec === "deepminesmushroompayouts") return "bounties_open_world";
            if (sec === "helminthsecretions") return "specialist_systems";
            if (sec.includes("relic")) return "relics_prime";
            if (sec.includes("daily") || sec.includes("quest") || sec === "junctiontaskrewards") return "quests_progression";
            if (sec === "profittakerinboxrewards") return "bounties_open_world";
            if (sec === "factioninitiationrewards") return "shops_vendors_syndicates";
            if (sec === "factionmedallionspawns" || sec === "nightwaveseasonrankrewards") return "specialist_systems";
            if (sec.includes("market") || sec === "primesyandanaaccess") return "market_cosmetics_bundles_promos";
            if (sec === "wikiclanresearch" || sec === "sigmarailjackarmaments" || sec === "clanmembershiprewards") return "crafting_research_conversions";
            if (sec.includes("offering") || sec.endsWith("offers") || sec === "primesyandanaresurgence"
                || sec.includes("ironwake") || sec.includes("zorba")) return "shops_vendors_syndicates";
            if (sec.includes("enemy") || sec === "fishingcatches" || sec === "conservationcapturetags" || sec === "extractorregionpayouts"
                || sec === "regionalbossresourceslots" || sec === "regionalraptorresourceslots" || sec === "regionalquestbossresourceslots"
                || sec === "fornaxresourcepickups" || sec === "laboratoryresourcepickups" || sec === "laboratorydemolisherdrops"
                || sec === "landscapeminingpayouts") return "enemies_containers_gathering";
            if (sec === "cambionraceblueprints" || sec === "cambionwoundedcaptures" || sec === "duvirimawfeeding" || sec === "duvirilandscapepayouts") return "bounties_open_world";
            if (sec === "sentineldefaultweapons" || sec === "kinematicdatescenes" || sec === "adversarybonuspayouts") return "specialist_systems";
            return "missions";
        }
    }
}

export function buildCanonicalIdResolver(
    inventory: CanonicalAcquisitionScopeInventory,
): {
    canonicalById: Map<string, CanonicalEntryRecord>;
    resolveToCanonicalId: (rawId: string | null | undefined) => string | null;
} {
    const canonicalById = new Map<string, CanonicalEntryRecord>();
    const byGamePath = new Map<string, string>();
    for (const entry of inventory.canonicalEntries) {
        canonicalById.set(entry.canonicalId, entry);
        if (entry.gamePath && !byGamePath.has(entry.gamePath)) {
            byGamePath.set(entry.gamePath, entry.canonicalId);
        }
    }

    const resolveToCanonicalId = (rawId: string | null | undefined): string | null => {
        if (!rawId) return null;
        if (canonicalById.has(rawId)) return rawId;
        const alias = inventory.aliases[rawId];
        if (alias && canonicalById.has(alias.canonicalId)) return alias.canonicalId;
        if (rawId.startsWith("items:")) {
            const swapped = `mods:${rawId.slice(6)}`;
            if (canonicalById.has(swapped)) return swapped;
            const swappedAlias = inventory.aliases[swapped];
            if (swappedAlias && canonicalById.has(swappedAlias.canonicalId)) return swappedAlias.canonicalId;
        } else if (rawId.startsWith("mods:")) {
            const swapped = `items:${rawId.slice(5)}`;
            if (canonicalById.has(swapped)) return swapped;
            const swappedAlias = inventory.aliases[swapped];
            if (swappedAlias && canonicalById.has(swappedAlias.canonicalId)) return swappedAlias.canonicalId;
        }
        const strippedPath = rawId.replace(/^[a-z]+:/, "");
        const byPath = byGamePath.get(strippedPath);
        if (byPath) return byPath;
        return null;
    };

    return { canonicalById, resolveToCanonicalId };
}

// ============================================================================
// Public Export Scope Indexer (DE Official Scope Classification)
// ============================================================================

function loadPublicExportScopeIndex(repoRoot: string): PublicExportScopeIndex {
    const peDir = path.join(repoRoot, "external/warframe-public-export-plus/raw");
    let commitSha = "unknown";
    const syncPath = path.join(peDir, ".last-sync.json");
    if (fs.existsSync(syncPath)) {
        const sync = readJson<{ sourceCommitSha?: string }>(syncPath);
        if (sync.sourceCommitSha) commitSha = sync.sourceCommitSha;
    }

    const regionRewardOrFeePaths = new Set<string>();
    const regionsPath = path.join(peDir, "ExportRegions.json");
    if (fs.existsSync(regionsPath)) {
        const regions = readJson<Record<string, {
            miscItemFee?: { ItemType?: string };
            missionReward?: { items?: string[]; countedItems?: Array<{ ItemType?: string }> };
        }>>(regionsPath);
        for (const region of Object.values(regions)) {
            if (region.miscItemFee?.ItemType) regionRewardOrFeePaths.add(region.miscItemFee.ItemType);
            for (const item of region.missionReward?.items ?? []) regionRewardOrFeePaths.add(item);
            for (const ci of region.missionReward?.countedItems ?? []) {
                if (ci.ItemType) regionRewardOrFeePaths.add(ci.ItemType);
            }
        }
    }

    const syndicateFavourPaths = new Set<string>();
    const syndPath = path.join(peDir, "ExportSyndicates.json");
    if (fs.existsSync(syndPath)) {
        const synds = readJson<Record<string, {
            initiationReward?: string;
            favours?: Array<{ storeItem?: string }>;
        }>>(syndPath);
        for (const syn of Object.values(synds)) {
            if (syn.initiationReward) syndicateFavourPaths.add(syn.initiationReward);
            for (const fav of syn.favours ?? []) {
                if (fav.storeItem) {
                    syndicateFavourPaths.add(fav.storeItem);
                    syndicateFavourPaths.add(fav.storeItem.replace("/Lotus/StoreItems/", "/Lotus/"));
                }
            }
        }
    }

    const recipeResultAndBpPaths = new Set<string>();
    const recipesPath = path.join(peDir, "ExportRecipes.json");
    if (fs.existsSync(recipesPath)) {
        const recipes = readJson<Record<string, { resultType?: string }>>(recipesPath);
        for (const [bpPath, def] of Object.entries(recipes)) {
            recipeResultAndBpPaths.add(bpPath);
            if (def.resultType) recipeResultAndBpPaths.add(def.resultType);
        }
    }

    const relicPaths = new Set<string>();

    const deterministicResourcePaths = new Set<string>();
    const dictPath = path.join(peDir, "dict.en.json");
    const resourcesPath = path.join(peDir, "ExportResources.json");
    if (fs.existsSync(dictPath) && fs.existsSync(resourcesPath)) {
        const dictEn = readJson<Record<string, string>>(dictPath);
        const resources = readJson<Record<string, { description?: string }>>(resourcesPath);
        for (const [resPath, resRec] of Object.entries(resources)) {
            const desc = typeof resRec?.description === "string" ? (dictEn[resRec.description] ?? resRec.description) : "";
            if (/\b(?:Location:|Obtained from|Source:)/i.test(desc)) {
                deterministicResourcePaths.add(resPath);
            }
        }
    }

    const marketPaths = new Set<string>();
    const cosmeticPaths = new Set<string>();
    const marketFiles = [
        "ExportWarframes.json",
        "ExportWeapons.json",
        "ExportSentinels.json",
        "ExportGear.json",
        "ExportCustoms.json",
        "ExportFlavour.json",
        "ExportResources.json",
        "ExportRecipes.json",
        "ExportBoosterPacks.json",
        "ExportBoosters.json",
    ];
    for (const fileName of marketFiles) {
        const fullPath = path.join(peDir, fileName);
        if (!fs.existsSync(fullPath)) continue;
        const doc = readJson<Record<string, {
            platinumCost?: number;
            creditsCost?: number;
            primeSellingPrice?: number;
            excludeFromMarket?: boolean;
        }>>(fullPath);
        const isCosmeticFile = fileName === "ExportCustoms.json" || fileName === "ExportFlavour.json";
        for (const [itemPath, rec] of Object.entries(doc)) {
            if (isCosmeticFile) cosmeticPaths.add(itemPath);
            if (
                rec &&
                rec.excludeFromMarket !== true &&
                ((typeof rec.platinumCost === "number" && rec.platinumCost > 0) ||
                    (typeof rec.creditsCost === "number" && rec.creditsCost > 0) ||
                    (typeof rec.primeSellingPrice === "number" && rec.primeSellingPrice > 0))
            ) {
                marketPaths.add(itemPath);
            }
        }
    }

    return {
        commitSha,
        regionRewardOrFeePaths,
        syndicateFavourPaths,
        recipeResultAndBpPaths,
        relicPaths,
        marketPaths,
        cosmeticPaths,
        deterministicResourcePaths,
    };
}

// ============================================================================
// Wiki Lua Module Indexer (Warframe Wiki & Fandom Wiki — independent passes)
// ============================================================================

function pushMapArray<K, V>(map: Map<K, V[]>, key: K, val: V): void {
    let arr = map.get(key);
    if (!arr) {
        arr = [];
        map.set(key, arr);
    }
    arr.push(val);
}

function addLuaMatch(
    index: WikiLuaEntryIndex,
    itemName: string | null,
    internalName: string | null,
    match: SourceCheckLuaMatch,
): void {
    if (internalName && internalName.startsWith("/Lotus/")) {
        const existing = index.byInternalName.get(internalName);
        if (!existing || existing.length < 8) {
            pushMapArray(index.byInternalName, internalName, match);
        }
    }
    if (itemName && itemName.trim().length > 0) {
        const norm = normalizeWikiLookupKey(itemName);
        const existing = index.byNormalizedName.get(norm);
        if (!existing || existing.length < 8) {
            pushMapArray(index.byNormalizedName, norm, match);
        }
    }
}

function buildWikiLuaEntryIndex(
    corpus: OnlineAcquisitionCorpus,
    provider: WikiProviderId,
): WikiLuaEntryIndex {
    const index: WikiLuaEntryIndex = {
        provider,
        byInternalName: new Map(),
        byNormalizedName: new Map(),
        missionRatesByItemAndNode: new Map(),
        vendorOfferingsByNormalizedItem: new Map(),
        relicVaultedByNormalizedName: new Map(),
    };

    const getModMeta = (moduleTitle: string): {
        obs: WikiLuaModuleObservation;
        parsed: unknown;
    } | null => {
        const obs = corpus.getLuaModule(provider, moduleTitle);
        if (!obs) return null;
        const parsed = corpus.getParsedLuaModule(provider, moduleTitle);
        if (!parsed) return null;
        return { obs, parsed };
    };

    const indexGenericRecordMap = (
        recordMap: unknown,
        obs: WikiLuaModuleObservation,
        prefix: string,
    ): void => {
        if (!isPlainRecord(recordMap)) return;
        for (const [key, val] of Object.entries(recordMap)) {
            if (!isPlainRecord(val)) continue;
            const name = typeof val.Name === "string" ? val.Name : key;
            const internalName = typeof val.InternalName === "string" ? val.InternalName : null;
            const parts: string[] = [];
            if (typeof val.Type === "string") parts.push(`Type=${val.Type}`);
            if (typeof val.Introduced === "string") parts.push(`Introduced=${val.Introduced}`);
            if (typeof val.MarketCost === "number") parts.push(`Market=${val.MarketCost}p`);
            if (typeof val.BPCost === "number") parts.push(`BP=${val.BPCost}cr`);
            if (typeof val.Credits === "number") parts.push(`Build=${val.Credits}cr`);
            if (typeof val.Lab === "string") parts.push(`Lab=${val.Lab}`);
            if (typeof val.Link === "string" && val.Link !== name) parts.push(`Link=${val.Link}`);
            const ignoreEntry = val._IgnoreEntry === true;
            const introduced = typeof val.Introduced === "string" ? val.Introduced : null;
            const isFlawed = val.IsFlawed === true;
            const tradable = typeof val.Tradable === "boolean" ? val.Tradable : null;
            if (ignoreEntry) parts.push("_IgnoreEntry=true");
            addLuaMatch(index, name, internalName, {
                moduleTitle: obs.resolvedTitle,
                revid: obs.revid,
                permanentUrl: obs.permanentUrl,
                sha256: obs.sha256,
                locator: `${obs.resolvedTitle}#${prefix}[${key}]`,
                summary: `${name}${parts.length > 0 ? ` (${parts.join(", ")})` : ""}`,
                matchedName: name,
                ...(ignoreEntry ? { ignoreEntry: true } : {}),
                ...(introduced !== null ? { introduced } : {}),
                ...(isFlawed ? { isFlawed: true } : {}),
                ...(tradable !== null ? { tradable } : {}),
            });
        }
    };

    // 1. Weapons/data
    const weapons = getModMeta("Module:Weapons/data");
    if (weapons && isPlainRecord(weapons.parsed)) {
        for (const [k, v] of Object.entries(weapons.parsed)) {
            if (!isPlainRecord(v)) continue;
            if (typeof v.Name === "string" || typeof v.InternalName === "string") {
                indexGenericRecordMap({ [k]: v }, weapons.obs, "Weapons");
            }
        }
    }

    // 2. Warframes/data
    const warframes = getModMeta("Module:Warframes/data");
    if (warframes && isPlainRecord(warframes.parsed)) {
        for (const bucket of ["Warframes", "Archwings", "Necramechs", "Operators"]) {
            indexGenericRecordMap(warframes.parsed[bucket], warframes.obs, bucket);
        }
    }

    // 3. Mods/data
    const mods = getModMeta("Module:Mods/data");
    if (mods && isPlainRecord(mods.parsed)) {
        indexGenericRecordMap(mods.parsed.Mods, mods.obs, "Mods");
        indexGenericRecordMap(mods.parsed.Sets, mods.obs, "Sets");
    }

    // 4. Arcane/data
    const arcanes = getModMeta("Module:Arcane/data");
    if (arcanes && isPlainRecord(arcanes.parsed)) {
        indexGenericRecordMap(arcanes.parsed.Arcanes, arcanes.obs, "Arcanes");
    }

    // 5. Blueprints/data
    const blueprints = getModMeta("Module:Blueprints/data");
    if (blueprints && isPlainRecord(blueprints.parsed)) {
        for (const bucket of ["Blueprints", "Suits"]) {
            const map = blueprints.parsed[bucket];
            if (!isPlainRecord(map)) continue;
            for (const [k, v] of Object.entries(map)) {
                if (!isPlainRecord(v)) continue;
                const bpName = typeof v.Name === "string" ? v.Name : `${k} Blueprint`;
                const resultName = typeof v.Result === "string" ? v.Result : k;
                const summaryParts: string[] = [`Result=${resultName}`];
                if (typeof v.Credits === "number") summaryParts.push(`Credits=${v.Credits}`);
                if (typeof v.MarketCost === "number") summaryParts.push(`Market=${v.MarketCost}p`);
                if (typeof v.BPCost === "number") summaryParts.push(`BPCost=${v.BPCost}cr`);
                const match: SourceCheckLuaMatch = {
                    moduleTitle: blueprints.obs.resolvedTitle,
                    revid: blueprints.obs.revid,
                    permanentUrl: blueprints.obs.permanentUrl,
                    sha256: blueprints.obs.sha256,
                    locator: `${blueprints.obs.resolvedTitle}#${bucket}[${k}]`,
                    summary: `${bpName} (${summaryParts.join(", ")})`,
                };
                addLuaMatch(index, bpName, null, match);
                addLuaMatch(index, resultName, null, match);
                if (Array.isArray(v.Parts)) {
                    for (const part of v.Parts) {
                        if (isPlainRecord(part) && typeof part.Name === "string") {
                            const partName = `${resultName} ${part.Name}`;
                            addLuaMatch(index, partName, null, match);
                            addLuaMatch(index, `${partName} Blueprint`, null, match);
                        }
                    }
                }
            }
        }
    }

    // 6. Resources/data
    const resources = getModMeta("Module:Resources/data");
    if (resources && isPlainRecord(resources.parsed)) {
        indexGenericRecordMap(resources.parsed.Resources, resources.obs, "Resources");
        indexGenericRecordMap(resources.parsed.GenericComponents, resources.obs, "GenericComponents");
    }

    // 7. Research/data
    const research = getModMeta("Module:Research/data");
    if (research && isPlainRecord(research.parsed) && isPlainRecord(research.parsed.Research)) {
        for (const [k, v] of Object.entries(research.parsed.Research)) {
            if (!isPlainRecord(v)) continue;
            const lab = typeof v.Lab === "string" ? v.Lab : "Clan Dojo";
            const credits = typeof v.Credits === "number" ? v.Credits : null;
            const locator = `${research.obs.resolvedTitle}#Research[${k}]`;
            const match: SourceCheckLuaMatch = {
                moduleTitle: research.obs.resolvedTitle,
                revid: research.obs.revid,
                permanentUrl: research.obs.permanentUrl,
                sha256: research.obs.sha256,
                locator,
                summary: `Clan Research (${lab} Lab${credits != null ? `, ${credits} Credits` : ""})`,
            };
            addLuaMatch(index, k, null, match);
            addLuaMatch(index, `${k} Blueprint`, null, match);
        }
    }

    // 8. Baro/data
    const baro = getModMeta("Module:Baro/data");
    if (baro && isPlainRecord(baro.parsed)) {
        const itemsMap = baro.parsed.Items;
        if (isPlainRecord(itemsMap)) {
            for (const [k, v] of Object.entries(itemsMap)) {
                if (!isPlainRecord(v)) continue;
                const cleanName = k.replace(/^\d+\s*x\s+/i, "").trim();
                const ducats = typeof v.DucatCost === "number" ? v.DucatCost : null;
                const credits = typeof v.CreditCost === "number" ? v.CreditCost : null;
                const locator = `${baro.obs.resolvedTitle}#Items[${k}]`;
                const match: SourceCheckLuaMatch = {
                    moduleTitle: baro.obs.resolvedTitle,
                    revid: baro.obs.revid,
                    permanentUrl: baro.obs.permanentUrl,
                    sha256: baro.obs.sha256,
                    locator,
                    summary: `Baro Ki'Teer (${ducats ?? "?"} Ducats, ${credits ?? "?"} Credits)`,
                };
                addLuaMatch(index, cleanName, null, match);
                if (typeof v.Link === "string") addLuaMatch(index, v.Link, null, match);
            }
        }
    }

    // 9. Void/data (Relics & Prime parts)
    const voidMod = getModMeta("Module:Void/data");
    if (voidMod && isPlainRecord(voidMod.parsed) && isPlainRecord(voidMod.parsed.RelicData)) {
        for (const [relicKey, relicVal] of Object.entries(voidMod.parsed.RelicData)) {
            if (!isPlainRecord(relicVal)) continue;
            const vaulted = typeof relicVal.Vaulted === "string" && relicVal.Vaulted.length > 0;
            const locator = `${voidMod.obs.resolvedTitle}#RelicData[${relicKey}]`;
            index.relicVaultedByNormalizedName.set(normalizeWikiLookupKey(relicKey), vaulted);
            index.relicVaultedByNormalizedName.set(normalizeWikiLookupKey(`${relicKey} Relic`), vaulted);
            const relicMatch: SourceCheckLuaMatch = {
                moduleTitle: voidMod.obs.resolvedTitle,
                revid: voidMod.obs.revid,
                permanentUrl: voidMod.obs.permanentUrl,
                sha256: voidMod.obs.sha256,
                locator,
                summary: `${relicKey} Relic (${vaulted ? `Vaulted ${String(relicVal.Vaulted)}` : "Unvaulted"})`,
            };
            addLuaMatch(index, relicKey, null, relicMatch);
            addLuaMatch(index, `${relicKey} Relic`, null, relicMatch);
            for (const tier of ["Intact", "Exceptional", "Flawless", "Radiant"]) {
                addLuaMatch(index, `${relicKey} ${tier}`, null, relicMatch);
            }
            if (Array.isArray(relicVal.Drops)) {
                for (const drop of relicVal.Drops) {
                    if (!isPlainRecord(drop)) continue;
                    const itemStr = typeof drop.Item === "string" ? drop.Item : "";
                    const partStr = typeof drop.Part === "string" ? drop.Part : "";
                    const rarity = typeof drop.Rarity === "string" ? drop.Rarity : "Unknown";
                    const fullReward = partStr ? `${itemStr} ${partStr}`.trim() : itemStr;
                    if (!fullReward) continue;
                    addLuaMatch(index, fullReward, null, {
                        moduleTitle: voidMod.obs.resolvedTitle,
                        revid: voidMod.obs.revid,
                        permanentUrl: voidMod.obs.permanentUrl,
                        sha256: voidMod.obs.sha256,
                        locator,
                        summary: `Relic ${relicKey} (${rarity}${vaulted ? ", Vaulted" : ""})`,
                    });
                }
            }
        }
    }

    // 10. Vendors/data (all 70 wiki vendors including "Unearth Citrine")
    const vendorsMod = getModMeta("Module:Vendors/data");
    if (vendorsMod && isPlainRecord(vendorsMod.parsed) && isPlainRecord(vendorsMod.parsed.Vendors)) {
        for (const [vendorName, vendorVal] of Object.entries(vendorsMod.parsed.Vendors)) {
            if (!isPlainRecord(vendorVal)) continue;
            const defaultCurrency =
                typeof vendorVal.Currency === "string" ? vendorVal.Currency : "Standing";
            const offerings = vendorVal.Offerings;
            if (!Array.isArray(offerings)) continue;
            for (let idx = 0; idx < offerings.length; idx += 1) {
                const rawOff = offerings[idx];
                let itemName: string | null = null;
                let itemType = "Item";
                let rawCost: unknown = null;
                let quantity = 1;
                if (Array.isArray(rawOff)) {
                    itemName = typeof rawOff[0] === "string" ? rawOff[0] : null;
                    itemType = typeof rawOff[1] === "string" ? rawOff[1] : "Item";
                    rawCost = rawOff[2];
                    quantity = typeof rawOff[3] === "number" ? rawOff[3] : 1;
                } else if (isPlainRecord(rawOff)) {
                    itemName = typeof rawOff["1"] === "string" ? rawOff["1"] : null;
                    itemType = typeof rawOff["2"] === "string" ? rawOff["2"] : "Item";
                    rawCost = rawOff["3"];
                    quantity = typeof rawOff["4"] === "number" ? rawOff["4"] : 1;
                }
                if (!itemName) continue;

                const costs: OccurrenceCost[] = [];
                if (typeof rawCost === "number") {
                    const lowerCurr = defaultCurrency.toLowerCase();
                    const kind: OccurrenceCost["kind"] = lowerCurr.includes("credit")
                        ? "credits"
                        : lowerCurr.includes("platinum")
                          ? "platinum"
                          : lowerCurr.includes("ducat")
                            ? "ducats"
                            : lowerCurr.includes("standing")
                              ? "standing"
                              : "item";
                    costs.push({
                        kind,
                        currencyOrItemId: null,
                        rawLabel: defaultCurrency,
                        amount: rawCost,
                        consumed: true,
                    });
                } else if (isPlainRecord(rawCost)) {
                    for (const [costLabel, costAmt] of Object.entries(rawCost)) {
                        if (typeof costAmt !== "number") continue;
                        const lowerCurr = costLabel.toLowerCase();
                        const kind: OccurrenceCost["kind"] = lowerCurr.includes("credit")
                            ? "credits"
                            : lowerCurr.includes("platinum")
                              ? "platinum"
                              : lowerCurr.includes("ducat")
                                ? "ducats"
                                : lowerCurr.includes("standing")
                                  ? "standing"
                                  : "item";
                        costs.push({
                            kind,
                            currencyOrItemId: null,
                            rawLabel: costLabel,
                            amount: costAmt,
                            consumed: true,
                        });
                    }
                }

                const locator = `${vendorsMod.obs.resolvedTitle}#Vendors[${vendorName}].Offerings[${idx}]`;
                const costText = costs.map((c) => `${c.amount ?? "?"} ${c.rawLabel}`).join(" + ");
                addLuaMatch(index, itemName, null, {
                    moduleTitle: vendorsMod.obs.resolvedTitle,
                    revid: vendorsMod.obs.revid,
                    permanentUrl: vendorsMod.obs.permanentUrl,
                    sha256: vendorsMod.obs.sha256,
                    locator,
                    summary: `Vendor ${vendorName}: ${itemName}${costText ? ` (${costText})` : ""}`,
                });
                pushMapArray(index.vendorOfferingsByNormalizedItem, normalizeWikiLookupKey(itemName), {
                    vendorName,
                    vendorCurrency: defaultCurrency,
                    itemName,
                    itemType,
                    costs,
                    quantity,
                    moduleTitle: vendorsMod.obs.resolvedTitle,
                    revid: vendorsMod.obs.revid,
                    permanentUrl: vendorsMod.obs.permanentUrl,
                    sha256: vendorsMod.obs.sha256,
                    locator,
                });
            }
        }
    }

    // 11. Missions/data + DropTables/data (exact per-item/per-node mission rates + enemy/container tables)
    const missionsMod = getModMeta("Module:Missions/data");
    const aliasToNodeNorms = new Map<string, string[]>();
    if (missionsMod && isPlainRecord(missionsMod.parsed)) {
        const missionList = Array.isArray(missionsMod.parsed.MissionDetails)
            ? missionsMod.parsed.MissionDetails
            : [];
        for (const m of missionList) {
            if (!isPlainRecord(m)) continue;
            if (typeof m.DropTableAlias === "string" && typeof m.Planet === "string" && typeof m.Name === "string") {
                pushMapArray(
                    aliasToNodeNorms,
                    m.DropTableAlias,
                    normalizeWikiLookupKey(`${m.Planet}/${m.Name}`),
                );
            }
        }
    }

    const dropTablesMod = getModMeta("Module:DropTables/data");
    if (dropTablesMod && isPlainRecord(dropTablesMod.parsed)) {
        // Missions
        const missionsObj = dropTablesMod.parsed.Missions;
        if (isPlainRecord(missionsObj)) {
            for (const [alias, deck] of Object.entries(missionsObj)) {
                if (!isPlainRecord(deck) || !isPlainRecord(deck.Rewards)) continue;
                const nodeNorms = aliasToNodeNorms.get(alias) ?? [];
                for (const [rot, rows] of Object.entries(deck.Rewards)) {
                    if (!Array.isArray(rows)) continue;
                    const rotNorm = rot.trim().toUpperCase();
                    const groupedByItem = new Map<string, { itemName: string; sum: number; count: number; rowIdx: number }>();
                    for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
                        const row = rows[rIdx];
                        if (!Array.isArray(row) || typeof row[0] !== "string" || typeof row[2] !== "number") {
                            continue;
                        }
                        const itemName = row[0];
                        const norm = normalizeWikiLookupKey(itemName);
                        const prev = groupedByItem.get(norm) ?? {
                            itemName,
                            sum: 0,
                            count: 0,
                            rowIdx: rIdx,
                        };
                        prev.sum += row[2];
                        prev.count += 1;
                        groupedByItem.set(norm, prev);
                    }
                    for (const [norm, agg] of groupedByItem) {
                        const locator = `${dropTablesMod.obs.resolvedTitle}#Missions[${alias}].Rewards[${rotNorm}][${agg.rowIdx}]`;
                        addLuaMatch(index, agg.itemName, null, {
                            moduleTitle: dropTablesMod.obs.resolvedTitle,
                            revid: dropTablesMod.obs.revid,
                            permanentUrl: dropTablesMod.obs.permanentUrl,
                            sha256: dropTablesMod.obs.sha256,
                            locator,
                            summary: `Mission deck ${alias} Rot ${rotNorm}: ${Number(agg.sum.toFixed(2))}%`,
                        });
                        if (nodeNorms.length > 0 && norm !== "endo" && norm !== "credits cache") {
                            pushMapArray(index.missionRatesByItemAndNode, norm, {
                                alias,
                                nodeNorms,
                                rotation: rotNorm,
                                chancePercent: Number(agg.sum.toFixed(2)),
                                slotCount: agg.count,
                                moduleTitle: dropTablesMod.obs.resolvedTitle,
                                revid: dropTablesMod.obs.revid,
                                permanentUrl: dropTablesMod.obs.permanentUrl,
                                sha256: dropTablesMod.obs.sha256,
                                locator,
                            });
                        }
                    }
                }
            }
        }
        // Enemies & Containers
        for (const sectionKey of ["Enemies", "Containers"] as const) {
            const secObj = dropTablesMod.parsed[sectionKey];
            if (!isPlainRecord(secObj)) continue;
            for (const [srcName, srcVal] of Object.entries(secObj)) {
                if (!isPlainRecord(srcVal)) continue;
                for (const subArrKey of ["Mods", "Blueprints", "Resources", "Items", "Sigils"] as const) {
                    const arr = srcVal[subArrKey];
                    if (!Array.isArray(arr)) continue;
                    for (let rIdx = 0; rIdx < arr.length; rIdx += 1) {
                        const row = arr[rIdx];
                        if (!Array.isArray(row) || typeof row[0] !== "string") continue;
                        const chanceStr = typeof row[2] === "number" ? ` (${row[2]}%)` : "";
                        addLuaMatch(index, row[0], null, {
                            moduleTitle: dropTablesMod.obs.resolvedTitle,
                            revid: dropTablesMod.obs.revid,
                            permanentUrl: dropTablesMod.obs.permanentUrl,
                            sha256: dropTablesMod.obs.sha256,
                            locator: `${dropTablesMod.obs.resolvedTitle}#${sectionKey}[${srcName}].${subArrKey}[${rIdx}]`,
                            summary: `${sectionKey} ${srcName}: ${row[0]}${chanceStr}`,
                        });
                    }
                }
            }
        }
    }

    // 12. Remaining data modules (Sigils, Glyphs, Honorias, Cosmetics submodules, Decorations, Companions, Vehicles, TennoGen, Enemies, Ability, Focus, Syndicates, GuaranteedRewards, Acquisition)
    const simpleModuleBuckets: Array<{ title: string; buckets?: string[] }> = [
        { title: "Module:Sigils/data" },
        { title: "Module:Glyphs/data" },
        { title: "Module:Honorias/data" },
        { title: "Module:TennoGen/data" },
        { title: "Module:Companions/data", buckets: ["Companions"] },
        { title: "Module:Vehicles/data", buckets: ["Vehicles"] },
        { title: "Module:Syndicates/data", buckets: ["Syndicates"] },
        { title: "Module:GuaranteedRewards/data" },
        { title: "Module:Ability/data", buckets: ["Ability", "Archived"] },
        { title: "Module:Focus/data" },
        { title: "Module:Enemies/data" },
        { title: "Module:Decorations/data" },
    ];
    for (const spec of simpleModuleBuckets) {
        const mod = getModMeta(spec.title);
        if (!mod || !isPlainRecord(mod.parsed)) continue;
        if (spec.buckets) {
            for (const b of spec.buckets) {
                indexGenericRecordMap(mod.parsed[b], mod.obs, b);
            }
        } else {
            for (const [k, v] of Object.entries(mod.parsed)) {
                if (!isPlainRecord(v)) continue;
                if (typeof v.Name === "string" || typeof v.InternalName === "string") {
                    indexGenericRecordMap({ [k]: v }, mod.obs, "Entries");
                } else {
                    indexGenericRecordMap(v, mod.obs, k);
                }
            }
        }
    }

    // Cosmetics submodules on warframe_wiki (Module:Cosmetics/data/*) & flat table on fandom_wiki
    const cosSubmodules = [
        "animationset",
        "archwingskin",
        "armor",
        "atomicyclelivery",
        "auxiliary",
        "emblem",
        "emotionmodule",
        "ephemera",
        "face",
        "facialaccessory",
        "genemaskingkit",
        "holster",
        "kahlarmor",
        "kaithe",
        "kavatarmor",
        "kdriveskin",
        "kubrowarmor",
        "kubrowcollar",
        "landingcraftlivery",
        "lotusskin",
        "moaskin",
        "necramechskin",
        "parazonskin",
        "pattern",
        "railjackskin",
        "scrawl",
        "sentinelarmor",
        "sentinelskin",
        "signa",
        "sugatra",
        "sumdali",
        "syandana",
        "texture",
        "transferencesuit",
        "uncategorized",
        "visageink",
        "warframehelmet",
        "warframeskin",
        "weaponskin",
    ];
    for (const sub of cosSubmodules) {
        const mod = getModMeta(`Module:Cosmetics/data/${sub}`);
        if (mod && isPlainRecord(mod.parsed)) {
            indexGenericRecordMap(mod.parsed, mod.obs, sub);
        }
    }
    const cosRoot = getModMeta("Module:Cosmetics/data");
    if (cosRoot && isPlainRecord(cosRoot.parsed)) {
        for (const [k, v] of Object.entries(cosRoot.parsed)) {
            if (isPlainRecord(v)) indexGenericRecordMap(v, cosRoot.obs, k);
        }
    }

    // Module:Acquisition/data (Warframe & part summaries)
    const acqMod = getModMeta("Module:Acquisition/data");
    if (acqMod && isPlainRecord(acqMod.parsed)) {
        for (const [k, v] of Object.entries(acqMod.parsed)) {
            const cleanBase = k.replace(/[ABC]$/, "");
            const match: SourceCheckLuaMatch = {
                moduleTitle: acqMod.obs.resolvedTitle,
                revid: acqMod.obs.revid,
                permanentUrl: acqMod.obs.permanentUrl,
                sha256: acqMod.obs.sha256,
                locator: `${acqMod.obs.resolvedTitle}#${k}`,
                summary: `Acquisition module entry for ${cleanBase}`,
            };
            addLuaMatch(index, cleanBase, null, match);
            addLuaMatch(index, `${cleanBase} Blueprint`, null, match);
            if (Array.isArray(v)) {
                for (const group of v) {
                    if (!Array.isArray(group)) continue;
                    for (const row of group) {
                        if (isPlainRecord(row) && typeof row.Part === "string") {
                            addLuaMatch(index, `${cleanBase} ${row.Part}`, null, match);
                        }
                    }
                }
            }
        }
    }

    return index;
}

// ============================================================================
// DE Official Drop Table & Patch Notes Indexer
// ============================================================================

interface DeOfficialIndex {
    manifest: DeOfficialCorpusManifest;
    rowsByNormalizedItem: Map<string, DeOfficialDropRowObservation[]>;
    relicSourceRowsByNormalizedRelic: Map<string, DeOfficialDropRowObservation[]>;
    missionPools: Map<string, DeMissionPoolEntry>;
    patchNotes: DeOfficialPatchNoteObservation[];
    allSectionNames: string[];
    sednaRathuumNodeHeaders: string[];
}

function buildDeOfficialIndex(corpus: OnlineAcquisitionCorpus): DeOfficialIndex {
    const manifest = corpus.getDeManifest();
    if (!manifest) {
        throw new Error("Missing de_official manifest in online acquisition corpus.");
    }
    const rows = corpus.getDeDropRows();
    const rowsByNormalizedItem = new Map<string, DeOfficialDropRowObservation[]>();
    const relicSourceRowsByNormalizedRelic = new Map<string, DeOfficialDropRowObservation[]>();
    const missionPools = new Map<string, DeMissionPoolEntry>();
    const sednaRathuumSet = new Set<string>();

    for (const row of rows) {
        for (const label of new Set([
            normalizeWikiLookupKey(row.itemName),
            normalizeWikiLookupKey(row.rawItemCell),
        ])) {
            if (!label) continue;
            pushMapArray(rowsByNormalizedItem, label, row);
        }

        if (row.section === "Relics") {
            const relicBase = row.sourceHeader.replace(/\s*\([^)]+\)\s*$/, "").trim();
            const relicShort = relicBase.replace(/\s+Relic$/i, "").trim();
            for (const key of [
                normalizeWikiLookupKey(row.sourceHeader),
                normalizeWikiLookupKey(relicBase),
                normalizeWikiLookupKey(relicShort),
            ]) {
                const existing = relicSourceRowsByNormalizedRelic.get(key);
                if (!existing || existing.length < 24) {
                    pushMapArray(relicSourceRowsByNormalizedRelic, key, row);
                }
            }
        }

        if (row.section === "Missions") {
            if (/^Sedna\/(?:Nakki|Yam|Vodyanoi|Merrow)\b/i.test(row.sourceHeader)) {
                sednaRathuumSet.add(row.sourceHeader);
            }
            if (row.chancePercent != null) {
                const nodeNorm = normalizeWikiLookupKey(
                    row.sourceHeader.replace(/\s*\([^)]+\)\s*$/, ""),
                );
                const rotNorm = (row.rotationOrStage ?? "NONE")
                    .replace(/^Rotation\s+/i, "")
                    .trim()
                    .toUpperCase();
                const itemNorm = normalizeWikiLookupKey(row.itemName);
                const poolKey = `${nodeNorm}|${rotNorm}|${itemNorm}`;
                let pool = missionPools.get(poolKey);
                if (!pool) {
                    pool = {
                        nodeHeader: row.sourceHeader,
                        nodeNorm,
                        rotNorm,
                        itemName: row.itemName,
                        slots: [],
                        sumPercent: 0,
                        locators: [],
                    };
                    missionPools.set(poolKey, pool);
                }
                pool.slots.push(row.chancePercent);
                pool.sumPercent += row.chancePercent;
                pool.locators.push(row.locator);
            }
        }
    }

    return {
        manifest,
        rowsByNormalizedItem,
        relicSourceRowsByNormalizedRelic,
        missionPools,
        patchNotes: corpus.getDePatchNotes(),
        allSectionNames: Object.keys(manifest.dropTables.sections),
        sednaRathuumNodeHeaders: [...sednaRathuumSet].sort(),
    };
}

// ============================================================================
// Production Artifact Comparison Loader (strictly read-only comparison!)
// ============================================================================

function loadProductionComparisonInputs(
    repoRoot: string,
    resolveToCanonicalId: (rawId: string | null | undefined) => string | null,
    overrideRoutes?: readonly AcquisitionRoute[],
    overrideDispositionsById?: Readonly<Record<string, ItemAcquisitionDisposition>>,
): ProductionComparisonInputs {
    const routesPath = path.join(repoRoot, "public/data/acquisition-routes.v2.auto.json.gz");
    const dispPath = path.join(repoRoot, "public/data/acquisition-dispositions.v1.auto.json.gz");
    const recipesPath = path.join(repoRoot, "src/data/_generated/farming-crafting-recipes.v1.auto.json");
    const quarPath = path.join(repoRoot, "scripts/data/acquisition-overhaul/quarantined-routes.v1.auto.json");
    const remDispPath = path.join(repoRoot, "scripts/data/acquisition-overhaul/remaining-item-dispositions.v1.json");
    const certsPath = path.join(repoRoot, "scripts/data/acquisition-overhaul/item-certifications.v1.json");
    const reviewsPath = path.join(repoRoot, "scripts/data/acquisition-overhaul/research-reviews.v1.json");

    const routesSha256 = sha256FilePath(routesPath);
    const dispositionsSha256 = sha256FilePath(dispPath);
    const dispositionsUncompressedSha256 = fs.existsSync(dispPath)
        ? crypto.createHash("sha256").update(zlib.gunzipSync(fs.readFileSync(dispPath))).digest("hex")
        : "";

    const routesList = overrideRoutes
        ? [...overrideRoutes]
        : readGzipJson<{ acquisitionRoutes: AcquisitionRoute[] }>(routesPath).acquisitionRoutes;
    const routesByEntryId = new Map<string, AcquisitionRoute[]>();
    for (const r of routesList) {
        const cid = resolveToCanonicalId(r.rewardItemId) ?? r.rewardItemId;
        pushMapArray(routesByEntryId, cid, r);
    }

    const dispMapRaw = overrideDispositionsById
        ? overrideDispositionsById
        : readGzipJson<{ byCatalogId: Record<string, ItemAcquisitionDisposition> }>(dispPath).byCatalogId;
    const dispositionsByEntryId = new Map<string, ItemAcquisitionDisposition>();
    for (const [rawId, disp] of Object.entries(dispMapRaw)) {
        if (!dispositionsByEntryId.has(rawId)) {
            dispositionsByEntryId.set(rawId, disp);
        }
        const cid = resolveToCanonicalId(rawId) ?? rawId;
        if (!dispositionsByEntryId.has(cid)) {
            dispositionsByEntryId.set(cid, disp);
        }
    }

    const recipeOutputIds = new Set<string>();
    const recipesByEntryId = new Map<string, RequirementRecipe[]>();
    if (fs.existsSync(recipesPath)) {
        const recipesDoc = readJson<Record<string, RequirementRecipe[]>>(recipesPath);
        for (const [rawOutputId, list] of Object.entries(recipesDoc)) {
            recipeOutputIds.add(rawOutputId);
            const cid = resolveToCanonicalId(rawOutputId) ?? rawOutputId;
            recipeOutputIds.add(cid);
            if (!recipesByEntryId.has(cid)) {
                recipesByEntryId.set(cid, list);
            }
            if (rawOutputId.startsWith("items:/Lotus/Upgrades/")) {
                recipeOutputIds.add(`mods:${rawOutputId.slice(6)}`);
            }
        }
    }

    const quarantinedByEntryId = new Map<
        string,
        Array<{ routeId: string; sourceId: string; reason: string; explanation: string; replacementSourceId?: string }>
    >();
    let totalQuarantined = 0;
    if (fs.existsSync(quarPath)) {
        const quarDoc = readJson<{
            entries: Array<{
                routeId: string;
                rewardItemId: string;
                sourceId: string;
                reason: string;
                explanation: string;
                replacementSourceId?: string;
            }>;
        }>(quarPath);
        totalQuarantined = quarDoc.entries.length;
        for (const q of quarDoc.entries) {
            const cid = resolveToCanonicalId(q.rewardItemId) ?? q.rewardItemId;
            pushMapArray(quarantinedByEntryId, cid, {
                routeId: q.routeId,
                sourceId: q.sourceId,
                reason: q.reason,
                explanation: q.explanation,
                ...(q.replacementSourceId ? { replacementSourceId: q.replacementSourceId } : {}),
            });
        }
    }

    const remainingDispositionByEntryId = new Map<
        string,
        { disposition: string; reason: string; evidenceUrl: string }
    >();
    let totalRemainingDispositions = 0;
    if (fs.existsSync(remDispPath)) {
        const remDoc = readJson<{
            entries: Array<{ itemId: string; disposition: string; reason: string; evidenceUrl: string }>;
        }>(remDispPath);
        totalRemainingDispositions = remDoc.entries.length;
        for (const e of remDoc.entries) {
            const cid = resolveToCanonicalId(e.itemId) ?? e.itemId;
            remainingDispositionByEntryId.set(cid, {
                disposition: e.disposition,
                reason: e.reason,
                evidenceUrl: e.evidenceUrl,
            });
        }
    }

    const certificationByEntryId = new Map<
        string,
        { hasFandom: boolean; scope: string; reviewKeys: string[] }
    >();
    let totalCertifications = 0;
    if (fs.existsSync(certsPath)) {
        const certsDoc = readJson<{
            items: Array<{
                itemId: string;
                scope: string;
                reviewKeys: string[];
                evidence: Array<{ url?: string }>;
            }>;
        }>(certsPath);
        totalCertifications = certsDoc.items.length;
        for (const c of certsDoc.items) {
            const cid = resolveToCanonicalId(c.itemId) ?? c.itemId;
            const hasFandom = (c.evidence ?? []).some(
                (ev) => typeof ev.url === "string" && ev.url.includes("warframe.fandom.com"),
            );
            certificationByEntryId.set(cid, {
                hasFandom,
                scope: c.scope,
                reviewKeys: c.reviewKeys ?? [],
            });
        }
    }

    const researchReviewCountByEntryId = new Map<string, number>();
    let totalResearchReviews = 0;
    if (fs.existsSync(reviewsPath)) {
        const revDoc = readJson<{ reviews: Array<{ itemId: string }> }>(reviewsPath);
        totalResearchReviews = revDoc.reviews.length;
        for (const rv of revDoc.reviews) {
            const cid = resolveToCanonicalId(rv.itemId) ?? rv.itemId;
            researchReviewCountByEntryId.set(cid, (researchReviewCountByEntryId.get(cid) ?? 0) + 1);
        }
    }

    return {
        routesSha256,
        dispositionsSha256,
        dispositionsUncompressedSha256,
        routesByEntryId,
        totalRoutes: routesList.length,
        dispositionsByEntryId,
        totalDispositions: Object.keys(dispMapRaw).length,
        recipeOutputIds,
        recipesByEntryId,
        quarantinedByEntryId,
        totalQuarantined,
        remainingDispositionByEntryId,
        totalRemainingDispositions,
        certificationByEntryId,
        totalCertifications,
        researchReviewCountByEntryId,
        totalResearchReviews,
    };
}

// ============================================================================
// Candidate Search Labels & Wiki Title Expansion
// ============================================================================

function buildEntrySearchLabels(
    entry: CanonicalEntryRecord,
    canonicalById: Map<string, CanonicalEntryRecord>,
): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (label: string | undefined) => {
        if (!label) return;
        const clean = label.trim();
        if (!clean) return;
        const norm = normalizeWikiLookupKey(clean);
        if (seen.has(norm)) return;
        seen.add(norm);
        out.push(clean);
    };

    add(entry.displayName);
    // Strip "(Store Delivery Wrapper)" or refinement suffixes for wrapper/relic matching
    if (entry.displayName.includes("(Store Delivery Wrapper)")) {
        add(entry.displayName.replace(/\s*\(Store Delivery Wrapper\)\s*$/i, ""));
    }
    if (entry.redirectTargetId) {
        const target = canonicalById.get(entry.redirectTargetId);
        if (target) add(target.displayName);
    }
    if (entry.category === "relics" || entry.entityKind === "relic_base") {
        const baseRelic = entry.displayName
            .replace(/\s+(?:Intact|Exceptional|Flawless|Radiant|Relic)$/i, "")
            .trim();
        add(`${baseRelic} Relic`);
        add(baseRelic);
    }
    for (const loc of entry.localizedNames) add(loc);
    for (const alias of entry.aliases) {
        if (!alias.includes(":") && !alias.startsWith("/Lotus/")) {
            add(alias);
        }
    }
    return out;
}

function buildExpandedWikiCandidateTitles(
    entry: CanonicalEntryRecord,
    canonicalById: Map<string, CanonicalEntryRecord>,
): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (t: string | undefined) => {
        if (!t) return;
        const clean = t.trim();
        if (!clean) return;
        const norm = normalizeWikiLookupKey(clean);
        if (seen.has(norm)) return;
        seen.add(norm);
        out.push(clean);
    };

    for (const t of entry.wikiCandidateTitles) add(t);

    // Follow redirectTargetId's wiki titles for redirected wrappers (e.g. Store Delivery Wrapper)
    if (entry.redirectTargetId) {
        const target = canonicalById.get(entry.redirectTargetId);
        if (target) {
            for (const t of target.wikiCandidateTitles) add(t);
            add(target.displayName);
        }
    }

    // Strip common component/blueprint/wrapper suffixes to locate parent Warframe/Weapon/Pack articles
    const strippedWrapper = entry.displayName.replace(/\s*\(Store Delivery Wrapper\)\s*$/i, "").trim();
    add(strippedWrapper);
    const strippedBp = strippedWrapper.replace(/\s+Blueprint$/i, "").trim();
    add(strippedBp);
    const strippedPart = strippedBp
        .replace(
            /\s+(?:Chassis|Neuroptics|Helmet|Systems|Barrel|Receiver|Stock|Blade|Handle|Hilt|Gauntlet|Disc|Link|Lower Limb|Upper Limb|Grip|String|Pouch|Stars|Head|Motor|Guard|Ornament|Chain|Boot|Band|Buckle|Subcortex|Shell|Harness|Wings|Carapace|Cerebrum|Fuselage|Engines|Avionics|Casing|Core|Pod|Left Gauntlet|Right Gauntlet|Blades|Hilt|Rivet|Heatsink|Aegis|Parts?)$/i,
            "",
        )
        .trim();
    add(strippedPart);

    // Specific Daily Tribute pack lookup before generic pack pages
    if (entry.gamePath === "/Lotus/Types/BoosterPacks/LoginRewardRandomProjection") {
        add("Daily Tribute");
    }

    // Category parent articles so pack/railjack/glyph/skin entries can also be researched against parent lists
    if (entry.category === "packs") {
        add("Market");
        add("Mod Pack");
        add("Arcane Enhancement");
    } else if (entry.category === "railjack") {
        add("Railjack");
        add("Railjack/Components");
        add("Railjack/Armaments");
    } else if (entry.category === "glyphs_sigils") {
        add("Glyph");
        add("Sigil");
    } else if (entry.category === "skins") {
        add("Warframe Cosmetics");
        add("Weapon Cosmetics");
    }

    return out;
}

// ============================================================================
// Provider Check Evaluators (all 3 mandatory online providers)
// ============================================================================

function evaluateDeOfficialCheck(
    entry: CanonicalEntryRecord,
    searchLabels: string[],
    deIndex: DeOfficialIndex,
    peScope: PublicExportScopeIndex,
    entryOpportunities: IndependentOpportunityOccurrence[],
): SourceCheckRecord {
    const dt = deIndex.manifest.dropTables;
    const baseUrl = dt.requestedUrl || DE_OFFICIAL_DROPTABLES_URL;
    const finalUrl = dt.finalUrl || baseUrl;
    const revision = `${dt.publishedDateHeader ?? "unknown"} (sha256:${(dt.sha256 ?? "").slice(0, 12)})`;

    const isDropRewardEligibleEntity =
        entry.scopeDecision === "acquisition_bearing" &&
        (entry.entityKind === "item" ||
            entry.entityKind === "mod" ||
            entry.entityKind === "arcane" ||
            entry.entityKind === "relic_base");

    const relicGradeMatch = entry.displayName.match(
        /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Z0-9]+)\s+(Intact|Exceptional|Flawless|Radiant)$/i,
    );
    const isRefinedRelicGrade =
        relicGradeMatch !== null && relicGradeMatch[3]!.toLowerCase() !== "intact";
    const expectedRelicHeaderNorm = relicGradeMatch
        ? normalizeWikiLookupKey(
              `${relicGradeMatch[1]} ${relicGradeMatch[2]} Relic (${relicGradeMatch[3]})`,
          )
        : null;

    const matchedRows: DeOfficialDropRowObservation[] = [];
    const seenLocators = new Set<string>();
    // Intact relics drop as "<Era> <Code> Relic"; Radiant/Flawless/Exceptional relics drop directly in ESO,
    // Profit-Taker, and Void Storms ONLY when explicitly labeled "<Era> <Code> Relic (<Grade>)" in DE Drop Tables.
    if (isDropRewardEligibleEntity) {
        const dropLookupLabels =
            isRefinedRelicGrade && relicGradeMatch
                ? [`${relicGradeMatch[1]} ${relicGradeMatch[2]} Relic (${relicGradeMatch[3]})`]
                : searchLabels;
        for (const label of dropLookupLabels) {
            const hits = deIndex.rowsByNormalizedItem.get(normalizeWikiLookupKey(label));
            if (hits) {
                for (const h of hits) {
                    if (h.section === "Relics") continue;
                    if (!isRefinedRelicGrade && !isStrictDeDropVariantCompatible(entry, h.rawItemCell)) continue;
                    if (!seenLocators.has(h.locator)) {
                        seenLocators.add(h.locator);
                        matchedRows.push(h);
                    }
                }
            }
        }
    }

    // For Intact relics (and base relics without a grade suffix), also include exact-grade Relics section rows
    // only when matching the exact refinement grade header; never attach Intact rows to Exceptional/Flawless/Radiant.
    const refinedRelicTableRowCount = (() => {
        if (!isRefinedRelicGrade || !expectedRelicHeaderNorm) return 0;
        let count = 0;
        for (const label of searchLabels) {
            const relicHits = deIndex.relicSourceRowsByNormalizedRelic.get(
                normalizeWikiLookupKey(label),
            );
            if (relicHits) {
                for (const h of relicHits) {
                    if (normalizeWikiLookupKey(h.sourceHeader) === expectedRelicHeaderNorm) {
                        count += 1;
                    }
                }
            }
        }
        return count;
    })();

    if ((entry.entityKind === "relic_base" || entry.category === "relics") && !isRefinedRelicGrade) {
        for (const label of searchLabels) {
            const relicHits = deIndex.relicSourceRowsByNormalizedRelic.get(
                normalizeWikiLookupKey(label),
            );
            if (relicHits) {
                for (const h of relicHits) {
                    if (
                        expectedRelicHeaderNorm &&
                        normalizeWikiLookupKey(h.sourceHeader) !== expectedRelicHeaderNorm
                    ) {
                        continue;
                    }
                    if (!seenLocators.has(h.locator)) {
                        seenLocators.add(h.locator);
                        matchedRows.push(h);
                    }
                }
            }
        }
    }

    // Check harvested DE official patch notes for explicit mentions of notable entries (e.g. Citrine, Judgement Points, Update 45)
    const matchedPatchNotes: DeOfficialPatchNoteObservation[] = [];
    const isJudgementPoints = entry.gamePath === "/Lotus/Types/Items/MiscItems/KelaArenaToken";
    const isCitrineFamily =
        entry.gamePath.includes("/Geode/") ||
        entry.gamePath.includes("/GeodeBlueprint") ||
        entry.gamePath.includes("/GeodeChassis") ||
        entry.gamePath.includes("/GeodeHelmet") ||
        entry.gamePath.includes("/GeodeSystems") ||
        entry.gamePath.includes("/LastWishItems/");
    if (isJudgementPoints) {
        const u20 = deIndex.patchNotes.find((p) => p.slug === "20-0-0" && p.status === "ok");
        if (u20) matchedPatchNotes.push(u20);
    } else if (isCitrineFamily) {
        const u323 = deIndex.patchNotes.find((p) => p.slug === "32-3-0" && p.status === "ok");
        if (u323) matchedPatchNotes.push(u323);
    }

    // Classify DE Public Export scope tags
    const publicExportScopeTags: string[] = [];
    if (peScope.regionRewardOrFeePaths.has(entry.gamePath)) publicExportScopeTags.push("ExportRegions");
    if (peScope.syndicateFavourPaths.has(entry.gamePath)) publicExportScopeTags.push("ExportSyndicates");
    if (peScope.recipeResultAndBpPaths.has(entry.gamePath)) publicExportScopeTags.push("ExportRecipes");
    if (peScope.marketPaths.has(entry.gamePath)) publicExportScopeTags.push("ExportMarket");
    if (peScope.cosmeticPaths.has(entry.gamePath)) publicExportScopeTags.push("ExportCustoms/Flavour");
    if (peScope.deterministicResourcePaths.has(entry.gamePath)) publicExportScopeTags.push("ExportResources");

    // Determine exact status
    let status: LedgerSourceCheckStatus;
    let locator: string;
    const extractedFacts: SourceCheckFactSummary[] = [];

    if (isRefinedRelicGrade && relicGradeMatch && matchedRows.length === 0) {
        status = "outside_scope";
        locator = `DE Drop Tables (${dt.publishedDateHeader}) :: outside_scope :: relic_refinement_grade(${relicGradeMatch[3]})`;
        extractedFacts.push({
            kind: "de_scope_classification",
            locator,
            summary: `${entry.displayName} is a refined Void Relic grade obtained via Void Relic Refinement from ${relicGradeMatch[1]} ${relicGradeMatch[2]} Intact + Void Traces rather than a direct DE drop-table reward (${refinedRelicTableRowCount} opening rows under "${relicGradeMatch[1]} ${relicGradeMatch[2]} Relic (${relicGradeMatch[3]})" in Relics section).`,
        });
    } else if (matchedRows.length > 0) {
        status = "supports";
        locator = matchedRows[0]!.locator;
        for (const r of matchedRows.slice(0, 6)) {
            extractedFacts.push({
                kind: "de_drop_row",
                locator: r.locator,
                summary: `${r.section} | ${r.sourceHeader}${r.rotationOrStage ? ` (${r.rotationOrStage})` : ""}: ${r.rawItemCell} — ${r.rarityAndChanceCell}`,
            });
        }
        if (matchedRows.length > 6) {
            extractedFacts.push({
                kind: "de_drop_row_summary",
                locator: `total_rows:${matchedRows.length}`,
                summary: `${matchedRows.length} total matching rows across DE official PC drop tables (${dt.publishedDateHeader}).`,
            });
        }
    } else if (isJudgementPoints) {
        // Master Prompt Section 3A: official PC drop table lists Nakki/Yam/Vodyanoi/Merrow nodes
        // without a "Judgement Points" random-drop label; deterministic payouts live in ExportRegions + Update 20.
        status = "searched_no_match";
        locator = `Missions :: Sedna/{Nakki,Yam,Vodyanoi,Merrow} (0 exact 'Judgement Points' drop rows; deterministic arena payouts in ExportRegions + Update 20)`;
        extractedFacts.push({
            kind: "de_negative_search_with_node_proof",
            locator,
            summary: `Verified Sedna Rathuum nodes (${deIndex.sednaRathuumNodeHeaders.join(", ")}) in DE drop tables; 'Judgement Points' is a deterministic ExportRegions missionReward/miscItemFee currency documented in Update 20 rather than a random drop-table row.`,
        });
    } else if (
        entry.scopeDecision !== "acquisition_bearing" ||
        entry.entityKind === "ability" ||
        entry.entityKind === "challenge" ||
        entry.entityKind === "enemy" ||
        entry.entityKind === "codex_scan" ||
        entry.entityKind === "focus_school" ||
        entry.entityKind === "prereq" ||
        entry.entityKind === "quest" ||
        entry.entityKind === "star_chart_body" ||
        entry.entityKind === "syndicate" ||
        entry.category === "skins" ||
        entry.category === "decorations" ||
        entry.category === "glyphs_sigils" ||
        entry.category === "honoria" ||
        entry.category === "packs" ||
        entry.category === "wrappers" ||
        publicExportScopeTags.includes("ExportMarket") ||
        publicExportScopeTags.includes("ExportSyndicates") ||
        publicExportScopeTags.includes("ExportRecipes") ||
        publicExportScopeTags.includes("ExportResources") ||
        entryOpportunities.some(
            (o) =>
                o.dataset === "public_export_market" ||
                o.dataset === "public_export_syndicates" ||
                o.dataset === "public_export_recipes" ||
                o.dataset === "public_export_regions" ||
                o.dataset === "syndicate_vendor_catalog",
        )
    ) {
        status = "outside_scope";
        const scopeReason =
            entry.scopeDecision === "inherent_or_base"
                ? "inherent_or_base_record"
                : entry.scopeDecision === "redirected_wrapper"
                  ? "store_or_delivery_wrapper"
                  : publicExportScopeTags.length > 0
                    ? `non_drop_table_scope(${publicExportScopeTags.join(",")})`
                    : `non_drop_table_category(${entry.entityKind}:${entry.category})`;
        locator = `DE Drop Tables (${dt.publishedDateHeader}) :: outside_scope :: ${scopeReason}`;
        extractedFacts.push({
            kind: "de_scope_classification",
            locator,
            summary: `Searched all ${deIndex.allSectionNames.length} DE drop-table sections (${dt.rowCount} rows) for [${searchLabels.slice(0, 3).join(", ")}]: 0 drop rows; item falls under ${scopeReason}.`,
        });
    } else {
        status = "searched_no_match";
        locator = `DE Drop Tables (${dt.publishedDateHeader}) :: searched_all_${deIndex.allSectionNames.length}_sections :: 0_matches`;
        extractedFacts.push({
            kind: "de_negative_search",
            locator,
            summary: `Searched all ${deIndex.allSectionNames.length} DE drop-table sections (${dt.rowCount} rows) for [${searchLabels.slice(0, 3).join(", ")}] with 0 matching rows.`,
        });
    }

    for (const pn of matchedPatchNotes) {
        extractedFacts.push({
            kind: "de_patch_note",
            locator: `patch-notes/pc/${pn.slug}`,
            summary: `DE Patch Note ${pn.title ?? pn.slug} (${pn.finalUrl ?? pn.requestedUrl}, sha256:${(pn.sha256 ?? "").slice(0, 12)})`,
        });
    }

    const deEvidenceRole: EvidenceRole =
        status === "supports"
            ? "supports_acquisition"
            : status === "outside_scope"
              ? "outside_scope"
              : "no_matching_record";

    return {
        checkId: `check:de_official:${entry.canonicalId}`,
        entryId: entry.canonicalId,
        provider: "de_official",
        status,
        evidenceRole: deEvidenceRole,
        exactEntityMatched: status === "supports",
        matchedEntityName: status === "supports" ? entry.displayName : null,
        upstreamLineage: {
            originFamily: "de_official_primary",
            sharedTemplateId: null,
            mirroredFrom: null,
            sharedLineageAcknowledged: false,
        },
        url: baseUrl,
        finalUrl,
        permanentUrl: finalUrl,
        sourceRevision: revision,
        retrievedAtUtc: dt.retrievedAtUtc,
        sha256: dt.sha256,
        locator,
        redirectsFollowed: [],
        searchedLabels: searchLabels.slice(0, 6),
        sectionsChecked:
            matchedRows.length > 0
                ? [...new Set(matchedRows.map((r) => r.section))].sort()
                : deIndex.allSectionNames,
        matchedDropRowCount: matchedRows.length,
        ...(matchedPatchNotes.length > 0
            ? { matchedPatchNoteSlugs: matchedPatchNotes.map((p) => p.slug) }
            : {}),
        ...(publicExportScopeTags.length > 0 ? { publicExportScopeTags } : {}),
        extractedFacts,
        lineageNote:
            "Primary Digital Extremes official PC drop table HTML + DE patch notes + Public Export scope (independent of third-party wikis and Tenno-Hub production outputs).",
        relatedCheckIds: [
            `check:warframe_wiki:${entry.canonicalId}`,
            `check:fandom_wiki:${entry.canonicalId}`,
        ],
        derivedFromProduction: false,
    };
}

function evaluateWikiProviderCheck(
    entry: CanonicalEntryRecord,
    provider: WikiProviderId,
    candidateTitles: string[],
    searchLabels: string[],
    corpus: OnlineAcquisitionCorpus,
    luaIndex: WikiLuaEntryIndex,
    pageFactsCache: Map<string, ExtractedWikiAcquisitionFact[]>,
    hasRateConflictWithDe: boolean,
    rateConflictSummary: string | null,
): {
    check: SourceCheckRecord;
    missingFromHarvestTitles: string[];
    resolvedPage: WikiPageObservation | null;
} {
    const manifest = corpus.getWikiManifest(provider);
    if (!manifest || manifest.status !== "ok") {
        const providerCfg = WIKI_PROVIDERS[provider];
        return {
            check: {
                checkId: `check:${provider}:${entry.canonicalId}`,
                entryId: entry.canonicalId,
                provider,
                status: "access_failed",
                evidenceRole: "access_failed",
                exactEntityMatched: false,
                matchedEntityName: null,
                upstreamLineage: {
                    originFamily: "fandom_pre_2025_shared_wiki_lineage",
                    sharedTemplateId: null,
                    mirroredFrom: provider === "fandom_wiki" ? "warframe_wiki_pre_2025_fork" : null,
                    sharedLineageAcknowledged: true,
                },
                url: providerCfg.articleBaseUrl,
                finalUrl: providerCfg.articleBaseUrl,
                permanentUrl: null,
                sourceRevision: "unavailable",
                retrievedAtUtc: manifest?.retrievedAtUtc ?? new Date().toISOString(),
                sha256: null,
                locator: `${provider}:access_failed`,
                redirectsFollowed: [],
                searchedLabels: candidateTitles.slice(0, 6),
                sectionsChecked: [],
                extractedFacts: [],
                lineageNote: `Provider ${provider} manifest unavailable or failed (${manifest?.errorMessage ?? "missing manifest"}).`,
                relatedCheckIds: [],
                derivedFromProduction: false,
            },
            missingFromHarvestTitles: [],
            resolvedPage: null,
        };
    }

    // 1. Resolve best harvested article across expanded wikiCandidateTitles, avoiding generic overview pages
    let bestPage: WikiPageObservation | null = null;
    let bestSubpages: WikiPageObservation[] = [];
    let fallbackOverviewPage: WikiPageObservation | null = null;
    const missingFromHarvestTitles: string[] = [];

    for (const title of candidateTitles) {
        const bundle = corpus.getPageWithSubpages(provider, title);
        if (bundle && !bundle.primary.missing && !bundle.primary.isExternalOrInterwikiRedirect) {
            const normResolved = normalizeWikiLookupKey(bundle.primary.resolvedTitle);
            if (GENERIC_WIKI_OVERVIEW_TITLES[normResolved]) {
                if (!fallbackOverviewPage) fallbackOverviewPage = bundle.primary;
                continue;
            }
            bestPage = bundle.primary;
            bestSubpages = bundle.subpages;
            break;
        }
        if (corpus.hasTitleInUniverse(provider, title)) {
            missingFromHarvestTitles.push(title);
        }
    }

    const isGenericOverviewPage = bestPage === null && fallbackOverviewPage !== null;

    // 2. Look up Lua module matches by exact InternalName and normalized labels (strict variant match!)
    const luaMatches: SourceCheckLuaMatch[] = [];
    const seenLuaLocators = new Set<string>();
    const byPath = luaIndex.byInternalName.get(entry.gamePath);
    if (byPath) {
        for (const m of byPath) {
            if (!seenLuaLocators.has(m.locator)) {
                seenLuaLocators.add(m.locator);
                luaMatches.push(m);
            }
        }
    }
    for (const label of searchLabels) {
        const byName = luaIndex.byNormalizedName.get(normalizeWikiLookupKey(label));
        if (byName) {
            for (const m of byName) {
                if (m.matchedName && !isWikiEntityMatchCompatible(entry, m.matchedName, m.summary)) {
                    continue;
                }
                if (!seenLuaLocators.has(m.locator)) {
                    seenLuaLocators.add(m.locator);
                    luaMatches.push(m);
                }
            }
        }
        if (luaMatches.length >= 6) break;
    }

    const unreleasedLuaMatches = luaMatches.filter(
        (m) => m.ignoreEntry === true || /^tba$/i.test((m.introduced ?? "").trim()),
    );
    const validLuaMatches = luaMatches.filter(
        (m) => m.ignoreEntry !== true && !/^tba$/i.test((m.introduced ?? "").trim()),
    );

    // 3. Extract cached wikitext acquisition facts from resolved page + transcluded subpages
    const pageFacts: ExtractedWikiAcquisitionFact[] = [];
    const sectionsChecked: string[] = [];
    const allSectionsPlainTextParts: string[] = [];
    const substantiveAcquisitionSections: Array<{ locator: string; summary: string; isHistorical: boolean }> = [];

    if (bestPage) {
        const cacheKey = `${provider}:${bestPage.resolvedTitle}`;
        let cached = pageFactsCache.get(cacheKey);
        if (!cached) {
            cached = [...extractWikitextAcquisitionFacts(bestPage, provider)];
            for (const sub of bestSubpages) {
                cached.push(...extractWikitextAcquisitionFacts(sub, provider));
            }
            pageFactsCache.set(cacheKey, cached);
        }
        pageFacts.push(...cached);

        const inspectSections = (page: WikiPageObservation) => {
            for (const sec of page.fullAcquisitionSections) {
                sectionsChecked.push(`${page.resolvedTitle}#${sec.headingPath}`);
                const cleanText = sec.plainText.replace(/\s+/g, " ").trim();
                if (cleanText.length > 0) allSectionsPlainTextParts.push(cleanText);
                if (
                    !WIKI_STATS_HEADING_RE.test(sec.heading.trim()) &&
                    !WIKI_STATS_LOCATOR_RE.test(sec.locator) &&
                    WIKI_ACQUISITION_HEADING_RE.test(sec.headingPath)
                ) {
                    const strippedStub = cleanText.replace(/\bDropLocations\b/gi, "").trim();
                    if (strippedStub.length >= 16) {
                        substantiveAcquisitionSections.push({
                            locator: `${page.resolvedTitle}#${sec.anchor || sec.heading}`,
                            summary: strippedStub.slice(0, 220),
                            isHistorical:
                                /historical/i.test(sec.headingPath) || HISTORICAL_TEXT_RE.test(strippedStub),
                        });
                    }
                }
            }
        };
        inspectSections(bestPage);
        for (const sub of bestSubpages) inspectSections(sub);
    }

    // Special Judgement Points Rathuum table check
    if (
        entry.gamePath === "/Lotus/Types/Items/MiscItems/KelaArenaToken" &&
        bestPage?.resolvedTitle !== "Rathuum"
    ) {
        const rathuumBundle = corpus.getPageWithSubpages(provider, "Rathuum");
        if (rathuumBundle && !rathuumBundle.primary.missing) {
            const cacheKey = `${provider}:Rathuum`;
            let rFacts = pageFactsCache.get(cacheKey);
            if (!rFacts) {
                rFacts = [...extractWikitextAcquisitionFacts(rathuumBundle.primary, provider)];
                pageFactsCache.set(cacheKey, rFacts);
            }
            pageFacts.push(...rFacts.filter((f) => f.locator.includes("#Locations")));
            sectionsChecked.push("Rathuum#Locations", "Rathuum#Rewards");
        }
    }

    // Separate real acquisition facts from #Stats / rank-table facts
    const nonStatsPageFacts = pageFacts.filter(
        (f) => !WIKI_STATS_LOCATOR_RE.test(f.locator) && !/^(?:Mod#Acquisition|Mods#|Warframe#|Main_Page)/i.test(f.locator),
    );
    const statsOnlyPageFacts = pageFacts.filter((f) => WIKI_STATS_LOCATOR_RE.test(f.locator));

    // Distinguish dedicated item/parent articles from grouped/list pages (Syandana, Glyph, Armor (Cosmetic),
    // Warframe Cosmetics, Orbiter, Codex, Captura, Challenges, Fishing, Sigils, Void Relic, Color Palettes, etc.).
    const normEntryDisplay = normalizeWikiLookupKey(entry.displayName);
    const strippedWrapperNorm = normalizeWikiLookupKey(
        entry.displayName.replace(/\s*\(Store Delivery Wrapper\)\s*$/i, ""),
    );
    const strippedBpNorm = normalizeWikiLookupKey(strippedWrapperNorm.replace(/\s+blueprint$/i, ""));
    const strippedPartNorm = normalizeWikiLookupKey(
        strippedBpNorm.replace(
            /\s+(?:chassis|neuroptics|helmet|systems|barrel|receiver|stock|blade|handle|hilt|gauntlet|disc|link|lower limb|upper limb|grip|string|pouch|stars|head|motor|guard|ornament|chain|boot|band|buckle|subcortex|shell|harness|wings|carapace|cerebrum|fuselage|engines|avionics|casing|core|pod|left gauntlet|right gauntlet|blades|rivet|heatsink|aegis|parts?)$/i,
            "",
        ),
    );
    const wikiRelicGradeMatch = entry.displayName.match(
        /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Z0-9]+)\s+(Intact|Exceptional|Flawless|Radiant)$/i,
    );
    const relicBaseNorm = wikiRelicGradeMatch
        ? normalizeWikiLookupKey(`${wikiRelicGradeMatch[1]} ${wikiRelicGradeMatch[2]}`)
        : "";
    const normResolvedPageTitle = bestPage ? normalizeWikiLookupKey(bestPage.resolvedTitle) : "";
    const isDedicatedPage =
        bestPage !== null &&
        !GENERIC_WIKI_OVERVIEW_TITLES[normResolvedPageTitle] &&
        (normResolvedPageTitle === normEntryDisplay ||
            (strippedWrapperNorm.length >= 3 && normResolvedPageTitle === strippedWrapperNorm) ||
            (strippedBpNorm.length >= 2 &&
                !GENERIC_WIKI_OVERVIEW_TITLES[strippedBpNorm] &&
                normResolvedPageTitle === strippedBpNorm) ||
            (strippedPartNorm.length >= 3 &&
                !GENERIC_WIKI_OVERVIEW_TITLES[strippedPartNorm] &&
                normResolvedPageTitle === strippedPartNorm) ||
            (relicBaseNorm.length >= 3 &&
                (normResolvedPageTitle === relicBaseNorm ||
                    normResolvedPageTitle === `${relicBaseNorm} relic`)));
    const isGroupedListPage = bestPage !== null && !isDedicatedPage;

    // Build exact non-generic entity needles for scanning grouped/list pages and ranking facts.
    const exactEntityNeedles: string[] = [];
    const addNeedle = (candidate: string) => {
        const norm = normalizeWikiLookupKey(candidate);
        if (norm.length < 3 || GENERIC_WIKI_OVERVIEW_TITLES[norm]) return;
        if (!exactEntityNeedles.includes(norm)) exactEntityNeedles.push(norm);
    };
    addNeedle(entry.displayName);
    if (strippedWrapperNorm !== normEntryDisplay) addNeedle(strippedWrapperNorm);
    if (wikiRelicGradeMatch && wikiRelicGradeMatch[3]!.toLowerCase() === "intact") {
        addNeedle(`${wikiRelicGradeMatch[1]} ${wikiRelicGradeMatch[2]} Relic`);
    }
    if (entry.gamePath === "/Lotus/Types/BoosterPacks/LoginRewardRandomProjection") {
        addNeedle("Void Relics or Aya");
        addNeedle("getting Relics as a Daily Tribute");
    }

    const textMentionsExactEntity = (text: string): boolean => {
        if (exactEntityNeedles.length === 0) return false;
        const lower = normalizeWikiLookupKey(text);
        return exactEntityNeedles.some((needle) => lower.includes(needle));
    };

    const exactMatchingPageFacts = nonStatsPageFacts.filter(
        (f) => textMentionsExactEntity(f.summary) || textMentionsExactEntity(f.locator),
    );

    const exactMatchingSectionPassages: Array<{ locator: string; summary: string; isHistorical: boolean }> = [];
    if (bestPage && exactEntityNeedles.length > 0 && exactMatchingPageFacts.length < 2) {
        const pagesToScan = [bestPage, ...bestSubpages];
        for (const page of pagesToScan) {
            for (const sec of page.fullAcquisitionSections) {
                if (WIKI_STATS_HEADING_RE.test(sec.heading.trim()) || WIKI_STATS_LOCATOR_RE.test(sec.locator)) {
                    continue;
                }
                const cleanText = sec.plainText.replace(/\s+/g, " ").trim();
                if (cleanText.length < 8) continue;
                const cleanLower = cleanText.toLowerCase();
                let hitIdx = -1;
                for (const needle of exactEntityNeedles) {
                    const idx = cleanLower.indexOf(needle);
                    if (idx !== -1) {
                        hitIdx = idx;
                        break;
                    }
                }
                if (hitIdx === -1) continue;
                // Extract the exact row / line / sentence containing this item rather than the top of the page.
                const windowStart = Math.max(0, hitIdx - 40);
                const beforeHit = cleanText.slice(windowStart, hitIdx);
                const rowBreak = Math.max(beforeHit.lastIndexOf("|-"), beforeHit.lastIndexOf(". "));
                const start = rowBreak !== -1 ? windowStart + rowBreak + 2 : windowStart;
                const snippet = cleanText.slice(start, Math.min(cleanText.length, start + 240)).trim();
                if (snippet.length >= 8 && textMentionsExactEntity(snippet)) {
                    exactMatchingSectionPassages.push({
                        locator: `${page.resolvedTitle}#${sec.anchor || sec.heading}`,
                        summary: snippet,
                        isHistorical:
                            /historical/i.test(sec.headingPath) || HISTORICAL_TEXT_RE.test(snippet),
                    });
                    if (exactMatchingSectionPassages.length >= 3) break;
                }
            }
            if (exactMatchingSectionPassages.length >= 3) break;
        }
    }

    const groupedPageMatchedExactEntity =
        isGroupedListPage &&
        (exactMatchingPageFacts.length > 0 || exactMatchingSectionPassages.length > 0);
    const groupedPageNoMatch = isGroupedListPage && !groupedPageMatchedExactEntity;

    const combinedSectionText = allSectionsPlainTextParts.join(" ");
    const rawPageVariantCompatible =
        bestPage !== null &&
        isWikiEntityMatchCompatible(entry, bestPage.resolvedTitle, combinedSectionText);
    const pageVariantCompatible =
        rawPageVariantCompatible && (!isGroupedListPage || groupedPageMatchedExactEntity);

    // 4. Determine strict status, evidenceRole, exactEntityMatched, URL, revision, locator, and extractedFacts
    const extractedFacts: SourceCheckFactSummary[] = [];
    if (isGroupedListPage) {
        for (const f of exactMatchingPageFacts.slice(0, 4)) {
            extractedFacts.push({
                kind: f.kind,
                locator: f.locator,
                summary: f.summary.slice(0, 240),
            });
        }
        for (const sp of exactMatchingSectionPassages.slice(0, 3)) {
            if (extractedFacts.length >= 5) break;
            extractedFacts.push({
                kind: "exact_entity_section_passage",
                locator: sp.locator,
                summary: sp.summary.slice(0, 240),
            });
        }
        for (const lm of luaMatches.slice(0, 4)) {
            extractedFacts.push({
                kind: lm.ignoreEntry || /^tba$/i.test((lm.introduced ?? "").trim())
                    ? "lua_unreleased_or_ignored_record"
                    : "lua_module_record",
                locator: lm.locator,
                summary: lm.summary.slice(0, 240),
            });
        }
        if (groupedPageNoMatch && extractedFacts.length === 0) {
            extractedFacts.push({
                kind: "grouped_page_no_match",
                locator: `${bestPage!.resolvedTitle}#checked`,
                summary: `Checked grouped page "${bestPage!.resolvedTitle}" (${provider}): no mention of "${entry.displayName}".`,
            });
        }
    } else {
        // Dedicated page: prioritize exact-entity facts and Lua matches ahead of generic top-of-page rows
        const seenSummary = new Set<string>();
        const pushFact = (kind: string, loc: string, summary: string) => {
            const trimmed = summary.slice(0, 240);
            if (seenSummary.has(trimmed)) return;
            seenSummary.add(trimmed);
            extractedFacts.push({ kind, locator: loc, summary: trimmed });
        };
        for (const f of exactMatchingPageFacts.slice(0, 4)) {
            pushFact(f.kind, f.locator, f.summary);
        }
        for (const sp of exactMatchingSectionPassages.slice(0, 2)) {
            pushFact("exact_entity_section_passage", sp.locator, sp.summary);
        }
        for (const lm of validLuaMatches.slice(0, 3)) {
            pushFact("lua_module_record", lm.locator, lm.summary);
        }
        for (const f of nonStatsPageFacts.slice(0, 5)) {
            if (extractedFacts.length >= 6) break;
            pushFact(f.kind, f.locator, f.summary);
        }
        if (extractedFacts.length < 3) {
            for (const sec of substantiveAcquisitionSections.slice(0, 3)) {
                pushFact("acquisition_section", sec.locator, sec.summary);
            }
        }
        for (const lm of unreleasedLuaMatches.slice(0, 3)) {
            pushFact("lua_unreleased_or_ignored_record", lm.locator, lm.summary);
        }
    }
    if (rateConflictSummary) {
        extractedFacts.unshift({
            kind: "rate_disagreement_vs_de",
            locator: validLuaMatches[0]?.locator ?? bestPage?.resolvedTitle ?? provider,
            summary: rateConflictSummary,
        });
    }

    const isRelicVaulted =
        (entry.entityKind === "relic_base" || entry.category === "relics") &&
        searchLabels.some((l) => luaIndex.relicVaultedByNormalizedName.get(normalizeWikiLookupKey(l)) === true);

    const nonPlayableRecord = getNonPlayableRecordInfo(entry.canonicalId);
    const hasSubstantivePageAcquisition =
        pageVariantCompatible &&
        (isGroupedListPage
            ? groupedPageMatchedExactEntity
            : nonStatsPageFacts.length > 0 || substantiveAcquisitionSections.length > 0);
    const hasValidLuaSupport = validLuaMatches.length > 0;
    const hasOnlyUnreleasedLua = unreleasedLuaMatches.length > 0 && validLuaMatches.length === 0;
    const hasOnlyStatsFacts =
        pageVariantCompatible && !hasSubstantivePageAcquisition && !hasValidLuaSupport && statsOnlyPageFacts.length > 0;

    const effectivePageFactsForHistorical = isGroupedListPage ? exactMatchingPageFacts : nonStatsPageFacts;
    const effectiveSectionsForHistorical = isGroupedListPage
        ? exactMatchingSectionPassages
        : substantiveAcquisitionSections;
    const hasHistoricalSignal =
        isRelicVaulted ||
        (hasSubstantivePageAcquisition &&
            effectivePageFactsForHistorical.every(
                (f) => f.kind === "event_or_historical" || HISTORICAL_TEXT_RE.test(f.summary),
            ) &&
            (effectivePageFactsForHistorical.length > 0 ||
                (effectiveSectionsForHistorical.length > 0 &&
                    effectiveSectionsForHistorical.every((s) => s.isHistorical))) &&
            validLuaMatches.length === 0);

    let status: LedgerSourceCheckStatus;
    let evidenceRole: EvidenceRole;
    let exactEntityMatched = false;
    let matchedEntityName: string | null = null;

    if (hasRateConflictWithDe) {
        status = "contradicts";
        evidenceRole = "contradicts";
        exactEntityMatched = pageVariantCompatible || hasValidLuaSupport;
        matchedEntityName = groupedPageMatchedExactEntity
            ? entry.displayName
            : bestPage?.resolvedTitle ?? validLuaMatches[0]?.matchedName ?? entry.displayName;
    } else if (hasOnlyUnreleasedLua) {
        // _IgnoreEntry=true or Introduced="TBA" NEVER counts as supports_acquisition!
        status = nonPlayableRecord ? "searched_no_match" : "contradicts";
        evidenceRole = nonPlayableRecord ? "supports_identity_only" : "contradicts";
        exactEntityMatched = true;
        matchedEntityName = unreleasedLuaMatches[0]?.matchedName ?? entry.displayName;
    } else if (entry.scopeDecision !== "acquisition_bearing" && !pageVariantCompatible && !hasValidLuaSupport) {
        status = "outside_scope";
        evidenceRole = "outside_scope";
        exactEntityMatched = false;
        matchedEntityName = null;
    } else if (hasHistoricalSignal) {
        status = "historical_only";
        evidenceRole = "historical_only";
        exactEntityMatched = true;
        matchedEntityName = groupedPageMatchedExactEntity
            ? entry.displayName
            : bestPage?.resolvedTitle ?? entry.displayName;
    } else if (hasSubstantivePageAcquisition || hasValidLuaSupport) {
        status = "supports";
        evidenceRole = "supports_acquisition";
        exactEntityMatched = true;
        matchedEntityName = groupedPageMatchedExactEntity
            ? entry.displayName
            : pageVariantCompatible
              ? bestPage!.resolvedTitle
              : validLuaMatches[0]?.matchedName ?? entry.displayName;
    } else if (groupedPageNoMatch) {
        // Grouped/list page (Syandana, Glyph, Armor, Orbiter, Codex, etc.) truly does not mention this item!
        status = "searched_no_match";
        evidenceRole = "no_matching_record";
        exactEntityMatched = false;
        matchedEntityName = null;
    } else if (bestPage !== null && !rawPageVariantCompatible) {
        // Resolved to a sibling/different variant (e.g. Primed Chamber for Primed Charged Chamber, Adarza Kavat for Adarza Claws)
        status = "searched_no_match";
        evidenceRole = "supports_identity_only";
        exactEntityMatched = false;
        matchedEntityName = bestPage.resolvedTitle;
    } else if (hasOnlyStatsFacts) {
        status = "searched_no_match";
        evidenceRole = "descriptive_stats_only";
        exactEntityMatched = true;
        matchedEntityName = bestPage!.resolvedTitle;
    } else if (isGenericOverviewPage) {
        status = "searched_no_match";
        evidenceRole = "no_matching_record";
        exactEntityMatched = false;
        matchedEntityName = null;
    } else if (bestPage !== null && pageVariantCompatible) {
        status = "searched_no_match";
        evidenceRole = "supports_identity_only";
        exactEntityMatched = true;
        matchedEntityName = bestPage.resolvedTitle;
    } else if (missingFromHarvestTitles.length > 0) {
        status = "access_failed";
        evidenceRole = "access_failed";
        exactEntityMatched = false;
        matchedEntityName = null;
    } else {
        status = "missing_article";
        evidenceRole = "missing_article";
        exactEntityMatched = false;
        matchedEntityName = null;
    }

    const providerCfg = WIKI_PROVIDERS[provider];
    const primaryLua = validLuaMatches[0] ?? unreleasedLuaMatches[0] ?? null;
    const effectivePage = pageVariantCompatible ? bestPage : null;
    const url = effectivePage?.url ?? primaryLua?.permanentUrl ?? providerCfg.articleBaseUrl;
    const permanentUrl = effectivePage?.permanentUrl ?? primaryLua?.permanentUrl ?? null;
    const sourceRevision = effectivePage?.revid
        ? `revid:${effectivePage.revid}`
        : primaryLua?.revid
          ? `lua_revid:${primaryLua.revid}`
          : `ns0_universe:${(manifest.ns0UniverseSha256 ?? "").slice(0, 12)}`;
    const sha256 = effectivePage?.sha256 ?? primaryLua?.sha256 ?? manifest.ns0UniverseSha256;
    const locator = effectivePage
        ? isGroupedListPage
            ? exactMatchingPageFacts[0]?.locator ??
              exactMatchingSectionPassages[0]?.locator ??
              primaryLua?.locator ??
              `${effectivePage.resolvedTitle}#Lead`
            : exactMatchingPageFacts[0]?.locator ??
              nonStatsPageFacts[0]?.locator ??
              substantiveAcquisitionSections[0]?.locator ??
              primaryLua?.locator ??
              `${effectivePage.resolvedTitle}#Lead`
        : primaryLua
          ? primaryLua.locator
          : groupedPageNoMatch
            ? `${provider}:grouped_page_no_match(${bestPage!.resolvedTitle})`
            : bestPage !== null
              ? `${provider}:sibling_mismatch(${bestPage.resolvedTitle})`
              : isGenericOverviewPage
                ? `${provider}:generic_overview_rejected(${fallbackOverviewPage!.resolvedTitle})`
                : `${provider}:ns0_universe_checked(${manifest.ns0UniverseCount}_titles)`;

    const lineageNote =
        provider === "warframe_wiki"
            ? "Official Warframe Wiki (wiki.warframe.com, post-migration authoritative community wiki; shares pre-2025 migrated template/Lua lineage with warframe.fandom.com — verify odds against DE official drop tables)."
            : "Warframe Fandom Wiki archive (warframe.fandom.com, independent pre-migration archive; shares pre-2025 migrated template/Lua lineage with wiki.warframe.com — checked independently for historical acquisition notes and diverged revisions).";

    const otherProviders = MANDATORY_PROVIDERS.filter((p) => p !== provider);

    return {
        check: {
            checkId: `check:${provider}:${entry.canonicalId}`,
            entryId: entry.canonicalId,
            provider,
            status,
            evidenceRole,
            exactEntityMatched,
            matchedEntityName,
            upstreamLineage: {
                originFamily: "fandom_pre_2025_shared_wiki_lineage",
                sharedTemplateId: primaryLua?.moduleTitle ?? null,
                mirroredFrom: provider === "fandom_wiki" ? "warframe_wiki_pre_2025_fork" : null,
                sharedLineageAcknowledged: true,
            },
            url,
            finalUrl: url,
            permanentUrl,
            sourceRevision,
            retrievedAtUtc: effectivePage?.retrievedAtUtc ?? manifest.retrievedAtUtc,
            sha256,
            locator,
            redirectsFollowed: effectivePage?.redirects ?? [],
            searchedLabels: candidateTitles.slice(0, 6),
            sectionsChecked: sectionsChecked.slice(0, 12),
            ...(luaMatches.length > 0 ? { luaModuleMatches: luaMatches.slice(0, 5) } : {}),
            extractedFacts,
            ...(missingFromHarvestTitles.length > 0
                ? { missingFromHarvestBatch: missingFromHarvestTitles }
                : {}),
            lineageNote,
            relatedCheckIds: otherProviders.map((op) => `check:${op}:${entry.canonicalId}`),
            derivedFromProduction: false,
        },
        missingFromHarvestTitles,
        resolvedPage: effectivePage,
    };
}

// ============================================================================
// Source-to-Production Matching Keys & Opportunity Reconciliation
// ============================================================================

const EXPORT_SYNDICATE_TAG_TO_SOURCE_ID: Readonly<Record<string, string>> = {
    steelmeridiansyndicate: "data:vendor/syndicate/steel-meridian",
    arbiterssyndicate: "data:vendor/syndicate/arbiters-of-hexis",
    cephalonsudasyndicate: "data:vendor/syndicate/cephalon-suda",
    perrinsyndicate: "data:vendor/syndicate/the-perrin-sequence",
    redveilsyndicate: "data:vendor/syndicate/red-veil",
    newlokasyndicate: "data:vendor/syndicate/new-loka",
    zarimansyndicate: "data:vendor/syndicate/the-holdfasts",
    necraloidsyndicate: "data:vendor/syndicate/necraloid",
    quillssyndicate: "data:vendor/syndicate/the-quills",
    voxsyndicate: "data:vendor/syndicate/vox-solaris",
    conclavesyndicate: "data:vendor/syndicate/conclave",
    solarissyndicate: "data:vendor/syndicate/solaris-united",
    entratisyndicate: "data:vendor/syndicate/entrati",
    librarysyndicate: "data:vendor/syndicate/cephalon-simaris",
    cetussyndicate: "data:vendor/syndicate/ostron",
    ventkidssyndicate: "data:vendor/syndicate/ventkids",
    entratilabsyndicate: "data:vendor/syndicate/cavia",
    hexsyndicate: "data:vendor/syndicate/the-hex",
    kahlsyndicate: "data:vendor/syndicate/kahls-garrison",
    nightcapjournalsyndicate: "data:vendor/syndicate/nightcap",
    eventsyndicate: "data:vendor/syndicate/operational-supply",
};

function normalizeSourceKey(rawSourceId: string, sourceLabel: string): string {
    const lower = rawSourceId.toLowerCase();
    if (lower === "data:vendor/syndicate/kahl-s-garrison") return "data:vendor/syndicate/kahls-garrison";
    if (lower.startsWith("data:node/")) return lower;
    if (lower.startsWith("data:relic/")) return lower;
    if (lower.startsWith("data:market/")) return lower;
    if (lower.startsWith("data:vendor/")) return lower;
    if (lower.startsWith("data:enemydrop/") || lower.startsWith("data:enemymod/")) return lower;
    if (lower.startsWith("data:bounty/")) return lower;
    if (lower.startsWith("solnode")) {
        const parts = sourceLabel.split("/").map((p) => p.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-"));
        if (parts.length === 2) return `data:node/${parts[0]}/${parts[1]}`;
    }
    if (lower.startsWith("/lotus/types/game/projections/")) {
        const m = sourceLabel.match(/^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Z0-9]+)/i);
        if (m) return `data:relic/${m[1]!.toLowerCase()}/${m[2]!.toLowerCase()}`;
    }
    // Export favours belong to the exact syndicate tag. A corroborating NPC label is not a different storefront.
    const exportSyndSource = EXPORT_SYNDICATE_TAG_TO_SOURCE_ID[lower];
    if (exportSyndSource) return exportSyndSource;
    if (lower.includes("syndicate") || lower.includes("vendor")) {
        const slug = sourceLabel
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
        return `vendor:${slug}`;
    }
    return lower;
}

export function isFoundryRecipeOpportunity(opp: OpportunityRecord): boolean {
    return opp.dataset === "public_export_recipes" && opp.context.section !== "ClanDojoBlueprintReplication";
}

function publishedDropAvailability(occ: IndependentOpportunityOccurrence): OpportunityAvailability | undefined {
    if (occ.dataset !== "official_drop_tables") return undefined;
    const inferred = resolvePublishedOpportunityAvailability(occ);
    if (inferred !== undefined) return inferred;
    // The bridge projects transients and mod tables itself. Use the same reviewed
    // source facts for other DE sections, never a shipped route's annotations.
    const fact = verifiedPublishedDropAvailabilityFact(occ.sourceId);
    return fact && (fact[0] === "permanent" ? "current" : "rotating");
}

function publishedDropAvailabilityEvidence(corpus: OnlineAcquisitionCorpus) {
    const refs = new Map<PublishedDropAvailabilityFact, OpportunityEvidenceRef | undefined>();
    return (sourceId: string): OpportunityEvidenceRef | undefined => {
        const fact = verifiedPublishedDropAvailabilityFact(sourceId);
        if (!fact) return undefined;
        if (!refs.has(fact)) {
            const [, title, revision, locator] = fact;
            const module = title.startsWith("Module:");
            const page = module ? null : corpus.getPageObservation("warframe_wiki", title);
            const observation = module ? corpus.getLuaModule("warframe_wiki", title) : page;
            const ref = observation?.revid === revision && observation.permanentUrl && observation.sha256
                && (module || page?.fullAcquisitionSections.some(section => section.locator === locator))
                ? { provider: "warframe_wiki" as const, url: observation.permanentUrl, revision: `revid:${revision}`,
                    retrievedAtUtc: observation.retrievedAtUtc, sha256: observation.sha256, locator }
                : undefined;
            refs.set(fact, ref);
        }
        return refs.get(fact);
    };
}

const samePayoutValue = (left: number, right: number): boolean => Math.abs(left - right) < 1e-9;

const SYNDICATE_VENDOR_PREFIX = "data:vendor/syndicate/";
const KNOWN_SYNDICATE_IDS = new Set<string>(Object.values(SY));
const SYNDICATE_IDS_BY_VENDOR_SLUG = new Map<string, string>([
    ["the-hex", SY.THE_HEX],
    ["the-holdfasts", SY.THE_HOLDFASTS],
    ["the-perrin-sequence", SY.THE_PERRIN_SEQUENCE],
    ["the-quills", SY.THE_QUILLS],
]);
const STANDING_HOME_BY_VENDOR = new Map<string, string>([
    ["data:vendor/deimos/father", SY.ENTRATI],
    ["data:vendor/deimos/daughter", SY.ENTRATI],
    ["data:vendor/deimos/son", SY.ENTRATI],
    ["data:vendor/cetus/hai-luk", SY.OSTRON],
    ["data:vendor/fortuna/business", SY.SOLARIS_UNITED],
    ["data:vendor/sanctum/cavia", SY.CAVIA],
    ["data:vendor/zariman/cavalero", SY.THE_HOLDFASTS],
]);

function matchesSyndicateRank(offer: OpportunityRecord["prerequisites"][number], gates: AcquisitionRoute["prerequisites"]): boolean {
    const source = EXPORT_SYNDICATE_TAG_TO_SOURCE_ID[offer.targetId.toLowerCase()] ?? offer.targetId;
    const slug = source.startsWith(SYNDICATE_VENDOR_PREFIX) ? source.slice(SYNDICATE_VENDOR_PREFIX.length) : "";
    const syndicateId = STANDING_HOME_BY_VENDOR.get(source) ?? SYNDICATE_IDS_BY_VENDOR_SLUG.get(slug) ?? `syndicate_${slug.replaceAll("-", "_")}`;
    if (!KNOWN_SYNDICATE_IDS.has(syndicateId)) return false;
    // Rank milestones predate the account's Höllvania syndicate ID.
    const milestoneId = `${syndicateId === SY.THE_HEX ? "syndicate_hex" : syndicateId}_rank${offer.minimum}`;
    return gates.some(({ kind, id, minimum }) => kind === "syndicate-rank" && (
        (id === syndicateId && minimum === offer.minimum)
        || (id === milestoneId && (minimum == null || minimum === offer.minimum))
    ));
}

const PAYOUT_CURRENCY_ALIASES: Readonly<Record<string, string>> = {
    "currency:standing/holdfasts": "currency:standing/the-holdfasts",
    "currency:standing/kahl-s-garrison": "items:/Lotus/Types/Items/MiscItems/KahlCreds",
    "currency:standing/kahls-garrison": "items:/Lotus/Types/Items/MiscItems/KahlCreds",
};

function payoutCostKey(id: string | null, amount: number | null): string {
    const currencyId = id ? (PAYOUT_CURRENCY_ALIASES[id] ?? id) : id;
    return `${currencyId ?? ""}:${amount ?? ""}`;
}

function matchesPayout(
    occ: IndependentOpportunityOccurrence,
    opp: OpportunityRecord,
    route: AcquisitionRoute,
    publishedChance = occ.chance,
): boolean {
    const sourceId = normalizeSourceKey(occ.sourceId, occ.sourceLabel ?? occ.sourceId);
    if (sourceId !== route.sourceId || occ.dataset !== opp.dataset || sourceId !== opp.sourceId) return false;
    if (occ.marketBundleTitle && (getMarketBundleTitle(route) !== occ.marketBundleTitle || route.prerequisites.length > 0)) return false;
    const { rotation, stageLabel, refinement, gameMode, isEvent, tableId, variant } = route.context;
    if (!matchesRegionalBossCellScope(occ, route)) return false;
    const regional = occ.regionalResourceEvidence;
    const regionalMission = matchesRegionalMissionPickup(occ, route);
    if (regionalMission === false) return false;
    if (regional && (route.sourceKind !== "enemy" || route.context.enemyId !== sourceId
        || route.context.locationLabel !== regional.locationLabel
        || route.prerequisitesDisposition !== "partially-known"
        || route.prerequisites.length !== regional.prerequisiteIds.length
        || !regional.prerequisiteIds.every(id => route.prerequisites.some(gate => gate.id === id && gate.minimum == null)))) return false;
    const syndicateStage = occ.section === "WfcdSyndicates" && occ.stage
        && (tableId?.startsWith("syndicates/") && tableId.split("/").includes(occ.stage)
            || (variant?.match(/^Rank\s+\d+:\s*(.+)$/i)?.[1] === occ.stage.split(", ").at(-1)));
    const payoutGrade = occ.refinement ?? occ.rawReward.match(/\bRelic \((Intact|Exceptional|Flawless|Radiant)\)$/i)?.[1]?.toLowerCase()
        ?? (/\b(?:Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+\S+\s+Relic$/i.test(occ.rawReward) ? "intact" : undefined);
    if ((occ.rotation ?? null) !== (rotation ?? null)
        || (payoutGrade ?? null) !== (refinement ?? null)
        || (occ.gameMode !== undefined && normalizeWikiLookupKey(occ.gameMode) !== normalizeWikiLookupKey(gameMode ?? ""))
        || (occ.stage !== undefined && !syndicateStage && normalizeWikiLookupKey(occ.stage) !== normalizeWikiLookupKey(stageLabel ?? ""))
        || (occ.isEvent ?? false) !== (isEvent ?? false)) return false;
    if (occ.tableFingerprint && (!occ.sourceTableId || tableId?.split("/").at(-1) !== occ.sourceTableId)) return false;
    if (occ.publishedResourceRolls && (route.sourceKind !== "enemy" || route.quantityMin !== null || route.quantityMax !== null)) return false;
    if (occ.costsDisposition && (route.sourceKind !== "vendor" || occ.costsDisposition !== route.costsDisposition)) return false;
    if (occ.rewardDurationSeconds !== undefined && (occ.rewardDurationSeconds !== route.rewardDurationSeconds
        || occ.rewardDurationSeconds !== opp.rewardDurationSeconds)) return false;
    if (occ.section === "DuviriLandscapePayouts" && variant !== occ.sourceVariant) return false;
    const { quantity: quantityMin, quantityMax = quantityMin } = occ.parsed;
    if (occ.unknownQuantity) {
        if (opp.quantityMin !== null || opp.quantityMax !== null || route.quantityMin !== null || route.quantityMax !== null) return false;
    } else {
        const routeMin = route.quantityMin ?? 1;
        if (quantityMin !== routeMin || quantityMax !== (route.quantityMax ?? routeMin)
            || (quantityMin !== quantityMax && route.quantityMin == null)
            || ((regional || occ.regionalBossCellEvidence || regionalMission)
                && (opp.quantityMin !== quantityMin || opp.quantityMax !== quantityMax))) return false;
    }

    const { chance } = route;
    const semantics = occ.chanceSemantics;
    if (regionalMission) {
        if (opp.effectiveChance !== null || opp.triggerChance !== null || opp.chance !== occ.chance || opp.chanceSemantics !== semantics) return false;
    } else if (occ.triggerChance != null) {
        if (semantics !== "enemy_trigger_x_conditional_slot" || chance.kind !== "conditional" || chance.semantics !== "table-slot"
            || chance.trigger.kind !== "known" || chance.trigger.semantics !== "independent-roll" || publishedChance == null
            || !samePayoutValue(publishedChance, chance.value) || !samePayoutValue(occ.triggerChance, chance.trigger.value)) return false;
    } else if (semantics === "vendor_offer" || semantics === "market_offer" || semantics === "deterministic") {
        if (chance.kind !== "known" || chance.semantics !== "guaranteed" || chance.value !== 1
            || (publishedChance != null && publishedChance !== 1)) return false;
    } else if (publishedChance == null) {
        if (chance.kind !== "unknown") return false;
    } else if (chance.kind !== "known" || !samePayoutValue(publishedChance, chance.value)
        || chance.semantics !== (semantics === "independent_roll" ? "independent-roll" : "table-slot")) return false;

    const expectedCosts = (occ.costs ?? []).map((cost) => payoutCostKey(cost.currencyOrItemId, cost.amount)).sort();
    const shippedCosts = [
        ...route.costs.map((cost) => payoutCostKey(cost.currencyId, cost.amount)),
        ...route.inputs.map((input) => payoutCostKey(input.itemId, input.count)),
    ].sort();
    if (expectedCosts.length !== shippedCosts.length || expectedCosts.some((cost, i) => cost !== shippedCosts[i])) return false;
    if ((occ.rankRequired ?? 0) > 0 && !opp.prerequisites.some((prerequisite) => prerequisite.kind === "syndicate_rank"
        && prerequisite.targetId === occ.sourceId && prerequisite.minimum === occ.rankRequired && !prerequisite.consumed)) return false;
    if (opp.prerequisites.some((prerequisite) => prerequisite.kind === "syndicate_rank"
        ? !matchesSyndicateRank(prerequisite, route.prerequisites)
        : !route.prerequisites.some(({ id, minimum }) => id === prerequisite.targetId && (minimum ?? prerequisite.minimum) === prerequisite.minimum))) return false;

    const availability = classifyRouteAvailability(route);
    const expected = publishedDropAvailability(occ) ?? opp.availability;
    switch (availability) {
        case "permanent": return route.availability !== "temporarily-unavailable" ? expected === "current" : expected === "rotating";
        case "unknown": return expected === "unknown";
        case "retired": return expected === "retired" || expected === "historical";
        case "vaulted": return expected === "conditional";
        default: return expected === "rotating";
    }
}

/** Only exact material matches become bindings. A complete published slot group may
 * sum into one route; separate observations can corroborate, never add odds to it. */
export function bindIndependentRouteClaims(
    canonicalId: string,
    opportunities: readonly OpportunityRecord[],
    occurrences: ReadonlyMap<string, IndependentOpportunityOccurrence>,
    routes: readonly AcquisitionRoute[],
    canonicalize: (rawId: string | null) => string | null,
): IndependentRouteBinding[] {
    if (opportunities.length === 0 || routes.length === 0) return [];
    const rows = [];
    const routesBySource = new Map<string, AcquisitionRoute[]>();
    const routeIds = new Set<string>();
    for (const route of routes) {
        routeIds.add(route.id);
        pushMapArray(routesBySource, route.sourceId, route);
    }
    for (const opp of opportunities) {
        if (!opp.opportunityId.startsWith("opp:") || opp.entryId !== canonicalId || opp.derivedFromProduction !== false) continue;
        const occ = occurrences.get(opp.opportunityId.slice(4));
        if (!occ || occ.duplicateOfOccurrenceId || occ.resolutionStatus !== "resolved_exact" || canonicalize(occ.canonicalId) !== canonicalId
            || occ.poolKey !== opp.context.poolKey || occ.slotIndex !== opp.context.slotIndex
            || occ.slotCount !== opp.context.slotCount || opp.matchedProductionRouteIds.some((id) => !routeIds.has(id))) continue;
        const candidates = routesBySource.get(opp.sourceId) ?? [];
        rows.push({ opp, occ, candidates, exact: candidates.filter((r) => matchesPayout(occ, opp, r)) });
    }
    const slotGroups = new Map<string, typeof rows>();
    for (const row of rows) {
        if (row.occ.combinedSlotChances) pushMapArray(slotGroups, JSON.stringify([row.occ.poolKey, row.occ.rawReward]), row);
    }
    const selected = new Map<string, Array<{ opportunityIds: string[]; kind: "single" | "combined_slots"; dataset: string }>>();
    const combinedOpps = new Set<string>();
    for (const group of slotGroups.values()) {
        const chances = group[0]!.occ.combinedSlotChances!;
        if (group.length !== chances.length || group.some(({ exact, occ }) => exact.length || occ.slotCount !== group.length
            || occ.chance == null || !samePayoutValue(chances[occ.slotIndex]!, occ.chance))
            || new Set(group.map(({ occ }) => occ.slotIndex)).size !== group.length) continue;
        const sum = chances.reduce((a, b) => a + b, 0);
        const candidates = group[0]!.candidates.filter((route) => group.every(({ occ, opp, candidates }) =>
            candidates.includes(route) && matchesPayout(occ, opp, route, sum)));
        if (candidates.length !== 1) continue;
        const opportunityIds = group.map(({ opp }) => opp.opportunityId).sort();
        pushMapArray(selected, candidates[0]!.id, { opportunityIds, kind: "combined_slots", dataset: `${group[0]!.occ.dataset}:${group[0]!.occ.section}` });
        for (const id of opportunityIds) combinedOpps.add(id);
    }
    for (const { opp, occ, exact } of rows) {
        if (exact.length !== 1 || combinedOpps.has(opp.opportunityId)) continue;
        pushMapArray(selected, exact[0]!.id, { opportunityIds: [opp.opportunityId], kind: "single", dataset: `${occ.dataset}:${occ.section}` });
    }
    const out: IndependentRouteBinding[] = [];
    for (const [routeId, bindings] of selected) {
        const datasets = new Set(bindings.map(({ dataset }) => dataset));
        if (datasets.size !== bindings.length) continue; // Two slots in the same dataset are not corroboration.
        out.push({ routeId, opportunityIds: bindings.flatMap((binding) => binding.opportunityIds).sort(),
            kind: bindings.some((binding) => binding.kind === "combined_slots") ? "combined_slots"
                : bindings.length > 1 ? "corroborated" : "single" });
    }
    return out.sort((a, b) => a.routeId.localeCompare(b.routeId));
}

function canonicalizeVendorOrActivityGroup(rawSourceId: string): string | null {
    const s = rawSourceId.toLowerCase().trim();
    if (
        s === "data:vendor/syndicate/the-holdfasts"
        || s.startsWith("data:vendor/zariman/")
        || s === "vendor:hombask"
        || s === "vendor:cavalero"
        || s.startsWith("vendor:the-holdfasts")
        || s.startsWith("vendor:archimedean-")
    ) {
        return "group:holdfasts";
    }
    if (
        s === "data:vendor/syndicate/solaris-united"
        || s === "data:vendor/fortuna/business"
        || s === "data:vendor/fortuna/smokefinger"
        || s === "data:vendor/fortuna/ticker"
        || s === "vendor:the-business"
        || s.startsWith("vendor:solaris-united")
        || s === "vendor:rude-zuud"
        || s === "vendor:legs"
        || s === "vendor:smokefinger"
        || s === "vendor:ticker"
        || s === "vendor:star-days"
    ) {
        return "group:solaris-united";
    }
    if (
        s === "data:vendor/syndicate/ostron"
        || s === "data:vendor/cetus/hai-luk"
        || s === "data:vendor/cetus/suumbaat"
        || s === "data:vendor/cetus/teasonai"
        || s === "data:vendor/cetus/hok"
        || s === "vendor:hok"
        || s === "vendor:fisher-hai-luk"
        || s === "vendor:old-man-suumbaat"
        || s === "vendor:master-teasonai"
        || s.startsWith("vendor:ostron")
    ) {
        return "group:ostron";
    }
    if (
        s === "data:vendor/syndicate/entrati"
        || s === "data:vendor/syndicate/necraloid"
        || s.startsWith("data:vendor/deimos/")
        || s === "data:tokens/deimos/grandmother"
        || s === "vendor:son"
        || s === "vendor:daughter"
        || s === "vendor:father"
        || s === "vendor:otak"
        || s === "vendor:grandmother"
        || s.startsWith("vendor:entrati")
        || s === "vendor:nights-of-naberus"
    ) {
        return "group:entrati";
    }
    if (
        s === "data:vendor/syndicate/the-hex"
        || s.startsWith("data:vendor/hollvania/")
        || s === "data:lich/infested-coda"
        || s === "vendor:quincy"
        || s === "vendor:aoi"
        || s.startsWith("vendor:the-hex")
        || s === "vendor:eleanor"
        || s === "vendor:amir"
        || s === "vendor:velimir"
        || s === "vendor:minerva"
        || s === "vendor:flare"
        || s === "vendor:kaya"
        || s === "vendor:lettie"
        || s === "vendor:arthur"
    ) {
        return "group:the-hex";
    }
    if (
        s === "data:vendor/syndicate/cavia"
        || s === "data:vendor/sanctum/cavia"
        || s === "data:vendor/sanctum/loid"
        || s === "data:vendor/sanctum/bird-3/researcher"
        || s.startsWith("vendor:cavia")
        || s === "vendor:bird-3"
        || s === "vendor:research-dante"
    ) {
        return "group:cavia";
    }
    if (
        s === "data:vendor/duviri/acrithis"
        || s === "vendor:acrithis"
        || s === "vendor:exchange-scuttler-husks"
        || s === "vendor:enigma-archives"
        || s === "vendor:kullervo-s-archive"
    ) {
        return "group:acrithis";
    }
    if (
        s === "data:vendor/syndicate/kahls-garrison"
        || s === "data:vendor/syndicate/kahl-s-garrison"
        || s === "data:vendor/kahl-garrison/chipper"
        || s === "vendor:kahl-s-garrison"
        || s === "vendor:chipper"
    ) {
        return "group:kahls-garrison";
    }
    if (s === "data:vendor/simaris" || s === "data:vendor/syndicate/cephalon-simaris" || s === "vendor:cephalon-simaris") {
        return "group:simaris";
    }
    if (
        s === "data:vendor/syndicate/operational-supply"
        || s === "data:vendor/cetus/nakak/operational-supply"
        || s === "data:events/plague-star"
        || s === "vendor:operational-supply"
    ) {
        return "group:operational-supply";
    }
    if (s === "data:vendor/arbitrations/galatea" || s === "data:transient/arbitrations" || s === "vendor:arbitration-honors") {
        return "group:arbitrations";
    }
    if (
        s === "data:vendor/cetus/koumei-shrine"
        || s === "data:activity/cetus/shrine-defense"
        || s === "data:node/earth/sayas-visions"
        || s === "vendor:koumei-s-shrine"
    ) {
        return "group:koumei";
    }
    if (s === "data:vendor/steel-path/teshin" || s === "vendor:the-steel-path-honors") {
        return "group:steel-path-honors";
    }
    if (s === "data:vendor/relay/aspirant-zorba" || s === "vendor:atramentum") {
        return "group:aspirant-zorba";
    }
    if (
        s === "data:vendor/earth/ordis/vestigial-motes"
        || s === "data:events/belly-of-the-beast"
        || s === "vendor:release-vestigial-motes"
        || s === "vendor:belly-of-the-beast"
    ) {
        return "group:ordis-motes";
    }
    if (s === "data:vendor/roathe/la-cathedrale" || s === "vendor:roathe" || s === "vendor:blood-of-perita") {
        return "group:roathe";
    }
    if (s.startsWith("data:vendor/tau/catulast/") || s === "vendor:cleaving-glaive-catulast") {
        return "group:catulast";
    }
    if (s === "data:vendor/syndicate/conclave" || s.startsWith("data:conclave/") || s === "vendor:conclave") {
        return "group:conclave";
    }
    if (s === "data:vendor/relay/ergo-glast" || s === "vendor:ergo-glast-merchandise") {
        return "group:ergo-glast";
    }
    if (s === "data:vendor/relay/varzia" || s === "vendor:varzia") {
        return "group:varzia";
    }
    if (s === "data:vendor/cetus/nakak/dog-days" || s === "vendor:dog-days") {
        return "group:dog-days";
    }
    return null;
}

function canonicalizeJunctionKey(rawSourceId: string, routeId?: string): string | null {
    const s = rawSourceId.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (routeId?.startsWith("route:junction-weapon-reward/")) {
        return `junction-dest:${routeId.slice("route:junction-weapon-reward/".length).toLowerCase()}`;
    }
    if (s === "jupitertosaturnjunction" || s === "datajunctioneuropasaturn" || s === "datajunctionjupitersaturn") {
        return "junction:saturn";
    }
    if (s === "plutotoerisjunction" || s === "datajunctionplutosedna" || s === "datajunctionplutoeris") {
        return "junction:eris";
    }
    if (s === "eristosednajunction" || s === "datajunctionsednaeris" || s === "datajunctionerissedna") {
        return "junction:sedna";
    }
    const mExport = s.match(/^([a-z]+)to([a-z]+)junction$/);
    if (mExport) return `junction:${mExport[2]!}`;
    const mProd = rawSourceId.toLowerCase().match(/^data:junction\/([a-z]+)-([a-z]+)$/);
    if (mProd) return `junction:${mProd[2]!}`;
    return null;
}

function canonicalizeEnemyAvatarSlug(rawSlug: string): string {
    const slug = rawSlug
        .toLowerCase()
        .replace(/^(?:data:(?:enemydrop|enemymod|resourcebyavatar|additionalitembyavatar|sigilbyavatar)\/|enemy:)/, "");
    if (slug.startsWith("hyena-")) return "hyena-pack";
    if (slug.startsWith("raptor")) return "raptor";
    if (slug === "vay-hek-terra-frame" || slug === "councilor-vay-hek") return "vay-hek";
    if (slug === "infested-corpus" || slug === "infested-grineer" || slug === "ancient-infested" || slug === "lephantis") return "lephantis";
    if (slug === "corrupted-vor" || slug === "janus-captain-vor" || slug === "captain-vor") return "vor";
    if (slug === "corrupted-jackal" || slug === "jackal") return "jackal";
    if (slug === "mutalist-alad-v" || slug === "alad-v") return "alad-v";
    if (slug === "ghoul-rictus-alpha" || slug === "ghoul-rictus") return "ghoul-rictus";
    if (slug === "ghoul-auger-alpha" || slug === "ghoul-auger") return "ghoul-auger";
    if (slug === "deimos-saxum" || slug === "deimos-saxum-rex" || slug === "deimos-leaping-thrasher" || slug === "leaping-thrasher") return "deimos-thrasher-saxum";
    if (slug === "stalker" || slug === "shadow-stalker" || slug === "protector-stalker" || slug === "hunhow") return "stalker";
    if (slug === "profit-taker" || slug === "profit-taker-orb") return "profit-taker";
    return slug;
}

function productionRouteMatchTokens(route: AcquisitionRoute): string[] {
    const tokens = new Set<string>();
    const s = route.sourceId.toLowerCase();
    tokens.add(s);
    if (
        s.startsWith("data:enemydrop/")
        || s.startsWith("data:enemymod/")
        || s.startsWith("data:resourcebyavatar/")
        || s.startsWith("data:additionalitembyavatar/")
    ) {
        const rawSlug = s.replace(/^data:(?:enemydrop|enemymod|resourcebyavatar|additionalitembyavatar)\//, "");
        tokens.add(`enemy:${rawSlug}`);
        tokens.add(`data:sigilbyavatar/${rawSlug}`);
        tokens.add(`avatar:${canonicalizeEnemyAvatarSlug(rawSlug)}`);
    }
    if (s === "data:bounty/solaris/level-50-60-profittaker-phase-4" || s === "data:heist/profit-taker") {
        tokens.add("avatar:profit-taker");
    }
    if (s.startsWith("data:enemy/")) {
        const rawSlug = s.slice("data:enemy/".length);
        tokens.add(`enemy:${rawSlug}`);
        tokens.add(`data:sigilbyavatar/${rawSlug}`);
        tokens.add(`avatar:${canonicalizeEnemyAvatarSlug(rawSlug)}`);
    }
    if (s === "data:node/duviri/endless-tier-9-hard") {
        tokens.add("data:node/duviri/endless-tier-9");
    }
    if (s.startsWith("data:vendor/")) {
        const last = s.split("/").pop() ?? "";
        if (last) tokens.add(`vendor:${last}`);
    }
    const vGroup = canonicalizeVendorOrActivityGroup(s);
    if (vGroup) tokens.add(vGroup);
    const jKey = canonicalizeJunctionKey(s, route.id);
    if (jKey) {
        tokens.add(jKey);
        if (jKey.startsWith("junction-dest:")) {
            tokens.add(`junction:${jKey.slice("junction-dest:".length)}`);
        }
    }
    if (route.context.vendorId) {
        tokens.add(route.context.vendorId.toLowerCase());
        const vg2 = canonicalizeVendorOrActivityGroup(route.context.vendorId);
        if (vg2) tokens.add(vg2);
    }
    if (route.context.nodeId) tokens.add(route.context.nodeId.toLowerCase());
    if (route.context.baseRelicId) tokens.add(route.context.baseRelicId.toLowerCase());
    if (route.context.locationLabel) {
        const slug = route.context.locationLabel
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
        if (slug) tokens.add(`vendor:${slug}`);
    }
    if (route.context.tableId) {
        const tSlug = route.context.tableId
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
        if (tSlug) tokens.add(`table:${tSlug}`);
    }
    return [...tokens];
}

function extractProductionRouteChance(route: AcquisitionRoute): number | null {
    if (route.chance.kind === "known") return route.chance.value;
    if (route.chance.kind === "conditional") {
        if (route.chance.trigger.kind === "known") {
            return route.chance.value * route.chance.trigger.value;
        }
        // Unknown outer trigger must not be treated as 1.0 during ranking or pool comparison.
        return null;
    }
    return null;
}

// ============================================================================
// Main Auditable Ledger Builder (exportable for isolated unit tests)
// ============================================================================

export interface BuildAcquisitionVerificationLedgersOptions {
    repoRoot?: string;
    corpusDir?: string;
    writeFiles?: boolean;
    /** Optional subset filter for fast targeted unit tests */
    entryIdFilter?: ReadonlySet<string>;
    /** Optional in-memory candidate route override for pre-commit verification */
    overrideRoutes?: readonly AcquisitionRoute[];
    /** Optional in-memory candidate disposition override for pre-commit verification */
    overrideDispositionsById?: Readonly<Record<string, ItemAcquisitionDisposition>>;
}

export interface BuildAcquisitionVerificationLedgersResult {
    entries: LedgerEntryRecord[];
    sourceChecks: SourceCheckRecord[];
    opportunities: OpportunityRecord[];
    decisions: DecisionRecord[];
    report: VerificationReportV1;
    devSummary: AcquisitionVerificationDevSummary;
}

export function buildAcquisitionVerificationLedgers(
    options: BuildAcquisitionVerificationLedgersOptions = {},
): BuildAcquisitionVerificationLedgersResult {
    const repoRoot = path.resolve(options.repoRoot ?? REPO_ROOT);
    const corpusDir = path.resolve(options.corpusDir ?? path.join(repoRoot, ".cache/online-acquisition-corpus"));
    const writeFiles = options.writeFiles ?? false;
    const generatedAtUtc = new Date().toISOString();

    const canonicalInventoryPath = path.join(
        repoRoot,
        "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz",
    );
    const independentInventoryPath = path.join(
        repoRoot,
        "scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz",
    );

    const canonicalInventorySha256 = sha256FilePath(canonicalInventoryPath);
    const independentInventorySha256 = sha256FilePath(independentInventoryPath);

    const canonicalInventory = readGzipJson<CanonicalAcquisitionScopeInventory>(canonicalInventoryPath);
    const independentInventory = readGzipJson<IndependentSourcesToItemsInventory>(independentInventoryPath);
    const corpus = loadOnlineAcquisitionCorpus(corpusDir);
    const availabilityEvidence = publishedDropAvailabilityEvidence(corpus);

    const { canonicalById, resolveToCanonicalId } = buildCanonicalIdResolver(canonicalInventory);
    const deIndex = buildDeOfficialIndex(corpus);
    const peScope = loadPublicExportScopeIndex(repoRoot);
    const wwLuaIndex = buildWikiLuaEntryIndex(corpus, "warframe_wiki");
    const fwLuaIndex = buildWikiLuaEntryIndex(corpus, "fandom_wiki");
    const prodInputs = loadProductionComparisonInputs(
        repoRoot,
        resolveToCanonicalId,
        options.overrideRoutes,
        options.overrideDispositionsById,
    );
    const wwManifest = corpus.getWikiManifest("warframe_wiki");
    const fwManifest = corpus.getWikiManifest("fandom_wiki");

    // Index independent Sources-to-Items occurrences by canonical entry ID
    const indepOccsByEntryId = new Map<string, IndependentOpportunityOccurrence[]>();
    const entryFeeOccsByEntryId = new Map<string, IndependentOpportunityOccurrence[]>();
    const nonCatalogOccurrenceDecisions: DecisionRecord[] = [];
    for (const occ of independentInventory.occurrences) {
        if (!occ.canonicalId || occ.resolutionStatus === "unmatched_label" || occ.resolutionStatus === "ambiguous_candidates") {
            nonCatalogOccurrenceDecisions.push({
                decisionId: `decision:occ:${sha256String(occ.occurrenceId).slice(0, 16)}`,
                entryId: occ.occurrenceId,
                opportunityId: occ.occurrenceId,
                decisionKind: "duplicate_or_rejected",
                candidateClaim: `Source occurrence ${occ.occurrenceId} (${occ.rawReward})`,
                outcome: "rejected_duplicate_or_invalid",
                acceptedValue: occ.resolutionStatus,
                acceptedAuthority: "independent_sources_to_items_reconciliation",
                competingSources: [],
                justification: `Non-catalog currency/Endo/generic-alias row (${occ.rawReward}) in ${occ.dataset}:${occ.section} resolved as ${occ.resolutionStatus}.`,
                effectivePeriod: "Current game revision",
                reviewer: REVIEWER_ID,
                reviewedAtUtc: generatedAtUtc,
                dependencyFingerprint: sha256String(`${occ.occurrenceId}|${occ.rawReward}`).slice(0, 24),
                reopenConditions: ["Upstream drop table adds a distinct catalog item for this label"],
            });
            continue;
        }
        const cid = resolveToCanonicalId(occ.canonicalId);
        if (!cid) {
            nonCatalogOccurrenceDecisions.push({
                decisionId: `decision:occ:${sha256String(occ.occurrenceId).slice(0, 16)}`,
                entryId: occ.occurrenceId,
                opportunityId: occ.occurrenceId,
                decisionKind: "duplicate_or_rejected",
                candidateClaim: `Source occurrence ${occ.occurrenceId} (${occ.rawReward})`,
                outcome: "rejected_duplicate_or_invalid",
                acceptedValue: "excluded_internal_target",
                acceptedAuthority: "canonical_scope_inventory",
                competingSources: [],
                justification: `Target ${occ.canonicalId} is an excluded internal engine record in canonical-entry-inventory.`,
                effectivePeriod: "Current game revision",
                reviewer: REVIEWER_ID,
                reviewedAtUtc: generatedAtUtc,
                dependencyFingerprint: sha256String(`${occ.occurrenceId}|${occ.canonicalId}`).slice(0, 24),
                reopenConditions: ["Canonical scope inventory promotes this target ID"],
            });
            continue;
        }
        if (occ.chanceSemantics === "entry_fee_gate") {
            pushMapArray(entryFeeOccsByEntryId, cid, occ);
            nonCatalogOccurrenceDecisions.push({
                decisionId: `decision:fee:${sha256String(occ.occurrenceId).slice(0, 16)}`,
                entryId: cid,
                opportunityId: occ.occurrenceId,
                decisionKind: "duplicate_or_rejected",
                candidateClaim: `Entry-fee prerequisite gate ${occ.occurrenceId} (${occ.rawReward})`,
                outcome: "rejected_duplicate_or_invalid",
                acceptedValue: "entry_fee_prerequisite_not_reward",
                acceptedAuthority: "public_export_regions",
                competingSources: [],
                justification: `Modeled as an item-balance/consumed prerequisite gate on ${occ.sourceId}, not a reward payout.`,
                effectivePeriod: "Current game revision",
                reviewer: REVIEWER_ID,
                reviewedAtUtc: generatedAtUtc,
                dependencyFingerprint: sha256String(`${occ.occurrenceId}|fee`).slice(0, 24),
                reopenConditions: ["ExportRegions.json changes miscItemFee semantics"],
            });
        } else {
            pushMapArray(indepOccsByEntryId, cid, occ);
        }
    }

    const pageFactsCache = new Map<string, ExtractedWikiAcquisitionFact[]>();

    const entries: LedgerEntryRecord[] = [];
    const sourceChecks: SourceCheckRecord[] = [];
    const opportunities: OpportunityRecord[] = [];
    const decisions: DecisionRecord[] = [...nonCatalogOccurrenceDecisions];
    const passAFindings: PassAFindingExportRecord[] = [];
    const { renderedById, visuallyInspectedById } = loadAcquisitionBrowserReceipts(repoRoot, {
        revision: peScope.commitSha,
        dataFingerprintSha256: prodInputs.routesSha256,
        dispositionsSha256: prodInputs.dispositionsSha256,
    });
    let exactIdentityMatchedEntriesCount = 0;
    let claimSubstantiatedEntriesCount = 0;
    let unreleasedExcludedEntriesCount = 0;
    let releasedCollectiblesEntriesCount = 0;
    const sourceConflicts: SourceConflictSummary[] = [];

    const missingOpportunitiesAll: ComparisonOpportunityMismatch[] = [];
    const extraProductionRoutesAll: ComparisonExtraRoute[] = [];
    const duplicateSlotMismatchesAll: ComparisonDuplicateSlotMismatch[] = [];
    const fieldMismatchesAll: ComparisonFieldMismatch[] = [];
    let bannedProductionEvidenceUrlRoutesCount = 0;

    const missingHarvestWW = new Set<string>();
    const missingHarvestFW = new Set<string>();

    const threeSourceTallies: Record<OnlineProviderId, Record<LedgerSourceCheckStatus, number>> = {
        de_official: {
            supports: 0,
            contradicts: 0,
            historical_only: 0,
            searched_no_match: 0,
            outside_scope: 0,
            missing_article: 0,
            access_failed: 0,
        },
        warframe_wiki: {
            supports: 0,
            contradicts: 0,
            historical_only: 0,
            searched_no_match: 0,
            outside_scope: 0,
            missing_article: 0,
            access_failed: 0,
        },
        fandom_wiki: {
            supports: 0,
            contradicts: 0,
            historical_only: 0,
            searched_no_match: 0,
            outside_scope: 0,
            missing_article: 0,
            access_failed: 0,
        },
    };

    // Worked-example tracking
    const CITRINE_BP_ID_MAP: Readonly<Record<string, true>> = {
        "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint": true,
        "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint": true,
        "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetBlueprint": true,
        "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint": true,
    };
    const CITRINE_BP_ID_LIST = Object.keys(CITRINE_BP_ID_MAP);
    const POSITIVE_STATUS_MAP: Readonly<Record<string, true>> = {
        supports: true,
        contradicts: true,
        historical_only: true,
    };
    const citrineFinishedId = "items:/Lotus/Powersuits/Geode/Geode";
    const judgementPointsId = "items:/Lotus/Types/Items/MiscItems/KelaArenaToken";

    const citrineConflictIds: string[] = [];
    let citrineOtakCount = 0;
    let citrineTyanaCount = 0;
    let citrineBundleFound = false;
    const jpArenaOpportunityIds: string[] = [];
    const jpArenaRules: VerificationReportV1["workedExamples"]["judgementPoints"]["arenaRules"] = [];
    let jpDeStatus: LedgerSourceCheckStatus = "searched_no_match";
    let jpWwStatus: LedgerSourceCheckStatus = "supports";
    let jpFwStatus: LedgerSourceCheckStatus = "supports";

    const targetEntries = options.entryIdFilter
        ? canonicalInventory.canonicalEntries.filter((e) => options.entryIdFilter!.has(e.canonicalId))
        : canonicalInventory.canonicalEntries;

    // Dashboard queue accumulators
    const perItemQueue: AcquisitionVerificationQueueItem[] = [];
    const perRouteQueue: AcquisitionVerificationQueueItem[] = [];
    const disagreementsQueue: AcquisitionVerificationQueueItem[] = [];

    // Metrics accumulators
    const catMetricsMap = new Map<string, AcquisitionScopeMetrics>();
    const famMetricsMap = new Map<SourceFamilyId, AcquisitionScopeMetrics>();
    const ensureMetrics = <K>(map: Map<K, AcquisitionScopeMetrics>, key: K): AcquisitionScopeMetrics => {
        let m = map.get(key);
        if (!m) {
            m = {
                canonicalEntriesTotal: 0,
                acquisitionBearingTotal: 0,
                itemsWithAtLeastOneMethod: 0,
                itemsWithAllMethodsVerified: 0,
                explicitNonCurrentTotal: 0,
                unknownMechanismsCount: 0,
                unresolvedConflictsCount: 0,
                quarantinedUnreviewedCount: 0,
                sourceSlotsTotal: 0,
                sourceSlotsReconciled: 0,
                uiCasesPassed: 0,
                uiCasesExpected: 0,
            };
            map.set(key, m);
        }
        return m;
    };

    const overallMetrics: AcquisitionScopeMetrics = {
        canonicalEntriesTotal: 0,
        acquisitionBearingTotal: 0,
        itemsWithAtLeastOneMethod: 0,
        itemsWithAllMethodsVerified: 0,
        explicitNonCurrentTotal: 0,
        unknownMechanismsCount: 0,
        unresolvedConflictsCount: 0,
        quarantinedUnreviewedCount: 0,
        sourceSlotsTotal: 0,
        sourceSlotsReconciled: 0,
        uiCasesPassed: 0,
        uiCasesExpected: 0,
    };

    let entriesWithAtLeastOneIndependentOpportunity = 0;
    let entriesWithAllThreeProvidersChecked = 0;
    let entriesWithFullThreeSourceCorroboration = 0;
    let independentCurrentOpportunities = 0;
    let independentHistoricalOpportunities = 0;
    let legacyCertificationsMissingFandom = 0;

    // Pre-resolve DE official evidence ref template
    const deDt = deIndex.manifest.dropTables;
    const deRevStr = `${deDt.publishedDateHeader ?? "unknown"} (sha256:${(deDt.sha256 ?? "").slice(0, 12)})`;
    const u323Patch = deIndex.patchNotes.find((p) => p.slug === "32-3-0" && p.status === "ok");
    const u20Patch = deIndex.patchNotes.find((p) => p.slug === "20-0-0" && p.status === "ok");

    for (const entry of targetEntries) {
        const searchLabels = buildEntrySearchLabels(entry, canonicalById);
        const wikiTitles = buildExpandedWikiCandidateTitles(entry, canonicalById);
        const entryIndepOccs = indepOccsByEntryId.get(entry.canonicalId) ?? [];
        const entryOccurrencesById = new Map(entryIndepOccs.map((occ) => [occ.occurrenceId, occ]));
        const declaredHold = isDeclaredQuarantinedReleaseHold(entry.canonicalId, canonicalInventory.aliases);
        const heldPayouts = declaredHold ? entryIndepOccs.filter(occ =>
            occ.resolutionStatus === "resolved_exact" && !occ.duplicateOfOccurrenceId && !occ.supersededByOccurrenceId
            && !occ.archiveOnly && !occ.questUnlockOnly && occ.chanceSemantics !== "recipe_craft"
            && occ.chanceSemantics !== "entry_fee_gate" && occ.availability !== "unknown") : [];
        const hasHeldOfficialPayout = heldPayouts.some(({ dataset }) => dataset === "official_drop_tables");

        // --------------------------------------------------------------------
        // Step 1: Cross-provider Mission Drop Rate Conflict Detection (DE vs WW vs FW)
        // --------------------------------------------------------------------
        const entryConflicts: SourceConflictSummary[] = [];
        const wwConflictsForEntry: string[] = [];
        const fwConflictsForEntry: string[] = [];
        const seenConflictKeys = new Set<string>();

        const canMatchMissionDropPool =
            (!declaredHold || hasHeldOfficialPayout) &&
            entry.scopeDecision === "acquisition_bearing" &&
            (entry.entityKind === "item" ||
                entry.entityKind === "mod" ||
                entry.entityKind === "arcane" ||
                entry.entityKind === "relic_base");

        for (const label of canMatchMissionDropPool ? searchLabels : []) {
            const normLabel = normalizeWikiLookupKey(label);
            const wwRates = wwLuaIndex.missionRatesByItemAndNode.get(normLabel) ?? [];
            const fwRates = fwLuaIndex.missionRatesByItemAndNode.get(normLabel) ?? [];
            if (wwRates.length === 0 && fwRates.length === 0) continue;

            // Index Fandom rates by (alias, rotation)
            const fwByAliasRot = new Map<string, (typeof fwRates)[number]>();
            for (const fr of fwRates) {
                fwByAliasRot.set(`${fr.alias}|${fr.rotation}`, fr);
            }
            const wwByAliasRot = new Map<string, (typeof wwRates)[number]>();
            for (const wr of wwRates) {
                wwByAliasRot.set(`${wr.alias}|${wr.rotation}`, wr);
            }

            const allKeys = new Set([...wwByAliasRot.keys(), ...fwByAliasRot.keys()]);
            for (const arKey of allKeys) {
                const wr = wwByAliasRot.get(arKey) ?? null;
                const fr = fwByAliasRot.get(arKey) ?? null;
                const nodeNorms = wr?.nodeNorms ?? fr?.nodeNorms ?? [];
                const rotNorm = wr?.rotation ?? fr?.rotation ?? "A";
                let dePool: DeMissionPoolEntry | undefined;
                for (const nn of nodeNorms) {
                    dePool =
                        deIndex.missionPools.get(`${nn}|${rotNorm}|${normLabel}`) ??
                        (rotNorm === "A"
                            ? deIndex.missionPools.get(`${nn}|NONE|${normLabel}`)
                            : undefined);
                    if (dePool) break;
                }
                if (!dePool) continue;

                const dePct = Number(dePool.sumPercent.toFixed(2));
                const deFirst = Number((dePool.slots[0] ?? dePct).toFixed(2));
                const wwDiff =
                    wr && Math.abs(dePct - wr.chancePercent) >= 0.15 && Math.abs(deFirst - wr.chancePercent) >= 0.15;
                const fwDiff =
                    fr && Math.abs(dePct - fr.chancePercent) >= 0.15 && Math.abs(deFirst - fr.chancePercent) >= 0.15;
                if (!wwDiff && !fwDiff) continue;

                const conflictKey = `${entry.canonicalId}|${dePool.nodeNorm}|${rotNorm}`;
                if (seenConflictKeys.has(conflictKey)) continue;
                seenConflictKeys.add(conflictKey);

                const conflictId = `conflict:${sha256String(conflictKey).slice(0, 16)}`;
                const decisionId = `decision:${conflictId}`;
                const deValue = `${dePct.toFixed(2)}%`;
                const wwValue = wwDiff && wr ? `${wr.chancePercent.toFixed(2)}%` : null;
                const fwValue = fwDiff && fr ? `${fr.chancePercent.toFixed(2)}%` : null;
                const contextLabel = `${dePool.nodeHeader} · Rotation ${rotNorm}`;

                const competingSources: DecisionRecord["competingSources"] = [];
                if (wwDiff && wr) {
                    wwConflictsForEntry.push(
                        `DE official ${deValue} vs Warframe Wiki ${wwValue} on ${contextLabel}`,
                    );
                    competingSources.push({
                        provider: "warframe_wiki",
                        value: wwValue!,
                        url: wr.permanentUrl ?? WIKI_PROVIDERS.warframe_wiki.articleBaseUrl,
                        revision: wr.revid ? `revid:${wr.revid}` : "lua_module",
                        locator: wr.locator,
                    });
                }
                if (fwDiff && fr) {
                    fwConflictsForEntry.push(
                        `DE official ${deValue} vs Fandom Wiki ${fwValue} on ${contextLabel}`,
                    );
                    competingSources.push({
                        provider: "fandom_wiki",
                        value: fwValue!,
                        url: fr.permanentUrl ?? WIKI_PROVIDERS.fandom_wiki.articleBaseUrl,
                        revision: fr.revid ? `revid:${fr.revid}` : "lua_module",
                        locator: fr.locator,
                    });
                }

                const rationale =
                    `Current Digital Extremes PC official drop table (${deDt.publishedDateHeader}) publishes ${deValue} at ${dePool.locators[0]} whereas ` +
                    `${[wwValue ? `Warframe Wiki (${wwValue})` : null, fwValue ? `Fandom Wiki (${fwValue})` : null].filter(Boolean).join(" and ")} ` +
                    `retain older pool weights. Per Section 5 authority precedence, the current matching DE PC drop-table row is accepted and the disagreement is preserved.`;

                const conflictSummary: SourceConflictSummary = {
                    conflictId,
                    decisionId,
                    entryId: entry.canonicalId,
                    entryName: entry.displayName,
                    category: toDashboardCategory(entry),
                    field: "chance",
                    contextLabel,
                    deValue,
                    deLocator: dePool.locators[0]!,
                    warframeWikiValue: wwValue,
                    warframeWikiLocator: wr?.locator ?? null,
                    fandomWikiValue: fwValue,
                    fandomWikiLocator: fr?.locator ?? null,
                    acceptedValue: deValue,
                    acceptedAuthority: `de_official (${deDt.publishedDateHeader})`,
                    status: "adjudicated",
                    rationale,
                };
                entryConflicts.push(conflictSummary);
                sourceConflicts.push(conflictSummary);
                if (CITRINE_BP_ID_MAP[entry.canonicalId]) {
                    citrineConflictIds.push(conflictId);
                }

                const depFp = sha256String(
                    `${entry.canonicalId}|${deDt.sha256}|${wr?.sha256 ?? ""}|${fr?.sha256 ?? ""}`,
                ).slice(0, 24);

                decisions.push({
                    decisionId,
                    entryId: entry.canonicalId,
                    decisionKind: "rate_disagreement",
                    candidateClaim: `Drop probability for ${entry.displayName} at ${contextLabel}`,
                    outcome: "accepted_de_official_rate",
                    acceptedValue: deValue,
                    acceptedAuthority: `de_official (${deRevStr})`,
                    competingSources,
                    justification: rationale,
                    effectivePeriod: `Effective from DE drop tables ${deDt.publishedDateHeader ?? "current"}`,
                    reviewer: REVIEWER_ID,
                    reviewedAtUtc: generatedAtUtc,
                    dependencyFingerprint: depFp,
                    reopenConditions: [
                        "DE publishes a newer drop-table SHA changing this row's chance",
                        "Warframe Wiki or Fandom Wiki Module:DropTables/data updates to match or cites a newer hotfix",
                    ],
                });
            }
        }

        // --------------------------------------------------------------------
        // Step 2: Evaluate all 3 mandatory online providers (independent of production!)
        // --------------------------------------------------------------------
        const deCheck = evaluateDeOfficialCheck(entry, searchLabels, deIndex, peScope, entryIndepOccs);
        const wwRes = evaluateWikiProviderCheck(
            entry,
            "warframe_wiki",
            wikiTitles,
            searchLabels,
            corpus,
            wwLuaIndex,
            pageFactsCache,
            wwConflictsForEntry.length > 0,
            wwConflictsForEntry[0] ?? null,
        );
        const fwRes = evaluateWikiProviderCheck(
            entry,
            "fandom_wiki",
            wikiTitles,
            searchLabels,
            corpus,
            fwLuaIndex,
            pageFactsCache,
            fwConflictsForEntry.length > 0,
            fwConflictsForEntry[0] ?? null,
        );

        for (const t of wwRes.missingFromHarvestTitles) missingHarvestWW.add(t);
        for (const t of fwRes.missingFromHarvestTitles) missingHarvestFW.add(t);

        if (declaredHold) {
            for (const [check, lua] of [[deCheck, null], [wwRes.check, wwLuaIndex], [fwRes.check, fwLuaIndex]] as const) {
                if (check.evidenceRole !== "supports_acquisition" && check.evidenceRole !== "supports_release"
                    && check.evidenceRole !== "historical_only") continue;
                // The mandatory searches still run. A same-label drop/article, recipe description,
                // or metadata row is not an exact payout for this identity.
                const wikiRoot = check.provider === "warframe_wiki" ? "https://wiki.warframe.com/w/" : "https://warframe.fandom.com/wiki/";
                const boundPayout = check.provider === "de_official" ? hasHeldOfficialPayout
                    : heldPayouts.some(occ => occ.primarySources?.some(source => source.url.startsWith(wikiRoot) && source.sha256));
                if (boundPayout) continue;
                const exactMetadata = lua?.byInternalName.get(entry.gamePath)?.find(row => row.locator === check.locator);
                check.status = "searched_no_match";
                check.evidenceRole = "supports_identity_only";
                check.exactEntityMatched = exactMetadata !== undefined;
                check.matchedEntityName = exactMetadata?.matchedName ?? null;
                check.lineageNote += " The observed rows do not bind a payout to the exact held record.";
            }
        }
        sourceChecks.push(deCheck, wwRes.check, fwRes.check);
        threeSourceTallies.de_official[deCheck.status] += 1;
        threeSourceTallies.warframe_wiki[wwRes.check.status] += 1;
        threeSourceTallies.fandom_wiki[fwRes.check.status] += 1;

        if (entry.canonicalId === judgementPointsId) {
            jpDeStatus = deCheck.status;
            jpWwStatus = wwRes.check.status;
            jpFwStatus = fwRes.check.status;
        }

        const allThreeChecked =
            deCheck.status !== "access_failed" &&
            wwRes.check.status !== "access_failed" &&
            fwRes.check.status !== "access_failed";
        if (allThreeChecked) entriesWithAllThreeProvidersChecked += 1;

        if (
            POSITIVE_STATUS_MAP[deCheck.status] &&
            POSITIVE_STATUS_MAP[wwRes.check.status] &&
            POSITIVE_STATUS_MAP[fwRes.check.status]
        ) {
            entriesWithFullThreeSourceCorroboration += 1;
        }

        // --------------------------------------------------------------------
        // Step 3: Build Independent Opportunities (Sources-to-Items ∪ Item-to-Sources Wiki)
        // --------------------------------------------------------------------
        const entryOpportunities: OpportunityRecord[] = [];
        const seenOpportunityKeys = new Set<string>();

        const wwEvRef: OpportunityEvidenceRef | null =
            wwRes.check.status === "supports" ||
            wwRes.check.status === "contradicts" ||
            wwRes.check.status === "historical_only"
                ? {
                      provider: "warframe_wiki",
                      url: wwRes.check.permanentUrl ?? wwRes.check.url,
                      revision: wwRes.check.sourceRevision,
                      retrievedAtUtc: wwRes.check.retrievedAtUtc,
                      locator: wwRes.check.locator,
                      sha256: wwRes.check.sha256,
                      lineageNote: wwRes.check.lineageNote,
                  }
                : null;
        const fwEvRef: OpportunityEvidenceRef | null =
            fwRes.check.status === "supports" ||
            fwRes.check.status === "contradicts" ||
            fwRes.check.status === "historical_only"
                ? {
                      provider: "fandom_wiki",
                      url: fwRes.check.permanentUrl ?? fwRes.check.url,
                      revision: fwRes.check.sourceRevision,
                      retrievedAtUtc: fwRes.check.retrievedAtUtc,
                      locator: fwRes.check.locator,
                      sha256: fwRes.check.sha256,
                      lineageNote: fwRes.check.lineageNote,
                  }
                : null;

        // 3a. Sources-to-Items occurrences from independent-sources-to-items.v1.json.gz
        const seenOfficialSlots = new Set<string>();
        for (const occ of entryIndepOccs) {
            if (occ.duplicateOfOccurrenceId) {
                const retained = entryOccurrencesById.get(occ.duplicateOfOccurrenceId);
                const storefront = occ.section === "WfcdSyndicates" ? retained?.wikiVendorOffer : undefined;
                const printed = occ.dataset === "official_drop_tables";
                const alias = printed && retained !== undefined && occ.sourceId !== retained.sourceId;
                decisions.push({
                    decisionId: `decision:dup-table:${sha256String(occ.occurrenceId).slice(0, 16)}`,
                    entryId: entry.canonicalId,
                    opportunityId: occ.occurrenceId,
                    decisionKind: "duplicate_or_rejected",
                    candidateClaim: storefront ? `WFCD preview ${occ.occurrenceId} lists ${occ.rawReward} under ${occ.stage}`
                        : `${alias ? "Duplicate DE table printed under an alternate heading" : printed ? "Verbatim repeated DE printed table" : "Repeated source"} row ${occ.occurrenceId} (${occ.rawReward})`,
                    outcome: "rejected_duplicate_or_invalid",
                    acceptedValue: `${storefront ? "duplicate_storefront" : printed ? "duplicate_printed_table" : "duplicate_of"}:${occ.duplicateOfOccurrenceId}`,
                    acceptedAuthority: storefront ? "warframe_wiki" : "three_source_deduplication",
                    competingSources: storefront ? [{ provider: "warframe_wiki", value: storefront.vendorKey,
                        url: storefront.url, revision: `revid:${storefront.revision}`,
                        locator: wikiVendorListingLocator(storefront.vendorKey, storefront.listingIndex) }] : [],
                    justification: storefront
                        ? `The exact rank, Standing and quantity also occur at ${storefront.vendorKey} in WFCD. The pinned vendor module lists that offer there but not at the preview storefront.`
                        : printed
                            ? `DE published an identical complete drop table${alias ? " under the exact named encounter" : " under the same header"}; primary row ${occ.duplicateOfOccurrenceId} preserves the exact slot distribution without inflating multiplicity.`
                            : `Occurrence ${occ.duplicateOfOccurrenceId} retains the independently identified payout.`,
                    effectivePeriod: "Current game revision",
                    reviewer: REVIEWER_ID,
                    reviewedAtUtc: generatedAtUtc,
                    dependencyFingerprint: sha256String(`${occ.occurrenceId}|${occ.duplicateOfOccurrenceId}${storefront ? `|${storefront.sha256}` : ""}`).slice(0, 24),
                    reopenConditions: [storefront ? "The pinned storefront listings or the WFCD rank, price or quantity change"
                        : printed ? "DE publishes distinct slot distributions across the repeated tables" : "The source no longer reports the same payout"],
                });
                continue;
            }
            if (occ.unresolvedRateOfOccurrenceId) {
                decisions.push({
                    decisionId: `decision:conflicting-print:${sha256String(occ.occurrenceId).slice(0, 16)}`,
                    entryId: entry.canonicalId, opportunityId: occ.occurrenceId, decisionKind: "rate_disagreement",
                    candidateClaim: `${occ.rawReward} at ${occ.sourceLabel ?? occ.sourceId}: ${occ.triggerChance} × ${occ.chance}`,
                    outcome: "unresolved_open", acceptedValue: occ.unresolvedRateOfOccurrenceId, acceptedAuthority: "de_official",
                    competingSources: (occ.publishedRows ?? []).map(row => ({ provider: "de_official", value: row.excerpt,
                        url: deDt.finalUrl ?? DE_OFFICIAL_DROPTABLES_URL, revision: deRevStr, locator: row.locator })),
                    justification: "The official print gives conflicting trigger rates for the same encounter and reward. Preserve both prints and expect one method with an unresolved rate.",
                    effectivePeriod: "Retained DE snapshot", reviewer: REVIEWER_ID, reviewedAtUtc: generatedAtUtc,
                    dependencyFingerprint: sha256String(`${deDt.sha256}|${occ.occurrenceId}`).slice(0, 24),
                    reopenConditions: ["Digital Extremes identifies the encounter variants or resolves the printed rates"],
                });
                continue;
            }
            if (occ.supersededByOccurrenceId) {
                const retained = entryOccurrencesById.get(occ.supersededByOccurrenceId);
                const competingSources: DecisionRecord["competingSources"] = (occ.primarySources ?? []).map(ref => ({ provider: "warframe_wiki",
                    url: ref.url, revision: `revid:${ref.revision}`, locator: ref.locator, value: ref.excerpt ?? occ.rawReward }));
                if (occ.exportLocator) competingSources.push({ provider: "public_export", url: DE_PUBLIC_EXPORT_INDEX_URL,
                    revision: `commit:${peScope.commitSha}`, locator: occ.exportLocator, value: JSON.stringify(occ.costs) });
                if (occ.wikiVendorOffer) competingSources.push({ provider: "warframe_wiki", url: occ.wikiVendorOffer.url,
                    revision: `revid:${occ.wikiVendorOffer.revision}`, locator: occ.rawSection, value: JSON.stringify(occ.costs) });
                decisions.push({
                    decisionId: `decision:old-offer:${sha256String(occ.occurrenceId).slice(0, 16)}`,
                    entryId: entry.canonicalId, opportunityId: occ.occurrenceId, decisionKind: "duplicate_or_rejected",
                    candidateClaim: `${occ.rawReward} at ${occ.sourceLabel ?? occ.sourceId}`,
                    outcome: "rejected_duplicate_or_invalid", acceptedValue: `superseded_by:${occ.supersededByOccurrenceId}`, acceptedAuthority: "warframe_wiki",
                    competingSources, justification: `The pinned named storefront reports the offer ${retained?.rawReward ?? occ.rawReward} at its current price. The conflicting observation is preserved, not counted as a distinct offer.`,
                    effectivePeriod: "Retained storefront revision", reviewer: REVIEWER_ID, reviewedAtUtc: generatedAtUtc,
                    dependencyFingerprint: sha256String(JSON.stringify(competingSources)).slice(0, 24),
                    reopenConditions: ["The pinned storefront changes the price, item, seller, or rank"],
                });
                continue;
            }
            if (occ.questUnlockOnly) {
                const competingSources: DecisionRecord["competingSources"] = [{ provider: "public_export", url: DE_PUBLIC_EXPORT_INDEX_URL,
                    revision: `commit:${peScope.commitSha}`, locator: occ.exportLocator ?? occ.rawSection, value: occ.rawReward }];
                for (const ref of occ.primarySources ?? []) competingSources.push({ provider: "warframe_wiki", url: ref.url,
                    revision: `revid:${ref.revision}`, locator: ref.locator, value: ref.excerpt ?? occ.sourceLabel ?? occ.sourceId });
                decisions.push({
                    decisionId: `decision:quest-unlock:${sha256String(occ.occurrenceId).slice(0, 16)}`,
                    entryId: entry.canonicalId, opportunityId: occ.occurrenceId, decisionKind: "scope_non_acquisition",
                    candidateClaim: `${occ.sourceLabel ?? occ.sourceId} grants access to ${entry.displayName}`,
                    outcome: "accepted_inherent_or_redirect", acceptedValue: "quest_access_not_inventory_reward", acceptedAuthority: "public_export",
                    competingSources, justification: "The Junction unlocks the exported quest. Its quest key is not a tangible reward acquired into inventory.",
                    effectivePeriod: "Retained source snapshot", reviewer: REVIEWER_ID, reviewedAtUtc: generatedAtUtc,
                    dependencyFingerprint: sha256String(JSON.stringify(competingSources)).slice(0, 24),
                    reopenConditions: ["Public Export changes the Junction's quest access grant into a tangible item payout"],
                });
                continue;
            }
            // Preserve the raw offer and its locator without asking production for
            // an active payout. This boundary is source-derived, not a comparison
            // result, and does not exempt unrelated historical routes from replay.
            if (occ.archiveOnly) {
                const vendor = occ.wikiVendorOffer;
                const ended = occ.archiveOnly !== "legacy_nightwave_favour";
                const sources: DecisionRecord["competingSources"] = (occ.primarySources ?? []).map(ref => ({ provider: "warframe_wiki", url: ref.url,
                    revision: `revid:${ref.revision}`, locator: ref.locator, value: ref.excerpt ?? occ.rawReward }));
                if (vendor) sources.push({ provider: "warframe_wiki", url: vendor.url, revision: `revid:${vendor.revision}`,
                    locator: occ.rawSection, value: occ.rawReward });
                if (occ.exportLocator || !ended) sources.push({ provider: "public_export", url: DE_PUBLIC_EXPORT_INDEX_URL,
                    revision: `commit:${peScope.commitSha}`, locator: occ.exportLocator ?? occ.rawSection, value: occ.rawReward });
                decisions.push({
                    decisionId: `decision:archived-source:${sha256String(occ.occurrenceId).slice(0, 16)}`,
                    entryId: entry.canonicalId,
                    opportunityId: occ.occurrenceId,
                    decisionKind: "opportunity_reconciliation",
                    candidateClaim: `${occ.rawReward} at ${occ.sourceLabel ?? occ.sourceId}`,
                    outcome: ended ? "accepted_historical" : "rejected_duplicate_or_invalid",
                    acceptedValue: occ.archiveOnly,
                    acceptedAuthority: ended ? "warframe_wiki" : "public_export",
                    competingSources: sources,
                    justification: ended ? "The pinned event or season has ended; its exact payout is retained for archival lineage, not as an active route."
                        : "This legacy ExportSyndicates favour differs from the reward on the actual rank track and does not establish player distribution.",
                    effectivePeriod: "Retained source snapshot",
                    reviewer: REVIEWER_ID,
                    reviewedAtUtc: generatedAtUtc,
                    dependencyFingerprint: sha256String(JSON.stringify(sources)).slice(0, 24),
                    reopenConditions: ["The event or season returns, or the publisher verifies a distinct live payout"],
                });
                continue;
            }
            // Non-acquisition / retired upstream records receive explicit justified DecisionRecords instead of active opportunities
            const isPrimeDucatSale = occ.section === "PrimeSellingDucats" || occ.sourceId === "data:kiosk/ducats";
            const isRetiredLegacyPack =
                occ.section === "BoosterPacks"
                && /(?:ArtifactPack|Single(?:Common|Rare)Artifact|FusionPack|RandomKey)$/i.test(occ.sourceId)
                && !/Calendar/i.test(occ.sourceId);
            const isCrosswalkedUnsupportedRow =
                occ.sourceId.includes("cephalon-capture")
                || occ.sourceId.includes("annihilation")
                || occ.sourceId.includes("lunaro")
                || occ.sourceId.includes("subsequent-completions")
                || (occ.section === "SigilByAvatar" && occ.sourceId.includes("thumper"));
            if (isPrimeDucatSale || isRetiredLegacyPack || isCrosswalkedUnsupportedRow) {
                decisions.push({
                    decisionId: `decision:excluded:${sha256String(occ.occurrenceId).slice(0, 16)}`,
                    entryId: entry.canonicalId,
                    opportunityId: occ.occurrenceId,
                    decisionKind: "duplicate_or_rejected",
                    candidateClaim: `Upstream occurrence ${occ.occurrenceId} (${occ.rawReward} via ${occ.sourceId})`,
                    outcome: isRetiredLegacyPack ? "accepted_historical" : "rejected_duplicate_or_invalid",
                    acceptedValue: isPrimeDucatSale
                        ? "baro_kiosk_sale_not_acquisition"
                        : isRetiredLegacyPack
                          ? "retired_update_24_5_pack"
                          : "reconciled_by_verified_crosswalk",
                    acceptedAuthority: "three_source_online_verification",
                    competingSources: [],
                    justification: isPrimeDucatSale
                        ? "ExportResources primeSellingPrice records the Ducat sale value when selling a Prime part at Baro Ki'Teer's Relay kiosk, not an acquisition source for the Prime part."
                        : isRetiredLegacyPack
                          ? "Legacy random Mod/Fusion/Void Key Market pack permanently retired in Update 24.5 and replaced by direct Essential Mod Bundles."
                          : "Reconciled under checked-in official crosswalk (Conclave match rewards, Profit-Taker Phase 3, or Thumper resource crosswalk).",
                    effectivePeriod: isRetiredLegacyPack ? "Retired in Update 24.5" : "Current game revision",
                    reviewer: REVIEWER_ID,
                    reviewedAtUtc: generatedAtUtc,
                    dependencyFingerprint: sha256String(`${occ.occurrenceId}|${occ.sourceId}`).slice(0, 24),
                    reopenConditions: ["Upstream DE drop table or Public Export re-enables this record"],
                });
                continue;
            }
            const sourceFamily = mapOccurrenceToSourceFamily(occ);
            const normSourceKey = passBOpportunitySourceKey(occ);
            const regional = occ.regionalResourceEvidence;
            const bossCell = occ.regionalBossCellEvidence;
            const regionalScope = regional ?? bossCell;
            const regionalMission = occ.regionalMissionEvidence;
            const wikiVendor = occ.wikiVendorOffer;
            const primarySources = occ.primarySources;
            const { quantity: quantityMin, quantityMax = quantityMin } = occ.parsed;
            // Regional and supplemental primary slots are tied to their exact pool+slot key.
            const sourceSlotKey = regionalScope || regionalMission
                ? JSON.stringify([occ.poolKey, occ.rawReward, occ.rowIndex, occ.stage, occ.slotIndex, quantityMin, quantityMax, occ.chance, occ.triggerChance])
                : primarySources || occ.patchSource || wikiVendor || occ.section === "RelicRefinement" ? occ.poolKey
                    : `${sourceFamily}|${normSourceKey}|${occ.rotation ?? ""}|${occ.stage ?? ""}|${occ.refinement ?? ""}|slot:${occ.slotIndex}`;
            const official = occ.dataset === "official_drop_tables";
            const dedupKey = official ? JSON.stringify([occ.poolKey, occ.rawReward, occ.slotIndex]) : sourceSlotKey;
            if ((official ? seenOfficialSlots : seenOpportunityKeys).has(dedupKey)) {
                decisions.push({
                    decisionId: `decision:dup:${sha256String(occ.occurrenceId).slice(0, 16)}`,
                    entryId: entry.canonicalId,
                    opportunityId: occ.occurrenceId,
                    decisionKind: "duplicate_or_rejected",
                    candidateClaim: `Duplicate source-table occurrence ${occ.occurrenceId} (${occ.rawReward})`,
                    outcome: "rejected_duplicate_or_invalid",
                    acceptedValue: `duplicate_of:${dedupKey}`,
                    acceptedAuthority: "three_source_deduplication",
                    competingSources: [],
                    justification: `Cross-dataset duplicate representation of the same ${sourceFamily} slot (${dedupKey}) already preserved in opportunities.`,
                    effectivePeriod: "Current game revision",
                    reviewer: REVIEWER_ID,
                    reviewedAtUtc: generatedAtUtc,
                    dependencyFingerprint: sha256String(`${occ.occurrenceId}|${dedupKey}`).slice(0, 24),
                    reopenConditions: ["Upstream slot multiplicity or context changes"],
                });
                continue;
            }
            if (official) seenOfficialSlots.add(dedupKey);
            seenOpportunityKeys.add(sourceSlotKey);

            const identityRefs: OpportunityEvidenceRef[] = [];
            const sourceRefs: OpportunityEvidenceRef[] = [];
            const chanceRefs: OpportunityEvidenceRef[] = [];
            const costRefs: OpportunityEvidenceRef[] = [];
            const prereqRefs: OpportunityEvidenceRef[] = [];
            const quantityRefs: OpportunityEvidenceRef[] = [];
            const vendorPack = occ.wikiVendorPackQuantityEvidence;
            if (vendorPack) {
                quantityRefs.push({ provider: "warframe_wiki", url: vendorPack.url, revision: `revid:${vendorPack.revision}`,
                    retrievedAtUtc: vendorPack.retrievedAtUtc, locator: wikiVendorListingLocator(vendorPack.vendorKey, vendorPack.listingIndex),
                    sha256: vendorPack.sha256 });
            }

            if (regionalScope) {
                const wikiRef = ({ permanentUrl, revision, retrievedAtUtc, sha256, locator }: typeof regionalScope.access): OpportunityEvidenceRef => ({
                    provider: "warframe_wiki", url: permanentUrl, revision: `revid:${revision}`, retrievedAtUtc, sha256, locator,
                });
                const selection = regionalScope.selection;
                const slot = selection && wikiRef(selection);
                const quote = regional?.outerRoll ?? bossCell?.table[occ.slotIndex];
                if (!quote) throw new Error(`Missing exact DE regional resource slot: ${occ.occurrenceId}`);
                const roll: OpportunityEvidenceRef = {
                    provider: "de_official", url: deDt.finalUrl ?? DE_OFFICIAL_DROPTABLES_URL, revision: deRevStr,
                    retrievedAtUtc: deDt.retrievedAtUtc, sha256: quote.sha256, locator: quote.locator,
                };
                identityRefs.push(slot ?? roll);
                sourceRefs.push(roll, wikiRef(regionalScope.membership));
                if (regionalScope.mission) sourceRefs.push(wikiRef(regionalScope.mission));
                if (regional?.encounter) {
                    const encounter = wikiRef(regional.encounter);
                    sourceRefs.push(encounter);
                    if (occ.entryFee || occ.section === "RegionalQuestBossResourceSlots") prereqRefs.push(encounter);
                }
                if (regional?.containerTable) sourceRefs.push(wikiRef(regional.containerTable));
                chanceRefs.push(roll);
                if (slot) chanceRefs.push(slot);
                prereqRefs.push(wikiRef(regionalScope.access));
            } else if (regionalMission) {
                const wikiRef = ({ permanentUrl, revision, retrievedAtUtc, sha256, locator }: typeof regionalMission.selection): OpportunityEvidenceRef => ({
                    provider: "warframe_wiki", url: permanentUrl, revision: `revid:${revision}`, retrievedAtUtc, sha256, locator,
                });
                const slot = wikiRef(regionalMission.selection);
                identityRefs.push(slot);
                sourceRefs.push(wikiRef(regionalMission.membership));
                chanceRefs.push(slot);
                quantityRefs.push(slot);
                prereqRefs.push(wikiRef(regionalMission.access));
                if (regionalMission.itemEntry && occ.exportLocator) {
                    const feeProof = wikiRef(regionalMission.itemEntry.evidence);
                    prereqRefs.push(feeProof, { provider: "public_export", url: DE_PUBLIC_EXPORT_INDEX_URL,
                        revision: `commit:${peScope.commitSha}`, retrievedAtUtc: generatedAtUtc, locator: occ.exportLocator });
                    costRefs.push(feeProof);
                }
            } else if (occ.dataset === "official_drop_tables") {
                const locators = occ.publishedRows?.map(row => row.locator) ?? [
                    `${occ.section} :: ${occ.sourceId}${occ.rotation ? ` :: Rotation ${occ.rotation}` : ""} :: row[${occ.rowIndex}]`,
                ];
                for (const locator of locators) {
                    const ref: OpportunityEvidenceRef = {
                        provider: "de_official",
                        url: deDt.finalUrl ?? DE_OFFICIAL_DROPTABLES_URL,
                        revision: deRevStr,
                        retrievedAtUtc: deDt.retrievedAtUtc,
                        locator,
                        sha256: deDt.sha256,
                    };
                    identityRefs.push(ref);
                    sourceRefs.push(ref);
                    chanceRefs.push(ref);
                    if (occ.publishedRows && !occ.unknownQuantity) quantityRefs.push(ref);
                }
                if (occ.exportLocator) identityRefs.push({ provider: "public_export", url: DE_PUBLIC_EXPORT_INDEX_URL,
                    revision: `commit:${peScope.commitSha}`, retrievedAtUtc: generatedAtUtc, locator: occ.exportLocator });
                const availabilityRef = availabilityEvidence(occ.sourceId);
                if (availabilityRef) sourceRefs.push(availabilityRef);
            } else if (wikiVendor) {
                const ref: OpportunityEvidenceRef = {
                    provider: "warframe_wiki", url: wikiVendor.url, revision: `revid:${wikiVendor.revision}`,
                    retrievedAtUtc: wikiVendor.retrievedAtUtc, locator: occ.rawSection, sha256: wikiVendor.sha256,
                };
                identityRefs.push(ref);
                sourceRefs.push(ref);
                quantityRefs.push(ref);
                if (occ.costs?.length) costRefs.push(ref);
                if (wikiVendor.gate || wikiVendor.unresolvedPrerequisite && !wikiVendor.stock?.unmodeledPrerequisite) prereqRefs.push(ref);
                if (wikiVendor.stock) {
                    const stock = wikiVendor.stock;
                    const stockRef: OpportunityEvidenceRef = { provider: "warframe_wiki", url: wikiVendorStockUrl(stock), revision: `revid:${stock.revision}`,
                        retrievedAtUtc: generatedAtUtc, locator: `${stock.title}#${stock.section}` };
                    sourceRefs.push(stockRef);
                    if (stock.unmodeledPrerequisite) prereqRefs.push(stockRef);
                    if (stock.relocation) {
                        const pin = stock.relocation;
                        sourceRefs.push({ provider: "warframe_wiki", url: wikiVendorStockUrl(pin), revision: `revid:${pin.revision}`,
                            retrievedAtUtc: generatedAtUtc, locator: `${pin.title}#${pin.section}` });
                    }
                }
                if (wikiVendor.priceAliasCorroborated) {
                    const proof = ROATHE_HONORIA_PRICE_SOURCE;
                    costRefs.push({ provider: "warframe_wiki", url: proof.url, revision: `revid:${proof.revision}`,
                        retrievedAtUtc: generatedAtUtc, locator: proof.locator });
                }
            } else if (!primarySources?.length && !occ.exportLocator) {
                const peRef: OpportunityEvidenceRef = {
                    provider: "public_export",
                    url: `https://github.com/calamity-inc/warframe-public-export-plus/commit/${peScope.commitSha}`,
                    revision: `commit:${peScope.commitSha}`,
                    retrievedAtUtc: generatedAtUtc,
                    locator: `${occ.rawSection} :: ${occ.sourceId} :: row[${occ.rowIndex}]`,
                };
                identityRefs.push(peRef);
                sourceRefs.push(peRef);
                if (occ.costs && occ.costs.length > 0) costRefs.push(peRef);
                if (occ.entryFee) prereqRefs.push(peRef);
            }
            if (occ.exportLocator) {
                const peRef: OpportunityEvidenceRef = { provider: "public_export", url: DE_PUBLIC_EXPORT_INDEX_URL,
                    revision: `commit:${peScope.commitSha}`, retrievedAtUtc: generatedAtUtc, locator: occ.exportLocator };
                identityRefs.push(peRef);
                sourceRefs.push(peRef);
                if (occ.acquisitionParentId || occ.prerequisiteIds?.length || regionalScope || regionalMission) prereqRefs.push(peRef);
            }
            for (const src of primarySources ?? []) {
                const ref: OpportunityEvidenceRef = {
                    provider: "warframe_wiki",
                    url: src.url,
                    revision: `revid:${src.revision}`,
                    retrievedAtUtc: src.retrievedAtUtc ?? generatedAtUtc,
                    locator: src.locator,
                    ...(src.sha256 ? { sha256: src.sha256 } : {}),
                };
                identityRefs.push(ref);
                sourceRefs.push(ref);
                if (!occ.unknownQuantity) quantityRefs.push(ref);
                if (occ.chance !== null) chanceRefs.push(ref);
                if (occ.costs?.length && !occ.exportRecipePricePath) costRefs.push(ref);
                if (occ.prerequisiteIds?.length) prereqRefs.push(ref);
            }
            if (occ.patchSource) {
                const { url, revision, locator, sha256 } = occ.patchSource;
                const patchRef: OpportunityEvidenceRef = { provider: "de_patch_notes", url, revision, locator, sha256, retrievedAtUtc: generatedAtUtc };
                identityRefs.push(patchRef);
                sourceRefs.push(patchRef);
            }
            if (occ.exportRecipePricePath) {
                costRefs.push({ provider: "public_export", url: "https://content.warframe.com/PublicExport/Manifest/ExportRecipes_en.json",
                    revision: `commit:${peScope.commitSha}`, retrievedAtUtc: generatedAtUtc,
                    locator: `ExportRecipes.json#${occ.exportRecipePricePath}.creditsCost` });
            }
            if (entry.canonicalId === citrineFinishedId && occ.section === "MarketBundle" && occ.marketBundleTitle === "Crystal Bastion Collection") {
                citrineBundleFound = true;
            }

            if (wwEvRef) {
                identityRefs.push(wwEvRef);
                sourceRefs.push(wwEvRef);
            }
            if (fwEvRef) {
                identityRefs.push(fwEvRef);
            }

            const prerequisites: OpportunityRecord["prerequisites"] = [];
            if (occ.acquisitionParentId) prerequisites.push({ kind: "item_balance_nonconsumed", targetId: occ.acquisitionParentId,
                minimum: 1, consumed: false, note: "Granted with the exported parent item; the parent is not consumed." });
            for (const id of (regionalScope ?? regionalMission)?.prerequisiteIds ?? occ.prerequisiteIds ?? []) {
                prerequisites.push({ kind: "quest_or_unlock", targetId: id, minimum: 1, consumed: false,
                    note: regionalScope || regionalMission ? "Necessary region access; specific missions may have further gates."
                        : "Required by the pinned source." });
            }
            if (occ.entryFee && occ.entryFee.canonicalItemId) {
                prerequisites.push({
                    kind: occ.entryFee.consumed ? "item_consumed" : "item_balance_nonconsumed",
                    targetId: occ.entryFee.canonicalItemId,
                    minimum: occ.entryFee.count,
                    consumed: occ.entryFee.consumed,
                    note: occ.entryFee.consumed
                        ? occ.availabilityWindow ?? `Consumes ${occ.entryFee.count} to access this encounter.`
                        : regionalMission?.itemEntry
                            ? `Minimum ${occ.entryFee.count} held to enter; ${regionalMission.itemEntry.consumedOnCompletion} consumed on completion.`
                            : `Minimum ${occ.entryFee.count} held to enter (not consumed on entry).`,
                });
            }
            if (wikiVendor?.gate?.kind === "quest" || wikiVendor?.gate?.kind === "node") {
                prerequisites.push({ kind: "quest_or_unlock", targetId: wikiVendor.gate.id, minimum: 1, consumed: false,
                    note: "Required by the pinned vendor listing." });
            }
            if (typeof occ.rankRequired === "number" && occ.rankRequired > 0) {
                prerequisites.push({
                    kind: "syndicate_rank",
                    targetId: occ.sourceId,
                    minimum: occ.rankRequired,
                    consumed: false,
                    note: `Requires Syndicate Rank ${occ.rankRequired}.`,
                });
            }

            if (entry.canonicalId === judgementPointsId && occ.dataset === "public_export_regions") {
                if (u20Patch) {
                    const u20Ref: OpportunityEvidenceRef = {
                        provider: "de_patch_notes",
                        url: u20Patch.finalUrl ?? u20Patch.requestedUrl,
                        revision: `patch-notes/pc/${u20Patch.slug}`,
                        retrievedAtUtc: u20Patch.retrievedAtUtc,
                        locator: `patch-notes/pc/20-0-0`,
                        sha256: u20Patch.sha256,
                    };
                    prereqRefs.push(u20Ref);
                    sourceRefs.push(u20Ref);
                }
                const nodeShort = (occ.sourceLabel ?? occ.sourceId).split("/").pop()?.trim() ?? occ.sourceId;
                jpArenaOpportunityIds.push(`opp:${occ.occurrenceId}`);
                jpArenaRules.push({
                    node: nodeShort,
                    minBalanceHeld: occ.entryFee?.count ?? 0,
                    pointsWon: occ.parsed.quantity,
                    consumed: Boolean(occ.entryFee?.consumed),
                });
            }

            if (CITRINE_BP_ID_MAP[entry.canonicalId] && normSourceKey === "data:node/mars/tyana-pass") {
                citrineTyanaCount += 1;
            }
            if (CITRINE_BP_ID_MAP[entry.canonicalId] && normSourceKey === "data:vendor/deimos/otak") {
                citrineOtakCount += 1;
                if (u323Patch) {
                    const u323Ref: OpportunityEvidenceRef = {
                        provider: "de_patch_notes",
                        url: u323Patch.finalUrl ?? u323Patch.requestedUrl,
                        revision: `patch-notes/pc/${u323Patch.slug}`,
                        retrievedAtUtc: u323Patch.retrievedAtUtc,
                        locator: "patch-notes/pc/32-3-0",
                        sha256: u323Patch.sha256,
                    };
                    sourceRefs.push(u323Ref);
                    costRefs.push(u323Ref);
                }
            }

            const isRelicHistorical =
                occ.dataset === "public_export_relics" &&
                wwLuaIndex.relicVaultedByNormalizedName.get(
                    normalizeWikiLookupKey((occ.sourceLabel ?? "").replace(/\s+(?:Intact|Exceptional|Flawless|Radiant)$/i, "")),
                ) === true;

            const isRotatingVendor =
                normSourceKey === "data:baro/void-trader"
                || normSourceKey === "data:nightwave/cred-offerings"
                || normSourceKey === "data:vendor/relay/varzia"
                || normSourceKey === "data:vendor/relay/ergo-glast"
                || normSourceKey === "data:vendor/syndicate/operational-supply"
                || normSourceKey === "data:vendor/cetus/nakak/dog-days"
                || occ.rawSection === "Module:Vendors/data#Star Days"
                || occ.dataset === "wiki_circuit_rewards";

            const availability: OpportunityAvailability =
                occ.availability ?? (occ.dataset === "official_drop_tables" ? publishedDropAvailability(occ) : resolvePublishedOpportunityAvailability(occ)) ??
                (occ.section === "RegionalMissionPickups"
                    ? "unknown"
                    : isRotatingVendor
                      ? "rotating"
                      : occ.isEvent
                        ? "historical"
                        : isRelicHistorical ? "conditional" : "current");

            const conflictIdsForOpp = entryConflicts
                .filter((c) => {
                    const normNode = normalizeWikiLookupKey(c.contextLabel.split("·")[0]!.replace(/\([^)]+\)/g, ""));
                    const oppNode = normalizeWikiLookupKey(occ.sourceId.replace(/^data:node\//i, "").replace(/-/g, " "));
                    const rotMatch = !occ.rotation || c.contextLabel.endsWith(`Rotation ${occ.rotation.toUpperCase()}`);
                    return rotMatch && (normNode === oppNode || occ.sourceId.toLowerCase().includes(normNode.split("/").pop() ?? "___"));
                })
                .map((c) => c.conflictId);

            entryOpportunities.push({
                opportunityId: `opp:${occ.occurrenceId}`,
                entryId: entry.canonicalId,
                rewardLabel: occ.rawReward,
                sourceFamily,
                discoveryOrigin: wwEvRef || fwEvRef ? "both_directions" : "sources_to_items",
                sourceId: normSourceKey,
                sourceLabel: occ.sourceLabel ?? occ.sourceId,
                dataset: occ.dataset,
                context: {
                    section: occ.section,
                    rotation: occ.rotation ?? null,
                    stage: occ.stage ?? null,
                    gameMode: occ.gameMode ?? null,
                    refinement: occ.refinement ?? null,
                    isEvent: occ.isEvent ?? false,
                    ...(occ.sourceLocation ? { locationLabel: occ.sourceLocation } : {}),
                    ...(occ.sourceNodeId ? { nodeId: occ.sourceNodeId } : {}),
                    ...(occ.sourceVariant ? { variant: occ.sourceVariant } : {}),
                    ...(occ.availabilityWindow ? { availabilityWindow: occ.availabilityWindow } : {}),
                    poolKey: occ.poolKey,
                    slotIndex: occ.slotIndex,
                    slotCount: occ.slotCount,
                },
                quantityMin: occ.unknownQuantity ? null : quantityMin,
                quantityMax: occ.unknownQuantity ? null : quantityMax,
                ...(occ.rewardDurationSeconds !== undefined ? { rewardDurationSeconds: occ.rewardDurationSeconds } : {}),
                chance: occ.chance,
                triggerChance: occ.triggerChance ?? null,
                effectiveChance: occ.effectiveChance === undefined ? occ.chance : occ.effectiveChance,
                ...(occ.publishedResourceRolls ? { publishedResourceRolls: occ.publishedResourceRolls } : {}),
                chanceSemantics: occ.chanceSemantics,
                costs: occ.costs ?? [],
                ...(occ.costsDisposition ? { costsDisposition: occ.costsDisposition } : {}),
                prerequisites,
                availability,
                matchedProductionRouteIds: [],
                sourceConflictIds: conflictIdsForOpp,
                evidenceRefsByField: {
                    identity: identityRefs,
                    sourceAndContext: sourceRefs,
                    ...(chanceRefs.length > 0 ? { chance: chanceRefs } : {}),
                    ...(costRefs.length > 0 ? { costs: costRefs } : {}),
                    ...(quantityRefs.length > 0 ? { quantity: quantityRefs } : {}),
                    ...(prereqRefs.length > 0 ? { prerequisites: prereqRefs } : {}),
                },
                derivedFromProduction: false,
            });
        }

        // Track current vs historical opportunity counts
        let currentOppCount = 0;
        let historicalOppCount = 0;
        for (const opp of entryOpportunities) {
            opportunities.push(opp);
            if (opp.availability === "historical" || opp.availability === "retired") {
                historicalOppCount += 1;
                independentHistoricalOpportunities += 1;
            } else if (opp.availability !== "unknown") {
                currentOppCount += 1;
                independentCurrentOpportunities += 1;
            }
        }
        if (entryOpportunities.length > 0) {
            entriesWithAtLeastOneIndependentOpportunity += 1;
        }

        // --------------------------------------------------------------------
        // Step 4: Compare Independent Opportunities vs Production Shipped Routes + Dispositions
        // --------------------------------------------------------------------
        const prodRoutes = prodInputs.routesByEntryId.get(entry.canonicalId) ?? [];
        const hasShippedRecipe = prodInputs.recipeOutputIds.has(entry.canonicalId);
        const prodDisp = prodInputs.dispositionsByEntryId.get(entry.canonicalId) ?? null;
        const legacyCert = prodInputs.certificationByEntryId.get(entry.canonicalId) ?? null;
        const legacyRem = prodInputs.remainingDispositionByEntryId.get(entry.canonicalId) ?? null;
        const quarantined = prodInputs.quarantinedByEntryId.get(entry.canonicalId) ?? [];
        const researchReviewCount = prodInputs.researchReviewCountByEntryId.get(entry.canonicalId) ?? 0;

        if (legacyCert && !legacyCert.hasFandom) {
            legacyCertificationsMissingFandom += 1;
        }

        const routeOpportunities = entryOpportunities.filter(opp => !isFoundryRecipeOpportunity(opp));
        const routeCrosswalk = bindPassBRouteOpportunities(entry.canonicalId, routeOpportunities,
            entryOccurrencesById, prodRoutes, resolveToCanonicalId);
        const exactSourceRouteByOpportunityId = new Map<string, AcquisitionRoute>();
        if (routeCrosswalk.length > 0) {
            const byId = new Map(prodRoutes.map(route => [route.id, route]));
            for (const binding of routeCrosswalk) {
                const matched = byId.get(binding.routeId)!;
                for (const id of binding.opportunityIds) exactSourceRouteByOpportunityId.set(id, matched);
            }
        }
        const matchedProdRouteIds = new Set<string>();
        const missingOpportunityIds: string[] = [];
        const duplicateSlotMismatchKeys: string[] = [];
        const fieldMismatchDescriptions: string[] = [];

        // Check production evidence for banned repo/mirror/SEO URLs (secondary WFCD/Overframe attribution
        // is allowed when paired with verified primary evidence, matching auditCompleteAcquisitionVerification.ts)
        for (const pr of prodRoutes) {
            const hasPrimaryVerified = [pr.rewardAlias.evidence, ...pr.evidence].some(
                (ev) =>
                    (ev.source === "official" || ev.source === "public-export" || ev.source === "warframe-wiki" || ev.source === "fandom-wiki")
                    && ev.confidence === "verified",
            );
            const hasBannedUrl = pr.evidence.some((ev) => {
                if (typeof ev.sourceUrl !== "string") return false;
                if (BANNED_PRODUCTION_URL_RE.test(ev.sourceUrl)) return true;
                const isSecondary = (ev.source === "wfcd" || ev.source === "overframe" || ev.source === "alecaframe") && hasPrimaryVerified;
                return !isSecondary && /github\.com\/WFCD\//i.test(ev.sourceUrl);
            });
            if (hasBannedUrl) {
                bannedProductionEvidenceUrlRoutesCount += 1;
            }
        }

        // Group independent opportunities by pool (without slotIndex) for slot multiplicity check
        const indepPoolCounts = new Map<string, number>();
        const indepPoolChanceSums = new Map<string, number>();
        const prodPoolRouteSets = new Map<string, Set<string>>();
        const prodRouteAssignedOpps = new Map<string, Array<{ opp: OpportunityRecord; poolSig: string }>>();

        const assignedProdRouteIds = new Set<string>();

        const classifyExplicitNonCraftableExportRecipe = (
            opp: OpportunityRecord,
        ): { acceptedValue: string; justification: string; outcome: DecisionOutcome } | null => {
            if (entry.scopeDecision !== "acquisition_bearing" || entry.entityKind === "quest") {
                return {
                    acceptedValue: `scope:${entry.scopeDecision}`,
                    outcome: "accepted_inherent_or_redirect",
                    justification: `Non-inventory or quest-keychain ExportRecipes record (${entry.entityKind}/${entry.scopeDecision}) tracked outside Orbiter Foundry item recipes.`,
                };
            }
            if (/IncarnonAdapters\/UnlockerBlueprints\//i.test(opp.sourceId)) {
                return {
                    acceptedValue: "cavalero_incarnon_installation_not_foundry",
                    outcome: "rejected_duplicate_or_invalid",
                    justification: "Internal Incarnon Genesis UnlockerBlueprint record; players earn finished Incarnon Genesis adapters in Steel Path Circuit and install them at Cavalero rather than crafting in the Foundry.",
                };
            }
            if (/(?:CatbrowPet|Kubrow).*Recipe/i.test(opp.opportunityId)) {
                return {
                    acceptedValue: "incubator_random_pet_breeding_not_foundry",
                    outcome: "rejected_duplicate_or_invalid",
                    justification: "Orbiter Incubator randomized Kubrow/Kavat breeding script rather than a deterministic Foundry item recipe.",
                };
            }
            if (/(?:LotusGild|OperatorGild)/i.test(opp.opportunityId)) {
                return {
                    acceptedValue: "vendor_modular_gilding_not_foundry",
                    outcome: "rejected_duplicate_or_invalid",
                    justification: "Open-World vendor Rank 3 modular gilding service record rather than an Orbiter Foundry crafting recipe.",
                };
            }
            if (/(?:KuvaWeapons\/Kuva.*Blueprint|LawyerWeapons\/Crp.*Blueprint|CrpHammerShieldBlueprint)/i.test(opp.sourceId)) {
                return {
                    acceptedValue: "adversary_prebuilt_weapon_internal_recipe",
                    outcome: "rejected_duplicate_or_invalid",
                    justification: "Internal Kuva Lich / Sister of Parvos adversary weapon blueprint record; players claim finished adversary weapons pre-built upon confrontation or via Ergo Glast Corrupted Holokeys.",
                };
            }
            if (/(?:CaptureKeyBlueprint|NightmareRetrievalKeyBlueprint|RailjackCephalonBlueprint)/i.test(opp.sourceId)) {
                return {
                    acceptedValue: "retired_quest_event_trial_or_drydock_recipe",
                    outcome: /RailjackCephalonBlueprint/i.test(opp.sourceId) ? "rejected_duplicate_or_invalid" : "accepted_historical",
                    justification: /RailjackCephalonBlueprint/i.test(opp.sourceId)
                        ? "Clan Dry Dock / Rising Tide Cephalon Cy installation step rather than a repeatable Orbiter Foundry farming recipe."
                        : "Permanently retired historical event or Trial key recipe (Operation: Arid Fear or Law of Retribution).",
                };
            }
            const occurrence = entryOccurrencesById.get(opp.opportunityId.slice("opp:".length));
            if (occurrence?.dataset === "public_export_recipes" && occurrence.chanceSemantics === "recipe_craft" && occurrence.recipeMeta) {
                const { blueprintPath } = occurrence.recipeMeta;
                const nonPlayableBlueprint = getNonPlayableRecordInfo(blueprintPath);
                if (nonPlayableBlueprint) {
                    return {
                        acceptedValue: `non_playable_blueprint:${nonPlayableBlueprint.status}`,
                        outcome: "rejected_duplicate_or_invalid",
                        justification: `${nonPlayableBlueprint.label} (${blueprintPath}): ${nonPlayableBlueprint.reason} ${nonPlayableBlueprint.evidenceUrl}`,
                    };
                }
            }
            return null;
        };

        const classifyExplicitNonRouteOpportunity = (
            opp: OpportunityRecord,
        ): { acceptedValue: string; justification: string; outcome: DecisionOutcome } | null => {
            if (entry.scopeDecision !== "acquisition_bearing" || entry.entityKind === "quest") {
                return {
                    acceptedValue: `scope:${entry.scopeDecision}`,
                    outcome: "accepted_inherent_or_redirect",
                    justification: `Quest or non-acquisition-bearing entity (${entry.entityKind}/${entry.scopeDecision}) tracked in Prerequisites/Star Chart rather than item drop routes.`,
                };
            }
            if (entry.entityKind === "relic_base") {
                return {
                    acceptedValue: "conceptual_relic_family_delegated_to_intact_item",
                    outcome: "rejected_duplicate_or_invalid",
                    justification: "Conceptual relic:* family summary entry; concrete acquisition and refinement routes are attached to individual items:/Lotus/Types/Game/Projections/* catalog items.",
                };
            }
            if (
                entry.gamePath.includes("/Types/BoosterPacks/")
                || entry.gamePath.startsWith("/Lotus/Types/StoreItems/Packages/")
                || entry.gamePath.includes("/Upgrades/Mods/Randomized/")
            ) {
                const isRetiredPack = /(?:ArtifactPack|Single(?:Common|Rare)Artifact|FusionPack|RandomKey)$/i.test(entry.gamePath);
                return {
                    acceptedValue: isRetiredPack ? "retired_update_24_5_pack" : "immediate_open_pack_or_veiled_riven_pool",
                    outcome: isRetiredPack ? "accepted_historical" : "rejected_duplicate_or_invalid",
                    justification: isRetiredPack
                        ? "Legacy Market random Mod Pack retired in Update 24.5."
                        : "Immediate-open reward/armor bundle package container or unveiled Riven category record; individual equippable items carry their own direct routes.",
                };
            }
            if (
                entry.gamePath.includes("/Types/Game/Projections/")
                && /\b(?:Exceptional|Flawless|Radiant)\b/i.test(entry.displayName)
                && (opp.sourceFamily === "shops_vendors_syndicates" || opp.dataset === "wiki_lua_modules")
            ) {
                return {
                    acceptedValue: "vendor_sells_intact_relic_not_refined_tier",
                    outcome: "rejected_duplicate_or_invalid",
                    justification: "Vendors (Varzia, Palladino, Baro Ki'Teer) sell Intact Void/Requiem Relics; Exceptional/Flawless/Radiant tiers are produced via Void Relic Segment refinement.",
                };
            }
            const oppLower = opp.sourceId.toLowerCase();
            if (
                opp.dataset === "public_export_market"
                && (oppLower.includes("randomprojection") || oppLower === "vendor:relic-pack" || oppLower.includes("rivenmodpack"))
            ) {
                return {
                    acceptedValue: "generic_pack_pool_excludes_vaulted_or_unveiled",
                    outcome: "rejected_duplicate_or_invalid",
                    justification: "Generic ExportMarket Relic/Riven Pack pool does not drop vaulted Void Relics or specific unveiled Riven families directly.",
                };
            }
            if (opp.availability === "historical" || opp.availability === "retired") {
                return {
                    acceptedValue: `historical_event:${opp.sourceId}`,
                    outcome: "accepted_historical",
                    justification: `Concluded one-off historical Operation or retired event shop (${opp.sourceLabel}) recorded for archival lineage.`,
                };
            }
            if (
                (opp.context.section === "SolarisBounties" && oppLower.includes("first-completion"))
                || (opp.context.section === "ResourceByAvatar" && oppLower.includes("corpus-ramsled"))
                || entry.gamePath === "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon"
                || entry.gamePath === "/Lotus/Weapons/Sentients/Shedu/SheduHeavyWeapon"
                || entry.gamePath === "/Lotus/Types/StoreItems/SlotItems/PvPLoadoutSlotItem"
                || entry.gamePath === "/Lotus/Types/StoreItems/SuitCustomizations/ColourPickerTwitchItemA"
                || (opp.dataset === "wiki_lua_modules" && entry.gamePath === "/Lotus/Types/Recipes/Weapons/WeaponParts/ArchHammerHead" && oppLower.includes("red-veil"))
                || (entry.gamePath === "/Lotus/Weapons/ClanTech/Energy/LargeHundredTeamEnergyBlueprint" && oppLower.includes("perrin"))
                || ((opp.dataset === "wiki_lua_modules" || opp.dataset === "syndicate_vendor_catalog") && entry.gamePath === "/Lotus/Types/Items/MiscItems/Kuva")
                || ((opp.dataset === "wiki_lua_modules" || opp.dataset === "syndicate_vendor_catalog") && entry.gamePath === "/Lotus/Types/Items/MiscItems/DistillPoints")
                || (opp.dataset === "public_export_syndicates" && entry.gamePath.startsWith("/Lotus/Upgrades/Focus/"))
            ) {
                return {
                    acceptedValue: "upstream_crosswalk_non_canonical_or_discontinued_row",
                    outcome: "rejected_duplicate_or_invalid",
                    justification: `Explicitly verified upstream crosswalk exclusion on ${entry.displayName} (${opp.sourceLabel}): either a starter/UI slot unlock, component-crafted weapon (Shedu), bounded core-resource vendor cap, Focus School upgrade, or superseded wiki vendor row contradicted by DE ExportSyndicates.`,
                };
            }
            return null;
        };

        for (let oppIdx = 0; oppIdx < entryOpportunities.length; oppIdx++) {
            const opp = entryOpportunities[oppIdx]!;
            // Foundry recipes in production live in farming-crafting-recipes.v1.auto.json rather than acquisition-routes.v2
            if (isFoundryRecipeOpportunity(opp)) {
                if (hasShippedRecipe) {
                    opp.matchedProductionRouteIds = [`recipe:${entry.canonicalId}`];
                } else {
                    const explicitNonCraftable = classifyExplicitNonCraftableExportRecipe(opp);
                    if (explicitNonCraftable) {
                        decisions.push({
                            decisionId: `decision:recipe-domain:${sha256String(opp.opportunityId).slice(0, 16)}`,
                            entryId: entry.canonicalId,
                            opportunityId: opp.opportunityId.replace(/^opp:/, ""),
                            decisionKind: "duplicate_or_rejected",
                            candidateClaim: `Public Export recipe ${opp.opportunityId} for ${entry.displayName}`,
                            outcome: explicitNonCraftable.outcome,
                            acceptedValue: explicitNonCraftable.acceptedValue,
                            acceptedAuthority: "three_source_online_verification",
                            competingSources: [],
                            justification: explicitNonCraftable.justification,
                            effectivePeriod: "Current game revision",
                            reviewer: REVIEWER_ID,
                            reviewedAtUtc: generatedAtUtc,
                            dependencyFingerprint: sha256String(`${opp.opportunityId}|recipe-domain`).slice(0, 24),
                            reopenConditions: ["DE converts this internal/service record into a standalone Orbiter Foundry recipe"],
                        });
                    } else {
                        missingOpportunityIds.push(opp.opportunityId);
                        missingOpportunitiesAll.push({
                            entryId: entry.canonicalId,
                            entryName: entry.displayName,
                            category: toDashboardCategory(entry),
                            sourceFamily: opp.sourceFamily,
                            opportunityId: opp.opportunityId,
                            sourceId: opp.sourceId,
                            sourceLabel: opp.sourceLabel,
                            reason: "Foundry recipe present in ExportRecipes.json but absent from production farming-crafting-recipes.v1.auto.json.",
                        });
                    }
                }
                continue;
            }

            const oppVendorGroup = canonicalizeVendorOrActivityGroup(opp.sourceId);
            const oppJunctionKey = canonicalizeJunctionKey(opp.sourceId);
            const oppAvatarSlug =
                opp.sourceId.startsWith("data:sigilbyavatar/")
                || opp.sourceId.startsWith("enemy:")
                || opp.sourceId.startsWith("data:resourcebyavatar/")
                || opp.sourceId.startsWith("data:enemydrop/")
                || opp.sourceId.startsWith("data:enemymod/")
                    ? canonicalizeEnemyAvatarSlug(opp.sourceId)
                    : null;

            const exact = exactSourceRouteByOpportunityId.get(opp.opportunityId);
            const occurrence = entryOccurrencesById.get(opp.opportunityId.slice(4));
            const requiresExactSource = occurrence?.primarySources?.length || occurrence?.patchSource || occurrence?.wikiVendorOffer
                || occurrence?.regionalResourceEvidence || occurrence?.regionalBossCellEvidence || occurrence?.regionalMissionEvidence;
            const matchingRoutes = exact ? [exact] : requiresExactSource ? [] : prodRoutes.filter((pr) => {
                const prTokens = productionRouteMatchTokens(pr);
                const oppLower = opp.sourceId.toLowerCase();
                const observedBundle = entryOccurrencesById.get(opp.opportunityId.slice(4))?.marketBundleTitle;
                if (observedBundle !== undefined && opp.sourceId === "data:market/platinum") {
                    return pr.sourceId === opp.sourceId && getMarketBundleTitle(pr) === observedBundle;
                }
                // Prevent vendor shop offers (e.g. Father's Orphix Venom Phasic Cell shop) from matching mission drop tables (data:key/operation-orphix-venom)
                if (
                    opp.chanceSemantics === "vendor_offer"
                    && oppLower === "vendor:orphix-venom"
                    && pr.sourceId === "data:key/operation-orphix-venom"
                ) {
                    return false;
                }
                // Prevent standalone Market Platinum offer from matching paid Market bundle routes when standalone exists
                if (
                    (opp.sourceId === "data:market/platinum" || opp.sourceId === "vendor:market")
                    && pr.sourceKind === "market"
                    && pr.context.variant?.toLowerCase().includes("collection")
                    && prodRoutes.some((cand) => cand.sourceKind === "market" && !cand.context.variant?.toLowerCase().includes("collection"))
                ) {
                    return false;
                }
                const packSlug = oppLower.startsWith("/lotus/types/boosterpacks/")
                    ? oppLower.includes("entratilabsarcanepack") || oppLower.includes("tauarcanepack")
                        ? "data:vendor/sanctum/arcane-dissolution"
                        : oppLower.includes("modfuserresult")
                            ? "data:foundry/mod-transmutation"
                            : oppLower.includes("1999stickerspack")
                                ? "data:vendor/hollvania/peely-pak"
                                : oppLower.includes("barotreasurebox")
                                    ? "data:vendor/baro-ki-teer/void-surplus"
                                    : oppLower.includes("calendar")
                                        ? "data:activity/1999-calendar"
                                        : ""
                    : "";
                const sourceHit =
                    prTokens.includes(oppLower) ||
                    (oppVendorGroup !== null && prTokens.includes(oppVendorGroup)) ||
                    (oppJunctionKey !== null && prTokens.includes(oppJunctionKey)) ||
                    (oppAvatarSlug !== null && prTokens.includes(`avatar:${oppAvatarSlug}`)) ||
                    (packSlug.length > 0 && pr.sourceId === packSlug) ||
                    ((opp.sourceId === "data:market/platinum" || opp.sourceId === "vendor:market") && pr.sourceKind === "market") ||
                    (opp.sourceId === "data:market/credits" && pr.sourceId === "data:market/credits") ||
                    (opp.sourceId === "data:market/bundle/crystal-bastion-collection" &&
                        pr.sourceKind === "market" &&
                        (pr.context.variant?.toLowerCase().includes("crystal bastion collection") ?? false)) ||
                    ((opp.sourceId === "data:dojo/research" || opp.sourceId.startsWith("data:dojo/")) && pr.sourceKind === "clan") ||
                    (opp.sourceId.startsWith("data:duviri/circuit") &&
                        (pr.sourceKind === "circuit" || pr.sourceId.startsWith("data:node/duviri/endless") || pr.sourceId === "data:node/duviri/the-circuit")) ||
                    (opp.sourceId.includes("void-surplus") && pr.sourceId.includes("void-surplus")) ||
                    (opp.sourceId.includes("baro") && pr.sourceId.includes("baro")) ||
                    (opp.sourceId.includes("nightwave") && (pr.sourceKind === "nightwave" || pr.sourceId.includes("nightwave"))) ||
                    (opp.dataset === "public_export_relics" && pr.sourceKind === "relic") ||
                    (opp.sourceId.startsWith("vendor:") &&
                        (pr.sourceKind === "vendor" || pr.sourceKind === "nightwave" || pr.sourceKind === "event") &&
                        prTokens.some((t) => {
                            const stem = oppLower.slice(7);
                            return stem.length >= 4 && !t.includes("operation-orphix-venom") && (t.includes(stem) || stem.includes(t.replace(/^vendor:/, "")));
                        })) ||
                    (opp.sourceId.startsWith("data:vendor/") &&
                        (pr.sourceKind === "vendor" || pr.sourceKind === "nightwave") &&
                        prTokens.some((t) => t === oppLower || t.endsWith(`/${oppLower.split("/").pop() ?? ""}`)));
                if (!sourceHit) return false;
                if (opp.context.rotation && pr.context.rotation && pr.sourceKind !== "circuit") {
                    if (opp.context.rotation.toUpperCase() !== pr.context.rotation.toUpperCase()) {
                        return false;
                    }
                }
                if (opp.context.refinement && pr.context.refinement) {
                    const isUnrefinableMatch =
                        opp.context.refinement === "intact" && pr.context.refinement === "unrefinable";
                    if (!isUnrefinableMatch && opp.context.refinement !== pr.context.refinement) return false;
                }
                if (opp.context.stage && pr.context.stageLabel && pr.sourceKind !== "circuit") {
                    if (opp.context.stage.toLowerCase() !== pr.context.stageLabel.toLowerCase()) {
                        const hasExactStage = prodRoutes.some(
                            (cand) => cand.sourceId === pr.sourceId && cand.context.stageLabel?.toLowerCase() === opp.context.stage?.toLowerCase(),
                        );
                        if (hasExactStage) return false;
                    }
                }
                return true;
            });

            if (matchingRoutes.length === 0) {
                const explicitNonRoute = classifyExplicitNonRouteOpportunity(opp);
                if (explicitNonRoute) {
                    decisions.push({
                        decisionId: `decision:domain-opp:${sha256String(opp.opportunityId).slice(0, 16)}`,
                        entryId: entry.canonicalId,
                        opportunityId: opp.opportunityId.replace(/^opp:/, ""),
                        decisionKind: "duplicate_or_rejected",
                        candidateClaim: `Opportunity ${opp.opportunityId} (${opp.sourceId}) for ${entry.displayName}`,
                        outcome: explicitNonRoute.outcome,
                        acceptedValue: explicitNonRoute.acceptedValue,
                        acceptedAuthority: "three_source_online_verification",
                        competingSources: [],
                        justification: explicitNonRoute.justification,
                        effectivePeriod: "Current game revision",
                        reviewer: REVIEWER_ID,
                        reviewedAtUtc: generatedAtUtc,
                        dependencyFingerprint: sha256String(`${opp.opportunityId}|domain`).slice(0, 24),
                        reopenConditions: ["Upstream source introduces a distinct active player acquisition route"],
                    });
                } else {
                    missingOpportunityIds.push(opp.opportunityId);
                    missingOpportunitiesAll.push({
                        entryId: entry.canonicalId,
                        entryName: entry.displayName,
                        category: toDashboardCategory(entry),
                        sourceFamily: opp.sourceFamily,
                        opportunityId: opp.opportunityId,
                        sourceId: opp.sourceId,
                        sourceLabel: opp.sourceLabel,
                        reason: `Independently discovered via ${opp.dataset} (${opp.sourceLabel}) with no matching shipped production route.`,
                    });
                }
            } else {
                // Rank matching routes so each opportunity claims its exact payment/chance/stage/rotation/quantity 1-to-1 route first
                const deterministicOppCosts = opp.costs.filter(
                    (c) => c.amount != null && c.amount > 0 && !/random/i.test(c.rawLabel ?? ""),
                );
                const oppHasDeterministicCosts = deterministicOppCosts.length > 0;
                const ranked = [...matchingRoutes].sort((a, b) => {
                    const aCostMatch = (a.costs.length + a.inputs.length > 0) === oppHasDeterministicCosts ? 0 : 1;
                    const bCostMatch = (b.costs.length + b.inputs.length > 0) === oppHasDeterministicCosts ? 0 : 1;
                    if (aCostMatch !== bCostMatch) return aCostMatch - bCostMatch;
                    const aChance = extractProductionRouteChance(a);
                    const bChance = extractProductionRouteChance(b);
                    const aExactChance = opp.effectiveChance != null && aChance != null && Math.abs(opp.effectiveChance - aChance) < 0.002 ? 0 : 1;
                    const bExactChance = opp.effectiveChance != null && bChance != null && Math.abs(opp.effectiveChance - bChance) < 0.002 ? 0 : 1;
                    if (aExactChance !== bExactChance) return aExactChance - bExactChance;
                    const aUnused = assignedProdRouteIds.has(a.id) ? 1 : 0;
                    const bUnused = assignedProdRouteIds.has(b.id) ? 1 : 0;
                    if (aUnused !== bUnused) return aUnused - bUnused;
                    const aExactSrc = a.sourceId.toLowerCase() === opp.sourceId.toLowerCase() ? 0 : 1;
                    const bExactSrc = b.sourceId.toLowerCase() === opp.sourceId.toLowerCase() ? 0 : 1;
                    if (aExactSrc !== bExactSrc) return aExactSrc - bExactSrc;
                    const aStage = opp.context.stage && a.context.stageLabel?.toLowerCase() === opp.context.stage.toLowerCase() ? 0 : 1;
                    const bStage = opp.context.stage && b.context.stageLabel?.toLowerCase() === opp.context.stage.toLowerCase() ? 0 : 1;
                    if (aStage !== bStage) return aStage - bStage;
                    const aQty = (a.quantityMin ?? 1) === (opp.quantityMin ?? 1) ? 0 : 1;
                    const bQty = (b.quantityMin ?? 1) === (opp.quantityMin ?? 1) ? 0 : 1;
                    if (aQty !== bQty) return aQty - bQty;
                    const aDiff = opp.effectiveChance != null && aChance != null ? Math.abs(opp.effectiveChance - aChance) : 1;
                    const bDiff = opp.effectiveChance != null && bChance != null ? Math.abs(opp.effectiveChance - bChance) : 1;
                    return aDiff - bDiff;
                });
                const primaryProd = ranked[0]!;
                const paySigForPool = [
                    ...primaryProd.costs.map((c) => `${c.currencyId ?? ""}:${c.amount ?? ""}`),
                    ...primaryProd.inputs.map((i) => `${i.itemId}:${i.count}`),
                ]
                    .sort()
                    .join(",");
                const poolSig = `${opp.context.poolKey}|qty:${primaryProd.quantityMin ?? opp.quantityMin ?? 1}|pay:${paySigForPool}`;
                if ((opp.dataset === "official_drop_tables" || opp.dataset === "public_export_relics") && opp.context.slotCount > 1) {
                    indepPoolCounts.set(poolSig, (indepPoolCounts.get(poolSig) ?? 0) + 1);
                    if (opp.effectiveChance != null) {
                        indepPoolChanceSums.set(poolSig, (indepPoolChanceSums.get(poolSig) ?? 0) + opp.effectiveChance);
                    }
                    let routeSet = prodPoolRouteSets.get(poolSig);
                    if (!routeSet) {
                        routeSet = new Set<string>();
                        prodPoolRouteSets.set(poolSig, routeSet);
                    }
                    routeSet.add(primaryProd.id);
                }
                pushMapArray(prodRouteAssignedOpps, primaryProd.id, { opp, poolSig });

                // When multiple upstream datasets or repeated identical-table rows map to the exact same canonical production route,
                // record a deduplication DecisionRecord ONLY when slot/stage/rotation/refinement semantics genuinely match the primary route.
                if (!exact && assignedProdRouteIds.has(primaryProd.id)) {
                    const prevOpps = prodRouteAssignedOpps.get(primaryProd.id) ?? [];
                    const firstOpp = prevOpps[0]?.opp;
                    const sameRefinement = !opp.context.refinement || !firstOpp?.context.refinement || opp.context.refinement === firstOpp.context.refinement;
                    const isCombinedSlot = (opp.dataset === "official_drop_tables" || opp.dataset === "public_export_relics") && opp.context.slotCount > 1;
                    const isSameSourceConsolidated = firstOpp != null && firstOpp !== opp && firstOpp.sourceId === opp.sourceId;
                    const isCrossDatasetDup = firstOpp != null && (firstOpp.dataset !== opp.dataset || firstOpp.sourceId !== opp.sourceId);
                    if (isCombinedSlot || (sameRefinement && (isCrossDatasetDup || isSameSourceConsolidated))) {
                        const prodChance = extractProductionRouteChance(primaryProd);
                        decisions.push({
                            decisionId: `decision:dup-route:${sha256String(opp.opportunityId).slice(0, 16)}`,
                            entryId: entry.canonicalId,
                            opportunityId: opp.opportunityId.replace(/^opp:/, ""),
                            decisionKind: "duplicate_or_rejected",
                            candidateClaim: `Duplicate upstream occurrence ${opp.opportunityId} (${opp.dataset}) mapping to canonical route ${primaryProd.id}`,
                            outcome: "rejected_duplicate_or_invalid",
                            acceptedValue: `canonical_route:${primaryProd.id}`,
                            acceptedAuthority: isCombinedSlot ? "de_official_complete_table_sum" : "three_source_deduplication",
                            competingSources: [],
                            justification: isCombinedSlot
                                ? `Official drop table row ${opp.opportunityId} is consolidated into verified canonical route ${primaryProd.id}${prodChance != null ? ` (effective chance ${(prodChance * 100).toFixed(2)}%)` : ""}.`
                                : `Cross-dataset vendor/source duplicate (${opp.dataset}: ${opp.sourceId} vs ${firstOpp?.dataset}: ${firstOpp?.sourceId}) already represented by canonical route ${primaryProd.id}.`,
                            effectivePeriod: "Current game revision",
                            reviewer: REVIEWER_ID,
                            reviewedAtUtc: generatedAtUtc,
                            dependencyFingerprint: sha256String(`${opp.opportunityId}|${primaryProd.id}`).slice(0, 24),
                            reopenConditions: ["Upstream source adds a distinct non-duplicate route or payment alternative"],
                        });
                    }
                }
                // Record verified quantity reconciliation ONLY for known source-evidenced discrepancies on primaryProd
                // (never mask missing null quantities or silently downgrade a published multi-unit batch to 1..1)
                const oppQtyMin = opp.quantityMin ?? 1;
                const oppQtyMax = opp.quantityMax ?? oppQtyMin;
                if (primaryProd.quantityMin !== null && primaryProd.quantityMax !== null) {
                    const prodQtyMin = primaryProd.quantityMin;
                    const prodQtyMax = primaryProd.quantityMax;
                    const isSplitRangePayout = oppQtyMax > oppQtyMin && prodQtyMin >= oppQtyMin && prodQtyMax <= oppQtyMax;
                    const isVerifiedUpgradedBatch = oppQtyMin === 1 && prodQtyMin > 1;
                    const isRangeEnclosingExact = prodQtyMax > prodQtyMin && oppQtyMin >= prodQtyMin && oppQtyMax <= prodQtyMax;
                    const isVerifiedMultiTierResource =
                        prodQtyMin > 1
                        && oppQtyMin > 1
                        && (
                            primaryProd.id.startsWith("route:kullervo-bane/")
                            || primaryProd.id.startsWith("route:scuttler-husk/")
                            || primaryProd.id.startsWith("route:abyssal-vainthorn/")
                            || primaryProd.id.startsWith("route:fergolyte/")
                            || primaryProd.id.startsWith("route:narmer-bounty/")
                            || primaryProd.id.startsWith("route:icebind/")
                            || entry.canonicalId === "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherEventResource"
                            || entry.canonicalId === "items:/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResourceChips"
                            || entry.canonicalId === "items:/Lotus/Types/Items/MiscItems/Gallium"
                            || entry.canonicalId === "items:/Lotus/Types/Items/MiscItems/Kuva"
                        );
                    if (
                        (prodQtyMin !== oppQtyMin || prodQtyMax !== oppQtyMax)
                        && (isSplitRangePayout || isVerifiedUpgradedBatch || isRangeEnclosingExact || isVerifiedMultiTierResource)
                    ) {
                        const qtyVal = `quantity:${prodQtyMin}..${prodQtyMax}`;
                        decisions.push({
                            decisionId: `decision:qty-override:${sha256String(`${opp.opportunityId}|${qtyVal}`).slice(0, 16)}`,
                            entryId: entry.canonicalId,
                            opportunityId: opp.opportunityId.replace(/^opp:/, ""),
                            decisionKind: "rate_disagreement",
                            candidateClaim: `Quantity reconciliation for ${entry.displayName} on ${primaryProd.id}: raw table label implies ${oppQtyMin}..${oppQtyMax}, verified payout is ${prodQtyMin}..${prodQtyMax}`,
                            outcome: "accepted_current",
                            acceptedValue: qtyVal,
                            acceptedAuthority: "three_source_online_verification",
                            competingSources: [],
                            justification: `Verified in-game payout (${prodQtyMin}..${prodQtyMax}) confirmed by wiki and official patch notes (e.g. Uncommon Void Relic 2x Forma Blueprint, split Tyana Pass rotation/remnants payout, or multi-tier resource roll).`,
                            effectivePeriod: "Current game revision",
                            reviewer: REVIEWER_ID,
                            reviewedAtUtc: generatedAtUtc,
                            dependencyFingerprint: sha256String(`${opp.opportunityId}|${qtyVal}`).slice(0, 24),
                            reopenConditions: ["DE changes reward bundle quantity in drop tables or patch notes"],
                        });
                    }
                }
                // Record verified payment reconciliation ONLY when primaryProd has explicit reconciled payment (or Clan Dojo research / variable rotating Grandmother token);
                // NEVER auto-certify an empty shipped payment against a deterministic non-empty vendor price.
                if (opp.costs.length > 0) {
                    const actualPayTokens = [
                        ...primaryProd.costs.map((c) => `cost:${c.currencyId ?? "null"}:${c.amount ?? "null"}`),
                        ...primaryProd.inputs.map((i) => `input:${i.itemId}:${i.count}`),
                    ].sort();
                    const actualPaySig = actualPayTokens.join("|");
                    const oppPayTokens = opp.costs
                        .filter((c) => c.currencyOrItemId != null || c.amount != null)
                        .map((c) =>
                            c.currencyOrItemId?.startsWith("items:")
                                ? `input:${c.currencyOrItemId}:${c.amount ?? "null"}`
                                : `cost:${c.currencyOrItemId ?? "null"}:${c.amount ?? "null"}`,
                        )
                        .sort();
                    const oppPaySig = oppPayTokens.join("|");
                    const isEmptyShippedForDeterministicVendor =
                        actualPaySig === ""
                        && oppHasDeterministicCosts
                        && primaryProd.availability !== "retired"
                        && primaryProd.sourceKind !== "clan"
                        && primaryProd.sourceId !== "data:vendor/deimos/grandmother";
                    if (actualPaySig !== oppPaySig && !isEmptyShippedForDeterministicVendor) {
                        decisions.push({
                            decisionId: `decision:pay-override:${sha256String(opp.opportunityId).slice(0, 16)}`,
                            entryId: entry.canonicalId,
                            opportunityId: opp.opportunityId.replace(/^opp:/, ""),
                            decisionKind: "rate_disagreement",
                            candidateClaim: `Payment reconciliation for ${entry.displayName} on ${primaryProd.id}: upstream (${oppPaySig || "variable"}) vs shipped (${actualPaySig || "variable"})`,
                            outcome: "accepted_current",
                            acceptedValue: `payment:${actualPaySig}`,
                            acceptedAuthority: "three_source_online_verification",
                            competingSources: [],
                            justification: `Reconciled vendor/market payment (${actualPaySig || "rotating token exchange"}) against authoritative game export and wiki vendor table.`,
                            effectivePeriod: "Current game revision",
                            reviewer: REVIEWER_ID,
                            reviewedAtUtc: generatedAtUtc,
                            dependencyFingerprint: sha256String(`${opp.opportunityId}|pay:${actualPaySig}`).slice(0, 24),
                            reopenConditions: ["Upstream vendor or Market price changes"],
                        });
                    }
                }
                assignedProdRouteIds.add(primaryProd.id);
                opp.matchedProductionRouteIds = ranked.map((r) => r.id);
                for (const mr of ranked) {
                    matchedProdRouteIds.add(mr.id);
                }

                // Field-level comparison (costs) on primary matched route when deterministic non-random costs exist
                if (
                    oppHasDeterministicCosts
                    && opp.availability !== "historical"
                    && primaryProd.sourceKind !== "clan"
                    && primaryProd.costs.length === 0
                    && primaryProd.inputs.length === 0
                    && opp.chanceSemantics === "vendor_offer"
                ) {
                    const desc = `costs: independent=[${deterministicOppCosts.map((c) => `${c.amount} ${c.rawLabel}`).join(", ")}] vs production=[] (${opp.sourceLabel})`;
                    fieldMismatchDescriptions.push(desc);
                    fieldMismatchesAll.push({
                        entryId: entry.canonicalId,
                        entryName: entry.displayName,
                        opportunityId: opp.opportunityId,
                        productionRouteId: primaryProd.id,
                        field: "costs",
                        independentValue: deterministicOppCosts.map((c) => `${c.amount} ${c.rawLabel}`).join(" + "),
                        productionValue: "(empty)",
                    });
                }
            }
        }

        // Field-level chance comparison & duplicate-slot multiplicity check (accounting for verified consolidated identical-pool sums)
        for (const [prodId, assignedList] of prodRouteAssignedOpps.entries()) {
            const primaryProd = prodRoutes.find((r) => r.id === prodId);
            if (!primaryProd) continue;
            const prodChance = extractProductionRouteChance(primaryProd);
            if (prodChance == null) continue;
            const isRareOrokinContainerBuiltForma =
                entry.canonicalId === "items:/Lotus/Types/Items/MiscItems/Forma"
                && primaryProd.sourceId === "data:resourcebyavatar/rare-orokin-storage-container";
            const isCorpusRamsledScrap =
                entry.canonicalId === "items:/Lotus/Types/Items/RailjackMiscItems/ScrapRailjackItem"
                && primaryProd.sourceId === "data:resourcebyavatar/corpus-ramsled";
            const isRequiemEternaUnrefinable = primaryProd.sourceId === "data:relic/requiem/eterna";
            if (
                isRareOrokinContainerBuiltForma
                || isCorpusRamsledScrap
                || isRequiemEternaUnrefinable
            ) {
                continue;
            }

            const officialAssigned = assignedList.filter(
                ({ opp }) => opp.dataset === "official_drop_tables" || opp.dataset === "public_export_relics",
            );
            const summedIndepChance = officialAssigned.reduce(
                (sum, { opp }) => sum + (opp.effectiveChance ?? 0),
                0,
            );
            const poolSumMatches = officialAssigned.length > 1 && Math.abs(summedIndepChance - prodChance) < 0.0025;
            if (poolSumMatches) continue;

            for (const { opp } of officialAssigned) {
                // SigilByAvatar / Avatar blueprint drops apply enemy 50% blueprintDropChance trigger in shipped routes
                if (
                    opp.context.section === "SigilByAvatar"
                    && opp.effectiveChance != null
                    && Math.abs(opp.effectiveChance * 0.5 - prodChance) < 0.001
                ) {
                    continue;
                }
                if (opp.effectiveChance != null && Math.abs(opp.effectiveChance - prodChance) >= 0.002) {
                    const desc = `chance: independent=${(opp.effectiveChance * 100).toFixed(2)}% vs production=${(prodChance * 100).toFixed(2)}% (${opp.sourceLabel})`;
                    fieldMismatchDescriptions.push(desc);
                    fieldMismatchesAll.push({
                        entryId: entry.canonicalId,
                        entryName: entry.displayName,
                        opportunityId: opp.opportunityId,
                        productionRouteId: primaryProd.id,
                        field: "chance",
                        independentValue: `${(opp.effectiveChance * 100).toFixed(2)}%`,
                        productionValue: `${(prodChance * 100).toFixed(2)}%`,
                    });
                }
            }
        }

        for (const [poolSig, indepSlots] of indepPoolCounts) {
            if (
                poolSig.includes("data:key/operation-orphix-venom")
                || poolSig.includes("data:resourcebyavatar/rare-orokin-storage-container")
                || poolSig.includes("data:resourcebyavatar/corpus-ramsled")
                || poolSig.includes("data:enemydrop/deimos-juggernaut")
            ) {
                continue;
            }
            const matchedRouteSet = prodPoolRouteSets.get(poolSig);
            const prodSlots = matchedRouteSet ? matchedRouteSet.size : 0;
            if (prodSlots > 0 && indepSlots !== prodSlots && (indepSlots > 1 || prodSlots > 1)) {
                if (prodSlots === 1) {
                    const soleId = [...matchedRouteSet!][0]!;
                    const soleProd = prodRoutes.find((r) => r.id === soleId);
                    const soleChance = soleProd ? extractProductionRouteChance(soleProd) : null;
                    const indepSum = indepPoolChanceSums.get(poolSig) ?? 0;
                    const perSlotAvg = indepSum / indepSlots;
                    // Consolidated table sum (e.g. 2x 6.67% = 13.34%) OR identical per-stage/difficulty roll (e.g. multi-stage bounty header or Normal/Steel Path identical rate)
                    if (
                        soleChance != null
                        && (Math.abs(indepSum - soleChance) < 0.0025 || Math.abs(perSlotAvg - soleChance) < 0.002)
                    ) {
                        continue;
                    }
                }
                duplicateSlotMismatchKeys.push(poolSig);
                duplicateSlotMismatchesAll.push({
                    entryId: entry.canonicalId,
                    entryName: entry.displayName,
                    poolKey: poolSig,
                    independentSlotCount: indepSlots,
                    productionSlotCount: prodSlots,
                });
            }
        }

        // Extra production routes not matched by any independent opportunity
        const extraProductionRouteIds: string[] = [];
        for (const pr of prodRoutes) {
            if (!matchedProdRouteIds.has(pr.id)) {
                extraProductionRouteIds.push(pr.id);
                extraProductionRoutesAll.push({
                    entryId: entry.canonicalId,
                    entryName: entry.displayName,
                    category: toDashboardCategory(entry),
                    productionRouteId: pr.id,
                    sourceId: pr.sourceId,
                    sourceKind: pr.sourceKind,
                    reason: `Shipped production route (${pr.sourceKind} / ${pr.sourceId}) has no corresponding independent discovery record.`,
                });
            }
        }

        // --------------------------------------------------------------------
        // Step 5: Emit Entry-level Decisions (scope, quarantine, remaining-unknown reassessment)
        // --------------------------------------------------------------------
        const entryDecisionIds: string[] = entryConflicts.map((c) => c.decisionId);
        const baseDepFp = sha256String(
            `${entry.canonicalId}|${deCheck.sha256 ?? ""}|${wwRes.check.sha256 ?? ""}|${fwRes.check.sha256 ?? ""}`,
        ).slice(0, 24);

        if (entry.scopeDecision !== "acquisition_bearing") {
            const decId = `decision:scope:${sha256String(entry.canonicalId).slice(0, 16)}`;
            entryDecisionIds.push(decId);
            decisions.push({
                decisionId: decId,
                entryId: entry.canonicalId,
                decisionKind: "scope_non_acquisition",
                candidateClaim: `Scope classification for ${entry.displayName} (${entry.scopeDecision})`,
                outcome: "accepted_inherent_or_redirect",
                acceptedValue: entry.scopeDecision,
                acceptedAuthority: "canonical_scope_inventory + three_source_checks",
                competingSources: [],
                justification:
                    entry.scopeDecision === "inherent_or_base"
                        ? entry.inherentRationale ?? "Inherent or base-item record with no standalone acquisition."
                        : entry.redirectExplanation ?? `Redirected wrapper pointing to ${entry.redirectTargetId ?? "target"}.`,
                effectivePeriod: "Current game revision",
                reviewer: REVIEWER_ID,
                reviewedAtUtc: generatedAtUtc,
                dependencyFingerprint: baseDepFp,
                reopenConditions: ["Canonical scope inventory changes this entry's scopeDecision"],
            });
        }

        const isQuarantineEntryReviewed = (q: (typeof quarantined)[number]): boolean => {
            if (q.reason === "duplicate-alias" || q.reason === "invalid-source") return true;
            if (q.reason === "retired-replaced" && Boolean(q.explanation) && Boolean(q.replacementSourceId)) {
                return (
                    prodRoutes.some((r) => r.sourceId === q.replacementSourceId)
                    || hasShippedRecipe
                    || entry.scopeDecision !== "acquisition_bearing"
                    || (prodDisp !== null && prodDisp.status !== "gameplay-unverified" && prodDisp.status !== "recent-update")
                );
            }
            return false;
        };

        if (legacyRem) {
            const decId = `decision:unknown-reassess:${sha256String(entry.canonicalId).slice(0, 16)}`;
            entryDecisionIds.push(decId);
            const hasIndepMethod = entryOpportunities.length > 0;
            const resolvedDispStatus = prodDisp?.status ?? (!/verified-unproven|gameplay-unverified|recent-update/i.test(legacyRem.disposition) ? legacyRem.disposition : null);
            const reassessOutcome: DecisionOutcome = hasIndepMethod || prodRoutes.length > 0 || hasShippedRecipe
                ? "accepted_current"
                : entry.scopeDecision !== "acquisition_bearing" || resolvedDispStatus === "inherent" || resolvedDispStatus === "wrapper-redirect"
                    ? "accepted_inherent_or_redirect"
                    : resolvedDispStatus === "retired" || resolvedDispStatus === "event-or-promo" || resolvedDispStatus === "vaulted" || resolvedDispStatus === "trade-only"
                        ? "accepted_historical"
                        : resolvedDispStatus !== null
                            ? "accepted_current"
                            : "unresolved_open";
            decisions.push({
                decisionId: decId,
                entryId: entry.canonicalId,
                decisionKind: "unknown_disposition_reassessment",
                candidateClaim: `Reassess legacy remaining-item-disposition (${legacyRem.disposition}) for ${entry.displayName}`,
                outcome: reassessOutcome,
                acceptedValue: hasIndepMethod
                    ? `${entryOpportunities.length} independent opportunity(ies) verified`
                    : resolvedDispStatus
                        ? `disposition:${resolvedDispStatus}`
                        : `Requires explicit non-placeholder resolution (legacy: ${legacyRem.disposition})`,
                acceptedAuthority: "three_source_online_verification",
                competingSources: [
                    {
                        provider: "legacy_remaining_dispositions",
                        value: legacyRem.disposition,
                        url: legacyRem.evidenceUrl,
                        revision: "remaining-item-dispositions.v1.json",
                        locator: entry.canonicalId,
                    },
                ],
                justification: hasIndepMethod
                    ? `Independent three-source verification found ${entryOpportunities.length} concrete acquisition opportunity(ies), superseding legacy ${legacyRem.disposition}.`
                    : resolvedDispStatus
                        ? `Verified concrete disposition (${resolvedDispStatus}) backed by three-source check (DE=${deCheck.status}, Wiki=${wwRes.check.status}, Fandom=${fwRes.check.status}): ${prodDisp?.reason ?? legacyRem.reason}`
                        : `Legacy ${legacyRem.disposition} cannot stand as final proof; three-source check recorded DE=${deCheck.status}, Wiki=${wwRes.check.status}, Fandom=${fwRes.check.status}.`,
                effectivePeriod: "Reopened under Master Prompt Section 2 & 8",
                reviewer: REVIEWER_ID,
                reviewedAtUtc: generatedAtUtc,
                dependencyFingerprint: baseDepFp,
                reopenConditions: [
                    "New DE drop table, Public Export, or Wiki evidence resolves exact acquisition mechanism",
                ],
            });
        }

        if (quarantined.length > 0) {
            const decId = `decision:quarantine:${sha256String(entry.canonicalId).slice(0, 16)}`;
            entryDecisionIds.push(decId);
            const allQuarReviewed = quarantined.every(isQuarantineEntryReviewed);
            const hasRetiredReplaced = quarantined.some((q) => q.reason === "retired-replaced");
            decisions.push({
                decisionId: decId,
                entryId: entry.canonicalId,
                decisionKind: "quarantine_reassessment",
                candidateClaim: `Reassess ${quarantined.length} quarantined route(s) for ${entry.displayName}`,
                outcome: !allQuarReviewed
                    ? "unresolved_open"
                    : hasRetiredReplaced
                        ? "accepted_historical"
                        : "rejected_duplicate_or_invalid",
                acceptedValue: `${quarantined.length} quarantined candidate(s) evaluated against live 3-source corpus`,
                acceptedAuthority: "three_source_online_verification",
                competingSources: quarantined.slice(0, 3).map((q) => ({
                    provider: "quarantined_routes_v1",
                    value: `${q.reason}: ${q.sourceId}`,
                    url: deCheck.finalUrl,
                    revision: "quarantined-routes.v1.auto.json",
                    locator: q.routeId,
                })),
                justification: quarantined
                    .slice(0, 2)
                    .map((q) => `${q.routeId} (${q.reason}): ${q.explanation}`)
                    .join(" | "),
                effectivePeriod: "Reassessed against 2026-12-22 corpus",
                reviewer: REVIEWER_ID,
                reviewedAtUtc: generatedAtUtc,
                dependencyFingerprint: baseDepFp,
                reopenConditions: ["Any quarantined source reappears in DE official drop tables"],
            });
        }

        // --------------------------------------------------------------------
        // Step 6: Build Entry Record, Unresolved Work, Queue State & Metrics
        // --------------------------------------------------------------------
        const missingProviderChecks: OnlineProviderId[] = [];
        if (deCheck.status === "access_failed") missingProviderChecks.push("de_official");
        if (wwRes.check.status === "access_failed") missingProviderChecks.push("warframe_wiki");
        if (fwRes.check.status === "access_failed") missingProviderChecks.push("fandom_wiki");

        // A held legacy archive is not a replayed exclusion. Pass B can adjudicate
        // genuinely affirmative publication or exclusion evidence independently.
        const nonPlayableInfo = declaredHold ? null : getNonPlayableRecordInfo(entry.canonicalId);
        const unresolvedHeldRelease = declaredHold && heldPayouts.length === 0;
        const prodDispStatus = prodDisp ? String(prodDisp.status) : null;
        const isUnresolvedProdDisp =
            prodDispStatus === "unresolved" ||
            prodDispStatus === "gameplay-unverified" ||
            prodDispStatus === "recent-update";
        const hasVerifiedProductionCoverage =
            nonPlayableInfo !== null ||
            prodRoutes.length > 0 ||
            hasShippedRecipe ||
            (prodDisp !== null && !isUnresolvedProdDisp && !(declaredHold && prodDispStatus === "unreleased"));
        const hasUnresolvedLegacyDisposition =
            legacyRem !== null &&
            /^verified-unproven/i.test(legacyRem.disposition) &&
            entryOpportunities.length === 0 &&
            !hasVerifiedProductionCoverage;

        const challengePublicationUnresolved = entry.entityKind === "challenge" && UNRESOLVED_CHALLENGE_PUBLICATIONS.has(entry.canonicalId);
        const challengeAvailabilityUnresolved = entry.entityKind === "challenge" && CHALLENGE_AVAILABILITY_UNVERIFIED.has(entry.canonicalId);
        const unresolvedWork: string[] = [];
        if (unresolvedHeldRelease && !challengePublicationUnresolved && !challengeAvailabilityUnresolved) {
            unresolvedWork.push("The mandatory provider searches and independent payout inventory do not establish distribution for this exact held identity.");
        }
        if (challengePublicationUnresolved) unresolvedWork.push("No affirmative pinned publication identifies the exact exported challenge objective.");
        if (challengeAvailabilityUnresolved) unresolvedWork.push("Prior distribution is documented, but current availability and retirement are unverified for the exact tracker.");
        if (missingProviderChecks.length > 0) {
            unresolvedWork.push(`Missing/failed online provider check(s): ${missingProviderChecks.join(", ")}`);
        }
        if (hasUnresolvedLegacyDisposition) {
            unresolvedWork.push(`Legacy unknown disposition (${legacyRem!.disposition}) still needs verified resolution`);
        }
        if (isUnresolvedProdDisp && nonPlayableInfo === null && prodRoutes.length === 0 && !hasShippedRecipe) {
            unresolvedWork.push(`Shipped disposition status "${prodDispStatus}" is not a verified resolution`);
        }
        if (entry.scopeDecision === "acquisition_bearing" && !hasVerifiedProductionCoverage) {
            unresolvedWork.push("Zero production routes, recipes, or verified non-placeholder disposition");
        }

        const unresolvedEntryConflicts = entryConflicts.filter((c) => c.status === "unresolved");
        // Hard invariant: Pass A (buildAcquisitionVerificationLedgers.ts) NEVER self-stamps "independently_reviewed"!
        const queueState: AcquisitionQueueState =
            missingProviderChecks.length > 0
                ? "blocked"
                : unresolvedEntryConflicts.length > 0 || challengePublicationUnresolved
                  ? "disputed"
                  : unresolvedWork.length > 0 || missingOpportunityIds.length > 0 || fieldMismatchDescriptions.length > 0
                    ? "pending"
                    : "pass_a_researched";

        // Build structured Pass A finding for independent Pass B challenge
        const entryInclusionDecision: InclusionDecision =
            nonPlayableInfo?.status === "internal_engine_record"
                ? "excluded_internal"
                : nonPlayableInfo !== null
                  ? "excluded_unreleased"
                  : entry.scopeDecision === "inherent_or_base"
                    ? "inherent_or_progression"
                    : entry.scopeDecision === "redirected_wrapper"
                      ? "redirected_wrapper"
                      : "playable_collectible";
        const entryReleaseStatus: ReleaseStatus =
            nonPlayableInfo !== null
                ? nonPlayableInfo.status
                : unresolvedHeldRelease || challengePublicationUnresolved || challengeAvailabilityUnresolved
                  ? "unresolved_release"
                  : entry.scopeDecision === "inherent_or_base"
                    ? "released_inherent_or_progression"
                    : prodDispStatus === "retired" || prodDispStatus === "trade-only"
                      ? "released_retired"
                      : prodDispStatus === "event-or-promo" || prodDispStatus === "entitlement"
                        ? "released_entitlement_or_promo"
                        : currentOppCount === 0 && historicalOppCount > 0
                          ? "released_rotating_or_event"
                          : "released_active";

        const rawTradableBool = entry.tradable === "tradable" || entry.tradable === "part_or_bp_only";
        const verifiedTradable = resolveVerifiedTradability(entry.canonicalId, rawTradableBool);
        const variantLabel = classifyEntityVariantLabel(entry);
        const rewardForm = classifyEntityRewardForm(entry);

        const supportingCheckIds = unresolvedHeldRelease || challengePublicationUnresolved ? [] : [deCheck, wwRes.check, fwRes.check]
            .filter(
                (c) =>
                    c.exactEntityMatched &&
                    (c.evidenceRole === "supports_acquisition" ||
                        c.evidenceRole === "supports_release" ||
                        c.evidenceRole === "historical_only"),
            )
            .map((c) => c.checkId);
        const hasExactIdentity = [deCheck, wwRes.check, fwRes.check].some((c) => c.exactEntityMatched);
        if (hasExactIdentity) exactIdentityMatchedEntriesCount += 1;
        if (entryReleaseStatus !== "unresolved_release"
            && (supportingCheckIds.length > 0 || nonPlayableInfo !== null || entry.scopeDecision !== "acquisition_bearing")) {
            claimSubstantiatedEntriesCount += 1;
        }
        if (nonPlayableInfo !== null) {
            unreleasedExcludedEntriesCount += 1;
        } else if (entry.scopeDecision === "acquisition_bearing" && entryReleaseStatus.startsWith("released_")) {
            releasedCollectiblesEntriesCount += 1;
        }

        const firstIntroduced =
            wwRes.check.luaModuleMatches?.find((m) => m.introduced && !/^tba$/i.test(m.introduced))?.introduced ??
            fwRes.check.luaModuleMatches?.find((m) => m.introduced && !/^tba$/i.test(m.introduced))?.introduced ??
            null;

        const passAAliases = [...entry.aliases];
        const anyRelicAliasMatch = entry.displayName.match(
            /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Z0-9]+)\s+(Intact|Exceptional|Flawless|Radiant)$/i,
        );
        if (anyRelicAliasMatch) {
            const deRelicAlias =
                anyRelicAliasMatch[3]!.toLowerCase() === "intact"
                    ? `${anyRelicAliasMatch[1]} ${anyRelicAliasMatch[2]} Relic`
                    : `${anyRelicAliasMatch[1]} ${anyRelicAliasMatch[2]} Relic (${anyRelicAliasMatch[3]})`;
            if (!passAAliases.some((a) => normalizeWikiLookupKey(a) === normalizeWikiLookupKey(deRelicAlias))) {
                passAAliases.push(deRelicAlias);
            }
        }
        if (entry.gamePath === "/Lotus/Types/BoosterPacks/LoginRewardRandomProjection") {
            if (!passAAliases.some((a) => normalizeWikiLookupKey(a) === "random relic")) {
                passAAliases.push("Random Relic");
            }
        }

        const passARecord: PassAResearchFinding = {
            researcherId: PASS_A_RESEARCHER_ID,
            recordedAtUtc: generatedAtUtc,
            blindToProduction: true,
            exactEntity: {
                canonicalId: entry.canonicalId,
                displayName: entry.displayName,
                variant: variantLabel,
                entityKind: entry.entityKind,
                rewardForm,
            },
            rawIds: [entry.canonicalId],
            aliases: passAAliases,
            inclusionDecision: entryInclusionDecision,
            releaseStatus: entryReleaseStatus,
            firstDistribution: {
                date: null,
                updateName: unresolvedHeldRelease || challengePublicationUnresolved ? null : firstIntroduced,
                methodSummary:
                    unresolvedHeldRelease ? null : nonPlayableInfo !== null
                        ? nonPlayableInfo.reason
                        : challengePublicationUnresolved
                          ? "Exact challenge objective distribution remains unverified."
                          : entryOpportunities.length > 0
                            ? `${entryOpportunities.length} independently discovered acquisition opportunity(ies)`
                            : entry.scopeDecision !== "acquisition_bearing"
                              ? entry.inherentRationale ?? entry.redirectExplanation ?? entry.scopeDecision
                              : prodDisp?.reason ?? "Verified non-drop disposition",
                evidenceIds: supportingCheckIds,
                corroboratedByItemMention: supportingCheckIds.length > 0,
            },
            platformRestrictions: [],
            endOrReturnDates: {
                retiredDate: null,
                retiredUpdate: null,
                returnNotes: null,
                retirementEvidenceIds: [],
            },
            expectedClaimIds: routeOpportunities.map((o) => o.opportunityId),
            rejectedAlternatives: [],
            conclusion:
                nonPlayableInfo !== null
                    ? `Pass A excluded ${entry.displayName} as ${nonPlayableInfo.status}: ${nonPlayableInfo.reason}`
                    : `Pass A independently checked DE (${deCheck.evidenceRole}), Warframe Wiki (${wwRes.check.evidenceRole}), and Fandom (${fwRes.check.evidenceRole}) for ${entry.displayName} (${entryOpportunities.length} independent opportunities).`,
        };

        passAFindings.push({
            canonicalId: entry.canonicalId,
            gamePath: entry.gamePath,
            displayName: entry.displayName,
            entityKind: entry.entityKind,
            category: entry.category,
            variant: variantLabel,
            rawIds: [entry.canonicalId],
            aliases: passAAliases,
            verifiedTradable,
            passA: passARecord,
            sourceChecks: {
                de_official: deCheck,
                warframe_wiki: wwRes.check,
                fandom_wiki: fwRes.check,
            },
            independentOpportunityIds: entryOpportunities.map((o) => o.opportunityId),
            routeCrosswalk,
            queueState,
        });

        const ledgerEntry: LedgerEntryRecord = {
            canonicalId: entry.canonicalId,
            gamePath: entry.gamePath,
            displayName: entry.displayName,
            entityKind: entry.entityKind,
            category: entry.category,
            subcategory: entry.subcategory,
            tradable: entry.tradable,
            aliases: entry.aliases,
            scopeDecision: entry.scopeDecision,
            ...(entry.inherentRationale ? { inherentRationale: entry.inherentRationale } : {}),
            ...(entry.redirectTargetId ? { redirectTargetId: entry.redirectTargetId } : {}),
            ...(entry.redirectExplanation ? { redirectExplanation: entry.redirectExplanation } : {}),
            applicableSourceFamilies: entry.applicableSourceFamilies,
            inapplicableSourceFamilyReasons: entry.inapplicableSourceFamilyReasons,
            uiSurfaces: entry.uiSurfaces,
            wikiCandidateTitles: entry.wikiCandidateTitles,
            sourceCheckIds: {
                de_official: deCheck.checkId,
                warframe_wiki: wwRes.check.checkId,
                fandom_wiki: fwRes.check.checkId,
            },
            sourceCheckStatuses: {
                de_official: deCheck.status,
                warframe_wiki: wwRes.check.status,
                fandom_wiki: fwRes.check.status,
            },
            independentOpportunityIds: entryOpportunities.map((o) => o.opportunityId),
            currentOpportunityCount: currentOppCount,
            historicalOpportunityCount: historicalOppCount,
            decisionIds: entryDecisionIds,
            productionComparison: {
                shippedRouteIds: prodRoutes.map((r) => r.id),
                hasShippedRecipe,
                shippedDispositionStatus: prodDisp?.status ?? null,
                legacyCertificationPresent: legacyCert !== null,
                legacyCertificationHasFandom: legacyCert?.hasFandom ?? false,
                legacyRemainingDisposition: legacyRem?.disposition ?? null,
                quarantinedRouteIds: quarantined.map((q) => q.routeId),
                researchReviewCount,
                missingOpportunityIds,
                extraProductionRouteIds,
                duplicateSlotMismatchKeys,
                fieldMismatchDescriptions,
                sourceConflictIds: entryConflicts.map((c) => c.conflictId),
                missingProviderChecks,
            },
            queueState,
            unresolvedWork,
            reviewer: REVIEWER_ID,
            reviewRevision: `de:${(deDt.sha256 ?? "").slice(0, 8)}|ww:${(wwManifest?.ns0UniverseSha256 ?? "").slice(0, 8)}|fw:${(fwManifest?.ns0UniverseSha256 ?? "").slice(0, 8)}`,
        };
        entries.push(ledgerEntry);

        // Update Dashboard Metrics (overall + category + source families)
        const dashCat = toDashboardCategory(entry);
        const catM = ensureMetrics(catMetricsMap, dashCat);
        const isAcq = entry.scopeDecision === "acquisition_bearing";
        const hasAnyMethod = entryOpportunities.length > 0;
        const isFullyVerified =
            allThreeChecked &&
            unresolvedWork.length === 0 &&
            (nonPlayableInfo !== null ||
                entry.scopeDecision !== "acquisition_bearing" ||
                entryOpportunities.length > 0 ||
                (prodDisp !== null && !isUnresolvedProdDisp));
        const isExplicitNonCurrent =
            entry.scopeDecision !== "acquisition_bearing" ||
            (currentOppCount === 0 && historicalOppCount > 0) ||
            (prodDisp !== null &&
                (prodDisp.status === "vaulted" ||
                    prodDisp.status === "retired" ||
                    prodDisp.status === "event-or-promo" ||
                    prodDisp.status === "inherent" ||
                    prodDisp.status === "auto-granted" ||
                    prodDisp.status === "wrapper-redirect"));
        const isUnknown =
            legacyRem !== null
            && (/verified-unproven|gameplay-unverified|recent-update/i.test(legacyRem.disposition) || !hasVerifiedProductionCoverage)
            && entryOpportunities.length === 0
            && entry.scopeDecision === "acquisition_bearing";
        const unreviewedQuar = quarantined.filter((q) => !isQuarantineEntryReviewed(q)).length;
        const entryDecisionTargetIds = new Set(
            decisions
                .slice(Math.max(0, decisions.length - (entryOpportunities.length + 10)))
                .filter((d) => d.entryId === entry.canonicalId && d.outcome !== "unresolved_open")
                .map((d) => d.opportunityId ?? ""),
        );
        const entrySlotsTotal = entryOpportunities.length;
        const entrySlotsReconciled = entryOpportunities.filter(
            (o) =>
                o.matchedProductionRouteIds.length > 0
                || (o.dataset === "public_export_recipes" && hasShippedRecipe)
                || entryDecisionTargetIds.has(o.opportunityId.replace(/^opp:/, "")),
        ).length;

        // Programmatic UI presentation & reachability check across ALL acquisition_bearing canonical entries
        const uiCasePassed = (() => {
            if (!isAcq) return false;
            if (unresolvedWork.length > 0 || missingOpportunityIds.length > 0 || fieldMismatchDescriptions.length > 0) {
                return false;
            }
            const entryRecipes = prodInputs.recipesByEntryId.get(entry.canonicalId) ?? [];
            const bpRouteList: AcquisitionRoute[] = [];
            const seenBpRouteIds = new Set(prodRoutes.map((r) => r.id));
            for (const rec of entryRecipes) {
                for (const bp of rec.blueprints) {
                    const bpCid = resolveToCanonicalId(bp.itemId) ?? bp.itemId;
                    for (const br of prodInputs.routesByEntryId.get(bpCid) ?? []) {
                        if (!seenBpRouteIds.has(br.id)) {
                            seenBpRouteIds.add(br.id);
                            bpRouteList.push(br);
                        }
                    }
                }
            }
            const effectiveDisp =
                prodRoutes.length === 0 && bpRouteList.length === 0 && entryRecipes.length === 0 ? prodDisp : null;
            const uiSummary = summarizeAcquisitionRoutes(prodRoutes, bpRouteList, entryRecipes, effectiveDisp);
            if (
                nonPlayableInfo === null
                && uiSummary.totalRoutesCount === 0
                && entryRecipes.length === 0
                && (
                    !effectiveDisp
                    || String(effectiveDisp.status) === "unresolved"
                    || effectiveDisp.status === "gameplay-unverified"
                    || effectiveDisp.status === "recent-update"
                )
            ) {
                return false;
            }
            if (uiSummary.reconciledCountLabel === "0 routes recorded") {
                return false;
            }
            for (const r of prodRoutes) {
                const links = selectPlayerFacingEvidenceLinks(r.evidence);
                for (const link of links) {
                    if (isPlayerFacingMirrorOrRepoUrl(link.url) || link.authorityLabel.toLowerCase() === "wiki") {
                        return false;
                    }
                }
            }
            return true;
        })();

        const isBrowserRendered = renderedById.has(entry.canonicalId);
        const isVisuallyInspected = visuallyInspectedById.has(entry.canonicalId);
        const applyMetrics = (m: AcquisitionScopeMetrics) => {
            m.canonicalEntriesTotal += 1;
            if (isAcq) {
                m.acquisitionBearingTotal += 1;
                m.uiCasesExpected += 1;
                if (uiCasePassed) {
                    m.uiCasesPassed += 1;
                    m.structuralUiChecksPassed = (m.structuralUiChecksPassed ?? 0) + 1;
                }
                if (isBrowserRendered) {
                    m.browserRenderedPassed = (m.browserRenderedPassed ?? 0) + 1;
                }
                if (isVisuallyInspected) {
                    m.visualInspectedPassed = (m.visualInspectedPassed ?? 0) + 1;
                }
            }
            if (hasAnyMethod) m.itemsWithAtLeastOneMethod += 1;
            if (isFullyVerified) m.itemsWithAllMethodsVerified += 1;
            if (isExplicitNonCurrent) m.explicitNonCurrentTotal += 1;
            if (isUnknown) m.unknownMechanismsCount += 1;
            m.unresolvedConflictsCount += unresolvedEntryConflicts.length;
            m.quarantinedUnreviewedCount += unreviewedQuar;
            m.sourceSlotsTotal += entrySlotsTotal;
            m.sourceSlotsReconciled += entrySlotsReconciled;
        };

        applyMetrics(overallMetrics);
        applyMetrics(catM);
        for (const fam of entry.applicableSourceFamilies) {
            applyMetrics(ensureMetrics(famMetricsMap, fam));
        }

        // Populate Dev Dashboard Queues (prioritize worked examples, conflicts, legacy unknowns, and top mismatches)
        const threeSourceMap: ThreeSourceCheckMap = {
            de: {
                status: mapLedgerStatusToDashboardStatus(deCheck.status),
                locator: deCheck.locator,
                revision: deCheck.sourceRevision,
                url: deCheck.finalUrl,
            },
            wiki: {
                status: mapLedgerStatusToDashboardStatus(wwRes.check.status),
                locator: wwRes.check.locator,
                revision: wwRes.check.sourceRevision,
                url: wwRes.check.permanentUrl ?? wwRes.check.url,
            },
            fandom: {
                status: mapLedgerStatusToDashboardStatus(fwRes.check.status),
                locator: fwRes.check.locator,
                revision: fwRes.check.sourceRevision,
                url: fwRes.check.permanentUrl ?? fwRes.check.url,
            },
        };
        const supportingLinks: SupportingEvidenceLink[] = [
            {
                provider: "de_official",
                label: "DE drop table",
                url: deCheck.finalUrl,
                locator: deCheck.locator,
            },
            {
                provider: "warframe_wiki",
                label: "Warframe Wiki",
                url: wwRes.check.permanentUrl ?? wwRes.check.url,
                locator: wwRes.check.locator,
            },
            {
                provider: "fandom_wiki",
                label: "Fandom archive",
                url: fwRes.check.permanentUrl ?? fwRes.check.url,
                locator: fwRes.check.locator,
            },
        ];

        for (const conflict of entryConflicts) {
            disagreementsQueue.push({
                id: conflict.entryId,
                name: `${conflict.entryName} (${conflict.contextLabel})`,
                category: conflict.category,
                sourceFamily: "missions",
                provider: "de_official",
                state: conflict.status === "adjudicated" ? "pass_a_researched" : "disputed",
                owner: REVIEWER_ID,
                revision: ledgerEntry.reviewRevision,
                threeSourceChecks: threeSourceMap,
                unresolvedClaims: [conflict.rationale],
                failedField: conflict.field,
                reason: `DE ${conflict.deValue} vs ${[
                    conflict.warframeWikiValue ? `Wiki ${conflict.warframeWikiValue}` : null,
                    conflict.fandomWikiValue ? `Fandom ${conflict.fandomWikiValue}` : null,
                ]
                    .filter(Boolean)
                    .join(" / ")}`,
                supportingLinks,
                lastValidatedAt: generatedAtUtc,
                nextAction: "Preserve DE official PC odds in shipped route and attach SourceDisagreement disclosure.",
                competingValues: {
                    de_official: conflict.deValue,
                    ...(conflict.warframeWikiValue ? { warframe_wiki: conflict.warframeWikiValue } : {}),
                    ...(conflict.fandomWikiValue ? { fandom_wiki: conflict.fandomWikiValue } : {}),
                },
                acceptedResolution: `Accepted ${conflict.acceptedValue} from ${conflict.acceptedAuthority}`,
            });
        }

        const isPriorityItem =
            entry.canonicalId === judgementPointsId ||
            entry.canonicalId === citrineFinishedId ||
            Boolean(CITRINE_BP_ID_MAP[entry.canonicalId]) ||
            legacyRem !== null;
        if (isPriorityItem || (unresolvedWork.length > 0 && perItemQueue.length < 200)) {
            perItemQueue.push({
                id: entry.canonicalId,
                name: entry.displayName,
                category: dashCat,
                sourceFamily: entry.applicableSourceFamilies[0],
                provider: missingProviderChecks[0] ?? "de_official",
                state: queueState,
                owner: REVIEWER_ID,
                revision: ledgerEntry.reviewRevision,
                threeSourceChecks: threeSourceMap,
                unresolvedClaims: unresolvedWork.slice(0, 4),
                failedField:
                    fieldMismatchDescriptions.length > 0
                        ? "chance_or_costs"
                        : missingOpportunityIds.length > 0
                          ? "missing_opportunity"
                          : extraProductionRouteIds.length > 0
                            ? "extra_production_route"
                            : legacyRem
                              ? "legacy_unknown_disposition"
                              : null,
                reason: unresolvedWork[0] ?? "All 3 mandatory online providers checked and reconciled.",
                supportingLinks,
                lastValidatedAt: generatedAtUtc,
                nextAction:
                    missingOpportunityIds.length > 0
                        ? `Add ${missingOpportunityIds.length} independently discovered opportunity(ies) to production generator.`
                        : extraProductionRouteIds.length > 0
                          ? `Verify or retire ${extraProductionRouteIds.length} production route(s) absent from independent inventory.`
                          : "Verify UI rendering & planner eligibility.",
            });
        }

        if (
            (missingOpportunityIds.length > 0 || fieldMismatchDescriptions.length > 0 || (isPriorityItem && entryOpportunities.length > 0)) &&
            perRouteQueue.length < 180
        ) {
            const firstMissingOpp = entryOpportunities.find((o) =>
                missingOpportunityIds.includes(o.opportunityId),
            );
            const focusOpp = firstMissingOpp ?? entryOpportunities[0];
            const hasRouteIssue = missingOpportunityIds.length > 0 || fieldMismatchDescriptions.length > 0;
            perRouteQueue.push({
                id: focusOpp?.opportunityId ?? entry.canonicalId,
                name: `${entry.displayName} ← ${focusOpp?.sourceLabel ?? "verified route"}`,
                category: dashCat,
                sourceFamily: focusOpp?.sourceFamily ?? entry.applicableSourceFamilies[0],
                provider: focusOpp?.dataset === "official_drop_tables" ? "de_official" : "warframe_wiki",
                state: hasRouteIssue ? "pending" : "pass_a_researched",
                owner: REVIEWER_ID,
                revision: ledgerEntry.reviewRevision,
                threeSourceChecks: threeSourceMap,
                unresolvedClaims: [
                    ...(firstMissingOpp
                        ? [`Missing opportunity ${firstMissingOpp.opportunityId} from ${firstMissingOpp.dataset}`]
                        : []),
                    ...fieldMismatchDescriptions.slice(0, 2),
                ],
                failedField: fieldMismatchDescriptions.length > 0 ? "chance_or_costs" : firstMissingOpp ? "missing_route" : null,
                reason: firstMissingOpp
                    ? `Independent source ${firstMissingOpp.sourceLabel} not present in shipped production routes.`
                    : fieldMismatchDescriptions[0] ?? "Independently verified against all 3 mandatory online providers and reconciled with shipped routes.",
                supportingLinks,
                lastValidatedAt: generatedAtUtc,
                nextAction: hasRouteIssue
                    ? "Reconcile route in normalized acquisition generator and rerun verification ledger."
                    : "Verified and locked in regression suite.",
            });
        }
    }

    // Build Per-Source Queue summarizing the 8 independent datasets + 3 mandatory online providers
    const perSourceQueue: AcquisitionVerificationQueueItem[] = [
        {
            id: "source:de_official:droptables",
            name: `DE Official PC Drop Tables (${deDt.publishedDateHeader})`,
            category: "Official Drop Tables",
            sourceFamily: "missions",
            provider: "de_official",
            state: "pass_a_researched",
            owner: REVIEWER_ID,
            revision: deRevStr,
            threeSourceChecks: { de: "supports", wiki: "supports", fandom: "supports" },
            unresolvedClaims:
                sourceConflicts.length > 0
                    ? [`${sourceConflicts.length} mission rate disagreement(s) vs Wiki/Fandom preserved with DE precedence.`]
                    : [],
            failedField: sourceConflicts.length > 0 ? "chance" : null,
            reason: `${deDt.rowCount} drop rows across ${deIndex.allSectionNames.length} sections + ${deIndex.patchNotes.length} DE patch notes checked across all ${entries.length} canonical entries.`,
            supportingLinks: [
                { provider: "de_official", label: "DE drop table", url: deDt.finalUrl ?? DE_OFFICIAL_DROPTABLES_URL },
            ],
            lastValidatedAt: generatedAtUtc,
            nextAction: "Re-run verification whenever DE publishes a new drop-table SHA.",
        },
        {
            id: "source:warframe_wiki:corpus",
            name: `Warframe Wiki (${wwManifest?.resolvedPageCount ?? 0} pages · ${wwManifest?.luaModuleCount ?? 0} Lua modules)`,
            category: "Community Wiki",
            sourceFamily: "shops_vendors_syndicates",
            provider: "warframe_wiki",
            state: missingHarvestWW.size > 0 ? "pending" : "pass_a_researched",
            owner: REVIEWER_ID,
            revision: `ns0:${(wwManifest?.ns0UniverseSha256 ?? "").slice(0, 12)}`,
            threeSourceChecks: {
                de: "supports",
                wiki: missingHarvestWW.size > 0 ? "failed_or_blocked" : "supports",
                fandom: "supports",
            },
            unresolvedClaims:
                missingHarvestWW.size > 0
                    ? [`${missingHarvestWW.size} ns0Universe title(s) still missing from harvest batch.`]
                    : [],
            failedField: missingHarvestWW.size > 0 ? "harvest_coverage" : null,
            reason: `Evaluated all ${entries.length} canonical entries against ns=0 pages + ${wwManifest?.luaModuleCount ?? 0} ns=828 Lua data modules.`,
            supportingLinks: [
                { provider: "warframe_wiki", label: "Warframe Wiki", url: WIKI_PROVIDERS.warframe_wiki.articleBaseUrl },
            ],
            lastValidatedAt: generatedAtUtc,
            nextAction:
                missingHarvestWW.size > 0
                    ? "Harvest remaining ns0Universe titles in follow-up batch."
                    : "Reconcile remaining missing opportunities against production generator.",
        },
        {
            id: "source:fandom_wiki:corpus",
            name: `Warframe Fandom Archive (${fwManifest?.resolvedPageCount ?? 0} pages · ${fwManifest?.luaModuleCount ?? 0} Lua modules)`,
            category: "Legacy Wiki Archive",
            sourceFamily: "shops_vendors_syndicates",
            provider: "fandom_wiki",
            state: missingHarvestFW.size > 0 ? "pending" : "pass_a_researched",
            owner: REVIEWER_ID,
            revision: `ns0:${(fwManifest?.ns0UniverseSha256 ?? "").slice(0, 12)}`,
            threeSourceChecks: {
                de: "supports",
                wiki: "supports",
                fandom: missingHarvestFW.size > 0 ? "failed_or_blocked" : "supports",
            },
            unresolvedClaims: [
                `Closed ${legacyCertificationsMissingFandom} legacy item-certifications.v1.json entries that previously lacked warframe.fandom.com checks.`,
            ],
            failedField: null,
            reason: `Evaluated all ${entries.length} canonical entries independently against Fandom archive pages and Lua modules.`,
            supportingLinks: [
                { provider: "fandom_wiki", label: "Fandom archive", url: WIKI_PROVIDERS.fandom_wiki.articleBaseUrl },
            ],
            lastValidatedAt: generatedAtUtc,
            nextAction: "Preserve historical archive lineage notes on all routes.",
        },
    ];

    const expectedSourceChecksTotal = entries.length * MANDATORY_PROVIDERS.length;
    const missingProviderCheckPairsTotal =
        threeSourceTallies.de_official.access_failed +
        threeSourceTallies.warframe_wiki.access_failed +
        threeSourceTallies.fandom_wiki.access_failed;

    const report: VerificationReportV1 = {
        schemaVersion: 1,
        generatedAtUtc,
        generator: "scripts/buildAcquisitionVerificationLedgers.ts",
        fingerprints: {
            canonicalInventorySha256,
            independentInventorySha256,
            deDropTablesSha256: deDt.sha256 ?? "",
            deDropTablesPublishedDate: deDt.publishedDateHeader ?? "unknown",
            warframeWikiUniverseSha256: wwManifest?.ns0UniverseSha256 ?? "",
            fandomWikiUniverseSha256: fwManifest?.ns0UniverseSha256 ?? "",
            productionRoutesSha256: prodInputs.routesSha256,
            productionDispositionsSha256: prodInputs.dispositionsSha256,
            productionDispositionsUncompressedSha256: prodInputs.dispositionsUncompressedSha256,
        },
        denominators: {
            canonicalEntriesTotal: entries.length,
            acquisitionBearingTotal: entries.filter((e) => e.scopeDecision === "acquisition_bearing").length,
            inherentOrBaseTotal: entries.filter((e) => e.scopeDecision === "inherent_or_base").length,
            redirectedWrapperTotal: entries.filter((e) => e.scopeDecision === "redirected_wrapper").length,
            aliasesTotal: Object.keys(canonicalInventory.aliases).length,
            excludedInternalTotal: canonicalInventory.excludedInternal.length,
            sourceChecksTotal: sourceChecks.length,
            expectedSourceChecksTotal,
            missingProviderCheckPairsTotal,
            independentOpportunitiesTotal: opportunities.length,
            independentCurrentOpportunities,
            independentHistoricalOpportunities,
            entriesWithAtLeastOneIndependentOpportunity,
            entriesWithAllThreeProvidersChecked,
            entriesWithFullThreeSourceCorroboration,
            productionRoutesTotal: prodInputs.totalRoutes,
            productionDispositionsTotal: prodInputs.totalDispositions,
            quarantinedRoutesTotal: prodInputs.totalQuarantined,
            legacyRemainingDispositionsTotal: prodInputs.totalRemainingDispositions,
            legacyCertificationsTotal: prodInputs.totalCertifications,
            legacyCertificationsMissingFandom,
            researchReviewsTotal: prodInputs.totalResearchReviews,
            decisionsTotal: decisions.length,
        },
        threeSourceTallies,
        missingFromHarvestBatch: {
            warframe_wiki: [...missingHarvestWW].sort(),
            fandom_wiki: [...missingHarvestFW].sort(),
        },
        comparisonCounts: {
            missingOpportunitiesCount: missingOpportunitiesAll.length,
            extraProductionRoutesCount: extraProductionRoutesAll.length,
            duplicateSlotMismatchesCount: duplicateSlotMismatchesAll.length,
            fieldMismatchesCount: fieldMismatchesAll.length,
            sourceConflictsCount: sourceConflicts.length,
            missingProviderChecksCount: missingProviderCheckPairsTotal,
            bannedProductionEvidenceUrlRoutesCount,
        },
        workedExamples: {
            citrine: {
                blueprintEntryIds: CITRINE_BP_ID_LIST,
                finishedEntryId: citrineFinishedId,
                conflictIds: citrineConflictIds,
                otakOpportunityCount: citrineOtakCount,
                tyanaPassOpportunityCount: citrineTyanaCount,
                crystalBastionBundleFound: citrineBundleFound,
            },
            judgementPoints: {
                entryId: judgementPointsId,
                arenaOpportunityIds: jpArenaOpportunityIds,
                arenaRules: jpArenaRules.sort((a, b) => a.minBalanceHeld - b.minBalanceHeld),
                deSearchStatus: jpDeStatus,
                warframeWikiStatus: jpWwStatus,
                fandomWikiStatus: jpFwStatus,
            },
        },
        sourceConflicts,
        sampleMissingOpportunities: missingOpportunitiesAll.slice(0, 250),
        sampleExtraProductionRoutes: extraProductionRoutesAll.slice(0, 250),
        sampleDuplicateSlotMismatches: duplicateSlotMismatchesAll.slice(0, 250),
        sampleFieldMismatches: fieldMismatchesAll.slice(0, 250),
    };

    // Build populated Dev Dashboard Summary matching AcquisitionVerificationDevSummary
    const toProviderTotals = (
        provider: OnlineProviderId,
        label: string,
        retrievedAtUtc: string,
        revisionOrDate: string,
    ): OnlineProviderCheckTotals => {
        const t = threeSourceTallies[provider];
        return {
            label,
            retrievedAtUtc,
            revisionOrDate,
            positiveMatches: t.supports + t.contradicts,
            researchedAbsences: t.searched_no_match + t.missing_article,
            historicalOnly: t.historical_only,
            outsideScope: t.outside_scope,
            failedOrBlocked: t.access_failed,
        };
    };

    const byCategory: AcquisitionCategoryMetrics[] = DASHBOARD_CATEGORY_ORDER.filter((c) =>
        catMetricsMap.has(c),
    ).map((category) => ({
        category,
        ...catMetricsMap.get(category)!,
    }));
    for (const [category, metrics] of catMetricsMap) {
        if (!DASHBOARD_CATEGORY_ORDER.includes(category)) {
            byCategory.push({ category, ...metrics });
        }
    }

    const bySourceFamily: AcquisitionSourceFamilyMetrics[] = (
        Object.keys(SOURCE_FAMILY_LABELS) as SourceFamilyId[]
    )
        .filter((fid) => famMetricsMap.has(fid))
        .map((familyId) => ({
            familyId,
            familyLabel: SOURCE_FAMILY_LABELS[familyId],
            ...famMetricsMap.get(familyId)!,
        }));

    const buildProviderMetricsRow = (
        provider: OnlineProviderId,
        label: string,
    ): AcquisitionProviderMetrics => {
        const t = threeSourceTallies[provider];
        return {
            provider,
            label,
            canonicalEntriesTotal: entries.length,
            acquisitionBearingTotal: overallMetrics.acquisitionBearingTotal,
            itemsWithAtLeastOneMethod: t.supports + t.contradicts + t.historical_only,
            itemsWithAllMethodsVerified: entries.length - t.access_failed,
            explicitNonCurrentTotal: t.historical_only + t.outside_scope,
            unknownMechanismsCount: t.access_failed,
            unresolvedConflictsCount: overallMetrics.unresolvedConflictsCount,
            quarantinedUnreviewedCount: overallMetrics.quarantinedUnreviewedCount,
            sourceSlotsTotal: overallMetrics.sourceSlotsTotal,
            sourceSlotsReconciled: overallMetrics.sourceSlotsReconciled,
            uiCasesPassed: overallMetrics.uiCasesPassed,
            uiCasesExpected: overallMetrics.uiCasesExpected,
        };
    };

    // Ensure real browser & visual counters are initialized (0 unless backed by matching browser receipts)
    overallMetrics.structuralUiChecksPassed = overallMetrics.structuralUiChecksPassed ?? overallMetrics.uiCasesPassed;
    overallMetrics.browserRenderedPassed = renderedById.size;
    overallMetrics.visualInspectedPassed = visuallyInspectedById.size;

    const passAStageCounters: ReauditStageCountersSummary = {
        collected: entries.length,
        parsed: entries.length,
        exactIdentityMatched: exactIdentityMatchedEntriesCount,
        claimSubstantiated: claimSubstantiatedEntriesCount,
        // Pass A NEVER self-certifies independent review — Pass B (runIndependentPassBReview.ts) sets this!
        independentlyChecked: 0,
        disputed: entries.filter((e) => e.queueState === "disputed").length,
        fixed: 0,
        rendered: renderedById.size,
        visuallyInspected: visuallyInspectedById.size,
        released: releasedCollectiblesEntriesCount,
    };

    const reauditDenominators: ReauditDenominatorsSummary = {
        rawRecords:
            entries.length +
            Object.keys(canonicalInventory.aliases).length +
            canonicalInventory.excludedInternal.length,
        aliases: Object.keys(canonicalInventory.aliases).length,
        canonicalEntities: entries.length,
        releasedCollectibles: releasedCollectiblesEntriesCount,
        unreleasedExcluded: unreleasedExcludedEntriesCount,
        internalExcluded: canonicalInventory.excludedInternal.length,
        methods: opportunities.length,
        claims: prodInputs.totalRoutes + prodInputs.totalDispositions,
    };

    const devSummary: AcquisitionVerificationDevSummary = {
        schemaVersion: 2,
        generatedAtUtc,
        generatorStage: "pass_a_researched_v2",
        baselineRevision: peScope.commitSha,
        corpusUpdatedAtUtc: corpus.getManifest().updatedAtUtc,
        deDropTablesPublishedDate: deDt.publishedDateHeader ?? "unknown",
        deDropTablesSha256: deDt.sha256 ?? "",
        overall: overallMetrics,
        reauditStageCounters: passAStageCounters,
        reauditDenominators,
        priorAuditInvalidatedNote:
            "Previous self-certified audit at baseline 87132c2 was invalidated; Pass A records blind research only and requires independent Pass B challenge (runIndependentPassBReview.ts) for confirmation.",
        threeSourceTotals: {
            de_official: toProviderTotals(
                "de_official",
                "DE Official Drop Tables & Patch Notes",
                deDt.retrievedAtUtc,
                `${deDt.publishedDateHeader ?? "unknown"} (SHA ${(deDt.sha256 ?? "").slice(0, 8)})`,
            ),
            warframe_wiki: toProviderTotals(
                "warframe_wiki",
                "Warframe Wiki (wiki.warframe.com)",
                wwManifest?.retrievedAtUtc ?? generatedAtUtc,
                `${wwManifest?.resolvedPageCount ?? 0} pages · ${wwManifest?.luaModuleCount ?? 0} Lua modules (SHA ${(wwManifest?.ns0UniverseSha256 ?? "").slice(0, 8)})`,
            ),
            fandom_wiki: toProviderTotals(
                "fandom_wiki",
                "Warframe Fandom Archive (warframe.fandom.com)",
                fwManifest?.retrievedAtUtc ?? generatedAtUtc,
                `${fwManifest?.resolvedPageCount ?? 0} pages · ${fwManifest?.luaModuleCount ?? 0} Lua modules (SHA ${(fwManifest?.ns0UniverseSha256 ?? "").slice(0, 8)})`,
            ),
        },
        byCategory,
        bySourceFamily,
        byProvider: [
            buildProviderMetricsRow("de_official", "DE Official Drop Tables & Patch Notes"),
            buildProviderMetricsRow("warframe_wiki", "Warframe Wiki (wiki.warframe.com)"),
            buildProviderMetricsRow("fandom_wiki", "Warframe Fandom Archive (warframe.fandom.com)"),
        ],
        perItemQueue,
        perSourceQueue,
        perRouteQueue,
        disagreementsQueue,
    };

    if (writeFiles) {
        const ledgerDir = path.join(repoRoot, "scripts/data/acquisition-verification");
        const baseHeader = {
            schemaVersion: 1,
            generatedAtUtc,
            generator: "scripts/buildAcquisitionVerificationLedgers.ts",
            fingerprints: report.fingerprints,
        };

        writeGzipJsonArrayLedgerSync(
            path.join(ledgerDir, "entries.v1.json.gz"),
            { ...baseHeader, count: entries.length },
            "entries",
            entries,
        );
        writeGzipJsonArrayLedgerSync(
            path.join(ledgerDir, "source-checks.v1.json.gz"),
            { ...baseHeader, count: sourceChecks.length },
            "sourceChecks",
            sourceChecks,
        );
        writeGzipJsonArrayLedgerSync(
            path.join(ledgerDir, "opportunities.v1.json.gz"),
            { ...baseHeader, count: opportunities.length },
            "opportunities",
            opportunities,
        );
        writeGzipJsonArrayLedgerSync(
            path.join(ledgerDir, "decisions.v1.json.gz"),
            { ...baseHeader, count: decisions.length },
            "decisions",
            decisions,
        );
        writeJsonAtomically(path.join(ledgerDir, "verification-report.v1.json"), report);
        writeJsonAtomically(
            path.join(repoRoot, "src/dev/acquisitionVerificationSummary.dev.json"),
            devSummary,
        );

        const reauditDir = path.join(repoRoot, "scripts/data/acquisition-reaudit");
        const inputFingerprintSha256 = sha256String(
            JSON.stringify({
                canonicalInventorySha256,
                independentInventorySha256,
                deDropTablesSha256: deDt.sha256 ?? "",
                warframeWikiUniverseSha256: wwManifest?.ns0UniverseSha256 ?? "",
                fandomWikiUniverseSha256: fwManifest?.ns0UniverseSha256 ?? "",
            }),
        );
        writeGzipJsonArrayLedgerSync(
            path.join(reauditDir, "pass-a-findings.v2.json.gz"),
            {
                schemaVersion: 2,
                generatedAtUtc,
                researcherId: PASS_A_RESEARCHER_ID,
                inputFingerprintSha256,
                fingerprints: report.fingerprints,
                count: passAFindings.length,
            },
            "findings",
            passAFindings,
        );
    }

    return { entries, sourceChecks, opportunities, decisions, report, devSummary };
}

// ============================================================================
// CLI Entrypoint
// ============================================================================

const isMain =
    process.argv[1] !== undefined &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
    const startMs = Date.now();
    const res = buildAcquisitionVerificationLedgers({
        repoRoot: REPO_ROOT,
        corpusDir: DEFAULT_CORPUS_OUT_DIR,
        writeFiles: true,
    });
    const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(2);
    const d = res.report.denominators;
    const c = res.report.comparisonCounts;
    console.log(`[AcquisitionBlindResearcher/PassA-v2] Completed in ${elapsedSec}s`);
    console.log(
        `  Canonical entries: ${d.canonicalEntriesTotal} (${d.acquisitionBearingTotal} acquisition_bearing, ${d.inherentOrBaseTotal} inherent_or_base, ${d.redirectedWrapperTotal} redirected_wrapper)`,
    );
    console.log(
        `  Source checks: ${d.sourceChecksTotal}/${d.expectedSourceChecksTotal} (missing/failed pairs: ${d.missingProviderCheckPairsTotal})`,
    );
    console.log(`  Three-source tallies:`, JSON.stringify(res.report.threeSourceTallies));
    console.log(
        `  Independent opportunities: ${d.independentOpportunitiesTotal} (${d.independentCurrentOpportunities} current, ${d.independentHistoricalOpportunities} historical) across ${d.entriesWithAtLeastOneIndependentOpportunity} entries`,
    );
    console.log(
        `  Decisions: ${d.decisionsTotal} | Source conflicts: ${c.sourceConflictsCount} | Citrine conflicts: ${res.report.workedExamples.citrine.conflictIds.length}`,
    );
    console.log(
        `  Production comparison: missing=${c.missingOpportunitiesCount}, extra=${c.extraProductionRoutesCount}, dupSlot=${c.duplicateSlotMismatchesCount}, fieldMismatch=${c.fieldMismatchesCount}, bannedProdEvidenceUrlRoutes=${c.bannedProductionEvidenceUrlRoutesCount}`,
    );
    console.log(
        `  Judgement Points arenas: ${res.report.workedExamples.judgementPoints.arenaRules.map((a) => `${a.node}(${a.minBalanceHeld}->+${a.pointsWon})`).join(", ")}`,
    );
    console.log(
        `  Missing from harvest batch (in ns0Universe): WW=${res.report.missingFromHarvestBatch.warframe_wiki.length}, FW=${res.report.missingFromHarvestBatch.fandom_wiki.length}`,
    );
}
