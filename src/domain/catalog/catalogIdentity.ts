import { canonicalLithG12Id, LITH_G12_PAIRS } from "../items/lithG12Identity";
import { FULL_CATALOG, type CatalogId } from "./loadFullCatalog";

let aliasesByCanonical: Map<string, string[]> | undefined;

/** Catalog aliases retain their imported IDs while sharing one acquisition and stock identity. */
export function getCanonicalCatalogId(id: string): string {
    return canonicalLithG12Id(id) ?? FULL_CATALOG.recordsById[id as CatalogId]?.displayAliasOf ?? id;
}

export function getCatalogIdentityIds(id: string): readonly string[] {
    const canonical = getCanonicalCatalogId(id);
    const relicPair = LITH_G12_PAIRS.find(pair => pair.primary === canonical);
    if (relicPair) return [relicPair.primary, relicPair.alternate];
    if (!aliasesByCanonical) {
        aliasesByCanonical = new Map();
        for (const record of Object.values(FULL_CATALOG.recordsById)) {
            if (!record.displayAliasOf) continue;
            const aliases = aliasesByCanonical.get(record.displayAliasOf) ?? [];
            aliases.push(record.id);
            aliasesByCanonical.set(record.displayAliasOf, aliases);
        }
    }
    return [canonical, ...(aliasesByCanonical.get(canonical) ?? [])];
}

/** Alias counts may describe the same stock. Use the largest recorded count. */
export function canonicalizeCatalogCounts(counts: Record<string, number> = {}): Record<string, number> {
    const result: Record<string, number> = {};
    for (const [id, count] of Object.entries(counts)) {
        const canonical = getCanonicalCatalogId(id);
        const isLithG12 = LITH_G12_PAIRS.some(pair => pair.primary === canonical);
        result[canonical] = isLithG12 ? (result[canonical] ?? 0) + count : Math.max(result[canonical] ?? 0, count);
    }
    return result;
}
