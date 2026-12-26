import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RECEIPTS_PATH = "docs/product/evidence/acquisition-reaudit-browser-receipts.v2.json";
const PNG_MAGIC = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const PNG_END = Buffer.from("0000000049454e44ae426082", "hex");
const SHA256_HEX = /^[0-9a-f]{64}$/i;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const VERDICTS = new Set(["passed", "failed", "needs-fix"]);
const DOC_DIGEST_KEYS = ["buildArtifactSha256", "dataFingerprintSha256", "dispositionsSha256", "codexIndexSha256"];

const nonBlank = (value) => typeof value === "string" && value.trim().length > 0;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function utcTimestampMs(value) {
    if (typeof value !== "string" || !ISO_UTC.test(value)) return NaN;
    const ms = Date.parse(value);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === value.slice(0, 19) ? ms : NaN;
}

function readPng(filePath) {
    if (!fs.existsSync(filePath)) throw new Error(`Missing PNG: ${filePath}`);
    if (!fs.statSync(filePath).isFile()) throw new Error(`Not a PNG file: ${filePath}`);
    const bytes = fs.readFileSync(filePath);
    if (bytes.length < 45 || !bytes.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)
        || !bytes.subarray(-PNG_END.length).equals(PNG_END)) {
        throw new Error(`Invalid PNG: ${filePath}`);
    }
    return bytes;
}

export function verifyPngFile(filePath) {
    readPng(filePath);
    return true;
}

export function sha256File(filePath) {
    return sha256(fs.readFileSync(filePath));
}

function checkDigest(expected, actual, artifact) {
    if (typeof expected !== "string" || !SHA256_HEX.test(expected) || expected.toLowerCase() !== actual) {
        throw new Error(`SHA-256 mismatch for ${artifact}.`);
    }
}

function matrixTuple(rec, expectedTuples) {
    if (!nonBlank(rec?.engine) || !nonBlank(rec?.viewport) || !nonBlank(rec?.theme)) return null;
    const base = `${rec.engine}|${rec.viewport}|${rec.theme}`;
    if (rec.inputMode === undefined && rec.zoomPercent === undefined) {
        // Named workbench reports have their own legacy case shape and are never exhaustive receipts.
        return !expectedTuples || expectedTuples.has(base) ? base : null;
    }
    if (!["mouse", "touch", "keyboard"].includes(rec.inputMode) || ![100, 200].includes(rec.zoomPercent)) return null;
    const tuple = `${base}|${rec.inputMode}|${rec.zoomPercent}`;
    return expectedTuples?.has(tuple) ? tuple : null;
}

function isBoundCase(rec, doc, buildSha, tuple) {
    if (!tuple || !nonBlank(rec?.canonicalId) || rec.caseId !== `${rec.canonicalId}|${tuple}`) return false;
    if (rec.buildSha !== buildSha) return false;
    if (!nonBlank(rec.capturePath) || !SHA256_HEX.test(rec.captureSha256 ?? "")) return false;
    for (const key of DOC_DIGEST_KEYS) {
        if (!SHA256_HEX.test(rec[key] ?? "") || rec[key].toLowerCase() !== doc[key].toLowerCase()) return false;
    }
    return Number.isFinite(utcTimestampMs(rec.capturedAtUtc));
}

function parseContactSheetEntry(entry) {
    if (!entry || typeof entry !== "object") return null;
    if (!nonBlank(entry.path) || !SHA256_HEX.test(entry.sha256 ?? "")) return null;
    if (!Array.isArray(entry.caseIds) || !entry.caseIds.length || !entry.caseIds.every(nonBlank)) return null;
    if (!Array.isArray(entry.cases) || entry.cases.length !== entry.caseIds.length) return null;
    const tiles = new Map();
    for (let i = 0; i < entry.cases.length; i++) {
        const tile = entry.cases[i];
        if (!tile || typeof tile !== "object" || tile.caseId !== entry.caseIds[i]
            || !SHA256_HEX.test(tile.captureSha256 ?? "") || tiles.has(tile.caseId)) {
            return null;
        }
        tiles.set(tile.caseId, tile.captureSha256.toLowerCase());
    }
    return {
        path: entry.path,
        sha256: entry.sha256.toLowerCase(),
        matrixTuple: nonBlank(entry.matrixTuple) ? entry.matrixTuple : null,
        tiles,
    };
}

function countRecords(records, doc, buildSha, expectedTuples, resolveFile, pngDigest, registeredSheets) {
    let renderedPassedCount = 0;
    let visuallyInspectedPassedCount = 0;
    let visuallyInspectedFailedCount = 0;
    for (const rec of records) {
        if (rec.renderedPassed === true) renderedPassedCount++;
        // Unbound, stale, or artifact-broken prior records stay pending and are never credited.
        if (!VERDICTS.has(rec.visualVerdict) || !nonBlank(rec.inspector) || !nonBlank(rec.observations)) continue;
        const tuple = matrixTuple(rec, expectedTuples);
        if (!isBoundCase(rec, doc, buildSha, tuple)) continue;
        const capturedAtMs = utcTimestampMs(rec.capturedAtUtc);
        const inspectedAtMs = utcTimestampMs(rec.inspectedAt);
        if (!Number.isFinite(capturedAtMs) || !Number.isFinite(inspectedAtMs) || inspectedAtMs < capturedAtMs) {
            continue;
        }
        let actualCaptureSha;
        try {
            actualCaptureSha = pngDigest(resolveFile(rec.capturePath));
        } catch {
            continue;
        }
        if (actualCaptureSha !== rec.captureSha256.toLowerCase()) continue;

        if (rec.sheetSha256 != null) {
            if (!nonBlank(rec.contactSheetPath) || !SHA256_HEX.test(rec.sheetSha256)) continue;
            const absoluteSheet = resolveFile(rec.contactSheetPath);
            const sheetEntry = registeredSheets.get(absoluteSheet);
            if (!sheetEntry || sheetEntry.sha256 !== rec.sheetSha256.toLowerCase()) continue;
            if (sheetEntry.tiles.get(rec.caseId) !== actualCaptureSha) continue;
            if ((rec.inputMode !== undefined || sheetEntry.matrixTuple) && sheetEntry.matrixTuple !== tuple) continue;
            let actualSheetSha;
            try {
                actualSheetSha = pngDigest(absoluteSheet);
            } catch {
                continue;
            }
            if (actualSheetSha !== sheetEntry.sha256) continue;
        }

        if (rec.visualVerdict === "passed" && rec.renderedPassed === true) {
            visuallyInspectedPassedCount++;
        } else if (rec.visualVerdict === "failed" || rec.visualVerdict === "needs-fix") {
            visuallyInspectedFailedCount++;
        }
    }
    return {
        visualCaseCount: records.length,
        renderedPassedCount,
        visuallyInspectedPassedCount,
        visuallyInspectedFailedCount,
        visuallyInspectedPendingCount: records.length - visuallyInspectedPassedCount - visuallyInspectedFailedCount,
    };
}

/**
 * Verdicts are { caseId, verdict, observations, sheetPath? }. Pass no sheets
 * for direct capture review; with sheets, each case must belong to its sheet.
 * Relative receipt and artifact paths are resolved against repoRoot.
 */
export function recordVisualInspection({
    receiptsPath,
    verdicts,
    sheets = /** @type {string[]} */ ([]),
    buildSha,
    buildArtifactSha256,
    inspector,
    timestamp,
    repoRoot,
}) {
    if (!Array.isArray(verdicts) || !verdicts.length) throw new Error("Explicit per-case verdicts are required.");
    if (!nonBlank(inspector)) throw new Error("An explicit inspector is required.");
    if (!nonBlank(buildSha)) throw new Error("An explicit build SHA is required.");
    if (!SHA256_HEX.test(buildArtifactSha256 ?? "")) throw new Error("An explicit build artifact SHA-256 is required.");
    const timestampMs = utcTimestampMs(timestamp);
    if (!Number.isFinite(timestampMs)) {
        throw new Error("An ISO-8601 UTC inspection timestamp is required.");
    }
    const inspectedAt = new Date(timestampMs).toISOString();
    if (!Array.isArray(sheets) || !sheets.every(nonBlank)) throw new Error("Expected explicit contact sheet paths.");

    const resolveFile = (filePath) => path.isAbsolute(filePath) ? filePath : path.resolve(repoRoot, filePath.replace(/\\/g, "/"));
    const receiptFile = resolveFile(receiptsPath);
    const doc = JSON.parse(fs.readFileSync(receiptFile, "utf8"));
    if (!doc || typeof doc !== "object" || !Array.isArray(doc.visualCases)) {
        throw new Error("Browser receipts must contain bound visualCases. For an exhaustive summary, set ACQ_MANIFEST_SUMMARY_OUT to a path in visualReceiptFiles.");
    }
    const expectedTuples = Array.isArray(doc.expectedMatrixTuples) ? new Set(doc.expectedMatrixTuples) : null;
    if (!nonBlank(doc.buildSha) || buildSha !== doc.buildSha) {
        throw new Error("Build SHA does not match the browser receipts.");
    }
    if (!SHA256_HEX.test(doc.buildArtifactSha256 ?? "")) {
        throw new Error("Missing build artifact digest.");
    }
    if (doc.buildArtifactSha256.toLowerCase() !== buildArtifactSha256.toLowerCase()) {
        throw new Error("Build artifact SHA-256 does not match the browser receipts.");
    }
    for (const key of DOC_DIGEST_KEYS.slice(1)) {
        if (!SHA256_HEX.test(doc[key] ?? "")) {
            throw new Error(`Missing document ${key} digest.`);
        }
    }

    const records = new Map();
    for (const rec of doc.visualCases) {
        const caseId = rec?.caseId;
        if (!nonBlank(caseId) || records.has(caseId)) throw new Error(`Invalid or duplicate receipt case ID: ${caseId}`);
        records.set(caseId, rec);
    }

    // Validate and hash the same bytes once, even when multiple cases share a sheet.
    const digests = new Map();
    const pngDigest = (filePath) => {
        if (!digests.has(filePath)) digests.set(filePath, sha256(readPng(filePath)));
        return digests.get(filePath);
    };
    const selectedSheets = new Map();
    for (const sheetPath of sheets) {
        const absolutePath = resolveFile(sheetPath);
        selectedSheets.set(absolutePath, { absolutePath, path: sheetPath, digest: pngDigest(absolutePath), used: false });
    }
    const registeredSheets = new Map();
    const seenSheetPaths = new Set();
    for (const rawEntry of doc.contactSheets ?? []) {
        // Legacy path-only lists do not establish per-case membership.
        if (!rawEntry || typeof rawEntry !== "object" || !nonBlank(rawEntry.path)) continue;
        const absolutePath = resolveFile(rawEntry.path);
        const selected = selectedSheets.get(absolutePath);
        if (seenSheetPaths.has(absolutePath)) {
            if (selected) throw new Error(`Duplicate contact sheet in browser receipts: ${rawEntry.path}`);
            registeredSheets.set(absolutePath, null);
            continue;
        }
        seenSheetPaths.add(absolutePath);
        const parsed = parseContactSheetEntry(rawEntry);
        registeredSheets.set(absolutePath, parsed);
        if (!selected) continue;
        checkDigest(rawEntry.sha256, selected.digest, `contact sheet ${rawEntry.path}`);
        if (!parsed) throw new Error(`Invalid contact sheet metadata in browser receipts: ${rawEntry.path}`);
        selected.entry = parsed;
        selected.path = rawEntry.path;
    }

    const seen = new Set();
    const updates = [];
    for (const review of verdicts) {
        const { caseId, verdict, observations, sheetPath } = review ?? {};
        if (!nonBlank(caseId) || !records.has(caseId)) throw new Error(`Unknown browser receipt case: ${caseId}`);
        if (seen.has(caseId)) throw new Error(`Duplicate verdict for case ${caseId}.`);
        seen.add(caseId);
        if (!VERDICTS.has(verdict)) throw new Error(`Invalid verdict for case ${caseId}: ${verdict}`);
        if (!nonBlank(observations)) throw new Error(`Observations are required for case ${caseId}.`);
        const rec = records.get(caseId);
        if (!nonBlank(rec.capturePath)) throw new Error(`Missing PNG capture path for case ${caseId}.`);
        const capturedAtMs = utcTimestampMs(rec.capturedAtUtc);
        if (!Number.isFinite(capturedAtMs)) throw new Error(`Missing or invalid capture timestamp for case ${caseId}.`);
        if (timestampMs < capturedAtMs) {
            throw new Error(`Inspection timestamp precedes capture timestamp for case ${caseId}.`);
        }
        const tuple = matrixTuple(rec, expectedTuples);
        if (!isBoundCase(rec, doc, buildSha, tuple)) {
            throw new Error(`Capture for case ${caseId} is not bound to this build and matrix position.`);
        }
        if (verdict === "passed" && rec.renderedPassed !== true) throw new Error(`Case ${caseId} did not pass rendering.`);

        const requestedPath = nonBlank(sheetPath) ? resolveFile(sheetPath) : null;
        if (sheetPath !== undefined && !selectedSheets.has(requestedPath)) {
            throw new Error(`Case ${caseId} references a contact sheet not supplied for inspection.`);
        }
        let matchedSheet;
        for (const [absolutePath, sheet] of selectedSheets) {
            if (requestedPath !== null && requestedPath !== absolutePath) continue;
            if (!sheet.entry?.tiles.has(caseId)) continue;
            if (matchedSheet) throw new Error(`Multiple contact sheets cover case ${caseId}; specify its sheetPath.`);
            matchedSheet = sheet;
        }
        if (selectedSheets.size && !matchedSheet) throw new Error(`No supplied contact sheet covers case ${caseId}.`);

        const captureSha256 = pngDigest(resolveFile(rec.capturePath));
        checkDigest(rec.captureSha256, captureSha256, `capture for case ${caseId}`);
        if (matchedSheet) {
            if ((rec.inputMode !== undefined || matchedSheet.entry.matrixTuple) && matchedSheet.entry.matrixTuple !== tuple) {
                throw new Error(`Contact sheet matrix tuple does not match case ${caseId}.`);
            }
            checkDigest(matchedSheet.entry.tiles.get(caseId), captureSha256, `contact sheet tile for case ${caseId}`);
            matchedSheet.used = true;
        }
        updates.push({ rec, verdict, observations: observations.trim(), captureSha256, matchedSheet });
    }
    for (const sheet of selectedSheets.values()) {
        if (!sheet.used) throw new Error(`No explicit verdict uses supplied contact sheet ${sheet.path}.`);
    }

    for (const { rec, verdict, observations, captureSha256, matchedSheet } of updates) {
        if (matchedSheet) {
            rec.contactSheetPath = matchedSheet.path;
            rec.sheetSha256 = matchedSheet.digest;
        } else {
            delete rec.contactSheetPath;
            delete rec.sheetSha256;
        }
        delete rec.inspectorId;
        delete rec.inspectedAtUtc;
        Object.assign(rec, {
            visualVerdict: verdict,
            visuallyInspectedPassed: verdict === "passed",
            observations,
            inspector: inspector.trim(),
            inspectedAt,
            buildSha,
            buildArtifactSha256: doc.buildArtifactSha256,
            captureSha256,
        });
    }

    const counts = countRecords(doc.visualCases, doc, buildSha, expectedTuples, resolveFile, pngDigest, registeredSheets);
    delete doc.visuallyInspectedCount;
    // Never replace the canonical item and automated DOM totals with a screenshot subset.
    doc.visualCaseCount = counts.visualCaseCount;
    doc.visuallyInspectedPassedCount = counts.visuallyInspectedPassedCount;
    doc.visuallyInspectedFailedCount = counts.visuallyInspectedFailedCount;
    doc.visuallyInspectedPendingCount = counts.visuallyInspectedPendingCount;

    // Validation failures and interrupted writes must not alter the original receipts.
    const tempDir = fs.mkdtempSync(path.join(path.dirname(receiptFile), ".visual-inspection-"));
    try {
        const tempFile = path.join(tempDir, "receipts.json");
        fs.writeFileSync(tempFile, JSON.stringify(doc, null, 2) + "\n", "utf8");
        fs.renameSync(tempFile, receiptFile);
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
    return counts;
}

function main() {
    const { values } = parseArgs({
        options: {
            "verdicts-file": { type: "string" },
            case: { type: "string", multiple: true },
            inspector: { type: "string" },
            "build-sha": { type: "string" },
            "build-artifact-sha256": { type: "string" },
            sheet: { type: "string", multiple: true },
        },
    });
    if (values["verdicts-file"] !== undefined && values.case) throw new Error("Use --verdicts-file or --case, not both.");
    const verdicts = values["verdicts-file"] !== undefined
        ? JSON.parse(fs.readFileSync(values["verdicts-file"], "utf8"))
        : values.case?.map((raw) => {
            // Canonical IDs and observations can contain colons.
            const parts = /^(.+?):(passed|failed|needs-fix):(.*)$/s.exec(raw);
            if (!parts) throw new Error("Expected --case=<caseId>:<passed|failed|needs-fix>:<observation>.");
            return { caseId: parts[1], verdict: parts[2], observations: parts[3] };
        });
    const receiptsPath = process.env.ACQ_MANIFEST_SUMMARY_OUT ?? RECEIPTS_PATH;
    const counts = recordVisualInspection({
        receiptsPath,
        verdicts,
        sheets: values.sheet,
        buildSha: values["build-sha"],
        buildArtifactSha256: values["build-artifact-sha256"],
        inspector: values.inspector,
        timestamp: new Date().toISOString(),
        repoRoot: ROOT,
    });
    console.log(JSON.stringify({ receiptsPath: path.resolve(ROOT, receiptsPath), ...counts }, null, 2));
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
    try {
        main();
    } catch (error) {
        console.error(error.message);
        console.error("Usage: node scripts/e2e/recordAcquisitionVisualInspection.mjs --inspector=<id> --build-sha=<sha> --build-artifact-sha256=<sha256> (--verdicts-file=<json> | --case=<caseId>:<passed|failed|needs-fix>:<observation> [--case=...]) [--sheet=<path> ...]");
        process.exitCode = 1;
    }
}
