import rawSummaryJson from "./acquisitionVerificationSummary.dev.json";

export type OnlineVerificationProviderId = "de_official" | "warframe_wiki" | "fandom_wiki";

export const ONLINE_VERIFICATION_PROVIDERS: ReadonlyArray<OnlineVerificationProviderId> = [
    "de_official",
    "warframe_wiki",
    "fandom_wiki",
];

export type AcquisitionQueueState =
    | "pending"
    | "active"
    | "blocked"
    | "disputed"
    | "corrected"
    | "pass_a_researched"
    | "independently_reviewed"
    | "tested"
    | "released";

export const ACQUISITION_QUEUE_STATES: ReadonlyArray<AcquisitionQueueState> = [
    "pending",
    "active",
    "blocked",
    "disputed",
    "corrected",
    "pass_a_researched",
    "independently_reviewed",
    "tested",
    "released",
];

export type OnlineSourceCheckStatus =
    | "supports"
    | "contradicts"
    | "historical_only"
    | "researched_absence"
    | "outside_scope"
    | "failed_or_blocked"
    | "missing";

export interface QueueSourceCheckDetail {
    status: OnlineSourceCheckStatus;
    locator?: string | null;
    revision?: string | null;
    url?: string | null;
}

export type QueueSourceCheckValue = OnlineSourceCheckStatus | QueueSourceCheckDetail;

export interface ThreeSourceCheckMap {
    de: QueueSourceCheckValue;
    wiki: QueueSourceCheckValue;
    fandom: QueueSourceCheckValue;
}

export interface SupportingEvidenceLink {
    provider?: OnlineVerificationProviderId | "de_patch_notes" | "public_export" | "wfcd" | "other" | string;
    label: string;
    url: string;
    locator?: string | null;
}

export type SupportingLinkEntry = string | SupportingEvidenceLink;

export interface ReauditStageCountersSummary {
    collected: number;
    parsed: number;
    exactIdentityMatched: number;
    claimSubstantiated: number;
    independentlyChecked: number;
    disputed: number;
    fixed: number;
    rendered: number;
    visuallyInspected: number;
    released: number;
}

export interface ReauditDenominatorsSummary {
    rawRecords: number;
    aliases: number;
    canonicalEntities: number;
    releasedCollectibles: number;
    unreleasedExcluded: number;
    internalExcluded: number;
    methods: number;
    claims: number;
}

export interface AcquisitionScopeMetrics {
    canonicalEntriesTotal: number;
    acquisitionBearingTotal: number;
    itemsWithAtLeastOneMethod: number;
    itemsWithAllMethodsVerified: number;
    explicitNonCurrentTotal: number;
    unknownMechanismsCount: number;
    unresolvedConflictsCount: number;
    quarantinedUnreviewedCount: number;
    sourceSlotsTotal: number;
    sourceSlotsReconciled: number;
    uiCasesPassed: number;
    uiCasesExpected: number;
    structuralUiChecksPassed?: number;
    browserRenderedPassed?: number;
    visualInspectedPassed?: number;
}

export interface OnlineProviderCheckTotals {
    label: string;
    retrievedAtUtc: string;
    revisionOrDate: string;
    positiveMatches: number;
    researchedAbsences: number;
    historicalOnly: number;
    outsideScope: number;
    failedOrBlocked: number;
}

export interface AcquisitionCategoryMetrics extends AcquisitionScopeMetrics {
    category: string;
}

export interface AcquisitionSourceFamilyMetrics extends AcquisitionScopeMetrics {
    familyId: string;
    familyLabel: string;
}

export interface AcquisitionProviderMetrics extends AcquisitionScopeMetrics {
    provider: string;
    label: string;
}

export interface AcquisitionVerificationQueueItem {
    id: string;
    name: string;
    category: string;
    sourceFamily?: string;
    provider?: string;
    state: AcquisitionQueueState;
    owner: string;
    revision: string;
    threeSourceChecks: ThreeSourceCheckMap;
    unresolvedClaims: string[];
    failedField: string | null;
    reason: string | null;
    supportingLinks: SupportingLinkEntry[];
    lastValidatedAt: string | null;
    nextAction: string;
    failingCase?: string | null;
    competingValues?: Record<string, string>;
    acceptedResolution?: string | null;
}

export interface AcquisitionVerificationDevSummary {
    schemaVersion: number;
    generatedAtUtc: string;
    generatorStage: string;
    baselineRevision: string;
    corpusUpdatedAtUtc: string;
    deDropTablesPublishedDate: string;
    deDropTablesSha256: string;
    overall: AcquisitionScopeMetrics;
    reauditStageCounters?: ReauditStageCountersSummary;
    reauditDenominators?: ReauditDenominatorsSummary;
    priorAuditInvalidatedNote?: string;
    threeSourceTotals: Record<OnlineVerificationProviderId, OnlineProviderCheckTotals>;
    byCategory: AcquisitionCategoryMetrics[];
    bySourceFamily: AcquisitionSourceFamilyMetrics[];
    byProvider: AcquisitionProviderMetrics[];
    perItemQueue: AcquisitionVerificationQueueItem[];
    perSourceQueue: AcquisitionVerificationQueueItem[];
    perRouteQueue: AcquisitionVerificationQueueItem[];
    disagreementsQueue: AcquisitionVerificationQueueItem[];
}

export type AcquisitionQueueKind =
    | "perItemQueue"
    | "perSourceQueue"
    | "perRouteQueue"
    | "disagreementsQueue";

export const ACQUISITION_VERIFICATION_DEV_SUMMARY =
    rawSummaryJson as unknown as AcquisitionVerificationDevSummary;

export function getAcquisitionDashboardBadgeCount(
    summary: AcquisitionVerificationDevSummary = ACQUISITION_VERIFICATION_DEV_SUMMARY,
): number {
    return (
        summary.perItemQueue.length +
        summary.perSourceQueue.length +
        summary.perRouteQueue.length +
        summary.disagreementsQueue.length
    );
}
