import { alternatePrefixCatalogId } from "../../catalog/items/itemAcquisition";
import { getCanonicalCatalogId } from "../catalog/catalogIdentity";
import { FULL_CATALOG, type CatalogId } from "../catalog/loadFullCatalog";
import { acquisitionDispositionsPath } from "./acquisitionRouteBuckets";

export type ItemAcquisitionDispositionStatus =
    | "vaulted"
    | "retired"
    | "event-or-promo"
    | "market-cosmetic"
    | "achievement-title"
    | "recent-update"
    | "gameplay-unverified"
    | "inherent"
    | "auto-granted"
    | "quest-one-time"
    | "trade-only"
    | "entitlement"
    | "wrapper-redirect"
    | "unreleased"
    | "unresolved";

export type ItemAcquisitionDisposition = {
    status: ItemAcquisitionDispositionStatus;
    label: string;
    reason: string;
    wikiUrl: string;
    originalRoute?: string;
    changedIn?: string;
    redirectTargetId?: string;
    tradableNote?: string;
    evidenceLinks?: Array<{ label: string; url: string; locator?: string; revision?: string }>;
    threeSourceStatus?: { de: string; wiki: string; fandom: string };
};

type DispositionsSnapshot = {
    schemaVersion: number;
    byCatalogId: Record<string, ItemAcquisitionDisposition>;
};

let dispositionsPromise: Promise<Record<string, ItemAcquisitionDisposition>> | null = null;
let loadedDispositionsById: Record<string, ItemAcquisitionDisposition> | null = null;

export function seedLoadedItemAcquisitionDispositions(
    byId: Record<string, ItemAcquisitionDisposition>,
): void {
    loadedDispositionsById = byId;
    dispositionsPromise = Promise.resolve(byId);
}

async function fetchDispositionsJson(): Promise<Record<string, ItemAcquisitionDisposition>> {
    const rawBaseUrl = import.meta.env?.BASE_URL ?? "/";
    const baseUrl = rawBaseUrl.endsWith("/") ? rawBaseUrl : `${rawBaseUrl}/`;
    const response = await fetch(`${baseUrl}${acquisitionDispositionsPath()}`);
    if (!response.ok) throw new Error(`Failed to load acquisition dispositions (${response.status}).`);
    const body = response.body;
    if (!body) throw new Error("Acquisition dispositions snapshot has no response body.");

    const contentEncoding = response.headers.get("content-encoding")?.trim().toLowerCase();
    const payload = contentEncoding && contentEncoding !== "identity"
        ? await response.json()
        : await (async () => {
            if (typeof DecompressionStream === "undefined") {
                throw new Error("This browser cannot decompress acquisition dispositions.");
            }
            const decompressed = body.pipeThrough(new DecompressionStream("gzip"));
            return new Response(decompressed).json();
        })();

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new Error("Acquisition dispositions snapshot has an invalid root.");
    }
    const snapshot = payload as Partial<DispositionsSnapshot>;
    if (snapshot.schemaVersion !== 1 || !snapshot.byCatalogId || typeof snapshot.byCatalogId !== "object") {
        throw new Error("Acquisition dispositions snapshot has an unsupported schema.");
    }
    return snapshot.byCatalogId;
}

export function loadItemAcquisitionDispositions(): Promise<Record<string, ItemAcquisitionDisposition>> {
    if (!dispositionsPromise) {
        dispositionsPromise = fetchDispositionsJson()
            .then((byId) => {
                loadedDispositionsById = byId;
                return byId;
            })
            .catch((error: unknown) => {
                dispositionsPromise = null;
                throw error;
            });
    }
    return dispositionsPromise;
}

export function getLoadedItemAcquisitionDisposition(catalogId: string): ItemAcquisitionDisposition | null {
    if (!loadedDispositionsById) return null;
    const canonical = getCanonicalCatalogId(catalogId);
    const alt = alternatePrefixCatalogId(canonical);
    const altRequested = alternatePrefixCatalogId(catalogId);
    return loadedDispositionsById[canonical]
        ?? loadedDispositionsById[catalogId]
        ?? (alt ? loadedDispositionsById[alt] : undefined)
        ?? (altRequested ? loadedDispositionsById[altRequested] : undefined)
        ?? null;
}

export async function getItemAcquisitionDisposition(catalogId: string): Promise<ItemAcquisitionDisposition | null> {
    const byId = await loadItemAcquisitionDispositions();
    const canonical = getCanonicalCatalogId(catalogId);
    const alt = alternatePrefixCatalogId(canonical);
    const altRequested = alternatePrefixCatalogId(catalogId);
    return byId[canonical]
        ?? byId[catalogId]
        ?? (alt ? byId[alt] : undefined)
        ?? (altRequested ? byId[altRequested] : undefined)
        ?? null;
}

export function buildFallbackWikiUrl(catalogId: string): string {
    const canonical = getCanonicalCatalogId(catalogId);
    const alt = alternatePrefixCatalogId(canonical);
    const record = FULL_CATALOG.recordsById[canonical as CatalogId]
        ?? FULL_CATALOG.recordsById[catalogId as CatalogId]
        ?? (alt ? FULL_CATALOG.recordsById[alt as CatalogId] : undefined);
    const name = record?.displayName?.trim();
    if (!name) return "https://wiki.warframe.com/";
    return `https://wiki.warframe.com/w/${encodeURIComponent(name.replace(/\s+/g, "_"))}`;
}
