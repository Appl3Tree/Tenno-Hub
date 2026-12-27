import { estimateKomiWinChance, type KomiDifficulty, type KomiPosition, type KomiWinEstimate } from "./komiSolver";
import { analyzePortauMoves, type PortauActionEvaluation, type PortauSolverInput } from "./portauSolver";

type MiniGameTask =
    | { kind: "komi"; position: KomiPosition; firstMove: number; difficulty: KomiDifficulty }
    | { kind: "portau"; input: PortauSolverInput; samples?: number };

type MiniGameResult =
    | { kind: "komi"; estimate: KomiWinEstimate | null }
    | { kind: "portau"; evaluations: PortauActionEvaluation[] };

export type MiniGameSolverRequest = MiniGameTask & { id: number };
export type MiniGameSolverReply = { id: number } & (MiniGameResult | { error: string });

type Job = {
    request: MiniGameSolverRequest;
    resolve: (result: MiniGameResult | undefined) => void;
    reject: (error: Error) => void;
};

/** One active and one latest pending request, so board edits never fill the worker's message queue. */
export class MiniGameSolverClient {
    private worker: Worker | undefined;
    private active: Job | undefined;
    private pending: Job | undefined;
    private sequence = 0;
    private disposed = false;

    async estimateKomi(position: KomiPosition, firstMove: number, difficulty: KomiDifficulty): Promise<KomiWinEstimate | null | undefined> {
        const result = await this.run({ kind: "komi", position, firstMove, difficulty });
        return result?.kind === "komi" ? result.estimate : undefined;
    }

    async analyzePortau(input: PortauSolverInput, samples?: number): Promise<PortauActionEvaluation[] | undefined> {
        const result = await this.run({ kind: "portau", input, samples });
        return result?.kind === "portau" ? result.evaluations : undefined;
    }

    cancel(): void {
        this.sequence += 1;
        this.active?.resolve(undefined);
        this.pending?.resolve(undefined);
        this.pending = undefined;
    }

    dispose(): void {
        this.disposed = true;
        this.cancel();
        this.active = undefined;
        this.stopWorker();
    }

    private async run(task: MiniGameTask): Promise<MiniGameResult | undefined> {
        if (this.disposed) return undefined;
        if (typeof Worker === "undefined") {
            return task.kind === "komi"
                ? { kind: "komi", estimate: estimateKomiWinChance(task.position, task.firstMove, task.difficulty) }
                : { kind: "portau", evaluations: analyzePortauMoves(task.input, task.samples) };
        }

        this.cancel();
        return new Promise((resolve, reject) => {
            this.pending = { request: { ...task, id: this.sequence }, resolve, reject };
            this.dispatch();
        });
    }

    private dispatch(): void {
        if (!this.pending || this.active) return;
        const job = this.pending;
        this.pending = undefined;
        this.active = job;
        try {
            if (!this.worker) {
                const worker = new Worker(new URL("../../workers/miniGameSolver.worker.ts", import.meta.url), { type: "module" });
                worker.onmessage = (event: MessageEvent<MiniGameSolverReply>) => {
                    const response = event.data;
                    const active = this.active;
                    if (!active || response.id !== active.request.id) return;
                    this.active = undefined;
                    if (response.id === this.sequence) {
                        if ("error" in response) active.reject(new Error(response.error));
                        else active.resolve(response);
                    }
                    this.dispatch();
                };
                worker.onerror = (event) => this.fail(new Error(event.message || "The mini-game solver worker failed."));
                worker.onmessageerror = () => this.fail(new Error("The mini-game solver worker returned unreadable data."));
                this.worker = worker;
            }
            this.worker.postMessage(job.request);
        } catch (error) {
            this.fail(error instanceof Error ? error : new Error(String(error)));
        }
    }

    private fail(error: Error): void {
        const latest = this.pending ?? this.active;
        this.stopWorker();
        this.active = this.pending = undefined;
        if (latest?.request.id === this.sequence) latest.reject(error);
    }

    private stopWorker(): void {
        if (!this.worker) return;
        this.worker.onmessage = this.worker.onerror = this.worker.onmessageerror = null;
        this.worker.terminate();
        this.worker = undefined;
    }
}
