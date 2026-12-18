import { FULL_CATALOG } from "../catalog/loadFullCatalog";

const inventoryIds = new Set<string>(FULL_CATALOG.inventoryItemIds);

/** The item and mod catalogs can contain the same Lotus path. Prefer the mod identity. */
export function exactOfferingIdentity(name: string, allowedItems: ReadonlySet<string> = inventoryIds): string | undefined {
    const candidates = (FULL_CATALOG.nameIndex[name.trim().toLowerCase()] ?? [])
        .filter(id => id.startsWith("mods:") || allowedItems.has(id));
    const byPath = new Map<string, string>();
    for (const id of candidates) {
        const path = FULL_CATALOG.recordsById[id].path;
        const prior = byPath.get(path);
        if (!prior || id.startsWith("mods:")) byPath.set(path, id);
    }
    return byPath.size === 1 ? [...byPath.values()][0] : undefined;
}
