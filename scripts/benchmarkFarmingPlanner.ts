import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { FULL_CATALOG } from "../src/domain/catalog/loadFullCatalog";
import { buildFarmingSnapshot, buildRequirementsSnapshot } from "../src/domain/logic/requirementEngine";
import type { UserGoalV1 } from "../src/domain/models/userState";
import { resolveAcquisitionAssetUrl } from "../src/domain/items/acquisitionAssetManifest";
import { getCompactFarmingRouteAccess, type CompactFarmingRouteAccess } from "../src/domain/items/compactFarmingRouteAccess";

const SAMPLE_GOAL_NAMES = [
    "Braton Prime", "Lex Prime", "Gram Prime", "Rhino Prime", "Soma Prime",
    "Saryn Prime", "Nova Prime", "Hek", "Ignis Wraith", "Trumna",
    "Laetum", "Cedo", "Fulmin Prime", "Acceltra Prime", "Aklex Prime",
    "Dual Zoren Prime", "Nataruk", "Torid", "Burston Prime", "Ocucor",
    "Innodem", "Xoris", "Wisp Prime", "Titania Prime", "Inaros Prime",
];
const GOAL_SET_SIZES = [1, 5, 10, 20, 25];
const MEASURED_RUNS = 3;

function resolveGoalIds(): string[] {
    const ids = SAMPLE_GOAL_NAMES.map((name) => {
        const normalized = name.trim().toLowerCase();
        return (FULL_CATALOG.nameIndex[normalized] ?? []).find((id) =>
            id.startsWith("items:") && FULL_CATALOG.recordsById[id]?.displayName === name,
        );
    });
    const missing = SAMPLE_GOAL_NAMES.filter((_, index) => !ids[index]);
    if (missing.length > 0) throw new Error(`Benchmark goals missing from this catalog snapshot: ${missing.join(", ")}`);
    return ids as string[];
}

function roundMs(value: number): number {
    return Math.round(value * 100) / 100;
}

function toMiB(value: number): number {
    return Math.round(value / (1024 * 1024) * 100) / 100;
}

function makeGoals(ids: readonly string[]): UserGoalV1[] {
    return ids.map((catalogId, index) => ({
        id: `benchmark-goal-${index + 1}`,
        type: "item",
        catalogId,
        qty: 1,
        isActive: true,
        createdAtIso: "2026-01-01T00:00:00.000Z",
        updatedAtIso: "2026-01-01T00:00:00.000Z",
    }));
}

function recompute(goalIds: readonly string[]) {
    const requirements = buildRequirementsSnapshot({
        syndicates: [],
        goals: makeGoals(goalIds),
        completedPrereqs: {},
        explicitCompletedPrereqs: {},
        inventory: { counts: {}, credits: 0, platinum: 0 },
        accessibilityMode: "prioritize-accessible",
        spoilerProtection: true,
    });
    const farming = buildFarmingSnapshot({
        requirements,
        completedPrereqs: {},
        explicitCompletedPrereqs: {},
        accessibilityMode: "prioritize-accessible",
        spoilerProtection: true,
    });
    const summary = {
        items: requirements.itemLines.map((line) => [String(line.key), line.remaining]),
        goals: requirements.sharedPlan?.goals.map((goal) => [goal.goalId, goal.status, goal.remaining]),
        targeted: farming.targeted.map((line) => [String(line.key), line.remaining, line.sources.map((source) => String(source.sourceId))]),
        overlap: farming.overlap.map((group) => [group.sourceId, group.items.map((item) => String(item.key))]),
    };
    const hash = createHash("sha256").update(JSON.stringify(summary)).digest("hex");
    return {
        summary,
        hash,
        actionableItems: requirements.itemLines.length,
        targetedItems: farming.targeted.length,
        overlapGroups: farming.overlap.length,
        hiddenItems: farming.hidden.length,
    };
}

async function benchmarkRouteData() {
    const routeAssetPath = (await resolveAcquisitionAssetUrl("routes")).replace(/^\/+/, "");
    const compressed = await readFile(new URL(`../public/${routeAssetPath}`, import.meta.url));
    const memoryBefore = process.memoryUsage();
    const gzipStart = performance.now();
    const json = gunzipSync(compressed);
    const gzipMs = performance.now() - gzipStart;
    const parseStart = performance.now();
    const dataset = JSON.parse(json.toString("utf8")) as { schemaVersion: number; sources: unknown[]; acquisitionRoutes: unknown[] };
    const parseMs = performance.now() - parseStart;
    const memoryAfter = process.memoryUsage();

    if (dataset.schemaVersion !== 2 || !Array.isArray(dataset.sources) || !Array.isArray(dataset.acquisitionRoutes)) {
        throw new Error("Route dataset did not match schema version 2.");
    }

    return {
        compressedBytes: compressed.byteLength,
        decodedBytes: json.byteLength,
        sourceCount: dataset.sources.length,
        routeCount: dataset.acquisitionRoutes.length,
        gzipMs: roundMs(gzipMs),
        jsonParseMs: roundMs(parseMs),
        heapUsedDeltaMiB: toMiB(memoryAfter.heapUsed - memoryBefore.heapUsed),
        rssDeltaMiB: toMiB(memoryAfter.rss - memoryBefore.rss),
        datasetSha256: createHash("sha256").update(json).digest("hex"),
    };
}

async function benchmarkAccessData(ids: readonly string[]) {
    const bytes = await readFile(new URL("../src/data/_generated/farming-route-access.v2.auto.json", import.meta.url));
    const text = bytes.toString("utf8");
    const before = process.memoryUsage();
    const start = performance.now();
    const data = JSON.parse(text) as CompactFarmingRouteAccess;
    const parseMs = performance.now() - start;
    const after = process.memoryUsage();
    const lookupStart = performance.now();
    const rows = ids.flatMap((id) => getCompactFarmingRouteAccess(data, id));
    return { bytes: bytes.byteLength, entries: data.entries.length, sources: data.sources.length,
        parseMs: roundMs(parseMs), heapUsedDeltaMiB: toMiB(after.heapUsed - before.heapUsed),
        lookupMs: roundMs(performance.now() - lookupStart), requestedItems: ids.length, rows: rows.length,
        resultSha256: createHash("sha256").update(JSON.stringify(rows)).digest("hex") };
}

async function main() {
    const candidateIds = resolveGoalIds();
    const routeData = await benchmarkRouteData();
    const accessData = await benchmarkAccessData(candidateIds);
    const workloads = [];

    for (const requestedSize of GOAL_SET_SIZES) {
        const goalIds = candidateIds.slice(0, requestedSize);
        recompute(goalIds); // warm recipe indexes and JIT before recording latency

        const samples: number[] = [];
        let stableHash = "";
        let resultStats: ReturnType<typeof recompute> | null = null;
        for (let run = 0; run < MEASURED_RUNS; run += 1) {
            const start = performance.now();
            const result = recompute(goalIds);
            samples.push(performance.now() - start);
            if (stableHash && stableHash !== result.hash) throw new Error(`Non-deterministic ${goalIds.length}-goal result.`);
            stableHash = result.hash;
            resultStats = result;
        }
        const sortedSamples = samples.slice().sort((a, b) => a - b);
        workloads.push({
            requestedGoals: requestedSize,
            measuredGoals: goalIds.length,
            medianMs: roundMs(sortedSamples[Math.floor(sortedSamples.length / 2)]),
            maxMs: roundMs(sortedSamples[sortedSamples.length - 1]),
            samplesMs: samples.map(roundMs),
            actionableItems: resultStats?.actionableItems ?? 0,
            targetedItems: resultStats?.targetedItems ?? 0,
            overlapGroups: resultStats?.overlapGroups ?? 0,
            hiddenItems: resultStats?.hiddenItems ?? 0,
            resultSha256: stableHash,
        });
    }

    process.stdout.write(`${JSON.stringify({
        benchmark: "farming-planner-v1",
        profile: "synthetic, empty inventory, no syndicates, all goals quantity 1",
        access: "prioritize-accessible, spoiler protection on, no completed progression",
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        routeData,
        accessData,
        workloads,
    }, null, 2)}\n`);
}

void main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
});
