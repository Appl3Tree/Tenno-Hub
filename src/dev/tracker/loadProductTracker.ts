import { z } from "zod";
import apiFieldsRaw from "./shards/api-fields.json";
import decisionsRaw from "./shards/decisions.json";
import defectsRaw from "./shards/defects.json";
import featuresRaw from "./shards/features.json";
import performanceAndGatesRaw from "./shards/performance-and-gates.json";
import qaCasesRaw from "./shards/qa-cases.json";
import researchRaw from "./shards/research.json";
import {
    ApiSourceFieldSummarySchema,
    BASELINE_COMMIT_SHA,
    DecisionRecordSchema,
    DefectRecordSchema,
    EXPECTED_TRACKER_SHARDS,
    FeatureRecordSchema,
    PerformanceAndGatesShardSchema,
    ProductTrackerSnapshotSchema,
    QaExpectationCaseSchema,
    ResearchRecordSchema,
    type ProductTrackerCounts,
    type ProductTrackerSnapshot,
    type TrackerShardBundles,
} from "./trackerTypes";

const FeaturesShardSchema = z.array(FeatureRecordSchema).min(1);
const DefectsShardSchema = z.array(DefectRecordSchema).min(1);
const ResearchShardSchema = z.array(ResearchRecordSchema).min(1);
const DecisionsShardSchema = z.array(DecisionRecordSchema).min(1);
const ApiFieldsShardSchema = z.array(ApiSourceFieldSummarySchema).min(1);
const QaCasesShardSchema = z.array(QaExpectationCaseSchema).min(1);

export function computeProductTrackerCounts(bundles: TrackerShardBundles): ProductTrackerCounts {
    const featureIds = new Set<string>();
    const verifiedFeatureIds = new Set<string>();
    const proposedAdditionIds = new Set<string>();
    for (const feature of bundles.features) {
        featureIds.add(feature.id);
        if (feature.status === "verified" || feature.status === "released") {
            verifiedFeatureIds.add(feature.id);
        }
        if (feature.isProposedAddition === true) {
            proposedAdditionIds.add(feature.id);
        }
    }

    const openDefectIds = new Set<string>();
    const p0DefectIds = new Set<string>();
    const p1DefectIds = new Set<string>();
    const regressionIds = new Set<string>();
    for (const defect of bundles.defects) {
        const isOpen =
            defect.status !== "verified" &&
            defect.status !== "released" &&
            defect.confidence !== "disproved";
        if (isOpen) {
            openDefectIds.add(defect.id);
            if (defect.severity === "P0") p0DefectIds.add(defect.id);
            if (defect.severity === "P1") p1DefectIds.add(defect.id);
        }
        if (defect.isRegression === true) {
            regressionIds.add(defect.id);
        }
    }

    const researchIds = new Set(bundles.research.map((entry) => entry.id));

    const apiFieldIds = new Set<string>();
    const apiIntegratedIds = new Set<string>();
    const apiUpgradePlannedIds = new Set<string>();
    for (const field of bundles.apiFields) {
        apiFieldIds.add(field.id);
        if (field.disposition === "integrated") apiIntegratedIds.add(field.id);
        if (field.disposition === "upgrade_planned") apiUpgradePlannedIds.add(field.id);
    }

    const qaExpectedIds = new Set<string>();
    const qaPassedIds = new Set<string>();
    const qaFailedIds = new Set<string>();
    const qaUncoveredIds = new Set<string>();
    for (const qaCase of bundles.qaCases) {
        qaExpectedIds.add(qaCase.id);
        if (qaCase.status === "passed") {
            qaPassedIds.add(qaCase.id);
        } else {
            qaUncoveredIds.add(qaCase.id);
            if (qaCase.status === "failed") {
                qaFailedIds.add(qaCase.id);
            }
        }
    }

    const releaseGateIds = new Set<string>();
    const releaseGatesPassingIds = new Set<string>();
    for (const gate of bundles.performanceAndGates.releaseGates) {
        releaseGateIds.add(gate.id);
        if (gate.status === "passing") {
            releaseGatesPassingIds.add(gate.id);
        }
    }

    return {
        totalFeatures: featureIds.size,
        verifiedFeatures: verifiedFeatureIds.size,
        openDefects: openDefectIds.size,
        p0Defects: p0DefectIds.size,
        p1Defects: p1DefectIds.size,
        regressions: regressionIds.size,
        proposedAdditions: proposedAdditionIds.size,
        researchRecords: researchIds.size,
        apiFieldsTotal: apiFieldIds.size,
        apiFieldsIntegrated: apiIntegratedIds.size,
        apiFieldsUpgradePlanned: apiUpgradePlannedIds.size,
        qaExpected: qaExpectedIds.size,
        qaPassed: qaPassedIds.size,
        qaFailed: qaFailedIds.size,
        qaUncovered: qaUncoveredIds.size,
        releaseGatesPassing: releaseGatesPassingIds.size,
        releaseGatesTotal: releaseGateIds.size,
    };
}

export function assembleProductTrackerSnapshot(
    bundles: TrackerShardBundles,
    baselineSha: string = BASELINE_COMMIT_SHA,
): ProductTrackerSnapshot {
    const snapshot: ProductTrackerSnapshot = {
        schemaVersion: 1,
        baselineSha,
        generatedFromShards: [...EXPECTED_TRACKER_SHARDS],
        features: bundles.features,
        defects: bundles.defects,
        research: bundles.research,
        decisions: bundles.decisions,
        apiFields: bundles.apiFields,
        qaCases: bundles.qaCases,
        performanceBudgets: bundles.performanceAndGates.performanceBudgets,
        releaseGates: bundles.performanceAndGates.releaseGates,
        counts: computeProductTrackerCounts(bundles),
    };
    return ProductTrackerSnapshotSchema.parse(snapshot);
}

let cachedSnapshot: ProductTrackerSnapshot | null = null;

export function loadProductTracker(): ProductTrackerSnapshot {
    if (cachedSnapshot) return cachedSnapshot;
    const bundles: TrackerShardBundles = {
        features: FeaturesShardSchema.parse(featuresRaw),
        defects: DefectsShardSchema.parse(defectsRaw),
        research: ResearchShardSchema.parse(researchRaw),
        decisions: DecisionsShardSchema.parse(decisionsRaw),
        apiFields: ApiFieldsShardSchema.parse(apiFieldsRaw),
        qaCases: QaCasesShardSchema.parse(qaCasesRaw),
        performanceAndGates: PerformanceAndGatesShardSchema.parse(performanceAndGatesRaw),
    };
    cachedSnapshot = assembleProductTrackerSnapshot(bundles, BASELINE_COMMIT_SHA);
    return cachedSnapshot;
}
