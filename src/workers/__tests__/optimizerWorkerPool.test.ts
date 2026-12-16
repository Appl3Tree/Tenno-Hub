import { describe, expect, it, vi } from "vitest";
import { getOptimizerWorkerCount, OptimizerResultCache, OptimizerWorkerPool } from "../optimizerWorkerPool";
import type { OptimizerTask, OptimizeRequest } from "../optimizerProtocol";
import type { OptimizeResult } from "../../domain/logic/buildOptimizerCore";

const task = (overrides: Partial<OptimizerTask> = {}) => ({
    weapon: { name: "Test" }, availableMods: [], goal: "windowDps", slotCount: 8,
    options: { ownedModUniqueNames: new Set(["a"]) }, ...overrides,
}) as OptimizerTask;
const result = (score: number) => ({ windowDpsScore: score }) as OptimizeResult;

class FakeWorker {
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: ErrorEvent) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    requests: OptimizeRequest[] = [];
    terminate = vi.fn();
    postMessage(request: OptimizeRequest) { this.requests.push(request); }
    finish(score: number) {
        const request = this.requests.at(-1)!;
        this.onmessage?.({ data: { id: request.id, result: result(score) } } as MessageEvent);
    }
}

describe("optimizer workers", () => {
    it("bounds concurrency and queues work without losing request order", async () => {
        expect([undefined, 1, 2, 4, 64].map(getOptimizerWorkerCount)).toEqual([1, 1, 1, 3, 3]);
        const workers: FakeWorker[] = [];
        const pool = new OptimizerWorkerPool(() => {
            const worker = new FakeWorker();
            workers.push(worker);
            return worker as unknown as Worker;
        }, 2);
        const all = Promise.all([pool.run(task()), pool.run(task()), pool.run(task())]);
        expect(workers).toHaveLength(2);
        workers[1].finish(2);
        expect(workers[1].requests).toHaveLength(2);
        workers[1].finish(3);
        workers[0].finish(1);
        expect((await all).map((entry) => entry.windowDpsScore)).toEqual([1, 2, 3]);
        pool.dispose();
        expect(workers.every((worker) => worker.terminate.mock.calls.length === 1)).toBe(true);
    });

    it("rejects both queued and running work on cancellation", async () => {
        const worker = new FakeWorker();
        const pool = new OptimizerWorkerPool(() => worker as unknown as Worker, 1);
        const settled = Promise.allSettled([pool.run(task()), pool.run(task())]);
        pool.dispose(new Error("cancelled"));
        expect((await settled).map((entry) => entry.status)).toEqual(["rejected", "rejected"]);
        await expect(pool.run(task())).rejects.toThrow("cancelled");
    });

    it("caches only identical inputs, shares pending work, and protects cached results", async () => {
        const cache = new OptimizerResultCache();
        let finish!: (value: OptimizeResult) => void;
        const execute = vi.fn(() => new Promise<OptimizeResult>((resolve) => { finish = resolve; }));
        const first = cache.run(task(), execute);
        const second = cache.run(task(), execute);
        expect(execute).toHaveBeenCalledTimes(1);
        finish(result(10));
        const [a, b] = await Promise.all([first, second]);
        a.windowDpsScore = 99;
        b.windowDpsScore = 88;
        expect((await cache.run(task(), execute)).windowDpsScore).toBe(10);
        const changed = cache.run(task({ options: { ownedModUniqueNames: new Set(["b"]) } }), execute);
        expect(execute).toHaveBeenCalledTimes(2);
        finish(result(20));
        expect((await changed).windowDpsScore).toBe(20);
    });

    it("does not cache failed searches", async () => {
        const cache = new OptimizerResultCache();
        const execute = vi.fn().mockRejectedValueOnce(new Error("failed")).mockResolvedValueOnce(result(3));
        await expect(cache.run(task(), execute)).rejects.toThrow("failed");
        expect((await cache.run(task(), execute)).windowDpsScore).toBe(3);
        expect(execute).toHaveBeenCalledTimes(2);
    });
});
