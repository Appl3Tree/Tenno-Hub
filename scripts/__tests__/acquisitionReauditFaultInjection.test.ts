import { describe, expect, it } from "vitest";
import {
    ReauditStageCountersSchema,
    computeReauditReceiptSha256,
    type ProviderEvidenceRecord,
    type ReauditReceiptHashInput,
    type ReauditReceiptRecord,
    type ScopedAcquisitionClaim,
} from "../lib/acquisitionReauditSchema.ts";
import {
    validateReauditBundle,
    type ReauditShippedEntitySnapshot,
    type ReauditValidationBundleInput,
    type ReauditValidationFailure,
    type ReauditValidationFailureCode,
} from "../lib/validateReauditReceipts.ts";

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
