import acquisitionAssetManifest from "../../data/_generated/acquisition-asset-manifest.v1.auto.json";

export const ACQUISITION_BUCKET_COUNT = 128;
export const ACQUISITION_ASSET_MANIFEST_VERSION = acquisitionAssetManifest.manifestVersion;

/** Stable across Node and browsers; changing this requires a new asset version. */
export function acquisitionBucketForId(id: string): number {
    let hash = 2166136261;
    for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
    return (hash >>> 0) % ACQUISITION_BUCKET_COUNT;
}

/** Unfingerprinted bucket path retained for offline generators/audits reading public/data/acquisition-buckets/v1/. */
export function legacyAcquisitionBucketPath(bucket: number): string {
    if (!Number.isInteger(bucket) || bucket < 0 || bucket >= ACQUISITION_BUCKET_COUNT) throw new Error("Invalid acquisition bucket.");
    return `data/acquisition-buckets/v1/${String(bucket).padStart(3, "0")}.json.gz`;
}

/** Content-fingerprinted build-bound runtime bucket path (immutable per build). */
export function acquisitionBucketPath(bucket: number): string {
    if (!Number.isInteger(bucket) || bucket < 0 || bucket >= ACQUISITION_BUCKET_COUNT) throw new Error("Invalid acquisition bucket.");
    const fingerprinted = acquisitionAssetManifest.buckets[bucket];
    if (typeof fingerprinted !== "string" || !fingerprinted.startsWith("data/acquisition-fp/buckets/")) {
        throw new Error(`Missing build-bound acquisition asset manifest entry for bucket ${bucket}.`);
    }
    return fingerprinted;
}

/** Content-fingerprinted build-bound runtime dispositions path (immutable per build). */
export function acquisitionDispositionsPath(): string {
    const fingerprinted = acquisitionAssetManifest.dispositions;
    if (typeof fingerprinted !== "string" || !fingerprinted.startsWith("data/acquisition-fp/")) {
        throw new Error("Missing build-bound acquisition dispositions manifest entry.");
    }
    return fingerprinted;
}
