import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export const ACQUISITION_FINGERPRINT_DIR = "data/acquisition-fp";
export const ACQUISITION_DIST_MANIFEST_PATH = `${ACQUISITION_FINGERPRINT_DIR}/manifest.json`;
export const ACQUISITION_MANIFEST_SHA_META = "wfpt-acquisition-manifest-sha256";
export const ACQUISITION_ROUTE_CHECKSUM_SHARD_SIZE = 32;
export const DOSSIER_PROJECTION_DIR = "data/dossier-summary";
export const DOSSIER_PROJECTION_SCHEMA = 2;
export const DOSSIER_PROJECTION_ASSET_DIR = `${DOSSIER_PROJECTION_DIR}/v${DOSSIER_PROJECTION_SCHEMA}`;
export const DOSSIER_PROJECTION_BUCKET_COUNT = 256;
export const DOSSIER_PROJECTION_DIST_MANIFEST_PATH = `${DOSSIER_PROJECTION_DIR}/manifest.json`;
export const DOSSIER_PROJECTION_MANIFEST_SHA_META = "wfpt-dossier-projection-sha256";

// These generator inputs stay in public/ for Node-side audits, not for deployment.
const LEGACY_PUBLIC_ROOTS = [
    "data/acquisition-routes.v2.auto.json.gz",
    "data/acquisition-dispositions.v1.auto.json.gz",
    "data/acquisition-quarantine.v1.auto.json.gz",
    "data/acquisition-buckets/v1",
    "data/currency-rewards/v1",
];

export function isLegacyAcquisitionPublicPath(relativePath: string): boolean {
    const key = relativePath.toLowerCase();
    return LEGACY_PUBLIC_ROOTS.some((root) => key === root || key.startsWith(`${root}/`));
}

export function isAcquisitionFingerprintPath(relativePath: string): boolean {
    const key = relativePath.toLowerCase();
    return key === ACQUISITION_FINGERPRINT_DIR || key.startsWith(`${ACQUISITION_FINGERPRINT_DIR}/`)
        || key === DOSSIER_PROJECTION_DIR || key.startsWith(`${DOSSIER_PROJECTION_DIR}/`);
}

const Digest = z.string().regex(/^[0-9a-f]{64}$/);
const Descriptor = z.strictObject({
    path: z.string(),
    sha256: Digest,
    uncompressedSha256: Digest,
    bytes: z.int().positive(),
});
const ManifestVersion = z.string().regex(/^[0-9a-f]{16}$/);
const Manifest = z.strictObject({
    schemaVersion: z.literal(1),
    manifestVersion: ManifestVersion,
    assets: z.strictObject({
        routes: Descriptor,
        dispositions: Descriptor,
        quarantine: Descriptor,
        buckets: z.record(z.string().regex(/^\d{3}$/), Descriptor),
        currencyRewards: z.record(z.string().regex(/^\d{2}$/), Descriptor),
    }),
});

const DossierProjectionManifest = z.strictObject({
    schemaVersion: z.literal(DOSSIER_PROJECTION_SCHEMA),
    acquisitionManifestVersion: ManifestVersion,
    assets: z.array(Descriptor).length(DOSSIER_PROJECTION_BUCKET_COUNT),
});

export type AcquisitionAssetDescriptor = z.infer<typeof Descriptor>;
export type AcquisitionAssetDescriptors = ReadonlyMap<string, AcquisitionAssetDescriptor>;

export function parseAcquisitionManifest(bytes: Buffer): { manifest: z.infer<typeof Manifest>; descriptors: AcquisitionAssetDescriptors } {
    const manifest = Manifest.parse(JSON.parse(bytes.toString("utf8")));
    const descriptors = new Map<string, AcquisitionAssetDescriptor>();
    const add = (stem: string, asset: AcquisitionAssetDescriptor) => {
        const expectedPath = `${ACQUISITION_FINGERPRINT_DIR}/${stem}.${asset.sha256.slice(0, 12)}.json.gz`;
        if (asset.path !== expectedPath) throw new Error(`Expected acquisition descriptor path ${expectedPath}, got ${asset.path}.`);
        descriptors.set(asset.path, asset);
    };
    const { routes, dispositions, quarantine, buckets, currencyRewards } = manifest.assets;
    add("routes", routes);
    add("dispositions", dispositions);
    add("quarantine", quarantine);
    for (const [key, asset] of Object.entries(buckets)) add(`buckets/${key}`, asset);
    for (const [key, asset] of Object.entries(currencyRewards)) add(`currency-rewards/${key}`, asset);
    return { manifest, descriptors };
}

export function parseDossierProjectionManifest(bytes: Buffer, acquisitionManifestVersion: string) {
    const projection = DossierProjectionManifest.parse(JSON.parse(bytes.toString("utf8")));
    if (projection.acquisitionManifestVersion !== acquisitionManifestVersion) {
        throw new Error("The dossier projection manifest does not match the built acquisition manifest.");
    }
    for (const [bucket, asset] of projection.assets.entries()) {
        const expectedPath = `${DOSSIER_PROJECTION_ASSET_DIR}/${String(bucket).padStart(3, "0")}.${asset.sha256.slice(0, 12)}.json.gz`;
        if (asset.path !== expectedPath) throw new Error(`Expected dossier projection path ${expectedPath}, got ${asset.path}.`);
    }
    return projection;
}

export function readVerifiedAcquisitionAsset(root: string, asset: AcquisitionAssetDescriptor): Buffer {
    const bytes = fs.readFileSync(path.join(root, asset.path));
    if (bytes.byteLength !== asset.bytes || createHash("sha256").update(bytes).digest("hex") !== asset.sha256) {
        throw new Error(`Acquisition asset size or SHA-256 mismatch: ${asset.path}`);
    }
    return bytes;
}

export function assertAcquisitionPublicationLayout(distDir: string, descriptors: AcquisitionAssetDescriptors): void {
    for (const legacy of LEGACY_PUBLIC_ROOTS) {
        if (fs.lstatSync(path.join(distDir, legacy), { throwIfNoEntry: false })) {
            throw new Error(`Unversioned acquisition asset published: ${legacy}`);
        }
    }
    assertPublishedAssets(distDir, ACQUISITION_FINGERPRINT_DIR, ACQUISITION_DIST_MANIFEST_PATH, descriptors);
}

export function assertDossierProjectionPublicationLayout(distDir: string, assets: readonly AcquisitionAssetDescriptor[]): void {
    assertPublishedAssets(distDir, DOSSIER_PROJECTION_DIR, DOSSIER_PROJECTION_DIST_MANIFEST_PATH,
        new Set(assets.map(asset => asset.path)));
}

function assertPublishedAssets(distDir: string, folder: string, manifestPath: string, listed: { has(path: string): boolean }): void {
    for (const entry of fs.readdirSync(path.join(distDir, folder), { withFileTypes: true, recursive: true })) {
        if (entry.isDirectory()) continue;
        const relativePath = path.relative(distDir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/");
        if (!entry.isFile() || (relativePath !== manifestPath && !listed.has(relativePath))) {
            throw new Error(`Unlisted acquisition asset published: ${relativePath}`);
        }
    }
}
