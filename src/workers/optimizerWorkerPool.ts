import type { OptimizeResult } from "../domain/logic/buildOptimizerCore";
import {
    DEFAULT_OPTIMIZER_TIMEOUT_MS,
    type OptimizeRequest,
    type OptimizeResponse,
    type OptimizerRunOptions,
    type OptimizerTask,
} from "./optimizerProtocol";

export class OptimizerTimeoutError extends Error {
    readonly timeoutMs: number;

    constructor(timeoutMs: number) {
        const seconds = timeoutMs >= 1000
            ? `${Number((timeoutMs / 1000).toFixed(timeoutMs % 1000 === 0 ? 0 : 1))}s`
            : `${timeoutMs}ms`;
        super(`Optimization timed out after ${seconds}. Your current build was preserved.`);
        this.name = "OptimizerTimeoutError";
        this.timeoutMs = timeoutMs;
    }
}

type TimerHandle = ReturnType<typeof globalThis.setTimeout>;

type PoolRunOptions = OptimizerRunOptions & { deadlineAtMs?: number };

type Job = {
    request: OptimizeRequest;
    timeoutMs: number;
    deadlineAtMs?: number;
    timer?: TimerHandle;
    resolve: (result: OptimizeResult) => void;
    reject: (reason: Error) => void;
};

type WorkerSlot = {
    worker: Worker;
    job?: Job;
};

/** Bound concurrency to avoid multiplying the optimizer's memory footprint. */
export function getOptimizerWorkerCount(hardwareConcurrency?: number): number {
    return Math.max(1, Math.min(3, Math.floor(hardwareConcurrency || 2) - 1));
}

function normalizeTimeoutMs(options?: OptimizerRunOptions | number): number {
    const raw = typeof options === "number" ? options : options?.timeoutMs;
    if (raw === undefined) return DEFAULT_OPTIMIZER_TIMEOUT_MS;
    if (!Number.isFinite(raw) || raw <= 0) return 1;
    return Math.floor(raw);
}

function clearJobTimer(job: Job | undefined): void {
    if (job?.timer !== undefined) {
        clearTimeout(job.timer);
        job.timer = undefined;
    }
}

function detachAndTerminateWorker(worker: Worker): void {
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
}

export class OptimizerWorkerPool {
    private readonly workers: WorkerSlot[] = [];
    private readonly queue: Job[] = [];
    private nextId = 0;
    private closed: Error | null = null;
    private readonly createWorker: () => Worker;
    private readonly limit: number;

    constructor(createWorker: () => Worker, limit: number) {
        this.createWorker = createWorker;
        this.limit = limit;
    }

    isDisposed(): boolean {
        return this.closed !== null;
    }

    run(task: OptimizerTask, options?: PoolRunOptions | number): Promise<OptimizeResult> {
        if (this.closed) return Promise.reject(this.closed);
        const timeoutMs = normalizeTimeoutMs(options);
        const deadlineAtMs = typeof options === "object" ? options.deadlineAtMs : undefined;
        const remainingMs = deadlineAtMs === undefined ? timeoutMs : deadlineAtMs - Date.now();
        if (remainingMs <= 0) return Promise.reject(new OptimizerTimeoutError(timeoutMs));
        return new Promise((resolve, reject) => {
            const job: Job = { request: { ...task, id: ++this.nextId }, timeoutMs, deadlineAtMs, resolve, reject };
            this.queue.push(job);
            if (deadlineAtMs !== undefined) {
                job.timer = setTimeout(() => this.handleTimeout(job), remainingMs);
            }
            this.dispatch();
        });
    }

    private spawnSlot(): WorkerSlot | null {
        let worker: Worker;
        try {
            worker = this.createWorker();
        } catch (error) {
            this.dispose(error instanceof Error ? error : new Error(String(error)));
            return null;
        }
        const slot: WorkerSlot = { worker };
        this.workers.push(slot);
        worker.onmessage = (event: MessageEvent<OptimizeResponse>) => {
            const job = slot.job;
            if (!job || event.data.id !== job.request.id) return;
            if (job.deadlineAtMs !== undefined && Date.now() >= job.deadlineAtMs) {
                this.handleTimeout(job);
                return;
            }
            clearJobTimer(job);
            slot.job = undefined;
            if (event.data.error) job.reject(new Error(event.data.error));
            else if (event.data.result) job.resolve(event.data.result);
            else job.reject(new Error("The optimizer worker returned no result."));
            this.dispatch();
        };
        worker.onerror = (event) => this.dispose(new Error(
            event.message || `The optimizer worker failed to start${event.filename ? ` (${event.filename}:${event.lineno})` : ""}.`,
        ));
        worker.onmessageerror = () => this.dispose(new Error("The optimizer worker returned an unreadable message."));
        return slot;
    }

    private handleTimeout(job: Job): void {
        if (this.closed) return;
        const workerIndex = this.workers.findIndex((slot) => slot.job === job);
        if (workerIndex >= 0) {
            const [slot] = this.workers.splice(workerIndex, 1);
            detachAndTerminateWorker(slot.worker);
        } else {
            const queueIndex = this.queue.indexOf(job);
            if (queueIndex < 0) return;
            this.queue.splice(queueIndex, 1);
        }
        clearJobTimer(job);
        job.reject(new OptimizerTimeoutError(job.timeoutMs));
        this.dispatch();
    }

    private dispatch(): void {
        if (this.closed) return;
        while (this.queue.length) {
            const job = this.queue[0];
            if (job.deadlineAtMs !== undefined && Date.now() >= job.deadlineAtMs) {
                this.queue.shift();
                clearJobTimer(job);
                job.reject(new OptimizerTimeoutError(job.timeoutMs));
                continue;
            }
            let slot = this.workers.find((entry) => !entry.job);
            if (!slot && this.workers.length < Math.max(1, this.limit)) {
                slot = this.spawnSlot() ?? undefined;
                if (!slot) return;
            }
            if (!slot) return;
            this.queue.shift();
            slot.job = job;
            if (job.deadlineAtMs === undefined) {
                job.deadlineAtMs = Date.now() + job.timeoutMs;
                job.timer = setTimeout(() => this.handleTimeout(job), job.timeoutMs);
            }
            try {
                slot.worker.postMessage(job.request);
            } catch (error) {
                clearJobTimer(job);
                this.dispose(error instanceof Error ? error : new Error(String(error)));
                return;
            }
        }
    }

    cancel(reason = new Error("Optimization cancelled.")): void {
        if (this.closed) return;
        const queued = this.queue.splice(0, this.queue.length);
        const busyJobs: Job[] = [];
        for (let index = this.workers.length - 1; index >= 0; index -= 1) {
            const slot = this.workers[index];
            if (!slot.job) continue;
            const job = slot.job;
            clearJobTimer(job);
            slot.job = undefined;
            this.workers.splice(index, 1);
            detachAndTerminateWorker(slot.worker);
            busyJobs.push(job);
        }
        for (const job of busyJobs) job.reject(reason);
        for (const job of queued) {
            clearJobTimer(job);
            job.reject(reason);
        }
    }

    /** Alias for `cancel()` so callers can recycle busy workers without closing the warm pool. */
    resetOnCancel(reason = new Error("Optimization cancelled.")): void {
        this.cancel(reason);
    }

    dispose(reason = new Error("Optimization cancelled.")): void {
        if (this.closed) return;
        this.closed = reason;
        const slots = this.workers.splice(0, this.workers.length);
        const queued = this.queue.splice(0, this.queue.length);
        for (const slot of slots) {
            clearJobTimer(slot.job);
            detachAndTerminateWorker(slot.worker);
            slot.job?.reject(reason);
        }
        for (const job of queued) {
            clearJobTimer(job);
            job.reject(reason);
        }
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
