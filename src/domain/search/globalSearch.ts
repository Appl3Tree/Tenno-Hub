import { prepareCatalogSearchIndex, searchPreparedCatalogIndex } from "./catalogSearchIndex";
import { isAdversaryBlueprintWrapperId } from "../catalog/adversaryBlueprintWrappers";
import { getResourceRewardInventoryId } from "../catalog/resourceRewardRecords";
import { getStandaloneCatalogRedirect } from "../catalog/acquisitionEligibility";
import { isNonPlayableCatalogRecord, isRecordUnresolvedReleaseHold, resolveVerifiedTradability } from "../catalog/unreleasedCatalogRecords";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../items/internalFarmingRecord";
import { TIMED_BOOSTER_EFFECT_IDS } from "../items/timedBoosterEffects";
import { getInventoryMetaGeneration, getLoadedInventoryMeta, loadInventoryMeta } from "../catalog/inventoryMetaLoader";
import { FULL_CATALOG, type CatalogId, type CatalogSource } from "../catalog/loadFullCatalog";
import { getManualReleaseDateFallback, withManualReleaseDateFallback } from "../../catalog/items/manualReleaseDates";
import type { SearchDetailRef } from "./searchDetailHash";
import approvedItems from "../../data/_generated/farming-items.v1.auto.json";

export { buildSearchDetailHash, buildSearchDetailHref, parseSearchDetailHash } from "./searchDetailHash";
export type { SearchDetailRef } from "./searchDetailHash";

export type SearchEntityKind = "item" | "mod" | "arcane";

export type SearchEntityResult = SearchDetailRef & {
    name: string;
    subtitle: string;
    summary: string;
    keywords: string[];
};

export type SearchEntityRecord = Record<string, unknown> & {
    uniqueName?: string;
    name?: string;
    category?: string;
    compatName?: string;
    type?: string;
    description?: string;
    imageName?: string;
    wikiaThumbnail?: string;
    wikiaUrl?: string;
    rarity?: string;
    fusionLimit?: number;
    releaseDate?: string;
    tradable?: boolean;
    masteryReq?: number;
    modSet?: string;
    polarity?: string;
    marketCost?: number;
    ducats?: number;
    tags?: unknown;
    drops?: unknown;
    levelStats?: unknown;
    texture?: string;
    texture_new?: string;
};

const CATALOG_SOURCES: CatalogSource[] = ["items", "mods", "modsets", "rivens", "moddescriptions"];

function asStringList(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value
        .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
        .filter(Boolean);
}

function getEntityKind(entry: SearchEntityRecord): SearchEntityKind {
    if (entry.category === "Mods") return "mod";
    if (entry.category === "Arcanes") return "arcane";
    return "item";
}

const ALLOWED_UTILITY_UNLOCKER_PATHS = new Set<string>([
    "/Lotus/Types/Items/MiscItems/UtilityUnlocker",
    "/Lotus/Types/Recipes/Components/UtilityUnlockerBlueprint",
    "/Lotus/Types/Items/MiscItems/WeaponUtilityUnlocker",
    "/Lotus/Types/Recipes/Components/WeaponUtilityUnlockerBlueprint",
]);

function isNonPlayerInternalPath(path: string, displayName?: string | null, categories?: readonly string[]): boolean {
    if (path.startsWith("/Lotus/StoreItems/")) return true;
    if (/(?:debug|placeholder|testitem)/i.test(path)) return true;
    if (/utilityunlocker/i.test(path) && !ALLOWED_UTILITY_UNLOCKER_PATHS.has(path)) return true;
    if (/\/ZanukaPet[ABC]PowerSuit$/i.test(path)) return false;
    if (isNonPlayableCatalogRecord(path) || isRecordUnresolvedReleaseHold(path) || getStandaloneCatalogRedirect(path)) return true;
    const itemId = `items:${path}`;
    const record = FULL_CATALOG.recordsById[itemId as CatalogId];
    const effectiveCategories = categories ?? record?.categories ?? [];
    return isInternalFarmingRecord(itemId, displayName ?? record?.displayName)
        || isMissionLaunchDescriptor(itemId, effectiveCategories);
}

function duplicateVariant(path: string): string {
    const model = path.match(/ZanukaPet([ABC])PowerSuit$/i)?.[1]?.toUpperCase()
        ?? path.match(/ZanukaPetCompleteHead([ABC])Blueprint$/i)?.[1]?.toUpperCase()
        ?? path.match(/ZanukaPetPartHead([ABC])(?:Blueprint)?$/i)?.[1]?.toUpperCase();
    if (model) return `${({ A: "Dorma", B: "Bhaira", C: "Hec" } as Record<string, string>)[model] ?? model} Model`;
    const lower = path.toLowerCase();
    if (lower.includes("/pvp") || lower.includes("conclave")) return "Conclave";
    if (lower.includes("flawed") || lower.includes("beginner")) return "Flawed";
    if (lower.includes("/nemesis/")) return "Adversary";
    if (lower.includes("/railjack/") || lower.includes("crewship")) return "Railjack";
    if (lower.includes("/archwing/")) return "Archwing";
    if (lower.includes("/sentinels/") || lower.includes("/pets/") || lower.includes("kubrow") || lower.includes("kavat")) return "Companion";
    if (lower.includes("/recipes/") || lower.endsWith("blueprint")) return "Blueprint";
    if (lower.includes("/cosmetics/") || lower.includes("/skins/")) return "Cosmetic";
    return "Alternate Entry";
}

function buildSubtitle(entry: SearchEntityRecord, kind: SearchEntityKind): string {
    if (kind === "mod") {
        return [entry.compatName, entry.rarity, entry.type].filter((part): part is string => typeof part === "string" && part.trim().length > 0).join(" · ") || "Mod";
    }
    if (kind === "arcane") {
        return [entry.compatName, entry.rarity, entry.type].filter((part): part is string => typeof part === "string" && part.trim().length > 0).join(" · ") || "Arcane";
    }
    return [entry.category, entry.type].filter((part): part is string => typeof part === "string" && part.trim().length > 0).join(" · ") || "Item";
}

function buildSummary(entry: SearchEntityRecord, subtitle: string): string {
    const description = typeof entry.description === "string" ? entry.description.trim() : "";
    return description || subtitle;
}

function buildKeywords(entry: SearchEntityRecord): string[] {
    const keywords = [
        entry.category,
        entry.compatName,
        entry.type,
        entry.rarity,
        entry.modSet,
        ...asStringList(entry.tags),
    ];

    return Array.from(
        new Set(
            keywords
                .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
                .map((part) => part.trim()),
        ),
    );
}

let hydratedGeneration = -1;
let entityByKey = new Map<string, SearchEntityResult>();
let entityDataById = new Map<string, SearchEntityRecord>();
let searchOverlay: { revision: number; entities: SearchEntityResult[]; byKey: Map<string, SearchEntityResult> } | null = null;
let preparedSearch: ReturnType<typeof prepareCatalogSearchIndex> | undefined;

function ensureHydratedMeta(): void {
    const generation = getInventoryMetaGeneration();
    if (hydratedGeneration === generation) return;
    hydratedGeneration = generation;
    searchOverlay = null;
    preparedSearch = undefined;
    entityByKey = new Map<string, SearchEntityResult>();
    entityDataById = new Map<string, SearchEntityRecord>();

    const entries = getLoadedInventoryMeta() ?? [];

    const out: SearchEntityResult[] = [];
    const seen = new Set<string>();
    for (const rawEntry of entries as SearchEntityRecord[]) {
        const raw = withManualReleaseDateFallback(rawEntry);
        const id = typeof raw.uniqueName === "string" ? raw.uniqueName.trim() : "";
        const name = typeof raw.name === "string" ? raw.name.trim() : "";
        if (!id || !name || isNonPlayerInternalPath(id, name, typeof raw.category === "string" ? [raw.category] : undefined)) continue;

        if (!entityDataById.has(id)) entityDataById.set(id, raw);
        if (isAdversaryBlueprintWrapperId(id)) continue;

        const kind = getEntityKind(raw);
        const dedupeKey = `${kind}:${id}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        const subtitle = buildSubtitle(raw, kind);
        out.push({
            kind,
            id,
            name,
            subtitle,
            summary: buildSummary(raw, subtitle),
            keywords: buildKeywords(raw),
        });

        const components = raw.components;
        if (Array.isArray(components)) {
            for (const comp of components) {
                if (!comp || typeof comp !== "object" || Array.isArray(comp)) continue;
                const compRaw = comp as Record<string, unknown>;
                const compId = typeof compRaw.uniqueName === "string" ? compRaw.uniqueName.trim() : "";
                if (!compId || isAdversaryBlueprintWrapperId(compId) || isNonPlayableCatalogRecord(compId)
                    || isRecordUnresolvedReleaseHold(compId) || getStandaloneCatalogRedirect(compId)) continue;

                let compName = typeof compRaw.name === "string" ? compRaw.name.trim() : "";
                for (const source of CATALOG_SOURCES) {
                    const catalogId = `${source}:${compId}`;
                    const record = (FULL_CATALOG.recordsById as Record<string, { displayName?: string }>)[catalogId];
                    if (record?.displayName) {
                        compName = record.displayName;
                        break;
                    }
                }
                if (!compName) continue;

                const compKey = `item:${compId}`;
                if (seen.has(compKey)) continue;
                seen.add(compKey);

                const compSubtitle = `${name} Component`;
                out.push({
                    kind: "item",
                    id: compId,
                    name: compName,
                    subtitle: compSubtitle,
                    summary: compSubtitle,
                    keywords: [name, ...(typeof raw.category === "string" ? [raw.category] : [])],
                });
            }
        }
    }

    out.sort((a, b) => a.name.localeCompare(b.name));
    for (const entity of out) entityByKey.set(`${entity.kind}:${entity.id}`, entity);
}

export async function ensureGlobalSearchMeta(): Promise<boolean> {
    const loaded = await loadInventoryMeta();
    ensureHydratedMeta();
    return Boolean(loaded);
}

function getSearchEntities(): { entities: SearchEntityResult[]; byKey: Map<string, SearchEntityResult> } {
    ensureHydratedMeta();
    if (searchOverlay) return searchOverlay;
    const byKey = new Map(entityByKey);
    // The upstream search feed omits some player inventory resources. Include
    // displayable catalog items so exact resource searches can reach their methods.
    for (const catalogId of [...FULL_CATALOG.displayableInventoryItemIds, ...TIMED_BOOSTER_EFFECT_IDS]) {
        const record = FULL_CATALOG.recordsById[catalogId];
        if (!record) continue;
        if (getResourceRewardInventoryId(catalogId) || isAdversaryBlueprintWrapperId(catalogId)) continue;
        const path = record.path;
        if (isNonPlayerInternalPath(path, record.displayName, record.categories)) continue;
        if (!record.categories.includes("resource") && (["item", "mod", "arcane"] as const).some(kind => byKey.has(`${kind}:${path}`))) continue;
        const kind: SearchEntityKind = record.categories.includes("Arcanes") ? "arcane" : "item";
        const entity = getFallbackSearchEntity({ kind, id: path });
        if (entity) byKey.set(`${kind}:${path}`, entity);
    }
    for (const item of approvedItems) {
        const record = FULL_CATALOG.recordsById[item.catalogId as CatalogId];
        if (!record?.isDisplayable || !item.displayName) continue;
        if (isAdversaryBlueprintWrapperId(item.catalogId)) continue;
        const path = item.lotusPath;
        if (isNonPlayerInternalPath(path, record.displayName, record.categories)) continue;
        const existing = (["item", "mod", "arcane"] as const)
            .map((kind) => byKey.get(`${kind}:${path}`)).find(Boolean);
        const kind: SearchEntityKind = existing?.kind
            ?? (item.kind === "arcane" || record.categories.includes("Arcanes") ? "arcane" : item.catalogId.startsWith("mods:") ? "mod" : "item");
        const subtitle = existing?.subtitle ?? (record.categories.join(" · ") || item.kind);
        byKey.set(`${kind}:${path}`, {
            kind, id: path, name: record.displayName, subtitle,
            summary: existing?.summary ?? subtitle,
            keywords: [...new Set([...(existing?.keywords ?? []), ...record.categories, ...item.aliases])],
        });
    }
    const entities = [...byKey.values()].filter(entity => !getResourceRewardInventoryId(entity.id) && !isAdversaryBlueprintWrapperId(entity.id));
    const duplicateSubtitles = new Map<string, number>();
    for (const entity of entities) {
        const key = `${entity.kind}:${entity.name.normalize("NFKD").toLowerCase()}|${entity.subtitle}`;
        duplicateSubtitles.set(key, (duplicateSubtitles.get(key) ?? 0) + 1);
    }
    const finalEntities = entities.map((entity) => {
        const key = `${entity.kind}:${entity.name.normalize("NFKD").toLowerCase()}|${entity.subtitle}`;
        if ((duplicateSubtitles.get(key) ?? 0) < 2) return entity;
        const variant = duplicateVariant(entity.id);
        const subtitle = `${entity.subtitle} · ${variant}`;
        const updated: SearchEntityResult = {
            ...entity,
            subtitle,
            summary: entity.summary === entity.subtitle ? subtitle : entity.summary,
            keywords: entity.keywords.includes(variant) ? entity.keywords : [...entity.keywords, variant],
        };
        byKey.set(`${entity.kind}:${entity.id}`, updated);
        return updated;
    });
    searchOverlay = { revision: 0, entities: finalEntities, byKey };
    return searchOverlay;
}

function getCatalogRecordForPath(path: string) {
    const catalogId = getCatalogIdForPath(path);
    if (!catalogId) return null;
    return FULL_CATALOG.recordsById[catalogId] ?? null;
}

function getResultItemPathFromRaw(raw: Record<string, unknown>): string | null {
    const lotus = (raw.rawLotus ?? raw) as Record<string, unknown>;
    const data = lotus.data;
    if (!data || typeof data !== "object") return null;

    const resultItemType = (data as Record<string, unknown>).resultItemType;
    if (typeof resultItemType === "string" && resultItemType.trim()) return resultItemType.trim();

    const resultItem = (data as Record<string, unknown>).ResultItem;
    if (typeof resultItem === "string" && resultItem.startsWith("/Lotus/StoreItems/")) {
        return null;
    }
    if (typeof resultItem === "string" && resultItem.trim()) return resultItem.trim();

    return null;
}

function inferKindFromCatalogRecord(path: string): SearchEntityKind {
    const catalogRecord = getCatalogRecordForPath(path);
    const category = catalogRecord?.categories?.[0] ?? "";
    if (category === "Mods") return "mod";
    if (category === "Arcanes") return "arcane";
    return "item";
}

function getFallbackSearchEntity(ref: SearchDetailRef): SearchEntityResult | null {
    const catalogRecord = getCatalogRecordForPath(ref.id);
    if (!catalogRecord) return null;

    const raw = (catalogRecord.raw ?? {}) as Record<string, unknown>;
    const lotus = (raw.rawLotus ?? raw) as Record<string, unknown>;
    const wfcd = (raw.rawWfcd ?? raw) as Record<string, unknown>;
    const category = catalogRecord.categories[0] ?? (typeof wfcd.category === "string" ? wfcd.category : "Item");
    const type =
        typeof wfcd.type === "string" && wfcd.type.trim()
            ? wfcd.type
            : typeof lotus.tag === "string" && lotus.tag.trim()
                ? lotus.tag
                : typeof lotus.data === "object" && lotus.data && typeof (lotus.data as Record<string, unknown>).ProductCategory === "string"
                    ? String((lotus.data as Record<string, unknown>).ProductCategory)
                    : "";
    const subtitle = buildSubtitle({ category, type }, ref.kind);

    return {
        kind: ref.kind,
        id: ref.id,
        name: catalogRecord.displayName,
        subtitle,
        summary: subtitle,
        keywords: [category, type].filter((value): value is string => Boolean(value && value.trim())),
    };
}

function getFallbackSearchEntityData(ref: SearchDetailRef): SearchEntityRecord | null {
    const catalogRecord = getCatalogRecordForPath(ref.id);
    if (!catalogRecord) return null;

    const raw = (catalogRecord.raw ?? {}) as Record<string, unknown>;
    const lotus = (raw.rawLotus ?? raw) as Record<string, unknown>;
    const wfcd = (raw.rawWfcd ?? raw) as Record<string, unknown>;
    const category = catalogRecord.categories[0] ?? (typeof wfcd.category === "string" ? wfcd.category : "Item");
    const type =
        typeof wfcd.type === "string" && wfcd.type.trim()
            ? wfcd.type
            : typeof lotus.tag === "string" && lotus.tag.trim()
                ? lotus.tag
                : typeof lotus.data === "object" && lotus.data && typeof (lotus.data as Record<string, unknown>).ProductCategory === "string"
                    ? String((lotus.data as Record<string, unknown>).ProductCategory)
                    : undefined;
    const texture = typeof lotus.texture === "string" ? lotus.texture : undefined;
    const textureNew = typeof lotus.texture_new === "string" ? lotus.texture_new : undefined;
    const resultItemPath = getResultItemPathFromRaw(raw);
    ensureHydratedMeta();
    const resultItemData = resultItemPath ? entityDataById.get(resultItemPath) ?? null : null;
    const releaseDate =
        typeof wfcd.releaseDate === "string"
            ? wfcd.releaseDate
            : typeof lotus.releaseDate === "string"
                ? lotus.releaseDate
                : getManualReleaseDateFallback({
                    uniqueName: ref.id,
                    category,
                    type,
                    releaseDate: undefined,
                });
    const rawTradable =
        typeof wfcd.tradable === "boolean"
            ? wfcd.tradable
            : typeof lotus.tradable === "boolean"
                ? lotus.tradable
                : undefined;
    const tradable = typeof rawTradable === "boolean"
        ? (!isNonPlayableCatalogRecord(ref.id) && resolveVerifiedTradability(ref.id, rawTradable))
        : undefined;
    const masteryReq =
        typeof wfcd.masteryReq === "number"
            ? wfcd.masteryReq
            : typeof lotus.masteryReq === "number"
                ? lotus.masteryReq
                : undefined;
    const marketCost =
        typeof wfcd.marketCost === "number"
            ? wfcd.marketCost
            : typeof lotus.data === "object" && lotus.data && typeof (lotus.data as Record<string, unknown>).RegularPrice === "number"
                ? Number((lotus.data as Record<string, unknown>).RegularPrice)
                : undefined;

    return {
        uniqueName: ref.id,
        name: catalogRecord.displayName,
        category,
        type,
        description: typeof wfcd.description === "string" ? wfcd.description : undefined,
        imageName: typeof resultItemData?.imageName === "string" ? resultItemData.imageName : undefined,
        wikiaThumbnail: typeof resultItemData?.wikiaThumbnail === "string" ? resultItemData.wikiaThumbnail : undefined,
        releaseDate,
        tradable,
        masteryReq,
        marketCost,
        texture,
        texture_new: textureNew,
    };
}

/** Stable entries for the generated worker index. */
export function getCatalogSearchEntries(): SearchEntityResult[] {
    return getSearchEntities().entities;
}

export function searchCatalogEntities(query: string, limit = 10): SearchEntityResult[] {
    if (!query.trim()) return [];
    ensureHydratedMeta();
    preparedSearch ??= prepareCatalogSearchIndex(getCatalogSearchEntries());
    return searchPreparedCatalogIndex(preparedSearch, query, limit);
}

export function getSearchEntity(ref: SearchDetailRef, _loadedMeta?: readonly SearchEntityRecord[] | null): SearchEntityResult | null {
    void _loadedMeta;
    return getSearchEntities().byKey.get(`${ref.kind}:${ref.id}`) ?? getFallbackSearchEntity(ref);
}

export function getSearchEntityData(ref: SearchDetailRef, _loadedMeta?: readonly SearchEntityRecord[] | null): SearchEntityRecord | null {
    void _loadedMeta;
    ensureHydratedMeta();
    const entry = entityDataById.get(ref.id) ?? null;
    const resolved = !entry
        ? getFallbackSearchEntityData(ref)
        : (getEntityKind(entry) === ref.kind ? entry : getFallbackSearchEntityData(ref));
    if (!resolved) return null;
    if (typeof resolved.tradable === "boolean") {
        const verified = !isNonPlayableCatalogRecord(ref.id) && resolveVerifiedTradability(ref.id, resolved.tradable);
        if (verified !== resolved.tradable) return { ...resolved, tradable: verified };
    }
    return resolved;
}


export function getSearchEntityWikiUrl(entry: SearchEntityRecord | null, fallbackName?: string): string | null {
    if (entry && typeof entry.wikiaUrl === "string" && entry.wikiaUrl.trim()) return entry.wikiaUrl.trim();
    const name = fallbackName?.trim();
    if (!name) return null;
    return `https://wiki.warframe.com/w/${encodeURIComponent(name.replace(/\s+/g, "_"))}`;
}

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
    if (hydratedGeneration === getInventoryMetaGeneration() && entityDataById.size > 0) {
        const entry = entityDataById.get(path);
        if (entry) {
            return {
                kind: getEntityKind(entry),
                id: path,
            };
        }
    }
    const directRec = FULL_CATALOG.recordsById[catalogId];
    if (directRec) {
        if (directRec.categories.includes("Arcanes") || path.includes("/Upgrades/CosmeticEnhancers/")) {
            return { kind: "arcane", id: path };
        }
        if (prefix === "mods" || prefix === "rivens" || prefix === "modsets" || directRec.categories.includes("Mods")) {
            return { kind: "mod", id: path };
        }
        return { kind: "item", id: path };
    }

    return {
        kind: inferKindFromCatalogRecord(path),
        id: path,
    };
}
