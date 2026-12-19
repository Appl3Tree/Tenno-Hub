import { buildRouteHref, parseRouteHash } from "../../app/routeHash";

export interface SharedBuildPayloadV1 {
    v: 1;
    w: string;
    a: number;
    c: boolean;
    e: boolean;
    ve?: string;
    vb?: number;
    inc?: Record<string, string>;
    sp?: string[];
    ms: Array<[string, number] | null>;
    ex?: [string, number] | null;
    ar?: [string, number] | null;
    f?: string;
    el?: number;
    spMode?: boolean;
    hl?: string;
    obj?: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

type CompressionConstructor = new (format: "deflate-raw") => CompressionStream;
type DecompressionConstructor = new (format: "deflate-raw") => DecompressionStream;

function toBase64Url(bytes: Uint8Array): string {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array | null {
    if (!/^[A-Za-z0-9_-]*$/.test(value)) return null;
    try {
        const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
        const binary = atob(padded);
        return Uint8Array.from(binary, (character) => character.charCodeAt(0));
    } catch {
        return null;
    }
}

async function transformBytes(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
    const bufferCopy = new Uint8Array(bytes.byteLength);
    bufferCopy.set(bytes);
    const readable = new Blob([bufferCopy]).stream().pipeThrough(stream);
    const reader = readable.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
        const result = await reader.read();
        if (result.done) break;
        const chunk = result.value instanceof Uint8Array ? result.value : new Uint8Array(result.value);
        chunks.push(chunk);
        size += chunk.byteLength;
    }
    const output = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return output;
}

function compressionAvailable(): boolean {
    return typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";
}

function isPayload(value: unknown): value is SharedBuildPayloadV1 {
    if (!value || typeof value !== "object") return false;
    const candidate = value as Partial<SharedBuildPayloadV1>;
    const validSlot = (slot: unknown): slot is [string, number] | null => slot === null ||
        (Array.isArray(slot) && slot.length === 2 && typeof slot[0] === "string" && Number.isInteger(slot[1]) && slot[1] >= 0);
    if (candidate.v !== 1 || typeof candidate.w !== "string" || candidate.w.length === 0 || typeof candidate.a !== "number" || !Number.isInteger(candidate.a) || candidate.a < 0 ||
        typeof candidate.c !== "boolean" || typeof candidate.e !== "boolean" || !Array.isArray(candidate.ms) || !candidate.ms.every(validSlot)) return false;
    if (candidate.ve !== undefined && typeof candidate.ve !== "string") return false;
    if (candidate.vb !== undefined && (typeof candidate.vb !== "number" || !Number.isFinite(candidate.vb))) return false;
    if (candidate.inc !== undefined && (typeof candidate.inc !== "object" || candidate.inc === null || Object.values(candidate.inc).some((option) => typeof option !== "string"))) return false;
    if (candidate.sp !== undefined && (!Array.isArray(candidate.sp) || candidate.sp.some((polarity) => typeof polarity !== "string"))) return false;
    if (candidate.ex !== undefined && !validSlot(candidate.ex)) return false;
    if (candidate.ar !== undefined && !validSlot(candidate.ar)) return false;
    if (candidate.f !== undefined && typeof candidate.f !== "string") return false;
    if (candidate.el !== undefined && (typeof candidate.el !== "number" || !Number.isInteger(candidate.el) || candidate.el < 0)) return false;
    if (candidate.spMode !== undefined && typeof candidate.spMode !== "boolean") return false;
    if (candidate.hl !== undefined && typeof candidate.hl !== "string") return false;
    if (candidate.obj !== undefined && typeof candidate.obj !== "string") return false;
    return true;
}

export async function encodeSharedBuild(payload: SharedBuildPayloadV1): Promise<string> {
    const json = JSON.stringify(payload);
    const input = encoder.encode(json);
    if (compressionAvailable()) {
        try {
            const compressed = await transformBytes(input, new (CompressionStream as CompressionConstructor)("deflate-raw"));
            return `z1.${toBase64Url(compressed)}`;
        } catch {
            // A browser may expose the constructor but fail to support raw deflate.
        }
    }
    return `u1.${toBase64Url(input)}`;
}

export async function decodeSharedBuild(encoded: string): Promise<SharedBuildPayloadV1 | null> {
    try {
        const separator = encoded.indexOf(".");
        if (separator <= 0) return null;
        const prefix = encoded.slice(0, separator);
        const bytes = fromBase64Url(encoded.slice(separator + 1));
        if (!bytes || bytes.length === 0) return null;
        let decodedBytes = bytes;
        if (prefix === "z1") {
            if (!compressionAvailable()) return null;
            decodedBytes = await transformBytes(bytes, new (DecompressionStream as DecompressionConstructor)("deflate-raw"));
        } else if (prefix !== "u1") {
            return null;
        }
        const parsed: unknown = JSON.parse(decoder.decode(decodedBytes));
        return isPayload(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

export async function buildSharedBuildUrl(payload: SharedBuildPayloadV1): Promise<string> {
    const locationLike = typeof window === "undefined"
        ? { origin: "", pathname: "/Tenno-Hub/", search: "" }
        : window.location;
    return buildRouteHref("build_planner", { b: await encodeSharedBuild(payload) }, locationLike);
}

export function parseSharedBuildFromHash(hash: string): string | null {
    return parseRouteHash(hash)?.params.get("b") ?? null;
}
