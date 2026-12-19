// ===== FILE: src/domain/catalog/loadFullCatalog.ts =====
// src/domain/catalog/loadFullCatalog.ts

import { CLAN_RESTORE_BLUEPRINTS, MARKET_RESTORATIVE_BATCHES } from "../items/clanRestoreBlueprints";
import { TAU_COLEOPTERA_ID, TAU_SPECIMEN_BASE_ID } from "../items/tauSpecimenIdentity";
import wfcdItemsJson from "../../data/_generated/wfcd-items.byCatalogId.auto.json";
import lotusItemsJson from "../../data/_generated/items-lean.auto.json";
import publicExportItemsJson from "../../data/_generated/public-export-items.auto.json";
import publicExportUpgradesJson from "../../data/_generated/public-export-mods.auto.json";
import legacyUpgradesJson from "../../data/_generated/legacy-upgrades.auto.json";
import farmingItemOverrides from "../../data/_generated/farming-item-overrides.v1.auto.json";
import approvedFarmingItems from "../../data/_generated/farming-items.v1.auto.json";

import syndicateInventoryPaths from "../../data/_generated/syndicate-inventory-paths.auto.json";
import syndicateBlueprintLabels from "../../data/_generated/syndicate-blueprint-labels.auto.json";
import syndicateRecipeItems from "../../data/_generated/syndicate-recipe-items.auto.json";
import syndicateExportItems from "../../data/_generated/syndicate-export-items.auto.json";
import modsJson from "../../data/_generated/mods-lean.auto.json";

// Reuse the shared lean WFCD dataset instead of bundling 16 duplicate raw category JSONs
import WFCD_ALL_LEAN_RAW from "../../data/_generated/warframe-items-all-lean.auto.json";

type WfcdLeanItem = Record<string, unknown>;

interface WfcdComponentRaw {
    uniqueName?: unknown;
    name?: unknown;
}

interface CatalogRaw {
    name?: unknown;
    uniqueName?: unknown;
    modSet?: unknown;
    category?: unknown;
    categories?: unknown;
    type?: unknown;
    storeItemType?: unknown;
    tag?: unknown;
    parent?: unknown;
    components?: WfcdComponentRaw[];
    data?: {
        ProductCategory?: unknown;
        resultItemType?: unknown;
        ResultItem?: unknown;
        type?: unknown;
        [key: string]: unknown;
    } | null;
    [key: string]: unknown;
}

interface WfdataShape {
    warframes?: { items: CatalogRaw[] };
    primary?: { items: CatalogRaw[] };
    secondary?: { items: CatalogRaw[] };
    melee?: { items: CatalogRaw[] };
    archwing?: { items: CatalogRaw[] };
    companions?: { items: CatalogRaw[] };
    resources?: { items: CatalogRaw[] };
    miscellaneous?: { items: CatalogRaw[] };
    items?: { items: CatalogRaw[] };
}

const WFCD_BY_CATEGORY = (() => {
    const grouped = new Map<string, WfcdLeanItem[]>();
    for (const rawItem of WFCD_ALL_LEAN_RAW as WfcdLeanItem[]) {
        const cat = typeof rawItem?.category === "string" ? rawItem.category : "";
        if (!cat) continue;
        let bucket = grouped.get(cat);
        if (!bucket) {
            bucket = [];
            grouped.set(cat, bucket);
        }
        bucket.push(rawItem);
    }
    return grouped;
})();

const WARFRAMES_RAW = WFCD_BY_CATEGORY.get("Warframes") ?? [];
const PRIMARY_RAW = WFCD_BY_CATEGORY.get("Primary") ?? [];
const SECONDARY_RAW = WFCD_BY_CATEGORY.get("Secondary") ?? [];
const MELEE_RAW = WFCD_BY_CATEGORY.get("Melee") ?? [];
const ARCHWING_RAW = WFCD_BY_CATEGORY.get("Archwing") ?? [];
const ARCH_GUN_RAW = WFCD_BY_CATEGORY.get("Arch-Gun") ?? [];
const ARCH_MELEE_RAW = WFCD_BY_CATEGORY.get("Arch-Melee") ?? [];
const SENTINELS_RAW = WFCD_BY_CATEGORY.get("Sentinels") ?? [];
const SENTINEL_WEAPONS_RAW: WfcdLeanItem[] = []; // Already included under Primary in All.json
const PETS_RAW = WFCD_BY_CATEGORY.get("Pets") ?? [];
const RESOURCES_RAW = WFCD_BY_CATEGORY.get("Resources") ?? [];
const MISC_RAW = WFCD_BY_CATEGORY.get("Misc") ?? [];
const GEAR_RAW = WFCD_BY_CATEGORY.get("Gear") ?? [];
const RAILJACK_RAW = WFCD_BY_CATEGORY.get("Railjack") ?? [];
const MODS_EXT_RAW = WFCD_BY_CATEGORY.get("Mods") ?? [];
const ARCANES_RAW = WFCD_BY_CATEGORY.get("Arcanes") ?? [];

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
    displayAliasOf?: CatalogId;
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
            || record.isDisplayable !== (record.displayName !== record.path && !record.displayAliasOf)
            || (record.source === "items" && typeof record.isInventoryItem !== "boolean")) {
            throw new Error(`Maintainer catalog override ${key} has an invalid catalog record shape.`);
        }
        recordsById[key as CatalogId] = record;
    }

    // The exported 100x Cipher recipe has a distinct blueprint identity.
    const cipherBatchId = "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint" as CatalogId;
    const cipherBatch = recordsById[cipherBatchId];
    if (cipherBatch && !cipherBatch.displayAliasOf)
        recordsById[cipherBatchId] = { ...cipherBatch, displayName: "100x Cipher Blueprint", isDisplayable: true };

    // Clan and Syndicate restore blueprints can share names, and medium
    // blueprints have separate single- and ten-output identities.
    for (const blueprint of [...CLAN_RESTORE_BLUEPRINTS, ...MARKET_RESTORATIVE_BATCHES]) {
        const record = recordsById[blueprint.id as CatalogId];
        if (record && !record.displayAliasOf)
            recordsById[record.id] = { ...record, displayName: blueprint.displayName, isDisplayable: true };
    }

    const tauBase = recordsById[TAU_SPECIMEN_BASE_ID as CatalogId];
    const tauSpecimen = recordsById[TAU_COLEOPTERA_ID as CatalogId];
    if (tauBase) {
        if (!tauSpecimen || tauBase.displayName !== "Coleoptera Lashalus" || tauSpecimen.displayName !== tauBase.displayName)
            throw new Error("Tau specimen alias identities changed.");
        recordsById[tauBase.id] = { ...tauBase, isDisplayable: false, displayAliasOf: tauSpecimen.id };
    }

    for (const record of Object.values(recordsById)) {
        const { id, source, displayName, categories } = record;
        idsBySource[source].push(id);
        if (record.isDisplayable) displayableIdsBySource[source].push(id);
        else missingNameBySource[source] += 1;
        if (record.displayAliasOf) {
            const target = recordsById[record.displayAliasOf];
            if (!target || target.id === id || target.displayAliasOf || !target.isDisplayable
                || target.displayName !== displayName || record.isDisplayable)
                throw new Error("Invalid catalog display alias: " + id);
        }
        if (displayName.trim() && !record.displayAliasOf) pushIndex(nameIndex, normalizeName(displayName), id);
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
function buildWfdataFromExternal(): WfdataShape {
    return {
        warframes:     { items: WARFRAMES_RAW as CatalogRaw[] },
        primary:       { items: PRIMARY_RAW as CatalogRaw[] },
        secondary:     { items: SECONDARY_RAW as CatalogRaw[] },
        melee:         { items: MELEE_RAW as CatalogRaw[] },
        archwing:      { items: [...(ARCHWING_RAW as CatalogRaw[]), ...(ARCH_GUN_RAW as CatalogRaw[]), ...(ARCH_MELEE_RAW as CatalogRaw[])] },
        companions:    { items: [...(SENTINELS_RAW as CatalogRaw[]), ...(SENTINEL_WEAPONS_RAW as CatalogRaw[]), ...(PETS_RAW as CatalogRaw[])] },
        resources:     { items: RESOURCES_RAW as CatalogRaw[] },
        miscellaneous: { items: [...(MISC_RAW as CatalogRaw[]), ...(GEAR_RAW as CatalogRaw[])] },
        items:         { items: RAILJACK_RAW as CatalogRaw[] },
    };
}

/** Convert WFCD Mods.json array → path-keyed object for set bonus mods (replaces modsets.json). */
function buildModsetsFromExternal(): Record<string, CatalogRaw> {
    const setBonusPaths = new Set(
        (MODS_EXT_RAW as CatalogRaw[]).map((m) => safeString(m.modSet)).filter((value): value is string => value !== null)
    );
    const out: Record<string, CatalogRaw> = {};
    for (const m of MODS_EXT_RAW as CatalogRaw[]) {
        const uniqueName = safeString(m.uniqueName);
        if (!uniqueName || !setBonusPaths.has(uniqueName)) continue;
        out[uniqueName] = { name: m.name, category: m.category, ...m };
    }
    return out;
}

/** Convert external All.json array → path-keyed object for riven mods (replaces rivens.json). */
function buildRivensFromExternal(): Record<string, CatalogRaw> {
    const out: Record<string, CatalogRaw> = {};
    for (const item of MODS_EXT_RAW as CatalogRaw[]) {
        const uniqueName = safeString(item.uniqueName);
        if (!uniqueName || !uniqueName.includes("/Randomized/")) continue;
        out[uniqueName] = { name: item.name, category: item.category, ...item };
    }
    return out;
}

// ---------------------------------------------------------------------------

function parseJsonMap(source: string, raw: unknown): Record<string, CatalogRaw> {
    try {
        const parsed =
            typeof raw === "string"
                ? (JSON.parse(raw) as unknown)
                : raw;

        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("Root must be an object map.");
        }

        return parsed as Record<string, CatalogRaw>;
    } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);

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

function getDisplayName(pathKey: string, rec: CatalogRaw): string {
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

function getCategoriesFromWfcdLike(rec: CatalogRaw): string[] {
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

function getCategoriesFromLotusItem(rec: CatalogRaw): string[] {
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

function flattenFoundryItems(wfdata: WfdataShape): CatalogRaw[] {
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

    const out: CatalogRaw[] = [];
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
    wfdataRaw: WfdataShape,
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

function isRecipeItem(rec: CatalogRaw): boolean {
    const parent = safeString(rec?.parent) ?? "";
    if (parent === "/Lotus/Types/Game/RecipeItem") return true;

    const pc = safeString(rec?.data?.ProductCategory);
    if (pc === "Recipes") return true;

    return false;
}

function getResultItemType(rec: CatalogRaw): string | null {
    const a = safeString(rec?.data?.resultItemType);
    if (a) return a;

    const b = safeString(rec?.data?.ResultItem);
    if (b) return b;

    return null;
}

function applyFoundryOverrideName(
    pathKey: string,
    wfcdRec: CatalogRaw | null,
    lotusRec: CatalogRaw | null,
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
    wfcdRec: CatalogRaw | null,
    lotusRec: CatalogRaw | null,
    ov: FoundryOverrides
): CatalogRaw {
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

function buildInventoryAllowSetFromWfdata(wfdataRaw: WfdataShape): Set<string> {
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
    lotusItemsByPath: Record<string, CatalogRaw>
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

export function buildFullCatalog(includeApproved = true): FullCatalog {
    const wfcdMapRaw = parseJsonMap("_generated/wfcd-items.byCatalogId.auto", wfcdItemsJson);

    const wfcdItemsByPath: Record<string, CatalogRaw> = {};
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

    const itemsMap: Record<string, CatalogRaw> = {};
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

    for (const [path, item] of [...Object.entries(syndicateRecipeItems), ...Object.entries(syndicateExportItems)]) {
        if (!Object.prototype.hasOwnProperty.call(itemsMap, path)) itemsMap[path] = item as CatalogRaw;
    }
    for (const path of syndicateInventoryPaths) {
        if (Object.prototype.hasOwnProperty.call(itemsMap, path)) inventoryAllow.add(path);
    }
    const modsMap = parseJsonMap("mods", modsJson);
    // The generated Overframe list is intentionally curated and omits valid
    // inventory mods such as some Plexus and newer WFCD records. Keep it as the
    // preferred source, then fill its exact Lotus-path gaps from WFCD Mods.json.
    for (const mod of MODS_EXT_RAW as CatalogRaw[]) {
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
    const moddescriptionsMap: Record<string, CatalogRaw> = {}; // covered by All.json levelStats

    const recordsById: Record<CatalogId, CatalogRecordBase> = {} as Record<CatalogId, CatalogRecordBase>;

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

    function ingestMap(source: CatalogSource, map: Record<string, CatalogRaw>): void {
        for (const [pathKey, rec] of Object.entries(map)) {
            const id = toCatalogId(source, pathKey);

            const displayName = (source === "items" && (syndicateBlueprintLabels as Record<string, string>)[pathKey]) || getDisplayName(pathKey, rec);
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

    // Exact Lotus identities from the approved build input join the catalog
    // before indexes and maintainer overrides are applied.
    for (const item of includeApproved ? approvedFarmingItems : []) {
        const source = item.catalogId.startsWith("mods:") ? "mods" : item.catalogId.startsWith("items:") ? "items" : null;
        if (!source || item.catalogId !== `${source}:${item.lotusPath}`) continue;
        const id = item.catalogId as CatalogId;
        const current = recordsById[id];
        const raw = current?.raw && typeof current.raw === "object" && !Array.isArray(current.raw)
            ? current.raw as Record<string, unknown> : {};
        const pathLabel = item.lotusPath.slice(item.lotusPath.lastIndexOf("/") + 1).toLowerCase();
        const weakName = !item.displayName || item.displayName.toLowerCase().replace(/[^a-z0-9]/g, "") === pathLabel.replace(/[^a-z0-9]/g, "");
        const normalizeLabel = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
        const currentIsMoreSpecific = current?.isDisplayable && (
            (item.aliases.some((alias) => normalizeLabel(alias) === normalizeLabel(current.displayName))
                && current.displayName.length > (item.displayName?.length ?? 0))
            || (item.kind === "component" && /\bblueprint$/i.test(item.displayName ?? "")
                && !/\bblueprint$/i.test(current.displayName))
        );
        const displayName = (weakName || currentIsMoreSpecific) && current?.isDisplayable ? current.displayName
            : item.displayName ?? current?.displayName ?? item.lotusPath;
        recordsById[id] = {
            id, source, path: item.lotusPath, displayName, isDisplayable: displayName !== item.lotusPath,
            ...(source === "items" ? { isInventoryItem: current?.isInventoryItem ?? inventoryAllow.has(item.lotusPath) } : {}),
            categories: current?.categories.length ? current.categories : item.categories,
            raw: { ...raw, rawAlecaFrame: item },
        };
    }
    return rebuildFullCatalogFromRecords(recordsById);
}

export function applyGeneratedItemOverrides(base: FullCatalog, rawOverrides: unknown): FullCatalog {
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
export const FULL_CATALOG: FullCatalog = applyGeneratedItemOverrides(FULL_CATALOG_BASE, farmingItemOverrides);

