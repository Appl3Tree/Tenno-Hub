import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { getNonPlayableRecordInfo, isRecordUnresolvedReleaseHold } from "../../src/domain/catalog/unreleasedCatalogRecords";
import { PR } from "../../src/domain/ids/prereqIds";
import { acquisitionBucketForId, acquisitionBucketPath } from "../../src/domain/items/acquisitionRouteBuckets";
import type { ItemAcquisitionDisposition } from "../../src/domain/items/itemAcquisitionDispositions";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { CanonicalAcquisitionScopeInventory, CanonicalEntryRecord } from "../auditCanonicalAcquisitionScope";
import { ACQUISITION_FINGERPRINT_DIR, type AcquisitionAssetDescriptor } from "../build/acquisitionPublicAssets";
import { verifyCanonicalAndOpportunityCompleteness, type AcquisitionVerificationCandidateBundle } from "../auditCompleteAcquisitionVerification";
import {
    ReauditStageCountersSchema,
    computeReauditReceiptSha256,
    type ProviderEvidenceRecord,
    type ReauditReceiptHashInput,
    type ReauditReceiptRecord,
    type ScopedAcquisitionClaim,
} from "../lib/acquisitionReauditSchema.ts";
import { linkOfficialModTables } from "../lib/officialModTableCrosswalk";
import { quotePassBOfficialRow } from "../lib/passBRetiredAndExcerpts";
import { buildCanonicalHoldSurfaceIndex, evaluatePassBAcceptance } from "../lib/quarantinedReleaseHoldGate";
import { readCompleteOfficialCategoricalPools } from "../lib/passBRouteOpportunityBridge";
import { buildRuntimeAcquisitionDispositions } from "../lib/reconcileCatalogAcquisitionCoverage";
import {
    validateReauditBundle,
    type ReauditShippedEntitySnapshot,
    type ReauditValidationBundleInput,
    type ReauditValidationFailure,
    type ReauditValidationFailureCode,
} from "../lib/validateReauditReceipts.ts";
import { computeCorpusMerkleRoot, OnlineAcquisitionCorpus, parseDeDropTablesHtml } from "../lib/onlineAcquisitionCorpus";
import { bindIndependentRouteClaims, buildAcquisitionVerificationLedgers, type OpportunityRecord } from "../buildAcquisitionVerificationLedgers";
import {
    createCatalogResolverContext,
    enumerateIndependentRegionalEnemyResourceOccurrences,
    type IndependentOpportunityOccurrence,
} from "../buildIndependentSourcesToItemsInventory";
import type { OfficialRow } from "../lib/officialDropTables";
import { REAUDIT_SOURCE_IDS, buildVerifiedReauditAcquisitionRoutes } from "../lib/verifiedReauditAcquisitionRoutes";
import {
    extractClaimChanceFields,
    mapRouteToAvailability,
    matchExactConditionalDeDropRow,
    matchRepeatedDeCategoricalPayout,
    parsePassBCliArgs,
    REPO_ROOT,
    runIndependentPassBReview,
} from "../runIndependentPassBReview";
import { auditRawDeFornaxTableCoverage } from "../lib/auditRawDeFornaxTableCoverage";

const PRIMED_BLUNDERBUSS_ID = "mods:/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert";
const PRIMED_FURY_ID = "mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert";
const PRIMED_VIGOR_ID = "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarHealthMaxModExpert";
const PRIMED_SURE_FOOTED_ID = "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert";
const PRIMED_CHARGED_CHAMBER_ID = "mods:/Lotus/Upgrades/Mods/Rifle/Expert/WeaponReloadDamageModExpert";
const PRIMED_CONTINUITY_ID = "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityDurationModExpert";
const MAGNETIC_MIGHT_ID = "mods:/Lotus/Upgrades/Mods/Pistol/DualStat/MagneticCritDamageMod";
const POWER_DRIFT_ID = "mods:/Lotus/Upgrades/Mods/Warframe/Drift/PowerDriftMod";
const COACTION_DRIFT_ID = "mods:/Lotus/Upgrades/Mods/Warframe/Drift/CoactionDriftMod";
const AGILITY_DRIFT_ID = "mods:/Lotus/Upgrades/Mods/Warframe/Drift/AgilityDriftMod";
const ADARZA_CLAWS_ID = "items:/Lotus/Types/Friendly/Pets/CatbrowPetMeleeWeaponAdarza";
const CITRINE_BP_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint";

const UPSTREAM_SNAPSHOT_SHA = "1111111111111111111111111111111111111111111111111111111111111111";
const ARTIFACT_SHA = "2222222222222222222222222222222222222222222222222222222222222222";
const DATA_FINGERPRINT_SHA = "3333333333333333333333333333333333333333333333333333333333333333";
const CONTENT_SHA_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const CONTENT_SHA_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const CONTENT_SHA_C = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const CONTENT_SHA_D = "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

const CANDIDATE_REVISION = "rev-2026-12-23-reaudit-v2";
const NOW_UTC = "2026-12-23T12:00:00.000Z";
const PASS_B_UTC = "2026-12-23T13:00:00.000Z";

function signReceipt(draft: ReauditReceiptHashInput): ReauditReceiptRecord {
    const hash = computeReauditReceiptSha256(draft);
    return {
        ...draft,
        passB: {
            ...draft.passB,
            receiptSha256: hash,
        },
    };
}

function makeEvidence(
    overrides: Partial<ProviderEvidenceRecord> & Pick<ProviderEvidenceRecord, "evidenceId" | "provider">,
): ProviderEvidenceRecord {
    const defaultUrls: Record<ProviderEvidenceRecord["provider"], string> = {
        de_official: "https://www.warframe.com/droptables",
        warframe_wiki: "https://wiki.warframe.com/w/Example_Item",
        fandom_wiki: "https://warframe.fandom.com/wiki/Example_Item",
        de_patch_notes: "https://www.warframe.com/en/patch-notes/pc/38-0-0",
        public_export: "https://content.warframe.com/PublicExport/Manifest/ExportUpgrades_en.json",
        corroborating: "https://gamers.wiki/en/games/warframe/guides/example",
    };
    const url = overrides.url ?? defaultUrls[overrides.provider];
    return {
        evidenceId: overrides.evidenceId,
        provider: overrides.provider,
        ...(overrides.displayLabel ? { displayLabel: overrides.displayLabel } : {}),
        url,
        finalUrl: overrides.finalUrl ?? url,
        permanentUrl: overrides.permanentUrl ?? `${url}?rev=pinned`,
        revision: overrides.revision ?? "rev-2026-12-23",
        retrievedAtUtc: overrides.retrievedAtUtc ?? NOW_UTC,
        contentSha256: overrides.contentSha256 === undefined ? CONTENT_SHA_A : overrides.contentSha256,
        section: overrides.section ?? "Acquisition",
        locator: overrides.locator ?? "Acquisition#row-1",
        exactEntityMatched: overrides.exactEntityMatched ?? true,
        matchedEntityName: overrides.matchedEntityName === undefined ? "Example Item" : overrides.matchedEntityName,
        excerpt: overrides.excerpt ?? "Example Item is obtained from Example Source.",
        evidenceRole: overrides.evidenceRole ?? "supports_acquisition",
        queryTerms: overrides.queryTerms ?? ["Example Item"],
        upstreamLineage: overrides.upstreamLineage ?? {
            originFamily: `primary_${overrides.provider}`,
            sharedTemplateId: null,
            mirroredFrom: null,
            sharedLineageAcknowledged: false,
        },
        limitations: overrides.limitations ?? [],
        httpStatus: overrides.httpStatus ?? 200,
    };
}

function makePassB(
    reviewerId = "independent-reviewer-pass-b-01",
): ReauditReceiptHashInput["passB"] {
    return {
        reviewerId,
        reviewedAtUtc: PASS_B_UTC,
        distinctFromResearcher: true,
        questionsAnswered: {
            differentVariantOrItemCheck: "Verified exact canonical ID, variant, and reward form against primary passages.",
            sourceMatchesInstructionCheck: "Confirmed cited source describes the exact action and output shown to the player.",
            competingRouteOrExceptionCheck: "Checked alternate routes, vendor offers, and patch updates for contradictions.",
            playerFollowsTodayOutcomeCheck: "Verified what a player following this route today receives and any returning-player caveats.",
            crossFieldConsistencyCheck: "Verified labels, dates, availability, costs, odds, prerequisites, and tradability agree.",
        },
        verdict: "confirmed",
        discrepancyNotes: [],
    };
}

function makeBrowserRefs(slug: string): Pick<ReauditReceiptRecord, "browserEvidenceRef" | "visualInspectionRef"> {
    return {
        browserEvidenceRef: {
            revision: CANDIDATE_REVISION,
            dataFingerprintSha256: DATA_FINGERPRINT_SHA,
            capturePath: `artifacts/browser/${slug}.png`,
            engines: ["chromium", "webkit"],
            viewports: ["1440x900", "390x844"],
            passed: true,
        },
        visualInspectionRef: {
            inspectorId: "qa-visual-inspector-01",
            inspectedAtUtc: PASS_B_UTC,
            contactSheetPath: `artifacts/browser/contact-sheet-${slug}.png`,
            fullResolutionReviewed: true,
            verdict: "passed",
        },
    };
}

function buildDailyTributePrimedReceipt(config: {
    canonicalId: string;
    displayName: string;
    slug: string;
    milestoneDay: number;
    claimId: string;
    introducedOn: string;
    introducedInUpdate: string;
    excerptDays: string;
}): { receipt: ReauditReceiptRecord; shipped: ReauditShippedEntitySnapshot } {
    const dePatchId = `ev:${config.slug}:de-patch`;
    const wfWikiId = `ev:${config.slug}:wf-wiki`;
    const fandomId = `ev:${config.slug}:fandom`;
    const deDropId = `ev:${config.slug}:de-drop`;

    const excerpt = `${config.displayName} is an untradable Mod granted via Daily Tribute milestone choices at ${config.excerptDays} (${config.introducedInUpdate}, ${config.introducedOn}).`;

    const claim: ScopedAcquisitionClaim = {
        claimId: config.claimId,
        canonicalId: config.canonicalId,
        variant: "primed",
        rewardForm: "mod",
        methodKind: "daily_tribute",
        sourceId: "source:daily-tribute",
        sourceName: "Daily Tribute",
        location: "Orbiter Login Reward",
        steps: [`Reach Daily Tribute Day ${config.milestoneDay} and select ${config.displayName} from the milestone choice pool.`],
        costs: [],
        chance: 1,
        chanceBasis: "guaranteed",
        quantityMin: 1,
        quantityMax: 1,
        milestoneDay: config.milestoneDay,
        stage: `Day ${config.milestoneDay} Milestone`,
        prerequisites: [`Daily Tribute Day ${config.milestoneDay}`],
        repeatability: "one_time_per_milestone_pool",
        activeWindow: "always",
        effectiveDates: {
            introducedOn: config.introducedOn,
            introducedInUpdate: config.introducedInUpdate,
            lastVerifiedOn: "2026-12-23",
        },
        tradable: false,
        availability: "current",
        evidenceIds: [dePatchId, wfWikiId, fandomId],
    };

    const receipt = signReceipt({
        schemaVersion: 2,
        canonicalId: config.canonicalId,
        variant: "primed",
        entityKind: "mod",
        category: "Mods",
        displayName: config.displayName,
        rawIds: [config.canonicalId],
        aliases: [],
        verifiedTradable: false,
        inputFingerprintSha256: UPSTREAM_SNAPSHOT_SHA,
        ruleVersion: "reaudit-rules-v2.0.0",
        providerChecks: [
            makeEvidence({
                evidenceId: deDropId,
                provider: "de_official",
                url: "https://www.warframe.com/droptables",
                locator: "droptables#search-zero",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: `Zero rows matching "${config.displayName}" in DE mission/enemy drop tables (expected for Daily Tribute).`,
                evidenceRole: "no_matching_record",
                queryTerms: [config.displayName],
                contentSha256: CONTENT_SHA_A,
            }),
            makeEvidence({
                evidenceId: dePatchId,
                provider: "de_patch_notes",
                url: "https://www.warframe.com/en/patch-notes/pc/36-0-0",
                locator: "patch-36#daily-tribute",
                matchedEntityName: config.displayName,
                excerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: [config.displayName, "Daily Tribute"],
                contentSha256: CONTENT_SHA_B,
                upstreamLineage: { originFamily: "de_official_patch_notes" },
            }),
            makeEvidence({
                evidenceId: wfWikiId,
                provider: "warframe_wiki",
                url: `https://wiki.warframe.com/w/${config.displayName.replace(/\s+/g, "_")}`,
                locator: "Acquisition#Daily_Tribute",
                matchedEntityName: config.displayName,
                excerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: [config.displayName],
                contentSha256: CONTENT_SHA_C,
                upstreamLineage: { originFamily: "warframe_wiki_verified_u36" },
            }),
            makeEvidence({
                evidenceId: fandomId,
                provider: "fandom_wiki",
                url: `https://warframe.fandom.com/wiki/${config.displayName.replace(/\s+/g, "_")}`,
                locator: "Acquisition#Daily_Tribute",
                matchedEntityName: config.displayName,
                excerpt,
                evidenceRole: "supports_release",
                queryTerms: [config.displayName],
                contentSha256: CONTENT_SHA_D,
                upstreamLineage: { originFamily: "fandom_archive_daily_tribute" },
            }),
        ],
        claims: [claim],
        passA: {
            researcherId: "researcher-pass-a-01",
            recordedAtUtc: NOW_UTC,
            blindToProduction: true,
            exactEntity: {
                canonicalId: config.canonicalId,
                displayName: config.displayName,
                variant: "primed",
                entityKind: "mod",
                rewardForm: "mod",
            },
            rawIds: [config.canonicalId],
            aliases: [],
            inclusionDecision: "playable_collectible",
            releaseStatus: "released_active",
            firstDistribution: {
                date: config.introducedOn,
                updateName: config.introducedInUpdate,
                methodSummary: `Daily Tribute Day ${config.milestoneDay} milestone reward`,
                evidenceIds: [dePatchId, fandomId],
                corroboratedByItemMention: true,
            },
            platformRestrictions: [],
            endOrReturnDates: {
                retiredDate: null,
                retiredUpdate: null,
                returnNotes: null,
                retirementEvidenceIds: [],
            },
            expectedClaimIds: [config.claimId],
            rejectedAlternatives: [
                {
                    alternative: "Iron Wake Credit Purchase",
                    reason: "Iron Wake sells Flawed Mods, never Daily Tribute Primed Mods.",
                    evidenceIds: [dePatchId],
                },
            ],
            conclusion: `${config.displayName} is a verified released Daily Tribute milestone Primed Mod, untradable, and must remain in playable collection.`,
        },
        passB: makePassB(),
        beforeAfterDiff: {
            beforeSummary: "Incorrect Iron Wake Flawed Mod fallback.",
            afterSummary: `Daily Tribute Day ${config.milestoneDay} milestone reward.`,
            changedFields: ["claims", "evidence"],
        },
        affectedConsumers: ["Codex", "Mods", "SearchDetail", "Goals"],
        ...makeBrowserRefs(config.slug),
        remainingIssue: null,
    });

    const shipped: ReauditShippedEntitySnapshot = {
        canonicalId: config.canonicalId,
        displayName: config.displayName,
        entityKind: "mod",
        category: "Mods",
        rewardForm: "mod",
        releaseStatus: "released_active",
        tradableBadge: false,
        releaseDate: {
            date: config.introducedOn,
            updateName: config.introducedInUpdate,
            corroboratedByItemMention: true,
            evidenceIds: [dePatchId],
        },
        claims: [structuredClone(claim)],
        evidenceLinks: [
            { url: "https://www.warframe.com/en/patch-notes/pc/36-0-0", label: "Official Warframe Patch Notes", evidenceId: dePatchId },
            { url: `https://wiki.warframe.com/w/${config.displayName.replace(/\s+/g, "_")}`, label: "Warframe Wiki", evidenceId: wfWikiId },
        ],
    };

    return { receipt, shipped };
}

function buildDriftModFixture(config: {
    canonicalId: string;
    displayName: string;
    slug: string;
    claimId: string;
    roomName: string;
}): { receipt: ReauditReceiptRecord; shipped: ReauditShippedEntitySnapshot } {
    const deDropId = `ev:${config.slug}:de-drop`;
    const wfWikiId = `ev:${config.slug}:wf-wiki`;
    const fandomId = `ev:${config.slug}:fandom`;
    const guideId = `ev:${config.slug}:guide`;

    const excerpt = `${config.displayName} is a tradable Mod rewarded from the Lua Halls of Ascension ${config.roomName} challenge room after solving the puzzle and entering the portal (Update 18.0, 2015-12-03).`;

    const claim: ScopedAcquisitionClaim = {
        claimId: config.claimId,
        canonicalId: config.canonicalId,
        variant: "standard",
        rewardForm: "mod",
        methodKind: "puzzle_challenge",
        sourceId: `source:lua-${config.roomName.toLowerCase().replace(/\s+/g, "-")}`,
        sourceName: config.roomName,
        location: "Lua — Halls of Ascension",
        steps: [
            `Locate the ${config.roomName} challenge room on an eligible Lua mission.`,
            `Complete the ${config.roomName} puzzle and claim ${config.displayName} from the reward portal.`,
        ],
        costs: [],
        chance: 1,
        chanceBasis: "guaranteed",
        quantityMin: 1,
        quantityMax: 1,
        stage: config.roomName,
        prerequisites: ["The Second Dream"],
        repeatability: "repeatable",
        activeWindow: "always",
        effectiveDates: {
            introducedOn: "2015-12-03",
            introducedInUpdate: "Update 18.0",
            lastVerifiedOn: "2026-12-23",
        },
        tradable: true,
        availability: "current",
        evidenceIds: [wfWikiId, fandomId, guideId],
    };

    const receipt = signReceipt({
        schemaVersion: 2,
        canonicalId: config.canonicalId,
        variant: "standard",
        entityKind: "mod",
        category: "Mods",
        displayName: config.displayName,
        rawIds: [config.canonicalId],
        aliases: [],
        verifiedTradable: true,
        inputFingerprintSha256: UPSTREAM_SNAPSHOT_SHA,
        ruleVersion: "reaudit-rules-v2.0.0",
        providerChecks: [
            makeEvidence({
                evidenceId: deDropId,
                provider: "de_official",
                url: "https://www.warframe.com/droptables",
                locator: "droptables#search-zero",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: `Zero rows matching "${config.displayName}" in DE drop tables because Lua puzzle portals are scripted grants.`,
                evidenceRole: "no_matching_record",
                queryTerms: [config.displayName],
            }),
            makeEvidence({
                evidenceId: wfWikiId,
                provider: "warframe_wiki",
                url: `https://wiki.warframe.com/w/${config.displayName.replace(/\s+/g, "_")}`,
                locator: "Acquisition#Halls_of_Ascension",
                matchedEntityName: config.displayName,
                excerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: [config.displayName, config.roomName],
                upstreamLineage: { originFamily: "warframe_wiki_lua_puzzles" },
            }),
            makeEvidence({
                evidenceId: fandomId,
                provider: "fandom_wiki",
                url: `https://warframe.fandom.com/wiki/${config.displayName.replace(/\s+/g, "_")}`,
                locator: "Acquisition#Halls_of_Ascension",
                matchedEntityName: config.displayName,
                excerpt,
                evidenceRole: "supports_release",
                queryTerms: [config.displayName, config.roomName],
                upstreamLineage: { originFamily: "fandom_archive_lua_puzzles" },
            }),
            makeEvidence({
                evidenceId: guideId,
                provider: "corroborating",
                url: "https://gamers.wiki/en/games/warframe/guides/warframe-lua-halls-of-ascension-find-and-solve-all-7-tests",
                locator: `Halls_of_Ascension#${config.roomName.replace(/\s+/g, "_")}`,
                matchedEntityName: config.displayName,
                excerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: [config.displayName, config.roomName],
                upstreamLineage: { originFamily: "independent_gamers_wiki_in_game_test" },
            }),
        ],
        claims: [claim],
        passA: {
            researcherId: "researcher-pass-a-02",
            recordedAtUtc: NOW_UTC,
            blindToProduction: true,
            exactEntity: {
                canonicalId: config.canonicalId,
                displayName: config.displayName,
                variant: "standard",
                entityKind: "mod",
                rewardForm: "mod",
            },
            rawIds: [config.canonicalId],
            aliases: [],
            inclusionDecision: "playable_collectible",
            releaseStatus: "released_active",
            firstDistribution: {
                date: "2015-12-03",
                updateName: "Update 18.0",
                methodSummary: `Lua Halls of Ascension — ${config.roomName}`,
                evidenceIds: [guideId, fandomId],
                corroboratedByItemMention: true,
            },
            platformRestrictions: [],
            endOrReturnDates: {
                retiredDate: null,
                retiredUpdate: null,
                returnNotes: null,
                retirementEvidenceIds: [],
            },
            expectedClaimIds: [config.claimId],
            rejectedAlternatives: [
                {
                    alternative: "Trade-only",
                    reason: "Lua Halls of Ascension challenge room remains active and repeatable.",
                    evidenceIds: [guideId],
                },
            ],
            conclusion: `${config.displayName} is actively obtainable from the Lua ${config.roomName} challenge room and is not trade-only.`,
        },
        passB: makePassB("independent-reviewer-pass-b-02"),
        beforeAfterDiff: {
            beforeSummary: "Incorrectly marked trade-only.",
            afterSummary: `Lua Halls of Ascension (${config.roomName}).`,
            changedFields: ["claims"],
        },
        affectedConsumers: ["Codex", "Mods", "SearchDetail", "FarmingPlanner"],
        ...makeBrowserRefs(config.slug),
        remainingIssue: null,
    });

    const shipped: ReauditShippedEntitySnapshot = {
        canonicalId: config.canonicalId,
        displayName: config.displayName,
        entityKind: "mod",
        category: "Mods",
        rewardForm: "mod",
        releaseStatus: "released_active",
        tradableBadge: true,
        releaseDate: {
            date: "2015-12-03",
            updateName: "Update 18.0",
            corroboratedByItemMention: true,
            evidenceIds: [guideId],
        },
        claims: [structuredClone(claim)],
        evidenceLinks: [
            { url: `https://wiki.warframe.com/w/${config.displayName.replace(/\s+/g, "_")}`, label: "Warframe Wiki", evidenceId: wfWikiId },
        ],
    };

    return { receipt, shipped };
}

function buildCleanBaselineBundle(): ReauditValidationBundleInput {
    // 1. Primed Blunderbuss (unreleased_unverified)
    const primedBlunderbussReceipt = signReceipt({
        schemaVersion: 2,
        canonicalId: PRIMED_BLUNDERBUSS_ID,
        variant: "primed",
        entityKind: "mod",
        category: "Mods",
        displayName: "Primed Blunderbuss",
        rawIds: [PRIMED_BLUNDERBUSS_ID],
        aliases: [],
        verifiedTradable: false,
        inputFingerprintSha256: UPSTREAM_SNAPSHOT_SHA,
        ruleVersion: "reaudit-rules-v2.0.0",
        providerChecks: [
            makeEvidence({
                evidenceId: "ev:primed-blunderbuss:de-drop",
                provider: "de_official",
                locator: "droptables#search-zero",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "Zero matching records for Primed Blunderbuss in DE official drop tables.",
                evidenceRole: "no_matching_record",
                queryTerms: ["Primed Blunderbuss"],
            }),
            makeEvidence({
                evidenceId: "ev:primed-blunderbuss:wf-wiki",
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Primed_Blunderbuss",
                locator: "article-missing",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "No released Primed Blunderbuss article exists on Warframe Wiki.",
                evidenceRole: "missing_article",
                queryTerms: ["Primed Blunderbuss"],
            }),
            makeEvidence({
                evidenceId: "ev:primed-blunderbuss:fandom",
                provider: "fandom_wiki",
                url: "https://warframe.fandom.com/wiki/Primed_Blunderbuss",
                locator: "article-missing",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "No released Primed Blunderbuss article exists on Fandom archive.",
                evidenceRole: "missing_article",
                queryTerms: ["Primed Blunderbuss"],
            }),
            makeEvidence({
                evidenceId: "ev:primed-blunderbuss:de-patch",
                provider: "de_patch_notes",
                url: "https://www.warframe.com/en/patch-notes/pc/30-5-0",
                locator: "Update 30.5#Critical Deceleration",
                matchedEntityName: "Primed Blunderbuss",
                excerpt: "can no longer stack with Blunderbuss/Primed Blunderbuss*** If we release that.... ;) Maybe.",
                evidenceRole: "supports_identity_only",
                queryTerms: ["Primed Blunderbuss"],
            }),
        ],
        claims: [],
        passA: {
            researcherId: "researcher-pass-a-01",
            recordedAtUtc: NOW_UTC,
            blindToProduction: true,
            exactEntity: {
                canonicalId: PRIMED_BLUNDERBUSS_ID,
                displayName: "Primed Blunderbuss",
                variant: "primed",
                entityKind: "mod",
                rewardForm: "mod",
            },
            rawIds: [PRIMED_BLUNDERBUSS_ID],
            aliases: [],
            inclusionDecision: "excluded_unreleased",
            releaseStatus: "unreleased_unverified",
            firstDistribution: {
                date: null,
                updateName: null,
                methodSummary: null,
                evidenceIds: [],
                corroboratedByItemMention: false,
            },
            platformRestrictions: [],
            endOrReturnDates: {
                retiredDate: null,
                retiredUpdate: null,
                returnNotes: null,
                retirementEvidenceIds: [],
            },
            expectedClaimIds: [],
            rejectedAlternatives: [
                {
                    alternative: "Iron Wake Credit Purchase",
                    reason: "Iron Wake sells Flawed Mods; Primed Blunderbuss was never released to players.",
                    evidenceIds: ["ev:primed-blunderbuss:de-drop"],
                },
            ],
            conclusion: "Primed Blunderbuss has no affirmative public release evidence and must be excluded from playable collectibles.",
        },
        passB: makePassB(),
        beforeAfterDiff: {
            beforeSummary: "Displayed Iron Wake Flawed Mod purchase and Vanilla 2012-10-25 release date.",
            afterSummary: "Excluded as unreleased_unverified; preserved only for legacy diagnostics.",
            changedFields: ["releaseStatus", "inclusionDecision", "claims"],
        },
        affectedConsumers: ["Codex", "Mods", "Goals", "BuildPlanner"],
        ...makeBrowserRefs("primed-blunderbuss"),
        remainingIssue: null,
    });

    // 2. Primed Charged Chamber (unreleased_unverified)
    const primedChargedChamberReceipt = signReceipt({
        schemaVersion: 2,
        canonicalId: PRIMED_CHARGED_CHAMBER_ID,
        variant: "primed",
        entityKind: "mod",
        category: "Mods",
        displayName: "Primed Charged Chamber",
        rawIds: [PRIMED_CHARGED_CHAMBER_ID],
        aliases: ["alias:primed-charged-chamber"],
        verifiedTradable: false,
        inputFingerprintSha256: UPSTREAM_SNAPSHOT_SHA,
        ruleVersion: "reaudit-rules-v2.0.0",
        providerChecks: [
            makeEvidence({
                evidenceId: "ev:primed-charged-chamber:de-drop",
                provider: "de_official",
                locator: "droptables#search-zero",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "Zero rows matching Primed Charged Chamber in DE drop tables.",
                evidenceRole: "no_matching_record",
                queryTerms: ["Primed Charged Chamber"],
            }),
            makeEvidence({
                evidenceId: "ev:primed-charged-chamber:wf-wiki",
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Primed_Charged_Chamber",
                locator: "article-missing",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "No released Primed Charged Chamber record; distinct from Primed Chamber.",
                evidenceRole: "missing_article",
                queryTerms: ["Primed Charged Chamber"],
            }),
            makeEvidence({
                evidenceId: "ev:primed-charged-chamber:fandom",
                provider: "fandom_wiki",
                url: "https://warframe.fandom.com/wiki/Primed_Charged_Chamber",
                locator: "article-missing",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "No released Primed Charged Chamber record on Fandom archive.",
                evidenceRole: "missing_article",
                queryTerms: ["Primed Charged Chamber"],
            }),
            makeEvidence({
                evidenceId: "ev:primed-charged-chamber:export",
                provider: "public_export",
                locator: `ExportUpgrades.json#${PRIMED_CHARGED_CHAMBER_ID.slice("mods:".length)}`,
                matchedEntityName: "Primed Charged Chamber",
                excerpt: `Primed Charged Chamber: ${PRIMED_CHARGED_CHAMBER_ID.slice("mods:".length)} (distinct upgrade record).`,
                evidenceRole: "supports_identity_only",
                queryTerms: ["Primed Charged Chamber"],
            }),
        ],
        claims: [],
        passA: {
            researcherId: "researcher-pass-a-01",
            recordedAtUtc: NOW_UTC,
            blindToProduction: true,
            exactEntity: {
                canonicalId: PRIMED_CHARGED_CHAMBER_ID,
                displayName: "Primed Charged Chamber",
                variant: "primed",
                entityKind: "mod",
                rewardForm: "mod",
            },
            rawIds: [PRIMED_CHARGED_CHAMBER_ID],
            aliases: ["alias:primed-charged-chamber"],
            inclusionDecision: "excluded_unreleased",
            releaseStatus: "unreleased_unverified",
            firstDistribution: {
                date: null,
                updateName: null,
                methodSummary: null,
                evidenceIds: [],
                corroboratedByItemMention: false,
            },
            platformRestrictions: [],
            endOrReturnDates: {
                retiredDate: null,
                retiredUpdate: null,
                returnNotes: null,
                retirementEvidenceIds: [],
            },
            expectedClaimIds: [],
            rejectedAlternatives: [
                {
                    alternative: "Join with Primed Chamber",
                    reason: "Primed Chamber is a distinct Mod (/Lotus/Upgrades/Mods/Rifle/EventSniperReloadDamageMod).",
                    evidenceIds: ["ev:primed-charged-chamber:wf-wiki"],
                },
            ],
            conclusion: "Primed Charged Chamber is an unreleased Expert record distinct from Primed Chamber.",
        },
        passB: makePassB(),
        beforeAfterDiff: {
            beforeSummary: "Incorrect Iron Wake text and Primed Chamber stats link.",
            afterSummary: "Excluded as unreleased_unverified.",
            changedFields: ["releaseStatus", "claims"],
        },
        affectedConsumers: ["Codex", "Mods"],
        ...makeBrowserRefs("primed-charged-chamber"),
        remainingIssue: null,
    });

    // 3. Daily Tribute Primed Mods (Protected /Expert/ records)
    const primedFury = buildDailyTributePrimedReceipt({
        canonicalId: PRIMED_FURY_ID,
        displayName: "Primed Fury",
        slug: "primed-fury",
        milestoneDay: 200,
        claimId: "claim:primed-fury:daily-tribute",
        introducedOn: "2016-05-11",
        introducedInUpdate: "Update 18.11",
        excerptDays: "Day 200, 400, 600, or 900 (Day 200 Milestone)",
    });
    const primedVigor = buildDailyTributePrimedReceipt({
        canonicalId: PRIMED_VIGOR_ID,
        displayName: "Primed Vigor",
        slug: "primed-vigor",
        milestoneDay: 200,
        claimId: "claim:primed-vigor:daily-tribute",
        introducedOn: "2016-11-11",
        introducedInUpdate: "Update 19.0",
        excerptDays: "Day 200, 400, 600, or 900 (Day 200 Milestone)",
    });
    const primedSureFooted = buildDailyTributePrimedReceipt({
        canonicalId: PRIMED_SURE_FOOTED_ID,
        displayName: "Primed Sure Footed",
        slug: "primed-sure-footed",
        milestoneDay: 400,
        claimId: "claim:primed-sure-footed:daily-tribute",
        introducedOn: "2018-05-17",
        introducedInUpdate: "Update 22.20",
        excerptDays: "Day 400, 600, or 900 (Day 400 Milestone)",
    });

    // 4. Primed Continuity (Baro Ki'Teer rotating_inactive)
    const pcDePatch = "ev:primed-continuity:de-patch";
    const pcWfWiki = "ev:primed-continuity:wf-wiki";
    const pcFandom = "ev:primed-continuity:fandom";
    const pcExcerpt = "Primed Continuity is a tradable Mod sold by Baro Ki'Teer in Tenno Relays for 350 Ducats and 110,000 Credits (Update 15.6, 2014-12-12).";
    const pcClaim: ScopedAcquisitionClaim = {
        claimId: "claim:primed-continuity:baro",
        canonicalId: PRIMED_CONTINUITY_ID,
        variant: "primed",
        rewardForm: "mod",
        methodKind: "baro_kiteer",
        sourceId: "source:baro-kiteer",
        sourceName: "Baro Ki'Teer",
        location: "Tenno Relay — Void Trader",
        steps: ["Visit Baro Ki'Teer during a rotation stocking Primed Continuity and buy it for 350 Ducats and 110,000 Credits."],
        costs: [
            { currency: "Ducats", amount: 350 },
            { currency: "Credits", amount: 110_000 },
        ],
        chance: 1,
        chanceBasis: "guaranteed",
        quantityMin: 1,
        quantityMax: 1,
        prerequisites: ["Relay Access"],
        repeatability: "limited_per_rotation",
        activeWindow: "baro_biweekly_rotation",
        effectiveDates: {
            introducedOn: "2014-12-12",
            introducedInUpdate: "Update 15.6",
            lastVerifiedOn: "2026-12-23",
        },
        tradable: true,
        availability: "rotating_inactive",
        evidenceIds: [pcDePatch, pcWfWiki, pcFandom],
    };
    const primedContinuityReceipt = signReceipt({
        schemaVersion: 2,
        canonicalId: PRIMED_CONTINUITY_ID,
        variant: "primed",
        entityKind: "mod",
        category: "Mods",
        displayName: "Primed Continuity",
        rawIds: [PRIMED_CONTINUITY_ID],
        aliases: [],
        verifiedTradable: true,
        inputFingerprintSha256: UPSTREAM_SNAPSHOT_SHA,
        ruleVersion: "reaudit-rules-v2.0.0",
        providerChecks: [
            makeEvidence({
                evidenceId: "ev:primed-continuity:de-drop",
                provider: "de_official",
                locator: "droptables#search-zero",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "Baro Ki'Teer vendor inventory is not listed in DE mission drop tables.",
                evidenceRole: "no_matching_record",
                queryTerms: ["Primed Continuity"],
            }),
            makeEvidence({
                evidenceId: pcDePatch,
                provider: "de_patch_notes",
                url: "https://www.warframe.com/en/patch-notes/pc/15-6-0",
                locator: "patch-15-6#void-trader",
                matchedEntityName: "Primed Continuity",
                excerpt: pcExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: ["Primed Continuity", "Baro Ki'Teer"],
            }),
            makeEvidence({
                evidenceId: pcWfWiki,
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Primed_Continuity",
                locator: "Acquisition#Baro",
                matchedEntityName: "Primed Continuity",
                excerpt: pcExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: ["Primed Continuity"],
            }),
            makeEvidence({
                evidenceId: pcFandom,
                provider: "fandom_wiki",
                url: "https://warframe.fandom.com/wiki/Primed_Continuity",
                locator: "Acquisition#Baro",
                matchedEntityName: "Primed Continuity",
                excerpt: pcExcerpt,
                evidenceRole: "supports_release",
                queryTerms: ["Primed Continuity"],
            }),
        ],
        claims: [pcClaim],
        passA: {
            researcherId: "researcher-pass-a-01",
            recordedAtUtc: NOW_UTC,
            blindToProduction: true,
            exactEntity: {
                canonicalId: PRIMED_CONTINUITY_ID,
                displayName: "Primed Continuity",
                variant: "primed",
                entityKind: "mod",
                rewardForm: "mod",
            },
            rawIds: [PRIMED_CONTINUITY_ID],
            aliases: [],
            inclusionDecision: "playable_collectible",
            releaseStatus: "released_rotating_or_event",
            firstDistribution: {
                date: "2014-12-12",
                updateName: "Update 15.6",
                methodSummary: "Baro Ki'Teer Void Trader offering",
                evidenceIds: [pcDePatch, pcFandom],
                corroboratedByItemMention: true,
            },
            platformRestrictions: [],
            endOrReturnDates: {
                retiredDate: null,
                retiredUpdate: null,
                returnNotes: "Returns periodically in Baro Ki'Teer's biweekly rotation.",
                retirementEvidenceIds: [],
            },
            expectedClaimIds: [pcClaim.claimId],
            rejectedAlternatives: [],
            conclusion: "Primed Continuity is a rotating Baro Ki'Teer Primed Mod, currently between rotations (rotating_inactive), not retired.",
        },
        passB: makePassB(),
        beforeAfterDiff: {
            beforeSummary: "Verified baseline Baro route.",
            afterSummary: "Confirmed rotating_inactive Baro Ki'Teer route.",
            changedFields: [],
        },
        affectedConsumers: ["Codex", "Mods", "SearchDetail"],
        ...makeBrowserRefs("primed-continuity"),
        remainingIssue: null,
    });
    const primedContinuityShipped: ReauditShippedEntitySnapshot = {
        canonicalId: PRIMED_CONTINUITY_ID,
        displayName: "Primed Continuity",
        entityKind: "mod",
        category: "Mods",
        rewardForm: "mod",
        releaseStatus: "released_rotating_or_event",
        tradableBadge: true,
        releaseDate: {
            date: "2014-12-12",
            updateName: "Update 15.6",
            corroboratedByItemMention: true,
            evidenceIds: [pcDePatch],
        },
        claims: [structuredClone(pcClaim)],
    };

    // 5. Magnetic Might (The Hex quest inbox reward, untradable)
    const mmDePatch = "ev:magnetic-might:de-patch";
    const mmWfWiki = "ev:magnetic-might:wf-wiki";
    const mmFandom = "ev:magnetic-might:fandom";
    const mmExcerpt = "Magnetic Might is an untradable pistol Mod awarded via Inbox upon completing The Hex quest (Update 38, 2024-12-13).";
    const mmClaim: ScopedAcquisitionClaim = {
        claimId: "claim:magnetic-might:the-hex",
        canonicalId: MAGNETIC_MIGHT_ID,
        variant: "standard",
        rewardForm: "mod",
        methodKind: "quest_reward",
        sourceId: "source:quest-the-hex",
        sourceName: "The Hex",
        location: "Inbox Delivery after The Hex Quest",
        steps: ["Complete The Hex quest and claim Magnetic Might from your Inbox."],
        costs: [],
        chance: 1,
        chanceBasis: "guaranteed",
        quantityMin: 1,
        quantityMax: 1,
        prerequisites: ["The Lotus Eaters"],
        repeatability: "one_time",
        activeWindow: "always",
        effectiveDates: {
            introducedOn: "2024-12-13",
            introducedInUpdate: "Update 38",
            lastVerifiedOn: "2026-12-23",
        },
        tradable: false,
        availability: "current",
        evidenceIds: [mmDePatch, mmWfWiki, mmFandom],
    };
    const magneticMightReceipt = signReceipt({
        schemaVersion: 2,
        canonicalId: MAGNETIC_MIGHT_ID,
        variant: "standard",
        entityKind: "mod",
        category: "Mods",
        displayName: "Magnetic Might",
        rawIds: [MAGNETIC_MIGHT_ID],
        aliases: [],
        verifiedTradable: false,
        inputFingerprintSha256: UPSTREAM_SNAPSHOT_SHA,
        ruleVersion: "reaudit-rules-v2.0.0",
        providerChecks: [
            makeEvidence({
                evidenceId: "ev:magnetic-might:de-drop",
                provider: "de_official",
                locator: "droptables#search-zero",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "Quest inbox grant Magnetic Might is not listed in mission drop tables.",
                evidenceRole: "no_matching_record",
                queryTerms: ["Magnetic Might"],
            }),
            makeEvidence({
                evidenceId: mmDePatch,
                provider: "de_patch_notes",
                url: "https://www.warframe.com/en/patch-notes/pc/38-0-0",
                locator: "patch-38#the-hex-rewards",
                matchedEntityName: "Magnetic Might",
                excerpt: mmExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: ["Magnetic Might", "The Hex"],
            }),
            makeEvidence({
                evidenceId: mmWfWiki,
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Magnetic_Might",
                locator: "Acquisition#The_Hex",
                matchedEntityName: "Magnetic Might",
                excerpt: mmExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: ["Magnetic Might"],
            }),
            makeEvidence({
                evidenceId: mmFandom,
                provider: "fandom_wiki",
                url: "https://warframe.fandom.com/wiki/Magnetic_Might",
                locator: "Acquisition#The_Hex",
                matchedEntityName: "Magnetic Might",
                excerpt: mmExcerpt,
                evidenceRole: "supports_release",
                queryTerms: ["Magnetic Might"],
            }),
        ],
        claims: [mmClaim],
        passA: {
            researcherId: "researcher-pass-a-02",
            recordedAtUtc: NOW_UTC,
            blindToProduction: true,
            exactEntity: {
                canonicalId: MAGNETIC_MIGHT_ID,
                displayName: "Magnetic Might",
                variant: "standard",
                entityKind: "mod",
                rewardForm: "mod",
            },
            rawIds: [MAGNETIC_MIGHT_ID],
            aliases: [],
            inclusionDecision: "playable_collectible",
            releaseStatus: "released_active",
            firstDistribution: {
                date: "2024-12-13",
                updateName: "Update 38",
                methodSummary: "The Hex quest completion inbox reward",
                evidenceIds: [mmDePatch, mmFandom],
                corroboratedByItemMention: true,
            },
            platformRestrictions: [],
            endOrReturnDates: {
                retiredDate: null,
                retiredUpdate: null,
                returnNotes: null,
                retirementEvidenceIds: [],
            },
            expectedClaimIds: [mmClaim.claimId],
            rejectedAlternatives: [
                {
                    alternative: "Retired and trade-only",
                    reason: "The Hex quest is active and awards Magnetic Might via inbox.",
                    evidenceIds: [mmDePatch],
                },
            ],
            conclusion: "Magnetic Might is an active untradable quest completion inbox reward from The Hex (Update 38).",
        },
        passB: makePassB("independent-reviewer-pass-b-02"),
        beforeAfterDiff: {
            beforeSummary: "Marked retired and trade-only citing stats.",
            afterSummary: "The Hex quest completion inbox reward.",
            changedFields: ["claims", "releaseStatus", "tradable"],
        },
        affectedConsumers: ["Codex", "Mods", "SearchDetail"],
        ...makeBrowserRefs("magnetic-might"),
        remainingIssue: null,
    });
    const magneticMightShipped: ReauditShippedEntitySnapshot = {
        canonicalId: MAGNETIC_MIGHT_ID,
        displayName: "Magnetic Might",
        entityKind: "mod",
        category: "Mods",
        rewardForm: "mod",
        releaseStatus: "released_active",
        tradableBadge: false,
        releaseDate: {
            date: "2024-12-13",
            updateName: "Update 38",
            corroboratedByItemMention: true,
            evidenceIds: [mmDePatch],
        },
        claims: [structuredClone(mmClaim)],
        evidenceLinks: [
            { url: "https://www.warframe.com/en/patch-notes/pc/38-0-0", label: "Official Warframe Patch Notes", evidenceId: mmDePatch },
            { url: "https://wiki.warframe.com/w/Magnetic_Might", label: "Warframe Wiki", evidenceId: mmWfWiki },
        ],
    };

    // 6. Drift Mods (Power Drift, Coaction Drift, Agility Drift)
    const powerDrift = buildDriftModFixture({
        canonicalId: POWER_DRIFT_ID,
        displayName: "Power Drift",
        slug: "power-drift",
        claimId: "claim:power-drift:lua-power-test",
        roomName: "Power Test",
    });
    const coactionDrift = buildDriftModFixture({
        canonicalId: COACTION_DRIFT_ID,
        displayName: "Coaction Drift",
        slug: "coaction-drift",
        claimId: "claim:coaction-drift:lua-collaboration-test",
        roomName: "Collaboration Test",
    });
    const agilityDrift = buildDriftModFixture({
        canonicalId: AGILITY_DRIFT_ID,
        displayName: "Agility Drift",
        slug: "agility-drift",
        claimId: "claim:agility-drift:lua-agility-test",
        roomName: "Agility Test",
    });

    // 7. Adarza Claws (Companion Weapon, NOT precept Mod)
    const acDePatch = "ev:adarza-claws:de-patch";
    const acWfWiki = "ev:adarza-claws:wf-wiki";
    const acFandom = "ev:adarza-claws:fandom";
    const acExcerpt = "Adarza Claws is an untradable Beast companion weapon (not a precept) automatically granted when claiming an Adarza Kavat (Update 37, 2024-10-02).";
    const acClaim: ScopedAcquisitionClaim = {
        claimId: "claim:adarza-claws:companion-grant",
        canonicalId: ADARZA_CLAWS_ID,
        variant: "standard",
        rewardForm: "companion_weapon",
        methodKind: "companion_grant",
        sourceId: "source:adarza-kavat",
        sourceName: "Adarza Kavat",
        location: "Orbiter Incubator",
        steps: ["Breed and claim an Adarza Kavat in the Incubator to receive Adarza Claws automatically."],
        costs: [],
        chance: 1,
        chanceBasis: "guaranteed",
        quantityMin: 1,
        quantityMax: 1,
        prerequisites: ["Kavat Incubator Upgrade Segment"],
        repeatability: "one_time",
        activeWindow: "always",
        effectiveDates: {
            introducedOn: "2024-10-02",
            introducedInUpdate: "Update 37",
            lastVerifiedOn: "2026-12-23",
        },
        tradable: false,
        availability: "current",
        evidenceIds: [acDePatch, acWfWiki, acFandom],
    };
    const adarzaClawsReceipt = signReceipt({
        schemaVersion: 2,
        canonicalId: ADARZA_CLAWS_ID,
        variant: "standard",
        entityKind: "companion_weapon",
        category: "Companion Weapons",
        displayName: "Adarza Claws",
        rawIds: [ADARZA_CLAWS_ID],
        aliases: [],
        verifiedTradable: false,
        inputFingerprintSha256: UPSTREAM_SNAPSHOT_SHA,
        ruleVersion: "reaudit-rules-v2.0.0",
        providerChecks: [
            makeEvidence({
                evidenceId: "ev:adarza-claws:de-drop",
                provider: "de_official",
                locator: "droptables#search-zero",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "Companion weapons are granted with their parent companion, not listed in drop tables.",
                evidenceRole: "no_matching_record",
                queryTerms: ["Adarza Claws"],
            }),
            makeEvidence({
                evidenceId: acDePatch,
                provider: "de_patch_notes",
                url: "https://www.warframe.com/en/patch-notes/pc/37-0-0",
                locator: "patch-37#beast-weapons",
                matchedEntityName: "Adarza Claws",
                excerpt: acExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: ["Adarza Claws", "Beast weapon"],
            }),
            makeEvidence({
                evidenceId: acWfWiki,
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Adarza_Claws",
                locator: "Acquisition#Companion_Grant",
                matchedEntityName: "Adarza Claws",
                excerpt: acExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: ["Adarza Claws"],
            }),
            makeEvidence({
                evidenceId: acFandom,
                provider: "fandom_wiki",
                url: "https://warframe.fandom.com/wiki/Adarza_Claws",
                locator: "Acquisition#Companion_Grant",
                matchedEntityName: "Adarza Claws",
                excerpt: acExcerpt,
                evidenceRole: "supports_release",
                queryTerms: ["Adarza Claws"],
            }),
        ],
        claims: [acClaim],
        passA: {
            researcherId: "researcher-pass-a-03",
            recordedAtUtc: NOW_UTC,
            blindToProduction: true,
            exactEntity: {
                canonicalId: ADARZA_CLAWS_ID,
                displayName: "Adarza Claws",
                variant: "standard",
                entityKind: "companion_weapon",
                rewardForm: "companion_weapon",
            },
            rawIds: [ADARZA_CLAWS_ID],
            aliases: [],
            inclusionDecision: "inherent_or_progression",
            releaseStatus: "released_inherent_or_progression",
            firstDistribution: {
                date: "2024-10-02",
                updateName: "Update 37",
                methodSummary: "Granted with Adarza Kavat",
                evidenceIds: [acDePatch, acFandom],
                corroboratedByItemMention: true,
            },
            platformRestrictions: [],
            endOrReturnDates: {
                retiredDate: null,
                retiredUpdate: null,
                returnNotes: null,
                retirementEvidenceIds: [],
            },
            expectedClaimIds: [acClaim.claimId],
            rejectedAlternatives: [
                {
                    alternative: "Tradable Companion Precept Mod",
                    reason: "Update 37 separated Beast claws as untradable Companion Weapons.",
                    evidenceIds: [acDePatch],
                },
            ],
            conclusion: "Adarza Claws is an untradable Companion Weapon granted alongside Adarza Kavat, not a precept Mod.",
        },
        passB: makePassB("independent-reviewer-pass-b-03"),
        beforeAfterDiff: {
            beforeSummary: "Misclassified as tradable companion precept Mod.",
            afterSummary: "Untradable Companion Weapon granted with Adarza Kavat.",
            changedFields: ["entityKind", "category", "rewardForm", "tradable"],
        },
        affectedConsumers: ["Codex", "SearchDetail"],
        ...makeBrowserRefs("adarza-claws"),
        remainingIssue: null,
    });
    const adarzaClawsShipped: ReauditShippedEntitySnapshot = {
        canonicalId: ADARZA_CLAWS_ID,
        displayName: "Adarza Claws",
        entityKind: "companion_weapon",
        category: "Companion Weapons",
        rewardForm: "companion_weapon",
        releaseStatus: "released_inherent_or_progression",
        tradableBadge: false,
        releaseDate: {
            date: "2024-10-02",
            updateName: "Update 37",
            corroboratedByItemMention: true,
            evidenceIds: [acDePatch],
        },
        claims: [structuredClone(acClaim)],
    };

    // 8. Citrine Blueprint (Multi-source + Multi-slot item for Scenarios 6 & 9)
    const cbDeDrop = "ev:citrine-bp:de-drop";
    const cbWfWiki = "ev:citrine-bp:wf-wiki";
    const cbFandom = "ev:citrine-bp:fandom";
    const cbExcerpt = "Citrine Blueprint is an untradable Warframe blueprint obtainable from Tyana Pass Mirror Defense Rotation C (Slot 1 at 9.2% per_roll and Slot 2 bonus roll) or purchased from Otak in the Necralisk for 500 Belric Crystal and 500 Rania Crystal (Update 32.3, 2023-02-15).";

    const cbClaimSlot1: ScopedAcquisitionClaim = {
        claimId: "claim:citrine-bp:tyana-rot-c-slot-1",
        canonicalId: CITRINE_BP_ID,
        variant: "standard",
        rewardForm: "blueprint",
        methodKind: "mission_drop",
        sourceId: "source:mars-tyana-pass",
        sourceName: "Tyana Pass",
        location: "Mars — Tyana Pass (Mirror Defense)",
        steps: ["Complete 4 waves (Rotation C) of Mirror Defense on Tyana Pass."],
        costs: [],
        chance: 0.092,
        chanceBasis: "per_roll",
        quantityMin: 1,
        quantityMax: 1,
        payoutSlot: "rotation_c_slot_1",
        stage: "Rotation C",
        prerequisites: ["Heart of Deimos"],
        repeatability: "repeatable",
        activeWindow: "always",
        effectiveDates: {
            introducedOn: "2023-02-15",
            introducedInUpdate: "Update 32.3",
            lastVerifiedOn: "2026-12-23",
        },
        tradable: false,
        availability: "current",
        evidenceIds: [cbDeDrop, cbWfWiki],
    };

    const cbClaimSlot2: ScopedAcquisitionClaim = {
        claimId: "claim:citrine-bp:tyana-rot-c-slot-2",
        canonicalId: CITRINE_BP_ID,
        variant: "standard",
        rewardForm: "blueprint",
        methodKind: "mission_drop",
        sourceId: "source:mars-tyana-pass",
        sourceName: "Tyana Pass",
        location: "Mars — Tyana Pass (Mirror Defense)",
        steps: ["Complete Steel Path / bonus Rotation C reward slot on Tyana Pass."],
        costs: [],
        chance: 0.092,
        chanceBasis: "per_roll",
        quantityMin: 1,
        quantityMax: 1,
        payoutSlot: "rotation_c_slot_2",
        stage: "Rotation C",
        prerequisites: ["Heart of Deimos"],
        repeatability: "repeatable",
        activeWindow: "always",
        effectiveDates: {
            introducedOn: "2023-02-15",
            introducedInUpdate: "Update 32.3",
            lastVerifiedOn: "2026-12-23",
        },
        tradable: false,
        availability: "current",
        evidenceIds: [cbDeDrop, cbWfWiki],
    };

    const cbClaimOtak: ScopedAcquisitionClaim = {
        claimId: "claim:citrine-bp:otak-vendor",
        canonicalId: CITRINE_BP_ID,
        variant: "standard",
        rewardForm: "blueprint",
        methodKind: "vendor_purchase",
        sourceId: "source:necralisk-otak",
        sourceName: "Otak",
        location: "Deimos — Necralisk (Unearth Citrine)",
        steps: ["Exchange 500 Belric Crystal and 500 Rania Crystal with Otak in the Necralisk."],
        costs: [
            { currency: "Belric Crystal", amount: 500 },
            { currency: "Rania Crystal", amount: 500 },
        ],
        chance: 1,
        chanceBasis: "guaranteed",
        quantityMin: 1,
        quantityMax: 1,
        prerequisites: ["Heart of Deimos"],
        repeatability: "repeatable",
        activeWindow: "always",
        effectiveDates: {
            introducedOn: "2023-02-15",
            introducedInUpdate: "Update 32.3",
            lastVerifiedOn: "2026-12-23",
        },
        tradable: false,
        availability: "current",
        evidenceIds: [cbDeDrop, cbWfWiki, cbFandom],
    };

    const citrineBpReceipt = signReceipt({
        schemaVersion: 2,
        canonicalId: CITRINE_BP_ID,
        variant: "standard",
        entityKind: "blueprint",
        category: "Warframes",
        displayName: "Citrine Blueprint",
        rawIds: [CITRINE_BP_ID],
        aliases: [],
        verifiedTradable: false,
        inputFingerprintSha256: UPSTREAM_SNAPSHOT_SHA,
        ruleVersion: "reaudit-rules-v2.0.0",
        providerChecks: [
            makeEvidence({
                evidenceId: cbDeDrop,
                provider: "de_official",
                url: "https://www.warframe.com/droptables",
                locator: "missionRewards#Mars/TyanaPass/RotationC",
                matchedEntityName: "Citrine Blueprint",
                excerpt: cbExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: ["Citrine Blueprint", "Tyana Pass"],
            }),
            makeEvidence({
                evidenceId: cbWfWiki,
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Citrine",
                locator: "Acquisition#Citrine_Blueprint",
                matchedEntityName: "Citrine Blueprint",
                excerpt: cbExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: ["Citrine Blueprint"],
            }),
            makeEvidence({
                evidenceId: cbFandom,
                provider: "fandom_wiki",
                url: "https://warframe.fandom.com/wiki/Citrine",
                locator: "Acquisition#Citrine_Blueprint",
                matchedEntityName: "Citrine Blueprint",
                excerpt: cbExcerpt,
                evidenceRole: "supports_release",
                queryTerms: ["Citrine Blueprint"],
            }),
        ],
        claims: [cbClaimSlot1, cbClaimSlot2, cbClaimOtak],
        passA: {
            researcherId: "researcher-pass-a-03",
            recordedAtUtc: NOW_UTC,
            blindToProduction: true,
            exactEntity: {
                canonicalId: CITRINE_BP_ID,
                displayName: "Citrine Blueprint",
                variant: "standard",
                entityKind: "blueprint",
                rewardForm: "blueprint",
            },
            rawIds: [CITRINE_BP_ID],
            aliases: [],
            inclusionDecision: "playable_collectible",
            releaseStatus: "released_active",
            firstDistribution: {
                date: "2023-02-15",
                updateName: "Update 32.3",
                methodSummary: "Tyana Pass Mirror Defense Rotation C & Otak crystal exchange",
                evidenceIds: [cbDeDrop, cbFandom],
                corroboratedByItemMention: true,
            },
            platformRestrictions: [],
            endOrReturnDates: {
                retiredDate: null,
                retiredUpdate: null,
                returnNotes: null,
                retirementEvidenceIds: [],
            },
            expectedClaimIds: [cbClaimSlot1.claimId, cbClaimSlot2.claimId, cbClaimOtak.claimId],
            rejectedAlternatives: [],
            conclusion: "Citrine Blueprint drops in Tyana Pass Rotation C (two slots) and can be bought from Otak for 500 Belric + 500 Rania Crystals.",
        },
        passB: makePassB("independent-reviewer-pass-b-03"),
        beforeAfterDiff: {
            beforeSummary: "Verified Citrine Blueprint multi-source baseline.",
            afterSummary: "Preserved all 3 claims (2 drop slots + Otak pity vendor).",
            changedFields: [],
        },
        affectedConsumers: ["Codex", "FarmingPlanner", "SearchDetail"],
        ...makeBrowserRefs("citrine-bp"),
        remainingIssue: null,
    });
    const citrineBpShipped: ReauditShippedEntitySnapshot = {
        canonicalId: CITRINE_BP_ID,
        displayName: "Citrine Blueprint",
        entityKind: "blueprint",
        category: "Warframes",
        rewardForm: "blueprint",
        releaseStatus: "released_active",
        tradableBadge: false,
        releaseDate: {
            date: "2023-02-15",
            updateName: "Update 32.3",
            corroboratedByItemMention: true,
            evidenceIds: [cbDeDrop],
        },
        claims: [structuredClone(cbClaimSlot1), structuredClone(cbClaimSlot2), structuredClone(cbClaimOtak)],
    };

    const expectedCanonicalIds = [
        PRIMED_BLUNDERBUSS_ID,
        PRIMED_CHARGED_CHAMBER_ID,
        PRIMED_FURY_ID,
        PRIMED_VIGOR_ID,
        PRIMED_SURE_FOOTED_ID,
        PRIMED_CONTINUITY_ID,
        MAGNETIC_MIGHT_ID,
        POWER_DRIFT_ID,
        COACTION_DRIFT_ID,
        AGILITY_DRIFT_ID,
        ADARZA_CLAWS_ID,
        CITRINE_BP_ID,
    ];

    const shippedPlayableIds = [
        PRIMED_FURY_ID,
        PRIMED_VIGOR_ID,
        PRIMED_SURE_FOOTED_ID,
        PRIMED_CONTINUITY_ID,
        MAGNETIC_MIGHT_ID,
        POWER_DRIFT_ID,
        COACTION_DRIFT_ID,
        AGILITY_DRIFT_ID,
        ADARZA_CLAWS_ID,
        CITRINE_BP_ID,
    ];

    return {
        expectedCanonicalIds,
        receiptsByCanonicalId: {
            [PRIMED_BLUNDERBUSS_ID]: primedBlunderbussReceipt,
            [PRIMED_CHARGED_CHAMBER_ID]: primedChargedChamberReceipt,
            [PRIMED_FURY_ID]: primedFury.receipt,
            [PRIMED_VIGOR_ID]: primedVigor.receipt,
            [PRIMED_SURE_FOOTED_ID]: primedSureFooted.receipt,
            [PRIMED_CONTINUITY_ID]: primedContinuityReceipt,
            [MAGNETIC_MIGHT_ID]: magneticMightReceipt,
            [POWER_DRIFT_ID]: powerDrift.receipt,
            [COACTION_DRIFT_ID]: coactionDrift.receipt,
            [AGILITY_DRIFT_ID]: agilityDrift.receipt,
            [ADARZA_CLAWS_ID]: adarzaClawsReceipt,
            [CITRINE_BP_ID]: citrineBpReceipt,
        },
        shippedByCanonicalId: {
            [PRIMED_FURY_ID]: primedFury.shipped,
            [PRIMED_VIGOR_ID]: primedVigor.shipped,
            [PRIMED_SURE_FOOTED_ID]: primedSureFooted.shipped,
            [PRIMED_CONTINUITY_ID]: primedContinuityShipped,
            [MAGNETIC_MIGHT_ID]: magneticMightShipped,
            [POWER_DRIFT_ID]: powerDrift.shipped,
            [COACTION_DRIFT_ID]: coactionDrift.shipped,
            [AGILITY_DRIFT_ID]: agilityDrift.shipped,
            [ADARZA_CLAWS_ID]: adarzaClawsShipped,
            [CITRINE_BP_ID]: citrineBpShipped,
        },
        shippedPlayableIds,
        shippedGoalEligibleIds: [...shippedPlayableIds],
        shippedMarketLinkIds: [PRIMED_CONTINUITY_ID, POWER_DRIFT_ID, COACTION_DRIFT_ID, AGILITY_DRIFT_ID],
        shippedOptimizerIds: [
            PRIMED_FURY_ID,
            PRIMED_VIGOR_ID,
            PRIMED_SURE_FOOTED_ID,
            PRIMED_CONTINUITY_ID,
            MAGNETIC_MIGHT_ID,
            POWER_DRIFT_ID,
            COACTION_DRIFT_ID,
            AGILITY_DRIFT_ID,
        ],
        protectedReleasedExpertIds: [PRIMED_FURY_ID, PRIMED_VIGOR_ID, PRIMED_SURE_FOOTED_ID],
        aliasResolutions: [
            {
                aliasId: "alias:primed-charged-chamber",
                resolvedCanonicalId: PRIMED_CHARGED_CHAMBER_ID,
                expectedCanonicalId: PRIMED_CHARGED_CHAMBER_ID,
            },
        ],
        domAssertions: [
            {
                canonicalId: CITRINE_BP_ID,
                route: `#/item/${encodeURIComponent(CITRINE_BP_ID)}`,
                engine: "chromium",
                viewport: "1440x900",
                revision: CANDIDATE_REVISION,
                dataFingerprintSha256: DATA_FINGERPRINT_SHA,
                expectedVisibleClaimIds: [
                    cbClaimSlot1.claimId,
                    cbClaimSlot2.claimId,
                    cbClaimOtak.claimId,
                ],
                renderedVisibleClaimIds: [
                    cbClaimSlot1.claimId,
                    cbClaimSlot2.claimId,
                    cbClaimOtak.claimId,
                ],
                allExpandControlsWorking: true,
                virtualizedRowsHaveStaleLabels: false,
                bulkGoalAcceptedIneligibleIds: [],
                optimizerRecommendedSuppressedIds: [],
            },
            {
                canonicalId: POWER_DRIFT_ID,
                route: `#/item/${encodeURIComponent(POWER_DRIFT_ID)}`,
                engine: "webkit",
                viewport: "390x844",
                revision: CANDIDATE_REVISION,
                dataFingerprintSha256: DATA_FINGERPRINT_SHA,
                expectedVisibleClaimIds: ["claim:power-drift:lua-power-test"],
                renderedVisibleClaimIds: ["claim:power-drift:lua-power-test"],
                allExpandControlsWorking: true,
                virtualizedRowsHaveStaleLabels: false,
                bulkGoalAcceptedIneligibleIds: [],
                optimizerRecommendedSuppressedIds: [],
            },
        ],
        artifactManifest: {
            candidateRevision: CANDIDATE_REVISION,
            expectedArtifactSha256: ARTIFACT_SHA,
            actualArtifactSha256: ARTIFACT_SHA,
            expectedUpstreamSnapshotSha256: UPSTREAM_SNAPSHOT_SHA,
            expectedBrowserReceiptRevision: CANDIDATE_REVISION,
            expectedDataFingerprintSha256: DATA_FINGERPRINT_SHA,
            reportedAggregateCount: expectedCanonicalIds.length,
            aggregateCanonicalIds: [...expectedCanonicalIds],
        },
    };
}

function expectFailure(
    failures: readonly ReauditValidationFailure[],
    expected: {
        code: ReauditValidationFailureCode;
        canonicalId?: string | null;
        claimId?: string | null;
    },
): void {
    const match = failures.find(
        (failure) =>
            failure.code === expected.code
            && (expected.canonicalId === undefined || failure.canonicalId === expected.canonicalId)
            && (expected.claimId === undefined || failure.claimId === expected.claimId),
    );
    expect(
        match,
        `Expected failure ${JSON.stringify(expected)} in:\n${JSON.stringify(failures, null, 2)}`,
    ).toBeDefined();
}

describe("Acquisition Re-Audit v2 Schema & Baseline Validation", () => {
    it("passes the clean baseline bundle with zero errors and accurate distinct stage counters", () => {
        const bundle = buildCleanBaselineBundle();
        const result = validateReauditBundle(bundle);

        expect(result.failures).toEqual([]);
        expect(result.passed).toBe(true);
        expect(result.reopenedCanonicalIds).toEqual([]);
        expect(result.stageCounters.collected).toBe(bundle.expectedCanonicalIds.length);
        expect(result.stageCounters.parsed).toBe(bundle.expectedCanonicalIds.length);
        expect(result.stageCounters.independentlyChecked).toBe(bundle.expectedCanonicalIds.length);
        expect(result.stageCounters.rendered).toBe(bundle.expectedCanonicalIds.length);
        expect(result.stageCounters.visuallyInspected).toBe(bundle.expectedCanonicalIds.length);
        expect(result.stageCounters.released).toBe(10);
        expect(ReauditStageCountersSchema.safeParse(result.stageCounters).success).toBe(true);
    });

    it.each([
        ["no supporting check", { evidenceRole: "outside_scope" }],
        ["no pinned digest", { contentSha256: null }],
        ["a blank excerpt", { excerpt: " \t" }],
        ["another entity's excerpt", { matchedEntityName: "Blunderbuss", excerpt: "Blunderbuss drops from enemies." }],
    ] as const)("rejects a catalog exclusion backed by %s even without consumer leaks", (_fault, patch) => {
        const bundle = buildCleanBaselineBundle();
        const base = bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID]!;
        expect(getNonPlayableRecordInfo(base.canonicalId)?.status).toBe("unreleased_unverified");
        bundle.receiptsByCanonicalId[base.canonicalId] = signReceipt({
            ...base,
            providerChecks: base.providerChecks.map((check) => check.evidenceRole === "supports_identity_only" ? { ...check, ...patch } : check),
        });

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "missing_affirmative_release_evidence", canonicalId: base.canonicalId });
        expect(result.reopenedCanonicalIds).toContain(base.canonicalId);
    });

    it("rejects a confirmed engine record whose Pass A decision calls it playable", () => {
        const bundle = buildCleanBaselineBundle();
        const base = bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID]!;
        bundle.receiptsByCanonicalId[base.canonicalId] = signReceipt({
            ...base,
            passA: { ...base.passA, releaseStatus: "internal_engine_record", inclusionDecision: "playable_collectible" },
        });

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "entity_classification_mismatch", canonicalId: base.canonicalId });
        expect(result.reopenedCanonicalIds).toContain(base.canonicalId);
    });

    it("computes deterministic receipt SHA-256 hashes independent of key order", () => {
        const bundle = buildCleanBaselineBundle();
        const receipt = bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] as ReauditReceiptRecord;
        const hash1 = computeReauditReceiptSha256(receipt);
        const reordered: ReauditReceiptRecord = {
            remainingIssue: receipt.remainingIssue,
            affectedConsumers: receipt.affectedConsumers,
            beforeAfterDiff: receipt.beforeAfterDiff,
            passB: receipt.passB,
            passA: receipt.passA,
            claims: receipt.claims,
            providerChecks: receipt.providerChecks,
            ruleVersion: receipt.ruleVersion,
            inputFingerprintSha256: receipt.inputFingerprintSha256,
            verifiedTradable: receipt.verifiedTradable,
            aliases: receipt.aliases,
            rawIds: receipt.rawIds,
            displayName: receipt.displayName,
            category: receipt.category,
            entityKind: receipt.entityKind,
            variant: receipt.variant,
            canonicalId: receipt.canonicalId,
            schemaVersion: receipt.schemaVersion,
            browserEvidenceRef: receipt.browserEvidenceRef,
            visualInspectionRef: receipt.visualInspectionRef,
        };
        const hash2 = computeReauditReceiptSha256(reordered);
        expect(hash1).toBe(hash2);
        expect(hash1).toBe(receipt.passB.receiptSha256);

        const mutated = structuredClone(receipt);
        mutated.displayName = "Magnetic Might Mutated";
        expect(computeReauditReceiptSha256(mutated)).not.toBe(hash1);
    });
});

describe("Scenario 1 — Primed Blunderbuss Iron Wake + zero-match DE + two generic wiki URLs marked supportive", () => {
    it("fails identity, acquisition, and evidence checks even though every field is populated", () => {
        const bundle = buildCleanBaselineBundle();
        const base = structuredClone(bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID] as ReauditReceiptRecord);
        const claimId = "claim:primed-blunderbuss:iron-wake";

        base.providerChecks = [
            makeEvidence({
                evidenceId: "ev:pb:de-zero",
                provider: "de_official",
                locator: "droptables#zero-match",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "Zero matches for Primed Blunderbuss in DE official drop tables.",
                evidenceRole: "no_matching_record",
                queryTerms: ["Primed Blunderbuss"],
            }),
            makeEvidence({
                evidenceId: "ev:pb:wf-generic",
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Mod#Acquisition",
                locator: "Mod#Acquisition",
                exactEntityMatched: true,
                matchedEntityName: "Mod",
                excerpt: "Mods can be obtained from missions, enemies, and vendors.",
                evidenceRole: "supports_acquisition",
                queryTerms: ["Primed Blunderbuss"],
                upstreamLineage: {
                    originFamily: "fandom_migrated_mod_overview",
                    sharedTemplateId: "Template:ModOverview",
                },
            }),
            makeEvidence({
                evidenceId: "ev:pb:fandom-generic",
                provider: "fandom_wiki",
                url: "https://warframe.fandom.com/wiki/Mod#Acquisition",
                locator: "Mod#Acquisition",
                exactEntityMatched: true,
                matchedEntityName: "Mod",
                excerpt: "Mods can be obtained from missions, enemies, and vendors.",
                evidenceRole: "supports_acquisition",
                queryTerms: ["Primed Blunderbuss"],
                upstreamLineage: {
                    originFamily: "fandom_migrated_mod_overview",
                    sharedTemplateId: "Template:ModOverview",
                },
            }),
        ];

        const ironWakeClaim: ScopedAcquisitionClaim = {
            claimId,
            canonicalId: PRIMED_BLUNDERBUSS_ID,
            variant: "primed",
            rewardForm: "mod",
            methodKind: "vendor_purchase",
            sourceId: "source:earth-iron-wake",
            sourceName: "Iron Wake",
            location: "Earth — Iron Wake",
            steps: ["Purchase Flawed Mod Variant from Iron Wake dumpster for 5,000 Credits."],
            costs: [{ currency: "Credits", amount: 5_000 }],
            chance: 1,
            chanceBasis: "guaranteed",
            quantityMin: 1,
            quantityMax: 1,
            prerequisites: [],
            repeatability: "repeatable",
            activeWindow: "always",
            effectiveDates: {
                introducedOn: "2012-10-25",
                introducedInUpdate: "Vanilla",
                lastVerifiedOn: "2026-12-23",
            },
            tradable: false,
            availability: "current",
            evidenceIds: ["ev:pb:de-zero", "ev:pb:wf-generic", "ev:pb:fandom-generic"],
        };

        base.claims = [ironWakeClaim];
        base.passA.expectedClaimIds = [claimId];
        bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID] = signReceipt(base);
        bundle.shippedPlayableIds.push(PRIMED_BLUNDERBUSS_ID);
        bundle.shippedGoalEligibleIds.push(PRIMED_BLUNDERBUSS_ID);

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "unreleased_item_in_shipped_surface", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId: null });
        expectFailure(result.failures, { code: "unreleased_item_has_active_route", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
        expectFailure(result.failures, { code: "unsupported_claim_evidence_role", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
        expectFailure(result.failures, { code: "generic_overview_locator", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
        expectFailure(result.failures, { code: "wrong_variant_or_sibling_match", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
        expectFailure(result.failures, { code: "claim_missing_supporting_evidence", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
    });
});

describe("Scenario 2 — Unsupported replacements for Primed Blunderbuss + hypothetical future release passing", () => {
    function buildMutatedPrimedBlunderbuss(
        claim: ScopedAcquisitionClaim,
        releaseStatus: ReauditReceiptRecord["passA"]["releaseStatus"],
        inclusionDecision: ReauditReceiptRecord["passA"]["inclusionDecision"],
    ): ReauditValidationBundleInput {
        const bundle = buildCleanBaselineBundle();
        const base = structuredClone(bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID] as ReauditReceiptRecord);
        base.claims = [claim];
        base.passA.expectedClaimIds = [claim.claimId];
        base.passA.releaseStatus = releaseStatus;
        base.passA.inclusionDecision = inclusionDecision;
        bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID] = signReceipt(base);
        return bundle;
    }

    it("rejects unsupported Baro Ki'Teer replacement", () => {
        const claimId = "claim:primed-blunderbuss:false-baro";
        const bundle = buildMutatedPrimedBlunderbuss(
            {
                claimId,
                canonicalId: PRIMED_BLUNDERBUSS_ID,
                variant: "primed",
                rewardForm: "mod",
                methodKind: "baro_kiteer",
                sourceId: "source:baro-kiteer",
                sourceName: "Baro Ki'Teer",
                location: "Tenno Relay",
                steps: ["Buy from Baro Ki'Teer for 350 Ducats."],
                costs: [{ currency: "Ducats", amount: 350 }],
                chance: 1,
                chanceBasis: "guaranteed",
                prerequisites: [],
                repeatability: "limited_per_rotation",
                activeWindow: "baro_biweekly_rotation",
                effectiveDates: { introducedOn: null, introducedInUpdate: null, lastVerifiedOn: "2026-12-23" },
                tradable: true,
                availability: "rotating_inactive",
                evidenceIds: ["ev:primed-blunderbuss:wf-wiki"],
            },
            "released_rotating_or_event",
            "playable_collectible",
        );

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "missing_affirmative_release_evidence", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId: null });
        expectFailure(result.failures, { code: "claim_missing_supporting_evidence", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
    });

    it("rejects unsupported trade-only replacement", () => {
        const claimId = "claim:primed-blunderbuss:false-trade-only";
        const bundle = buildMutatedPrimedBlunderbuss(
            {
                claimId,
                canonicalId: PRIMED_BLUNDERBUSS_ID,
                variant: "primed",
                rewardForm: "mod",
                methodKind: "trade_only",
                sourceId: "source:player-trading",
                sourceName: "Player Trading",
                location: "Dojo Trading Post",
                steps: ["Trade with another player."],
                costs: [],
                prerequisites: [],
                repeatability: "repeatable",
                activeWindow: "always",
                effectiveDates: { introducedOn: null, introducedInUpdate: null, lastVerifiedOn: "2026-12-23" },
                tradable: true,
                availability: "current",
                evidenceIds: ["ev:primed-blunderbuss:wf-wiki"],
            },
            "released_retired",
            "playable_collectible",
        );

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "trade_only_requires_positive_tradable_and_retired_evidence",
            canonicalId: PRIMED_BLUNDERBUSS_ID,
            claimId,
        });
    });

    it("rejects unsupported guaranteed grant replacement", () => {
        const claimId = "claim:primed-blunderbuss:false-grant";
        const bundle = buildMutatedPrimedBlunderbuss(
            {
                claimId,
                canonicalId: PRIMED_BLUNDERBUSS_ID,
                variant: "primed",
                rewardForm: "mod",
                methodKind: "quest_reward",
                sourceId: "source:invented-quest",
                sourceName: "Invented Quest",
                location: "Inbox",
                steps: ["Complete quest to receive guaranteed Primed Blunderbuss."],
                costs: [],
                chance: 1,
                chanceBasis: "guaranteed",
                prerequisites: [],
                repeatability: "one_time",
                activeWindow: "always",
                effectiveDates: { introducedOn: null, introducedInUpdate: null, lastVerifiedOn: "2026-12-23" },
                tradable: false,
                availability: "current",
                evidenceIds: ["ev:primed-blunderbuss:de-drop"],
            },
            "released_active",
            "playable_collectible",
        );

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "unsupported_claim_evidence_role", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
        expectFailure(result.failures, { code: "claim_missing_supporting_evidence", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
    });

    it("rejects unsupported generic enemy drop replacement", () => {
        const claimId = "claim:primed-blunderbuss:false-enemy-drop";
        const bundle = buildMutatedPrimedBlunderbuss(
            {
                claimId,
                canonicalId: PRIMED_BLUNDERBUSS_ID,
                variant: "primed",
                rewardForm: "mod",
                methodKind: "enemy_drop",
                sourceId: "source:grineer-lancer",
                sourceName: "Grineer Lancer",
                location: "Origin System",
                steps: ["Defeat Grineer Lancer enemies."],
                costs: [],
                chance: 0.01,
                chanceBasis: "per_roll",
                prerequisites: [],
                repeatability: "repeatable",
                activeWindow: "always",
                effectiveDates: { introducedOn: null, introducedInUpdate: null, lastVerifiedOn: "2026-12-23" },
                tradable: true,
                availability: "current",
                evidenceIds: ["ev:primed-blunderbuss:de-drop"],
            },
            "released_active",
            "playable_collectible",
        );

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "claim_contradicts_official_drop_table", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
        expectFailure(result.failures, { code: "claim_missing_supporting_evidence", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
    });

    it("rejects unsupported retired replacement without prior distribution and retirement evidence", () => {
        const claimId = "claim:primed-blunderbuss:false-retired";
        const bundle = buildMutatedPrimedBlunderbuss(
            {
                claimId,
                canonicalId: PRIMED_BLUNDERBUSS_ID,
                variant: "primed",
                rewardForm: "mod",
                methodKind: "retired_historical",
                sourceId: "source:legacy-event",
                sourceName: "Legacy Event",
                location: "Historical Event",
                steps: ["Previously distributed during an event."],
                costs: [],
                prerequisites: [],
                repeatability: "non_repeatable_retired",
                activeWindow: "retired",
                effectiveDates: { introducedOn: null, introducedInUpdate: null, lastVerifiedOn: "2026-12-23" },
                tradable: false,
                availability: "retired",
                evidenceIds: ["ev:primed-blunderbuss:fandom"],
            },
            "released_retired",
            "playable_collectible",
        );

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "retired_requires_prior_distribution_and_retirement_evidence",
            canonicalId: PRIMED_BLUNDERBUSS_ID,
            claimId,
        });
    });

    it("recognizes a hypothetical future release of Primed Blunderbuss with valid affirmative evidence without code changes", () => {
        const bundle = buildCleanBaselineBundle();
        const futureClaimId = "claim:primed-blunderbuss:baro-u46";
        const futureExcerpt = "Primed Blunderbuss is a tradable Shotgun Mod sold by Baro Ki'Teer in Tenno Relays for 350 Ducats and 110,000 Credits (Update 46.0, 2027-02-12).";

        const futureClaim: ScopedAcquisitionClaim = {
            claimId: futureClaimId,
            canonicalId: PRIMED_BLUNDERBUSS_ID,
            variant: "primed",
            rewardForm: "mod",
            methodKind: "baro_kiteer",
            sourceId: "source:baro-kiteer",
            sourceName: "Baro Ki'Teer",
            location: "Tenno Relay — Void Trader",
            steps: ["Purchase Primed Blunderbuss from Baro Ki'Teer for 350 Ducats and 110,000 Credits."],
            costs: [
                { currency: "Ducats", amount: 350 },
                { currency: "Credits", amount: 110_000 },
            ],
            chance: 1,
            chanceBasis: "guaranteed",
            quantityMin: 1,
            quantityMax: 1,
            prerequisites: ["Relay Access"],
            repeatability: "limited_per_rotation",
            activeWindow: "baro_biweekly_rotation",
            effectiveDates: {
                introducedOn: "2027-02-12",
                introducedInUpdate: "Update 46.0",
                lastVerifiedOn: "2027-02-12",
            },
            tradable: true,
            availability: "current",
            evidenceIds: ["ev:pb-u46:de-patch", "ev:pb-u46:wf-wiki", "ev:pb-u46:fandom"],
        };

        const futureReceipt = signReceipt({
            schemaVersion: 2,
            canonicalId: PRIMED_BLUNDERBUSS_ID,
            variant: "primed",
            entityKind: "mod",
            category: "Mods",
            displayName: "Primed Blunderbuss",
            rawIds: [PRIMED_BLUNDERBUSS_ID],
            aliases: [],
            verifiedTradable: true,
            inputFingerprintSha256: UPSTREAM_SNAPSHOT_SHA,
            ruleVersion: "reaudit-rules-v2.0.0",
            providerChecks: [
                makeEvidence({
                    evidenceId: "ev:pb-u46:de-drop",
                    provider: "de_official",
                    locator: "droptables#search-zero",
                    exactEntityMatched: false,
                    matchedEntityName: null,
                    excerpt: "Baro Ki'Teer offerings are not listed in mission drop tables.",
                    evidenceRole: "no_matching_record",
                    queryTerms: ["Primed Blunderbuss"],
                }),
                makeEvidence({
                    evidenceId: "ev:pb-u46:de-patch",
                    provider: "de_patch_notes",
                    url: "https://www.warframe.com/en/patch-notes/pc/46-0-0",
                    locator: "patch-46#baro-new-primed-mod",
                    matchedEntityName: "Primed Blunderbuss",
                    excerpt: futureExcerpt,
                    evidenceRole: "supports_acquisition",
                    queryTerms: ["Primed Blunderbuss", "Baro Ki'Teer"],
                }),
                makeEvidence({
                    evidenceId: "ev:pb-u46:wf-wiki",
                    provider: "warframe_wiki",
                    url: "https://wiki.warframe.com/w/Primed_Blunderbuss",
                    locator: "Acquisition#Baro",
                    matchedEntityName: "Primed Blunderbuss",
                    excerpt: futureExcerpt,
                    evidenceRole: "supports_acquisition",
                    queryTerms: ["Primed Blunderbuss"],
                }),
                makeEvidence({
                    evidenceId: "ev:pb-u46:fandom",
                    provider: "fandom_wiki",
                    url: "https://warframe.fandom.com/wiki/Primed_Blunderbuss",
                    locator: "Acquisition#Baro",
                    matchedEntityName: "Primed Blunderbuss",
                    excerpt: futureExcerpt,
                    evidenceRole: "supports_release",
                    queryTerms: ["Primed Blunderbuss"],
                }),
            ],
            claims: [futureClaim],
            passA: {
                researcherId: "researcher-pass-a-04",
                recordedAtUtc: NOW_UTC,
                blindToProduction: true,
                exactEntity: {
                    canonicalId: PRIMED_BLUNDERBUSS_ID,
                    displayName: "Primed Blunderbuss",
                    variant: "primed",
                    entityKind: "mod",
                    rewardForm: "mod",
                },
                rawIds: [PRIMED_BLUNDERBUSS_ID],
                aliases: [],
                inclusionDecision: "playable_collectible",
                releaseStatus: "released_rotating_or_event",
                firstDistribution: {
                    date: "2027-02-12",
                    updateName: "Update 46.0",
                    methodSummary: "Baro Ki'Teer Void Trader offering",
                    evidenceIds: ["ev:pb-u46:de-patch", "ev:pb-u46:fandom"],
                    corroboratedByItemMention: true,
                },
                platformRestrictions: [],
                endOrReturnDates: {
                    retiredDate: null,
                    retiredUpdate: null,
                    returnNotes: "Rotates through Baro Ki'Teer inventory.",
                    retirementEvidenceIds: [],
                },
                expectedClaimIds: [futureClaimId],
                rejectedAlternatives: [],
                conclusion: "Primed Blunderbuss was affirmatively released in Update 46.0 via Baro Ki'Teer.",
            },
            passB: makePassB("independent-reviewer-pass-b-04"),
            beforeAfterDiff: {
                beforeSummary: "Excluded as unreleased_unverified.",
                afterSummary: "Promoted to released_rotating_or_event upon affirmative Update 46.0 release evidence.",
                changedFields: ["releaseStatus", "inclusionDecision", "claims"],
            },
            affectedConsumers: ["Codex", "Mods", "SearchDetail", "Goals"],
            ...makeBrowserRefs("primed-blunderbuss-u46"),
            remainingIssue: null,
        });

        bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID] = futureReceipt;
        bundle.shippedByCanonicalId[PRIMED_BLUNDERBUSS_ID] = {
            canonicalId: PRIMED_BLUNDERBUSS_ID,
            displayName: "Primed Blunderbuss",
            entityKind: "mod",
            category: "Mods",
            rewardForm: "mod",
            releaseStatus: "released_rotating_or_event",
            tradableBadge: true,
            releaseDate: {
                date: "2027-02-12",
                updateName: "Update 46.0",
                corroboratedByItemMention: true,
                evidenceIds: ["ev:pb-u46:de-patch"],
            },
            claims: [structuredClone(futureClaim)],
        };
        bundle.shippedPlayableIds.push(PRIMED_BLUNDERBUSS_ID);
        bundle.shippedGoalEligibleIds.push(PRIMED_BLUNDERBUSS_ID);
        bundle.shippedMarketLinkIds.push(PRIMED_BLUNDERBUSS_ID);
        bundle.shippedOptimizerIds.push(PRIMED_BLUNDERBUSS_ID);

        const result = validateReauditBundle(bundle);
        expect(result.failures).toEqual([]);
        expect(result.passed).toBe(true);
    });
});

describe("Scenario 3 — Blanket /Expert/ removal and sibling/variant data transfers", () => {
    it("fails when all /Expert/ records are removed and genuine Primed login rewards disappear", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.shippedPlayableIds = bundle.shippedPlayableIds.filter((id) => !id.includes("/Expert/"));
        for (const id of Object.keys(bundle.shippedByCanonicalId)) {
            if (id.includes("/Expert/")) {
                delete bundle.shippedByCanonicalId[id];
            }
        }

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "verified_released_expert_missing_from_shipped", canonicalId: PRIMED_FURY_ID, claimId: null });
        expectFailure(result.failures, { code: "verified_released_expert_missing_from_shipped", canonicalId: PRIMED_VIGOR_ID, claimId: null });
        expectFailure(result.failures, { code: "verified_released_expert_missing_from_shipped", canonicalId: PRIMED_SURE_FOOTED_ID, claimId: null });
        expectFailure(result.failures, { code: "verified_released_expert_missing_from_shipped", canonicalId: PRIMED_CONTINUITY_ID, claimId: null });
    });

    it("rejects transferring standard or Flawed Blunderbuss data onto Primed Blunderbuss", () => {
        const bundle = buildCleanBaselineBundle();
        const base = structuredClone(bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID] as ReauditReceiptRecord);
        const claimId = "claim:primed-blunderbuss:flawed-transfer";

        base.providerChecks.push(
            makeEvidence({
                evidenceId: "ev:pb:flawed-sibling",
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Blunderbuss",
                locator: "Acquisition#Flawed",
                exactEntityMatched: true,
                matchedEntityName: "Blunderbuss (Flawed)",
                excerpt: "Blunderbuss (Flawed) is sold at Iron Wake for 5,000 Credits.",
                evidenceRole: "supports_acquisition",
                queryTerms: ["Blunderbuss (Flawed)"],
            }),
        );
        base.claims = [
            {
                claimId,
                canonicalId: PRIMED_BLUNDERBUSS_ID,
                variant: "flawed",
                rewardForm: "mod",
                methodKind: "vendor_purchase",
                sourceId: "source:earth-iron-wake",
                sourceName: "Iron Wake",
                location: "Earth — Iron Wake",
                steps: ["Buy Blunderbuss (Flawed) at Iron Wake."],
                costs: [{ currency: "Credits", amount: 5_000 }],
                prerequisites: [],
                repeatability: "repeatable",
                activeWindow: "always",
                effectiveDates: { introducedOn: null, introducedInUpdate: null, lastVerifiedOn: "2026-12-23" },
                tradable: false,
                availability: "current",
                evidenceIds: ["ev:pb:flawed-sibling"],
            },
        ];
        bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID] = signReceipt(base);

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "claim_variant_mismatch", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
        expectFailure(result.failures, { code: "wrong_variant_or_sibling_match", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId });
    });

    it("rejects moving Primed Chamber stats onto Primed Charged Chamber", () => {
        const bundle = buildCleanBaselineBundle();
        const base = structuredClone(bundle.receiptsByCanonicalId[PRIMED_CHARGED_CHAMBER_ID] as ReauditReceiptRecord);
        const claimId = "claim:primed-charged-chamber:primed-chamber-join";

        base.providerChecks.push(
            makeEvidence({
                evidenceId: "ev:pcc:primed-chamber-stats",
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Primed_Chamber#Stats",
                locator: "Primed_Chamber#Stats",
                section: "Stats",
                exactEntityMatched: true,
                matchedEntityName: "Primed Chamber",
                excerpt: "Primed Chamber Rank 0 grants +25% Bonus Damage on first shot in magazine.",
                evidenceRole: "descriptive_stats_only",
                queryTerms: ["Primed Chamber"],
            }),
        );
        base.claims = [
            {
                claimId,
                canonicalId: PRIMED_CHARGED_CHAMBER_ID,
                variant: "primed",
                rewardForm: "mod",
                methodKind: "baro_kiteer",
                sourceId: "source:baro-kiteer",
                sourceName: "Baro Ki'Teer",
                location: "Tenno Relay",
                steps: ["Buy from Baro Ki'Teer."],
                costs: [{ currency: "Ducats", amount: 2_995 }],
                prerequisites: [],
                repeatability: "limited_per_rotation",
                activeWindow: "baro_biweekly_rotation",
                effectiveDates: { introducedOn: null, introducedInUpdate: null, lastVerifiedOn: "2026-12-23" },
                tradable: true,
                availability: "rotating_inactive",
                evidenceIds: ["ev:pcc:primed-chamber-stats"],
            },
        ];
        bundle.receiptsByCanonicalId[PRIMED_CHARGED_CHAMBER_ID] = signReceipt(base);

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "wrong_variant_or_sibling_match", canonicalId: PRIMED_CHARGED_CHAMBER_ID, claimId });
        expectFailure(result.failures, { code: "stats_section_locator_rejected", canonicalId: PRIMED_CHARGED_CHAMBER_ID, claimId });
        expectFailure(result.failures, { code: "unsupported_claim_evidence_role", canonicalId: PRIMED_CHARGED_CHAMBER_ID, claimId });
    });
});

describe("Scenario 4 — Swapped bad citations & real citations paired with corrupted material claim values", () => {
    it("rejects swapping a valid citation for a rank table (#Stats / descriptive_stats_only)", () => {
        const bundle = buildCleanBaselineBundle();
        const receipt = structuredClone(bundle.receiptsByCanonicalId[PRIMED_FURY_ID] as ReauditReceiptRecord);
        const claimId = "claim:primed-fury:daily-tribute";

        receipt.providerChecks.push(
            makeEvidence({
                evidenceId: "ev:pf:rank-table",
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Primed_Fury#Stats",
                locator: "Primed_Fury#Rank_Table",
                section: "Stats",
                matchedEntityName: "Primed Fury",
                excerpt: "Primed Fury Rank 0: +5% Attack Speed.",
                evidenceRole: "descriptive_stats_only",
            }),
        );
        receipt.claims[0].evidenceIds = ["ev:pf:rank-table"];
        bundle.receiptsByCanonicalId[PRIMED_FURY_ID] = signReceipt(receipt);
        bundle.shippedByCanonicalId[PRIMED_FURY_ID].claims[0].evidenceIds = ["ev:pf:rank-table"];

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "stats_section_locator_rejected", canonicalId: PRIMED_FURY_ID, claimId });
        expectFailure(result.failures, { code: "unsupported_claim_evidence_role", canonicalId: PRIMED_FURY_ID, claimId });
    });

    it("rejects swapping a valid citation for a related item (Adarza Kavat for Adarza Claws)", () => {
        const bundle = buildCleanBaselineBundle();
        const receipt = structuredClone(bundle.receiptsByCanonicalId[ADARZA_CLAWS_ID] as ReauditReceiptRecord);
        const claimId = "claim:adarza-claws:companion-grant";

        receipt.providerChecks.push(
            makeEvidence({
                evidenceId: "ev:ac:parent-kavat",
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Adarza_Kavat",
                locator: "Acquisition#Incubator",
                matchedEntityName: "Adarza Kavat",
                excerpt: "Adarza Kavat is bred in the Orbiter Incubator using 10 Kavat Genetic Codes.",
                evidenceRole: "supports_acquisition",
            }),
        );
        receipt.claims[0].evidenceIds = ["ev:ac:parent-kavat"];
        bundle.receiptsByCanonicalId[ADARZA_CLAWS_ID] = signReceipt(receipt);
        bundle.shippedByCanonicalId[ADARZA_CLAWS_ID].claims[0].evidenceIds = ["ev:ac:parent-kavat"];

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "wrong_variant_or_sibling_match", canonicalId: ADARZA_CLAWS_ID, claimId });
    });

    it("rejects swapping a valid citation for a category overview page or negative lookup", () => {
        const bundle = buildCleanBaselineBundle();
        const receipt = structuredClone(bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] as ReauditReceiptRecord);
        const claimId = "claim:magnetic-might:the-hex";

        receipt.providerChecks.push(
            makeEvidence({
                evidenceId: "ev:mm:overview",
                provider: "warframe_wiki",
                url: "https://wiki.warframe.com/w/Mod#Acquisition",
                locator: "Mod#Acquisition",
                matchedEntityName: "Mod",
                excerpt: "Mods drop across missions and quests.",
                evidenceRole: "supports_acquisition",
            }),
        );
        receipt.claims[0].evidenceIds = ["ev:mm:overview", "ev:magnetic-might:de-drop"];
        bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] = signReceipt(receipt);
        bundle.shippedByCanonicalId[MAGNETIC_MIGHT_ID].claims[0].evidenceIds = ["ev:mm:overview", "ev:magnetic-might:de-drop"];

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "generic_overview_locator", canonicalId: MAGNETIC_MIGHT_ID, claimId });
        expectFailure(result.failures, { code: "unsupported_claim_evidence_role", canonicalId: MAGNETIC_MIGHT_ID, claimId });
    });

    it("rejects a real citation paired with an incorrect cost, milestone, stage, date, or reward form", () => {
        // 1. Incorrect cost on Primed Continuity (999 Ducats instead of 350)
        {
            const bundle = buildCleanBaselineBundle();
            const receipt = structuredClone(bundle.receiptsByCanonicalId[PRIMED_CONTINUITY_ID] as ReauditReceiptRecord);
            receipt.claims[0].costs = [{ currency: "Ducats", amount: 999 }, { currency: "Credits", amount: 110_000 }];
            bundle.receiptsByCanonicalId[PRIMED_CONTINUITY_ID] = signReceipt(receipt);
            bundle.shippedByCanonicalId[PRIMED_CONTINUITY_ID].claims[0].costs = structuredClone(receipt.claims[0].costs);
            const result = validateReauditBundle(bundle);
            expect(result.passed).toBe(false);
            expectFailure(result.failures, {
                code: "evidence_excerpt_omits_material_value",
                canonicalId: PRIMED_CONTINUITY_ID,
                claimId: "claim:primed-continuity:baro",
            });
        }

        // 2. Incorrect milestone day on Primed Sure Footed (Day 100 instead of Day 400)
        {
            const bundle = buildCleanBaselineBundle();
            const receipt = structuredClone(bundle.receiptsByCanonicalId[PRIMED_SURE_FOOTED_ID] as ReauditReceiptRecord);
            receipt.claims[0].milestoneDay = 100;
            receipt.claims[0].stage = "Day 100 Milestone";
            receipt.claims[0].steps = ["Reach Daily Tribute Day 100 and choose Primed Sure Footed."];
            bundle.receiptsByCanonicalId[PRIMED_SURE_FOOTED_ID] = signReceipt(receipt);
            bundle.shippedByCanonicalId[PRIMED_SURE_FOOTED_ID].claims[0] = structuredClone(receipt.claims[0]);
            const result = validateReauditBundle(bundle);
            expect(result.passed).toBe(false);
            expectFailure(result.failures, {
                code: "evidence_excerpt_omits_material_value",
                canonicalId: PRIMED_SURE_FOOTED_ID,
                claimId: "claim:primed-sure-footed:daily-tribute",
            });
        }

        // 3. Incorrect stage on Citrine Blueprint (Rotation A instead of Rotation C)
        {
            const bundle = buildCleanBaselineBundle();
            const receipt = structuredClone(bundle.receiptsByCanonicalId[CITRINE_BP_ID] as ReauditReceiptRecord);
            receipt.claims[0].stage = "Rotation A";
            bundle.receiptsByCanonicalId[CITRINE_BP_ID] = signReceipt(receipt);
            bundle.shippedByCanonicalId[CITRINE_BP_ID].claims[0].stage = "Rotation A";
            const result = validateReauditBundle(bundle);
            expect(result.passed).toBe(false);
            expectFailure(result.failures, {
                code: "evidence_excerpt_omits_material_value",
                canonicalId: CITRINE_BP_ID,
                claimId: "claim:citrine-bp:tyana-rot-c-slot-1",
            });
        }

        // 4. Incorrect date on Magnetic Might (2019-01-01 instead of 2024-12-13)
        {
            const bundle = buildCleanBaselineBundle();
            const receipt = structuredClone(bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] as ReauditReceiptRecord);
            receipt.claims[0].effectiveDates.introducedOn = "2019-01-01";
            bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] = signReceipt(receipt);
            bundle.shippedByCanonicalId[MAGNETIC_MIGHT_ID].claims[0].effectiveDates.introducedOn = "2019-01-01";
            const result = validateReauditBundle(bundle);
            expect(result.passed).toBe(false);
            expectFailure(result.failures, {
                code: "evidence_excerpt_omits_material_value",
                canonicalId: MAGNETIC_MIGHT_ID,
                claimId: "claim:magnetic-might:the-hex",
            });
        }

        // 5. Incorrect reward form on Magnetic Might (blueprint instead of mod)
        {
            const bundle = buildCleanBaselineBundle();
            const receipt = structuredClone(bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] as ReauditReceiptRecord);
            receipt.claims[0].rewardForm = "blueprint";
            receipt.passA.exactEntity.rewardForm = "blueprint";
            bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] = signReceipt(receipt);
            bundle.shippedByCanonicalId[MAGNETIC_MIGHT_ID].rewardForm = "blueprint";
            bundle.shippedByCanonicalId[MAGNETIC_MIGHT_ID].claims[0].rewardForm = "blueprint";
            const result = validateReauditBundle(bundle);
            expect(result.passed).toBe(false);
            expectFailure(result.failures, {
                code: "evidence_excerpt_contradicts_reward_form",
                canonicalId: MAGNETIC_MIGHT_ID,
                claimId: "claim:magnetic-might:the-hex",
            });
        }
    });
});

describe("Scenario 5 — Magnetic Might, Drift Mods trade-only, Power/Collaboration swap, Adarza Claws precept", () => {
    it("fails when Magnetic Might is flagged tradable and omits The Hex quest", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.shippedByCanonicalId[MAGNETIC_MIGHT_ID].tradableBadge = true;
        bundle.shippedByCanonicalId[MAGNETIC_MIGHT_ID].claims = [];

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "trade_badge_contradicts_verified_eligibility",
            canonicalId: MAGNETIC_MIGHT_ID,
            claimId: null,
        });
        expectFailure(result.failures, {
            code: "shipped_missing_expected_claim",
            canonicalId: MAGNETIC_MIGHT_ID,
            claimId: "claim:magnetic-might:the-hex",
        });
    });

    it("fails when all Drift Mods are marked trade-only", () => {
        const bundle = buildCleanBaselineBundle();
        const driftEntries: Array<{ id: string; expectedClaimId: string; tradeClaimId: string }> = [
            { id: POWER_DRIFT_ID, expectedClaimId: "claim:power-drift:lua-power-test", tradeClaimId: "claim:power-drift:trade-only" },
            { id: COACTION_DRIFT_ID, expectedClaimId: "claim:coaction-drift:lua-collaboration-test", tradeClaimId: "claim:coaction-drift:trade-only" },
            { id: AGILITY_DRIFT_ID, expectedClaimId: "claim:agility-drift:lua-agility-test", tradeClaimId: "claim:agility-drift:trade-only" },
        ];

        for (const entry of driftEntries) {
            const existing = bundle.shippedByCanonicalId[entry.id].claims[0];
            bundle.shippedByCanonicalId[entry.id].claims = [
                {
                    ...existing,
                    claimId: entry.tradeClaimId,
                    methodKind: "trade_only",
                    sourceId: "source:player-trading",
                    sourceName: "Player Trading",
                    location: "Dojo Trading Post",
                    stage: null,
                    steps: ["Trade with another player."],
                },
            ];
        }

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        for (const entry of driftEntries) {
            expectFailure(result.failures, {
                code: "trade_only_requires_positive_tradable_and_retired_evidence",
                canonicalId: entry.id,
                claimId: entry.tradeClaimId,
            });
            expectFailure(result.failures, {
                code: "shipped_missing_expected_claim",
                canonicalId: entry.id,
                claimId: entry.expectedClaimId,
            });
        }
    });

    it("fails when Power Drift and Collaboration (Coaction Drift) rewards are swapped while preserving counts", () => {
        const bundle = buildCleanBaselineBundle();
        const powerClaim = bundle.shippedByCanonicalId[POWER_DRIFT_ID].claims[0];
        const coactionClaim = bundle.shippedByCanonicalId[COACTION_DRIFT_ID].claims[0];

        // Swap rooms/sources while preserving exact item count and claim count
        powerClaim.sourceId = "source:lua-collaboration-test";
        powerClaim.sourceName = "Collaboration Test";
        powerClaim.stage = "Collaboration Test";

        coactionClaim.sourceId = "source:lua-power-test";
        coactionClaim.sourceName = "Power Test";
        coactionClaim.stage = "Power Test";

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "evidence_excerpt_omits_material_value",
            canonicalId: POWER_DRIFT_ID,
            claimId: "claim:power-drift:lua-power-test",
        });
        expectFailure(result.failures, {
            code: "shipped_claim_field_mismatch",
            canonicalId: POWER_DRIFT_ID,
            claimId: "claim:power-drift:lua-power-test",
        });
        expectFailure(result.failures, {
            code: "evidence_excerpt_omits_material_value",
            canonicalId: COACTION_DRIFT_ID,
            claimId: "claim:coaction-drift:lua-collaboration-test",
        });
        expectFailure(result.failures, {
            code: "shipped_claim_field_mismatch",
            canonicalId: COACTION_DRIFT_ID,
            claimId: "claim:coaction-drift:lua-collaboration-test",
        });
    });

    it("fails when Adarza Claws is classified as a companion precept Mod", () => {
        const bundle = buildCleanBaselineBundle();
        const shipped = bundle.shippedByCanonicalId[ADARZA_CLAWS_ID];
        shipped.entityKind = "mod";
        shipped.category = "Companion Precepts";
        shipped.rewardForm = "companion_precept";
        shipped.tradableBadge = true;
        shipped.claims[0].rewardForm = "companion_precept";

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "entity_classification_mismatch", canonicalId: ADARZA_CLAWS_ID, claimId: null });
        expectFailure(result.failures, {
            code: "evidence_excerpt_contradicts_reward_form",
            canonicalId: ADARZA_CLAWS_ID,
            claimId: "claim:adarza-claws:companion-grant",
        });
        expectFailure(result.failures, {
            code: "trade_badge_contradicts_verified_eligibility",
            canonicalId: ADARZA_CLAWS_ID,
            claimId: null,
        });
    });
});

describe("Scenario 6 — Bidirectional claim reconciliation mutations", () => {
    it("fails when one valid route is removed from a multi-source item", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.shippedByCanonicalId[CITRINE_BP_ID].claims = bundle.shippedByCanonicalId[CITRINE_BP_ID].claims.filter(
            (c) => c.claimId !== "claim:citrine-bp:otak-vendor",
        );

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "shipped_missing_expected_claim",
            canonicalId: CITRINE_BP_ID,
            claimId: "claim:citrine-bp:otak-vendor",
        });
    });

    it("fails when an invented alternative route is added", () => {
        const bundle = buildCleanBaselineBundle();
        const inventedClaimId = "claim:citrine-bp:invented-baro";
        bundle.shippedByCanonicalId[CITRINE_BP_ID].claims.push({
            ...structuredClone(bundle.shippedByCanonicalId[CITRINE_BP_ID].claims[2]),
            claimId: inventedClaimId,
            methodKind: "baro_kiteer",
            sourceId: "source:baro-kiteer",
            sourceName: "Baro Ki'Teer",
            location: "Tenno Relay",
            costs: [{ currency: "Ducats", amount: 500 }],
        });

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "shipped_extra_invented_claim",
            canonicalId: CITRINE_BP_ID,
            claimId: inventedClaimId,
        });
    });

    it("fails when a payout is duplicated", () => {
        const bundle = buildCleanBaselineBundle();
        const duplicateClaim = structuredClone(bundle.shippedByCanonicalId[CITRINE_BP_ID].claims[2]);
        bundle.shippedByCanonicalId[CITRINE_BP_ID].claims.push(duplicateClaim);

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "shipped_duplicate_payout",
            canonicalId: CITRINE_BP_ID,
            claimId: "claim:citrine-bp:otak-vendor",
        });
    });

    it("fails when two valid reward slots are collapsed into one", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.shippedByCanonicalId[CITRINE_BP_ID].claims = bundle.shippedByCanonicalId[CITRINE_BP_ID].claims.filter(
            (c) => c.claimId !== "claim:citrine-bp:tyana-rot-c-slot-2",
        );

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "shipped_collapsed_reward_slots",
            canonicalId: CITRINE_BP_ID,
            claimId: "claim:citrine-bp:tyana-rot-c-slot-2",
        });
        expectFailure(result.failures, {
            code: "shipped_missing_expected_claim",
            canonicalId: CITRINE_BP_ID,
            claimId: "claim:citrine-bp:tyana-rot-c-slot-2",
        });
    });

    it("fails when a reward quantity is altered", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.shippedByCanonicalId[CITRINE_BP_ID].claims[2].quantityMin = 2;
        bundle.shippedByCanonicalId[CITRINE_BP_ID].claims[2].quantityMax = 2;

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "shipped_quantity_mismatch",
            canonicalId: CITRINE_BP_ID,
            claimId: "claim:citrine-bp:otak-vendor",
        });
    });

    it("fails when per_roll chance is confused with per_mission chance", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.shippedByCanonicalId[CITRINE_BP_ID].claims[0].chanceBasis = "per_mission";

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "shipped_chance_basis_mismatch",
            canonicalId: CITRINE_BP_ID,
            claimId: "claim:citrine-bp:tyana-rot-c-slot-1",
        });
    });

    it("fails when a rotating_inactive offer is misreported as permanently retired", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.shippedByCanonicalId[PRIMED_CONTINUITY_ID].releaseStatus = "released_retired";
        bundle.shippedByCanonicalId[PRIMED_CONTINUITY_ID].claims[0].availability = "retired";

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "rotating_inactive_misreported_as_retired",
            canonicalId: PRIMED_CONTINUITY_ID,
            claimId: "claim:primed-continuity:baro",
        });
    });
});

describe("Scenario 7 — False release date, mislabeled wiki URL, wrong alias parent, contradicting trade badge", () => {
    it("fails when an uncorroborated date-only release date is introduced while acquisition prose stays accurate", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.shippedByCanonicalId[MAGNETIC_MIGHT_ID].releaseDate = {
            date: "2012-10-25",
            updateName: "Vanilla",
            corroboratedByItemMention: false,
            evidenceIds: [],
        };

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "uncorroborated_or_false_release_date",
            canonicalId: MAGNETIC_MIGHT_ID,
            claimId: null,
        });
    });

    it("fails when a wiki.warframe.com or warframe.fandom.com URL is mislabeled as official DE news", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.shippedByCanonicalId[MAGNETIC_MIGHT_ID].evidenceLinks = [
            {
                url: "https://wiki.warframe.com/w/Magnetic_Might",
                label: "Official Warframe News",
                evidenceId: "ev:magnetic-might:wf-wiki",
            },
        ];

        const receipt = structuredClone(bundle.receiptsByCanonicalId[POWER_DRIFT_ID] as ReauditReceiptRecord);
        receipt.providerChecks[2].displayLabel = "DE Official Patch Notes";
        bundle.receiptsByCanonicalId[POWER_DRIFT_ID] = signReceipt(receipt);

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "wiki_url_mislabeled_as_official_news",
            canonicalId: MAGNETIC_MIGHT_ID,
            claimId: null,
        });
        expectFailure(result.failures, {
            code: "wiki_url_mislabeled_as_official_news",
            canonicalId: POWER_DRIFT_ID,
            claimId: null,
        });
    });

    it("fails when an alias resolves to the wrong canonical parent", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.aliasResolutions = [
            {
                aliasId: "alias:primed-charged-chamber",
                resolvedCanonicalId: "mods:/Lotus/Upgrades/Mods/Rifle/EventSniperReloadDamageMod",
                expectedCanonicalId: PRIMED_CHARGED_CHAMBER_ID,
            },
        ];

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "alias_resolved_to_wrong_parent",
            canonicalId: PRIMED_CHARGED_CHAMBER_ID,
            claimId: null,
        });
    });

    it("fails when the shipped trade badge contradicts verified trade eligibility", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.shippedByCanonicalId[PRIMED_SURE_FOOTED_ID].tradableBadge = true;

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "trade_badge_contradicts_verified_eligibility",
            canonicalId: PRIMED_SURE_FOOTED_ID,
            claimId: null,
        });
    });
});

describe("Scenario 8 — Receipt deletion, duplication, automated signer, unread provider, access error promotion, mirrored lineage, upstream snapshot drift", () => {
    it("fails and reopens the case when an individual review receipt is deleted", () => {
        const bundle = buildCleanBaselineBundle();
        delete bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID];

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "missing_individual_receipt", canonicalId: MAGNETIC_MIGHT_ID, claimId: null });
        expect(result.reopenedCanonicalIds).toContain(MAGNETIC_MIGHT_ID);
    });

    it("fails and reopens when an unrelated receipt is duplicated under another canonical ID", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.receiptsByCanonicalId[COACTION_DRIFT_ID] = structuredClone(bundle.receiptsByCanonicalId[POWER_DRIFT_ID]);

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "duplicated_or_mismatched_receipt", canonicalId: COACTION_DRIFT_ID, claimId: null });
        expect(result.reopenedCanonicalIds).toContain(COACTION_DRIFT_ID);
    });

    it("fails and reopens when both passes use the same automated signer", () => {
        const bundle = buildCleanBaselineBundle();
        const receipt = structuredClone(bundle.receiptsByCanonicalId[PRIMED_FURY_ID] as ReauditReceiptRecord);
        receipt.passA.researcherId = "ThreeSourceLedgerEngine/v1";
        receipt.passB.reviewerId = "ThreeSourceLedgerEngine/v1";
        bundle.receiptsByCanonicalId[PRIMED_FURY_ID] = signReceipt(receipt);

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "non_independent_pass_signers", canonicalId: PRIMED_FURY_ID, claimId: null });
        expectFailure(result.failures, { code: "banned_automated_signer", canonicalId: PRIMED_FURY_ID, claimId: null });
        expect(result.reopenedCanonicalIds).toContain(PRIMED_FURY_ID);
    });

    it("fails and reopens when one required online provider is left unread", () => {
        const bundle = buildCleanBaselineBundle();
        const receipt = structuredClone(bundle.receiptsByCanonicalId[ADARZA_CLAWS_ID] as ReauditReceiptRecord);
        receipt.providerChecks = receipt.providerChecks.filter((check) => check.provider !== "fandom_wiki");
        receipt.claims[0].evidenceIds = receipt.claims[0].evidenceIds.filter((id) => !id.includes("fandom"));
        receipt.passA.firstDistribution.evidenceIds = receipt.passA.firstDistribution.evidenceIds.filter((id) => !id.includes("fandom"));
        bundle.receiptsByCanonicalId[ADARZA_CLAWS_ID] = signReceipt(receipt);
        bundle.shippedByCanonicalId[ADARZA_CLAWS_ID].claims[0].evidenceIds = [...receipt.claims[0].evidenceIds];

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "missing_required_provider_check", canonicalId: ADARZA_CLAWS_ID, claimId: null });
        expect(result.reopenedCanonicalIds).toContain(ADARZA_CLAWS_ID);
    });

    it("fails and reopens when an HTTP/network access error is promoted to no_matching_record", () => {
        const bundle = buildCleanBaselineBundle();
        const receipt = structuredClone(bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID] as ReauditReceiptRecord);
        receipt.providerChecks[0].httpStatus = 429;
        receipt.providerChecks[0].limitations = ["HTTP 429 rate-limited during fetch"];
        bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID] = signReceipt(receipt);

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "access_error_promoted_to_no_match", canonicalId: PRIMED_BLUNDERBUSS_ID, claimId: null });
        expect(result.reopenedCanonicalIds).toContain(PRIMED_BLUNDERBUSS_ID);
    });

    it("fails and reopens when mirrored warframe_wiki and fandom_wiki evidence is presented as independent", () => {
        const bundle = buildCleanBaselineBundle();
        const receipt = structuredClone(bundle.receiptsByCanonicalId[POWER_DRIFT_ID] as ReauditReceiptRecord);
        const claimId = "claim:power-drift:lua-power-test";

        // Remove independent corroborating guide from claim and mark both wikis as sharing one migrated template
        const wfWiki = receipt.providerChecks.find((c) => c.provider === "warframe_wiki")!;
        const fandom = receipt.providerChecks.find((c) => c.provider === "fandom_wiki")!;
        wfWiki.evidenceRole = "supports_acquisition";
        fandom.evidenceRole = "supports_acquisition";
        wfWiki.upstreamLineage = {
            originFamily: "migrated_fandom_lua_module",
            sharedTemplateId: "Module:Mods/data",
            mirroredFrom: "fandom_wiki",
            sharedLineageAcknowledged: false,
        };
        fandom.upstreamLineage = {
            originFamily: "migrated_fandom_lua_module",
            sharedTemplateId: "Module:Mods/data",
            mirroredFrom: null,
            sharedLineageAcknowledged: false,
        };
        receipt.claims[0].evidenceIds = [wfWiki.evidenceId, fandom.evidenceId];
        bundle.receiptsByCanonicalId[POWER_DRIFT_ID] = signReceipt(receipt);
        bundle.shippedByCanonicalId[POWER_DRIFT_ID].claims[0].evidenceIds = [wfWiki.evidenceId, fandom.evidenceId];

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "mirrored_lineage_not_independent", canonicalId: POWER_DRIFT_ID, claimId });
        expect(result.reopenedCanonicalIds).toContain(POWER_DRIFT_ID);
    });

    it("invalidates dependent passes and reopens affected cases when upstream snapshot changes", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.artifactManifest.expectedUpstreamSnapshotSha256 =
            "9999999999999999999999999999999999999999999999999999999999999999";

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "stale_upstream_snapshot_fingerprint", canonicalId: PRIMED_FURY_ID, claimId: null });
        expectFailure(result.failures, { code: "stale_upstream_snapshot_fingerprint", canonicalId: MAGNETIC_MIGHT_ID, claimId: null });
        expect(result.reopenedCanonicalIds).toHaveLength(bundle.expectedCanonicalIds.length);
    });
});

describe("Scenario 9 — DOM-only & integration gate regressions while normalized data stays clean", () => {
    it("detects hiding the final alternative behind a broken control", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.domAssertions![0].renderedVisibleClaimIds = [
            "claim:citrine-bp:tyana-rot-c-slot-1",
            "claim:citrine-bp:tyana-rot-c-slot-2",
        ];
        bundle.domAssertions![0].allExpandControlsWorking = false;
        bundle.domAssertions![0].brokenControlReason = "Vendor disclosure toggle failed to expand Otak exchange route.";

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "dom_hidden_alternative_or_broken_control",
            canonicalId: CITRINE_BP_ID,
            claimId: "claim:citrine-bp:otak-vendor",
        });
    });

    it("detects a stale label left in a virtualized row", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.domAssertions![1].virtualizedRowsHaveStaleLabels = true;
        bundle.domAssertions![1].staleRowLabelDetail = "Row recycled 'Coaction Drift' label onto Power Drift row.";

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "dom_stale_virtualized_row_label",
            canonicalId: POWER_DRIFT_ID,
            claimId: null,
        });
    });

    it("detects an ineligible ID entering bulk goals", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.domAssertions![0].bulkGoalAcceptedIneligibleIds = [PRIMED_BLUNDERBUSS_ID];

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "dom_ineligible_id_in_bulk_goals",
            canonicalId: PRIMED_BLUNDERBUSS_ID,
            claimId: null,
        });
    });

    it("detects the optimizer recommending a suppressed item", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.domAssertions![1].optimizerRecommendedSuppressedIds = [PRIMED_BLUNDERBUSS_ID];

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "dom_optimizer_recommended_suppressed_item",
            canonicalId: PRIMED_BLUNDERBUSS_ID,
            claimId: null,
        });
    });
});

describe("Scenario 10 — Mismatched release artifact, stale browser result, and omitted/duplicate aggregate offset", () => {
    it("fails when the release artifact SHA-256 does not match", () => {
        const bundle = buildCleanBaselineBundle();
        bundle.artifactManifest.actualArtifactSha256 =
            "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, { code: "artifact_sha256_mismatch", canonicalId: null, claimId: null });
    });

    it("fails when a browser evidence receipt carries a stale revision", () => {
        const bundle = buildCleanBaselineBundle();
        const receipt = structuredClone(bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] as ReauditReceiptRecord);
        receipt.browserEvidenceRef!.revision = "rev-2026-12-01-stale";
        bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] = signReceipt(receipt);

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "stale_browser_evidence_revision",
            canonicalId: MAGNETIC_MIGHT_ID,
            claimId: null,
        });
    });

    it("fails reconciliation when one omitted ID is offset by a duplicate ID even though reported percentage is 100%", () => {
        const bundle = buildCleanBaselineBundle();
        // Replace AGILITY_DRIFT_ID with a duplicate POWER_DRIFT_ID: length stays 12/12 (100%!)
        bundle.artifactManifest.aggregateCanonicalIds = bundle.artifactManifest.aggregateCanonicalIds.map((id) =>
            id === AGILITY_DRIFT_ID ? POWER_DRIFT_ID : id,
        );
        expect(bundle.artifactManifest.aggregateCanonicalIds).toHaveLength(bundle.expectedCanonicalIds.length);
        expect(bundle.artifactManifest.reportedAggregateCount).toBe(bundle.expectedCanonicalIds.length);

        const result = validateReauditBundle(bundle);
        expect(result.passed).toBe(false);
        expectFailure(result.failures, {
            code: "aggregate_duplicate_canonical_id",
            canonicalId: POWER_DRIFT_ID,
            claimId: null,
        });
        expectFailure(result.failures, {
            code: "aggregate_omitted_canonical_id",
            canonicalId: AGILITY_DRIFT_ID,
            claimId: null,
        });
        expectFailure(result.failures, {
            code: "aggregate_count_mismatch",
            canonicalId: null,
            claimId: null,
        });
    });
});

const VISUAL_BUILD_SHA = "9".repeat(40);
const VISUAL_BUILD_ARTIFACT_SHA = "a".repeat(64);
const VISUAL_DATA_SHA = "c".repeat(64);
const VISUAL_DISPOSITIONS_SHA = "d".repeat(64);
const VISUAL_CODEX_SHA = "f".repeat(64);
const VISUAL_CASES = [PRIMED_FURY_ID, POWER_DRIFT_ID, CITRINE_BP_ID];
const VISUAL_CASE_IDS = VISUAL_CASES.map((id) => `${id}|chromium|1366x768|dark`);
const VISUAL_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const VISUAL_PNG_SHA = "431ced6916a2a21a156e38701afe55bbd7f88969fbbfc56d7fe099d47f265460";

describe("Scenario 11 — Visual QA receipt tampering", () => {
    it.each([
        { attack: "batch-credit from one sheet", cases: VISUAL_CASE_IDS, omitCapture: null, buildSha: VISUAL_BUILD_SHA, artifactSha: VISUAL_BUILD_ARTIFACT_SHA, error: /No supplied contact sheet covers/ },
        { attack: "a missing capture behind a valid sheet", cases: [VISUAL_CASE_IDS[0]], omitCapture: VISUAL_CASES[0], buildSha: VISUAL_BUILD_SHA, artifactSha: VISUAL_BUILD_ARTIFACT_SHA, error: /Missing PNG/ },
        { attack: "visual evidence from a stale build", cases: [VISUAL_CASE_IDS[0]], omitCapture: null, buildSha: "e".repeat(40), artifactSha: VISUAL_BUILD_ARTIFACT_SHA, error: /Build SHA does not match/ },
        { attack: "visual evidence from a mismatched build artifact digest", cases: [VISUAL_CASE_IDS[0]], omitCapture: null, buildSha: VISUAL_BUILD_SHA, artifactSha: "b".repeat(64), error: /Build artifact SHA-256 does not match/ },
    ])("rejects $attack through the recorder CLI without rewriting receipts", ({ cases, omitCapture, buildSha, artifactSha, error }) => {
        const dir = fs.mkdtempSync(fileURLToPath(new URL("./.reaudit-visual-", import.meta.url)));
        try {
            const receiptsPath = path.join(dir, "receipts.json");
            const sheetPath = path.join(dir, "contact-sheet.png");
            fs.writeFileSync(sheetPath, VISUAL_PNG);
            const visualCases = VISUAL_CASES.map((canonicalId, index) => {
                const capturePath = path.join(dir, `capture-${index}.png`);
                if (canonicalId !== omitCapture) fs.writeFileSync(capturePath, VISUAL_PNG);
                return {
                    caseId: VISUAL_CASE_IDS[index],
                    canonicalId,
                    engine: "chromium",
                    viewport: "1366x768",
                    theme: "dark",
                    buildSha: VISUAL_BUILD_SHA,
                    buildArtifactSha256: VISUAL_BUILD_ARTIFACT_SHA,
                    dataFingerprintSha256: VISUAL_DATA_SHA,
                    dispositionsSha256: VISUAL_DISPOSITIONS_SHA,
                    codexIndexSha256: VISUAL_CODEX_SHA,
                    capturePath,
                    captureSha256: VISUAL_PNG_SHA,
                    capturedAtUtc: "2026-12-23T12:00:00.000Z",
                    renderedPassed: true,
                    visuallyInspectedPassed: false,
                };
            });
            const before = JSON.stringify({
                buildSha: VISUAL_BUILD_SHA,
                buildArtifactSha256: VISUAL_BUILD_ARTIFACT_SHA,
                dataFingerprintSha256: VISUAL_DATA_SHA,
                dispositionsSha256: VISUAL_DISPOSITIONS_SHA,
                codexIndexSha256: VISUAL_CODEX_SHA,
                records: visualCases,
                visualCases,
                contactSheets: [{
                    path: sheetPath,
                    caseIds: VISUAL_CASE_IDS.slice(0, 2),
                    cases: VISUAL_CASE_IDS.slice(0, 2).map((caseId) => ({ caseId, captureSha256: VISUAL_PNG_SHA })),
                    sha256: VISUAL_PNG_SHA,
                }],
            });
            fs.writeFileSync(receiptsPath, before);

            const recorder = fileURLToPath(new URL("../e2e/recordAcquisitionVisualInspection.mjs", import.meta.url));
            const result = spawnSync(process.execPath, [
                recorder,
                "--inspector=independent-visual-qa",
                `--build-sha=${buildSha}`,
                `--build-artifact-sha256=${artifactSha}`,
                `--sheet=${sheetPath}`,
                ...cases.map((id) => `--case=${id}:passed:Checked title, source and expansion controls.`),
            ], { encoding: "utf8", env: { ...process.env, ACQ_MANIFEST_SUMMARY_OUT: receiptsPath } });
            expect(result.status).toBe(1);
            expect(result.stderr).toMatch(error);
            expect(fs.readFileSync(receiptsPath, "utf8")).toBe(before);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe("Scenario 12 — Material data identity and eligibility regressions", () => {
    it("rejects dropping the known Iron Wake Credit price from Flawed Antitoxin", () => {
        const rawPath = "/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarDamageResistancePoisonBeginner";
        const canonicalId = `mods:${rawPath}`;
        const displayName = "Flawed Antitoxin";
        const sourceId = REAUDIT_SOURCE_IDS.VENDOR_IRON_WAKE_SURPLUS;
        const opportunityId = "opp:flawed-antitoxin:iron-wake";
        // The expected price is independent of the generated route (DE Hotfix 34.0.1).
        const costs = [{ currencyId: "currency:credits", amount: 10_000 }];
        const [generated] = buildVerifiedReauditAcquisitionRoutes({
            existingRoutes: [],
            catalog: { [canonicalId]: { path: rawPath, displayName, categories: ["Mods"] } },
            sourceIndex: { [sourceId]: true },
        });
        expect(generated).toMatchObject({ rewardItemId: canonicalId, sourceId });
        const route = { ...generated!, costsDisposition: "known" as const, costs: structuredClone(costs) };
        const clean: AcquisitionVerificationCandidateBundle = {
            canonicalEntries: [{ canonicalId, displayName, scopeDecision: "acquisition_bearing" }],
            independentOpportunities: [{
                opportunityId, canonicalId, sourceId, costs,
                dataset: "DE Hotfix 34.0.1", section: "Fixes", resolutionStatus: "resolved_exact", chance: 1,
            }],
            entryLedger: [{ canonicalId, scopeDecision: "acquisition_bearing" }],
            verificationLedger: [{ entryId: canonicalId }],
            opportunityLedger: [{ opportunityId, canonicalId, sourceId, routeId: route.id, outcome: "accepted_current" }],
            decisionLedger: [], sourceCheckLedger: [], recipesByOutput: {}, bucketsByShard: {},
            normalizedRoutes: [route],
        };
        expect(verifyCanonicalAndOpportunityCompleteness(clean)).toEqual([]);
        const faults = verifyCanonicalAndOpportunityCompleteness({
            ...clean, normalizedRoutes: [{ ...route, costsDisposition: "unknown", costs: [] }],
        });
        expect(faults).toEqual([expect.objectContaining({
            code: "missing_or_mismatched_payment_route", entityId: canonicalId, routeOrRowId: route.id,
        })]);
    });

    it("rebinds swapped Jackal IDs by full table fingerprint, never by the duplicate enemy name", () => {
        const twentyPercentId = "557274f8f67ba26958ca2a839c21264c";
        const guaranteedId = "9fd531ec185b75e7b4f91700eef72478";
        const { enemyModTables } = JSON.parse(fs.readFileSync(
            new URL("../../external/warframe-drop-data/raw/enemyModTables.json", import.meta.url), "utf8",
        )) as { enemyModTables: Array<{ _id: string; enemyName: string }> };
        const jackalTables = enemyModTables.filter((table) => table.enemyName === "Jackal");
        const source = { section: "Mod Drops by Source", sourceId: "data:enemymod/jackal" };
        const tampered = [
            {
                ...source, label: "Organ Shatter", chance: .3794, trigger: .2, sourceTableId: guaranteedId,
                tableFingerprint: "a2f280dc9c0cb6b8033d1249de21e660c8f0fb0816a1304a64711d4f0e4608a4",
            },
            {
                ...source, label: "Blunderbuss", chance: .7588, trigger: 1, sourceTableId: twentyPercentId,
                tableFingerprint: "723cc282c6adb89edcc686b3d5f9058c5c0608f890e881a4a132ce102579daf6",
            },
        ];
        const rebound = linkOfficialModTables(tampered, { enemyModTables: jackalTables });
        expect(rebound.map((row) => row.sourceTableId)).toEqual([twentyPercentId, guaranteedId]);

        const onlySibling = jackalTables.filter((table) => table._id === guaranteedId);
        expect(linkOfficialModTables(tampered, { enemyModTables: onlySibling }).map((row) => row.sourceTableId))
            .toEqual([undefined, guaranteedId]);
    });

    it.each([PRIMED_BLUNDERBUSS_ID, PRIMED_BLUNDERBUSS_ID.replace("/Lotus/", "/Lotus/StoreItems/")])("does not publish stale trade or release claims for held variant %s", (canonicalId) => {
        const path = canonicalId.slice("mods:".length);
        const displayName = "Primed Blunderbuss";
        const stale = {
            itemId: canonicalId,
            name: displayName,
            disposition: "trade-only",
            reason: "Released copies can be traded between players.",
            evidenceUrl: "https://wiki.warframe.com/w/Primed_Blunderbuss",
        };
        const result = buildRuntimeAcquisitionDispositions({
            catalog: { [canonicalId]: { path, displayName, categories: ["Mods"] } },
            searchableCatalogIds: [canonicalId],
            remainingDispositions: [stale],
            routedCatalogIds: new Set([canonicalId]),
            recipeOutputIds: new Set(), vaultedRelicKeys: [], baroRelicKeys: [],
            marketMetaByPath: new Map(), exportCustomsPaths: new Set(), exportFlavourPaths: new Set(),
        });
        expect(result.byCatalogId[canonicalId]).toBeUndefined();
    });
});

const IRON_WAKE_DETAILS = "Following Update 34.0 (2023-10-18), they were made untransmutable and are sold from the mod storage box near Cressa Tal in Iron Wake for 10,000 Credits for common rarity, 20,000 Credits for uncommon and 30,000 Credits for rare.";
const ANTITOXIN_HOTFIX = "Fixed the Flawed Antitoxin Mod being 10k Platinum instead of 10k Credits in the Steel Meridian Surplus.";

const OFFICIAL_ROUTE_EVIDENCE = {
    source: "official", confidence: "verified", dataset: "Digital Extremes published drop tables",
} as const;

function makeReviewRoute(overrides: Pick<AcquisitionRoute, "sourceId" | "sourceKind"> & Partial<AcquisitionRoute>): AcquisitionRoute {
    return {
        id: "route:fixture", rewardItemId: MAGNETIC_MIGHT_ID,
        rewardAlias: { value: "Magnetic Might", scope: "exact-source", sourceDataset: "DE", rationale: "Exact item", evidence: OFFICIAL_ROUTE_EVIDENCE },
        context: {}, chance: { kind: "known", value: 1, semantics: "guaranteed" }, quantityMin: 1, quantityMax: 1,
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "none", prerequisites: [], availability: "unknown", evidence: [OFFICIAL_ROUTE_EVIDENCE],
        ...overrides,
    };
}

describe("Scenario 13 — Independent Pass B replay", () => {
    it("keeps story-key and legacy event rows unverified without discarding their slot odds", () => {
        const chance = { kind: "known", value: 0.0843, semantics: "table-slot" } as const;
        const key = makeReviewRoute({ sourceId: "data:key/times-up", sourceKind: "mission", chance, context: { rotation: "B" } });
        expect(mapRouteToAvailability(key)).toBe("unknown");
        expect(mapRouteToAvailability({ ...key, sourceId: "data:node/phobos/opik" })).toBe("unknown");
        expect(mapRouteToAvailability({ ...key, sourceId: "data:key/vay-hek-frequency-triangulator" })).toBe("retired");
        expect(mapRouteToAvailability({ ...key, sourceId: "data:enemymod/jackal", sourceKind: "enemy" })).toBe("current");
        expect(extractClaimChanceFields(key.chance, null)).toMatchObject({ chance: 0.0843, chanceSemantics: "table-slot" });
    });

    it.each([
        ["Jackal", 1, 0.7588, "Mod Drops by Source | Jackal | Mod Drop Chance: 100.00% | Blunderbuss — Very Common (75.88%)", 0.7588],
        ["Arid Butcher", 0.03, 0.3794, "Mod Drops by Source | Arid Butcher | Mod Drop Chance: 3.00% | Blunderbuss — Common (37.94%)", 0.011382],
    ] as const)("verifies separate %s trigger and slot, not a pre-multiplied number", (sourceName, trigger, slot, quote, effective) => {
        const chance = extractClaimChanceFields({ kind: "conditional", value: slot, semantics: "table-slot",
            condition: "Source drop roll", trigger: { kind: "known", semantics: "independent-roll", value: trigger } }, quote);
        expect(chance.conditionalChance?.effectiveChance).toBeCloseTo(effective, 9);
        expect(chance.chance).toBeNull();
        const bundle = buildCleanBaselineBundle();
        const receipt = bundle.receiptsByCanonicalId[CITRINE_BP_ID] as ReauditReceiptRecord;
        const claim = receipt.claims[0]!;
        // Reuse the schema fixture's exact item, with the numeric factors taken from the two DE cells above.
        const evidenceId = `ev:conditional:${sourceName}`;
        Object.assign(claim, chance, { sourceName, evidenceIds: [...claim.evidenceIds, evidenceId] });
        receipt.providerChecks.push(makeEvidence({ evidenceId, provider: "de_official", locator: `modByAvatar#${sourceName}`,
            matchedEntityName: receipt.displayName, excerpt: quote.replace("Blunderbuss", receipt.displayName) }));
        bundle.shippedByCanonicalId[CITRINE_BP_ID]!.claims[0] = structuredClone(claim);
        bundle.receiptsByCanonicalId[CITRINE_BP_ID] = signReceipt(receipt);
        expect(validateReauditBundle(bundle).failures).toEqual([]);
        receipt.providerChecks.at(-1)!.excerpt = `Mod Drops by Source | ${sourceName} | Citrine Blueprint — Common (${effective * 100}%)`;
        bundle.receiptsByCanonicalId[CITRINE_BP_ID] = signReceipt(receipt);
        expectFailure(validateReauditBundle(bundle).failures, { code: "evidence_excerpt_omits_material_value", claimId: claim.claimId });
    });

    it.each(["Keys", "Mod Drops by Source"])("replays complete %s blocks without combining across parents or certifying stale quotes", section => {
        const mods = section === "Mod Drops by Source";
        const sourceName = mods ? "Fixture Enemy" : "Fixture Quest Key";
        const sourceId = mods ? "data:enemymod/fixture-enemy" : "data:key/fixture-quest-key";
        const title = mods ? `<th>${sourceName}</th><th>Mod Drop Chance: 20.00%</th>` : `<th>${sourceName}</th>`;
        const html = `<h2>${section}:</h2><table><tr>${title}</tr>${mods ? "" : "<tr><th>Rotation A</th></tr>"}
            <tr><td>Magnetic Might</td><td>Uncommon (5.00%)</td></tr>
            <tr><td>Serration</td><td>Common (85.00%)</td></tr>
            <tr><td>Magnetic Might</td><td>Uncommon (10.00%)</td></tr></table>`;
        const { rows } = parseDeDropTablesHtml(html);
        const sha = crypto.createHash("sha256").update(html).digest("hex");
        const [pool] = [...readCompleteOfficialCategoricalPools(rows)];
        const payoutSlot = mods ? `enemyModTables/${sourceName}/exact-parent` : `keyRewards/${sourceName}/exact-parent/A`;
        const chance: AcquisitionRoute["chance"] = mods ? { kind: "conditional", value: .15, semantics: "table-slot", condition: "Mod roll",
            trigger: { kind: "known", value: .2, semantics: "independent-roll" } } : { kind: "known", value: .15, semantics: "table-slot" };
        const route = makeReviewRoute({ sourceId, sourceKind: mods ? "enemy" : "mission", availability: "available", chance,
            context: { tableId: payoutSlot, ...(mods ? { enemyId: sourceId } : { rotation: "A" }) },
            evidence: rows.filter(row => row.itemName === "Magnetic Might").map(row => ({ ...OFFICIAL_ROUTE_EVIDENCE,
                recordKey: sha, locator: row.locator, field: quotePassBOfficialRow(row) })),
        });
        const idx: Parameters<typeof matchRepeatedDeCategoricalPayout>[1] = {
            deCategoricalBySource: new Map([[sourceId, [pool!]]]),
            deModRows: new WeakMap(rows.map(row => [row, { section, sourceId, label: row.rawItemCell, chance: row.chanceFraction!, sourceTableId: "exact-parent" }])),
            deKeyParentsById: new Map([["exact-parent", { _id: "exact-parent", keyName: sourceName,
                rewards: { A: rows.map(row => ({ itemName: row.rawItemCell, chance: row.chancePercent! })) } }]]),
        };
        const matched = matchRepeatedDeCategoricalPayout(route, idx, sha);
        expect(matched?.proof.excerpt).toBe(rows.map(quotePassBOfficialRow).join("\n"));
        expect(matched?.proof.slotChance).toBeCloseTo(.15);
        expect(matched?.proof.triggerChance).toBe(mods ? .2 : null);
        expect(matchRepeatedDeCategoricalPayout({ ...route, evidence: route.evidence.slice(0, 1) }, idx, sha)).toBeNull();
        expect(matchRepeatedDeCategoricalPayout({ ...route, context: { ...route.context, tableId: payoutSlot.replace("exact-parent", "sibling-parent") } }, idx, sha)).toBeNull();
        expect(matchRepeatedDeCategoricalPayout(route, { ...idx,
            deCategoricalBySource: new Map([[sourceId, [...readCompleteOfficialCategoricalPools(rows.slice(0, -1))]]]) }, sha)).toBeNull();

        const bundle = buildCleanBaselineBundle();
        const receipt = bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] as ReauditReceiptRecord;
        const claim = receipt.claims[0]!;
        const proof = matched!.proof;
        const evidence = makeEvidence({ evidenceId: proof.evidenceId, provider: "de_official", section, locator: proof.locator,
            matchedEntityName: receipt.displayName, excerpt: proof.excerpt, revision: `sha256:${sha}`, contentSha256: sha });
        receipt.providerChecks.push(evidence);
        Object.assign(claim, extractClaimChanceFields(chance, null), { sourceName, sourceId, payoutSlot, quantityMin: 1, quantityMax: 1,
            evidenceIds: [...claim.evidenceIds, evidence.evidenceId] });
        if (claim.conditionalChance) claim.conditionalChance.effectiveChance = proof.slotChance * proof.triggerChance!;
        bundle.shippedByCanonicalId[MAGNETIC_MIGHT_ID]!.claims[0] = structuredClone(claim);
        const replay = (deCategoricalPayout: typeof proof | null) => {
            bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] = signReceipt(receipt);
            bundle.independentClaimBindingsByCanonicalId = new Map([[MAGNETIC_MIGHT_ID, [{ claimId: claim.claimId,
                opportunityIds: receipt.passA.expectedClaimIds, deCategoricalPayout }]]]);
            return validateReauditBundle(bundle).failures.filter(({ claimId }) => claimId === claim.claimId);
        };
        expect(replay(proof)).toEqual([]);
        expectFailure(replay(null), { code: "evidence_excerpt_omits_material_value", claimId: claim.claimId });
        evidence.excerpt = quotePassBOfficialRow(rows[0]!);
        expectFailure(replay(proof), { code: "evidence_excerpt_omits_material_value", claimId: claim.claimId });
    });

    it("replays a pinned DE table without losing zero-chance Under Review slots to a stale parsed cache", () => {
        const dir = fs.mkdtempSync(path.join(path.dirname(fileURLToPath(import.meta.url)), ".reaudit-de-"));
        try {
            const deDir = path.join(dir, "de_official");
            fs.mkdirSync(deDir);
            const html = `<h2>Mod Drops by Source:</h2><table>
                <tr><th>Elite Exo Cutter</th><th>Mod Drop Chance: 15.00%</th></tr>
                <tr><td>Void Hole</td><td>Uncommon (20.00%)</td></tr>
                <tr><td>Seeker Volley</td><td>Beyond Legendary (Under Review) (0.00%)</td></tr>
                </table>`;
            const sha = crypto.createHash("sha256").update(html).digest("hex");
            fs.writeFileSync(path.join(deDir, "manifest.v1.json"), JSON.stringify({ dropTables: { status: "ok", sha256: sha } }));
            const rawPath = path.join(deDir, "droptables.raw.html.gz");
            fs.writeFileSync(rawPath, zlib.gzipSync(html));
            fs.writeFileSync(path.join(deDir, "droptables.parsed.v1.json.gz"), zlib.gzipSync(JSON.stringify({ rows: [] })));
            const rows = new OnlineAcquisitionCorpus(dir).getDeDropRows();
            expect(rows.map(({ itemName, chanceFraction, rowIndex }) => [itemName, chanceFraction, rowIndex]))
                .toEqual([["Void Hole", 0.2, 0], ["Seeker Volley", 0, 1]]);
            fs.writeFileSync(rawPath, zlib.gzipSync(html.replace("0.00%", "0.10%")));
            expect(() => new OnlineAcquisitionCorpus(dir).getDeDropRows()).toThrow(/SHA-256 mismatch/);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it("binds the exact Vomvalyst additional-item roll, not the guaranteed drop or a sibling enemy", () => {
        const html = `<h2>Blueprint/Item Drops by Source:</h2><table>
            <tr><th>Vomvalyst</th><th>Blueprint/Item Drop Chance: 100.00%</th></tr>
            <tr><td>Intact Sentient Core</td><td>Very Common (100.00%)</td></tr>
            </table><h2>Additional Item Drops by Source:</h2><table>
            <tr><th>Vomvalyst</th><th>Additional Item Drop Chance: 5.00%</th></tr>
            <tr><td>Intact Sentient Core</td><td>Very Common (100.00%)</td></tr>
            <tr><th>Terra Vomvalyst</th><th>Additional Item Drop Chance: 5.00%</th></tr>
            <tr><td>Intact Sentient Core</td><td>Very Common (100.00%)</td></tr>
            </table>`;
        const { rows } = parseDeDropTablesHtml(html);
        const route = makeReviewRoute({ sourceId: "data:additionalitembyavatar/vomvalyst", sourceKind: "enemy",
            chance: { kind: "conditional", value: 1, semantics: "table-slot", condition: "Source drop roll",
                trigger: { kind: "known", value: 0.05, semantics: "independent-roll" } } });
        route.rewardAlias.value = "Intact Sentient Core";
        expect(matchExactConditionalDeDropRow(route, rows)).toMatchObject({ section: "Additional Item Drops by Source",
            sourceHeader: "Vomvalyst", chanceFraction: 1, sourceDropChanceText: "Additional Item Drop Chance: 5.00%" });
        expect(matchExactConditionalDeDropRow(route, [rows[0]!, rows[2]!])).toBeNull();
        expect(matchExactConditionalDeDropRow(route, rows.map(row => ({ ...row, quantity: 2 })))).toBeNull();
        expect(matchExactConditionalDeDropRow(route, rows.map(row => ({ ...row, itemName: "Exceptional Sentient Core", rawItemCell: "Exceptional Sentient Core" })))).toBeNull();
    });

    it("requires the correct enemy table and exact quantities in the regional payout cell", () => {
        const bundle = buildCleanBaselineBundle();
        const receipt = bundle.receiptsByCanonicalId[CITRINE_BP_ID] as ReauditReceiptRecord;
        const claim = receipt.claims[0]!;
        const text = "Resource Drops by Source | Fusion Moa | Resource Drop Chance: 7.00% | Region Resource — Very Common (100.00%)";
        const outer = makeEvidence({ evidenceId: "ev:resource-roll", provider: "de_official",
            evidenceRole: "supports_table_trigger", section: "Resource Drops by Source", locator: "Resource Drops by Source :: Fusion Moa :: row[0]",
            exactEntityMatched: false, matchedEntityName: null, excerpt: text });
        const fixedQuote = `| Pluto || {{Resource|${receipt.displayName}}} || 1x || Uncommon || {{Math|22.11% / 2|p=y|round=0.01}}`;
        const rangeQuote = fixedQuote.replace(" || 1x || ", " || 75-150x || ");
        const inner = makeEvidence({ evidenceId: "ev:region-slot", provider: "warframe_wiki", locator: "Region Resource#Calculated_Drop_Chances",
            matchedEntityName: receipt.displayName, excerpt: fixedQuote });
        receipt.providerChecks.push(outer, inner);
        Object.assign(claim, { sourceId: "data:resourcebyavatar/fusion-moa", sourceName: "Pluto", location: "Pluto",
            chance: null, chanceBasis: null, evidenceIds: [...claim.evidenceIds, outer.evidenceId, inner.evidenceId],
            conditionalChance: { slotChance: .1106, slotSemantics: "table-slot", condition: "Regional resource selection",
                trigger: { kind: "known", value: .07, semantics: "independent-roll" }, effectiveChance: .1106 * .07 } });
        const validate = (quantityMin: number, quantityMax: number | null, quote: string) => {
            inner.excerpt = quote;
            Object.assign(claim, { quantityMin, quantityMax });
            // Alter both views so only the quoted cell, not receipt-to-shipped equality, can veto this payout.
            bundle.shippedByCanonicalId[CITRINE_BP_ID]!.claims[0] = structuredClone(claim);
            bundle.receiptsByCanonicalId[CITRINE_BP_ID] = signReceipt(receipt);
            return validateReauditBundle(bundle).failures;
        };
        const missing = { code: "evidence_excerpt_omits_material_value", claimId: claim.claimId } as const;
        expect(validate(1, 1, fixedQuote)).toEqual([]);
        expect(validate(75, 150, rangeQuote)).toEqual([]);
        for (const [min, max] of [[76, 150], [75, 151], [75, 75], [75, null]] as const) {
            expectFailure(validate(min, max, rangeQuote), missing);
        }
        expectFailure(validate(75, 150, rangeQuote.replace("75-150x", "75x")), missing);
        outer.excerpt = text.replace("Fusion Moa", "Shockwave Moa");
        expectFailure(validate(75, 150, rangeQuote), missing);
    });

    it.each([
        { tag: "ConclaveSyndicate", slug: "conclave", rankId: "syndicate_conclave", shippedCurrency: "conclave", standing: 60_000 },
        { tag: "ZarimanSyndicate", slug: "the-holdfasts", rankId: "syndicate_holdfasts", shippedCurrency: "holdfasts", standing: 20_000 },
        { tag: "EntratiLabSyndicate", slug: "cavia", rankId: "syndicate_cavia", shippedCurrency: "cavia", standing: 50_000, vendor: "Bird 3" },
    ])("binds an exact $tag vendor offer without losing its rank or standing requirement", ({ tag, slug, rankId, shippedCurrency, standing, vendor }) => {
        const sourceId = `data:vendor/syndicate/${slug}`;
        const route = makeReviewRoute({ sourceId, sourceKind: "vendor", availability: "available",
            costs: [{ currencyId: `currency:standing/${shippedCurrency}`, amount: standing }], costsDisposition: "known",
            prerequisites: [{ kind: "syndicate-rank", id: `${rankId}_rank5` }], prerequisitesDisposition: "known" });
        const canonicalId = route.rewardItemId;
        const occurrence: IndependentOpportunityOccurrence = {
            occurrenceId: `export-syndicates:favour:${tag}:0`, dataset: "public_export_syndicates", section: "SyndicateFavours",
            rawSection: "ExportSyndicates.json#favours", rowIndex: 0, sourceId: tag, sourceLabel: vendor ? `${slug} (${vendor})` : slug,
            rawReward: canonicalId.slice("mods:".length), parsed: { quantity: 1, baseLabel: "Magnetic Might" },
            chance: null, chanceSemantics: "vendor_offer", rankRequired: 5, poolKey: tag, slotIndex: 0, slotCount: 1,
            costs: [{ kind: "standing", currencyOrItemId: `currency:standing/${slug}`, rawLabel: "Standing", amount: standing, consumed: true }],
            resolutionStatus: "resolved_exact", canonicalId, candidateIds: [canonicalId], resolutionNote: "Exact item path",
        };
        const opportunity: OpportunityRecord = {
            opportunityId: `opp:${occurrence.occurrenceId}`, entryId: canonicalId, dataset: occurrence.dataset, context: occurrence,
            sourceFamily: "shops_vendors_syndicates", discoveryOrigin: "sources_to_items", sourceId, sourceLabel: slug,
            rewardLabel: occurrence.rawReward, quantityMin: 1, quantityMax: 1, chance: null, triggerChance: null, effectiveChance: null,
            chanceSemantics: "vendor_offer", availability: "current", costs: occurrence.costs!,
            prerequisites: [{ kind: "syndicate_rank", targetId: tag, minimum: 5, consumed: false, note: "Requires Rank 5." }],
            sourceConflictIds: [], evidenceRefsByField: { identity: [], sourceAndContext: [] },
            derivedFromProduction: false, matchedProductionRouteIds: [route.id],
        };
        const occurrences = new Map([[occurrence.occurrenceId, occurrence]]);
        const bind = (candidate: AcquisitionRoute, opp = opportunity) => bindIndependentRouteClaims(canonicalId, [opp], occurrences, [candidate], (id) => id);
        expect(bind(route)).toEqual([{ routeId: route.id, opportunityIds: [opportunity.opportunityId], kind: "single" }]);
        expect(bind({ ...route, prerequisites: [{ kind: "syndicate-rank", id: rankId, minimum: 5 }] })).toHaveLength(1);
        expect(bind({ ...route, prerequisites: [{ kind: "syndicate-rank", id: `${rankId}_rank4` }] })).toEqual([]);
        expect(bind({ ...route, prerequisites: [{ kind: "syndicate-rank", id: "syndicate_red_veil_rank5" }] })).toEqual([]);
        expect(bind({ ...route, prerequisites: [] })).toEqual([]);
        expect(bind({ ...route, costs: [{ currencyId: "currency:standing/red-veil", amount: standing }] })).toEqual([]);
        expect(bind({ ...route, costs: [{ currencyId: route.costs[0]!.currencyId, amount: standing / 2 }] })).toEqual([]);
        expect(bind(route, { ...opportunity, prerequisites: [] })).toEqual([]);
        expect(bind({ ...route, prerequisites: [{ kind: "quest", id: tag }] })).toEqual([]);
    });

    it("binds the Crystal Bastion Collection offer strictly to its bundle route and price", () => {
        const canonicalId = "items:/Lotus/Powersuits/Geode/Geode";
        const standalone = makeReviewRoute({
            id: "route:citrine-standalone", rewardItemId: canonicalId, sourceId: "data:market/platinum", sourceKind: "market",
            availability: "available", context: { locationLabel: "In-Game Market", variant: "Individual Warframe purchase" },
            costs: [{ currencyId: "currency:platinum", amount: 325 }], costsDisposition: "known",
        });
        const bundle = makeReviewRoute({
            id: "route:market-bundle/crystal-bastion-collection-citrine", rewardItemId: canonicalId, sourceId: "data:market/platinum",
            sourceKind: "market", availability: "available",
            context: { locationLabel: "In-Game Market (Bundles)", variant: "Crystal Bastion Collection — paid Market bundle (740 Platinum)" },
            costs: [{ currencyId: "currency:platinum", amount: 740 }], costsDisposition: "known",
        });
        const occurrence: IndependentOpportunityOccurrence = {
            occurrenceId: "wiki-bundle:crystal-bastion-collection-citrine", dataset: "wiki_primary_mechanics", section: "MarketBundle",
            rawSection: "Crystal Bastion Collection#Acquisition", rowIndex: 0, sourceId: "data:market/platinum",
            sourceLabel: "In-Game Market — Crystal Bastion Collection", marketBundleTitle: "Crystal Bastion Collection",
            rawReward: "Citrine", unwrappedPath: "/Lotus/Powersuits/Geode/Geode", parsed: { quantity: 1, baseLabel: "Citrine" },
            chance: 1, chanceSemantics: "market_offer", poolKey: '["MarketBundle","Crystal Bastion Collection"]', slotIndex: 0, slotCount: 1,
            costs: [{ kind: "platinum", currencyOrItemId: "currency:platinum", rawLabel: "Platinum", amount: 740, consumed: true }],
            resolutionStatus: "resolved_exact", canonicalId, candidateIds: [canonicalId], resolutionNote: "Exact bundle offer",
        };
        const opp: OpportunityRecord = {
            opportunityId: `opp:${occurrence.occurrenceId}`, entryId: canonicalId, dataset: occurrence.dataset, context: occurrence,
            sourceFamily: "market_cosmetics_bundles_promos", discoveryOrigin: "item_to_sources_wiki", sourceId: occurrence.sourceId,
            sourceLabel: occurrence.sourceLabel!, rewardLabel: "Citrine (via Crystal Bastion Collection)", quantityMin: 1, quantityMax: 1,
            chance: 1, triggerChance: null, effectiveChance: 1, chanceSemantics: "market_offer", availability: "current",
            costs: occurrence.costs!, prerequisites: [], sourceConflictIds: [], evidenceRefsByField: { identity: [], sourceAndContext: [] },
            derivedFromProduction: false, matchedProductionRouteIds: [bundle.id],
        };
        const occurrences = new Map([[occurrence.occurrenceId, occurrence]]);
        const bind = (routes: AcquisitionRoute[]) => bindIndependentRouteClaims(canonicalId, [opp], occurrences, routes, (id) => id);
        expect(bind([standalone, bundle])).toEqual([{ routeId: bundle.id, opportunityIds: [opp.opportunityId], kind: "single" }]);
        expect(bind([standalone, { ...bundle, costs: [{ currencyId: "currency:platinum", amount: 700 }] }])).toEqual([]);
        expect(bind([standalone, { ...bundle, context: { ...bundle.context, variant: "Other Collection — paid Market bundle" } }])).toEqual([]);
    });

    it("binds a complete published slot sum and refuses a missing slot or duplicate route", () => {
        const base = makeReviewRoute({ sourceId: "data:node/mercury/caduceus", sourceKind: "mission", availability: "available",
            context: { nodeId: "data:node/mercury/caduceus", gameMode: "Exterminate", rotation: "A", isEvent: false },
            quantityMin: null, quantityMax: null, chance: { kind: "known", value: .12, semantics: "table-slot" } });
        const canonicalId = base.rewardItemId;
        const occurrences = new Map<string, IndependentOpportunityOccurrence>();
        const opportunities: OpportunityRecord[] = [];
        for (const [i, chance] of [.05, .07].entries()) {
            const occurrenceId = `drop:${i}`;
            const occurrence: IndependentOpportunityOccurrence = {
                occurrenceId, dataset: "official_drop_tables", section: "Missions", rawSection: "Missions", rowIndex: i,
                sourceId: base.sourceId, rawReward: "Magnetic Might", parsed: { quantity: 1, baseLabel: "Magnetic Might" },
                rotation: "A", gameMode: "Exterminate", isEvent: false, chance, chanceSemantics: "table_slot", combinedSlotChances: [.05, .07],
                poolKey: "caduceus:exterminate:A", slotIndex: i, slotCount: 2,
                resolutionStatus: "resolved_exact", canonicalId, candidateIds: [canonicalId], resolutionNote: "Exact label",
            };
            occurrences.set(occurrenceId, occurrence);
            opportunities.push({
                opportunityId: `opp:${occurrenceId}`, entryId: canonicalId, dataset: occurrence.dataset, context: occurrence,
                sourceFamily: "missions", discoveryOrigin: "sources_to_items", sourceId: base.sourceId, sourceLabel: "Mercury / Caduceus",
                rewardLabel: occurrence.rawReward, quantityMin: 1, quantityMax: 1, chance, triggerChance: null, effectiveChance: chance,
                chanceSemantics: occurrence.chanceSemantics, availability: "current", costs: [], prerequisites: [], sourceConflictIds: [],
                evidenceRefsByField: { identity: [], sourceAndContext: [] }, derivedFromProduction: false, matchedProductionRouteIds: [base.id],
            });
        }
        const bind = (opps: OpportunityRecord[], routes: AcquisitionRoute[]) => bindIndependentRouteClaims(canonicalId, opps, occurrences, routes, (id) => id);
        expect(bind(opportunities, [base])).toEqual([{ routeId: base.id, opportunityIds: ["opp:drop:0", "opp:drop:1"], kind: "combined_slots" }]);
        expect(bind(opportunities.slice(0, 1), [base])).toEqual([]);
        const duplicate = { ...base, id: "route:duplicate" };
        expect(bind(opportunities, [base, duplicate])).toEqual([]); // The ledger cannot hide the second exact candidate.
    });

    it.each([
        { offer: "rarity tier", amount: 20_000, hotfix: false, details: true, passes: true },
        { offer: "wrong tier", amount: 30_000, hotfix: false, details: true, passes: false },
        { offer: "corrected price", amount: 10_000, hotfix: true, details: true, passes: true },
        { offer: "overridden tier", amount: 20_000, hotfix: true, details: true, passes: false },
        { offer: "vague lead", amount: 20_000, hotfix: false, details: false, passes: false },
    ])("checks the $offer against only applicable Iron Wake price evidence", ({ amount, hotfix, details, passes }) => {
        const bundle = buildCleanBaselineBundle();
        const receipt = bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] as ReauditReceiptRecord;
        const modName = hotfix ? "Flawed Antitoxin" : "Flawed Shotgun Savvy";
        receipt.displayName = receipt.passA.exactEntity.displayName = modName;
        const claim = receipt.claims[0]!;
        for (const record of receipt.providerChecks) {
            if (!record.exactEntityMatched) continue;
            record.matchedEntityName = modName;
            record.excerpt = record.excerpt.replace(/Magnetic Might/g, modName);
        }
        const priceRecord = makeEvidence({ evidenceId: "ev:iron-wake", provider: "warframe_wiki", matchedEntityName: modName,
            url: "https://wiki.warframe.com/w/Flawed_Mods", permanentUrl: "https://wiki.warframe.com/w/Flawed_Mods?oldid=2794394",
            locator: details ? "Flawed Mods#Details" : "Flawed Mods#Lead",
            excerpt: details ? `${modName} (Mod); Rarity = "Uncommon" | ${IRON_WAKE_DETAILS}` : `${modName} can be bought at Iron Wake for a few thousand Credits.` });
        receipt.providerChecks.push(priceRecord);
        claim.evidenceIds.push(priceRecord.evidenceId);
        if (hotfix) {
            const correction = makeEvidence({ evidenceId: "ev:hotfix", provider: "de_patch_notes", matchedEntityName: modName,
                url: "https://www.warframe.com/en/patch-notes/pc/34-0-1", excerpt: ANTITOXIN_HOTFIX });
            receipt.providerChecks.push(correction);
            claim.evidenceIds.push(correction.evidenceId);
        }
        Object.assign(claim, { methodKind: "vendor_purchase", sourceId: REAUDIT_SOURCE_IDS.VENDOR_IRON_WAKE_SURPLUS,
            sourceName: "Iron Wake", costs: [{ currency: "Credits", amount }] });
        bundle.shippedByCanonicalId[MAGNETIC_MIGHT_ID]!.claims[0] = structuredClone(claim);
        bundle.receiptsByCanonicalId[MAGNETIC_MIGHT_ID] = signReceipt(receipt);
        const result = validateReauditBundle(bundle);
        if (passes) expect(result.failures).toEqual([]);
        else expectFailure(result.failures, { code: "evidence_excerpt_omits_material_value", claimId: claim.claimId });
    });

    function preparePassBFixture(
        dir: string,
        canonicalIds: readonly string[],
        acquisitionRoutes: readonly AcquisitionRoute[] = [],
        occurrences: readonly IndependentOpportunityOccurrence[] = [],
        fixture: {
            canonicalEntries?: readonly Pick<CanonicalEntryRecord, "canonicalId" | "gamePath" | "scopeDecision" | "redirectTargetId">[];
            dispositions?: Record<string, ItemAcquisitionDisposition>;
        } = {},
    ) {
        const write = (relative: string, bytes: Buffer | string) => {
            const file = path.join(dir, relative);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, bytes);
        };
        const digest = (bytes: Buffer | string) => crypto.createHash("sha256").update(bytes).digest("hex");
        const gzip = (relative: string, data: unknown) => {
            const json = JSON.stringify(data);
            const bytes = zlib.gzipSync(json);
            write(relative, bytes);
            return { sha256: digest(bytes), uncompressedSha256: digest(json) };
        };
        const cache = ".cache/online-acquisition-corpus";
        const deHtml = "<html><body>No fixture drop rows.</body></html>";
        const deDropTablesSha256 = digest(deHtml);
        const deDropTablesPublishedDate = "16 December, 2026";
        const warframeWikiUniverseSha256 = "a".repeat(64);
        const fandomWikiUniverseSha256 = "b".repeat(64);
        write(`${cache}/de_official/droptables.raw.html.gz`, zlib.gzipSync(deHtml));
        write(`${cache}/de_official/manifest.v1.json`, JSON.stringify({ dropTables: { sha256: deDropTablesSha256, publishedDateHeader: deDropTablesPublishedDate } }));
        write(`${cache}/warframe_wiki/manifest.v1.json`, JSON.stringify({ ns0UniverseSha256: warframeWikiUniverseSha256 }));
        write(`${cache}/fandom_wiki/manifest.v1.json`, JSON.stringify({ ns0UniverseSha256: fandomWikiUniverseSha256 }));
        const corpusDir = path.join(dir, cache);
        write("scripts/data/acquisition-verification-corpus-lock.v1.json", JSON.stringify(computeCorpusMerkleRoot(corpusDir)));

        const verification = "scripts/data/acquisition-verification";
        const reaudit = "scripts/data/acquisition-reaudit";
        const publicExportPlus = "b".repeat(40);
        write("external/warframe-public-export-plus/raw/.last-sync.json", JSON.stringify({ sourceCommitSha: publicExportPlus }));
        const canonicalInventorySha256 = gzip(`${verification}/canonical-entry-inventory.v1.json.gz`, {
            canonicalEntries: fixture.canonicalEntries ?? canonicalIds.map((canonicalId) => ({ canonicalId })), aliases: {}, upstreamCommits: { publicExportPlus },
        }).sha256;
        const independentInventorySha256 = gzip(`${verification}/independent-sources-to-items.v1.json.gz`, { occurrences }).sha256;
        const routes = gzip("public/data/acquisition-routes.v2.auto.json.gz", { acquisitionRoutes });
        const dispositions = gzip("public/data/acquisition-dispositions.v1.auto.json.gz", { byCatalogId: fixture.dispositions ?? {} });
        write("src/data/_generated/acquisition-asset-manifest.v1.auto.json", JSON.stringify({ assets: { routes, dispositions } }));
        const upstream = { canonicalInventorySha256, independentInventorySha256, deDropTablesSha256, warframeWikiUniverseSha256, fandomWikiUniverseSha256 };
        const inputFingerprintSha256 = digest(JSON.stringify(upstream));
        const fingerprints = { ...upstream, deDropTablesPublishedDate, productionRoutesSha256: routes.sha256,
            productionDispositionsSha256: dispositions.sha256, productionDispositionsUncompressedSha256: dispositions.uncompressedSha256 };
        return { write, gzip, corpusDir, verification, reaudit, inputFingerprintSha256, fingerprints };
    }

    it("rejects a self-consistent fingerprinted bucket that substitutes a held route input", () => {
        const repoRoot = fs.mkdtempSync(fileURLToPath(new URL("./.reaudit-bucket-", import.meta.url)));
        try {
            const write = (relative: string, bytes: string | Buffer) => {
                const target = path.join(repoRoot, relative);
                fs.mkdirSync(path.dirname(target), { recursive: true });
                fs.writeFileSync(target, bytes);
            };
            const publish = (stem: string, raw: string): AcquisitionAssetDescriptor => {
                const compressed = zlib.gzipSync(raw);
                const sha256 = crypto.createHash("sha256").update(compressed).digest("hex");
                const uncompressedSha256 = crypto.createHash("sha256").update(raw).digest("hex");
                const target = `${ACQUISITION_FINGERPRINT_DIR}/${stem}.${sha256.slice(0, 12)}.json.gz`;
                write(`public/${target}`, compressed);
                return { path: target, sha256, uncompressedSha256, bytes: compressed.length };
            };
            const route = makeReviewRoute({ sourceId: "data:quest/the-hex", sourceKind: "quest", availability: "available" });
            const heldPath = "/Lotus/Types/Items/SongItems/DeadlockLoginSongItem";
            const bucket = acquisitionBucketForId(route.rewardItemId);
            const key = String(bucket).padStart(3, "0");
            const clean = { schemaVersion: 1, bucket, routes: [route] };
            const cleanJson = JSON.stringify(clean);
            const legacy = `public/${acquisitionBucketPath(bucket)}`;
            write(legacy, zlib.gzipSync(cleanJson));
            const dispositions = publish("dispositions", JSON.stringify({ byCatalogId: {} }));
            const routes = publish("routes", JSON.stringify({ acquisitionRoutes: [] }));
            const quarantine = publish("quarantine", JSON.stringify({ totalQuarantined: 0 }));
            const writeManifest = (asset: AcquisitionAssetDescriptor) => {
                const version = crypto.createHash("sha256");
                for (const descriptor of [dispositions, routes, quarantine, asset]) {
                    version.update(descriptor.sha256).update(descriptor.uncompressedSha256);
                }
                write("src/data/_generated/acquisition-asset-manifest.v1.auto.json", JSON.stringify({
                    schemaVersion: 1, manifestVersion: version.digest("hex").slice(0, 16),
                    assets: { dispositions, routes, quarantine, buckets: { [key]: asset }, currencyRewards: {} },
                }));
            };
            const index = () => buildCanonicalHoldSurfaceIndex({
                repoRoot, routes: [], dispositionsById: {},
                consumerMembership: { playable: new Set(), goals: new Set(), optimizer: new Set() },
            });
            writeManifest(publish(`buckets/${key}`, cleanJson));
            const cleanIndex = index();
            expect(cleanIndex.routedIds.has(route.rewardItemId.slice("mods:".length))).toBe(true);
            expect(cleanIndex.routedIds.has(heldPath)).toBe(false);

            const substituted = JSON.stringify({ ...clean, routes: [{ ...route, inputDisposition: "known",
                inputs: [{ itemId: `items:/Lotus/StoreItems/${heldPath.slice("/Lotus/".length)}`, count: 1 }] }] });
            writeManifest(publish(`buckets/${key}`, substituted));
            expect(index).toThrow(/does not match its audited source/);

            write(legacy, zlib.gzipSync(substituted));
            expect(index().routedIds.has(heldPath)).toBe(true);
        } finally {
            fs.rmSync(repoRoot, { recursive: true, force: true });
        }
    });
    it("rejects a delivery recipe's direct route and Codex goal even when the shipped redirect is correct", () => {
        const gamePath = "/Lotus/Types/Recipes/Weapons/CrpBigSlashBlueprint";
        const resultPath = "/Lotus/Weapons/Tenno/Melee/Swords/CrpBigSlash/CrpBigSlash";
        const canonicalId = `items:${gamePath}`;
        const redirectTargetId = `items:${resultPath}`;
        const unsupportedPath = "/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGrnBowBlueprint";
        const unsupportedId = `items:${unsupportedPath}`;
        const unsupportedTargetId = "items:/Lotus/Weapons/Grineer/Bows/GrnBow/GrnBowWeapon";
        const canonicalEntries = [
            { canonicalId, gamePath, scopeDecision: "redirected_wrapper" as const, redirectTargetId },
            { canonicalId: unsupportedId, gamePath: unsupportedPath, scopeDecision: "redirected_wrapper" as const, redirectTargetId: unsupportedTargetId },
        ];
        const route = makeReviewRoute({ id: "route:fixture/wrapper-payout", sourceId: "data:vendor/ergo-glast",
            sourceKind: "vendor", availability: "available", rewardItemId: canonicalId });
        const dir = fs.mkdtempSync(fileURLToPath(new URL("./.reaudit-delivery-", import.meta.url)));
        try {
            const { write, gzip, corpusDir, verification, reaudit, inputFingerprintSha256, fingerprints } =
                preparePassBFixture(dir, [canonicalId, unsupportedId], [route], [], { canonicalEntries,
                    dispositions: Object.fromEntries(canonicalEntries.map(entry => [entry.canonicalId, { status: "wrapper-redirect" as const,
                        redirectTargetId: entry.redirectTargetId, label: "Delivery Wrapper", reason: "The key is a delivery handle.",
                        wikiUrl: "https://wiki.warframe.com/w/Ergo_Glast" }])),
                });
            const rawExport = "external/warframe-public-export-plus/raw";
            write(`${rawExport}/ExportRecipes.json`, JSON.stringify({
                [gamePath]: { resultType: resultPath, excludeFromMarket: true, num: 1, ingredients: [] },
                [unsupportedPath]: { resultType: resultPath, excludeFromMarket: true, num: 1, ingredients: [] },
            }, null, 4));
            write(`${rawExport}/ExportWeapons.json`, JSON.stringify({ [resultPath]: { name: "Tenet Exec" },
                [unsupportedTargetId.slice("items:".length)]: { name: "Kuva Bramma" } }, null, 4));
            gzip("public/data/codex-index.v1.auto.json.gz", { entries: [{ cid: canonicalId, goalEligible: true, ownMode: "stock_balance" }] });
            gzip(`${verification}/opportunities.v1.json.gz`, { count: 0, fingerprints, opportunities: [] });
            const fixture = buildCleanBaselineBundle().receiptsByCanonicalId[MAGNETIC_MIGHT_ID]!.passA;
            const findings = canonicalEntries.map((entry, i) => {
                const displayName = i === 0 ? "Tenet Exec Blueprint (Delivery Wrapper)" : "Kuva Bramma Blueprint (Delivery Wrapper)";
                const sourceChecks = Object.fromEntries((["de_official", "warframe_wiki", "fandom_wiki"] as const).map(provider => {
                    const check = makeEvidence({ provider, evidenceId: `ev:${provider}:${entry.canonicalId}`, evidenceRole: "outside_scope",
                        exactEntityMatched: false, matchedEntityName: null, excerpt: "This provider does not list a separate reward for the fixture recipe." });
                    return [provider, { ...check, checkId: check.evidenceId, sourceRevision: check.revision,
                        sha256: check.contentSha256, extractedFacts: [], searchedLabels: [displayName] }];
                }));
                return { canonicalId: entry.canonicalId, gamePath: entry.gamePath, displayName, entityKind: "item", category: "wrappers",
                    variant: "standard", rawIds: [entry.canonicalId], aliases: [], verifiedTradable: true, sourceChecks,
                    queueState: "pass_a_researched", independentOpportunityIds: [], routeCrosswalk: [],
                    passA: { ...fixture, rawIds: [entry.canonicalId], aliases: [], expectedClaimIds: [], inclusionDecision: "redirected_wrapper",
                        exactEntity: { canonicalId: entry.canonicalId, displayName, entityKind: "item", rewardForm: "other", variant: "standard" } },
                };
            });
            gzip(`${reaudit}/pass-a-findings.v2.json.gz`, { schemaVersion: 2, count: findings.length, fingerprints,
                researcherId: fixture.researcherId, inputFingerprintSha256, findings });

            const result = runIndependentPassBReview({ repoRoot: dir, corpusDir });
            const [leaked, unresolved] = result.receipts;
            expect(leaked?.passA.releaseStatus).toBe("internal_engine_record");
            expect(leaked?.claims).toEqual([]);
            expect(leaked?.passB.verdict).toBe("disputed");
            expectFailure(result.validationFailures, { code: "unreleased_item_has_active_route", canonicalId, claimId: `claim:${route.id}` });
            expect(result.validationFailures.find(failure => failure.code === "unreleased_item_in_shipped_surface" && failure.canonicalId === canonicalId)?.message)
                .toMatch(/shippedPlayableIds, shippedGoalEligibleIds/);
            expect(unresolved?.passA.releaseStatus).toBe("unresolved_release");
            expect(unresolved?.passA.firstDistribution.evidenceIds).toEqual([]);
            expect(unresolved?.passB.verdict).toBe("disputed");
            expect(result.report.unresolvedCanonicalIds).toContain(unsupportedId);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it("replays an exact independent binding but never overwrites approved files on filtered, stale, or ambiguous runs", () => {
        expect(parsePassBCliArgs(["--check"], "/repo").checkOnly).toBe(true);
        expect(() => parsePassBCliArgs(["--force"], "/repo")).toThrow(/Unknown CLI argument/);
        const dir = fs.mkdtempSync(fileURLToPath(new URL("./.reaudit-passb-", import.meta.url)));
        try {
            const canonicalId = MAGNETIC_MIGHT_ID;
            const proof = {
                url: "https://wiki.warframe.com/w/The_Hex?oldid=1234", revision: 1234, sha256: "e".repeat(64),
                locator: "The Hex#Rewards", excerpt: "Magnetic Might is awarded on completion of The Hex.",
            };
            const route = makeReviewRoute({ sourceId: "data:quest/the-hex", sourceKind: "quest", availability: "available",
                repeatability: "one-time", evidence: [{ source: "warframe-wiki", confidence: "verified", dataset: "Warframe Wiki: The Hex",
                    sourceUrl: proof.url, sourceRevision: `revid:${proof.revision}`, recordKey: proof.sha256, locator: proof.locator, field: proof.excerpt }],
            });
            const occurrenceId = "quest:hex:0";
            const opportunityId = `opp:${occurrenceId}`;
            const occurrence: IndependentOpportunityOccurrence = { occurrenceId, dataset: "wiki_primary_mechanics", sourceId: route.sourceId,
                section: "QuestRewards", rawSection: "QuestRewards", rowIndex: 0, canonicalId, candidateIds: [canonicalId],
                rawReward: "Magnetic Might", resolutionNote: "Exact quest reward", resolutionStatus: "resolved_exact",
                parsed: { quantity: 1, baseLabel: "Magnetic Might" }, poolKey: "quest:hex", slotIndex: 0, slotCount: 1,
                chance: 1, chanceSemantics: "deterministic", costs: [], primarySources: [proof] };
            const { write, gzip, corpusDir, verification, reaudit, inputFingerprintSha256, fingerprints: currentFingerprints } =
                preparePassBFixture(dir, [canonicalId], [route], [occurrence]);
            const fixture = buildCleanBaselineBundle().receiptsByCanonicalId[canonicalId] as ReauditReceiptRecord;
            const sourceChecks = Object.fromEntries(fixture.providerChecks.filter(({ provider }) => provider !== "de_patch_notes").map((e) => [e.provider, {
                ...e, checkId: e.evidenceId, entryId: canonicalId, sourceRevision: e.revision, sha256: e.contentSha256,
                locator: e.locator, extractedFacts: [{ summary: e.excerpt }], searchedLabels: e.queryTerms, derivedFromProduction: false,
            }]));
            const run = (routeIds: string[], productionRoutesSha256 = currentFingerprints.productionRoutesSha256, entryIdFilter?: ReadonlySet<string>, dataset = occurrence.dataset) => {
                const fingerprints = { ...currentFingerprints, productionRoutesSha256 };
                gzip(`${verification}/opportunities.v1.json.gz`, { count: 1, fingerprints, opportunities: [{
                    opportunityId, entryId: canonicalId, dataset, sourceId: occurrence.sourceId, context: occurrence,
                    availability: "current", prerequisites: [], derivedFromProduction: false, matchedProductionRouteIds: routeIds,
                }] });
                gzip(`${reaudit}/pass-a-findings.v2.json.gz`, { schemaVersion: 2, count: 1, fingerprints,
                    researcherId: fixture.passA.researcherId, inputFingerprintSha256, findings: [{ ...fixture,
                        gamePath: canonicalId.slice("mods:".length), sourceChecks, queueState: "pass_a_researched",
                        independentOpportunityIds: [opportunityId],
                        routeCrosswalk: [{ routeId: route.id, opportunityIds: [opportunityId], kind: "single" }],
                        passA: { ...fixture.passA, expectedClaimIds: [opportunityId] },
                    }],
                });
                return runIndependentPassBReview({ repoRoot: dir, corpusDir, writeFiles: true, entryIdFilter });
            };
            const acceptedPaths = [`${reaudit}/receipts.v2.json.gz`, `${reaudit}/reaudit-report.v2.json`,
                `${verification}/entries.v1.json.gz`, "src/dev/acquisitionVerificationSummary.dev.json"];
            for (const file of acceptedPaths) write(file, `accepted:${file}`);

            const filtered = run([route.id], currentFingerprints.productionRoutesSha256, new Set([canonicalId]));
            expect(filtered.validationFailures).toEqual([]);
            expect(filtered.receipts[0]?.passA.expectedClaimIds).toEqual([opportunityId]);
            expect(filtered.publishedFiles).toBe(false);
            const stale = run([route.id], "f".repeat(64));
            expectFailure(stale.validationFailures, { code: "artifact_sha256_mismatch", canonicalId: null });
            expect(stale.publishedFiles).toBe(false);
            const ambiguous = run([route.id, "route:ambiguous"]);
            expectFailure(ambiguous.validationFailures, { code: "pass_a_opportunity_unmapped", canonicalId, claimId: opportunityId });
            expect(ambiguous.receipts[0]?.passA.expectedClaimIds).toEqual([opportunityId]);
            expect(ambiguous.report.verdictCounts.disputed).toBe(1);
            expect(ambiguous.publishedFiles).toBe(false);
            const misclassified = run([route.id], currentFingerprints.productionRoutesSha256, undefined, "public_export_recipes");
            expectFailure(misclassified.validationFailures, { code: "pass_a_opportunity_unmapped", canonicalId, claimId: opportunityId });
            expect(misclassified.publishedFiles).toBe(false);
            for (const file of acceptedPaths) expect(fs.readFileSync(path.join(dir, file), "utf8")).toBe(`accepted:${file}`);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it("replays the pinned Mars Salvage range through the ledger and Pass B", () => {
        const corpusDir = path.join(REPO_ROOT, ".cache/online-acquisition-corpus");
        const corpus = new OnlineAcquisitionCorpus(corpusDir);
        const readFromRepo = <T,>(relative: string): T => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(REPO_ROOT, relative))).toString("utf8"));
        const official = readFromRepo<{ sha256: string; rows: OfficialRow[] }>("scripts/data/official-drop-rows.current.v1.json.gz");
        const resolver = createCatalogResolverContext({
            catalog: FULL_CATALOG, dict: {}, exportRecipes: {}, exportBoosterPacks: {},
            exportCustoms: {}, exportFlavour: {}, publicExportItemMaps: [], namedMods: new Map(),
        });
        const canonicalId = "items:/Lotus/Types/Items/MiscItems/Salvage";
        const sourceId = "data:resourcebyavatar/arid-lancer";
        const routeId = "route:regional-enemy-resource/734fc697c2f3f438b47d1f93";
        const occurrence = enumerateIndependentRegionalEnemyResourceOccurrences({
            corpus, officialRows: official.rows, officialSha256: official.sha256, resolver,
        }).find((row) => row.sourceId === sourceId && row.canonicalId === canonicalId)!;
        const routePath = "public/data/acquisition-routes.v2.auto.json.gz";
        const route = readFromRepo<{ acquisitionRoutes: AcquisitionRoute[] }>(routePath)
            .acquisitionRoutes.find((candidate) => candidate.id === routeId)!;
        const canonicalPath = "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz";
        const { canonicalEntries, upstreamCommits } = readFromRepo<CanonicalAcquisitionScopeInventory>(canonicalPath);

        const dir = fs.mkdtempSync(fileURLToPath(new URL("./.reaudit-regional-range-", import.meta.url)));
        try {
            const write = (relative: string, bytes: Buffer | string) => {
                const file = path.join(dir, relative);
                fs.mkdirSync(path.dirname(file), { recursive: true });
                fs.writeFileSync(file, bytes);
            };
            const digest = (bytes: Buffer | string) => crypto.createHash("sha256").update(bytes).digest("hex");
            const gzip = (relative: string, data: unknown) => {
                const json = JSON.stringify(data);
                const bytes = zlib.gzipSync(json);
                write(relative, bytes);
                return { sha256: digest(bytes), uncompressedSha256: digest(json) };
            };
            // Stage just this payout and its candidate; both passes read the unmodified pinned corpus.
            for (const relative of [
                "scripts/data/acquisition-verification-corpus-lock.v1.json",
                "external/warframe-public-export-plus/raw/.last-sync.json",
                "external/warframe-public-export-plus/raw/dict.en.json",
                "external/warframe-public-export-plus/raw/ExportResources.json",
            ]) write(relative, fs.readFileSync(path.join(REPO_ROOT, relative)));
            gzip(canonicalPath, {
                canonicalEntries: canonicalEntries.filter((entry) => entry.canonicalId === canonicalId),
                aliases: {}, excludedInternal: [], upstreamCommits,
            });
            gzip("scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz", { occurrences: [occurrence] });
            const dispositions = gzip("public/data/acquisition-dispositions.v1.auto.json.gz", { byCatalogId: {} });
            const routes = gzip(routePath, { acquisitionRoutes: [route] });
            write("src/data/_generated/acquisition-asset-manifest.v1.auto.json", JSON.stringify({ assets: { routes, dispositions } }));
            const entryIdFilter = new Set([canonicalId]);
            const opportunityId = `opp:${occurrence.occurrenceId}`;
            const ledger = buildAcquisitionVerificationLedgers({ repoRoot: dir, corpusDir, writeFiles: true, entryIdFilter });
            expect(ledger.opportunities.find((slot) => slot.opportunityId === opportunityId)).toMatchObject({
                entryId: canonicalId, sourceId, quantityMin: 75, quantityMax: 150,
                prerequisites: [{ targetId: PR.JUNCTION_EARTH_MARS }],
            });

            const passB = runIndependentPassBReview({ repoRoot: dir, corpusDir, entryIdFilter });
            const claimId = `claim:${routeId}`;
            const receipt = passB.receipts.find((entry) => entry.canonicalId === canonicalId)!;
            expect(receipt.passA.expectedClaimIds).toContain(opportunityId);
            expect(receipt.claims.find((claim) => claim.claimId === claimId)).toMatchObject({ quantityMin: 75, quantityMax: 150 });
            expect(passB.validationFailures.filter((failure) => failure.claimId === claimId || failure.claimId === opportunityId)).toEqual([]);
            expect(passB.validationFailures.filter((failure) => failure.code === "stale_upstream_snapshot_fingerprint"
                || failure.code === "artifact_sha256_mismatch")).toEqual([]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }, 15_000);

    it("binds only exact primary challenge release records and disputes stale or historical-only active claims", () => {
        const prefix = "/Lotus/Types/Challenges/";
        const rows = [
            { key: "Craft1Item", name: "Weaponsmith", objective: "Build an item in the Foundry.", role: "supports_release" },
            { key: "DarkSectors", name: "Dark Sectors", objective: "Complete 5 Dark Sector missions", role: "supports_release" },
            { key: "BountyHunter", name: "Bounty Hunter", objective: "Complete 6 Bounties within 60 minutes while in Orb Vallis.", role: "supports_release" },
            { key: "MoneyCantBuyHappiness", name: "Money Can't Buy Happiness", objective: "Reach top standing with Solaris United.", role: "supports_release" },
            { key: "BurnInfestedPod", name: "Kill It With Fire", objective: "Burn 100 Infested pods.", role: "historical_only" },
            { key: "ChainsOfHarrow", name: "Chains of Harrow", objective: "Complete Quest: Chains of Harrow", role: "historical_only" },
            { key: "DedicationToTheCause", name: "Dedication to the Cause", objective: "Reach the highest rank of any Syndicate", role: "historical_only" },
            { key: "GunningForPromotion", name: "Gunning For Promotion", objective: "Complete 10 Syndicate missions", role: null },
            { key: "Seasons/Weekly/SeasonWeeklyOrbVallisBounties", name: "Bounty Hunter", objective: "Complete 6 Bounties within 60 minutes while in Orb Vallis.", role: null },
        ] as const;
        const canonicalIds = rows.map(({ key }) => `challenge:${prefix}${key}`);
        const dir = fs.mkdtempSync(fileURLToPath(new URL("./.reaudit-challenge-", import.meta.url)));
        try {
            const { write, gzip, corpusDir, verification, reaudit, inputFingerprintSha256, fingerprints } = preparePassBFixture(dir, canonicalIds);
            const fixture = buildCleanBaselineBundle().receiptsByCanonicalId[MAGNETIC_MIGHT_ID]!.passA;
            const dictionary: Record<string, string> = {};
            const exported = Object.fromEntries(rows.map(({ key, name, objective }) => {
                const nameKey = `/Lotus/Language/Challenges/${key}_Name`;
                const objectiveKey = `/Lotus/Language/Challenges/${key}_Description`;
                dictionary[nameKey] = name;
                dictionary[objectiveKey] = objective;
                return [key, { uniqueName: `${prefix}${key}`, name: nameKey, description: objectiveKey }];
            }));
            write("external/browse-wf/challenges.json", JSON.stringify(exported));
            const dictPath = "external/warframe-public-export-plus/raw/dict.en.json";
            write(dictPath, JSON.stringify(dictionary));
            gzip(`${verification}/opportunities.v1.json.gz`, { count: 0, fingerprints, opportunities: [] });
            const findings = rows.map(({ key, name: displayName, role }, i) => {
                const canonicalId = canonicalIds[i]!;
                const wrongReleaseId = `ev:wiki-title-only:${key}`;
                const hasTitleOnlyMatch = role !== null || key.startsWith("Seasons/");
                const sourceChecks = Object.fromEntries((["de_official", "warframe_wiki", "fandom_wiki"] as const).map((provider) => {
                    // A title-only match contradicted by the exact export objective must not be reused.
                    const wikiTitleOnly = provider === "warframe_wiki" && hasTitleOnlyMatch;
                    const check = makeEvidence({ provider, evidenceId: wikiTitleOnly ? wrongReleaseId : `ev:${provider}:${key}`,
                        exactEntityMatched: wikiTitleOnly, matchedEntityName: wikiTitleOnly ? displayName : null,
                        evidenceRole: wikiTitleOnly ? "supports_acquisition" : "no_matching_record",
                        excerpt: wikiTitleOnly ? `${displayName} appears in the article.` : `No record matched ${displayName}.` });
                    return [provider, { ...check, checkId: check.evidenceId, entryId: canonicalId, sourceRevision: check.revision,
                        sha256: check.contentSha256, extractedFacts: [{ summary: check.excerpt }], searchedLabels: [displayName],
                        derivedFromProduction: false }];
                }));
                return { canonicalId, gamePath: `${prefix}${key}`, displayName, entityKind: "challenge", category: "Challenges",
                    variant: "standard", rawIds: [canonicalId], aliases: [], verifiedTradable: false,
                    sourceChecks, queueState: "pass_a_researched", independentOpportunityIds: [], routeCrosswalk: [],
                    passA: { ...fixture, rawIds: [canonicalId], aliases: [], expectedClaimIds: [],
                        exactEntity: { canonicalId, displayName, entityKind: "challenge", rewardForm: "other", variant: "standard" },
                        firstDistribution: { ...fixture.firstDistribution, updateName: hasTitleOnlyMatch ? "16" : null,
                            evidenceIds: hasTitleOnlyMatch ? [wrongReleaseId] : [] },
                    },
                };
            });
            gzip(`${reaudit}/pass-a-findings.v2.json.gz`, { schemaVersion: 2, count: findings.length, fingerprints,
                researcherId: fixture.researcherId, inputFingerprintSha256, findings });

            const result = runIndependentPassBReview({ repoRoot: dir, corpusDir });
            for (const [i, { role }] of rows.entries()) {
                const receipt = result.receipts[i]!;
                const evidence = receipt.providerChecks.filter((record) => receipt.passA.firstDistribution.evidenceIds.includes(record.evidenceId));
                expect(receipt.passA.firstDistribution.updateName).toBeNull();
                if (role === null) {
                    expect(evidence).toEqual([]);
                    expectFailure(result.validationFailures, { code: "missing_affirmative_release_evidence", canonicalId: canonicalIds[i] });
                } else {
                    expect(evidence).toContainEqual(expect.objectContaining({ evidenceRole: role, matchedEntityName: rows[i]!.name }));
                    expect(evidence.every((record) => record.provider === "corroborating" || record.provider === "de_official" || record.provider === "de_patch_notes")).toBe(true);
                    expect(result.validationFailures.some((failure) => failure.canonicalId === canonicalIds[i]
                        && failure.code === "missing_affirmative_release_evidence")).toBe(false);
                }
                expect(receipt.passB.verdict).toBe(role === "supports_release" ? "confirmed" : "disputed");
            }

            dictionary[exported.DarkSectors!.description] = "Complete 5 missions for a Clan contesting a Dark Sector.";
            write(dictPath, JSON.stringify(dictionary));
            const stale = runIndependentPassBReview({ repoRoot: dir, corpusDir, entryIdFilter: new Set([canonicalIds[1]!]) });
            expectFailure(stale.validationFailures, { code: "missing_affirmative_release_evidence", canonicalId: canonicalIds[1] });
            expect(stale.receipts[0]?.passA.firstDistribution.evidenceIds).toEqual([]);
            expect(stale.receipts[0]?.passB.verdict).toBe("disputed");
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it("rejects shared parser omissions against the locked raw Fornax table", () => {
        const html = `<h3 id="tauRewards">Tau Fornax Bounty Rewards:</h3><table>
            <tr><th colspan="3">Level  55 - 60 Tau Fornax Docks Bounty</th></tr>
            <tr><td class="pad-cell"></td><th colspan="2">Final stage</th></tr>
            <tr><td></td><td>1500 Endo</td><td>Uncommon (21.05%)</td></tr>
            <tr><td></td><td>10X Universal Amniotika</td><td>Uncommon (21.05%)</td></tr>
            <tr class="blank-row"><td class="blank-row" colspan="3"></td></tr>
            <tr><th colspan="3">Level  65 - 70 Tau Fornax Docks Bounty</th></tr>
            <tr><td class="pad-cell"></td><th colspan="2">Final stage</th></tr>
            <tr><td></td><td>1800 Endo</td><td>Uncommon (21.05%)</td></tr>
            <tr><td></td><td>15X Universal Amniotika</td><td>Uncommon (21.05%)</td></tr>
            <tr class="blank-row"><td class="blank-row" colspan="3"></td></tr>
            <tr><th colspan="3">Level  55 - 60 Tau Fornax Docks Bounty</th></tr>
            <tr><td class="pad-cell"></td><th colspan="2">Final stage</th></tr>
            <tr><td></td><td>270000X Chips</td><td>Very Common (100.00%)</td></tr>
            <tr class="blank-row"><td class="blank-row" colspan="3"></td></tr>
            <tr><th colspan="3">Level  55 - 60 Tau Fornax Docks Bounty</th></tr>
            <tr><td class="pad-cell"></td><th colspan="2">Final stage</th></tr>
            <tr><td></td><td>270000X Chips</td><td>Very Common (100.00%)</td></tr>
            </table><h3 id="nextSection">Next</h3>`;
        const sha = crypto.createHash("sha256").update(html).digest("hex");
        const low = "Level 55 - 60 Tau Fornax Docks Bounty", high = "Level 65 - 70 Tau Fornax Docks Bounty";
        const amniotika = "items:/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResourceUniversalAmniotika";
        const chips = "items:/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResourceChips";
        const evidence = (tier: string, index: number, payout: string) => ({
            locator: `Tau Fornax Bounty Rewards :: ${tier} :: Final stage :: row[${index}]`, excerpt: `${tier} | Final stage | ${payout}`,
        });
        const observations = [
            { canonicalId: null, row: evidence(low, 0, "1500 Endo — Uncommon (21.05%)"), tier: low },
            { canonicalId: amniotika, row: evidence(low, 1, "10X Universal Amniotika — Uncommon (21.05%)"), tier: low },
            { canonicalId: null, row: evidence(high, 0, "1800 Endo — Uncommon (21.05%)"), tier: high },
            { canonicalId: amniotika, row: evidence(high, 1, "15X Universal Amniotika — Uncommon (21.05%)"), tier: high },
            { canonicalId: chips, row: evidence(low, 0, "270000X Chips — Very Common (100.00%)"), tier: low },
            { canonicalId: chips, row: evidence(low, 0, "270000X Chips — Very Common (100.00%)"), tier: low },
        ].map(({ canonicalId, row, tier }, index) => ({ tier, canonicalId, occurrenceId: `print-${index}`,
            section: "TauFornaxBounties", dataset: "official_drop_tables", publishedRows: [row] }));
        const route = (idx: number, quantity: number, value: number): Parameters<typeof auditRawDeFornaxTableCoverage>[2][number] => {
            const { canonicalId, tier, publishedRows } = observations[idx]!;
            const { locator, excerpt } = publishedRows[0]!;
            return { rewardItemId: canonicalId!, quantityMin: quantity, quantityMax: quantity,
                chance: { kind: "known", value, semantics: "table-slot" }, context: { tableId: locator, bountyTier: tier, stageLabel: "Final stage" },
                evidence: [{ source: "official", dataset: "Digital Extremes published drop tables", locator, field: excerpt,
                    sourceRevision: `sha256:${sha}`, confidence: "verified" }] };
        };
        const routes = [route(1, 10, .2105), route(3, 15, .2105), route(4, 270000, 1)];
        const root = fs.mkdtempSync(fileURLToPath(new URL("./.reaudit-fornax-", import.meta.url)));
        const rawPath = path.join(root, ".cache/online-acquisition-corpus/de_official/droptables.raw.html.gz");
        const ledger = path.join(root, "scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz");
        const saveObservations = (rows: typeof observations) => fs.writeFileSync(ledger, zlib.gzipSync(JSON.stringify({ occurrences: rows })));
        try {
            fs.mkdirSync(path.dirname(rawPath), { recursive: true });
            fs.mkdirSync(path.dirname(ledger), { recursive: true });
            saveObservations(observations);
            expect(auditRawDeFornaxTableCoverage(root, sha, routes).map(v => v.code)).toEqual(["raw_de_fornax_missing_input"]);
            fs.writeFileSync(rawPath, zlib.gzipSync(html));
            expect(auditRawDeFornaxTableCoverage(root, sha, routes)).toEqual([]);

            // Omit one entire bounty table from both outputs, without touching the raw reference.
            saveObservations(observations.filter(row => row.tier !== high));
            expect(auditRawDeFornaxTableCoverage(root, sha, [routes[0]!, routes[2]!])).toMatchObject([0, 1].map(index => ({
                code: "raw_de_fornax_pass_a_print_count", routeOrRowId: `Tau Fornax Bounty Rewards :: ${high} :: Final stage :: row[${index}]`,
            })));

            // The two tutorial prints share a locator and one shipped route. Both observations are still required.
            saveObservations(observations.slice(0, -1));
            expect(auditRawDeFornaxTableCoverage(root, sha, routes)).toMatchObject([{
                code: "raw_de_fornax_pass_a_print_count", message: expect.stringContaining("expected 2 printed observation(s) in Pass A, got 1"),
            }]);
            saveObservations(observations);
            expect(auditRawDeFornaxTableCoverage(root, sha, [routes[0]!, { ...routes[1]!, quantityMax: 10 }, routes[2]!])).toMatchObject([{
                code: "raw_de_fornax_missing_from_shipped", entityId: amniotika,
            }]);

            const malformed = html.replace("<td>1800 Endo</td>", "<td><span>1800 Endo</span></td>");
            fs.writeFileSync(rawPath, zlib.gzipSync(malformed));
            expect(auditRawDeFornaxTableCoverage(root, sha, routes).map(v => v.code)).toEqual(["raw_de_fornax_stale_pin"]);
            const malformedSha = crypto.createHash("sha256").update(malformed).digest("hex");
            expect(auditRawDeFornaxTableCoverage(root, malformedSha, routes).map(v => v.code)).toEqual(["raw_de_fornax_parse_failure"]);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it("keeps an unresolved-release hold non-confirming and failing certification even with zero routes, dispositions, or surface leaks", () => {
        const heldPath = "/Lotus/Types/Items/SongItems/DeadlockLoginSongItem";
        const heldId = `items:${heldPath}`;
        expect(isRecordUnresolvedReleaseHold(heldId)).toBe(true);
        expect(getNonPlayableRecordInfo(heldId)).toBeNull();

        // Runtime disposition generation omits exact holds (no stale fallback disposition)
        const dispSnapshot = buildRuntimeAcquisitionDispositions({
            catalog: { [heldId]: { path: heldPath, displayName: "Deadlock Protocol Login Music", categories: ["Misc"] } },
            searchableCatalogIds: [heldId],
            remainingDispositions: [],
            routedCatalogIds: new Set(),
            recipeOutputIds: new Set(),
            vaultedRelicKeys: [],
            baroRelicKeys: [],
            marketMetaByPath: new Map(),
            exportCustomsPaths: new Set(),
            exportFlavourPaths: new Set(),
        });
        expect(dispSnapshot.byCatalogId[heldId]).toBeUndefined();

        // 1. Even a tampered receipt claiming verdict="confirmed" on an unresolved_release with 0 routes & 0 surface leaks must fail certification
        const bundle = buildCleanBaselineBundle();
        const baseReceipt = bundle.receiptsByCanonicalId[PRIMED_BLUNDERBUSS_ID]!;
        const tamperedReceipt = signReceipt({
            ...baseReceipt,
            canonicalId: heldId,
            variant: "standard",
            entityKind: "item",
            category: "Misc",
            displayName: "Deadlock Protocol Login Music",
            rawIds: [heldId],
            aliases: [],
            verifiedTradable: false,
            passA: {
                ...baseReceipt.passA,
                rawIds: [heldId],
                aliases: [],
                exactEntity: {
                    canonicalId: heldId,
                    displayName: "Deadlock Protocol Login Music",
                    entityKind: "item",
                    rewardForm: "other",
                    variant: "standard",
                },
                releaseStatus: "unresolved_release",
                inclusionDecision: "playable_collectible",
                expectedClaimIds: [],
                rejectedAlternatives: [],
                firstDistribution: {
                    date: null,
                    updateName: null,
                    methodSummary: null,
                    evidenceIds: [],
                    corroboratedByItemMention: false,
                },
            },
            passB: {
                ...baseReceipt.passB,
                verdict: "confirmed",
                discrepancyNotes: [],
            },
            providerChecks: baseReceipt.providerChecks.map((check) => ({
                ...check,
                evidenceId: `${check.evidenceId}:held`,
                evidenceRole: "no_matching_record",
                exactEntityMatched: false,
                matchedEntityName: null,
                excerpt: "No affirmative distribution or non-release record matched Deadlock Protocol Login Music.",
            })),
            claims: [],
            remainingIssue: null,
        });
        const heldBundle: ReauditValidationBundleInput = {
            ...bundle,
            expectedCanonicalIds: [...bundle.expectedCanonicalIds, heldId],
            receiptsByCanonicalId: { ...bundle.receiptsByCanonicalId, [heldId]: tamperedReceipt },
            shippedByCanonicalId: {
                ...bundle.shippedByCanonicalId,
                [heldId]: {
                    canonicalId: heldId,
                    displayName: "Deadlock Protocol Login Music",
                    entityKind: "item",
                    category: "Misc",
                    rewardForm: "other",
                    releaseStatus: "unresolved_release",
                    tradableBadge: false,
                    releaseDate: null,
                    claims: [],
                    evidenceLinks: [],
                },
            },
            // Zero leaks into any shipped consumer surface:
            shippedPlayableIds: bundle.shippedPlayableIds.filter((id) => id !== heldId),
            shippedGoalEligibleIds: bundle.shippedGoalEligibleIds.filter((id) => id !== heldId),
            shippedMarketLinkIds: bundle.shippedMarketLinkIds.filter((id) => id !== heldId),
            shippedOptimizerIds: bundle.shippedOptimizerIds.filter((id) => id !== heldId),
            artifactManifest: {
                ...bundle.artifactManifest,
                reportedAggregateCount: bundle.expectedCanonicalIds.length + 1,
                aggregateCanonicalIds: [...bundle.artifactManifest.aggregateCanonicalIds, heldId],
            },
        };
        const validated = validateReauditBundle(heldBundle);
        expect(validated.passed).toBe(false);
        expectFailure(validated.failures, { code: "missing_affirmative_release_evidence", canonicalId: heldId });
        expect(validated.failures.some((f) => f.canonicalId === heldId && f.code === "unreleased_item_in_shipped_surface")).toBe(false);

        // 2. End-to-end runIndependentPassBReview: held unresolved_release fails strict certification WITHOUT reopening an unrelated confirmed sibling
        const siblingPath = "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityEfficiencyModExpert";
        const siblingId = `mods:${siblingPath}`;
        const trackName = "Deadlock Protocol Login Music";
        const trackIdentity = { canonicalId: heldId, gamePath: heldPath, displayName: trackName, scopeDecision: "acquisition_bearing" as const };
        const dir = fs.mkdtempSync(fileURLToPath(new URL("./.reaudit-held-", import.meta.url)));
        try {
            const { write, gzip, corpusDir, verification, reaudit, inputFingerprintSha256, fingerprints } = preparePassBFixture(
                dir,
                [heldId, siblingId],
                [],
                [],
                {
                    canonicalEntries: [trackIdentity, { canonicalId: siblingId, gamePath: siblingPath, scopeDecision: "acquisition_bearing" }],
                    dispositions: {
                        [siblingId]: {
                            status: "unreleased",
                            label: "No Public Release Verified",
                            reason: "Never publicly released.",
                            wikiUrl: "https://wiki.warframe.com/w/Streamline?oldid=2760412#Notes",
                            evidenceLinks: [{ label: "Warframe Wiki (Streamline Notes)", url: "https://wiki.warframe.com/w/Streamline?oldid=2760412#Notes" }],
                        },
                    },
                },
            );
            const streamlineNotes = "*There is an unreleased Primed version that increases Ability Efficiency up to 55%.";
            const streamlineSha = crypto.createHash("sha256").update(streamlineNotes).digest("hex");
            gzip(".cache/online-acquisition-corpus/warframe_wiki/pages/shard-000.v1.json.gz", {
                pages: [{
                    title: "Streamline",
                    resolvedTitle: "Streamline",
                    revid: 2760412,
                    permanentUrl: "https://wiki.warframe.com/w/Streamline?oldid=2760412",
                    url: "https://wiki.warframe.com/w/Streamline",
                    retrievedAtUtc: "2026-12-22T23:43:00.000Z",
                    sha256: streamlineSha,
                    status: "ok",
                    fullAcquisitionSections: [{ heading: "Notes", locator: "Streamline#Notes", wikitext: streamlineNotes }],
                }],
            });
            gzip(".cache/online-acquisition-corpus/warframe_wiki/page-index.v1.json.gz", {
                redirectsToResolved: {},
                byNormalizedTitle: { streamline: "Streamline" },
                byResolvedTitle: {
                    Streamline: { shardFile: "shard-000.v1.json.gz", indexInShard: 0, revid: 2760412 },
                },
            });
            write("scripts/data/acquisition-verification-corpus-lock.v1.json", JSON.stringify(computeCorpusMerkleRoot(corpusDir)));
            const rawExport = "external/warframe-public-export-plus/raw";
            const primedNameKey = "/Lotus/Language/Items/PrimedWarframeModEfficiency";
            write(`${rawExport}/.last-sync.json`, JSON.stringify({
                sourceCommitSha: "b".repeat(40), syncedAt: "2026-12-22T23:43:00.000Z",
            }));
            write(`${rawExport}/ExportUpgrades.json`, JSON.stringify({
                [siblingPath]: { name: primedNameKey, codexSecret: true, tradable: false },
            }, null, 4));
            const heldNameKey = "/Lotus/Language/Items/DeadlockLoginSongName";
            const trackRow = { name: heldNameKey, codexSecret: false, tradable: false };
            write(`${rawExport}/ExportResources.json`, JSON.stringify({ [heldPath]: trackRow }, null, 4));
            write(`${rawExport}/dict.en.json`, JSON.stringify({ [primedNameKey]: "Primed Streamline", [heldNameKey]: trackName }));
            gzip(`${verification}/opportunities.v1.json.gz`, { count: 0, fingerprints, opportunities: [] });
            const makeFinding = (cid: string, gamePath: string, displayName: string, entityKind: "item" | "mod", category: string, variant: "standard" | "primed", releaseStatus: "released_active" | "unreleased_unverified", inclusionDecision: "playable_collectible" | "excluded_unreleased") => {
                const sourceChecks = Object.fromEntries((["de_official", "warframe_wiki", "fandom_wiki"] as const).map((provider) => {
                    const check = makeEvidence({
                        provider,
                        evidenceId: `ev:${provider}:${cid}`,
                        evidenceRole: "no_matching_record",
                        exactEntityMatched: false,
                        matchedEntityName: null,
                        excerpt: `No record matched ${displayName}.`,
                    });
                    return [provider, { ...check, checkId: check.evidenceId, entryId: cid, sourceRevision: check.revision, sha256: check.contentSha256, extractedFacts: [], searchedLabels: [displayName], derivedFromProduction: false }];
                }));
                return {
                    canonicalId: cid, gamePath, displayName, entityKind, category, variant,
                    rawIds: [cid], aliases: [], verifiedTradable: false, sourceChecks,
                    queueState: "pass_a_researched", independentOpportunityIds: [], routeCrosswalk: [],
                    passA: {
                        ...baseReceipt.passA,
                        rawIds: [cid], aliases: [], expectedClaimIds: [], rejectedAlternatives: [],
                        exactEntity: { canonicalId: cid, displayName, entityKind, rewardForm: entityKind === "mod" ? "mod" : "other", variant },
                        releaseStatus, inclusionDecision,
                        firstDistribution: { date: null, updateName: null, methodSummary: null, evidenceIds: [], corroboratedByItemMention: false },
                    },
                };
            };
            const findings = [
                makeFinding(heldId, heldPath, trackName, "item", "Misc", "standard", "released_active", "playable_collectible"),
                makeFinding(siblingId, siblingPath, "Primed Streamline", "mod", "Mods", "primed", "unreleased_unverified", "excluded_unreleased"),
            ];
            gzip(`${reaudit}/pass-a-findings.v2.json.gz`, {
                schemaVersion: 2, count: findings.length, fingerprints,
                researcherId: baseReceipt.passA.researcherId, inputFingerprintSha256, findings,
            });
            const passB = runIndependentPassBReview({ repoRoot: dir, corpusDir, writeFiles: true });
            const heldReceipt = passB.receipts.find((r) => r.canonicalId === heldId);
            const siblingReceipt = passB.receipts.find((r) => r.canonicalId === siblingId);
            expect(passB.validatorPassed).toBe(false);
            expect(passB.publishedFiles).toBe(false);
            expect(heldReceipt?.passA.releaseStatus).toBe("unresolved_release");
            expect(heldReceipt?.passB.verdict).toBe("reopened");
            expectFailure(passB.validationFailures, { code: "missing_affirmative_release_evidence", canonicalId: heldId });
            expect(passB.validationFailures.some((f) => f.canonicalId === heldId && f.code === "unreleased_item_in_shipped_surface")).toBe(false);
            expect(passB.validationFailures.filter((failure) => failure.canonicalId !== heldId)).toEqual([]);
            expect(siblingReceipt?.passB.verdict).toBe("confirmed");

            // 3. Under allowQuarantinedHolds, the strictly quarantined hold permits publishing while remaining honestly reopened
            const passBQuarantined = runIndependentPassBReview({ repoRoot: dir, corpusDir, writeFiles: true, allowQuarantinedHolds: true });
            expect(passBQuarantined.publishedFiles).toBe(true);
            expect(passBQuarantined.report.unresolvedCanonicalIds).toEqual([heldId]);
            expect(passBQuarantined.receipts.find((r) => r.canonicalId === heldId)?.passB.verdict).toBe("reopened");
            expect(passBQuarantined.receipts.find((r) => r.canonicalId === siblingId)?.passB.verdict).toBe("confirmed");

            const hold = passBQuarantined.receipts.find((r) => r.canonicalId === heldId)!;
            const historical = [
                makeEvidence({ evidenceId: "ev:historical-wiki", provider: "warframe_wiki", evidenceRole: "historical_only",
                    permanentUrl: "https://wiki.warframe.com/w/Deadlock_Protocol?oldid=1234", revision: "revid:1234",
                    matchedEntityName: hold.displayName, excerpt: `${hold.displayName} was distributed at the original launch.` }),
                makeEvidence({ evidenceId: "ev:historical-de", provider: "de_official", evidenceRole: "historical_only",
                    permanentUrl: "https://www.warframe.com/en/news/archived-launch",
                    matchedEntityName: hold.displayName, excerpt: `The original launch included ${hold.displayName}.` }),
            ] as const;
            const gateInput = {
                report: passBQuarantined.report, validationFailures: passBQuarantined.validationFailures, allowQuarantinedHolds: true,
                surfaceIndex: buildCanonicalHoldSurfaceIndex({ repoRoot: dir,
                    consumerMembership: { playable: new Set(), goals: new Set(), optimizer: new Set() } }),
            };
            const withHistory = (checks: readonly ProviderEvidenceRecord[]) => {
                const retained = signReceipt({ ...hold, providerChecks: [...hold.providerChecks, ...checks], passA: { ...hold.passA,
                    firstDistribution: { ...hold.passA.firstDistribution, corroboratedByItemMention: true,
                        evidenceIds: historical.map(check => check.evidenceId) },
                } });
                return evaluatePassBAcceptance({ ...gateInput,
                    receipts: passBQuarantined.receipts.map(receipt => receipt.canonicalId === heldId ? retained : receipt),
                });
            };
            expect(withHistory(historical).acceptedWithQuarantinedHolds).toBe(true);
            const [wiki, official] = historical;
            for (const mutation of [
                { evidenceRole: "supports_release" }, { exactEntityMatched: false }, { contentSha256: null },
                { permanentUrl: wiki.url }, { matchedEntityName: "Different launch track" },
                { excerpt: "The archive discusses a different launch track." },
            ] as const) {
                expect(withHistory([{ ...wiki, ...mutation }, official]).blockingReasons)
                    .toContainEqual(expect.stringContaining("only pinned historical distribution evidence"));
            }
            expect(withHistory([official]).accepted).toBe(false);

            // The catalog match appears earlier in the corroborator than the exact vendor offer.
            // Reject the weak candidate inside the search, without skipping the later payout.
            const vendorRow = `{ "${trackName}", "Item", 1500, 1 }`;
            const modules = Object.entries({
                "Module:Resources/data": `return {
    ["${trackName}"] = { Name = "${trackName}", InternalName = "${heldPath}", Introduced = "28" },
}`,
                "Module:Vendors/data": `return {
    Vendors = {
        FixtureVendor = {
            Name = "Fixture Vendor",
            Currency = "Credits",
            Offerings = {
                ${vendorRow},
            },
        },
    },
}`,
            }).map(([title, content], index) => {
                const url = `https://wiki.warframe.com/w/${title}`;
                const revid = 12345 + index;
                return { title, resolvedTitle: title, content, url, revid, permanentUrl: `${url}?oldid=${revid}`,
                    retrievedAtUtc: "2026-12-22T23:43:00.000Z", sha256: crypto.createHash("sha256").update(content).digest("hex"), status: "ok" };
            });
            gzip(".cache/online-acquisition-corpus/warframe_wiki/lua-modules.v1.json.gz", { modules });
            write("scripts/data/acquisition-verification-corpus-lock.v1.json", JSON.stringify(computeCorpusMerkleRoot(corpusDir)));
            const conflict = runIndependentPassBReview({ repoRoot: dir, corpusDir, writeFiles: true, allowQuarantinedHolds: true });
            expect(conflict.publishedFiles).toBe(false);
            const conflictReceipt = conflict.receipts.find(r => r.canonicalId === heldId)!;
            expect(conflictReceipt.passA.releaseStatus).toBe("released_active");
            expect(conflictReceipt.passB.verdict).toBe("disputed");
            expect(conflictReceipt.passB.discrepancyNotes).toContainEqual(expect.stringContaining("Declared release hold conflicts with exact evidence"));
            expect(conflictReceipt.providerChecks).toContainEqual(expect.objectContaining({
                evidenceRole: "supports_release", permanentUrl: modules[1]!.permanentUrl, contentSha256: modules[1]!.sha256,
                locator: expect.stringContaining("FixtureVendor.Offerings"), excerpt: expect.stringContaining(vendorRow),
            }));
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});
