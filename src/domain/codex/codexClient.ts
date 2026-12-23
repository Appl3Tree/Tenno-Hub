import { loadCodexDataset } from "./codexDataLoader";
import { executeCodexQuery, type CodexQueryRequestPayload, type CodexQueryResult } from "./codexEngine";
import type { CodexWorkerRequest, CodexWorkerResponse } from "./codexSearch.worker";

type WorkerLike = Pick<Worker, "postMessage" | "terminate" | "onmessage" | "onerror">;

function createDefaultWorker(): WorkerLike {
    return new Worker(new URL("./codexSearch.worker.ts", import.meta.url), { type: "module" });
}

export function createCodexQueryClient(
    makeWorker: () => WorkerLike = createDefaultWorker,
    forceMainThreadFallback = false,
) {
    let worker: WorkerLike | null = null;
    let workerFailed =
        forceMainThreadFallback || (makeWorker === createDefaultWorker && typeof Worker === "undefined");
    let disposed = false;
    let nextId = 0;
    let latestQueryId = 0;
    const pending = new Map<
        number,
        {
            resolve: (res: CodexQueryResult | null) => void;
            reject: (err: Error) => void;
        }
    >();

    function teardownWorker(reason?: Error) {
        worker?.terminate();
        worker = null;
        if (reason) {
            for (const req of pending.values()) req.reject(reason);
        }
        pending.clear();
    }

    function ensureWorker(): WorkerLike | null {
        if (worker || workerFailed || disposed) return worker;
        try {
            worker = makeWorker();
            worker.onmessage = (event: MessageEvent<CodexWorkerResponse>) => {
                const msg = event.data;
                const entry = pending.get(msg.id);
                if (!entry) return;
                pending.delete(msg.id);
                if (msg.type === "error") {
                    entry.reject(new Error(msg.error));
                } else if (msg.type === "query_ok") {
                    if (msg.id < latestQueryId) {
                        entry.resolve(null);
                    } else {
                        entry.resolve(msg.result);
                    }
                } else {
                    entry.resolve(null);
                }
            };
            worker.onerror = () => {
                workerFailed = true;
                teardownWorker(new Error("Codex worker crashed"));
            };
        } catch {
            workerFailed = true;
            worker = null;
        }
        return worker;
    }

    async function query(payload: CodexQueryRequestPayload): Promise<CodexQueryResult | null> {
        if (disposed) return null;
        const id = ++nextId;
        latestQueryId = id;

        const active = ensureWorker();
        if (active) {
            try {
                // Supersede older in-flight promises cleanly so callers never apply stale responses
                for (const [oldId, oldEntry] of pending.entries()) {
                    if (oldId < id) {
                        pending.delete(oldId);
                        oldEntry.resolve(null);
                    }
                }
                return await new Promise<CodexQueryResult | null>((resolve, reject) => {
                    pending.set(id, { resolve, reject });
                    const req: CodexWorkerRequest = { id, type: "query", payload };
                    try {
                        active.postMessage(req);
                    } catch (err) {
                        pending.delete(id);
                        workerFailed = true;
                        teardownWorker();
                        reject(err instanceof Error ? err : new Error(String(err)));
                    }
                });
            } catch (err) {
                if (disposed) return null;
                // Transient fetch/network errors posted from the worker should propagate cleanly without permanently killing the worker;
                // only true worker crashes (onerror / postMessage throws) trip workerFailed and fall back to main thread.
                if (!workerFailed) {
                    throw err;
                }
                teardownWorker();
            }
        }

        // Synchronous/main-thread fallback with identical cancellation semantics
        const dataset = await loadCodexDataset();
        if (disposed || id < latestQueryId) return null;
        return executeCodexQuery(dataset, payload);
    }

    function warmup(): void {
        if (disposed) return;
        const active = ensureWorker();
        if (active) {
            const id = ++nextId;
            try {
                active.postMessage({ id, type: "warmup" } satisfies CodexWorkerRequest);
            } catch {
                workerFailed = true;
                teardownWorker();
            }
        } else {
            void loadCodexDataset().catch(() => {});
        }
    }

    return {
        query,
        warmup,
        dispose() {
            disposed = true;
            teardownWorker();
        },
    };
}

let sharedCodexQueryClient: ReturnType<typeof createCodexQueryClient> | null = null;

export function getSharedCodexQueryClient(): ReturnType<typeof createCodexQueryClient> {
    if (!sharedCodexQueryClient) {
        sharedCodexQueryClient = createCodexQueryClient();
    }
    return sharedCodexQueryClient;
}

const MAX_WARM_RESULT_CACHE_ENTRIES = 8;
const warmResultCache = new Map<string, CodexQueryResult>();

export function getCachedCodexQueryResult(signature: string): CodexQueryResult | null {
    const hit = warmResultCache.get(signature);
    if (!hit) return null;
    // Refresh LRU position
    warmResultCache.delete(signature);
    warmResultCache.set(signature, hit);
    return hit;
}

export function setCachedCodexQueryResult(signature: string, result: CodexQueryResult): void {
    if (warmResultCache.has(signature)) {
        warmResultCache.delete(signature);
    } else if (warmResultCache.size >= MAX_WARM_RESULT_CACHE_ENTRIES) {
        const oldestKey = warmResultCache.keys().next().value;
        if (typeof oldestKey === "string") {
            warmResultCache.delete(oldestKey);
        }
    }
    warmResultCache.set(signature, result);
}

export function clearCachedCodexQueryResults(): void {
    warmResultCache.clear();
}
