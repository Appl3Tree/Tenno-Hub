import { alternatePrefixCatalogId, resolveAcquisitionIdentity } from "../../catalog/items/itemAcquisition";
import { getCanonicalCatalogId } from "../catalog/catalogIdentity";
import { FULL_CATALOG, type CatalogId } from "../catalog/loadFullCatalog";
import { getActiveAcquisitionManifest } from "./acquisitionAssetManifest";
import {
    getLoadedDispositionsMap,
    loadItemAcquisitionDispositions,
    lookupDispositionInSnapshot,
    seedLoadedItemAcquisitionDispositions,
    type ItemAcquisitionDisposition,
    type ItemAcquisitionDispositionStatus,
} from "./acquisitionDispositionSnapshot";

export {
    loadItemAcquisitionDispositions,
    seedLoadedItemAcquisitionDispositions,
    type ItemAcquisitionDisposition,
    type ItemAcquisitionDispositionStatus,
};

export function getLoadedItemAcquisitionDisposition(catalogId: string): ItemAcquisitionDisposition | null {
    const identity = resolveAcquisitionIdentity(catalogId);
    if (!identity.canShowAcquisitionRoutes) return identity.authoritativeDisposition;

    const loaded = getLoadedDispositionsMap();
    return loaded ? lookupDispositionInSnapshot(loaded, catalogId.trim(), identity.catalogId) : null;
}

export async function getItemAcquisitionDisposition(catalogId: string, manifest = getActiveAcquisitionManifest()): Promise<ItemAcquisitionDisposition | null> {
    const identity = resolveAcquisitionIdentity(catalogId);
    if (!identity.canShowAcquisitionRoutes) return identity.authoritativeDisposition;

    return lookupDispositionInSnapshot(await loadItemAcquisitionDispositions(manifest), catalogId.trim(), identity.catalogId);
}

export function buildFallbackWikiUrl(catalogId: string): string {
    const canonical = getCanonicalCatalogId(catalogId);
    const alt = alternatePrefixCatalogId(canonical);
    const record = FULL_CATALOG.recordsById[canonical as CatalogId]
        ?? FULL_CATALOG.recordsById[catalogId as CatalogId]
        ?? (alt ? FULL_CATALOG.recordsById[alt as CatalogId] : undefined);
    const name = record?.displayName?.trim();
    if (!name) return "https://wiki.warframe.com/";
    return `https://wiki.warframe.com/w/${encodeURIComponent(name.replace(/\s+/g, "_"))}`;
}
