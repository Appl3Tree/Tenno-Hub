import timelineRaw from "../../data/_generated/codex-release-timeline.v1.auto.json";
import metaRaw from "../../data/_generated/codex-index.v1.meta.json";
import { prepareCodexDataset, type PreparedCodexDataset } from "./codexEngine";
import type { CodexIndexEntry, CodexProvenanceEntry } from "./codexTypes";
import { buildCodexReleaseRegistry, type CodexReleaseRecord, type CodexReleaseRegistry } from "./releaseVersion";

const CODEX_INDEX_PATH = "data/codex-index.v1.auto.json.gz";
const CODEX_PROVENANCE_PREFIX = "data/codex-provenance/v1";
const PROVENANCE_BUCKETS = 64;
// Vite injects the same build ID into index.html and the search worker bundle.
const CODEX_ASSET_VERSION = encodeURIComponent(typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : metaRaw.indexSha256);

let cachedRegistry: CodexReleaseRegistry | null = null;
let cachedDataset: PreparedCodexDataset | null = null;
let pendingDataset: Promise<PreparedCodexDataset> | null = null;
const provenanceBucketCache = new Map<number, Promise<Record<string, CodexProvenanceEntry> | null>>();

function getVersionedAssetUrl(path: string): string {
    const raw = import.meta.env.BASE_URL ?? "/";
    const base = raw.endsWith("/") ? raw : `${raw}/`;
    return `${base}${path}?version=${CODEX_ASSET_VERSION}`;
}

function fnv1aBucket(id: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < id.length; i += 1) {
        hash ^= id.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0) % PROVENANCE_BUCKETS;
}

/** Synchronous access to the ordered release timeline & major families (used by CodexReleasePicker). */
export function getCodexReleaseRegistry(): CodexReleaseRegistry {
    if (cachedRegistry) return cachedRegistry;
    const timeline = timelineRaw as unknown as CodexReleaseRecord[];
    const familyCounts = (metaRaw as { familyOnlyCountsByMajor?: Record<number, number> }).familyOnlyCountsByMajor;
    cachedRegistry = buildCodexReleaseRegistry(timeline, undefined, familyCounts);
    return cachedRegistry;
}

export function seedPreparedCodexDataset(
    entries: readonly CodexIndexEntry[],
    timelineOverride?: readonly CodexReleaseRecord[],
): PreparedCodexDataset {
    const timeline = timelineOverride ?? (timelineRaw as unknown as CodexReleaseRecord[]);
    const familyCounts = timelineOverride
        ? undefined
        : (metaRaw as { familyOnlyCountsByMajor?: Record<number, number> }).familyOnlyCountsByMajor;
    cachedDataset = prepareCodexDataset(timeline, entries, familyCounts);
    pendingDataset = null;
    return cachedDataset;
}

export function getLoadedCodexDataset(): PreparedCodexDataset | null {
    return cachedDataset;
}

export async function loadCodexDataset(): Promise<PreparedCodexDataset> {
    if (cachedDataset) return cachedDataset;
    if (pendingDataset) return pendingDataset;

    const url = getVersionedAssetUrl(CODEX_INDEX_PATH);
    pendingDataset = fetch(url)
        .then(async (response) => {
            if (!response.ok) {
                throw new Error(`Failed to load Codex index (${response.status}).`);
            }
            const bytes = new Uint8Array(await response.arrayBuffer());
            const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
            const parsed: unknown =
                isGzip && typeof DecompressionStream !== "undefined"
                    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json()
                    : JSON.parse(new TextDecoder().decode(bytes));
            const doc = parsed as { entries?: CodexIndexEntry[] } | null;
            if (!doc || !Array.isArray(doc.entries)) {
                throw new Error("Malformed Codex index payload.");
            }
            return seedPreparedCodexDataset(doc.entries);
        })
        .catch((err) => {
            pendingDataset = null;
            throw err;
        });

    return pendingDataset;
}

export async function loadCodexProvenance(cid: string): Promise<CodexProvenanceEntry | null> {
    if (typeof fetch !== "function" || !cid) return null;
    const bucketIdx = fnv1aBucket(cid);
    let bucketPromise = provenanceBucketCache.get(bucketIdx);
    if (!bucketPromise) {
        const fname = `bucket-${String(bucketIdx).padStart(3, "0")}.json`;
        const url = getVersionedAssetUrl(`${CODEX_PROVENANCE_PREFIX}/${fname}`);
        bucketPromise = fetch(url)
            .then(async (res) => {
                if (!res.ok) throw new Error(`Failed to load Codex provenance (${res.status}).`);
                return (await res.json()) as Record<string, CodexProvenanceEntry>;
            })
            .catch(() => {
                provenanceBucketCache.delete(bucketIdx);
                return null;
            });
        provenanceBucketCache.set(bucketIdx, bucketPromise);
    }
    const bucket = await bucketPromise;
    return bucket?.[cid] ?? null;
}
