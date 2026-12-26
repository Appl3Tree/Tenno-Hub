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
        if (!(await mod.ensureGlobalSearchMeta())) throw new Error("Catalog search metadata unavailable");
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
            const active = makeWorker();
            worker = active;
            active.onmessage = (event: MessageEvent<CatalogSearchResponse>) => {
                if (worker !== active) return;
                const response = event.data;
                const request = pending.get(response.id);
                if (!request) return;
                pending.delete(response.id);
                if ("error" in response) request.reject(new Error(response.error));
                else request.resolve(response.results);
            };
            active.onerror = () => {
                if (worker !== active) return;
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
                    const request: CatalogSearchRequest = { id, query, limit };
                    active.postMessage(request);
                });
            } catch {
                if (worker === active) {
                    workerFailed = true;
                    stopWorker(new Error("Catalog search worker unavailable"));
                }
            }
        }
        if (disposed) throw new Error("Catalog search closed");
        try {
            const { searchCatalogEntities } = await loadFallback();
            if (disposed) throw new Error("Catalog search closed");
            return searchCatalogEntities(query, limit);
        } catch (cause) {
            if (disposed) throw new Error("Catalog search closed");
            // A failed index fetch is cached inside its worker. Try a fresh worker next time.
            workerFailed = false;
            throw new Error("Catalog search is temporarily unavailable", { cause });
        }
    }

    return {
        search,
        dispose() {
            disposed = true;
            stopWorker(new Error("Catalog search closed"));
        },
    };
}
