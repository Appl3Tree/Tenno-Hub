// ===== FILE: src/catalog/items/itemAcquisition.ts =====

import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import type { AcquisitionRoute, NormalizedAcquisitionRouteDataset } from "../../domain/items/normalizedFarmingData";
import ACQUISITION_JSON from "../../data/_generated/item-acquisition.byCatalogId.auto.json";
import ROUTE_SOURCE_INDEX_JSON from "../../data/_generated/acquisition-route-sources.v2.auto.json";

export type AcquisitionDef = {
    sources: string[];
    routes: AcquisitionRoute[];
};

type CompactAcquisitionJson = {
    sourcePool?: unknown;
    byCatalogId?: unknown;
};

let normalizedRouteDatasetPromise: Promise<NormalizedAcquisitionRouteDataset> | null = null;
let normalizedRoutesByCatalogIdPromise: Promise<Map<string, AcquisitionRoute[]>> | null = null;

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

export function loadNormalizedAcquisitionRouteDataset(): Promise<NormalizedAcquisitionRouteDataset> {
    if (!normalizedRouteDatasetPromise) {
        normalizedRouteDatasetPromise = (async () => {
            const baseUrl = import.meta.env.BASE_URL.endsWith("/")
                ? import.meta.env.BASE_URL
                : `${import.meta.env.BASE_URL}/`;
            const response = await fetch(`${baseUrl}data/acquisition-routes.v2.auto.json.gz`);
            if (!response.ok) throw new Error(`Failed to load normalized acquisition routes (${response.status}).`);
            const body = response.body;
            if (!body) throw new Error("Normalized acquisition route snapshot has no response body.");

            // Fetch transparently decodes HTTP Content-Encoding. Some static hosts serve the
            // .gz asset as an opaque file instead, so only inflate when the response has no
            // transport encoding and the body is still the raw gzip payload.
            const contentEncoding = response.headers.get("content-encoding")?.trim().toLowerCase();
            const payload: unknown = contentEncoding && contentEncoding !== "identity"
                ? await response.json()
                : await (async () => {
                    if (typeof DecompressionStream === "undefined") {
                        throw new Error("This browser cannot decompress the normalized acquisition data snapshot.");
                    }
                    const decompressed = body.pipeThrough(new DecompressionStream("gzip"));
                    return new Response(decompressed).json();
                })();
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

async function loadNormalizedRoutesByCatalogId(): Promise<Map<string, AcquisitionRoute[]>> {
    if (!normalizedRoutesByCatalogIdPromise) {
        normalizedRoutesByCatalogIdPromise = loadNormalizedAcquisitionRouteDataset().then(({ acquisitionRoutes }) => {
            const byCatalogId = new Map<string, AcquisitionRoute[]>();
            for (const route of acquisitionRoutes) {
                const routes = byCatalogId.get(route.rewardItemId) ?? [];
                routes.push(route);
                byCatalogId.set(route.rewardItemId, routes);
            }
            for (const routes of byCatalogId.values()) routes.sort((a, b) => a.id.localeCompare(b.id));
            return byCatalogId;
        }).catch((error: unknown) => {
            normalizedRoutesByCatalogIdPromise = null;
            throw error;
        });
    }
    return normalizedRoutesByCatalogIdPromise;
}

export function getAcquisitionByCatalogId(catalogId: CatalogId): AcquisitionDef | null {
    return ACQUISITION_BY_CATALOG_ID[String(catalogId)] ?? null;
}

export async function getAcquisitionRoutesByCatalogId(catalogId: CatalogId): Promise<readonly AcquisitionRoute[]> {
    return (await loadNormalizedRoutesByCatalogId()).get(String(catalogId)) ?? [];
}
