import { prepareCatalogSearchIndex, searchPreparedCatalogIndex } from "./catalogSearchIndex";
import type { SearchEntityResult } from "./globalSearch";
import type { CatalogSearchRequest, CatalogSearchResponse } from "./catalogSearchClient";

const worker = globalThis as unknown as {
    onmessage: (event: MessageEvent<CatalogSearchRequest>) => void;
    postMessage: (response: CatalogSearchResponse) => void;
};

let index: Promise<ReturnType<typeof prepareCatalogSearchIndex>> | undefined;
async function loadIndex() {
    const response = await fetch(new URL("../../data/_generated/catalog-search-index.v1.auto.json.gz", import.meta.url));
    if (!response.ok || !response.body) throw new Error("Catalog search index unavailable");
    const decoded = response.body.pipeThrough(new DecompressionStream("gzip"));
    const entries: unknown = await new Response(decoded).json();
    if (!Array.isArray(entries)) throw new Error("Invalid catalog search index");
    return prepareCatalogSearchIndex(entries as SearchEntityResult[]);
}

worker.onmessage = async ({ data }) => {
    try {
        index ??= loadIndex();
        worker.postMessage({ id: data.id, results: searchPreparedCatalogIndex(await index, data.query, data.limit) });
    } catch {
        worker.postMessage({ id: data.id, error: "Catalog search failed" });
    }
};
