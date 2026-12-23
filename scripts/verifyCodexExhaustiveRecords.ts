import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import zlib from "node:zlib";
import { buildSearchDetailHash } from "../src/domain/search/searchDetailHash";
import { createCodexQueryClient } from "../src/domain/codex/codexClient";
import { seedPreparedCodexDataset } from "../src/domain/codex/codexDataLoader";
import {
    executeCodexQuery,
    prepareCodexDataset,
    type CodexQueryRequestPayload,
    type CodexWorkerPlayerOverlay,
} from "../src/domain/codex/codexEngine";
import { buildCodexPlayerSignals, evaluateCodexItemState } from "../src/domain/codex/codexOwnership";
import type { CodexIndexEntry, CodexProvenanceEntry } from "../src/domain/codex/codexTypes";
import type { CodexReleaseRecord } from "../src/domain/codex/releaseVersion";
import { FULL_CATALOG, type CatalogId } from "../src/domain/catalog/loadFullCatalog";
import { getCatalogSearchEntries } from "../src/domain/search/globalSearch";
import type { UserStateV2 } from "../src/domain/models/userState";
import { classifyExclusionReason } from "./generate/generateCodexReleaseIndex";

function makeBlankUserState(): UserStateV2 {
    return {
        meta: { schemaVersion: 2, createdAtIso: "2026-01-01T00:00:00.000Z", updatedAtIso: "2026-01-01T00:00:00.000Z" },
        player: { platform: "PC", accountId: "", displayName: "", masteryRank: null },
        ui: { activePage: "codex", expandedGoalNodes: {} },
        prereqs: { completed: {} },
        inventory: { credits: 0, platinum: 0, counts: {}, modRanks: {}, arcaneRanks: {} },
        mastery: { xpByItem: {}, mastered: {}, overLevelMastered: {} },
        missions: { nodeCompletes: {} },
        syndicates: [],
        dailyTasks: [],
        goals: [],
        challenges: { completed: {} },
        intrinsics: { railjack: {}, duviri: {} },
    } as unknown as UserStateV2;
}

const ROOT = process.cwd();
const PROVENANCE_BUCKETS = 64;

interface CliOptions {
    shardIndex: number;
    totalShards: number;
    resume: boolean;
    outDir: string;
}

function parseCli(argv: string[]): CliOptions {
    const opts: CliOptions = {
        shardIndex: 1,
        totalShards: 1,
        resume: false,
        outDir: "/tmp/tenno-codex-record-shards",
    };
    for (const arg of argv) {
        if (arg === "--resume") opts.resume = true;
        else if (arg.startsWith("--shard=")) {
            const m = arg.slice("--shard=".length).match(/^(\d+)\/(\d+)$/);
            if (!m) throw new Error(`Invalid --shard=${arg} (expected K/N)`);
            opts.shardIndex = Number(m[1]);
            opts.totalShards = Number(m[2]);
            if (opts.shardIndex < 1 || opts.totalShards < 1 || opts.shardIndex > opts.totalShards) {
                throw new Error(`Out-of-range --shard=${arg}`);
            }
        } else if (arg.startsWith("--out-dir=")) {
            opts.outDir = path.resolve(arg.slice("--out-dir=".length));
        } else {
            throw new Error(`Unknown flag ${arg}`);
        }
    }
    return opts;
}

function fnv1aBucket(id: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < id.length; i += 1) {
        hash ^= id.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0) % PROVENANCE_BUCKETS;
}

const EMPTY_OVERLAY: CodexWorkerPlayerOverlay = {
    hasEquipmentOrStockData: false,
    hasStockInventorySnapshot: false,
    hasModOrArcaneData: false,
    ownedCounts: {},
    ownedModPaths: [],
    ownedArcanePaths: [],
    masteredCids: [],
    activeGoalCids: [],
    completedPrereqIds: [],
    spoilerProtection: false,
};

function makeQuery(overrides: Partial<CodexQueryRequestPayload> = {}): CodexQueryRequestPayload {
    return {
        q: "",
        releaseFilter: { mode: "any" },
        includeCategories: [],
        excludeCategories: [],
        ownership: "all",
        goalsOnly: false,
        mastery: "all",
        includeAvailability: [],
        excludeAvailability: [],
        groupRelated: false,
        releaseStatus: "all",
        sort: "auto",
        overlay: EMPTY_OVERLAY,
        ...overrides,
    };
}

/** Independently derive expected collectible canonical IDs from FULL_CATALOG + raw WFCD All.json. */
function deriveIndependentExpectedIdentities(): Map<string, { name: string; kind: "item" | "mod" | "arcane"; rawId: string }> {
    const allRaw = JSON.parse(
        fs.readFileSync(path.join(ROOT, "external/warframe-items/raw/All.json"), "utf8"),
    ) as Array<Record<string, unknown>>;
    const publicExportDoc = JSON.parse(
        fs.readFileSync(path.join(ROOT, "scripts/data/codex-releases/public-export-first-seen.v1.json"), "utf8"),
    ) as { recipeOutputs?: Record<string, string> };
    const recipeOutputs = publicExportDoc.recipeOutputs ?? {};
    const allByPath = new Map<string, Record<string, unknown>>();
    for (const row of allRaw) {
        if (typeof row.uniqueName === "string" && row.uniqueName.trim()) {
            allByPath.set(row.uniqueName.trim(), row);
        }
    }
    const searchByPath = new Map(getCatalogSearchEntries().map((e) => [e.id, e]));

    const candidateCids = new Set<string>();
    for (const id of FULL_CATALOG.displayableItemIds) candidateCids.add(id);
    for (const id of FULL_CATALOG.displayableIdsBySource.mods) candidateCids.add(id);
    for (const e of getCatalogSearchEntries()) {
        const cid = e.kind === "mod" ? `mods:${e.id}` : `items:${e.id}`;
        if (FULL_CATALOG.recordsById[cid as CatalogId]) candidateCids.add(cid);
        else if (FULL_CATALOG.recordsById[`items:${e.id}` as CatalogId]) candidateCids.add(`items:${e.id}`);
        else if (FULL_CATALOG.recordsById[`mods:${e.id}` as CatalogId]) candidateCids.add(`mods:${e.id}`);
    }

    const expected = new Map<string, { name: string; kind: "item" | "mod" | "arcane"; rawId: string }>();

    for (const cid of candidateCids) {
        const rec = FULL_CATALOG.recordsById[cid as CatalogId];
        if (!rec || rec.displayAliasOf) continue;
        const pathStr = rec.path;
        if (!pathStr) continue;
        const rawRow = allByPath.get(pathStr);
        const rawCat = typeof rawRow?.category === "string" ? rawRow.category : undefined;
        const isArcaneRecord =
            rawCat === "Arcanes" ||
            rec.categories.includes("Arcanes") ||
            (pathStr.includes("/CosmeticEnhancers/") && !pathStr.includes("/Antiques/") && !pathStr.includes("/Peculiars/"));

        const name = (searchByPath.get(pathStr)?.name ?? rec.displayName ?? String(rawRow?.name ?? "")).trim();
        const exclusion = classifyExclusionReason(cid, pathStr, name, rawCat, rec.categories);
        if (exclusion) continue;

        if (isArcaneRecord && cid.startsWith("mods:") && FULL_CATALOG.recordsById[`items:${pathStr}` as CatalogId]) {
            continue;
        }
        if (!isArcaneRecord && cid.startsWith("items:") && FULL_CATALOG.recordsById[`mods:${pathStr}` as CatalogId]) {
            continue;
        }
        if (name.toLowerCase() === "blueprint") {
            const outputPath = recipeOutputs[pathStr];
            const outputRec = outputPath ? FULL_CATALOG.recordsById[`items:${outputPath}` as CatalogId] : undefined;
            const outputRaw = outputPath ? allByPath.get(outputPath) : undefined;
            const outputName = String(outputRaw?.name ?? outputRec?.displayName ?? "").trim();
            if (!outputName || outputName === outputPath || /^blueprint$/i.test(outputName)) {
                continue;
            }
        }

        const kind: "item" | "mod" | "arcane" = isArcaneRecord
            ? "arcane"
            : cid.startsWith("mods:") || rawCat === "Mods"
                ? "mod"
                : "item";

        expected.set(cid, {
            name,
            kind,
            rawId: pathStr,
        });
    }

    return expected;
}

function validateCandidateIndex(
    expectedMap: ReadonlyMap<string, { name: string; kind: "item" | "mod" | "arcane"; rawId: string }>,
    entries: readonly CodexIndexEntry[],
): string[] {
    const errors: string[] = [];
    const byCid = new Map<string, CodexIndexEntry>();
    for (const e of entries) {
        if (byCid.has(e.cid)) errors.push(`Duplicate cid ${e.cid}`);
        byCid.set(e.cid, e);
    }
    for (const expCid of expectedMap.keys()) {
        if (!byCid.has(expCid)) {
            errors.push(`Missing expected collectible ${expCid}`);
        }
    }
    const checkPinned = (cid: string, expectedRelId: string) => {
        const rec = byCid.get(cid);
        if (!rec) {
            errors.push(`Missing pinned record ${cid}`);
            return;
        }
        if (rec.relId !== expectedRelId) {
            errors.push(`Wrong patch for ${cid}: expected ${expectedRelId}, got ${rec.relId}`);
        }
    };
    checkPinned("items:/Lotus/Powersuits/Inkblot/Inkblot", "u42.0");
    checkPinned("items:/Lotus/Powersuits/Werewolf/VorunaPrime", "u42.0.6");
    checkPinned("items:/Lotus/Upgrades/CosmeticEnhancers/Offensive/MaxEnergyForArmor", "u36.0");
    return errors;
}

async function main() {
    const opts = parseCli(process.argv.slice(2));
    fs.mkdirSync(opts.outDir, { recursive: true });

    const timeline = JSON.parse(
        fs.readFileSync(path.join(ROOT, "src/data/_generated/codex-release-timeline.v1.auto.json"), "utf8"),
    ) as CodexReleaseRecord[];
    const meta = JSON.parse(
        fs.readFileSync(path.join(ROOT, "src/data/_generated/codex-index.v1.meta.json"), "utf8"),
    ) as { familyOnlyCountsByMajor?: Record<number, number> };
    const gzBytes = fs.readFileSync(path.join(ROOT, "public/data/codex-index.v1.auto.json.gz"));
    const indexDoc = JSON.parse(zlib.gunzipSync(gzBytes).toString("utf8")) as { entries: CodexIndexEntry[] };

    const provenanceBuckets = new Map<number, Record<string, CodexProvenanceEntry>>();
    for (let b = 0; b < PROVENANCE_BUCKETS; b += 1) {
        const fname = path.join(ROOT, "public/data/codex-provenance/v1", `bucket-${String(b).padStart(3, "0")}.json`);
        provenanceBuckets.set(b, JSON.parse(fs.readFileSync(fname, "utf8")) as Record<string, CodexProvenanceEntry>);
    }

    const expectedMap = deriveIndependentExpectedIdentities();

    // 1. Mutation-injection negative proofs (missing record + wrong patch)
    const baselineErrors = validateCandidateIndex(expectedMap, indexDoc.entries);
    if (baselineErrors.length > 0) {
        throw new Error(`Baseline reconciliation failed (${baselineErrors.length} errors): ${baselineErrors.slice(0, 5).join("; ")}`);
    }

    const missingInjected = indexDoc.entries.slice(1);
    const missingCaught = validateCandidateIndex(expectedMap, missingInjected);
    if (!missingCaught.some((e) => e.includes("Missing expected collectible"))) {
        throw new Error("Mutation trap FAILED: validator did not catch injected missing record!");
    }

    const wrongPatchInjected = indexDoc.entries.map((e) =>
        e.cid === "items:/Lotus/Powersuits/Werewolf/VorunaPrime" ? { ...e, relId: "u42.0.6.1" } : e,
    );
    const wrongPatchCaught = validateCandidateIndex(expectedMap, wrongPatchInjected);
    if (!wrongPatchCaught.some((e) => e.includes("Wrong patch for items:/Lotus/Powersuits/Werewolf/VorunaPrime"))) {
        throw new Error("Mutation trap FAILED: validator did not catch injected wrong patch!");
    }

    const dataset = prepareCodexDataset(timeline, indexDoc.entries, meta.familyOnlyCountsByMajor);
    seedPreparedCodexDataset(indexDoc.entries);

    // 2. Boundary & virtualized index checks (first, middle, final across sort modes, >12 palette limit, identical names)
    for (const sort of ["newest", "oldest", "az", "za"] as const) {
        const res = executeCodexQuery(dataset, makeQuery({ sort }));
        if (res.rows.length !== dataset.entries.length) {
            throw new Error(`Sort ${sort} returned ${res.rows.length} rows instead of ${dataset.entries.length}`);
        }
        const first = res.rows[0]!;
        const middle = res.rows[Math.floor(res.rows.length / 2)]!;
        const final = res.rows[res.rows.length - 1]!;
        for (const boundaryRow of [first, middle, final]) {
            const hash = buildSearchDetailHash({
                kind: boundaryRow.entry.detailKind,
                id: boundaryRow.entry.path,
            });
            if (!hash.startsWith("#search-detail?")) {
                throw new Error(`Invalid detail hash for boundary record ${boundaryRow.entry.cid}: ${hash}`);
            }
        }
    }

    // Query with >12 matches (beyond quick-search palette limit of 12)
    const primeResults = executeCodexQuery(dataset, makeQuery({ q: "Prime" }));
    if (primeResults.totalMatchingCount <= 12) {
        throw new Error(`Expected >12 matches for "Prime", got ${primeResults.totalMatchingCount}`);
    }

    // Identical display names preserved as distinct canonical IDs
    const byName = new Map<string, string[]>();
    for (const e of dataset.entries) {
        const arr = byName.get(e.name) ?? [];
        arr.push(e.cid);
        byName.set(e.name, arr);
    }
    const multiIdName = [...byName.entries()].find(([, cids]) => cids.length >= 2);
    if (!multiIdName) {
        throw new Error("Expected at least one shared display name with distinct canonical IDs");
    }
    const sharedNameQuery = executeCodexQuery(dataset, makeQuery({ q: multiIdName[0] }));
    const returnedCids = new Set(sharedNameQuery.rows.map((r) => r.entry.cid));
    for (const expectedCid of multiIdName[1]) {
        if (!returnedCids.has(expectedCid)) {
            throw new Error(`Shared display name "${multiIdName[0]}" dropped distinct canonical ID ${expectedCid}`);
        }
    }

    // Cross-check worker protocol vs main-thread fallback
    const fallbackClient = createCodexQueryClient(undefined, true);
    const simulatedWorkerClient = createCodexQueryClient(() => {
        const fake: {
            onmessage: ((ev: MessageEvent) => void) | null;
            onerror: ((ev: ErrorEvent) => void) | null;
            postMessage: (msg: { id: number; type: string; payload?: CodexQueryRequestPayload }) => void;
            terminate: () => void;
        } = {
            onmessage: null,
            onerror: null,
            postMessage(msg) {
                if (msg.type === "query" && msg.payload) {
                    const result = executeCodexQuery(dataset, msg.payload);
                    queueMicrotask(() => {
                        fake.onmessage?.({ data: { id: msg.id, type: "query_ok", result } } as MessageEvent);
                    });
                }
            },
            terminate() {},
        };
        return fake as unknown as Worker;
    });

    const u42Query = makeQuery({ releaseFilter: { mode: "family", from: { kind: "family", value: "42" } } });
    const [workerRes, fallbackRes] = await Promise.all([
        simulatedWorkerClient.query(u42Query),
        fallbackClient.query(u42Query),
    ]);
    if (
        !workerRes ||
        !fallbackRes ||
        JSON.stringify(workerRes.rows.map((r) => r.entry.cid)) !== JSON.stringify(fallbackRes.rows.map((r) => r.entry.cid))
    ) {
        throw new Error("Worker vs main-thread fallback mismatch on Update 42 query!");
    }
    simulatedWorkerClient.dispose();
    fallbackClient.dispose();

    // 3. Resumable deterministic shard verification across all expected records & controls
    const orderedExpectedCids = [...expectedMap.keys()].sort();
    const shardCids = orderedExpectedCids.filter((_, idx) => idx % opts.totalShards === opts.shardIndex - 1);
    const shardPath = path.join(opts.outDir, `codex-records-shard-${opts.shardIndex}-of-${opts.totalShards}.json`);

    const passedSet = new Set<string>();
    if (opts.resume && fs.existsSync(shardPath)) {
        try {
            const prior = JSON.parse(fs.readFileSync(shardPath, "utf8")) as { passedCids?: string[] };
            for (const cid of prior.passedCids ?? []) passedSet.add(cid);
        } catch {
            // Re-run cleanly if corrupt
        }
    }

    const blankSignals = buildCodexPlayerSignals(makeBlankUserState(), {}, false);
    const stockState = makeBlankUserState();
    stockState.alecaFrameProgress = {} as never;
    stockState.inventory.counts["items:/Lotus/Powersuits/Excalibur/Excalibur"] = 1;
    const populatedSignals = buildCodexPlayerSignals(stockState, {}, false);

    const failures: Array<{ cid: string; error: string }> = [];

    for (const cid of shardCids) {
        if (passedSet.has(cid)) continue;
        try {
            const exp = expectedMap.get(cid)!;
            const actual = dataset.byCid.get(cid);
            if (!actual) {
                throw new Error("Missing from prepared Codex dataset");
            }
            if (actual.detailKind !== exp.kind || actual.path !== exp.rawId) {
                throw new Error(`Destination mismatch: expected (${exp.kind}, ${exp.rawId}), got (${actual.detailKind}, ${actual.path})`);
            }

            // Destination hash check
            const expectedHash = buildSearchDetailHash({ kind: exp.kind, id: exp.rawId });
            const actualHash = buildSearchDetailHash({ kind: actual.detailKind, id: actual.path });
            if (actualHash !== expectedHash) {
                throw new Error(`Dossier hash mismatch: ${actualHash} !== ${expectedHash}`);
            }

            // Provenance shard check
            const bucket = provenanceBuckets.get(fnv1aBucket(cid));
            const prov = bucket?.[cid];
            if (!prov) {
                throw new Error("Missing provenance record in bucket shard");
            }
            if (!prov.evidenceUrl || !prov.sourceSection || !prov.fingerprint || !prov.reviewDate) {
                throw new Error(`Incomplete provenance fields: ${JSON.stringify(prov)}`);
            }
            if (prov.precision !== actual.prec || prov.releaseId !== actual.relId) {
                throw new Error(`Provenance/index drift: (${prov.precision}, ${prov.releaseId}) !== (${actual.prec}, ${actual.relId})`);
            }

            // Applicable controls & ownership state machine check
            const blankEval = evaluateCodexItemState(actual, blankSignals);
            if (actual.ownMode === "cosmetic_untracked") {
                if (blankEval.ownership !== "untracked" || actual.goalEligible !== false) {
                    throw new Error(`Cosmetic record ${cid} violated untracked/goalEligible invariant`);
                }
            } else {
                if (blankEval.ownership !== "unknown") {
                    throw new Error(`Blank account marked ${cid} as ${blankEval.ownership} instead of unknown`);
                }
                const isNonGoalTrackable =
                    exp.rawId === "/Lotus/Types/Items/MiscItems/VoidTearDrop" ||
                    exp.rawId === "/Lotus/Types/Items/MiscItems/Luminous" ||
                    (exp.rawId.startsWith("/Lotus/Types/Items/ShipFeatureItems/") &&
                        !/Blueprint$/i.test(exp.rawId) &&
                        !/Blueprint$/i.test(exp.name));
                const expectedGoalEligible = !isNonGoalTrackable;
                if (actual.goalEligible !== expectedGoalEligible) {
                    throw new Error(
                        `Trackable collectible ${cid} expected goalEligible=${String(expectedGoalEligible)}, got ${String(actual.goalEligible)}`,
                    );
                }
            }

            // Verify transition when owned vs missing
            const ownedSignals = {
                ...populatedSignals,
                canonicalCounts: { ...populatedSignals.canonicalCounts, [cid]: 2 },
            };
            const ownedEval = evaluateCodexItemState(actual, ownedSignals);
            if (ownedEval.ownership !== "owned" || ownedEval.quantity < 1) {
                throw new Error(`Owned state failed for ${cid}: ${JSON.stringify(ownedEval)}`);
            }

            passedSet.add(cid);
        } catch (err) {
            failures.push({ cid, error: err instanceof Error ? err.message : String(err) });
        }
    }

    const report = {
        ok: failures.length === 0 && passedSet.size === shardCids.length,
        shard: `${opts.shardIndex}/${opts.totalShards}`,
        globalExpectedRecords: orderedExpectedCids.length,
        shardExpectedRecords: shardCids.length,
        shardPassedRecords: passedSet.size,
        shardFailedRecords: failures.length,
        mutationTrapsVerified: ["inject_missing_record", "inject_wrong_patch"],
        workerFallbackParityVerified: true,
        boundaryPositionsVerified: ["first", "middle", "final", "gt_12_palette_matches", "shared_display_names"],
        failures: failures.slice(0, 25),
        passedCids: [...passedSet],
    };

    fs.writeFileSync(shardPath, JSON.stringify(report, null, 2));
    if (!report.ok) {
        console.error(
            `Codex exhaustive shard ${report.shard} FAILED (${report.shardFailedRecords} failures):`,
            report.failures.slice(0, 5),
        );
        process.exit(1);
    }
    console.log(
        `Codex exhaustive shard ${report.shard} PASSED: ${report.shardPassedRecords}/${report.shardExpectedRecords} records & controls verified (global=${report.globalExpectedRecords}).`,
    );
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
