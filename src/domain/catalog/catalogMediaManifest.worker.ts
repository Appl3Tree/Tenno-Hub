import {
    decodeCatalogMediaManifest,
    type CatalogMediaManifestDoc,
    type CatalogMediaManifestMessage,
    type CatalogMediaManifestPayload,
} from "./catalogMediaManifestAsset";

const workerScope = globalThis as unknown as {
    onmessage: (event: MessageEvent<CatalogMediaManifestPayload>) => void;
    postMessage: (message: CatalogMediaManifestMessage) => void;
};

// Pull-paced batches bound renderer work per frame so background hydration never starves route paints.
const BATCH_SIZE = 2048;

type PendingBatchSource = {
    type: "entries" | "uniqueNames";
    source: Record<string, unknown>;
    keys: string[];
    offset: number;
};

let pendingSources: PendingBatchSource[] = [];

function sendNextBatch(): void {
    while (pendingSources.length > 0) {
        const current = pendingSources[0]!;
        if (current.offset >= current.keys.length) {
            pendingSources.shift();
            continue;
        }
        const rows: Record<string, unknown> = Object.create(null);
        const end = Math.min(current.offset + BATCH_SIZE, current.keys.length);
        for (let i = current.offset; i < end; i++) {
            const key = current.keys[i]!;
            rows[key] = current.source[key];
        }
        current.offset = end;
        if (current.type === "entries") {
            workerScope.postMessage({ type: "entries", rows: rows as CatalogMediaManifestDoc["entries"] });
        } else {
            workerScope.postMessage({ type: "uniqueNames", rows: rows as CatalogMediaManifestDoc["uniqueNames"] });
        }
        return;
    }
    workerScope.postMessage({ type: "complete" });
}

workerScope.onmessage = async ({ data }) => {
    if (data.type === "next") {
        sendNextBatch();
        return;
    }
    pendingSources = [];
    try {
        const doc = await decodeCatalogMediaManifest(data.bytes, data.rawGzip);
        if (doc) {
            const { entries, uniqueNames, ...header } = doc;
            pendingSources = [
                { type: "entries", source: entries, keys: Object.keys(entries), offset: 0 },
                { type: "uniqueNames", source: uniqueNames, keys: Object.keys(uniqueNames), offset: 0 },
            ];
            workerScope.postMessage({ type: "header", header });
            return;
        }
    } catch {
        // A failed decode is retryable by a later manifest request.
    }
    pendingSources = [];
    workerScope.postMessage({ type: "unavailable" });
};
