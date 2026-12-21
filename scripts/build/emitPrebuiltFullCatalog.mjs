import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog.ts";

const CATALOG_SOURCES = ["items", "mods", "modsets", "rivens", "moddescriptions"];
const orderedEntries = [];

for (const src of CATALOG_SOURCES) {
  for (const id of FULL_CATALOG.idsBySource[src]) {
    const rec = FULL_CATALOG.recordsById[id];
    let raw = rec.raw;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const copy = { ...raw };
      delete copy.rawAlecaFrame;
      if (src === "items") {
        if (copy.rawWfcd && typeof copy.rawWfcd === "object" && !Array.isArray(copy.rawWfcd)) {
          const w = {};
          for (const [wk, wv] of Object.entries(copy.rawWfcd)) {
            if (wk === "wfcdFile" || wk === "source") continue;
            if (wv === null || wv === undefined || wv === false) continue;
            if (Array.isArray(wv) && wv.length === 0) continue;
            if (wk === "name" && wv === rec.displayName) continue;
            w[wk] = wv;
          }
          copy.rawWfcd = Object.keys(w).length > 0 ? w : null;
        }
        if (copy.rawLotus && typeof copy.rawLotus === "object" && !Array.isArray(copy.rawLotus)) {
          const l = {};
          for (const [lk, lv] of Object.entries(copy.rawLotus)) {
            if (lk === "texture" || lk === "texture_new") continue;
            if (lk === "path" && lv === rec.path) continue;
            if (lk === "name" && lv === rec.displayName) continue;
            if (lv === null || lv === undefined || lv === false) continue;
            if (Array.isArray(lv) && lv.length === 0) continue;
            l[lk] = lv;
          }
          copy.rawLotus = Object.keys(l).length > 0 ? l : null;
        }
        if (copy.path === rec.path) delete copy.path;
        if (copy.name === rec.displayName) delete copy.name;
        if (Array.isArray(copy.categories)) delete copy.categories;
        const derivedParent = copy.rawLotus?.parent ?? copy.rawWfcd?.parent ?? null;
        if (copy.parent === derivedParent) delete copy.parent;
        const derivedData = copy.rawLotus?.data ?? copy.rawWfcd?.data ?? null;
        if (copy.data === derivedData) delete copy.data;
        if (copy.rawWfcd === null) delete copy.rawWfcd;
        if (copy.rawLotus === null) delete copy.rawLotus;
        if (copy.category === null || copy.category === rec.categories?.[0]) delete copy.category;
        if (copy.type === null) delete copy.type;
      } else {
        const m = {};
        for (const [mk, mv] of Object.entries(copy)) {
          if (mk === "drops" || mk === "imageName" || mk === "wikiaThumbnail" || mk === "wikiaUrl" || mk === "introduced") continue;
          if (mv === null || mv === undefined || mv === false) continue;
          if (Array.isArray(mv) && mv.length === 0) continue;
          m[mk] = mv;
        }
        raw = m;
      }
      if (src === "items") raw = copy;
    }
    orderedEntries.push([
      id,
      rec.displayName,
      rec.isDisplayable ? 1 : 0,
      rec.isInventoryItem ? 1 : 0,
      rec.displayAliasOf || 0,
      rec.categories,
      raw,
    ]);
  }
}

const payloadJson = JSON.stringify({
  entries: orderedEntries,
  stats: FULL_CATALOG.stats,
});

const moduleCode = `
const PAYLOAD = JSON.parse(${JSON.stringify(payloadJson)});
const CATALOG_SOURCES = ["items", "mods", "modsets", "rivens", "moddescriptions"];
const DISPLAY_NAME_COLLATOR = new Intl.Collator();

function hydratePrebuiltFullCatalog(payload) {
  const entries = payload.entries;
  const entryIndexById = new Map();
  for (let i = 0; i < entries.length; i += 1) {
    entryIndexById.set(entries[i][0], i);
  }
  const materialized = Object.create(null);
  let allMaterialized = false;

  function materializeEntry(entry) {
    const [id, displayName, disp, inv, alias, categories, compactRaw] = entry;
    const colon = id.indexOf(":");
    const source = id.slice(0, colon);
    const path = id.slice(colon + 1);
    const isDisplayable = disp === 1;
    let raw = compactRaw;
    if (source === "items" && raw && typeof raw === "object" && !Array.isArray(raw)) {
      if (!("path" in raw)) raw.path = path;
      if (!("name" in raw)) raw.name = displayName;
      if (!("categories" in raw)) raw.categories = categories;
      if (!("category" in raw)) raw.category = categories[0] ?? null;
      if (!("type" in raw)) raw.type = null;
      if (!("rawWfcd" in raw)) raw.rawWfcd = null;
      if (!("rawLotus" in raw)) raw.rawLotus = null;
      if (!("parent" in raw)) raw.parent = raw.rawLotus?.parent ?? raw.rawWfcd?.parent ?? null;
      if (!("data" in raw)) raw.data = raw.rawLotus?.data ?? raw.rawWfcd?.data ?? null;
    }
    const rec = {
      id,
      source,
      path,
      displayName,
      isDisplayable,
      ...(source === "items" ? { isInventoryItem: inv === 1 } : {}),
      ...(alias ? { displayAliasOf: alias } : {}),
      categories,
      raw,
    };
    materialized[id] = rec;
    return rec;
  }

  function materializeAll() {
    if (allMaterialized) return;
    allMaterialized = true;
    for (let i = 0; i < entries.length; i += 1) {
      const id = entries[i][0];
      if (!(id in materialized)) {
        materializeEntry(entries[i]);
      }
    }
  }

  const recordsById = new Proxy(materialized, {
    get(target, prop) {
      if (typeof prop === "string") {
        if (prop in target) return target[prop];
        const idx = entryIndexById.get(prop);
        if (idx !== undefined) return materializeEntry(entries[idx]);
      }
      return Reflect.get(target, prop);
    },
    has(target, prop) {
      return (typeof prop === "string" && entryIndexById.has(prop)) || Reflect.has(target, prop);
    },
    ownKeys(target) {
      materializeAll();
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(target, prop) {
      if (typeof prop === "string" && !(prop in target)) {
        const idx = entryIndexById.get(prop);
        if (idx !== undefined) materializeEntry(entries[idx]);
      }
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  });

  let secondary = null;
  function getSecondary() {
    if (secondary) return secondary;
    const idsBySource = { items: [], mods: [], modsets: [], rivens: [], moddescriptions: [] };
    const displayableIdsBySource = { items: [], mods: [], modsets: [], rivens: [], moddescriptions: [] };
    const itemIds = [];
    const inventoryItemIds = [];
    const displayableItemIds = [];
    const displayableInventoryItemIds = [];
    const nameIndex = {};
    const categoryIndex = {};

    for (let i = 0; i < entries.length; i += 1) {
      const [id, displayName, disp, inv, alias, categories] = entries[i];
      const colon = id.indexOf(":");
      const source = id.slice(0, colon);
      const isDisplayable = disp === 1;
      idsBySource[source].push(id);
      if (isDisplayable) displayableIdsBySource[source].push(id);
      if (source === "items") {
        itemIds.push(id);
        if (inv === 1) inventoryItemIds.push(id);
        if (isDisplayable) {
          displayableItemIds.push(id);
          if (inv === 1) displayableInventoryItemIds.push(id);
        }
      }
      const trimmed = displayName.trim();
      if (trimmed && !alias) {
        const nk = trimmed.toLowerCase();
        (nameIndex[nk] ??= []).push(id);
      }
      for (let c = 0; c < categories.length; c += 1) {
        const cat = categories[c];
        if (cat) (categoryIndex[cat] ??= []).push(id);
      }
    }

    secondary = {
      idsBySource,
      displayableIdsBySource,
      itemIds,
      inventoryItemIds,
      displayableItemIds,
      displayableInventoryItemIds,
      nameIndex,
      categoryIndex,
    };
    return secondary;
  }

  return {
    recordsById,
    get idsBySource() { return getSecondary().idsBySource; },
    get displayableIdsBySource() { return getSecondary().displayableIdsBySource; },
    get itemIds() { return getSecondary().itemIds; },
    get inventoryItemIds() { return getSecondary().inventoryItemIds; },
    get displayableItemIds() { return getSecondary().displayableItemIds; },
    get displayableInventoryItemIds() { return getSecondary().displayableInventoryItemIds; },
    get nameIndex() { return getSecondary().nameIndex; },
    get categoryIndex() { return getSecondary().categoryIndex; },
    stats: payload.stats,
  };
}

export const FULL_CATALOG = hydratePrebuiltFullCatalog(PAYLOAD);
export const FULL_CATALOG_BASE = FULL_CATALOG;

export function rebuildFullCatalogFromRecords(input) {
  const recordsById = { ...input };
  const idsBySource = { items: [], mods: [], modsets: [], rivens: [], moddescriptions: [] };
  const displayableIdsBySource = { items: [], mods: [], modsets: [], rivens: [], moddescriptions: [] };
  const nameIndex = {};
  const categoryIndex = {};
  const missingNameBySource = { items: 0, mods: 0, modsets: 0, rivens: 0, moddescriptions: 0 };

  for (const record of Object.values(recordsById)) {
    const { id, source, displayName, categories } = record;
    idsBySource[source].push(id);
    if (record.isDisplayable) displayableIdsBySource[source].push(id);
    else missingNameBySource[source] += 1;
    if (displayName.trim() && !record.displayAliasOf) {
      const nk = displayName.trim().toLowerCase();
      (nameIndex[nk] ??= []).push(id);
    }
    for (const category of categories) {
      if (typeof category === "string" && category.trim()) {
        (categoryIndex[category] ??= []).push(id);
      }
    }
  }

  for (const source of CATALOG_SOURCES) {
    idsBySource[source].sort((a, b) => DISPLAY_NAME_COLLATOR.compare(recordsById[a].displayName, recordsById[b].displayName));
    displayableIdsBySource[source].sort((a, b) => DISPLAY_NAME_COLLATOR.compare(recordsById[a].displayName, recordsById[b].displayName));
  }

  const itemIds = idsBySource.items.slice();
  const inventoryItemIds = itemIds.filter((id) => recordsById[id].isInventoryItem === true);
  const displayableItemIds = displayableIdsBySource.items.slice();
  const displayableInventoryItemIds = displayableItemIds.filter((id) => recordsById[id].isInventoryItem === true);
  const countsBySource = Object.fromEntries(CATALOG_SOURCES.map((source) => [source, idsBySource[source].length]));
  const displayableCountsBySource = Object.fromEntries(CATALOG_SOURCES.map((source) => [source, displayableIdsBySource[source].length]));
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

export function buildFullCatalog() {
  return FULL_CATALOG;
}

export function applyGeneratedItemOverrides(base) {
  return base;
}
`;

process.stdout.write(moduleCode);
