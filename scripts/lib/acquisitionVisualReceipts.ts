import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
    ACQUISITION_DIST_MANIFEST_PATH, ACQUISITION_MANIFEST_SHA_META,
    DOSSIER_PROJECTION_DIST_MANIFEST_PATH, DOSSIER_PROJECTION_MANIFEST_SHA_META,
    assertAcquisitionPublicationLayout, assertDossierProjectionPublicationLayout,
    parseAcquisitionManifest, parseDossierProjectionManifest, readVerifiedAcquisitionAsset,
} from "../build/acquisitionPublicAssets.ts";

export const ACQUISITION_BROWSER_RECEIPTS_PATH = "docs/product/evidence/acquisition-reaudit-browser-receipts.v2.json";
export const ACQUISITION_PRIORITY_BROWSER_RECEIPTS_PATH = "docs/product/evidence/acquisition-reaudit-priority-browser-receipts.v2.json";
export const ACQUISITION_BROWSER_INTERACTION_POLICY = "exact-title-all-route-disclosures-browser-integrity-release-grid-v4";

export function resolvePortableRepoPath(repoRoot: string, rawPath: string): string {
    if (path.isAbsolute(rawPath)) return rawPath;
    return path.resolve(repoRoot, rawPath.replace(/\\/g, "/"));
}
const RELEASE_ENGINES = ["chromium", "webkit"] as const;
const RELEASE_THEMES = ["dark", "light"] as const;
const RELEASE_DESKTOP_VIEWPORTS = ["1366x768", "1440x900", "1920x1080"] as const;
const RELEASE_TOUCH_VIEWPORTS = ["320x667", "360x800", "390x844", "430x932", "768x1024", "844x390"] as const;
const RELEASE_VIEWPORTS = [...RELEASE_DESKTOP_VIEWPORTS, ...RELEASE_TOUCH_VIEWPORTS];
const DESKTOP_ZOOM_VIEWPORT = "1366x768";

export interface AcquisitionBrowserPosition {
    engine: string;
    viewport: string;
    theme: string;
    inputMode: "mouse" | "touch" | "keyboard";
    zoomPercent: 100 | 200;
}

export const ACQUISITION_RELEASE_BROWSER_GRID: readonly AcquisitionBrowserPosition[] = RELEASE_ENGINES.flatMap(engine =>
    RELEASE_THEMES.flatMap(theme => [
        ...RELEASE_DESKTOP_VIEWPORTS.flatMap(viewport => (["mouse", "keyboard"] as const).map(inputMode => ({
            engine, viewport, theme, inputMode, zoomPercent: 100 as const,
        }))),
        ...RELEASE_TOUCH_VIEWPORTS.map(viewport => ({ engine, viewport, theme, inputMode: "touch" as const, zoomPercent: 100 as const })),
        ...(["mouse", "keyboard"] as const).map(inputMode => ({
            engine, viewport: DESKTOP_ZOOM_VIEWPORT, theme, inputMode, zoomPercent: 200 as const,
        })),
    ]),
);
const REQUIRED_CATALOG_TUPLES = new Set(ACQUISITION_RELEASE_BROWSER_GRID.map(acquisitionBrowserMatrixTuple));
const REQUIRED_ENGINES = new Set<string>(RELEASE_ENGINES);
const REQUIRED_VIEWPORTS = new Set<string>(RELEASE_VIEWPORTS);
const DIST_STATIC_PATHS = {
    index: "index.html",
    manifest: ACQUISITION_DIST_MANIFEST_PATH,
    dossierProjection: DOSSIER_PROJECTION_DIST_MANIFEST_PATH,
    codexIndex: "data/codex-index.v1.auto.json.gz",
} as const;
const manifestMarker = (name: string) => new RegExp(`<meta\\s+name=["']${name}["']\\s+content=["']([0-9a-f]{64})["']\\s*\\/?>`, "i");
const MANIFEST_MARKER = manifestMarker(ACQUISITION_MANIFEST_SHA_META);
const DOSSIER_PROJECTION_MARKER = manifestMarker(DOSSIER_PROJECTION_MANIFEST_SHA_META);

const SHA256_HEX = /^[0-9a-f]{64}$/i;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const PNG_MAGIC = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const PNG_END = Buffer.from("0000000049454e44ae426082", "hex");

export interface AcquisitionDistIdentity {
    buildSha: string;
    buildArtifactSha256: string;
    dataFingerprintSha256: string;
    dispositionsSha256: string;
    codexIndexSha256: string;
}

export function sha256(bytes: Buffer | string): string {
    return createHash("sha256").update(bytes).digest("hex");
}

export function readAcquisitionDistInputs(distDir: string) {
    const files = new Map<string, Buffer>();
    const read = (relativePath: string) => {
        const bytes = fs.readFileSync(path.join(distDir, relativePath));
        files.set(relativePath, bytes);
        return bytes;
    };
    const index = read(DIST_STATIC_PATHS.index);
    const html = index.toString("utf8");
    const buildSha = /<meta\s+name=["']wfpt-build-id["']\s+content=["']([0-9a-f]{7,64})["']\s*\/?>/i.exec(html)?.[1];
    if (!buildSha) throw new Error("dist/index.html has no wfpt-build-id commit marker.");
    const mirror = read(DIST_STATIC_PATHS.manifest);
    if (sha256(mirror) !== MANIFEST_MARKER.exec(html)?.[1]) {
        throw new Error(`Acquisition manifest does not match the built index marker: ${DIST_STATIC_PATHS.manifest}`);
    }
    const { manifest, descriptors } = parseAcquisitionManifest(mirror);
    const dossierManifestBytes = read(DIST_STATIC_PATHS.dossierProjection);
    if (sha256(dossierManifestBytes) !== DOSSIER_PROJECTION_MARKER.exec(html)?.[1]) {
        throw new Error(`Dossier projection manifest does not match the built index marker: ${DIST_STATIC_PATHS.dossierProjection}`);
    }
    const dossierProjection = parseDossierProjectionManifest(dossierManifestBytes, manifest.manifestVersion);
    assertAcquisitionPublicationLayout(distDir, descriptors);
    assertDossierProjectionPublicationLayout(distDir, dossierProjection.assets);
    for (const asset of descriptors.values()) files.set(asset.path, readVerifiedAcquisitionAsset(distDir, asset));
    const { routes, dispositions } = manifest.assets;
    const paths = { ...DIST_STATIC_PATHS, routes: routes.path, dispositions: dispositions.path };
    const codexIndexSha256 = sha256(read(paths.codexIndex));

    // Bind the served entry page and actual emitted assets, including lazy and worker chunks.
    const artifactHash = createHash("sha256");
    const buildAssetDigests = new Map<string, string>();
    const addArtifact = (relativePath: string, bytes: Buffer) => {
        const digest = createHash("sha256").update(bytes).digest();
        artifactHash.update(`${Buffer.byteLength(relativePath)}:${relativePath}`).update(digest);
        return digest;
    };
    const walkAssets = (dir: string) => {
        const fullDir = path.join(distDir, dir);
        const entries = fs.readdirSync(fullDir, { withFileTypes: true });
        entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
        for (const entry of entries) {
            const rel = `${dir}/${entry.name}`;
            if (entry.isDirectory()) walkAssets(rel);
            else if (entry.isFile()) buildAssetDigests.set(rel, addArtifact(rel, fs.readFileSync(path.join(fullDir, entry.name))).toString("hex"));
            else throw new Error(`Unexpected non-regular build asset: ${rel}`);
        }
    };
    addArtifact(paths.index, index);
    addArtifact(paths.dossierProjection, dossierManifestBytes);
    for (const asset of dossierProjection.assets) {
        const bytes = readVerifiedAcquisitionAsset(distDir, asset);
        files.set(asset.path, bytes);
        addArtifact(asset.path, bytes);
    }
    walkAssets("assets");
    if (!buildAssetDigests.size) throw new Error("dist/assets has no emitted build artifacts.");

    const identity: AcquisitionDistIdentity = {
        buildSha,
        buildArtifactSha256: artifactHash.digest("hex"),
        dataFingerprintSha256: routes.sha256,
        dispositionsSha256: dispositions.sha256,
        codexIndexSha256,
    };
    return { identity, manifest, paths, files, buildAssetDigests };
}

export function matchesAcquisitionDistIdentity(rec: Record<string, unknown>, identity: AcquisitionDistIdentity): boolean {
    return rec.buildSha === identity.buildSha
        && rec.buildArtifactSha256 === identity.buildArtifactSha256
        && rec.dataFingerprintSha256 === identity.dataFingerprintSha256
        && rec.dispositionsSha256 === identity.dispositionsSha256
        && rec.codexIndexSha256 === identity.codexIndexSha256;
}

export function acquisitionBrowserMatrixTuple({ engine, viewport, theme, inputMode, zoomPercent }: AcquisitionBrowserPosition): string {
    return `${engine}|${viewport}|${theme}|${inputMode}|${zoomPercent}`;
}

export function acquisitionVisualCaseId(canonicalId: string, position: AcquisitionBrowserPosition): string {
    return `${canonicalId}|${acquisitionBrowserMatrixTuple(position)}`;
}

function hasExactly(values: readonly string[] | undefined, expected: ReadonlySet<string>): values is readonly string[] {
    return values?.length === expected.size && values.every(value => expected.has(value)) && new Set(values).size === expected.size;
}

export function hasExactAcquisitionReleaseGrid(tuples: readonly string[] | undefined): boolean {
    return hasExactly(tuples, REQUIRED_CATALOG_TUPLES);
}

export function acquisitionRunKey(identity: AcquisitionDistIdentity, candidateRevision: string): string {
    return sha256(JSON.stringify([identity.buildSha, identity.buildArtifactSha256, identity.dataFingerprintSha256,
        identity.dispositionsSha256, identity.codexIndexSha256, candidateRevision, ACQUISITION_BROWSER_INTERACTION_POLICY]));
}

export function acquisitionCaptureFileName(runKey: string, caseId: string, captureSha256: string): string {
    return `capture-${sha256(`${runKey}|${caseId}|${captureSha256}`)}.png`;
}

export function acquisitionSheetFileName(sheetSha256: string, cases: ReadonlyArray<{ caseId: string; captureSha256: string }>): string {
    return `contact-sheet-${sha256(JSON.stringify([sheetSha256, cases]))}.png`;
}

export function utcTimestampMs(value: unknown): number {
    if (typeof value !== "string" || !ISO_UTC.test(value)) return NaN;
    const ms = Date.parse(value);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === value.slice(0, 19) ? ms : NaN;
}

export function readVerifiedPng(filePath: string, expectedSha256: string): Buffer {
    const bytes = fs.readFileSync(filePath);
    if (bytes.length < 45 || !bytes.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC) || !bytes.subarray(-PNG_END.length).equals(PNG_END)) {
        throw new Error(`Invalid PNG: ${filePath}`);
    }
    if (sha256(bytes) !== expectedSha256.toLowerCase()) throw new Error(`PNG digest mismatch: ${filePath}`);
    return bytes;
}

interface RenderedBrowserRecord {
    revision: string;
    dataFingerprintSha256: string;
    engines: string[];
    viewports: string[];
    matrixTuples: string[];
}

interface PassedVisualCase {
    caseId: string;
    inspector: string;
    inspectedAt: string;
    reviewedPath: string;
    fullResolutionReviewed: boolean;
}

const NonBlank = z.string().refine((value) => value.trim().length > 0);
const Digest = z.string().regex(SHA256_HEX);
const IdentityFields = {
    buildSha: z.string().regex(/^[0-9a-f]{7,64}$/i),
    buildArtifactSha256: Digest,
    dataFingerprintSha256: Digest,
    dispositionsSha256: Digest,
    codexIndexSha256: Digest,
};
const VisualReceiptFile = z.object({ matrixTuple: NonBlank, path: NonBlank });
const ReceiptDocument = z.object({
    schemaVersion: z.number().optional(),
    mode: z.string().optional(),
    interactionPolicy: z.string().optional(),
    candidateRevision: z.string().optional(),
    expectedMatrixTuples: z.array(NonBlank).optional(),
    records: z.array(z.unknown()).optional(),
    entries: z.array(z.unknown()).optional(),
    visualCases: z.array(z.unknown()).optional(), // Historical, never release credit.
    visualReceiptFiles: z.array(z.unknown()).optional(),
    buildSha: IdentityFields.buildSha.optional(),
    buildArtifactSha256: Digest.optional(),
    dataFingerprintSha256: Digest.optional(),
    dispositionsSha256: Digest.optional(),
    codexIndexSha256: Digest.optional(),
});
const CanonicalRender = z.object({
    canonicalId: NonBlank,
    revision: z.string().optional(),
    buildSha: IdentityFields.buildSha.optional(),
    buildArtifactSha256: Digest.optional(),
    dataFingerprintSha256: Digest.optional(),
    dispositionsSha256: Digest.optional(),
    codexIndexSha256: Digest.optional(),
    engines: z.array(NonBlank).optional(),
    viewports: z.array(NonBlank).optional(),
    matrixTuples: z.array(NonBlank).optional(),
    renderedPassed: z.boolean().optional(),
    errors: z.array(z.string()).optional(),
    capturePath: NonBlank.nullable().optional(),
    visuallyInspectedPassed: z.boolean().optional(),
    visualVerdict: z.string().optional(),
});
const CapturedCaseId = z.object({ caseId: NonBlank, canonicalId: NonBlank });
const CapturedVisualCase = CapturedCaseId.extend({
    ...IdentityFields,
    engine: NonBlank,
    viewport: NonBlank,
    theme: NonBlank,
    inputMode: z.enum(["mouse", "touch", "keyboard"]),
    zoomPercent: z.union([z.literal(100), z.literal(200)]),
    renderedPassed: z.boolean(),
    capturePath: NonBlank,
    captureSha256: Digest,
    capturedAtUtc: z.string(),
    visualVerdict: z.string().optional(),
    inspector: NonBlank.optional(),
    inspectedAt: z.string().optional(),
    observations: NonBlank.optional(),
    contactSheetPath: NonBlank.optional(),
    sheetSha256: Digest.optional(),
});
const ContactSheet = z.object({
    path: NonBlank,
    sha256: Digest,
    caseIds: z.array(NonBlank).min(1),
    cases: z.array(z.object({ caseId: NonBlank, captureSha256: Digest })),
    matrixTuple: NonBlank,
});
const VisualReceiptDocument = z.object({
    ...IdentityFields,
    schemaVersion: z.literal(2),
    interactionPolicy: z.literal(ACQUISITION_BROWSER_INTERACTION_POLICY),
    mode: z.literal("full"),
    candidateRevision: NonBlank,
    expectedMatrixTuples: z.tuple([NonBlank]),
    visualCases: z.array(z.unknown()),
    contactSheets: z.array(z.unknown()),
});

/** Credit each stage only after every required tuple for that ID passes it. */
export function loadAcquisitionBrowserReceipts(
    repoRoot: string,
    expected: { revision: string; dataFingerprintSha256: string; dispositionsSha256: string },
) {
    const renderedById = new Map<string, RenderedBrowserRecord>();
    const visuallyInspectedById = new Map<string, PassedVisualCase>();
    const result = { renderedById, visuallyInspectedById };
    const receiptPath = path.resolve(repoRoot, ACQUISITION_BROWSER_RECEIPTS_PATH);
    if (!fs.existsSync(receiptPath)) return result;
    let raw: unknown;
    try {
        raw = JSON.parse(fs.readFileSync(receiptPath, "utf8"));
    } catch (error) {
        console.warn(`Unreadable acquisition browser receipts: ${String(error)}`);
        return result;
    }
    const doc = ReceiptDocument.safeParse(raw).data;
    if (!doc) return result;
    let identity: AcquisitionDistIdentity | undefined;
    if (doc.schemaVersion === 2 && doc.mode === "full" && doc.interactionPolicy === ACQUISITION_BROWSER_INTERACTION_POLICY
        && doc.candidateRevision === expected.revision && doc.dataFingerprintSha256 === expected.dataFingerprintSha256
        && doc.dispositionsSha256 === expected.dispositionsSha256 && hasExactAcquisitionReleaseGrid(doc.expectedMatrixTuples)) {
        try {
            const current = readAcquisitionDistInputs(path.join(repoRoot, "dist")).identity;
            if (matchesAcquisitionDistIdentity(doc, current)) identity = current;
        } catch (error) {
            console.warn(`Acquisition browser evidence is uncredited without its served dist build and data: ${String(error)}`);
        }
    }
    const historicalMissingPaths = new Set<string>();
    let historicalWithoutPath = 0;
    const seenCanonicalIds = new Set<string>();
    for (const item of doc.records ?? (doc.interactionPolicy === ACQUISITION_BROWSER_INTERACTION_POLICY ? [] : doc.entries ?? [])) {
        if (typeof item !== "object" || item === null || !("canonicalId" in item) || typeof item.canonicalId !== "string") continue;
        const id = item.canonicalId;
        if (seenCanonicalIds.has(id)) {
            renderedById.delete(id);
            continue;
        }
        seenCanonicalIds.add(id);
        const rec = CanonicalRender.safeParse(item).data;
        if (!rec) continue;
        if (!doc.visualCases) {
            if (rec.capturePath && !historicalMissingPaths.has(rec.capturePath)
                && !fs.existsSync(resolvePortableRepoPath(repoRoot, rec.capturePath))) {
                historicalMissingPaths.add(rec.capturePath);
            } else if (!rec.capturePath && (rec.visuallyInspectedPassed === true || rec.visualVerdict === "passed")) {
                historicalWithoutPath++;
            }
        }
        if (!identity || !matchesAcquisitionDistIdentity(rec, identity) || rec.revision !== expected.revision
            || rec.renderedPassed !== true || rec.errors?.length || !hasExactly(rec.engines, REQUIRED_ENGINES)
            || !hasExactly(rec.viewports, REQUIRED_VIEWPORTS) || !hasExactly(rec.matrixTuples, REQUIRED_CATALOG_TUPLES)) continue;
        renderedById.set(id, {
            revision: rec.revision,
            dataFingerprintSha256: identity.dataFingerprintSha256,
            engines: rec.engines,
            viewports: rec.viewports,
            matrixTuples: rec.matrixTuples,
        });
    }
    if (historicalMissingPaths.size || historicalWithoutPath) {
        const example = historicalMissingPaths.size ? ` (e.g. ${historicalMissingPaths.values().next().value})` : "";
        console.warn(`Historical acquisition screenshots missing: ${historicalMissingPaths.size + historicalWithoutPath}${example}. These are not credited as visual evidence.`);
    }
    if (!identity || !doc.visualReceiptFiles || !renderedById.size) return result;
    const visualFiles = z.array(VisualReceiptFile).safeParse(doc.visualReceiptFiles).data;
    if (!visualFiles || !hasExactAcquisitionReleaseGrid(visualFiles.map(file => file.matrixTuple))) return result;

    const runKey = acquisitionRunKey(identity, expected.revision);
    const remaining = new Map<string, PassedVisualCase | null>();
    for (const id of renderedById.keys()) remaining.set(id, null);
    for (const file of visualFiles) {
        let shard: z.infer<typeof VisualReceiptDocument> | undefined;
        try {
            shard = VisualReceiptDocument.safeParse(JSON.parse(fs.readFileSync(resolvePortableRepoPath(repoRoot, file.path), "utf8"))).data;
        } catch (error) {
            console.warn(`Uncredited acquisition visual receipt ${file.matrixTuple}: ${String(error)}`);
        }
        if (!shard || !matchesAcquisitionDistIdentity(shard, identity) || shard.candidateRevision !== expected.revision
            || shard.expectedMatrixTuples[0] !== file.matrixTuple) return result;
        const passed = readReviewedVisualCases(repoRoot, shard, identity, runKey, remaining);
        for (const [id, representative] of remaining) {
            const review = passed.get(id);
            if (!review) remaining.delete(id);
            // Downstream ledgers store one display reference; prefer a sheet if any tuple was reviewed on a sheet.
            else if (!representative || (representative.fullResolutionReviewed && !review.fullResolutionReviewed)) remaining.set(id, review);
        }
        if (!remaining.size) return result;
    }
    for (const [id, review] of remaining) if (review) visuallyInspectedById.set(id, review);
    return result;
}

function readReviewedVisualCases(
    repoRoot: string,
    doc: z.infer<typeof VisualReceiptDocument>,
    identity: AcquisitionDistIdentity,
    runKey: string,
    eligible: ReadonlyMap<string, PassedVisualCase | null>,
) {
    const [matrixTuple] = doc.expectedMatrixTuples;
    const passed = new Map<string, PassedVisualCase>();
    const casesById = new Map<string, z.infer<typeof CapturedVisualCase> | null>();
    const invalidCanonicalIds = new Set<string>();
    for (const item of doc.visualCases) {
        const fields = CapturedCaseId.safeParse(item).data;
        if (!fields) continue;
        const rec = CapturedVisualCase.safeParse(item).data;
        const duplicate = casesById.has(fields.caseId);
        if (duplicate || !rec || !matchesAcquisitionDistIdentity(rec, identity)
            || acquisitionBrowserMatrixTuple(rec) !== matrixTuple || rec.caseId !== acquisitionVisualCaseId(rec.canonicalId, rec)) {
            invalidCanonicalIds.add(fields.canonicalId);
            casesById.set(fields.caseId, null);
        } else {
            casesById.set(rec.caseId, rec);
        }
    }
    const sheetsByPath = new Map<string, z.infer<typeof ContactSheet> | null>();
    for (const item of doc.contactSheets) {
        const sheet = ContactSheet.safeParse(item).data;
        if (!sheet) continue;
        const absolutePath = resolvePortableRepoPath(repoRoot, sheet.path);
        sheetsByPath.set(absolutePath, sheetsByPath.has(absolutePath) ? null : sheet);
    }
    const checkedSheets = new Map<string, Map<string, string> | null>();
    const verifiedSheetCases = (absolutePath: string) => {
        if (!checkedSheets.has(absolutePath)) {
            const sheet = sheetsByPath.get(absolutePath);
            let verifiedCases: Map<string, string> | null = null;
            if (sheet?.matrixTuple === matrixTuple && sheet.caseIds.length === sheet.cases.length
                && path.basename(absolutePath) === acquisitionSheetFileName(sheet.sha256, sheet.cases)) {
                const members = new Map<string, string>();
                for (const [index, member] of sheet.cases.entries()) {
                    const { caseId, captureSha256 } = member;
                    const captured = casesById.get(caseId);
                    if (!captured || caseId !== sheet.caseIds[index] || captured.captureSha256 !== captureSha256) break;
                    members.set(caseId, captureSha256);
                }
                if (members.size === sheet.caseIds.length) {
                    try {
                        readVerifiedPng(absolutePath, sheet.sha256);
                        verifiedCases = members;
                    } catch (error) {
                        console.warn(`Uncredited acquisition contact sheet: ${String(error)}`);
                    }
                }
            }
            checkedSheets.set(absolutePath, verifiedCases);
        }
        return checkedSheets.get(absolutePath);
    };
    let invalidArtifacts = 0;
    let firstArtifactError: unknown;
    for (const [caseId, rec] of casesById) {
        if (!rec || !eligible.has(rec.canonicalId) || invalidCanonicalIds.has(rec.canonicalId)
            || rec.visualVerdict !== "passed" || rec.renderedPassed !== true || !rec.inspector || !rec.inspectedAt || !rec.observations
            || path.basename(rec.capturePath.replace(/\\/g, "/")) !== acquisitionCaptureFileName(runKey, caseId, rec.captureSha256)) continue;
        const capturedAt = utcTimestampMs(rec.capturedAtUtc);
        if (!Number.isFinite(capturedAt) || !(utcTimestampMs(rec.inspectedAt) >= capturedAt)) continue;
        // A standalone capture has no sheet digest; a sheet review must bind both PNGs and its exact cell.
        let reviewedPath = rec.capturePath;
        let fullResolutionReviewed = true;
        if (rec.sheetSha256 !== undefined) {
            if (!rec.contactSheetPath) continue;
            const absoluteSheet = resolvePortableRepoPath(repoRoot, rec.contactSheetPath);
            if (sheetsByPath.get(absoluteSheet)?.sha256 !== rec.sheetSha256
                || verifiedSheetCases(absoluteSheet)?.get(caseId) !== rec.captureSha256) continue;
            reviewedPath = rec.contactSheetPath;
            fullResolutionReviewed = false;
        }
        try {
            readVerifiedPng(resolvePortableRepoPath(repoRoot, rec.capturePath), rec.captureSha256);
        } catch (error) {
            invalidArtifacts += 1;
            firstArtifactError ??= error;
            continue;
        }
        passed.set(rec.canonicalId, { caseId, inspector: rec.inspector, inspectedAt: rec.inspectedAt, reviewedPath, fullResolutionReviewed });
    }
    if (invalidArtifacts) console.warn(`Missing or invalid acquisition capture PNGs: ${invalidArtifacts} (e.g. ${String(firstArtifactError)}). These are not credited.`);
    return passed;
}
