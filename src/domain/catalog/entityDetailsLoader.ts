export type EntityDetail = Record<string, unknown> & { uniqueName?: string };

const DETAIL_BUCKET_COUNT = 128;
const detailCache = new Map<string, EntityDetail>();
const pendingBuckets = new Map<number, Promise<Map<string, EntityDetail>>>();

function detailBucketForId(id: string): number {
    let hash = 2166136261;
    for (let index = 0; index < id.length; index += 1) {
        hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
    }
    return (hash >>> 0) % DETAIL_BUCKET_COUNT;
}

function detailBucketPath(bucket: number): string {
    return `data/entity-details/v1/${String(bucket).padStart(3, "0")}.json.gz`;
}

async function fetchDetailPayload(assetPath: string): Promise<unknown> {
    if (typeof fetch !== "function") return null;
    const baseUrl = import.meta.env.BASE_URL.endsWith("/") ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
    const response = await fetch(`${baseUrl}${assetPath}`);
    if (!response.ok) throw new Error(`Failed to load entity details (${response.status}).`);
    const encoding = response.headers.get("content-encoding")?.trim().toLowerCase();
    if (encoding && encoding !== "identity") return response.json();
    if (!response.body || typeof DecompressionStream === "undefined") return response.json();
    const decompressed = response.body.pipeThrough(new DecompressionStream("gzip"));
    return new Response(decompressed).json();
}

async function loadDetailBucket(bucket: number): Promise<Map<string, EntityDetail>> {
    const existing = pendingBuckets.get(bucket);
    if (existing) return existing;
    const pending = fetchDetailPayload(detailBucketPath(bucket)).then((payload) => {
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) return new Map<string, EntityDetail>();
        const entities = (payload as { entities?: unknown }).entities;
        if (!entities || typeof entities !== "object" || Array.isArray(entities)) return new Map<string, EntityDetail>();
        const result = new Map<string, EntityDetail>();
        for (const [id, value] of Object.entries(entities)) {
            if (!value || typeof value !== "object" || Array.isArray(value)) continue;
            const detail = value as EntityDetail;
            result.set(id, detail);
            detailCache.set(id, detail);
        }
        return result;
    }).catch(() => new Map<string, EntityDetail>());
    pendingBuckets.set(bucket, pending);
    return pending;
}

/** Returns a detail already present in memory; it never performs I/O. */
export function getEntityDetail(uniqueName: string): EntityDetail | null {
    return detailCache.get(uniqueName) ?? null;
}

/** Load one entity's heavy fields on demand. Missing browser fetch/decompression support is a soft miss. */
export async function loadEntityDetail(uniqueName: string): Promise<EntityDetail | null> {
    const cached = detailCache.get(uniqueName);
    if (cached) return cached;
    const bucket = detailBucketForId(uniqueName);
    await loadDetailBucket(bucket);
    return detailCache.get(uniqueName) ?? null;
}

export function clearEntityDetailCache(): void {
    detailCache.clear();
    pendingBuckets.clear();
}
