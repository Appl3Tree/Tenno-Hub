import { evaluateCatalogRecordEligibility, formatPlayerAuthoritativeDisposition } from "../../domain/catalog/acquisitionEligibility";
import type { RelicAvailabilityLabel } from "../../domain/catalog/relicAvailability";
import {
    fetchVerifiedAcquisitionAssetJson, getActiveAcquisitionManifest, resolveAcquisitionAssetUrl,
    type AcquisitionAssetReaderDescriptor, type ReadableAcquisitionManifest,
} from "../../domain/items/acquisitionAssetManifest";
import { loadVerifiedAcquisitionBucket, normalizeAcquisitionRouteVendorIds } from "../../domain/items/acquisitionBucketLoader";
import {
    ENDO_CURRENCY_ID, getAcquisitionCurrencyDetailRef, getAcquisitionCurrencyDisplayName, getCurrencyRewardRouteAvailability,
    loadEndoRewardRoutes,
} from "../../domain/items/acquisitionCurrencies";
import { loadItemAcquisitionDispositions, lookupDispositionInSnapshot } from "../../domain/items/acquisitionDispositionSnapshot";
import { acquisitionBucketForId, hashAcquisitionId } from "../../domain/items/acquisitionRouteBuckets";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import type { AcquisitionAvailability } from "../../domain/items/routeAvailabilityClassification";
import type { SearchDetailRef } from "../../domain/search/searchDetailHash";
import type { DossierAcquisitionMeta, DossierSummaryEntry } from "./dossierPrebuiltProjection";

type PackedSummary = Pick<DossierSummaryEntry, "kind" | "id" | "name"> & Partial<DossierSummaryEntry>;
const ITEM_REF_KINDS = ["item", "mod", "arcane"] as const;
type PackedItemRef = readonly [name: string, kind: 0 | 1 | 2, path?: string];

type DossierProjectionBucket = {
    schemaVersion: number;
    bucket: number;
    summaries: Record<string, PackedSummary>;
    acquisition: Record<string, DossierAcquisitionMeta>;
    itemRefs: Record<string, PackedItemRef>;
    sourceLabels: Record<string, string>;
    routeAvailability?: Record<string, AcquisitionAvailability>;
    vaultedRelicIds: string[];
    relicAvailability?: Record<string, RelicAvailabilityLabel>;
};

export function dossierBucketForPath(id: string, bucketCount: number): number {
    return hashAcquisitionId(id.slice(id.indexOf(":") + 1)) % bucketCount;
}


export function deriveAcquisitionSourceLabel(id: string): string | undefined {
    const relic = /^data:relic\/([a-z]+)\/([a-z]+\d+)$/.exec(id);
    if (relic) return `Relic: ${relic[1]!.charAt(0).toUpperCase()}${relic[1]!.slice(1)} ${relic[2]!.toUpperCase()}`;
    const enemy = /^data:(?:enemymod|enemyblueprint|avatarresource|additionalitembyavatar)\/([\w-]+)$/.exec(id);
    return enemy?.[1]?.split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

function b64ToHex(encoded: string): string {
    const raw = atob(encoded);
    let hex = "";
    for (let i = 0; i < raw.length; i++) hex += raw.charCodeAt(i).toString(16).padStart(2, "0");
    return hex;
}

type DossierAssetIndex<T> = {
    readonly length: number;
    at(bucket: number): T | undefined | Promise<T>;
};
type PackedDossierAsset = readonly [hashPrefix12: string, uncompressedSha256B64: string];

export function unpackProjectedDossierAssets(
    packed: DossierAssetIndex<PackedDossierAsset>,
    dir: string,
): DossierAssetIndex<AcquisitionAssetReaderDescriptor> {
    return {
        length: packed.length,
        async at(bucket) {
            const [hashPrefix12, digest] = (await packed.at(bucket))!;
            return {
                path: `${dir}/${String(bucket).padStart(3, "0")}.${hashPrefix12}.json.gz`,
                uncompressedSha256: b64ToHex(digest),
            };
        },
    };
}

function hydrateSummary(entry: PackedSummary): DossierSummaryEntry {
    return {
        kind: entry.kind,
        id: entry.id,
        catalogId: entry.catalogId ?? null,
        name: entry.name,
        subtitle: entry.subtitle ?? "",
        categories: entry.categories ?? [],
        masteryReq: entry.masteryReq ?? null,
        ducats: entry.ducats ?? null,
        rawTradable: entry.rawTradable ?? null,
        maxRank: entry.maxRank ?? 0,
        isOverLevel: entry.isOverLevel ?? false,
        isMasterable: entry.isMasterable ?? false,
        isPrime: entry.isPrime ?? false,
        staticPrimeStatus: entry.staticPrimeStatus ?? null,
        isBaroItem: entry.isBaroItem ?? false,
        isBuiltPrimeEquipmentPath: entry.isBuiltPrimeEquipmentPath ?? false,
        wikiUrl: entry.wikiUrl ?? null,
        hasHowToGet: entry.hasHowToGet ?? false,
        hasRelicRewards: entry.hasRelicRewards ?? false,
        hasCraftingTree: entry.hasCraftingTree ?? false,
        hasUsedIn: entry.hasUsedIn ?? false,
        hasRelationships: entry.hasRelationships ?? false,
        buildCredits: entry.buildCredits ?? null,
        buildTimeSeconds: entry.buildTimeSeconds ?? null,
        blueprintLinks: entry.blueprintLinks ?? [],
        archiveVariants: entry.archiveVariants ?? [],
        hasFallbackDrops: entry.hasFallbackDrops ?? false,
        ...(entry.thumbMedia ? { thumbMedia: entry.thumbMedia } : {}),
    };
}

export function getCurrencyDossierSummary(ref: SearchDetailRef): DossierSummaryEntry | null {
    const name = ref.kind === "item" ? getAcquisitionCurrencyDisplayName(ref.id) : undefined;
    if (!name) return null;
    const wikiTitle = ref.id.startsWith("currency:standing/") ? "Standing" : name.replaceAll(" ", "_");
    return hydrateSummary({
        kind: ref.kind, id: ref.id, catalogId: ref.id, name, subtitle: "Currency", categories: ["Currency"],
        wikiUrl: `https://wiki.warframe.com/w/${encodeURIComponent(wikiTitle)}`,
        hasHowToGet: ref.id === ENDO_CURRENCY_ID,
    });
}

function getPrefetchedDirectBucket(id: string, manifest: ReadableAcquisitionManifest) {
    // Verify early; the dossier still resolves the exact identity independently.
    const bootstrap = globalThis as typeof globalThis & { __wfEarlyAcquisitionFetch?: ReadonlyMap<string, unknown> };
    const early = bootstrap.__wfEarlyAcquisitionFetch;
    if (!early?.size) return undefined;
    const bucket = acquisitionBucketForId(id);
    const pending = resolveAcquisitionAssetUrl("bucket", bucket, manifest)
        .then(url => early.has(url) ? loadVerifiedAcquisitionBucket(bucket, manifest) : undefined);
    void pending.catch(() => undefined);
    return pending;
}

export function createProjectedDossierAssets(
    assets: DossierAssetIndex<AcquisitionAssetReaderDescriptor>,
    schemaVersion: number,
    manifestVersion: string,
    progressionLabels: Readonly<Record<string, string>>,
) {
    const loaded = new Map<number, DossierProjectionBucket>();
    const pending = new Map<number, Promise<DossierProjectionBucket>>();
    const knownItemRefs = new Map<string, PackedItemRef>();
    const knownSourceLabels: Record<string, string> = Object.create(null);
    const verifiedRouteAvailability = new WeakMap<AcquisitionRoute, AcquisitionAvailability>();
    const vaultedRelicIds = new Set<string>();
    const knownRelicAvailability: Record<string, RelicAvailabilityLabel> = Object.create(null);

    function loadBucket(bucket: number, version = getActiveAcquisitionManifest().manifestVersion): Promise<DossierProjectionBucket> {
        if (version !== manifestVersion) return Promise.reject(new Error("Dossier metadata does not match this build's acquisition manifest."));
        const cached = loaded.get(bucket);
        if (cached) return Promise.resolve(cached);
        const inFlight = pending.get(bucket);
        if (inFlight) return inFlight;
        const promise = Promise.resolve(assets.at(bucket))
            .then(asset => fetchVerifiedAcquisitionAssetJson(asset!, "dossier"))
            .then(doc => {
                if (!doc || typeof doc !== "object" || !("schemaVersion" in doc) || doc.schemaVersion !== schemaVersion
                    || !("bucket" in doc) || doc.bucket !== bucket || !("summaries" in doc) || !("acquisition" in doc)
                    || !("itemRefs" in doc) || !("sourceLabels" in doc) || !("vaultedRelicIds" in doc) || !Array.isArray(doc.vaultedRelicIds)) {
                    throw new Error("Unsupported dossier metadata.");
                }
                const raw = doc as DossierProjectionBucket;
                for (const id in raw.itemRefs) knownItemRefs.set(id, raw.itemRefs[id]!);
                Object.assign(knownSourceLabels, raw.sourceLabels);
                for (const id of raw.vaultedRelicIds) vaultedRelicIds.add(id);
                if (raw.relicAvailability) Object.assign(knownRelicAvailability, raw.relicAvailability);
                loaded.set(bucket, raw);
                return raw;
            }).finally(() => pending.delete(bucket));
        pending.set(bucket, promise);
        return promise;
    }

    const bucketCount = assets.length;
    const summaryCache = new Map<string, DossierSummaryEntry>();
    function readSummary(doc: DossierProjectionBucket, key: string): DossierSummaryEntry | null {
        const cached = summaryCache.get(key);
        if (cached) return cached;
        const entry = doc.summaries[key];
        if (!entry) return null;
        const hydrated = hydrateSummary(entry);
        summaryCache.set(key, hydrated);
        return hydrated;
    }

    function loadAcquisitionMeta(id: string, manifestVersion?: string): Promise<DossierAcquisitionMeta | undefined> {
        return loadBucket(dossierBucketForPath(id, bucketCount), manifestVersion).then(doc => doc.acquisition[id]);
    }

    return {
        classifyDossierRouteAvailability: (route: AcquisitionRoute): AcquisitionAvailability =>
            getCurrencyRewardRouteAvailability(route) ?? verifiedRouteAvailability.get(route) ?? "unknown",
        getAcquisitionSourceDisplayLabel: (id: string) => knownSourceLabels[id] ?? deriveAcquisitionSourceLabel(id),
        getAcquisitionProgressionLabel: (id: string) => progressionLabels[id],
        getAcquisitionItemDisplayName: (id: string) => getAcquisitionCurrencyDisplayName(id) ?? knownItemRefs.get(id)?.[0],
        getAcquisitionItemDetailRef(id: string): SearchDetailRef | null {
            const currency = getAcquisitionCurrencyDetailRef(id);
            if (currency) return currency;
            const known = knownItemRefs.get(id);
            return known ? { kind: ITEM_REF_KINDS[known[1]], id: known[2] ?? id.slice(id.indexOf(":") + 1) } : null;
        },
        isDossierVaultedRelic: (id: string) => vaultedRelicIds.has(id),
        getDossierRelicAvailabilityLabel: (id: string): RelicAvailabilityLabel | undefined =>
            knownRelicAvailability[id] ?? (vaultedRelicIds.has(id) ? "Vaulted" : undefined),
        getLoadedDossierSummary(ref: SearchDetailRef): DossierSummaryEntry | null | undefined {
            if (getActiveAcquisitionManifest().manifestVersion !== manifestVersion) return undefined;
            const doc = loaded.get(dossierBucketForPath(ref.id, bucketCount));
            return doc ? readSummary(doc, `${ref.kind}:${ref.id}`) ?? getCurrencyDossierSummary(ref) : undefined;
        },
        loadDossierSummary(ref: SearchDetailRef): Promise<DossierSummaryEntry | null> {
            return loadBucket(dossierBucketForPath(ref.id, bucketCount))
                .then(doc => readSummary(doc, `${ref.kind}:${ref.id}`) ?? getCurrencyDossierSummary(ref));
        },
        async loadDossierRoutes(id: string, manifest: ReadableAcquisitionManifest) {
            const exact = evaluateCatalogRecordEligibility(id);
            if (!exact.canShowAcquisitionRoutes) return [];
            if (exact.canonicalId === ENDO_CURRENCY_ID) {
                if (manifest.manifestVersion !== manifestVersion) throw new Error("Dossier metadata does not match this build's acquisition manifest.");
                return loadEndoRewardRoutes(manifest);
            }
            const dossier = loadBucket(dossierBucketForPath(exact.canonicalId, bucketCount), manifest.manifestVersion);
            const earlyBucket = manifest.manifestVersion === manifestVersion ? getPrefetchedDirectBucket(exact.canonicalId, manifest) : undefined;
            const doc = await dossier;
            const meta = doc.acquisition[exact.canonicalId];
            if (!meta || (meta.routeCatalogId !== exact.canonicalId && !evaluateCatalogRecordEligibility(meta.routeCatalogId).canShowAcquisitionRoutes)) return [];
            const bucket = meta.hasBucketRoutes
                ? (meta.routeCatalogId === exact.canonicalId ? await earlyBucket : undefined)
                    ?? await loadVerifiedAcquisitionBucket(acquisitionBucketForId(meta.routeCatalogId), manifest)
                : null;
            const routes: AcquisitionRoute[] = [];
            for (const rows of [bucket?.get(meta.routeCatalogId), meta.vendorRoutes]) {
                if (!rows) continue;
                for (const row of rows) {
                    const route = normalizeAcquisitionRouteVendorIds(row);
                    // Only rows loaded against this projection can use its permanent-by-omission encoding.
                    if (doc.routeAvailability) verifiedRouteAvailability.set(route, doc.routeAvailability[route.id] ?? "permanent");
                    routes.push(route);
                }
            }
            return routes;
        },
        async loadDossierRecipes(id: string) {
            return (await loadAcquisitionMeta(id))?.recipes ?? [];
        },
        async loadDossierDisposition(id: string, manifest: ReadableAcquisitionManifest) {
            const exact = evaluateCatalogRecordEligibility(id);
            if (!exact.canShowAcquisitionRoutes) return formatPlayerAuthoritativeDisposition(exact);
            const meta = await loadAcquisitionMeta(exact.canonicalId, manifest.manifestVersion);
            if (meta && meta.routeCatalogId !== exact.canonicalId) {
                const route = evaluateCatalogRecordEligibility(meta.routeCatalogId);
                if (!route.canShowAcquisitionRoutes) return formatPlayerAuthoritativeDisposition(route);
            }
            return lookupDispositionInSnapshot(await loadItemAcquisitionDispositions(manifest), id.trim(), exact.canonicalId);
        },
    };
}
