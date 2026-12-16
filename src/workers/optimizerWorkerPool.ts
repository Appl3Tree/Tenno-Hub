import type { OptimizeResult } from "../domain/logic/buildOptimizerCore";
import type { OptimizeRequest, OptimizeResponse, OptimizerTask } from "./optimizerProtocol";

type Job = {
    request: OptimizeRequest;
    resolve: (result: OptimizeResult) => void;
    reject: (reason: Error) => void;
};

/** Bound concurrency to avoid multiplying the optimizer's memory footprint. */
export function getOptimizerWorkerCount(hardwareConcurrency?: number): number {
    return Math.max(1, Math.min(3, Math.floor(hardwareConcurrency || 2) - 1));
}

export class OptimizerWorkerPool {
    private readonly workers: Array<{ worker: Worker; job?: Job }> = [];
    private readonly queue: Job[] = [];
    private nextId = 0;
    private closed: Error | null = null;
    private readonly createWorker: () => Worker;
    private readonly limit: number;

    constructor(createWorker: () => Worker, limit: number) {
        this.createWorker = createWorker;
        this.limit = limit;
    }

    run(task: OptimizerTask): Promise<OptimizeResult> {
        if (this.closed) return Promise.reject(this.closed);
        return new Promise((resolve, reject) => {
            this.queue.push({ request: { ...task, id: ++this.nextId }, resolve, reject });
            this.dispatch();
        });
    }

    private dispatch(): void {
        if (this.closed) return;
        while (this.queue.length) {
            let slot = this.workers.find((entry) => !entry.job);
            if (!slot && this.workers.length < Math.max(1, this.limit)) {
                let worker: Worker;
                try {
                    worker = this.createWorker();
                } catch (error) {
                    this.dispose(error instanceof Error ? error : new Error(String(error)));
                    return;
                }
                slot = { worker };
                this.workers.push(slot);
                const current = slot;
                worker.onmessage = (event: MessageEvent<OptimizeResponse>) => {
                    const job = current.job;
                    if (!job || event.data.id !== job.request.id) return;
                    current.job = undefined;
                    if (event.data.error) job.reject(new Error(event.data.error));
                    else if (event.data.result) job.resolve(event.data.result);
                    else job.reject(new Error("The optimizer worker returned no result."));
                    this.dispatch();
                };
                worker.onerror = (event) => this.dispose(new Error(
                    event.message || `The optimizer worker failed to start${event.filename ? ` (${event.filename}:${event.lineno})` : ""}.`,
                ));
                worker.onmessageerror = () => this.dispose(new Error("The optimizer worker returned an unreadable message."));
            }
            if (!slot) return;
            slot.job = this.queue.shift()!;
            try {
                slot.worker.postMessage(slot.job.request);
            } catch (error) {
                this.dispose(error instanceof Error ? error : new Error(String(error)));
                return;
            }
        }
    }

    dispose(reason = new Error("Optimization cancelled.")): void {
        if (this.closed) return;
        this.closed = reason;
        for (const slot of this.workers) {
            slot.worker.terminate();
            slot.job?.reject(reason);
        }
        for (const job of this.queue) job.reject(reason);
        this.workers.length = 0;
        this.queue.length = 0;
    }
}

// Preserve insertion order. Extra cache misses are safe, while conflating
// distinct inputs could return a build for the wrong target or inventory.
function taskCacheKey(task: OptimizerTask): string | undefined {
    try {
        return JSON.stringify(task, (_key, value: unknown) => {
            if (value instanceof Set) return { __optimizerCacheValue: "set", values: [...value] };
            if (value instanceof Map) return { __optimizerCacheValue: "map", values: [...value] };
            if (value === undefined) return { __optimizerCacheValue: "undefined" };
            if (typeof value === "number" && Object.is(value, -0)) return { __optimizerCacheValue: "negative-zero" };
            if (typeof value === "number" && !Number.isFinite(value)) {
                return { __optimizerCacheValue: "number", value: String(value) };
            }
            if (typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") {
                throw new Error("Unsupported optimizer cache input.");
            }
            if (value && typeof value === "object" && "__optimizerCacheValue" in value) {
                // Reject user data with the marker, including objects produced
                // by callers, to keep the encoding unambiguous.
                throw new Error("Reserved optimizer cache key.");
            }
            return value;
        });
    } catch {
        return undefined;
    }
}

/** Small, component-local cache for repeated identical searches. */
export class OptimizerResultCache {
    private readonly entries = new Map<string, OptimizeResult>();
    private readonly pending = new Map<string, Promise<OptimizeResult>>();

    async run(task: OptimizerTask, execute: () => Promise<OptimizeResult>): Promise<OptimizeResult> {
        const key = taskCacheKey(task);
        if (key === undefined) return execute();
        const cached = this.entries.get(key);
        if (cached) {
            this.entries.delete(key);
            this.entries.set(key, cached);
            return structuredClone(cached);
        }
        const existing = this.pending.get(key);
        if (existing) return structuredClone(await existing);
        const work = execute();
        this.pending.set(key, work);
        try {
            const result = await work;
            this.entries.set(key, structuredClone(result));
            if (this.entries.size > 4) this.entries.delete(this.entries.keys().next().value!);
            return result;
        } finally {
            if (this.pending.get(key) === work) this.pending.delete(key);
        }
    }
}
