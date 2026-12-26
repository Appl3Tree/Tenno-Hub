import { ACQUISITION_BUILD_MANIFEST } from "./acquisitionAssetManifestData";

export type AcquisitionAssetDescriptor = {
    path: string;
    sha256: string;
    uncompressedSha256: string;
    bytes: number;
};

/** Runtime dossier projections bind the JSON digest; the publisher separately checks the gzip bytes. */
export type AcquisitionAssetReaderDescriptor = Pick<AcquisitionAssetDescriptor, "path" | "uncompressedSha256">
    & Partial<Pick<AcquisitionAssetDescriptor, "sha256">>;

export type AcquisitionAssetManifest = {
    schemaVersion: 1;
    manifestVersion: string;
    assets: {
        dispositions: AcquisitionAssetDescriptor;
        routes: AcquisitionAssetDescriptor;
        quarantine: AcquisitionAssetDescriptor;
        buckets: Record<string, AcquisitionAssetDescriptor>;
        currencyRewards: Record<string, AcquisitionAssetDescriptor>;
    };
};

// On disk the full manifest is a JSON ledger. The browser's build-bound copy
// loads its bucket descriptors from content-hashed JavaScript chunks.
type BucketDescriptors = Record<string, AcquisitionAssetDescriptor> | ((key: string) => Promise<AcquisitionAssetDescriptor | undefined>);
export type ReadableAcquisitionManifest = Omit<AcquisitionAssetManifest, "assets"> & {
    assets: Omit<AcquisitionAssetManifest["assets"], "buckets" | "currencyRewards"> & {
        buckets: BucketDescriptors;
        currencyRewards: BucketDescriptors;
    };
};

type AcquisitionAssetKind = "dispositions" | "routes" | "quarantine" | "bucket" | "currencyReward";

const buildManifest: ReadableAcquisitionManifest = ACQUISITION_BUILD_MANIFEST;
export const ACQUISITION_MANIFEST_VERSION = buildManifest.manifestVersion;
let activeManifest = buildManifest;

export function setActiveAcquisitionManifestForTesting(manifest: ReadableAcquisitionManifest | null): void {
    activeManifest = manifest ?? buildManifest;
}

/** Capture once at the start of a multistage acquisition load. */
export function getActiveAcquisitionManifest(): ReadableAcquisitionManifest {
    return activeManifest;
}

async function getAsset(manifest: ReadableAcquisitionManifest, kind: AcquisitionAssetKind, bucketKey?: string | number) {
    if (kind !== "bucket" && kind !== "currencyReward") return manifest.assets[kind];
    const routeBucket = kind === "bucket";
    const key = String(bucketKey).padStart(routeBucket ? 3 : 2, "0");
    const index = routeBucket ? manifest.assets.buckets : manifest.assets.currencyRewards;
    const asset = typeof index === "function" ? await index(key) : index[key];
    if (!asset) throw new Error(`Unknown ${routeBucket ? "acquisition" : "currency reward"} bucket ${key} in manifest ${manifest.manifestVersion}.`);
    return asset;
}

function resolveAssetPath(path: string): string {
    const base = import.meta.env?.BASE_URL ?? "/";
    return `${base.endsWith("/") ? base : `${base}/`}${path}`;
}

export async function resolveAcquisitionAssetUrl(
    kind: AcquisitionAssetKind,
    bucketKey?: string | number,
    manifest = activeManifest,
) {
    return resolveAssetPath((await getAsset(manifest, kind, bucketKey)).path);
}

export async function getExpectedAssetSha256(kind: AcquisitionAssetKind, bucketKey?: string | number) {
    return (await getAsset(activeManifest, kind, bucketKey)).sha256;
}

class AcquisitionAssetHashMismatch extends Error {}

type PrefetchedAcquisitionBody = { bytes: Uint8Array<ArrayBuffer>; digest?: ArrayBuffer };
type PrefetchedAcquisitionResponse = Promise<Response> & {
    preparedBody?: Promise<PrefetchedAcquisitionBody | undefined>;
};

async function readVerifiedAssetJson(
    response: Response,
    asset: AcquisitionAssetReaderDescriptor,
    kind: AcquisitionAssetKind | "dossier",
    subtle: SubtleCrypto,
    prefetchedBody?: PrefetchedAcquisitionResponse["preparedBody"],
): Promise<unknown> {
    if (!response.ok) throw new Error(`Failed to load acquisition ${kind} (HTTP ${response.status}).`);
    if (response.headers.get("content-type")?.toLowerCase().startsWith("text/html")) {
        throw new Error("Expected an acquisition asset but received an HTML response.");
    }

    const digestHex = async (data: Uint8Array<ArrayBuffer>, digest?: ArrayBuffer): Promise<string> => {
        let hex = "";
        for (const byte of new Uint8Array(digest ?? await subtle.digest("SHA-256", data))) {
            hex += byte.toString(16).padStart(2, "0");
        }
        return hex;
    };

    const prefetched = await prefetchedBody;
    const bytes = prefetched?.bytes ?? new Uint8Array(await response.arrayBuffer());
    // Fetch may have decoded the HTTP Content-Encoding while preserving the header.
    const gzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
    if (!gzip) {
        if ((await digestHex(bytes, prefetched?.digest)) !== asset.uncompressedSha256) {
            throw new AcquisitionAssetHashMismatch(`Acquisition ${kind} content hash mismatch. The response does not match this build.`);
        }
        try {
            return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
        } catch (cause) {
            throw new Error("Could not decode acquisition asset JSON.", { cause });
        }
    }

    // Authenticate compressed bytes before opening the gzip stream.
    if (asset.sha256 && (await digestHex(bytes, prefetched?.digest)) !== asset.sha256) {
        throw new AcquisitionAssetHashMismatch(`Acquisition ${kind} content hash mismatch. The response does not match this build.`);
    }
    if (typeof DecompressionStream === "undefined") {
        throw new Error("Cannot decompress gzipped acquisition asset: DecompressionStream is unavailable.");
    }
    let decodedBytes: Uint8Array<ArrayBuffer>;
    try {
        const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
            start(controller) {
                controller.enqueue(bytes);
                controller.close();
            },
        });
        decodedBytes = new Uint8Array(await new Response(body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    } catch (cause) {
        throw new Error("Could not decode acquisition asset JSON.", { cause });
    }
    if (!asset.sha256 && (await digestHex(decodedBytes)) !== asset.uncompressedSha256) {
        throw new AcquisitionAssetHashMismatch(`Acquisition ${kind} content hash mismatch. The response does not match this build.`);
    }
    try {
        return JSON.parse(new TextDecoder().decode(decodedBytes)) as unknown;
    } catch (cause) {
        throw new Error("Could not decode acquisition asset JSON.", { cause });
    }
}

export async function fetchAcquisitionAssetJson(
    kind: AcquisitionAssetKind,
    bucketKey?: string | number,
    manifest = activeManifest,
): Promise<unknown> {
    return fetchVerifiedAcquisitionAssetJson(await getAsset(manifest, kind, bucketKey), kind);
}

type EarlyFetchGlobal = typeof globalThis & {
    __wfEarlyAcquisitionFetch?: Map<string, PrefetchedAcquisitionResponse>;
};

function takeEarlyFetch(url: string): PrefetchedAcquisitionResponse | undefined {
    const map = (globalThis as EarlyFetchGlobal).__wfEarlyAcquisitionFetch;
    const pending = map?.get(url);
    if (!pending) return undefined;
    map!.delete(url);
    return pending;
}

export async function fetchVerifiedAcquisitionAssetJson(
    asset: AcquisitionAssetReaderDescriptor,
    kind: AcquisitionAssetKind | "dossier",
): Promise<unknown> {
    const url = resolveAssetPath(asset.path);
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) throw new Error("Cannot verify acquisition assets: Web Crypto requires a secure context.");

    const early = takeEarlyFetch(url);
    const response = await (early ?? fetch(url)).catch(() => undefined);
    if (response && response.status !== 404) {
        try {
            return await readVerifiedAssetJson(response, asset, kind, subtle, early?.preparedBody);
        } catch (error) {
            if (!(error instanceof AcquisitionAssetHashMismatch)) throw error;
        }
    }
    // Attempt a single cache reload for a network failure, a stale 404 or a mismatched build asset.
    return readVerifiedAssetJson(await fetch(url, { cache: "reload" }), asset, kind, subtle);
}
