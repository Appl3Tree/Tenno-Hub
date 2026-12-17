import type { UserStateV2 } from "../domain/models/userState";
import { migrateToUserStateV2 } from "../store/migrations";

export const MAX_CLOUD_BYTES = 6 * 1024 * 1024;
export const CHUNK_CHARACTERS = 100_000;
export const MAX_CHUNKS = 64;

export function encodeCloudState(state: UserStateV2): string[] {
    const json = JSON.stringify(state);
    if (new TextEncoder().encode(json).byteLength > MAX_CLOUD_BYTES) throw new Error("Progress exceeds the 6 MiB cloud limit. Export a Progress Pack to retain a backup.");
    const chunks: string[] = [];
    for (let start = 0; start < json.length;) {
        let end = Math.min(start + CHUNK_CHARACTERS, json.length);
        if (end < json.length && /[\uD800-\uDBFF]/.test(json[end - 1])) end--;
        chunks.push(json.slice(start, end));
        start = end;
    }
    if (chunks.length > MAX_CHUNKS) throw new Error("Progress exceeds the cloud chunk limit.");
    return chunks;
}

export function decodeCloudState(chunks: string[]): UserStateV2 {
    if (!chunks.length || chunks.length > MAX_CHUNKS || chunks.some(c => typeof c !== "string" || c.length > CHUNK_CHARACTERS)) throw new Error("Invalid cloud data chunks.");
    const json = chunks.join("");
    if (new TextEncoder().encode(json).byteLength > MAX_CLOUD_BYTES) throw new Error("Cloud data exceeds the supported size.");
    const parsed = JSON.parse(json);
    if (parsed?.meta?.schemaVersion !== 2) throw new Error("Unsupported cloud progress schema.");
    const state = migrateToUserStateV2(parsed);
    if (!state) throw new Error("Cloud progress could not be read. Your local data has been preserved.");
    return state;
}
