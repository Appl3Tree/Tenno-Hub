import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { applyOfficialDropPatches, buildOfficialRouteAdditionReport, buildOfficialRouteAdditions, normalizeOfficialMissionRows, parseOfficialDropTables, reconcileOfficialDropTables } from "../lib/officialDropTables";

function route(overrides: Partial<AcquisitionRoute> = {}): AcquisitionRoute {
    return {
        id: "route:test", rewardItemId: "items:/Lotus/Test/Reward", sourceId: "data:node/mercury/apollodorus", sourceKind: "mission",
        rewardAlias: { value: "Reward", scope: "exact-source", sourceDataset: "test", rationale: "exact", evidence: { source: "wfcd", dataset: "test", confidence: "verified" } },
        context: { rotation: "A", gameMode: "Survival", isEvent: false }, quantityMin: null, quantityMax: null,
        chance: { kind: "known", value: 0.1, semantics: "table-slot" }, inputDisposition: "none", inputs: [],
        costsDisposition: "none", costs: [], prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown",
        evidence: [{ source: "wfcd", dataset: "test", confidence: "verified" }], ...overrides,
    };
}

describe("official drop reconciliation", () => {
    it("keeps different rewards in the same official mission context", () => {
        const row = { section: "Missions", sourceId: "data:node/mercury/apollodorus", label: "First Reward",
            gameMode: "Survival", isEvent: false, rotation: "A", chance: 0.25 };
        const resolve = (name: string) => ({ id: `items:/Lotus/Test/${name}`,
            evidence: { source: "wfcd" as const, dataset: "test", confidence: "verified" as const } });
        const sources = { [row.sourceId]: { label: "Mercury/Apollodorus (Survival)" } };
        const report = buildOfficialRouteAdditionReport([], [row, { ...row, label: "Second Reward", chance: 0.1 }], resolve, sources);
        expect(report.routes).toHaveLength(2);
        expect(new Set(report.routes.map((route) => route.id)).size).toBe(2);
        expect(report.coveredRowIndexes).toEqual([0, 1]);
        expect(report.conflictingRowIndexes).toEqual([]);
    });
    it("adds flat official rewards only to an unambiguous established table", () => {
        const anchor = route({ sourceId: "data:sortie", context: { tableId: "sortieRewards" } });
        const row = { section: "Sorties", sourceId: "data:sortie", label: "New Reward", chance: 0.025 };
        const resolve = () => ({ id: "items:/Lotus/Test/New", evidence: { source: "alecaframe" as const, dataset: "test", confidence: "verified" as const } });
        expect(buildOfficialRouteAdditions([anchor], [row], resolve)[0]).toMatchObject({
            rewardItemId: "items:/Lotus/Test/New", context: { tableId: "sortieRewards" },
            chance: { kind: "known", value: 0.025 }, evidence: [{ source: "official" }, { source: "alecaframe" }],
        });
        expect(buildOfficialRouteAdditions([anchor], [{ ...row, sourceId: "data:other" }], resolve)).toHaveLength(0);
        expect(buildOfficialRouteAdditions([anchor, route({ ...anchor, id: "other", context: { tableId: "other" } })], [row], resolve)).toHaveLength(0);
        expect(buildOfficialRouteAdditions([anchor], [row, { ...row, chance: 0.1 }], resolve)).toHaveLength(0);
        expect(buildOfficialRouteAdditions([anchor], [{ ...row, section: "Unverified" }], resolve)).toHaveLength(0);
    });
    const html = `<h2>Missions:</h2><table><tr><th>Mercury/Apollodorus (Survival)</th></tr><tr><th>Rotation A</th></tr><tr><td>Reward</td><td>Common (25.00%)</td></tr></table>`;
    it("reconciles exact source, rotation and mode, retaining provenance", () => {
        const parsed = parseOfficialDropTables(html);
        const original = route();
        const result = reconcileOfficialDropTables([original], parsed.rows);
        expect(result.patches).toHaveLength(1);
        const [updated] = applyOfficialDropPatches([original], result.patches, result.verified);
        expect(updated!.chance).toEqual({ kind: "known", value: 0.25, semantics: "table-slot" });
        expect(updated!.evidence.at(-1)?.source).toBe("official");
        expect(() => applyOfficialDropPatches([route({ chance: { kind: "known", value: 0.2, semantics: "table-slot" } })], result.patches, result.verified)).toThrow(/Stale/);
    });
    it("normalizes official mission contexts to registered cache and mode-specific node identities", () => {
        const parsed = parseOfficialDropTables(`<h2>Missions:</h2><table><tr><th>Ceres/Ker (Caches)</th></tr><tr><th>Rotation A</th></tr><tr><td>Cache Item</td><td>Rare (5.00%)</td></tr></table><table><tr><th>Duviri/Endless: Tier 1 (Hard)</th></tr><tr><td>Hard Item</td><td>Rare (5.00%)</td></tr></table>`);
        expect(parsed.rows.map((row) => [row.sourceId, row.gameMode])).toEqual([
            ["data:node/ceres/ker-caches", "Caches"],
            ["data:node/duviri/endless-tier-1-hard", "Hard"],
        ]);
        const oldSnapshotRows = normalizeOfficialMissionRows([
            { section: "Missions", sourceId: "data:node/ceres/ker", label: "Cache Item", gameMode: "Caches", isEvent: false, chance: 0.05 },
            { section: "Missions", sourceId: "data:node/duviri/endless-tier-1", label: "Hard Item", gameMode: "Hard", isEvent: false, chance: 0.05 },
        ]);
        expect(oldSnapshotRows.map((row) => row.sourceId)).toEqual([
            "data:node/ceres/ker-caches", "data:node/duviri/endless-tier-1-hard",
        ]);
    });
    it("does not join different modes or ambiguous identities", () => {
        const parsed = parseOfficialDropTables(html);
        const mismatch = reconcileOfficialDropTables([route({ context: { rotation: "A", gameMode: "Capture" } })], parsed.rows);
        expect(mismatch.report.unmatched).toBe(1);
        expect(mismatch.gaps[0]?.reason).toBe("context-mismatch");
        const ambiguous = reconcileOfficialDropTables([route(), route({ id: "route:other", rewardItemId: "items:/Lotus/Test/Other" })], parsed.rows);
        expect(ambiguous.report.ambiguous).toBe(1);
        expect(ambiguous.gaps[0]).toMatchObject({ reason: "multiple-route-candidates", candidateIds: ["route:other", "route:test"] });
    });
    it("uses exact source aliases when a display name collides, without selecting a rank variant", () => {
        const beginnerId = "mods:/Lotus/Upgrades/Mods/Rifle/Beginner/TestMod";
        const expertId = "mods:/Lotus/Upgrades/Mods/Rifle/Expert/TestMod";
        const beginner = route({ rewardItemId: beginnerId, sourceKind: "mission", context: { nodeId: "data:node/mercury/apollodorus", rotation: "A", gameMode: "Survival", isEvent: false },
            rewardAlias: { ...route().rewardAlias, value: "Test Mod", scope: "exact-source" } });
        const expert = route({ id: "route:expert", rewardItemId: expertId, sourceKind: "mission", context: { nodeId: "data:node/mercury/apollodorus", rotation: "A", gameMode: "Survival", isEvent: false },
            rewardAlias: { ...route().rewardAlias, value: "Expert Test Mod", scope: "exact-source" } });
        const row = { section: "Missions", sourceId: beginner.sourceId, label: "Test Mod", gameMode: "Survival", isEvent: false, rotation: "A", chance: 0.25 };
        const resolved = reconcileOfficialDropTables([beginner, expert], [row], () => ({ status: "ambiguous", candidateIds: [beginnerId, expertId] }));
        expect(resolved.report.matched).toBe(1);
        expect(resolved.patches.map((patch) => patch.id)).toEqual([beginner.id]);
        const unresolved = reconcileOfficialDropTables([route({ ...beginner, rewardAlias: { ...beginner.rewardAlias, value: "Other label" } })], [row],
            () => ({ status: "ambiguous", candidateIds: [beginnerId, expertId] }));
        expect(unresolved.gaps[0]).toMatchObject({ reason: "ambiguous-reward-identity", identityResolution: "canonical-ambiguous",
            sourceRouteCount: 1, rewardRouteCount: 0, contextRouteCount: 0, candidateIds: [beginnerId, expertId] });
    });
    it("separates canonical identity resolution from missing route evidence", () => {
        const row = { section: "Missions", sourceId: route().sourceId, label: "Missing Route", gameMode: "Survival", isEvent: false, rotation: "A", chance: 0.25 };
        const result = reconcileOfficialDropTables([route()], [row], () => ({ status: "resolved", id: "items:/Lotus/Test/MissingRoute" }));
        expect(result.gaps[0]).toMatchObject({ reason: "reward-route-missing", identityResolution: "canonical-exact",
            sourceRouteCount: 1, rewardRouteCount: 0, contextRouteCount: 0 });
        expect(result.report.gapCountsByReason["reward-route-missing"]).toBe(1);
    });
    it("preserves relic refinement and conditional source rolls", () => {
        const parsed = parseOfficialDropTables(`<h2>Relics:</h2><table><tr><th>Axi A2 Relic (Radiant)</th></tr><tr><td>Reward</td><td>Rare (10.00%)</td></tr></table><h2>Mod Drops by Source:</h2><table><tr><th>Enemy</th><th>Mod Drop Chance: 20.00%</th></tr><tr><td></td><td>Reward</td><td>Rare (5.00%)</td></tr></table>`);
        expect(parsed.rows[0]).toMatchObject({ sourceId: "data:relic/axi/a2", refinement: "radiant", chance: 0.1 });
        expect(parsed.rows[1]).toMatchObject({ sourceId: "data:enemymod/enemy", trigger: 0.2, chance: 0.05 });
    });
    it("reconciles duplicate views only when the enemy table key and context agree", () => {
        const parsed = parseOfficialDropTables(`<h2>Blueprint/Item Drops by Source:</h2><table><tr><th>Enemy</th><th>Blueprint/Item Drop Chance: 20.00%</th></tr><tr><td></td><td>Reward</td><td>Rare (5.00%)</td></tr></table>`);
        const sourceId = "data:enemydrop/enemy";
        const key = "a".repeat(32);
        const first = route({ sourceId, sourceKind: "enemy", context: { enemyId: sourceId, tableId: `enemyBlueprintTables/Enemy/${key}` } });
        const second = route({ id: "route:other", sourceId, sourceKind: "enemy", context: { enemyId: sourceId, tableId: `blueprintLocations/Enemy/${key}/mods` } });
        const result = reconcileOfficialDropTables([first, second], parsed.rows);
        expect(result.patches).toHaveLength(2);
        expect(result.report.matched).toBe(1);
        expect(reconcileOfficialDropTables([first, { ...second, context: { ...second.context, tableId: `other/Enemy/${"b".repeat(32)}` } }], parsed.rows).report.ambiguous).toBe(1);
    });
    it("uses an explicit official quantity and rejects stale quantity evidence", () => {
        const parsed = parseOfficialDropTables(html.replace(">Reward<", ">3X Reward<"));
        const original = route();
        const result = reconcileOfficialDropTables([original], parsed.rows);
        const [updated] = applyOfficialDropPatches([original], result.patches, result.verified);
        expect(updated).toMatchObject({ quantityMin: 3, quantityMax: 3 });
        expect(() => applyOfficialDropPatches([{ ...original, quantityMin: 2 }], result.patches, result.verified)).toThrow(/Stale/);
    });
    it("keeps the bounty identity through combined stage headers", () => {
        const parsed = parseOfficialDropTables(`<h2>Cetus Bounty Rewards:</h2><table><tr><th>Level 5 - 15 Cetus Bounty</th></tr><tr><th>Rotation A</th></tr><tr><td></td><th>Stage 2, Stage 3 of 4, and Stage 3 of 5</th></tr><tr><td></td><td>Reward</td><td>Rare (5.00%)</td></tr></table>`);
        expect(parsed.rows[0]).toMatchObject({ sourceId: "data:bounty/cetus/level-5-15-cetus-bounty", rotation: "A", stage: "Stage 2, Stage 3 of 4, and Stage 3 of 5" });
    });
    it("adds only uniquely identified rewards to an established mission context", () => {
        const parsed = parseOfficialDropTables(html.replace(">Reward<", ">New Reward<"));
        const anchor = route({ context: { nodeId: "data:node/mercury/apollodorus", rotation: "A", gameMode: "Survival", isEvent: false } });
        const resolve = (name: string) => name === "New Reward"
            ? { id: "items:/Lotus/Test/New", evidence: { source: "wfcd" as const, dataset: "test", confidence: "verified" as const } }
            : null;
        const additions = buildOfficialRouteAdditions([anchor], parsed.rows, resolve);
        expect(additions).toHaveLength(1);
        expect(additions[0]).toMatchObject({ rewardItemId: "items:/Lotus/Test/New", context: anchor.context, chance: { value: 0.25 } });
        expect(reconcileOfficialDropTables([anchor, ...additions], parsed.rows).report.matched).toBe(1);
        expect(buildOfficialRouteAdditions([anchor], parsed.rows, () => null)).toHaveLength(0);
        expect(buildOfficialRouteAdditions([anchor], [{ ...parsed.rows[0]!, gameMode: "Capture" }], resolve)).toHaveLength(0);
        expect(buildOfficialRouteAdditions([anchor], [...parsed.rows, { ...parsed.rows[0]!, chance: 0.5 }], resolve)).toHaveLength(0);
        expect(buildOfficialRouteAdditions([anchor, ...additions], parsed.rows, resolve)).toHaveLength(0);
        expect(buildOfficialRouteAdditionReport([anchor], parsed.rows, resolve)).toMatchObject({
            coveredRowIndexes: [0], routes: [{ rewardItemId: "items:/Lotus/Test/New" }],
        });
        expect(buildOfficialRouteAdditionReport([anchor], [...parsed.rows, { ...parsed.rows[0]!, chance: 0.5 }], resolve).coveredRowIndexes)
            .toEqual([]);
    });
    it("adds exact rewards directly from registered official mission identities", () => {
        const row = { section: "Missions", sourceId: "data:node/mercury/apollodorus", label: "New Reward",
            gameMode: "Survival", isEvent: false, rotation: "A", chance: 0.25 };
        const resolve = (name: string) => name === "New Reward"
            ? { id: "items:/Lotus/Test/New", evidence: { source: "wfcd" as const, dataset: "test", confidence: "verified" as const } }
            : null;
        const sources = { [row.sourceId]: { label: "Mercury/Apollodorus (Survival)" } };
        const report = buildOfficialRouteAdditionReport([], [row], resolve, sources);
        expect(report.routes).toHaveLength(1);
        expect(report.routes[0]).toMatchObject({ rewardItemId: "items:/Lotus/Test/New", sourceId: row.sourceId,
            sourceKind: "mission", context: { nodeId: row.sourceId, gameMode: "Survival", isEvent: false, rotation: "A" },
            chance: { kind: "known", value: 0.25, semantics: "table-slot" } });
        expect(report.coveredRowIndexes).toEqual([0]);
        expect(buildOfficialRouteAdditionReport([], [row], resolve, {}).routes).toHaveLength(0);
    });
    it("normalizes explicit item quantities and distinguishes missing route from missing source", () => {
        const original = route({ rewardAlias: { ...route().rewardAlias, value: "Endo" } });
        const row = { section: "Missions", sourceId: original.sourceId, label: "15 Endo", gameMode: "Survival", isEvent: false,
            rotation: "A", chance: 0.25 };
        const result = reconcileOfficialDropTables([original], [row], (name) => name === "Endo"
            ? { status: "resolved", id: original.rewardItemId } : { status: "missing" }, () => true);
        expect(result.patches[0]).toMatchObject({ id: original.id, quantity: { quantityMin: 15, quantityMax: 15 } });
        const noRoute = reconcileOfficialDropTables([], [row], () => ({ status: "missing" }), () => true);
        expect(noRoute.gaps[0]?.reason).toBe("source-route-missing");
        const noSource = reconcileOfficialDropTables([], [row], () => ({ status: "missing" }), () => false);
        expect(noSource.gaps[0]?.reason).toBe("source-identity-unregistered");
    });
    it("withholds conflicting direct official route rows and reports both records", () => {
        const row = { section: "Missions", sourceId: "data:node/mercury/apollodorus", label: "New Reward",
            gameMode: "Survival", isEvent: false, rotation: "A", chance: 0.25 };
        const resolve = (name: string) => name === "New Reward"
            ? { id: "items:/Lotus/Test/New", evidence: { source: "wfcd" as const, dataset: "test", confidence: "verified" as const } }
            : null;
        const sources = { [row.sourceId]: { label: "Mercury/Apollodorus (Survival)" } };
        const report = buildOfficialRouteAdditionReport([], [row, { ...row, chance: 0.5 }], resolve, sources);
        expect(report.routes).toHaveLength(0);
        expect(report.coveredRowIndexes).toEqual([]);
        expect(report.conflictingRowIndexes).toEqual([0, 1]);
    });
});
