import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { pageKeyToSlug } from "../src/app/routeHash";
import type { PageKey } from "../src/domain/models/userState";
import {
    assembleProductTrackerSnapshot,
    computeProductTrackerCounts,
} from "../src/dev/tracker/loadProductTracker";
import {
    ApiSourceFieldSummarySchema,
    BASELINE_COMMIT_SHA,
    DecisionRecordSchema,
    DefectRecordSchema,
    EXPECTED_CANONICAL_ROUTE_SLUGS,
    FeatureRecordSchema,
    PerformanceAndGatesShardSchema,
    QaExpectationCaseSchema,
    ResearchRecordSchema,
    type MilestoneId,
    type ProductTrackerCounts,
    type ProductTrackerSnapshot,
    type TrackerShardBundles,
} from "../src/dev/tracker/trackerTypes";

export type TrackerShardKey = keyof TrackerShardBundles;

const SHARD_FILENAMES_BY_KEY: Record<TrackerShardKey, string> = {
    features: "features.json",
    defects: "defects.json",
    research: "research.json",
    decisions: "decisions.json",
    apiFields: "api-fields.json",
    qaCases: "qa-cases.json",
    performanceAndGates: "performance-and-gates.json",
};

const REQUIRED_SHARD_KEYS: readonly TrackerShardKey[] = [
    "features",
    "defects",
    "research",
    "decisions",
    "apiFields",
    "qaCases",
    "performanceAndGates",
];

const ALL_PAGE_KEYS_FOR_RECONCILIATION: readonly PageKey[] = [
    "dashboard",
    "account_profile",
    "world_state",
    "search_detail",
    "prereqs",
    "syndicates",
    "goals",
    "mastery",
    "requirements",
    "handbook",
    "imports",
    "settings",
    "diagnostics",
    "codex",
    "inventory",
    "starchart",
    "mods",
    "arcanes",
    "challenges",
    "intrinsics",
    "build_planner",
    "portau_solver",
    "komi_solver",
    "relic_planner",
    "relics",
];

export const EXPECTED_FEATURE_IDS = [
    "FEAT-DEV-TRACKER",
    "FEAT-WS-DESCENDIA",
    "FEAT-MEDIA-CATALOG-THUMB",
    "FEAT-SHELL-NAV",
    "FEAT-SEARCH-DETAIL",
    "FEAT-DASHBOARD",
    "FEAT-WORLD-STATE",
    "FEAT-GOALS",
    "FEAT-MASTERY",
    "FEAT-PREREQS",
    "FEAT-SYNDICATES",
    "FEAT-INTRINSICS",
    "FEAT-CHALLENGES",
    "FEAT-ACCOUNT-PROFILE",
    "FEAT-HANDBOOK",
    "FEAT-INVENTORY",
    "FEAT-MODS",
    "FEAT-ARCANES",
    "FEAT-STAR-CHART",
    "FEAT-FARMING",
    "FEAT-RELIC-PLANNER",
    "FEAT-BUILD-PLANNER",
    "FEAT-BUILD-SHARE",
    "FEAT-PORTAU-SOLVER",
    "FEAT-KOMI-SOLVER",
    "FEAT-IMPORTS",
    "FEAT-SETTINGS",
    "FEAT-DIAGNOSTICS",
    "FEAT-ADD-NIGHTWAVE-PLANNER",
    "FEAT-ADD-SP-CALENDAR",
    "FEAT-ADD-SESSION-PLAN",
    "FEAT-CODEX-RELEASE-DATA",
    "FEAT-CODEX-UNIFIED",
    "FEAT-CODEX-SPECIALIST-SYNC",
    "FEAT-ACQUISITION-VERIFICATION",
] as const;

export const EXPECTED_FEATURE_CONTROLS: Readonly<Record<string, readonly string[]>> = {
    "FEAT-DEV-TRACKER": [
        "Tracker Dimension Tabs",
        "Tracker Search & Milestone/Status Filter",
        "Metric Card Drill-Down Button",
        "Record Inspector Drawer",
    ],
    "FEAT-WS-DESCENDIA": [
        "Infernum Row Expand Button",
        "Difficulty Track Toggle (Normal / Steel Path)",
        "Checkpoint Jump Filter",
        "Reward Item Codex Link",
        "Floor Completion Checkbox",
    ],
    "FEAT-MEDIA-CATALOG-THUMB": [
        "CatalogThumb Lazy Image Container",
        "Dossier Blueprint Overlay Preview",
    ],
    "FEAT-SHELL-NAV": [
        "Desktop Group Nav Trigger",
        "Mobile Bottom Tab Bar",
        "Mobile More Sheet Dialog",
        "Theme Toggle Button",
    ],
    "FEAT-STAR-CHART": [
        "Realm Switcher (Origin / Proxima / Duviri / Tau)",
        "Map/List View Toggle",
        "Normal / Steel Path Mode Toggle",
        "Node Drop Tab Selector",
    ],
    "FEAT-SYNDICATES": [
        "Syndicate Offerings & Details Trigger",
        "Offerings Sort & Access Filter",
        "Rank-Up Sacrifice Checklist Toggle",
    ],
    "FEAT-RELIC-PLANNER": [
        "Relic Era & Omnia Filter",
        "Void Trace Calculator Inputs",
    ],
    "FEAT-PORTAU-SOLVER": [
        "Hand Card Picker Button",
        "Keyboard-Focusable Board Slot Button",
        "Undo Move Button",
    ],
    "FEAT-KOMI-SOLVER": [
        "Board Size Selector (9x9 / 5x5)",
        "Intersection Play Button",
        "Undo & Reset Controls",
    ],
    "FEAT-GOALS": [
        "Add Goal Popover Trigger",
        "Goal Priority Move Up/Down",
        "Remove Goal With Undo",
    ],
    "FEAT-CODEX-RELEASE-DATA": [
        "Refresh & stale-evidence audit",
        "Precision & unverified review filter",
    ],
    "FEAT-CODEX-UNIFIED": [
        "Codex search input",
        "Added in release selector & advanced range controls",
        "Category include/exclude pills",
        "Ownership/Goals/Mastery/Availability filters",
        "Group related items toggle",
        "Sort & Grid/List view toggle",
        "Clear all & removable filter chips",
        "Bulk Goal preview, cancel, confirm & undo",
    ],
    "FEAT-CODEX-SPECIALIST-SYNC": [
        "Shared Added in picker",
        "Before/After date filter fix",
        "Return to Codex context bar",
        "See all results in Codex action",
        "Browse this update Dossier link",
    ],
    "FEAT-ACQUISITION-VERIFICATION": [
        "How to Get Action-Grouped Summary & Filter Reset",
        "Show All Acquisition Methods Toggle",
        "Source Disagreement Disclosure Details",
        "Partial Blueprint Load Retry Button",
        "Acquisition Verification Dev Dashboard Search & Filters",
    ],
};

export const EXPECTED_API_FIELD_IDS = [
    "API-WS-DESCENDIA",
    "API-WS-CONCLAVE",
    "API-WS-FLASH-SALES",
    "API-WS-DAILY-DEALS",
    "API-WS-STEEL-PATH",
    "API-WS-VOID-TRADERS",
    "API-WS-CALENDAR",
    "API-WS-ARCHIMEDEAS",
    "API-WS-QTCC",
    "API-WS-DARK-SECTORS",
    "API-WS-NIGHTWAVE-POOL",
    "API-WS-FISSURES",
    "API-ACC-MISSIONS-TIER",
    "API-ACC-LONGGUNS-POLARITY",
    "API-ACC-DAILY-KAHL",
    "API-ACC-DAILY-LIBRARY",
    "API-ACC-DAILY-PVP",
    "API-ACC-DAILY-NECRALOID",
    "API-ACC-FOCUS-LENS",
    "API-ACC-POLARIZED",
    "API-ACC-FEATURES-BITMASK",
    "API-ACC-INFESTATION-DATE",
    "API-ACC-PRESET-HEAVY",
    "API-ACC-PRESET-NAME",
    "API-ACC-TITLE-TYPE",
    "API-ACC-ALIGNMENT",
    "API-ACC-UNLOCKED-OPERATOR",
    "API-ACC-SKILL-TREE",
    "API-ACC-ITEMID-OID",
    "API-ACC-CONFIGS-COSMETIC-COLORS",
] as const;

const FeaturesArraySchema = z.array(FeatureRecordSchema).min(1);
const DefectsArraySchema = z.array(DefectRecordSchema).min(1);
const ResearchArraySchema = z.array(ResearchRecordSchema).min(1);
const DecisionsArraySchema = z.array(DecisionRecordSchema).min(1);
const ApiFieldsArraySchema = z.array(ApiSourceFieldSummarySchema).min(1);
const QaCasesArraySchema = z.array(QaExpectationCaseSchema).min(1);

export interface TrackerVerificationResult {
    ok: boolean;
    errors: string[];
    snapshot: ProductTrackerSnapshot | null;
}

function formatZodIssues(
    shardLabel: string,
    issues: ReadonlyArray<{ readonly path: readonly PropertyKey[]; readonly message: string }>,
): string[] {
    return issues.map((issue) => {
        const pathStr = issue.path.length > 0 ? issue.path.map(String).join(".") : "<root>";
        return `[schema:${shardLabel}] ${pathStr}: ${issue.message}`;
    });
}

function checkUniqueStrings(items: readonly string[], contextLabel: string, errors: string[]): void {
    const seen = new Set<string>();
    for (const item of items) {
        if (seen.has(item)) {
            errors.push(`Duplicate entry '${item}' in ${contextLabel}`);
        }
        seen.add(item);
    }
}

export interface VerifyTrackerOptions {
    requireReleaseReady?: boolean;
    repoRoot?: string;
}

function checkRepoRelativePathExists(
    repoRoot: string,
    rawRef: string,
    contextLabel: string,
    errors: string[],
): void {
    const trimmed = rawRef.trim();
    if (!/^(?:src|scripts|docs|public|external|\.github)\//.test(trimmed)) {
        return;
    }
    if (trimmed.includes("*")) {
        return;
    }
    const withoutLine = trimmed.replace(/:[0-9]+(?:-[0-9]+)?(?:,[0-9]+(?:-[0-9]+)*)*$/, "");
    const resolved = path.join(repoRoot, withoutLine);
    if (!fs.existsSync(resolved)) {
        errors.push(`Nonexistent repo file path '${rawRef}' referenced in ${contextLabel}.`);
    }
}

export function verifyTrackerBundles(
    bundles: Partial<Record<TrackerShardKey, unknown>>,
    expectedBaseline: string = BASELINE_COMMIT_SHA,
    providedCounts?: Partial<ProductTrackerCounts>,
    options?: VerifyTrackerOptions,
): TrackerVerificationResult {
    const errors: string[] = [];

    if (!/^[0-9a-f]{40}$/.test(expectedBaseline)) {
        errors.push(`Invalid expectedBaseline SHA '${expectedBaseline}'; expected 40-char lowercase hex.`);
    }

    for (const key of REQUIRED_SHARD_KEYS) {
        if (!(key in bundles) || bundles[key] === undefined || bundles[key] === null) {
            errors.push(`Missing required tracker shard '${SHARD_FILENAMES_BY_KEY[key]}' (bundle key '${key}').`);
        }
    }

    if (errors.length > 0) {
        return { ok: false, errors, snapshot: null };
    }

    const parsedFeatures = FeaturesArraySchema.safeParse(bundles.features);
    const parsedDefects = DefectsArraySchema.safeParse(bundles.defects);
    const parsedResearch = ResearchArraySchema.safeParse(bundles.research);
    const parsedDecisions = DecisionsArraySchema.safeParse(bundles.decisions);
    const parsedApiFields = ApiFieldsArraySchema.safeParse(bundles.apiFields);
    const parsedQaCases = QaCasesArraySchema.safeParse(bundles.qaCases);
    const parsedPerfGates = PerformanceAndGatesShardSchema.safeParse(bundles.performanceAndGates);

    if (!parsedFeatures.success) errors.push(...formatZodIssues("features.json", parsedFeatures.error.issues));
    if (!parsedDefects.success) errors.push(...formatZodIssues("defects.json", parsedDefects.error.issues));
    if (!parsedResearch.success) errors.push(...formatZodIssues("research.json", parsedResearch.error.issues));
    if (!parsedDecisions.success) errors.push(...formatZodIssues("decisions.json", parsedDecisions.error.issues));
    if (!parsedApiFields.success) errors.push(...formatZodIssues("api-fields.json", parsedApiFields.error.issues));
    if (!parsedQaCases.success) errors.push(...formatZodIssues("qa-cases.json", parsedQaCases.error.issues));
    if (!parsedPerfGates.success) {
        errors.push(...formatZodIssues("performance-and-gates.json", parsedPerfGates.error.issues));
    }

    if (
        !parsedFeatures.success ||
        !parsedDefects.success ||
        !parsedResearch.success ||
        !parsedDecisions.success ||
        !parsedApiFields.success ||
        !parsedQaCases.success ||
        !parsedPerfGates.success
    ) {
        return { ok: false, errors, snapshot: null };
    }

    const typedBundles: TrackerShardBundles = {
        features: parsedFeatures.data,
        defects: parsedDefects.data,
        research: parsedResearch.data,
        decisions: parsedDecisions.data,
        apiFields: parsedApiFields.data,
        qaCases: parsedQaCases.data,
        performanceAndGates: parsedPerfGates.data,
    };

    const globalIds = new Map<string, string>();
    const registerGlobalId = (id: string, shardName: string) => {
        const existing = globalIds.get(id);
        if (existing) {
            errors.push(`Duplicate tracker ID '${id}' in ${shardName} (already declared in ${existing}).`);
        } else {
            globalIds.set(id, shardName);
        }
    };

    for (const item of typedBundles.features) registerGlobalId(item.id, "features.json");
    for (const item of typedBundles.defects) registerGlobalId(item.id, "defects.json");
    for (const item of typedBundles.research) registerGlobalId(item.id, "research.json");
    for (const item of typedBundles.decisions) registerGlobalId(item.id, "decisions.json");
    for (const item of typedBundles.apiFields) registerGlobalId(item.id, "api-fields.json");
    for (const item of typedBundles.qaCases) registerGlobalId(item.id, "qa-cases.json");
    for (const item of typedBundles.performanceAndGates.performanceBudgets) {
        registerGlobalId(item.id, "performance-and-gates.json#performanceBudgets");
    }
    for (const item of typedBundles.performanceAndGates.releaseGates) {
        registerGlobalId(item.id, "performance-and-gates.json#releaseGates");
    }

    const liveCanonicalSlugs = new Set<string>(
        ALL_PAGE_KEYS_FOR_RECONCILIATION.map((pageKey) => pageKeyToSlug(pageKey)),
    );
    const expectedSlugSet = new Set<string>(EXPECTED_CANONICAL_ROUTE_SLUGS);
    for (const liveSlug of liveCanonicalSlugs) {
        if (!expectedSlugSet.has(liveSlug)) {
            errors.push(`Live routeHash.ts slug '${liveSlug}' is missing from EXPECTED_CANONICAL_ROUTE_SLUGS.`);
        }
    }
    for (const expectedSlug of EXPECTED_CANONICAL_ROUTE_SLUGS) {
        if (!liveCanonicalSlugs.has(expectedSlug)) {
            errors.push(`EXPECTED_CANONICAL_ROUTE_SLUGS entry '${expectedSlug}' no longer exists in routeHash.ts.`);
        }
    }

    const featureRouteSlugs = new Set(typedBundles.features.map((feature) => feature.routeSlug));
    const qaRouteSlugs = new Set(typedBundles.qaCases.map((qaCase) => qaCase.routeSlug));
    const requiredRouteTargets = [...EXPECTED_CANONICAL_ROUTE_SLUGS, "#search-detail"];
    for (const slug of requiredRouteTargets) {
        if (!featureRouteSlugs.has(slug)) {
            errors.push(`Missing expected route slug '${slug}' in features.json.`);
        }
        if (!qaRouteSlugs.has(slug)) {
            errors.push(`Missing expected route slug '${slug}' in qa-cases.json.`);
        }
    }

    const featureById = new Map(typedBundles.features.map((feature) => [feature.id, feature]));
    const defectById = new Map(typedBundles.defects.map((defect) => [defect.id, defect]));
    const decisionById = new Map(typedBundles.decisions.map((decision) => [decision.id, decision]));
    const apiFieldById = new Map(typedBundles.apiFields.map((field) => [field.id, field]));
    const qaCaseById = new Map(typedBundles.qaCases.map((qaCase) => [qaCase.id, qaCase]));

    for (const expectedFeatureId of EXPECTED_FEATURE_IDS) {
        if (!featureById.has(expectedFeatureId)) {
            errors.push(`Missing expected feature record '${expectedFeatureId}' in features.json.`);
        }
    }

    for (const [featureId, expectedControls] of Object.entries(EXPECTED_FEATURE_CONTROLS)) {
        const feature = featureById.get(featureId);
        if (!feature) continue;
        for (const expectedControl of expectedControls) {
            if (!feature.controls.includes(expectedControl)) {
                errors.push(
                    `Missing expected control '${expectedControl}' on feature '${featureId}' in features.json.`,
                );
            }
        }
    }

    for (const expectedApiId of EXPECTED_API_FIELD_IDS) {
        if (!apiFieldById.has(expectedApiId)) {
            errors.push(`Missing expected API field record '${expectedApiId}' in api-fields.json.`);
        }
    }

    const validRouteTargets = new Set<string>(requiredRouteTargets);

    for (const feature of typedBundles.features) {
        if (!validRouteTargets.has(feature.routeSlug)) {
            errors.push(`Feature '${feature.id}' uses unrecognized routeSlug '${feature.routeSlug}'.`);
        }
        checkUniqueStrings(feature.controls, `feature '${feature.id}' controls`, errors);
        checkUniqueStrings(feature.panels, `feature '${feature.id}' panels`, errors);
        checkUniqueStrings(feature.testIds, `feature '${feature.id}' testIds`, errors);
        checkUniqueStrings(feature.defectIds, `feature '${feature.id}' defectIds`, errors);

        if (!decisionById.has(feature.designDecision)) {
            errors.push(
                `Feature '${feature.id}' references missing designDecision '${feature.designDecision}'.`,
            );
        }

        for (const relatedId of feature.relatedFeatureIds) {
            if (relatedId === feature.id) {
                errors.push(`Feature '${feature.id}' cannot list itself in relatedFeatureIds.`);
            } else if (!featureById.has(relatedId)) {
                errors.push(`Feature '${feature.id}' references orphan relatedFeatureId '${relatedId}'.`);
            }
        }

        for (const depId of feature.dependencies) {
            if (depId === feature.id) {
                errors.push(`Feature '${feature.id}' cannot depend on itself.`);
            } else if (!featureById.has(depId)) {
                errors.push(`Feature '${feature.id}' references orphan dependency '${depId}'.`);
            }
        }

        for (const testId of feature.testIds) {
            const qa = qaCaseById.get(testId);
            if (!qa) {
                errors.push(`Feature '${feature.id}' references orphan testId '${testId}'.`);
            } else if (qa.featureId !== feature.id) {
                errors.push(
                    `Feature '${feature.id}' lists testId '${testId}', which belongs to '${qa.featureId}'.`,
                );
            }
        }

        for (const defectId of feature.defectIds) {
            const defect = defectById.get(defectId);
            if (!defect) {
                errors.push(`Feature '${feature.id}' references orphan defectId '${defectId}'.`);
            } else if (defect.featureId !== feature.id) {
                errors.push(
                    `Feature '${feature.id}' lists defectId '${defectId}', whose featureId is '${defect.featureId}'.`,
                );
            }
        }

        const claimsVerifiedOrReleased =
            feature.status === "verified" ||
            feature.status === "released" ||
            feature.verification === "passed" ||
            feature.verification === "independently_verified";

        if (claimsVerifiedOrReleased) {
            if (
                feature.verification !== "passed" &&
                feature.verification !== "independently_verified"
            ) {
                errors.push(
                    `Feature '${feature.id}' has status '${feature.status}' while verification is '${feature.verification}'.`,
                );
            }
            if (feature.evidenceRefs.length === 0) {
                errors.push(
                    `Feature '${feature.id}' claims '${feature.status}' / '${feature.verification}' without evidenceRefs.`,
                );
            }
            for (const testId of feature.testIds) {
                const qa = qaCaseById.get(testId);
                if (!qa || qa.status !== "passed") {
                    errors.push(
                        `Feature '${feature.id}' claims '${feature.status}' / '${feature.verification}' while QA case '${testId}' has status '${qa?.status ?? "missing"}'.`,
                    );
                } else if (qa.artifactRefs.length === 0) {
                    errors.push(
                        `Feature '${feature.id}' claims '${feature.status}' while QA case '${testId}' has empty artifactRefs.`,
                    );
                }
            }
            for (const defectId of feature.defectIds) {
                const defect = defectById.get(defectId);
                if (
                    defect &&
                    defect.status !== "verified" &&
                    defect.status !== "released" &&
                    defect.confidence !== "disproved" &&
                    defect.confidence !== "intentional"
                ) {
                    errors.push(
                        `Feature '${feature.id}' claims '${feature.status}' while linked defect '${defectId}' remains '${defect.status}'.`,
                    );
                }
            }
        }
    }

    for (const defect of typedBundles.defects) {
        if (!validRouteTargets.has(defect.routeSlug)) {
            errors.push(`Defect '${defect.id}' uses unrecognized routeSlug '${defect.routeSlug}'.`);
        }
        const ownerFeature = featureById.get(defect.featureId);
        if (!ownerFeature) {
            errors.push(`Defect '${defect.id}' references orphan featureId '${defect.featureId}'.`);
        } else if (!ownerFeature.defectIds.includes(defect.id)) {
            errors.push(
                `Defect '${defect.id}' targets feature '${ownerFeature.id}', which omits '${defect.id}' from defectIds.`,
            );
        }

        for (const retestId of defect.retestIds) {
            if (!qaCaseById.has(retestId)) {
                errors.push(`Defect '${defect.id}' references orphan retestId '${retestId}'.`);
            }
        }

        const defectClaimsClosed =
            (defect.status === "verified" || defect.status === "released") &&
            defect.confidence !== "disproved" &&
            defect.confidence !== "intentional";

        if (defectClaimsClosed) {
            if (!defect.verifiedRootCause || !defect.fixSummary) {
                errors.push(
                    `Defect '${defect.id}' is marked '${defect.status}' without verifiedRootCause and fixSummary.`,
                );
            }
            if (
                defect.verification !== "passed" &&
                defect.verification !== "independently_verified"
            ) {
                errors.push(
                    `Defect '${defect.id}' is marked '${defect.status}' while verification is '${defect.verification}'.`,
                );
            }
            for (const retestId of defect.retestIds) {
                const qa = qaCaseById.get(retestId);
                if (!qa || qa.status !== "passed") {
                    errors.push(
                        `Defect '${defect.id}' is marked '${defect.status}' while retest '${retestId}' has status '${qa?.status ?? "missing"}'.`,
                    );
                }
            }
        }
    }

    for (const qaCase of typedBundles.qaCases) {
        if (!validRouteTargets.has(qaCase.routeSlug)) {
            errors.push(`QA case '${qaCase.id}' uses unrecognized routeSlug '${qaCase.routeSlug}'.`);
        }
        const ownerFeature = featureById.get(qaCase.featureId);
        if (!ownerFeature) {
            errors.push(`QA case '${qaCase.id}' references orphan featureId '${qaCase.featureId}'.`);
        } else {
            if (!ownerFeature.testIds.includes(qaCase.id)) {
                errors.push(
                    `QA case '${qaCase.id}' targets feature '${ownerFeature.id}', which omits '${qaCase.id}' from testIds.`,
                );
            }
            if (!ownerFeature.controls.includes(qaCase.control)) {
                errors.push(
                    `QA case '${qaCase.id}' references omitted or unknown control '${qaCase.control}' on feature '${ownerFeature.id}'.`,
                );
            }
        }
        if (qaCase.status === "passed" && qaCase.artifactRefs.length === 0) {
            errors.push(`QA case '${qaCase.id}' has status 'passed' without artifactRefs.`);
        }
    }

    for (const field of typedBundles.apiFields) {
        if (field.disposition === "upgrade_planned" && !field.plannedUpgrade) {
            errors.push(
                `API field '${field.id}' (${field.path}) has disposition 'upgrade_planned' without plannedUpgrade.`,
            );
        }
        if (
            field.privacyScope === "excluded_cosmetic" &&
            field.disposition !== "intentionally_excluded"
        ) {
            errors.push(
                `API field '${field.id}' has privacyScope 'excluded_cosmetic' with incompatible disposition '${field.disposition}'.`,
            );
        }
        if (field.privacyScope === "non_retained_join_key" && field.disposition === "integrated") {
            errors.push(
                `API field '${field.id}' has privacyScope 'non_retained_join_key' and cannot claim 'integrated' disposition.`,
            );
        }
        if (field.disposition === "integrated" && field.consumers.length === 0) {
            errors.push(
                `API field '${field.id}' claims 'integrated' disposition with empty consumers[].`,
            );
        }
        if (
            (field.disposition === "integrated" || field.disposition === "upgrade_planned") &&
            !field.testId
        ) {
            errors.push(
                `API field '${field.id}' (${field.disposition}) requires a linked testId.`,
            );
        }
        if (field.testId && !qaCaseById.has(field.testId)) {
            errors.push(`API field '${field.id}' references orphan testId '${field.testId}'.`);
        }
    }

    for (const decision of typedBundles.decisions) {
        for (const relatedId of decision.relatedIds) {
            if (!globalIds.has(relatedId)) {
                errors.push(`Decision '${decision.id}' references orphan relatedId '${relatedId}'.`);
            }
        }
    }

    for (const research of typedBundles.research) {
        for (const coveredId of research.coveredEntityIds) {
            if (!globalIds.has(coveredId)) {
                errors.push(
                    `Research record '${research.id}' references orphan coveredEntityId '${coveredId}'.`,
                );
            }
        }
    }

    if (options?.repoRoot) {
        const root = options.repoRoot;
        for (const feature of typedBundles.features) {
            for (const ref of feature.evidenceRefs) {
                checkRepoRelativePathExists(root, ref, `feature '${feature.id}' evidenceRefs`, errors);
            }
        }
        for (const defect of typedBundles.defects) {
            for (const anchor of defect.fileAnchors) {
                checkRepoRelativePathExists(root, anchor, `defect '${defect.id}' fileAnchors`, errors);
            }
            const inlinePaths = defect.fixSummary?.match(/\b(?:src|scripts|docs)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+\b/g) ?? [];
            for (const p of inlinePaths) {
                checkRepoRelativePathExists(root, p, `defect '${defect.id}' fixSummary`, errors);
            }
        }
        for (const qa of typedBundles.qaCases) {
            checkRepoRelativePathExists(root, qa.fixture, `QA case '${qa.id}' fixture`, errors);
            for (const ref of qa.artifactRefs) {
                checkRepoRelativePathExists(root, ref, `QA case '${qa.id}' artifactRefs`, errors);
            }
        }
        for (const field of typedBundles.apiFields) {
            for (const consumer of field.consumers) {
                checkRepoRelativePathExists(root, consumer, `API field '${field.id}' consumers`, errors);
            }
        }
    }

    const expectedCounts = computeProductTrackerCounts(typedBundles);
    if (expectedCounts.qaExpected !== expectedCounts.qaPassed + expectedCounts.qaUncovered) {
        errors.push(
            `Contradictory QA totals: qaExpected (${expectedCounts.qaExpected}) != qaPassed (${expectedCounts.qaPassed}) + qaUncovered (${expectedCounts.qaUncovered}).`,
        );
    }

    if (providedCounts) {
        for (const key of Object.keys(expectedCounts) as Array<keyof ProductTrackerCounts>) {
            const candidateValue = providedCounts[key];
            if (candidateValue !== undefined && candidateValue !== expectedCounts[key]) {
                errors.push(
                    `Contradictory tracker count '${key}': expected ${expectedCounts[key]} from ID sets, got ${candidateValue}.`,
                );
            }
        }
    }

    if (options?.requireReleaseReady) {
        if (expectedCounts.openDefects > 0) {
            errors.push(`Release readiness failed: ${expectedCounts.openDefects} defect(s) remain open.`);
        }
        if (expectedCounts.qaUncovered > 0 || expectedCounts.qaFailed > 0) {
            errors.push(
                `Release readiness failed: QA matrix has ${expectedCounts.qaUncovered} uncovered and ${expectedCounts.qaFailed} failed case(s).`,
            );
        }
        if (expectedCounts.apiFieldsUpgradePlanned > 0) {
            errors.push(
                `Release readiness failed: ${expectedCounts.apiFieldsUpgradePlanned} API field(s) remain in 'upgrade_planned' disposition.`,
            );
        }
        for (const feature of typedBundles.features) {
            if (feature.status !== "verified" && feature.status !== "released") {
                errors.push(
                    `Release readiness failed: feature '${feature.id}' has status '${feature.status}' (expected 'verified' or 'released').`,
                );
            }
        }
        for (const budget of typedBundles.performanceAndGates.performanceBudgets) {
            if (budget.status !== "passing") {
                errors.push(
                    `Release readiness failed: performance budget '${budget.id}' has status '${budget.status}'.`,
                );
            } else if (budget.candidateP95 === null || budget.candidateP95 > budget.ceilingP95) {
                errors.push(
                    `Release readiness failed: performance budget '${budget.id}' candidateP95 (${budget.candidateP95}) exceeds ceiling (${budget.ceilingP95}).`,
                );
            }
        }
        const preReleaseGateShas = new Set<string>();
        for (const gate of typedBundles.performanceAndGates.releaseGates) {
            if (gate.requiredForRelease && gate.milestone !== "M5" && gate.status !== "passing") {
                errors.push(
                    `Release readiness failed: pre-release gate '${gate.id}' (${gate.milestone}) has status '${gate.status}'.`,
                );
            }
            if (gate.requiredForRelease && gate.milestone !== "M5") {
                if (!gate.lastRunSha || !/^[0-9a-f]{40}$/.test(gate.lastRunSha)) {
                    errors.push(
                        `Release readiness failed: pre-release gate '${gate.id}' lacks a 40-hex lastRunSha (got '${gate.lastRunSha ?? ""}').`,
                    );
                } else {
                    preReleaseGateShas.add(gate.lastRunSha);
                }
            }
        }
        if (preReleaseGateShas.size > 1) {
            errors.push(
                `Release readiness failed: incompatible pre-release gate lastRunSha values (${Array.from(preReleaseGateShas).join(", ")}).`,
            );
        }

        if (options?.repoRoot && preReleaseGateShas.size === 1) {
            const testedRuntimeSha = Array.from(preReleaseGateShas)[0]!;
            const root = options.repoRoot;
            const perfEvidencePath = path.join(
                root,
                "docs",
                "product",
                "evidence",
                "performance-30run-paired.json",
            );
            const matrixEvidencePath = path.join(
                root,
                "docs",
                "product",
                "evidence",
                "e2e-matrix-summary.json",
            );
            const liveEvidencePath = path.join(
                root,
                "docs",
                "product",
                "evidence",
                "live-pages-verification.json",
            );

            if (!fs.existsSync(perfEvidencePath)) {
                errors.push(
                    `Release readiness failed: missing performance evidence '${perfEvidencePath}'.`,
                );
            } else {
                try {
                    const perfJson = JSON.parse(fs.readFileSync(perfEvidencePath, "utf8")) as {
                        ok?: boolean;
                        machineProfile?: {
                            commitSha?: string;
                            config?: {
                                runs?: number;
                                coldLoadRuns?: number;
                                workerRuns?: number;
                            };
                        };
                        pairedBaseline?: {
                            machineProfile?: {
                                commitSha?: string;
                            };
                        };
                        results?: {
                            routeSwitching?: {
                                desktop?: { byRoute?: Record<string, unknown> };
                                mobile?: { byRoute?: Record<string, unknown> };
                            };
                        };
                    };
                    if (perfJson.ok !== true) {
                        errors.push(
                            "Release readiness failed: performance-30run-paired.json has ok !== true.",
                        );
                    }
                    if (perfJson.machineProfile?.commitSha !== testedRuntimeSha) {
                        errors.push(
                            `Release readiness failed: performance-30run-paired.json commitSha (${perfJson.machineProfile?.commitSha ?? "missing"}) != testedRuntimeSha (${testedRuntimeSha}).`,
                        );
                    }
                    if (perfJson.pairedBaseline?.machineProfile?.commitSha !== expectedBaseline) {
                        errors.push(
                            `Release readiness failed: performance-30run-paired.json pairedBaseline.machineProfile.commitSha (${perfJson.pairedBaseline?.machineProfile?.commitSha ?? "missing"}) != expected baseline (${expectedBaseline}).`,
                        );
                    }
                    const cfg = perfJson.machineProfile?.config;
                    if (
                        (cfg?.runs ?? 0) < 30 ||
                        (cfg?.coldLoadRuns ?? 0) < 30 ||
                        (cfg?.workerRuns ?? 0) < 30
                    ) {
                        errors.push(
                            `Release readiness failed: performance-30run-paired.json requires runs>=30, coldLoadRuns>=30, workerRuns>=30 (got runs=${cfg?.runs ?? 0}, coldLoadRuns=${cfg?.coldLoadRuns ?? 0}, workerRuns=${cfg?.workerRuns ?? 0}).`,
                        );
                    }
                    const deskRoutes = Object.keys(
                        perfJson.results?.routeSwitching?.desktop?.byRoute ?? {},
                    );
                    const mobRoutes = Object.keys(
                        perfJson.results?.routeSwitching?.mobile?.byRoute ?? {},
                    );
                    for (const slug of EXPECTED_CANONICAL_ROUTE_SLUGS) {
                        if (!deskRoutes.includes(slug) || !mobRoutes.includes(slug)) {
                            errors.push(
                                `Release readiness failed: performance-30run-paired.json omits canonical route '${slug}' from desktop/mobile routeSwitching benchmark.`,
                            );
                        }
                    }
                } catch (err) {
                    errors.push(
                        `Release readiness failed: could not parse performance-30run-paired.json (${err instanceof Error ? err.message : String(err)}).`,
                    );
                }
            }

            if (!fs.existsSync(matrixEvidencePath)) {
                errors.push(
                    `Release readiness failed: missing E2E matrix evidence '${matrixEvidencePath}'.`,
                );
            } else {
                try {
                    const matrixJson = JSON.parse(fs.readFileSync(matrixEvidencePath, "utf8")) as {
                        baselineSha?: string;
                        candidateSha?: string;
                        counts?: {
                            expected?: number;
                            passed?: number;
                            failed?: number;
                            missing?: number;
                        };
                    };
                    if (matrixJson.baselineSha !== expectedBaseline) {
                        errors.push(
                            `Release readiness failed: e2e-matrix-summary.json baselineSha (${matrixJson.baselineSha ?? "missing"}) != expected baseline (${expectedBaseline}).`,
                        );
                    }
                    if (matrixJson.candidateSha !== testedRuntimeSha) {
                        errors.push(
                            `Release readiness failed: e2e-matrix-summary.json candidateSha (${matrixJson.candidateSha ?? "missing"}) != testedRuntimeSha (${testedRuntimeSha}).`,
                        );
                    }
                    if (
                        (matrixJson.counts?.failed ?? 1) !== 0 ||
                        (matrixJson.counts?.missing ?? 1) !== 0 ||
                        (matrixJson.counts?.passed ?? 0) !== (matrixJson.counts?.expected ?? -1) ||
                        (matrixJson.counts?.passed ?? 0) < 400
                    ) {
                        errors.push(
                            `Release readiness failed: e2e-matrix-summary.json counts invalid (${JSON.stringify(matrixJson.counts ?? {})}).`,
                        );
                    }
                } catch (err) {
                    errors.push(
                        `Release readiness failed: could not parse e2e-matrix-summary.json (${err instanceof Error ? err.message : String(err)}).`,
                    );
                }
            }

            const m5Gate = typedBundles.performanceAndGates.releaseGates.find(
                (g) => g.milestone === "M5",
            );
            if (m5Gate?.status === "passing") {
                if (!fs.existsSync(liveEvidencePath)) {
                    errors.push(
                        `Release readiness failed: M5 gate is passing but '${liveEvidencePath}' is missing.`,
                    );
                } else {
                    try {
                        const liveJson = JSON.parse(fs.readFileSync(liveEvidencePath, "utf8")) as {
                            featureCommitSha?: string;
                            mergedMainSha?: string;
                            liveMatrix?: Array<{
                                appConsoleErrors?: number;
                                pageErrors?: number;
                                pagesHttpErrors?: number;
                            }>;
                        };
                        if (liveJson.featureCommitSha !== testedRuntimeSha) {
                            errors.push(
                                `Release readiness failed: live-pages-verification.json featureCommitSha (${liveJson.featureCommitSha ?? "missing"}) != testedRuntimeSha (${testedRuntimeSha}).`,
                            );
                        }
                        if (!liveJson.mergedMainSha || !/^[0-9a-f]{40}$/.test(liveJson.mergedMainSha)) {
                            errors.push(
                                `Release readiness failed: live-pages-verification.json mergedMainSha is invalid (${liveJson.mergedMainSha ?? "missing"}).`,
                            );
                        }
                        if (!Array.isArray(liveJson.liveMatrix) || liveJson.liveMatrix.length < 4) {
                            errors.push(
                                "Release readiness failed: live-pages-verification.json requires >=4 multi-engine liveMatrix entries.",
                            );
                        }
                    } catch (err) {
                        errors.push(
                            `Release readiness failed: could not parse live-pages-verification.json (${err instanceof Error ? err.message : String(err)}).`,
                        );
                    }
                }
            }

            try {
                execFileSync("git", ["cat-file", "-e", `${testedRuntimeSha}^{commit}`], {
                    cwd: root,
                    stdio: "ignore",
                });
                const runtimeDiff = execFileSync(
                    "git",
                    [
                        "diff",
                        "--name-only",
                        testedRuntimeSha,
                        "HEAD",
                        "--",
                        "index.html",
                        "package.json",
                        "package-lock.json",
                        "public",
                        "scripts/build",
                        "vite.config.ts",
                        "src",
                        ":(exclude)src/dev/tracker",
                    ],
                    { cwd: root, encoding: "utf8" },
                ).trim();
                if (runtimeDiff.length > 0) {
                    errors.push(
                        `Release readiness failed: runtime files changed after testedRuntimeSha (${testedRuntimeSha}): ${runtimeDiff.split(/\r?\n/).join(", ")}.`,
                    );
                }
            } catch {
                // Skip git diff check only when commit is unavailable in shallow CI fetch
            }
        }
    }

    if (errors.length > 0) {
        return { ok: false, errors, snapshot: null };
    }

    const snapshot = assembleProductTrackerSnapshot(typedBundles, expectedBaseline);
    return { ok: true, errors: [], snapshot };
}

export function loadTrackerShardBundlesFromDisk(
    repoRoot: string,
): Partial<Record<TrackerShardKey, unknown>> {
    const shardsDir = path.join(repoRoot, "src", "dev", "tracker", "shards");
    const result: Partial<Record<TrackerShardKey, unknown>> = {};
    for (const key of REQUIRED_SHARD_KEYS) {
        const shardPath = path.join(shardsDir, SHARD_FILENAMES_BY_KEY[key]);
        if (fs.existsSync(shardPath)) {
            result[key] = JSON.parse(fs.readFileSync(shardPath, "utf8")) as unknown;
        }
    }
    return result;
}

const MILESTONE_ORDER: readonly MilestoneId[] = ["M0", "M1", "M2", "M3", "M4", "M5"];

const MILESTONE_TITLES: Record<MilestoneId, string> = {
    M0: "Baseline Reconciliation, Schema-Validated Tracker & Dev Dashboard",
    M1: "Descendia 21-Infernum Workflow & Unified CatalogThumb Proof",
    M2: "Shared Data, Star Chart, Relics, Account, Shell A11y & Performance Foundations",
    M3: "Complete Product Area Depth Recovery & Approved Additions",
    M4: "Integrated Candidate Freeze, Exhaustive Matrix & Emulator Gates",
    M5: "Protected PR Release, Rehearsed Rollback & Live Pages Verification",
};

export function renderStatusMarkdown(snapshot: ProductTrackerSnapshot): string {
    const { counts } = snapshot;
    const activeFeatures = snapshot.features.filter(
        (f) => f.status === "active" || f.status === "implemented" || f.status === "reopened",
    );
    const p0OpenDefects = snapshot.defects.filter(
        (d) =>
            d.severity === "P0" &&
            d.status !== "verified" &&
            d.status !== "released" &&
            d.confidence !== "disproved",
    );
    const nextQaCases = snapshot.qaCases.filter((q) => q.status !== "passed");

    const milestoneRows = MILESTONE_ORDER.map((milestone) => {
        const mFeatures = snapshot.features.filter((f) => f.milestone === milestone);
        const mVerified = mFeatures.filter(
            (f) => f.status === "verified" || f.status === "released",
        ).length;
        const mDefects = snapshot.defects.filter(
            (d) =>
                d.milestone === milestone &&
                d.status !== "verified" &&
                d.status !== "released" &&
                d.confidence !== "disproved",
        ).length;
        const mGates = snapshot.releaseGates.filter((g) => g.milestone === milestone);
        const mGatesPass = mGates.filter((g) => g.status === "passing").length;
        const stateLabel =
            mFeatures.length > 0
                ? mVerified === mFeatures.length && mDefects === 0 && mGatesPass === mGates.length
                    ? "Verified"
                    : mFeatures.some(
                            (f) =>
                                f.status === "active" ||
                                f.status === "implemented" ||
                                f.status === "reopened",
                        ) ||
                        mVerified > 0 ||
                        mGatesPass > 0
                      ? "Active"
                      : "Planned"
                : mDefects === 0 && mGates.length > 0 && mGatesPass === mGates.length
                  ? "Verified"
                  : mGatesPass > 0
                    ? "Active"
                    : "Pending";
        return `| \`${milestone}\` | ${MILESTONE_TITLES[milestone]} | ${stateLabel} | ${mVerified} / ${mFeatures.length} | ${mDefects} | ${mGatesPass} / ${mGates.length} |`;
    }).join("\n");

    const testedRuntimeSha =
        snapshot.releaseGates.find((g) => g.milestone !== "M5" && g.lastRunSha)?.lastRunSha ??
        "pending";

    return `# Tenno-Hub Product Overhaul — Live Status

- **Repository:** \`Appl3Tree/Tenno-Hub\`
- **Target Release Branch:** \`main\` (protected PR workflow; intermediate work kept off \`main\`)
- **Tested Candidate Runtime SHA:** \`${testedRuntimeSha}\`
- **Pinned Baseline SHA:** \`${snapshot.baselineSha}\`
- **Tracker Schema:** \`v${snapshot.schemaVersion}\` (\`${snapshot.generatedFromShards.join(", ")}\`)
- **Active Batch:** \`${
        counts.releaseGatesPassing === counts.releaseGatesTotal && counts.openDefects === 0 && counts.qaUncovered === 0
            ? `M5 Release Complete — All ${counts.releaseGatesTotal} Gates Passing & Live Verified`
            : counts.openDefects === 0 && counts.qaUncovered === 0
              ? "M4/M5 Release Candidate — All Pre-Release Gates Passing"
              : "Active Overhaul Implementation"
    }\`

## Milestone Progress

| Milestone | Scope | State | Verified Features | Open Defects | Passing Gates |
|---|---|---|---:|---:|---:|
${milestoneRows}

## Deterministic Snapshot Counts

| Dimension | Metric | Value |
|---|---|---:|
| Features | \`totalFeatures\` | ${counts.totalFeatures} |
| Features | \`verifiedFeatures\` | ${counts.verifiedFeatures} |
| Features | \`proposedAdditions\` | ${counts.proposedAdditions} |
| Defects | \`openDefects\` | ${counts.openDefects} |
| Defects | \`p0Defects\` | ${counts.p0Defects} |
| Defects | \`p1Defects\` | ${counts.p1Defects} |
| Defects | \`regressions\` | ${counts.regressions} |
| Evidence | \`researchRecords\` | ${counts.researchRecords} |
| API Accountability | \`apiFieldsTotal\` | ${counts.apiFieldsTotal} |
| API Accountability | \`apiFieldsIntegrated\` | ${counts.apiFieldsIntegrated} |
| API Accountability | \`apiFieldsUpgradePlanned\` | ${counts.apiFieldsUpgradePlanned} |
| QA Matrix | \`qaExpected\` | ${counts.qaExpected} |
| QA Matrix | \`qaPassed\` | ${counts.qaPassed} |
| QA Matrix | \`qaFailed\` | ${counts.qaFailed} |
| QA Matrix | \`qaUncovered\` | ${counts.qaUncovered} |
| Release Gates | \`releaseGatesPassing\` / \`releaseGatesTotal\` | ${counts.releaseGatesPassing} / ${counts.releaseGatesTotal} |

## Active Features Underway

${activeFeatures.length > 0 ? activeFeatures.map((f) => `- \`${f.id}\` (\`${f.milestone}\`, \`${f.routeSlug}\`, status \`${f.status}\`, owner \`${f.owner}\`) — ${f.nextAction}`).join("\n") : `_None — all ${counts.totalFeatures} tracked features verified._`}

## Next Unverified QA Obligations

${nextQaCases.length > 0 ? nextQaCases.map((q) => `- \`${q.id}\` (\`${q.featureId}\` @ \`${q.routeSlug}\`, \`${q.inputMode}\`, status \`${q.status}\`) — ${q.control}`).join("\n") : `_None — all ${counts.qaExpected} QA obligations passed._`}

## Open P0 Defects (${p0OpenDefects.length})

${p0OpenDefects.length > 0 ? p0OpenDefects.map((d) => `- \`${d.id}\` (\`${d.milestone}\`, \`${d.featureId}\`, \`${d.fileAnchors[0]}\`) — ${d.title}`).join("\n") : "_None — 0 open defects._"}

## Resume & Verification Commands

\`\`\`bash
npx tsx scripts/verifyProductTracker.ts
npx tsx scripts/verifyProductTracker.ts --write-docs
npx vitest run scripts/__tests__/verifyProductTracker.test.ts
npx tsc -b && npm run lint && npm run build
\`\`\`
`;
}

export function renderTrackerSummaryMarkdown(snapshot: ProductTrackerSnapshot): string {
    const { counts } = snapshot;
    const allRouteTargets = [...EXPECTED_CANONICAL_ROUTE_SLUGS, "#search-detail"];
    const routeRows = allRouteTargets
        .map((slug) => {
            const rFeatures = snapshot.features.filter((f) => f.routeSlug === slug);
            const rDefects = snapshot.defects.filter((d) => d.routeSlug === slug);
            const rQa = snapshot.qaCases.filter((q) => q.routeSlug === slug);
            return `| \`${slug}\` | ${rFeatures.map((f) => `\`${f.id}\``).join(", ")} | ${rDefects.length} | ${rQa.length} |`;
        })
        .join("\n");

    const featureRows = snapshot.features
        .map((f) => {
            const flags = [
                f.historicalCapability ? "historical" : "",
                f.isProposedAddition ? "proposed" : "",
            ]
                .filter(Boolean)
                .join(", ") || "core";
            return `| \`${f.id}\` | \`${f.milestone}\` | \`${f.routeSlug}\` | \`${f.priority}\` | \`${f.status}\` | \`${f.verification}\` | ${f.defectIds.length} | ${f.testIds.length} | ${flags} |`;
        })
        .join("\n");

    const defectRows = snapshot.defects
        .map(
            (d) =>
                `| \`${d.id}\` | \`${d.severity}\` | \`${d.milestone}\` | \`${d.featureId}\` | \`${d.status}\` | \`${d.isRegression ? "yes" : "no"}\` | \`${d.fileAnchors[0]}\` | ${d.title} |`,
        )
        .join("\n");

    const apiRows = snapshot.apiFields
        .map(
            (a) =>
                `| \`${a.id}\` | \`${a.sourceName}\` | \`${a.path}\` | \`${a.disposition}\` | \`${a.privacyScope}\` | \`${a.verification}\` | \`${a.testId ?? "—"}\` |`,
        )
        .join("\n");

    const researchRows = snapshot.research
        .map(
            (r) =>
                `| \`${r.id}\` | \`${r.sourceAuthority}\` | \`${r.patchVersion}\` | [Link](${r.sourceUrl}) | ${r.topic} |`,
        )
        .join("\n");

    const decisionRows = snapshot.decisions
        .map(
            (d) =>
                `| \`${d.id}\` | \`${d.status}\` | \`${d.date}\` | \`${d.requiresUserApproval ? "yes" : "no"}\` | ${d.title} |`,
        )
        .join("\n");

    const budgetRows = snapshot.performanceBudgets
        .map(
            (b) =>
                `| \`${b.id}\` | ${b.workload} | ${b.ceilingP95} ${b.unit} | ${b.runsRequired} | \`${b.status}\` |`,
        )
        .join("\n");

    const gateRows = snapshot.releaseGates
        .map(
            (g) =>
                `| \`${g.id}\` | \`${g.milestone}\` | \`${g.status}\` | \`${g.requiredForRelease ? "yes" : "no"}\` | \`${g.command}\` |`,
        )
        .join("\n");

    return `# Tenno-Hub Product Tracker Summary

Generated deterministically from \`src/dev/tracker/shards/*.json\` against baseline \`${snapshot.baselineSha}\`.

- **Features:** ${counts.totalFeatures} total (${counts.verifiedFeatures} verified, ${counts.proposedAdditions} proposed additions)
- **Defects:** ${counts.openDefects} open (${counts.p0Defects} P0, ${counts.p1Defects} P1, ${counts.regressions} regressions)
- **API Fields:** ${counts.apiFieldsTotal} tracked (${counts.apiFieldsIntegrated} integrated, ${counts.apiFieldsUpgradePlanned} upgrade planned)
- **QA Expectation Cases:** ${counts.qaExpected} expected (${counts.qaPassed} passed, ${counts.qaFailed} failed, ${counts.qaUncovered} uncovered)
- **Research & Decisions:** ${counts.researchRecords} primary citations, ${snapshot.decisions.length} architectural decisions
- **Release Gates:** ${counts.releaseGatesPassing} / ${counts.releaseGatesTotal} passing

## Canonical Route & Overlay Coverage (${EXPECTED_CANONICAL_ROUTE_SLUGS.length} Canonical Slugs + \`#search-detail\`)

| Route / Surface | Features | Linked Defects | QA Cases |
|---|---|---:|---:|
${routeRows}

## Feature & Capability Registry (${snapshot.features.length})

| ID | Milestone | Route | Priority | Status | Verification | Defects | QA Cases | Scope |
|---|---|---|---|---|---|---:|---:|---|
${featureRows}

## Verified Baseline Defect Ledger (${snapshot.defects.length})

| ID | Sev | Milestone | Feature | Status | Regression | Primary Anchor | Title |
|---|---|---|---|---|---|---|---|
${defectRows}

## API Source Field Accountability (${snapshot.apiFields.length})

| ID | Source | Path | Disposition | Privacy | Verification | Test ID |
|---|---|---|---|---|---|---|
${apiRows}

## Primary Warframe & Standards Research (${snapshot.research.length})

| ID | Authority | Version | Source | Topic |
|---|---|---|---|---|
${researchRows}

## Architectural & Product Decisions (${snapshot.decisions.length})

| ID | Status | Date | Approval Needed | Title |
|---|---|---|---|---|
${decisionRows}

## Performance Budgets (${snapshot.performanceBudgets.length})

| ID | Workload | P95 Ceiling | Runs | Status |
|---|---|---:|---:|---|
${budgetRows}

## Mandatory Release Gates (${snapshot.releaseGates.length})

| ID | Milestone | Status | Required | Command |
|---|---|---|---|---|
${gateRows}
`;
}

function runCli(argv: readonly string[]): void {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const writeDocs = argv.includes("--write-docs");
    const requireReleaseReady = argv.includes("--require-release-ready");
    const bundles = loadTrackerShardBundlesFromDisk(repoRoot);
    const verification = verifyTrackerBundles(bundles, BASELINE_COMMIT_SHA, undefined, {
        requireReleaseReady,
        repoRoot,
    });

    if (!verification.ok || !verification.snapshot) {
        process.stderr.write(
            `Product tracker verification FAILED (${verification.errors.length} error(s)):\n` +
                verification.errors.map((err) => `  - ${err}`).join("\n") +
                "\n",
        );
        process.exit(1);
    }

    if (writeDocs) {
        const productDocsDir = path.join(repoRoot, "docs", "product");
        fs.mkdirSync(productDocsDir, { recursive: true });
        fs.writeFileSync(
            path.join(productDocsDir, "STATUS.md"),
            renderStatusMarkdown(verification.snapshot),
            "utf8",
        );
        fs.writeFileSync(
            path.join(productDocsDir, "TRACKER_SUMMARY.md"),
            renderTrackerSummaryMarkdown(verification.snapshot),
            "utf8",
        );
    }

    const { counts } = verification.snapshot;
    process.stdout.write(
        `Product tracker verified OK: ${counts.totalFeatures} features across ${EXPECTED_CANONICAL_ROUTE_SLUGS.length} canonical routes + #search-detail, ` +
            `${counts.openDefects} open defects (${counts.p0Defects} P0, ${counts.p1Defects} P1), ` +
            `${counts.apiFieldsTotal} API fields, ${counts.qaExpected} QA cases, ${counts.releaseGatesTotal} release gates` +
            (writeDocs ? " (wrote STATUS.md and TRACKER_SUMMARY.md).\n" : ".\n"),
    );
}

const currentModulePath = path.resolve(fileURLToPath(import.meta.url));
const invokedScriptPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedScriptPath === currentModulePath) {
    runCli(process.argv.slice(2));
}
