import { FULL_CATALOG, type CatalogId } from "../domain/catalog/loadFullCatalog";
import type { AlecaFrameCatalogMatch } from "./alecaFrameImport";

/** Resolve exact inventory paths used by both the import preview and local audits. */
export function exactAlecaFrameCatalogMatch(path: string, section: string): AlecaFrameCatalogMatch | null {
    if (section === "RawUpgrades" || section === "Upgrades") {
        const aliases: Record<string, string> = {
            "/Lotus/Upgrades/Mods/Fusers/LegendaryModFuser": "/Lotus/StoreItems/Upgrades/Mods/Fusers/LegendaryModFuser",
        };
        const alias = section === "RawUpgrades" ? aliases[path] : undefined;
        const itemId = "items:" + (alias ?? path);
        const item = FULL_CATALOG.recordsById[itemId as CatalogId];
        if (item?.categories.includes("Peely Pix") || (item && alias)) {
            return { catalogId: itemId, kind: "item", ...(section === "RawUpgrades" ? { rawUpgradeItem: true } : {}) };
        }
        const rivenId = "rivens:" + path;
        if (FULL_CATALOG.recordsById[rivenId as CatalogId]) return { catalogId: rivenId, kind: "riven" };
        const modId = "mods:" + path;
        const mod = FULL_CATALOG.recordsById[modId as CatalogId];
        if (!mod) return null;
        const raw = mod.raw && typeof mod.raw === "object" ? mod.raw as Record<string, unknown> : {};
        const type = String(raw.type ?? "").toLowerCase();
        const arcane = path.startsWith("/Lotus/Upgrades/CosmeticEnhancers/") || type.includes("arcane") ||
            mod.categories.some(category => category.toLowerCase().includes("arcane"));
        return { catalogId: modId, kind: arcane ? "arcane" : "mod" };
    }
    const itemId = "items:" + path;
    return FULL_CATALOG.recordsById[itemId as CatalogId] ? { catalogId: itemId, kind: "item" } : null;
}
