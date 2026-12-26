import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
    DOSSIER_PROJECTION_ASSET_DIR, DOSSIER_PROJECTION_BUCKET_COUNT, DOSSIER_PROJECTION_DIST_MANIFEST_PATH,
    DOSSIER_PROJECTION_MANIFEST_SHA_META, DOSSIER_PROJECTION_SCHEMA, type AcquisitionAssetDescriptor,
} from "../build/acquisitionPublicAssets";
import { recordVisualInspection } from "../e2e/recordAcquisitionVisualInspection.mjs";
import {
    ACQUISITION_BROWSER_INTERACTION_POLICY,
    ACQUISITION_BROWSER_RECEIPTS_PATH,
    ACQUISITION_PRIORITY_BROWSER_RECEIPTS_PATH,
    ACQUISITION_RELEASE_BROWSER_GRID,
    resolvePortableRepoPath,
    acquisitionBrowserMatrixTuple,
    acquisitionCaptureFileName,
    acquisitionRunKey,
    acquisitionSheetFileName,
    acquisitionVisualCaseId,
    loadAcquisitionBrowserReceipts,
    readAcquisitionDistInputs,
    sha256,
    type AcquisitionBrowserPosition,
    type AcquisitionDistIdentity,
} from "../lib/acquisitionVisualReceipts";

const REVISION = "7".repeat(40);
const BUILD_ID = "c4a9e5d1";
const ID = "mods:/Lotus/Example/First";
const ENGINES = ["chromium", "webkit"];
const VIEWPORTS = ["1366x768", "1440x900", "1920x1080", "320x667", "360x800", "390x844", "430x932", "768x1024", "844x390"];
const OLD_MATRIX = ["chromium|1440x900|dark", "chromium|390x844|light", "webkit|1440x900|dark", "webkit|390x844|light"];
const VIEWPORT_PROFILES = [
    ["1366x768", "mouse", 100], ["1366x768", "keyboard", 100],
    ["1440x900", "mouse", 100], ["1440x900", "keyboard", 100],
    ["1920x1080", "mouse", 100], ["1920x1080", "keyboard", 100],
    ["320x667", "touch", 100], ["360x800", "touch", 100], ["390x844", "touch", 100],
    ["430x932", "touch", 100], ["768x1024", "touch", 100], ["844x390", "touch", 100],
    ["1366x768", "mouse", 200], ["1366x768", "keyboard", 200],
] as const;
const POSITIONS = ENGINES.flatMap(engine => ["dark", "light"].flatMap(theme =>
    VIEWPORT_PROFILES.map(([viewport, inputMode, zoomPercent]) => ({ engine, viewport, theme, inputMode, zoomPercent })),
));
const MATRIX = POSITIONS.map(({ engine, viewport, theme, inputMode, zoomPercent }) => `${engine}|${viewport}|${theme}|${inputMode}|${zoomPercent}`);
const DESKTOP = "chromium|1366x768|dark|mouse|100";
const MOBILE = "webkit|390x844|light|touch|100";
const ZOOM = "webkit|1366x768|light|keyboard|200";
const VERDICT = {
    visualVerdict: "passed",
    inspector: "visual-qa",
    inspectedAt: "2026-11-03T11:00:00.000Z",
    observations: "Checked the individual dossier capture.",
};
const CAPTURE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const SHEET = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", "base64");
const CAPTURED_AT = "2026-11-03T10:00:00.000Z";
const MIRROR = "data/acquisition-fp/manifest.json";
const CODEX = "data/codex-index.v1.auto.json.gz";
const CHUNK = "assets/dossier-a1b2c3d4.js";
const folders: string[] = [];
afterEach(() => {
    vi.restoreAllMocks();
    for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

interface TestDist {
    repoRoot: string;
    distDir: string;
    write: (target: string, content: string | Buffer) => void;
    dispositions: AcquisitionAssetDescriptor;
    routes: AcquisitionAssetDescriptor;
    currency: AcquisitionAssetDescriptor;
    index: string;
    codexBytes: Buffer;
    projectionAssets: AcquisitionAssetDescriptor[];
}

function distFixture(routeJson = '{"acquisitionRoutes":[]}', trackCleanup = true): TestDist {
    const repoRoot = fs.mkdtempSync(fileURLToPath(new URL("./.visual-receipts-", import.meta.url)));
    if (trackCleanup) folders.push(repoRoot);
    const distDir = path.join(repoRoot, "dist");
    const write = (target: string, content: string | Buffer) => {
        const file = path.resolve(repoRoot, target);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
    };
    const asset = (stem: string, json: string, root = "data/acquisition-fp") => {
        const bytes = gzipSync(json);
        const digest = sha256(bytes);
        const assetPath = `${root}/${stem}.${digest.slice(0, 12)}.json.gz`;
        write(`dist/${assetPath}`, bytes);
        return { path: assetPath, sha256: digest, uncompressedSha256: sha256(json), bytes: bytes.length };
    };
    const dispositions = asset("dispositions", '{"byCatalogId":{}}');
    const routes = asset("routes", routeJson);
    const quarantine = asset("quarantine", '{"entries":[]}');
    const bucket = asset("buckets/007", '{"byCatalogId":{}}');
    const currency = asset("currency-rewards/03", '{"rewards":[1]}');
    const manifestVersion = sha256([dispositions, routes, quarantine, bucket, currency]
        .map((descriptor) => descriptor.sha256 + descriptor.uncompressedSha256).join("")).slice(0, 16);
    const manifest = JSON.stringify({ schemaVersion: 1, manifestVersion, assets: {
        dispositions, routes, quarantine, buckets: { "007": bucket }, currencyRewards: { "03": currency },
    } });
    const projectionAssets = Array.from({ length: DOSSIER_PROJECTION_BUCKET_COUNT }, (_, bucket) =>
        asset(String(bucket).padStart(3, "0"), JSON.stringify({ schemaVersion: DOSSIER_PROJECTION_SCHEMA, bucket }), DOSSIER_PROJECTION_ASSET_DIR));
    const dossierManifest = JSON.stringify({ schemaVersion: DOSSIER_PROJECTION_SCHEMA, acquisitionManifestVersion: manifestVersion, assets: projectionAssets });
    write(`dist/${DOSSIER_PROJECTION_DIST_MANIFEST_PATH}`, dossierManifest);
    const index = `<meta name="wfpt-build-id" content="${BUILD_ID}" />`
        + `<meta name="wfpt-acquisition-manifest-sha256" content="${sha256(manifest)}" />`
        + `<meta name="${DOSSIER_PROJECTION_MANIFEST_SHA_META}" content="${sha256(dossierManifest)}" />`
        + '<script type="module" src="/Tenno-Hub/assets/index-a1b2c3d4.js"></script>';
    write("dist/index.html", index);
    write("dist/assets/index-a1b2c3d4.js", `import('./${path.basename(CHUNK)}').then(({ dossier }) => dossier());`);
    write(`dist/${CHUNK}`, 'export const dossier = () => { document.title = "Original"; };');
    write(`dist/${MIRROR}`, manifest);
    const codexBytes = gzipSync('{"entries":[]}');
    write(`dist/${CODEX}`, codexBytes);
    return { repoRoot, distDir, write, dispositions, routes, currency, index, codexBytes, projectionAssets };
}

function fixture({ repoRoot, write, routes, index }: TestDist, identity: AcquisitionDistIdentity) {
    const artifactDir = fs.mkdtempSync(path.join(repoRoot, "review-"));
    folders.push(artifactDir);
    const reviewDir = path.relative(repoRoot, artifactDir);
    const runKey = acquisitionRunKey(identity, REVISION);
    const captureSha256 = sha256(CAPTURE);
    const makeCase = (position: AcquisitionBrowserPosition) => {
        const caseId = acquisitionVisualCaseId(ID, position);
        const capturePath = path.join(reviewDir, acquisitionCaptureFileName(runKey, caseId, captureSha256));
        write(capturePath, CAPTURE);
        return {
            ...identity, ...position, canonicalId: ID, caseId, renderedPassed: true,
            capturePath, captureSha256, capturedAtUtc: CAPTURED_AT, ...VERDICT,
            contactSheetPath: undefined as string | undefined,
            sheetSha256: undefined as string | undefined,
        };
    };
    const header = { schemaVersion: 2, candidateRevision: REVISION, mode: "full", interactionPolicy: ACQUISITION_BROWSER_INTERACTION_POLICY, ...identity };
    const shards = new Map(POSITIONS.map((position, i) => [MATRIX[i]!, {
        path: path.join(reviewDir, `${i}.json`),
        doc: {
            ...header, expectedMatrixTuples: [MATRIX[i]!], visualCases: [makeCase(position)],
            contactSheets: [] as Array<{
                matrixTuple: string; path: string; sha256: string; caseIds: string[];
                cases: Array<{ caseId: string; captureSha256: string }>;
            }>,
        },
    }]));
    const doc = {
        ...header, expectedMatrixTuples: MATRIX.slice(),
        records: [{ ...identity, canonicalId: ID, revision: REVISION, renderedPassed: true,
            engines: ENGINES.slice(), viewports: VIEWPORTS.slice(), matrixTuples: MATRIX.slice() }],
        visualReceiptFiles: [...shards].map(([matrixTuple, shard]) => ({ matrixTuple, path: shard.path })),
    };
    const save = () => {
        write(ACQUISITION_BROWSER_RECEIPTS_PATH, JSON.stringify(doc));
        for (const shard of shards.values()) write(shard.path, JSON.stringify(shard.doc));
    };
    const read = () => loadAcquisitionBrowserReceipts(repoRoot, { ...identity, revision: REVISION });
    const load = () => {
        save();
        return read();
    };
    return { repoRoot, doc, shards, desktop: shards.get(DESKTOP)!.doc.visualCases[0]!, mobile: shards.get(MOBILE)!.doc.visualCases[0]!,
        identity, write, save, read, load, routes, index, reviewDir };
}

describe("served acquisition inputs", () => {
    it("binds ledger hashes to the served gzips and code identity to lazy bundle bytes", () => {
        const { distDir, write, routes, dispositions, codexBytes } = distFixture();
        const { buildArtifactSha256: originalArtifact, ...originalInputs } = readAcquisitionDistInputs(distDir).identity;
        expect(originalInputs).toMatchObject({
            dataFingerprintSha256: sha256(fs.readFileSync(path.join(distDir, routes.path))),
            dispositionsSha256: sha256(fs.readFileSync(path.join(distDir, dispositions.path))),
            codexIndexSha256: sha256(codexBytes),
        });
        write(`dist/${CHUNK}`, 'export const dossier = () => { document.title = "Rebuilt"; };');
        const { buildArtifactSha256: rebuiltArtifact, ...rebuiltInputs } = readAcquisitionDistInputs(distDir).identity;
        expect(rebuiltArtifact).not.toBe(originalArtifact);
        expect(rebuiltInputs).toEqual(originalInputs);
    });

    it("rejects mixed manifest assets even if the served file has the right path and size", () => {
        const { distDir, write, currency } = distFixture();
        const wrongBytes = gzipSync('{"rewards":[2]}');
        expect(wrongBytes.byteLength).toBe(currency.bytes);
        write(`dist/${currency.path}`, wrongBytes);
        expect(() => readAcquisitionDistInputs(distDir)).toThrow(`Acquisition asset size or SHA-256 mismatch: ${currency.path}`);
    });

    it("rejects a corrupted or missing dossier shard and unlisted dossier bytes", () => {
        const { distDir, write, projectionAssets } = distFixture();
        const shard = projectionAssets[0]!;
        const file = path.join(distDir, shard.path);
        const bytes = fs.readFileSync(file);
        fs.rmSync(file);
        expect(() => readAcquisitionDistInputs(distDir)).toThrow(/ENOENT/);
        write(`dist/${shard.path}`, gzipSync('{"schemaVersion":1,"bucket":9}'));
        expect(() => readAcquisitionDistInputs(distDir)).toThrow(`Acquisition asset size or SHA-256 mismatch: ${shard.path}`);
        write(`dist/${shard.path}`, bytes);
        const unlisted = `${DOSSIER_PROJECTION_ASSET_DIR}/001.000000000000.json.gz`;
        write(`dist/${unlisted}`, bytes);
        expect(() => readAcquisitionDistInputs(distDir)).toThrow(`Unlisted acquisition asset published: ${unlisted}`);
    });

    it("rejects another build's otherwise self-consistent manifest and assets", () => {
        const { distDir } = distFixture();
        const other = distFixture('{"acquisitionRoutes":[{}]}');
        const fingerprintDir = path.join(distDir, "data/acquisition-fp");
        fs.rmSync(fingerprintDir, { recursive: true });
        fs.cpSync(path.join(other.distDir, "data/acquisition-fp"), fingerprintDir, { recursive: true });
        expect(() => readAcquisitionDistInputs(distDir)).toThrow("Acquisition manifest does not match the built index marker");
    });

    it.each([
        "data/acquisition-routes.v2.auto.json.gz", "data/acquisition-dispositions.v1.auto.json.gz",
        "data/acquisition-quarantine.v1.auto.json.gz", "data/acquisition-buckets/v1/007.json.gz", "data/currency-rewards/v1/03.json.gz",
    ])("rejects leaked unversioned acquisition input %s", (legacy) => {
        const { distDir, write } = distFixture();
        write(`dist/${legacy}`, gzipSync("{}"));
        expect(() => readAcquisitionDistInputs(distDir)).toThrow("Unversioned acquisition asset published:");
    });

    it("rejects an obsolete fingerprinted artifact not listed in the build manifest", () => {
        const { distDir, write } = distFixture();
        const obsolete = gzipSync('{"acquisitionRoutes":[{}]}');
        const obsoletePath = `data/acquisition-fp/routes.${sha256(obsolete).slice(0, 12)}.json.gz`;
        write(`dist/${obsoletePath}`, obsolete);
        expect(() => readAcquisitionDistInputs(distDir)).toThrow(`Unlisted acquisition asset published: ${obsoletePath}`);
    });
});

describe("acquisition browser receipt readers", () => {
    let sharedBuild: TestDist;
    let sharedIdentity: AcquisitionDistIdentity;
    beforeAll(() => {
        sharedBuild = distFixture(undefined, false);
        sharedIdentity = readAcquisitionDistInputs(sharedBuild.distDir).identity;
    });
    afterAll(() => {
        if (sharedBuild) fs.rmSync(sharedBuild.repoRoot, { recursive: true, force: true });
    });
    const receipts = () => fixture(sharedBuild, sharedIdentity);

    it("reports absent historical screenshots without promoting old DOM or visual flags", () => {
        const { doc, load } = receipts();
        const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
        doc.interactionPolicy = "attribute-opened-legacy";
        doc.visualReceiptFiles = [];
        Object.assign(doc.records[0]!, { capturePath: "lost-historical-capture.png", visuallyInspectedPassed: true, visualVerdict: "passed" });
        const result = load();
        expect(result.renderedById.size).toBe(0);
        expect(result.visuallyInspectedById.size).toBe(0);
        expect(warning).toHaveBeenCalledWith(expect.stringMatching(/Historical acquisition screenshots missing: 1.*lost-historical-capture\.png/));
    });

    it("credits complete digest-bound DOM and visual passes across the required engine, theme, input and zoom profiles", () => {
        const { load, desktop } = receipts();
        expect(ACQUISITION_RELEASE_BROWSER_GRID.map(acquisitionBrowserMatrixTuple).sort()).toEqual(MATRIX.slice().sort());
        const result = load();
        expect(result.renderedById.get(ID)?.matrixTuples).toEqual(MATRIX);
        expect(result.visuallyInspectedById.get(ID)).toEqual({
            caseId: desktop.caseId, inspector: VERDICT.inspector, inspectedAt: VERDICT.inspectedAt,
            reviewedPath: desktop.capturePath, fullResolutionReviewed: true,
        });
    });

    it.each(["build marker", "same-SHA build artifact", "acquisition data"])("does not reuse a DOM or visual pass after the served %s changes", (changed) => {
        const build = distFixture();
        const { write, load, routes, index } = fixture(build, readAcquisitionDistInputs(build.distDir).identity);
        vi.spyOn(console, "warn").mockImplementation(() => {});
        if (changed === "acquisition data") {
            write(`dist/${routes.path}`, gzipSync('{"acquisitionRoutes":[{}]}'));
        } else if (changed === "build marker") {
            write("dist/index.html", index.replace(BUILD_ID, "9faa9678"));
        } else {
            write(`dist/${CHUNK}`, 'export const dossier = () => { document.title = "Updated"; };');
        }
        const result = load();
        expect(result.renderedById.size).toBe(0);
        expect(result.visuallyInspectedById.size).toBe(0);
    });

    it.each(["priority smoke", "old four tuples", "legacy interaction policy", "missing WebKit mobile", "missing 1920px desktop",
        "missing keyboard zoom result", "duplicate tuple", "mixed old/new tuples", "malformed duplicate canonical record", "stale canonical artifact", "failed render"])("does not promote %s to release evidence", scenario => {
        const { doc, load } = receipts();
        const record = doc.records[0]!;
        if (scenario === "priority smoke") doc.mode = "priority";
        else if (scenario === "old four tuples") record.matrixTuples = doc.expectedMatrixTuples = OLD_MATRIX.slice();
        else if (scenario === "legacy interaction policy") doc.interactionPolicy = "exact-title-all-route-disclosures-release-grid-v3";
        else if (scenario === "missing WebKit mobile") {
            doc.expectedMatrixTuples = doc.expectedMatrixTuples.filter(tuple => tuple !== MOBILE);
            record.matrixTuples = record.matrixTuples.filter(tuple => tuple !== MOBILE);
        } else if (scenario === "missing 1920px desktop") {
            doc.expectedMatrixTuples = MATRIX.filter(tuple => !tuple.includes("|1920x1080|"));
            record.matrixTuples = doc.expectedMatrixTuples.slice();
            record.viewports = VIEWPORTS.filter(viewport => viewport !== "1920x1080");
        } else if (scenario === "missing keyboard zoom result") record.matrixTuples = record.matrixTuples.filter(tuple => tuple !== ZOOM);
        else if (scenario === "duplicate tuple") record.matrixTuples[3] = MATRIX[0]!;
        else if (scenario === "mixed old/new tuples") record.matrixTuples[MATRIX.indexOf(ZOOM)] = "webkit|1366x768|light";
        else if (scenario === "malformed duplicate canonical record") doc.records.unshift({ ...record, buildArtifactSha256: "malformed" });
        else if (scenario === "failed render") record.renderedPassed = false;
        else record.buildArtifactSha256 = "0".repeat(64);
        const result = load();
        expect(result.renderedById.has(ID)).toBe(false);
        expect(result.visuallyInspectedById.has(ID)).toBe(false);
    });

    it.each(["pending verdict", "unavailable capture", "unavailable tuple file", "wrong tuple file", "priority tuple file", "stale tuple file", "old visual case"])(
        "does not infer full visual review with a %s", scenario => {
            const { doc, shards, load } = receipts();
            const zoom = shards.get(ZOOM)!;
            const zoomCase = zoom.doc.visualCases[0]!;
            if (scenario === "pending verdict") zoomCase.visualVerdict = "pending";
            else if (scenario === "unavailable capture") zoom.doc.visualCases.pop();
            else if (scenario === "unavailable tuple file") doc.visualReceiptFiles = doc.visualReceiptFiles.filter(file => file.matrixTuple !== ZOOM);
            else if (scenario === "wrong tuple file") doc.visualReceiptFiles.find(file => file.matrixTuple === ZOOM)!.path = shards.get(MOBILE)!.path;
            else if (scenario === "priority tuple file") zoom.doc.mode = "priority";
            else if (scenario === "stale tuple file") zoom.doc.buildArtifactSha256 = "0".repeat(64);
            else Object.assign(zoomCase, { caseId: `${ID}|webkit|1366x768|light`, inputMode: undefined, zoomPercent: undefined });
            const result = load();
            expect(result.renderedById.has(ID)).toBe(true);
            expect(result.visuallyInspectedById.has(ID)).toBe(false);
        },
    );

    it.each([
        { captureSha256: undefined }, { inspector: undefined }, { observations: " " },
        { inspectedAt: "2026-02-30T10:00:00.000Z" }, { inspectedAt: "2026-11-03T09:00:00Z" },
        { theme: "light" }, { inputMode: "keyboard" }, { zoomPercent: 200 }, { dispositionsSha256: "9".repeat(64) },
    ])("does not credit an incomplete or mismatched case: %j", (edit) => {
        const { load, desktop } = receipts();
        Object.assign(desktop, edit);
        expect(load().visuallyInspectedById.size).toBe(0);
    });

    it("rejects transplanting a valid PNG path into another matrix case", () => {
        const { load, desktop, mobile } = receipts();
        mobile.capturePath = desktop.capturePath;
        expect(load().visuallyInspectedById.has(ID)).toBe(false);
    });

    it("rejects a malformed duplicate of an otherwise valid case", () => {
        const { load, shards, desktop } = receipts();
        shards.get(DESKTOP)!.doc.visualCases.push({ ...desktop, inputMode: "touch" });
        const result = load();
        expect(result.renderedById.has(ID)).toBe(true);
        expect(result.visuallyInspectedById.has(ID)).toBe(false);
    });

    it("rejects removed or changed capture files even when inspection metadata is complete", () => {
        const { repoRoot, write, load, desktop } = receipts();
        const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
        fs.unlinkSync(path.resolve(repoRoot, desktop.capturePath));
        expect(load().visuallyInspectedById.size).toBe(0);
        expect(warning).toHaveBeenCalledWith(expect.stringMatching(/Missing or invalid acquisition capture PNGs: 1/));
        write(desktop.capturePath, SHEET);
        expect(load().visuallyInspectedById.size).toBe(0);
    });

    it("requires a verified sheet PNG and the exact matrix case and capture digest shown in its tile", () => {
        const { shards, write, load, desktop, mobile, reviewDir } = receipts();
        const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
        const sheetSha256 = sha256(SHEET);
        const cases = [{ caseId: desktop.caseId, captureSha256: desktop.captureSha256 }];
        const sheetPath = path.join(reviewDir, acquisitionSheetFileName(sheetSha256, cases));
        write(sheetPath, SHEET);
        Object.assign(desktop, { contactSheetPath: sheetPath, sheetSha256 });
        const sheet = { matrixTuple: DESKTOP, path: sheetPath, sha256: sheetSha256, caseIds: [mobile.caseId], cases: [{ caseId: mobile.caseId, captureSha256: mobile.captureSha256 }] };
        shards.get(DESKTOP)!.doc.contactSheets.push(sheet);
        expect(load().visuallyInspectedById.size).toBe(0);
        sheet.caseIds[0] = desktop.caseId;
        sheet.cases[0] = { caseId: desktop.caseId, captureSha256: sheetSha256 };
        expect(load().visuallyInspectedById.size).toBe(0);
        sheet.cases = cases;
        expect(load().visuallyInspectedById.get(ID)).toMatchObject({ caseId: desktop.caseId, reviewedPath: sheetPath, fullResolutionReviewed: false });
        write(sheetPath, CAPTURE);
        expect(load().visuallyInspectedById.size).toBe(0);
        expect(warning).toHaveBeenCalledWith(expect.stringMatching(/Uncredited acquisition contact sheet:.*digest mismatch/));
    });

    it("records a single keyboard/zoom verdict only against the matching tuple and capture tile", () => {
        const { repoRoot, load, read, save, shards, identity, write, reviewDir } = receipts();
        const shard = shards.get(ZOOM)!;
        const rec = shard.doc.visualCases[0]!;
        rec.visualVerdict = "pending";
        const cases = [{ caseId: rec.caseId, captureSha256: rec.captureSha256 }];
        const sheetSha256 = sha256(SHEET);
        const sheetPath = path.join(reviewDir, acquisitionSheetFileName(sheetSha256, cases));
        write(sheetPath, SHEET);
        const sheet = { matrixTuple: "webkit|1366x768|light|keyboard|100", path: sheetPath, sha256: sheetSha256, caseIds: [rec.caseId], cases };
        shard.doc.contactSheets.push(sheet);
        const options = {
            repoRoot, receiptsPath: shard.path, sheets: [sheetPath], buildSha: identity.buildSha, buildArtifactSha256: identity.buildArtifactSha256,
            verdicts: [{ caseId: rec.caseId, verdict: "passed", observations: VERDICT.observations }],
            inspector: VERDICT.inspector, timestamp: VERDICT.inspectedAt,
        };
        expect(load().visuallyInspectedById.has(ID)).toBe(false);
        expect(() => recordVisualInspection(options)).toThrow(/matrix tuple does not match/);
        sheet.matrixTuple = ZOOM;
        save();
        expect(recordVisualInspection(options).visuallyInspectedPassedCount).toBe(1);
        expect(read().visuallyInspectedById.get(ID)).toMatchObject({ caseId: rec.caseId, reviewedPath: sheetPath, fullResolutionReviewed: false });
    });

    it("keeps priority browser receipts separate from full-mode receipts and resolves backslash relative paths portably", () => {
        expect(ACQUISITION_PRIORITY_BROWSER_RECEIPTS_PATH).not.toBe(ACQUISITION_BROWSER_RECEIPTS_PATH);
        const { repoRoot, load, doc, shards, save, desktop } = receipts();
        const winPath = (p: string) => p.replace(/\//g, "\\");
        expect(resolvePortableRepoPath(repoRoot, "a\\b\\c.json")).toBe(path.resolve(repoRoot, "a/b/c.json"));
        doc.visualReceiptFiles = doc.visualReceiptFiles.map((entry: { matrixTuple: string; path: string }) => ({
            ...entry,
            path: winPath(entry.path),
        }));
        desktop.capturePath = winPath(desktop.capturePath);
        save();
        expect(shards.get(DESKTOP)!.doc.visualCases[0]!.capturePath).toContain("\\");
        const loaded = load();
        expect(loaded.renderedById.has(ID)).toBe(true);
        expect(loaded.visuallyInspectedById.has(ID)).toBe(true);
    });
});
