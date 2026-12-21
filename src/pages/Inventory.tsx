// ===== FILE: src/pages/Inventory.tsx =====
// src/pages/Inventory.tsx
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FULL_CATALOG,
  type CatalogId,
} from "../domain/catalog/loadFullCatalog";
import { useTrackerStore } from "../store/store";
import {
  safeInt,
  type TagFilterState,
} from "./inventory/inventoryFormatters";
import {
  TabButton,
  SubTabButton,
  PillButton,
  SafeToSellModeButton,
  SafeToSellRuleChip,
  SafeToSellStatusPill,
  FilterTagButton,
} from "./inventory/InventoryDetailComponents";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import type { getAcquisitionByCatalogId as GetAcquisitionByCatalogIdFn } from "../catalog/items/itemAcquisition";
import type { getPrimeAvailabilityStatus as GetPrimeAvailabilityStatusFn } from "../domain/catalog/vaultedItems";
import { useWorldStateData } from "../lib/useWorldStateData";
import {
  SAFE_TO_SELL_PROTECTION_META,
  buildWeaponIngredientIndex,
  getSafeToSellProtectionKeys,
  type SafeToSellProtectionKey,
  type WeaponIngredientUse,
} from "../domain/logic/safeToSell";
import { WorkspaceCommandBar } from "../components/workspace/WorkspaceChrome";
import { buildSearchDetailHash, getSearchDetailRefForCatalogId } from "../domain/search/globalSearch";
import {
  COLLECTION_LEDGER_SHELL_CLASS,
  CollectionActiveFilterSummary,
  CollectionChipRail,
  CollectionFilterDisclosure,
  CollectionModeBand,
  CollectionRefineBand,
  CollectionRefineGroup,
  CollectionScrollSurface,
  CollectionUtilityPanel,
  type CollectionActiveFilter,
} from "../components/collection/CollectionLedgerShell";
import { useCollectionVirtualWindow } from "../components/collection/useCollectionVirtualWindow";
import { getAllWikiBlueprintReferencedCatalogIds, getWikiBlueprintRequirements } from "../catalog/items/wikiBlueprintRequirements";
import type {
  buildCatalogSharedRequirementPlan as BuildCatalogSharedRequirementPlanFn,
  createCatalogSourceAccessEvaluator as CreateCatalogSourceAccessEvaluatorFn,
  getWfcdRequirementRecipes as GetWfcdRequirementRecipesFn,
} from "../domain/logic/sharedRequirementCatalog";
import { getManualReleaseDateFallback } from "../catalog/items/manualReleaseDates";
import { normalize } from "./inventory/inventoryHelpers";
import {
  ALL_BY_UNIQUE,
  ensureInventorySourceMeta,
  getAllEntry,
  isStarChartCollectionSource,
} from "./inventory/inventorySourceHelpers";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../domain/items/internalFarmingRecord";
import type { loadItemAcquisitionDispositions as LoadItemAcquisitionDispositionsFn } from "../domain/items/itemAcquisitionDispositions";
import { getLoadedInventoryMeta } from "../domain/catalog/inventoryMetaLoader";
import {
  DEFAULT_INVENTORY_COLUMNS,
  EXCLUDED_INVENTORY_PATHS,
  INVENTORY_COLUMN_STORAGE_KEY,
  classifyFromRecord,
  cycleTagFilterState,
  getInventoryItemTypeLabel,
  getSortableReleaseDate,
  isBaseTemplateCompanion,
  isBaseTemplateRelic,
  isIncarnonCatalogRecord,
  isMasterableItem,
  isOverLevelWeaponPath,
  isRelicProjectionItem,
  loadVisibleInventoryColumns,
  readRawField,
  relicTierFromName,
  resolveRecordPath,
  splitTagFilterState,
  titleCase,
  type Classification,
  type CompanionsTab,
  type InventoryColumnKey,
  type PrimaryTab,
  type SortKey,
  type SpecialInventoryTab,
  type WarframesVehiclesTab,
  type WeaponClassTab,
} from "./inventory/inventoryClassification";
import {
  CATALOG_ACCESS_STATE_META,
  DEFAULT_SAFE_TO_SELL_PROTECTIONS,
  EMPTY_ARCANE_RANKS,
  EMPTY_ARRAY,
  EMPTY_BOOL_RECORD,
  EMPTY_NUM_RECORD,
  checkMastered,
  getSiblingBlueprintCatalogId,
  inventorySearchAliases,
  isSafeToSellSlotBearingRow,
  preferInventoryRow,
  type AccessFilter,
  type ActiveGoalRequirement,
  type MasteredColumnFilter,
  type MrColumnFilterMode,
  type OwnershipFilter,
  type ReleaseColumnFilterMode,
  type Row,
  type SafeToSellViewMode,
  type SellSafetyInfo,
  type VariantFilter,
} from "./inventory/inventoryRows";
import { InventorySearchAndBulkBar, InventoryTableSection } from "./inventory/inventoryTableSection";

type InventoryHeavyCatalogModules = {
  getAcquisitionByCatalogId: typeof GetAcquisitionByCatalogIdFn;
  buildCatalogSharedRequirementPlan: typeof BuildCatalogSharedRequirementPlanFn;
  createCatalogSourceAccessEvaluator: typeof CreateCatalogSourceAccessEvaluatorFn;
  getWfcdRequirementRecipes: typeof GetWfcdRequirementRecipesFn;
  getPrimeAvailabilityStatus: typeof GetPrimeAvailabilityStatusFn;
  loadItemAcquisitionDispositions: typeof LoadItemAcquisitionDispositionsFn;
};

let loadedHeavyCatalogModules: InventoryHeavyCatalogModules | null = null;
let heavyCatalogModulesPromise: Promise<InventoryHeavyCatalogModules> | null = null;

function loadInventoryHeavyCatalogModules(): Promise<InventoryHeavyCatalogModules> {
  if (loadedHeavyCatalogModules) return Promise.resolve(loadedHeavyCatalogModules);
  if (!heavyCatalogModulesPromise) {
    heavyCatalogModulesPromise = Promise.all([
      import("../catalog/items/itemAcquisition"),
      import("../domain/logic/sharedRequirementCatalog"),
      import("../domain/catalog/vaultedItems"),
      import("../domain/items/itemAcquisitionDispositions"),
    ]).then(([acqMod, reqMod, vaultedMod, dispositionsMod]) => {
      loadedHeavyCatalogModules = {
        getAcquisitionByCatalogId: acqMod.getAcquisitionByCatalogId,
        buildCatalogSharedRequirementPlan: reqMod.buildCatalogSharedRequirementPlan,
        createCatalogSourceAccessEvaluator: reqMod.createCatalogSourceAccessEvaluator,
        getWfcdRequirementRecipes: reqMod.getWfcdRequirementRecipes,
        getPrimeAvailabilityStatus: vaultedMod.getPrimeAvailabilityStatus,
        loadItemAcquisitionDispositions: dispositionsMod.loadItemAcquisitionDispositions,
      };
      return loadedHeavyCatalogModules;
    });
  }
  return heavyCatalogModulesPromise;
}

const FALLBACK_ACCESS_EVALUATOR: ReturnType<typeof CreateCatalogSourceAccessEvaluatorFn> = () => ({
  state: "available",
  missing: [],
});

const FALLBACK_PRIME_AVAILABILITY: typeof GetPrimeAvailabilityStatusFn = () => "available";

function buildInventoryCatalogIds(
  getAcquisition?: typeof GetAcquisitionByCatalogIdFn,
): CatalogId[] {
  const seen = new Set<string>(FULL_CATALOG.displayableInventoryItemIds as CatalogId[]);
  const supplemental: CatalogId[] = [];

  if (getAcquisition) {
    for (const id of FULL_CATALOG.displayableItemIds as CatalogId[]) {
      if (seen.has(id)) continue;
      const rec = FULL_CATALOG.recordsById[id];
      if (!rec?.displayName) continue;
      const cls = classifyFromRecord(String(id), rec);
      const collectionRelevant =
        cls.groups.has("warframesVehicles") ||
        cls.groups.has("companions") ||
        cls.groups.has("weapons") ||
        cls.groups.has("resources") ||
        cls.groups.has("components");
      if (!collectionRelevant) continue;
      const sources = getAcquisition(id)?.sources ?? [];
      if (!sources.some(isStarChartCollectionSource)) continue;
      seen.add(id);
      supplemental.push(id);
    }
  }

  for (const id of getAllWikiBlueprintReferencedCatalogIds()) {
    if (seen.has(id) || !FULL_CATALOG.recordsById[id]?.displayName) continue;
    seen.add(id);
    supplemental.push(id);
  }

  return [...(FULL_CATALOG.displayableInventoryItemIds as CatalogId[]), ...supplemental];
}

function buildInventoryWeaponIngredientIndex(
  getRecipes: typeof GetWfcdRequirementRecipesFn,
): Map<string, WeaponIngredientUse[]> {
  const recipesByOutput = getRecipes();
  return buildWeaponIngredientIndex({
    outputCatalogIds: Object.keys(recipesByOutput),
    getRequirements: () => [],
    getRequirementAlternatives: (outputCatalogId) => (recipesByOutput[outputCatalogId] ?? []).map((recipe) => [
      ...recipe.ingredients.map((ingredient) => ({ catalogId: ingredient.itemId, count: ingredient.count })),
      ...recipe.blueprints
        .filter((blueprint) => blueprint.consumption !== "reusable")
        .map((blueprint) => ({ catalogId: blueprint.itemId, count: blueprint.count })),
    ]),
    isWeaponCatalogId: (catalogId) => {
      const rec = FULL_CATALOG.recordsById[catalogId as CatalogId];
      if (!rec) return false;
      const cls = classifyFromRecord(catalogId, rec);
      return cls.groups.has("weapons") && !cls.groups.has("components");
    },
    getDisplayName: (catalogId) => FULL_CATALOG.recordsById[catalogId as CatalogId]?.displayName ?? null,
  });
}

const INVENTORY_LABEL_COLLATOR = new Intl.Collator();
const EMPTY_WEAPON_INGREDIENT_INDEX = new Map<string, WeaponIngredientUse[]>();

let lazyInventoryCatalogIdsNoAcq: CatalogId[] | null = null;
let lazyInventoryCatalogIdsWithAcq: CatalogId[] | null = null;
function getInventoryCatalogIds(getAcquisition?: typeof GetAcquisitionByCatalogIdFn): CatalogId[] {
  if (getAcquisition) {
    if (!lazyInventoryCatalogIdsWithAcq) {
      lazyInventoryCatalogIdsWithAcq = buildInventoryCatalogIds(getAcquisition);
    }
    return lazyInventoryCatalogIdsWithAcq;
  }
  if (!lazyInventoryCatalogIdsNoAcq) {
    lazyInventoryCatalogIdsNoAcq = buildInventoryCatalogIds();
  }
  return lazyInventoryCatalogIdsNoAcq;
}

let lazyWeaponIngredientIndex: Map<string, WeaponIngredientUse[]> | null = null;
function getInventoryWeaponIngredientIndex(
  getRecipes?: typeof GetWfcdRequirementRecipesFn,
): Map<string, WeaponIngredientUse[]> {
  if (!getRecipes) return EMPTY_WEAPON_INGREDIENT_INDEX;
  if (!lazyWeaponIngredientIndex) {
    lazyWeaponIngredientIndex = buildInventoryWeaponIngredientIndex(getRecipes);
  }
  return lazyWeaponIngredientIndex;
}

const PLEXUS_PATH = "/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness";
const PLEXUS_ID = `items:${PLEXUS_PATH}` as CatalogId;
const PLEXUS_CLS: Classification = {
  groups: new Set(["warframesVehicles", "railjack"]),
  warframesVehiclesSub: new Set(["warframes"]),
  weaponClasses: new Set(),
  weaponTypesByClass: {},
  companionsSub: new Set(),
  specialSub: new Set(),
  isResource: false,
  isComponent: false,
};

const cachedBaseRowsByKey = new Map<string, Row[]>();
const cachedSearchBlobById = new Map<string, string>();

function getInventoryRowSearchBlob(r: Row): string {
  const key = String(r.id);
  const existing = cachedSearchBlobById.get(key);
  if (existing !== undefined) return existing;
  if (r.id === PLEXUS_ID) {
    const plexusBlob = "plexus | railjack";
    cachedSearchBlobById.set(key, plexusBlob);
    return plexusBlob;
  }
  const parts: string[] = [
    normalize(r.label),
    normalize(key),
    ...inventorySearchAliases(r).map(normalize),
    ...(Array.isArray(r.categories) ? r.categories.map(normalize) : []),
  ];
  const rec = FULL_CATALOG.recordsById[r.id];
  if (isRelicProjectionItem(r.id, rec)) {
    parts.push("relic");
    const tier = relicTierFromName(r.label);
    if (tier) parts.push(tier);
  }
  const blob = parts.filter(Boolean).join(" | ");
  cachedSearchBlobById.set(key, blob);
  return blob;
}

function getBaseInventoryRows(
  hasMeta: boolean,
  getAcquisition?: typeof GetAcquisitionByCatalogIdFn,
): Row[] {
  const cacheKey = `${hasMeta ? "meta" : "nometa"}:${getAcquisition ? "acq" : "noacq"}`;
  const hit = cachedBaseRowsByKey.get(cacheKey);
  if (hit) return hit;

  const noMetaSameAcq = hasMeta
    ? cachedBaseRowsByKey.get(`nometa:${getAcquisition ? "acq" : "noacq"}`)
    : undefined;
  if (hasMeta && noMetaSameAcq) {
    const upgraded = noMetaSameAcq.map((row) => {
      if (row.id === PLEXUS_ID) return row;
      const allEntry = getAllEntry(row.path, row.label);
      if (!allEntry) return row;
      const isPrime = Boolean(allEntry.isPrime === true || row.isPrime);
      const itemType = allEntry.type
        ? getInventoryItemTypeLabel({
            rawType: String(allEntry.type),
            cls: row.cls,
            label: row.label,
            path: row.path,
          })
        : row.itemType;
      return {
        ...row,
        isPrime,
        itemType,
        releaseDate: allEntry.releaseDate ?? row.releaseDate,
        masteryReq: Number(allEntry.masteryReq ?? row.masteryReq ?? 0),
      };
    });
    cachedBaseRowsByKey.set(cacheKey, upgraded);
    return upgraded;
  }

  const catalogIds = getInventoryCatalogIds(getAcquisition);
  const base: Row[] = [];

  for (const id of catalogIds) {
    const rec = FULL_CATALOG.recordsById[id];
    if (!rec?.displayName) continue;
    const rawPath = resolveRecordPath(rec);
    const categories = rec.categories ?? [];

    if (
      EXCLUDED_INVENTORY_PATHS.has(rawPath) ||
      isInternalFarmingRecord(String(id), rec.displayName) ||
      isMissionLaunchDescriptor(String(id), categories)
    ) {
      continue;
    }

    const cls = classifyFromRecord(String(id), rec);
    if (cls.groups.has("companions") && isBaseTemplateCompanion(String(id), rec)) {
      continue;
    }
    if (isBaseTemplateRelic(String(id), rec)) {
      continue;
    }

    const allEntry = hasMeta ? getAllEntry(rawPath, rec.displayName) : null;
    const isPrime =
      allEntry?.isPrime === true ||
      /\bprime\b/i.test(rec.displayName) ||
      /\bprime\b/i.test(rawPath);

    base.push({
      id,
      label: rec.displayName,
      value: 0,
      categories,
      cls,
      path: rawPath,
      isMasterable: isMasterableItem(cls, rawPath),
      isOverLevel: isOverLevelWeaponPath(rawPath),
      itemType: getInventoryItemTypeLabel({
        rawType: String(
          allEntry?.type ??
            readRawField(rec, "type") ??
            readRawField(rec?.raw, "type") ??
            readRawField(readRawField(rec?.raw, "rawWfcd"), "type") ??
            readRawField(readRawField(rec?.raw, "rawLotus"), "type") ??
            "",
        ),
        cls,
        label: rec.displayName,
        path: rawPath,
      }),
      releaseDate: allEntry?.releaseDate,
      masteryReq: Number(
        allEntry?.masteryReq ??
          readRawField(rec, "masteryReq") ??
          readRawField(rec?.raw, "masteryReq") ??
          readRawField(readRawField(rec?.raw, "rawWfcd"), "masteryReq") ??
          readRawField(readRawField(rec?.raw, "rawLotus"), "masteryReq") ??
          0,
      ),
      isPrime,
      isVaulted: false,
    });
  }

  base.push({
    id: PLEXUS_ID,
    label: "Plexus",
    value: 0,
    categories: ["warframes"],
    cls: PLEXUS_CLS,
    path: PLEXUS_PATH,
    isMasterable: true,
    isOverLevel: false,
    itemType: "Plexus",
    releaseDate: getManualReleaseDateFallback({
      uniqueName: PLEXUS_PATH,
      category: "Warframes",
    }),
    masteryReq: 0,
    isPrime: false,
    isVaulted: false,
  });

  base.sort((a, b) => INVENTORY_LABEL_COLLATOR.compare(a.label, b.label));

  const dedupedByLabel = new Map<string, Row>();
  for (const row of base) {
    const key = normalize(row.label);
    const existing = dedupedByLabel.get(key);
    if (!existing) {
      dedupedByLabel.set(key, row);
    } else {
      dedupedByLabel.set(key, preferInventoryRow(existing, row, getAcquisition));
    }
  }

  const result = Array.from(dedupedByLabel.values());
  cachedBaseRowsByKey.set(cacheKey, result);
  return result;
}

export default function Inventory() {
  const worldState = useWorldStateData();
  const [inventoryMeta, setInventoryMeta] = useState(() => getLoadedInventoryMeta());
  const [heavyCatalogMods, setHeavyCatalogMods] = useState<InventoryHeavyCatalogModules | null>(
    () => loadedHeavyCatalogModules,
  );
  useEffect(() => {
    if (inventoryMeta) return;
    let cancelled = false;
    void ensureInventorySourceMeta().then((loaded) => {
      if (!cancelled && loaded) setInventoryMeta(getLoadedInventoryMeta());
    });
    return () => {
      cancelled = true;
    };
  }, [inventoryMeta]);

  useEffect(() => {
    if (heavyCatalogMods) return;
    let cancelled = false;
    const timerId = window.setTimeout(() => {
      void loadInventoryHeavyCatalogModules()
        .then((mods) => {
          if (!cancelled) setHeavyCatalogMods(mods);
        })
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [heavyCatalogMods]);
  const counts = useTrackerStore(
    (s) => s.state.inventory.counts ?? EMPTY_NUM_RECORD,
  );
  const setCount = useTrackerStore((s) => s.setCount);
  const setMastered = useTrackerStore((s) => s.setMastered);
  const setOverLevelMastered = useTrackerStore((s) => s.setOverLevelMastered);
  const mastered = useTrackerStore(
    (s) => s.state.mastery?.mastered ?? EMPTY_BOOL_RECORD,
  );
  const overLevelMastered = useTrackerStore(
    (s) => s.state.mastery?.overLevelMastered ?? EMPTY_BOOL_RECORD,
  );
  const completedPrereqs = useTrackerStore(
    (s) => s.state.prereqs?.completed ?? EMPTY_BOOL_RECORD,
  );
  const syndicates = useTrackerStore((s) => s.state.syndicates ?? EMPTY_ARRAY);
  const masteryRank = useTrackerStore(
    (s) => s.state.player?.masteryRank ?? null,
  );
  const nodeCompletedMap = useTrackerStore(
    (s) => s.state.missions?.nodeCompleted ?? EMPTY_BOOL_RECORD,
  );
  const railjackIntrinsics = useTrackerStore(
    (s) => s.state.intrinsics?.railjack ?? EMPTY_NUM_RECORD,
  );
  const effectiveCompletedPrereqs = useMemo(
    () => deriveCompletedMap(completedPrereqs, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, counts),
    [completedPrereqs, masteryRank, nodeCompletedMap, railjackIntrinsics, syndicates, counts],
  );


  const goals = useTrackerStore((s) => s.state.goals ?? EMPTY_ARRAY);
  const inventoryCredits = useTrackerStore((s) => s.state.inventory.credits ?? 0);
  const arcaneRanks = useTrackerStore((s) => s.state.inventory.arcaneRanks ?? EMPTY_ARCANE_RANKS);
  const addGoalItem = useTrackerStore((s) => s.addGoalItem);
  const removeGoal = useTrackerStore((s) => s.removeGoal);
  const setGoalQty = useTrackerStore((s) => s.setGoalQty);

  const goalByCatalogId = useMemo(() => {
    const map = new Map<string, (typeof goals)[number]>();
    for (const g of goals ?? []) {
      if (!g) continue;
      if (g.type !== "item") continue;
      if (g.isActive === false) continue;
      map.set(String(g.catalogId), g);
    }
    return map;
  }, [goals]);

  const sharedGoalPlan = useMemo(() => {
    const activeGoals = (goals ?? [])
      .filter((goal) => goal && goal.isActive !== false && (goal.type === "item" || goal.type === "mod" || goal.type === "arcane"))
      .map((goal) => ({
        id: goal.id,
        type: goal.type,
        catalogId: String(goal.catalogId),
        qty: goal.qty,
        isActive: goal.isActive,
      }));
    if (activeGoals.length === 0 || !heavyCatalogMods) return null;
    return heavyCatalogMods.buildCatalogSharedRequirementPlan({
      goals: activeGoals,
      inventory: { counts, credits: inventoryCredits, arcaneRanks },
      completedPrereqs: effectiveCompletedPrereqs,
      vaultTrader: worldState?.vaultTrader,
    });
  }, [heavyCatalogMods, goals, counts, inventoryCredits, arcaneRanks, effectiveCompletedPrereqs, worldState?.vaultTrader]);

  const activeGoalNeedsByCatalogId = useMemo(() => {
    const byItemId = new Map<string, ActiveGoalRequirement[]>();
    for (const goal of sharedGoalPlan?.goals ?? []) {
      const perGoal = new Map<string, ActiveGoalRequirement>();
      const visit = (node: typeof goal.root) => {
        if (node.requested > 0) {
          const current = perGoal.get(node.itemId) ?? {
            goalId: goal.goalId,
            goalName: goal.root.name,
            kind: goal.itemId === node.itemId ? "goal target" : "recipe input",
            quantity: 0,
            owned: 0,
            pending: 0,
            planned: 0,
            remaining: 0,
          };
          current.quantity += node.requested;
          if (goal.itemId === node.itemId) current.kind = "goal target";
          current.owned += node.owned;
          current.pending += node.pending;
          current.planned += node.planned;
          current.remaining += node.remainingToPlan;
          perGoal.set(node.itemId, current);
        }
        node.children.forEach(visit);
      };
      visit(goal.root);

      for (const [itemId, requirement] of perGoal) {
        const existing = byItemId.get(itemId) ?? [];
        existing.push(requirement);
        byItemId.set(itemId, existing);
      }
    }

    for (const needs of byItemId.values()) needs.sort((a, b) => a.goalName.localeCompare(b.goalName) || a.goalId.localeCompare(b.goalId));
    return byItemId;
  }, [sharedGoalPlan]);

  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("az");
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  // 5.2: Additional filter state
  const [ownershipFilter, setOwnershipFilter] =
    useState<OwnershipFilter>("all");
  const [goalsOnly, setGoalsOnly] = useState(false);
  const [showAvailableNow, setShowAvailableNow] = useState(false);
  const [showAvailableOnly, setShowAvailableOnly] = useState(false);
  const [variantFilters, setVariantFilters] = useState<Partial<Record<VariantFilter, TagFilterState>>>({});
  const [tableTypeFilter, setTableTypeFilter] = useState("all");
  const [tableAccessFilter, setTableAccessFilter] = useState<AccessFilter>("all");
  const [tableMrFilterMode, setTableMrFilterMode] = useState<MrColumnFilterMode>("all");
  const [tableMrFilterValue, setTableMrFilterValue] = useState("");
  const [tableMasteredFilter, setTableMasteredFilter] = useState<MasteredColumnFilter>("all");
  const [tableReleaseFilterMode, setTableReleaseFilterMode] = useState<ReleaseColumnFilterMode>("all");
  const [tableReleaseFilterValue, setTableReleaseFilterValue] = useState("");

  const [dispositionsLoadedTick, setDispositionsLoadedTick] = useState(0);
  const needsFullDispositions = tableAccessFilter !== "all" || showAvailableNow || showAvailableOnly;
  useEffect(() => {
    if (!needsFullDispositions || !heavyCatalogMods) return;
    let cancelled = false;
    void heavyCatalogMods.loadItemAcquisitionDispositions()
      .then(() => {
        if (!cancelled) setDispositionsLoadedTick((n) => n + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [needsFullDispositions, heavyCatalogMods]);

  const evaluateSourceAccess = useMemo(() => {
    void dispositionsLoadedTick;
    if (!heavyCatalogMods) return FALLBACK_ACCESS_EVALUATOR;
    return heavyCatalogMods.createCatalogSourceAccessEvaluator({
      completedPrereqs: effectiveCompletedPrereqs,
      counts,
      vaultTrader: worldState?.vaultTrader,
    });
  }, [heavyCatalogMods, dispositionsLoadedTick, effectiveCompletedPrereqs, counts, worldState?.vaultTrader]);

  const openItemDossier = useCallback((id: CatalogId | null) => {
    if (!id) return;
    const rawId = String(id);
    const ref = getSearchDetailRefForCatalogId(id) ?? {
      kind: "item" as const,
      id: rawId.includes(":") ? rawId.slice(rawId.indexOf(":") + 1) : rawId,
    };
    window.location.hash = buildSearchDetailHash(ref);
  }, []);

  const [primaryTab, setPrimaryTab] = useState<PrimaryTab>("all");

  const [wfVehTab, setWfVehTab] = useState<WarframesVehiclesTab>("all");
  const [companionsTab, setCompanionsTab] = useState<CompanionsTab>("all");
  const [specialTab, setSpecialTab] = useState<SpecialInventoryTab | "all">("all");

  const [weaponClassTab, setWeaponClassTab] = useState<WeaponClassTab>("all");
  const [weaponTypeFilters, setWeaponTypeFilters] = useState<Partial<Record<string, TagFilterState>>>({});
  const [safeToSellProtections, setSafeToSellProtections] = useState<Record<SafeToSellProtectionKey, boolean>>(
    DEFAULT_SAFE_TO_SELL_PROTECTIONS,
  );
  const [safeToSellViewMode, setSafeToSellViewMode] = useState<SafeToSellViewMode>("all");
  const [safeToSellOwnedOnly, setSafeToSellOwnedOnly] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState<InventoryColumnKey[]>(() =>
    loadVisibleInventoryColumns(),
  );
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      INVENTORY_COLUMN_STORAGE_KEY,
      JSON.stringify(visibleColumns),
    );
  }, [visibleColumns]);


  function selectPrimaryTab(next: PrimaryTab) {
    setPrimaryTab(next);

    setWfVehTab("all");
    setCompanionsTab("all");
    setSpecialTab("all");

    setWeaponTypeFilters({});
  }

  function selectWeaponClass(next: WeaponClassTab) {
    setWeaponClassTab(next);
    setWeaponTypeFilters({});
  }

  const columnMeta = useMemo<Record<InventoryColumnKey, { label: string; width: string }>>(() => ({
    item: { label: "Item", width: "minmax(230px,1.8fr)" },
    type: { label: "Type", width: "minmax(108px,0.75fr)" },
    release: { label: "Release", width: "minmax(94px,0.55fr)" },
    mr: { label: "MR", width: "68px" },
    available: { label: "Access", width: "minmax(106px,0.6fr)" },
    count: { label: "Count", width: "146px" },
    mastered: { label: "Mastered", width: "88px" },
    goal: { label: "Goal Target", width: "126px" },
  }), []);

  function toggleColumn(column: InventoryColumnKey) {
    if (column === "item") return;
    setVisibleColumns((current) => {
      if (current.includes(column)) {
        return current.filter((value) => value !== column);
      }
      const next = [...current, column];
      return DEFAULT_INVENTORY_COLUMNS.filter((value) => next.includes(value));
    });
  }

  function cycleSort(nextKey: SortKey, alternateKey?: SortKey) {
    setSortKey((current) => {
      if (current === nextKey && alternateKey) return alternateKey;
      return nextKey;
    });
  }

  const baseRows = useMemo<Row[]>(() => {
    const staticRows = getBaseInventoryRows(
      Boolean(inventoryMeta),
      heavyCatalogMods?.getAcquisitionByCatalogId,
    );
    return staticRows.map((row) => {
      const value = safeInt(counts[String(row.id)] ?? 0, 0);
      const isVaulted = row.isPrime && heavyCatalogMods
        ? heavyCatalogMods.getPrimeAvailabilityStatus(String(row.id), worldState) === "vaulted"
        : false;
      if (value === row.value && isVaulted === row.isVaulted) return row;
      return { ...row, value, isVaulted };
    });
  }, [counts, inventoryMeta, heavyCatalogMods, worldState]);

  const rows = useMemo<Row[]>(() => {
    const q = normalize(query);
    let list = !q
      ? baseRows
      : baseRows.filter((r) => {
          if (r.id === PLEXUS_ID) {
            return "plexus".includes(q) || "railjack".includes(q);
          }
          return getInventoryRowSearchBlob(r).includes(q);
        });

    if (sortKey === "az") return list;

    list = [...list];
    list.sort((a, b) => {
      const aCount = a.value;
      const bCount = b.value;
      const aMastered = checkMastered(mastered, overLevelMastered, String(a.id), a.path);
      const bMastered = checkMastered(mastered, overLevelMastered, String(b.id), b.path);

      switch (sortKey) {
        case "za":
          return INVENTORY_LABEL_COLLATOR.compare(b.label, a.label);
        case "type-asc":
          if (a.itemType !== b.itemType) return INVENTORY_LABEL_COLLATOR.compare(a.itemType, b.itemType);
          break;
        case "type-desc":
          if (a.itemType !== b.itemType) return INVENTORY_LABEL_COLLATOR.compare(b.itemType, a.itemType);
          break;
        case "count-desc":
          if (aCount !== bCount) return bCount - aCount;
          break;
        case "count-asc":
          if (aCount !== bCount) return aCount - bCount;
          break;
        case "owned-first": {
          const ao = aCount > 0 ? 0 : 1,
            bo = bCount > 0 ? 0 : 1;
          if (ao !== bo) return ao - bo;
          break;
        }
        case "unowned-first": {
          const ao = aCount === 0 ? 0 : 1,
            bo = bCount === 0 ? 0 : 1;
          if (ao !== bo) return ao - bo;
          break;
        }
        case "mastered-last": {
          const am = aMastered ? 1 : 0,
            bm = bMastered ? 1 : 0;
          if (am !== bm) return am - bm;
          break;
        }
        case "release-newest": {
          const ad = getSortableReleaseDate(a.releaseDate, "newest");
          const bd = getSortableReleaseDate(b.releaseDate, "newest");
          if (ad !== bd) return bd > ad ? 1 : -1;
          break;
        }
        case "release-oldest": {
          const ad = getSortableReleaseDate(a.releaseDate, "oldest");
          const bd = getSortableReleaseDate(b.releaseDate, "oldest");
          if (ad !== bd) return ad > bd ? 1 : -1;
          break;
        }
        case "mr-asc": {
          const am = ALL_BY_UNIQUE[a.path]?.masteryReq ?? 0;
          const bm = ALL_BY_UNIQUE[b.path]?.masteryReq ?? 0;
          if (am !== bm) return am - bm;
          break;
        }
        case "mr-desc": {
          const am = ALL_BY_UNIQUE[a.path]?.masteryReq ?? 0;
          const bm = ALL_BY_UNIQUE[b.path]?.masteryReq ?? 0;
          if (am !== bm) return bm - am;
          break;
        }
        default:
          break;
      }
      return INVENTORY_LABEL_COLLATOR.compare(a.label, b.label);
    });

    return list;
  }, [baseRows, mastered, overLevelMastered, query, sortKey]);

  const sellSafetyById = useMemo(() => {
    const map = new Map<string, SellSafetyInfo>();
    const index = getInventoryWeaponIngredientIndex(heavyCatalogMods?.getWfcdRequirementRecipes);
    if (primaryTab !== "safeToSell") {
      for (const [key, weaponRecipeUses] of index.entries()) {
        if (weaponRecipeUses.length > 0) {
          map.set(key, {
            protectionKeys: [],
            weaponRecipeUses,
            activeGoalNeeds: activeGoalNeedsByCatalogId.get(key) ?? [],
          });
        }
      }
      for (const [key, activeGoalNeeds] of activeGoalNeedsByCatalogId.entries()) {
        if (activeGoalNeeds.length > 0 && !map.has(key)) {
          map.set(key, { protectionKeys: [], weaponRecipeUses: [], activeGoalNeeds });
        }
      }
      return map;
    }
    const protectionMemo = new Map<string, SafeToSellProtectionKey[]>();
    const NON_INHERITABLE_SAFE_TO_SELL_KEYS = new Set<SafeToSellProtectionKey>(["weaponIngredients"]);

    const collectProtectionKeys = (catalogId: CatalogId, seen = new Set<string>()): SafeToSellProtectionKey[] => {
      const key = String(catalogId);
      if (protectionMemo.has(key)) return protectionMemo.get(key)!;
      if (seen.has(key)) return [];

      const rec = FULL_CATALOG.recordsById[catalogId];
      if (!rec) return [];

      const nextSeen = new Set(seen);
      nextSeen.add(key);

      const cls = classifyFromRecord(key, rec);
      const siblingBlueprintCatalogId = getSiblingBlueprintCatalogId(
        catalogId,
        heavyCatalogMods?.getWfcdRequirementRecipes,
      );
      const ownProtections = getSafeToSellProtectionKeys({
        acquisitionSources: heavyCatalogMods?.getAcquisitionByCatalogId(catalogId)?.sources ?? [],
        isIncarnonItem: isIncarnonCatalogRecord(rec),
        isProgenitorWeapon: isOverLevelWeaponPath(resolveRecordPath(rec)),
        hasWeaponRecipeConsumers: (index.get(key)?.length ?? 0) > 0,
        rawPath: resolveRecordPath(rec),
        displayName: String(rec?.displayName ?? ""),
      });
      const blueprintProtections =
        siblingBlueprintCatalogId && String(siblingBlueprintCatalogId) !== key
          ? collectProtectionKeys(siblingBlueprintCatalogId, nextSeen).filter((protectionKey) => !NON_INHERITABLE_SAFE_TO_SELL_KEYS.has(protectionKey))
          : [];

      const requirementCatalogId = siblingBlueprintCatalogId ?? catalogId;
      const inheritedProtections = getWikiBlueprintRequirements(requirementCatalogId).flatMap((requirement) => {
        const requirementRec = FULL_CATALOG.recordsById[requirement.catalogId];
        if (!requirementRec) return [];

        const requirementCls = classifyFromRecord(String(requirement.catalogId), requirementRec);
        if (requirementCls.groups.has("resources")) return [];

        return collectProtectionKeys(requirement.catalogId, nextSeen).filter((protectionKey) => !NON_INHERITABLE_SAFE_TO_SELL_KEYS.has(protectionKey));
      });

      const combined = Array.from(new Set([...ownProtections, ...blueprintProtections, ...inheritedProtections])).sort((a, b) =>
        a.localeCompare(b),
      );

      // Components should keep their own result, but fully craftable outputs should inherit
      // unknown sell-safety concerns from the blueprint and recipe tree.
      if (!cls.groups.has("resources")) {
        protectionMemo.set(key, combined);
      }

      return combined;
    };

    for (const row of rows) {
      const weaponRecipeUses = index.get(String(row.id)) ?? [];
      const protectionKeys = collectProtectionKeys(row.id);

      map.set(String(row.id), {
        protectionKeys,
        weaponRecipeUses,
        activeGoalNeeds: activeGoalNeedsByCatalogId.get(String(row.id)) ?? [],
      });
    }

    return map;
  }, [primaryTab, rows, activeGoalNeedsByCatalogId, heavyCatalogMods]);

  const safeToSellCandidateRows = useMemo(() => {
    return primaryTab === "safeToSell" ? rows.filter(isSafeToSellSlotBearingRow) : [];
  }, [primaryTab, rows]);

  const safeToSellRows = useMemo(() => {
    return safeToSellCandidateRows.filter((row) => {
      const info = sellSafetyById.get(String(row.id));
      const matchedProtections = info?.protectionKeys ?? [];
      return !matchedProtections.some((key) => safeToSellProtections[key]);
    });
  }, [safeToSellCandidateRows, safeToSellProtections, sellSafetyById]);

  const protectedFromSellRows = useMemo(() => {
    return safeToSellCandidateRows.filter((row) => {
      const info = sellSafetyById.get(String(row.id));
      const matchedProtections = info?.protectionKeys ?? [];
      return matchedProtections.some((key) => safeToSellProtections[key]);
    });
  }, [safeToSellCandidateRows, safeToSellProtections, sellSafetyById]);

  const safeToSellDisplayRows = useMemo(() => {
    let rowsForDisplay = safeToSellCandidateRows;

    if (safeToSellOwnedOnly) {
      rowsForDisplay = rowsForDisplay.filter((row) => safeInt(counts[String(row.id)] ?? 0, 0) > 0);
    }

    const allowedIds = new Set(rowsForDisplay.map((row) => String(row.id)));

    if (safeToSellViewMode === "safe") {
      return safeToSellRows.filter((row) => allowedIds.has(String(row.id)));
    }
    if (safeToSellViewMode === "protected") {
      return protectedFromSellRows.filter((row) => allowedIds.has(String(row.id)));
    }
    return rowsForDisplay;
  }, [
    counts,
    protectedFromSellRows,
    safeToSellCandidateRows,
    safeToSellOwnedOnly,
    safeToSellRows,
    safeToSellViewMode,
  ]);

  const safeToSellSafeCount = useMemo(() => {
    if (!safeToSellOwnedOnly) return safeToSellRows.length;
    return safeToSellRows.filter((row) => safeInt(counts[String(row.id)] ?? 0, 0) > 0).length;
  }, [counts, safeToSellOwnedOnly, safeToSellRows]);

  const safeToSellProtectedCount = useMemo(() => {
    if (!safeToSellOwnedOnly) return protectedFromSellRows.length;
    return protectedFromSellRows.filter((row) => safeInt(counts[String(row.id)] ?? 0, 0) > 0).length;
  }, [counts, protectedFromSellRows, safeToSellOwnedOnly]);

  const activeSafeToSellProtectionCount = useMemo(
    () =>
      (Object.keys(safeToSellProtections) as SafeToSellProtectionKey[]).filter((key) => safeToSellProtections[key]).length,
    [safeToSellProtections],
  );

  const availableCompanionTabs = useMemo(() => {
    const available = new Set<CompanionsTab>(["all"]);
    for (const row of rows) {
      if (!row.cls.groups.has("companions")) continue;
      if (row.cls.groups.has("components")) continue;
      for (const sub of row.cls.companionsSub) {
        available.add(sub);
      }
    }
    return available;
  }, [rows]);

  useEffect(() => {
    if (companionsTab !== "all" && !availableCompanionTabs.has(companionsTab)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCompanionsTab("all");
    }
  }, [companionsTab, availableCompanionTabs]);

  // 5.2: Ownership + availability filter applied after category filtering
  // (computationally expensive filters run only on already-filtered set)

  const weaponTypeOptions = useMemo(() => {
    const set = new Set<string>();
    const tabsToCheck: WeaponClassTab[] =
      weaponClassTab === "all"
        ? ["primary", "secondary", "melee"]
        : [weaponClassTab];
    for (const r of rows) {
      for (const wc of tabsToCheck) {
        if (!r.cls.weaponClasses.has(wc)) continue;
        for (const t of r.cls.weaponTypesByClass[wc] ?? []) {
          if (t && t.trim()) set.add(normalize(t));
        }
      }
    }
    const out = Array.from(set);
    out.sort((a, b) => a.localeCompare(b));
    return out;
  }, [rows, weaponClassTab]);

  const filtered = useMemo(() => {
    // Railjack tab — Plexus plus Railjack resources/items.
    if (primaryTab === "railjack") {
      return rows.filter((r) => r.cls.groups.has("railjack"));
    }

    if (primaryTab === "safeToSell") {
      return safeToSellDisplayRows;
    }

    // All includes every displayable inventory category.
    if (primaryTab === "all") return rows;

    if (primaryTab === "warframesVehicles") {
      return rows.filter((r) => {
        if (!r.cls.groups.has("warframesVehicles")) return false;
        if (r.cls.groups.has("components")) return false; // blueprints/parts go to their own tab
        if (wfVehTab === "all") return true;
        return r.cls.warframesVehiclesSub.has(wfVehTab);
      });
    }

    if (primaryTab === "companions") {
      return rows.filter((r) => {
        if (!r.cls.groups.has("companions")) return false;
        if (r.cls.groups.has("components")) return false;
        if (companionsTab === "all") return true;
        return r.cls.companionsSub.has(companionsTab);
      });
    }

    if (primaryTab === "special") {
      return rows.filter((r) => specialTab === "all" ? r.cls.groups.has("special") : r.cls.specialSub.has(specialTab));
    }

    if (primaryTab === "resources") {
      // Resources: raw farming materials (Circuits, Plastids, Ferrite, etc.)
      // Some resources also carry the "components" classification in WFCD data;
      // show them here anyway — the Resources tab is their primary home.
      return rows.filter((r) => r.cls.groups.has("resources") && !r.cls.groups.has("railjack"));
    }

    if (primaryTab === "components") {
      // "Blueprints & Parts" — actual crafting recipes, parts and components
      // (Ash Neuroptics, Braton Blueprint, etc.), but NOT raw farming resources
      // which happen to have the "components" classification in WFCD.
      return rows.filter(
        (r) =>
          r.cls.groups.has("components") &&
          !r.cls.isResource &&
          !r.cls.groups.has("resources"),
      );
    }

    // Weapons — exclude blueprints/parts
    return rows.filter((r) => {
      if (!r.cls.groups.has("weapons")) return false;
      if (r.cls.groups.has("components")) return false;

      // For "all" tab, show every weapon class
      if (weaponClassTab !== "all" && !r.cls.weaponClasses.has(weaponClassTab))
        return false;

      // Type sub-filter (not applicable to companion tab or all tab)
      if (
        Object.keys(weaponTypeFilters).length > 0 &&
        weaponClassTab !== "companion" &&
        weaponClassTab !== "all"
      ) {
        const { included, excluded } = splitTagFilterState(weaponTypeFilters);
        const types = r.cls.weaponTypesByClass[weaponClassTab];
        if (!types || types.size === 0) return false;
        const normalizedTypes = Array.from(types).map((t) => normalize(t));
        if (included.length > 0 && !normalizedTypes.some((t) => included.includes(t))) return false;
        if (excluded.length > 0 && normalizedTypes.some((t) => excluded.includes(t))) return false;
      }

      return true;
    });
  }, [
    rows,
    safeToSellDisplayRows,
    primaryTab,
    wfVehTab,
    companionsTab,
    specialTab,
    weaponClassTab,
    weaponTypeFilters,
  ]);

  // 5.2: Apply additional filters after category tab filtering
  const finalFiltered = useMemo(() => {
    let result = filtered;

    if (primaryTab !== "safeToSell") {
      // Ownership / mastery filter
      if (ownershipFilter === "owned") {
        result = result.filter((r) => safeInt(counts[String(r.id)] ?? 0, 0) > 0);
      } else if (ownershipFilter === "unowned") {
        result = result.filter(
          (r) => safeInt(counts[String(r.id)] ?? 0, 0) === 0,
        );
      } else if (ownershipFilter === "mastered") {
        result = result.filter((r) =>
          checkMastered(mastered, overLevelMastered, String(r.id), r.path),
        );
      }

      if (showAvailableNow) {
        result = result.filter((r) => {
          const requirement = r.masteryReq ?? 0;
          return requirement <= (masteryRank ?? 0);
        });
      }

      // Available only: at least one acquisition source is accessible
      if (showAvailableOnly) {
        result = result.filter((r) => {
          const avail = evaluateSourceAccess(r.id).state;
          return avail === "available" || avail === "partial";
        });
      }
    }

    if (Object.keys(variantFilters).length > 0) {
      const { included, excluded } = splitTagFilterState(variantFilters);
      result = result.filter((r) => {
        if (included.includes("prime") && !r.isPrime) return false;
        if (included.includes("vaulted") && !r.isVaulted) return false;
        if (excluded.includes("prime") && r.isPrime) return false;
        if (excluded.includes("vaulted") && r.isVaulted) return false;
        return true;
      });
    }

    if (tableTypeFilter !== "all") {
      result = result.filter((r) => r.itemType === tableTypeFilter);
    }

    if (tableAccessFilter !== "all") {
      result = result.filter(
        (r) => evaluateSourceAccess(r.id).state === tableAccessFilter,
      );
    }

    if (tableMrFilterMode !== "all") {
      const targetMr = Number(tableMrFilterValue);
      result = result.filter((r) => {
        if (tableMrFilterMode === "exists") return r.masteryReq > 0;
        if (!Number.isFinite(targetMr)) return true;
        if (tableMrFilterMode === "equals") return r.masteryReq === targetMr;
        if (tableMrFilterMode === "lte") return r.masteryReq > 0 && r.masteryReq <= targetMr;
        if (tableMrFilterMode === "gte") return r.masteryReq >= targetMr;
        return true;
      });
    }

    if (tableMasteredFilter !== "all") {
      result = result.filter((r) => {
        const masteredState = checkMastered(
          mastered,
          overLevelMastered,
          String(r.id),
          r.path,
        );
        if (tableMasteredFilter === "mastered") return r.isMasterable && masteredState;
        if (tableMasteredFilter === "unmastered") return r.isMasterable && !masteredState;
        return !r.isMasterable;
      });
    }

    if (goalsOnly) {
      result = result.filter((r) => goalByCatalogId.has(String(r.id)) || activeGoalNeedsByCatalogId.has(String(r.id)));
    }

    if (tableReleaseFilterMode !== "all") {
      result = result.filter((r) => {
        if (tableReleaseFilterMode === "exists") return Boolean(r.releaseDate);
        if (!r.releaseDate || !tableReleaseFilterValue) return true;
        if (tableReleaseFilterMode === "before") return r.releaseDate < tableReleaseFilterValue;
        if (tableReleaseFilterMode === "after") return r.releaseDate > tableReleaseFilterValue;
        return true;
      });
    }

    return result;
  }, [
    filtered,
    primaryTab,
    ownershipFilter,
    goalsOnly,
    goalByCatalogId,
    activeGoalNeedsByCatalogId,
    showAvailableNow,
    showAvailableOnly,
    variantFilters,
    counts,
    mastered,
    overLevelMastered,
    evaluateSourceAccess,
    masteryRank,
    tableTypeFilter,
    tableAccessFilter,
    tableMrFilterMode,
    tableMrFilterValue,
    tableMasteredFilter,
    tableReleaseFilterMode,
    tableReleaseFilterValue,
  ]);

  const visibleTableColumns = useMemo(() => {
    const ensured = visibleColumns.includes("item")
      ? visibleColumns
      : (["item", ...visibleColumns] as InventoryColumnKey[]);
    return DEFAULT_INVENTORY_COLUMNS.filter((column) => ensured.includes(column));
  }, [visibleColumns]);

  const inventoryGridTemplate = useMemo(
    () => ["40px", ...visibleTableColumns.map((column) => columnMeta[column].width)].join(" "),
    [columnMeta, visibleTableColumns],
  );

  const tableTypeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const row of filtered) {
      if (row.itemType) set.add(row.itemType);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [filtered]);

  const tableMrOptions = useMemo(() => {
    const set = new Set<number>();
    for (const row of filtered) {
      if (row.masteryReq > 0) set.add(row.masteryReq);
    }
    return [...set].sort((a, b) => a - b);
  }, [filtered]);

  function resetColumnFilters() {
    setTableTypeFilter("all");
    setTableAccessFilter("all");
    setTableMrFilterMode("all");
    setTableMrFilterValue("");
    setTableMasteredFilter("all");
    setTableReleaseFilterMode("all");
    setTableReleaseFilterValue("");
  }

  function toggleVariantFilter(filter: VariantFilter) {
    setVariantFilters((current) => {
      const next = { ...current };
      const nextState = cycleTagFilterState(current[filter]);
      if (!nextState) delete next[filter];
      else next[filter] = nextState;
      return next;
    });
  }

  function toggleSafeToSellProtection(filter: SafeToSellProtectionKey) {
    setSafeToSellProtections((current) => ({
      ...current,
      [filter]: !current[filter],
    }));
  }

  function clearAllFilters() {
    selectPrimaryTab("all");
    setWeaponClassTab("all");
    setOwnershipFilter("all");
    setGoalsOnly(false);
    setShowAvailableNow(false);
    setShowAvailableOnly(false);
    setVariantFilters({});
    setWeaponTypeFilters({});
    setSafeToSellProtections(DEFAULT_SAFE_TO_SELL_PROTECTIONS);
    setSafeToSellViewMode("all");
    setSafeToSellOwnedOnly(false);
    resetColumnFilters();
  }

  const displayedRowIdSet = useMemo(
    () => new Set(finalFiltered.map((row) => String(row.id))),
    [finalFiltered],
  );

  const selectedDisplayedCount = useMemo(() => {
    let total = 0;
    for (const id of selectedRowIds) {
      if (displayedRowIdSet.has(id)) total += 1;
    }
    return total;
  }, [selectedRowIds, displayedRowIdSet]);

  const allDisplayedChecked =
    finalFiltered.length > 0 && finalFiltered.every((row) => selectedRowIds.has(String(row.id)));

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedRowIds((current) => {
      const next = new Set<string>();
      for (const id of current) {
        if (displayedRowIdSet.has(id)) next.add(id);
      }
      return next.size === current.size ? current : next;
    });
  }, [displayedRowIdSet]);

  function toggleDisplayedSelection(checked: boolean) {
    setSelectedRowIds((current) => {
      const next = new Set(current);
      for (const row of finalFiltered) {
        const id = String(row.id);
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function toggleRowSelection(id: string, checked: boolean) {
    setSelectedRowIds((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function clearSelectedRows() {
    setSelectedRowIds(new Set());
    setActionsMenuOpen(false);
  }

  function applyToSelectedRows(run: (row: Row) => void) {
    for (const row of finalFiltered) {
      if (selectedRowIds.has(String(row.id))) run(row);
    }
    clearSelectedRows();
  }

  function applySelectedCountUpdate() {
    const input = window.prompt("Set count for selected items:", "1");
    if (input === null) return;
    const nextCount = Math.max(0, safeInt(input, 0));
    applyToSelectedRows((row) => setCount(String(row.id), nextCount));
  }

  function applySelectedGoalAdd() {
    applyToSelectedRows((row) => {
      if (!goalByCatalogId.has(String(row.id))) addGoalItem(String(row.id), 1);
    });
  }

  function applySelectedGoalRemove() {
    applyToSelectedRows((row) => {
      const goal = goalByCatalogId.get(String(row.id));
      if (goal) removeGoal(goal.id);
    });
  }

  function applySelectedMastery(marked: boolean) {
    applyToSelectedRows((row) => {
      if (!row.isMasterable) return;
      if (row.isOverLevel) {
        setOverLevelMastered(String(row.id), marked);
      } else {
        setMastered(String(row.id), marked);
      }
    });
  }

  // -------- Virtualization (manual, no deps) --------
  // Fixed row height; keep consistent with the row layout below.
  const ROW_H = 56;
  const OVERSCAN = 10;
  const {
    scrollportRef,
    contentRef,
    rowsAnchorRef,
    windowState: vw,
    recompute: recomputeWindow,
    resetScroll: resetCollectionScroll,
  } = useCollectionVirtualWindow(finalFiltered.length, ROW_H, OVERSCAN);

  useEffect(() => {
    // After filters change, reset scroll and recompute.
    resetCollectionScroll();
  }, [
    primaryTab,
    wfVehTab,
    companionsTab,
    weaponClassTab,
    weaponTypeFilters,
    safeToSellProtections,
    safeToSellViewMode,
    safeToSellOwnedOnly,
    query,
    ownershipFilter,
    goalsOnly,
    showAvailableNow,
    showAvailableOnly,
    variantFilters,
    tableTypeFilter,
    tableAccessFilter,
    tableMrFilterMode,
    tableMrFilterValue,
    tableMasteredFilter,
    tableReleaseFilterMode,
    tableReleaseFilterValue,
    sortKey,
    resetCollectionScroll,
  ]);

  useEffect(() => {
    // Recompute on data length changes.
    requestAnimationFrame(() => recomputeWindow());
  }, [finalFiltered.length, recomputeWindow]);

  // -----------------------------------------------

  const totalHeight = finalFiltered.length * ROW_H;
  const slice = finalFiltered.slice(vw.start, vw.end);
  const translateY = vw.start * ROW_H;

  const activeFilters: CollectionActiveFilter[] = [];
  const addTagFilter = (id: string, label: string, state: TagFilterState | undefined, onRemove: () => void) => {
    if (state) activeFilters.push({ id, label: `${label} ${state === "include" ? "included" : "excluded"}`, onRemove });
  };
  if (primaryTab !== "all") {
    const label = primaryTab === "safeToSell"
      ? "Safe to Sell"
      : primaryTab === "warframesVehicles"
        ? "Warframes & Vehicles"
        : primaryTab === "weapons"
          ? "Weapons"
          : primaryTab === "companions"
            ? "Companions"
            : primaryTab === "components"
              ? "Blueprints & Parts"
              : primaryTab === "resources"
                ? "Resources"
                : "Railjack";
    activeFilters.push({ id: "primary-category", label: `Category: ${label}`, onRemove: () => selectPrimaryTab("all") });
  }
  if (ownershipFilter !== "all") {
    const label = ownershipFilter === "mastered" ? "Mastered" : ownershipFilter === "owned" ? "Owned" : "Unowned";
    activeFilters.push({ id: "ownership", label, onRemove: () => setOwnershipFilter("all") });
  }
  if (goalsOnly) {
    activeFilters.push({ id: "goals-only", label: "In Goals", onRemove: () => setGoalsOnly(false) });
  }
  if (showAvailableNow) activeFilters.push({ id: "available-now", label: `Within current MR${masteryRank === null ? "" : ` (${masteryRank})`}`, onRemove: () => setShowAvailableNow(false) });
  if (showAvailableOnly) activeFilters.push({ id: "accessible-sources", label: "Available sources", onRemove: () => setShowAvailableOnly(false) });
  addTagFilter("variant-prime", "Prime", variantFilters.prime, () => setVariantFilters((current) => { const next = { ...current }; delete next.prime; return next; }));
  addTagFilter("variant-vaulted", "Vaulted", variantFilters.vaulted, () => setVariantFilters((current) => { const next = { ...current }; delete next.vaulted; return next; }));
  if (primaryTab === "weapons" && weaponClassTab !== "all") {
    activeFilters.push({ id: "weapon-class", label: `Weapon class: ${titleCase(weaponClassTab)}`, onRemove: () => selectWeaponClass("all") });
  }
  if (primaryTab === "warframesVehicles" && wfVehTab !== "all") {
    const label = wfVehTab === "warframes" ? "Warframes" : wfVehTab === "archwings" ? "Archwings" : "Necramechs";
    activeFilters.push({ id: "warframe-vehicle-subcategory", label: `Type: ${label}`, onRemove: () => setWfVehTab("all") });
  }
  if (primaryTab === "companions" && companionsTab !== "all") {
    activeFilters.push({ id: "companion-subcategory", label: `Companion: ${titleCase(companionsTab)}`, onRemove: () => setCompanionsTab("all") });
  }
  if (primaryTab === "weapons") {
    for (const [type, state] of Object.entries(weaponTypeFilters) as Array<[string, TagFilterState]>) {
      addTagFilter(`weapon-type-${type}`, `Weapon type: ${titleCase(type)}`, state, () => setWeaponTypeFilters((current) => { const next = { ...current }; delete next[type]; return next; }));
    }
  }
  if (tableTypeFilter !== "all") activeFilters.push({ id: "table-type", label: `Type: ${tableTypeFilter}`, onRemove: () => setTableTypeFilter("all") });
  if (tableAccessFilter !== "all") {
    const accessLabel = CATALOG_ACCESS_STATE_META[tableAccessFilter].label;
    activeFilters.push({ id: "table-access", label: `Access: ${accessLabel}`, onRemove: () => setTableAccessFilter("all") });
  }
  if (tableMrFilterMode !== "all") {
    const mrLabel = tableMrFilterMode === "exists" ? "Has MR" : tableMrFilterMode === "equals" ? `MR = ${tableMrFilterValue || "unknown"}` : tableMrFilterMode === "lte" ? `MR ≤ ${tableMrFilterValue || "unknown"}` : `MR ≥ ${tableMrFilterValue || "unknown"}`;
    activeFilters.push({ id: "table-mr", label: mrLabel, onRemove: () => { setTableMrFilterMode("all"); setTableMrFilterValue(""); } });
  }
  if (tableMasteredFilter !== "all") {
    const masteredLabel = tableMasteredFilter === "mastered" ? "Mastered" : tableMasteredFilter === "unmastered" ? "Not mastered" : "Mastery N/A";
    activeFilters.push({ id: "table-mastered", label: masteredLabel, onRemove: () => setTableMasteredFilter("all") });
  }
  if (tableReleaseFilterMode !== "all") {
    const releaseLabel = tableReleaseFilterMode === "exists" ? "Release date exists" : `${tableReleaseFilterMode === "before" ? "Release before" : "Release after"} ${tableReleaseFilterValue || "unknown date"}`;
    activeFilters.push({ id: "table-release", label: releaseLabel, onRemove: () => { setTableReleaseFilterMode("all"); setTableReleaseFilterValue(""); } });
  }
  if (primaryTab === "safeToSell") {
    if (safeToSellViewMode !== "all") activeFilters.push({ id: "safe-view", label: safeToSellViewMode === "safe" ? "Safe only" : "Protected only", onRemove: () => setSafeToSellViewMode("all") });
    if (safeToSellOwnedOnly) activeFilters.push({ id: "safe-owned", label: "Owned only", onRemove: () => setSafeToSellOwnedOnly(false) });
    for (const key of Object.keys(SAFE_TO_SELL_PROTECTION_META) as SafeToSellProtectionKey[]) {
      if (safeToSellProtections[key] !== DEFAULT_SAFE_TO_SELL_PROTECTIONS[key]) {
        activeFilters.push({
          id: `safe-rule-${key}`,
          label: `${safeToSellProtections[key] ? "Protect" : "Ignore"}: ${SAFE_TO_SELL_PROTECTION_META[key].label}`,
          onRemove: () => setSafeToSellProtections((current) => ({ ...current, [key]: DEFAULT_SAFE_TO_SELL_PROTECTIONS[key] })),
        });
      }
    }
  }

  const ownedShownCount = useMemo(
    () => finalFiltered.reduce((sum, row) => sum + (row.value > 0 ? 1 : 0), 0),
    [finalFiltered],
  );

  return (
    <section aria-labelledby="inventory-page-title" className="flex min-h-0 flex-1 flex-col gap-2 lg:h-full">
      <WorkspaceCommandBar className="shrink-0 space-y-2 p-2 sm:p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-baseline gap-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">Inventory &amp; Catalog</span>
            <h1 id="inventory-page-title" className="text-lg font-semibold tracking-tight text-[color:var(--wf-text-strong)] sm:text-xl">Inventory</h1>
          </div>
          <span
            aria-label={`${finalFiltered.length.toLocaleString()} inventory rows`}
            className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-0.5 text-xs tabular-nums text-[color:var(--wf-text-muted)]"
          >
            {finalFiltered.length.toLocaleString()} item{finalFiltered.length === 1 ? "" : "s"} · {ownedShownCount.toLocaleString()} owned
          </span>
        </div>

        <InventorySearchAndBulkBar
          query={query}
          setQuery={setQuery}
          activeFilterCount={activeFilters.length}
          filtersExpanded={filtersExpanded}
          setFiltersExpanded={setFiltersExpanded}
          allDisplayedChecked={allDisplayedChecked}
          toggleDisplayedSelection={toggleDisplayedSelection}
          selectedDisplayedCount={selectedDisplayedCount}
          actionsMenuOpen={actionsMenuOpen}
          setActionsMenuOpen={setActionsMenuOpen}
          applySelectedGoalAdd={applySelectedGoalAdd}
          applySelectedGoalRemove={applySelectedGoalRemove}
          applySelectedCountUpdate={applySelectedCountUpdate}
          applySelectedMastery={applySelectedMastery}
          sortKey={sortKey}
          setSortKey={setSortKey}
          columnMenuOpen={columnMenuOpen}
          setColumnMenuOpen={setColumnMenuOpen}
          visibleTableColumns={visibleTableColumns}
          toggleColumn={toggleColumn}
          columnMeta={columnMeta}
          finalFilteredLength={finalFiltered.length}
          moreMenuOpen={moreMenuOpen}
          setMoreMenuOpen={setMoreMenuOpen}
        />

        <CollectionModeBand className="overflow-x-auto border-b-0 bg-transparent px-0 py-0" segmentedClassName="!w-max !min-w-full !flex-nowrap">
          <TabButton
            label="All"
            active={primaryTab === "all"}
            onClick={() => selectPrimaryTab("all")}
          />
          <TabButton
            label="Warframes & Vehicles"
            active={primaryTab === "warframesVehicles"}
            onClick={() => selectPrimaryTab("warframesVehicles")}
          />
          <TabButton
            label="Weapons"
            active={primaryTab === "weapons"}
            onClick={() => selectPrimaryTab("weapons")}
          />
          <TabButton
            label="Companions"
            active={primaryTab === "companions"}
            onClick={() => selectPrimaryTab("companions")}
          />
          <TabButton
            label="Special Items"
            active={primaryTab === "special"}
            onClick={() => selectPrimaryTab("special")}
          />
          <TabButton
            label="Blueprints & Parts"
            active={primaryTab === "components"}
            onClick={() => selectPrimaryTab("components")}
          />
          <TabButton
            label="Resources"
            active={primaryTab === "resources"}
            onClick={() => selectPrimaryTab("resources")}
          />
          <TabButton
            label="Railjack"
            active={primaryTab === "railjack"}
            onClick={() => selectPrimaryTab("railjack")}
          />
          <TabButton
            label="Safe to Sell"
            active={primaryTab === "safeToSell"}
            onClick={() => selectPrimaryTab(primaryTab === "safeToSell" ? "all" : "safeToSell")}
          />
        </CollectionModeBand>

        {primaryTab !== "safeToSell" && (
          <div className="flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Quick</span>
            <PillButton label="Owned" active={ownershipFilter === "owned"} onClick={() => setOwnershipFilter(ownershipFilter === "owned" ? "all" : "owned")} />
            <PillButton label="Unowned" active={ownershipFilter === "unowned"} onClick={() => setOwnershipFilter(ownershipFilter === "unowned" ? "all" : "unowned")} />
            <PillButton label="Unmastered" active={tableMasteredFilter === "unmastered"} onClick={() => setTableMasteredFilter(tableMasteredFilter === "unmastered" ? "all" : "unmastered")} />
            <PillButton label="In Goals" active={goalsOnly} onClick={() => setGoalsOnly((v) => !v)} />
            <FilterTagButton label="Prime" state={variantFilters.prime} title="Toggle Prime items" onClick={() => toggleVariantFilter("prime")} />
            <FilterTagButton label="Vaulted" state={variantFilters.vaulted} title="Toggle Vaulted items" onClick={() => toggleVariantFilter("vaulted")} />
          </div>
        )}
      </WorkspaceCommandBar>

      <div className={COLLECTION_LEDGER_SHELL_CLASS}>
            <CollectionScrollSurface
              scrollportRef={scrollportRef}
              contentRef={contentRef}
              onScroll={recomputeWindow}
              ariaLabel="Inventory catalog and results"
              className="bg-[color:var(--wf-bg-canvas)]"
            >

          <CollectionActiveFilterSummary filters={activeFilters} onClear={clearAllFilters} />
          {primaryTab === "special" && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(["all", "kdrives", "archonShards", "amps", "companionClaws", "forma"] as const).map((tab) => (
                <PillButton key={tab} label={tab === "all" ? "All special" : tab === "archonShards" ? "Archon Shards" : tab === "companionClaws" ? "Companion Claws" : tab === "kdrives" ? "K-Drives" : tab.charAt(0).toUpperCase() + tab.slice(1)} active={specialTab === tab} onClick={() => setSpecialTab(tab)} />
              ))}
            </div>
          )}

          <CollectionFilterDisclosure id="inventory-advanced-filters" expanded={filtersExpanded}>
            <CollectionUtilityPanel className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {primaryTab !== "safeToSell" ? (
                <div className="space-y-3">
                  <CollectionRefineGroup label="Ownership">
                    <div className="flex flex-wrap gap-2">
                      {(["all", "owned", "unowned"] as const).map((filter) => (
                        <PillButton key={filter} label={filter === "all" ? "All" : filter === "owned" ? "Owned" : "Unowned"} active={ownershipFilter === filter} onClick={() => setOwnershipFilter(filter)} />
                      ))}
                    </div>
                  </CollectionRefineGroup>
                  <CollectionRefineGroup label="Status & availability">
                    <div className="flex flex-wrap gap-2">
                      <PillButton label="Mastered" active={ownershipFilter === "mastered"} onClick={() => setOwnershipFilter(ownershipFilter === "mastered" ? "all" : "mastered")} />
                      <PillButton label={masteryRank === null ? "Within current MR" : `Within current MR (${masteryRank})`} active={showAvailableNow} onClick={() => { if (masteryRank !== null) setShowAvailableNow(!showAvailableNow); }} />
                      <PillButton label="Available sources" active={showAvailableOnly} onClick={() => setShowAvailableOnly(!showAvailableOnly)} />
                    </div>
                  </CollectionRefineGroup>
                </div>
              ) : null}
              <CollectionRefineGroup label="Prime & vaulted">
                <div className="flex flex-wrap gap-2">
                  <FilterTagButton label="Prime" state={variantFilters.prime} title={variantFilters.prime === "include" ? "Showing Prime items only. Click again to exclude them." : variantFilters.prime === "exclude" ? "Prime items are excluded. Click again to clear." : "Click to show Prime items only."} onClick={() => toggleVariantFilter("prime")} />
                  <FilterTagButton label="Vaulted" state={variantFilters.vaulted} title={variantFilters.vaulted === "include" ? "Showing vaulted items only. Click again to exclude them." : variantFilters.vaulted === "exclude" ? "Vaulted items are excluded. Click again to clear." : "Click to show vaulted items only."} onClick={() => toggleVariantFilter("vaulted")} />
                </div>
              </CollectionRefineGroup>
              <div className="min-w-0 xl:col-span-2">
              <CollectionRefineGroup label="Column filters">
                <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  <label className="grid gap-1 text-xs text-[color:var(--wf-text-muted)]">
                    Type
                    <select className="w-full min-w-0 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-2 text-sm text-[color:var(--wf-text)]" value={tableTypeFilter} onChange={(event) => setTableTypeFilter(event.target.value)}>
                      <option value="all">All types</option>
                      {tableTypeOptions.map((type) => <option key={type} value={type}>{type}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-[color:var(--wf-text-muted)]">
                    Release
                    <select className="w-full min-w-0 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-2 text-sm text-[color:var(--wf-text)]" value={tableReleaseFilterMode} onChange={(event) => setTableReleaseFilterMode(event.target.value as ReleaseColumnFilterMode)}>
                      <option value="all">All release</option>
                      <option value="exists">Has date</option>
                      <option value="before">Before</option>
                      <option value="after">After</option>
                    </select>
                    {(tableReleaseFilterMode === "before" || tableReleaseFilterMode === "after") && <input aria-label="Release date" className="w-full min-w-0 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-2 text-sm text-[color:var(--wf-text)]" type="date" value={tableReleaseFilterValue} onChange={(event) => setTableReleaseFilterValue(event.target.value)} />}
                  </label>
                  <label className="grid gap-1 text-xs text-[color:var(--wf-text-muted)]">
                    Access
                    <select className="w-full min-w-0 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-2 text-sm text-[color:var(--wf-text)]" value={tableAccessFilter} onChange={(event) => setTableAccessFilter(event.target.value as AccessFilter)}>
                      <option value="all">All access</option>
                      <option value="available">Available</option>
                      <option value="partial">Partial</option>
                      <option value="blocked">Locked</option>
                      <option value="vaulted">Vaulted</option>
                      <option value="limited">Limited</option>
                      <option value="market">Market</option>
                      <option value="retired">Retired</option>
                      <option value="unknown">Unknown</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-[color:var(--wf-text-muted)]">
                    Mastery Rank
                    <select className="w-full min-w-0 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-2 text-sm text-[color:var(--wf-text)]" value={tableMrFilterMode} onChange={(event) => setTableMrFilterMode(event.target.value as MrColumnFilterMode)}>
                      <option value="all">All MR</option>
                      <option value="exists">Has MR</option>
                      <option value="equals">Equals</option>
                      <option value="lte">At or under</option>
                      <option value="gte">At or above</option>
                    </select>
                    {tableMrFilterMode === "equals" || tableMrFilterMode === "lte" || tableMrFilterMode === "gte" ? (
                      <select aria-label="Mastery Rank value" className="w-full min-w-0 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-2 text-sm text-[color:var(--wf-text)]" value={tableMrFilterValue} onChange={(event) => setTableMrFilterValue(event.target.value)}>
                        <option value="">Any MR</option>
                        {tableMrOptions.map((mr) => <option key={mr} value={String(mr)}>MR {mr}</option>)}
                      </select>
                    ) : null}
                  </label>
                  <label className="grid gap-1 text-xs text-[color:var(--wf-text-muted)]">
                    Mastery State
                    <select className="w-full min-w-0 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-2 text-sm text-[color:var(--wf-text)]" value={tableMasteredFilter} onChange={(event) => setTableMasteredFilter(event.target.value as MasteredColumnFilter)}>
                      <option value="all">All states</option>
                      <option value="mastered">Mastered</option>
                      <option value="unmastered">Not mastered</option>
                      <option value="na">N/A</option>
                    </select>
                  </label>
                </div>
              </CollectionRefineGroup>
              </div>
            </CollectionUtilityPanel>

          {primaryTab === "weapons" ? (
            <CollectionRefineBand title="Refine Weapons" className="gap-y-1.5">
              <CollectionChipRail>
                <SubTabButton
                  label="All"
                  active={weaponClassTab === "all"}
                  onClick={() => selectWeaponClass("all")}
                />
                <SubTabButton
                  label="Primary"
                  active={weaponClassTab === "primary"}
                  onClick={() => selectWeaponClass("primary")}
                />
                <SubTabButton
                  label="Secondary"
                  active={weaponClassTab === "secondary"}
                  onClick={() => selectWeaponClass("secondary")}
                />
                <SubTabButton
                  label="Melee"
                  active={weaponClassTab === "melee"}
                  onClick={() => selectWeaponClass("melee")}
                />
                <SubTabButton
                  label="Companion"
                  active={weaponClassTab === "companion"}
                  onClick={() => selectWeaponClass("companion")}
                />
              </CollectionChipRail>
              {weaponClassTab !== "companion" &&
              weaponClassTab !== "all" &&
              weaponTypeOptions.length > 0 ? (
                <CollectionRefineGroup
                  label="Weapon Type"
                  action={
                    Object.keys(weaponTypeFilters).length > 0 ? (
                      <button
                        className="text-xs text-[color:var(--wf-text)] underline hover:text-[color:var(--wf-text-strong)]"
                        onClick={() => setWeaponTypeFilters({})}
                      >
                        Clear type filters
                      </button>
                    ) : null
                  }
                >
                  <CollectionChipRail>
                    {weaponTypeOptions.map((t) => {
                      const state = weaponTypeFilters[t];
                      return (
                        <FilterTagButton
                          key={t}
                          label={titleCase(t)}
                          state={state}
                          title={
                            state === "include"
                              ? `Including ${titleCase(t)}. Click again to exclude it.`
                              : state === "exclude"
                                ? `Excluding ${titleCase(t)}. Click again to clear it.`
                                : `Click to include ${titleCase(t)}.`
                          }
                          onClick={() => {
                            setWeaponTypeFilters((prev) => {
                              const nextState = cycleTagFilterState(prev[t]);
                              const next = { ...prev };
                              if (!nextState) delete next[t];
                              else next[t] = nextState;
                              return next;
                            });
                          }}
                        />
                      );
                    })}
                  </CollectionChipRail>
                </CollectionRefineGroup>
              ) : null}
            </CollectionRefineBand>
          ) : primaryTab === "warframesVehicles" ? (
            <CollectionRefineBand title="Refine Warframes & Vehicles" className="gap-y-1.5">
              <CollectionChipRail>
                <SubTabButton
                  label="All"
                  active={wfVehTab === "all"}
                  onClick={() => setWfVehTab("all")}
                />
                <SubTabButton
                  label="Warframes"
                  active={wfVehTab === "warframes"}
                  onClick={() => setWfVehTab("warframes")}
                />
                <SubTabButton
                  label="Archwings"
                  active={wfVehTab === "archwings"}
                  onClick={() => setWfVehTab("archwings")}
                />
                <SubTabButton
                  label="Necramechs"
                  active={wfVehTab === "necramechs"}
                  onClick={() => setWfVehTab("necramechs")}
                />
              </CollectionChipRail>
            </CollectionRefineBand>
          ) : primaryTab === "companions" ? (
            <CollectionRefineBand title="Refine Companions" className="gap-y-1.5">
              <CollectionChipRail>
                <SubTabButton
                  label="All"
                  active={companionsTab === "all"}
                  onClick={() => setCompanionsTab("all")}
                />
                <SubTabButton
                  label="Hound"
                  active={companionsTab === "hound"}
                  onClick={() => setCompanionsTab("hound")}
                />
                <SubTabButton
                  label="Kavat"
                  active={companionsTab === "kavat"}
                  onClick={() => setCompanionsTab("kavat")}
                />
                <SubTabButton
                  label="Kubrow"
                  active={companionsTab === "kubrow"}
                  onClick={() => setCompanionsTab("kubrow")}
                />
                <SubTabButton
                  label="Predasite"
                  active={companionsTab === "predasite"}
                  onClick={() => setCompanionsTab("predasite")}
                />
                <SubTabButton
                  label="Vulpaphyla"
                  active={companionsTab === "vulpaphyla"}
                  onClick={() => setCompanionsTab("vulpaphyla")}
                />
                <SubTabButton
                  label="Moa"
                  active={companionsTab === "moa"}
                  onClick={() => setCompanionsTab("moa")}
                />
                <SubTabButton
                  label="Sentinel"
                  active={companionsTab === "sentinel"}
                  onClick={() => setCompanionsTab("sentinel")}
                />
              </CollectionChipRail>
            </CollectionRefineBand>
          ) : primaryTab === "safeToSell" ? (
            <CollectionRefineBand title="Sell Rules" className="gap-y-4">
              <div className="grid gap-6 xl:grid-cols-[18.5rem_minmax(0,1fr)] xl:gap-8">
                <div className="space-y-5 xl:border-r xl:border-[color:var(--wf-border-subtle)] xl:pr-8">
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">View</div>
                    <div className="space-y-2">
                      <SafeToSellModeButton
                        label="All Items"
                        active={safeToSellViewMode === "all"}
                        onClick={() => setSafeToSellViewMode("all")}
                      />
                      <SafeToSellModeButton
                        label="Safe Only"
                        active={safeToSellViewMode === "safe"}
                        onClick={() => setSafeToSellViewMode("safe")}
                      />
                      <SafeToSellModeButton
                        label="Protected Only"
                        active={safeToSellViewMode === "protected"}
                        onClick={() => setSafeToSellViewMode("protected")}
                      />
                    </div>
                  </div>

                  <div className="border-t border-[color:var(--wf-border-subtle)] pt-4">
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Scope</div>
                    <PillButton
                      label="Owned only"
                      active={safeToSellOwnedOnly}
                      onClick={() => setSafeToSellOwnedOnly((value) => !value)}
                    />
                  </div>
                </div>

                <div className="space-y-4 pt-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Protected Sources</div>
                      <div className="h-px w-10 bg-[color:var(--wf-border-subtle)]" />
                    </div>
                    <SafeToSellStatusPill tone="neutral">
                      {activeSafeToSellProtectionCount} active rule{activeSafeToSellProtectionCount === 1 ? "" : "s"}
                    </SafeToSellStatusPill>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
                    {(Object.keys(SAFE_TO_SELL_PROTECTION_META) as SafeToSellProtectionKey[]).map((key) => (
                      <SafeToSellRuleChip
                        key={key}
                        label={SAFE_TO_SELL_PROTECTION_META[key].label}
                        description={SAFE_TO_SELL_PROTECTION_META[key].description}
                        active={safeToSellProtections[key]}
                        onClick={() => toggleSafeToSellProtection(key)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </CollectionRefineBand>
          ) : null}
          </CollectionFilterDisclosure>

          <InventoryTableSection
            primaryTab={primaryTab}
            safeToSellSafeCount={safeToSellSafeCount}
            safeToSellProtectedCount={safeToSellProtectedCount}
            inventoryGridTemplate={inventoryGridTemplate}
            visibleTableColumns={visibleTableColumns}
            sortKey={sortKey}
            cycleSort={cycleSort}
            columnMeta={columnMeta}
            allDisplayedChecked={allDisplayedChecked}
            toggleDisplayedSelection={toggleDisplayedSelection}
            selectedDisplayedCount={selectedDisplayedCount}
            actionsMenuOpen={actionsMenuOpen}
            setActionsMenuOpen={setActionsMenuOpen}
            applySelectedGoalAdd={applySelectedGoalAdd}
            applySelectedGoalRemove={applySelectedGoalRemove}
            applySelectedCountUpdate={applySelectedCountUpdate}
            applySelectedMastery={applySelectedMastery}
            tableTypeFilter={tableTypeFilter}
            setTableTypeFilter={setTableTypeFilter}
            tableTypeOptions={tableTypeOptions}
            tableReleaseFilterMode={tableReleaseFilterMode}
            setTableReleaseFilterMode={setTableReleaseFilterMode}
            tableReleaseFilterValue={tableReleaseFilterValue}
            setTableReleaseFilterValue={setTableReleaseFilterValue}
            tableAccessFilter={tableAccessFilter}
            setTableAccessFilter={setTableAccessFilter}
            tableMrFilterMode={tableMrFilterMode}
            setTableMrFilterMode={setTableMrFilterMode}
            tableMrFilterValue={tableMrFilterValue}
            setTableMrFilterValue={setTableMrFilterValue}
            tableMrOptions={tableMrOptions}
            tableMasteredFilter={tableMasteredFilter}
            setTableMasteredFilter={setTableMasteredFilter}
            rowsAnchorRef={rowsAnchorRef}
            totalHeight={totalHeight}
            translateY={translateY}
            slice={slice}
            allRows={finalFiltered}
            finalFilteredLength={finalFiltered.length}
            rowHeight={ROW_H}
            goalByCatalogId={goalByCatalogId}
            sellSafetyById={sellSafetyById}
            safeToSellProtections={safeToSellProtections}
            selectedDetailId={null}
            setSelectedDetailId={openItemDossier}
            selectedRowIds={selectedRowIds}
            toggleRowSelection={toggleRowSelection}
            mastered={mastered}
            overLevelMastered={overLevelMastered}
            evaluateSourceAccess={evaluateSourceAccess}
            getPrimeAvailabilityStatus={heavyCatalogMods?.getPrimeAvailabilityStatus ?? FALLBACK_PRIME_AVAILABILITY}
            worldState={worldState}
            setCount={setCount}
            setOverLevelMastered={setOverLevelMastered}
            setMastered={setMastered}
            removeGoal={removeGoal}
            addGoalItem={addGoalItem}
            setGoalQty={setGoalQty}
          />
        </CollectionScrollSurface>
      </div>
    </section>
  );
}
