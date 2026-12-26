import { createHash } from "node:crypto";
import { z } from "zod";

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/i;
const ISO_UTC_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

export const Sha256HexSchema = z.string().regex(SHA256_HEX_REGEX, "Expected 64-character SHA-256 hex digest.");
export const IsoUtcTimestampSchema = z.string().regex(ISO_UTC_TIMESTAMP_REGEX, "Expected ISO-8601 UTC timestamp ending in Z.");

export const RELEASE_STATUSES = [
    "released_active",
    "released_rotating_or_event",
    "released_retired",
    "released_entitlement_or_promo",
    "released_inherent_or_progression",
    "unreleased_unverified",
    "retrieved_unobtainable",
    "internal_engine_record",
    "unresolved_release",
] as const;

export const ReleaseStatusSchema = z.enum(RELEASE_STATUSES);
export type ReleaseStatus = z.infer<typeof ReleaseStatusSchema>;

export const EVIDENCE_ROLES = [
    "supports_acquisition",
    "supports_table_trigger",
    "supports_release",
    "supports_identity_only",
    "descriptive_stats_only",
    "contradicts",
    "historical_only",
    "no_matching_record",
    "outside_scope",
    "missing_article",
    "access_failed",
] as const;

export const EvidenceRoleSchema = z.enum(EVIDENCE_ROLES);
export type EvidenceRole = z.infer<typeof EvidenceRoleSchema>;

export const PROVIDER_IDS = [
    "de_official",
    "warframe_wiki",
    "fandom_wiki",
    "de_patch_notes",
    "public_export",
    "corroborating",
] as const;

export const ProviderIdSchema = z.enum(PROVIDER_IDS);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

export const REWARD_FORMS = [
    "mod",
    "built_item",
    "blueprint",
    "component",
    "relic",
    "arcane",
    "resource",
    "currency",
    "companion_weapon",
    "companion_precept",
    "cosmetic",
    "bundle",
    "consumable",
    "other",
] as const;

export const RewardFormSchema = z.enum(REWARD_FORMS);
export type RewardForm = z.infer<typeof RewardFormSchema>;

export const METHOD_KINDS = [
    "mission_drop",
    "enemy_drop",
    "boss_drop",
    "bounty",
    "relic_opening",
    "vendor_purchase",
    "baro_kiteer",
    "quest_reward",
    "daily_tribute",
    "puzzle_challenge",
    "junction_reward",
    "crafting",
    "companion_grant",
    "event_reward",
    "entitlement_or_promo",
    "trade_only",
    "retired_historical",
    "other",
] as const;

export const MethodKindSchema = z.enum(METHOD_KINDS);
export type MethodKind = z.infer<typeof MethodKindSchema>;

export const CHANCE_BASES = ["per_roll", "per_mission", "guaranteed"] as const;
export const ChanceBasisSchema = z.enum(CHANCE_BASES);
export type ChanceBasis = z.infer<typeof ChanceBasisSchema>;

export const CLAIM_AVAILABILITIES = [
    "current",
    "rotating_inactive",
    "vaulted_usable_relic",
    "retired",
    "unknown",
    "unreleased",
] as const;

export const ClaimAvailabilitySchema = z.enum(CLAIM_AVAILABILITIES);
export type ClaimAvailability = z.infer<typeof ClaimAvailabilitySchema>;

export const INCLUSION_DECISIONS = [
    "playable_collectible",
    "inherent_or_progression",
    "redirected_wrapper",
    "excluded_unreleased",
    "excluded_internal",
] as const;

export const InclusionDecisionSchema = z.enum(INCLUSION_DECISIONS);
export type InclusionDecision = z.infer<typeof InclusionDecisionSchema>;

export const PASS_B_VERDICTS = ["confirmed", "disputed", "reopened"] as const;
export const PassBVerdictSchema = z.enum(PASS_B_VERDICTS);
export type PassBVerdict = z.infer<typeof PassBVerdictSchema>;

export const UpstreamLineageSchema = z.object({
    originFamily: z.string().min(1),
    sharedTemplateId: z.string().min(1).nullable().optional(),
    mirroredFrom: z.string().min(1).nullable().optional(),
    sharedLineageAcknowledged: z.boolean().optional(),
}).strict();

export type UpstreamLineage = z.infer<typeof UpstreamLineageSchema>;

export const ProviderEvidenceRecordSchema = z.object({
    evidenceId: z.string().min(1),
    provider: ProviderIdSchema,
    displayLabel: z.string().min(1).optional(),
    url: z.string().url(),
    finalUrl: z.string().url(),
    permanentUrl: z.string().url(),
    revision: z.string().min(1),
    retrievedAtUtc: IsoUtcTimestampSchema,
    contentSha256: Sha256HexSchema.nullable(),
    section: z.string(),
    locator: z.string().min(1),
    exactEntityMatched: z.boolean(),
    matchedEntityName: z.string().nullable(),
    excerpt: z.string(),
    evidenceRole: EvidenceRoleSchema,
    queryTerms: z.array(z.string().min(1)).min(1),
    upstreamLineage: UpstreamLineageSchema,
    limitations: z.array(z.string().min(1)),
    httpStatus: z.number().int().min(0).max(599).optional(),
}).strict();

export type ProviderEvidenceRecord = z.infer<typeof ProviderEvidenceRecordSchema>;

export const ClaimCostSchema = z.object({
    currency: z.string().min(1),
    amount: z.number().nonnegative(),
    unit: z.string().min(1).optional(),
}).strict();

export type ClaimCost = z.infer<typeof ClaimCostSchema>;

export const ClaimEffectiveDatesSchema = z.object({
    introducedOn: z.string().min(1).nullable(),
    introducedInUpdate: z.string().min(1).nullable(),
    retiredOn: z.string().min(1).nullable().optional(),
    retiredInUpdate: z.string().min(1).nullable().optional(),
    lastVerifiedOn: z.string().min(1),
}).strict();

export type ClaimEffectiveDates = z.infer<typeof ClaimEffectiveDatesSchema>;

const ChanceSemanticsSchema = z.enum(["independent-roll", "table-slot", "guaranteed"]);

const ConditionalClaimTriggerSchema = z.discriminatedUnion("kind", [
    z.object({
        kind: z.literal("known"),
        value: z.number().min(0).max(1),
        semantics: ChanceSemanticsSchema,
    }).strict(),
    z.object({
        kind: z.literal("unknown"),
        reason: z.string().min(1),
    }).strict(),
]);

const ConditionalClaimChanceSchema = z.object({
    slotChance: z.number().min(0).max(1),
    slotSemantics: z.enum(["independent-roll", "table-slot"]),
    condition: z.string().min(1),
    trigger: ConditionalClaimTriggerSchema,
    effectiveChance: z.number().min(0).max(1).nullable(),
}).strict();

export type ConditionalClaimChance = z.infer<typeof ConditionalClaimChanceSchema>;

export const ScopedAcquisitionClaimSchema = z.object({
    claimId: z.string().min(1),
    canonicalId: z.string().min(1),
    variant: z.string().min(1),
    rewardForm: RewardFormSchema,
    methodKind: MethodKindSchema,
    sourceId: z.string().min(1),
    sourceName: z.string().min(1),
    location: z.string().min(1),
    steps: z.array(z.string().min(1)).min(1),
    costs: z.array(ClaimCostSchema),
    chance: z.number().min(0).max(1).nullable().optional(),
    chanceBasis: ChanceBasisSchema.nullable().optional(),
    chanceSemantics: ChanceSemanticsSchema.optional(),
    conditionalChance: ConditionalClaimChanceSchema.optional(),
    quantityMin: z.number().int().positive().nullable().optional(),
    quantityMax: z.number().int().positive().nullable().optional(),
    payoutSlot: z.string().min(1).nullable().optional(),
    milestoneDay: z.number().int().positive().nullable().optional(),
    stage: z.string().min(1).nullable().optional(),
    prerequisites: z.array(z.string().min(1)),
    repeatability: z.string().min(1),
    activeWindow: z.string().min(1),
    effectiveDates: ClaimEffectiveDatesSchema,
    tradable: z.boolean(),
    availability: ClaimAvailabilitySchema,
    evidenceIds: z.array(z.string().min(1)).min(1),
}).strict().superRefine((claim, context) => {
    if (
        claim.quantityMin != null
        && claim.quantityMax != null
        && claim.quantityMin > claim.quantityMax
    ) {
        context.addIssue({
            code: "custom",
            path: ["quantityMin"],
            message: "quantityMin cannot exceed quantityMax.",
        });
    }
});

export type ScopedAcquisitionClaim = z.infer<typeof ScopedAcquisitionClaimSchema>;

export const PassAExactEntitySchema = z.object({
    canonicalId: z.string().min(1),
    displayName: z.string().min(1),
    variant: z.string().min(1),
    entityKind: z.string().min(1),
    rewardForm: RewardFormSchema,
}).strict();

export const PassAFirstDistributionSchema = z.object({
    date: z.string().min(1).nullable(),
    updateName: z.string().min(1).nullable(),
    methodSummary: z.string().min(1).nullable(),
    evidenceIds: z.array(z.string().min(1)),
    corroboratedByItemMention: z.boolean(),
}).strict();

export const PassAEndOrReturnDatesSchema = z.object({
    retiredDate: z.string().min(1).nullable(),
    retiredUpdate: z.string().min(1).nullable(),
    returnNotes: z.string().nullable(),
    retirementEvidenceIds: z.array(z.string().min(1)),
}).strict();

export const PassARejectedAlternativeSchema = z.object({
    alternative: z.string().min(1),
    reason: z.string().min(1),
    evidenceIds: z.array(z.string().min(1)),
}).strict();

export const PassAResearchFindingSchema = z.object({
    researcherId: z.string().min(1),
    recordedAtUtc: IsoUtcTimestampSchema,
    blindToProduction: z.boolean(),
    exactEntity: PassAExactEntitySchema,
    rawIds: z.array(z.string().min(1)).min(1),
    aliases: z.array(z.string().min(1)),
    inclusionDecision: InclusionDecisionSchema,
    releaseStatus: ReleaseStatusSchema,
    firstDistribution: PassAFirstDistributionSchema,
    platformRestrictions: z.array(z.string().min(1)),
    endOrReturnDates: PassAEndOrReturnDatesSchema,
    expectedClaimIds: z.array(z.string().min(1)),
    rejectedAlternatives: z.array(PassARejectedAlternativeSchema),
    conclusion: z.string().trim().min(16),
}).strict();

export type PassAResearchFinding = z.infer<typeof PassAResearchFindingSchema>;

export const PassBQuestionsAnsweredSchema = z.object({
    differentVariantOrItemCheck: z.string().trim().min(8),
    sourceMatchesInstructionCheck: z.string().trim().min(8),
    competingRouteOrExceptionCheck: z.string().trim().min(8),
    playerFollowsTodayOutcomeCheck: z.string().trim().min(8),
    crossFieldConsistencyCheck: z.string().trim().min(8),
}).strict();

export const ThirdSpecialistResolutionSchema = z.object({
    specialistId: z.string().min(1),
    resolvedAtUtc: IsoUtcTimestampSchema,
    resolutionSummary: z.string().trim().min(8),
    evidenceIds: z.array(z.string().min(1)).min(1),
}).strict();

export const PassBIndependentReviewSchema = z.object({
    reviewerId: z.string().min(1),
    reviewedAtUtc: IsoUtcTimestampSchema,
    distinctFromResearcher: z.boolean(),
    questionsAnswered: PassBQuestionsAnsweredSchema,
    verdict: PassBVerdictSchema,
    discrepancyNotes: z.array(z.string().min(1)),
    resolvedByThirdSpecialist: ThirdSpecialistResolutionSchema.optional(),
    receiptSha256: Sha256HexSchema,
}).strict();

export type PassBIndependentReview = z.infer<typeof PassBIndependentReviewSchema>;

export const BeforeAfterDiffSchema = z.object({
    beforeSummary: z.string().min(1),
    afterSummary: z.string().min(1),
    changedFields: z.array(z.string().min(1)),
}).strict();

export const BrowserEvidenceRefSchema = z.object({
    revision: z.string().min(1),
    dataFingerprintSha256: Sha256HexSchema,
    capturePath: z.string().min(1),
    engines: z.array(z.string().min(1)).min(1),
    viewports: z.array(z.string().min(1)).min(1),
    passed: z.boolean(),
}).strict();

export const VisualInspectionRefSchema = z.object({
    inspectorId: z.string().min(1),
    inspectedAtUtc: IsoUtcTimestampSchema,
    contactSheetPath: z.string().min(1),
    fullResolutionReviewed: z.boolean(),
    verdict: z.enum(["passed", "issues_found"]),
}).strict();

export const ReauditReceiptRecordSchema = z.object({
    schemaVersion: z.literal(2),
    canonicalId: z.string().min(1),
    variant: z.string().min(1),
    entityKind: z.string().min(1),
    category: z.string().min(1),
    displayName: z.string().min(1),
    rawIds: z.array(z.string().min(1)).min(1),
    aliases: z.array(z.string().min(1)),
    verifiedTradable: z.boolean().optional(),
    inputFingerprintSha256: Sha256HexSchema,
    ruleVersion: z.string().min(1),
    providerChecks: z.array(ProviderEvidenceRecordSchema),
    claims: z.array(ScopedAcquisitionClaimSchema),
    passA: PassAResearchFindingSchema,
    passB: PassBIndependentReviewSchema,
    beforeAfterDiff: BeforeAfterDiffSchema,
    affectedConsumers: z.array(z.string().min(1)),
    browserEvidenceRef: BrowserEvidenceRefSchema.nullable().optional(),
    visualInspectionRef: VisualInspectionRefSchema.nullable().optional(),
    remainingIssue: z.string().min(1).nullable(),
}).strict();

export type ReauditReceiptRecord = z.infer<typeof ReauditReceiptRecordSchema>;

export const ReauditStageCountersSchema = z.object({
    collected: z.number().int().nonnegative(),
    parsed: z.number().int().nonnegative(),
    exactIdentityMatched: z.number().int().nonnegative(),
    claimSubstantiated: z.number().int().nonnegative(),
    independentlyChecked: z.number().int().nonnegative(),
    disputed: z.number().int().nonnegative(),
    fixed: z.number().int().nonnegative(),
    rendered: z.number().int().nonnegative(),
    visuallyInspected: z.number().int().nonnegative(),
    released: z.number().int().nonnegative(),
}).strict();

export type ReauditStageCounters = z.infer<typeof ReauditStageCountersSchema>;

export type ReauditReceiptHashInput = Omit<ReauditReceiptRecord, "passB"> & {
    passB: Omit<PassBIndependentReview, "receiptSha256"> & { receiptSha256?: string };
};

function canonicalizeValue(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map((item) => canonicalizeValue(item));
    }
    if (value !== null && typeof value === "object") {
        const entries = Object.entries(value as Record<string, unknown>)
            .filter(([, entryValue]) => entryValue !== undefined)
            .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey));
        const sorted: Record<string, unknown> = {};
        for (const [key, entryValue] of entries) {
            sorted[key] = canonicalizeValue(entryValue);
        }
        return sorted;
    }
    return value;
}

/**
 * Computes a deterministic SHA-256 hash over the receipt contents excluding `passB.receiptSha256`.
 * Key order does not affect the resulting digest.
 */
export function computeReauditReceiptSha256(receipt: ReauditReceiptHashInput): string {
    const passBWithoutHash: Omit<PassBIndependentReview, "receiptSha256"> & { receiptSha256?: string } = {
        ...receipt.passB,
    };
    delete passBWithoutHash.receiptSha256;
    const hashPayload = canonicalizeValue({
        ...receipt,
        passB: passBWithoutHash,
    });
    return createHash("sha256").update(JSON.stringify(hashPayload)).digest("hex");
}
