import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import {
    MANDATORY_ONLINE_PROVIDERS,
    loadWorkspaceVerificationBundle,
    verifyCanonicalAndOpportunityCompleteness,
    verifyProbabilityAndSlotSemantics,
    type AcquisitionVerificationCandidateBundle,
    type AcquisitionVerificationViolation,
    type ExpectedIndependentOpportunity,
} from "../auditCompleteAcquisitionVerification";
import { computeReauditReceiptSha256, type ReauditReceiptRecord } from "../lib/acquisitionReauditSchema";
import {
    buildCanonicalHoldSurfaceIndex,
    evaluatePassBAcceptance,
    verifyPublishedPassBArtifacts,
    type HoldSurfaceIndex,
} from "../lib/quarantinedReleaseHoldGate";
import { ETERNA, eternaEvidence } from "../lib/requiemEterna";
import type { ReauditValidationFailure } from "../lib/validateReauditReceipts";
import type { ReauditReportV2 } from "../runIndependentPassBReview";

const ITEM = "items:/Lotus/Types/Recipes/Components/InfestedBaitBallBlueprint";
const SOURCE = "data:enemydrop/deimos-juggernaut";
const HELD = "items:/Lotus/Types/Recipes/Weapons/EventSnipetronBlueprint";
const ARCHIVED_HOLD = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronBarrel";
const PRIMED_STREAMLINE = "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityEfficiencyModExpert";
const DESERT_LANCER = "scan:/Lotus/Types/Enemies/Grineer/Desert/RifleLancer";
const AT = "2026-12-22T18:00:00.000Z";

function route(overrides: Partial<AcquisitionRoute> = {}): AcquisitionRoute {
    const evidence = { source: "official", dataset: "Digital Extremes published drop tables", confidence: "verified" } as const;
    return {
        id: "route:pherliac",
        rewardItemId: ITEM,
        rewardAlias: { value: "Pherliac Pods Blueprint", scope: "exact-source", sourceDataset: evidence.dataset, rationale: "Exact exported name.", evidence },
        sourceId: SOURCE,
        sourceKind: "enemy",
        context: {},
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", semantics: "table-slot", value: 0.05 },
        inputs: [],
        costs: [],
        prerequisites: [],
        inputDisposition: "none",
        costsDisposition: "none",
        prerequisitesDisposition: "none",
        availability: "available",
        evidence: [evidence],
        ...overrides,
    };
}

function observation(opportunityId: string, overrides: Partial<ExpectedIndependentOpportunity> = {}): ExpectedIndependentOpportunity {
    return {
        opportunityId,
        canonicalId: ITEM,
        resolutionStatus: "resolved_exact",
        dataset: "official_drop_tables",
        section: "BlueprintByAvatar",
        sourceId: SOURCE,
        chance: 0.05,
        chanceSemantics: "table-slot",
        ...overrides,
    };
}

function candidate(
    independentOpportunities: ExpectedIndependentOpportunity[],
    normalizedRoutes: AcquisitionRoute[],
): AcquisitionVerificationCandidateBundle {
    return {
        canonicalEntries: [],
        entryLedger: [],
        verificationLedger: [],
        sourceCheckLedger: [],
        independentOpportunities,
        opportunityLedger: independentOpportunities.map(opp => ({
            opportunityId: `opp:${opp.opportunityId}`,
            canonicalId: opp.canonicalId,
            sourceId: opp.sourceId,
            routeId: normalizedRoutes.find(r => r.rewardItemId === opp.canonicalId)?.id,
            outcome: "accepted_current",
        })),
        decisionLedger: [],
        normalizedRoutes,
        bucketsByShard: {},
        recipesByOutput: {},
    };
}

function combinedCandidate(): AcquisitionVerificationCandidateBundle {
    const group = {
        poolKey: "pherliac-pool",
        sourceTableId: "juggernaut/pod-drops",
        slotCount: 2,
        combinedSlotChances: [0.05, 0.07],
        triggerChance: 0.05,
        chanceSemantics: "conditional-table-slot",
    } as const;
    const slots = group.combinedSlotChances.slice();
    return candidate([
        observation("official:slot-0", { ...group, combinedSlotChances: slots, slotIndex: 0 }),
        observation("official:slot-1", { ...group, combinedSlotChances: slots, slotIndex: 1, chance: 0.07 }),
    ], [route({ chance: {
        kind: "conditional", semantics: "table-slot", condition: "Blueprint table roll", value: 0.12,
        trigger: { kind: "known", semantics: "independent-roll", value: 0.05 },
    } })]);
}

function expectViolation(
    violations: AcquisitionVerificationViolation[],
    code: string,
    routeOrRowId: string,
) {
    expect(violations).toContainEqual(expect.objectContaining({ code, routeOrRowId }));
}

function expectExactRoutes(bundle: AcquisitionVerificationCandidateBundle) {
    expect(verifyCanonicalAndOpportunityCompleteness(bundle)).toEqual([]);
    expect(verifyProbabilityAndSlotSemantics(bundle)).toEqual([]);
}

describe("exact route verification", () => {
    it("accepts the exact two-slot sum and its independent corroboration in either ledger order", () => {
        const bundle = combinedCandidate();
        const corroborating = observation("wiki:published-aggregate", {
            dataset: "wiki_lua_modules", section: "EnemyDrops", poolKey: "pherliac-pool", chance: 0.12, triggerChance: 0.05,
        });
        bundle.independentOpportunities.push(corroborating);
        bundle.opportunityLedger.push({
            opportunityId: `opp:${corroborating.opportunityId}`, routeId: "route:pherliac", canonicalId: ITEM, sourceId: SOURCE, outcome: "accepted_current",
        });
        expectExactRoutes(bundle);
        bundle.independentOpportunities.reverse();
        bundle.opportunityLedger.reverse();
        expectExactRoutes(bundle);
    });

    it.each([
        ["duplicate slot index", { slotIndex: 0 }],
        ["out-of-range slot index", { slotIndex: 2 }],
        ["different slot count", { slotCount: 3 }],
        ["duplicate opportunity ID", { opportunityId: "opp:official:slot-0" }],
        ["different component chances", { combinedSlotChances: [0.07, 0.05] }],
        ["a chance that disagrees with its slot", { chance: 0.06 }],
        ["different source table", { sourceTableId: "juggernaut/other-drops" }],
        ["different chance semantics", { chanceSemantics: "independent-roll" }],
        ["different section", { section: "EnemyDrops" }],
        ["different observed trigger", { triggerChance: 0.03 }],
    ] satisfies ReadonlyArray<readonly [string, Partial<ExpectedIndependentOpportunity>]>)("rejects a group with %s", (_, changes) => {
        const bundle = combinedCandidate();
        Object.assign(bundle.independentOpportunities[1]!, changes);
        expectViolation(verifyCanonicalAndOpportunityCompleteness(bundle), "collapsed_reward_pool_slots", "pherliac-pool");
        expectViolation(verifyProbabilityAndSlotSemantics(bundle), "collapsed_reward_pool_slots", "pherliac-pool");
    });

    it("rejects a missing group member even when the remaining slot still advertises the complete sum", () => {
        const bundle = combinedCandidate();
        bundle.independentOpportunities.pop();
        bundle.opportunityLedger.pop();
        expectViolation(verifyCanonicalAndOpportunityCompleteness(bundle), "collapsed_reward_pool_slots", "pherliac-pool");
        expectViolation(verifyProbabilityAndSlotSemantics(bundle), "collapsed_reward_pool_slots", "pherliac-pool");
    });

    it("rejects a combined route mutated to another enemy source even when the ledger still points to it", () => {
        const bundle = combinedCandidate();
        bundle.normalizedRoutes[0]!.sourceId = "data:enemydrop/juggernaut-behemoth";
        expectViolation(verifyCanonicalAndOpportunityCompleteness(bundle), "missing_expected_route", "route:pherliac");
        const probabilityViolations = verifyProbabilityAndSlotSemantics(bundle);
        expectViolation(probabilityViolations, "combined_slot_source_mismatch", "route:pherliac");
        expectViolation(probabilityViolations, "collapsed_reward_pool_slots", "pherliac-pool");
    });

    it("rejects an incorrect aggregate trigger even with the exact slot sum", () => {
        const bundle = combinedCandidate();
        const chance = bundle.normalizedRoutes[0]!.chance;
        if (chance.kind !== "conditional" || chance.trigger.kind !== "known") throw new Error("Expected a conditional table fixture");
        chance.trigger.value = 0.03;
        expectViolation(verifyCanonicalAndOpportunityCompleteness(bundle), "missing_expected_route", "route:pherliac");
        expectViolation(verifyProbabilityAndSlotSemantics(bundle), "probability_trigger_mismatch", "route:pherliac");
    });

    it.each([false, true])("checks every corroborating feed with persisted opp: IDs (reversed=%s)", reverse => {
        const first = observation("official:de");
        const second = observation("wiki:current", { dataset: "wiki_lua_modules", section: "EnemyDrops" });
        const bundle = candidate([first, second], [route()]);
        if (reverse) bundle.opportunityLedger.reverse();
        expectExactRoutes(bundle);
        second.chance = 0.12;
        expect(verifyProbabilityAndSlotSemantics(bundle)).toEqual([
            expect.objectContaining({ code: "probability_value_mismatch", routeOrRowId: "route:pherliac", message: expect.stringContaining(second.opportunityId) }),
        ]);
    });

    it.each([false, true])("checks an unpublished chance even with a guaranteed corroboration (reversed=%s)", reverse => {
        const bundle = candidate([
            observation("official:unpublished", { chance: null }),
            observation("wiki:guarantee", { dataset: "wiki_lua_modules", chance: 1, chanceSemantics: "guaranteed" }),
        ], [route({ chance: { kind: "known", value: 1, semantics: "guaranteed" } })]);
        if (reverse) bundle.opportunityLedger.reverse();
        expectViolation(verifyProbabilityAndSlotSemantics(bundle), "unpublished_chance_marked_guaranteed", "route:pherliac");
    });

    it.each([false, true])("checks double-applied conditional rates in every feed (reversed=%s)", reverse => {
        const bundle = candidate([
            observation("official:doubled", { chance: 0.12, triggerChance: 0.05 }),
            observation("wiki:conditional", { dataset: "wiki_lua_modules", chance: 0.006, triggerChance: 0.05 }),
        ], [route({ chance: {
            kind: "conditional", semantics: "table-slot", condition: "Blueprint table roll", value: 0.006,
            trigger: { kind: "known", semantics: "independent-roll", value: 0.05 },
        } })]);
        if (reverse) bundle.opportunityLedger.reverse();
        expectViolation(verifyProbabilityAndSlotSemantics(bundle), "double_applied_conditional_roll", "route:pherliac");
    });

    it("accepts the exact Necraloid rank alias", () => {
        const sourceId = "data:vendor/syndicate/necraloid";
        const bundle = candidate([observation("wfcd:necraloid", { sourceId, section: "WfcdSyndicates", stage: "NecraLoid (Loid), Clearance Odima" })], [
            route({ sourceId, sourceKind: "vendor", context: { stageLabel: "Necraloid, Clearance: Odima" } }),
        ]);
        expectExactRoutes(bundle);
    });

    it.each([
        ["Steel Meridian rank", "data:vendor/syndicate/steel-meridian", "vendor", "WfcdSyndicates", "Steel Meridian, General", "Steel Meridian, Protector"],
        ["unrelated Solaris stage", "data:bounty/solaris/level-20-40-orb-vallis-bounty", "mission", "SolarisBounties", "Final Stage", "Subsequent Completions"],
        ["wrong first-time source", "data:bounty/solaris/level-40-60-profittaker-phase-3", "mission", "SolarisBounties", "Final Stage", "First Completion"],
    ] as const)("rejects an unrelated %s despite a matching ledger route ID", (_, sourceId, sourceKind, section, stage, wrongStage) => {
        const shipped = route({ sourceId, sourceKind, context: { stageLabel: stage } });
        const bundle = candidate([observation("publisher:stage", { sourceId, section, stage })], [shipped]);
        expectExactRoutes(bundle);
        shipped.context.stageLabel = wrongStage;
        expectViolation(verifyCanonicalAndOpportunityCompleteness(bundle), "slot_rotation_or_stage_mismatch", shipped.id);
    });

    it("accepts the explicitly identified Simaris Daily Tribute alias only for Simaris", () => {
        const sourceId = "data:vendor/syndicate/cephalon-simaris";
        const opp = observation("wfcd:simaris", { sourceId, section: "WfcdSyndicates", stage: "Cephalon Simaris, Unlock through Daily Tribute" });
        const shipped = route({ sourceId, sourceKind: "vendor", context: { stageLabel: "Cephalon Simaris" } });
        const bundle = candidate([opp], [shipped]);
        expectExactRoutes(bundle);
        opp.sourceId = shipped.sourceId = "data:vendor/syndicate/steel-meridian";
        expectViolation(verifyCanonicalAndOpportunityCompleteness(bundle), "slot_rotation_or_stage_mismatch", shipped.id);
    });

    it.each([
        ["data:bounty/solaris/first-completion", "First Completion"],
        ["data:bounty/solaris/level-40-60-profittaker-phase-3", "Subsequent Completions"],
    ])("accepts %s with stage %s", (sourceId, stageLabel) => {
        expectExactRoutes(candidate([observation("official:bounty", { sourceId, section: "SolarisBounties", stage: "Final Stage" })], [
            route({ sourceId, sourceKind: "mission", context: { stageLabel } }),
        ]));
    });
});

function conflictingRates(): AcquisitionVerificationCandidateBundle {
    const retained = observation("official:retained", { section: "PublishedConflictingAvatarPayouts", chance: null });
    const competing = observation("official:conflict", { triggerChance: 0.05, chance: 1, unresolvedRateOfOccurrenceId: retained.opportunityId });
    const bundle = candidate([competing, retained], [
        route({ chance: { kind: "unknown", reasonCode: "unresolved", reason: "The two published trigger rates disagree." } }),
    ]);
    bundle.opportunityLedger.shift();
    bundle.decisionLedger.push({
        decisionId: "decision:conflict", targetId: `opp:${competing.opportunityId}`, decisionKind: "disagreement_resolution",
        acceptedValue: retained.opportunityId, justification: "Preserve the exact item and source without asserting either printed rate.",
    });
    return bundle;
}

describe("conflicting-rate replacement proof", () => {
    it("accepts the declared same-item, same-source replacement with a shipped unresolved rate", () => {
        expectExactRoutes(conflictingRates());
    });

    it.each(["self-reference", "cross-item", "cross-source", "not the declared target"])("rejects a %s decision", fault => {
        const bundle = conflictingRates();
        const [competing, retained] = bundle.independentOpportunities;
        if (fault === "self-reference") {
            competing!.unresolvedRateOfOccurrenceId = competing!.opportunityId;
            bundle.decisionLedger[0]!.acceptedValue = competing!.opportunityId;
        } else if (fault === "cross-item") {
            retained!.canonicalId = HELD;
            bundle.normalizedRoutes[0]!.rewardItemId = HELD;
            bundle.opportunityLedger[0]!.canonicalId = HELD;
        } else if (fault === "cross-source") {
            retained!.sourceId = bundle.normalizedRoutes[0]!.sourceId = bundle.opportunityLedger[0]!.sourceId = "data:enemydrop/juggernaut-behemoth";
        } else {
            competing!.unresolvedRateOfOccurrenceId = "official:absent";
        }
        expectViolation(verifyCanonicalAndOpportunityCompleteness(bundle), "missing_opportunity_ledger_record", competing!.opportunityId);
    });

    it("does not waive competing rows if the retained route actually ships a known rate", () => {
        const bundle = conflictingRates();
        bundle.normalizedRoutes[0]!.chance = { kind: "known", semantics: "table-slot", value: 0.05 };
        expectViolation(verifyCanonicalAndOpportunityCompleteness(bundle), "unbound_rate_disagreement_replacement", "official:conflict");
    });
});

const EMPTY_IDS: ReadonlySet<string> = new Set();
const EMPTY_SURFACES: HoldSurfaceIndex = {
    routedIds: EMPTY_IDS, recipeIds: EMPTY_IDS, disposedIds: EMPTY_IDS, playableIds: EMPTY_IDS,
    goalIds: EMPTY_IDS, optimizerIds: EMPTY_IDS, marketIds: EMPTY_IDS, recipesSha256: null,
};
const CONSUMERS = { playable: EMPTY_IDS, goals: EMPTY_IDS, optimizer: EMPTY_IDS };
const DIGEST = "a".repeat(64);

function receipt(report: ReauditReportV2, canonicalId: string, reopened: boolean): ReauditReceiptRecord {
    const itemName = reopened ? "Held blueprint" : "Pherliac Pods Blueprint";
    const record: ReauditReceiptRecord = {
        schemaVersion: 2, canonicalId, displayName: itemName, variant: "base", entityKind: "blueprint", category: "blueprint",
        rawIds: [canonicalId], aliases: [], verifiedTradable: false,
        inputFingerprintSha256: report.fingerprints.inputFingerprintSha256, ruleVersion: report.ruleVersion,
        providerChecks: [], claims: [],
        passA: {
            researcherId: report.passAResearcherId, recordedAtUtc: AT, blindToProduction: true,
            exactEntity: { canonicalId, displayName: itemName, variant: "base", entityKind: "blueprint", rewardForm: "blueprint" },
            rawIds: [canonicalId], aliases: [], inclusionDecision: reopened ? "excluded_unreleased" : "playable_collectible",
            releaseStatus: reopened ? "unresolved_release" : "released_active",
            firstDistribution: { date: null, updateName: null, methodSummary: null, evidenceIds: [], corroboratedByItemMention: false },
            platformRestrictions: [], endOrReturnDates: { retiredDate: null, retiredUpdate: null, returnNotes: null, retirementEvidenceIds: [] },
            expectedClaimIds: [], rejectedAlternatives: [], conclusion: "The pinned rows identify the exact export record.",
        },
        passB: {
            reviewerId: report.passBReviewerId, reviewedAtUtc: AT, distinctFromResearcher: true, verdict: reopened ? "reopened" : "confirmed",
            questionsAnswered: {
                differentVariantOrItemCheck: "Reviewed the exact path.", sourceMatchesInstructionCheck: "Compared the pinned source.",
                competingRouteOrExceptionCheck: "Checked for competing routes.", playerFollowsTodayOutcomeCheck: "Checked present availability.",
                crossFieldConsistencyCheck: "Compared the source and release status.",
            },
            discrepancyNotes: [], receiptSha256: DIGEST,
        },
        beforeAfterDiff: { beforeSummary: "Not reviewed", afterSummary: "Cross-checked", changedFields: [] },
        affectedConsumers: [], remainingIssue: reopened ? "No pinned distribution for this identity." : null,
    };
    record.passB.receiptSha256 = computeReauditReceiptSha256(record);
    return record;
}

function passBFixture(holdId = HELD) {
    const failures: ReauditValidationFailure[] = [
        { code: "missing_affirmative_release_evidence", canonicalId: holdId, claimId: null, message: "No affirmative pinned release evidence." },
        { code: "pass_b_not_confirmed", canonicalId: holdId, claimId: null, message: "The exact release status remains reopened." },
    ];
    const report: ReauditReportV2 = {
        schemaVersion: 2, generatedAtUtc: AT, ruleVersion: "fixture-v2", passAResearcherId: "IndependentResearcher", passBReviewerId: "IndependentReviewer",
        priorAuditInvalidated: true, baselineCommitSha: "fixture",
        fingerprints: {
            inputFingerprintSha256: DIGEST, canonicalInventorySha256: DIGEST, passAFindingsSha256: DIGEST, corpusLockSha256: DIGEST,
            deDropTablesSha256: DIGEST, deDropTablesPublishedDate: "2026-12-22", warframeWikiUniverseSha256: DIGEST,
            fandomWikiUniverseSha256: DIGEST, productionRoutesSha256: DIGEST, productionRoutesUncompressedSha256: DIGEST,
            productionDispositionsSha256: DIGEST, productionDispositionsUncompressedSha256: DIGEST,
            publicExportCommitSha: "fixture", corpusMerkleSha256: DIGEST,
        },
        denominators: { rawRecords: 2, aliases: 0, canonicalEntities: 2, releasedCollectibles: 1, unreleasedExcluded: 0, internalExcluded: 0, methods: 0, claims: 0 },
        stageCounters: { collected: 2, parsed: 2, exactIdentityMatched: 2, claimSubstantiated: 0, independentlyChecked: 2, disputed: 0, fixed: 0, rendered: 0, visuallyInspected: 0, released: 1 },
        verdictCounts: { confirmed: 1, disputed: 0, reopened: 1 },
        invariantCounts: { unresolvedDispositionsCount: 0, bannedStatsOrOverviewSupportCitationsCount: 0, unreleasedLeakedToPlayableCodexCount: 0, unreleasedLeakedToActiveRoutesCount: 0, threeSourceSelfSignerCount: 0, exactIdentityMismatchCount: 0 },
        beforeAfterVs87132c2: { baselineCommitSha: "fixture", baselineCanonicalEntries: 2, afterCanonicalEntries: 2, baselineProductionRoutes: 0, afterProductionRoutes: 0, baselineProductionDispositions: 0, afterProductionDispositions: 0, sixteenLiveExamplesMovement: [] },
        validatorSummary: { passed: false, failureCount: 2, countsByCode: { missing_affirmative_release_evidence: 1, pass_b_not_confirmed: 1 }, failuresPreview: failures },
        disputedCanonicalIds: [], unresolvedCanonicalIds: [holdId], reopenedCanonicalIds: [holdId], exactChangeListSample: [],
    };
    return { report, receipts: [receipt(report, ITEM, false), receipt(report, holdId, true)], validationFailures: failures };
}

function writeJson(repoRoot: string, relative: string, value: unknown) {
    const file = path.join(repoRoot, relative);
    const raw = Buffer.from(JSON.stringify(value));
    const bytes = relative.endsWith(".gz") ? gzipSync(raw) : raw;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    return { sha256: createHash("sha256").update(bytes).digest("hex"), rawSha256: createHash("sha256").update(raw).digest("hex") };
}

function inTemporaryWorkspace(test: (repoRoot: string) => void) {
    const checkout = fileURLToPath(new URL("../../", import.meta.url));
    const dir = mkdtempSync(path.join(checkout, ".route-hold-test-"));
    try {
        test(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function loadPersistedRouteFixture(repoRoot: string, fixture: AcquisitionVerificationCandidateBundle) {
    const occurrences = fixture.independentOpportunities.map(opp => ({
        ...opp,
        occurrenceId: opp.opportunityId,
        rawReward: opp.rawLabel ?? "Pherliac Pods Blueprint",
        rawSection: opp.section,
        parsed: { quantity: opp.quantityMin ?? 1, ...(opp.quantityMax != null ? { quantityMax: opp.quantityMax } : {}) },
        poolKey: opp.poolKey ?? opp.section,
        slotIndex: opp.slotIndex ?? 0,
        slotCount: opp.slotCount ?? 1,
        chanceSemantics: opp.triggerChance == null ? "table_slot" : "enemy_trigger_x_conditional_slot",
        costs: opp.costs?.map(({ currencyId, amount }) => ({ kind: "item", currencyOrItemId: currencyId, amount, consumed: true })),
        availability: opp.availability === "unknown" ? "unknown" : "current",
    }));
    writeJson(repoRoot, "scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz", { occurrences });
    const opportunities = fixture.opportunityLedger.map(rec => {
        const occ = occurrences.find(o => rec.opportunityId === `opp:${o.occurrenceId}`)!;
        return {
            opportunityId: rec.opportunityId, entryId: rec.canonicalId, dataset: occ.dataset, sourceId: occ.sourceId,
            quantityMin: occ.parsed.quantity, quantityMax: occ.parsed.quantityMax ?? occ.parsed.quantity,
            context: { section: occ.section, poolKey: occ.poolKey, slotIndex: occ.slotIndex, slotCount: occ.slotCount },
            availability: occ.availability, discoveryOrigin: "sources_to_items", derivedFromProduction: false,
            matchedProductionRouteIds: [rec.routeId], evidenceRefsByField: { identity: [], sourceAndContext: [] }, prerequisites: [],
        };
    });
    return loadWorkspaceVerificationBundle(repoRoot, {
        overrideRoutes: fixture.normalizedRoutes,
        overrideLedgers: { entries: [], sourceChecks: [], opportunities, decisions: fixture.decisionLedger },
    }).bundle;
}

describe("persisted route projection", () => {
    it("preserves the declared conflicting-row replacement and replays its independently bound route", () => {
        inTemporaryWorkspace(repoRoot => {
            const fixture = conflictingRates();
            const shipped = fixture.normalizedRoutes[0]!;
            shipped.evidence = [{ ...shipped.evidence[0]!, sourceUrl: "https://www.warframe.com/droptables" }];
            const loaded = loadPersistedRouteFixture(repoRoot, fixture);
            expectExactRoutes(loaded);
            shipped.chance = { kind: "known", semantics: "table-slot", value: 0.05 };
            expectViolation(verifyCanonicalAndOpportunityCompleteness(loaded), "unbound_rate_disagreement_replacement", "official:conflict");
        });
    });

    it("rejects the printed 9.5% on Eterna when the independently verified roll is one eighth", () => {
        inTemporaryWorkspace(repoRoot => {
            const relicId = "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA";
            const khra = "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalEightMod";
            const shipped = route({
                rewardItemId: khra, sourceId: ETERNA, sourceKind: "relic", evidence: [eternaEvidence],
                rewardAlias: { value: "Khra", scope: "exact-source", sourceDataset: eternaEvidence.dataset, rationale: "Exact Requiem mod.", evidence: eternaEvidence },
                context: { baseRelicId: relicId, refinement: "unrefinable" },
                chance: { kind: "known", semantics: "table-slot", value: 1 / 8 },
                inputDisposition: "known", inputs: [{ itemId: relicId, count: 1 }],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "activity/void-fissure" }],
            });
            const occurrence = observation("official:khra", {
                canonicalId: khra, section: "Relics", sourceId: ETERNA, rawLabel: "Khra", chance: 0.095, refinement: "intact",
                costs: [{ currencyId: relicId, amount: 1 }],
            });
            const loaded = loadPersistedRouteFixture(repoRoot, candidate([occurrence], [shipped]));
            expectExactRoutes(loaded);
            shipped.chance = { kind: "known", semantics: "table-slot", value: 0.095 };
            expectViolation(verifyProbabilityAndSlotSemantics(loaded), "probability_value_mismatch", shipped.id);
        });
    });

    it("accepts a combined source alias only when the complete group replays and fails if any member proof is missing", () => {
        inTemporaryWorkspace(repoRoot => {
            const fornaxItem = "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceCommon";
            const upstreamAlias = "data:activity/fornax/gathering";
            const shippedAlias = "data:activity/tau/fornax-resources";
            const fixture = combinedCandidate();
            for (const opp of fixture.independentOpportunities) {
                opp.canonicalId = fornaxItem;
                opp.sourceId = upstreamAlias;
                opp.rawLabel = "Fornax material";
                opp.availability = "unknown";
            }
            for (const rec of fixture.opportunityLedger) {
                rec.canonicalId = fornaxItem;
                rec.sourceId = upstreamAlias;
            }
            const evidence = { source: "wfcd", dataset: "Legacy mirrored Fornax supply table", confidence: "verified" } as const;
            const shipped = fixture.normalizedRoutes[0]!;
            shipped.rewardItemId = fornaxItem;
            shipped.sourceId = shippedAlias;
            shipped.sourceKind = "mission";
            shipped.availability = "unknown";
            shipped.rewardAlias = { ...shipped.rewardAlias, value: "Fornax material", sourceDataset: evidence.dataset, evidence };
            shipped.evidence = [evidence];
            const loaded = loadPersistedRouteFixture(repoRoot, fixture);
            expectExactRoutes(loaded);

            const incompleteProofs = new Map(loaded.workspaceRouteProofs);
            incompleteProofs.delete("official:slot-1");
            const partial = { ...loaded, workspaceRouteProofs: incompleteProofs };
            expectViolation(verifyCanonicalAndOpportunityCompleteness(partial), "missing_expected_route", "route:pherliac");
            expectViolation(verifyProbabilityAndSlotSemantics(partial), "combined_slot_source_mismatch", "route:pherliac");

            loaded.normalizedRoutes[0]!.sourceId = "data:node/mercury/tolstoj";
            expectViolation(verifyCanonicalAndOpportunityCompleteness(loaded), "missing_expected_route", "route:pherliac");
            expectViolation(verifyProbabilityAndSlotSemantics(loaded), "combined_slot_source_mismatch", "route:pherliac");
        });
    });
});

function publishFixture(repoRoot: string, { report, receipts, validationFailures } = passBFixture(), aliases = {}) {
    const inventory = writeJson(repoRoot, "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz", {
        canonicalEntries: receipts.map(({ canonicalId }) => ({ canonicalId })), aliases, excludedInternal: [],
    });
    const findings = writeJson(repoRoot, "scripts/data/acquisition-reaudit/pass-a-findings.v2.json.gz", { count: 2, findings: receipts.map(r => r.passA) });
    const lock = writeJson(repoRoot, "scripts/data/acquisition-verification-corpus-lock.v1.json", { merkleSha256: DIGEST });
    const routes = writeJson(repoRoot, "public/data/acquisition-routes.v2.auto.json.gz", { acquisitionRoutes: [] });
    const dispositions = writeJson(repoRoot, "public/data/acquisition-dispositions.v1.auto.json.gz", { byCatalogId: {} });
    Object.assign(report.fingerprints, {
        canonicalInventorySha256: inventory.sha256, passAFindingsSha256: findings.sha256, corpusLockSha256: lock.sha256,
        productionRoutesSha256: routes.sha256, productionRoutesUncompressedSha256: routes.rawSha256,
        productionDispositionsSha256: dispositions.sha256, productionDispositionsUncompressedSha256: dispositions.rawSha256,
    });
    const { sha256 } = writeJson(repoRoot, "scripts/data/acquisition-reaudit/receipts.v2.json.gz", {
        schemaVersion: 2, generatedAtUtc: report.generatedAtUtc, ruleVersion: report.ruleVersion, passAResearcherId: report.passAResearcherId,
        passBReviewerId: report.passBReviewerId, fingerprints: report.fingerprints, count: receipts.length, auditedScopeExclusions: [], validationFailures, receipts,
    });
    writeJson(repoRoot, "scripts/data/acquisition-reaudit/reaudit-report.v2.json", { ...report, receiptsSha256: sha256 });
}

function recipeUsing(input: "blueprint" | "ingredient"): RequirementRecipe {
    return {
        id: "recipe:pherliac", outputItemId: ITEM, outputQuantity: 1, buildCredits: 500, buildTimeSeconds: 60,
        blueprints: input === "blueprint" ? [{ itemId: HELD, count: 1, consumption: "consumed" }] : [],
        ingredients: input === "ingredient" ? [{ itemId: HELD, count: 1 }] : [],
    };
}

function verifyPublishedFixture(repoRoot: string, surfaceIndex = EMPTY_SURFACES, holdId = HELD) {
    return verifyPublishedPassBArtifacts({
        repoRoot, expectedCanonicalIds: [ITEM, holdId], surfaceIndex, allowQuarantinedHolds: true,
        expectedCorpusMerkleSha256: DIGEST, expectedRuleVersion: "fixture-v2",
    });
}

describe("release-hold quarantine", () => {
    it.each([DESERT_LANCER, PRIMED_STREAMLINE])("fails closed on an unresolved regression for %s", canonicalId => {
        const result = evaluatePassBAcceptance({ ...passBFixture(canonicalId), surfaceIndex: EMPTY_SURFACES, allowQuarantinedHolds: true });
        expect(result.accepted).toBe(false);
        expect(result.blockingReasons).toContainEqual(expect.stringContaining(`Undeclared release hold: ${canonicalId}`));
    });

    it.each(["blueprint", "ingredient"] as const)("rejects a held %s in the shipped crafting file", input => {
        inTemporaryWorkspace(repoRoot => {
            publishFixture(repoRoot);
            writeJson(repoRoot, "src/data/_generated/farming-crafting-recipes.v1.auto.json", { [ITEM]: [recipeUsing(input)] });
            const surfaces = buildCanonicalHoldSurfaceIndex({ repoRoot, consumerMembership: CONSUMERS });
            expect(verifyPublishedFixture(repoRoot, surfaces)).toContainEqual(expect.objectContaining({
                code: "pass_b_acceptance_failed", message: expect.stringContaining("Quarantined release hold in recipeIds"),
            }));
        });
    });

    it("rejects a held item published in Codex under a StoreItems alias", () => {
        inTemporaryWorkspace(repoRoot => {
            publishFixture(repoRoot);
            const storePath = HELD.slice("items:".length).replace("/Lotus/", "/Lotus/StoreItems/");
            writeJson(repoRoot, "public/data/codex-index.v1.auto.json.gz", { entries: [{ cid: `items:${storePath}`, path: storePath, goalEligible: false }] });
            const surfaces = buildCanonicalHoldSurfaceIndex({ repoRoot, consumerMembership: CONSUMERS });
            expect(verifyPublishedFixture(repoRoot, surfaces)).toContainEqual(expect.objectContaining({
                code: "pass_b_acceptance_failed", message: expect.stringContaining("Quarantined release hold in playableIds"),
            }));
        });
    });

    it("rejects swapped receipt verdict identities even when all file and individual hashes match", () => {
        inTemporaryWorkspace(repoRoot => {
            const fixture = passBFixture();
            publishFixture(repoRoot, fixture);
            expect(verifyPublishedFixture(repoRoot)).toEqual([]);
            const [confirmed, reopened] = fixture.receipts;
            confirmed!.passB.verdict = "reopened";
            reopened!.passB.verdict = "confirmed";
            for (const row of fixture.receipts) row.passB.receiptSha256 = computeReauditReceiptSha256(row);
            publishFixture(repoRoot, fixture);
            expect(verifyPublishedFixture(repoRoot)).toContainEqual(expect.objectContaining({
                code: "pass_b_acceptance_failed", message: expect.stringContaining(`Non-hold receipt is not confirmed with a resolved release status: ${ITEM}`),
            }));
        });
    });

    it("rejects a declared in-scope hold counted as confirmed despite matching report and receipt digests", () => {
        inTemporaryWorkspace(repoRoot => {
            const fixture = passBFixture();
            fixture.receipts[1] = receipt(fixture.report, HELD, false);
            fixture.report.verdictCounts = { confirmed: 2, disputed: 0, reopened: 0 };
            fixture.report.reopenedCanonicalIds = [];
            fixture.report.unresolvedCanonicalIds = [];
            fixture.report.validatorSummary = { passed: true, failureCount: 0, countsByCode: {}, failuresPreview: [] };
            fixture.validationFailures = [];
            // A canonical alias cannot erase the exact policy declaration.
            publishFixture(repoRoot, fixture, { [HELD]: { canonicalId: ITEM } });
            expect(verifyPublishedFixture(repoRoot)).toContainEqual(expect.objectContaining({
                code: "pass_b_acceptance_failed", message: expect.stringContaining(`Declared release hold is not reopened: ${HELD}`),
            }));
        });
    });

    it("follows a pinned hold alias but requires the receipt's exact in-scope report ID", () => {
        inTemporaryWorkspace(repoRoot => {
            const holdId = "archive:snipetron-event-blueprint";
            const fixture = passBFixture(holdId);
            const aliases = { [holdId]: { canonicalId: HELD } };
            publishFixture(repoRoot, fixture, aliases);
            expect(verifyPublishedFixture(repoRoot, EMPTY_SURFACES, holdId)).toEqual([]);

            fixture.report.unresolvedCanonicalIds = fixture.report.reopenedCanonicalIds = [HELD];
            publishFixture(repoRoot, fixture, aliases);
            expect(verifyPublishedFixture(repoRoot, EMPTY_SURFACES, holdId)).toContainEqual(expect.objectContaining({
                code: "pass_b_acceptance_failed", message: expect.stringContaining(`Declared release hold is not reopened: ${holdId}`),
            }));
        });
    });

    it("keeps an exact read-only archive reopened without treating its disposition as proof", () => {
        inTemporaryWorkspace(repoRoot => {
            const fixture = passBFixture(ARCHIVED_HOLD);
            fixture.validationFailures.push({ code: "missing_affirmative_release_evidence", canonicalId: ARCHIVED_HOLD, claimId: null,
                message: "The pinned corpus does not substantiate the exact non-playable record." });
            fixture.report.validatorSummary.failureCount = 3;
            fixture.report.validatorSummary.countsByCode.missing_affirmative_release_evidence = 2;
            const surfaces = buildCanonicalHoldSurfaceIndex({ repoRoot, consumerMembership: CONSUMERS,
                dispositionsById: { [ARCHIVED_HOLD]: UNRELEASED_DISPOSITION } });
            const result = evaluatePassBAcceptance({ ...fixture, surfaceIndex: surfaces, allowQuarantinedHolds: true });
            expect(result.acceptedWithQuarantinedHolds).toBe(true);
            expect(result.acceptedStrict).toBe(false);
        });
    });

    it("does not infer a canonical hold from a separate StoreItems identity", () => {
        const fixture = passBFixture();
        const storeId = HELD.replace("items:/Lotus/", "items:/Lotus/StoreItems/");
        fixture.receipts[0] = receipt(fixture.report, storeId, false);
        expect(evaluatePassBAcceptance({ ...fixture, aliases: {}, surfaceIndex: EMPTY_SURFACES, allowQuarantinedHolds: true })
            .acceptedWithQuarantinedHolds).toBe(true);
    });

    it("rejects a validation summary with positive failures but no per-code counts", () => {
        inTemporaryWorkspace(repoRoot => {
            const fixture = passBFixture();
            fixture.report.validatorSummary.countsByCode = {};
            publishFixture(repoRoot, fixture);
            expect(verifyPublishedFixture(repoRoot)).toContainEqual(expect.objectContaining({
                code: "pass_b_acceptance_failed", message: expect.stringContaining("validation failure counts do not match"),
            }));
        });
    });
});

function heldEntryCandidate(id = HELD): AcquisitionVerificationCandidateBundle {
    const bundle = candidate([], []);
    const scopeDecision = "acquisition_bearing";
    bundle.canonicalEntries.push({ canonicalId: id, displayName: "Held blueprint", scopeDecision });
    bundle.entryLedger.push({ canonicalId: id, scopeDecision, unresolvedWork: ["No pinned distribution for this exact export record."] });
    bundle.verificationLedger.push({ entryId: id, unresolved: true });
    bundle.sourceCheckLedger = MANDATORY_ONLINE_PROVIDERS.map(provider => ({
        checkId: `check:${provider}`, entryId: id, provider, url: "https://www.warframe.com/droptables", status: "searched_no_match",
    }));
    return bundle;
}

const UNRELEASED_DISPOSITION = {
    status: "unreleased", label: "Unreleased", reason: "No evidence of release.", wikiUrl: "https://wiki.warframe.com/w/Snipetron",
} as const;

describe("unresolved ledger waiver", () => {
    it("waives only clean exact holds, including a legacy non-playable archive disposition", () => {
        expect(verifyCanonicalAndOpportunityCompleteness(heldEntryCandidate())).toEqual([]);
        const archive = heldEntryCandidate(ARCHIVED_HOLD);
        archive.dispositionsById = { [ARCHIVED_HOLD]: UNRELEASED_DISPOSITION };
        expect(verifyCanonicalAndOpportunityCompleteness(archive)).toEqual([]);
    });

    it.each([
        ["a missing mandatory provider", (b: AcquisitionVerificationCandidateBundle) => { b.sourceCheckLedger.pop(); }],
        ["a failed provider even alongside a successful check", (b: AcquisitionVerificationCandidateBundle) => {
            b.sourceCheckLedger.push({ ...b.sourceCheckLedger[0]!, checkId: "check:failed", status: "access_failed" });
        }],
        ["a Cloudflare challenge", (b: AcquisitionVerificationCandidateBundle) => { b.sourceCheckLedger[0]!.status = "cloudflare_challenge"; }],
        ["a shipped route", (b: AcquisitionVerificationCandidateBundle) => { b.normalizedRoutes.push(route({ rewardItemId: HELD })); }],
        ["a shipped recipe reference", (b: AcquisitionVerificationCandidateBundle) => { b.recipesByOutput[ITEM] = [recipeUsing("ingredient")]; }],
        ["an unreleased disposition outside the archive", (b: AcquisitionVerificationCandidateBundle) => { b.dispositionsById = { [HELD]: UNRELEASED_DISPOSITION }; }],
        ["an unresolved provider warning", (b: AcquisitionVerificationCandidateBundle) => { b.entryLedger[0]!.unresolvedWork!.push("Missing/failed online provider: warframe_wiki"); }],
        ["an unresolved disposition warning", (b: AcquisitionVerificationCandidateBundle) => { b.entryLedger[0]!.unresolvedWork!.push("Shipped disposition status gameplay-unverified"); }],
    ] as const)("does not waive unresolved work with %s", (_, inject) => {
        const bundle = heldEntryCandidate();
        inject(bundle);
        const result = verifyCanonicalAndOpportunityCompleteness(bundle);
        for (const code of ["entry_has_unresolved_work", "verification_marked_unresolved"]) {
            expect(result).toContainEqual(expect.objectContaining({ code, entityId: HELD }));
        }
    });
});
