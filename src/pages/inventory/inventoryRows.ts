import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { getAcquisitionByCatalogId } from "../../catalog/items/itemAcquisition";
import { getWfcdRequirementRecipes } from "../../domain/logic/sharedRequirementCatalog";
import { type SafeToSellProtectionKey, type WeaponIngredientUse } from "../../domain/logic/safeToSell";
import { type Classification } from "./inventoryClassification";

export function inventorySearchAliases(row: Pick<Row, "label" | "cls">): string[] {
  const aliases: string[] = [];

  if (row.cls.isComponent && !/\sblueprint$/i.test(row.label)) {
    aliases.push(`${row.label} Blueprint`);
  }

  return aliases;
}

export function inventoryRowDuplicatePenalty(row: Pick<Row, "path" | "label">): number {
  const path = row.path.toLowerCase();
  let penalty = 0;

  if (path.includes("pvpvariant")) penalty += 1000;
  if (path.includes("/storeitems/")) penalty += 700;
  if (path.includes("starterpack")) penalty += 500;
  if (path.includes("tutorial")) penalty += 500;
  if (path.includes("junctionreward")) penalty += 500;
  if (path.includes("rewarditem")) penalty += 450;
  if (path.includes("bundle")) penalty += 400;
  if (path.includes("consumable")) penalty += 300;
  if (path.includes("wounded")) penalty += 300;
  if (path.includes("/base")) penalty += 250;
  if (path.includes("free")) penalty += 150;
  if (path.includes("fixed")) penalty += 150;

  return penalty;
}

export function inventoryRowSourceSpecificityScore(row: Pick<Row, "id">): number {
  const acquisition = getAcquisitionByCatalogId(row.id);
  const sources = acquisition?.sources ?? [];
  let score = 0;

  for (const source of sources) {
    if (source.startsWith("data:quest/")) score += 100;
    else if (source.startsWith("data:events/")) score += 60;
    else if (source.startsWith("data:dojo/") || source.startsWith("data:clan/")) score += 50;
    else if (source.startsWith("data:vendor/")) score += 40;
    else if (source === "data:crafting") score -= 5;
    else if (source === "data:market/platinum") score -= 3;
    else score += 1;
  }

  return score;
}

export function preferInventoryRow(a: Row, b: Row): Row {
  const specificityA = inventoryRowSourceSpecificityScore(a);
  const specificityB = inventoryRowSourceSpecificityScore(b);
  if (specificityA !== specificityB) return specificityA > specificityB ? a : b;

  const penaltyA = inventoryRowDuplicatePenalty(a);
  const penaltyB = inventoryRowDuplicatePenalty(b);
  if (penaltyA !== penaltyB) return penaltyA < penaltyB ? a : b;
  if (a.path.length !== b.path.length) return a.path.length < b.path.length ? a : b;
  return String(a.id).localeCompare(String(b.id)) <= 0 ? a : b;
}

/** Resolve mastery status supporting both catalog ID keys and legacy Lotus path keys */
export function checkMastered(
  mastered: Record<string, boolean>,
  overLevelMastered: Record<string, boolean>,
  catalogId: string,
  path: string,
): boolean {
  return (
    mastered[catalogId] === true ||
    mastered[path] === true ||
    overLevelMastered[catalogId] === true ||
    overLevelMastered[path] === true
  );
}

/** Returns true if the given Lotus path is an overlevel weapon. */
export function getSiblingBlueprintCatalogId(catalogId: CatalogId): CatalogId | null {
  const candidates = new Set((getWfcdRequirementRecipes()[String(catalogId)] ?? [])
    .flatMap((recipe) => recipe.blueprints.map((blueprint) => blueprint.itemId)));
  if (candidates.size !== 1) return null;
  const exactBlueprintId = [...candidates][0] as CatalogId;
  return FULL_CATALOG.recordsById[exactBlueprintId] ? exactBlueprintId : null;
}

export type Row = {
  id: CatalogId;
  label: string;
  value: number;
  categories: string[];
  cls: Classification;
  path: string; // raw Lotus path — used for backward-compat mastery lookup
  isMasterable: boolean;
  isOverLevel: boolean; // true for Kuva/Tenet/Coda/Paracesis weapons
  itemType: string;
  releaseDate?: string;
  masteryReq: number;
  isPrime: boolean;
  isVaulted: boolean;
};

export type SellSafetyInfo = {
  protectionKeys: SafeToSellProtectionKey[];
  weaponRecipeUses: WeaponIngredientUse[];
  activeGoalNeeds: ActiveGoalRequirement[];
};

export type ActiveGoalRequirement = {
  goalId: string;
  goalName: string;
    kind: "goal target" | "recipe input";
  quantity: number;
  owned: number;
  pending: number;
  planned: number;
  remaining: number;
};

export function isSafeToSellSlotBearingRow(row: Row): boolean {
  if (row.cls.groups.has("components")) return false;
  if (row.cls.groups.has("resources")) return false;
  if (row.cls.groups.has("railjack")) return false;

  return (
    row.cls.groups.has("warframesVehicles") ||
    row.cls.groups.has("weapons") ||
    row.cls.groups.has("companions")
  );
}

// Stable fallback references — avoids creating new objects on every render in ?? fallbacks
// which would cause useSyncExternalStore to detect a new snapshot reference and loop.
export const EMPTY_BOOL_RECORD: Record<string, boolean> = {};
export const EMPTY_NUM_RECORD: Record<string, number> = {};
export const EMPTY_ARCANE_RANKS: Record<string, Record<string, number>> = {};
export const EMPTY_ARRAY: never[] = [];

// 5.2 Filter mode types
export type OwnershipFilter = "all" | "owned" | "unowned" | "mastered";
export type AccessFilter = "all" | "available" | "partial" | "blocked" | "unknown";
export type MrColumnFilterMode = "all" | "exists" | "equals" | "lte" | "gte";
export type MasteredColumnFilter = "all" | "mastered" | "unmastered" | "na";
export type ReleaseColumnFilterMode = "all" | "exists" | "before" | "after";
export type VariantFilter = "prime" | "vaulted";
export type SafeToSellViewMode = "all" | "safe" | "protected";

export const DEFAULT_SAFE_TO_SELL_PROTECTIONS: Record<SafeToSellProtectionKey, boolean> = {
  eventItems: true,
  invasionRewards: true,
  questRewards: true,
  incarnonItems: true,
  stalkerAssassinDrops: true,
  progenitorWeapons: true,
  factionPurchases: true,
  dojoResearch: true,
  nightwaveOfferings: true,
  weaponIngredients: true,
};

