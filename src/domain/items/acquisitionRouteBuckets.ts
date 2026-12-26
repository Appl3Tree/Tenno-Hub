export const ACQUISITION_BUCKET_COUNT = 256;

/** Stable across Node and browsers; changing this requires a new asset version. */
export function hashAcquisitionId(id: string): number {
    let hash = 2166136261;
    for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
    return hash >>> 0;
}

export function acquisitionBucketForId(id: string): number {
    return hashAcquisitionId(id) % ACQUISITION_BUCKET_COUNT;
}

export function acquisitionBucketPath(bucket: number): string {
    if (!Number.isInteger(bucket) || bucket < 0 || bucket >= ACQUISITION_BUCKET_COUNT) throw new Error("Invalid acquisition bucket.");
    return `data/acquisition-buckets/v1/${String(bucket).padStart(3, "0")}.json.gz`;
}
