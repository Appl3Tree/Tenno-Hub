import { canonicalizeVendorSourceId } from "../syndicates/vendorSourceCanonical";
import { fetchAcquisitionAssetJson, type ReadableAcquisitionManifest } from "./acquisitionAssetManifest";
import { acquisitionBucketForId } from "./acquisitionRouteBuckets";
import type { AcquisitionRoute } from "./normalizedFarmingData";

type AcquisitionBucket = Map<string, AcquisitionRoute[]>;

const inFlightBuckets = new Map<string, Promise<AcquisitionBucket>>();
const settledBuckets = new Map<string, Promise<AcquisitionBucket>>();
const MAX_CACHED_BUCKETS = 48;

export function clearAcquisitionBucketCacheForTests(): void {
    inFlightBuckets.clear();
    settledBuckets.clear();
}

export function normalizeAcquisitionRouteVendorIds(route: AcquisitionRoute): AcquisitionRoute {
    const sourceId = canonicalizeVendorSourceId(route.sourceId);
    const vendorId = route.context.vendorId ? canonicalizeVendorSourceId(route.context.vendorId) : undefined;
    if (vendorId !== route.context.vendorId) return { ...route, sourceId, context: { ...route.context, vendorId } };
    return sourceId === route.sourceId ? route : { ...route, sourceId };
}

export function loadVerifiedAcquisitionBucket(
    bucket: number,
    manifest: ReadableAcquisitionManifest,
): Promise<AcquisitionBucket> {
    const key = `${manifest.manifestVersion}::${bucket}`;
    const cached = settledBuckets.get(key);
    if (cached) {
        settledBuckets.delete(key);
        settledBuckets.set(key, cached);
        return cached;
    }
    const loading = inFlightBuckets.get(key);
    if (loading) return loading;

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
            if (inFlightBuckets.get(key) === pending) {
                // Only verified, decoded buckets count toward the LRU budget.
                settledBuckets.set(key, pending);
                if (settledBuckets.size > MAX_CACHED_BUCKETS) {
                    settledBuckets.delete(settledBuckets.keys().next().value!);
                }
            }
            return byCatalogId;
        })
        .finally(() => {
            if (inFlightBuckets.get(key) === pending) inFlightBuckets.delete(key);
        });
    inFlightBuckets.set(key, pending);
    return pending;
}
