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
    st?: [string, number] | null;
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

const MAX_ENCODED_LENGTH = 8_192;
const MAX_DECOMPRESSED_BYTES = 16_384;
const MAX_STRING_LENGTH = 256;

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

async function transformBytes(
    bytes: Uint8Array,
    stream: CompressionStream | DecompressionStream,
    maxOutputBytes?: number,
): Promise<Uint8Array> {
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
        if (maxOutputBytes !== undefined && size + chunk.byteLength > maxOutputBytes) {
            await reader.cancel();
            throw new Error("Shared build payload exceeds maximum decompressed size");
        }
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
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const candidate = value as Partial<SharedBuildPayloadV1>;
    const validShortString = (str: unknown): str is string => typeof str === "string" && str.length <= MAX_STRING_LENGTH;
    const validSlot = (slot: unknown): slot is [string, number] | null => slot === null ||
        (Array.isArray(slot) && slot.length === 2 && validShortString(slot[0]) &&
            typeof slot[1] === "number" && Number.isInteger(slot[1]) && slot[1] >= 0 && slot[1] <= 20);
    if (
        candidate.v !== 1 ||
        !validShortString(candidate.w) || candidate.w.length === 0 ||
        typeof candidate.a !== "number" || !Number.isInteger(candidate.a) || candidate.a < 0 || candidate.a > 16 ||
        typeof candidate.c !== "boolean" ||
        typeof candidate.e !== "boolean" ||
        !Array.isArray(candidate.ms) || candidate.ms.length > 8 || !candidate.ms.every(validSlot)
    ) {
        return false;
    }
    if (candidate.ve !== undefined && !validShortString(candidate.ve)) return false;
    if (candidate.vb !== undefined && (typeof candidate.vb !== "number" || !Number.isFinite(candidate.vb) || candidate.vb < 0 || candidate.vb > 1)) return false;
    if (candidate.inc !== undefined) {
        if (typeof candidate.inc !== "object" || candidate.inc === null || Array.isArray(candidate.inc)) return false;
        const incEntries = Object.entries(candidate.inc);
        if (incEntries.length > 8 || incEntries.some(([k, v]) => k.length > MAX_STRING_LENGTH || !validShortString(v))) return false;
    }
    if (candidate.sp !== undefined && (!Array.isArray(candidate.sp) || candidate.sp.length > 8 || candidate.sp.some((polarity) => !validShortString(polarity)))) return false;
    if (candidate.st !== undefined && !validSlot(candidate.st)) return false;
    if (candidate.ex !== undefined && !validSlot(candidate.ex)) return false;
    if (candidate.ar !== undefined && !validSlot(candidate.ar)) return false;
    if (candidate.f !== undefined && !validShortString(candidate.f)) return false;
    if (candidate.el !== undefined && (typeof candidate.el !== "number" || !Number.isInteger(candidate.el) || candidate.el < 1 || candidate.el > 9999)) return false;
    if (candidate.spMode !== undefined && typeof candidate.spMode !== "boolean") return false;
    if (candidate.hl !== undefined && !validShortString(candidate.hl)) return false;
    if (candidate.obj !== undefined && !validShortString(candidate.obj)) return false;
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
        if (typeof encoded !== "string" || encoded.length === 0 || encoded.length > MAX_ENCODED_LENGTH) return null;
        const separator = encoded.indexOf(".");
        if (separator <= 0) return null;
        const prefix = encoded.slice(0, separator);
        const bytes = fromBase64Url(encoded.slice(separator + 1));
        if (!bytes || bytes.length === 0) return null;
        let decodedBytes = bytes;
        if (prefix === "z1") {
            if (!compressionAvailable()) return null;
            decodedBytes = await transformBytes(
                bytes,
                new (DecompressionStream as DecompressionConstructor)("deflate-raw"),
                MAX_DECOMPRESSED_BYTES,
            );
        } else if (prefix === "u1") {
            if (bytes.byteLength > MAX_DECOMPRESSED_BYTES) return null;
        } else {
            return null;
        }
        const parsed: unknown = JSON.parse(decoder.decode(decodedBytes));
        return isPayload(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

export async function buildSharedBuildUrl(payload: SharedBuildPayloadV1): Promise<string> {
    // Strip arbitrary window.location.search params so share links stay canonical and never leak query tokens.
    const locationLike = typeof window === "undefined"
        ? { origin: "", pathname: "/Tenno-Hub/", search: "" }
        : { origin: window.location.origin, pathname: window.location.pathname, search: "" };
    return buildRouteHref("build_planner", { b: await encodeSharedBuild(payload) }, locationLike);
}

export function parseSharedBuildFromHash(hash: string): string | null {
    return parseRouteHash(hash)?.params.get("b") ?? null;
}
