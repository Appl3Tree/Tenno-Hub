import { loadCodexDataset } from "./codexDataLoader";
import { executeCodexQuery, type CodexQueryRequestPayload, type CodexQueryResult } from "./codexEngine";

export type CodexWorkerRequest =
    | { id: number; type: "warmup" }
    | { id: number; type: "query"; payload: CodexQueryRequestPayload };

export type CodexWorkerResponse =
    | { id: number; type: "warmup_ok" }
    | { id: number; type: "query_ok"; result: CodexQueryResult }
    | { id: number; type: "error"; error: string };

const workerScope = globalThis as unknown as {
    onmessage: (event: MessageEvent<CodexWorkerRequest>) => void;
    postMessage: (response: CodexWorkerResponse) => void;
};

let latestQueryId = 0;

workerScope.onmessage = async ({ data }) => {
    if (data.type === "query") {
        latestQueryId = Math.max(latestQueryId, data.id);
    }
    try {
        const dataset = await loadCodexDataset();
        if (data.type === "warmup") {
            workerScope.postMessage({ id: data.id, type: "warmup_ok" });
            return;
        }
        // Drop superseded queries if a newer request arrived while loading
        if (data.id < latestQueryId) {
            return;
        }
        const result = executeCodexQuery(dataset, data.payload);
        workerScope.postMessage({ id: data.id, type: "query_ok", result });
    } catch (err) {
        workerScope.postMessage({
            id: data.id,
            type: "error",
            error: err instanceof Error ? err.message : "Failed to load Unified Codex index.",
        });
    }
};
