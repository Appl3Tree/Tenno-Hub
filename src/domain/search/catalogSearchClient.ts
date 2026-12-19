import type { SearchEntityResult } from "./globalSearch";

export type CatalogSearchRequest = { id: number; query: string; limit: number };
export type CatalogSearchResponse = { id: number; results: SearchEntityResult[] } | { id: number; error: string };
type SearchFunction = (query: string, limit: number) => SearchEntityResult[];
type SearchWorker = Pick<Worker, "postMessage" | "terminate" | "onmessage" | "onerror">;

function createWorker(): SearchWorker {
    return new Worker(new URL("./catalogSearch.worker.ts", import.meta.url), { type: "module" });
}

/** Keep the catalog index and scoring off the UI thread when workers are available. */
export function createCatalogSearchClient(
    makeWorker: () => SearchWorker = createWorker,
    loadFallback: () => Promise<{ searchCatalogEntities: SearchFunction }> = async () => {
        // Keep the synchronous search fallback off the main entry bundle until a worker fails.
        const mod = await import("./globalSearch");
        await mod.ensureGlobalSearchMeta();
        return mod;
    },
) {
    let worker: SearchWorker | null = null;
    let workerFailed = false;
    let disposed = false;
    let nextId = 0;
    const pending = new Map<number, { resolve: (results: SearchEntityResult[]) => void; reject: (error: Error) => void }>();

    function stopWorker(error: Error) {
        worker?.terminate();
        worker = null;
        for (const request of pending.values()) request.reject(error);
        pending.clear();
    }

    function getWorker(): SearchWorker | null {
        if (worker || workerFailed || disposed) return worker;
        try {
            worker = makeWorker();
            worker.onmessage = (event: MessageEvent<CatalogSearchResponse>) => {
                const response = event.data;
                const request = pending.get(response.id);
                if (!request) return;
                pending.delete(response.id);
                if ("error" in response) request.reject(new Error(response.error));
                else request.resolve(response.results);
            };
            worker.onerror = () => {
                workerFailed = true;
                stopWorker(new Error("Catalog search worker failed"));
            };
        } catch {
            workerFailed = true;
            worker = null;
        }
        return worker;
    }

    async function search(query: string, limit = 12): Promise<SearchEntityResult[]> {
        if (disposed) throw new Error("Catalog search closed");
        const active = getWorker();
        if (active) {
            try {
                return await new Promise<SearchEntityResult[]>((resolve, reject) => {
                    const id = ++nextId;
                    pending.set(id, { resolve, reject });
                    try {
                        const request: CatalogSearchRequest = { id, query, limit };
                        active.postMessage(request);
                    } catch {
                        workerFailed = true;
                        stopWorker(new Error("Catalog search worker unavailable"));
                    }
                });
            } catch {
                if (disposed) throw new Error("Catalog search closed");
                workerFailed = true;
                stopWorker(new Error("Catalog search worker unavailable"));
            }
        }
        const { searchCatalogEntities } = await loadFallback();
        if (disposed) throw new Error("Catalog search closed");
        return searchCatalogEntities(query, limit);
    }

    return {
        search,
        dispose() {
            disposed = true;
            stopWorker(new Error("Catalog search closed"));
        },
    };
}
