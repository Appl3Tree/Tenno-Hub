import metaRaw from "../../data/_generated/codex-index.v1.meta.json";
import { canonicalLithG12Id, LITH_G12_PAIRS } from "../items/lithG12Identity";
import type { Inventory } from "../types";

const DISPLAY_ALIAS_BY_ID: Readonly<Record<string, string>> = metaRaw.displayAliasById;

let aliasesByCanonical: Map<string, string[]> | undefined;

/** Catalog aliases retain their imported IDs while sharing one acquisition and stock identity. */
export function getCanonicalCatalogId(id: string): string {
    return canonicalLithG12Id(id) ?? (Object.hasOwn(DISPLAY_ALIAS_BY_ID, id) ? DISPLAY_ALIAS_BY_ID[id]! : id);
}

export function getCatalogIdentityIds(id: string): readonly string[] {
    const canonical = getCanonicalCatalogId(id);
    const relicPair = LITH_G12_PAIRS.find(pair => pair.primary === canonical);
    if (relicPair) return [relicPair.primary, relicPair.alternate];
    if (!aliasesByCanonical) {
        aliasesByCanonical = new Map();
        for (const [aliasId, targetId] of Object.entries(DISPLAY_ALIAS_BY_ID)) {
            const aliases = aliasesByCanonical.get(targetId) ?? [];
            aliases.push(aliasId);
            aliasesByCanonical.set(targetId, aliases);
        }
    }
    return [canonical, ...(aliasesByCanonical.get(canonical) ?? [])];
}

type StockInventory = (Partial<Pick<Inventory, "counts" | "quantitySources">> & { hasInventorySnapshot?: boolean }) | null | undefined;

/** A missing quantity in a sparse inventory is not an observed zero. */
export function getRecordedOwnedStock(id: string, inventory: StockInventory): number | null {
    if (!inventory) return null;
    const { counts, quantitySources, hasInventorySnapshot } = inventory;
    const identities = getCatalogIdentityIds(id);
    const relicPair = LITH_G12_PAIRS.some(({ primary }) => primary === identities[0]);
    let quantity = 0;
    let recorded = hasInventorySnapshot === true;
    for (const identity of identities) {
        if (counts && Object.hasOwn(counts, identity)) {
            const count = counts[identity]!;
            const copies = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
            quantity = relicPair ? quantity + copies : Math.max(quantity, copies);
            recorded = true;
        } else if (quantitySources && Object.hasOwn(quantitySources, identity)) {
            recorded = true;
        }
    }
    return recorded ? quantity : null;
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
