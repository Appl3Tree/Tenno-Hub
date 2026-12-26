import { useEffect, useRef, useState, type RefObject } from "react";
import { useBelowLgViewport } from "../../lib/useIsMobileViewport";
import {
  formatMarketPriceTooltip,
  formatPlatPrice,
  lookupMarketPrice,
  useMarketPrices,
} from "../../lib/warframeMarket";
import { type CatalogId } from "../../domain/catalog/loadFullCatalog";
import type { getPrimeAvailabilityStatus as GetPrimeAvailabilityStatusFn } from "../../domain/catalog/vaultedItems";
import { SAFE_TO_SELL_PROTECTION_META, type SafeToSellProtectionKey } from "../../domain/logic/safeToSell";
import type { createCatalogSourceAccessEvaluator } from "../../domain/logic/sharedRequirementCatalog";
import { WorkspaceAction } from "../../components/workspace/WorkspaceChrome";
import { BufferedSearchInput } from "../../components/collection/BufferedSearchInput";
import { CollectionFiltersToggle } from "../../components/collection/CollectionLedgerShell";
import { type WorldStateData } from "../../lib/worldStateCache";
import { type UserGoalV1 } from "../../domain/models/userState";
import {
  DEFAULT_INVENTORY_COLUMNS,
  formatReleaseDate,
  type InventoryColumnKey,
  type PrimaryTab,
  type SortKey,
} from "./inventoryClassification";
import { safeInt } from "./inventoryFormatters";
import { SafeToSellStatusPill } from "./InventoryDetailComponents";
import {
  CATALOG_ACCESS_STATE_META,
  checkMastered,
  type AccessFilter,
  type MasteredColumnFilter,
  type MrColumnFilterMode,
  type ReleaseColumnFilterMode,
  type Row,
  type SellSafetyInfo,
} from "./inventoryRows";
import { ALL_BY_UNIQUE } from "./inventorySourceHelpers";
import { CatalogThumb } from "../../components/media/CatalogThumb";

export interface InventorySearchAndBulkBarProps {
  query: string;
  setQuery: (q: string) => void;
  activeFilterCount: number;
  filtersExpanded: boolean;
  setFiltersExpanded: (updater: (open: boolean) => boolean) => void;
  allDisplayedChecked: boolean;
  toggleDisplayedSelection: (checked: boolean) => void;
  selectedDisplayedCount: number;
  actionsMenuOpen: boolean;
  setActionsMenuOpen: (updater: (open: boolean) => boolean) => void;
  applySelectedGoalAdd: () => void;
  applySelectedGoalRemove: () => void;
  applySelectedCountUpdate: () => void;
  applySelectedMastery: (marked: boolean) => void;
  sortKey: SortKey;
  setSortKey: (key: SortKey) => void;
  columnMenuOpen: boolean;
  setColumnMenuOpen: (updater: (open: boolean) => boolean) => void;
  visibleTableColumns: InventoryColumnKey[];
  toggleColumn: (column: InventoryColumnKey) => void;
  columnMeta: Record<InventoryColumnKey, { label: string; width: string }>;
  finalFilteredLength: number;
  moreMenuOpen: boolean;
  setMoreMenuOpen: (updater: (open: boolean) => boolean) => void;
}

export function InventorySearchAndBulkBar({
  query,
  setQuery,
  activeFilterCount,
  filtersExpanded,
  setFiltersExpanded,
  allDisplayedChecked,
  toggleDisplayedSelection,
  selectedDisplayedCount,
  actionsMenuOpen,
  setActionsMenuOpen,
  applySelectedGoalAdd,
  applySelectedGoalRemove,
  applySelectedCountUpdate,
  applySelectedMastery,
  sortKey,
  setSortKey,
  columnMenuOpen,
  setColumnMenuOpen,
  visibleTableColumns,
  toggleColumn,
  columnMeta,
  moreMenuOpen,
  setMoreMenuOpen,
}: InventorySearchAndBulkBarProps) {
  return (
            <div className="grid grid-cols-[76px_minmax(0,1fr)_48px] items-center gap-1.5 p-1.5 sm:flex sm:gap-2 sm:p-2">
              <BufferedSearchInput
                aria-label="Search inventory items"
                className="col-span-full min-h-10 min-w-0 rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] sm:flex-1 sm:text-base"
                value={query}
                onValueChange={setQuery}
                placeholder="Search inventory..."
              />
              <CollectionFiltersToggle
                count={activeFilterCount}
                expanded={filtersExpanded}
                onClick={() => setFiltersExpanded((open) => !open)}
                controlsId="inventory-advanced-filters"
                className="w-full gap-1 px-1.5 text-xs sm:w-auto sm:gap-2 sm:px-3 sm:text-sm"
              />
              <div className="relative hidden min-h-10 items-center gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-2.5 sm:flex">
                <label className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center">
                  <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={allDisplayedChecked} onChange={(event) => toggleDisplayedSelection(event.target.checked)} aria-label="Select all displayed items" />
                </label>
                <button
                  className="rounded-lg border border-[color:var(--wf-border-subtle)] px-2.5 py-1.5 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={selectedDisplayedCount === 0}
                  onClick={() => setActionsMenuOpen((open) => !open)}
                >
                  Actions
                </button>
                <span className="whitespace-nowrap text-xs text-[color:var(--wf-text-dim)]">{selectedDisplayedCount} checked</span>
                {actionsMenuOpen && selectedDisplayedCount > 0 && (
                  <div className="wf-popover absolute left-0 top-[calc(100%+0.5rem)] z-40 w-56 rounded-2xl border p-2 backdrop-blur">
                    <button className="flex w-full rounded-xl px-3 py-2 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={applySelectedGoalAdd}>Add to Goals</button>
                    <button className="flex w-full rounded-xl px-3 py-2 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={applySelectedGoalRemove}>Remove from Goals</button>
                    <button className="flex w-full rounded-xl px-3 py-2 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={applySelectedCountUpdate}>Update Count</button>
                    <button className="flex w-full rounded-xl px-3 py-2 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={() => applySelectedMastery(true)}>Mark Mastery</button>
                    <button className="flex w-full rounded-xl px-3 py-2 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={() => applySelectedMastery(false)}>Unmark Mastery</button>
                  </div>
                )}
              </div>
              <label className="sr-only" htmlFor="inventory-sort">Sort inventory</label>
              <select
                id="inventory-sort"
                aria-label="Sort inventory"
                className="col-start-2 min-h-10 w-full min-w-0 rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-1.5 text-[11px] text-[color:var(--wf-text)] sm:col-auto sm:w-auto sm:px-2.5 sm:text-xs"
                value={sortKey}
                onChange={(event) => setSortKey(event.target.value as SortKey)}
              >
                <option value="az">Item A→Z</option>
                <option value="za">Item Z→A</option>
                <option value="type-asc">Type A→Z</option>
                <option value="type-desc">Type Z→A</option>
                <option value="release-newest">Release newest</option>
                <option value="release-oldest">Release oldest</option>
                <option value="mr-asc">Mastery rank low to high</option>
                <option value="mr-desc">Mastery rank high to low</option>
                <option value="count-desc">Count high to low</option>
                <option value="count-asc">Count low to high</option>
                <option value="owned-first">Owned first</option>
                <option value="unowned-first">Unowned first</option>
                <option value="mastered-last">Unmastered first</option>
              </select>
              <div className="relative hidden sm:block">
                <WorkspaceAction
                  className="min-h-10 whitespace-nowrap rounded-xl px-2.5 py-2 text-xs"
                  onClick={() => setColumnMenuOpen((open) => !open)}
                >
                  Columns
                </WorkspaceAction>
                {columnMenuOpen && (
                  <div className="wf-popover absolute right-0 top-[calc(100%+0.5rem)] z-40 w-56 rounded-2xl border p-3 backdrop-blur">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Visible Columns</div>
                    <div className="space-y-2">
                      {DEFAULT_INVENTORY_COLUMNS.map((column) => (
                        <label key={column} className="flex min-h-6 cursor-pointer items-center gap-2 text-sm text-[color:var(--wf-text)]">
                          <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={visibleTableColumns.includes(column)} disabled={column === "item"} onChange={() => toggleColumn(column)} />
                          <span>{columnMeta[column].label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="relative col-start-3 sm:hidden">
                <button
                  type="button"
                  aria-expanded={moreMenuOpen}
                  aria-controls="inventory-mobile-tools"
                  aria-label="More inventory actions and columns"
                  onClick={() => setMoreMenuOpen((open) => !open)}
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-sm font-semibold text-[color:var(--wf-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--wf-accent-primary)]"
                >
                  ···
                </button>
                {moreMenuOpen && (
                  <div id="inventory-mobile-tools" className="wf-popover absolute right-0 top-[calc(100%+0.5rem)] z-40 max-h-[min(70vh,28rem)] w-64 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border p-3 backdrop-blur">
                    <label className="flex min-h-6 cursor-pointer items-center gap-2 border-b border-[color:var(--wf-border-subtle)] pb-3 text-sm text-[color:var(--wf-text)]">
                      <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={allDisplayedChecked} onChange={(event) => toggleDisplayedSelection(event.target.checked)} />
                      Select all displayed items
                    </label>
                    <div className="border-b border-[color:var(--wf-border-subtle)] py-3">
                      <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Actions · {selectedDisplayedCount} selected</div>
                      <button disabled={selectedDisplayedCount === 0} className="flex w-full rounded-lg px-2 py-1.5 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-40" onClick={applySelectedGoalAdd}>Add to Goals</button>
                      <button disabled={selectedDisplayedCount === 0} className="flex w-full rounded-lg px-2 py-1.5 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-40" onClick={applySelectedGoalRemove}>Remove from Goals</button>
                      <button disabled={selectedDisplayedCount === 0} className="flex w-full rounded-lg px-2 py-1.5 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-40" onClick={applySelectedCountUpdate}>Update Count</button>
                      <button disabled={selectedDisplayedCount === 0} className="flex w-full rounded-lg px-2 py-1.5 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-40" onClick={() => applySelectedMastery(true)}>Mark Mastery</button>
                      <button disabled={selectedDisplayedCount === 0} className="flex w-full rounded-lg px-2 py-1.5 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] disabled:opacity-40" onClick={() => applySelectedMastery(false)}>Unmark Mastery</button>
                    </div>
                    <div className="pt-3">
                      <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Visible Columns</div>
                      <div className="space-y-2">
                        {DEFAULT_INVENTORY_COLUMNS.map((column) => (
                          <label key={column} className="flex min-h-6 cursor-pointer items-center gap-2 text-sm text-[color:var(--wf-text)]">
                            <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={visibleTableColumns.includes(column)} disabled={column === "item"} onChange={() => toggleColumn(column)} />
                            <span>{columnMeta[column].label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
  );
}

export interface InventoryTableSectionProps {
  primaryTab: PrimaryTab;
  safeToSellSafeCount: number;
  safeToSellProtectedCount: number;
  inventoryGridTemplate: string;
  visibleTableColumns: InventoryColumnKey[];
  sortKey: SortKey;
  cycleSort: (nextKey: SortKey, alternateKey?: SortKey) => void;
  columnMeta: Record<InventoryColumnKey, { label: string; width: string }>;
  allDisplayedChecked: boolean;
  toggleDisplayedSelection: (checked: boolean) => void;
  selectedDisplayedCount: number;
  actionsMenuOpen: boolean;
  setActionsMenuOpen: (updater: (open: boolean) => boolean) => void;
  applySelectedGoalAdd: () => void;
  applySelectedGoalRemove: () => void;
  applySelectedCountUpdate: () => void;
  applySelectedMastery: (marked: boolean) => void;
  tableTypeFilter: string;
  setTableTypeFilter: (value: string) => void;
  tableTypeOptions: string[];
  tableReleaseFilterMode: ReleaseColumnFilterMode;
  setTableReleaseFilterMode: (mode: ReleaseColumnFilterMode) => void;
  tableReleaseFilterValue: string;
  setTableReleaseFilterValue: (value: string) => void;
  tableAccessFilter: AccessFilter;
  setTableAccessFilter: (filter: AccessFilter) => void;
  tableMrFilterMode: MrColumnFilterMode;
  setTableMrFilterMode: (mode: MrColumnFilterMode) => void;
  tableMrFilterValue: string;
  setTableMrFilterValue: (value: string) => void;
  tableMrOptions: number[];
  tableMasteredFilter: MasteredColumnFilter;
  setTableMasteredFilter: (filter: MasteredColumnFilter) => void;
  rowsAnchorRef: RefObject<HTMLDivElement | null>;
  totalHeight: number;
  translateY: number;
  slice: Row[];
  allRows: Row[];
  finalFilteredLength: number;
  rowHeight: number;
  goalByCatalogId: Map<string, UserGoalV1>;
  sellSafetyById: Map<string, SellSafetyInfo>;
  safeToSellProtections: Record<SafeToSellProtectionKey, boolean>;
  selectedDetailId: CatalogId | null;
  setSelectedDetailId: (id: CatalogId | null) => void;
  selectedRowIds: Set<string>;
  toggleRowSelection: (id: string, checked: boolean) => void;
  mastered: Record<string, boolean>;
  overLevelMastered: Record<string, boolean>;
  evaluateSourceAccess: ReturnType<typeof createCatalogSourceAccessEvaluator>;
  getPrimeAvailabilityStatus: typeof GetPrimeAvailabilityStatusFn;
  isBadgesPending?: boolean;
  isAccessResolving?: boolean;
  isSafeToSellPending?: boolean;
  heavyCatalogLoadError?: string | null;
  onRetryHeavyCatalog?: () => void;
  worldState: WorldStateData | null;
  setCount: (id: string, count: number) => void;
  setOverLevelMastered: (id: string, marked: boolean) => void;
  setMastered: (id: string, marked: boolean) => void;
  removeGoal: (id: string) => void;
  addGoalItem: (catalogId: string, qty: number) => void;
  setGoalQty: (id: string, qty: number) => void;
}

export function InventoryTableSection({
  primaryTab,
  safeToSellSafeCount,
  safeToSellProtectedCount,
  inventoryGridTemplate,
  visibleTableColumns,
  sortKey,
  cycleSort,
  columnMeta,
  allDisplayedChecked,
  toggleDisplayedSelection,
  selectedDisplayedCount,
  actionsMenuOpen,
  setActionsMenuOpen,
  applySelectedGoalAdd,
  applySelectedGoalRemove,
  applySelectedCountUpdate,
  applySelectedMastery,
  tableTypeFilter,
  setTableTypeFilter,
  tableTypeOptions,
  tableReleaseFilterMode,
  setTableReleaseFilterMode,
  tableReleaseFilterValue,
  setTableReleaseFilterValue,
  tableAccessFilter,
  setTableAccessFilter,
  tableMrFilterMode,
  setTableMrFilterMode,
  tableMrFilterValue,
  setTableMrFilterValue,
  tableMrOptions,
  tableMasteredFilter,
  setTableMasteredFilter,
  rowsAnchorRef,
  totalHeight,
  translateY,
  slice,
  allRows,
  finalFilteredLength,
  rowHeight,
  goalByCatalogId,
  sellSafetyById,
  safeToSellProtections,
  selectedDetailId,
  setSelectedDetailId,
  selectedRowIds,
  toggleRowSelection,
  mastered,
  overLevelMastered,
  evaluateSourceAccess,
  getPrimeAvailabilityStatus,
  isBadgesPending = false,
  isAccessResolving = false,
  isSafeToSellPending = false,
  heavyCatalogLoadError = null,
  onRetryHeavyCatalog,
  worldState,
  setCount,
  setOverLevelMastered,
  setMastered,
  removeGoal,
  addGoalItem,
  setGoalQty,
}: InventoryTableSectionProps) {
  const [mobilePaging, setMobilePaging] = useState<{ rows: Row[]; limit: number }>({
    rows: allRows,
    limit: 20,
  });
  const mobileLimit = mobilePaging.rows === allRows ? mobilePaging.limit : 20;
  const mobileSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const sentinel = mobileSentinelRef.current;
    if (!sentinel || mobileLimit >= allRows.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setMobilePaging((current) => {
            const base = current.rows === allRows ? current.limit : 20;
            return { rows: allRows, limit: Math.min(allRows.length, base + 40) };
          });
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [allRows, mobileLimit]);

  const isCompactViewport = useBelowLgViewport();
  const marketIndex = useMarketPrices();
  const mobileRows = isCompactViewport ? allRows.slice(0, mobileLimit) : [];

  return (
    <div
      className="contents"
      aria-busy={isSafeToSellPending || undefined}
      data-inventory-badges-pending={isBadgesPending ? "true" : undefined}
    >
          <span
            className="sr-only"
            role="status"
            aria-live="polite"
            aria-label={`${allRows.length.toLocaleString()} catalog rows`}
          >
            {allRows.length.toLocaleString()} shown
          </span>
          {heavyCatalogLoadError && (
            <div
              role="alert"
              className="mx-3 mt-2 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-700/50 bg-rose-950/30 px-3 py-2 text-xs text-rose-200"
            >
              <span>
                Unable to load full progression and goal dependency rules ({heavyCatalogLoadError}). Unverified items are withheld from Available and Safe-to-Sell filters.
              </span>
              {onRetryHeavyCatalog && (
                <button
                  type="button"
                  onClick={onRetryHeavyCatalog}
                  className="rounded-lg border border-rose-500/60 bg-rose-900/40 px-2.5 py-1 text-xs font-semibold text-rose-100 hover:bg-rose-800/50"
                >
                  Retry
                </button>
              )}
            </div>
          )}
          {primaryTab === "safeToSell" && (
            <div className="mb-3 flex flex-wrap items-center gap-2 px-3 pt-2 text-xs text-[color:var(--wf-text-muted)]">
              <SafeToSellStatusPill tone="safe">
                Safe now: {isSafeToSellPending ? "Checking goals…" : safeToSellSafeCount}
              </SafeToSellStatusPill>
              <SafeToSellStatusPill tone="protected">Protected: {safeToSellProtectedCount}</SafeToSellStatusPill>
              <SafeToSellStatusPill tone="neutral">
                {isSafeToSellPending
                  ? "Verifying active goal crafting dependencies before marking items safe"
                  : "Search below to check unknown item"}
              </SafeToSellStatusPill>
            </div>
          )}

          {/* Mobile & tablet row cards (< lg) */}
          {isCompactViewport ? (
          <div className="space-y-2 p-2.5 lg:hidden">
            {mobileRows.map((r) => {
              const goal = goalByCatalogId.get(String(r.id));
              const sellSafety = sellSafetyById.get(String(r.id));
              const weaponRecipeUses = sellSafety?.weaponRecipeUses ?? [];
              const activeGoalNeeds = sellSafety?.activeGoalNeeds ?? [];
              const activeSellProtections = (sellSafety?.protectionKeys ?? []).filter((key) => safeToSellProtections[key]);
              const isSafeToSell =
                primaryTab === "safeToSell" && !isSafeToSellPending
                  ? activeSellProtections.length === 0 && activeGoalNeeds.length === 0
                  : false;
              const isSelected = selectedDetailId === r.id;
              const isOwned = r.value > 0;
              const isMastered =
                r.isMasterable &&
                checkMastered(
                  mastered,
                  overLevelMastered,
                  String(r.id),
                  r.path,
                );
              const rowAllE = ALL_BY_UNIQUE[r.path];
              const sourceAccess = evaluateSourceAccess(r.id);
              const availabilityMeta = CATALOG_ACCESS_STATE_META[sourceAccess.state];
              const mobileAvailabilityLabel =
                isAccessResolving && sourceAccess.state === "unknown"
                  ? "Checking…"
                  : availabilityMeta.label;
              const primeAvailability = getPrimeAvailabilityStatus(String(r.id), worldState);
              const isVaulted = primeAvailability === "vaulted";
              const rowMarketPrice = lookupMarketPrice(marketIndex, {
                catalogId: String(r.id),
                uniqueName: r.path,
                name: r.label,
                allowPrimeSetFallback: r.isPrime && !/blueprint/i.test(r.label),
              });
              const rowDucats = typeof rowMarketPrice?.ducats === "number" && rowMarketPrice.ducats > 0 ? rowMarketPrice.ducats : null;
              const isPrimeResurgence = primeAvailability === "prime_resurgence";
              const hasVaultedParts =
                !isVaulted &&
                (rowAllE?.components?.some(
                  (comp) =>
                    comp.uniqueName &&
                    getPrimeAvailabilityStatus(`items:${comp.uniqueName}`, worldState) === "vaulted",
                ) ??
                  false);

              return (
                <div
                  key={String(r.id)}
                  onClick={() => setSelectedDetailId(isSelected ? null : r.id)}
                  className={[
                    "w-full min-w-0 cursor-pointer rounded-2xl border p-3 transition-colors",
                    isSelected
                      ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]"
                      : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:bg-[color:var(--wf-hover)]",
                  ].join(" ")}
                >
                  <div className="flex items-start justify-between gap-2">
                    <CatalogThumb catalogId={String(r.id)} name={r.label} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={[
                            "shrink-0 h-2 w-2 rounded-full",
                            isMastered
                              ? "bg-[color:var(--wf-accent-primary)]"
                              : isOwned
                                ? "bg-[color:var(--wf-success)]"
                                : "bg-[color:var(--wf-border-strong)]",
                          ].join(" ")}
                        />
                        <span className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">
                          {r.label}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        {r.itemType ? <span>{r.itemType}</span> : null}
                        {r.masteryReq > 0 ? <span>· MR {r.masteryReq}</span> : null}
                        {goal ? <span className="rounded border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--wf-success)]">GOAL ×{safeInt(goal.qty ?? 1, 1)}</span> : null}
                        {rowMarketPrice && rowMarketPrice.avgPrice !== null ? (
                          <span
                            title={formatMarketPriceTooltip(rowMarketPrice, marketIndex?.generatedAtIso)}
                            className="rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[color:var(--wf-accent-text)]"
                          >
                            ~{formatPlatPrice(rowMarketPrice.avgPrice)}
                          </span>
                        ) : null}
                        {rowDucats ? (
                          <span
                            title={`${rowDucats} Ducats`}
                            className="rounded border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[color:var(--wf-warning)]"
                          >
                            {rowDucats}D
                          </span>
                        ) : null}
                        {r.isOverLevel && (
                          <span className="rounded border border-violet-700/50 bg-violet-950/30 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">R40</span>
                        )}
                        {isPrimeResurgence && (
                          <span className="rounded border border-violet-700/50 bg-violet-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">PRIME RESURGENCE</span>
                        )}
                        {isVaulted && (
                          <span className="rounded border border-rose-700/50 bg-rose-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-rose-400">VAULTED</span>
                        )}
                        {hasVaultedParts && (
                          <span className="rounded border border-orange-700/50 bg-orange-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-orange-400">VAULTED PARTS</span>
                        )}
                        {weaponRecipeUses.length > 0 && (
                          <span className="rounded border border-amber-700/50 bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">INGREDIENT</span>
                        )}
                        {activeGoalNeeds.length > 0 && (
                          <span className="rounded border border-cyan-700/50 bg-cyan-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200">GOAL NEED</span>
                        )}
                        {primaryTab === "safeToSell" && (
                          <span
                            className={[
                              "rounded border px-1.5 py-0.5 text-[10px] font-semibold",
                              isSafeToSell
                                ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)]",
                            ].join(" ")}
                          >
                            {isSafeToSell ? "SAFE" : isSafeToSellPending && activeSellProtections.length === 0 ? "CHECKING…" : "PROTECTED"}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className={["shrink-0 inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold", availabilityMeta.badgeTone].join(" ")}>
                      {mobileAvailabilityLabel}
                    </span>
                  </div>

                  <div
                    className="mt-2.5 flex items-center justify-between gap-2 border-t border-[color:var(--wf-border-subtle)] pt-2.5"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="flex min-h-[40px] items-center overflow-hidden rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)]">
                      <button
                        type="button"
                        aria-label={`Decrease ${r.label} count`}
                        className="flex h-10 w-9 items-center justify-center text-base font-bold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => setCount(String(r.id), Math.max(0, r.value - 1))}
                      >
                        −
                      </button>
                      <input
                        aria-label={`${r.label} count`}
                        className="w-12 bg-transparent py-1 text-center text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]"
                        type="number"
                        min={0}
                        value={r.value}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          setCount(String(r.id), Number.isFinite(n) ? n : 0);
                        }}
                      />
                      <button
                        type="button"
                        aria-label={`Increase ${r.label} count`}
                        className="flex h-10 w-9 items-center justify-center text-base font-bold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => setCount(String(r.id), r.value + 1)}
                      >
                        +
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {r.isMasterable && (
                        <button
                          type="button"
                          title={isMastered ? "Marked as mastered — click to unmark" : "Click to mark as mastered"}
                          aria-label={isMastered ? `Unmark ${r.label} mastered` : `Mark ${r.label} mastered`}
                          className={[
                            "flex h-10 w-10 items-center justify-center rounded-full border text-sm font-bold transition-colors",
                            isMastered
                              ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                              : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-dim)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text)]",
                          ].join(" ")}
                          onClick={() => {
                            if (r.path === "/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness") {
                              setOverLevelMastered(String(r.id), !isMastered);
                            } else {
                              setMastered(String(r.id), !isMastered);
                            }
                          }}
                        >
                          {isMastered ? "✓" : "M"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedDetailId(r.id)}
                        className="min-h-[40px] rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                      >
                        Details
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            {mobileLimit < allRows.length && (
              <div ref={mobileSentinelRef} className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() =>
                    setMobilePaging((current) => {
                      const base = current.rows === allRows ? current.limit : 20;
                      return { rows: allRows, limit: Math.min(allRows.length, base + 40) };
                    })
                  }
                  className="min-h-[40px] w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                >
                  Show more ({(allRows.length - mobileLimit).toLocaleString()} remaining)
                </button>
              </div>
            )}
          </div>

          ) : (
          /* Desktop virtualized grid table (lg+) */
          <div className="hidden lg:block">
            <div className="min-w-max">
            {/* Header */}
            <div className="sticky top-0 z-20 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] backdrop-blur">
              <div
                className="grid gap-0 text-sm"
                style={{ gridTemplateColumns: inventoryGridTemplate }}
              >
                <div
                  className="flex items-center justify-center px-2 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]"
                  title="Selection"
                  aria-label="Selection column"
                />
                {visibleTableColumns.map((column) => {
                  const sortable =
                    column === "item" ||
                    column === "type" ||
                    column === "release" ||
                    column === "mr" ||
                    column === "count";
                  const sortLabel =
                    column === "item"
                      ? sortKey === "az"
                        ? "A→Z"
                        : sortKey === "za"
                          ? "Z→A"
                          : null
                      : column === "type"
                        ? sortKey === "type-asc"
                          ? "A→Z"
                          : sortKey === "type-desc"
                            ? "Z→A"
                            : null
                        : column === "release"
                          ? sortKey === "release-newest"
                            ? "Newest"
                            : sortKey === "release-oldest"
                              ? "Oldest"
                              : null
                          : column === "mr"
                            ? sortKey === "mr-asc"
                              ? "Low→High"
                              : sortKey === "mr-desc"
                                ? "High→Low"
                                : null
                            : column === "count"
                              ? sortKey === "count-desc"
                                ? "High→Low"
                                : sortKey === "count-asc"
                                  ? "Low→High"
                                  : null
                              : null;

                  return (
                    <button
                      key={column}
                      className={[
                        "flex items-center gap-2 px-3 py-2 text-left font-semibold",
                        sortable ? "text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" : "text-[color:var(--wf-text)]",
                        column === "mastered" ? "justify-center" : "",
                      ].join(" ")}
                      disabled={!sortable}
                      onClick={() => {
                        if (column === "item") cycleSort("az", "za");
                        else if (column === "type") cycleSort("type-asc", "type-desc");
                        else if (column === "release") cycleSort("release-newest", "release-oldest");
                        else if (column === "mr") cycleSort("mr-asc", "mr-desc");
                        else if (column === "count") cycleSort("count-desc", "count-asc");
                      }}
                    >
                      <span>{columnMeta[column].label}</span>
                      {sortLabel && (
                        <span className="text-[10px] font-medium uppercase tracking-wide text-[color:var(--wf-text-dim)]">
                          {sortLabel}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div
                className="hidden"
                style={{ gridTemplateColumns: inventoryGridTemplate }}
              >
                <div style={{ gridColumn: "span 2 / span 2" }}>
                  <div
                    className="grid items-center"
                    style={{ gridTemplateColumns: "40px minmax(230px,1.8fr)" }}
                  >
                    <label className="flex min-h-6 min-w-6 cursor-pointer items-center justify-center px-2 py-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer"
                        checked={allDisplayedChecked}
                        onChange={(e) => toggleDisplayedSelection(e.target.checked)}
                        aria-label="Select all displayed items"
                      />
                    </label>
                    <div className="flex items-center gap-3 px-3 py-2">
                      <span className="text-xs text-[color:var(--wf-text)]">Select all</span>
                      <div className="relative">
                        <button
                          className="rounded-lg border border-[color:var(--wf-border-subtle)] px-2.5 py-1.5 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] disabled:cursor-not-allowed disabled:opacity-40"
                          disabled={selectedDisplayedCount === 0}
                          onClick={() => setActionsMenuOpen((open) => !open)}
                        >
                          Actions
                        </button>
                        {actionsMenuOpen && selectedDisplayedCount > 0 && (
                          <div className="wf-popover absolute left-0 top-[calc(100%+0.5rem)] z-20 w-56 rounded-2xl border p-2 backdrop-blur">
                            <button className="flex w-full rounded-xl px-3 py-2 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={applySelectedGoalAdd}>Add to Goals</button>
                            <button className="flex w-full rounded-xl px-3 py-2 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={applySelectedGoalRemove}>Remove from Goals</button>
                            <button className="flex w-full rounded-xl px-3 py-2 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={applySelectedCountUpdate}>Update Count</button>
                            <button className="flex w-full rounded-xl px-3 py-2 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={() => applySelectedMastery(true)}>Mark Mastery</button>
                            <button className="flex w-full rounded-xl px-3 py-2 text-left text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={() => applySelectedMastery(false)}>Unmark Mastery</button>
                          </div>
                        )}
                      </div>
                      <span className="text-xs text-[color:var(--wf-text-dim)]">{selectedDisplayedCount} checked</span>
                    </div>
                  </div>
                </div>
                {visibleTableColumns.filter((column) => column !== "item").map((column) => {
                  if (column === "type") {
                    return (
                      <div key={column} className="px-2 py-2">
                        <select
                          aria-label="Filter by item type"
                          className="w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text)]"
                          value={tableTypeFilter}
                          onChange={(e) => setTableTypeFilter(e.target.value)}
                        >
                          <option value="all">All types</option>
                          {tableTypeOptions.map((type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  }
                  if (column === "release") {
                    return (
                      <div key={column} className="px-2 py-2 space-y-1">
                        <select
                          aria-label="Filter by release date mode"
                          className="w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text)]"
                          value={tableReleaseFilterMode}
                          onChange={(e) => setTableReleaseFilterMode(e.target.value as ReleaseColumnFilterMode)}
                        >
                          <option value="all">All release</option>
                          <option value="exists">Has date</option>
                          <option value="before">Before</option>
                          <option value="after">After</option>
                        </select>
                        {(tableReleaseFilterMode === "before" || tableReleaseFilterMode === "after") && (
                          <input
                            aria-label="Filter release date value"
                            className="w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text)]"
                            type="date"
                            value={tableReleaseFilterValue}
                            onChange={(e) => setTableReleaseFilterValue(e.target.value)}
                          />
                        )}
                      </div>
                    );
                  }
                  if (column === "available") {
                    return (
                      <div key={column} className="px-2 py-2">
                        <select
                          aria-label="Filter by acquisition access"
                          className="w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text)]"
                          value={tableAccessFilter}
                          onChange={(e) => setTableAccessFilter(e.target.value as AccessFilter)}
                        >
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
                      </div>
                    );
                  }
                  if (column === "mr") {
                    return (
                      <div key={column} className="px-2 py-2 space-y-1">
                        <select
                          aria-label="Filter by Mastery Rank comparison"
                          className="w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text)]"
                          value={tableMrFilterMode}
                          onChange={(e) => setTableMrFilterMode(e.target.value as MrColumnFilterMode)}
                        >
                          <option value="all">All MR</option>
                          <option value="exists">Has MR</option>
                          <option value="equals">Equals</option>
                          <option value="lte">At or under</option>
                          <option value="gte">At or above</option>
                        </select>
                        {(tableMrFilterMode === "equals" ||
                          tableMrFilterMode === "lte" ||
                          tableMrFilterMode === "gte") && (
                          <select
                            aria-label="Filter Mastery Rank value"
                            className="w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text)]"
                            value={tableMrFilterValue}
                            onChange={(e) => setTableMrFilterValue(e.target.value)}
                          >
                            <option value="">Any MR</option>
                            {tableMrOptions.map((mr) => (
                              <option key={mr} value={String(mr)}>
                                MR {mr}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    );
                  }
                  if (column === "mastered") {
                    return (
                      <div key={column} className="px-2 py-2">
                        <select
                          aria-label="Filter by mastered status"
                          className="w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1.5 text-xs text-[color:var(--wf-text)]"
                          value={tableMasteredFilter}
                          onChange={(e) => setTableMasteredFilter(e.target.value as MasteredColumnFilter)}
                        >
                          <option value="all">All states</option>
                          <option value="mastered">Mastered</option>
                          <option value="unmastered">Not mastered</option>
                          <option value="na">N/A</option>
                        </select>
                      </div>
                    );
                  }

                  return <div key={column} className="px-2 py-2" />;
                })}
              </div>
            </div>

            {/* Body spacer + window */}
            <div ref={rowsAnchorRef} className="relative" style={{ height: totalHeight }}>
              <div
                className="absolute left-0 right-0"
                style={{ transform: `translateY(${translateY}px)` }}
              >
                {slice.map((r) => {
                  const goal = goalByCatalogId.get(String(r.id));
                  const goalTarget = goal ? safeInt(goal.qty ?? 1, 1) : 0;
                  const sellSafety = sellSafetyById.get(String(r.id));
                  const weaponRecipeUses = sellSafety?.weaponRecipeUses ?? [];
                  const activeGoalNeeds = sellSafety?.activeGoalNeeds ?? [];
                  const activeSellProtections = (sellSafety?.protectionKeys ?? []).filter((key) => safeToSellProtections[key]);
                  const isSafeToSell =
                    primaryTab === "safeToSell" && !isSafeToSellPending
                      ? activeSellProtections.length === 0 && activeGoalNeeds.length === 0
                      : false;
                  const isSelected = selectedDetailId === r.id;
                  const isChecked = selectedRowIds.has(String(r.id));
                  const isOwned = r.value > 0;
                  const isMastered =
                    r.isMasterable &&
                    checkMastered(
                      mastered,
                      overLevelMastered,
                      String(r.id),
                      r.path,
                    );
                  const rowAllE = ALL_BY_UNIQUE[r.path];
                  const sourceAccess = evaluateSourceAccess(r.id);
                  const availabilityMeta = CATALOG_ACCESS_STATE_META[sourceAccess.state];
                  const availabilityLabel =
                    isAccessResolving && sourceAccess.state === "unknown"
                      ? "Checking…"
                      : availabilityMeta.label;
                  const availabilityTone = availabilityMeta.badgeTone;
                  const primeAvailability = getPrimeAvailabilityStatus(String(r.id), worldState);
                  const isVaulted = primeAvailability === "vaulted";
                  const isPrimeResurgence = primeAvailability === "prime_resurgence";
                  const hasVaultedParts =
                    !isVaulted &&
                    (rowAllE?.components?.some(
                      (comp) =>
                        comp.uniqueName &&
                        getPrimeAvailabilityStatus(`items:${comp.uniqueName}`, worldState) === "vaulted",
                    ) ??
                      false);

                  return (
                    <div
                      key={String(r.id)}
                      className={[
                        "grid border-b border-[color:var(--wf-border-subtle)] items-center",
                        isSelected ? "bg-[color:var(--wf-selection)]" : "",
                      ].join(" ")}
                      style={{ gridTemplateColumns: inventoryGridTemplate, height: rowHeight }}
                    >
                      <label className="flex min-h-6 min-w-6 cursor-pointer items-center justify-center px-2 py-2">
                        <input
                          type="checkbox"
                          className="h-4 w-4 cursor-pointer"
                          checked={isChecked}
                          onChange={(e) => toggleRowSelection(String(r.id), e.target.checked)}
                          aria-label={`Select ${r.label}`}
                        />
                      </label>
                      {visibleTableColumns.map((column) => {
                        if (column === "item") {
                          return (
                            <div key={column} className="px-3 py-2 flex items-center gap-2 min-w-0">
                              <CatalogThumb catalogId={String(r.id)} name={r.label} size="sm" />
                              <span
                                className={[
                                  "shrink-0 w-2 h-2 rounded-full",
                                  isMastered
                                    ? "bg-[color:var(--wf-accent-primary)]"
                                    : isOwned
                                      ? "bg-[color:var(--wf-success)]"
                                      : "bg-[color:var(--wf-border-strong)]",
                                ].join(" ")}
                                title={isMastered ? "Mastered" : isOwned ? "Owned" : "Not owned"}
                              />
                              <div className="min-w-0 flex-1 overflow-hidden">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <button
                                    className={[
                                      "min-w-0 truncate text-left text-sm transition-colors hover:text-cyan-300",
                                      isMastered ? "text-cyan-400/80" : isOwned ? "text-[color:var(--wf-text-strong)]" : "text-[color:var(--wf-text-muted)]",
                                    ].join(" ")}
                                    onClick={() => setSelectedDetailId(isSelected ? null : r.id)}
                                    title="Click for details"
                                  >
                                    {r.label}
                                  </button>
                                  {(() => {
                                    const desktopMarket = lookupMarketPrice(marketIndex, {
                                      catalogId: String(r.id),
                                      uniqueName: r.path,
                                      name: r.label,
                                      allowPrimeSetFallback: r.isPrime && !/blueprint/i.test(r.label),
                                    });
                                    const desktopDucats = typeof desktopMarket?.ducats === "number" && desktopMarket.ducats > 0 ? desktopMarket.ducats : null;
                                    return (
                                      <>
                                        {desktopMarket && desktopMarket.avgPrice !== null ? (
                                          <span
                                            title={formatMarketPriceTooltip(desktopMarket, marketIndex?.generatedAtIso)}
                                            className="shrink-0 rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[color:var(--wf-accent-text)]"
                                          >
                                            ~{formatPlatPrice(desktopMarket.avgPrice)}
                                          </span>
                                        ) : null}
                                        {desktopDucats ? (
                                          <span
                                            title={`${desktopDucats} Ducats`}
                                            className="shrink-0 rounded border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[color:var(--wf-warning)]"
                                          >
                                            {desktopDucats}D
                                          </span>
                                        ) : null}
                                      </>
                                    );
                                  })()}
                                  {r.isOverLevel && (
                                    <span
                                      className="shrink-0 rounded border border-violet-700/50 bg-violet-950/30 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300"
                                      title="Max Rank 40 (5 Forma)"
                                    >
                                      R40
                                    </span>
                                  )}
                                  {isPrimeResurgence && (
                                    <span className="shrink-0 rounded border border-violet-700/50 bg-violet-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">
                                      PRIME RESURGENCE
                                    </span>
                                  )}
                                  {isVaulted && (
                                    <span className="shrink-0 rounded border border-rose-700/50 bg-rose-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-rose-400">
                                      VAULTED
                                    </span>
                                  )}
                                  {hasVaultedParts && (
                                    <span className="shrink-0 rounded border border-orange-700/50 bg-orange-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-orange-400">
                                      VAULTED PARTS
                                    </span>
                                  )}
                                  {weaponRecipeUses.length > 0 && (
                                    <span
                                      className="shrink-0 rounded border border-amber-700/50 bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300"
                                      title={`Used in weapon recipes: ${weaponRecipeUses.map((use) => `${use.outputName} ${use.minCount === use.maxCount ? `×${use.maxCount}` : `×${use.minCount}–${use.maxCount}`}`).join(", ")}`}
                                    >
                                      WEAPON INGREDIENT
                                    </span>
                                  )}
                                  {activeGoalNeeds.length > 0 && (
                                    <span
                                      className="shrink-0 rounded border border-cyan-700/50 bg-cyan-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200"
                                      title={`Active goals: ${activeGoalNeeds.map((need) => `${need.goalName} needs ${need.quantity}; ${need.owned} owned and allocated`).join("; ")}`}
                                    >
                                      GOAL NEED
                                    </span>
                                  )}
                                  {primaryTab === "safeToSell" && (
                                    <span
                                      className={[
                                        "shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold",
                                        isSafeToSell
                                          ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                          : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)]",
                                      ].join(" ")}
                                      title={
                                        isSafeToSell
                                          ? "Safe to sell under the current rules."
                                          : isSafeToSellPending && activeSellProtections.length === 0
                                            ? "Verifying active goal crafting dependencies…"
                                            : activeGoalNeeds.length > 0 && activeSellProtections.length === 0
                                              ? `Needed by active goal: ${activeGoalNeeds.map((n) => n.goalName).join(", ")}`
                                              : `Protected by ${activeSellProtections.map((key) => SAFE_TO_SELL_PROTECTION_META[key].label).join(", ")}`
                                      }
                                    >
                                      {isSafeToSell ? "SAFE" : isSafeToSellPending && activeSellProtections.length === 0 ? "CHECKING…" : "PROTECTED"}
                                    </span>
                                  )}
                                </div>
                                {primaryTab === "safeToSell" && activeSellProtections.length > 0 && (
                                  <div className="mt-1 flex flex-wrap gap-1">
                                    {activeSellProtections.slice(0, 3).map((key) => (
                                      <span
                                        key={key}
                                        className="rounded-full border border-amber-800/40 bg-amber-950/20 px-1.5 py-0.5 text-[10px] text-amber-200"
                                      >
                                        {SAFE_TO_SELL_PROTECTION_META[key].label}
                                      </span>
                                    ))}
                                    {activeSellProtections.length > 3 && (
                                      <span className="text-[10px] text-[color:var(--wf-text-dim)]">+{activeSellProtections.length - 3} more</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        }

                        if (column === "type") {
                          return (
                            <div key={column} className="px-3 py-2 text-sm text-[color:var(--wf-text)]">
                              {r.itemType || "—"}
                            </div>
                          );
                        }

                        if (column === "release") {
                          return (
                            <div key={column} className="px-3 py-2 text-sm text-[color:var(--wf-text)]">
                              {formatReleaseDate(r.releaseDate) ?? "—"}
                            </div>
                          );
                        }

                        if (column === "mr") {
                          return (
                            <div key={column} className="px-3 py-2 text-sm text-[color:var(--wf-text)]">
                              {r.masteryReq > 0 ? `MR ${r.masteryReq}` : "—"}
                            </div>
                          );
                        }

                        if (column === "available") {
                          return (
                            <div key={column} className="px-3 py-2">
                              <span className={["inline-flex rounded-full border px-2 py-1 text-xs font-semibold", availabilityTone].join(" ")}>
                                {availabilityLabel}
                              </span>
                            </div>
                          );
                        }

                        if (column === "count") {
                          return (
                            <div key={column} className="px-2 py-2 flex items-center gap-1">
                              <button
                                className="shrink-0 w-7 h-8 rounded bg-[color:var(--wf-surface-soft)] hover:bg-[color:var(--wf-hover)] text-[color:var(--wf-text)] text-base font-bold leading-none flex items-center justify-center"
                                onClick={() => setCount(String(r.id), Math.max(0, r.value - 1))}
                                tabIndex={-1}
                              >
                                −
                              </button>
                              <input
                                aria-label={`Owned quantity for ${r.label}`}
                                className="w-14 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] py-1.5 text-center text-sm text-[color:var(--wf-text-strong)]"
                                type="number"
                                min={0}
                                value={r.value}
                                onChange={(e) => {
                                  const n = Number(e.target.value);
                                  setCount(String(r.id), Number.isFinite(n) ? n : 0);
                                }}
                              />
                              <button
                                className="shrink-0 w-7 h-8 rounded bg-[color:var(--wf-surface-soft)] hover:bg-[color:var(--wf-hover)] text-[color:var(--wf-text)] text-base font-bold leading-none flex items-center justify-center"
                                onClick={() => setCount(String(r.id), r.value + 1)}
                                tabIndex={-1}
                              >
                                +
                              </button>
                            </div>
                          );
                        }

                        if (column === "mastered") {
                          return (
                            <div key={column} className="px-2 py-2 flex items-center justify-center">
                              {r.isMasterable && (
                                <button
                                  title={isMastered ? "Marked as mastered — click to unmark" : "Click to mark as mastered"}
                                  className={[
                                    "flex h-8 w-8 items-center justify-center rounded-full border text-sm font-bold transition-colors",
                                    isMastered
                                      ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                      : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-dim)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text)]",
                                  ].join(" ")}
                                  onClick={() => {
                                    if (r.path === "/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness") {
                                      setOverLevelMastered(String(r.id), !isMastered);
                                    } else {
                                      setMastered(String(r.id), !isMastered);
                                    }
                                  }}
                                >
                                  {isMastered ? "✓" : "M"}
                                </button>
                              )}
                            </div>
                          );
                        }

                        return (
                          <div key={column} className="px-2 py-2">
                            <div className="flex items-center gap-1.5">
                              <input
                                aria-label={`Goal target quantity for ${r.label}`}
                                className={[
                                  "w-full rounded-lg border px-2 py-1.5 text-sm text-[color:var(--wf-text-strong)]",
                                  goal ? "border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)]" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
                                ].join(" ")}
                                type="number"
                                min={0}
                                value={goalTarget}
                                onChange={(e) => {
                                  const next = safeInt(e.target.value, 0);
                                  if (next <= 0) {
                                    if (goal) removeGoal(goal.id);
                                    return;
                                  }
                                  if (!goal) {
                                    addGoalItem(String(r.id), next);
                                    return;
                                  }
                                  setGoalQty(goal.id, next);
                                }}
                              />
                              <div className={["text-xs whitespace-nowrap", goal ? "text-emerald-400" : "text-[color:var(--wf-text-dim)]"].join(" ")}>
                                {goal ? "On" : "Off"}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
            </div>
          </div>
          )}

          {finalFilteredLength === 0 && (
            <div className="px-3 py-3 text-sm text-[color:var(--wf-text-muted)]">
              No matches.
            </div>
          )}
    </div>
  );
}
