// ===== FILE: src/domain/catalog/loadFullCatalog.ts =====
// src/domain/catalog/loadFullCatalog.ts

import wfcdItemsJson from "../../data/_generated/wfcd-items.byCatalogId.auto.json";
import lotusItemsJson from "../../data/_generated/items-lean.auto.json";
import publicExportItemsJson from "../../data/_generated/public-export-items.auto.json";
import publicExportUpgradesJson from "../../data/_generated/public-export-mods.auto.json";
import legacyUpgradesJson from "../../data/_generated/legacy-upgrades.auto.json";
import farmingItemOverrides from "../../data/_generated/farming-item-overrides.v1.auto.json";

import modsJson from "../../data/_generated/mods-lean.auto.json";

// External raw sources replacing former src/data/ files
import WARFRAMES_RAW from "../../../external/warframe-items/raw/Warframes.json";
import PRIMARY_RAW from "../../../external/warframe-items/raw/Primary.json";
import SECONDARY_RAW from "../../../external/warframe-items/raw/Secondary.json";
import MELEE_RAW from "../../../external/warframe-items/raw/Melee.json";
import ARCHWING_RAW from "../../../external/warframe-items/raw/Archwing.json";
import ARCH_GUN_RAW from "../../../external/warframe-items/raw/Arch-Gun.json";
import ARCH_MELEE_RAW from "../../../external/warframe-items/raw/Arch-Melee.json";
import SENTINELS_RAW from "../../../external/warframe-items/raw/Sentinels.json";
import SENTINEL_WEAPONS_RAW from "../../../external/warframe-items/raw/SentinelWeapons.json";
import PETS_RAW from "../../../external/warframe-items/raw/Pets.json";
import RESOURCES_RAW from "../../../external/warframe-items/raw/Resources.json";
import MISC_RAW from "../../../external/warframe-items/raw/Misc.json";
import GEAR_RAW from "../../../external/warframe-items/raw/Gear.json";
import RAILJACK_RAW from "../../../external/warframe-items/raw/Railjack.json";
import MODS_EXT_RAW from "../../../external/warframe-items/raw/Mods.json";
import ARCANES_RAW from "../../../external/warframe-items/raw/Arcanes.json";

export type CatalogSource =
    | "items"
    | "mods"
    | "modsets"
    | "rivens"
    | "moddescriptions";

export type CatalogId = `${CatalogSource}:${string}`;

export interface CatalogRecordBase {
    id: CatalogId;
    source: CatalogSource;
    path: string;
    displayName: string;
    isDisplayable: boolean;
    isInventoryItem?: boolean;
    categories: string[];
    raw: unknown;
}

export interface FullCatalog {
    recordsById: Record<CatalogId, CatalogRecordBase>;

    idsBySource: Record<CatalogSource, CatalogId[]>;
    displayableIdsBySource: Record<CatalogSource, CatalogId[]>;

    itemIds: CatalogId[];
    inventoryItemIds: CatalogId[];

    displayableItemIds: CatalogId[];
    displayableInventoryItemIds: CatalogId[];

    nameIndex: Record<string, CatalogId[]>;
    categoryIndex: Record<string, CatalogId[]>;

    stats: {
        countsBySource: Record<CatalogSource, number>;
        displayableCountsBySource: Record<CatalogSource, number>;
        missingNameBySource: Record<CatalogSource, number>;
        totalCount: number;
        totalDisplayableCount: number;

        inventoryAllowCount: number;
        inventoryItemCount: number;
        displayableInventoryItemCount: number;
    };
}

const CATALOG_SOURCES: CatalogSource[] = ["items", "mods", "modsets", "rivens", "moddescriptions"];

/** Rebuild all derived catalog indexes after a validated maintainer item patch. */
export function rebuildFullCatalogFromRecords(input: Record<string, unknown>): FullCatalog {
    const recordsById: Record<CatalogId, CatalogRecordBase> = {} as Record<CatalogId, CatalogRecordBase>;
    const idsBySource: Record<CatalogSource, CatalogId[]> = {
        items: [], mods: [], modsets: [], rivens: [], moddescriptions: [],
    };
    const displayableIdsBySource: Record<CatalogSource, CatalogId[]> = {
        items: [], mods: [], modsets: [], rivens: [], moddescriptions: [],
    };
    const nameIndex: Record<string, CatalogId[]> = {};
    const categoryIndex: Record<string, CatalogId[]> = {};
    const missingNameBySource: Record<CatalogSource, number> = {
        items: 0, mods: 0, modsets: 0, rivens: 0, moddescriptions: 0,
    };

    for (const [key, value] of Object.entries(input)) {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new Error(`Maintainer catalog override ${key} must be a catalog record.`);
        }
        const record = value as CatalogRecordBase;
        if (record.id !== key || !CATALOG_SOURCES.includes(record.source) || record.path !== key.slice(key.indexOf(":") + 1)) {
            throw new Error(`Maintainer catalog override ${key} has inconsistent id, source, or path fields.`);
        }
        if (key !== `${record.source}:${record.path}`
            || typeof record.displayName !== "string"
            || typeof record.isDisplayable !== "boolean"
            || !Array.isArray(record.categories)
            || !record.categories.every((category) => typeof category === "string")
            || record.isDisplayable !== (record.displayName !== record.path)
            || (record.source === "items" && typeof record.isInventoryItem !== "boolean")) {
            throw new Error(`Maintainer catalog override ${key} has an invalid catalog record shape.`);
        }
        recordsById[key as CatalogId] = record;
    }

    for (const record of Object.values(recordsById)) {
        const { id, source, displayName, categories } = record;
        idsBySource[source].push(id);
        if (record.isDisplayable) displayableIdsBySource[source].push(id);
        else missingNameBySource[source] += 1;
        if (displayName.trim()) pushIndex(nameIndex, normalizeName(displayName), id);
        for (const category of categories) {
            if (typeof category === "string" && category.trim()) pushIndex(categoryIndex, category, id);
        }
    }
    for (const source of CATALOG_SOURCES) {
        idsBySource[source].sort((a, b) => recordsById[a].displayName.localeCompare(recordsById[b].displayName));
        displayableIdsBySource[source].sort((a, b) => recordsById[a].displayName.localeCompare(recordsById[b].displayName));
    }

    const itemIds = idsBySource.items.slice();
    const inventoryItemIds = itemIds.filter((id) => recordsById[id].isInventoryItem === true);
    const displayableItemIds = displayableIdsBySource.items.slice();
    const displayableInventoryItemIds = displayableItemIds.filter((id) => recordsById[id].isInventoryItem === true);
    const countsBySource = Object.fromEntries(CATALOG_SOURCES.map((source) => [source, idsBySource[source].length])) as Record<CatalogSource, number>;
    const displayableCountsBySource = Object.fromEntries(CATALOG_SOURCES.map((source) => [source, displayableIdsBySource[source].length])) as Record<CatalogSource, number>;
    const totalCount = Object.values(countsBySource).reduce((total, count) => total + count, 0);
    const totalDisplayableCount = Object.values(displayableCountsBySource).reduce((total, count) => total + count, 0);

    return {
        recordsById,
        idsBySource,
        displayableIdsBySource,
        itemIds,
        inventoryItemIds,
        displayableItemIds,
        displayableInventoryItemIds,
        nameIndex,
        categoryIndex,
        stats: {
            countsBySource,
            displayableCountsBySource,
            missingNameBySource,
            totalCount,
            totalDisplayableCount,
            inventoryAllowCount: inventoryItemIds.length,
            inventoryItemCount: inventoryItemIds.length,
            displayableInventoryItemCount: displayableInventoryItemIds.length,
        },
    };
}

// ---------------------------------------------------------------------------
// Adapters: build path-keyed maps from external WFCD arrays
// ---------------------------------------------------------------------------

/** Build the wfdata-shaped object from external category files (replaces wfdata.json). */
function buildWfdataFromExternal(): any {
    return {
        warframes:     { items: WARFRAMES_RAW },
        primary:       { items: PRIMARY_RAW },
        secondary:     { items: SECONDARY_RAW },
        melee:         { items: MELEE_RAW },
        archwing:      { items: [...(ARCHWING_RAW as any[]), ...(ARCH_GUN_RAW as any[]), ...(ARCH_MELEE_RAW as any[])] },
        companions:    { items: [...(SENTINELS_RAW as any[]), ...(SENTINEL_WEAPONS_RAW as any[]), ...(PETS_RAW as any[])] },
        resources:     { items: RESOURCES_RAW },
        miscellaneous: { items: [...(MISC_RAW as any[]), ...(GEAR_RAW as any[])] },
        items:         { items: RAILJACK_RAW },
    };
}

/** Convert WFCD Mods.json array → path-keyed object for set bonus mods (replaces modsets.json). */
function buildModsetsFromExternal(): Record<string, any> {
    const setBonusPaths = new Set(
        (MODS_EXT_RAW as any[]).map((m: any) => m.modSet).filter(Boolean)
    );
    const out: Record<string, any> = {};
    for (const m of MODS_EXT_RAW as any[]) {
        if (!m.uniqueName || !setBonusPaths.has(m.uniqueName)) continue;
        out[m.uniqueName] = { name: m.name, category: m.category, ...m };
    }
    return out;
}

/** Convert external All.json array → path-keyed object for riven mods (replaces rivens.json). */
function buildRivensFromExternal(): Record<string, any> {
    const out: Record<string, any> = {};
    for (const item of MODS_EXT_RAW as any[]) {
        if (!item.uniqueName || !String(item.uniqueName).includes("/Randomized/")) continue;
        out[item.uniqueName] = { name: item.name, category: item.category, ...item };
    }
    return out;
}

// ---------------------------------------------------------------------------

function parseJsonMap(source: string, raw: unknown): Record<string, any> {
    try {
        const parsed =
            typeof raw === "string"
                ? (JSON.parse(raw) as unknown)
                : raw;

        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("Root must be an object map.");
        }

        return parsed as Record<string, any>;
    } catch (e: any) {
        const msg =
            typeof e?.message === "string"
                ? e.message
                : String(e);

        throw new Error(`Failed to parse ${source}.json: ${msg}`);
    }
}

function toCatalogId(source: CatalogSource, pathKey: string): CatalogId {
    return `${source}:${pathKey}`;
}

function normalizeName(name: string): string {
    return name.trim().toLowerCase();
}

function safeString(v: unknown): string | null {
    return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}

function sanitizeDisplayName(name: string): string {
    let out = String(name ?? "").trim();
    if (!out) return out;

    out = out.replace(/^<[^>]+>\s*/g, "");
    out = out.replace(/<[^>]+>/g, "");
    out = out.replace(/"([^"]+)"/g, "$1");
    out = out.replace(/\s+/g, " ").trim();
    out = out.replace(/\bVhs\b/g, "VHS");
    out = out.replace(/\bOf\b/g, "of");
    out = out.replace(/\bOn\b/g, "on");

    return out;
}

function getDisplayName(pathKey: string, rec: any): string {
    if (pathKey === "/Lotus/StoreItems/Upgrades/Mods/Fusers/LegendaryModFuser") {
        return "Legendary Core";
    }
    const n = safeString(rec?.name);
    return n ? sanitizeDisplayName(n) : pathKey;
}

function uniqueStable(list: string[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const x of list) {
        if (!x || typeof x !== "string") continue;
        const v = x.trim();
        if (!v) continue;
        if (seen.has(v)) continue;
        seen.add(v);
        out.push(v);
    }
    return out;
}

function getCategoriesFromWfcdLike(rec: any): string[] {
    const out: string[] = [];

    const single = safeString(rec?.category);
    if (single) out.push(single);

    const c = rec?.categories;
    if (Array.isArray(c)) {
        for (const x of c) {
            if (typeof x === "string" && x.trim()) out.push(x.trim());
        }
    }

    return uniqueStable(out);
}

function getCategoriesFromLotusItem(rec: any): string[] {
    const out: string[] = [];
    const c = rec?.categories;

    if (Array.isArray(c)) {
        for (const x of c) {
            if (typeof x === "string" && x.trim()) out.push(x.trim());
        }
    }

    return uniqueStable(out);
}

function pushIndex(
    index: Record<string, CatalogId[]>,
    key: string,
    id: CatalogId
): void {
    if (!index[key]) index[key] = [];
    index[key].push(id);
}

type FoundryOverrides = {
    // Direct path -> preferred label (for components and explicit blueprint components)
    byPath: Record<string, string>;

    // resultItemType -> preferred label for the *result item* (used to name recipe blueprints)
    byResultItemType: Record<string, string>;
};

function flattenFoundryItems(wfdata: any): any[] {
    if (!wfdata || typeof wfdata !== "object") return [];

    const buckets = [
        wfdata?.warframes?.items,
        wfdata?.primary?.items,
        wfdata?.secondary?.items,
        wfdata?.melee?.items,
        wfdata?.archwing?.items,
        wfdata?.companions?.items,
        wfdata?.resources?.items,
        wfdata?.miscellaneous?.items,
        wfdata?.items?.items
    ];

    const out: any[] = [];
    for (const b of buckets) {
        if (!Array.isArray(b)) continue;
        for (const it of b) out.push(it);
    }
    return out;
}

const GENERIC_COMPONENT_SLOT_NAMES = new Set<string>([
    "barrel",
    "receiver",
    "stock",
    "chassis",
    "neuroptics",
    "systems",
    "harness",
    "wings",
    "blade",
    "hilt",
    "gauntlet",
    "handle",
    "grip",
    "string",
    "upper limb",
    "lower limb",
    "link",
    "disc",
    "core",
    "cerebrum",
    "carapace",
    "head",
    "blueprint"
]);

function buildFoundryOverrides(
    wfdataRaw: any,
    wfcdItemsByPath: Record<string, { name?: unknown }>,
    lotusItemsByPath: Record<string, { name?: unknown }>
): FoundryOverrides {
    const byPath: Record<string, string> = {};
    const byResultItemType: Record<string, string> = {};

    const items = flattenFoundryItems(wfdataRaw);

    for (const it of items) {
        const itemName = safeString(it?.name);
        if (!itemName) continue;

        const comps = it?.components;
        if (!Array.isArray(comps) || comps.length === 0) continue;

        for (const c of comps) {
            const path = safeString(c?.uniqueName);
            if (!path) continue;
            // WFCD's category files now keep recipe component references
            // lightweight. Resolve their slot name through Components.json
            // before generating the item-specific display label.
            const slotName = safeString(c?.name) ?? safeString(wfcdItemsByPath[path]?.name);
            if (!slotName) continue;

            const slotNorm = slotName.trim().toLowerCase();

            const baseLabel =
                slotNorm === "blueprint"
                    ? `${itemName} Blueprint`
                    : GENERIC_COMPONENT_SLOT_NAMES.has(slotNorm)
                        ? `${itemName} ${slotName}`
                        : slotName;

            byPath[path] = baseLabel;
            byResultItemType[path] = baseLabel;
        }
    }

    for (const [recipePath, recipe] of Object.entries(lotusItemsByPath)) {
        if (!isRecipeItem(recipe)) continue;
        const resultPath = getResultItemType(recipe);
        if (!resultPath || resultPath === recipePath) continue;
        const resultLabel = byPath[resultPath]
            ?? safeString(wfcdItemsByPath[resultPath]?.name)
            ?? safeString(lotusItemsByPath[resultPath]?.name);
        if (resultLabel) byPath[recipePath] = /\bblueprint$/i.test(resultLabel) ? resultLabel : `${resultLabel} Blueprint`;
    }

    return { byPath, byResultItemType };
}

function isRecipeItem(rec: any): boolean {
    const parent = safeString(rec?.parent) ?? "";
    if (parent === "/Lotus/Types/Game/RecipeItem") return true;

    const pc = safeString(rec?.data?.ProductCategory);
    if (pc === "Recipes") return true;

    return false;
}

function getResultItemType(rec: any): string | null {
    const a = safeString(rec?.data?.resultItemType);
    if (a) return a;

    const b = safeString(rec?.data?.ResultItem);
    if (b) return b;

    return null;
}

function applyFoundryOverrideName(
    pathKey: string,
    wfcdRec: any | null,
    lotusRec: any | null,
    ov: FoundryOverrides
): string | null {
    // 1) Direct path match
    const direct = ov.byPath[pathKey];
    if (direct) {
        const srcName =
            safeString(wfcdRec?.name) ??
            safeString(lotusRec?.name) ??
            null;

        if (!srcName) return direct;

        const srcHasBlueprint = /\bblueprint\b/i.test(srcName);
        const directHasBlueprint = /\bblueprint\b/i.test(direct);

        if (srcHasBlueprint && !directHasBlueprint) {
            return `${direct} Blueprint`;
        }

        return direct;
    }

    // 2) Recipe items: name as "<ResultLabel> Blueprint" when safe
    const merged = lotusRec ?? wfcdRec;
    if (merged && isRecipeItem(merged)) {
        const r = getResultItemType(merged);
        if (r && r !== pathKey) {
            const resultLabel = ov.byResultItemType[r];
            if (resultLabel) {
                return /\bblueprint$/i.test(resultLabel) ? resultLabel : `${resultLabel} Blueprint`;
            }
        }
    }

    return null;
}

function mergeItemRecord(
    pathKey: string,
    wfcdRec: any | null,
    lotusRec: any | null,
    ov: FoundryOverrides
): any {
    const overrideName = applyFoundryOverrideName(pathKey, wfcdRec, lotusRec, ov);

    const name =
        overrideName ??
        safeString(wfcdRec?.name) ??
        safeString(lotusRec?.name) ??
        pathKey;

    const wfcdCats = wfcdRec ? getCategoriesFromWfcdLike(wfcdRec) : [];
    const lotusCats = lotusRec ? getCategoriesFromLotusItem(lotusRec) : [];
    const categories = uniqueStable([...wfcdCats, ...lotusCats]);

    const category =
        safeString(wfcdRec?.category) ??
        (categories.length > 0 ? categories[0] : null);

    const type =
        safeString(wfcdRec?.type) ??
        safeString(lotusRec?.storeItemType) ??
        safeString(lotusRec?.data?.type) ??
        safeString(lotusRec?.tag) ??
        null;

    return {
        name,
        category,
        categories,
        type,
        rawWfcd: wfcdRec ?? null,
        rawLotus: lotusRec ?? null,

        path: pathKey,
        parent: lotusRec?.parent ?? wfcdRec?.parent ?? null,
        data: lotusRec?.data ?? wfcdRec?.data ?? null
    };
}

function buildInventoryAllowSetFromWfdata(wfdataRaw: any): Set<string> {
    const allow = new Set<string>();
    const items = flattenFoundryItems(wfdataRaw);

    for (const it of items) {
        const u = safeString(it?.uniqueName);
        if (u) allow.add(u);

        const comps = it?.components;
        if (Array.isArray(comps)) {
            for (const c of comps) {
                const cu = safeString(c?.uniqueName);
                if (cu) allow.add(cu);
            }
        }
    }

    return allow;
}

function extendAllowWithRecipesProducingAllowed(
    allow: Set<string>,
    lotusItemsByPath: Record<string, any>
): Set<string> {
    const out = new Set<string>(allow);

    for (const [pathKey, rec] of Object.entries(lotusItemsByPath)) {
        if (!rec) continue;
        if (!isRecipeItem(rec)) continue;

        const r = getResultItemType(rec);
        if (!r) continue;

        if (allow.has(r)) {
            out.add(pathKey);
        }
    }

    return out;
}

export function buildFullCatalog(): FullCatalog {
    const wfcdMapRaw = parseJsonMap("_generated/wfcd-items.byCatalogId.auto", wfcdItemsJson);

    const wfcdItemsByPath: Record<string, any> = {};
    for (const [cid, rec] of Object.entries(wfcdMapRaw)) {
        const k = String(cid);
        if (!k.startsWith("items:")) continue;
        const pathKey = k.slice("items:".length);
        wfcdItemsByPath[pathKey] = rec;
    }

    const lotusItemsByPath = parseJsonMap("items", lotusItemsJson);
    const publicExportItemsByPath = parseJsonMap("Public Export Plus items", publicExportItemsJson);
    const publicExportUpgrades = parseJsonMap("Public Export Plus upgrades", publicExportUpgradesJson);
    const publicExportModsByPath = parseJsonMap("Public Export Plus mods", publicExportUpgrades.mods);
    const publicExportRivensByPath = parseJsonMap("Public Export Plus Rivens", publicExportUpgrades.rivens);
    const legacyUpgradesByPath = parseJsonMap("legacy upgrade identities", legacyUpgradesJson);

    const wfdataJson = buildWfdataFromExternal();
    const foundryOverrides = buildFoundryOverrides(wfdataJson, wfcdItemsByPath, lotusItemsByPath);

    const allowBase = buildInventoryAllowSetFromWfdata(wfdataJson);
    const inventoryAllow = extendAllowWithRecipesProducingAllowed(allowBase, lotusItemsByPath);

    const itemsMap: Record<string, any> = {};
    const allPaths = new Set<string>([
        ...Object.keys(lotusItemsByPath),
        ...Object.keys(wfcdItemsByPath)
    ]);

    for (const pathKey of allPaths) {
        const wfcdRec = wfcdItemsByPath[pathKey] ?? null;
        const lotusRec = lotusItemsByPath[pathKey] ?? null;
        itemsMap[pathKey] = mergeItemRecord(pathKey, wfcdRec, lotusRec, foundryOverrides);
    }
    // Public Export Plus provides exact Lotus-path records missing from both
    // WFCD's item aggregate and Overframe's curated item map. These records are
    // generated globally from upstream exports, never from a profile sample.
    for (const [pathKey, record] of Object.entries(publicExportItemsByPath)) {
        if (Object.prototype.hasOwnProperty.call(itemsMap, pathKey)) continue;
        itemsMap[pathKey] = record;
        inventoryAllow.add(pathKey);
    }

    const modsMap = parseJsonMap("mods", modsJson);
    // The generated Overframe list is intentionally curated and omits valid
    // inventory mods such as some Plexus and newer WFCD records. Keep it as the
    // preferred source, then fill its exact Lotus-path gaps from WFCD Mods.json.
    for (const mod of MODS_EXT_RAW as any[]) {
        const path = typeof mod?.uniqueName === "string" ? mod.uniqueName : "";
        if (!path.startsWith("/Lotus/") || path.includes("/Randomized/")) continue;
        if (mod?.category !== "Mods" || typeof mod?.name !== "string") continue;
        if (!Object.prototype.hasOwnProperty.call(modsMap, path)) {
            modsMap[path] = { name: mod.name, category: mod.category, ...mod };
        }
    }
    // Weapon arcane data is published in its own WFCD file. ArcaneCatalog uses
    // that source directly, so add its exact paths here as well for ownership
    // tracking and AlecaFrame's canonical upgrade resolver.
    for (const value of ARCANES_RAW as unknown[]) {
        if (!value || typeof value !== "object" || Array.isArray(value)) continue;
        const arcane = value as Record<string, unknown>;
        const path = typeof arcane?.uniqueName === "string" ? arcane.uniqueName : "";
        if (!path.startsWith("/Lotus/") || typeof arcane?.name !== "string") continue;
        if (!Object.prototype.hasOwnProperty.call(modsMap, path)) {
            modsMap[path] = {
                ...arcane,
                category: typeof arcane.category === "string" ? arcane.category : "Arcanes",
            };
        }
    }
    for (const [path, record] of Object.entries(publicExportModsByPath)) {
        if (!Object.prototype.hasOwnProperty.call(modsMap, path)) modsMap[path] = record;
    }
    // A pinned MIT-licensed 2018 catalog preserves exact names for a few
    // legacy upgrades missing from all maintained sources. It is strictly the
    // last fallback and never replaces a current canonical record.
    for (const [path, record] of Object.entries(legacyUpgradesByPath)) {
        if (!Object.prototype.hasOwnProperty.call(modsMap, path)) modsMap[path] = record;
    }
    const modsetsMap = parseJsonMap("modsets", buildModsetsFromExternal());
    const rivensMap = parseJsonMap("rivens", buildRivensFromExternal());
    for (const [path, record] of Object.entries(publicExportRivensByPath)) {
        if (!Object.prototype.hasOwnProperty.call(rivensMap, path)) rivensMap[path] = record;
    }
    const moddescriptionsMap: Record<string, any> = {}; // covered by All.json levelStats

    const recordsById: Record<CatalogId, CatalogRecordBase> = {} as any;

    const idsBySource: Record<CatalogSource, CatalogId[]> = {
        items: [],
        mods: [],
        modsets: [],
        rivens: [],
        moddescriptions: []
    };

    const displayableIdsBySource: Record<CatalogSource, CatalogId[]> = {
        items: [],
        mods: [],
        modsets: [],
        rivens: [],
        moddescriptions: []
    };

    const nameIndex: Record<string, CatalogId[]> = {};
    const categoryIndex: Record<string, CatalogId[]> = {};

    const missingNameBySource: Record<CatalogSource, number> = {
        items: 0,
        mods: 0,
        modsets: 0,
        rivens: 0,
        moddescriptions: 0
    };

    function ingestMap(source: CatalogSource, map: Record<string, any>): void {
        for (const [pathKey, rec] of Object.entries(map)) {
            const id = toCatalogId(source, pathKey);

            const displayName = getDisplayName(pathKey, rec);
            const isDisplayable = displayName !== pathKey;

            if (!isDisplayable) {
                missingNameBySource[source] += 1;
            }

            const categories = getCategoriesFromWfcdLike(rec);

            const record: CatalogRecordBase = {
                id,
                source,
                path: pathKey,
                displayName,
                isDisplayable,
                isInventoryItem: source === "items" && inventoryAllow.has(pathKey),
                categories,
                raw: rec
            };

            recordsById[id] = record;
            idsBySource[source].push(id);

            if (isDisplayable) {
                displayableIdsBySource[source].push(id);
            }

            pushIndex(nameIndex, normalizeName(displayName), id);

            for (const cat of categories) {
                pushIndex(categoryIndex, cat, id);
            }
        }

        idsBySource[source].sort((a, b) => recordsById[a].displayName.localeCompare(recordsById[b].displayName));
        displayableIdsBySource[source].sort((a, b) => recordsById[a].displayName.localeCompare(recordsById[b].displayName));
    }

    ingestMap("items", itemsMap);
    ingestMap("mods", modsMap);
    ingestMap("modsets", modsetsMap);
    ingestMap("rivens", rivensMap);
    ingestMap("moddescriptions", moddescriptionsMap);

    const itemIds = idsBySource.items.slice();

    const inventoryItemIds = itemIds.filter((id) => {
        const rec = recordsById[id];
        if (!rec) return false;
        return inventoryAllow.has(rec.path);
    });

    const displayableItemIds = displayableIdsBySource.items.slice();

    const displayableInventoryItemIds = displayableItemIds.filter((id) => {
        const rec = recordsById[id];
        if (!rec) return false;
        return inventoryAllow.has(rec.path);
    });

    const countsBySource: Record<CatalogSource, number> = {
        items: idsBySource.items.length,
        mods: idsBySource.mods.length,
        modsets: idsBySource.modsets.length,
        rivens: idsBySource.rivens.length,
        moddescriptions: idsBySource.moddescriptions.length
    };

    const displayableCountsBySource: Record<CatalogSource, number> = {
        items: displayableIdsBySource.items.length,
        mods: displayableIdsBySource.mods.length,
        modsets: displayableIdsBySource.modsets.length,
        rivens: displayableIdsBySource.rivens.length,
        moddescriptions: displayableIdsBySource.moddescriptions.length
    };

    const totalCount =
        countsBySource.items +
        countsBySource.mods +
        countsBySource.modsets +
        countsBySource.rivens +
        countsBySource.moddescriptions;

    const totalDisplayableCount =
        displayableCountsBySource.items +
        displayableCountsBySource.mods +
        displayableCountsBySource.modsets +
        displayableCountsBySource.rivens +
        displayableCountsBySource.moddescriptions;

    return {
        recordsById,
        idsBySource,
        displayableIdsBySource,

        itemIds,
        inventoryItemIds,

        displayableItemIds,
        displayableInventoryItemIds,

        nameIndex,
        categoryIndex,

        stats: {
            countsBySource,
            displayableCountsBySource,
            missingNameBySource,
            totalCount,
            totalDisplayableCount,

            inventoryAllowCount: inventoryAllow.size,
            inventoryItemCount: inventoryItemIds.length,
            displayableInventoryItemCount: displayableInventoryItemIds.length
        }
    };
}

function applyGeneratedItemOverrides(base: FullCatalog, rawOverrides: unknown): FullCatalog {
    if (!rawOverrides || typeof rawOverrides !== "object" || Array.isArray(rawOverrides)) {
        throw new Error("Generated Farming Planner item overrides must be an object.");
    }
    const document = rawOverrides as Record<string, unknown>;
    if (document.schemaVersion !== 1 || typeof document.revision !== "string" || !Array.isArray(document.overrides)) {
        throw new Error("Generated Farming Planner item overrides have an unsupported schema.");
    }
    const records: Record<string, unknown> = { ...base.recordsById };
    for (const rawOverride of document.overrides) {
        if (!rawOverride || typeof rawOverride !== "object" || Array.isArray(rawOverride)) {
            throw new Error("Generated Farming Planner item override is not an object.");
        }
        const override = rawOverride as Record<string, unknown>;
        const targetKey = typeof override.targetKey === "string" ? override.targetKey : "";
        const operation = override.operation;
        const current = records[targetKey];
        if (override.entity !== "item" || !targetKey.startsWith("items:")
            || !["add", "remove", "replace"].includes(String(operation))) {
            throw new Error(`Generated item override ${String(override.id)} has an invalid entity, target, or operation.`);
        }
        if (operation === "add" && current !== undefined) {
            throw new Error(`Generated item override ${String(override.id)} adds an existing item: ${targetKey}`);
        }
        if (operation !== "add" && current === undefined) {
            throw new Error(`Generated item override ${String(override.id)} targets a missing item: ${targetKey}`);
        }
        if (operation === "remove") {
            delete records[targetKey];
            continue;
        }
        const value = override.value;
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new Error(`Generated item override ${String(override.id)} has no catalog record value.`);
        }
        const record = value as CatalogRecordBase;
        if (record.id !== targetKey || record.source !== "items" || record.path !== targetKey.slice("items:".length)) {
            throw new Error(`Generated item override ${String(override.id)} has an inconsistent canonical identity.`);
        }
        records[targetKey] = record;
    }
    return rebuildFullCatalogFromRecords(records);
}

export const FULL_CATALOG_BASE: FullCatalog = buildFullCatalog();
const GENERATED_ITEM_OVERRIDE_DOCUMENT = farmingItemOverrides as {
    overrides?: Array<{ targetKey?: unknown; operation?: unknown }>;
};
const GENERATED_ITEM_OVERRIDE_BY_ID = new Map(
    (Array.isArray(GENERATED_ITEM_OVERRIDE_DOCUMENT.overrides) ? GENERATED_ITEM_OVERRIDE_DOCUMENT.overrides : [])
        .filter((override): override is { targetKey: string; operation: string } =>
            typeof override.targetKey === "string" && typeof override.operation === "string")
        .map((override) => [override.targetKey, override.operation] as const),
);

export const FULL_CATALOG: FullCatalog = applyGeneratedItemOverrides(FULL_CATALOG_BASE, farmingItemOverrides);

/**
 * Installs or removes the local-only AlecaFrame catalog overlay. The public
 * generated catalog remains the base; field-level maintainer patches retain
 * precedence, while exact AlecaFrame metadata fills gaps and supersedes the
 * lower-priority WFCD/PEP/Overframe display fields for this browser profile.
 */
export function installAlecaFrameCatalogOverlay(
    items: ReadonlyArray<{ catalogId: string; lotusPath: string; displayName: string | null; categories: string[]; kind: string; evidence: unknown[] }>,
): void {
    const base = applyGeneratedItemOverrides(FULL_CATALOG_BASE, farmingItemOverrides);
    const records: Record<string, unknown> = { ...base.recordsById };
    for (const item of items) {
        const source = item.catalogId.startsWith("mods:") ? "mods" : item.catalogId.startsWith("items:") ? "items" : null;
        if (!source || item.catalogId !== `${source}:${item.lotusPath}`) continue;
        if (GENERATED_ITEM_OVERRIDE_BY_ID.get(item.catalogId) === "remove") continue;

        const current = records[item.catalogId] as CatalogRecordBase | undefined;
        const rawCurrent = current?.raw && typeof current.raw === "object" && !Array.isArray(current.raw)
            ? current.raw as Record<string, unknown>
            : {};
        const maintained = GENERATED_ITEM_OVERRIDE_BY_ID.has(item.catalogId);
        const displayName = maintained
            ? current?.displayName ?? item.displayName ?? item.lotusPath
            : item.displayName ?? current?.displayName ?? item.lotusPath;
        const categories = [...new Set([...(current?.categories ?? []), ...item.categories])].sort((a, b) => a.localeCompare(b));
        records[item.catalogId] = {
            id: item.catalogId as CatalogId,
            source,
            path: item.lotusPath,
            displayName,
            isDisplayable: displayName !== item.lotusPath,
            // A classified archive record can still be an internal game record.
            // Preserve the public inventory allowlist; new identities remain
            // searchable without silently becoming inventory entries.
            ...(source === "items" ? { isInventoryItem: current?.isInventoryItem ?? false } : {}),
            categories,
            raw: { ...rawCurrent, rawAlecaFrame: item },
        } satisfies CatalogRecordBase;
    }
    Object.assign(FULL_CATALOG, rebuildFullCatalogFromRecords(records));
}

