import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import {
  isModularAssemblyPartPath,
  isModularMasteryDriverPath,
  isZawNonStrikeComponentPath,
} from "../../domain/catalog/modularParts";
import { OVERLEVEL_WEAPON_PATHS } from "../../domain/catalog/overLevelWeapons";
import { cycleTriStateFilterMode } from "../../domain/filters/triStateFilter";
import { type TagFilterState } from "./inventoryFormatters";
import { normalize } from "./inventoryHelpers";

export type FullCatalogRecord = (typeof FULL_CATALOG.recordsById)[CatalogId];

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function readRawField(value: unknown, key: string): unknown {
  const rec = asRecord(value);
  return rec ? rec[key] : undefined;
}

export const EXCLUDED_INVENTORY_PATHS = new Set<string>([
  "/Lotus/Powersuits/PowersuitAbilities/Helminth",
  "/Lotus/Types/Game/KubrowPet/InfestedKubrowPetPowerSuit",
  "/Lotus/Types/Items/ShipFeatureItems/AdvancedOrdisFeatureItem",
  "/Lotus/Types/Items/ShipFeatureItems/FoundryConcurrentBuildFormaFeatureItem",
  "/Lotus/Types/Items/ShipFeatureItems/MarketTierOneFeatureItem",
  "/Lotus/Types/Items/ShipFeatureItems/MarketTierTwoFeatureItem",
  "/Lotus/Types/Items/ShipFeatureItems/ShipFeatureItem",
  "/Lotus/Types/Items/Research/DataMassPlus",
  "/Lotus/Types/Items/Research/DojoColors/GenericDojoColorPigment",
]);

export type SortKey =
  | "az"
  | "za"
  | "type-asc"
  | "type-desc"
  | "count-desc"
  | "count-asc"
  | "owned-first"
  | "unowned-first"
  | "mastered-last"
  | "release-newest"
  | "release-oldest"
  | "mr-asc"
  | "mr-desc"
  | "ducats-desc"
  | "ducats-asc";

export type InventoryColumnKey =
  | "item"
  | "type"
  | "release"
  | "mr"
  | "available"
  | "count"
  | "mastered"
  | "goal"
  | "ducatValue"
  | "platPrice"
  | "ducatsPerPlat"
  | "ducatVerdict";

export const INVENTORY_COLUMN_STORAGE_KEY = "tnh.inventory.visibleColumns";
export const DEFAULT_INVENTORY_COLUMNS: InventoryColumnKey[] = [
  "item",
  "type",
  "release",
  "mr",
  "available",
  "count",
  "mastered",
  "goal",
];
export const DUCAT_INVENTORY_COLUMNS: InventoryColumnKey[] = [
  "item",
  "ducatValue",
  "platPrice",
  "ducatsPerPlat",
  "ducatVerdict",
  "count",
];

export const VANILLA_DATE = "2012-10-25";

export function formatReleaseDate(date: string | undefined): string | undefined {
  if (!date) return undefined;
  if (date === VANILLA_DATE) return "Vanilla";
  return date;
}

export function getSortableReleaseDate(date: string | undefined, direction: "oldest" | "newest"): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date === "0000-00-00") {
    return direction === "oldest" ? "9999-99-99" : "";
  }
  return date;
}

export type PrimaryTab =
  | "all"
  | "warframesVehicles"
  | "weapons"
  | "companions"
  | "safeToSell"
  | "ducats"
  | "components"
  | "resources"
  | "railjack"
  | "special";

export type WarframesVehiclesTab = "all" | "warframes" | "archwings" | "necramechs";
export type CompanionsTab =
  | "all"
  | "hound"
  | "kavat"
  | "kubrow"
  | "moa"
  | "sentinel"
  | "predasite"
  | "vulpaphyla";
export type WeaponClassTab = "all" | "primary" | "secondary" | "melee" | "companion";
export type SpecialInventoryTab = "kdrives" | "archonShards" | "amps" | "companionClaws" | "forma";

export function titleCase(s: string): string {
  if (!s) return s;
  return s
    .split(/[\s_-]+/g)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function prettifyPathTail(path: string): string {
  const tail = String(path ?? "").split("/").filter(Boolean).pop() ?? "";
  if (!tail) return "";
  return tail
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
}

export function getInventoryItemTypeLabel(args: {
  rawType: string;
  cls: Classification;
  label: string;
  path: string;
}): string {
  const rawType = String(args.rawType ?? "").trim();
  const label = String(args.label ?? "").trim();
  const path = String(args.path ?? "").trim();

  if (rawType && !rawType.startsWith("/Lotus/")) {
    return rawType;
  }

  if (label.toLowerCase().endsWith(" blueprint")) return "Blueprint";

  if (args.cls.groups.has("components")) {
    if (path.includes("/Weapons/WeaponParts/")) return "Weapon Part";
    if (path.includes("/WarframeRecipes/")) return "Warframe Part";
    if (path.includes("/MoaPetParts/")) return "Moa Part";
    if (path.includes("/CreaturePetParts/")) return "Pet Part";
    if (path.includes("/SentinelParts/")) return "Sentinel Part";
    if (path.includes("/Recipes/")) return "Component";
    return "Part";
  }

  if (args.cls.groups.has("resources")) return "Resource";
  if (args.cls.groups.has("railjack")) return "Railjack";

  if (args.cls.groups.has("companions")) {
    if (args.cls.companionsSub.has("hound")) return "Hound";
    if (args.cls.companionsSub.has("kavat")) return "Kavat";
    if (args.cls.companionsSub.has("kubrow")) return "Kubrow";
    if (args.cls.companionsSub.has("moa")) return "Moa";
    if (args.cls.companionsSub.has("predasite")) return "Predasite";
    if (args.cls.companionsSub.has("sentinel")) return "Sentinel";
    if (args.cls.companionsSub.has("vulpaphyla")) return "Vulpaphyla";
    return "Companion";
  }

  if (args.cls.groups.has("warframesVehicles")) {
    if (args.cls.warframesVehiclesSub.has("archwings")) return "Archwing";
    if (args.cls.warframesVehiclesSub.has("necramechs")) return "Necramech";
    if (args.cls.warframesVehiclesSub.has("warframes")) return "Warframe";
  }

  const firstWeaponClass = (["primary", "secondary", "melee", "companion"] as const).find((wc) =>
    args.cls.weaponClasses.has(wc),
  );
  if (firstWeaponClass) {
    const firstWeaponType = Array.from(args.cls.weaponTypesByClass[firstWeaponClass] ?? [])[0];
    if (firstWeaponType) return titleCase(firstWeaponType);
    return titleCase(firstWeaponClass);
  }

  return prettifyPathTail(path) || "Item";
}

export function cycleTagFilterState(current?: TagFilterState): TagFilterState | undefined {
  const next = cycleTriStateFilterMode(current ?? "neutral");
  return next === "neutral" ? undefined : next;
}

export function splitTagFilterState<T extends string>(filters: Partial<Record<T, TagFilterState>>) {
  const included: T[] = [];
  const excluded: T[] = [];
  for (const [key, value] of Object.entries(filters) as Array<[T, TagFilterState]>) {
    if (value === "include") included.push(key);
    if (value === "exclude") excluded.push(key);
  }
  return { included, excluded };
}

export function loadVisibleInventoryColumns(): InventoryColumnKey[] {
  if (typeof window === "undefined") return DEFAULT_INVENTORY_COLUMNS;
  try {
    const raw = window.localStorage.getItem(INVENTORY_COLUMN_STORAGE_KEY);
    if (!raw) return DEFAULT_INVENTORY_COLUMNS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_INVENTORY_COLUMNS;
    const valid = parsed.filter((value): value is InventoryColumnKey =>
      DEFAULT_INVENTORY_COLUMNS.includes(value as InventoryColumnKey),
    );
    if (!valid.includes("item")) valid.unshift("item");
    return valid.length > 0 ? valid : DEFAULT_INVENTORY_COLUMNS;
  } catch {
    return DEFAULT_INVENTORY_COLUMNS;
  }
}

export function resolveRecordPath(rec: FullCatalogRecord): string {
  return String(
    rec?.path ??
      readRawField(readRawField(rec?.raw, "rawLotus"), "uniqueName") ??
      readRawField(readRawField(rec?.raw, "rawWfcd"), "uniqueName") ??
      "",
  );
}

export function isModularAssemblyPartCatalogId(id: CatalogId): boolean {
  const rec = FULL_CATALOG.recordsById[id];
  if (!rec) return false;

  return isModularAssemblyPartPath(resolveRecordPath(rec));
}

export { isModularMasteryDriverPath };

export type CategoryMeta = {
  main: string;
  sub: string | null;
};

export function splitCategory(raw: string): CategoryMeta {
  const norm = normalize(raw ?? "");
  if (!norm) {
    return { main: "", sub: null };
  }

  const parts = norm.split("-");
  const main = parts[0] ?? "";
  const sub = parts.length > 1 ? parts.slice(1).join("-") : null;
  return { main, sub };
}

export type Classification = {
  groups: Set<PrimaryTab>;

  warframesVehiclesSub: Set<Exclude<WarframesVehiclesTab, "all">>;
  companionsSub: Set<Exclude<CompanionsTab, "all">>;
  specialSub: Set<SpecialInventoryTab>;

  weaponClasses: Set<WeaponClassTab>;
  weaponTypesByClass: Partial<Record<WeaponClassTab, Set<string>>>;

  isResource: boolean;
  isComponent: boolean;
};

export function emptyClassification(): Classification {
  return {
    groups: new Set<PrimaryTab>(),
    warframesVehiclesSub: new Set(),
    companionsSub: new Set(),
    specialSub: new Set(),
    weaponClasses: new Set(),
    weaponTypesByClass: {
      primary: new Set(),
      secondary: new Set(),
      melee: new Set(),
      companion: new Set(),
    },
    isResource: false,
    isComponent: false,
  };
}

export const WEAPON_TYPE_BLOCKLIST = new Set<string>([
  "weapon",
  "weapons",
  "gun",
  "guns",
  "melee",
  "primary",
  "secondary",
  "archgun",
  "archguns",
  "tome",
  "tomes",
  "speargun",
  "spearguns",
  "kitgun",
  "kitguns",
]);

export function classifyFromCategories(categories: string[]): Classification {
  const cls = emptyClassification();

  const metas = categories.map(splitCategory).filter((m) => m.main.length > 0);

  const mains = new Set<string>(metas.map((m) => m.main));

  // Special inventory families that need dedicated, discoverable filters.
  for (const rawCategory of categories) {
    const category = normalize(rawCategory);
    const compactCategory = category.replace(/[\s_-]+/g, "");
    const special = category.includes("k drive") || category.includes("kdrive") || compactCategory.includes("kdrive")
      ? "kdrives"
      : category.includes("archon shard") || category.includes("archonshard")
        ? "archonShards"
        : category === "amp" || category === "amps" || category.includes("amp part")
          ? "amps"
          : category.includes("companion claw") || category.includes("companionclaw") || category === "beast claw" || category === "beast claws"
            ? "companionClaws"
            : category === "forma" || category.startsWith("forma ") || category.includes("umbra forma") || category.includes("aura forma") || category.includes("stance forma") || category.includes("omni forma")
              ? "forma"
              : null;
    if (special) {
      cls.groups.add("special");
      cls.specialSub.add(special);
    }
  }

  // Warframes & Vehicles
  for (const m of metas) {
    if (m.main === "warframe" || m.main === "warframes") {
      cls.groups.add("warframesVehicles");
      cls.warframesVehiclesSub.add("warframes");
    }
    if (m.main === "archwing" || m.main === "archwings") {
      cls.groups.add("warframesVehicles");
      cls.warframesVehiclesSub.add("archwings");
    }
    if (
      m.main === "necramech" ||
      m.main === "necramechs" ||
      m.main === "mech" ||
      m.main === "mechs"
    ) {
      cls.groups.add("warframesVehicles");
      cls.warframesVehiclesSub.add("necramechs");
    }
  }

  // Companions
  for (const m of metas) {
    if ((m.main === "pet" || m.main === "pets") && m.sub) {
      const first = normalize(m.sub).split("-")[0];
      if (first === "kavat") {
        cls.groups.add("companions");
        cls.companionsSub.add("kavat");
      } else if (first === "kubrow") {
        cls.groups.add("companions");
        cls.companionsSub.add("kubrow");
      } else if (first === "moa") {
        cls.groups.add("companions");
        cls.companionsSub.add("moa");
      } else if (first === "hound") {
        cls.groups.add("companions");
        cls.companionsSub.add("hound");
      } else if (first === "sentinel") {
        cls.groups.add("companions");
        cls.companionsSub.add("sentinel");
      } else if (first === "vulpaphyla") {
        cls.groups.add("companions");
        cls.companionsSub.add("vulpaphyla");
      } else if (first === "predasite") {
        cls.groups.add("companions");
        cls.companionsSub.add("predasite");
      }
    }

    if (
      m.main === "kavat" ||
      m.main === "kubrow" ||
      m.main === "moa" ||
      m.main === "hound" ||
      m.main === "vulpaphyla" ||
      m.main === "predasite"
    ) {
      cls.groups.add("companions");
      cls.companionsSub.add(m.main as Exclude<CompanionsTab, "all">);
    }
  }

  // Resources / Components (conservative)
  for (const m of metas) {
    const main = m.main;

    if (
      main === "resource" ||
      main === "resources" ||
      main === "material" ||
      main === "materials"
    ) {
      cls.groups.add("resources");
      cls.isResource = true;
    }

    if (
      main === "component" ||
      main === "components" ||
      main === "part" ||
      main === "parts" ||
      main === "blueprint" ||
      main === "blueprints"
    ) {
      cls.groups.add("components");
      cls.isComponent = true;
    }
  }

  // Weapons: class from plain category presence
  if (mains.has("primary")) cls.weaponClasses.add("primary");
  if (mains.has("secondary")) cls.weaponClasses.add("secondary");
  if (mains.has("melee")) cls.weaponClasses.add("melee");

  if (cls.weaponClasses.size > 0) {
    cls.groups.add("weapons");
  }

  // Explicit structured weapon subtypes: `primary-*`, `secondary-*`, `melee-*`
  for (const m of metas) {
    if (m.main === "primary" || m.main === "secondary" || m.main === "melee") {
      const wc = m.main as WeaponClassTab;
      if (m.sub) {
        if (!cls.weaponTypesByClass[wc]) cls.weaponTypesByClass[wc] = new Set();
        cls.weaponTypesByClass[wc]!.add(normalize(m.sub));
      }
    }
  }

  // Add "type-like" categories based on other categories
  const otherTypeCandidates = new Set<string>();

  for (const m of metas) {
    if (m.main === "primary" || m.main === "secondary" || m.main === "melee")
      continue;
    if (m.main === "pet") continue;

    const main = m.main;
    if (!main || WEAPON_TYPE_BLOCKLIST.has(main)) continue;

    if (
      main === "warframe" ||
      main === "warframes" ||
      main === "archwing" ||
      main === "archwings" ||
      main === "necramech" ||
      main === "necramechs" ||
      main === "mech" ||
      main === "mechs" ||
      main === "resource" ||
      main === "resources" ||
      main === "material" ||
      main === "materials" ||
      main === "component" ||
      main === "components" ||
      main === "part" ||
      main === "parts" ||
      main === "blueprint" ||
      main === "blueprints" ||
      main === "kavat" ||
      main === "kubrow" ||
      main === "moa" ||
      main === "hound" ||
      main === "sentinel" ||
      main === "sentinels"
    ) {
      continue;
    }

    otherTypeCandidates.add(main);
  }

  for (const wc of cls.weaponClasses) {
    if (!cls.weaponTypesByClass[wc]) cls.weaponTypesByClass[wc] = new Set();
    for (const t of otherTypeCandidates) {
      cls.weaponTypesByClass[wc]!.add(t);
    }
  }

  // Explicit coercions
  if (mains.has("archgun") || mains.has("archguns")) {
    cls.groups.add("weapons");
    cls.weaponClasses.add("primary");
    if (!cls.weaponTypesByClass.primary)
      cls.weaponTypesByClass.primary = new Set();
    cls.weaponTypesByClass.primary!.add("archgun");
  }

  if (mains.has("speargun") || mains.has("spearguns")) {
    cls.groups.add("weapons");
    cls.weaponClasses.add("primary");
    if (!cls.weaponTypesByClass.primary)
      cls.weaponTypesByClass.primary = new Set();
    cls.weaponTypesByClass.primary!.add("speargun");
  }

  if (mains.has("tome") || mains.has("tomes")) {
    cls.groups.add("weapons");
    cls.weaponClasses.add("secondary");
    if (!cls.weaponTypesByClass.secondary)
      cls.weaponTypesByClass.secondary = new Set();
    cls.weaponTypesByClass.secondary!.add("tome");
  }

  if (mains.has("kitgun") || mains.has("kitguns")) {
    cls.groups.add("weapons");
    cls.weaponClasses.add("secondary");
    if (!cls.weaponTypesByClass.secondary)
      cls.weaponTypesByClass.secondary = new Set();
    cls.weaponTypesByClass.secondary!.add("kitgun");
  }

  return cls;
}

export function getRawStringsForHeuristics(id: CatalogId, rec: FullCatalogRecord): string {
  const parts: string[] = [];

  parts.push(String(id));

  const raw = asRecord(rec?.raw);
  const wfcd = asRecord(raw?.rawWfcd);
  const lotus = asRecord(raw?.rawLotus);

  // Common names in various merges
  const uniq =
    typeof wfcd?.uniqueName === "string"
      ? wfcd.uniqueName
      : typeof lotus?.uniqueName === "string"
        ? lotus.uniqueName
        : typeof raw?.uniqueName === "string"
          ? raw.uniqueName
          : "";

  const type =
    typeof wfcd?.type === "string"
      ? wfcd.type
      : typeof lotus?.type === "string"
        ? lotus.type
        : typeof raw?.type === "string"
          ? raw.type
          : "";

  const productCategory =
    typeof wfcd?.productCategory === "string"
      ? wfcd.productCategory
      : typeof lotus?.productCategory === "string"
        ? lotus.productCategory
        : "";

  const category =
    typeof wfcd?.category === "string"
      ? wfcd.category
      : typeof lotus?.category === "string"
        ? lotus.category
        : "";

  parts.push(uniq, type, productCategory, category);

  return normalize(parts.filter(Boolean).join(" | "));
}

export function isCompanionLikeByRawHeuristic(h: string): boolean {
  // Be strict. Do NOT match generic words like "vulpaphyla" or "predasite" here,
  // because many non-companion items contain those words (tags, floofs, lures, glyphs).
  return (
    h.includes("/types/friendly/pets/") ||
    h.includes("catbrowpetpowersuit") ||
    h.includes("kubrowpetpowersuit") ||
    h.includes("petpowersuit") ||
    h.includes("sentinel") ||
    h.includes("moa") ||
    h.includes("hound")
  );
}

export function coerceCompanionSubtypeFromHeuristic(
  catalogId: string,
  rec: FullCatalogRecord,
): Exclude<CompanionsTab, "all"> | null {
  const idh = normalize(String(catalogId));
  const name = normalize(String(rec?.displayName ?? ""));

  // Vulpaphylas: internally "InfestedCatbrowPetPowerSuit" (and BaseInfestedCatbrowPetPowerSuit)
  // The sample shows these live under: /Types/Friendly/Pets/CreaturePets/*InfestedCatbrowPetPowerSuit
  if (
    (idh.includes("/types/friendly/pets/") &&
      idh.includes("infestedcatbrowpetpowersuit")) ||
    (idh.includes("/types/friendly/pets/creaturepets/") &&
      idh.includes("catbrow") &&
      idh.includes("powersuit")) ||
    (name.includes("vulpaphyla") &&
      idh.includes("/types/friendly/pets/") &&
      idh.includes("powersuit"))
  ) {
    return "vulpaphyla";
  }

  // Predasites: internally "InfestedKubrowPetPowerSuit" (common pattern)
  if (
    (idh.includes("/types/friendly/pets/") &&
      idh.includes("infestedkubrowpetpowersuit")) ||
    (name.includes("predasite") &&
      idh.includes("/types/friendly/pets/") &&
      idh.includes("powersuit"))
  ) {
    return "predasite";
  }

  // Normal buckets (avoid name-only matches unless it’s clearly a pet powersuit)
  if (idh.includes("catbrow") && idh.includes("powersuit")) return "kavat";
  if (idh.includes("kubrow") && idh.includes("powersuit")) return "kubrow";
  if (idh.includes("moa") && idh.includes("powersuit")) return "moa";
  if (idh.includes("hound") && idh.includes("powersuit")) return "hound";
  if (idh.includes("sentinel")) return "sentinel";

  return null;
}

export function isCompanionWeaponByCatalogId(catalogId: string): boolean {
  const h = normalize(String(catalogId));

  // Beast/robot/sentinel weapons stored under the Pets namespace
  if (h.includes("/types/friendly/pets/") && h.includes("/beastweapons/"))
    return true;
  if (h.includes("/types/friendly/pets/") && h.includes("/robotweapons/"))
    return true;
  if (h.includes("/types/friendly/pets/") && h.includes("/sentinelweapons/"))
    return true;

  // Sentinel weapons stored directly under /Types/Sentinels/SentinelWeapons/
  // (e.g. Artax, Deth Machine Rifle, Deconstructor)
  if (h.includes("/types/sentinels/sentinelweapons/")) return true;

  // Common naming fragments
  if (h.includes("petweapon")) return true;

  return false;
}

export function isRelicProjectionItem(catalogId: CatalogId, rec: FullCatalogRecord): boolean {
  const cid = String(catalogId);
  if (/\/Types\/Game\/Projections\//i.test(cid)) return true;

  const raw = asRecord(rec?.raw);
  const rawWfcd = asRecord(raw?.rawWfcd);
  const rawLotus = asRecord(raw?.rawLotus);
  const wfcdName =
    rawWfcd?.uniqueName ?? rawWfcd?.unique_name ?? null;
  const lotusName =
    rawLotus?.uniqueName ?? rawLotus?.unique_name ?? null;

  const u = String(wfcdName ?? lotusName ?? "");
  return /\/Types\/Game\/Projections\//i.test(u);
}

export function relicTierFromName(displayName: string): string | null {
  const s = normalize(String(displayName ?? ""));
  if (s.startsWith("lith ")) return "lith";
  if (s.startsWith("meso ")) return "meso";
  if (s.startsWith("neo ")) return "neo";
  if (s.startsWith("axi ")) return "axi";
  return null;
}

export function isBaseTemplateCompanion(catalogId: string, rec: FullCatalogRecord): boolean {
  const idh = normalize(String(catalogId));
  const name = String(rec?.displayName ?? "");
  const isAllCaps = name.length > 0 && name === name.toUpperCase();

  // Only consider pet powersuits; avoids floofs/tags/lures/glyphs etc.
  const isPetPowerSuit =
    idh.includes("/types/friendly/pets/") && idh.includes("powersuit");

  // Common base/template naming
  const looksLikeBaseById = /\/base[a-z0-9_]*powersuit$/i.test(
    String(catalogId),
  );
  const hasBaseFragment =
    idh.includes("baseinfested") ||
    idh.includes("/base") ||
    idh.includes("basepredasite");

  return (
    isPetPowerSuit && (looksLikeBaseById || (hasBaseFragment && isAllCaps))
  );
}

export function isRelicProjection(catalogId: string, rec: FullCatalogRecord): boolean {
  const cid = String(catalogId);

  if (/\/Types\/Game\/Projections\//i.test(cid)) return true;

  const raw = asRecord(rec?.raw);
  const rawWfcd = asRecord(raw?.rawWfcd);
  const rawLotus = asRecord(raw?.rawLotus);
  const wfcdName =
    rawWfcd?.uniqueName ?? rawWfcd?.unique_name ?? null;
  const lotusName =
    rawLotus?.uniqueName ?? rawLotus?.unique_name ?? null;

  const u = String(wfcdName ?? lotusName ?? "");
  return /\/Types\/Game\/Projections\//i.test(u);
}

export function isBaseTemplateRelic(catalogId: string, rec: FullCatalogRecord): boolean {
  // Hide base placeholder relic items like "Neo Relic", "Axi Relic", etc.
  // Keep actual projections like "Axi A1 Intact" etc.
  const name = String(rec?.displayName ?? "").trim();
  if (!name) return false;

  // Only apply to actual projection relic entities (avoid hiding unrelated cosmetics/strings)
  if (!isRelicProjection(String(catalogId), rec)) return false;

  // Exact generic base names
  if (/^(Lith|Meso|Neo|Axi)\s+Relic$/i.test(name)) return true;
  if (/^Void\s+Relic$/i.test(name)) return true;

  // Defensive: some base templates are ALLCAPS and very short
  const isAllCaps = name.length > 0 && name === name.toUpperCase();
  if (isAllCaps && /relic/i.test(name) && name.length <= 12) return true;

  return false;
}

/**
 * Minimal fallback classifier:
 * If WFCD categories aren’t sufficient (common for Resources/Components),
 * also use rec.raw.type to bucket.
 */
export function classifyFromRecord(catalogId: string, rec: FullCatalogRecord): Classification {
  const categories = Array.isArray(rec?.categories)
    ? (rec.categories as string[])
    : [];
  const cls = classifyFromCategories(categories);
  const pathLower = normalize(String(rec?.path ?? catalogId));

  // Companion weapons (sentinel, beast, robot) get their own "companion" weapon class tab.
  // IMPORTANT: clear all other weapon classes so they don't bleed into Primary/Secondary/Melee.
  if (isCompanionWeaponByCatalogId(catalogId)) {
    cls.groups.delete("companions");
    cls.companionsSub.clear();
    // Remove from unknown non-companion weapon classes
    cls.weaponClasses.clear();
    cls.weaponTypesByClass = { companion: new Set() };

    cls.groups.add("weapons");
    cls.weaponClasses.add("companion");
    if (
      pathLower.includes("/types/friendly/pets/beastweapons/") &&
      !pathLower.includes("/stances/")
    ) {
      cls.groups.add("special");
      cls.specialSub.add("companionClaws");
    }

    return cls;
  }

  const rawTypeValue = readRawField(rec?.raw, "type");
  const rawType =
    typeof rawTypeValue === "string" ? normalize(rawTypeValue) : "";

  if (rawType === "resource") {
    cls.groups.add("resources");
    cls.isResource = true;
  }

  if (
    pathLower.includes("/railjackmiscitems/") ||
    pathLower.includes("/crewship/railjack/") ||
    pathLower.includes("/railjackresourcerecipes/")
  ) {
    cls.groups.add("railjack");
  }

  if (
    rawType === "blueprint" ||
    rawType === "component" ||
    rawType === "part"
  ) {
    cls.groups.add("components");
    cls.isComponent = true;
  }

  // Canonical Lotus-path rules for modular non-mastery components and special inventory families.
  // Never match bare substrings like "kdrive", " amp", or "forma" against arbitrary paths/names
  // (which falsely match AnimalTagInfestedKdrive*, AbilityStrengthForMaxHealth, Amprex, Detonite Ampule, etc.).
  const rawPath = String(rec?.path ?? catalogId).replace(/^(?:items|mods):/i, "");
  const rawPathLower = rawPath.toLowerCase();

  // Modular Zaw Links (Balance) and Grips (Handle) are crafting components, not standalone melee weapons.
  if (isZawNonStrikeComponentPath(rawPath)) {
    cls.groups.delete("weapons");
    cls.weaponClasses.clear();
    cls.weaponTypesByClass = {
      primary: new Set(),
      secondary: new Set(),
      melee: new Set(),
      companion: new Set(),
    };
    cls.groups.add("components");
    cls.isComponent = true;
  }

  if (
    rawPathLower.includes("/types/vehicles/hoverboard/") &&
    !rawPathLower.includes("lotusgildhoverboard")
  ) {
    cls.groups.add("special");
    cls.specialSub.add("kdrives");
  }
  if (rawPathLower.includes("/types/gameplay/narmersorties/archoncrystal")) {
    cls.groups.add("special");
    cls.specialSub.add("archonShards");
  }
  if (
    (rawPathLower.includes("/operatoramplifiers/") && !rawPathLower.includes("operatorgildamp")) ||
    rawPathLower === "/lotus/weapons/operator/pistols/drifterpistol/drifterpistolplayerweapon"
  ) {
    cls.groups.add("special");
    cls.specialSub.add("amps");
  }
  if (
    rawPathLower.includes("/types/friendly/pets/beastweapons/") &&
    !rawPathLower.includes("/stances/")
  ) {
    cls.groups.add("special");
    cls.specialSub.add("companionClaws");
  }
  if (
    /\/Types\/Items\/MiscItems\/Forma(?:Aura|Stance|Umbra|Omega)?$/i.test(rawPath) ||
    /\/Types\/Recipes\/Components\/(?:Umbra)?Forma(?:Aura|Stance|Omega)?Blueprint$/i.test(rawPath)
  ) {
    cls.groups.add("special");
    cls.specialSub.add("forma");
  }

  // WFCD sometimes encodes materials as type="Misc"
  const mains = new Set(categories.map((c) => splitCategory(c).main));
  if (!cls.isResource && rawType === "misc" && mains.has("misc")) {
    cls.groups.add("resources");
    cls.isResource = true;
  }

  // Heuristic companion detection + subtype fix-ups.
  // Needed because some companion entities have weak/empty categories (e.g. base VULPAPHYLA powersuit).
  {
    const h = getRawStringsForHeuristics(catalogId as CatalogId, rec);

    const cid = normalize(String(catalogId));
    const isPetEntity =
      cid.includes("/types/friendly/pets/") &&
      (cid.includes("powersuit") || h.includes("petpowersuit"));

    // If it is clearly a pet entity, ensure it is in Companions even if categories were empty.
    if (isPetEntity && isCompanionLikeByRawHeuristic(h)) {
      cls.groups.add("companions");
    }

    if (cls.groups.has("companions")) {
      const sub = coerceCompanionSubtypeFromHeuristic(catalogId, rec);
      if (sub) {
        // If it was previously classified as kavat via `pet-kavat`, replace it.
        cls.companionsSub.delete("kavat");
        cls.companionsSub.add(sub);
      }
    }
  }

  return cls;
}

/** Items that contribute to mastery rank when leveled */
export function isMasterableItem(cls: Classification, path?: string): boolean {
  if (path && isModularAssemblyPartCatalogId(`items:${path}` as CatalogId)) {
    return isModularMasteryDriverPath(path);
  }
  return (
    cls.groups.has("warframesVehicles") ||
    cls.groups.has("weapons") ||
    cls.groups.has("companions")
  );
}

export function isOverLevelWeaponPath(path: string): boolean {
  return OVERLEVEL_WEAPON_PATHS.has(path);
}

export function isIncarnonCatalogRecord(rec: FullCatalogRecord): boolean {
  const rawPath = resolveRecordPath(rec).toLowerCase();
  const displayName = String(rec?.displayName ?? readRawField(rec?.raw, "name") ?? "").trim().toLowerCase();
  const tagSets = [
    readRawField(rec, "tags"),
    readRawField(rec?.raw, "tags"),
    readRawField(readRawField(rec?.raw, "rawWfcd"), "tags"),
    readRawField(readRawField(rec?.raw, "rawLotus"), "tags"),
  ];

  const hasIncarnonTag = tagSets.some((tags) =>
    Array.isArray(tags) && tags.some((tag) => String(tag).trim().toLowerCase() === "incarnon"),
  );

  if (hasIncarnonTag) return true;
  if (rawPath.includes("/incarnonadapters/")) return true;
  if (displayName.includes("incarnon genesis")) return true;

  return false;
}

