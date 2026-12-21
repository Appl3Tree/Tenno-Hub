import { FULL_CATALOG, type CatalogId, type CatalogSource } from "../catalog/loadFullCatalog";
import type { SearchDetailRef } from "./searchDetailHash";

const CATALOG_SOURCES: CatalogSource[] = ["items", "mods", "modsets", "rivens", "moddescriptions"];

export function getCatalogIdForPath(path: string): CatalogId | null {
    for (const source of CATALOG_SOURCES) {
        const catalogId = `${source}:${path}` as CatalogId;
        if (FULL_CATALOG.recordsById[catalogId]) return catalogId;
    }
    return null;
}

export function getSearchDetailRefForCatalogId(catalogId: CatalogId): SearchDetailRef | null {
    const rawId = String(catalogId);
    const colonIndex = rawId.indexOf(":");
    if (colonIndex < 0) return null;

    const prefix = rawId.slice(0, colonIndex);
    const path = rawId.slice(colonIndex + 1);
    const directRec = FULL_CATALOG.recordsById[catalogId];
    if (directRec) {
        if (directRec.categories.includes("Arcanes") || path.includes("/Upgrades/CosmeticEnhancers/")) {
            return { kind: "arcane", id: path };
        }
        if (
            prefix === "mods" ||
            prefix === "rivens" ||
            prefix === "modsets" ||
            directRec.categories.includes("Mods")
        ) {
            return { kind: "mod", id: path };
        }
        return { kind: "item", id: path };
    }

    const fallbackId = getCatalogIdForPath(path);
    const fallbackRec = fallbackId ? FULL_CATALOG.recordsById[fallbackId] : null;
    const category = fallbackRec?.categories?.[0] ?? "";
    if (category === "Mods") return { kind: "mod", id: path };
    if (category === "Arcanes") return { kind: "arcane", id: path };
    return { kind: "item", id: path };
}
