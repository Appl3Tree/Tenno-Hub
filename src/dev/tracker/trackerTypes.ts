import { z } from "zod";

export const BASELINE_COMMIT_SHA = "f277f0b6a2c2b42d4821ab76ac6c581103292abf";

export const EXPECTED_CANONICAL_ROUTE_SLUGS = [
    "dashboard",
    "world-state",
    "goals",
    "mastery",
    "prereqs",
    "syndicates",
    "intrinsics",
    "challenges",
    "account-profile",
    "handbook",
    "codex",
    "inventory",
    "mods",
    "arcanes",
    "star-chart",
    "farming",
    "relic-planner",
    "build-planner",
    "portau-solver",
    "komi-solver",
    "imports",
    "settings",
    "diagnostics",
] as const;

export type CanonicalRouteSlug = (typeof EXPECTED_CANONICAL_ROUTE_SLUGS)[number];

export const EXPECTED_TRACKER_SHARDS = [
    "features.json",
    "defects.json",
    "research.json",
    "decisions.json",
    "api-fields.json",
    "qa-cases.json",
    "performance-and-gates.json",
] as const;

export type TrackerShardFilename = (typeof EXPECTED_TRACKER_SHARDS)[number];

export type FeatureStatus =
    | "planned"
    | "active"
    | "blocked"
    | "implemented"
    | "verified"
    | "released"
    | "reopened";

export type FindingConfidence =
    | "candidate"
    | "reproduced"
    | "verified"
    | "disproved"
    | "intentional";

export type VerificationState =
    | "untested"
    | "failing"
    | "partial"
    | "passed"
    | "independently_verified"
    | "stale";

export type MilestoneId = "M0" | "M1" | "M2" | "M3" | "M4" | "M5";

export interface FeatureRecord {
    id: string;
    title: string;
    area: string;
    routeSlug: string;
    pageKey: string;
    milestone: MilestoneId;
    owner: string;
    priority: "P0" | "P1" | "P2";
    risk: "high" | "medium" | "low";
    status: FeatureStatus;
    verification: VerificationState;
    playerTask: string;
    priorBehavior: string;
    currentEvidence: string;
    entryPaths: string[];
    panels: string[];
    controls: string[];
    states: string[];
    dataDependencies: string[];
    relatedFeatureIds: string[];
    dependencies: string[];
    designDecision: string;
    acceptanceCriteria: string[];
    testIds: string[];
    defectIds: string[];
    evidenceRefs: string[];
    commitSha: string | null;
    nextAction: string;
    isProposedAddition?: boolean;
    historicalCapability?: boolean;
}

export interface DefectRecord {
    id: string;
    title: string;
    featureId: string;
    routeSlug: string;
    milestone: MilestoneId;
    owner: string;
    severity: "P0" | "P1" | "P2" | "P3";
    confidence: FindingConfidence;
    status: FeatureStatus;
    verification: VerificationState;
    expectedBehavior: string;
    actualBehavior: string;
    reproductionSteps: string[];
    environment: string;
    playerImpact: string;
    observation: string;
    suspectedCause: string;
    verifiedRootCause: string | null;
    fixSummary: string | null;
    retestIds: string[];
    fileAnchors: string[];
    isRegression?: boolean;
}

export interface ResearchRecord {
    id: string;
    topic: string;
    sourceUrl: string;
    sourceAuthority:
        | "digital_extremes"
        | "warframe_wiki"
        | "fandom_wiki"
        | "wfcd"
        | "public_export"
        | "alecaframe_approved";
    sectionOrRow: string;
    patchVersion: string;
    scope: string;
    platform: string;
    effectiveDate: string;
    retrievalDate: string;
    inputFingerprint: string;
    coveredEntityIds: string[];
    summary: string;
}

export interface DecisionRecord {
    id: string;
    title: string;
    date: string;
    status: "accepted" | "proposed" | "rejected" | "superseded";
    context: string;
    optionsConsidered: string[];
    chosenOption: string;
    consequences: string;
    requiresUserApproval: boolean;
    relatedIds: string[];
}

export interface ApiSourceFieldSummary {
    id: string;
    sourceName: string;
    path: string;
    typeVariants: string;
    nullable: boolean;
    meaning: string;
    authority: string;
    disposition:
        | "integrated"
        | "metadata_only"
        | "intentionally_excluded"
        | "structural"
        | "upgrade_planned";
    consumers: string[];
    privacyScope:
        | "public_game_data"
        | "local_player_state"
        | "non_retained_join_key"
        | "excluded_cosmetic";
    verification: VerificationState;
    plannedUpgrade: string | null;
    testId: string | null;
}

export interface QaExpectationCase {
    id: string;
    featureId: string;
    routeSlug: string;
    entryPoint: string;
    panel: string;
    state: string;
    recordType: string;
    canonicalRecordId: string;
    control: string;
    action: string;
    expectedOutcome: string;
    fixture: string;
    browsers: Array<"chromium" | "webkit" | "firefox">;
    viewports: Array<"1440x900" | "390x844">;
    inputMode: "pointer_keyboard" | "touch";
    themes: Array<"dark" | "light">;
    status: "expected" | "passed" | "failed" | "blocked" | "skipped" | "flaky" | "stale";
    artifactRefs: string[];
}

export interface PerformanceBudgetRecord {
    id: string;
    workload: string;
    routeOrSurface: string;
    metric: string;
    unit: "ms" | "s" | "score" | "kb";
    baselineP50: number | null;
    baselineP95: number | null;
    candidateP50: number | null;
    candidateP95: number | null;
    ceilingP95: number;
    runsRequired: number;
    status: "unmeasured" | "passing" | "regressed" | "needs_optimization";
}

export interface ReleaseGateRecord {
    id: string;
    milestone: MilestoneId;
    title: string;
    command: string;
    requiredForRelease: boolean;
    status: "pending" | "passing" | "failing" | "blocked";
    lastRunSha: string | null;
    summary: string;
}

export interface ProductTrackerCounts {
    totalFeatures: number;
    verifiedFeatures: number;
    openDefects: number;
    p0Defects: number;
    p1Defects: number;
    regressions: number;
    proposedAdditions: number;
    researchRecords: number;
    apiFieldsTotal: number;
    apiFieldsIntegrated: number;
    apiFieldsUpgradePlanned: number;
    qaExpected: number;
    qaPassed: number;
    qaFailed: number;
    qaUncovered: number;
    releaseGatesPassing: number;
    releaseGatesTotal: number;
}

export interface ProductTrackerSnapshot {
    schemaVersion: 1;
    baselineSha: string;
    generatedFromShards: string[];
    features: FeatureRecord[];
    defects: DefectRecord[];
    research: ResearchRecord[];
    decisions: DecisionRecord[];
    apiFields: ApiSourceFieldSummary[];
    qaCases: QaExpectationCase[];
    performanceBudgets: PerformanceBudgetRecord[];
    releaseGates: ReleaseGateRecord[];
    counts: ProductTrackerCounts;
}

export interface PerformanceAndGatesShard {
    performanceBudgets: PerformanceBudgetRecord[];
    releaseGates: ReleaseGateRecord[];
}

export interface TrackerShardBundles {
    features: FeatureRecord[];
    defects: DefectRecord[];
    research: ResearchRecord[];
    decisions: DecisionRecord[];
    apiFields: ApiSourceFieldSummary[];
    qaCases: QaExpectationCase[];
    performanceAndGates: PerformanceAndGatesShard;
}

const NonEmptyStringSchema = z.string().min(1);
const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const HttpsUrlSchema = z.string().url().refine((url) => url.startsWith("https://"), {
    message: "Expected an https:// URL.",
});

export const FeatureStatusSchema = z.enum([
    "planned",
    "active",
    "blocked",
    "implemented",
    "verified",
    "released",
    "reopened",
]);

export const FindingConfidenceSchema = z.enum([
    "candidate",
    "reproduced",
    "verified",
    "disproved",
    "intentional",
]);

export const VerificationStateSchema = z.enum([
    "untested",
    "failing",
    "partial",
    "passed",
    "independently_verified",
    "stale",
]);

export const MilestoneIdSchema = z.enum(["M0", "M1", "M2", "M3", "M4", "M5"]);

export const FeatureRecordSchema = z.object({
    id: NonEmptyStringSchema,
    title: NonEmptyStringSchema,
    area: NonEmptyStringSchema,
    routeSlug: NonEmptyStringSchema,
    pageKey: NonEmptyStringSchema,
    milestone: MilestoneIdSchema,
    owner: NonEmptyStringSchema,
    priority: z.enum(["P0", "P1", "P2"]),
    risk: z.enum(["high", "medium", "low"]),
    status: FeatureStatusSchema,
    verification: VerificationStateSchema,
    playerTask: NonEmptyStringSchema,
    priorBehavior: NonEmptyStringSchema,
    currentEvidence: NonEmptyStringSchema,
    entryPaths: z.array(NonEmptyStringSchema).min(1),
    panels: z.array(NonEmptyStringSchema).min(1),
    controls: z.array(NonEmptyStringSchema).min(1),
    states: z.array(NonEmptyStringSchema).min(1),
    dataDependencies: z.array(NonEmptyStringSchema),
    relatedFeatureIds: z.array(NonEmptyStringSchema),
    dependencies: z.array(NonEmptyStringSchema),
    designDecision: NonEmptyStringSchema,
    acceptanceCriteria: z.array(NonEmptyStringSchema).min(1),
    testIds: z.array(NonEmptyStringSchema).min(1),
    defectIds: z.array(NonEmptyStringSchema),
    evidenceRefs: z.array(NonEmptyStringSchema),
    commitSha: NonEmptyStringSchema.nullable(),
    nextAction: NonEmptyStringSchema,
    isProposedAddition: z.boolean().optional(),
    historicalCapability: z.boolean().optional(),
}).strict();

export const DefectRecordSchema = z.object({
    id: NonEmptyStringSchema,
    title: NonEmptyStringSchema,
    featureId: NonEmptyStringSchema,
    routeSlug: NonEmptyStringSchema,
    milestone: MilestoneIdSchema,
    owner: NonEmptyStringSchema,
    severity: z.enum(["P0", "P1", "P2", "P3"]),
    confidence: FindingConfidenceSchema,
    status: FeatureStatusSchema,
    verification: VerificationStateSchema,
    expectedBehavior: NonEmptyStringSchema,
    actualBehavior: NonEmptyStringSchema,
    reproductionSteps: z.array(NonEmptyStringSchema).min(1),
    environment: NonEmptyStringSchema,
    playerImpact: NonEmptyStringSchema,
    observation: NonEmptyStringSchema,
    suspectedCause: NonEmptyStringSchema,
    verifiedRootCause: NonEmptyStringSchema.nullable(),
    fixSummary: NonEmptyStringSchema.nullable(),
    retestIds: z.array(NonEmptyStringSchema).min(1),
    fileAnchors: z.array(NonEmptyStringSchema).min(1),
    isRegression: z.boolean().optional(),
}).strict();

export const ResearchRecordSchema = z.object({
    id: NonEmptyStringSchema,
    topic: NonEmptyStringSchema,
    sourceUrl: HttpsUrlSchema,
    sourceAuthority: z.enum([
        "digital_extremes",
        "warframe_wiki",
        "fandom_wiki",
        "wfcd",
        "public_export",
        "alecaframe_approved",
    ]),
    sectionOrRow: NonEmptyStringSchema,
    patchVersion: NonEmptyStringSchema,
    scope: NonEmptyStringSchema,
    platform: NonEmptyStringSchema,
    effectiveDate: IsoDateSchema,
    retrievalDate: IsoDateSchema,
    inputFingerprint: NonEmptyStringSchema,
    coveredEntityIds: z.array(NonEmptyStringSchema).min(1),
    summary: NonEmptyStringSchema,
}).strict();

export const DecisionRecordSchema = z.object({
    id: NonEmptyStringSchema,
    title: NonEmptyStringSchema,
    date: IsoDateSchema,
    status: z.enum(["accepted", "proposed", "rejected", "superseded"]),
    context: NonEmptyStringSchema,
    optionsConsidered: z.array(NonEmptyStringSchema).min(2),
    chosenOption: NonEmptyStringSchema,
    consequences: NonEmptyStringSchema,
    requiresUserApproval: z.boolean(),
    relatedIds: z.array(NonEmptyStringSchema).min(1),
}).strict();

export const ApiSourceFieldSummarySchema = z.object({
    id: NonEmptyStringSchema,
    sourceName: NonEmptyStringSchema,
    path: NonEmptyStringSchema,
    typeVariants: NonEmptyStringSchema,
    nullable: z.boolean(),
    meaning: NonEmptyStringSchema,
    authority: NonEmptyStringSchema,
    disposition: z.enum([
        "integrated",
        "metadata_only",
        "intentionally_excluded",
        "structural",
        "upgrade_planned",
    ]),
    consumers: z.array(NonEmptyStringSchema),
    privacyScope: z.enum([
        "public_game_data",
        "local_player_state",
        "non_retained_join_key",
        "excluded_cosmetic",
    ]),
    verification: VerificationStateSchema,
    plannedUpgrade: NonEmptyStringSchema.nullable(),
    testId: NonEmptyStringSchema.nullable(),
}).strict();

export const QaExpectationCaseSchema = z.object({
    id: NonEmptyStringSchema,
    featureId: NonEmptyStringSchema,
    routeSlug: NonEmptyStringSchema,
    entryPoint: NonEmptyStringSchema,
    panel: NonEmptyStringSchema,
    state: NonEmptyStringSchema,
    recordType: NonEmptyStringSchema,
    canonicalRecordId: NonEmptyStringSchema,
    control: NonEmptyStringSchema,
    action: NonEmptyStringSchema,
    expectedOutcome: NonEmptyStringSchema,
    fixture: NonEmptyStringSchema,
    browsers: z.array(z.enum(["chromium", "webkit", "firefox"])).min(1),
    viewports: z.array(z.enum(["1440x900", "390x844"])).min(1),
    inputMode: z.enum(["pointer_keyboard", "touch"]),
    themes: z.array(z.enum(["dark", "light"])).min(1),
    status: z.enum(["expected", "passed", "failed", "blocked", "skipped", "flaky", "stale"]),
    artifactRefs: z.array(NonEmptyStringSchema),
}).strict();

export const PerformanceBudgetRecordSchema = z.object({
    id: NonEmptyStringSchema,
    workload: NonEmptyStringSchema,
    routeOrSurface: NonEmptyStringSchema,
    metric: NonEmptyStringSchema,
    unit: z.enum(["ms", "s", "score", "kb"]),
    baselineP50: z.number().nonnegative().nullable(),
    baselineP95: z.number().nonnegative().nullable(),
    candidateP50: z.number().nonnegative().nullable(),
    candidateP95: z.number().nonnegative().nullable(),
    ceilingP95: z.number().positive(),
    runsRequired: z.number().int().positive(),
    status: z.enum(["unmeasured", "passing", "regressed", "needs_optimization"]),
}).strict();

export const ReleaseGateRecordSchema = z.object({
    id: NonEmptyStringSchema,
    milestone: MilestoneIdSchema,
    title: NonEmptyStringSchema,
    command: NonEmptyStringSchema,
    requiredForRelease: z.boolean(),
    status: z.enum(["pending", "passing", "failing", "blocked"]),
    lastRunSha: NonEmptyStringSchema.nullable(),
    summary: NonEmptyStringSchema,
}).strict();

export const PerformanceAndGatesShardSchema = z.object({
    performanceBudgets: z.array(PerformanceBudgetRecordSchema).min(1),
    releaseGates: z.array(ReleaseGateRecordSchema).min(1),
}).strict();

export const ProductTrackerCountsSchema = z.object({
    totalFeatures: z.number().int().nonnegative(),
    verifiedFeatures: z.number().int().nonnegative(),
    openDefects: z.number().int().nonnegative(),
    p0Defects: z.number().int().nonnegative(),
    p1Defects: z.number().int().nonnegative(),
    regressions: z.number().int().nonnegative(),
    proposedAdditions: z.number().int().nonnegative(),
    researchRecords: z.number().int().nonnegative(),
    apiFieldsTotal: z.number().int().nonnegative(),
    apiFieldsIntegrated: z.number().int().nonnegative(),
    apiFieldsUpgradePlanned: z.number().int().nonnegative(),
    qaExpected: z.number().int().nonnegative(),
    qaPassed: z.number().int().nonnegative(),
    qaFailed: z.number().int().nonnegative(),
    qaUncovered: z.number().int().nonnegative(),
    releaseGatesPassing: z.number().int().nonnegative(),
    releaseGatesTotal: z.number().int().nonnegative(),
}).strict();

export const ProductTrackerSnapshotSchema = z.object({
    schemaVersion: z.literal(1),
    baselineSha: z.string().regex(/^[0-9a-f]{40}$/),
    generatedFromShards: z.array(NonEmptyStringSchema).min(1),
    features: z.array(FeatureRecordSchema).min(1),
    defects: z.array(DefectRecordSchema).min(1),
    research: z.array(ResearchRecordSchema).min(1),
    decisions: z.array(DecisionRecordSchema).min(1),
    apiFields: z.array(ApiSourceFieldSummarySchema).min(1),
    qaCases: z.array(QaExpectationCaseSchema).min(1),
    performanceBudgets: z.array(PerformanceBudgetRecordSchema).min(1),
    releaseGates: z.array(ReleaseGateRecordSchema).min(1),
    counts: ProductTrackerCountsSchema,
}).strict();
