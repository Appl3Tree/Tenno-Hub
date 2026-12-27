import ROUTE_SOURCE_INDEX_JSON from "../../data/_generated/acquisition-route-sources.v2.auto.json";
import offeringIdentities from "../../data/_generated/syndicate-offering-identities.auto.json";
import { evaluateCatalogRecordEligibility } from "../../domain/catalog/acquisitionEligibility";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { SYNDICATE_VENDOR_CATALOG } from "../../domain/catalog/syndicates/syndicateVendorCatalog";
import { normalizeSourceId } from "../../domain/ids/sourceIds";
import { canonicalizeVendorSourceId, SYNDICATE_SOURCE_IDS } from "../../domain/syndicates/vendorSourceCanonical";

export type ItemRow = { catalogId: string; name: string };

export function safeString(v: unknown): string {
    return typeof v === "string" ? v : String(v ?? "");
}

export function safeNormalizeSourceId(raw: string): string | null {
    try {
        return normalizeSourceId(raw);
    } catch {
        return null;
    }
}

export function itemNameKey(name: string): string {
    return String(name ?? "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

export function isLotusLikeText(s: string): boolean {
    const t = String(s ?? "").toLowerCase();
    return t.includes("/lotus/") || t.includes("lotus/");
}

/**
 * If multiple catalogIds share the same display name, keep a deterministic "best" row:
 * - Prefer non-Lotus-path looking ids/names
 * - Prefer shorter catalogId (more human-friendly internal ids tend to be shorter)
 * - Tie-break on catalogId lexicographically for stability
 */
export function pickBestRowForSameName(a: ItemRow, b: ItemRow): ItemRow {
    const aLotus = isLotusLikeText(a.catalogId) || isLotusLikeText(a.name);
    const bLotus = isLotusLikeText(b.catalogId) || isLotusLikeText(b.name);

    if (aLotus !== bLotus) return aLotus ? b : a;

    if (a.catalogId.length !== b.catalogId.length) return a.catalogId.length < b.catalogId.length ? a : b;

    return a.catalogId.localeCompare(b.catalogId) <= 0 ? a : b;
}

export function dedupeItemsByName(items: ItemRow[]): ItemRow[] {
    const byName = new Map<string, ItemRow>();

    for (const it of items) {
        const k = itemNameKey(it.name);
        if (!k) continue;

        const prev = byName.get(k);
        if (!prev) {
            byName.set(k, it);
            continue;
        }
        byName.set(k, pickBestRowForSameName(prev, it));
    }

    const out = [...byName.values()];
    out.sort((a, b) => a.name.localeCompare(b.name) || a.catalogId.localeCompare(b.catalogId));
    return out;
}

let cachedSourceToItemsIndex: Record<string, ItemRow[]> | null = null;

export function buildSourceToItemsIndex(): Record<string, ItemRow[]> {
    if (cachedSourceToItemsIndex) return cachedSourceToItemsIndex;
    const { byCatalogId, sourcePool, canonicalByCatalogId } = ROUTE_SOURCE_INDEX_JSON as {
        byCatalogId: Record<string, number[]>;
        sourcePool: string[];
        canonicalByCatalogId: Record<string, string>;
    };
    const idsBySource: Record<string, Set<string>> = Object.create(null);
    const sourceIds = sourcePool.map((id) => safeNormalizeSourceId(canonicalizeVendorSourceId(id)));
    for (const id in byCatalogId) {
        const catalogId = canonicalByCatalogId[id] ?? id;
        for (const poolIndex of byCatalogId[id]) {
            const source = sourceIds[poolIndex];
            if (source) (idsBySource[source] ??= new Set()).add(catalogId);
        }
    }
    for (const syndicate of SYNDICATE_VENDOR_CATALOG) {
        const source = SYNDICATE_SOURCE_IDS[syndicate.id];
        if (!source) continue;
        const normalized = normalizeSourceId(canonicalizeVendorSourceId(source));
        const vendors = syndicate.vendors?.length ? syndicate.vendors : [{ id: "main", offerings: syndicate.offerings ?? [] }];
        for (const vendor of vendors) for (const offering of vendor.offerings) {
            if (!offering.costs.length) continue;
            const id = offering.catalogId ?? (offeringIdentities as Record<string, string>)[`${syndicate.id}::${vendor.id}::${offering.name}`];
            if (id) (idsBySource[normalized] ??= new Set()).add(id);
        }
    }

    // Route buckets carry quantities/odds, not the identity join. Make each
    // source resolve names on first use so browsing never materializes the catalog.
    const out: Record<string, ItemRow[]> = Object.create(null);
    const resolved = new Map<string, ItemRow | null>();
    for (const source in idsBySource) {
        const ids = idsBySource[source];
        Object.defineProperty(out, source, {
            enumerable: true,
            configurable: true,
            get() {
                const rows: ItemRow[] = [];
                const seen = new Set<string>();
                for (const id of ids) {
                    let row = resolved.get(id);
                    if (row === undefined) {
                        const { canShowAcquisitionRoutes, canonicalId } = evaluateCatalogRecordEligibility(id);
                        const record = canShowAcquisitionRoutes ? FULL_CATALOG.recordsById[canonicalId as CatalogId] ?? FULL_CATALOG.recordsById[id as CatalogId] : undefined;
                        row = record ? { catalogId: record.id, name: record.displayName } : null;
                        resolved.set(id, row);
                    }
                    if (row && !seen.has(row.catalogId)) {
                        seen.add(row.catalogId);
                        rows.push(row);
                    }
                }
                rows.sort((a, b) => a.name.localeCompare(b.name) || a.catalogId.localeCompare(b.catalogId));
                Object.defineProperty(out, source, { value: rows });
                return rows;
            },
        });
    }

    cachedSourceToItemsIndex = out;
    return out;
}
