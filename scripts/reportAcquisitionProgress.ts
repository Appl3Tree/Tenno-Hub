import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { routeSemanticMatchKey } from "./lib/normalizedAcquisitionRoutes";
import type { OfficialRow } from "./lib/officialDropTables";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";

const dir = "scripts/data/acquisition-overhaul/";
const readGz = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const readLines = (path: string) => gunzipSync(readFileSync(path)).toString("utf8").trim().split("\n").map(line => JSON.parse(line));
const items = readLines(dir + "candidate-items.v1.jsonl.gz");
const queue = readLines(dir + "candidate-research-queue.v1.jsonl.gz");
const sourceQueue = readLines(dir + "candidate-source-gaps.v1.jsonl.gz");
const routes: AcquisitionRoute[] = readGz("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const summary = JSON.parse(readFileSync(dir + "candidate-summary.v1.json", "utf8"));
const official = readGz("scripts/data/official-drop-rows.v1.json.gz");
const baseline = JSON.parse(gunzipSync(execFileSync("git", ["show", "c76cedf4dfbcbff49242c74205b7eb015e7dcf62:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 64 * 1024 * 1024 })).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const histogram = (values: string[]) => values.reduce<Record<string, number>>((out, value) => { out[value] = (out[value] ?? 0) + 1; return out; }, {});
const semantic = new Map<string, string[]>();
for (const r of routes) {
    const key = routeSemanticMatchKey(r);
    semantic.set(key, [...(semantic.get(key) ?? []), r.id]);
}
const old = new Map(baseline.map(r => [r.id, r]));
const current = new Map(routes.map(r => [r.id, r]));
const added = routes.filter(r => !old.has(r.id)).length;
const removed = baseline.filter(r => !current.has(r.id)).length;
const changed = routes.filter(r => old.has(r.id) && JSON.stringify(old.get(r.id)) !== JSON.stringify(r)).length;
const normalize = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const officialIndex = new Map<string, OfficialRow[]>();
for (const row of official.rows) {
    if (!Number.isFinite(row.chance)) continue;
    const key = row.sourceId + "|" + normalize(row.label);
    officialIndex.set(key, [...(officialIndex.get(key) ?? []), row]);
}
// Strict matches are research leads. A matching label does not establish a
// reward identity or prove that a table roll is the route's missing chance.
const missingChanceLeads = routes.filter(r => r.chance.kind === "unknown" && r.chance.reasonCode !== "not-published").flatMap(r => {
    const matches = (officialIndex.get(r.sourceId + "|" + normalize(r.rewardAlias.value)) ?? []).filter(row =>
        (!row.rotation || row.rotation === r.context.rotation)
        && (!row.refinement || row.refinement === r.context.refinement)
        && (!row.gameMode || row.gameMode === r.context.gameMode)
        && (!row.stage || row.stage === r.context.stageLabel)
        && (row.isEvent === undefined || row.isEvent === r.context.isEvent));
    return matches.length ? [{ routeId: r.id, itemId: r.rewardItemId, sourceId: r.sourceId,
        publishedRolls: [...new Set(matches.map(row => JSON.stringify([row.chance, row.trigger ?? null])))].map(value => JSON.parse(value)), officialSnapshot: official.sha256 }] : [];
});
const nonItems = items.filter(x => x.disposition === "verified non-item entity").length;
const certified = items.filter(x => x.disposition === "verified current in-game acquisition").length;
if (new Set(queue.map(x => x.id)).size !== items.length || queue.length !== items.length) throw new Error("Item queue does not reconcile");
const groups = [...semantic.values()].filter(ids => ids.length > 1);
const report = {
    schemaVersion: 1, baselineCommit: "c76cedf4dfbcbff49242c74205b7eb015e7dcf62",
    routeSnapshot: "public/data/acquisition-routes.v2.auto.json.gz", officialSnapshot: official.sha256,
    identities: { total: items.length, certifiedAcquisition: certified, verifiedNonItem: nonItems,
        fullyVerifiedIncludingNonItems: certified + nonItems, remainingUnverified: items.length - certified - nonItems,
        statuses: histogram(items.map(x => x.status)), noDirectRouteOrRecipe: items.filter(x => !x.routeIds.length && !x.recipeIds.length).length,
        unprovenStructuralPath: items.filter(x => !x.structuralPath).length,
        unknownAcquisitionDisposition: items.filter(x => x.status !== "verified").length,
        noRecordedMethodExcludingNonItems: items.filter(x => x.disposition !== "verified non-item entity" && !x.routeIds.length && !x.recipeIds.length).length,
        blockedAcquisition: items.filter(x => x.status === "blocked").length },
    acquisition: { routes: routes.length, recipes: summary.recipeCount, unknownChanceRoutes: routes.filter(r => r.chance.kind === "unknown").length,
        explicitlyUnpublishedChanceRoutes: routes.filter(r => r.chance.kind === "unknown" && r.chance.reasonCode === "not-published").length,
        missingDocumentedProbabilityLeads: missingChanceLeads.length,
        conflictingProbabilityLeads: missingChanceLeads.filter(x => x.publishedRolls.length > 1).length,
        semanticDuplicateGroups: groups.length, excessSemanticRoutes: groups.reduce((n, x) => n + x.length - 1, 0),
        unknownAvailabilityRoutes: routes.filter(r => r.availability === "unknown").length,
        unrecordedQuantityRoutes: routes.filter(r => r.quantityMin === null || r.quantityMax === null).length },
    correctionsAgainstBaseline: { addedRouteIds: added, removedRouteIds: removed, changedExistingRouteIds: changed,
        peritaSupersededProjections: JSON.parse(readFileSync(dir + "perita-projection-crosswalk.v1.auto.json", "utf8")).entries.length,
        jadeSupersededProjections: JSON.parse(readFileSync(dir + "jade-projection-crosswalk.v1.auto.json", "utf8")).entries.length,
        distinctEnemyModSlots: routes.filter(r => r.evidence.some(e => e.field === "Distinct enemy mod table distribution")).length,
        navCoordinateContainerRolls: routes.filter(r => r.id.startsWith("resource-roll:") && r.rewardAlias.value === "Nav Coordinate").length,
        exoTelluriumPublishedRolls: routes.filter(r => /^data:resourcebyavatar\/exo-/.test(r.sourceId) && r.id.startsWith("resource-roll:")).length,
        linkedEnemySupersededProjections: readGz(dir + "linked-enemy-mod-crosswalk.v1.auto.json.gz").entries.length,
        syzygySupersededProjections: JSON.parse(readFileSync(dir + "syzygy-mod-table-crosswalk.v1.auto.json", "utf8")).entries.length,
        hydrolystFurySupersededProjections: JSON.parse(readFileSync(dir + "hydrolyst-fury-crosswalk.v1.auto.json", "utf8")).original ? 1 : 0,
        bailiffFlowProbabilityCorrections: routes.filter(r => r.sourceId === "data:enemymod/bailiff" && r.evidence.some(e => e.field === "Bailiff Flow mod slot and source roll")).length,
        vayHekProbabilityCorrections: routes.filter(r => r.sourceId === "data:enemymod/councilor-vay-hek" && r.evidence.some(e => e.field === "Councilor Vay Hek mod slot and source roll")).length,
        jadeQuestRewards: routes.filter(r => r.sourceId === "data:quest/jade-shadows" && r.rewardItemId.endsWith("/ChoirBlueprint")).length,
        jadeWeaponExchanges: routes.filter(r => r.sourceId === "data:vendor/earth/ordis/vestigial-motes" && r.costs.some(c => c.amount === 300)).length,
        jadeExchangeRoutes: routes.filter(r => r.sourceId === "data:vendor/earth/ordis/vestigial-motes" && r.costs.some(c => c.amount !== 300)).length },
    research: { itemQueue: queue.length, itemStatuses: histogram(queue.map(x => x.status)),
        itemCompletionPercent: Number((100 * (certified + nonItems) / items.length).toFixed(3)),
        scopedFieldReviews: summary.research.fieldReviews, reviewedRoutes: summary.research.reviewedRoutes,
        sourceQueue: sourceQueue.length, sourceStatuses: histogram(sourceQueue.map(x => x.status)),
        sourceCompletionPercent: Number((100 * sourceQueue.filter(x => x.status === "verified").length / sourceQueue.length).toFixed(3)) },
    acceptance: { universe: "open", acquisitionCompleteness: "open", fields: "open", consistency: "open",
        durability: "partial", practicalQuality: "partial", delivery: "open" },
    limitations: [
        "Certified acquisitions and verified non-items are separate dispositions. Unknown acquisition disposition means no final evidenced classification; it includes items with known but incompletely reviewed methods.",
        "No direct route or recipe and unproven structural paths are investigation signals, not proof of unknown acquisition or unobtainability.",
        "Semantic duplicate groups use the exact normalized key. Cross-source aliases and distinct context equivalence still require review, so this is not a full semantic clearance.",
        "Documented probability leads are source/label/context matches on unknown-chance routes without an explicit unpublished disposition. They need identity and roll-unit verification.",
        "Route deltas are implementation changes against the pinned base, including enrichment and migration, not a count of independently verified corrections.",
        "Acceptance states reflect the original goal and remain open until independent full-corpus validation."
    ]
};
const output = dir + "progress-metrics.v1.json";
const leads = dir + "missing-probability-leads.v1.json.gz";
const serialized = JSON.stringify(report, null, 2) + "\n";
import { gzipSync } from "node:zlib";
const compressed = gzipSync(JSON.stringify(missingChanceLeads) + "\n", { level: 9 });
if (process.argv.includes("--check")) {
    if (readFileSync(output, "utf8") !== serialized || !gunzipSync(readFileSync(leads)).equals(gunzipSync(compressed)))
        throw new Error("Acquisition progress report is stale");
} else {
    writeFileSync(output, serialized);
    writeFileSync(leads, compressed);
}
console.log(serialized);
