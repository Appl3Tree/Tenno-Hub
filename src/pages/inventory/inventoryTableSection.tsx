import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useBelowLgViewport } from "../../lib/useIsMobileViewport";
import {
  formatMarketPriceTooltip,
  formatPlatPrice,
  lookupMarketPrice,
  type MarketPriceIndex,
} from "../../lib/warframeMarket";
import {
  formatDucatsPerPlat,
  type InventoryDucatEvaluation,
} from "../../domain/logic/ducatValue";
import { type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { isRecordGoalEligible, isRecordOwnable } from "../../domain/catalog/acquisitionEligibility";
import { getCanonicalCatalogId, getCatalogIdentityIds, getRecordedOwnedStock } from "../../domain/catalog/catalogIdentity";
import type { getPrimeAvailabilityStatus as GetPrimeAvailabilityStatusFn } from "../../domain/catalog/vaultedItems";
import { SAFE_TO_SELL_PROTECTION_META, type SafeToSellProtectionReason } from "../../domain/logic/safeToSell";
import type { createCatalogSourceAccessEvaluator } from "../../domain/logic/sharedRequirementCatalog";
import { WorkspaceAction } from "../../components/workspace/WorkspaceChrome";
import { BufferedSearchInput } from "../../components/collection/BufferedSearchInput";
import { CollectionFiltersToggle, CollectionSortHeader, useCollectionRowWindow } from "../../components/collection/CollectionLedgerShell";
import { SPECIALIST_QUERY_LIMIT } from "../../domain/codex/specialistReleaseSync";
import { useTrackerStore } from "../../store/store";
import { dispatchTrackerAction } from "../../store/storeBridge";
import { setManualQuantity } from "../../store/inventoryQuantities";
import { getStorageScopeEpoch } from "../../store/scopedStorageCore";
import { nowIso } from "../../store/storeUtils";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";
import { type WorldStateData } from "../../lib/worldStateCache";
import type { UserGoalV1, UserStateV2 } from "../../domain/models/userState";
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
  type Row,
  type SellSafetyInfo,
} from "./inventoryRows";
import { ALL_BY_UNIQUE } from "./inventorySourceHelpers";
import { CatalogThumb } from "../../components/media/CatalogThumb";

const FOCUS_RING = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]";
const PLEXUS_PATH = "/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness";
const inventoryRowId = (row: Row) => row.id;

export type InventorySellSafetyInfo = Omit<SellSafetyInfo, "protectionKeys"> & {
  protectionReasons: readonly SafeToSellProtectionReason[];
};

type BulkRowScope = "selected" | "filtered" | "visible";
type BulkOperation = "count" | "goal-add" | "goal-remove" | "mastery-mark" | "mastery-unmark";
type BulkStockScope = "owned" | "catalog";
type BulkState = Pick<UserStateV2, "inventory" | "mastery" | "goals">;
type BulkRow = Pick<Row, "id" | "label" | "path" | "isMasterable" | "isOverLevel">;

export type InventoryBulkSelection = {
  rows: readonly BulkRow[];
  selectedIds: ReadonlySet<string>;
  visibleIds: ReadonlySet<string>;
  scopeEpoch: number;
};

type BulkInventoryChange = {
  id: string;
  label: string;
  before: number | null;
  masteryPath: string;
  overLevel: boolean;
  goals: UserGoalV1[] | undefined;
};

type InventoryBulkPreview = {
  snapshot: BulkState;
  scopeEpoch: number;
  operation: BulkOperation;
  nextCount: number | null;
  scopedCount: number;
  excludedCatalogCount: number;
  changes: BulkInventoryChange[];
  ownedCount: number;
  ownedCopiesBefore: number;
  ownedCopiesAfter: number;
  newCopies: number;
};

export type InventoryBulkUndo = { itemCount: number; restore: () => boolean };

// Capture actual view bounds before opening the dialog. Rendered rows include
// virtual overscan (and may include a retained, off-screen focused row).
// eslint-disable-next-line react-refresh/only-export-components
export function captureVisibleInventoryRows(scrollport: HTMLDivElement | null): Set<string> {
  const ids = new Set<string>();
  if (!scrollport) return ids;
  const bounds = scrollport.getBoundingClientRect();
  const header = scrollport.querySelector("[data-inventory-sticky-header]");
  const top = Math.max(0, bounds.top, header?.getBoundingClientRect().bottom ?? 0);
  const bottom = Math.min(scrollport.ownerDocument.documentElement.clientHeight, bounds.top + scrollport.clientHeight);
  if (bottom <= top) return ids;
  for (const row of scrollport.querySelectorAll<HTMLElement>("[data-collection-row-id]")) {
    const rect = row.getBoundingClientRect();
    if (rect.top < bottom && rect.bottom > top && rect.height > 0) ids.add(row.dataset.collectionRowId!);
  }
  return ids;
}

// eslint-disable-next-line react-refresh/only-export-components
export function buildInventoryBulkPreview(
  selection: InventoryBulkSelection,
  snapshot: BulkState,
  scope: BulkRowScope,
  stockScope: BulkStockScope,
  operation: BulkOperation,
  nextCount: number | null,
): InventoryBulkPreview {
  const ids = scope === "selected" ? selection.selectedIds : scope === "visible" ? selection.visibleIds : null;
  const goalsById = new Map<string, UserGoalV1[]>();
  if (operation === "goal-add" || operation === "goal-remove") {
    for (const goal of snapshot.goals) {
      if (goal.type !== "item") continue;
      const id = getCanonicalCatalogId(String(goal.catalogId));
      const goals = goalsById.get(id);
      if (goals) goals.push(goal);
      else goalsById.set(id, [goal]);
    }
  }
  const seen = new Set<string>();
  const changes: BulkInventoryChange[] = [];
  let scopedCount = 0;
  let excludedCatalogCount = 0;
  let ownedCount = 0;
  let ownedCopiesBefore = 0;
  let ownedCopiesAfter = 0;
  let newCopies = 0;
  for (const row of selection.rows) {
    if (ids && !ids.has(String(row.id))) continue;
    const id = getCanonicalCatalogId(String(row.id));
    if (seen.has(id)) continue;
    seen.add(id);
    const before = getRecordedOwnedStock(id, snapshot.inventory);
    const owned = before !== null && before > 0;
    if (stockScope === "owned" && !owned) {
      excludedCatalogCount++;
      continue;
    }
    scopedCount++;
    const goals = goalsById.get(id);
    switch (operation) {
      case "count":
        if (nextCount === null || !Number.isSafeInteger(nextCount) || nextCount < 0 || (before ?? 0) === nextCount || !isRecordOwnable(id)) continue;
        if (owned) {
          ownedCopiesBefore += before;
          ownedCopiesAfter += nextCount;
        } else {
          newCopies += nextCount;
        }
        break;
      case "goal-add":
        if (goals?.some((goal) => goal.isActive !== false) || !isRecordGoalEligible(id)) continue;
        break;
      case "goal-remove":
        if (!goals?.some((goal) => goal.isActive !== false)) continue;
        break;
      case "mastery-mark":
      case "mastery-unmark": {
        if (!row.isMasterable || !isRecordOwnable(id)) continue;
        const { mastered, overLevelMastered } = snapshot.mastery;
        if (checkMastered(mastered, overLevelMastered, id, row.path) === (operation === "mastery-mark")) continue;
        break;
      }
    }
    if (owned) ownedCount++;
    changes.push({ id, label: row.label, before, masteryPath: row.path, overLevel: row.isOverLevel || row.path === PLEXUS_PATH, goals });
  }
  return { snapshot, scopeEpoch: selection.scopeEpoch, operation, nextCount, scopedCount, excludedCatalogCount, changes, ownedCount, ownedCopiesBefore, ownedCopiesAfter, newCopies };
}

// eslint-disable-next-line react-refresh/only-export-components
export function applyInventoryBulkPreview(preview: InventoryBulkPreview): InventoryBulkUndo | null {
  const { operation, changes, scopeEpoch, snapshot, nextCount } = preview;
  const before = useTrackerStore.getState().state;
  const section = operation === "count" ? "inventory" : operation.startsWith("mastery-") ? "mastery" : "goals";
  if (!changes.length || getStorageScopeEpoch() !== scopeEpoch || before.inventory !== snapshot.inventory || before[section] !== snapshot[section]) return null;

  if (operation === "goal-add") {
    useTrackerStore.getState().addBulkCatalogGoals(changes.map((change) => ({
      catalogId: String(change.goals?.[0]?.catalogId ?? change.id), qty: 1, goalType: "item",
    })));
  } else {
    useTrackerStore.setState(({ state }) => {
      if (operation === "count" && nextCount !== null) {
        const { inventory } = state;
        for (const { id } of changes) {
          for (const alias of getCatalogIdentityIds(id)) {
            if (alias === id) continue;
            delete inventory.counts[alias];
            delete inventory.quantitySources?.[alias];
          }
          setManualQuantity(inventory, id, nextCount);
        }
      } else if (operation === "goal-remove") {
        const removeIds = new Set<string>();
        for (const { goals } of changes) for (const goal of goals ?? []) if (goal.isActive !== false) removeIds.add(goal.id);
        const remaining = state.goals.filter((goal) => !removeIds.has(goal.id));
        if (remaining.some((goal) => typeof goal.priority === "number")) {
          remaining.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
          remaining.forEach((goal, index) => { goal.priority = remaining.length - index; });
        }
        state.goals = remaining;
      } else {
        for (const { id, masteryPath, overLevel } of changes) {
          if (operation === "mastery-mark") {
            (overLevel ? state.mastery.overLevelMastered : state.mastery.mastered)[id] = true;
          } else {
            delete state.mastery.mastered[id];
            delete state.mastery.mastered[masteryPath];
            delete state.mastery.overLevelMastered[id];
            delete state.mastery.overLevelMastered[masteryPath];
          }
        }
      }
      state.meta.updatedAtIso = nowIso();
    });
  }

  const after = useTrackerStore.getState().state[section];
  const prior = before[section];
  return {
    itemCount: changes.length,
    restore: () => {
      if (getStorageScopeEpoch() !== scopeEpoch || useTrackerStore.getState().state[section] !== after) return false;
      useTrackerStore.setState(({ state }) => {
        if (section === "inventory") state.inventory = prior as UserStateV2["inventory"];
        else if (section === "mastery") state.mastery = prior as UserStateV2["mastery"];
        else state.goals = prior as UserStateV2["goals"];
        state.meta.updatedAtIso = nowIso();
      });
      return true;
    },
  };
}

export function InventoryBulkDialog({ selection, returnFocusRef, onCancel, onApply }: {
  selection: InventoryBulkSelection;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
  onCancel: () => void;
  onApply: (undo: InventoryBulkUndo) => void;
}) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [snapshot] = useState<BulkState>(() => {
    const { inventory, mastery, goals } = useTrackerStore.getState().state;
    return { inventory, mastery, goals };
  });
  const [scope, setScope] = useState<BulkRowScope>(selection.selectedIds.size > 0 ? "selected" : "filtered");
  const [operation, setOperation] = useState<BulkOperation>("count");
  const [stockScope, setStockScope] = useState<BulkStockScope | null>(null);
  const [count, setCount] = useState("1");
  const [stale, setStale] = useState(false);
  const activeStockScope = stockScope ?? (operation === "count" ? "owned" : "catalog");
  const quantity = /^(?:0|[1-9]\d*)$/.test(count) && Number.isSafeInteger(Number(count)) ? Number(count) : null;
  const preview = useMemo(
    () => buildInventoryBulkPreview(selection, snapshot, scope, activeStockScope, operation, quantity),
    [selection, snapshot, scope, activeStockScope, operation, quantity],
  );
  const affected = preview.changes.length;
  const catalogAffected = affected - preview.ownedCount;
  const sampleLimit = 6;

  useAccessibleDialog({ isOpen: true, onClose: onCancel, dialogRef, initialFocusRef: cancelRef, returnFocusRef });

  const fieldClass = `min-h-11 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 text-sm text-[color:var(--wf-text-strong)] ${FOCUS_RING}`;
  return createPortal(
    <div className="wf-dialog-frame fixed inset-0 z-[80] flex items-center justify-center p-3">
      <div className="absolute inset-0 bg-[color:var(--wf-backdrop)] backdrop-blur-sm" aria-hidden="true" onClick={onCancel} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descId} tabIndex={-1}
        className="wf-dialog relative max-h-[90dvh] w-full max-w-xl space-y-3 overflow-y-auto rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] p-4 text-sm shadow-[var(--wf-shadow-overlay)] focus:outline-none">
        <h2 id={titleId} className="text-lg font-semibold text-[color:var(--wf-text-strong)]">Review bulk inventory changes</h2>
        <p id={descId} className="text-[color:var(--wf-text-muted)]">Select a scope and review the exact changes before applying. Undo restores the previous stock, mastery, or goals snapshot while on this page, unless that data has since changed.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1">Rows to review
            <select className={fieldClass} value={scope} onChange={(event) => setScope(event.target.value as BulkRowScope)}>
              <option value="selected">Selected rows</option>
              <option value="filtered">All matching rows</option>
              <option value="visible">Visible rows (on screen)</option>
            </select>
          </label>
          <label className="grid gap-1">Stock scope
            <select className={fieldClass} value={activeStockScope} onChange={(event) => setStockScope(event.target.value as BulkStockScope)}>
              <option value="owned">Owned stock only</option>
              <option value="catalog">Catalog rows (owned and unowned)</option>
            </select>
          </label>
          <label className="grid gap-1">Action
            <select className={fieldClass} value={operation} onChange={(event) => setOperation(event.target.value as BulkOperation)}>
              <option value="count">Set owned count</option>
              <option value="goal-add">Add to Goals</option>
              <option value="goal-remove">Remove from Goals</option>
              <option value="mastery-mark">Mark mastery</option>
              <option value="mastery-unmark">Unmark mastery</option>
            </select>
          </label>
          {operation === "count" && (
            <label className="grid gap-1">New owned count
              <input className={fieldClass} type="number" min={0} step={1} value={count} aria-invalid={quantity === null || undefined} onChange={(event) => setCount(event.target.value)} />
            </label>
          )}
        </div>
        <div role="status" className="space-y-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
          <p className="font-semibold">{affected.toLocaleString()} of {preview.scopedCount.toLocaleString()} distinct items will change.</p>
          <p>{preview.ownedCount.toLocaleString()} with owned copies · {catalogAffected.toLocaleString()} without owned copies</p>
          {preview.excludedCatalogCount > 0 && <p>{preview.excludedCatalogCount.toLocaleString()} catalog items without owned copies are outside this stock scope.</p>}
          {operation === "count" ? (
            <>
              {quantity === null && <p>Enter a nonnegative whole number.</p>}
              <p>Existing owned stock: {preview.ownedCopiesBefore.toLocaleString()} → {preview.ownedCopiesAfter.toLocaleString()} copies across affected items.</p>
              {catalogAffected > 0 && <p>Newly recorded stock: {preview.newCopies.toLocaleString()} copies across {catalogAffected.toLocaleString()} previously unowned or unrecorded catalog items.</p>}
            </>
          ) : <p>Stored quantities will not change.</p>}
        </div>
        {affected > 0 && (
          <div>
            <p className="font-semibold">Affected items{affected > sampleLimit ? " (sample)" : ""}</p>
            <ul className="list-inside list-disc space-y-0.5 text-[color:var(--wf-text-muted)]">
              {preview.changes.slice(0, sampleLimit).map((change) => (
                <li key={change.id} title={change.id}>
                  {change.label}{operation === "count" ? `: ${change.before?.toLocaleString() ?? "Unrecorded"} → ${quantity?.toLocaleString()}` : ""}
                </li>
              ))}
            </ul>
            {affected > sampleLimit && <p className="text-xs text-[color:var(--wf-text-muted)]">Plus {(affected - sampleLimit).toLocaleString()} more.</p>}
          </div>
        )}
        {stale && <p role="alert" className="text-[color:var(--wf-warning)]">Inventory data changed while this preview was open. Cancel and open a fresh preview.</p>}
        <div className="flex justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} className={`min-h-11 rounded-xl border border-[color:var(--wf-border-subtle)] px-3 ${FOCUS_RING}`}>Cancel</button>
          <WorkspaceAction className="min-h-11 disabled:opacity-50" disabled={!affected || stale} onClick={() => {
            const undo = applyInventoryBulkPreview(preview);
            if (undo) onApply(undo);
            else setStale(true);
          }}>Apply changes</WorkspaceAction>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export interface InventorySearchAndBulkBarProps {
  query: string;
  setQuery: (q: string) => void;
  activeFilterCount: number;
  filtersExpanded: boolean;
  onToggleFilters: () => void;
  allMatchingSelected: boolean;
  toggleMatchingSelection: (checked: boolean) => void;
  selectedCount: number;
  matchingCount: number;
  bulkButtonRef: RefObject<HTMLButtonElement | null>;
  onOpenBulk: () => void;
  sortKey: SortKey;
  setSortKey: (key: SortKey) => void;
  columnMenuOpen: boolean;
  onToggleColumns: () => void;
  visibleTableColumns: InventoryColumnKey[];
  toggleColumn: (column: InventoryColumnKey) => void;
  columnMeta: Record<InventoryColumnKey, { label: string; width: string }>;
  ducatMode?: boolean;
}

export function InventorySearchAndBulkBar({
  query, setQuery, activeFilterCount, filtersExpanded, onToggleFilters,
  allMatchingSelected, toggleMatchingSelection, selectedCount, matchingCount,
  bulkButtonRef, onOpenBulk, sortKey, setSortKey, columnMenuOpen, onToggleColumns,
  visibleTableColumns, toggleColumn, columnMeta, ducatMode = false,
}: InventorySearchAndBulkBarProps) {
  const mixed = selectedCount > 0 && !allMatchingSelected;
  return (
    <div className="flex flex-wrap items-center gap-1.5 p-1.5 sm:gap-2 sm:p-2">
      <BufferedSearchInput
        aria-label="Search inventory items"
        type="search"
        maxLength={SPECIALIST_QUERY_LIMIT}
        className={`min-h-11 min-w-32 basis-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] sm:min-h-10 sm:flex-1 sm:basis-auto sm:text-base ${FOCUS_RING}`}
        value={query}
        onValueChange={setQuery}
        placeholder="Search inventory..."
      />
      <CollectionFiltersToggle count={activeFilterCount} expanded={filtersExpanded} onClick={onToggleFilters} controlsId="inventory-advanced-filters" className="gap-1 px-1.5 text-xs sm:gap-2 sm:px-3 sm:text-sm" />
      <select
        aria-label="Sort inventory"
        className={`min-h-11 max-w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-1.5 text-xs text-[color:var(--wf-text)] sm:min-h-10 sm:px-2.5 ${FOCUS_RING}`}
        value={sortKey}
        onChange={(event) => setSortKey(event.target.value as SortKey)}
      >
        {ducatMode ? (
          <>
            <option value="ducats-desc">Ducats / Plat high to low</option>
            <option value="ducats-asc">Ducats / Plat low to high</option>
            <option value="az">Item A→Z</option>
            <option value="za">Item Z→A</option>
            <option value="count-desc">Count high to low</option>
            <option value="count-asc">Count low to high</option>
          </>
        ) : (
          <>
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
          </>
        )}
      </select>
      {!ducatMode && (
        <>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-2.5 text-xs sm:min-h-10">
            <input
              type="checkbox"
              className={`h-4 w-4 cursor-pointer ${FOCUS_RING}`}
              checked={allMatchingSelected}
              ref={(element) => { if (element) element.indeterminate = mixed; }}
              disabled={matchingCount === 0}
              onChange={(event) => toggleMatchingSelection(event.target.checked)}
              aria-label="Select all matching items"
            />
            <span>{selectedCount.toLocaleString()} selected</span>
          </label>
          <button ref={bulkButtonRef} type="button" aria-haspopup="dialog" onClick={onOpenBulk} disabled={matchingCount === 0}
            className={`min-h-11 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 text-xs font-semibold text-[color:var(--wf-accent-text)] disabled:opacity-50 sm:min-h-10 ${FOCUS_RING}`}>
            Bulk actions
          </button>
          <div className="relative">
            <button type="button" onClick={onToggleColumns} aria-expanded={columnMenuOpen} aria-controls="inventory-column-options"
              className={`min-h-11 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-2.5 text-xs sm:min-h-10 ${FOCUS_RING}`}>
              Columns
            </button>
            {columnMenuOpen && (
              <div id="inventory-column-options" className="wf-popover absolute right-0 top-full z-40 mt-1 w-40 rounded-xl border p-2 backdrop-blur">
                {DEFAULT_INVENTORY_COLUMNS.map((column) => (
                  <label key={column} className="flex min-h-11 cursor-pointer items-center gap-2 px-1 text-sm text-[color:var(--wf-text)] sm:min-h-7">
                    <input type="checkbox" className={`h-4 w-4 cursor-pointer ${FOCUS_RING}`} checked={visibleTableColumns.includes(column)} disabled={column === "item"} onChange={() => toggleColumn(column)} />
                    {columnMeta[column].label}
                  </label>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function InventoryFoundryClaim({ row, count }: { row: Row; count: number }) {
  const quantity = count.toLocaleString();
  return (
    <button
      type="button"
      aria-label={`Record claim of ${quantity} ${count === 1 ? "copy" : "copies"} of ${row.label} from Foundry to Owned`}
      title="Record after collecting this item in Warframe"
      className={`inline-flex min-h-11 min-w-0 max-w-full shrink-0 items-center gap-1 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 text-left text-xs font-semibold leading-none tabular-nums text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] ${FOCUS_RING} focus-visible:outline-offset-[-2px] lg:min-h-6 lg:text-[10px]`}
      onClick={() => dispatchTrackerAction((store) => store.claimFoundryItem(row.id))}
    >
      <span className="truncate">In Foundry ×{quantity}</span>
      <span className="shrink-0 whitespace-nowrap">· Claim</span>
    </button>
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
  rowsAnchorRef: RefObject<HTMLDivElement | null>;
  windowStart: number;
  windowEnd: number;
  allRows: Row[];
  rowHeight: number;
  getFoundryCount: (row: Row) => number;
  goalByCatalogId: Map<string, UserGoalV1>;
  sellSafetyById: Map<string, InventorySellSafetyInfo>;
  onOpenItem: (id: CatalogId) => void;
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
  marketIndex: MarketPriceIndex | null;
  ducatEvaluations?: ReadonlyMap<string, InventoryDucatEvaluation>;
  ducatEmptyMessage?: string;
}

const INVENTORY_COLUMN_SORT: Partial<Record<InventoryColumnKey, {
  asc: SortKey; desc: SortKey; ascLabel: string; descLabel: string; defaultDirection?: "descending";
}>> = {
  item: { asc: "az", desc: "za", ascLabel: "A to Z", descLabel: "Z to A" },
  type: { asc: "type-asc", desc: "type-desc", ascLabel: "A to Z", descLabel: "Z to A" },
  release: { asc: "release-oldest", desc: "release-newest", ascLabel: "Oldest first", descLabel: "Newest first", defaultDirection: "descending" },
  mr: { asc: "mr-asc", desc: "mr-desc", ascLabel: "Low to high", descLabel: "High to low" },
  count: { asc: "count-asc", desc: "count-desc", ascLabel: "Low to high", descLabel: "High to low", defaultDirection: "descending" },
  ducatsPerPlat: { asc: "ducats-asc", desc: "ducats-desc", ascLabel: "Low to high", descLabel: "High to low", defaultDirection: "descending" },
};

function getDucatVerdictMeta(evaluation: InventoryDucatEvaluation): {
  label: string;
  title: string;
  tone: string;
} {
  if (evaluation.verdict === "ducats") {
    return {
      label: "Convert to Ducats",
      title: "Above your Ducats per Platinum cutoff — consider converting to Ducats",
      tone: "border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
    };
  }
  if (evaluation.verdict === "sell") {
    return {
      label: "Sell for Plat",
      title: "At or below your Ducats per Platinum cutoff — consider selling to players",
      tone: "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
    };
  }
  if (evaluation.verdict === "keep") {
    return {
      label: "Keep · Reserved",
      title: "Reserved by active goals or syndicate rank-ups",
      tone: "border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
    };
  }
  if (evaluation.verdict === "checking") {
    return {
      label: "Checking…",
      title: "Verifying active goal and syndicate reservations",
      tone: "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
    };
  }
  if (evaluation.quoteStatus === "stale") {
    return {
      label: "Review · Stale",
      title: "Price estimate is stale — refresh prices before deciding",
      tone: "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)]",
    };
  }
  return {
    label: "Review · Missing",
    title: "No Warframe.Market price estimate available",
    tone: "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
  };
}

function formatDucatPriceTooltip(
  evaluation: InventoryDucatEvaluation,
  fallbackIso?: string,
): string {
  if (evaluation.quoteStatus === "missing" && evaluation.avgPrice === null) {
    return "No Warframe.Market price estimate available";
  }
  const timestampIso = evaluation.observedAtIso ?? fallbackIso;
  const parts = [formatMarketPriceTooltip(evaluation.price, timestampIso)];
  if (evaluation.observedAtIso && evaluation.price.source === "wfinfo-live") {
    const parsed = Date.parse(evaluation.observedAtIso);
    if (Number.isFinite(parsed)) {
      parts.push(`Observed: ${new Date(parsed).toLocaleString()}`);
    }
  }
  if (evaluation.quoteStatus === "stale") {
    parts.push("Stale estimate (held for review)");
  }
  return parts.join(" · ");
}

function formatDucatRatioDisplay(ratio: number | null): string {
  const formatted = formatDucatsPerPlat(ratio);
  return formatted === "—" ? formatted : `${formatted} D/p`;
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
  rowsAnchorRef,
  windowStart,
  windowEnd,
  allRows,
  rowHeight,
  getFoundryCount,
  goalByCatalogId,
  sellSafetyById,
  onOpenItem,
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
  marketIndex,
  ducatEvaluations,
  ducatEmptyMessage,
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
  const isDucatMode = Boolean(ducatEvaluations);
  const mobileRows = isCompactViewport ? allRows.slice(0, mobileLimit) : [];
  const desktopWindow = useCollectionRowWindow(allRows, windowStart, windowEnd, inventoryRowId);

  return (
    <div
      className="contents"
      aria-busy={isSafeToSellPending || undefined}
      data-inventory-badges-pending={isBadgesPending ? "true" : undefined}
    >
          {heavyCatalogLoadError && (
            <div
              role="alert"
              className="mx-3 mt-2 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-700/50 bg-rose-950/30 px-3 py-2 text-xs text-rose-200"
            >
              <span>
                {isDucatMode
                  ? `Unable to load full progression and goal dependency rules (${heavyCatalogLoadError}). Unverified items are withheld from Available and Safe-to-Sell filters, and Ducat recommendations wait for verified reservations.`
                  : `Unable to load full progression and goal dependency rules (${heavyCatalogLoadError}). Unverified items are withheld from Available and Safe-to-Sell filters.`}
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
                Safe owned items: {isSafeToSellPending ? "Checking reservations…" : safeToSellSafeCount}
              </SafeToSellStatusPill>
              <SafeToSellStatusPill tone="protected">Protected matches: {safeToSellProtectedCount}</SafeToSellStatusPill>
              <SafeToSellStatusPill tone="neutral">
                {isSafeToSellPending
                  ? "Verifying goal and syndicate reservations before marking items safe"
                  : "Reserved items are always protected"}
              </SafeToSellStatusPill>
            </div>
          )}

          {/* Mobile & tablet row cards (< lg) */}
          {isCompactViewport ? (
          <div className="space-y-2 p-2.5 lg:hidden">
            {mobileRows.map((r) => {
              const ducatEval = ducatEvaluations?.get(String(r.id));
              if (ducatEval) {
                const verdictMeta = getDucatVerdictMeta(ducatEval);
                const priceTooltip = formatDucatPriceTooltip(ducatEval, marketIndex?.generatedAtIso);
                return (
                  <article
                    key={String(r.id)}
                    data-collection-row-id={String(r.id)}
                    className="w-full min-w-0 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <CatalogThumb catalogId={String(r.id)} name={r.label} size="md" />
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onOpenItem(r.id)}
                          className={`min-h-11 max-w-full text-left text-sm font-semibold leading-snug text-[color:var(--wf-text-strong)] hover:text-[color:var(--wf-accent-text)] ${FOCUS_RING}`}
                        >
                          {r.label}
                        </button>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span
                            title={verdictMeta.title}
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight ${verdictMeta.tone}`}
                          >
                            {verdictMeta.label}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[color:var(--wf-text)]">
                            Owned ×{ducatEval.ownedCount.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </div>

                    <dl className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[color:var(--wf-border-subtle)] pt-2.5 text-xs">
                      <div className="min-w-0">
                        <dt className="text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Ducats / copy</dt>
                        <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                          {ducatEval.ducats.toLocaleString()}D
                        </dd>
                        {ducatEval.ownedCount > 1 && (
                          <dd className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                            {ducatEval.totalDucats.toLocaleString()}D total
                          </dd>
                        )}
                      </div>
                      <div className="min-w-0" title={priceTooltip}>
                        <dt className="text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Plat / copy</dt>
                        <dd className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                          {ducatEval.avgPrice !== null ? (
                            <>
                              <span>~{formatPlatPrice(ducatEval.avgPrice)}</span>
                              {ducatEval.quoteStatus === "stale" && (
                                <span className="rounded border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-1 py-0.5 font-sans text-[10px] font-semibold text-[color:var(--wf-warning)]">
                                  Stale
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="font-sans text-xs font-medium text-[color:var(--wf-text-muted)]">Missing</span>
                          )}
                        </dd>
                        {ducatEval.ownedCount > 1 && ducatEval.totalPlat !== null && (
                          <dd className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                            ~{formatPlatPrice(ducatEval.totalPlat)} total
                          </dd>
                        )}
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Ducats / Plat</dt>
                        <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                          {formatDucatRatioDisplay(ducatEval.ducatsPerPlat)}
                        </dd>
                      </div>
                    </dl>
                  </article>
                );
              }
              const goal = goalByCatalogId.get(getCanonicalCatalogId(String(r.id)));
              const foundryCount = getFoundryCount(r);
              const sellSafety = sellSafetyById.get(String(r.id));
              const weaponRecipeUses = sellSafety?.weaponRecipeUses ?? [];
              const activeGoalNeeds = sellSafety?.activeGoalNeeds ?? [];
              const activeSellProtections = sellSafety?.protectionReasons ?? [];
              const isChecked = selectedRowIds.has(String(r.id));
              const isOwned = r.value > 0;
              const sellLabel = activeSellProtections.length > 0 ? "Protected" : isSafeToSellPending ? "Checking…" : isOwned ? "Safe" : "No owned stock";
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
                <article key={String(r.id)} data-collection-row-id={String(r.id)}
                  className={`w-full min-w-0 rounded-2xl border p-3 ${isChecked ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <label className="-ml-2 inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center">
                      <input type="checkbox" className={`h-4 w-4 ${FOCUS_RING}`} checked={isChecked} onChange={(event) => toggleRowSelection(String(r.id), event.target.checked)} aria-label={`Select ${r.label}`} />
                    </label>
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
                        <button type="button" onClick={() => onOpenItem(r.id)} className={`min-h-11 truncate text-left text-sm font-semibold text-[color:var(--wf-text-strong)] ${FOCUS_RING}`}>
                          {r.label}
                        </button>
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
                              sellLabel === "Safe"
                                ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)]",
                            ].join(" ")}
                          >
                            {sellLabel}
                          </span>
                        )}
                        {primaryTab === "safeToSell" && activeSellProtections.map((reason) => (
                          <span key={reason} className="rounded border border-[color:var(--wf-border-subtle)] px-1.5 py-0.5" title={SAFE_TO_SELL_PROTECTION_META[reason].description}>
                            {SAFE_TO_SELL_PROTECTION_META[reason].label}
                          </span>
                        ))}
                      </div>
                    </div>
                    <span className={["shrink-0 inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold", availabilityMeta.badgeTone].join(" ")}>
                      {mobileAvailabilityLabel}
                    </span>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--wf-border-subtle)] pt-2.5">
                    <div className="flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)]">
                      <button
                        type="button"
                        aria-label={`Decrease ${r.label} count`}
                        className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl text-base font-bold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}
                        onClick={() => setCount(String(r.id), Math.max(0, r.value - 1))}
                      >
                        −
                      </button>
                      <input
                        aria-label={`${r.label} count`}
                        className={`min-h-11 w-12 rounded-lg bg-transparent py-1 text-center text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)] ${FOCUS_RING}`}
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
                        className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl text-base font-bold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}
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
                            `flex min-h-11 min-w-11 items-center justify-center rounded-full border text-sm font-bold transition-colors ${FOCUS_RING}`,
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
                    </div>
                    {foundryCount > 0 && <InventoryFoundryClaim row={r} count={foundryCount} />}
                  </div>
                </article>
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
                  className={`min-h-11 w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}
                >
                  Show more ({(allRows.length - mobileLimit).toLocaleString()} remaining)
                </button>
              </div>
            )}
          </div>

          ) : (
          /* Desktop virtualized grid table (lg+) */
          <div role="table" aria-label={isDucatMode ? "Ducats vs Platinum results" : "Inventory results"} aria-rowcount={allRows.length + 1} className="hidden min-w-max lg:block" onFocusCapture={desktopWindow.onFocusCapture} onBlurCapture={desktopWindow.onBlurCapture}>
            <div role="row" aria-rowindex={1} data-inventory-sticky-header
              className="sticky top-0 z-20 grid items-center border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-0 py-2 text-sm backdrop-blur"
              style={{ gridTemplateColumns: inventoryGridTemplate }}>
              {!isDucatMode && <div role="columnheader" aria-label="Selection" />}
              {visibleTableColumns.map((column) => {
                const label = columnMeta[column].label;
                const sort = INVENTORY_COLUMN_SORT[column];
                if (!sort) {
                  return <div key={column} role="columnheader" aria-sort={column === "mastered" && sortKey === "mastered-last" ? "ascending" : undefined} className="px-3 text-xs font-semibold text-[color:var(--wf-text-dim)]">{label}</div>;
                }
                const direction = sortKey === sort.desc ? "descending" : "ascending";
                return (
                  <CollectionSortHeader key={column} label={label} active={sortKey === sort.asc || sortKey === sort.desc} direction={direction}
                    initialDirection={sort.defaultDirection} ascendingLabel={sort.ascLabel} descendingLabel={sort.descLabel}
                    otherSortLabel={!isDucatMode && column === "count" ? sortKey === "owned-first" ? "Owned first" : sortKey === "unowned-first" ? "Unowned first" : undefined : undefined}
                    onClick={() => sort.defaultDirection === "descending" ? cycleSort(sort.desc, sort.asc) : cycleSort(sort.asc, sort.desc)} />
                );
              })}
            </div>
            <div ref={rowsAnchorRef} role="rowgroup" className="relative" style={{ height: allRows.length * rowHeight }}>
                {desktopWindow.rows.map(({ row: r, index }) => {
                  const ducatEval = ducatEvaluations?.get(String(r.id));
                  if (ducatEval) {
                    const verdictMeta = getDucatVerdictMeta(ducatEval);
                    const priceTooltip = formatDucatPriceTooltip(ducatEval, marketIndex?.generatedAtIso);
                    return (
                      <div
                        key={String(r.id)}
                        role="row"
                        aria-rowindex={index + 2}
                        data-collection-row-id={String(r.id)}
                        className="absolute inset-x-0 grid items-center border-b border-[color:var(--wf-border-subtle)]"
                        style={{ gridTemplateColumns: inventoryGridTemplate, height: rowHeight, top: index * rowHeight }}
                      >
                        {visibleTableColumns.map((column) => {
                          if (column === "item") {
                            return (
                              <div key={column} role="cell" className="flex min-w-0 items-center gap-2 px-3 py-2">
                                <CatalogThumb catalogId={String(r.id)} name={r.label} size="sm" />
                                <button
                                  type="button"
                                  onClick={() => onOpenItem(r.id)}
                                  title="Click for details"
                                  className={`min-w-0 truncate rounded text-left text-sm font-medium text-[color:var(--wf-text-strong)] transition-colors hover:text-[color:var(--wf-accent-text)] ${FOCUS_RING}`}
                                >
                                  {r.label}
                                </button>
                              </div>
                            );
                          }
                          if (column === "ducatValue") {
                            return (
                              <div key={column} role="cell" className="px-3 py-1.5 leading-tight">
                                <div className="font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                  {ducatEval.ducats.toLocaleString()}D
                                </div>
                                {ducatEval.ownedCount > 1 && (
                                  <div className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                    {ducatEval.totalDucats.toLocaleString()}D total
                                  </div>
                                )}
                              </div>
                            );
                          }
                          if (column === "platPrice") {
                            return (
                              <div key={column} role="cell" title={priceTooltip} className="px-3 py-1.5 leading-tight">
                                {ducatEval.avgPrice !== null ? (
                                  <>
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                        ~{formatPlatPrice(ducatEval.avgPrice)}
                                      </span>
                                      {ducatEval.quoteStatus === "stale" && (
                                        <span className="rounded border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-1 py-0.5 text-[10px] font-semibold text-[color:var(--wf-warning)]">
                                          Stale
                                        </span>
                                      )}
                                    </div>
                                    {ducatEval.ownedCount > 1 && ducatEval.totalPlat !== null && (
                                      <div className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                        ~{formatPlatPrice(ducatEval.totalPlat)} total
                                      </div>
                                    )}
                                  </>
                                ) : (
                                  <span className="text-xs font-medium text-[color:var(--wf-text-muted)]">Missing</span>
                                )}
                              </div>
                            );
                          }
                          if (column === "ducatsPerPlat") {
                            return (
                              <div key={column} role="cell" className="px-3 py-2 font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                {formatDucatRatioDisplay(ducatEval.ducatsPerPlat)}
                              </div>
                            );
                          }
                          if (column === "ducatVerdict") {
                            return (
                              <div key={column} role="cell" className="px-3 py-1.5">
                                <span
                                  title={verdictMeta.title}
                                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight ${verdictMeta.tone}`}
                                >
                                  {verdictMeta.label}
                                </span>
                              </div>
                            );
                          }
                          return (
                            <div key={column} role="cell" className="px-3 py-2 font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                              ×{ducatEval.ownedCount.toLocaleString()}
                            </div>
                          );
                        })}
                      </div>
                    );
                  }
                  const goal = goalByCatalogId.get(getCanonicalCatalogId(String(r.id)));
                  const foundryCount = getFoundryCount(r);
                  const hasFoundryCount = foundryCount > 0;
                  const goalTarget = goal ? safeInt(goal.qty ?? 1, 1) : 0;
                  const sellSafety = sellSafetyById.get(String(r.id));
                  const weaponRecipeUses = sellSafety?.weaponRecipeUses ?? [];
                  const activeGoalNeeds = sellSafety?.activeGoalNeeds ?? [];
                  const activeSellProtections = sellSafety?.protectionReasons ?? [];
                  const isChecked = selectedRowIds.has(String(r.id));
                  const isOwned = r.value > 0;
                  const sellLabel = activeSellProtections.length > 0 ? "Protected" : isSafeToSellPending ? "Checking…" : isOwned ? "Safe" : "No owned stock";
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
                      role="row"
                      aria-rowindex={index + 2}
                      data-collection-row-id={String(r.id)}
                      className={`absolute inset-x-0 grid items-center border-b border-[color:var(--wf-border-subtle)] ${isChecked ? "bg-[color:var(--wf-selection)]" : ""}`}
                      style={{ gridTemplateColumns: inventoryGridTemplate, height: rowHeight, top: index * rowHeight }}
                    >
                      <div role="cell">
                        <label className="flex min-h-6 min-w-6 cursor-pointer items-center justify-center px-2 py-2">
                          <input
                            type="checkbox"
                            className={`h-4 w-4 cursor-pointer ${FOCUS_RING}`}
                            checked={isChecked}
                            onChange={(e) => toggleRowSelection(String(r.id), e.target.checked)}
                            aria-label={`Select ${r.label}`}
                          />
                        </label>
                      </div>
                      {visibleTableColumns.map((column) => {
                        if (column === "item") {
                          return (
                            <div key={column} role="cell" className={`flex min-w-0 items-center gap-2 px-3 ${hasFoundryCount ? "py-0.5" : "py-2"}`}>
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
                                <div className={`flex min-w-0 items-center gap-1.5 ${hasFoundryCount ? "h-6" : ""}`}>
                                  <button
                                    className={[
                                      `min-w-0 truncate rounded text-left text-sm transition-colors hover:text-cyan-300 ${FOCUS_RING}`,
                                      isMastered ? "text-cyan-400/80" : isOwned ? "text-[color:var(--wf-text-strong)]" : "text-[color:var(--wf-text-muted)]",
                                    ].join(" ")}
                                    type="button"
                                    onClick={() => onOpenItem(r.id)}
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
                                        sellLabel === "Safe"
                                          ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                          : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)]",
                                      ].join(" ")}
                                      title={
                                        activeSellProtections.length > 0
                                          ? activeSellProtections.map((key) => SAFE_TO_SELL_PROTECTION_META[key].label).join(", ")
                                          : sellLabel === "Safe" ? "Safe to sell under the current rules." : undefined
                                      }
                                    >
                                      {sellLabel}
                                    </span>
                                  )}
                                </div>
                                {(hasFoundryCount || (primaryTab === "safeToSell" && activeSellProtections.length > 0)) && (
                                  <div className={hasFoundryCount ? "mt-0.5 flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap" : "mt-1 flex flex-wrap gap-1"}>
                                    {hasFoundryCount && <InventoryFoundryClaim row={r} count={foundryCount} />}
                                    {primaryTab === "safeToSell" && activeSellProtections.slice(0, 3).map((key) => (
                                      <span
                                        key={key}
                                        className="rounded-full border border-amber-800/40 bg-amber-950/20 px-1.5 py-0.5 text-[10px] text-amber-200"
                                      >
                                        {SAFE_TO_SELL_PROTECTION_META[key].label}
                                      </span>
                                    ))}
                                    {primaryTab === "safeToSell" && activeSellProtections.length > 3 && (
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
                            <div key={column} role="cell" className="px-3 py-2 text-sm text-[color:var(--wf-text)]">
                              {r.itemType || "—"}
                            </div>
                          );
                        }

                        if (column === "release") {
                          return (
                            <div key={column} role="cell" className="px-3 py-2 text-sm text-[color:var(--wf-text)]">
                              {formatReleaseDate(r.releaseDate) ?? "—"}
                            </div>
                          );
                        }

                        if (column === "mr") {
                          return (
                            <div key={column} role="cell" className="px-3 py-2 text-sm text-[color:var(--wf-text)]">
                              {r.masteryReq > 0 ? `MR ${r.masteryReq}` : "—"}
                            </div>
                          );
                        }

                        if (column === "available") {
                          return (
                            <div key={column} role="cell" className="px-3 py-2">
                              <span className={["inline-flex rounded-full border px-2 py-1 text-xs font-semibold", availabilityTone].join(" ")}>
                                {availabilityLabel}
                              </span>
                            </div>
                          );
                        }

                        if (column === "count") {
                          return (
                            <div key={column} role="cell" className="px-2 py-2 flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Decrease ${r.label} count`}
                                className={`flex h-8 w-7 shrink-0 items-center justify-center rounded bg-[color:var(--wf-surface-soft)] text-base font-bold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}
                                onClick={() => setCount(String(r.id), Math.max(0, r.value - 1))}
                              >
                                −
                              </button>
                              <input
                                aria-label={`Owned quantity for ${r.label}`}
                                className={`w-14 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] py-1.5 text-center text-sm text-[color:var(--wf-text-strong)] ${FOCUS_RING}`}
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
                                className={`flex h-8 w-7 shrink-0 items-center justify-center rounded bg-[color:var(--wf-surface-soft)] text-base font-bold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}
                                onClick={() => setCount(String(r.id), r.value + 1)}
                              >
                                +
                              </button>
                            </div>
                          );
                        }

                        if (column === "mastered") {
                          return (
                            <div key={column} role="cell" className="px-2 py-2 flex items-center justify-center">
                              {r.isMasterable && (
                                <button
                                  type="button"
                                  aria-label={isMastered ? `Unmark ${r.label} mastered` : `Mark ${r.label} mastered`}
                                  title={isMastered ? "Marked as mastered — click to unmark" : "Click to mark as mastered"}
                                  className={[
                                    `flex h-8 w-8 items-center justify-center rounded-full border text-sm font-bold transition-colors ${FOCUS_RING}`,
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
                          <div key={column} role="cell" className="px-2 py-2">
                            <div className="flex items-center gap-1.5">
                              <input
                                aria-label={`Goal target quantity for ${r.label}`}
                                className={[
                                  `w-full rounded-lg border px-2 py-1.5 text-sm text-[color:var(--wf-text-strong)] ${FOCUS_RING}`,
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
          )}

          {allRows.length === 0 && (
            <div className="px-3 py-3 text-sm text-[color:var(--wf-text-muted)]">
              {isDucatMode && ducatEmptyMessage ? ducatEmptyMessage : "No matches."}
            </div>
          )}
    </div>
  );
}
