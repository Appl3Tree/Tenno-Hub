import {
    decodeCatalogMediaManifest, type CatalogMediaManifestMessage, type CatalogMediaManifestPayload,
} from "./catalogMediaManifestAsset";

const workerScope = globalThis as unknown as {
    onmessage: (event: MessageEvent<CatalogMediaManifestPayload>) => void;
    postMessage: (message: CatalogMediaManifestMessage) => void;
};

// Separate messages bound renderer work when deserializing the two large dictionaries.
const BATCH_SIZE = 1024;
function sendRows<T>(source: Record<string, T>, send: (rows: Record<string, T>) => void) {
    let rows: Record<string, T> = Object.create(null);
    let count = 0;
    for (const key in source) {
        rows[key] = source[key]!;
        if (++count === BATCH_SIZE) {
            send(rows);
            rows = Object.create(null);
            count = 0;
        }
    }
    if (count > 0) send(rows);
}

workerScope.onmessage = async ({ data: { bytes, rawGzip } }) => {
    try {
        const doc = await decodeCatalogMediaManifest(bytes, rawGzip);
        if (doc) {
            const { entries, uniqueNames, ...header } = doc;
            workerScope.postMessage({ type: "header", header });
            sendRows(entries, rows => workerScope.postMessage({ type: "entries", rows }));
            sendRows(uniqueNames, rows => workerScope.postMessage({ type: "uniqueNames", rows }));
            workerScope.postMessage({ type: "complete" });
            return;
        }
    } catch {
        // A failed decode is retryable by a later manifest request.
    }
    workerScope.postMessage({ type: "unavailable" });
};
