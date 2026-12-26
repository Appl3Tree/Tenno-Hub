import { canonicalizeVendorSourceId } from "../syndicates/vendorSourceCanonical";
import { fetchAcquisitionAssetJson, type ReadableAcquisitionManifest } from "./acquisitionAssetManifest";
import { acquisitionBucketForId } from "./acquisitionRouteBuckets";
import type { AcquisitionRoute } from "./normalizedFarmingData";

const bucketCache = new Map<string, Promise<Map<string, AcquisitionRoute[]>>>();
const MAX_CACHED_BUCKETS = 8;

export function normalizeAcquisitionRouteVendorIds(route: AcquisitionRoute): AcquisitionRoute {
    const sourceId = canonicalizeVendorSourceId(route.sourceId);
    const vendorId = route.context.vendorId ? canonicalizeVendorSourceId(route.context.vendorId) : undefined;
    if (vendorId !== route.context.vendorId) return { ...route, sourceId, context: { ...route.context, vendorId } };
    return sourceId === route.sourceId ? route : { ...route, sourceId };
}

export function loadVerifiedAcquisitionBucket(
    bucket: number,
    manifest: ReadableAcquisitionManifest,
): Promise<Map<string, AcquisitionRoute[]>> {
    const key = `${manifest.manifestVersion}::${bucket}`;
    const cached = bucketCache.get(key);
    if (cached) {
        bucketCache.delete(key);
        bucketCache.set(key, cached);
        return cached;
    }
    const pending = fetchAcquisitionAssetJson("bucket", bucket, manifest)
        .then((payload) => {
            if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
                throw new Error("Invalid acquisition bucket.");
            }
            const record = payload as Record<string, unknown>;
            if (record.schemaVersion !== 1 || record.bucket !== bucket || !Array.isArray(record.routes)) {
                throw new Error("Unsupported acquisition bucket.");
            }
            const byCatalogId = new Map<string, AcquisitionRoute[]>();
            for (const route of record.routes as AcquisitionRoute[]) {
                if (acquisitionBucketForId(route.rewardItemId) !== bucket) {
                    throw new Error("Acquisition route is in the wrong bucket.");
                }
                const routes = byCatalogId.get(route.rewardItemId) ?? [];
                routes.push(route);
                byCatalogId.set(route.rewardItemId, routes);
            }
            for (const routes of byCatalogId.values()) {
                routes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
            }
            return byCatalogId;
        })
        .catch((error: unknown) => {
            if (bucketCache.get(key) === pending) bucketCache.delete(key);
            throw error;
        });
    bucketCache.set(key, pending);
    if (bucketCache.size > MAX_CACHED_BUCKETS) {
        bucketCache.delete(bucketCache.keys().next().value!);
    }
    return pending;
}
