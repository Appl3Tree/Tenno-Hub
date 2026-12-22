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
    if (!response.ok) throw new Error("Catalog search index unavailable");
    const bytes = new Uint8Array(await response.arrayBuffer());
    const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    const entries: unknown =
        isGzip && typeof DecompressionStream !== "undefined"
            ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json()
            : JSON.parse(new TextDecoder().decode(bytes));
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
