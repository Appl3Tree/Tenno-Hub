import {
    fetchAcquisitionAssetJson,
    getActiveAcquisitionManifest,
    type ReadableAcquisitionManifest,
} from "./acquisitionAssetManifest";

export type ItemAcquisitionDispositionStatus =
    | "vaulted"
    | "retired"
    | "event-or-promo"
    | "market-cosmetic"
    | "achievement-title"
    | "recent-update"
    | "gameplay-unverified"
    | "inherent"
    | "auto-granted"
    | "quest-one-time"
    | "trade-only"
    | "entitlement"
    | "wrapper-redirect"
    | "unreleased"
    | "unresolved";

export type ItemAcquisitionDisposition = {
    status: ItemAcquisitionDispositionStatus;
    label: string;
    reason: string;
    wikiUrl: string;
    originalRoute?: string;
    changedIn?: string;
    redirectTargetId?: string;
    tradableNote?: string;
    evidenceLinks?: Array<{ label: string; url: string; locator?: string; revision?: string }>;
    threeSourceStatus?: { de: string; wiki: string; fandom: string };
};

export type DispositionsById = Record<string, ItemAcquisitionDisposition>;

type DispositionLoad = { promise: Promise<DispositionsById>; byId?: DispositionsById };
const loadsByVersion = new Map<string, DispositionLoad>();

export function alternateCatalogPrefixId(id: string): string | null {
    if (id.startsWith("items:")) return `mods:${id.slice("items:".length)}`;
    if (id.startsWith("mods:")) return `items:${id.slice("mods:".length)}`;
    return null;
}

export function seedLoadedItemAcquisitionDispositions(byId: DispositionsById): void {
    loadsByVersion.set(getActiveAcquisitionManifest().manifestVersion, {
        byId,
        promise: Promise.resolve(byId),
    });
}

export function loadItemAcquisitionDispositions(
    manifest: ReadableAcquisitionManifest = getActiveAcquisitionManifest(),
): Promise<DispositionsById> {
    const version = manifest.manifestVersion;
    const cached = loadsByVersion.get(version);
    if (cached) return cached.promise;

    const entry: DispositionLoad = {
        promise: fetchAcquisitionAssetJson("dispositions", undefined, manifest)
            .then((payload) => {
                if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
                    throw new Error("Acquisition dispositions snapshot has an invalid root.");
                }
                const record = payload as Record<string, unknown>;
                const schemaVersion = record.schemaVersion;
                const byCatalogId = record.byCatalogId;
                if (schemaVersion !== 1 || !byCatalogId || typeof byCatalogId !== "object" || Array.isArray(byCatalogId)) {
                    throw new Error("Acquisition dispositions snapshot has an unsupported schema.");
                }
                entry.byId = byCatalogId as DispositionsById;
                return entry.byId;
            })
            .catch((error: unknown) => {
                if (loadsByVersion.get(version) === entry) loadsByVersion.delete(version);
                throw error;
            }),
    };
    loadsByVersion.set(version, entry);
    return entry.promise;
}

export function getLoadedDispositionsMap(
    manifest: ReadableAcquisitionManifest = getActiveAcquisitionManifest(),
): DispositionsById | undefined {
    return loadsByVersion.get(manifest.manifestVersion)?.byId;
}

export function lookupDispositionInSnapshot(
    byId: DispositionsById,
    requestedId: string,
    canonicalId: string,
): ItemAcquisitionDisposition | null {
    const alt = alternateCatalogPrefixId(canonicalId);
    const altRequested = alternateCatalogPrefixId(requestedId);
    return byId[canonicalId]
        ?? byId[requestedId]
        ?? (alt ? byId[alt] : undefined)
        ?? (altRequested ? byId[altRequested] : undefined)
        ?? null;
}
