import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import type { getAcquisitionByCatalogId as GetAcquisitionByCatalogIdFn } from "../../catalog/items/itemAcquisition";
import type {
  CatalogSourceAccessState,
  getWfcdRequirementRecipes as GetWfcdRequirementRecipesFn,
} from "../../domain/logic/sharedRequirementCatalog";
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

export function inventoryRowSourceSpecificityScore(
  row: Pick<Row, "id">,
  getAcquisition?: typeof GetAcquisitionByCatalogIdFn,
): number {
  const acquisition = getAcquisition?.(row.id);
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

export function preferInventoryRow(
  a: Row,
  b: Row,
  getAcquisition?: typeof GetAcquisitionByCatalogIdFn,
  getFastSpecificity?: (id: CatalogId) => number,
): Row {
  const specificityA = getAcquisition
    ? inventoryRowSourceSpecificityScore(a, getAcquisition)
    : (getFastSpecificity?.(a.id) ?? 0);
  const specificityB = getAcquisition
    ? inventoryRowSourceSpecificityScore(b, getAcquisition)
    : (getFastSpecificity?.(b.id) ?? 0);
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

/** Returns the unique blueprint catalog ID associated with an item when recipe data is loaded. */
export function getSiblingBlueprintCatalogId(
  catalogId: CatalogId,
  getRecipes?: typeof GetWfcdRequirementRecipesFn,
): CatalogId | null {
  if (!getRecipes) return null;
  const candidates = new Set((getRecipes()[String(catalogId)] ?? [])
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
export type AccessFilter = "all" | CatalogSourceAccessState;

export const CATALOG_ACCESS_STATE_META: Record<
  CatalogSourceAccessState,
  { label: string; defaultExplanation: string; badgeTone: string; textTone: string; sectionTitle: string }
> = {
  available: {
    label: "Available",
    defaultExplanation: "All prerequisites met or farmable now.",
    badgeTone: "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
    textTone: "text-[color:var(--wf-success)]",
    sectionTitle: "Available",
  },
  partial: {
    label: "Partial",
    defaultExplanation: "Some routes are available; other alternate routes require progression.",
    badgeTone: "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
    textTone: "text-[color:var(--wf-warning)]",
    sectionTitle: "Some routes locked",
  },
  blocked: {
    label: "Locked",
    defaultExplanation: "Missing progression prerequisites.",
    badgeTone: "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]",
    textTone: "text-[color:var(--wf-danger)]",
    sectionTitle: "Missing prerequisites",
  },
  vaulted: {
    label: "Vaulted",
    defaultExplanation: "Vaulted Prime Relic source (owned relics remain openable).",
    badgeTone: "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
    textTone: "text-[color:var(--wf-warning)]",
    sectionTitle: "Prime Vault",
  },
  limited: {
    label: "Limited",
    defaultExplanation: "Rotating vendor (Baro, Varzia, Nightwave) or limited-time event.",
    badgeTone: "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
    textTone: "text-[color:var(--wf-accent-text)]",
    sectionTitle: "Rotating or event-limited",
  },
  retired: {
    label: "Retired",
    defaultExplanation: "Retired, Founders-exclusive, or no longer obtainable.",
    badgeTone: "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
    textTone: "text-[color:var(--wf-text-muted)]",
    sectionTitle: "Retired or unavailable",
  },
  market: {
    label: "Market",
    defaultExplanation: "Available via Platinum or TennoGen Market purchase.",
    badgeTone: "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
    textTone: "text-[color:var(--wf-info)]",
    sectionTitle: "Market purchase",
  },
  unknown: {
    label: "Unknown",
    defaultExplanation: "No structured source recorded yet.",
    badgeTone: "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
    textTone: "text-[color:var(--wf-text-muted)]",
    sectionTitle: "Requirements unknown",
  },
};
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

