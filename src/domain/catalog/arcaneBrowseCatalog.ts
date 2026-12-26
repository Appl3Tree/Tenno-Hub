import { isNonPlayableCatalogRecord, isRecordUnresolvedReleaseHold } from "./unreleasedCatalogRecords";

export type ArcaneBrowseCategory = "warframe" | "operator" | "amps" | "tektolyst" | "primary" | "secondary" | "melee" | "kitguns" | "zaws";

export interface ArcaneBrowseEntry {
  path: string;
  name: string;
  categories?: string[];
  data?: {
    FusionLimit?: string;
    ItemCompatibility?: string;
    Upgrades?: ArcaneBrowseUpgrade[];
    ExtraUpgrades?: ArcaneBrowseUpgrade[];
  };
  arcaneCategory?: ArcaneBrowseCategory;
  maxRank?: number;
}

export interface ArcaneBrowseUpgrade {
  UpgradeType?: string;
  Value?: number;
  DisplayAsPercent?: number;
  LocKeyWordScript?: Record<string, number[] | string | unknown>;
}

export interface ArcaneBrowseSource {
  uniqueName?: unknown;
  name?: unknown;
  category?: unknown;
  type?: unknown;
  levelStats?: unknown;
  wikiaUrl?: unknown;
}

const CATEGORY_BY_TYPE: Record<string, ArcaneBrowseCategory> = {
  "warframe arcane": "warframe",
  "operator arcane": "operator",
  "amp arcane": "amps",
  "tektolyst arcane": "tektolyst",
  "tektolyst artifact": "tektolyst",
  "primary arcane": "primary",
  "bow arcane": "primary",
  "shotgun arcane": "primary",
  "secondary arcane": "secondary",
  "melee arcane": "melee",
  "kitgun arcane": "kitguns",
  "zaw arcane": "zaws",
};

export function isBrowsableWfcdArcane(source: ArcaneBrowseSource): boolean {
  if (source.category !== "Arcanes" || typeof source.uniqueName !== "string" || !source.uniqueName.startsWith("/Lotus/") ||
    typeof source.name !== "string" || !source.name.trim() || !Array.isArray(source.levelStats) || !source.levelStats.length) return false;
  const type = typeof source.type === "string" ? source.type.trim().toLowerCase() : "";
  // WFCD also contains old internal arcane records without a Wiki page or a usable type.
  return Boolean(CATEGORY_BY_TYPE[type] || (typeof source.wikiaUrl === "string" && source.wikiaUrl.length > 0));
}

export function buildArcaneBrowseEntries(
  legacy: Record<string, unknown>,
  wfcd: readonly ArcaneBrowseSource[],
): ArcaneBrowseEntry[] {
  const entries = new Map<string, ArcaneBrowseEntry>();
  for (const [path, value] of Object.entries(legacy)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    if (isNonPlayableCatalogRecord(path) || isRecordUnresolvedReleaseHold(path)) continue;
    const entry = { ...value, path } as ArcaneBrowseEntry;
    if (typeof entry.name !== "string" || !entry.name) continue;
    if (entry.categories?.[0] === "arcane" ||
      (entry.categories?.[0] === "mod" && entry.data?.ItemCompatibility === "/Lotus/Powersuits/Operator/OperatorSuit")) {
      entries.set(path, entry);
    }
  }
  for (const source of wfcd) {
    if (!isBrowsableWfcdArcane(source)) continue;
    const path = source.uniqueName as string;
    if (isNonPlayableCatalogRecord(path) || isRecordUnresolvedReleaseHold(path)) continue;
    const type = typeof source.type === "string" ? source.type.trim().toLowerCase() : "";
    const legacyEntry = entries.get(path);
    entries.set(path, {
      ...legacyEntry,
      path,
      name: source.name as string,
      categories: legacyEntry?.categories ?? ["arcane"],
      arcaneCategory: CATEGORY_BY_TYPE[type] ?? legacyEntry?.arcaneCategory,
      maxRank: (source.levelStats as unknown[]).length - 1,
    });
  }
  return [...entries.values()];
}
