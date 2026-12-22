import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadProductTracker } from "../../src/dev/tracker/loadProductTracker";
import {
    BASELINE_COMMIT_SHA,
    EXPECTED_CANONICAL_ROUTE_SLUGS,
    type TrackerShardBundles,
} from "../../src/dev/tracker/trackerTypes";
import {
    loadTrackerShardBundlesFromDisk,
    renderStatusMarkdown,
    renderTrackerSummaryMarkdown,
    verifyTrackerBundles,
} from "../verifyProductTracker";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function cloneValidBundles(): TrackerShardBundles {
    const raw = loadTrackerShardBundlesFromDisk(REPO_ROOT);
    return structuredClone(raw) as TrackerShardBundles;
}

describe("verifyProductTracker", () => {
    it("validates the checked-in repository tracker shards with zero errors and reconciles with loadProductTracker", () => {
        const bundles = loadTrackerShardBundlesFromDisk(REPO_ROOT);
        const result = verifyTrackerBundles(bundles, BASELINE_COMMIT_SHA);

        expect(result.errors).toEqual([]);
        expect(result.ok).toBe(true);
        expect(result.snapshot).not.toBeNull();

        const runtimeSnapshot = loadProductTracker();
        expect(result.snapshot?.counts).toEqual(runtimeSnapshot.counts);
        expect(EXPECTED_CANONICAL_ROUTE_SLUGS).toHaveLength(23);
        expect(EXPECTED_CANONICAL_ROUTE_SLUGS).toContain("codex");
        expect(runtimeSnapshot.features.length).toBeGreaterThanOrEqual(34);
        expect(runtimeSnapshot.defects.length).toBeGreaterThanOrEqual(34);

        const coveredSlugs = new Set(runtimeSnapshot.features.map((f) => f.routeSlug));
        const coveredQaSlugs = new Set(runtimeSnapshot.qaCases.map((q) => q.routeSlug));
        for (const slug of EXPECTED_CANONICAL_ROUTE_SLUGS) {
            expect(coveredSlugs.has(slug)).toBe(true);
            expect(coveredQaSlugs.has(slug)).toBe(true);
        }
        expect(coveredSlugs.has("#search-detail")).toBe(true);
        expect(coveredQaSlugs.has("#search-detail")).toBe(true);

        const statusMd = renderStatusMarkdown(runtimeSnapshot);
        const summaryMd = renderTrackerSummaryMarkdown(runtimeSnapshot);
        expect(statusMd).toContain(BASELINE_COMMIT_SHA);
        expect(summaryMd).toContain("23 Canonical Slugs");
        expect(summaryMd).toContain("FEAT-CODEX-UNIFIED");
        expect(summaryMd).toContain("WS-DESC-DETAIL");
    });

    it("fails closed when the codex route or expected Codex controls are omitted", () => {
        const bundles = cloneValidBundles();
        bundles.features = bundles.features.map((feature) =>
            feature.id === "FEAT-CODEX-UNIFIED"
                ? {
                      ...feature,
                      routeSlug: "inventory",
                      controls: feature.controls.filter(
                          (control) => control !== "Added in release selector & advanced range controls",
                      ),
                  }
                : feature.id === "FEAT-CODEX-RELEASE-DATA"
                  ? { ...feature, routeSlug: "inventory" }
                  : feature,
        );
        bundles.qaCases = bundles.qaCases.map((qa) =>
            qa.routeSlug === "codex" ? { ...qa, routeSlug: "inventory" } : qa,
        );

        const result = verifyTrackerBundles(bundles, BASELINE_COMMIT_SHA);
        expect(result.ok).toBe(false);
        expect(result.errors.some((e) => e.includes("Missing expected route slug 'codex' in features.json"))).toBe(true);
        expect(result.errors.some((e) => e.includes("Missing expected route slug 'codex' in qa-cases.json"))).toBe(true);
        expect(
            result.errors.some(
                (e) =>
                    e.includes("Added in release selector & advanced range controls") &&
                    e.includes("FEAT-CODEX-UNIFIED"),
            ),
        ).toBe(true);
    });

    it("(a) fails closed when an expected feature / canonical route row is omitted", () => {
        const bundles = cloneValidBundles();
        bundles.features = bundles.features.filter((f) => f.id !== "FEAT-PORTAU-SOLVER");
        bundles.defects = bundles.defects.filter((d) => d.featureId !== "FEAT-PORTAU-SOLVER");
        bundles.qaCases = bundles.qaCases.filter((q) => q.featureId !== "FEAT-PORTAU-SOLVER");
        bundles.research = bundles.research.map((r) => ({
            ...r,
            coveredEntityIds: r.coveredEntityIds.filter(
                (id) => id !== "FEAT-PORTAU-SOLVER" && id !== "PORTAU-KEYBOARD-TRAP",
            ),
        }));

        const result = verifyTrackerBundles(bundles, BASELINE_COMMIT_SHA);
        expect(result.ok).toBe(false);
        expect(result.errors.some((e) => e.includes("portau-solver"))).toBe(true);
        expect(result.errors.some((e) => e.includes("FEAT-PORTAU-SOLVER"))).toBe(true);
    });

    it("(b) fails closed when an expected control is omitted from a feature", () => {
        const bundles = cloneValidBundles();
        bundles.features = bundles.features.map((feature) =>
            feature.id === "FEAT-WS-DESCENDIA"
                ? {
                      ...feature,
                      controls: feature.controls.filter(
                          (control) => control !== "Infernum Row Expand Button",
                      ),
                  }
                : feature,
        );

        const result = verifyTrackerBundles(bundles, BASELINE_COMMIT_SHA);
        expect(result.ok).toBe(false);
        expect(
            result.errors.some(
                (e) =>
                    e.includes("Infernum Row Expand Button") && e.includes("FEAT-WS-DESCENDIA"),
            ),
        ).toBe(true);
    });

    it("(c) fails closed when an expected API source field record is omitted", () => {
        const bundles = cloneValidBundles();
        bundles.apiFields = bundles.apiFields.filter((field) => field.id !== "API-WS-DESCENDIA");
        bundles.research = bundles.research.map((r) => ({
            ...r,
            coveredEntityIds: r.coveredEntityIds.filter((id) => id !== "API-WS-DESCENDIA"),
        }));

        const result = verifyTrackerBundles(bundles, BASELINE_COMMIT_SHA);
        expect(result.ok).toBe(false);
        expect(result.errors.some((e) => e.includes("API-WS-DESCENDIA"))).toBe(true);
    });

    it("(d) fails closed when a required tracker shard is omitted", () => {
        const incompleteBundles = { ...loadTrackerShardBundlesFromDisk(REPO_ROOT) };
        delete incompleteBundles.apiFields;

        const result = verifyTrackerBundles(incompleteBundles, BASELINE_COMMIT_SHA);
        expect(result.ok).toBe(false);
        expect(result.snapshot).toBeNull();
        expect(result.errors.some((e) => e.includes("api-fields.json"))).toBe(true);
    });

    it("(e) fails closed when a feature is marked verified while its QA case is not passed or lacks evidence", () => {
        const bundles = cloneValidBundles();
        bundles.qaCases = bundles.qaCases.map((qa) =>
            qa.id === "QA-DEV-TRACKER-VERIFIER"
                ? { ...qa, status: "expected", artifactRefs: [] }
                : qa,
        );
        bundles.features = bundles.features.map((feature) =>
            feature.id === "FEAT-DEV-TRACKER"
                ? {
                      ...feature,
                      status: "verified",
                      verification: "untested",
                      evidenceRefs: ["docs/product/STATUS.md"],
                  }
                : feature,
        );

        const result = verifyTrackerBundles(bundles, BASELINE_COMMIT_SHA);
        expect(result.ok).toBe(false);
        expect(
            result.errors.some(
                (e) =>
                    e.includes("FEAT-DEV-TRACKER") &&
                    e.includes("QA-DEV-TRACKER-VERIFIER"),
            ),
        ).toBe(true);
    });

    it("fails closed on duplicate IDs and contradictory snapshot counts", () => {
        const bundles = cloneValidBundles();
        const duplicate = structuredClone(bundles.decisions[0]);
        bundles.decisions.push(duplicate);

        const dupResult = verifyTrackerBundles(bundles, BASELINE_COMMIT_SHA);
        expect(dupResult.ok).toBe(false);
        expect(dupResult.errors.some((e) => e.includes(`Duplicate tracker ID '${duplicate.id}'`))).toBe(
            true,
        );

        const cleanBundles = cloneValidBundles();
        const countResult = verifyTrackerBundles(cleanBundles, BASELINE_COMMIT_SHA, {
            p0Defects: 999,
        });
        expect(countResult.ok).toBe(false);
        expect(countResult.errors.some((e) => e.includes("Contradictory tracker count 'p0Defects'"))).toBe(
            true,
        );
    });

    it("(f) fails closed under requireReleaseReady when any defect, QA case, API upgrade, or budget is unfinished", () => {
        const bundles = cloneValidBundles();
        bundles.defects = bundles.defects.map((d, idx) =>
            idx === 0
                ? {
                      ...d,
                      status: "active",
                      verification: "failing",
                  }
                : d,
        );

        const result = verifyTrackerBundles(bundles, BASELINE_COMMIT_SHA, undefined, {
            requireReleaseReady: true,
        });
        expect(result.ok).toBe(false);
        expect(result.errors.some((e) => e.includes("Release readiness failed"))).toBe(true);
    });

    it("(g) fails closed under requireReleaseReady when pre-release gates combine incompatible lastRunSha values", () => {
        const bundles = cloneValidBundles();
        bundles.performanceAndGates = {
            ...bundles.performanceAndGates,
            releaseGates: bundles.performanceAndGates.releaseGates.map((gate, idx) =>
                gate.milestone !== "M5"
                    ? {
                          ...gate,
                          status: "passing",
                          lastRunSha:
                              idx === 0
                                  ? "1111111111111111111111111111111111111111"
                                  : "2222222222222222222222222222222222222222",
                      }
                    : gate,
            ),
        };

        const result = verifyTrackerBundles(bundles, BASELINE_COMMIT_SHA, undefined, {
            requireReleaseReady: true,
        });
        expect(result.ok).toBe(false);
        expect(result.errors.some((e) => e.includes("incompatible pre-release gate lastRunSha"))).toBe(
            true,
        );
    });
});
