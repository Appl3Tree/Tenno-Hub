import type { OptimizeRequest, OptimizeResponse } from "./optimizerProtocol";

const workerScope = self as unknown as {
    onmessage: ((event: MessageEvent<OptimizeRequest>) => void) | null;
    postMessage: (message: OptimizeResponse) => void;
};

workerScope.onmessage = async (event) => {
    const request = event.data;
    try {
        // Load the large calculation module inside the error boundary so
        // startup failures can be reported to the planner.
        const { optimizeBuildCore } = await import("../domain/logic/buildOptimizerCore");
        const result = optimizeBuildCore(
            request.weapon,
            request.availableMods,
            request.goal,
            request.slotCount,
            request.options,
        );
        workerScope.postMessage({ id: request.id, result });
    } catch (error) {
        workerScope.postMessage({
            id: request.id,
            error: error instanceof Error ? error.message : String(error),
        });
    }
};
