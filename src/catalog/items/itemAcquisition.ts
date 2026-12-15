// ===== FILE: src/catalog/items/itemAcquisition.ts =====

import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import type { AcquisitionRoute, NormalizedAcquisitionRouteDataset } from "../../domain/items/normalizedFarmingData";
import ACQUISITION_JSON from "../../data/_generated/item-acquisition.byCatalogId.auto.json";
import ROUTE_SOURCE_INDEX_JSON from "../../data/_generated/acquisition-route-sources.v2.auto.json";
import { acquisitionBucketForId, acquisitionBucketPath } from "../../domain/items/acquisitionRouteBuckets";
import {
    canonicalAlecaFrameRouteSourceId,
    getAlecaFrameRouteSummary,
    getAlecaFrameRoutesByCatalogId,
} from "../../domain/items/alecaFrameLocalSupplement";

export type AcquisitionDef = {
    sources: string[];
    routes: AcquisitionRoute[];
};

type CompactAcquisitionJson = {
    sourcePool?: unknown;
    byCatalogId?: unknown;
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

const ACQUISITION_BY_CATALOG_ID: Record<string, AcquisitionDef> = (() => {
    const root =
        ACQUISITION_JSON && typeof ACQUISITION_JSON === "object" && !Array.isArray(ACQUISITION_JSON)
            ? (ACQUISITION_JSON as CompactAcquisitionJson)
            : {};

    const sourcePool = Array.isArray(root.sourcePool)
        ? root.sourcePool.filter((value): value is string => typeof value === "string")
        : [];

    const rawByCatalogId =
        root.byCatalogId && typeof root.byCatalogId === "object" && !Array.isArray(root.byCatalogId)
            ? (root.byCatalogId as Record<string, unknown>)
            : Object.fromEntries(
                Object.entries(root as Record<string, unknown>).filter(([key]) => key !== "sourcePool"),
            );

    const routeRoot = ROUTE_SOURCE_INDEX_JSON && typeof ROUTE_SOURCE_INDEX_JSON === "object" && !Array.isArray(ROUTE_SOURCE_INDEX_JSON)
        ? ROUTE_SOURCE_INDEX_JSON as { sourcePool?: unknown; byCatalogId?: unknown }
        : {};
    const routeSourcePool = Array.isArray(routeRoot.sourcePool)
        ? routeRoot.sourcePool.filter((value): value is string => typeof value === "string")
        : [];
    const routeSourceIdsByCatalogId = routeRoot.byCatalogId && typeof routeRoot.byCatalogId === "object" && !Array.isArray(routeRoot.byCatalogId)
        ? routeRoot.byCatalogId as Record<string, unknown>
        : {};

    const out: Record<string, AcquisitionDef> = Object.create(null);

    const catalogIds = new Set([...Object.keys(rawByCatalogId), ...Object.keys(routeSourceIdsByCatalogId)]);
    for (const catalogId of catalogIds) {
        const rawIndices = rawByCatalogId[catalogId];
        const indices = Array.isArray(rawIndices) ? rawIndices : [];
        const legacySources = normalizeSources(
            indices
                .map((value) => (typeof value === "number" ? sourcePool[value] : null))
                .filter((value): value is string => typeof value === "string"),
        );
        const routeIndices = Array.isArray(routeSourceIdsByCatalogId[catalogId])
            ? routeSourceIdsByCatalogId[catalogId] as unknown[]
            : [];
        const routeSources = normalizeSources(routeIndices
            .map((value) => typeof value === "number" ? routeSourcePool[value] : null)
            .filter((value): value is string => typeof value === "string"));
        const sources = normalizeSources([...legacySources, ...routeSources]);
        if (sources.length === 0) continue;
        out[catalogId] = { sources, routes: [] };
    }
    for (const value of Object.values(out)) value.sources.sort((a, b) => a.localeCompare(b));

    return out;
})();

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
    const publicAcquisition = ACQUISITION_BY_CATALOG_ID[String(catalogId)];
    const localSources = getAlecaFrameRouteSummary(String(catalogId))?.sourceOptions.map((source) => source.sourceId) ?? [];
    const sources = Array.from(new Set([...(publicAcquisition?.sources ?? []), ...localSources])).sort((a, b) => a.localeCompare(b));
    return sources.length > 0 ? { sources, routes: [] } : null;
}

function evidencePriority(route: AcquisitionRoute): number {
    const priority: Record<string, number> = {
        maintainer: 7,
        official: 6,
        alecaframe: 5,
        "warframe-wiki": 4,
        wfcd: 3,
        "public-export": 2,
        overframe: 1,
    };
    return route.evidence.reduce((best, evidence) => Math.max(best, priority[evidence.source] ?? 0), 0);
}

function comparableRouteContext(route: AcquisitionRoute): string | null {
    const context = route.context;
    let identity: Record<string, unknown> | null = null;
    if (context.nodeId) identity = { nodeId: context.nodeId };
    else if (context.vendorId) identity = { vendorId: context.vendorId };
    else if (context.enemyId) identity = { enemyId: context.enemyId, ...(context.tableId ? { tableId: context.tableId } : {}) };
    else if (context.baseRelicId) identity = { baseRelicId: context.baseRelicId };
    else if (context.tableId && !/^(?:json\/|relic-opening\/|relic-location\/)/i.test(context.tableId)) identity = { tableId: context.tableId };
    if (!identity) return null;
    for (const key of ["rotation", "refinement", "bountyStage", "bountyTier", "stageLabel", "gameMode", "isEvent", "difficulty", "variant"]) {
        if (key === "variant" && context.baseRelicId) continue;
        const value = context[key as keyof typeof context];
        if (value !== undefined) identity[key] = value;
    }
    return JSON.stringify([route.rewardItemId, route.sourceKind, identity]);
}

function sameJson(left: unknown, right: unknown): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

export function reconcileLocalAndPublicRoutes(routes: AcquisitionRoute[]): AcquisitionRoute[] {
    const groups = new Map<string, AcquisitionRoute[]>();
    const output: AcquisitionRoute[] = [];
    for (const route of routes) {
        const contextKey = comparableRouteContext(route);
        if (!contextKey) {
            output.push(route);
            continue;
        }
        const group = groups.get(contextKey) ?? [];
        group.push(route);
        groups.set(contextKey, group);
    }
    for (const group of groups.values()) {
        const bestPriority = Math.max(...group.map(evidencePriority));
        const bestCandidates = group.filter((route) => evidencePriority(route) === bestPriority).sort((a, b) => a.id.localeCompare(b.id));
        const selected = bestCandidates[0]!;
        const chanceConflict = bestCandidates.some((route) => !sameJson(route.chance, selected.chance));
        const quantityConflict = bestCandidates.some((route) => route.quantityMin !== selected.quantityMin || route.quantityMax !== selected.quantityMax);
        output.push({
            ...selected,
            ...(chanceConflict ? { chance: { kind: "unknown" as const, reason: "Equal-priority acquisition evidence disagrees for this exact context." } } : {}),
            ...(quantityConflict ? { quantityMin: null, quantityMax: null } : {}),
            evidence: [...new Map(group.flatMap((route) => route.evidence).map((evidence) => [JSON.stringify(evidence), evidence])).values()],
        });
    }
    return output.sort((a, b) => a.rewardItemId.localeCompare(b.rewardItemId) || a.id.localeCompare(b.id));
}

export async function getAcquisitionRoutesByCatalogId(catalogId: CatalogId): Promise<readonly AcquisitionRoute[]> {
    const [publicRoutesById, localRoutes] = await Promise.all([
        ACQUISITION_BY_CATALOG_ID[String(catalogId)] ? loadAcquisitionBucket(acquisitionBucketForId(String(catalogId))) : Promise.resolve(new Map<string, AcquisitionRoute[]>()),
        getAlecaFrameRoutesByCatalogId(String(catalogId)),
    ]);
    const publicRoutes = publicRoutesById.get(String(catalogId)) ?? [];
    const canonicalLocalRoutes = localRoutes.map((route) => ({
        ...route,
        sourceId: canonicalAlecaFrameRouteSourceId(route),
    }));
    return reconcileLocalAndPublicRoutes([...publicRoutes, ...canonicalLocalRoutes]);
}
