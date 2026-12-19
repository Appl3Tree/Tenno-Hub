export type InventoryMetaRecord = Record<string, unknown> & {
    uniqueName?: string;
    name?: string;
    category?: string;
};

const INVENTORY_META_PATH = "data/inventory-item-meta.v1.auto.json.gz";
let cachedMeta: InventoryMetaRecord[] | null = null;
let metaGeneration = 0;
let pendingMeta: Promise<InventoryMetaRecord[] | null> | null = null;

/** Returns already-loaded metadata records synchronously without performing I/O. */
export function getLoadedInventoryMeta(): InventoryMetaRecord[] | null {
    return cachedMeta;
}

export function getInventoryMetaGeneration(): number {
    return metaGeneration;
}

/** Populate inventory metadata synchronously (for Node tests and offline generators). */
export function seedInventoryMeta(entries: readonly InventoryMetaRecord[]): void {
    cachedMeta = entries as InventoryMetaRecord[];
    metaGeneration += 1;
    pendingMeta = null;
}

export function clearInventoryMetaCache(): void {
    cachedMeta = null;
    metaGeneration += 1;
    pendingMeta = null;
}

/** Lazily fetch and gunzip the externalized inventory metadata snapshot in browser contexts. */
export async function loadInventoryMeta(): Promise<InventoryMetaRecord[] | null> {
    if (cachedMeta) return cachedMeta;
    if (pendingMeta) return pendingMeta;
    if (typeof fetch !== "function") return null;
    const baseUrl = import.meta.env.BASE_URL.endsWith("/") ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
    pendingMeta = fetch(`${baseUrl}${INVENTORY_META_PATH}`)
        .then(async (response) => {
            if (!response.ok) throw new Error(`Failed to load inventory metadata (${response.status}).`);
            const encoding = response.headers.get("content-encoding")?.trim().toLowerCase();
            if (encoding && encoding !== "identity") return response.json();
            if (!response.body || typeof DecompressionStream === "undefined") return response.json();
            const decompressed = response.body.pipeThrough(new DecompressionStream("gzip"));
            return new Response(decompressed).json();
        })
        .then((payload) => {
            if (!Array.isArray(payload)) return null;
            cachedMeta = payload as InventoryMetaRecord[];
            metaGeneration += 1;
            return cachedMeta;
        })
        .catch(() => null)
        .finally(() => {
            pendingMeta = null;
        });
    return pendingMeta;
}
