import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { combineVerifiedMissionSlots, applyOfficialDropPatches, buildOfficialRouteAdditionReport, buildOfficialRouteAdditions, normalizeOfficialMissionRows, parseOfficialDropTables, reconcileOfficialDropTables } from "../lib/officialDropTables";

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
    it.each([
        ["data:node/venus/vesper-relay", "Follie's Hunt", "Follie's Hunt Extra", "Nightmare Tatters", 3, 4, 1, 1, false],
        ["data:node/fornax/lastbloom-lounge-to-manifold-90bf", "Assassination", "Void Cascade", "Chips", 4000, 10000, .1119, .0538, true],
    ] as const)("fixes legacy quantity labels only in the exact mission mode at %s", (nodeId, gameMode, siblingMode, label, amount, siblingAmount, odds, siblingOdds, isEvent) => {
        const original = route({ sourceId: nodeId, context: { nodeId, gameMode, rotation: "C", isEvent },
            quantityMin: siblingAmount, quantityMax: siblingAmount });
        original.rewardAlias.value = `${siblingAmount}X ${label}`;
        const sibling = { ...original, id: "route:sibling", context: { ...original.context, gameMode: siblingMode } };
        const row = { section: "Missions", sourceId: nodeId, gameMode, rotation: "C", isEvent, label: `${amount}X ${label}`, chance: odds };
        const resolve = (name: string) => name === label ? { status: "resolved" as const, id: original.rewardItemId } : { status: "missing" as const };
        const { patches, verified } = reconcileOfficialDropTables([original, sibling], [row,
            { ...row, label: `${siblingAmount}X ${label}`, gameMode: siblingMode, chance: siblingOdds }], resolve);
        const [actual, neighbor] = applyOfficialDropPatches([original, sibling], patches, verified);
        expect(actual).toMatchObject({ quantityMin: amount, quantityMax: amount, chance: { value: odds } });
        expect(neighbor).toMatchObject({ quantityMin: siblingAmount, quantityMax: siblingAmount, chance: { value: siblingOdds } });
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

it("keeps regional pickups separate from official mission rewards on the same node", () => {
    const pickup = route({ context: { nodeId: "data:node/mercury/apollodorus", gameMode: "Survival", isEvent: false,
        stageLabel: "Regional enemy and container pickups" },
        evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: Region Resource", confidence: "inferred" }] });
    const row = { section: "Missions", sourceId: pickup.sourceId, label: "Reward", gameMode: "Survival", isEvent: false, chance: 0.0889 };
    expect(reconcileOfficialDropTables([pickup], [row]).patches).toHaveLength(0);
    const resolve = () => ({ id: pickup.rewardItemId, evidence: pickup.rewardAlias.evidence });
    const additions = buildOfficialRouteAdditionReport([pickup], [row], resolve, { [pickup.sourceId]: { label: "Mercury" } }, new Set([0]));
    expect(additions.routes).toHaveLength(1);
    expect(additions.routes[0]?.context.stageLabel).toBeUndefined();
});
it("keeps single and double cache bundles separate", () => {
    const sourceId = "data:node/ceres/ker-caches";
    const single = { section: "Missions", sourceId, label: "Reward", gameMode: "Caches", isEvent: false, rotation: "C", chance: 0.151 };
    const double = { ...single, label: "2X Reward", chance: 0.044 };
    const existing = route({ sourceId, context: { nodeId: sourceId, gameMode: "Caches", isEvent: false, rotation: "C" },
        quantityMin: 2, quantityMax: 2 });
    const resolve = (name: string) => name === "Reward" ? { id: existing.rewardItemId } : null;
    const bundled = combineVerifiedMissionSlots([single, double]);
    const reconciled = reconcileOfficialDropTables([existing], bundled, name =>
        name === "Reward" ? { status: "resolved", id: existing.rewardItemId } : { status: "missing" });
    expect(reconciled.report.conflictingOfficialContexts).toBe(0);
    expect(reconciled.gaps).toHaveLength(1);
    const additions = buildOfficialRouteAdditionReport([existing], bundled, name => name === "Reward"
        ? { id: existing.rewardItemId, evidence: existing.rewardAlias.evidence } : resolve(name) && null,
        { [sourceId]: { label: "Ceres/Ker (Caches)" } });
    expect(additions.routes.map(r => r.quantityMin)).toEqual([1]);
});
