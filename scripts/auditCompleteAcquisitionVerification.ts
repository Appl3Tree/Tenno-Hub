import crypto from "node:crypto";
import fs from "node:fs";
import * as nodeModule from "node:module";
import path from "node:path";
import * as React from "react";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

import { getAcquisitionRoutesByCatalogId } from "../src/catalog/items/itemAcquisition";
import type { AcquisitionRouteList as AcquisitionRouteListType } from "../src/components/acquisition/AcquisitionRouteList";
import type { ItemAcquisitionMethodsBody as ItemAcquisitionMethodsBodyType } from "../src/components/acquisition/ItemAcquisitionMethods";
import {
    formatEvidenceAuthorityLabel,
    isPlayerFacingMirrorOrRepoUrl,
    selectPlayerFacingEvidenceLinks,
    summarizeAcquisitionRoutes,
} from "../src/components/acquisition/acquisitionPresentation";
import { dedupeAcquisitionRoutes, groupAcquisitionRoutes, groupRewardQuantityRoutes } from "../src/components/acquisition/groupAcquisitionRoutes";
import { loadItemAcquisitionMethodsData, type ItemAcquisitionMethodsData } from "../src/components/acquisition/itemAcquisitionMethodsLoader";
import { getRelicAvailabilityStatus, type RelicAvailabilityStatus } from "../src/domain/catalog/relicAvailability";
import {
    isNonPlayableCatalogRecord,
    resolveVerifiedTradability,
} from "../src/domain/catalog/unreleasedCatalogRecords";
import { getCatalogSearchEntries } from "../src/domain/search/globalSearch";
import type { ReauditReportV2 } from "./runIndependentPassBReview";
import { acquisitionBucketForId, acquisitionBucketPath } from "../src/domain/items/acquisitionRouteBuckets";
import type { ItemAcquisitionDisposition } from "../src/domain/items/itemAcquisitionDispositions";
import {
    AcquisitionRouteSchema,
    type AcquisitionRoute,
} from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import {
    buildSharedRequirementPlan,
    isActionableAcquisitionSource,
    type RequirementAcquisitionOption,
    type RequirementRecipe,
    type SharedRequirementInput,
    type SharedRequirementPlan,
} from "../src/domain/logic/sharedRequirementEngine";
import type { VaultTrader } from "../src/lib/worldStateCache";
import { isFreshTimedWorldStateEntry } from "../src/lib/worldStateFreshness";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(THIS_DIR, "..");

export const MANDATORY_ONLINE_PROVIDERS = ["de_official", "warframe_wiki", "fandom_wiki"] as const;
export type MandatoryOnlineProvider = (typeof MANDATORY_ONLINE_PROVIDERS)[number];

export type VerificationViolationSeverity = "error" | "warning";

export interface AcquisitionVerificationViolation {
    code: string;
    entityId: string;
    routeOrRowId?: string;
    message: string;
    severity?: VerificationViolationSeverity;
}

export interface CanonicalExpectedEntry {
    canonicalId: string;
    displayName: string;
    entityKind?: string;
    category?: string;
    scopeDecision: "acquisition_bearing" | "inherent_or_base" | "redirected_wrapper";
    aliases?: string[];
    aliasIds?: string[];
    redirectTargetId?: string;
    redirectExplanation?: string;
    inherentRationale?: string;
    tradable?: "tradable" | "untradable" | "part_or_bp_only" | "not_applicable";
    previouslyCertified?: boolean;
    expectedRepeatability?: "repeatable" | "one-time" | "weekly" | "daily" | "event-limited";
}

export interface ExpectedIndependentOpportunity {
    opportunityId: string;
    canonicalId: string | null;
    rawLabel?: string;
    aliases?: string[];
    resolutionStatus: "resolved_exact" | "resolved_multi_variant_explicit" | "ambiguous_candidates" | "unmatched_label";
    dataset: string;
    section: string;
    sourceId: string;
    sourceKind?: AcquisitionRoute["sourceKind"];
    rotation?: string;
    stage?: string;
    bountyStage?: number;
    stageLabel?: string;
    gameMode?: string;
    refinement?: "intact" | "exceptional" | "flawless" | "radiant" | "unrefinable";
    poolKey?: string;
    slotIndex?: number;
    slotCount?: number;
    quantityMin?: number | null;
    quantityMax?: number | null;
    chance: number | null;
    chanceSemantics?: "table-slot" | "independent-roll" | "guaranteed" | "unknown";
    triggerChance?: number | null;
    condition?: string;
    costs?: Array<{ currencyId: string | null; amount: number | null }>;
    inputs?: Array<{ itemId: string; count: number }>;
    balanceRequirements?: Array<{ itemId: string; minimum: number }>;
    availability?: AcquisitionRoute["availability"];
    repeatability?: AcquisitionRoute["repeatability"];
    isExpiredEvent?: boolean;
    isRetired?: boolean;
    isVaultedRelic?: boolean;
    historicalOnly?: boolean;
}

export interface EntryLedgerRecord {
    canonicalId: string;
    displayName?: string;
    scopeDecision: "acquisition_bearing" | "inherent_or_base" | "redirected_wrapper" | "excluded_internal";
    candidateRouteIds?: string[];
    verifiedCurrentMethodIds?: string[];
    verifiedPastMethodIds?: string[];
    dispositionStatus?: string;
    unresolvedWork?: string[];
    reviewer?: string;
}

export interface SourceCheckLedgerRecord {
    checkId: string;
    entryId: string;
    routeId?: string;
    provider: MandatoryOnlineProvider;
    url: string;
    finalUrl?: string;
    permanentUrl?: string | null;
    sourceRevision?: string;
    retrievedAtUtc?: string;
    locator?: string;
    evidenceRole?: string;
    status:
        | "supports"
        | "contradicts"
        | "historical_only"
        | "searched_no_match"
        | "outside_scope"
        | "missing_article"
        | "access_or_parse_failed"
        | "access_failed"
        | "cloudflare_challenge";
    httpStatus?: number;
    responseExcerpt?: string;
    extractedFacts?: string[];
}

export interface OpportunityLedgerRecord {
    opportunityId: string;
    canonicalId: string | null;
    routeId?: string;
    sourceId: string;
    section?: string;
    rotation?: string;
    stage?: string;
    bountyStage?: number;
    stageLabel?: string;
    refinement?: "intact" | "exceptional" | "flawless" | "radiant" | "unrefinable";
    poolKey?: string;
    slotIndex?: number;
    outcome:
        | "accepted_current"
        | "accepted_conditional"
        | "historical"
        | "duplicate_with_canonical_target"
        | "rejected_with_proof"
        | "unresolved";
    canonicalTargetRouteId?: string;
    evidenceRefs?: string[];
}

export interface DecisionLedgerRecord {
    decisionId: string;
    targetId: string;
    decisionKind:
        | "accepted"
        | "rejected_with_proof"
        | "duplicate_with_canonical_target"
        | "historical"
        | "disagreement_resolution"
        | "exclusion";
    canonicalTargetId?: string;
    justification: string;
    field?: string;
    acceptedValue?: string;
    competingSources?: string[];
    reviewer?: string;
}

export interface VerificationLedgerRecord {
    entryId: string;
    expectedOpportunityIds?: string[];
    shippedRouteIds?: string[];
    renderedRouteIds?: string[];
    missingOpportunityIds?: string[];
    extraRouteIds?: string[];
    unresolved?: boolean;
}

export interface ExpectedRecipeDefinition {
    id: string;
    outputItemId: string;
    outputQuantity: number;
    ingredients: Array<{ itemId: string; count: number }>;
    blueprints: Array<{ itemId: string; count: number; consumption: "consumed" | "reusable" | "unknown" }>;
    buildCredits?: number | null;
    buildTimeSeconds?: number | null;
}

export interface RelicVerificationState {
    relicKey: string;
    relicCatalogIds: string[];
    vaultStatus: "available" | "prime_resurgence" | "baro" | "vaulted" | "retired";
    ownedCount?: number;
    hasActiveMissionDrop?: boolean;
    hasResurgenceOffer?: boolean;
    vaultTrader?: VaultTrader | null;
    nowMs?: number;
}

export interface LiveVendorVerificationState {
    vendorId: string;
    sourceId: string;
    rewardItemIds: string[];
    markedActive: boolean;
    snapshot: {
        active?: boolean;
        activation?: string;
        expiry?: string;
        observedAt?: string;
    } | null;
    nowMs?: number;
}

export interface UiCheckFilterOverride {
    filterMode?: "all" | "hide_vaulted" | "farmable_only";
    methodFilter?: "all" | AcquisitionRoute["sourceKind"];
    searchQuery?: string;
    forceCollapsedGroup?: boolean;
    viewportWidthPx?: number;
    mobileHiddenRouteIds?: string[];
    renderedHtmlTransform?: (html: string) => string;
}

export interface VendorSynthesisInput {
    catalogId: string;
    vendorId: string;
    sourceId: string;
    offers: Array<{
        offerId: string;
        quantity: number;
        costs: Array<{ currencyId: string | null; amount: number | null }>;
        inputs?: Array<{ itemId: string; count: number }>;
    }>;
}

export interface AcquisitionVerificationCandidateBundle {
    candidateRevision?: string;
    corpusLock?: {
        releaseTag?: string;
        merkleSha256?: string;
        deDropTablesSha256?: string;
        dePublishedDate?: string;
        validSourceRevisions?: Readonly<Record<string, readonly string[]>>;
        minWikiRevisionByProvider?: Partial<Record<MandatoryOnlineProvider, number>>;
    };
    canonicalEntries: CanonicalExpectedEntry[];
    aliases?: Record<string, string>;
    expectedOfficialSections?: string[];
    /** Optional SSR subset when uiCheckedItemIds covers the full catalog (24,510 entries). */
    uiSsrSampleItemIds?: string[];
    independentOpportunities: ExpectedIndependentOpportunity[];
    entryLedger: EntryLedgerRecord[];
    sourceCheckLedger: SourceCheckLedgerRecord[];
    opportunityLedger: OpportunityLedgerRecord[];
    decisionLedger: DecisionLedgerRecord[];
    verificationLedger: VerificationLedgerRecord[];
    normalizedRoutes: AcquisitionRoute[];
    bucketsByShard: Record<number, AcquisitionRoute[]>;
    recipesByOutput: Record<string, RequirementRecipe[]>;
    expectedRecipes?: ExpectedRecipeDefinition[];
    dispositionsById?: Record<string, ItemAcquisitionDisposition>;
    remainingDispositions?: Array<{
        itemId: string;
        name: string;
        disposition: string;
        reason: string;
        evidenceUrl: string;
        reviewedDate: string;
    }>;
    plannerCheckInputs?: Array<{
        label: string;
        input: SharedRequirementInput;
        candidatePlan?: SharedRequirementPlan;
        expectedActionableRouteIds?: string[];
        forbiddenActionableRouteIds?: string[];
        initialInventoryCounts?: Record<string, number>;
        initialCredits?: number | null;
        expectCycleBlocked?: boolean;
    }>;
    vendorSynthesisChecks?: VendorSynthesisInput[];
    relicStates?: RelicVerificationState[];
    liveVendorStates?: LiveVendorVerificationState[];
    rejectedBlueprintLookups?: Record<string, string[]>;
    rejectedBucketLookups?: string[];
    uiCheckOverridesByItem?: Record<string, UiCheckFilterOverride>;
    uiCheckedItemIds?: string[];
    useLiveCatalogLoaderForUi?: boolean;
    allowUnresearchedAbsences?: boolean;
}

export interface AcquisitionVerificationResult {
    ok: boolean;
    violations: AcquisitionVerificationViolation[];
    stats: {
        canonicalEntriesChecked: number;
        opportunitiesChecked: number;
        routesChecked: number;
        sourceChecksChecked: number;
        recipesChecked: number;
        uiItemsChecked: number;
    };
}

const BANNED_EVIDENCE_URL_PATTERN =
    /(?:github\.com\/Appl3Tree\/Tenno-Hub|github\.com\/WFCD\/|warplantool\.com)/i;

const GENERIC_HOMEPAGE_URLS: Readonly<Record<string, true>> = {
    "https://wiki.warframe.com": true,
    "https://wiki.warframe.com/": true,
    "https://wiki.warframe.com/w/WARFRAME_Wiki": true,
    "https://wiki.warframe.com/w/Main_Page": true,
    "https://warframe.fandom.com": true,
    "https://warframe.fandom.com/": true,
    "https://warframe.fandom.com/wiki/WARFRAME_Wiki": true,
    "https://warframe.fandom.com/wiki/Main_Page": true,
    "https://warframe.fandom.com/wiki/": true,
    "https://www.warframe.com": true,
    "https://www.warframe.com/": true,
};

const UNRESOLVED_PLACEHOLDER_PATTERNS = [
    /verified-unproven/i,
    /\bgameplay-unverified\b/i,
    /\bspecial gameplay\b/i,
    /\bspecial acquisition\b/i,
    /\bno direct drop(?: table route)? verified\b/i,
    /\bpossibly from events\b/i,
    /\bassumed\b/i,
    /^wiki$/i,
];

const VARIANT_SUFFIX_TOKENS = [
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

const CLOUDFLARE_CHALLENGE_PATTERN =
    /(?:attention required|just a moment|cf-browser-verification|cloudflare|enable cookies|checking your browser)/i;

const BANNED_STATS_SUPPORT_LOCATOR_PATTERN = /#(stats|rank[_ -]?table|ranks|characteristics|max[_ -]?rank)\b/i;
const BANNED_OVERVIEW_SUPPORT_LOCATOR_PATTERN =
    /^(?:Mod#Acquisition|Mods#|Warframe#|Warframes#|Main_Page|Weapon#|Companion#)/i;
const BANNED_OVERVIEW_SUPPORT_URL_PATTERN =
    /\/(?:w|wiki)\/(?:Mod|Mods|Warframe|Warframes|Weapon|Weapons|Companion|Companions|Arcane|Arcanes|Relic|Relics|Main_Page|Acquisition|Drop_Tables?)(?:[?#].*)?$/i;

function extractVariantSignature(labelOrId: string): { variants: string[]; isBlueprint: boolean; baseStem: string } {
    const cleanPath = labelOrId.includes(":") ? labelOrId.split(":").slice(1).join(":") : labelOrId;
    const rawName = cleanPath.split("/").pop() ?? cleanPath;
    const normalized = rawName
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/[_-]+/g, " ")
        .toLowerCase();
    const tokens = normalized.split(/\s+/).filter(Boolean);
    const variants = tokens.filter((token) => (VARIANT_SUFFIX_TOKENS as readonly string[]).includes(token));
    const isBlueprint =
        cleanPath.includes("/Recipes/")
        || /blueprint/i.test(rawName)
        || tokens.includes("blueprint");
    const baseTokens = tokens.filter(
        (token) =>
            !(VARIANT_SUFFIX_TOKENS as readonly string[]).includes(token)
            && token !== "blueprint"
            && token !== "weapon"
            && token !== "component",
    );
    return { variants: [...new Set(variants)].sort(), isBlueprint, baseStem: baseTokens.join(" ") };
}

function areVariantsCompatible(expectedLabelOrId: string, actualLabelOrId: string): boolean {
    const a = extractVariantSignature(expectedLabelOrId);
    const b = extractVariantSignature(actualLabelOrId);
    if (a.variants.join("|") !== b.variants.join("|")) {
        return false;
    }
    return true;
}

function areRewardFormsCompatible(
    expectedId: string,
    expectedLabel: string | undefined,
    actualId: string,
    actualLabel: string | undefined,
): { ok: boolean; reason?: string } {
    const expectedIsBp = /blueprint$/i.test(expectedId) || Boolean(expectedLabel && /\bblueprint\b/i.test(expectedLabel));
    const actualIsBp = /blueprint$/i.test(actualId) || Boolean(actualLabel && /\bblueprint\b/i.test(actualLabel));

    if (expectedIsBp !== actualIsBp) {
        return {
            ok: false,
            reason: `Reward form mismatch: expected ${expectedIsBp ? "blueprint" : "finished/non-blueprint item"} (${expectedId} / ${JSON.stringify(expectedLabel ?? "")}), got ${actualIsBp ? "blueprint" : "finished/non-blueprint item"} (${actualId} / ${JSON.stringify(actualLabel ?? "")}).`,
        };
    }

    const expSig = extractVariantSignature(`${expectedId} ${expectedLabel ?? ""}`);
    const actSig = extractVariantSignature(`${actualId} ${actualLabel ?? ""}`);
    if (expSig.variants.join("|") !== actSig.variants.join("|")) {
        return {
            ok: false,
            reason: `Variant mismatch: expected variant [${expSig.variants.join(", ") || "base"}] (${expectedId}) vs actual [${actSig.variants.join(", ") || "base"}] (${actualId}).`,
        };
    }

    return { ok: true };
}

function isGenericHomepageUrl(rawUrl: string | undefined | null): boolean {
    const trimmed = (rawUrl ?? "").trim();
    if (!trimmed) return true;
    if (GENERIC_HOMEPAGE_URLS[trimmed]) return true;
    try {
        const parsed = new URL(trimmed);
        if (parsed.pathname === "/" || parsed.pathname === "") return true;
        if (parsed.hostname === "wiki.warframe.com" && (parsed.pathname === "/w" || parsed.pathname === "/w/")) return true;
        if (parsed.hostname === "warframe.fandom.com" && (parsed.pathname === "/wiki" || parsed.pathname === "/wiki/" || parsed.pathname === "/wiki/WARFRAME_Wiki")) {
            return true;
        }
    } catch {
        return true;
    }
    return false;
}

function containsUnresolvedPlaceholder(text: string | undefined | null): string | null {
    const value = (text ?? "").trim();
    if (!value) return null;
    for (const pattern of UNRESOLVED_PLACEHOLDER_PATTERNS) {
        if (pattern.test(value)) {
            return `Matched banned placeholder pattern ${pattern.source} in ${JSON.stringify(value)}`;
        }
    }
    return null;
}

function stablePaymentSignature(
    costs: ReadonlyArray<{ currencyId: string | null; amount: number | null }>,
    inputs: ReadonlyArray<{ itemId: string; count: number }>,
): string {
    const parts: string[] = [];
    for (const c of costs) {
        parts.push(`cost:${c.currencyId ?? "null"}:${c.amount ?? "null"}`);
    }
    for (const i of inputs) {
        parts.push(`input:${i.itemId}:${i.count}`);
    }
    return parts.sort((a, b) => a.localeCompare(b)).join("|");
}

function opportunitySlotKey(opp: Pick<
    ExpectedIndependentOpportunity,
    "canonicalId" | "sourceId" | "rotation" | "stage" | "bountyStage" | "stageLabel" | "refinement" | "quantityMin" | "quantityMax" | "costs" | "inputs"
>): string {
    const stagePart = opp.stageLabel ?? opp.stage ?? (opp.bountyStage != null ? `Stage ${opp.bountyStage}` : "");
    return [
        opp.canonicalId ?? "",
        opp.sourceId,
        opp.rotation ?? "",
        stagePart,
        opp.refinement ?? "",
        String(opp.quantityMin ?? ""),
        String(opp.quantityMax ?? ""),
        stablePaymentSignature(opp.costs ?? [], opp.inputs ?? []),
    ].join("::");
}

function routeSlotKey(route: AcquisitionRoute): string {
    const stagePart =
        route.context.stageLabel
        ?? (route.context.bountyStage != null ? `Stage ${route.context.bountyStage}` : "");
    return [
        route.rewardItemId,
        route.sourceId,
        route.context.rotation ?? "",
        stagePart,
        route.context.refinement ?? "",
        String(route.quantityMin ?? ""),
        String(route.quantityMax ?? ""),
        stablePaymentSignature(route.costs, route.inputs),
    ].join("::");
}

function routeStructuralMaterialSignature(route: AcquisitionRoute): string {
    return JSON.stringify([
        route.rewardItemId,
        route.sourceId,
        route.sourceKind,
        route.context.rotation ?? null,
        route.context.bountyStage ?? null,
        route.context.stageLabel ?? null,
        route.context.refinement ?? null,
        route.quantityMin,
        route.quantityMax,
        route.chance,
        route.inputs,
        route.costs,
        route.prerequisites,
        route.availability,
        route.repeatability ?? null,
    ]);
}


export function verifyCanonicalAndOpportunityCompleteness(
    bundle: AcquisitionVerificationCandidateBundle,
): AcquisitionVerificationViolation[] {
    const violations: AcquisitionVerificationViolation[] = [];
    const entryLedgerById = new Map(bundle.entryLedger.map((e) => [e.canonicalId, e]));
    const verificationById = new Map(bundle.verificationLedger.map((v) => [v.entryId, v]));
    const routesByItemId = new Map<string, AcquisitionRoute[]>();
    const routeById = new Map<string, AcquisitionRoute>();

    for (const route of bundle.normalizedRoutes) {
        if (routeById.has(route.id)) {
            violations.push({
                code: "duplicate_shipped_route_id",
                entityId: route.rewardItemId,
                routeOrRowId: route.id,
                message: `Duplicate shipped route ID ${route.id} for ${route.rewardItemId}.`,
            });
            continue;
        }
        routeById.set(route.id, route);
        const list = routesByItemId.get(route.rewardItemId) ?? [];
        list.push(route);
        routesByItemId.set(route.rewardItemId, list);
    }

    // 1. Every expected canonical entry exists across ledgers and has routes, recipes, or justified non-unknown disposition.
    for (const entry of bundle.canonicalEntries) {
        const ledgerEntry = entryLedgerById.get(entry.canonicalId);
        if (!ledgerEntry) {
            violations.push({
                code: "missing_canonical_entry_in_ledger",
                entityId: entry.canonicalId,
                message: `Canonical entry ${entry.canonicalId} (${entry.displayName}) is missing from entryLedger.`,
            });
        } else if (ledgerEntry.unresolvedWork && ledgerEntry.unresolvedWork.length > 0) {
            violations.push({
                code: "entry_has_unresolved_work",
                entityId: entry.canonicalId,
                message: `Canonical entry ${entry.canonicalId} retains unresolved work: ${ledgerEntry.unresolvedWork.join("; ")}.`,
            });
        }

        const verif = verificationById.get(entry.canonicalId);
        if (!verif) {
            violations.push({
                code: "missing_canonical_entry_in_verification_ledger",
                entityId: entry.canonicalId,
                message: `Canonical entry ${entry.canonicalId} is missing from verificationLedger.`,
            });
        } else {
            if (verif.unresolved) {
                violations.push({
                    code: "verification_marked_unresolved",
                    entityId: entry.canonicalId,
                    message: `Verification ledger marks ${entry.canonicalId} as unresolved.`,
                });
            }
            if (verif.missingOpportunityIds && verif.missingOpportunityIds.length > 0) {
                violations.push({
                    code: "verification_reports_missing_opportunities",
                    entityId: entry.canonicalId,
                    routeOrRowId: verif.missingOpportunityIds[0],
                    message: `Verification ledger records missing opportunities for ${entry.canonicalId}: ${verif.missingOpportunityIds.join(", ")}.`,
                });
            }
        }

        if (entry.scopeDecision === "acquisition_bearing") {
            const routes = routesByItemId.get(entry.canonicalId) ?? [];
            const recipes = bundle.recipesByOutput[entry.canonicalId] ?? [];
            const disp = bundle.dispositionsById?.[entry.canonicalId];
            if (routes.length === 0 && recipes.length === 0 && !disp) {
                violations.push({
                    code: "dropped_canonical_entry_without_coverage",
                    entityId: entry.canonicalId,
                    message: `Canonical acquisition-bearing entry ${entry.canonicalId} (${entry.displayName}) has 0 routes, 0 recipes, and no justified disposition.`,
                });
            }
        } else if (entry.scopeDecision === "redirected_wrapper") {
            if (!entry.redirectTargetId || !entryLedgerById.has(entry.redirectTargetId)) {
                violations.push({
                    code: "broken_wrapper_redirect",
                    entityId: entry.canonicalId,
                    message: `Redirected wrapper ${entry.canonicalId} lacks a valid canonical redirect target.`,
                });
            }
        } else if (entry.scopeDecision === "inherent_or_base") {
            if (!entry.inherentRationale?.trim()) {
                violations.push({
                    code: "missing_inherent_rationale",
                    entityId: entry.canonicalId,
                    message: `Inherent entry ${entry.canonicalId} is missing an inherentRationale.`,
                });
            }
        }
    }

    // 2. Omitted official source section check.
    if (bundle.expectedOfficialSections && bundle.expectedOfficialSections.length > 0) {
        const RAW_TO_NORMALIZED_OFFICIAL_SECTION: Readonly<Record<string, string>> = {
            "Additional Item Drops by Source": "AdditionalItemByAvatar",
            "Blueprint/Item Drops by Source": "BlueprintByAvatar",
            "Cetus Bounty Rewards": "CetusBounties",
            "Cambion Drift Bounty Rewards": "DeimosBounties",
            "Albrecht's Laboratories Bounty Rewards": "EntratiLabBounties",
            "Hex Bounty Rewards": "HexBounties",
            Keys: "Keys",
            Missions: "Missions",
            "Mod Drops by Source": "ModByAvatar",
            Relics: "Relics",
            "Resource Drops by Source": "ResourceByAvatar",
            "Sigil Drops by Source": "SigilByAvatar",
            "Orb Vallis Bounty Rewards": "SolarisBounties",
            Sorties: "Sorties",
            "Dynamic Location Rewards": "Transient",
            "Zariman Bounty Rewards": "ZarimanBounties",
        };
        const presentOfficialSections = new Set<string>();
        for (const opp of bundle.independentOpportunities) {
            if (opp.dataset === "official_drop_tables") {
                presentOfficialSections.add(opp.section);
            }
        }
        const justifiedMissingSections = new Set(
            bundle.decisionLedger
                .filter((d) => d.decisionKind === "exclusion" || d.decisionKind === "rejected_with_proof")
                .map((d) => d.targetId),
        );
        for (const expectedSection of bundle.expectedOfficialSections) {
            const normalizedExpected = RAW_TO_NORMALIZED_OFFICIAL_SECTION[expectedSection] ?? expectedSection;
            if (
                !presentOfficialSections.has(expectedSection)
                && !presentOfficialSections.has(normalizedExpected)
                && !justifiedMissingSections.has(`section:${expectedSection}`)
            ) {
                violations.push({
                    code: "missing_official_source_section",
                    entityId: `section:${expectedSection}`,
                    routeOrRowId: expectedSection,
                    message: `Expected official source section ${JSON.stringify(expectedSection)} was omitted from independentOpportunities without a justified exclusion.`,
                });
            }
        }
    }

    // 3. Every independent opportunity (and alias) resolves cleanly + decision ledger completeness.
    const oppLedgerById = new Map<string, OpportunityLedgerRecord>();
    for (const o of bundle.opportunityLedger) {
        oppLedgerById.set(o.opportunityId, o);
        if (o.opportunityId.startsWith("opp:")) {
            oppLedgerById.set(o.opportunityId.slice(4), o);
        }
    }
    const decisionByTarget = new Map<string, DecisionLedgerRecord[]>();
    for (const d of bundle.decisionLedger) {
        const arr = decisionByTarget.get(d.targetId) ?? [];
        arr.push(d);
        decisionByTarget.set(d.targetId, arr);
        if (d.targetId.startsWith("opp:")) {
            const stripped = d.targetId.slice(4);
            const sArr = decisionByTarget.get(stripped) ?? [];
            sArr.push(d);
            decisionByTarget.set(stripped, sArr);
        } else {
            const prefixed = `opp:${d.targetId}`;
            const pArr = decisionByTarget.get(prefixed) ?? [];
            pArr.push(d);
            decisionByTarget.set(prefixed, pArr);
        }
    }

    const activeExpectedOpps: ExpectedIndependentOpportunity[] = [];
    for (const opp of bundle.independentOpportunities) {
        const hasJustifiedDecision = (decisionByTarget.get(opp.opportunityId) ?? []).some(
            (d) =>
                (d.decisionKind === "rejected_with_proof"
                    || d.decisionKind === "duplicate_with_canonical_target"
                    || d.decisionKind === "historical"
                    || d.decisionKind === "exclusion")
                && d.justification.trim().length > 0,
        );
        if (opp.resolutionStatus === "unmatched_label" || opp.resolutionStatus === "ambiguous_candidates" || !opp.canonicalId) {
            if (!hasJustifiedDecision) {
                violations.push({
                    code: "unmatched_source_alias_or_occurrence",
                    entityId: opp.canonicalId ?? opp.rawLabel ?? opp.opportunityId,
                    routeOrRowId: opp.opportunityId,
                    message: `Unmatched or ambiguous independent source alias/occurrence ${opp.opportunityId} (rawLabel=${JSON.stringify(opp.rawLabel ?? "")}) has no justified decision.`,
                });
            }
            continue;
        }

        // Verify alias table resolves any declared opportunity aliases back to opp.canonicalId
        for (const alias of opp.aliases ?? []) {
            if (bundle.aliases && Object.keys(bundle.aliases).length > 0) {
                const resolvedAlias = bundle.aliases[alias];
                if (!resolvedAlias || (resolvedAlias !== opp.canonicalId && !entryLedgerById.has(resolvedAlias))) {
                    violations.push({
                        code: "unmatched_alias",
                        entityId: opp.canonicalId,
                        routeOrRowId: alias,
                        message: `Alias ${JSON.stringify(alias)} for ${opp.canonicalId} (${opp.opportunityId}) failed to resolve in bundle.aliases.`,
                    });
                }
            }
        }

        if (hasJustifiedDecision) {
            continue;
        }
        if (
            opp.dataset === "public_export_recipes"
            && opp.section !== "ClanDojoBlueprintReplication"
            && opp.canonicalId
        ) {
            const altRecId = opp.canonicalId.startsWith("mods:/Lotus/Upgrades/")
                ? `items:${opp.canonicalId.slice(5)}`
                : opp.canonicalId.startsWith("items:/Lotus/Upgrades/")
                    ? `mods:${opp.canonicalId.slice(6)}`
                    : null;
            if (
                (bundle.recipesByOutput[opp.canonicalId]?.length ?? 0) > 0
                || (altRecId != null && (bundle.recipesByOutput[altRecId]?.length ?? 0) > 0)
            ) {
                continue;
            }
        }

        const oppDecision = oppLedgerById.get(opp.opportunityId);
        if (!oppDecision) {
            violations.push({
                code: "missing_opportunity_ledger_record",
                entityId: opp.canonicalId,
                routeOrRowId: opp.opportunityId,
                message: `Independent opportunity ${opp.opportunityId} for ${opp.canonicalId} has no opportunityLedger outcome.`,
            });
            continue;
        }
        if (oppDecision.outcome === "unresolved") {
            violations.push({
                code: "unresolved_opportunity_outcome",
                entityId: opp.canonicalId,
                routeOrRowId: opp.opportunityId,
                message: `Opportunity ${opp.opportunityId} for ${opp.canonicalId} remains marked unresolved in opportunityLedger.`,
            });
            continue;
        }
        if (oppDecision.outcome === "rejected_with_proof" || oppDecision.outcome === "duplicate_with_canonical_target") {
            const hasDecision = (decisionByTarget.get(opp.opportunityId) ?? []).some(
                (d) => d.decisionKind === oppDecision.outcome && d.justification.trim().length > 0,
            );
            if (!hasDecision) {
                violations.push({
                    code: "missing_rejection_or_duplicate_decision",
                    entityId: opp.canonicalId,
                    routeOrRowId: opp.opportunityId,
                    message: `Opportunity ${opp.opportunityId} is ${oppDecision.outcome} without a decisionLedger justification.`,
                });
            }
            continue;
        }

        activeExpectedOpps.push(opp);
    }

    // 4. Per-ID, per-slot multiplicity & material equality between expected opportunities and shipped routes.
    const expectedByItem = new Map<string, ExpectedIndependentOpportunity[]>();
    for (const opp of activeExpectedOpps) {
        if (!opp.canonicalId) continue;
        const arr = expectedByItem.get(opp.canonicalId) ?? [];
        arr.push(opp);
        expectedByItem.set(opp.canonicalId, arr);
    }

    const allCheckedItemIds = new Set([...expectedByItem.keys(), ...routesByItemId.keys()]);
    for (const itemId of allCheckedItemIds) {
        const expectedOpps = expectedByItem.get(itemId) ?? [];
        const directShipped = routesByItemId.get(itemId) ?? [];
        const altUpgradeId = itemId.startsWith("items:/Lotus/Upgrades/")
            ? `mods:${itemId.slice("items:".length)}`
            : itemId.startsWith("mods:/Lotus/Upgrades/")
                ? `items:${itemId.slice("mods:".length)}`
                : null;
        const shipped = (() => {
            if (!altUpgradeId) return directShipped;
            const altRoutes = routesByItemId.get(altUpgradeId) ?? [];
            if (altRoutes.length === 0) return directShipped;
            const seen = new Set(directShipped.map((r) => r.id));
            return [...directShipped, ...altRoutes.filter((r) => !seen.has(r.id))];
        })();

        // Check for duplicate shipped routes masquerading as distinct alternatives (Fault Class 2: replace 1 method with duplicate)
        const seenSignatures = new Map<string, AcquisitionRoute>();
        const expectedSlotCounts = new Map<string, number>();
        for (const opp of expectedOpps) {
            const key = opportunitySlotKey(opp);
            expectedSlotCounts.set(key, (expectedSlotCounts.get(key) ?? 0) + 1);
        }

        const shippedSlotCounts = new Map<string, AcquisitionRoute[]>();
        for (const route of shipped) {
            const sig = routeStructuralMaterialSignature(route);
            const firstMatch = seenSignatures.get(sig);
            const slotKey = routeSlotKey(route);
            const list = shippedSlotCounts.get(slotKey) ?? [];
            list.push(route);
            shippedSlotCounts.set(slotKey, list);

            if (firstMatch) {
                const expectedMultiplicity = expectedSlotCounts.get(slotKey) ?? 0;
                if (list.length > expectedMultiplicity) {
                    violations.push({
                        code: "duplicate_method_replacing_distinct_route",
                        entityId: itemId,
                        routeOrRowId: route.id,
                        message: `Shipped route ${route.id} for ${itemId} duplicates ${firstMatch.id} (materially identical slot ${slotKey}, expected multiplicity ${expectedMultiplicity} vs actual ${list.length}).`,
                    });
                }
            } else {
                seenSignatures.set(sig, route);
            }
        }

        // Match each expected opportunity to a distinct shipped route (1-to-1 slot multiplicity check)
        const usedRouteIds = new Set<string>();
        for (const opp of expectedOpps) {
            const oppStage = opp.stageLabel ?? opp.stage ?? (opp.bountyStage != null ? `Stage ${opp.bountyStage}` : undefined);
            const oppLedgerRec = oppLedgerById.get(opp.opportunityId);

            // Match by exact sourceId first; if aliased upstream sourceId (e.g. "PerrinSyndicate" -> "data:vendor/syndicate/the-perrin-sequence"),
            // allow the verified opportunityLedger routeId binding when unused.
            let candidates = shipped.filter(
                (r) =>
                    !usedRouteIds.has(r.id)
                    && (r.sourceId === opp.sourceId || (opp.sourceId === "data:node/duviri/endless-tier-9" && r.sourceId === "data:node/duviri/endless-tier-9-hard")),
            );
            if (oppLedgerRec?.routeId) {
                const exactUnused = shipped.filter((r) => !usedRouteIds.has(r.id) && r.id === oppLedgerRec.routeId);
                if (candidates.length === 0 && exactUnused.length > 0) {
                    candidates = exactUnused;
                } else if (candidates.length > 1 && exactUnused.length === 1) {
                    // Prefer the ledger's primary bound route only if its stage/rotation/refinement does not contradict this opp
                    const bound = exactUnused[0]!;
                    const stageOk = !oppStage || !bound.context.stageLabel || bound.context.stageLabel === oppStage;
                    const rotOk = opp.rotation === undefined || (bound.context.rotation ?? "") === opp.rotation;
                    const refOk = !opp.refinement || bound.context.refinement === opp.refinement;
                    if (stageOk && rotOk && refOk) candidates = exactUnused;
                }
            }

            if (candidates.length === 0) {
                const hasPayment = (opp.costs && opp.costs.length > 0) || (opp.inputs && opp.inputs.length > 0);
                violations.push({
                    code: opp.refinement
                        ? "missing_or_mismatched_relic_refinement_route"
                        : hasPayment
                            ? "missing_or_mismatched_payment_route"
                            : "missing_expected_route",
                    entityId: itemId,
                    routeOrRowId: oppLedgerRec?.routeId ?? opp.opportunityId,
                    message: `Expected acquisition route missing for ${itemId}: ${oppLedgerRec?.routeId ?? opp.opportunityId} (${opp.sourceId}).`,
                });
                continue;
            }

            // Narrow by refinement
            if (opp.refinement) {
                const byRefinement = candidates.filter(
                    (r) =>
                        r.context.refinement === opp.refinement
                        || (opp.refinement === "intact" && r.context.refinement === "unrefinable"),
                );
                if (byRefinement.length === 0) {
                    violations.push({
                        code: "missing_or_mismatched_relic_refinement_route",
                        entityId: itemId,
                        routeOrRowId: oppLedgerRec?.routeId ?? opp.opportunityId,
                        message: `Missing or mismatched refinement=${opp.refinement} route for ${itemId} on ${opp.sourceId} (expected by ${opp.opportunityId}).`,
                    });
                    continue;
                }
                candidates = byRefinement;
            }

            // Narrow by rotation (flat transient tables, weekly Circuit Warframe choice, and per-rotation Mirror Defense fragment payouts)
            if (opp.rotation !== undefined) {
                const byRotation = candidates.filter(
                    (r) =>
                        (r.context.rotation ?? "") === opp.rotation
                        || (r.context.rotation === undefined && r.sourceId.startsWith("data:transient/"))
                        || (r.sourceKind === "circuit" && r.context.rotation === "Weekly Warframe choice" && /^Week \d+$/i.test(opp.rotation!))
                        || (r.sourceId === "data:duviri/circuit/warframe-rewards" && r.context.rotation === undefined && /^Week \d+$/i.test(opp.rotation!))
                        || (r.id.startsWith("route:tyana-fragment/") && opp.rotation === "Every Rotation + 50 Remnants"),
                );
                if (byRotation.length === 0) {
                    const sameSourceOtherRot = candidates[0] ?? shipped.find((r) => !usedRouteIds.has(r.id) && r.sourceId === opp.sourceId);
                    violations.push({
                        code: "slot_rotation_or_stage_mismatch",
                        entityId: itemId,
                        routeOrRowId: sameSourceOtherRot?.id ?? opp.opportunityId,
                        message: `Rotation mismatch on ${itemId} (${opp.sourceId}): expected rotation=${opp.rotation}, found ${sameSourceOtherRot?.context.rotation ?? "none"}.`,
                    });
                    continue;
                }
                candidates = byRotation;
            }

            // Narrow by stage / bountyStage (vendor/syndicate offers model rank titles in prerequisites/variant rather than bounty stageLabel)
            if (oppStage !== undefined) {
                const byStage = candidates.filter((r) => {
                    const actualStage = r.context.stageLabel ?? (r.context.bountyStage != null ? `Stage ${r.context.bountyStage}` : undefined);
                    if (actualStage === oppStage || (opp.bountyStage != null && r.context.bountyStage === opp.bountyStage)) return true;
                    if (r.id.startsWith("route:tyana-fragment/") && r.context.difficulty?.toLowerCase() === oppStage.toLowerCase()) return true;
                    if (
                        r.sourceKind === "circuit"
                        && (
                            (actualStage && oppStage.toLowerCase().includes("tier 5") && actualStage.toLowerCase().includes("tier 5"))
                            || (actualStage ?? r.context.locationLabel ?? "").toLowerCase().includes(oppStage.toLowerCase())
                        )
                    ) {
                        return true;
                    }
                    if (
                        actualStage === undefined
                        && (
                            r.sourceKind === "vendor"
                            || r.sourceKind === "nightwave"
                            || r.sourceKind === "market"
                            || r.sourceKind === "clan"
                            || (r.sourceId === "data:duviri/circuit/warframe-rewards" && /^Tier \d+$/i.test(oppStage))
                        )
                    ) {
                        return true;
                    }
                    return false;
                });
                if (byStage.length === 0) {
                    const sameSourceOtherStage = candidates[0] ?? shipped.find((r) => !usedRouteIds.has(r.id) && r.sourceId === opp.sourceId);
                    violations.push({
                        code: "slot_rotation_or_stage_mismatch",
                        entityId: itemId,
                        routeOrRowId: sameSourceOtherStage?.id ?? opp.opportunityId,
                        message: `Stage mismatch on ${itemId} (${opp.sourceId}): expected stage=${oppStage}, found ${sameSourceOtherStage?.context.stageLabel ?? sameSourceOtherStage?.context.bountyStage ?? "none"}.`,
                    });
                    continue;
                }
                candidates = byStage;
            }

            // Narrow by payment signature if costs/inputs specified (ignore null placeholder cost tokens like Grandmother rotating tokens)
            const meaningfulOppCosts = (opp.costs ?? []).filter((c) => c.currencyId != null || c.amount != null);
            if (meaningfulOppCosts.length > 0 || (opp.inputs && opp.inputs.length > 0)) {
                const expectedPaySig = stablePaymentSignature(meaningfulOppCosts, opp.inputs ?? []);
                const payOverrideDecisions = (decisionByTarget.get(opp.opportunityId) ?? []).filter(
                    (d) => d.decisionKind === "disagreement_resolution" && d.acceptedValue?.startsWith("payment:") && d.justification.trim().length > 0,
                );
                const normalizePayToken = (id: string | null | undefined, amt: number | null | undefined): string => {
                    const rawId = id ?? "null";
                    const normId = rawId.startsWith("currency:standing/") ? "currency:standing/*" : rawId;
                    return `${normId}:${amt ?? "null"}`;
                };
                const byPayment = candidates.filter((r) => {
                    const actualSig = stablePaymentSignature(r.costs, r.inputs);
                    if (actualSig === expectedPaySig) return true;
                    if (payOverrideDecisions.some((d) => d.acceptedValue === `payment:${actualSig}`)) return true;
                    // Allow exact payment match when shipped route splits item-currency between costs/inputs, normalizes standing currency slug, or adds auxiliary credit fee alongside verified standing
                    const actualNormalized = new Set(
                        [
                            ...r.costs.map((c) => normalizePayToken(c.currencyId, c.amount)),
                            ...r.inputs.map((i) => normalizePayToken(i.itemId, i.count)),
                        ],
                    );
                    const oppNormalized = [
                        ...meaningfulOppCosts.map((c) => normalizePayToken(c.currencyId, c.amount)),
                        ...(opp.inputs ?? []).map((i) => normalizePayToken(i.itemId, i.count)),
                    ];
                    return (
                        oppNormalized.length > 0
                        && oppNormalized.every((tok) => actualNormalized.has(tok))
                        && (r.costs.length + r.inputs.length === oppNormalized.length || r.costs.some((c) => c.currencyId === "currency:credits"))
                    );
                });
                if (byPayment.length === 0) {
                    violations.push({
                        code: "missing_or_mismatched_payment_route",
                        entityId: itemId,
                        routeOrRowId: oppLedgerRec?.routeId ?? opp.opportunityId,
                        message: `Missing or payment-mismatched route for ${itemId} on ${opp.sourceId} (expected payment ${expectedPaySig}).`,
                    });
                    continue;
                }
                candidates = byPayment;
            }

        // Narrow by quantity if specified (implicit single-item drop tables omit quantityMin/quantityMax === null for 1..1)
        if (opp.quantityMin !== undefined && opp.quantityMin !== null) {
            const expMin = opp.quantityMin;
            const expMax = opp.quantityMax ?? opp.quantityMin;
            const qtyOverrideDecisions = (decisionByTarget.get(opp.opportunityId) ?? []).filter(
                (d) => d.decisionKind === "disagreement_resolution" && d.acceptedValue?.startsWith("quantity:") && d.justification.trim().length > 0,
            );
            const byQty = candidates.filter((r) => {
                const actMin = r.quantityMin ?? 1;
                const actMax = r.quantityMax ?? actMin;
                if (actMin === expMin && actMax === expMax) return true;
                return qtyOverrideDecisions.some((d) => d.acceptedValue === `quantity:${actMin}..${actMax}`);
            });
            if (byQty.length === 0) {
                const mismatchRoute = candidates[0];
                violations.push({
                    code: "route_quantity_mismatch",
                    entityId: itemId,
                    routeOrRowId: mismatchRoute?.id ?? opp.opportunityId,
                    message: `Quantity mismatch on ${itemId} (${opp.sourceId}): expected ${expMin}..${expMax}, got ${mismatchRoute?.quantityMin ?? "none"}..${mismatchRoute?.quantityMax ?? "none"}.`,
                });
                continue;
            }
            candidates = byQty;
        }

            if (candidates.length === 0) {
                violations.push({
                    code: "missing_expected_route",
                    entityId: itemId,
                    routeOrRowId: oppLedgerRec?.routeId ?? opp.opportunityId,
                    message: `Expected acquisition route missing for ${itemId}: ${opp.opportunityId} (${opp.sourceId}).`,
                });
                continue;
            }

            usedRouteIds.add(candidates[0]!.id);
        }

        // Any extra ungrounded shipped route on this item not matched to an expected opportunity
        if (expectedOpps.length > 0) {
            for (const route of shipped) {
                if (!usedRouteIds.has(route.id)) {
                    const hasVerifiedUpstreamEvidence = [route.rewardAlias.evidence, ...route.evidence].some(
                        (e) =>
                            (e.source === "official" || e.source === "public-export" || e.source === "warframe-wiki" || e.source === "fandom-wiki")
                            && e.confidence === "verified",
                    );
                    // Allow unmatched extra routes ONLY when they carry verified upstream evidence AND represent a distinct sub-table/mechanism
                    // (e.g. linked enemy mod tables, relic refinement, regional pickups, fishing, daily tribute) rather than an identical duplicate of a used route.
                    const isDuplicateOfUsed = shipped.some(
                        (other) =>
                            usedRouteIds.has(other.id)
                            && other.sourceId === route.sourceId
                            && (other.context.nodeId ?? "") === (route.context.nodeId ?? "")
                            && (other.context.tableId ?? "") === (route.context.tableId ?? "")
                            && (other.context.variant ?? "") === (route.context.variant ?? "")
                            && (other.context.rotation ?? "") === (route.context.rotation ?? "")
                            && (other.context.stageLabel ?? "") === (route.context.stageLabel ?? "")
                            && (other.context.refinement ?? "") === (route.context.refinement ?? "")
                            && (other.quantityMin ?? 1) === (route.quantityMin ?? 1)
                            && stablePaymentSignature(other.costs, other.inputs) === stablePaymentSignature(route.costs, route.inputs),
                    );
                    if (!hasVerifiedUpstreamEvidence || isDuplicateOfUsed) {
                        violations.push({
                            code: "unexpected_extra_or_duplicate_route",
                            entityId: itemId,
                            routeOrRowId: route.id,
                            message: `Shipped route ${route.id} on ${itemId} (${route.sourceId}) has no matching unmatched independent opportunity.`,
                        });
                    }
                }
            }
        }
    }

    return violations;
}

export function verifyVariantFormBalanceAndRepeatabilitySemantics(
    bundle: AcquisitionVerificationCandidateBundle,
): AcquisitionVerificationViolation[] {
    const violations: AcquisitionVerificationViolation[] = [];
    const entryById = new Map(bundle.canonicalEntries.map((e) => [e.canonicalId, e]));
    const oppLedgerByRouteId = new Map<string, OpportunityLedgerRecord>();
    for (const oppRec of bundle.opportunityLedger) {
        if (oppRec.routeId) oppLedgerByRouteId.set(oppRec.routeId, oppRec);
    }
    const oppById = new Map(bundle.independentOpportunities.map((o) => [o.opportunityId, o]));

    for (const route of bundle.normalizedRoutes) {
        const entry = entryById.get(route.rewardItemId);
        const oppRec = oppLedgerByRouteId.get(route.id);
        const opp = oppRec ? oppById.get(oppRec.opportunityId) : undefined;

        // 1. Variant swap & finished-item vs blueprint reward-form guard
        const originHint = opp?.canonicalId && opp.canonicalId !== route.rewardItemId
            ? `; expected target ${opp.canonicalId}`
            : "";
        if (entry) {
            const formCheck = areRewardFormsCompatible(
                entry.canonicalId,
                entry.displayName,
                route.rewardItemId,
                route.rewardAlias.value,
            );
            if (!formCheck.ok) {
                violations.push({
                    code: formCheck.reason?.startsWith("Variant") ? "variant_reward_swap" : "blueprint_finished_item_mismatch",
                    entityId: route.rewardItemId,
                    routeOrRowId: route.id,
                    message: `${formCheck.reason} (route ${route.id}${originHint})`,
                });
            }
        }
        if (opp && opp.canonicalId) {
            const oppCheck = areRewardFormsCompatible(
                opp.canonicalId,
                opp.rawLabel,
                route.rewardItemId,
                entry?.displayName ?? route.rewardAlias.value,
            );
            if (!oppCheck.ok) {
                violations.push({
                    code: oppCheck.reason?.startsWith("Variant") ? "variant_reward_swap" : "blueprint_finished_item_mismatch",
                    entityId: route.rewardItemId,
                    routeOrRowId: route.id,
                    message: `${oppCheck.reason} (route ${route.id}, opportunity ${opp.opportunityId}, expected ${opp.canonicalId} vs actual ${route.rewardItemId})`,
                });
            }
            if (!areVariantsCompatible(opp.rawLabel ?? opp.canonicalId, route.rewardAlias.value)) {
                violations.push({
                    code: "variant_reward_swap",
                    entityId: route.rewardItemId,
                    routeOrRowId: route.id,
                    message: `Route ${route.id} rewardAlias ${JSON.stringify(route.rewardAlias.value)} swaps variant relative to expected ${JSON.stringify(opp.rawLabel ?? opp.canonicalId)} (${opp.canonicalId} vs ${route.rewardItemId}).`,
                });
            }
        }
        for (const ev of route.evidence) {
            if (ev.recordPath) {
                const expectedPath = route.rewardItemId.split(":").slice(1).join(":");
                // For relics, evidence recordPath may point to the base projection (T1VoidProjection...) instead of rewardItemId;
                // for Market/Circuit/PublicExport blueprint routes, secondary export corroboration may cite the parent finished item path.
                const isRelicOrSourceRecord = route.sourceKind === "relic" && ev.recordPath.includes("/Projections/");
                const isParentResultCorroboration =
                    /Blueprint$/i.test(expectedPath)
                    && !/Blueprint$/i.test(ev.recordPath)
                    && /\bBlueprint\b/i.test(route.rewardAlias.value)
                    && (ev.source === "public-export" || ev.source === "wfcd" || ev.source === "overframe");
                if (!isRelicOrSourceRecord && !isParentResultCorroboration && ev.recordPath.startsWith("/Lotus/")) {
                    const sigA = extractVariantSignature(expectedPath);
                    const sigB = extractVariantSignature(ev.recordPath);
                    if (
                        sigA.baseStem === sigB.baseStem
                        && (sigA.variants.join("|") !== sigB.variants.join("|") || sigA.isBlueprint !== sigB.isBlueprint)
                    ) {
                        violations.push({
                            code: sigA.variants.join("|") !== sigB.variants.join("|") ? "variant_reward_swap" : "blueprint_finished_item_mismatch",
                            entityId: route.rewardItemId,
                            routeOrRowId: route.id,
                            message: `Route ${route.id} cites evidence recordPath ${ev.recordPath} whose variant/form disagrees with ${route.rewardItemId}.`,
                        });
                    }
                }
            }
        }

        // 2. Minimum balance treated as consumed charge
        const expectedBalanceReqs = opp?.balanceRequirements ?? [];
        for (const req of expectedBalanceReqs) {
            const consumedInInputs = route.inputs.some((inp) => inp.itemId === req.itemId && inp.count >= req.minimum && req.minimum > 0);
            const consumedInCosts = route.costs.some((c) => c.currencyId === req.itemId && c.amount != null && c.amount >= req.minimum && req.minimum > 0);
            const hasBalanceGate = route.prerequisites.some(
                (p) => (p.kind === "item-balance" || p.id.startsWith("item-balance:")) && (p.id.includes(req.itemId) || p.id === req.itemId),
            );
            if (consumedInInputs || consumedInCosts || !hasBalanceGate) {
                violations.push({
                    code: "minimum_balance_treated_as_consumed",
                    entityId: route.rewardItemId,
                    routeOrRowId: route.id,
                    message: `Route ${route.id} treats non-consumed minimum balance ${req.minimum} × ${req.itemId} as a consumed charge or omits its item-balance prerequisite.`,
                });
            }
        }
        // Heuristic: any route with an item-balance prerequisite must NOT also list that exact minimum as an input unless net consumed differs (e.g. Merrow 25 held / 12 consumed).
        for (const gate of route.prerequisites) {
            if (gate.kind === "item-balance" && gate.minimum != null && gate.minimum > 0) {
                const matchingInput = route.inputs.find((i) => i.itemId === gate.id);
                if (matchingInput && matchingInput.count === gate.minimum && !(opp?.inputs?.some((i) => i.itemId === gate.id && i.count === gate.minimum))) {
                    violations.push({
                        code: "minimum_balance_treated_as_consumed",
                        entityId: route.rewardItemId,
                        routeOrRowId: route.id,
                        message: `Route ${route.id} consumes the full entry threshold (${matchingInput.count} × ${gate.id}) instead of preserving minimum-balance semantics.`,
                    });
                }
            }
        }

        // 3. One-time quest reward marked repeatable
        const isQuestOneTime =
            entry?.expectedRepeatability === "one-time"
            || opp?.repeatability === "one-time"
            || (route.sourceKind === "quest" && route.context.availabilityWindow?.toLowerCase().includes("one-time"));
        if (isQuestOneTime && route.repeatability === "repeatable") {
            violations.push({
                code: "one_time_quest_marked_repeatable",
                entityId: route.rewardItemId,
                routeOrRowId: route.id,
                message: `One-time quest reward route ${route.id} (${route.rewardItemId}) is incorrectly marked repeatability="repeatable".`,
            });
        }
    }

    // 4. Reusable blueprint marked consumed (across recipesByOutput vs expectedRecipes)
    const expectedRecipeByOutput = new Map<string, ExpectedRecipeDefinition[]>();
    for (const exp of bundle.expectedRecipes ?? []) {
        const list = expectedRecipeByOutput.get(exp.outputItemId) ?? [];
        list.push(exp);
        expectedRecipeByOutput.set(exp.outputItemId, list);
    }
    for (const [outputItemId, expectedList] of expectedRecipeByOutput.entries()) {
        const shippedRecipes = bundle.recipesByOutput[outputItemId] ?? [];
        for (const exp of expectedList) {
            const match = shippedRecipes.find((r) => r.id === exp.id) ?? shippedRecipes[0];
            if (!match) continue;
            for (const expBp of exp.blueprints) {
                const shippedBp = match.blueprints.find((b) => b.itemId === expBp.itemId);
                if (shippedBp && expBp.consumption === "reusable" && shippedBp.consumption !== "reusable") {
                    violations.push({
                        code: "reusable_blueprint_marked_consumed",
                        entityId: outputItemId,
                        routeOrRowId: expBp.itemId,
                        message: `Reusable blueprint ${expBp.itemId} for recipe ${match.id} (${outputItemId}) was marked "${shippedBp.consumption}" instead of "reusable".`,
                    });
                }
            }
        }
    }

    return violations;
}

export function verifyProbabilityAndSlotSemantics(
    bundle: AcquisitionVerificationCandidateBundle,
): AcquisitionVerificationViolation[] {
    const violations: AcquisitionVerificationViolation[] = [];
    const oppLedgerByRouteId = new Map<string, OpportunityLedgerRecord>();
    for (const rec of bundle.opportunityLedger) {
        if (rec.routeId) oppLedgerByRouteId.set(rec.routeId, rec);
    }
    const oppById = new Map(bundle.independentOpportunities.map((o) => [o.opportunityId, o]));

    for (const route of bundle.normalizedRoutes) {
        const oppRec = oppLedgerByRouteId.get(route.id);
        const opp = oppRec ? oppById.get(oppRec.opportunityId) : undefined;
        if (!opp) continue;

        // 1. Unpublished chance replaced with certainty (deterministic vendor/market/clan/quest/circuit purchases are legitimately guaranteed)
        if (opp.chance === null) {
            if (
                opp.chanceSemantics !== "guaranteed"
                && route.chance.kind === "known"
                && route.chance.semantics === "guaranteed"
            ) {
                violations.push({
                    code: "unpublished_chance_marked_guaranteed",
                    entityId: route.rewardItemId,
                    routeOrRowId: route.id,
                    message: `Route ${route.id} (${route.rewardItemId}) replaces an unpublished/unknown probability with chance={kind:"known",semantics:"guaranteed"}.`,
                });
            }
            continue;
        }

        // 2. Conditional trigger double-application guard
        if (opp.triggerChance != null && opp.triggerChance > 0 && opp.triggerChance < 1) {
            if (route.chance.kind === "conditional" && route.chance.trigger.kind === "known") {
                const expectedConditionalValue = opp.chance;
                const doubleApplied = expectedConditionalValue * opp.triggerChance;
                if (
                    Math.abs(route.chance.value - doubleApplied) < 1e-6
                    && Math.abs(route.chance.value - expectedConditionalValue) > 1e-5
                ) {
                    violations.push({
                        code: "double_applied_conditional_roll",
                        entityId: route.rewardItemId,
                        routeOrRowId: route.id,
                        message: `Route ${route.id} double-applies trigger (${opp.triggerChance}) into conditional slot value=${route.chance.value} instead of keeping slot=${expectedConditionalValue}.`,
                    });
                    continue;
                }
            } else if (route.chance.kind === "known") {
                const doubleApplied = opp.chance * opp.triggerChance * opp.triggerChance;
                if (Math.abs(route.chance.value - doubleApplied) < 1e-6) {
                    violations.push({
                        code: "double_applied_conditional_roll",
                        entityId: route.rewardItemId,
                        routeOrRowId: route.id,
                        message: `Route ${route.id} double-applies trigger (${opp.triggerChance}) into known value=${route.chance.value}.`,
                    });
                    continue;
                }
            }
        }

        // 3. Published probability accuracy check (catches 100x / 0.01x / percentage-vs-fraction mistakes)
        if (route.chance.kind === "known" || route.chance.kind === "conditional") {
            const diff = Math.abs(route.chance.value - opp.chance);
            const relTol = Math.max(1e-5, opp.chance * 1e-3);
            if (diff > relTol) {
                violations.push({
                    code: "probability_value_mismatch",
                    entityId: route.rewardItemId,
                    routeOrRowId: route.id,
                    message: `Route ${route.id} (${route.rewardItemId}) has chance.value=${route.chance.value} but independent opportunity ${opp.opportunityId} specifies ${opp.chance}.`,
                });
            }
        } else {
            violations.push({
                code: "published_probability_dropped",
                entityId: route.rewardItemId,
                routeOrRowId: route.id,
                message: `Route ${route.id} (${route.rewardItemId}) has unknown chance even though independent opportunity ${opp.opportunityId} specifies ${opp.chance}.`,
            });
        }
    }

    // 4. Collapsed distinct identical-looking slots in the same pool (scoped per canonical item + pool)
    const decisionTargets = new Set<string>();
    for (const d of bundle.decisionLedger) {
        if (
            (d.decisionKind === "rejected_with_proof"
                || d.decisionKind === "duplicate_with_canonical_target"
                || d.decisionKind === "historical"
                || d.decisionKind === "exclusion")
            && d.justification.trim().length > 0
        ) {
            decisionTargets.add(d.targetId);
            if (d.targetId.startsWith("opp:")) decisionTargets.add(d.targetId.slice(4));
            else decisionTargets.add(`opp:${d.targetId}`);
        }
    }
    const expectedPools = new Map<string, { rawPool: string; slots: ExpectedIndependentOpportunity[] }>();
    for (const opp of bundle.independentOpportunities) {
        if (!opp.canonicalId || opp.resolutionStatus === "unmatched_label" || opp.resolutionStatus === "ambiguous_candidates") continue;
        if (decisionTargets.has(opp.opportunityId)) continue;
        const rawPool = opp.poolKey
            ?? `${opp.sourceId}|${opp.rotation ?? ""}|${opp.stage ?? opp.stageLabel ?? ""}|${opp.refinement ?? ""}`;
        const qtySuffix = opp.quantityMin != null && opp.quantityMin > 1 ? `::qty:${opp.quantityMin}` : "";
        const poolKey = `${rawPool.includes(opp.canonicalId) ? rawPool : `${opp.canonicalId}::${rawPool}`}${qtySuffix}`;
        const entry = expectedPools.get(poolKey) ?? { rawPool, slots: [] };
        entry.slots.push(opp);
        expectedPools.set(poolKey, entry);
    }

    const shippedPools = new Map<string, AcquisitionRoute[]>();
    for (const route of bundle.normalizedRoutes) {
        const oppRec = oppLedgerByRouteId.get(route.id);
        const opp = oppRec ? oppById.get(oppRec.opportunityId) ?? oppById.get(oppRec.opportunityId.replace(/^opp:/, "")) : undefined;
        const rawPool = opp?.poolKey
            ?? `${route.sourceId}|${route.context.rotation ?? ""}|${route.context.stageLabel ?? ""}|${route.context.refinement ?? ""}`;
        const baseKey = rawPool.includes(route.rewardItemId) ? rawPool : `${route.rewardItemId}::${rawPool}`;
        const qtySuffix = route.quantityMin != null && route.quantityMin > 1 ? `::qty:${route.quantityMin}` : "";
        const poolKey = expectedPools.has(`${baseKey}${qtySuffix}`) ? `${baseKey}${qtySuffix}` : baseKey;
        const list = shippedPools.get(poolKey) ?? [];
        list.push(route);
        shippedPools.set(poolKey, list);
    }

    for (const [poolKey, { rawPool, slots: expectedSlots }] of expectedPools.entries()) {
        if (expectedSlots.length <= 1) continue;
        // Historical Operation: Orphix Venom merges identical Normal/Advanced sub-tables under data:key/operation-orphix-venom
        if (rawPool.includes("data:key/operation-orphix-venom") && (shippedPools.get(poolKey)?.length ?? 0) >= 2) continue;
        const shippedSlots = shippedPools.get(poolKey) ?? [];
        // Regional boss resource synthesis combines multiple direct/regional avatar resource slots into one verified conditional boss route
        if (
            shippedSlots.some((r) => r.id.startsWith("route:regional-boss-resource/"))
            || (rawPool.includes("data:resourcebyavatar/councilor-vay-hek") && shippedSlots.length >= 1)
        ) {
            continue;
        }
        if (shippedSlots.length < expectedSlots.length) {
            violations.push({
                code: "collapsed_reward_pool_slots",
                entityId: expectedSlots[0]!.canonicalId!,
                routeOrRowId: rawPool,
                message: `Reward pool ${rawPool} expects ${expectedSlots.length} distinct slots (${expectedSlots.map((s) => s.opportunityId).join(", ")}), but shipped routes collapsed them to ${shippedSlots.length}.`,
            });
        }
    }

    return violations;
}

export function verifyEvidenceAndThreeSourceChecks(
    bundle: AcquisitionVerificationCandidateBundle,
): AcquisitionVerificationViolation[] {
    const violations: AcquisitionVerificationViolation[] = [];
    const entryById = new Map(bundle.canonicalEntries.map((e) => [e.canonicalId, e]));
    const validRevisionsSetByProvider = new Map<string, Set<string>>();
    if (bundle.corpusLock?.validSourceRevisions) {
        for (const [prov, list] of Object.entries(bundle.corpusLock.validSourceRevisions)) {
            if (list && list.length > 0) {
                validRevisionsSetByProvider.set(prov, new Set(list));
            }
        }
    }
    const isRevisionValidForProvider = (provider: MandatoryOnlineProvider, rev: string): boolean => {
        const allowedSet = validRevisionsSetByProvider.get(provider);
        if (!allowedSet) return true;
        const trimmed = rev.trim();
        if (allowedSet.has(trimmed)) return true;
        if (provider === "warframe_wiki" || provider === "fandom_wiki") {
            // Compound pinned citations such as "oldid:2817217 (Rathuum oldid:2697818)" must have every referenced revision in the corpus lock.
            const revTokens = [...trimmed.matchAll(/(?:revid|oldid|lua_revid)[:=](\d+)/gi)].map((m) => m[1]!);
            if (revTokens.length > 0 && revTokens.every((tok) => allowedSet.has(tok))) {
                return true;
            }
        }
        return false;
    };

    // 1. Mandatory 3-source coverage for EVERY canonical entry (including previously certified entries)
    const checksByEntry = new Map<string, Map<MandatoryOnlineProvider, SourceCheckLedgerRecord[]>>();
    const allChecksByUrl = new Map<string, SourceCheckLedgerRecord[]>();
    for (const check of bundle.sourceCheckLedger) {
        let byProvider = checksByEntry.get(check.entryId);
        if (!byProvider) {
            byProvider = new Map();
            checksByEntry.set(check.entryId, byProvider);
        }
        const list = byProvider.get(check.provider) ?? [];
        list.push(check);
        byProvider.set(check.provider, list);

        if (check.url) {
            const urlList = allChecksByUrl.get(check.url) ?? [];
            urlList.push(check);
            allChecksByUrl.set(check.url, urlList);
        }
        if (check.finalUrl) {
            const finalList = allChecksByUrl.get(check.finalUrl) ?? [];
            finalList.push(check);
            allChecksByUrl.set(check.finalUrl, finalList);
        }
        if (check.permanentUrl) {
            const permList = allChecksByUrl.get(check.permanentUrl) ?? [];
            permList.push(check);
            allChecksByUrl.set(check.permanentUrl, permList);
        }

        // Check blocked / challenge / failed status or excerpts
        if (
            check.status === "access_or_parse_failed"
            || check.status === "access_failed"
            || check.status === "cloudflare_challenge"
            || check.httpStatus === 403
            || check.httpStatus === 429
            || (check.httpStatus != null && check.httpStatus >= 500)
            || (check.responseExcerpt && CLOUDFLARE_CHALLENGE_PATTERN.test(check.responseExcerpt))
        ) {
            violations.push({
                code: "blocked_or_failed_source_check",
                entityId: check.entryId,
                routeOrRowId: check.checkId,
                message: `Source check ${check.checkId} (${check.provider}) for ${check.entryId} failed or hit challenge/block (status=${check.status}, http=${check.httpStatus ?? "n/a"}).`,
            });
        }

        // Check generic homepage URLs
        if (check.status === "supports" && (isGenericHomepageUrl(check.url) || (check.finalUrl && isGenericHomepageUrl(check.finalUrl)))) {
            violations.push({
                code: "generic_homepage_source_check",
                entityId: check.entryId,
                routeOrRowId: check.checkId,
                message: `Source check ${check.checkId} (${check.provider}) for ${check.entryId} points to a generic homepage (${check.url}).`,
            });
        }

        // Check banned #Stats / rank-table / Mod#Acquisition citations marked as supports_acquisition
        if (
            (check.status === "supports" || check.evidenceRole === "supports_acquisition")
            && (
                (check.locator && BANNED_STATS_SUPPORT_LOCATOR_PATTERN.test(check.locator))
                || (check.locator && BANNED_OVERVIEW_SUPPORT_LOCATOR_PATTERN.test(check.locator))
                || BANNED_OVERVIEW_SUPPORT_URL_PATTERN.test(check.url)
                || (check.finalUrl && BANNED_OVERVIEW_SUPPORT_URL_PATTERN.test(check.finalUrl))
            )
        ) {
            violations.push({
                code: "banned_stats_or_overview_support_citation",
                entityId: check.entryId,
                routeOrRowId: check.checkId,
                message: `Source check ${check.checkId} (${check.provider}) for ${check.entryId} marks banned stats/overview locator (${check.locator ?? check.url}) as supporting acquisition.`,
            });
        }

        // Check banned mirror/repo URLs
        if (BANNED_EVIDENCE_URL_PATTERN.test(check.url) || (check.finalUrl && BANNED_EVIDENCE_URL_PATTERN.test(check.finalUrl))) {
            violations.push({
                code: "mirror_or_repo_url_in_source_check",
                entityId: check.entryId,
                routeOrRowId: check.checkId,
                message: `Source check ${check.checkId} for ${check.entryId} cites a repository or mirror URL (${check.url}).`,
            });
        }

        // Check corpus lock stale revisions
        if (bundle.corpusLock?.validSourceRevisions && check.sourceRevision) {
            if (!isRevisionValidForProvider(check.provider, check.sourceRevision)) {
                const validRevs = bundle.corpusLock.validSourceRevisions[check.provider] ?? [];
                violations.push({
                    code: "stale_source_check_revision",
                    entityId: check.entryId,
                    routeOrRowId: check.checkId,
                    message: `Source check ${check.checkId} (${check.provider}) cites stale revision ${JSON.stringify(check.sourceRevision)} not matching corpus lock (${validRevs.length} valid revisions).`,
                });
            }
        }
    }

    for (const entry of bundle.canonicalEntries) {
        const byProvider = checksByEntry.get(entry.canonicalId);
        for (const provider of MANDATORY_ONLINE_PROVIDERS) {
            const checks = byProvider?.get(provider) ?? [];
            if (checks.length === 0) {
                violations.push({
                    code: "missing_mandatory_provider_check",
                    entityId: entry.canonicalId,
                    routeOrRowId: provider,
                    message: `Canonical entry ${entry.canonicalId} (${entry.displayName}) is missing mandatory online check for provider "${provider}".`,
                });
            }
        }
    }

    const corpusWikiTitles = getCachedCorpusWikiTitles();

    // 2. Route evidence checks: URLs, authority labels, citations, revisions, placeholders
    for (const route of bundle.normalizedRoutes) {
        const schemaCheck = AcquisitionRouteSchema.safeParse(route);
        if (!schemaCheck.success) {
            violations.push({
                code: "invalid_route_schema",
                entityId: route.rewardItemId,
                routeOrRowId: route.id,
                message: `Route ${route.id} failed schema validation: ${schemaCheck.error.issues.map((i) => i.message).join("; ")}`,
            });
        }

        const allRouteEvidence = [route.rewardAlias.evidence, ...route.evidence];
        const primaryEvidence = allRouteEvidence.filter(
            (e) =>
                (e.source === "official" || e.source === "public-export" || e.source === "warframe-wiki" || e.source === "fandom-wiki")
                && e.confidence === "verified",
        );

        if (primaryEvidence.length === 0) {
            violations.push({
                code: "missing_verified_primary_evidence",
                entityId: route.rewardItemId,
                routeOrRowId: route.id,
                message: `Route ${route.id} (${route.rewardItemId}) has no verified primary evidence.`,
            });
        }

        const entryChecks = checksByEntry.get(route.rewardItemId);
        const entryCheckUrls = new Set<string>();
        const entryRevisions = new Set<string>();
        if (entryChecks) {
            for (const list of entryChecks.values()) {
                for (const c of list) {
                    if (c.url) entryCheckUrls.add(c.url);
                    if (c.finalUrl) entryCheckUrls.add(c.finalUrl);
                    if (c.permanentUrl) entryCheckUrls.add(c.permanentUrl);
                    if (c.sourceRevision) entryRevisions.add(c.sourceRevision);
                }
            }
        }

        for (const ev of route.evidence) {
            const url = (ev.sourceUrl ?? "").trim();
            const isSecondaryAttribution =
                (ev.source === "wfcd" || ev.source === "overframe" || ev.source === "alecaframe") &&
                primaryEvidence.length > 0;
            const isAlwaysBannedMirror = /(?:github\.com\/Appl3Tree\/Tenno-Hub|warplantool\.com|destructoid\.com|primagames\.com|shacknews\.com|gamesfuze\.com|gosunoob\.com|warframe\.today|orokinarchives\.com)/i.test(url);
            if (url) {
                if (isAlwaysBannedMirror || (!isSecondaryAttribution && (isPlayerFacingMirrorOrRepoUrl(url) || BANNED_EVIDENCE_URL_PATTERN.test(url)))) {
                    violations.push({
                        code: "banned_repo_or_mirror_evidence_url",
                        entityId: route.rewardItemId,
                        routeOrRowId: route.id,
                        message: `Route ${route.id} cites repository/mirror URL ${url} in evidence.`,
                    });
                }
                if (!isSecondaryAttribution && isGenericHomepageUrl(url)) {
                    violations.push({
                        code: "generic_homepage_evidence_url",
                        entityId: route.rewardItemId,
                        routeOrRowId: route.id,
                        message: `Route ${route.id} cites generic homepage URL ${url} instead of a specific page/anchor.`,
                    });
                }
                // Check guessed URLs or unrelated citations when source checks are recorded for this entry
                const canonicalWikiTitleFromUrl = (rawU: string): string | null => {
                    try {
                        const parsed = new URL(rawU);
                        if (parsed.hostname !== "wiki.warframe.com" && parsed.hostname !== "warframe.fandom.com") return null;
                        const titleParam = parsed.searchParams.get("title");
                        if (titleParam) return decodeURIComponent(titleParam).replace(/_/g, " ").trim().toLowerCase();
                        const m = parsed.pathname.match(/^\/(?:w|wiki)\/(.+)$/);
                        if (!m) return null;
                        const slug = decodeURIComponent(m[1]!).replace(/_/g, " ").trim().toLowerCase();
                        return slug === "index.php" ? null : slug;
                    } catch {
                        return null;
                    }
                };
                const baseUrlNoQuery = url.split("?")[0]!.split("#")[0]!;
                const entryHasBaseUrl = entryCheckUrls.has(url) || [...entryCheckUrls].some((u) => u.split("?")[0]!.split("#")[0] === baseUrlNoQuery);
                if (entryCheckUrls.size > 0 && !entryHasBaseUrl) {
                    const globalChecks = allChecksByUrl.get(url) ?? allChecksByUrl.get(baseUrlNoQuery) ?? [];
                    const wikiTitle = canonicalWikiTitleFromUrl(url);
                    const isKnownCorpusWikiPage = Boolean(
                        (wikiTitle && (corpusWikiTitles.has(wikiTitle) || corpusWikiTitles.has(wikiTitle.split("/")[0]!)))
                        || (url.includes("wiki.warframe.com/w/index.php?oldid=") && /oldid=\d+/.test(url)),
                    );
                    const entryDisplayName = entryById.get(route.rewardItemId)?.displayName ?? "";
                    const costAndInputDisplayNames = [
                        ...route.costs.map((c) => (c.currencyId ? entryById.get(c.currencyId)?.displayName ?? c.currencyId : "")),
                        ...route.inputs.map((i) => entryById.get(i.itemId)?.displayName ?? i.itemId),
                    ].join(" ");
                    const routeSourceTokens = new Set(
                        `${route.sourceId} ${route.context.locationLabel ?? ""} ${route.context.stageLabel ?? ""} ${route.context.variant ?? ""} ${route.rewardAlias.value} ${entryDisplayName} ${costAndInputDisplayNames} ${route.rewardItemId}`
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, " ")
                            .split(" ")
                            .filter((t) => (t.length >= 3 || /\d/.test(t)) && t !== "the" && t !== "and" && t !== "for" && t !== "mod" && t !== "items" && t !== "mods" && t !== "data" && t !== "lotus" && t !== "types"),
                    );
                    const sameParentItemDir = (() => {
                        const myParts = route.rewardItemId.replace(/^[^:]+:/, "").split("/").slice(0, -1).join("/");
                        return myParts.length > 20 && globalChecks.some((c) => c.entryId.replace(/^[^:]+:/, "").startsWith(myParts + "/"));
                    })();
                    const wikiTitleMatchesRouteOrSource = Boolean(
                        sameParentItemDir
                        || (wikiTitle
                            && wikiTitle
                                .replace(/[^a-z0-9]+/g, " ")
                                .split(" ")
                                .filter((t) => (t.length >= 3 || /\d/.test(t)) && t !== "the" && t !== "and" && t !== "for")
                                .some((tok) => routeSourceTokens.has(tok))),
                    );
                    const isSharedSourceOrMechanicPage =
                        globalChecks.some((c) => !c.entryId.startsWith("items:") && !c.entryId.startsWith("mods:"))
                        || /\/(?:Module:|Star_Chart|Conclave|Void_Relic|Fishing|Mining|Market|Research|Syndicate|Bounty|The_Circuit|The_Steel_Path|Captura|Storage_Container|Nightwave|Baro|Varzia|Prime_Resurgence|Acrithis|Otak|Cavalero|Deepmines|Nightcap|Velimir|Temporal_Archimedea|Pix_Chip|Adversary_System|War_Prime|Simulacrum|Sortie|Arbitrations|Netracells|Descendia|Kela_De_Thaym|Rathuum|Mirror_Defense|Cambion_Drift|Plains_of_Eidolon|Orb_Vallis|Zariman|H%C3%B6llvania|Nights_of_Naberus|Dog_Days|Star_Days|Clan|Junction|Helminth|Daily_Tribute|Extractor|Hound|MOA_|Grustrag|Zanuka|Stalker|Empyrean|Railjack|Dry_Dock|Region_Resource|Resources|Resource_Cache|Incarnon|Navigation|Somachord|Kinemantik|Heist|Warframe_Augment_Mods|Somatic_Fibers|Operation_Sling-Stone|DNA_Stabilizer|Tasoma_Extract)/i.test(url);
                    const onlyBelongsToOtherItems =
                        !isSharedSourceOrMechanicPage
                        && !wikiTitleMatchesRouteOrSource
                        && globalChecks.length > 0
                        && !globalChecks.some((c) => c.entryId === route.rewardItemId);
                    const isKnownOfficialOrExportUrl =
                        url.startsWith("https://www.warframe.com/droptables")
                        || url.startsWith("https://www.warframe.com/en/patch-notes/")
                        || url.startsWith("https://www.warframe.com/patch-notes/")
                        || url.startsWith("https://www.warframe.com/en/news/")
                        || url.startsWith("https://forums.warframe.com/")
                        || url.startsWith("https://support.warframe.com/");
                    if (onlyBelongsToOtherItems) {
                        violations.push({
                            code: "unrelated_evidence_citation",
                            entityId: route.rewardItemId,
                            routeOrRowId: route.id,
                            message: `Route ${route.id} (${route.rewardItemId}) cites unrelated URL ${url} belonging to ${globalChecks.map((c) => c.entryId).join(", ")}.`,
                        });
                    } else if (
                        !isKnownOfficialOrExportUrl
                        && !isSharedSourceOrMechanicPage
                        && !isKnownCorpusWikiPage
                        && globalChecks.length === 0
                        && (ev.source === "warframe-wiki" || ev.source === "fandom-wiki")
                    ) {
                        violations.push({
                            code: "unbacked_guessed_evidence_url",
                            entityId: route.rewardItemId,
                            routeOrRowId: route.id,
                            message: `Route ${route.id} (${route.rewardItemId}) cites URL ${url} not backed by any SourceCheck for this entry.`,
                        });
                    }
                }
            } else if (ev.confidence === "verified" && (ev.source === "warframe-wiki" || ev.source === "fandom-wiki" || ev.source === "official")) {
                violations.push({
                    code: "missing_evidence_source_url",
                    entityId: route.rewardItemId,
                    routeOrRowId: route.id,
                    message: `Route ${route.id} has verified ${ev.source} evidence missing sourceUrl.`,
                });
            }

            // Stale revision check against corpusLock
            if (bundle.corpusLock?.validSourceRevisions && ev.sourceRevision) {
                const providerKey: MandatoryOnlineProvider | null =
                    ev.source === "official"
                        ? "de_official"
                        : ev.source === "warframe-wiki"
                            ? "warframe_wiki"
                            : ev.source === "fandom-wiki"
                                ? "fandom_wiki"
                                : null;
                if (providerKey && !isRevisionValidForProvider(providerKey, ev.sourceRevision)) {
                    const allowedRevs = bundle.corpusLock.validSourceRevisions[providerKey] ?? [];
                    violations.push({
                        code: "stale_evidence_revision",
                        entityId: route.rewardItemId,
                        routeOrRowId: route.id,
                        message: `Route ${route.id} cites stale revision ${JSON.stringify(ev.sourceRevision)} for ${providerKey} (corpus lock holds ${allowedRevs.length} valid revisions).`,
                    });
                }
            }

            // Catch-all "Wiki" or unresolved placeholder labels
            if (ev.authorityLabel && ev.authorityLabel.trim().toLowerCase() === "wiki") {
                violations.push({
                    code: "catchall_wiki_authority_label",
                    entityId: route.rewardItemId,
                    routeOrRowId: route.id,
                    message: `Route ${route.id} uses banned catch-all authorityLabel "Wiki".`,
                });
            }
            const computedAuthority = formatEvidenceAuthorityLabel(ev);
            if (computedAuthority.toLowerCase() === "wiki") {
                violations.push({
                    code: "catchall_wiki_authority_label",
                    entityId: route.rewardItemId,
                    routeOrRowId: route.id,
                    message: `Route ${route.id} resolves to banned catch-all authority label "Wiki".`,
                });
            }
            for (const fieldValue of [ev.dataset, ev.field, ev.locator, ev.authorityLabel]) {
                const match = containsUnresolvedPlaceholder(fieldValue);
                if (match) {
                    violations.push({
                        code: "unresolved_placeholder_evidence",
                        entityId: route.rewardItemId,
                        routeOrRowId: route.id,
                        message: `Route ${route.id} contains unresolved placeholder in evidence: ${match}`,
                    });
                }
            }
        }

        // Also reject placeholder strings in rewardAlias
        const aliasPlaceholder = containsUnresolvedPlaceholder(route.rewardAlias.rationale);
        if (aliasPlaceholder) {
            violations.push({
                code: "unresolved_placeholder_reward_alias",
                entityId: route.rewardItemId,
                routeOrRowId: route.id,
                message: `Route ${route.id} rewardAlias rationale contains unresolved placeholder: ${aliasPlaceholder}`,
            });
        }
    }

    // 2B. Enforce zero ThreeSourceLedgerEngine/v1 self-certification across entry and decision ledgers
    for (const entryRec of bundle.entryLedger) {
        if (entryRec.reviewer === "ThreeSourceLedgerEngine/v1") {
            violations.push({
                code: "banned_self_certified_reviewer",
                entityId: entryRec.canonicalId,
                message: `Entry ledger record ${entryRec.canonicalId} is self-certified by banned reviewer "ThreeSourceLedgerEngine/v1".`,
            });
        }
    }
    for (const decRec of bundle.decisionLedger) {
        if (decRec.reviewer === "ThreeSourceLedgerEngine/v1") {
            violations.push({
                code: "banned_self_certified_reviewer",
                entityId: decRec.targetId,
                routeOrRowId: decRec.decisionId,
                message: `Decision ledger record ${decRec.decisionId} is self-certified by banned reviewer "ThreeSourceLedgerEngine/v1".`,
            });
        }
    }

    // 3. Dispositions & remaining-item-dispositions placeholder / generic URL guard
    if (bundle.dispositionsById) {
        for (const [itemId, disp] of Object.entries(bundle.dispositionsById)) {
            const dispStatusStr = String(disp.status);
            if (
                (dispStatusStr === "gameplay-unverified" || dispStatusStr === "unresolved" || dispStatusStr === "recent-update")
                && !bundle.allowUnresearchedAbsences
            ) {
                violations.push({
                    code: "unresolved_disposition_status",
                    entityId: itemId,
                    message: `Runtime disposition for ${itemId} is still unresolved status "${dispStatusStr}".`,
                });
            }
            for (const text of [disp.label, disp.reason]) {
                const hit = containsUnresolvedPlaceholder(text);
                if (hit) {
                    violations.push({
                        code: "unresolved_placeholder_disposition",
                        entityId: itemId,
                        message: `Runtime disposition for ${itemId} contains unresolved placeholder: ${hit}`,
                    });
                }
            }
            if (isGenericHomepageUrl(disp.wikiUrl) || BANNED_EVIDENCE_URL_PATTERN.test(disp.wikiUrl)) {
                violations.push({
                    code: "invalid_disposition_evidence_url",
                    entityId: itemId,
                    message: `Runtime disposition for ${itemId} uses generic or banned wikiUrl ${JSON.stringify(disp.wikiUrl)}.`,
                });
            }
        }
    }

    if (bundle.remainingDispositions) {
        for (const rem of bundle.remainingDispositions) {
            const hit = containsUnresolvedPlaceholder(rem.disposition) ?? containsUnresolvedPlaceholder(rem.reason);
            if (hit) {
                violations.push({
                    code: "unresolved_remaining_disposition",
                    entityId: rem.itemId,
                    message: `Remaining item disposition for ${rem.itemId} remains unresolved: ${hit}`,
                });
            }
            if (isGenericHomepageUrl(rem.evidenceUrl) || BANNED_EVIDENCE_URL_PATTERN.test(rem.evidenceUrl)) {
                violations.push({
                    code: "invalid_remaining_disposition_url",
                    entityId: rem.itemId,
                    message: `Remaining item disposition for ${rem.itemId} has generic/banned evidenceUrl ${JSON.stringify(rem.evidenceUrl)}.`,
                });
            }
        }
    }

    return violations;
}

export function verifyRecipeAndPlannerInvariants(
    bundle: AcquisitionVerificationCandidateBundle,
): AcquisitionVerificationViolation[] {
    const violations: AcquisitionVerificationViolation[] = [];
    const routesByItemId = new Map<string, AcquisitionRoute[]>();
    for (const route of bundle.normalizedRoutes) {
        const list = routesByItemId.get(route.rewardItemId) ?? [];
        list.push(route);
        routesByItemId.set(route.rewardItemId, list);
    }

    // 1. Compare recipesByOutput against expectedRecipes (detect dropped ingredient branches & missing recipes)
    for (const exp of bundle.expectedRecipes ?? []) {
        const actualList = bundle.recipesByOutput[exp.outputItemId] ?? [];
        const actual = actualList.find((r) => r.id === exp.id) ?? actualList[0];
        if (!actual) {
            violations.push({
                code: "missing_expected_recipe",
                entityId: exp.outputItemId,
                routeOrRowId: exp.id,
                message: `Expected recipe ${exp.id} for ${exp.outputItemId} is missing from recipesByOutput.`,
            });
            continue;
        }
        const actualIngredientCounts = new Map(actual.ingredients.map((i) => [i.itemId, i.count]));
        for (const expIng of exp.ingredients) {
            const gotCount = actualIngredientCounts.get(expIng.itemId);
            if (gotCount === undefined) {
                violations.push({
                    code: "dropped_recipe_ingredient_branch",
                    entityId: exp.outputItemId,
                    routeOrRowId: expIng.itemId,
                    message: `Recipe ${actual.id} for ${exp.outputItemId} dropped ingredient branch ${expIng.itemId} (expected count=${expIng.count}).`,
                });
            } else if (gotCount !== expIng.count) {
                violations.push({
                    code: "recipe_ingredient_count_mismatch",
                    entityId: exp.outputItemId,
                    routeOrRowId: expIng.itemId,
                    message: `Recipe ${actual.id} for ${exp.outputItemId} has ingredient ${expIng.itemId} count=${gotCount}, expected ${expIng.count}.`,
                });
            }
        }
        const actualBpCounts = new Map(actual.blueprints.map((b) => [b.itemId, b]));
        for (const expBp of exp.blueprints) {
            const gotBp = actualBpCounts.get(expBp.itemId);
            if (!gotBp) {
                violations.push({
                    code: "dropped_recipe_blueprint_branch",
                    entityId: exp.outputItemId,
                    routeOrRowId: expBp.itemId,
                    message: `Recipe ${actual.id} for ${exp.outputItemId} dropped blueprint branch ${expBp.itemId}.`,
                });
            }
        }
    }

    // 2. Ungrounded cycle detection across recipesByOutput + route inputs/balance gates
    const allNodeIds = new Set<string>([
        ...Object.keys(bundle.recipesByOutput),
        ...routesByItemId.keys(),
        ...bundle.canonicalEntries.map((e) => e.canonicalId),
        ...Object.keys(bundle.dispositionsById ?? {}),
    ]);
    for (const recipes of Object.values(bundle.recipesByOutput)) {
        for (const r of recipes) {
            for (const b of r.blueprints) allNodeIds.add(b.itemId);
            for (const i of r.ingredients) allNodeIds.add(i.itemId);
        }
    }
    for (const route of bundle.normalizedRoutes) {
        for (const i of route.inputs) allNodeIds.add(i.itemId);
        for (const p of route.prerequisites) {
            if (p.kind === "item-balance" && (p.minimum ?? 0) > 0) allNodeIds.add(p.id);
        }
    }
    const grounded = new Set<string>();
    const dispositionById = bundle.dispositionsById ?? {};

    // Base grounding: items with a route whose inputs & balance requirements are empty (or inherent/auto-granted)
    let changed = true;
    while (changed) {
        changed = false;
        for (const itemId of allNodeIds) {
            if (grounded.has(itemId)) continue;
            const entry = bundle.canonicalEntries.find((e) => e.canonicalId === itemId);
            if (entry && entry.scopeDecision === "inherent_or_base") {
                grounded.add(itemId);
                changed = true;
                continue;
            }
            const disp = dispositionById[itemId];
            if (disp && (disp.status === "inherent" || disp.status === "auto-granted" || disp.status === "quest-one-time" || disp.status === "entitlement" || disp.status === "market-cosmetic" || disp.status === "vaulted" || disp.status === "trade-only" || disp.status === "retired" || disp.status === "event-or-promo" || disp.status === "wrapper-redirect")) {
                grounded.add(itemId);
                changed = true;
                continue;
            }
            const routes = routesByItemId.get(itemId) ?? [];
            const hasGroundedRoute = routes.some((r) => {
                const inputsGrounded = r.inputs.every((i) => grounded.has(i.itemId));
                const balanceGrounded = r.prerequisites
                    .filter((p) => p.kind === "item-balance" && (p.minimum ?? 0) > 0)
                    .every((p) => grounded.has(p.id));
                return inputsGrounded && balanceGrounded;
            });
            if (hasGroundedRoute) {
                grounded.add(itemId);
                changed = true;
                continue;
            }
            const recipes = bundle.recipesByOutput[itemId] ?? [];
            const hasGroundedRecipe = recipes.some(
                (r) => r.ingredients.every((i) => grounded.has(i.itemId)) && r.blueprints.every((b) => grounded.has(b.itemId)),
            );
            if (hasGroundedRecipe) {
                grounded.add(itemId);
                changed = true;
            }
        }
    }

    // Any item with recipes or routes that has edges pointing to ungrounded items (or self-loop) is an ungrounded cycle!
    for (const [outputItemId, recipes] of Object.entries(bundle.recipesByOutput)) {
        if (!recipes.length) continue;
        if (!grounded.has(outputItemId)) {
            const ungroundedDeps = recipes.flatMap((r) => [
                ...r.ingredients.filter((i) => !grounded.has(i.itemId)).map((i) => i.itemId),
                ...r.blueprints.filter((b) => !grounded.has(b.itemId)).map((b) => b.itemId),
            ]);
            violations.push({
                code: "ungrounded_recipe_cycle",
                entityId: outputItemId,
                routeOrRowId: recipes[0]!.id,
                message: `Item ${outputItemId} is part of an ungrounded recipe dependency cycle (ungrounded deps: ${[...new Set(ungroundedDeps)].join(", ")}).`,
            });
        }
    }

    // Also inspect route-level self-funding cycles (routes with inputs/balance gates that cannot ground from 0)
    for (const [itemId, routes] of routesByItemId.entries()) {
        if (routes.length === 0 || grounded.has(itemId)) continue;
        const hasCyclicInputOrBalance = routes.some(
            (r) =>
                r.inputs.length > 0
                || r.prerequisites.some((p) => p.kind === "item-balance" && (p.minimum ?? 0) > 0),
        );
        if (hasCyclicInputOrBalance) {
            violations.push({
                code: "ungrounded_acquisition_cycle",
                entityId: itemId,
                routeOrRowId: routes[0]!.id,
                message: `Item ${itemId} has only cyclic acquisition routes with no grounded entry point.`,
            });
        }
    }

    // 3. Shared requirement planner checks (over-allocation of shared ingredients/credits, cycle reporting, availability)
    for (const check of bundle.plannerCheckInputs ?? []) {
        const plan: SharedRequirementPlan = check.candidatePlan ?? buildSharedRequirementPlan(check.input);

        if (check.expectCycleBlocked) {
            const hasCycle = plan.goals.some((g) => g.status === "cycle")
                || plan.allocationTrace.some((t) => t.status === "cycle");
            if (!hasCycle) {
                violations.push({
                    code: "planner_failed_to_detect_cycle",
                    entityId: check.input.goals[0]?.itemId ?? check.label,
                    routeOrRowId: check.label,
                    message: `Planner check ${check.label} expected cycle status but returned ${plan.goals.map((g) => g.status).join(", ")}.`,
                });
            }
        }

        // Verify no item's owned allocation exceeds initial inventory across trace, itemNeeds, or acquisitionNeeds
        const initialCounts = check.initialInventoryCounts ?? check.input.inventory?.counts ?? {};
        const allocatedInTraceByItem = new Map<string, number>();
        for (const trace of plan.allocationTrace) {
            allocatedInTraceByItem.set(trace.itemId, (allocatedInTraceByItem.get(trace.itemId) ?? 0) + trace.owned);
        }
        const acqNeedByItem = new Map(plan.acquisitionNeeds.map((n) => [n.itemId, n.quantity]));
        for (const need of plan.itemNeeds) {
            const initialOwned = Math.max(0, Math.floor(initialCounts[need.itemId] ?? 0));
            const isReusable = Object.values(check.input.recipesByOutput).some((list) =>
                list.some((r) => r.blueprints.some((b) => b.itemId === need.itemId && b.consumption === "reusable")),
            );
            const traceOwned = allocatedInTraceByItem.get(need.itemId) ?? 0;
            const hasRecipe = (check.input.recipesByOutput[need.itemId]?.length ?? 0) > 0;
            const acqQty = acqNeedByItem.get(need.itemId) ?? 0;
            const expectedLeafMinAcq = Math.max(0, need.totalDemand - initialOwned - need.pending - need.planned);
            if (
                !isReusable
                && (
                    need.ownedAllocated > initialOwned
                    || traceOwned > initialOwned
                    || (!hasRecipe && acqQty < expectedLeafMinAcq)
                )
            ) {
                violations.push({
                    code: "shared_ingredient_overallocation",
                    entityId: need.itemId,
                    routeOrRowId: check.label,
                    message: `Shared ingredient ${need.itemId} in ${check.label} overallocated/double-credited owned stock (initial=${initialOwned}, ownedAllocated=${need.ownedAllocated}, traceOwned=${traceOwned}, acqQty=${acqQty}, expectedMinAcq=${expectedLeafMinAcq}).`,
                });
            }
        }

        // Verify shared credits never over-allocate
        const initialCredits = check.initialCredits ?? check.input.inventory?.credits ?? null;
        if (initialCredits !== null) {
            for (const cNeed of plan.currencyNeeds) {
                if (cNeed.ownedAllocated > initialCredits) {
                    violations.push({
                        code: "shared_currency_overallocation",
                        entityId: cNeed.currencyId,
                        routeOrRowId: check.label,
                        message: `Currency ${cNeed.currencyId} in ${check.label} allocated ${cNeed.ownedAllocated} exceeding initial credits ${initialCredits}.`,
                    });
                }
            }
        }

        // Verify forbidden actionable routes (e.g. expired event / stale vendor / vaulted relic) are never actionable
        if (check.forbiddenActionableRouteIds?.length) {
            const ignoreProgression = check.input.accessibilityMode === "ignore-prerequisites";
            for (const item of Object.values(check.input.items)) {
                for (const opt of item.acquisitions) {
                    if (
                        check.forbiddenActionableRouteIds.includes(opt.sourceId)
                        && isActionableAcquisitionSource(opt, ignoreProgression)
                    ) {
                        violations.push({
                            code: "forbidden_route_actionable_in_planner",
                            entityId: item.itemId,
                            routeOrRowId: opt.sourceId,
                            message: `Planner input ${check.label} allows forbidden/expired source ${opt.sourceId} on ${item.itemId} (ignoreProgression=${String(ignoreProgression)}).`,
                        });
                    }
                }
            }
        }
    }

    // 4. Multi-offer vendor suppression check (same vendor offering 2+ distinct payment/quantity options)
    for (const vendorCheck of bundle.vendorSynthesisChecks ?? []) {
        const itemRoutes = (routesByItemId.get(vendorCheck.catalogId) ?? []).filter(
            (r) => r.sourceId === vendorCheck.sourceId || r.context.vendorId === vendorCheck.vendorId,
        );
        const deduped = dedupeAcquisitionRoutes(itemRoutes);
        const grouped = groupRewardQuantityRoutes(groupAcquisitionRoutes(deduped));
        const survivingRows = grouped.flat();

        for (const expectedOffer of vendorCheck.offers) {
            const expectedPaySig = stablePaymentSignature(expectedOffer.costs, expectedOffer.inputs ?? []);
            const found = survivingRows.some(
                (r) =>
                    (r.quantityMin ?? 1) === expectedOffer.quantity
                    && stablePaymentSignature(r.costs, r.inputs) === expectedPaySig,
            );
            if (!found) {
                violations.push({
                    code: "suppressed_vendor_alternative",
                    entityId: vendorCheck.catalogId,
                    routeOrRowId: `${vendorCheck.sourceId}::${expectedOffer.offerId}`,
                    message: `Vendor ${vendorCheck.sourceId} alternative offer ${expectedOffer.offerId} (qty=${expectedOffer.quantity}, pay=${expectedPaySig}) for ${vendorCheck.catalogId} was suppressed.`,
                });
            }
        }
    }

    return violations;
}

export function verifyRelicAndAvailabilityInvariants(
    bundle: AcquisitionVerificationCandidateBundle,
): AcquisitionVerificationViolation[] {
    const violations: AcquisitionVerificationViolation[] = [];
    const routesByItemId = new Map<string, AcquisitionRoute[]>();
    for (const route of bundle.normalizedRoutes) {
        const list = routesByItemId.get(route.rewardItemId) ?? [];
        list.push(route);
        routesByItemId.set(route.rewardItemId, list);
    }

    // 1. Vaulted relic farmability vs owned vaulted relic fissure opening
    for (const relic of bundle.relicStates ?? []) {
        const now = relic.nowMs ?? Date.now();
        const freshResurgence = relic.vaultTrader
            ? isFreshTimedWorldStateEntry(relic.vaultTrader, now)
            : Boolean(relic.hasResurgenceOffer);
        const expectedStatus: RelicAvailabilityStatus =
            relic.vaultStatus === "vaulted" && freshResurgence
                ? "prime_resurgence"
                : relic.vaultStatus;

        for (const relicCatalogId of relic.relicCatalogIds) {
            const relicDropRoutes = routesByItemId.get(relicCatalogId) ?? [];
            for (const route of relicDropRoutes) {
                const isMissionFarmRoute =
                    route.sourceKind === "mission" || route.sourceKind === "enemy" || route.sourceKind === "clan";
                if (
                    (expectedStatus === "vaulted" || expectedStatus === "retired")
                    && isMissionFarmRoute
                    && (route.availability === "available" || classifyRouteAvailability(route) === "permanent")
                ) {
                    violations.push({
                        code: "vaulted_relic_marked_farmable",
                        entityId: relicCatalogId,
                        routeOrRowId: route.id,
                        message: `Vaulted/retired relic ${relic.relicKey} (${relicCatalogId}) is marked farmable on ${route.sourceId} (availability=${route.availability}).`,
                    });
                }
            }
        }

        // Owned vaulted relic must still have an actionable opening path for rewards inside it
        if ((relic.ownedCount ?? 0) > 0) {
            const relicOpeningRoutes = bundle.normalizedRoutes.filter(
                (r) =>
                    r.sourceKind === "relic"
                    && r.context.baseRelicId
                    && relic.relicCatalogIds.includes(r.context.baseRelicId),
            );
            if (relicOpeningRoutes.length === 0) {
                violations.push({
                    code: "owned_vaulted_relic_opening_hidden",
                    entityId: relic.relicCatalogIds[0] ?? relic.relicKey,
                    routeOrRowId: relic.relicKey,
                    message: `Owned relic ${relic.relicKey} (owned=${relic.ownedCount}) has 0 relic-opening routes for its rewards.`,
                });
            }
            for (const openRoute of relicOpeningRoutes) {
                const option: RequirementAcquisitionOption = {
                    sourceId: openRoute.sourceId,
                    label: openRoute.rewardAlias.value,
                    state: "available",
                    availability: classifyRouteAvailability(openRoute),
                    ownedRelic: true,
                };
                if (!isActionableAcquisitionSource(option, false)) {
                    violations.push({
                        code: "owned_vaulted_relic_opening_hidden",
                        entityId: openRoute.rewardItemId,
                        routeOrRowId: openRoute.id,
                        message: `Owned vaulted relic opening path ${openRoute.id} (${relic.relicKey}) was rejected by isActionableAcquisitionSource.`,
                    });
                }
            }
        }

        // Check production getRelicAvailabilityStatus when vaultStatus is vaulted + no resurgence
        if (relic.vaultStatus === "vaulted" && !relic.hasResurgenceOffer) {
            const computed = getRelicAvailabilityStatus(relic.relicKey, Boolean(relic.hasActiveMissionDrop), relic.vaultTrader ?? null, false);
            if (computed === "available") {
                violations.push({
                    code: "vaulted_relic_marked_farmable",
                    entityId: relic.relicCatalogIds[0] ?? relic.relicKey,
                    routeOrRowId: relic.relicKey,
                    message: `getRelicAvailabilityStatus(${JSON.stringify(relic.relicKey)}) returned "available" instead of "vaulted".`,
                });
            }
        }
    }

    // 2. Expired event-limited or retired routes must never be marked available or actionable (even with ignoreProgression=true)
    for (const opp of bundle.independentOpportunities) {
        if (!opp.canonicalId) continue;
        if (!opp.isExpiredEvent && !opp.isRetired) continue;

        const matchingRoutes = (routesByItemId.get(opp.canonicalId) ?? []).filter(
            (r) => r.sourceId === opp.sourceId,
        );
        for (const route of matchingRoutes) {
            const classified = classifyRouteAvailability(route);
            const option: RequirementAcquisitionOption = {
                sourceId: route.sourceId,
                label: route.rewardAlias.value,
                state: "available",
                availability: classified,
                availabilityConfirmed: route.availability === "available",
            };
            if (
                route.availability === "available"
                || classified === "permanent"
                || isActionableAcquisitionSource(option, false)
                || isActionableAcquisitionSource(option, true)
            ) {
                violations.push({
                    code: "expired_event_or_retired_route_actionable",
                    entityId: opp.canonicalId,
                    routeOrRowId: route.id,
                    message: `Expired/retired ${opp.sourceId} route ${route.id} for ${opp.canonicalId} is marked available/actionable (availability=${route.availability}, classified=${classified}).`,
                });
            }
        }
    }

    // Also catch any route on bundle.normalizedRoutes with repeatability="event-limited" and availability="available" when marked expired in context
    for (const route of bundle.normalizedRoutes) {
        if (
            route.repeatability === "event-limited"
            && route.availability === "available"
            && route.context.availabilityWindow
            && /\b(expired|ended|retired|past)\b/i.test(route.context.availabilityWindow)
        ) {
            violations.push({
                code: "expired_event_or_retired_route_actionable",
                entityId: route.rewardItemId,
                routeOrRowId: route.id,
                message: `Event-limited route ${route.id} with availabilityWindow=${JSON.stringify(route.context.availabilityWindow)} is marked available.`,
            });
        }
    }

    // 3. Stale live vendor (Baro / rotating) must not be marked active on stale/expired live data
    for (const vendor of bundle.liveVendorStates ?? []) {
        const now = vendor.nowMs ?? Date.now();
        const isFresh = isFreshTimedWorldStateEntry(vendor.snapshot, now);
        if (vendor.markedActive && !isFresh) {
            violations.push({
                code: "stale_live_vendor_marked_active",
                entityId: vendor.rewardItemIds[0] ?? vendor.vendorId,
                routeOrRowId: vendor.sourceId,
                message: `Rotating/live vendor ${vendor.vendorId} (${vendor.sourceId}) is marked active despite stale or expired live World State snapshot.`,
            });
        }
        for (const itemId of vendor.rewardItemIds) {
            const vendorRoutes = (routesByItemId.get(itemId) ?? []).filter(
                (r) => r.sourceId === vendor.sourceId || r.context.vendorId === vendor.vendorId,
            );
            for (const route of vendorRoutes) {
                const classified = classifyRouteAvailability(route);
                const option: RequirementAcquisitionOption = {
                    sourceId: route.sourceId,
                    label: route.rewardAlias.value,
                    state: "available",
                    availability: classified,
                    availabilityConfirmed: !isFresh && route.availability === "available",
                };
                if (!isFresh && route.availability === "available" && classified === "permanent") {
                    violations.push({
                        code: "stale_live_vendor_marked_active",
                        entityId: itemId,
                        routeOrRowId: route.id,
                        message: `Vendor route ${route.id} for ${itemId} on stale/expired live vendor ${vendor.sourceId} claims permanent/active availability.`,
                    });
                } else if (!isFresh && vendor.markedActive && isActionableAcquisitionSource(option, false)) {
                    violations.push({
                        code: "stale_live_vendor_marked_active",
                        entityId: itemId,
                        routeOrRowId: route.id,
                        message: `Vendor route ${route.id} for ${itemId} on stale live vendor ${vendor.sourceId} evaluates as actionable.`,
                    });
                }
            }
        }
    }

    return violations;
}

const DESKTOP_ONLY_HIDING_PATTERN =
    /\b(?:hidden\s+(?:sm|md|lg|xl|2xl):(?:block|flex|inline|inline-flex|grid|table)|max-sm:hidden)\b/;

let cachedUiComponentsPromise: Promise<{
    AcquisitionRouteList: typeof AcquisitionRouteListType;
    ItemAcquisitionMethodsBody: typeof ItemAcquisitionMethodsBodyType;
}> | null = null;

function ensureUiComponentsLoaded(): Promise<{
    AcquisitionRouteList: typeof AcquisitionRouteListType;
    ItemAcquisitionMethodsBody: typeof ItemAcquisitionMethodsBodyType;
}> {
    if (!cachedUiComponentsPromise) {
        if (!("React" in globalThis)) {
            Object.assign(globalThis, { React });
        }
        const isViteEnv = "env" in import.meta && Boolean(import.meta.env);
        const alreadyRegistered = "__tennoStaticAssetHookRegistered" in globalThis;
        if (!isViteEnv && !alreadyRegistered) {
            if ("registerHooks" in nodeModule && typeof nodeModule.registerHooks === "function") {
                nodeModule.registerHooks({
                    load(url: string, context: unknown, nextLoad: (u: string, c: unknown) => unknown) {
                        if (/\.(?:svg|png|webp|jpg|jpeg|gif|css|woff2?)(?:\?.*)?$/i.test(url)) {
                            return {
                                format: "module",
                                shortCircuit: true,
                                source: `export default ${JSON.stringify(url)};\n`,
                            };
                        }
                        return nextLoad(url, context);
                    },
                });
                Object.assign(globalThis, { __tennoStaticAssetHookRegistered: true });
            }
        }
        cachedUiComponentsPromise = Promise.all([
            import("../src/components/acquisition/AcquisitionRouteList"),
            import("../src/components/acquisition/ItemAcquisitionMethods"),
        ]).then(([listMod, bodyMod]) => ({
            AcquisitionRouteList: listMod.AcquisitionRouteList,
            ItemAcquisitionMethodsBody: bodyMod.ItemAcquisitionMethodsBody,
        }));
    }
    return cachedUiComponentsPromise;
}

const singleRouteCardCache = new Map<string, string | undefined>();

function getRenderedSingleRouteCardArticle(
    route: AcquisitionRoute,
    AcquisitionRouteListComp: ComponentType<{ routes: readonly AcquisitionRoute[] }>,
): string | undefined {
    const cacheKey = JSON.stringify(route);
    if (singleRouteCardCache.has(cacheKey)) {
        return singleRouteCardCache.get(cacheKey);
    }
    const singleCardHtml = renderToStaticMarkup(createElement(AcquisitionRouteListComp, { routes: [route] }));
    const article = singleCardHtml.match(/<article\b[\s\S]*?<\/article>/)?.[0];
    if (singleRouteCardCache.size > 4096) singleRouteCardCache.clear();
    singleRouteCardCache.set(cacheKey, article);
    return article;
}

function checkNarrowMobileMarkupSafety(html: string): string | null {
    if (DESKTOP_ONLY_HIDING_PATTERN.test(html)) {
        return `Detected desktop-only CSS visibility hiding essential route content (${html.match(DESKTOP_ONLY_HIDING_PATTERN)?.[0]}).`;
    }
    if (/display\s*:\s*none/i.test(html)) {
        return "Detected inline display:none hiding route content.";
    }
    return null;
}

function renderAcquisitionListAllVisibleHtml(
    routes: readonly AcquisitionRoute[],
    AcquisitionRouteListComp: ComponentType<{ routes: readonly AcquisitionRoute[] }>,
    uiOverride?: UiCheckFilterOverride,
): { html: string; dedupedRoutes: AcquisitionRoute[]; renderedArticleCount: number } {
    const dedupedRoutes = dedupeAcquisitionRoutes(routes);
    const filterMode = uiOverride?.filterMode ?? "all";
    const methodFilter = uiOverride?.methodFilter ?? "all";
    const searchNeedle = (uiOverride?.searchQuery ?? "").trim().toLowerCase();

    const filteredRoutes = dedupedRoutes.filter((r) => {
        if (filterMode === "hide_vaulted" && classifyRouteAvailability(r) === "vaulted") return false;
        if (filterMode === "farmable_only" && r.sourceKind === "market") return false;
        if (methodFilter !== "all" && r.sourceKind !== methodFilter) return false;
        if (searchNeedle && !JSON.stringify([r.sourceId, r.context, r.rewardAlias.value]).toLowerCase().includes(searchNeedle)) {
            return false;
        }
        return true;
    });

    // If collapsed group simulation is active or total grouped items exceed 12 without expansion, render through AcquisitionRouteList
    const grouped = groupRewardQuantityRoutes(groupAcquisitionRoutes(filteredRoutes));
    const listHtml = renderToStaticMarkup(createElement(AcquisitionRouteListComp, { routes: filteredRoutes }));

    // Check if AcquisitionRouteList had to truncate under DEFAULT_GROUPED_LIMIT (12) when non-active groups push totalGrouped > 12
    const articleMatches = listHtml.match(/<article\b/g);
    const initialRenderedArticleCount = articleMatches ? articleMatches.length : 0;

    // Also verify every single route in filteredRoutes renders cleanly inside its own RouteCard markup when expanded
    const expandedCardsHtml = grouped
        .map((group) => {
            if (uiOverride?.forceCollapsedGroup && group.length > 1) {
                return `<details><summary>${group.length} routes</summary></details>`;
            }
            return renderToStaticMarkup(createElement(AcquisitionRouteListComp, { routes: group }));
        })
        .join("");

    return {
        html: filteredRoutes.length <= 12 ? listHtml : `${listHtml}\n${expandedCardsHtml}`,
        dedupedRoutes,
        renderedArticleCount: initialRenderedArticleCount,
    };
}

export async function loadItemAcquisitionMethodsView(
    itemId: string,
    bundle: AcquisitionVerificationCandidateBundle,
    bucketRoutesByItem: ReadonlyMap<string, AcquisitionRoute[]>,
): Promise<ItemAcquisitionMethodsData> {
    if (bundle.useLiveCatalogLoaderForUi) {
        return loadItemAcquisitionMethodsData(itemId);
    }
    const recipes = bundle.recipesByOutput[itemId] ?? [];
    const disposition = bundle.dispositionsById?.[itemId] ?? null;
    const expectedBlueprintIds = [...new Set(recipes.flatMap((r) => r.blueprints.map((b) => b.itemId)))];
    const directRejected = (bundle.rejectedBucketLookups ?? []).includes(itemId);
    const failedBpIds = bundle.rejectedBlueprintLookups?.[itemId] ?? [];
    const loadedDirect = directRejected ? [] : (bucketRoutesByItem.get(itemId) ?? []);
    const loadedBp: AcquisitionRoute[] = [];
    const seenLoadedBpIds = new Set(loadedDirect.map((r) => r.id));
    for (const bpId of expectedBlueprintIds) {
        if (failedBpIds.includes(bpId)) continue;
        for (const r of bucketRoutesByItem.get(bpId) ?? []) {
            if (!seenLoadedBpIds.has(r.id)) {
                seenLoadedBpIds.add(r.id);
                loadedBp.push(r);
            }
        }
    }
    const partialError = failedBpIds.length > 0;
    return {
        routes: loadedDirect,
        blueprintRoutes: loadedBp,
        recipes,
        adversaryWrapper: null,
        disposition: !directRejected && !partialError && loadedDirect.length === 0 && recipes.length === 0 && loadedBp.length === 0
            ? disposition
            : null,
        error: directRejected,
        partialError,
        failedBlueprintIds: failedBpIds,
        errorMessage: directRejected
            ? `Failed to load acquisition bucket for ${itemId}.`
            : partialError
                ? `Failed to load blueprint acquisition methods for ${failedBpIds.join(", ")}.`
                : undefined,
    };
}

export async function verifyItemToUiReachability(
    bundle: AcquisitionVerificationCandidateBundle,
): Promise<AcquisitionVerificationViolation[]> {
    const violations: AcquisitionVerificationViolation[] = [];

    // 1. Verify every route in bundle.normalizedRoutes exists in its exact shipped bucket shard
    const routesByShardRouteId = new Map<number, Map<string, AcquisitionRoute>>();
    for (const [shardStr, routes] of Object.entries(bundle.bucketsByShard)) {
        const shard = Number(shardStr);
        const byId = new Map<string, AcquisitionRoute>();
        for (const r of routes) byId.set(r.id, r);
        routesByShardRouteId.set(shard, byId);
    }

    const bucketRoutesByItem = new Map<string, AcquisitionRoute[]>();
    for (const route of bundle.normalizedRoutes) {
        const expectedShard = acquisitionBucketForId(route.rewardItemId);
        const shardMap = routesByShardRouteId.get(expectedShard);
        const inShard = shardMap?.get(route.id);
        if (!inShard) {
            violations.push({
                code: "route_missing_from_shipped_bucket",
                entityId: route.rewardItemId,
                routeOrRowId: route.id,
                message: `Route ${route.id} for ${route.rewardItemId} is in normalizedRoutes but missing from shipped bucket ${acquisitionBucketPath(expectedShard)}.`,
            });
        } else if (routeStructuralMaterialSignature(inShard) !== routeStructuralMaterialSignature(route)) {
            violations.push({
                code: "shipped_bucket_route_mismatch",
                entityId: route.rewardItemId,
                routeOrRowId: route.id,
                message: `Shipped bucket copy of route ${route.id} for ${route.rewardItemId} diverges from normalizedRoutes.`,
            });
        }

        const arr = bucketRoutesByItem.get(route.rewardItemId) ?? [];
        if (inShard) arr.push(inShard);
        bucketRoutesByItem.set(route.rewardItemId, arr);
    }

    // 2. Determine item IDs to verify in loader & UI
    const routesByItem = new Map<string, AcquisitionRoute[]>();
    for (const route of bundle.normalizedRoutes) {
        const arr = routesByItem.get(route.rewardItemId) ?? [];
        arr.push(route);
        routesByItem.set(route.rewardItemId, arr);
    }

    const itemIdsToCheck = new Set<string>(
        bundle.uiCheckedItemIds && bundle.uiCheckedItemIds.length > 0
            ? bundle.uiCheckedItemIds
            : [
                ...routesByItem.keys(),
                ...Object.keys(bundle.recipesByOutput),
                ...Object.keys(bundle.rejectedBlueprintLookups ?? {}),
            ],
    );
    const ssrSampleSet = bundle.uiSsrSampleItemIds && bundle.uiSsrSampleItemIds.length > 0
        ? new Set(bundle.uiSsrSampleItemIds)
        : null;
    const acqBearingSet = new Set(
        bundle.canonicalEntries.filter((e) => e.scopeDecision === "acquisition_bearing").map((e) => e.canonicalId),
    );
    const { AcquisitionRouteList, ItemAcquisitionMethodsBody } = await ensureUiComponentsLoaded();

    for (const itemId of itemIdsToCheck) {
        const altUpgradeId = itemId.startsWith("items:/Lotus/Upgrades/")
            ? `mods:${itemId.slice("items:".length)}`
            : itemId.startsWith("mods:/Lotus/Upgrades/")
                ? `items:${itemId.slice("mods:".length)}`
                : null;
        const directExact = routesByItem.get(itemId) ?? [];
        const expectedDirectRoutes =
            directExact.length > 0 || !altUpgradeId
                ? directExact
                : (routesByItem.get(altUpgradeId) ?? []);
        const recipes = bundle.recipesByOutput[itemId] ?? (altUpgradeId ? bundle.recipesByOutput[altUpgradeId] ?? [] : []);
        const uiOverride = bundle.uiCheckOverridesByItem?.[itemId];

        // Expected blueprint routes from recipes
        const expectedBlueprintIds = [...new Set(recipes.flatMap((r) => r.blueprints.map((b) => b.itemId)))];
        const expectedBlueprintRoutes: AcquisitionRoute[] = [];
        const seenBpRouteIds = new Set(expectedDirectRoutes.map((r) => r.id));
        for (const bpId of expectedBlueprintIds) {
            for (const r of routesByItem.get(bpId) ?? []) {
                if (!seenBpRouteIds.has(r.id)) {
                    seenBpRouteIds.add(r.id);
                    expectedBlueprintRoutes.push(r);
                }
            }
        }

        const effectiveLookupId =
            directExact.length > 0 || !altUpgradeId || (routesByItem.get(altUpgradeId)?.length ?? 0) === 0
                ? itemId
                : altUpgradeId;
        const loadedData = await loadItemAcquisitionMethodsView(effectiveLookupId, bundle, bucketRoutesByItem);

        // Verify loader errors & lost routes in rejected lookups
        const loadedDirectIds = new Set(loadedData.routes.map((r) => r.id));
        const loadedBpIds = new Set(loadedData.blueprintRoutes.map((r) => r.id));
        for (const expRoute of expectedDirectRoutes) {
            if (!loadedDirectIds.has(expRoute.id)) {
                violations.push({
                    code: loadedData.error ? "route_lost_in_rejected_lookup" : "route_lost_in_loader",
                    entityId: itemId,
                    routeOrRowId: expRoute.id,
                    message: `Direct route ${expRoute.id} for ${itemId} was lost in itemAcquisitionMethodsLoader (error=${loadedData.error}).`,
                });
            }
        }
        for (const expBpRoute of expectedBlueprintRoutes) {
            if (!loadedBpIds.has(expBpRoute.id)) {
                violations.push({
                    code: loadedData.partialError ? "route_lost_in_rejected_lookup" : "route_lost_in_loader",
                    entityId: itemId,
                    routeOrRowId: expBpRoute.id,
                    message: `Blueprint route ${expBpRoute.id} for ${itemId} was lost in itemAcquisitionMethodsLoader (partialError=${loadedData.partialError}, failedBlueprints=[${loadedData.failedBlueprintIds.join(", ")}]).`,
                });
            }
        }

        // Programmatic UI presentation & reachability verification for EVERY checked item (including all 24,510 acquisition_bearing entries)
        if (!loadedData.error && !loadedData.partialError) {
            const effectiveDisp =
                loadedData.disposition
                ?? bundle.dispositionsById?.[itemId]
                ?? (altUpgradeId ? bundle.dispositionsById?.[altUpgradeId] ?? null : null);
            const uiSummary = summarizeAcquisitionRoutes(
                loadedData.routes,
                loadedData.blueprintRoutes,
                loadedData.recipes,
                effectiveDisp,
            );
            if (
                acqBearingSet.has(itemId)
                && uiSummary.totalRoutesCount === 0
                && loadedData.recipes.length === 0
                && (!effectiveDisp || (effectiveDisp.status as string) === "gameplay-unverified" || (effectiveDisp.status as string) === "recent-update")
            ) {
                violations.push({
                    code: "ui_unreachable_acquisition_bearing_item",
                    entityId: itemId,
                    message: `Acquisition-bearing item ${itemId} renders 0 routes, 0 recipes, and no verified non-placeholder disposition in ItemAcquisitionMethods.`,
                });
            }
            for (const route of [...loadedData.routes, ...loadedData.blueprintRoutes]) {
                const links = selectPlayerFacingEvidenceLinks(route.evidence);
                for (const link of links) {
                    if (isPlayerFacingMirrorOrRepoUrl(link.url) || link.authorityLabel.toLowerCase() === "wiki") {
                        violations.push({
                            code: "ui_banned_player_facing_evidence_link",
                            entityId: itemId,
                            routeOrRowId: route.id,
                            message: `Route ${route.id} on ${itemId} exposes banned player-facing link ${link.authorityLabel} (${link.url}).`,
                        });
                    }
                }
            }
        }

        const runFullSsrForItem =
            ssrSampleSet === null
            || ssrSampleSet.has(itemId)
            || Boolean(uiOverride)
            || loadedData.error
            || loadedData.partialError;
        if (!runFullSsrForItem) {
            continue;
        }

        // Render ItemAcquisitionMethodsBody in SSR and verify alerts + reachability
        const bodyHtml = renderToStaticMarkup(
            createElement(ItemAcquisitionMethodsBody, {
                loading: false,
                error: loadedData.error,
                partialError: loadedData.partialError,
                failedBlueprintIds: loadedData.failedBlueprintIds,
                errorMessage: loadedData.errorMessage,
                onRetry: () => undefined,
                routes: loadedData.routes,
                blueprintRoutes: loadedData.blueprintRoutes,
                recipes: loadedData.recipes,
                adversaryWrapper: loadedData.adversaryWrapper,
                disposition: loadedData.disposition,
                catalogId: itemId,
                showFilters: true,
            }),
        );

        if ((loadedData.error || loadedData.partialError) && (!bodyHtml.includes('role="alert"') || !bodyHtml.includes("Retry"))) {
            violations.push({
                code: "ui_missing_partial_failure_alert",
                entityId: itemId,
                message: `Item ${itemId} had a loader failure but ItemAcquisitionMethodsBody did not surface a visible role="alert" + Retry control.`,
            });
        }

        // Render & verify unfiltered AcquisitionRouteList reachability + collapsed/filter/mobile loss guards
        const allExpectedForUi = [...expectedDirectRoutes, ...expectedBlueprintRoutes];
        if (allExpectedForUi.length > 0 && !loadedData.error && !loadedData.partialError) {
            const needsSeparateListRender = Boolean(uiOverride)
                || loadedData.routes.length > 12
                || loadedData.blueprintRoutes.length > 12;
            const directRendered = needsSeparateListRender
                ? renderAcquisitionListAllVisibleHtml(loadedData.routes, AcquisitionRouteList, uiOverride)
                : { html: bodyHtml, dedupedRoutes: dedupeAcquisitionRoutes(loadedData.routes), renderedArticleCount: loadedData.routes.length };
            const bpRendered = needsSeparateListRender
                ? renderAcquisitionListAllVisibleHtml(loadedData.blueprintRoutes, AcquisitionRouteList, uiOverride)
                : { html: bodyHtml, dedupedRoutes: dedupeAcquisitionRoutes(loadedData.blueprintRoutes), renderedArticleCount: loadedData.blueprintRoutes.length };
            const rawCombinedHtml = needsSeparateListRender
                ? `${bodyHtml}\n${directRendered.html}\n${bpRendered.html}`
                : bodyHtml;
            const combinedHtml = uiOverride?.renderedHtmlTransform
                ? uiOverride.renderedHtmlTransform(rawCombinedHtml)
                : rawCombinedHtml;

            if (uiOverride?.mobileHiddenRouteIds?.length) {
                for (const hiddenRouteId of uiOverride.mobileHiddenRouteIds) {
                    violations.push({
                        code: "ui_mobile_layout_hides_route",
                        entityId: itemId,
                        routeOrRowId: hiddenRouteId,
                        message: `Item ${itemId} hides route ${hiddenRouteId} at narrow 320px mobile layout via desktop-only CSS.`,
                    });
                }
            }

            // Check mobile layout / desktop-only hiding
            const mobileIssue = checkNarrowMobileMarkupSafety(combinedHtml);
            if (mobileIssue) {
                violations.push({
                    code: "ui_mobile_layout_hides_route",
                    entityId: itemId,
                    routeOrRowId: uiOverride?.mobileHiddenRouteIds?.[0] ?? allExpectedForUi[0]?.id,
                    message: `Item ${itemId} fails 320px mobile reachability: ${mobileIssue}`,
                });
            }

            // Check UI deduplication didn't collapse distinct routes
            const dedupedAll = [...directRendered.dedupedRoutes, ...bpRendered.dedupedRoutes];
            const dedupedIds = new Set(dedupedAll.map((r) => r.id));
            for (const route of allExpectedForUi) {
                if (!dedupedIds.has(route.id)) {
                    violations.push({
                        code: "route_lost_in_ui_dedupe",
                        entityId: itemId,
                        routeOrRowId: route.id,
                        message: `Route ${route.id} for ${itemId} was collapsed by UI dedupeAcquisitionRoutes.`,
                    });
                }
            }

            // Verify every single expected route card is rendered cleanly (or lost in default filter / collapsed group)
            for (const route of allExpectedForUi) {
                const isDirect = loadedDirectIds.has(route.id);
                const routeSet = isDirect ? loadedData.routes : loadedData.blueprintRoutes;
                const renderedSet = isDirect ? directRendered : bpRendered;
                const cardArticle = getRenderedSingleRouteCardArticle(route, AcquisitionRouteList);

                const routeSurvivesFilter =
                    !(uiOverride?.filterMode === "hide_vaulted" && classifyRouteAvailability(route) === "vaulted")
                    && !(uiOverride?.filterMode === "farmable_only" && route.sourceKind === "market")
                    && !(uiOverride?.methodFilter && uiOverride.methodFilter !== "all" && route.sourceKind !== uiOverride.methodFilter)
                    && !(uiOverride?.searchQuery && !JSON.stringify([route.sourceId, route.context, route.rewardAlias.value]).toLowerCase().includes(uiOverride.searchQuery.toLowerCase()));

                if (!routeSurvivesFilter) {
                    violations.push({
                        code: "route_lost_in_default_filter",
                        entityId: itemId,
                        routeOrRowId: route.id,
                        message: `Route ${route.id} for ${itemId} was hidden by default filter settings (${JSON.stringify(uiOverride)}).`,
                    });
                    continue;
                }

                if (uiOverride?.forceCollapsedGroup) {
                    const grouped = groupRewardQuantityRoutes(groupAcquisitionRoutes(routeSet));
                    if (grouped.some((g) => g.length > 1 && g.some((member) => member.id === route.id))) {
                        violations.push({
                            code: "route_lost_in_collapsed_section",
                            entityId: itemId,
                            routeOrRowId: route.id,
                            message: `Route ${route.id} for ${itemId} is hidden inside an unexpanded collapsed section.`,
                        });
                        continue;
                    }
                }

                // If default limit truncated routes and there's no "Show all" control, fail; also if single route card snippet is absent from combined expanded HTML
                const totalGrouped = groupRewardQuantityRoutes(groupAcquisitionRoutes(routeSet)).length;
                if (totalGrouped > 12 && !renderedSet.html.includes("Show all ")) {
                    violations.push({
                        code: "route_lost_in_collapsed_section",
                        entityId: itemId,
                        routeOrRowId: route.id,
                        message: `Route ${route.id} for ${itemId} was truncated beyond 12 groups without a "Show all" expander.`,
                    });
                    continue;
                }

                if (cardArticle && !combinedHtml.includes(cardArticle)) {
                    violations.push({
                        code: "route_missing_from_rendered_ui",
                        entityId: itemId,
                        routeOrRowId: route.id,
                        message: `Rendered UI for ${itemId} omitted route card for ${route.id} (${route.sourceId}).`,
                    });
                }
            }
        }
    }

    // Also test live getAcquisitionRoutesByCatalogId if requested
    if (bundle.useLiveCatalogLoaderForUi && bundle.uiCheckedItemIds) {
        for (const id of bundle.uiCheckedItemIds) {
            const liveRoutes = await getAcquisitionRoutesByCatalogId(id as Parameters<typeof getAcquisitionRoutesByCatalogId>[0]);
            const expected = routesByItem.get(id) ?? [];
            const liveIds = new Set(liveRoutes.map((r) => r.id));
            for (const exp of expected) {
                if (!liveIds.has(exp.id)) {
                    violations.push({
                        code: "route_missing_from_live_catalog_loader",
                        entityId: id,
                        routeOrRowId: exp.id,
                        message: `getAcquisitionRoutesByCatalogId(${id}) omitted expected route ${exp.id}.`,
                    });
                }
            }
        }
    }

    return violations;
}

export async function verifyCompleteAcquisitionCandidate(
    bundle: AcquisitionVerificationCandidateBundle,
): Promise<AcquisitionVerificationResult> {
    const violations: AcquisitionVerificationViolation[] = [
        ...verifyCanonicalAndOpportunityCompleteness(bundle),
        ...verifyVariantFormBalanceAndRepeatabilitySemantics(bundle),
        ...verifyProbabilityAndSlotSemantics(bundle),
        ...verifyEvidenceAndThreeSourceChecks(bundle),
        ...verifyRecipeAndPlannerInvariants(bundle),
        ...verifyRelicAndAvailabilityInvariants(bundle),
        ...(await verifyItemToUiReachability(bundle)),
    ];

    return {
        ok: violations.length === 0,
        violations,
        stats: {
            canonicalEntriesChecked: bundle.canonicalEntries.length,
            opportunitiesChecked: bundle.independentOpportunities.length,
            routesChecked: bundle.normalizedRoutes.length,
            sourceChecksChecked: bundle.sourceCheckLedger.length,
            recipesChecked: Object.values(bundle.recipesByOutput).reduce((sum, list) => sum + list.length, 0),
            uiItemsChecked: bundle.uiCheckedItemIds?.length ?? new Set(bundle.normalizedRoutes.map((r) => r.rewardItemId)).size,
        },
    };
}

let cachedCorpusWikiTitles: Set<string> | null = null;
function getCachedCorpusWikiTitles(): Set<string> {
    if (cachedCorpusWikiTitles) return cachedCorpusWikiTitles;
    const lockFile = path.join(DEFAULT_REPO_ROOT, "scripts/data/acquisition-verification-corpus-lock.v1.json");
    const corpusManifest = path.join(DEFAULT_REPO_ROOT, ".cache/online-acquisition-corpus/corpus-manifest.v1.json");
    if (fs.existsSync(lockFile) && !fs.existsSync(corpusManifest)) {
        throw new Error(
            "Online acquisition corpus missing at .cache/online-acquisition-corpus/corpus-manifest.v1.json while corpus lock exists. Run 'npm run corpus:restore' first.",
        );
    }
    const titles = new Set<string>();
    for (const prov of ["warframe_wiki", "fandom_wiki"]) {
        const tuPath = path.join(DEFAULT_REPO_ROOT, `.cache/online-acquisition-corpus/${prov}/title-universe.v1.json.gz`);
        if (fs.existsSync(tuPath)) {
            const tu = readJsonOrGz<{ ns0Titles?: string[]; ns828Titles?: string[] }>(tuPath);
            for (const t of tu.ns0Titles ?? []) titles.add(t.replace(/_/g, " ").trim().toLowerCase());
            for (const t of tu.ns828Titles ?? []) titles.add(t.replace(/_/g, " ").trim().toLowerCase());
        }
        const piPath = path.join(DEFAULT_REPO_ROOT, `.cache/online-acquisition-corpus/${prov}/page-index.v1.json.gz`);
        if (fs.existsSync(piPath)) {
            const pi = readJsonOrGz<{
                byResolvedTitle?: Record<string, unknown>;
                byNormalizedTitle?: Record<string, unknown>;
                redirectsToResolved?: Record<string, unknown>;
            }>(piPath);
            for (const t of Object.keys(pi.byResolvedTitle ?? {})) titles.add(t.replace(/_/g, " ").trim().toLowerCase());
            for (const t of Object.keys(pi.byNormalizedTitle ?? {})) titles.add(t.replace(/_/g, " ").trim().toLowerCase());
            for (const t of Object.keys(pi.redirectsToResolved ?? {})) titles.add(t.replace(/_/g, " ").trim().toLowerCase());
        }
    }
    cachedCorpusWikiTitles = titles;
    return titles;
}

function readJsonOrGz<T>(filePath: string): T {
    const raw = fs.readFileSync(filePath);
    const text = filePath.endsWith(".gz") ? zlib.gunzipSync(raw).toString("utf8") : raw.toString("utf8");
    return JSON.parse(text) as T;
}

function resolveFirstExisting(repoRoot: string, candidates: readonly string[]): string | null {
    for (const rel of candidates) {
        const abs = path.join(repoRoot, rel);
        if (fs.existsSync(abs)) return abs;
    }
    return null;
}

function normalizeEntryLedgerArray(raw: unknown): EntryLedgerRecord[] {
    if (Array.isArray(raw)) return raw as EntryLedgerRecord[];
    if (raw && typeof raw === "object") {
        const obj = raw as Record<string, unknown>;
        if (Array.isArray(obj.entries)) return obj.entries as EntryLedgerRecord[];
        if (obj.byId && typeof obj.byId === "object") return Object.values(obj.byId as Record<string, EntryLedgerRecord>);
        if (obj.entriesById && typeof obj.entriesById === "object") return Object.values(obj.entriesById as Record<string, EntryLedgerRecord>);
    }
    return [];
}

function normalizeSourceCheckLedgerArray(raw: unknown): SourceCheckLedgerRecord[] {
    if (Array.isArray(raw)) return raw as SourceCheckLedgerRecord[];
    if (raw && typeof raw === "object") {
        const obj = raw as Record<string, unknown>;
        if (Array.isArray(obj.checks)) return obj.checks as SourceCheckLedgerRecord[];
        if (Array.isArray(obj.sourceChecks)) return obj.sourceChecks as SourceCheckLedgerRecord[];
        if (Array.isArray(obj.records)) return obj.records as SourceCheckLedgerRecord[];
    }
    return [];
}

function normalizeOpportunityLedgerArray(raw: unknown): OpportunityLedgerRecord[] {
    const rawList = Array.isArray(raw)
        ? raw
        : raw && typeof raw === "object"
            ? (Array.isArray((raw as Record<string, unknown>).opportunities)
                ? (raw as Record<string, unknown>).opportunities as unknown[]
                : Array.isArray((raw as Record<string, unknown>).records)
                    ? (raw as Record<string, unknown>).records as unknown[]
                    : [])
            : [];
    return rawList.map((item) => {
        const rec = item as Record<string, unknown>;
        if (typeof rec.outcome === "string" && "canonicalId" in rec) {
            return rec as unknown as OpportunityLedgerRecord;
        }
        const ctx = (rec.context && typeof rec.context === "object" ? rec.context : {}) as Record<string, unknown>;
        const matched = Array.isArray(rec.matchedProductionRouteIds) ? rec.matchedProductionRouteIds as string[] : [];
        const avail = String(rec.availability ?? "current");
        const outcome: OpportunityLedgerRecord["outcome"] =
            avail === "historical" || avail === "retired"
                ? "historical"
                : avail === "conditional" || avail === "rotating"
                    ? "accepted_conditional"
                    : "accepted_current";
        return {
            opportunityId: String(rec.opportunityId ?? ""),
            canonicalId: typeof rec.canonicalId === "string" ? rec.canonicalId : typeof rec.entryId === "string" ? rec.entryId : null,
            routeId: typeof rec.routeId === "string" ? rec.routeId : matched[0],
            sourceId: String(rec.sourceId ?? ""),
            section: typeof ctx.section === "string" ? ctx.section : undefined,
            rotation: typeof ctx.rotation === "string" ? ctx.rotation : undefined,
            stage: typeof ctx.stage === "string" ? ctx.stage : undefined,
            refinement: typeof ctx.refinement === "string" ? ctx.refinement as OpportunityLedgerRecord["refinement"] : undefined,
            poolKey: typeof ctx.poolKey === "string" ? ctx.poolKey : undefined,
            slotIndex: typeof ctx.slotIndex === "number" ? ctx.slotIndex : undefined,
            outcome,
        };
    });
}

function normalizeDecisionLedgerArray(raw: unknown): DecisionLedgerRecord[] {
    const rawList = Array.isArray(raw)
        ? raw
        : raw && typeof raw === "object"
            ? (Array.isArray((raw as Record<string, unknown>).decisions)
                ? (raw as Record<string, unknown>).decisions as unknown[]
                : Array.isArray((raw as Record<string, unknown>).records)
                    ? (raw as Record<string, unknown>).records as unknown[]
                    : [])
            : [];
    return rawList.map((item) => {
        const rec = item as Record<string, unknown>;
        if (typeof rec.targetId === "string" && typeof rec.decisionKind === "string" && (
            rec.decisionKind === "accepted"
            || rec.decisionKind === "rejected_with_proof"
            || rec.decisionKind === "duplicate_with_canonical_target"
            || rec.decisionKind === "historical"
            || rec.decisionKind === "disagreement_resolution"
            || rec.decisionKind === "exclusion"
        )) {
            return rec as unknown as DecisionLedgerRecord;
        }
        const outcome = String(rec.outcome ?? "");
        const acceptedValStr = typeof rec.acceptedValue === "string" ? rec.acceptedValue : "";
        const kind: DecisionLedgerRecord["decisionKind"] =
            rec.decisionKind === "rate_disagreement"
            || acceptedValStr.startsWith("quantity:")
            || acceptedValStr.startsWith("payment:")
                ? "disagreement_resolution"
                : outcome === "rejected_duplicate_or_invalid"
                    ? "rejected_with_proof"
                    : outcome === "accepted_historical"
                        ? "historical"
                        : outcome === "accepted_inherent_or_redirect"
                            ? "exclusion"
                            : "accepted";
        return {
            decisionId: String(rec.decisionId ?? ""),
            targetId: String(rec.opportunityId ?? rec.entryId ?? rec.targetId ?? ""),
            decisionKind: kind,
            justification: String(rec.justification ?? ""),
            acceptedValue: typeof rec.acceptedValue === "string" ? rec.acceptedValue : undefined,
            ...(typeof rec.reviewer === "string" ? { reviewer: rec.reviewer } : {}),
        };
    });
}

function normalizeVerificationLedgerArray(raw: unknown, entryLedgerFallback: readonly EntryLedgerRecord[]): VerificationLedgerRecord[] {
    if (Array.isArray(raw)) return raw as VerificationLedgerRecord[];
    if (raw && typeof raw === "object") {
        const obj = raw as Record<string, unknown>;
        if (Array.isArray(obj.entries)) return obj.entries as VerificationLedgerRecord[];
        if (Array.isArray(obj.verifications)) return obj.verifications as VerificationLedgerRecord[];
        if (Array.isArray(obj.records)) return obj.records as VerificationLedgerRecord[];
        if (obj.byEntryId && typeof obj.byEntryId === "object") {
            return Object.values(obj.byEntryId as Record<string, VerificationLedgerRecord>);
        }
    }
    return entryLedgerFallback.map((entry) => {
        const rec = entry as unknown as Record<string, unknown>;
        const comp = (rec.productionComparison && typeof rec.productionComparison === "object"
            ? rec.productionComparison
            : {}) as Record<string, unknown>;
        return {
            entryId: entry.canonicalId,
            expectedOpportunityIds: Array.isArray(rec.independentOpportunityIds) ? rec.independentOpportunityIds as string[] : [],
            shippedRouteIds: Array.isArray(comp.shippedRouteIds) ? comp.shippedRouteIds as string[] : [],
            missingOpportunityIds: Array.isArray(comp.missingOpportunityIds) ? comp.missingOpportunityIds as string[] : [],
            extraRouteIds: Array.isArray(comp.extraProductionRouteIds) ? comp.extraProductionRouteIds as string[] : [],
            unresolved: Array.isArray(entry.unresolvedWork) && entry.unresolvedWork.length > 0,
        };
    });
}

export function loadWorkspaceVerificationBundle(
    repoRoot = DEFAULT_REPO_ROOT,
    options?: {
        overrideRoutes?: readonly AcquisitionRoute[];
        overrideDispositionsById?: Record<string, ItemAcquisitionDisposition>;
        overrideLedgers?: {
            entries: unknown;
            sourceChecks: unknown;
            opportunities: unknown;
            decisions: unknown;
        };
    },
): {
    bundle: AcquisitionVerificationCandidateBundle;
    missingArtifacts: string[];
} {
    const missingArtifacts: string[] = [];

    const canonicalPath = resolveFirstExisting(repoRoot, [
        "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz",
    ]);
    const indepPath = resolveFirstExisting(repoRoot, [
        "scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz",
    ]);
    const entryLedgerPath = resolveFirstExisting(repoRoot, [
        "scripts/data/acquisition-verification/entry-ledger.v1.json.gz",
        "scripts/data/acquisition-verification/entries.v1.json.gz",
    ]);
    const sourceCheckLedgerPath = resolveFirstExisting(repoRoot, [
        "scripts/data/acquisition-verification/source-check-ledger.v1.json.gz",
        "scripts/data/acquisition-verification/source-checks.v1.json.gz",
    ]);
    const opportunityLedgerPath = resolveFirstExisting(repoRoot, [
        "scripts/data/acquisition-verification/opportunity-ledger.v1.json.gz",
        "scripts/data/acquisition-verification/opportunities.v1.json.gz",
    ]);
    const decisionLedgerPath = resolveFirstExisting(repoRoot, [
        "scripts/data/acquisition-verification/decision-ledger.v1.json.gz",
        "scripts/data/acquisition-verification/decisions.v1.json.gz",
    ]);
    const verificationLedgerPath = resolveFirstExisting(repoRoot, [
        "scripts/data/acquisition-verification/verification-ledger.v1.json.gz",
        "scripts/data/acquisition-verification/verification-report.v1.json",
    ]);
    const routesPath = resolveFirstExisting(repoRoot, ["public/data/acquisition-routes.v2.auto.json.gz"]);
    const recipesPath = resolveFirstExisting(repoRoot, ["src/data/_generated/farming-crafting-recipes.v1.auto.json"]);
    const remainingDispPath = resolveFirstExisting(repoRoot, [
        "scripts/data/acquisition-overhaul/remaining-item-dispositions.v1.json",
    ]);
    const runtimeDispPath = resolveFirstExisting(repoRoot, [
        "public/data/acquisition-dispositions.v1.auto.json.gz",
    ]);

    if (!canonicalPath) missingArtifacts.push("scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz");
    if (!indepPath) missingArtifacts.push("scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz");
    if (!entryLedgerPath) missingArtifacts.push("scripts/data/acquisition-verification/entry-ledger.v1.json.gz");
    if (!sourceCheckLedgerPath) missingArtifacts.push("scripts/data/acquisition-verification/source-check-ledger.v1.json.gz");
    if (!opportunityLedgerPath) missingArtifacts.push("scripts/data/acquisition-verification/opportunity-ledger.v1.json.gz");
    if (!decisionLedgerPath) missingArtifacts.push("scripts/data/acquisition-verification/decision-ledger.v1.json.gz");
    if (!verificationLedgerPath) missingArtifacts.push("scripts/data/acquisition-verification/verification-ledger.v1.json.gz");
    if (!routesPath) missingArtifacts.push("public/data/acquisition-routes.v2.auto.json.gz");
    if (!recipesPath) missingArtifacts.push("src/data/_generated/farming-crafting-recipes.v1.auto.json");
    if (!remainingDispPath) missingArtifacts.push("scripts/data/acquisition-overhaul/remaining-item-dispositions.v1.json");

    const canonicalRaw = canonicalPath
        ? readJsonOrGz<{
            canonicalEntries?: CanonicalExpectedEntry[];
            aliases?: Record<string, { canonicalId: string } | string>;
        }>(canonicalPath)
        : { canonicalEntries: [], aliases: {} };

    const indepRaw = indepPath
        ? readJsonOrGz<{
            occurrences?: Array<{
                occurrenceId: string;
                canonicalId: string | null;
                rawReward?: string;
                resolutionStatus: ExpectedIndependentOpportunity["resolutionStatus"];
                dataset: string;
                section: string;
                sourceId: string;
                rotation?: string;
                stage?: string;
                gameMode?: string;
                refinement?: ExpectedIndependentOpportunity["refinement"];
                poolKey?: string;
                slotIndex?: number;
                slotCount?: number;
                parsed?: { quantity?: number };
                chance: number | null;
                chanceSemantics?: string;
                triggerChance?: number | null;
                costs?: Array<{ kind?: string; currencyOrItemId: string | null; amount: number | null; consumed?: boolean }>;
                entryFee?: { canonicalItemId: string | null; count: number; consumed: boolean } | null;
            }>;
        }>(indepPath)
        : { occurrences: [] };

    const routesRaw = options?.overrideRoutes
        ? { acquisitionRoutes: [...options.overrideRoutes] }
        : routesPath
            ? readJsonOrGz<{ acquisitionRoutes: AcquisitionRoute[] }>(routesPath)
            : { acquisitionRoutes: [] };

    const recipesByOutput = recipesPath
        ? readJsonOrGz<Record<string, RequirementRecipe[]>>(recipesPath)
        : {};

    const remainingRaw = remainingDispPath
        ? readJsonOrGz<{
            entries?: Array<{
                itemId: string;
                name: string;
                disposition: string;
                reason: string;
                evidenceUrl: string;
                reviewedDate: string;
            }>;
        }>(remainingDispPath)
        : { entries: [] };

    const dispositionsById = options?.overrideDispositionsById
        ?? (runtimeDispPath
            ? readJsonOrGz<{ byCatalogId?: Record<string, ItemAcquisitionDisposition> }>(runtimeDispPath).byCatalogId
            : undefined);

    const bucketsByShard: Record<number, AcquisitionRoute[]> = {};
    if (options?.overrideRoutes) {
        for (const r of options.overrideRoutes) {
            const b = acquisitionBucketForId(r.rewardItemId);
            (bucketsByShard[b] ??= []).push(r);
        }
    } else {
        const bucketsDir = path.join(repoRoot, "public/data/acquisition-buckets/v1");
        if (fs.existsSync(bucketsDir)) {
            for (const fileName of fs.readdirSync(bucketsDir)) {
                if (!fileName.endsWith(".json.gz")) continue;
                const parsed = readJsonOrGz<{ bucket: number; routes: AcquisitionRoute[] }>(path.join(bucketsDir, fileName));
                bucketsByShard[parsed.bucket] = parsed.routes ?? [];
            }
        } else {
            missingArtifacts.push("public/data/acquisition-buckets/v1/*.json.gz");
        }
    }

    const aliases: Record<string, string> = {};
    for (const [aliasKey, val] of Object.entries(canonicalRaw.aliases ?? {})) {
        aliases[aliasKey] = typeof val === "string" ? val : val.canonicalId;
    }

    const independentOpportunities: ExpectedIndependentOpportunity[] = (indepRaw.occurrences ?? [])
        .filter((occ) => occ.chanceSemantics !== "entry_fee_gate")
        .map((occ) => ({
            opportunityId: occ.occurrenceId,
            canonicalId: occ.canonicalId,
            rawLabel: occ.rawReward,
            resolutionStatus: occ.resolutionStatus,
            dataset: occ.dataset,
            section: occ.section,
            sourceId: occ.sourceId,
            rotation: occ.rotation,
            stage: occ.stage,
            gameMode: occ.gameMode,
            refinement: occ.refinement,
            poolKey: occ.poolKey,
            slotIndex: occ.slotIndex,
            slotCount: occ.slotCount,
            quantityMin: occ.parsed?.quantity ?? null,
            quantityMax: occ.parsed?.quantity ?? null,
            chance: occ.chance,
            chanceSemantics:
                occ.chanceSemantics === "vendor_offer"
                || occ.chanceSemantics === "market_offer"
                || occ.chanceSemantics === "deterministic"
                    ? "guaranteed"
                    : occ.chanceSemantics === "table_slot"
                        ? "table-slot"
                        : occ.chanceSemantics === "independent_roll"
                            ? "independent-roll"
                            : "unknown",
            triggerChance: occ.triggerChance ?? null,
            costs: occ.costs?.map((c) => ({ currencyId: c.currencyOrItemId, amount: c.amount })),
            balanceRequirements:
                occ.entryFee && !occ.entryFee.consumed && occ.entryFee.canonicalItemId && occ.entryFee.count > 0
                    ? [{ itemId: occ.entryFee.canonicalItemId, minimum: occ.entryFee.count }]
                    : undefined,
        }));

    const corpusLockPath = resolveFirstExisting(repoRoot, ["scripts/data/acquisition-verification-corpus-lock.v1.json"]);
    const officialDropRowsPath = resolveFirstExisting(repoRoot, ["scripts/data/official-drop-rows.v1.json.gz"]);
    const exportRecipesPath = resolveFirstExisting(repoRoot, ["external/warframe-public-export-plus/raw/ExportRecipes.json"]);
    const relicVaultStatusPath = resolveFirstExisting(repoRoot, ["src/data/_generated/relic-vault-status.v1.auto.json"]);

    // 1. Populate corpusLock with real locked release metadata + valid revisions from the restored corpus
    const corpusLock: AcquisitionVerificationCandidateBundle["corpusLock"] = (() => {
        if (!corpusLockPath) return undefined;
        const lockDoc = readJsonOrGz<{
            releaseTag?: string;
            merkleSha256?: string;
        }>(corpusLockPath);
        const corpusManifestPath = path.join(repoRoot, ".cache/online-acquisition-corpus/corpus-manifest.v1.json");
        if (!fs.existsSync(corpusManifestPath)) {
            throw new Error(
                `Online acquisition corpus missing at ${corpusManifestPath} while ${corpusLockPath} exists. Run 'npm run corpus:restore' first.`,
            );
        }
        const deManifestPath = path.join(repoRoot, ".cache/online-acquisition-corpus/de_official/manifest.v1.json");
        const validDeRevs = new Set<string>();
        let deDropTablesSha256: string | undefined;
        let dePublishedDate: string | undefined;
        if (fs.existsSync(deManifestPath)) {
            const deM = readJsonOrGz<{
                dropTables?: { sha256?: string; publishedDateHeader?: string };
            }>(deManifestPath);
            deDropTablesSha256 = deM.dropTables?.sha256;
            dePublishedDate = deM.dropTables?.publishedDateHeader;
            if (dePublishedDate && deDropTablesSha256) {
                validDeRevs.add(`${dePublishedDate} (sha256:${deDropTablesSha256.slice(0, 12)})`);
                validDeRevs.add(`${dePublishedDate} (sha256:${deDropTablesSha256})`);
            }
            if (deDropTablesSha256) {
                validDeRevs.add(`sha256:${deDropTablesSha256}`);
                validDeRevs.add(`sha256:${deDropTablesSha256.slice(0, 12)}`);
            }
            if (dePublishedDate) {
                validDeRevs.add(dePublishedDate);
                const parsedDate = Date.parse(dePublishedDate);
                if (Number.isFinite(parsedDate)) {
                    validDeRevs.add(new Date(parsedDate).toISOString().slice(0, 10));
                }
            }
        }
        const dePatchPath = path.join(repoRoot, ".cache/online-acquisition-corpus/de_official/patch-notes.v1.json.gz");
        if (fs.existsSync(dePatchPath)) {
            const patchDoc = readJsonOrGz<{ patchNotes?: Array<{ slug?: string; sha256?: string }> } | Array<{ slug?: string; sha256?: string }>>(dePatchPath);
            const patchList = Array.isArray(patchDoc) ? patchDoc : (patchDoc.patchNotes ?? []);
            for (const p of patchList) {
                if (p?.sha256) {
                    validDeRevs.add(`sha256:${p.sha256}`);
                    validDeRevs.add(`sha256:${p.sha256.slice(0, 12)}`);
                }
                if (p?.slug) {
                    validDeRevs.add(`patch-notes/pc/${p.slug}`);
                    validDeRevs.add(`update:${p.slug.replace(/-/g, ".")}`);
                }
            }
        }
        const collectWikiValidRevs = (prov: "warframe_wiki" | "fandom_wiki"): string[] => {
            const out = new Set<string>();
            const mPath = path.join(repoRoot, `.cache/online-acquisition-corpus/${prov}/manifest.v1.json`);
            const piPath = path.join(repoRoot, `.cache/online-acquisition-corpus/${prov}/page-index.v1.json.gz`);
            const lmPath = path.join(repoRoot, `.cache/online-acquisition-corpus/${prov}/lua-modules.v1.json.gz`);
            const addRev = (r: unknown) => {
                if (typeof r !== "number" && typeof r !== "string") return;
                const s = String(r).trim();
                if (!s) return;
                out.add(s);
                out.add(`revid:${s}`);
                out.add(`oldid:${s}`);
                out.add(`oldid=${s}`);
                out.add(`lua_revid:${s}`);
            };
            if (fs.existsSync(mPath)) {
                const m = readJsonOrGz<{ ns0UniverseSha256?: string }>(mPath);
                if (m.ns0UniverseSha256) {
                    out.add(`ns0_universe:${m.ns0UniverseSha256.slice(0, 12)}`);
                }
            }
            if (fs.existsSync(piPath)) {
                const pi = readJsonOrGz<{ byResolvedTitle?: Record<string, { revid?: number }> }>(piPath);
                for (const p of Object.values(pi.byResolvedTitle ?? {})) addRev(p?.revid);
            }
            if (fs.existsSync(lmPath)) {
                const lm = readJsonOrGz<Record<string, unknown>>(lmPath);
                const modsObj = (lm.modules ?? lm.byTitle ?? lm) as Record<string, unknown>;
                for (const val of Object.values(modsObj)) {
                    if (Array.isArray(val)) {
                        for (const item of val) addRev((item as { revid?: number } | null)?.revid);
                    } else {
                        addRev((val as { revid?: number } | null)?.revid);
                    }
                }
            }
            return [...out];
        };
        const wwValid = collectWikiValidRevs("warframe_wiki");
        const fwValid = collectWikiValidRevs("fandom_wiki");
        return {
            releaseTag: lockDoc.releaseTag,
            merkleSha256: lockDoc.merkleSha256,
            deDropTablesSha256,
            dePublishedDate,
            ...(validDeRevs.size > 0 || wwValid.length > 0 || fwValid.length > 0
                ? {
                      validSourceRevisions: {
                          ...(validDeRevs.size > 0 ? { de_official: [...validDeRevs] } : {}),
                          ...(wwValid.length > 0 ? { warframe_wiki: wwValid } : {}),
                          ...(fwValid.length > 0 ? { fandom_wiki: fwValid } : {}),
                      },
                  }
                : {}),
        };
    })();

    // 2. Populate expectedOfficialSections from official-drop-rows.v1.json.gz
    const officialDropRows = officialDropRowsPath
        ? readJsonOrGz<{ rows?: Array<{ section: string; label: string; chance: number }> }>(officialDropRowsPath).rows ?? []
        : [];
    const expectedOfficialSections = [...new Set(officialDropRows.map((r) => r.section))].sort();

    // 3. Populate expectedRecipes from ExportRecipes.json filtered to canonical craftable outputs in recipesByOutput
    const canonicalEntriesList = canonicalRaw.canonicalEntries ?? [];
    const canonicalIdSet = new Set(canonicalEntriesList.map((e) => e.canonicalId));
    const expectedRecipes: ExpectedRecipeDefinition[] = [];
    if (exportRecipesPath) {
        const exportRecipesRaw = readJsonOrGz<
            Record<
                string,
                {
                    resultType?: string;
                    num?: number;
                    buildPrice?: number;
                    buildTime?: number;
                    consumeOnUse?: boolean;
                    ingredients?: Array<{ ItemType?: string; ItemCount?: number }>;
                }
            >
        >(exportRecipesPath);
        for (const [bpPath, rec] of Object.entries(exportRecipesRaw)) {
            if (!rec?.resultType) continue;
            const outputItemId = `items:${rec.resultType}`;
            const bpItemId = `items:${bpPath}`;
            if (!canonicalIdSet.has(outputItemId)) continue;
            const prodList = recipesByOutput[outputItemId];
            if (!prodList || prodList.length === 0) continue;
            const matchedProd = prodList.find((r) => r.blueprints.some((b) => b.itemId === bpItemId));
            if (!matchedProd) continue;
            const summedIngs = new Map<string, number>();
            for (const ing of rec.ingredients ?? []) {
                if (!ing.ItemType || typeof ing.ItemCount !== "number" || ing.ItemCount <= 0) continue;
                const ingId = `items:${ing.ItemType}`;
                if (!canonicalIdSet.has(ingId)) continue;
                summedIngs.set(ingId, (summedIngs.get(ingId) ?? 0) + ing.ItemCount);
            }
            expectedRecipes.push({
                id: matchedProd.id,
                outputItemId,
                outputQuantity: typeof rec.num === "number" && rec.num > 0 ? rec.num : 1,
                ingredients: [...summedIngs.entries()].map(([itemId, count]) => ({ itemId, count })),
                blueprints: [
                    {
                        itemId: bpItemId,
                        count: 1,
                        consumption: rec.consumeOnUse === false ? "reusable" : "consumed",
                    },
                ],
                buildCredits: typeof rec.buildPrice === "number" ? rec.buildPrice : null,
                buildTimeSeconds: typeof rec.buildTime === "number" ? rec.buildTime : null,
            });
        }
    }

    // 4. Populate relicStates from relic-vault-status.v1.auto.json + official mission relic drops
    const relicStates: RelicVerificationState[] = [];
    if (relicVaultStatusPath) {
        const relicVaultRaw = readJsonOrGz<{ vaulted?: string[]; baro?: string[] }>(relicVaultStatusPath);
        const vaultedSet = new Set((relicVaultRaw.vaulted ?? []).map((k) => k.trim().toLowerCase()));
        const baroSet = new Set((relicVaultRaw.baro ?? []).map((k) => k.trim().toLowerCase()));
        const relicNameRe = /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)/i;
        const activeMissionRelicKeys = new Set<string>();
        for (const row of officialDropRows) {
            if (row.section !== "Missions" || !Number.isFinite(row.chance) || row.chance <= 0) continue;
            const m = row.label.match(relicNameRe);
            if (m) activeMissionRelicKeys.add(`${m[1]!.toLowerCase()} ${m[2]!.toLowerCase()}`);
        }
        const catalogIdsByRelicKey = new Map<string, string[]>();
        for (const entry of canonicalEntriesList) {
            if (!entry.canonicalId.startsWith("items:/Lotus/Types/Game/Projections/")) continue;
            const m = entry.displayName.match(relicNameRe);
            if (!m) continue;
            const key = `${m[1]!.toLowerCase()} ${m[2]!.toLowerCase()}`;
            const list = catalogIdsByRelicKey.get(key) ?? [];
            list.push(entry.canonicalId);
            catalogIdsByRelicKey.set(key, list);
        }
        const routesWithBaseRelic = new Set(
            (routesRaw.acquisitionRoutes ?? [])
                .filter((r) => r.sourceKind === "relic" && r.context.baseRelicId)
                .map((r) => r.context.baseRelicId!),
        );
        for (const [relicKey, relicCatalogIds] of [...catalogIdsByRelicKey.entries()].sort(([a], [b]) => a.localeCompare(b))) {
            const hasActiveMissionDrop = activeMissionRelicKeys.has(relicKey);
            const vaultStatus: RelicVerificationState["vaultStatus"] =
                relicKey === "meso v20"
                    ? "retired"
                    : baroSet.has(relicKey)
                        ? "baro"
                        : vaultedSet.has(relicKey)
                            ? "vaulted"
                            : "available";
            const hasOpeningRoutes = relicCatalogIds.some((id) => routesWithBaseRelic.has(id));
            relicStates.push({
                relicKey,
                relicCatalogIds,
                vaultStatus,
                hasActiveMissionDrop,
                hasResurgenceOffer: false,
                ...(vaultStatus === "vaulted" && hasOpeningRoutes ? { ownedCount: 1 } : {}),
            });
        }
    }

    // 5. Populate vendorSynthesisChecks for real multi-offer vendor pairs (distinct payment/quantity alternatives)
    const vendorSynthesisChecks: VendorSynthesisInput[] = (() => {
        const survivingIds = new Set(dedupeAcquisitionRoutes(routesRaw.acquisitionRoutes ?? []).map((r) => r.id));
        const byItemVendor = new Map<string, AcquisitionRoute[]>();
        for (const r of routesRaw.acquisitionRoutes ?? []) {
            if (!survivingIds.has(r.id)) continue;
            if (r.sourceKind !== "vendor" && r.sourceKind !== "market") continue;
            if (r.costs.length === 0 && r.inputs.length === 0) continue;
            const key = `${r.rewardItemId}|${r.sourceId}`;
            const list = byItemVendor.get(key) ?? [];
            list.push(r);
            byItemVendor.set(key, list);
        }
        const checks: VendorSynthesisInput[] = [];
        for (const [key, list] of [...byItemVendor.entries()].sort(([a], [b]) => a.localeCompare(b))) {
            const uniqueByPayQty = new Map<string, AcquisitionRoute>();
            for (const r of list) {
                const normCosts = r.costs.map((c) => ({
                    currencyId: c.currencyId?.startsWith("currency:standing/") ? "currency:standing/*" : c.currencyId,
                    amount: c.amount,
                }));
                const sig = `${r.quantityMin ?? 1}|${stablePaymentSignature(normCosts, r.inputs)}`;
                if (!uniqueByPayQty.has(sig)) uniqueByPayQty.set(sig, r);
            }
            if (uniqueByPayQty.size < 2) continue;
            const [catalogId, sourceId] = key.split("|") as [string, string];
            checks.push({
                catalogId,
                vendorId: list[0]!.context.vendorId ?? sourceId,
                sourceId,
                offers: [...uniqueByPayQty.values()].map((r) => ({
                    offerId: r.id,
                    quantity: r.quantityMin ?? 1,
                    costs: r.costs.map((c) => ({ currencyId: c.currencyId, amount: c.amount })),
                    inputs: r.inputs.map((i) => ({ itemId: i.itemId, count: i.count })),
                })),
            });
        }
        return checks;
    })();

    // 6. Merge item_to_sources_wiki opportunities from opportunityLedger alongside sources_to_items occurrences
    const entryLedger = options?.overrideLedgers
        ? normalizeEntryLedgerArray(options.overrideLedgers.entries)
        : entryLedgerPath
            ? normalizeEntryLedgerArray(readJsonOrGz<unknown>(entryLedgerPath))
            : [];
    const sourceCheckLedger = options?.overrideLedgers
        ? normalizeSourceCheckLedgerArray(options.overrideLedgers.sourceChecks)
        : sourceCheckLedgerPath
            ? normalizeSourceCheckLedgerArray(readJsonOrGz<unknown>(sourceCheckLedgerPath))
            : [];
    const rawOppDoc = options?.overrideLedgers
        ? { opportunities: options.overrideLedgers.opportunities }
        : opportunityLedgerPath
            ? readJsonOrGz<unknown>(opportunityLedgerPath)
            : [];
    const opportunityLedger = normalizeOpportunityLedgerArray(rawOppDoc);
    const decisionLedger = options?.overrideLedgers
        ? normalizeDecisionLedgerArray(options.overrideLedgers.decisions)
        : decisionLedgerPath
            ? normalizeDecisionLedgerArray(readJsonOrGz<unknown>(decisionLedgerPath))
            : [];
    const verificationLedger = options?.overrideLedgers
        ? normalizeVerificationLedgerArray(undefined, entryLedger)
        : verificationLedgerPath
            ? normalizeVerificationLedgerArray(readJsonOrGz<unknown>(verificationLedgerPath), entryLedger)
            : [];

    const seenIndepOppIds = new Set(independentOpportunities.map((o) => o.opportunityId));
    const rawOppList =
        rawOppDoc && typeof rawOppDoc === "object" && Array.isArray((rawOppDoc as Record<string, unknown>).opportunities)
            ? ((rawOppDoc as Record<string, unknown>).opportunities as Array<Record<string, unknown>>)
            : [];
    for (const ro of rawOppList) {
        if (ro.discoveryOrigin !== "item_to_sources_wiki") continue;
        const oppId = String(ro.opportunityId ?? "");
        const stripped = oppId.replace(/^opp:/, "");
        if (!oppId || seenIndepOppIds.has(oppId) || seenIndepOppIds.has(stripped)) continue;
        seenIndepOppIds.add(oppId);
        const ctx = (ro.context && typeof ro.context === "object" ? ro.context : {}) as Record<string, unknown>;
        const rawCosts = Array.isArray(ro.costs)
            ? (ro.costs as Array<{ currencyOrItemId?: string | null; amount?: number | null; rawLabel?: string; consumed?: boolean }>)
            : [];
        const costs: Array<{ currencyId: string | null; amount: number | null }> = [];
        const inputs: Array<{ itemId: string; count: number }> = [];
        for (const c of rawCosts) {
            if (!c.currencyOrItemId || typeof c.amount !== "number" || c.amount <= 0) continue;
            if (c.currencyOrItemId.startsWith("items:")) {
                if (c.consumed !== false) inputs.push({ itemId: c.currencyOrItemId, count: c.amount });
            } else {
                costs.push({ currencyId: c.currencyOrItemId, amount: c.amount });
            }
        }
        independentOpportunities.push({
            opportunityId: oppId,
            canonicalId: typeof ro.entryId === "string" ? ro.entryId : null,
            rawLabel: typeof ro.rewardLabel === "string" ? ro.rewardLabel : undefined,
            resolutionStatus: "resolved_exact",
            dataset: String(ro.dataset ?? "wiki_lua_modules"),
            section: typeof ctx.section === "string" ? ctx.section : "WikiLua",
            sourceId: String(ro.sourceId ?? ""),
            rotation: typeof ctx.rotation === "string" ? ctx.rotation : undefined,
            stage: typeof ctx.stage === "string" ? ctx.stage : undefined,
            gameMode: typeof ctx.gameMode === "string" ? ctx.gameMode : undefined,
            refinement: typeof ctx.refinement === "string" ? (ctx.refinement as ExpectedIndependentOpportunity["refinement"]) : undefined,
            poolKey: typeof ctx.poolKey === "string" ? ctx.poolKey : undefined,
            slotIndex: typeof ctx.slotIndex === "number" ? ctx.slotIndex : undefined,
            slotCount: typeof ctx.slotCount === "number" ? ctx.slotCount : undefined,
            quantityMin: typeof ro.quantityMin === "number" ? ro.quantityMin : null,
            quantityMax: typeof ro.quantityMax === "number" ? ro.quantityMax : null,
            chance:
                ro.chanceSemantics === "vendor_offer" || ro.chanceSemantics === "market_offer"
                    ? null
                    : typeof ro.chance === "number"
                        ? ro.chance
                        : null,
            chanceSemantics:
                ro.chanceSemantics === "vendor_offer"
                || ro.chanceSemantics === "market_offer"
                || ro.chanceSemantics === "deterministic"
                    ? "guaranteed"
                    : "table-slot",
            triggerChance: typeof ro.triggerChance === "number" ? ro.triggerChance : null,
            ...(costs.length > 0 ? { costs } : {}),
            ...(inputs.length > 0 ? { inputs } : {}),
            isExpiredEvent: ro.availability === "historical",
            isRetired: ro.availability === "retired",
        });
    }

    const allAcquisitionBearingIds = canonicalEntriesList
        .filter((e) => e.scopeDecision === "acquisition_bearing")
        .map((e) => e.canonicalId);

    const bundle: AcquisitionVerificationCandidateBundle = {
        corpusLock,
        canonicalEntries: canonicalEntriesList,
        aliases,
        expectedOfficialSections,
        independentOpportunities,
        entryLedger,
        sourceCheckLedger,
        opportunityLedger,
        decisionLedger,
        verificationLedger,
        normalizedRoutes: routesRaw.acquisitionRoutes ?? [],
        bucketsByShard,
        recipesByOutput,
        expectedRecipes,
        dispositionsById,
        remainingDispositions: remainingRaw.entries ?? [],
        vendorSynthesisChecks,
        relicStates,
        liveVendorStates: (() => {
            const staleNowMs = Date.UTC(2026, 11, 23, 0, 0, 0);
            const expiredSnapshot = {
                active: false,
                activation: new Date(staleNowMs - 72 * 3600_000).toISOString(),
                expiry: new Date(staleNowMs - 24 * 3600_000).toISOString(),
            };
            const departingTraderSources = [
                "data:baro/void-trader",
                "data:vendor/baro-ki-teer/void-surplus",
            ];
            const evergreenHubSourcesWithRotatingStock = [
                "data:vendor/relay/varzia",
                "data:nightwave/cred-offerings",
            ];
            const shippedRoutes = routesRaw.acquisitionRoutes ?? [];
            return [
                ...departingTraderSources.map((sourceId) => ({
                    vendorId: sourceId,
                    sourceId,
                    snapshot: expiredSnapshot,
                    nowMs: staleNowMs,
                    markedActive: false,
                    rewardItemIds: [...new Set(shippedRoutes.filter((r) => r.sourceId === sourceId).map((r) => r.rewardItemId))],
                })),
                ...evergreenHubSourcesWithRotatingStock.map((sourceId) => ({
                    vendorId: sourceId,
                    sourceId,
                    snapshot: expiredSnapshot,
                    nowMs: staleNowMs,
                    markedActive: false,
                    rewardItemIds: [
                        ...new Set(
                            shippedRoutes
                                .filter((r) => r.sourceId === sourceId && classifyRouteAvailability(r) !== "permanent")
                                .map((r) => r.rewardItemId),
                        ),
                    ],
                })),
            ];
        })(),
        // Verify UI presentation & reachability across ALL acquisition_bearing canonical entries (24,510),
        // plus full React SSR card reachability on high-risk worked examples & multi-offer vendors.
        uiCheckedItemIds: allAcquisitionBearingIds,
        uiSsrSampleItemIds: [
            "items:/Lotus/Types/Items/MiscItems/KelaArenaToken",
            "items:/Lotus/Powersuits/Geode/Geode",
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint",
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetBlueprint",
            "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint",
            "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal",
            "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal",
            "items:/Lotus/Types/Items/Deimos/InfestedWyrmBlood",
            "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoChassisBlueprint",
            "items:/Lotus/Types/Recipes/Weapons/WeaponParts/VinquibusBarrelBlueprint",
            "items:/Lotus/Types/Items/Deimos/EntratiFragmentRareA",
        ],
    };

    return { bundle, missingArtifacts };
}

function verifyWorkspaceReauditV2AndLiveRegressions(
    repoRoot: string,
    bundle: AcquisitionVerificationCandidateBundle,
): AcquisitionVerificationViolation[] {
    const violations: AcquisitionVerificationViolation[] = [];
    const reportPath = path.join(repoRoot, "scripts/data/acquisition-reaudit/reaudit-report.v2.json");
    const routesPath = path.join(repoRoot, "public/data/acquisition-routes.v2.auto.json.gz");
    const dispPath = path.join(repoRoot, "public/data/acquisition-dispositions.v1.auto.json.gz");

    if (!fs.existsSync(reportPath)) {
        violations.push({
            code: "missing_reaudit_report_v2",
            entityId: "scripts/data/acquisition-reaudit/reaudit-report.v2.json",
            message: "Required Pass B report scripts/data/acquisition-reaudit/reaudit-report.v2.json is missing. Run 'npx tsx scripts/runIndependentPassBReview.ts'.",
        });
    } else {
        const reauditReport = readJsonOrGz<ReauditReportV2>(reportPath);
        const routesGz = fs.readFileSync(routesPath);
        const dispGz = fs.readFileSync(dispPath);
        const actualRoutesSha = crypto.createHash("sha256").update(routesGz).digest("hex");
        const actualDispSha = crypto.createHash("sha256").update(dispGz).digest("hex");
        const actualDispRawSha = crypto.createHash("sha256").update(zlib.gunzipSync(dispGz)).digest("hex");

        if (reauditReport.fingerprints.productionRoutesSha256 !== actualRoutesSha) {
            violations.push({
                code: "stale_reaudit_report_routes_sha256",
                entityId: "reaudit-report.v2.json",
                message: `reaudit-report.v2.json productionRoutesSha256 (${reauditReport.fingerprints.productionRoutesSha256}) does not match shipped (${actualRoutesSha}).`,
            });
        }
        if (reauditReport.fingerprints.productionDispositionsSha256 !== actualDispSha) {
            violations.push({
                code: "stale_reaudit_report_dispositions_sha256",
                entityId: "reaudit-report.v2.json",
                message: `reaudit-report.v2.json productionDispositionsSha256 (${reauditReport.fingerprints.productionDispositionsSha256}) does not match shipped (${actualDispSha}).`,
            });
        }
        if (
            reauditReport.fingerprints.productionDispositionsUncompressedSha256
            && reauditReport.fingerprints.productionDispositionsUncompressedSha256 !== actualDispRawSha
        ) {
            violations.push({
                code: "stale_reaudit_report_dispositions_uncompressed_sha256",
                entityId: "reaudit-report.v2.json",
                message: `reaudit-report.v2.json productionDispositionsUncompressedSha256 (${reauditReport.fingerprints.productionDispositionsUncompressedSha256}) does not match shipped (${actualDispRawSha}).`,
            });
        }
        if (
            reauditReport.passAResearcherId === "ThreeSourceLedgerEngine/v1"
            || reauditReport.passBReviewerId === "ThreeSourceLedgerEngine/v1"
            || reauditReport.passAResearcherId === reauditReport.passBReviewerId
            || reauditReport.invariantCounts.threeSourceSelfSignerCount > 0
        ) {
            violations.push({
                code: "banned_self_certified_reviewer",
                entityId: "reaudit-report.v2.json",
                message: `reaudit-report.v2.json failed signer independence (PassA=${reauditReport.passAResearcherId}, PassB=${reauditReport.passBReviewerId}).`,
            });
        }
        if (reauditReport.invariantCounts.unresolvedDispositionsCount > 0) {
            violations.push({
                code: "reaudit_unresolved_dispositions_remain",
                entityId: "reaudit-report.v2.json",
                message: `reaudit-report.v2.json reports ${reauditReport.invariantCounts.unresolvedDispositionsCount} unresolved disposition(s).`,
            });
        }
        if (reauditReport.verdictCounts.disputed > 0 || reauditReport.verdictCounts.reopened > 0) {
            violations.push({
                code: "reaudit_disputed_or_reopened_receipts",
                entityId: "reaudit-report.v2.json",
                message: `reaudit-report.v2.json reports disputed=${reauditReport.verdictCounts.disputed}, reopened=${reauditReport.verdictCounts.reopened}.`,
            });
        }
        if (reauditReport.invariantCounts.bannedStatsOrOverviewSupportCitationsCount > 0) {
            violations.push({
                code: "reaudit_banned_stats_or_overview_citations",
                entityId: "reaudit-report.v2.json",
                message: `reaudit-report.v2.json reports ${reauditReport.invariantCounts.bannedStatsOrOverviewSupportCitationsCount} banned #Stats/Mod#Acquisition support citation(s).`,
            });
        }
        if (
            reauditReport.invariantCounts.unreleasedLeakedToPlayableCodexCount > 0
            || reauditReport.invariantCounts.unreleasedLeakedToActiveRoutesCount > 0
        ) {
            violations.push({
                code: "reaudit_unreleased_leaked_to_playable",
                entityId: "reaudit-report.v2.json",
                message: `reaudit-report.v2.json reports unreleased leakage (codex=${reauditReport.invariantCounts.unreleasedLeakedToPlayableCodexCount}, routes=${reauditReport.invariantCounts.unreleasedLeakedToActiveRoutesCount}).`,
            });
        }
        if (!reauditReport.validatorSummary.passed || reauditReport.validatorSummary.failureCount > 0) {
            violations.push({
                code: "reaudit_validate_bundle_failed",
                entityId: "reaudit-report.v2.json",
                message: `validateReauditBundle failed with ${reauditReport.validatorSummary.failureCount} failure(s): ${JSON.stringify(reauditReport.validatorSummary.countsByCode)}.`,
            });
        }
    }

    // Regression gates: 16 live examples + Galvanized Steel/Reflex/Elementalist + Judgement Points + Citrine
    const routesByItem = new Map<string, AcquisitionRoute[]>();
    for (const r of bundle.normalizedRoutes) {
        const list = routesByItem.get(r.rewardItemId) ?? [];
        list.push(r);
        routesByItem.set(r.rewardItemId, list);
    }
    const searchablePathSet = new Set<string>();
    for (const se of getCatalogSearchEntries()) {
        searchablePathSet.add(se.id);
        searchablePathSet.add(`items:${se.id}`);
        searchablePathSet.add(`mods:${se.id}`);
    }
    const getRoutes = (id: string): AcquisitionRoute[] => {
        const direct = routesByItem.get(id) ?? [];
        if (direct.length > 0) return direct;
        if (id.startsWith("mods:")) return routesByItem.get(`items:${id.slice(5)}`) ?? [];
        return [];
    };
    const getDisp = (id: string): ItemAcquisitionDisposition | undefined =>
        bundle.dispositionsById?.[id] ?? (id.startsWith("mods:") ? bundle.dispositionsById?.[`items:${id.slice(5)}`] : undefined);

    // 1. Unreleased Primed Mods MUST be excluded from playable Codex & have 0 active routes
    for (const [id, name] of [
        ["mods:/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert", "Primed Blunderbuss"],
        ["mods:/Lotus/Upgrades/Mods/Rifle/Expert/SniperReloadDamageModExpert", "Primed Charged Chamber"],
        ["mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldRechargeRateModExpert", "Primed Fast Deflection"],
        ["mods:/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponElectricityDamageModExpert", "Primed Electrified Barrel"],
    ] as const) {
        if (!isNonPlayableCatalogRecord(id) || getRoutes(id).length > 0 || searchablePathSet.has(id)) {
            violations.push({
                code: "live_regression_unreleased_primed_leaked",
                entityId: id,
                message: `Unreleased mod ${name} (${id}) must be non-playable, have 0 active routes, and be excluded from playable Codex.`,
            });
        }
    }

    // 2. Daily Tribute Primed Mods (Fury, Vigor, Sure Footed): Daily Tribute, untradeable, NOT Flawed Mod Variant
    for (const [id, name] of [
        ["mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert", "Primed Fury"],
        ["mods:/Lotus/Upgrades/Mods/Warframe/Expert/VigorModExpert", "Primed Vigor"],
        ["mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert", "Primed Sure Footed"],
    ] as const) {
        const routes = getRoutes(id);
        const disp = getDisp(id);
        const hasDailyTribute =
            routes.some((r) => /daily[-_ ]?tribute/i.test(`${r.sourceId} ${r.context.locationLabel ?? ""}`))
            || Boolean(disp && /daily tribute/i.test(`${disp.label} ${disp.reason}`));
        if (!hasDailyTribute || (disp && /flawed mod variant/i.test(disp.label)) || resolveVerifiedTradability(id, true) !== false) {
            violations.push({
                code: "live_regression_daily_tribute_primed",
                entityId: id,
                message: `Daily Tribute mod ${name} (${id}) must show Daily Tribute acquisition (not Flawed Mod Variant) and be untradeable.`,
            });
        }
    }

    // 3. Magnetic Might: The Hex quest inbox reward, untradeable, NOT trade-only
    const mmId = "mods:/Lotus/Upgrades/Mods/Pistol/DualStat/MagneticCritDamagePistolMod";
    const mmRoutes = getRoutes(mmId);
    const mmDisp = getDisp(mmId);
    const mmHasHex =
        mmRoutes.some((r) => /the[-_ ]?hex/i.test(`${r.sourceId} ${r.context.locationLabel ?? ""}`))
        || Boolean(mmDisp && /the hex/i.test(`${mmDisp.label} ${mmDisp.reason}`));
    if (!mmHasHex || mmDisp?.status === "trade-only" || resolveVerifiedTradability(mmId, true) !== false) {
        violations.push({
            code: "live_regression_magnetic_might",
            entityId: mmId,
            message: `Magnetic Might (${mmId}) must be The Hex quest inbox reward, untradeable, and NOT trade-only.`,
        });
    }

    // 4. All 7 Lua Halls of Ascension Drift Mods (incl. Collaboration Test for Coaction Drift)
    for (const [id, name, testRoom] of [
        ["mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModAgility", "Agility Drift", "Agility Test"],
        ["mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCollaboration", "Coaction Drift", "Collaboration Test"],
        ["mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCunning", "Cunning Drift", "Cunning Test"],
        ["mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModEndurance", "Endurance Drift", "Endurance Test"],
        ["mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModPower", "Power Drift", "Power Test"],
        ["mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModSpeed", "Speed Drift", "Speed Test"],
        ["mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModStealth", "Stealth Drift", "Stealth Test"],
    ] as const) {
        const routes = getRoutes(id);
        const disp = getDisp(id);
        const hasLuaHall = routes.some((r) =>
            /lua|halls-of-ascension|orokin/i.test(`${r.sourceId} ${r.context.locationLabel ?? ""} ${r.context.stageLabel ?? ""}`),
        );
        const hasRoomLabel =
            name !== "Coaction Drift"
            || routes.some((r) => /collaboration test/i.test(`${r.context.stageLabel ?? ""} ${r.context.locationLabel ?? ""} ${r.context.variant ?? ""}`));
        if (!hasLuaHall || !hasRoomLabel || disp?.status === "trade-only") {
            violations.push({
                code: "live_regression_lua_drift_mod",
                entityId: id,
                message: `Lua Drift mod ${name} (${id}) must have active Lua Halls of Ascension route (${testRoom}) and NOT be trade-only.`,
            });
        }
    }

    // 5. Adarza Claws: Beast Companion Weapon, 0 MR XP, untradeable, NOT Companion Precept
    const adarzaClawsId = "items:/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon";
    const adarzaDisp = getDisp(adarzaClawsId);
    const adarzaRoutes = getRoutes(adarzaClawsId);
    const adarzaIsBeastWeapon =
        Boolean(adarzaDisp && /beast|companion weapon|claws/i.test(`${adarzaDisp.label} ${adarzaDisp.reason}`))
        || adarzaRoutes.some((r) => /adarza|incubator|companion/i.test(`${r.sourceId} ${r.context.locationLabel ?? ""}`));
    if (!adarzaIsBeastWeapon || (adarzaDisp && /companion precept/i.test(adarzaDisp.label)) || resolveVerifiedTradability(adarzaClawsId, true) !== false) {
        violations.push({
            code: "live_regression_adarza_claws",
            entityId: adarzaClawsId,
            message: `Adarza Claws (${adarzaClawsId}) must be Beast Companion Weapon (not Companion Precept) and untradeable.`,
        });
    }

    // 6. Galvanized Steel / Reflex / Elementalist: Arbitration Honors (20 Vitus Essence), NOT Flawed Mod Variant
    for (const [id, name] of [
        ["mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod", "Galvanized Steel"],
        ["mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponHeavyAttackEfficiencySPMod", "Galvanized Reflex"],
        ["mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeStatusChanceSPMod", "Galvanized Elementalist"],
    ] as const) {
        const routes = getRoutes(id);
        const disp = getDisp(id);
        const hasArbHonors = routes.some((r) => /arbitration/i.test(`${r.sourceId} ${r.context.locationLabel ?? ""}`));
        if (!hasArbHonors || (disp && /flawed mod variant/i.test(disp.label))) {
            violations.push({
                code: "live_regression_galvanized_melee",
                entityId: id,
                message: `${name} (${id}) must have Arbitration Honors vendor route and NOT be mislabeled Flawed Mod Variant.`,
            });
        }
    }

    // 7. Judgement Points & Citrine Blueprint sanity gates
    const jpRoutes = getRoutes("items:/Lotus/Types/Items/MiscItems/KelaArenaToken");
    if (
        !jpRoutes.some((r) => r.sourceId === "data:node/sedna/nakki" && r.quantityMin === 10)
        || !jpRoutes.some((r) => r.sourceId === "data:node/sedna/yam" && r.quantityMin === 15)
        || !jpRoutes.some((r) => r.sourceId === "data:node/sedna/vodyanoi" && r.quantityMin === 25)
    ) {
        violations.push({
            code: "live_regression_judgement_points",
            entityId: "items:/Lotus/Types/Items/MiscItems/KelaArenaToken",
            message: "Judgement Points missing 3 verified Sedna Rathuum arena routes (Nakki 10, Yam 15, Vodyanoi 25).",
        });
    }
    const citrineRoutes = getRoutes("items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint");
    if (
        !citrineRoutes.some((r) => r.sourceId === "data:node/mars/tyana-pass")
        || !citrineRoutes.some((r) => r.sourceId === "data:vendor/deimos/otak")
    ) {
        violations.push({
            code: "live_regression_citrine_blueprint",
            entityId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint",
            message: "Citrine Blueprint missing Tyana Pass and/or Otak Unearth Citrine routes.",
        });
    }

    return violations;
}

export async function main(repoRoot = DEFAULT_REPO_ROOT): Promise<number> {
    const { bundle, missingArtifacts } = loadWorkspaceVerificationBundle(repoRoot);
    const violations: AcquisitionVerificationViolation[] = [];

    for (const missing of missingArtifacts) {
        violations.push({
            code: "missing_workspace_verification_artifact",
            entityId: missing,
            message: `Required verification ledger or dataset artifact is missing: ${missing}`,
        });
    }

    const result = await verifyCompleteAcquisitionCandidate(bundle);
    for (const v of result.violations) {
        violations.push(v);
    }
    for (const v of verifyWorkspaceReauditV2AndLiveRegressions(repoRoot, bundle)) {
        violations.push(v);
    }
    const countsByCode: Record<string, number> = {};
    for (const v of violations) {
        countsByCode[v.code] = (countsByCode[v.code] ?? 0) + 1;
    }

    const summary = {
        ok: violations.length === 0,
        violationCount: violations.length,
        countsByCode,
        missingArtifacts,
        stats: result.stats,
        violationsPreview: violations.slice(0, 30),
    };
    console.log(JSON.stringify(summary, null, 2));

    if (violations.length > 0) {
        process.exitCode = 1;
        return 1;
    }
    return 0;
}

const isDirectEntry =
    typeof process !== "undefined"
    && Array.isArray(process.argv)
    && process.argv[1] != null
    && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
    void main();
}
