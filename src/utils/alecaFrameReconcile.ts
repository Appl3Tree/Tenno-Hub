import type { AlecaFrameUnresolvedRecord, CustomRivenRecord, Inventory } from "../domain/types";
import { getFoundryCount } from "../domain/items/foundryInventory";
import type { AlecaFrameInventorySnapshot, AlecaFrameRecord } from "./alecaFrameImport";

export type AlecaFrameReconciliationMode = "merge" | "overwrite" | "keep-local";

export interface AlecaFrameRecordDiff {
  record: AlecaFrameRecord;
  localQuantity: number;
  hasLocalQuantity: boolean;
  quantityChanged: boolean;
  rankChanged: boolean;
  localRankCounts: Record<string, number> | null;
  localUnknownRankCount: number;
  changed: boolean;
  isNew: boolean;
}

interface AlecaFrameFoundryDiff {
  catalogId: string;
  localQuantity: number;
  snapshotQuantity: number;
  keepKey: string;
}

export interface AlecaFrameReview {
  rows: AlecaFrameRecordDiff[];
  foundryRows: AlecaFrameFoundryDiff[];
  rivenRows: Array<{
    record: CustomRivenRecord;
    localRecord: CustomRivenRecord | null;
    changed: boolean;
    isNew: boolean;
  }>;
  newCount: number;
  unchangedCount: number;
  changedCount: number;
  rankChangedCount: number;
  newRivenCount: number;
  changedRivenCount: number;
  unchangedRivenCount: number;
  localOnlyRivenCount: number;
  localOnlyCount: number;
  localOnlyCopies: number;
  unresolvedNewCount: number;
  unresolvedChangedCount: number;
  unresolvedUnchangedCount: number;
  unresolvedRemovedCount: number;
}

function sortedRankMap(value: Record<string, number> | undefined): Record<string, number> | null {
  if (!value) return null;
  return Object.fromEntries(Object.entries(value).sort(([left], [right]) => Number(left) - Number(right)));
}

function rankMapsEqual(left: Record<string, number> | null, right: Record<string, number> | undefined): boolean {
  if (!left || !right) return false;
  const a = sortedRankMap(left) ?? {};
  const b = sortedRankMap(right) ?? {};
  return JSON.stringify(a) === JSON.stringify(b);
}

function localRankCounts(record: AlecaFrameRecord, inventory: Inventory): Record<string, number> | null {
  if (record.kind === "mod") return sortedRankMap(inventory.modRankCounts?.[record.path]);
  if (record.kind === "arcane") return sortedRankMap(inventory.arcaneRankCounts?.[record.path]);
  return null;
}

function localUnknownRankCount(record: AlecaFrameRecord, inventory: Inventory): number {
  if (record.kind === "mod") return inventory.modUnknownRankCounts?.[record.path] ?? 0;
  if (record.kind === "arcane") return inventory.arcaneUnknownRankCounts?.[record.path] ?? 0;
  return 0;
}

function reviewFoundryCounts(snapshot: AlecaFrameInventorySnapshot, local: Inventory["foundryCounts"]): AlecaFrameFoundryDiff[] {
  const rows: AlecaFrameFoundryDiff[] = [];
  const incoming = snapshot.foundryCounts;
  if (!incoming) return rows;
  const complete = snapshot.sections.PendingRecipes?.status === "imported";
  const addRow = (catalogId: string, localQuantity: number, snapshotQuantity: number) => {
    rows.push({ catalogId, localQuantity, snapshotQuantity, keepKey: "foundry:" + catalogId });
  };
  for (const [catalogId, snapshotQuantity] of Object.entries(incoming)) {
    const localQuantity = getFoundryCount(local, catalogId);
    // A partial snapshot only proves a lower bound, not that any local copies are gone.
    if (snapshotQuantity > localQuantity || (complete && snapshotQuantity < localQuantity)) {
      addRow(catalogId, localQuantity, snapshotQuantity);
    }
  }
  if (complete && local) {
    for (const [catalogId, localQuantity] of Object.entries(local)) {
      if (!Object.hasOwn(incoming, catalogId)) addRow(catalogId, localQuantity, 0);
    }
  }
  return rows.sort((a, b) => a.catalogId.localeCompare(b.catalogId));
}

export function buildAlecaFrameReview(
  snapshot: AlecaFrameInventorySnapshot,
  inventory: Inventory,
): AlecaFrameReview {
  const sourceIds = new Set(snapshot.records.map((record) => record.catalogId));
  const rows = snapshot.records.map((record): AlecaFrameRecordDiff => {
    const hasLocalQuantity = Object.prototype.hasOwnProperty.call(inventory.counts, record.catalogId);
    const localQuantity = inventory.counts[record.catalogId] ?? 0;
    const localRanks = localRankCounts(record, inventory);
    const localUnknownRanks = localUnknownRankCount(record, inventory);
    const hasRankSnapshot = record.kind === "mod" || record.kind === "arcane";
    const rankChanged = hasRankSnapshot && (
      !rankMapsEqual(localRanks, record.rankCounts ?? {}) ||
      localUnknownRanks !== (record.unknownRankCount ?? 0)
    );
    const quantityChanged = localQuantity !== record.quantity;
    const isNew = !hasLocalQuantity;
    const authorityChanged = inventory.quantitySources?.[record.catalogId] !== "alecaframe";
    return {
      record,
      localQuantity,
      hasLocalQuantity,
      quantityChanged,
      rankChanged,
      localRankCounts: localRanks,
      localUnknownRankCount: localUnknownRanks,
      changed: isNew || quantityChanged || rankChanged || authorityChanged,
      isNew,
    };
  });

  const localOnly = Object.entries(inventory.counts).filter(([catalogId, quantity]) =>
    quantity > 0 && !sourceIds.has(catalogId),
  );
  const localRivens = new Map((inventory.customRivens ?? []).map((record) => [record.id, record]));
  const rivenRows = snapshot.rivenRecords.map((record) => {
    const localRecord = localRivens.get(record.id) ?? null;
    return {
      record,
      localRecord,
      changed: localRecord !== null && !sameRivenData(localRecord, record),
      isNew: localRecord === null,
    };
  });
  const snapshotRivenIds = new Set(snapshot.rivenRecords.map((record) => record.id));
  let unresolvedNewCount = 0;
  let unresolvedChangedCount = 0;
  let unresolvedUnchangedCount = 0;
  let unresolvedRemovedCount = 0;
  if (snapshot.hasOwnedSections) {
    const localUnresolved = new Map((inventory.alecaFrameUnresolvedRecords ?? []).map((record) => [unresolvedKey(record), record]));
    for (const record of snapshot.unresolvedRecords) {
      const key = unresolvedKey(record);
      const localRecord = localUnresolved.get(key);
      if (!localRecord) unresolvedNewCount++;
      else if (sameUnresolvedData(localRecord, record)) unresolvedUnchangedCount++;
      else unresolvedChangedCount++;
      localUnresolved.delete(key);
    }
    unresolvedRemovedCount = localUnresolved.size;
  }
  return {
    rows,
    foundryRows: reviewFoundryCounts(snapshot, inventory.foundryCounts),
    rivenRows,
    newCount: rows.filter((row) => row.isNew).length,
    unchangedCount: rows.filter((row) => !row.changed).length,
    changedCount: rows.filter((row) => row.changed && !row.isNew).length,
    rankChangedCount: rows.filter((row) => row.rankChanged && !row.isNew).length,
    newRivenCount: rivenRows.filter((row) => row.isNew).length,
    changedRivenCount: rivenRows.filter((row) => row.changed && !row.isNew).length,
    unchangedRivenCount: rivenRows.filter((row) => !row.changed && !row.isNew).length,
    localOnlyRivenCount: [...localRivens.keys()].filter((id) => !snapshotRivenIds.has(id)).length,
    localOnlyCount: localOnly.length,
    localOnlyCopies: localOnly.reduce((sum, [, quantity]) => sum + quantity, 0),
    unresolvedNewCount,
    unresolvedChangedCount,
    unresolvedUnchangedCount,
    unresolvedRemovedCount,
  };
}

/** The preview and importer use the same decision for existing zeroes and conflicts. */
function shouldApplyRecord(isNew: boolean, changed: boolean, key: string, mode: AlecaFrameReconciliationMode, keep: ReadonlySet<string>): boolean {
  return isNew || (changed && mode !== "keep-local" && !keep.has(key));
}

export function countAlecaFrameInventoryChanges(review: AlecaFrameReview, mode: AlecaFrameReconciliationMode, keep: ReadonlySet<string>): number {
  return review.rows.filter(row => shouldApplyRecord(row.isNew, row.changed, row.record.catalogId, mode, keep)).length +
    review.rivenRows.filter(row => shouldApplyRecord(row.isNew, row.changed, "riven-instance:" + row.record.id, mode, keep)).length;
}

function shouldApplyFoundryCount(row: AlecaFrameFoundryDiff, mode: AlecaFrameReconciliationMode, keep: ReadonlySet<string>): boolean {
  return shouldApplyRecord(row.localQuantity === 0, true, row.keepKey, mode, keep);
}

export function summarizeAlecaFrameFoundryChanges(review: AlecaFrameReview, mode: AlecaFrameReconciliationMode, keep: ReadonlySet<string>) {
  const summary = { outputs: 0, addedCopies: 0, removedCopies: 0 };
  for (const row of review.foundryRows) {
    if (!shouldApplyFoundryCount(row, mode, keep)) continue;
    const delta = row.snapshotQuantity - row.localQuantity;
    summary.outputs++;
    if (delta > 0) summary.addedCopies += delta;
    else summary.removedCopies -= delta;
  }
  return summary;
}

function unresolvedKey(record: AlecaFrameUnresolvedRecord): string {
  return JSON.stringify([record.kind, record.path]);
}

function sameUnresolvedData(left: AlecaFrameUnresolvedRecord, right: AlecaFrameUnresolvedRecord): boolean {
  return left.path === right.path &&
    left.kind === right.kind &&
    left.quantity === right.quantity &&
    left.rankCountsComplete === right.rankCountsComplete &&
    left.reason === right.reason &&
    JSON.stringify([...left.sourceSections].sort()) === JSON.stringify([...right.sourceSections].sort()) &&
    JSON.stringify(sortedRankMap(left.rankCounts)) === JSON.stringify(sortedRankMap(right.rankCounts));
}

function maxRank(rankCounts: Record<string, number>): number | null {
  const ranks = Object.entries(rankCounts)
    .filter(([, count]) => count > 0)
    .map(([rank]) => Number(rank))
    .filter(Number.isSafeInteger);
  return ranks.length === 0 ? null : Math.max(...ranks);
}

function sameRivenData(left: CustomRivenRecord, right: CustomRivenRecord): boolean {
  const normalize = (value: CustomRivenRecord) => {
    return Object.fromEntries(
      Object.entries(value).filter(([key]) => key !== "createdAtIso" && key !== "updatedAtIso"),
    );
  };
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

export function reconcileAlecaFrameInventory(
  current: Inventory,
  snapshot: AlecaFrameInventorySnapshot,
  mode: AlecaFrameReconciliationMode,
  keepLocalCatalogIds: ReadonlySet<string> = new Set(),
  nowIso = new Date().toISOString(),
): Inventory {
  const next: Inventory = {
    ...current,
    counts: { ...current.counts },
    quantitySources: { ...(current.quantitySources ?? {}) },
    modRanks: { ...(current.modRanks ?? {}) },
    modRankCounts: { ...(current.modRankCounts ?? {}) },
    modUnknownRankCounts: { ...(current.modUnknownRankCounts ?? {}) },
    arcaneRanks: { ...(current.arcaneRanks ?? {}) },
    arcaneRankCounts: { ...(current.arcaneRankCounts ?? {}) },
    arcaneUnknownRankCounts: { ...(current.arcaneUnknownRankCounts ?? {}) },
    customRivens: [...(current.customRivens ?? [])],
  };

  const review = buildAlecaFrameReview(snapshot, current);
  for (const row of review.rows) {
    const record = row.record;
    if (!shouldApplyRecord(row.isNew, row.changed, record.catalogId, mode, keepLocalCatalogIds)) continue;

    next.counts[record.catalogId] = record.quantity;
    next.quantitySources![record.catalogId] = "alecaframe";
    if (record.kind === "mod") {
      next.modRankCounts![record.path] = { ...(record.rankCounts ?? {}) };
      if ((record.unknownRankCount ?? 0) > 0) next.modUnknownRankCounts![record.path] = record.unknownRankCount!;
      else delete next.modUnknownRankCounts![record.path];
      if (record.rankCountsComplete !== false) {
        const highest = maxRank(record.rankCounts ?? {});
        if (highest !== null) next.modRanks![record.path] = highest;
        else delete next.modRanks![record.path];
      }
    } else if (record.kind === "arcane") {
      next.arcaneRankCounts![record.path] = { ...(record.rankCounts ?? {}) };
      if ((record.unknownRankCount ?? 0) > 0) next.arcaneUnknownRankCounts![record.path] = record.unknownRankCount!;
      else delete next.arcaneUnknownRankCounts![record.path];
      if (record.rankCountsComplete !== false) {
        const highest = maxRank(record.rankCounts ?? {});
        if (highest !== null) next.arcaneRanks![record.path] = { [String(highest)]: 1 };
        else delete next.arcaneRanks![record.path];
      }
    }
  }

  let updatedFoundry: Inventory["foundryCounts"];
  for (const row of review.foundryRows) {
    if (!shouldApplyFoundryCount(row, mode, keepLocalCatalogIds)) continue;
    updatedFoundry ??= { ...current.foundryCounts };
    if (row.snapshotQuantity > 0) updatedFoundry[row.catalogId] = row.snapshotQuantity;
    else delete updatedFoundry[row.catalogId];
  }
  // An explicit {} clears the queue; undefined would preserve it in the store.
  if (updatedFoundry !== undefined) next.foundryCounts = updatedFoundry;
  else if (mode !== "keep-local" && current.foundryCounts === undefined && snapshot.foundryCounts !== undefined &&
      snapshot.sections.PendingRecipes?.sourceRecords === 0) next.foundryCounts = {};

  const rivens = new Map((next.customRivens ?? []).map((record) => [record.id, record]));
  for (const row of review.rivenRows) {
    const incoming = row.record;
    const existing = rivens.get(incoming.id);
    if (!shouldApplyRecord(row.isNew, row.changed, "riven-instance:" + incoming.id, mode, keepLocalCatalogIds)) continue;
    rivens.set(incoming.id, {
      ...incoming,
      createdAtIso: existing?.createdAtIso ?? incoming.createdAtIso,
      updatedAtIso: existing ? nowIso : incoming.updatedAtIso,
    });
  }
  next.customRivens = [...rivens.values()];
  if (snapshot.hasOwnedSections) {
    next.alecaFrameUnresolvedRecords = snapshot.unresolvedRecords.map((record) => ({
      ...record,
      sourceSections: [...record.sourceSections],
      ...(record.rankCounts ? { rankCounts: { ...record.rankCounts } } : {}),
    }));
  }
  return next;
}

