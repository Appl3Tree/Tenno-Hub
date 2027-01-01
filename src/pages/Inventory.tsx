// ===== FILE: src/pages/Inventory.tsx =====
// src/pages/Inventory.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FULL_CATALOG,
  type CatalogId,
} from "../domain/catalog/loadFullCatalog";
import { getStandaloneCatalogRedirect } from "../domain/catalog/acquisitionEligibility";
import { canonicalizeCatalogCounts, getCanonicalCatalogId } from "../domain/catalog/catalogIdentity";
import { resolveCatalogMediaEntry, useCatalogMediaManifestReady, useSpoilerMediaContext } from "../domain/catalog/catalogMedia";
import { getFoundryCount } from "../domain/items/foundryInventory";
import { isEntitySpoilerConcealed } from "../domain/logic/spoilerVisibility";
import { SYNDICATE_VENDOR_CATALOG } from "../domain/catalog/syndicates/syndicateVendorCatalog";
import { isNonPlayableCatalogRecord, isRecordUnresolvedReleaseHold } from "../domain/catalog/unreleasedCatalogRecords";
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
} from "./inventory/InventoryDetailComponents";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import {
  FAST_SUPPLEMENTAL_CATALOG_IDS,
  createPendingProgressionAccessEvaluator,
  evaluateFastDefaultSourceAccess,
  getFastPrimeAvailabilityStatus,
  getFastSafeToSellProtectionKeys,
  getFastSourceSpecificityScore,
  getFastWeaponIngredientIndex,
} from "../domain/catalog/inventoryFastIndex";
import { useWorldStateData } from "../lib/useWorldStateData";
import { DUCAT_QUOTE_MAX_AGE_MS, loadMarketPrices, useMarketPrices } from "../lib/warframeMarket";
import {
  compareDucatEvaluations,
  evaluateInventoryDucatRow,
  hasDucatCatalogQuotes,
  loadDucatThreshold,
  saveDucatThreshold,
  summarizeInventoryDucatPlan,
  type DucatViewMode,
  type InventoryDucatEvaluation,
} from "../domain/logic/ducatValue";
import { DUCAT_VIEW_LABELS, InventoryDucatControls } from "./inventory/InventoryDucatControls";
import {
  SAFE_TO_SELL_PROTECTION_META,
  collectSafeToSellReservations,
  getActiveSafeToSellProtectionReasons,
  type SafeToSellProtectionKey,
} from "../domain/logic/safeToSell";
import { WorkspaceAction, WorkspaceCommandBar } from "../components/workspace/WorkspaceChrome";
import { getStorageScopeEpoch } from "../store/scopedStorageCore";
import { openSearchDetailFromWorkspace } from "../domain/search/searchDetailNavigation";
import { getSearchDetailRefForCatalogId } from "../domain/search/catalogDetailRef";
import {
  COLLECTION_LEDGER_SHELL_CLASS,
  CollectionActiveFilterSummary,
  CollectionChipRail,
  CollectionFilterDisclosure,
  CollectionModeBand,
  CollectionRefineBand,
  CollectionRefineGroup,
  CollectionResultCount,
  CollectionScrollSurface,
  CollectionTagChip,
  CollectionUtilityPanel,
  type CollectionActiveFilter,
} from "../components/collection/CollectionLedgerShell";
import { useCollectionVirtualWindow } from "../components/collection/useCollectionVirtualWindow";
import { getManualReleaseDateFallback } from "../catalog/items/manualReleaseDates";
import { normalize } from "./inventory/inventoryHelpers";
import {
  ensureInventorySourceMeta,
  getAllEntry,
} from "./inventory/inventorySourceHelpers";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../domain/items/internalFarmingRecord";
import { getLoadedInventoryMeta } from "../domain/catalog/inventoryMetaLoader";
import {
  DEFAULT_INVENTORY_COLUMNS,
  DUCAT_INVENTORY_COLUMNS,
  EXCLUDED_INVENTORY_PATHS,
  INVENTORY_COLUMN_STORAGE_KEY,
  classifyFromRecord,
  cycleTagFilterState,
  getInventoryItemTypeLabel,
  getSortableReleaseDate,
  isBaseTemplateCompanion,
  isBaseTemplateRelic,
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
  inventorySearchAliases,
  isSafeToSellSlotBearingRow,
  preferInventoryRow,
  type AccessFilter,
  type ActiveGoalRequirement,
  type MasteredColumnFilter,
  type MrColumnFilterMode,
  type ReleaseColumnFilterMode,
  type Row,
  type SafeToSellViewMode,
  type VariantFilter,
} from "./inventory/inventoryRows";
import {
  InventoryBulkDialog,
  InventorySearchAndBulkBar,
  InventoryTableSection,
  captureVisibleInventoryRows,
  type InventoryBulkSelection,
  type InventoryBulkUndo,
  type InventorySellSafetyInfo,
} from "./inventory/inventoryTableSection";
import {
  getLoadedInventoryHeavyCatalogModules,
  loadInventoryHeavyCatalogModules,
  type InventoryHeavyCatalogModules,
} from "./inventory/inventoryHeavyModules";
import { CodexReleasePicker } from "../components/codex/CodexReleasePicker";
import {
  inventoryWeaponTypeFiltersForBrowse,
  useSpecialistCodexReleaseFilter,
  type InventoryWeaponTypeFilterScope,
  type SpecialistBrowseState,
} from "../domain/codex/specialistReleaseSync";

const INVENTORY_LABEL_COLLATOR = new Intl.Collator();
const EMPTY_SELL_SAFETY = new Map<string, InventorySellSafetyInfo>();
const OPTIONAL_SELL_PROTECTIONS = Object.keys(DEFAULT_SAFE_TO_SELL_PROTECTIONS) as SafeToSellProtectionKey[];
const RESERVED_SELL_PROTECTION = SAFE_TO_SELL_PROTECTION_META.reservedByGoalsOrSyndicates;
const OWNERSHIP_LABELS = {
  all: "All",
  owned: "Owned",
  unowned: "Unowned",
  mastered: "Mastered",
  foundry: "In Foundry",
} satisfies Record<SpecialistBrowseState<"inventory">["ownershipFilter"], string>;

let lazyInventoryCatalogIds: CatalogId[] | null = null;
function getInventoryCatalogIds(): CatalogId[] {
  if (!lazyInventoryCatalogIds) {
    const seen = new Set<string>(FULL_CATALOG.displayableInventoryItemIds as CatalogId[]);
    const supplemental: CatalogId[] = [];
    for (const id of FAST_SUPPLEMENTAL_CATALOG_IDS) {
      if (seen.has(id) || !FULL_CATALOG.recordsById[id]?.displayName) continue;
      seen.add(id);
      supplemental.push(id);
    }
    lazyInventoryCatalogIds = [
      ...(FULL_CATALOG.displayableInventoryItemIds as CatalogId[]),
      ...supplemental,
    ];
  }
  return lazyInventoryCatalogIds;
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
let cachedStaticSellSafetyById: Map<string, InventorySellSafetyInfo> | null = null;

function getStaticSellSafetyById(
  index: ReturnType<typeof getFastWeaponIngredientIndex>,
): Map<string, InventorySellSafetyInfo> {
  if (cachedStaticSellSafetyById) return cachedStaticSellSafetyById;
  const staticMap = new Map<string, InventorySellSafetyInfo>();
  for (const [key, weaponRecipeUses] of index) {
    if (weaponRecipeUses.length > 0) {
      staticMap.set(key, { protectionReasons: [], weaponRecipeUses, activeGoalNeeds: EMPTY_ARRAY });
    }
  }
  cachedStaticSellSafetyById = staticMap;
  return staticMap;
}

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

function getBaseInventoryRows(hasMeta: boolean): Row[] {
  const cacheKey = hasMeta ? "meta" : "nometa";
  const hit = cachedBaseRowsByKey.get(cacheKey);
  if (hit) return hit;

  const noMetaSameAcq = hasMeta ? cachedBaseRowsByKey.get("nometa") : undefined;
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

  const catalogIds = getInventoryCatalogIds();
  const base: Row[] = [];

  for (const id of catalogIds) {
    const rec = FULL_CATALOG.recordsById[id];
    if (!rec?.displayName) continue;
    const rawPath = resolveRecordPath(rec);
    const categories = rec.categories ?? [];

    if (
      EXCLUDED_INVENTORY_PATHS.has(rawPath) ||
      isNonPlayableCatalogRecord(rawPath) ||
      isRecordUnresolvedReleaseHold(rawPath) ||
      getStandaloneCatalogRedirect(rawPath) ||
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
      dedupedByLabel.set(key, preferInventoryRow(existing, row, undefined, getFastSourceSpecificityScore));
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
    getLoadedInventoryHeavyCatalogModules,
  );
  const [heavyCatalogLoadError, setHeavyCatalogLoadError] = useState<string | null>(null);
  const [heavyCatalogRetryTick, setHeavyCatalogRetryTick] = useState(0);

  useEffect(() => {
    if (inventoryMeta) return;
    let cancelled = false;
    let idleId: number | null = null;
    const timerId = window.setTimeout(() => {
      const load = () => {
        if (cancelled) return;
        void ensureInventorySourceMeta().then((loaded) => {
          if (!cancelled && loaded) setInventoryMeta(getLoadedInventoryMeta());
        });
      };
      if (typeof window.requestIdleCallback === "function") {
        idleId = window.requestIdleCallback(load, { timeout: 2000 });
      } else {
        load();
      }
    }, 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [inventoryMeta]);
  const counts = useTrackerStore(
    (s) => s.state.inventory.counts ?? EMPTY_NUM_RECORD,
  );
  const foundryCounts = useTrackerStore((s) => s.state.inventory.foundryCounts);
  const { spoilerProtection, completedPrereqs: mediaPrereqs } = useSpoilerMediaContext();
  const mediaGeneration = useCatalogMediaManifestReady(Boolean(foundryCounts) && spoilerProtection);
  const getVisibleFoundryCount = useCallback((row: Row) => {
    const count = getFoundryCount(foundryCounts, row.id);
    if (count <= 0 || !spoilerProtection) return count;

    // Recheck once the existing media manifest can identify spoiler-gated entries.
    void mediaGeneration;
    const { status, spoilerPrereq } = resolveCatalogMediaEntry({
      id: row.id,
      name: row.label,
      spoilerProtection,
      completedPrereqs: mediaPrereqs,
    });
    if (status === "loading" || isEntitySpoilerConcealed({
      catalogId: row.id,
      spoilerPrereq,
      spoilerProtection,
      completedPrereqs: mediaPrereqs,
    })) return 0;
    return count;
  }, [foundryCounts, mediaGeneration, mediaPrereqs, spoilerProtection]);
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
      map.set(getCanonicalCatalogId(String(g.catalogId)), g);
    }
    return map;
  }, [goals]);

  const activeGoals = useMemo(() => goals.filter((goal) => goal && goal.isActive !== false && (goal.type === "item" || goal.type === "mod" || goal.type === "arcane")), [goals]);
  const sharedGoalPlan = useMemo(() => {
    if (activeGoals.length === 0 || !heavyCatalogMods) return null;
    return heavyCatalogMods.buildCatalogSharedRequirementPlan({
      goals: activeGoals.map((goal) => ({ ...goal, catalogId: getCanonicalCatalogId(String(goal.catalogId)) })),
      inventory: { counts, credits: inventoryCredits, arcaneRanks, foundryCounts },
      completedPrereqs: effectiveCompletedPrereqs,
      explicitCompletedPrereqs: completedPrereqs,
      spoilerProtection,
      vaultTrader: worldState?.vaultTrader,
    });
  }, [heavyCatalogMods, activeGoals, counts, inventoryCredits, arcaneRanks, foundryCounts, effectiveCompletedPrereqs, completedPrereqs, spoilerProtection, worldState?.vaultTrader]);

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
        const canonicalId = getCanonicalCatalogId(itemId);
        const existing = byItemId.get(canonicalId);
        if (existing) existing.push(requirement);
        else byItemId.set(canonicalId, [requirement]);
      }
    }

    for (const needs of byItemId.values()) needs.sort((a, b) => a.goalName.localeCompare(b.goalName) || a.goalId.localeCompare(b.goalId));
    return byItemId;
  }, [sharedGoalPlan]);

  const codexRelease = useSpecialistCodexReleaseFilter("inventory");
  const { updateBrowse } = codexRelease;
  const { query, sortKey, primaryTab, inventorySubtab, ownershipFilter, variantFilters, tableAccessFilter, tableMasteredFilter, safeToSellViewMode, ducatViewMode } = codexRelease.browse;
  const ducatMode = primaryTab === "ducats";
  const safeToSellMode = primaryTab === "safeToSell";
  const safeToSellOwnedOnly = safeToSellMode && ownershipFilter === "owned";
  const setOwnershipFilter = (next: typeof ownershipFilter) => updateBrowse({ ownershipFilter: next });
  const setSafeToSellViewMode = (next: SafeToSellViewMode) => updateBrowse({ safeToSellViewMode: next });
  const setDucatViewMode = (next: DucatViewMode) => updateBrowse({ ducatViewMode: next });

  const marketIndex = useMarketPrices();
  const [ducatThreshold, setDucatThreshold] = useState(loadDucatThreshold);
  const [ducatNowMs, setDucatNowMs] = useState(Date.now);
  const [ducatPricesSettled, setDucatPricesSettled] = useState(false);
  const [refreshingDucatPrices, setRefreshingDucatPrices] = useState(false);
  const ducatCatalogReady = useMemo(() => ducatMode && hasDucatCatalogQuotes(marketIndex), [ducatMode, marketIndex]);

  useEffect(() => {
    if (!ducatMode) return;
    let cancelled = false;
    void loadMarketPrices().then(() => {
      if (cancelled) return;
      setDucatPricesSettled(true);
      setDucatNowMs(Date.now());
    });
    return () => {
      cancelled = true;
    };
  }, [ducatMode]);

  function updateDucatThreshold(value: number) {
    setDucatThreshold(value);
    saveDucatThreshold(value);
  }

  async function refreshDucatPrices() {
    setRefreshingDucatPrices(true);
    try {
      await loadMarketPrices(true);
    } finally {
      setDucatPricesSettled(true);
      setDucatNowMs(Date.now());
      setRefreshingDucatPrices(false);
    }
  }
  const {
    releaseFilter: codexReleaseFilter,
    resolvedRange: codexResolvedRange,
    matchesCid: matchesCodexCid,
  } = codexRelease;
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  // 5.2: Additional filter state
  const [goalsOnly, setGoalsOnly] = useState(false);
  const [showAvailableNow, setShowAvailableNow] = useState(false);
  const [showAvailableOnly, setShowAvailableOnly] = useState(false);
  const setVariantFilters = (update: (current: typeof variantFilters) => typeof variantFilters) =>
    updateBrowse((current) => ({ variantFilters: update(current.variantFilters) }));
  const [tableTypeFilter, setTableTypeFilter] = useState("all");
  const setTableAccessFilter = (value: AccessFilter) => updateBrowse({ tableAccessFilter: value });
  const [tableMrFilterMode, setTableMrFilterMode] = useState<MrColumnFilterMode>("all");
  const [tableMrFilterValue, setTableMrFilterValue] = useState("");
  const setTableMasteredFilter = (value: MasteredColumnFilter) => updateBrowse({ tableMasteredFilter: value });
  const [tableReleaseFilterMode, setTableReleaseFilterMode] = useState<ReleaseColumnFilterMode>("all");
  const [tableReleaseFilterValue, setTableReleaseFilterValue] = useState("");

  const hasDynamicAccessInputs = useMemo(() => {
    if (Object.keys(effectiveCompletedPrereqs).length > 0) return true;
    for (const val of Object.values(counts)) {
      if (safeInt(val, 0) > 0) return true;
    }
    if ((worldState?.vaultTrader?.inventory?.length ?? 0) > 0) return true;
    return false;
  }, [effectiveCompletedPrereqs, counts, worldState?.vaultTrader]);

  const hasActiveGoals = activeGoals.length > 0;

  const hasOwnedRelics = useMemo(
    () =>
      Object.entries(counts).some(
        ([k, v]) => safeInt(v, 0) > 0 && k.includes("/Types/Game/Projections/"),
      ),
    [counts],
  );

  const [dispositionsLoadedTick, setDispositionsLoadedTick] = useState(0);
  const needsFullDispositions = tableAccessFilter !== "all" || showAvailableNow || showAvailableOnly;
  const needsDynamicCatalogModules =
    hasDynamicAccessInputs || hasActiveGoals || (needsFullDispositions && hasDynamicAccessInputs);

  const retryHeavyCatalogLoad = useCallback(() => {
    setHeavyCatalogLoadError(null);
    setHeavyCatalogRetryTick((n) => n + 1);
  }, []);

  const requiresImmediateHeavyCatalog =
    heavyCatalogRetryTick > 0 || safeToSellMode || (ducatMode && hasActiveGoals) || needsFullDispositions;

  useEffect(() => {
    if (heavyCatalogMods || !needsDynamicCatalogModules) return;
    let cancelled = false;
    let timerId: number | null = null;
    let idleId: number | null = null;

    const triggerLoad = () => {
      if (cancelled) return;
      void loadInventoryHeavyCatalogModules()
        .then((mods) => {
          if (!cancelled) {
            setHeavyCatalogLoadError(null);
            setHeavyCatalogMods(mods);
          }
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setHeavyCatalogLoadError(
              error instanceof Error && error.message
                ? error.message
                : "Failed to load progression and goal rules.",
            );
          }
        });
    };

    if (requiresImmediateHeavyCatalog) {
      triggerLoad();
    } else {
      timerId = window.setTimeout(() => {
        timerId = null;
        if (typeof window.requestIdleCallback === "function") {
          idleId = window.requestIdleCallback(() => {
            idleId = null;
            triggerLoad();
          }, { timeout: 1500 });
        } else {
          triggerLoad();
        }
      }, 400);
    }

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [heavyCatalogMods, needsDynamicCatalogModules, requiresImmediateHeavyCatalog, heavyCatalogRetryTick]);

  useEffect(() => {
    if (!needsFullDispositions || !heavyCatalogMods) return;
    let cancelled = false;
    void heavyCatalogMods
      .loadItemAcquisitionDispositions()
      .then(() => {
        if (!cancelled) setDispositionsLoadedTick((n) => n + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [needsFullDispositions, heavyCatalogMods]);

  const isAccessResolving = hasDynamicAccessInputs && !heavyCatalogMods && !heavyCatalogLoadError;
  const isGoalNeedsPending = hasActiveGoals && !heavyCatalogMods && !heavyCatalogLoadError;
  const isBadgesPending = isAccessResolving || isGoalNeedsPending;

  const evaluateSourceAccess = useMemo(() => {
    void dispositionsLoadedTick;
    if (!hasDynamicAccessInputs) {
      return evaluateFastDefaultSourceAccess;
    }
    if (!heavyCatalogMods) {
      return createPendingProgressionAccessEvaluator({
        worldState,
        hasOwnedRelics,
        errorReason: heavyCatalogLoadError,
      });
    }
    return heavyCatalogMods.createCatalogSourceAccessEvaluator({
      completedPrereqs: effectiveCompletedPrereqs,
      counts,
      vaultTrader: worldState?.vaultTrader,
    });
  }, [
    hasDynamicAccessInputs,
    heavyCatalogMods,
    heavyCatalogLoadError,
    hasOwnedRelics,
    dispositionsLoadedTick,
    effectiveCompletedPrereqs,
    counts,
    worldState,
  ]);

  const openItemDossier = useCallback((id: CatalogId) => {
    const rawId = String(id);
    const ref = getSearchDetailRefForCatalogId(id) ?? {
      kind: "item" as const,
      id: rawId.includes(":") ? rawId.slice(rawId.indexOf(":") + 1) : rawId,
    };
    openSearchDetailFromWorkspace(ref);
  }, []);

  const wfVehTab = primaryTab === "warframesVehicles" ? inventorySubtab as WarframesVehiclesTab : "all";
  const companionsTab = primaryTab === "companions" ? inventorySubtab as CompanionsTab : "all";
  const specialTab = primaryTab === "special" ? inventorySubtab as SpecialInventoryTab | "all" : "all";
  const weaponClassTab = primaryTab === "weapons" ? inventorySubtab as WeaponClassTab : "all";
  const setInventorySubtab = (next: SpecialistBrowseState<"inventory">["inventorySubtab"]) => updateBrowse({ inventorySubtab: next });
  const [weaponTypeScope, setWeaponTypeScope] = useState<InventoryWeaponTypeFilterScope | null>(null);
  const weaponTypeFilters = inventoryWeaponTypeFiltersForBrowse(codexRelease.browse, weaponTypeScope);

  function updateWeaponTypeFilters(update: (current: typeof weaponTypeFilters) => InventoryWeaponTypeFilterScope["filters"]) {
    setWeaponTypeScope((current) => ({
      weaponClass: weaponClassTab,
      filters: update(inventoryWeaponTypeFiltersForBrowse(codexRelease.browse, current)),
    }));
  }
  const [safeToSellProtections, setSafeToSellProtections] = useState<Record<SafeToSellProtectionKey, boolean>>(
    DEFAULT_SAFE_TO_SELL_PROTECTIONS,
  );
  const [visibleColumns, setVisibleColumns] = useState<InventoryColumnKey[]>(() =>
    loadVisibleInventoryColumns(),
  );
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const bulkButtonRef = useRef<HTMLButtonElement>(null);
  const [bulkSelection, setBulkSelection] = useState<InventoryBulkSelection | null>(null);
  const [bulkUndo, setBulkUndo] = useState<InventoryBulkUndo | null>(null);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      INVENTORY_COLUMN_STORAGE_KEY,
      JSON.stringify(visibleColumns),
    );
  }, [visibleColumns]);


  function selectPrimaryTab(next: PrimaryTab) {
    updateBrowse((current) => ({
      primaryTab: next,
      inventorySubtab: "all",
      safeToSellViewMode: "all",
      ducatViewMode: "all",
      sortKey: next === "ducats" ? "ducats-desc" : current.primaryTab === "ducats" ? "az" : current.sortKey,
      ownershipFilter: next === "ducats" || (next === "safeToSell" && current.ownershipFilter !== "owned") ? "all" : current.ownershipFilter,
    }));
    setWeaponTypeScope(null);
  }

  function selectWeaponClass(next: WeaponClassTab) {
    setInventorySubtab(next);
    setWeaponTypeScope(null);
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
    ducatValue: { label: "Ducats each", width: "minmax(94px,0.55fr)" },
    platPrice: { label: "Est. Plat each", width: "minmax(106px,0.65fr)" },
    ducatsPerPlat: { label: "Ducats / Plat", width: "minmax(116px,0.65fr)" },
    ducatVerdict: { label: "Recommendation", width: "minmax(150px,1fr)" },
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
    updateBrowse(({ sortKey }) => ({ sortKey: sortKey === nextKey && alternateKey ? alternateKey : nextKey }));
  }

  const canonicalCounts = useMemo(() => canonicalizeCatalogCounts(counts), [counts]);
  const baseRows = useMemo<Row[]>(() => {
    const staticRows = getBaseInventoryRows(Boolean(inventoryMeta));
    return staticRows.map((row) => {
      const value = safeInt(canonicalCounts[getCanonicalCatalogId(String(row.id))] ?? 0, 0);
      const isVaulted = row.isPrime
        ? getFastPrimeAvailabilityStatus(String(row.id), worldState) === "vaulted"
        : false;
      if (value === row.value && isVaulted === row.isVaulted) return row;
      return { ...row, value, isVaulted };
    });
  }, [canonicalCounts, inventoryMeta, worldState]);

  const checksReservations = safeToSellMode || ducatMode;
  const reservedIds = useMemo(() => checksReservations ? collectSafeToSellReservations({
    goals: activeGoals,
    goalRequirements: activeGoalNeedsByCatalogId.keys(),
    syndicates,
    rankCosts: SYNDICATE_VENDOR_CATALOG,
    lookupItemIds: (name) => FULL_CATALOG.nameIndex[normalize(name)],
    canonicalizeId: getCanonicalCatalogId,
  }) : null, [checksReservations, activeGoals, activeGoalNeedsByCatalogId, syndicates]);
  const reservationsUnverified = hasActiveGoals && !heavyCatalogMods;
  const ducatPlan = useMemo(() => {
    if (!ducatMode) return undefined;
    const evaluations = new Map<string, InventoryDucatEvaluation>();
    const rows: Row[] = [];
    if (!ducatCatalogReady) return { evaluations, rows };
    const seenStockIds = new Set<string>();
    for (const row of baseRows) {
      if (row.value <= 0) continue;
      const stockId = getCanonicalCatalogId(row.id);
      if (seenStockIds.has(stockId)) continue;
      const evaluation = evaluateInventoryDucatRow({
        id: row.id,
        label: row.label,
        path: row.path,
        ownedCount: row.value,
        marketIndex,
        threshold: ducatThreshold,
        nowMs: ducatNowMs,
        reserved: reservedIds?.has(stockId),
        protectionPending: reservationsUnverified,
      });
      if (!evaluation) continue;
      seenStockIds.add(stockId);
      evaluations.set(row.id, evaluation);
      rows.push(row);
    }
    return { evaluations, rows };
  }, [ducatMode, ducatCatalogReady, baseRows, marketIndex, ducatThreshold, ducatNowMs, reservedIds, reservationsUnverified]);
  const browsableRows = ducatPlan?.rows ?? baseRows;
  const ducatEvaluations = ducatPlan?.evaluations;

  // Re-evaluate freshness only when the earliest current quote actually crosses the 7-day threshold.
  useEffect(() => {
    if (!ducatEvaluations || ducatEvaluations.size === 0) return;
    let nextExpiryMs = Number.POSITIVE_INFINITY;
    for (const evaluation of ducatEvaluations.values()) {
      if (evaluation.quoteStatus !== "current" || !evaluation.observedAtIso) continue;
      const observedMs = Date.parse(evaluation.observedAtIso);
      if (!Number.isFinite(observedMs)) continue;
      const expiresAt = observedMs + DUCAT_QUOTE_MAX_AGE_MS + 1;
      if (expiresAt > ducatNowMs && expiresAt < nextExpiryMs) {
        nextExpiryMs = expiresAt;
      }
    }
    if (!Number.isFinite(nextExpiryMs)) return;
    const delayMs = Math.max(1, Math.min(nextExpiryMs - Date.now(), 2_147_483_647));
    const timer = window.setTimeout(() => setDucatNowMs(Date.now()), delayMs);
    return () => window.clearTimeout(timer);
  }, [ducatEvaluations, ducatNowMs]);

  const rows = useMemo<Row[]>(() => {
    const q = normalize(query);
    let list = !q
      ? browsableRows
      : browsableRows.filter((r) => {
          if (r.id === PLEXUS_ID) {
            return "plexus".includes(q) || "railjack".includes(q);
          }
          return getInventoryRowSearchBlob(r).includes(q);
        });

    if (sortKey === "az") return list;

    if (list === browsableRows) list = list.slice();
    list.sort((a, b) => {
      const aCount = a.value;
      const bCount = b.value;

      switch (sortKey) {
        case "ducats-desc":
        case "ducats-asc":
          return compareDucatEvaluations(ducatEvaluations?.get(a.id), ducatEvaluations?.get(b.id), sortKey === "ducats-desc" ? "desc" : "asc", a.label, b.label);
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
          const am = Number(checkMastered(mastered, overLevelMastered, String(a.id), a.path));
          const bm = Number(checkMastered(mastered, overLevelMastered, String(b.id), b.path));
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
          const am = a.masteryReq;
          const bm = b.masteryReq;
          if (am !== bm) return am - bm;
          break;
        }
        case "mr-desc": {
          const am = a.masteryReq;
          const bm = b.masteryReq;
          if (am !== bm) return bm - am;
          break;
        }
        default:
          break;
      }
      return INVENTORY_LABEL_COLLATOR.compare(a.label, b.label);
    });

    return list;
  }, [browsableRows, ducatEvaluations, mastered, overLevelMastered, query, sortKey]);

  const isSafeToSellVerificationBlocked = safeToSellMode && reservationsUnverified;
  const sellSafetyById = useMemo(() => {
    if (ducatMode) return EMPTY_SELL_SAFETY;
    const index = getFastWeaponIngredientIndex();
    if (!reservedIds && activeGoalNeedsByCatalogId.size === 0) {
      return getStaticSellSafetyById(index);
    }
    const map = new Map<string, InventorySellSafetyInfo>();
    if (!reservedIds) {
      for (const [key, weaponRecipeUses] of index) {
        if (weaponRecipeUses.length > 0) map.set(key, { protectionReasons: [], weaponRecipeUses, activeGoalNeeds: activeGoalNeedsByCatalogId.get(key) ?? EMPTY_ARRAY });
      }
      for (const [key, activeGoalNeeds] of activeGoalNeedsByCatalogId) {
        if (!map.has(key)) map.set(key, { protectionReasons: [], weaponRecipeUses: EMPTY_ARRAY, activeGoalNeeds });
      }
      return map;
    }
    for (const row of rows) {
      if (!isSafeToSellSlotBearingRow(row)) continue;
      const canonical = getCanonicalCatalogId(String(row.id));
      map.set(String(row.id), {
        protectionReasons: getActiveSafeToSellProtectionReasons(getFastSafeToSellProtectionKeys(row.id), safeToSellProtections, reservedIds.has(canonical)),
        weaponRecipeUses: index.get(canonical) ?? EMPTY_ARRAY,
        activeGoalNeeds: activeGoalNeedsByCatalogId.get(canonical) ?? EMPTY_ARRAY,
      });
    }
    return map;
  }, [ducatMode, reservedIds, rows, safeToSellProtections, activeGoalNeedsByCatalogId]);

  const activeSafeToSellProtectionCount = OPTIONAL_SELL_PROTECTIONS.filter((key) => safeToSellProtections[key]).length + 1;

  // 5.2: Ownership + availability filter applied after category filtering
  // (computationally expensive filters run only on already-filtered set)

  const weaponTypeOptions = useMemo(() => {
    if (primaryTab !== "weapons" || weaponClassTab === "all" || weaponClassTab === "companion") {
      return [];
    }
    const set = new Set<string>();
    for (const r of rows) {
      if (!r.cls.weaponClasses.has(weaponClassTab)) continue;
      for (const t of r.cls.weaponTypesByClass[weaponClassTab] ?? []) {
        if (t && t.trim()) set.add(normalize(t));
      }
    }
    const out = Array.from(set);
    out.sort((a, b) => a.localeCompare(b));
    return out;
  }, [primaryTab, rows, weaponClassTab]);

  const filtered = useMemo(() => {
    // Railjack tab — Plexus plus Railjack resources/items.
    if (primaryTab === "railjack") {
      return rows.filter((r) => r.cls.groups.has("railjack"));
    }

    if (primaryTab === "safeToSell") {
      return rows.filter((row) => isSafeToSellSlotBearingRow(row) && (!safeToSellOwnedOnly || row.value > 0));
    }

    // The Ducat view has already been restricted to owned, priced-catalog parts.
    if (primaryTab === "all" || primaryTab === "ducats") return rows;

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
    const { included, excluded } = splitTagFilterState(weaponTypeFilters);
    return rows.filter((r) => {
      if (!r.cls.groups.has("weapons")) return false;
      if (r.cls.groups.has("components")) return false;

      // For "all" tab, show every weapon class
      if (weaponClassTab !== "all" && !r.cls.weaponClasses.has(weaponClassTab))
        return false;

      // Type sub-filter (not applicable to companion tab or all tab)
      if (
        (included.length > 0 || excluded.length > 0) &&
        weaponClassTab !== "companion" &&
        weaponClassTab !== "all"
      ) {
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
    safeToSellOwnedOnly,
    primaryTab,
    wfVehTab,
    companionsTab,
    specialTab,
    weaponClassTab,
    weaponTypeFilters,
  ]);

  // 5.2: Apply additional filters after category tab filtering
  const foundryFilterCount = ownershipFilter === "foundry" ? getVisibleFoundryCount : null;
  const matchingRows = useMemo(() => {
    let result = filtered;

    if (primaryTab !== "safeToSell") {
      // Ownership / mastery filter
      if (ownershipFilter === "owned") {
        result = result.filter((r) => r.value > 0);
      } else if (ownershipFilter === "unowned") {
        result = result.filter((r) => r.value === 0);
      } else if (foundryFilterCount) {
        result = result.filter((r) => foundryFilterCount(r) > 0);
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
      result = result.filter((r) => {
        const id = getCanonicalCatalogId(String(r.id));
        return goalByCatalogId.has(id) || activeGoalNeedsByCatalogId.has(id);
      });
    }

    if (tableReleaseFilterMode !== "all") {
      result = result.filter((r) => {
        const hasValidDate = Boolean(r.releaseDate && r.releaseDate !== "0000-00-00");
        if (tableReleaseFilterMode === "exists") return hasValidDate;
        if (!tableReleaseFilterValue) return true;
        if (!hasValidDate || !r.releaseDate) return false;
        if (tableReleaseFilterMode === "before") return r.releaseDate < tableReleaseFilterValue;
        if (tableReleaseFilterMode === "after") return r.releaseDate > tableReleaseFilterValue;
        return true;
      });
    }

    if (codexReleaseFilter.mode !== "any") {
      if (!codexResolvedRange.valid) return [];
      result = result.filter((r) => matchesCodexCid(String(r.id)));
    }

    return result;
  }, [
    filtered,
    primaryTab,
    ownershipFilter,
    foundryFilterCount,
    goalsOnly,
    goalByCatalogId,
    activeGoalNeedsByCatalogId,
    showAvailableNow,
    showAvailableOnly,
    variantFilters,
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
    codexReleaseFilter.mode,
    codexResolvedRange.valid,
    matchesCodexCid,
  ]);

  const ducatSummary = useMemo(() => {
    if (!ducatEvaluations) return null;
    function* evaluationsForMatches() {
      for (const row of matchingRows) {
        const evaluation = ducatEvaluations?.get(row.id);
        if (evaluation) yield evaluation;
      }
    }
    return summarizeInventoryDucatPlan(evaluationsForMatches());
  }, [ducatEvaluations, matchingRows]);

  const { finalFiltered, safeToSellSafeCount, safeToSellProtectedCount } = useMemo(() => {
    if (!safeToSellMode) {
      const finalFiltered = ducatEvaluations && ducatViewMode !== "all" ? matchingRows.filter((row) => {
        const verdict = ducatEvaluations.get(row.id)?.verdict;
        return verdict === ducatViewMode || (ducatViewMode === "keep" && verdict === "checking");
      }) : matchingRows;
      return { finalFiltered, safeToSellSafeCount: 0, safeToSellProtectedCount: 0 };
    }
    const scopedRows: Row[] = [];
    let safeToSellSafeCount = 0;
    let safeToSellProtectedCount = 0;
    for (const row of matchingRows) {
      const info = sellSafetyById.get(String(row.id));
      const protectedItem = (info?.protectionReasons.length ?? 0) > 0;
      const safe = info && !protectedItem && !isSafeToSellVerificationBlocked && row.value > 0;
      if (safe) safeToSellSafeCount++;
      if (protectedItem) safeToSellProtectedCount++;
      if ((safeToSellViewMode === "safe" && safe) || (safeToSellViewMode === "protected" && protectedItem)) scopedRows.push(row);
    }
    return { finalFiltered: safeToSellViewMode === "all" ? matchingRows : scopedRows, safeToSellSafeCount, safeToSellProtectedCount };
  }, [safeToSellMode, matchingRows, ducatEvaluations, ducatViewMode, sellSafetyById, isSafeToSellVerificationBlocked, safeToSellViewMode]);

  const visibleTableColumns = useMemo(() => {
    if (ducatMode) return DUCAT_INVENTORY_COLUMNS;
    const ensured = visibleColumns.includes("item")
      ? visibleColumns
      : (["item", ...visibleColumns] as InventoryColumnKey[]);
    return DEFAULT_INVENTORY_COLUMNS.filter((column) => ensured.includes(column));
  }, [ducatMode, visibleColumns]);

  const inventoryGridTemplate = useMemo(() => {
    const widths = visibleTableColumns.map((column) => columnMeta[column].width).join(" ");
    return ducatMode ? widths : `40px ${widths}`;
  }, [columnMeta, ducatMode, visibleTableColumns]);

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
    setTableMrFilterMode("all");
    setTableMrFilterValue("");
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
    updateBrowse({ query: "", primaryTab: "all", inventorySubtab: "all", ownershipFilter: "all", variantFilters: {}, tableAccessFilter: "all", tableMasteredFilter: "all", safeToSellViewMode: "all", ducatViewMode: "all", releaseFilter: { mode: "any" } });
    setGoalsOnly(false);
    setShowAvailableNow(false);
    setShowAvailableOnly(false);
    setWeaponTypeScope(null);
    setSafeToSellProtections(DEFAULT_SAFE_TO_SELL_PROTECTIONS);
    resetColumnFilters();
  }

  const displayedRowIdSet = useMemo(
    () => (selectedRowIds.size === 0 ? null : new Set(finalFiltered.map((row) => String(row.id)))),
    [finalFiltered, selectedRowIds.size],
  );

  const selectedDisplayedCount = useMemo(() => {
    if (!displayedRowIdSet || selectedRowIds.size === 0) return 0;
    let total = 0;
    for (const id of selectedRowIds) {
      if (displayedRowIdSet.has(id)) total += 1;
    }
    return total;
  }, [selectedRowIds, displayedRowIdSet]);

  const allDisplayedChecked =
    selectedRowIds.size >= finalFiltered.length &&
    finalFiltered.length > 0 &&
    finalFiltered.every((row) => selectedRowIds.has(String(row.id)));

  useEffect(() => {
    if (!displayedRowIdSet) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedRowIds((current) => {
      if (current.size === 0) return current;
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
    specialTab,
    weaponClassTab,
    weaponTypeFilters,
    safeToSellProtections,
    safeToSellViewMode,
    safeToSellOwnedOnly,
    ducatViewMode,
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
    codexRelease.releaseFilter,
    sortKey,
    resetCollectionScroll,
  ]);


  // -----------------------------------------------

  function restoreBulkFocus() {
    requestAnimationFrame(() => {
      const button = bulkButtonRef.current;
      if (button && !button.disabled) button.focus({ preventScroll: true });
      else scrollportRef.current?.focus({ preventScroll: true });
    });
  }

  function openBulkReview() {
    setColumnMenuOpen(false);
    setBulkSelection({
      rows: finalFiltered,
      selectedIds: selectedRowIds,
      visibleIds: captureVisibleInventoryRows(scrollportRef.current),
      scopeEpoch: getStorageScopeEpoch(),
    });
  }

  const activeFilters: CollectionActiveFilter[] = [];
  if (query.trim()) activeFilters.push({ id: "search", label: `Search: ${query}`, onRemove: () => updateBrowse({ query: "" }) });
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
    activeFilters.push({ id: "primary-category", label: `Category: ${ducatMode ? "Ducats vs Plat" : label}`, onRemove: () => selectPrimaryTab("all") });
  }
  if (ducatMode && ducatViewMode !== "all") {
    activeFilters.push({ id: "ducat-view", label: DUCAT_VIEW_LABELS[ducatViewMode], onRemove: () => setDucatViewMode("all") });
  }
  if (!safeToSellMode && !ducatMode && ownershipFilter !== "all") {
    activeFilters.push({ id: "ownership", label: OWNERSHIP_LABELS[ownershipFilter], onRemove: () => setOwnershipFilter("all") });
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
    activeFilters.push({ id: "warframe-vehicle-subcategory", label: `Type: ${label}`, onRemove: () => setInventorySubtab("all") });
  }
  if (primaryTab === "companions" && companionsTab !== "all") {
    activeFilters.push({ id: "companion-subcategory", label: `Companion: ${titleCase(companionsTab)}`, onRemove: () => setInventorySubtab("all") });
  }
  if (primaryTab === "weapons") {
    for (const [type, state] of Object.entries(weaponTypeFilters) as Array<[string, TagFilterState]>) {
      addTagFilter(`weapon-type-${type}`, `Weapon type: ${titleCase(type)}`, state, () => updateWeaponTypeFilters((current) => { const next = { ...current }; delete next[type]; return next; }));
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
  if (codexRelease.releaseFilter.mode !== "any") {
    activeFilters.push({
      id: "codex-release",
      label: `Added in: ${codexRelease.resolvedRange.chipLabel}`,
      onRemove: () => codexRelease.setReleaseFilter({ mode: "any" }),
    });
  }
  if (tableReleaseFilterMode !== "all") {
    const releaseLabel = tableReleaseFilterMode === "exists" ? "Release date exists" : `${tableReleaseFilterMode === "before" ? "Release before" : "Release after"} ${tableReleaseFilterValue || "unknown date"}`;
    activeFilters.push({ id: "table-release", label: releaseLabel, onRemove: () => { setTableReleaseFilterMode("all"); setTableReleaseFilterValue(""); } });
  }
  if (primaryTab === "safeToSell") {
    if (safeToSellViewMode !== "all") activeFilters.push({ id: "safe-view", label: safeToSellViewMode === "safe" ? "Safe only" : "Protected only", onRemove: () => setSafeToSellViewMode("all") });
    if (safeToSellOwnedOnly) activeFilters.push({ id: "safe-owned", label: "Owned stock only", onRemove: () => setOwnershipFilter("all") });
    for (const key of OPTIONAL_SELL_PROTECTIONS) {
      if (safeToSellProtections[key] !== DEFAULT_SAFE_TO_SELL_PROTECTIONS[key]) {
        activeFilters.push({
          id: `safe-rule-${key}`,
          label: `${safeToSellProtections[key] ? "Protect" : "Ignore"}: ${SAFE_TO_SELL_PROTECTION_META[key].label}`,
          onRemove: () => setSafeToSellProtections((current) => ({ ...current, [key]: DEFAULT_SAFE_TO_SELL_PROTECTIONS[key] })),
        });
      }
    }
  }

  const ownedShownCount = useMemo(() => {
    if (ducatMode) return finalFiltered.length;
    let hasOwned = false;
    for (const key in canonicalCounts) {
      if ((canonicalCounts[key] ?? 0) > 0) {
        hasOwned = true;
        break;
      }
    }
    if (!hasOwned) return 0;
    return finalFiltered.reduce((sum, row) => sum + (row.value > 0 ? 1 : 0), 0);
  }, [ducatMode, canonicalCounts, finalFiltered]);

  const ducatPriceStatus = refreshingDucatPrices
    ? "Refreshing market prices…"
    : ducatCatalogReady
      ? "Warframe.Market estimates. Prices older than 7 days need review."
      : ducatPricesSettled ? "Prime part market data unavailable." : "Loading Prime part market data…";
  const ducatEmptyMessage = !ducatCatalogReady
    ? "No Prime part data to compare yet."
    : browsableRows.length === 0
      ? "No owned Prime parts with a known Ducat value. Import your inventory or record copies in Inventory."
      : "No owned Prime parts match these filters.";

  return (
    <section aria-labelledby="inventory-page-title" className="flex min-h-0 flex-1 flex-col gap-2 lg:h-full">
      {bulkSelection && (
        <InventoryBulkDialog selection={bulkSelection} returnFocusRef={bulkButtonRef} onCancel={() => setBulkSelection(null)} onApply={(undo) => {
          setBulkUndo(undo);
          setBulkNotice(`Updated ${undo.itemCount.toLocaleString()} ${undo.itemCount === 1 ? "item" : "items"}.`);
          setSelectedRowIds(new Set());
          setBulkSelection(null);
          restoreBulkFocus();
        }} />
      )}
      <WorkspaceCommandBar className="relative z-30 shrink-0 space-y-2 p-2 sm:p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-baseline gap-2.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">Inventory &amp; Catalog</span>
              <h1 id="inventory-page-title" className="text-lg font-semibold tracking-tight text-[color:var(--wf-text-strong)] sm:text-xl">Inventory</h1>
            </div>
            <button
              type="button"
              onClick={() =>
                codexRelease.handoffContext
                  ? codexRelease.returnToCodex(query)
                  : codexRelease.browseInCodex(query)
              }
              className="inline-flex min-h-11 sm:min-h-8 items-center gap-1.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-accent-text)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
            >
              {codexRelease.handoffContext ? "← Back to Codex" : "← Full Codex"}
            </button>
          </div>
          <CollectionResultCount matching={finalFiltered.length} total={browsableRows.length} owned={ownedShownCount} scope={ducatMode ? "eligible Prime parts" : undefined} />
        </div>

        <InventorySearchAndBulkBar
          ducatMode={ducatMode}
          query={query}
          setQuery={(value) => updateBrowse({ query: value }, "replace")}
          activeFilterCount={activeFilters.length}
          filtersExpanded={filtersExpanded}
          onToggleFilters={() => setFiltersExpanded((open) => !open)}
          allMatchingSelected={allDisplayedChecked}
          toggleMatchingSelection={toggleDisplayedSelection}
          selectedCount={selectedDisplayedCount}
          matchingCount={finalFiltered.length}
          bulkButtonRef={bulkButtonRef}
          onOpenBulk={openBulkReview}
          sortKey={sortKey}
          setSortKey={(value) => updateBrowse({ sortKey: value })}
          columnMenuOpen={columnMenuOpen}
          onToggleColumns={() => setColumnMenuOpen((open) => !open)}
          visibleTableColumns={visibleTableColumns}
          toggleColumn={toggleColumn}
          columnMeta={columnMeta}
        />
        {bulkNotice && (
          <div className="flex flex-wrap items-center gap-2 px-1 text-sm text-[color:var(--wf-text-muted)]">
            <p role="status">{bulkNotice}</p>
            {bulkUndo && (
              <WorkspaceAction className="min-h-11 text-xs" onClick={() => {
                const restored = bulkUndo.restore();
                setBulkUndo(null);
                setBulkNotice(restored ? "Restored the exact pre-bulk snapshot." : "Cannot undo: inventory, mastery, or goal data has changed since the bulk action.");
                restoreBulkFocus();
              }}>Undo bulk change</WorkspaceAction>
            )}
          </div>
        )}

        <CollectionModeBand className="overflow-x-auto border-b-0 bg-transparent px-0 py-0" segmentedClassName="!w-max !min-w-full !flex-nowrap">
          <TabButton
            label="All"
            active={primaryTab === "all"}
            onClick={() => selectPrimaryTab("all")}
          />
          <TabButton
            label="Ducats vs Plat"
            active={ducatMode}
            onClick={() => { if (!ducatMode) selectPrimaryTab("ducats"); }}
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

        <div className="flex flex-wrap items-center gap-2 px-1 pb-0.5">
          <CodexReleasePicker
            value={codexRelease.releaseFilter}
            onChange={codexRelease.setReleaseFilter}
            compact
          />
          {codexRelease.isLoadingDataset ? (
            <span role="status" className="text-xs text-[color:var(--wf-text-muted)]">
              Loading update index…
            </span>
          ) : codexRelease.datasetError ? (
            <button
              type="button"
              onClick={codexRelease.retryLoadDataset}
              className="min-h-11 sm:min-h-8 rounded-lg border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger)]/10 px-2.5 py-1 text-xs font-medium text-[color:var(--wf-danger)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
            >
              Update index error · Retry
            </button>
          ) : null}
          {!safeToSellMode && (
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Quick</span>
              {!ducatMode && (
                <>
                  {(["foundry", "owned", "unowned"] as const).map((filter) => (
                    <PillButton key={filter} label={OWNERSHIP_LABELS[filter]} active={ownershipFilter === filter} onClick={() => setOwnershipFilter(ownershipFilter === filter ? "all" : filter)} />
                  ))}
                  <PillButton label="Unmastered" active={tableMasteredFilter === "unmastered"} onClick={() => setTableMasteredFilter(tableMasteredFilter === "unmastered" ? "all" : "unmastered")} />
                </>
              )}
              <PillButton label="In Goals" active={goalsOnly} onClick={() => setGoalsOnly((v) => !v)} />
              <CollectionTagChip label="Prime" state={variantFilters.prime} onClick={() => toggleVariantFilter("prime")} />
              <CollectionTagChip label="Vaulted" state={variantFilters.vaulted} onClick={() => toggleVariantFilter("vaulted")} />
            </div>
          )}
        </div>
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
                <PillButton key={tab} label={tab === "all" ? "All special" : tab === "archonShards" ? "Archon Shards" : tab === "companionClaws" ? "Companion Claws" : tab === "kdrives" ? "K-Drives" : tab.charAt(0).toUpperCase() + tab.slice(1)} active={specialTab === tab} onClick={() => setInventorySubtab(tab)} />
              ))}
            </div>
          )}

          <CollectionFilterDisclosure id="inventory-advanced-filters" expanded={filtersExpanded}>
            <CollectionUtilityPanel className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {!safeToSellMode ? (
                <div className="space-y-3">
                  {!ducatMode && (
                    <CollectionRefineGroup label="Ownership">
                      <div className="flex flex-wrap gap-2">
                        {(["all", "owned", "unowned", "foundry"] as const).map((filter) => (
                          <PillButton key={filter} label={OWNERSHIP_LABELS[filter]} active={ownershipFilter === filter} onClick={() => setOwnershipFilter(filter)} />
                        ))}
                      </div>
                    </CollectionRefineGroup>
                  )}
                  <CollectionRefineGroup label="Status & availability">
                    <div className="flex flex-wrap gap-2">
                      {!ducatMode && <PillButton label="Mastered" active={ownershipFilter === "mastered"} onClick={() => setOwnershipFilter(ownershipFilter === "mastered" ? "all" : "mastered")} />}
                      <PillButton label={masteryRank === null ? "Within current MR" : `Within current MR (${masteryRank})`} active={showAvailableNow} onClick={() => { if (masteryRank !== null) setShowAvailableNow(!showAvailableNow); }} />
                      <PillButton label="Available sources" active={showAvailableOnly} onClick={() => setShowAvailableOnly(!showAvailableOnly)} />
                    </div>
                  </CollectionRefineGroup>
                </div>
              ) : null}
              <CollectionRefineGroup label="Prime & vaulted">
                <div className="flex flex-wrap gap-2">
                  <CollectionTagChip label="Prime" state={variantFilters.prime} onClick={() => toggleVariantFilter("prime")} />
                  <CollectionTagChip label="Vaulted" state={variantFilters.vaulted} onClick={() => toggleVariantFilter("vaulted")} />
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
                        onClick={() => setWeaponTypeScope(null)}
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
                        <CollectionTagChip
                          key={t}
                          label={titleCase(t)}
                          state={state}
                          onClick={() => {
                            updateWeaponTypeFilters((prev) => {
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
                  onClick={() => setInventorySubtab("all")}
                />
                <SubTabButton
                  label="Warframes"
                  active={wfVehTab === "warframes"}
                  onClick={() => setInventorySubtab("warframes")}
                />
                <SubTabButton
                  label="Archwings"
                  active={wfVehTab === "archwings"}
                  onClick={() => setInventorySubtab("archwings")}
                />
                <SubTabButton
                  label="Necramechs"
                  active={wfVehTab === "necramechs"}
                  onClick={() => setInventorySubtab("necramechs")}
                />
              </CollectionChipRail>
            </CollectionRefineBand>
          ) : primaryTab === "companions" ? (
            <CollectionRefineBand title="Refine Companions" className="gap-y-1.5">
              <CollectionChipRail>
                <SubTabButton
                  label="All"
                  active={companionsTab === "all"}
                  onClick={() => setInventorySubtab("all")}
                />
                <SubTabButton
                  label="Hound"
                  active={companionsTab === "hound"}
                  onClick={() => setInventorySubtab("hound")}
                />
                <SubTabButton
                  label="Kavat"
                  active={companionsTab === "kavat"}
                  onClick={() => setInventorySubtab("kavat")}
                />
                <SubTabButton
                  label="Kubrow"
                  active={companionsTab === "kubrow"}
                  onClick={() => setInventorySubtab("kubrow")}
                />
                <SubTabButton
                  label="Predasite"
                  active={companionsTab === "predasite"}
                  onClick={() => setInventorySubtab("predasite")}
                />
                <SubTabButton
                  label="Vulpaphyla"
                  active={companionsTab === "vulpaphyla"}
                  onClick={() => setInventorySubtab("vulpaphyla")}
                />
                <SubTabButton
                  label="Moa"
                  active={companionsTab === "moa"}
                  onClick={() => setInventorySubtab("moa")}
                />
                <SubTabButton
                  label="Sentinel"
                  active={companionsTab === "sentinel"}
                  onClick={() => setInventorySubtab("sentinel")}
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
                      onClick={() => setOwnershipFilter(safeToSellOwnedOnly ? "all" : "owned")}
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
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
                      <p className="font-semibold text-[color:var(--wf-text-strong)]">Always protect: {RESERVED_SELL_PROTECTION.label}</p>
                      <p>{RESERVED_SELL_PROTECTION.description}</p>
                    </div>
                    {OPTIONAL_SELL_PROTECTIONS.map((key) => (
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

          {ducatSummary && (
            <InventoryDucatControls
              threshold={ducatThreshold}
              onThresholdChange={updateDucatThreshold}
              viewMode={ducatViewMode}
              onViewModeChange={setDucatViewMode}
              summary={ducatSummary}
              refreshing={refreshingDucatPrices}
              onRefresh={() => { void refreshDucatPrices(); }}
              priceStatus={ducatPriceStatus}
            />
          )}

          <InventoryTableSection
            primaryTab={primaryTab}
            marketIndex={marketIndex}
            ducatEvaluations={ducatEvaluations}
            ducatEmptyMessage={ducatEmptyMessage}
            safeToSellSafeCount={safeToSellSafeCount}
            safeToSellProtectedCount={safeToSellProtectedCount}
            inventoryGridTemplate={inventoryGridTemplate}
            visibleTableColumns={visibleTableColumns}
            sortKey={sortKey}
            cycleSort={cycleSort}
            columnMeta={columnMeta}
            rowsAnchorRef={rowsAnchorRef}
            windowStart={vw.start}
            windowEnd={vw.end}
            allRows={finalFiltered}
            rowHeight={ROW_H}
            getFoundryCount={getVisibleFoundryCount}
            goalByCatalogId={goalByCatalogId}
            sellSafetyById={sellSafetyById}
            onOpenItem={openItemDossier}
            selectedRowIds={selectedRowIds}
            toggleRowSelection={toggleRowSelection}
            mastered={mastered}
            overLevelMastered={overLevelMastered}
            evaluateSourceAccess={evaluateSourceAccess}
            getPrimeAvailabilityStatus={getFastPrimeAvailabilityStatus}
            isBadgesPending={isBadgesPending}
            isAccessResolving={isAccessResolving}
            isSafeToSellPending={isSafeToSellVerificationBlocked}
            heavyCatalogLoadError={heavyCatalogLoadError}
            onRetryHeavyCatalog={retryHeavyCatalogLoad}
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
