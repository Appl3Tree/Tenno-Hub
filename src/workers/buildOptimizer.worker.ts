import { optimizeBuildCore } from "../domain/logic/buildOptimizerCore";
import type { OptimizeRequest, OptimizeResponse } from "./optimizerProtocol";

const workerScope = self as unknown as {
    onmessage: ((event: MessageEvent<OptimizeRequest>) => void) | null;
    postMessage: (message: OptimizeResponse) => void;
};

workerScope.onmessage = (event) => {
    const request = event.data;
    try {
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
