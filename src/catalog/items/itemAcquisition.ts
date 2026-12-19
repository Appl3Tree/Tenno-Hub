import { getSyndicateAcquisitionRoutes } from "../../domain/syndicates/vendorAcquisition";
// ===== FILE: src/catalog/items/itemAcquisition.ts =====

import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import type { AcquisitionRoute, NormalizedAcquisitionRouteDataset } from "../../domain/items/normalizedFarmingData";
import ROUTE_SOURCE_INDEX_JSON from "../../data/_generated/acquisition-route-sources.v2.auto.json";
import { acquisitionBucketForId, acquisitionBucketPath } from "../../domain/items/acquisitionRouteBuckets";

export type AcquisitionDef = {
    sources: string[];
    routes: AcquisitionRoute[];
};

let normalizedRouteDatasetPromise: Promise<NormalizedAcquisitionRouteDataset> | null = null;
const bucketCache = new Map<number, Promise<Map<string, AcquisitionRoute[]>>>();
const MAX_CACHED_BUCKETS = 8;

function normalizeSources(rawSources: unknown): string[] {
    const sources = Array.isArray(rawSources) ? rawSources : [];
    const normalized = sources
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
        .map((value) => value.trim());

    return Array.from(new Set(normalized)).sort((a, b) => a.localeCompare(b));
}

const ACQUISITION_BY_CATALOG_ID: Record<string, AcquisitionDef> = Object.create(null);
const routeIndex = ROUTE_SOURCE_INDEX_JSON as { sourcePool: string[]; byCatalogId: Record<string, number[]>; canonicalByCatalogId?: Record<string, string> };
for (const [id, indices] of Object.entries(routeIndex.byCatalogId)) {
    const sources = normalizeSources(indices.map((index) => routeIndex.sourcePool[index]).filter(Boolean));
    if (sources.length) ACQUISITION_BY_CATALOG_ID[id] = { sources, routes: [] };
}

async function fetchRouteJson(assetPath: string): Promise<unknown> {
            const baseUrl = import.meta.env.BASE_URL.endsWith("/")
                ? import.meta.env.BASE_URL
                : `${import.meta.env.BASE_URL}/`;
            const response = await fetch(`${baseUrl}${assetPath}`);
            if (!response.ok) throw new Error(`Failed to load normalized acquisition routes (${response.status}).`);
            const body = response.body;
            if (!body) throw new Error("Normalized acquisition route snapshot has no response body.");

            // Fetch transparently decodes HTTP Content-Encoding. Some static hosts serve the
            // .gz asset as an opaque file instead, so only inflate when the response has no
            // transport encoding and the body is still the raw gzip payload.
            const contentEncoding = response.headers.get("content-encoding")?.trim().toLowerCase();
            return contentEncoding && contentEncoding !== "identity"
                ? await response.json()
                : await (async () => {
                    if (typeof DecompressionStream === "undefined") {
                        throw new Error("This browser cannot decompress the normalized acquisition data snapshot.");
                    }
                    const decompressed = body.pipeThrough(new DecompressionStream("gzip"));
                    return new Response(decompressed).json();
                })();
}

export function loadNormalizedAcquisitionRouteDataset(): Promise<NormalizedAcquisitionRouteDataset> {
    if (!normalizedRouteDatasetPromise) {
        normalizedRouteDatasetPromise = (async () => {
            const payload = await fetchRouteJson("data/acquisition-routes.v2.auto.json.gz");
            if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
                throw new Error("Normalized acquisition route snapshot has an invalid root.");
            }
            const record = payload as Record<string, unknown>;
            if (record.schemaVersion !== 2 || !Array.isArray(record.sources) || !Array.isArray(record.acquisitionRoutes)) {
                throw new Error("Normalized acquisition route snapshot has an unsupported schema.");
            }
            return payload as NormalizedAcquisitionRouteDataset;
        })().catch((error: unknown) => {
            normalizedRouteDatasetPromise = null;
            throw error;
        });
    }
    return normalizedRouteDatasetPromise;
}

async function loadAcquisitionBucket(bucket: number): Promise<Map<string, AcquisitionRoute[]>> {
    let pending = bucketCache.get(bucket);
    if (pending) {
        bucketCache.delete(bucket);
        bucketCache.set(bucket, pending);
        return pending;
    }
    pending = fetchRouteJson(acquisitionBucketPath(bucket)).then((payload) => {
            if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid acquisition bucket.");
            const data = payload as { schemaVersion?: unknown; bucket?: unknown; routes?: unknown };
            if (data.schemaVersion !== 1 || data.bucket !== bucket || !Array.isArray(data.routes)) throw new Error("Unsupported acquisition bucket.");
            const acquisitionRoutes = data.routes as AcquisitionRoute[];
            const byCatalogId = new Map<string, AcquisitionRoute[]>();
            for (const route of acquisitionRoutes) {
                if (acquisitionBucketForId(route.rewardItemId) !== bucket) throw new Error("Acquisition route is in the wrong bucket.");
                const routes = byCatalogId.get(route.rewardItemId) ?? [];
                routes.push(route);
                byCatalogId.set(route.rewardItemId, routes);
            }
            for (const routes of byCatalogId.values()) routes.sort((a, b) => a.id.localeCompare(b.id));
            return byCatalogId;
        }).catch((error: unknown) => {
            bucketCache.delete(bucket);
            throw error;
        });
    bucketCache.set(bucket, pending);
    while (bucketCache.size > MAX_CACHED_BUCKETS) bucketCache.delete(bucketCache.keys().next().value!);
    return pending;
}

export function getAcquisitionByCatalogId(catalogId: CatalogId): AcquisitionDef | null {
    const existing = ACQUISITION_BY_CATALOG_ID[String(catalogId)];
    const sources = normalizeSources([...(existing?.sources ?? []), ...getSyndicateAcquisitionRoutes(catalogId).map(route => route.sourceId)]);
    return sources.length ? { sources, routes: existing?.routes ?? [] } : null;
}

export async function getAcquisitionRoutesByCatalogId(catalogId: CatalogId): Promise<readonly AcquisitionRoute[]> {
    if (!ACQUISITION_BY_CATALOG_ID[String(catalogId)]) return [];
    const canonical = routeIndex.canonicalByCatalogId?.[String(catalogId)] ?? String(catalogId);
    const routes = await loadAcquisitionBucket(acquisitionBucketForId(canonical));
    return routes.get(canonical) ?? [];
}
