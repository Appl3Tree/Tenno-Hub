/**
 * Shared byte-size guardrails for profile/backup/API text ingress (SEC-008).
 * Enforces pre-read Content-Length checks and streaming byte caps so oversized
 * responses or pasted files never allocate unbounded memory before parsing.
 */

export const MAX_IMPORT_BYTES = 25 * 1024 * 1024; // 25 MiB

const utf8Encoder = new TextEncoder();

export function assertTextWithinImportLimit(
    text: string,
    label = "Import data",
    maxBytes = MAX_IMPORT_BYTES,
): void {
    if (text.length > maxBytes || (text.length * 3 > maxBytes && utf8Encoder.encode(text).byteLength > maxBytes)) {
        throw new Error(`${label} exceeds the ${maxBytes.toLocaleString()} byte limit.`);
    }
}

export function assertFileSizeWithinImportLimit(
    file: Pick<File, "size" | "name">,
    maxBytes = MAX_IMPORT_BYTES,
): void {
    if (file.size > maxBytes) {
        throw new Error(`Selected file exceeds the ${maxBytes.toLocaleString()} byte limit.`);
    }
}

/**
 * Reads an HTTP Response body as UTF-8 text while enforcing a hard byte ceiling
 * both via Content-Length (when present) and incrementally on the response stream.
 */
export async function readResponseTextWithLimit(
    response: Response,
    label = "Response",
    maxBytes = MAX_IMPORT_BYTES,
): Promise<string> {
    if (Number(response.headers.get("content-length")) > maxBytes) {
        void response.body?.cancel().catch(() => undefined);
        throw new Error(`${label} exceeds the ${maxBytes.toLocaleString()} byte limit.`);
    }
    if (!response.body) return "";

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) {
                void reader.cancel().catch(() => undefined);
                throw new Error(`${label} exceeds the ${maxBytes.toLocaleString()} byte limit.`);
            }
            chunks.push(decoder.decode(value, { stream: true }));
        }
        chunks.push(decoder.decode());
        return chunks.join("");
    } finally {
        reader.releaseLock();
    }
}
