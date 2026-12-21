import { exactOfferingIdentity } from "../../domain/syndicates/offeringIdentityCandidates";
import { canonicalizeVendorSourceId, getSyndicateAcquisitionRoutes, type SyndicateAcquisitionRoute } from "../../domain/syndicates/vendorAcquisition";

import { getCanonicalCatalogId } from "../../domain/catalog/catalogIdentity";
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

const ACQUISITION_BY_CATALOG_ID: Record<string, AcquisitionDef | null> = Object.create(null);
const routeIndex = ROUTE_SOURCE_INDEX_JSON as {
    sourcePool: string[];
    byCatalogId: Record<string, number[]>;
    canonicalByCatalogId?: Record<string, string>;
};
let reverseAliasKeysByCanonical: Map<string, string[]> | null = null;

function ensureReverseAliasMap(): Map<string, string[]> {
    if (reverseAliasKeysByCanonical) return reverseAliasKeysByCanonical;
    const map = new Map<string, string[]>();
    if (routeIndex.canonicalByCatalogId) {
        for (const [rawKey, mapped] of Object.entries(routeIndex.canonicalByCatalogId)) {
            const canon = getCanonicalCatalogId(mapped);
            const list = map.get(canon);
            if (list) list.push(rawKey);
            else map.set(canon, [rawKey]);
        }
    }
    reverseAliasKeysByCanonical = map;
    return map;
}

function getLazyAcquisitionDef(canonicalId: string): AcquisitionDef | null {
    if (Object.prototype.hasOwnProperty.call(ACQUISITION_BY_CATALOG_ID, canonicalId)) {
        return ACQUISITION_BY_CATALOG_ID[canonicalId] ?? null;
    }
    const candidateKeys = new Set<string>([canonicalId]);
    const alt = alternatePrefixCatalogId(canonicalId);
    if (alt && getCanonicalCatalogId(routeIndex.canonicalByCatalogId?.[alt] ?? alt) === canonicalId) {
        candidateKeys.add(alt);
    }
    const reverseAliases = ensureReverseAliasMap().get(canonicalId);
    if (reverseAliases) {
        for (const rawKey of reverseAliases) candidateKeys.add(rawKey);
    }

    const collected: string[] = [];
    for (const key of candidateKeys) {
        const indices = routeIndex.byCatalogId[key];
        if (!indices) continue;
        for (let i = 0; i < indices.length; i += 1) {
            const rawSource = routeIndex.sourcePool[indices[i]!];
            if (rawSource) collected.push(canonicalizeVendorSourceId(rawSource));
        }
    }
    const sources = collected.length > 0 ? normalizeSources(collected) : [];
    const def = sources.length > 0 ? { sources, routes: [] } : null;
    ACQUISITION_BY_CATALOG_ID[canonicalId] = def;
    return def;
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

function canonicalSourceId(sourceId: string): string {
    return canonicalizeVendorSourceId(sourceId);
}

export function alternatePrefixCatalogId(id: string): string | null {
    if (id.startsWith("items:")) return `mods:${id.slice("items:".length)}`;
    if (id.startsWith("mods:")) return `items:${id.slice("mods:".length)}`;
    return null;
}

function hasCatalogAcquisition(canonicalId: string, requestedId: string): boolean {
    return Boolean(
        getLazyAcquisitionDef(canonicalId) ||
            routeIndex.byCatalogId[canonicalId] ||
            routeIndex.byCatalogId[requestedId] ||
            getSyndicateAcquisitionRoutes(canonicalId).length,
    );
}

/** Resolve aliases and the parallel items:/mods: namespace used by WFCD exports. */
export function resolveAcquisitionCatalogId(requested: string): string {
    const canonical = getCanonicalCatalogId(routeIndex.canonicalByCatalogId?.[requested] ?? requested);
    if (hasCatalogAcquisition(canonical, requested)) return canonical;
    const alternate = alternatePrefixCatalogId(requested);
    if (!alternate) return canonical;
    const alternateCanonical = getCanonicalCatalogId(routeIndex.canonicalByCatalogId?.[alternate] ?? alternate);
    return hasCatalogAcquisition(alternateCanonical, alternate) ? alternateCanonical : canonical;
}

function normalizeAcquisitionRoute(route: AcquisitionRoute): AcquisitionRoute {
    const sourceId = canonicalSourceId(route.sourceId);
    return sourceId === route.sourceId ? route : { ...route, sourceId, context: { ...route.context, vendorId: route.context.vendorId ? canonicalSourceId(route.context.vendorId) : undefined } };
}

function vendorCurrencyId(route: SyndicateAcquisitionRoute): string {
    return `currency:standing/${route.syndicateId.replace(/^syndicate_/, "").replaceAll("_", "-")}`;
}

function synthesizeVendorRoute(catalogId: string, route: SyndicateAcquisitionRoute): AcquisitionRoute {
    const costs = route.costs.flatMap((cost) => {
        if (cost.kind === "standing") return [{ currencyId: vendorCurrencyId(route), amount: cost.amount }];
        if (cost.kind === "credits") return [{ currencyId: "currency:credits", amount: cost.amount }];
        if (cost.kind === "item" || cost.kind === "currency") {
            const amount = cost.kind === "item" ? cost.qty : cost.amount;
            const currencyId = cost.name === "Nightwave Cred" ? "currency:nightwave-cred" : exactOfferingIdentity(cost.name) ?? null;
            return [{ currencyId, amount }];
        }
        return [];
    });
    const costsDisposition = costs.length === route.costs.length && costs.every((cost) => cost.currencyId !== null)
        ? "known"
        : costs.length ? "partially-known" : "unknown";
    return {
        id: `route:syndicate/${route.syndicateId}/${route.vendorId}/${catalogId}`,
        rewardItemId: catalogId as CatalogId,
        rewardAlias: {
            value: catalogId.split("/").pop() ?? catalogId,
            scope: "exact-source",
            sourceDataset: "syndicates/vendor-catalog",
            rationale: "The catalog offering resolves to this exact catalog item.",
            evidence: { source: "maintainer", dataset: "syndicates/vendor-catalog", recordPath: catalogId.slice(catalogId.indexOf(":") + 1), confidence: "verified" },
        },
        sourceId: canonicalSourceId(route.sourceId),
        sourceKind: "vendor",
        context: { vendorId: canonicalSourceId(route.sourceId), variant: route.vendorName },
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition,
        costs,
        prerequisitesDisposition: route.prerequisiteIds.length ? "known" : "none",
        prerequisites: route.prerequisiteIds.map((id) => ({ kind: "other", id })),
        availability: "available",
        evidence: [{ source: "maintainer", dataset: "syndicates/vendor-catalog", recordKey: route.vendorId, confidence: "verified" }],
    };
}

export function getAcquisitionByCatalogId(catalogId: CatalogId): AcquisitionDef | null {
    const requested = String(catalogId);
    const canonical = resolveAcquisitionCatalogId(requested);
    const existing = getLazyAcquisitionDef(canonical) ?? getLazyAcquisitionDef(requested);
    const sources = normalizeSources([
        ...(existing?.sources ?? []).map(canonicalSourceId),
        ...getSyndicateAcquisitionRoutes(canonical).map((route) => canonicalSourceId(route.sourceId)),
    ]);
    return sources.length ? { sources, routes: existing?.routes ?? [] } : null;
}

export async function getAcquisitionRoutesByCatalogId(catalogId: CatalogId): Promise<readonly AcquisitionRoute[]> {
    const requested = String(catalogId);
    const canonical = resolveAcquisitionCatalogId(requested);
    const hasBucketRoutes = Boolean(
        getLazyAcquisitionDef(canonical) || routeIndex.byCatalogId[canonical] || routeIndex.byCatalogId[requested],
    );
    const bucketRoutes = hasBucketRoutes ? await loadAcquisitionBucket(acquisitionBucketForId(canonical)) : null;
    const normalizedRoutes = (bucketRoutes?.get(canonical) ?? []).map(normalizeAcquisitionRoute);
    const representedSources = new Set(normalizedRoutes.map((route) => canonicalSourceId(route.sourceId)));
    const vendorRoutes = getSyndicateAcquisitionRoutes(canonical);
    const synthesized = vendorRoutes
        .filter((route) => !representedSources.has(canonicalSourceId(route.sourceId)))
        .map((route) => synthesizeVendorRoute(canonical, route));
    return [...normalizedRoutes, ...synthesized];
}
