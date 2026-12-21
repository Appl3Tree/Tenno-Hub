import type * as BuildOptimizerCoreModule from "../domain/logic/buildOptimizerCore";
import type * as TargetDamageModule from "../domain/logic/targetDamage";
import type { OptimizeResponse, WorkerInboundRequest } from "./optimizerProtocol";

const workerScope = self as unknown as {
    onmessage: ((event: MessageEvent<WorkerInboundRequest>) => void) | null;
    postMessage: (message: OptimizeResponse) => void;
};

let coreModulePromise: Promise<typeof BuildOptimizerCoreModule> | null = null;
let targetDamageModulePromise: Promise<typeof TargetDamageModule> | null = null;

function loadTargetDamageModule(): Promise<typeof TargetDamageModule> {
    if (!targetDamageModulePromise) {
        targetDamageModulePromise = import("../domain/logic/targetDamage").catch((error) => {
            targetDamageModulePromise = null;
            throw error;
        });
    }
    return targetDamageModulePromise;
}

function loadOptimizerCore(): Promise<typeof BuildOptimizerCoreModule> {
    if (!coreModulePromise) {
        // Dynamic import keeps worker startup failures inside the postMessage error boundary.
        coreModulePromise = import("../domain/logic/buildOptimizerCore").catch((error) => {
            coreModulePromise = null;
            throw error;
        });
    }
    return coreModulePromise;
}

workerScope.onmessage = async (event) => {
    const request = event.data;
    const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
        if ("kind" in request && request.kind === "simulateEncounter") {
            const { simulateExpectedWeaponEncounter } = await loadTargetDamageModule();
            const encounterResult = simulateExpectedWeaponEncounter(request.encounterInput);
            const elapsed = (typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt;
            workerScope.postMessage({ id: request.id, encounterResult, durationMs: elapsed });
            return;
        }
        const { optimizeBuildCore } = await loadOptimizerCore();
        const result = optimizeBuildCore(
            request.weapon,
            request.availableMods,
            request.goal,
            request.slotCount,
            request.options,
        );
        const elapsed = (typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt;
        workerScope.postMessage({ id: request.id, result, durationMs: elapsed });
    } catch (error) {
        workerScope.postMessage({
            id: request.id,
            error: error instanceof Error ? error.message : String(error),
        });
    }
};
