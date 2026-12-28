import { startTransition, useEffect, useSyncExternalStore } from "react";
import { isSpoilerPrereqConcealed } from "../logic/spoilerRegionAccess";
import { resolveFallbackSpoilerPrereq } from "../logic/spoilerVisibility";
import { getCanonicalCatalogId } from "./catalogIdentity";
import {
    decodeCatalogMediaManifest, type CatalogMediaManifestDoc, type CatalogMediaManifestMessage, type CatalogMediaManifestPayload,
} from "./catalogMediaManifestAsset";
import type { CatalogId } from "./loadFullCatalog";
import { useTrackerStore } from "../../store/store";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { deriveCompletedMap } from "../logic/syndicatePrereqs";

export type CatalogMediaTreatment =
    | "direct"
    | "blueprint_product"
    | "blueprint_part"
    | "relic_intact"
    | "relic_exceptional"
    | "relic_flawless"
    | "relic_radiant"
    | "riven_card"
    | "beast_claws"
    | "flawed_mod"
    | "shared_badged"
    | "svg_builtin"
    | "spoiler_concealed"
    | "unmapped";

export type RelicRefinementTier = "Intact" | "Exceptional" | "Flawless" | "Radiant";

export interface CatalogMediaLookupOptions {
    id?: string | null;
    name?: string | null;
    kind?: string | null;
    refinement?: RelicRefinementTier | null;
    customWeaponId?: string | null;
    customWeaponName?: string | null;
    batchCount?: number | null;
    spoilerProtection?: boolean;
    completedPrereqs?: Readonly<Record<string, boolean>> | null;
}

export interface ResolvedCatalogMedia {
    status: "loading" | "unavailable" | "resolved" | "spoiler_concealed" | "unmapped";
    canonicalId: string | null;
    assetKey: string | null;
    thumbUrl: string | null;
    detailUrl: string | null;
    treatment: CatalogMediaTreatment;
    badge?: string;
    builtinKey?: string;
    spoilerPrereq?: string;
}

const TREATMENT_BY_CODE: ReadonlyArray<CatalogMediaTreatment> = [
    "direct",
    "blueprint_product",
    "blueprint_part",
    "relic_intact",
    "relic_exceptional",
    "relic_flawless",
    "relic_radiant",
    "riven_card",
    "beast_claws",
    "flawed_mod",
    "shared_badged",
    "svg_builtin",
];

const REFINEMENT_TO_INDEX: Readonly<Record<RelicRefinementTier, 0 | 1 | 2 | 3>> = {
    Intact: 0,
    Exceptional: 1,
    Flawless: 2,
    Radiant: 3,
};

const MANIFEST_PATH = "data/catalog-media.v1.auto.json.gz";
const LEGACY_CACHE_NAME = "tenno-hub-catalog-img-v1";

type CatalogMediaManifestStatus = "idle" | "loading" | "ready" | "unavailable";

let cachedManifest: CatalogMediaManifestDoc | null = null;
let manifestStatus: CatalogMediaManifestStatus = "idle";
let manifestGeneration = 0;
let inflightManifest: Promise<CatalogMediaManifestDoc | null> | null = null;
let legacyCacheCleanupScheduled = false;
const listeners = new Set<(generation: number) => void>();
const resolvedEntryMemo = new Map<string, ResolvedCatalogMedia>();
let lastMemoManifestGen = -1;
let lastMemoCompletedRef: Readonly<Record<string, boolean>> | null | undefined = null;

function notifyListeners(): void {
    if (listeners.size === 0) return;
    const generation = manifestGeneration;
    // Art can render in the background instead of interrupting an input or route change.
    startTransition(() => {
        for (const listener of listeners) listener(generation);
    });
}

export function getMediaBaseUrl(): string {
    const raw = typeof import.meta !== "undefined" && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : "/";
    return raw.endsWith("/") ? raw : `${raw}/`;
}

export function getCatalogMediaManifestUrl(): string {
    const buildId = typeof __BUILD_ID__ === "string" ? __BUILD_ID__.trim() : "";
    const query = buildId ? `?version=${encodeURIComponent(buildId)}` : "";
    return `${getMediaBaseUrl()}${MANIFEST_PATH}${query}`;
}

export function buildSameOriginMediaUrls(assetToken: string): { assetKey: string; thumbUrl: string; detailUrl: string } {
    const hasDetail = assetToken.endsWith("+");
    const assetKey = hasDetail ? assetToken.slice(0, -1) : assetToken;
    const base = getMediaBaseUrl();
    const thumbUrl = `${base}media/v1/${assetKey}.webp`;
    const detailUrl = hasDetail ? `${base}media/v1/${assetKey}@2x.webp` : thumbUrl;
    return { assetKey, thumbUrl, detailUrl };
}

function cleanupLegacyImageCacheOnce(): void {
    if (legacyCacheCleanupScheduled) return;
    legacyCacheCleanupScheduled = true;
    if (typeof window === "undefined" || !("caches" in window)) return;
    // Remove only the obsolete third-party blob cache owned by Tenno-Hub; never touch saves or unrelated caches.
    void window.caches.delete(LEGACY_CACHE_NAME).catch(() => {});
}

export function getLoadedCatalogMediaManifest(): CatalogMediaManifestDoc | null {
    return cachedManifest;
}

export function getCatalogMediaManifestGeneration(): number {
    return manifestGeneration;
}

export function getCatalogMediaManifestStatus(): CatalogMediaManifestStatus {
    return manifestStatus;
}

function retryManifestWhenOnline(): void {
    void loadCatalogMediaManifest();
}

function setManifestStatus(status: CatalogMediaManifestStatus): void {
    const previous = manifestStatus;
    manifestStatus = status;
    if (typeof window !== "undefined") {
        if (status === "unavailable") window.addEventListener("online", retryManifestWhenOnline);
        else if (previous === "unavailable") window.removeEventListener("online", retryManifestWhenOnline);
    }
    // Both idle and initial loading display the same placeholder.
    if (previous === "idle" && status === "loading") return;
    manifestGeneration += 1;
    resolvedEntryMemo.clear();
    notifyListeners();
}

export function seedCatalogMediaManifest(doc: CatalogMediaManifestDoc): void {
    cachedManifest = doc;
    inflightManifest = null;
    setManifestStatus("ready");
}

export function clearCatalogMediaManifestCache(): void {
    cachedManifest = null;
    inflightManifest = null;
    setManifestStatus("idle");
}

async function fetchCatalogMediaManifest(url: string): Promise<{ response: Response; rawGzip: boolean }> {
    // Keep the request in the document's network context. The worker only decodes the body.
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to load catalog media manifest (${response.status})`);
    const encoding = response.headers.get("content-encoding")?.trim().toLowerCase();
    return { response, rawGzip: !encoding || encoding === "identity" };
}

function decodeCatalogMediaInWorker(
    worker: Worker,
    payload: { bytes: ArrayBuffer; rawGzip: boolean },
): Promise<CatalogMediaManifestDoc | null> {
    return new Promise<CatalogMediaManifestDoc | null>((resolve, reject) => {
        let manifest: CatalogMediaManifestDoc | null = null;
        let frameId = 0;
        let timerId: ReturnType<typeof setTimeout> | null = null;
        let settled = false;

        const cancelScheduled = () => {
            if (frameId && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
                window.cancelAnimationFrame(frameId);
                frameId = 0;
            }
            if (timerId !== null) {
                clearTimeout(timerId);
                timerId = null;
            }
        };

        const finish = (result: CatalogMediaManifestDoc | null) => {
            if (settled) return;
            settled = true;
            cancelScheduled();
            resolve(result);
        };

        const fail = (error: unknown) => {
            if (settled) return;
            settled = true;
            cancelScheduled();
            reject(error);
        };

        const requestNextBatch = () => {
            if (settled) return;
            const send = () => {
                timerId = null;
                if (!settled) worker.postMessage({ type: "next" } satisfies CatalogMediaManifestPayload);
            };
            if (
                typeof window !== "undefined" &&
                typeof window.requestAnimationFrame === "function" &&
                typeof document !== "undefined" &&
                document.visibilityState !== "hidden"
            ) {
                frameId = window.requestAnimationFrame(() => {
                    frameId = 0;
                    if (!settled) timerId = setTimeout(send, 0);
                });
                return;
            }
            timerId = setTimeout(send, 0);
        };

        worker.onmessage = ({ data }: MessageEvent<CatalogMediaManifestMessage>) => {
            switch (data.type) {
                case "header":
                    manifest = { ...data.header, entries: Object.create(null), uniqueNames: Object.create(null) };
                    requestNextBatch();
                    break;
                case "entries":
                case "uniqueNames":
                    if (manifest) Object.assign(manifest[data.type], data.rows);
                    requestNextBatch();
                    break;
                case "complete":
                case "unavailable":
                    finish(data.type === "complete" ? manifest : null);
                    break;
            }
        };
        worker.onerror = worker.onmessageerror = fail;
        worker.postMessage({ type: "decode", ...payload } satisfies CatalogMediaManifestPayload, [payload.bytes]);
    });
}

async function readCatalogMediaManifest(url: string): Promise<CatalogMediaManifestDoc | null> {
    const { response, rawGzip } = await fetchCatalogMediaManifest(url);
    if (typeof Worker !== "function") return decodeCatalogMediaManifest(response, rawGzip);

    const bytes = await response.arrayBuffer();
    const size = bytes.byteLength;
    let worker: Worker | undefined;
    try {
        worker = new Worker(new URL("./catalogMediaManifest.worker.ts", import.meta.url), { type: "module" });
        return await decodeCatalogMediaInWorker(worker, { bytes, rawGzip });
    } catch {
        // If worker startup failed before the transfer, the same bytes are still usable.
        if (bytes.byteLength === size) return decodeCatalogMediaManifest(bytes, rawGzip);
        const retry = await fetchCatalogMediaManifest(url);
        return decodeCatalogMediaManifest(retry.response, retry.rawGzip);
    } finally {
        worker?.terminate();
    }
}

export async function loadCatalogMediaManifest(): Promise<CatalogMediaManifestDoc | null> {
    if (cachedManifest) return cachedManifest;
    if (inflightManifest) return inflightManifest;
    cleanupLegacyImageCacheOnce();

    if (typeof fetch !== "function") {
        setManifestStatus("unavailable");
        return null;
    }
    const url = getCatalogMediaManifestUrl();

    const pending = readCatalogMediaManifest(url)
        .catch(() => null)
        .then((doc) => {
            if (inflightManifest !== pending) return cachedManifest;
            inflightManifest = null;
            if (doc) seedCatalogMediaManifest(doc);
            else setManifestStatus("unavailable");
            return doc;
        });
    inflightManifest = pending;
    setManifestStatus("loading");
    return pending;
}

export function subscribeCatalogMediaManifest(onStoreChange: () => void): () => void {
    const listener = () => onStoreChange();
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function useCatalogMediaManifestReady(enabled = true): number {
    const generation = useSyncExternalStore(
        subscribeCatalogMediaManifest,
        getCatalogMediaManifestGeneration,
        getCatalogMediaManifestGeneration,
    );
    useEffect(() => {
        if (enabled && manifestStatus === "idle") void loadCatalogMediaManifest();
    }, [enabled]);
    return generation;
}

function normalizeNameKey(raw: string): string {
    return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

function lookupEntryKey(
    doc: CatalogMediaManifestDoc,
    rawId?: string | null,
    rawName?: string | null,
    kind?: string | null,
): string | null {
    const trimmedId = typeof rawId === "string" ? rawId.trim() : "";
    if (trimmedId) {
        if (doc.entries[trimmedId]) return trimmedId;
        const directAlias = doc.aliases[trimmedId];
        if (directAlias && doc.entries[directAlias]) return directAlias;

        // Try canonical catalog identity (handles displayAliasOf & Lith G12 dual-path)
        if (trimmedId.includes(":")) {
            const canonical = String(getCanonicalCatalogId(trimmedId as CatalogId));
            if (doc.entries[canonical]) return canonical;
            const canAlias = doc.aliases[canonical];
            if (canAlias && doc.entries[canAlias]) return canAlias;
        }

        const barePath = trimmedId.includes(":") ? trimmedId.slice(trimmedId.indexOf(":") + 1) : trimmedId;
        const normalizedStore = barePath.replace(/^\/Lotus\/StoreItems\//, "/Lotus/");
        const strippedBase = normalizedStore.replace(/Base$/, "");

        const prefixOrder =
            kind === "mod"
                ? ["mods", "modsets", "rivens", "items"]
                : kind === "arcane"
                    ? ["items", "mods"]
                    : kind === "enemy"
                        ? ["enemy", "scan", "items"]
                        : kind === "scan"
                            ? ["scan", "enemy", "items"]
                            : kind === "ability"
                                ? ["ability", "items"]
                                : kind === "quest"
                                    ? ["quest", "items"]
                                    : kind === "challenge"
                                        ? ["challenge"]
                                        : kind === "syndicate"
                                            ? ["syndicate"]
                                            : ["items", "mods", "rivens", "modsets", "enemy", "scan", "ability", "quest", "challenge", "syndicate", "focus", "starchart"];

        for (const candPath of [barePath, normalizedStore, strippedBase]) {
            const pathAlias = doc.aliases[candPath];
            if (pathAlias && doc.entries[pathAlias]) return pathAlias;
            for (const prefix of prefixOrder) {
                const candidateKey = `${prefix}:${candPath}`;
                if (doc.entries[candidateKey]) return candidateKey;
                const prefAlias = doc.aliases[candidateKey];
                if (prefAlias && doc.entries[prefAlias]) return prefAlias;
            }
        }
    }

    const trimmedName = typeof rawName === "string" ? rawName.trim() : "";
    if (trimmedName) {
        const norm = normalizeNameKey(trimmedName);
        if (kind) {
            const scopedHit = doc.uniqueNames[`${kind}::${norm}`];
            if (scopedHit && doc.entries[scopedHit]) return scopedHit;
        }
        const globalHit = doc.uniqueNames[norm];
        if (globalHit && doc.entries[globalHit]) return globalHit;

        // Try stripping leading quantity ("3x Forma" or "500 Endo" or "2x Orokin Catalyst")
        const noQty = norm.replace(/^\d[\d,]*\s*x?\s+/i, "").trim();
        if (noQty && noQty !== norm) {
            if (kind) {
                const scopedNoQty = doc.uniqueNames[`${kind}::${noQty}`];
                if (scopedNoQty && doc.entries[scopedNoQty]) return scopedNoQty;
            }
            const globalNoQty = doc.uniqueNames[noQty];
            if (globalNoQty && doc.entries[globalNoQty]) return globalNoQty;
        }

        // Relic era + code normalization ("Axi A1 Relic" / "Lith M2 [Radiant]" / "Lith G13 Relic (Radiant)")
        const relicMatch = /^(lith|meso|neo|axi|vanguard|requiem)\s+([a-z0-9]+)(?:\s+relic)?(?:\s+[([](intact|exceptional|flawless|radiant)[)\]]|\s+(intact|exceptional|flawless|radiant))?$/i.exec(norm);
        if (relicMatch) {
            const baseRelicKey = `data:relic/${relicMatch[1].toLowerCase()}/${relicMatch[2].toLowerCase()}`;
            if (doc.entries[baseRelicKey]) return baseRelicKey;
        }
    }

    return null;
}

export function resolveCatalogMediaEntry(options: CatalogMediaLookupOptions): ResolvedCatalogMedia {
    const doc = cachedManifest;
    if (!doc) {
        return {
            status: manifestStatus === "unavailable" ? "unavailable" : "loading",
            canonicalId: null,
            assetKey: null,
            thumbUrl: null,
            detailUrl: null,
            treatment: "unmapped",
        };
    }

    if (lastMemoManifestGen !== manifestGeneration || lastMemoCompletedRef !== options.completedPrereqs) {
        resolvedEntryMemo.clear();
        lastMemoManifestGen = manifestGeneration;
        lastMemoCompletedRef = options.completedPrereqs;
    }

    const memoKey = `${options.id ?? ""}|${options.name ?? ""}|${options.kind ?? ""}|${options.refinement ?? ""}|${options.customWeaponId ?? ""}|${options.customWeaponName ?? ""}|${options.batchCount ?? ""}|${options.spoilerProtection ? "1" : "0"}`;
    const cachedHit = resolvedEntryMemo.get(memoKey);
    if (cachedHit) return cachedHit;

    const resolved = computeCatalogMediaEntryUncached(doc, options);
    if (resolvedEntryMemo.size > 8192) {
        resolvedEntryMemo.clear();
    }
    resolvedEntryMemo.set(memoKey, resolved);
    return resolved;
}

function computeCatalogMediaEntryUncached(
    doc: CatalogMediaManifestDoc,
    options: CatalogMediaLookupOptions,
): ResolvedCatalogMedia {
    // Custom personalized Riven: resolve target weapon art and frame with riven_card treatment
    if (options.customWeaponId || options.customWeaponName) {
        const weaponKey = lookupEntryKey(doc, options.customWeaponId, options.customWeaponName, "item");
        if (weaponKey) {
            const tuple = doc.entries[weaponKey];
            const spoilerPrereq = tuple[3] !== undefined ? doc.spoilerPrereqs[tuple[3]] : undefined;
            if (isSpoilerPrereqConcealed(spoilerPrereq, options.spoilerProtection, options.completedPrereqs)) {
                return {
                    status: "spoiler_concealed",
                    canonicalId: weaponKey,
                    assetKey: null,
                    thumbUrl: null,
                    detailUrl: null,
                    treatment: "spoiler_concealed",
                    spoilerPrereq,
                };
            }
            const assetToken = tuple[0] >= 0 ? doc.assets[tuple[0]] : undefined;
            if (assetToken) {
                const { assetKey, thumbUrl, detailUrl } = buildSameOriginMediaUrls(assetToken);
                return {
                    status: "resolved",
                    canonicalId: weaponKey,
                    assetKey,
                    thumbUrl,
                    detailUrl,
                    treatment: "riven_card",
                    badge: "RIVEN",
                    spoilerPrereq,
                };
            }
        }
    }

    const inferredNameRefinement = (() => {
        if (options.refinement) return options.refinement;
        const m = /\b(intact|exceptional|flawless|radiant)\b/i.exec(options.name ?? "");
        if (!m) return undefined;
        const low = m[1].toLowerCase();
        return low === "radiant"
            ? "Radiant"
            : low === "flawless"
                ? "Flawless"
                : low === "exceptional"
                    ? "Exceptional"
                    : "Intact";
    })();

    const entryKey = lookupEntryKey(doc, options.id, options.name, options.kind);
    if (!entryKey) {
        // Dynamic Relic era fallback (for brand-new or live World State relics not yet in static manifest)
        const probe = `${options.id ?? ""} ${options.name ?? ""}`.toLowerCase();
        const eraMatch = /\b(lith|meso|neo|axi|vanguard|requiem|omnia)\b(?:\s+([a-z]+\d+|i{1,3}|iv))?/i.exec(probe);
        if (eraMatch && /\brelic\b|data:relic\/|voidprojection|\b(intact|exceptional|flawless|radiant)\b/i.test(probe)) {
            const era = eraMatch[1].toLowerCase();
            const refTier = inferredNameRefinement ?? "Intact";
            const refIdx = REFINEMENT_TO_INDEX[refTier];
            const eraRow = doc.relicEraAssets[era];
            const assetToken = eraRow ? doc.assets[eraRow[refIdx]] : undefined;
            if (assetToken) {
                const { assetKey, thumbUrl, detailUrl } = buildSameOriginMediaUrls(assetToken);
                return {
                    status: "resolved",
                    canonicalId: null,
                    assetKey,
                    thumbUrl,
                    detailUrl,
                    treatment: (["relic_intact", "relic_exceptional", "relic_flawless", "relic_radiant"] as const)[refIdx],
                    badge: eraMatch[2]?.toUpperCase(),
                };
            }
        }

        const fallbackPrereq = resolveFallbackSpoilerPrereq(options.id ?? undefined);
        if (isSpoilerPrereqConcealed(fallbackPrereq, options.spoilerProtection, options.completedPrereqs)) {
            return {
                status: "spoiler_concealed",
                canonicalId: options.id ?? null,
                assetKey: null,
                thumbUrl: null,
                detailUrl: null,
                treatment: "spoiler_concealed",
                spoilerPrereq: fallbackPrereq,
            };
        }

        return {
            status: "unmapped",
            canonicalId: null,
            assetKey: null,
            thumbUrl: null,
            detailUrl: null,
            treatment: "unmapped",
        };
    }

    const tuple = doc.entries[entryKey];
    const [assetIdx, tCode, rawBadge, spoilerIdx] = tuple;
    const spoilerPrereq = spoilerIdx !== undefined ? doc.spoilerPrereqs[spoilerIdx] : undefined;
    if (isSpoilerPrereqConcealed(spoilerPrereq, options.spoilerProtection, options.completedPrereqs)) {
        return {
            status: "spoiler_concealed",
            canonicalId: entryKey,
            assetKey: null,
            thumbUrl: null,
            detailUrl: null,
            treatment: "spoiler_concealed",
            spoilerPrereq,
        };
    }

    let treatment = TREATMENT_BY_CODE[tCode] ?? "direct";
    let effectiveAssetIdx = assetIdx;
    let badge = rawBadge && rawBadge.length > 0 ? rawBadge : undefined;

    // Dynamic Relic refinement override (e.g. player switches Intact -> Radiant in Relic Planner or name embeds "[Radiant]" / "(Radiant)")
    if (
        inferredNameRefinement &&
        (treatment === "relic_intact" ||
            treatment === "relic_exceptional" ||
            treatment === "relic_flawless" ||
            treatment === "relic_radiant")
    ) {
        const refIdx = REFINEMENT_TO_INDEX[inferredNameRefinement];
        treatment = (["relic_intact", "relic_exceptional", "relic_flawless", "relic_radiant"] as const)[refIdx];
        const eraMatch = /^data:relic\/(lith|meso|neo|axi|vanguard|requiem|omnia)\//i.exec(entryKey)
            ?? /\b(lith|meso|neo|axi|vanguard|requiem|omnia)\b/i.exec(options.name ?? "");
        const era = eraMatch?.[1]?.toLowerCase();
        if (era && doc.relicEraAssets[era]) {
            effectiveAssetIdx = doc.relicEraAssets[era][refIdx];
        }
    }

    if (options.batchCount && options.batchCount > 1 && !badge) {
        badge = `${options.batchCount}×`;
    }

    if (treatment === "svg_builtin") {
        return {
            status: "resolved",
            canonicalId: entryKey,
            assetKey: null,
            thumbUrl: null,
            detailUrl: null,
            treatment: "svg_builtin",
            builtinKey: badge,
            spoilerPrereq,
        };
    }

    const assetToken = effectiveAssetIdx >= 0 ? doc.assets[effectiveAssetIdx] : undefined;
    if (!assetToken) {
        return {
            status: "unmapped",
            canonicalId: entryKey,
            assetKey: null,
            thumbUrl: null,
            detailUrl: null,
            treatment: "unmapped",
        };
    }

    const { assetKey, thumbUrl, detailUrl } = buildSameOriginMediaUrls(assetToken);
    return {
        status: "resolved",
        canonicalId: entryKey,
        assetKey,
        thumbUrl,
        detailUrl,
        treatment,
        badge,
        spoilerPrereq,
    };
}

let lastSpoilerInputs: {
    prereqsCompleted: Record<string, boolean>;
    syndicates: unknown;
    masteryRank: number | null;
    nodeCompleted: Record<string, boolean>;
    railjack: Record<string, number>;
    counts: Record<string, number>;
    accountObservations: unknown;
    steelPathNodeCompleted: Record<string, boolean>;
    duviri: Record<string, number>;
    mastered: Record<string, boolean>;
} | null = null;
let lastCompletedPrereqsCache: Record<string, boolean> = {};

function getDerivedCompletedPrereqsMemoized(): Record<string, boolean> {
    const st = useTrackerStore.getState().state;
    const prereqsCompleted = st.prereqs.completed;
    const syndicates = st.syndicates;
    const masteryRank = st.player.masteryRank;
    const nodeCompleted = st.missions.nodeCompleted ?? {};
    const railjack = st.intrinsics?.railjack ?? {};
    const counts = st.inventory.counts ?? {};
    const accountObservations = st.accountObservations;
    const steelPathNodeCompleted = st.missions.steelPathNodeCompleted ?? {};
    const duviri = st.intrinsics?.duviri ?? {};
    const mastered = st.mastery.mastered ?? {};

    if (
        lastSpoilerInputs &&
        lastSpoilerInputs.prereqsCompleted === prereqsCompleted &&
        lastSpoilerInputs.syndicates === syndicates &&
        lastSpoilerInputs.masteryRank === masteryRank &&
        lastSpoilerInputs.nodeCompleted === nodeCompleted &&
        lastSpoilerInputs.railjack === railjack &&
        lastSpoilerInputs.counts === counts &&
        lastSpoilerInputs.accountObservations === accountObservations &&
        lastSpoilerInputs.steelPathNodeCompleted === steelPathNodeCompleted &&
        lastSpoilerInputs.duviri === duviri &&
        lastSpoilerInputs.mastered === mastered
    ) {
        return lastCompletedPrereqsCache;
    }

    lastSpoilerInputs = {
        prereqsCompleted,
        syndicates,
        masteryRank,
        nodeCompleted,
        railjack,
        counts,
        accountObservations,
        steelPathNodeCompleted,
        duviri,
        mastered,
    };
    const nextCompleted = deriveCompletedMap(
        prereqsCompleted,
        st.syndicates,
        masteryRank,
        nodeCompleted,
        railjack,
        counts,
        st.accountObservations,
        steelPathNodeCompleted,
        duviri,
        mastered,
    );
    const prevKeys = Object.keys(lastCompletedPrereqsCache);
    const nextKeys = Object.keys(nextCompleted);
    const unchanged =
        prevKeys.length > 0 &&
        prevKeys.length === nextKeys.length &&
        nextKeys.every((k) => Boolean(lastCompletedPrereqsCache[k]) === Boolean(nextCompleted[k]));
    if (!unchanged) {
        lastCompletedPrereqsCache = nextCompleted;
    }
    return lastCompletedPrereqsCache;
}

const EMPTY_COMPLETED_PREREQS: Readonly<Record<string, boolean>> = {};

export function useSpoilerMediaContext(): {
    spoilerProtection: boolean;
    completedPrereqs: Readonly<Record<string, boolean>>;
} {
    const { spoilerProtection } = useFarmingPlannerPreferences();
    // Single lightweight reference subscription only when spoilerProtection is active
    useTrackerStore((s) => (spoilerProtection ? s.state.prereqs.completed : null));
    if (!spoilerProtection) {
        return { spoilerProtection: false, completedPrereqs: EMPTY_COMPLETED_PREREQS };
    }
    return {
        spoilerProtection: true,
        completedPrereqs: getDerivedCompletedPrereqsMemoized(),
    };
}
