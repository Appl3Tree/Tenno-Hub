import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { FULL_CATALOG, type CatalogId } from "../domain/catalog/loadFullCatalog";
import type { AlecaFrameProgressSnapshot, Inventory } from "../domain/types";
import { useTrackerStore } from "../store/store";
import {
  ALECAFRAME_MAX_FILE_BYTES,
  decryptAlecaFrameDat,
  parseAlecaFrameInventory,
  type AlecaFrameInventorySnapshot,
  type AlecaFrameRecord,
} from "../utils/alecaFrameImport";
import {
  buildAlecaFrameReview,
  countAlecaFrameInventoryChanges,
  reconcileAlecaFrameInventory,
  summarizeAlecaFrameFoundryChanges,
  type AlecaFrameReconciliationMode,
} from "../utils/alecaFrameReconcile";
import { exactAlecaFrameCatalogMatch } from "../utils/alecaFrameCatalogMatch";
import { formatRivenStatValue, getCustomRivenStatDef } from "../domain/rivens";
import { useAccessibleDialog } from "../ui/hooks/useAccessibleDialog";
import { WorkspacePanel } from "./workspace/WorkspaceChrome";
import { readAlecaFrameProgression } from "../utils/alecaFrameProgression";
import { getStorageScopeEpoch, subscribeStorageScope } from "../store/scopedStorageCore";
import { createImportReceipt, type ImportReceiptHandler } from "../utils/profileImportDiff";

function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function displayName(catalogId: string): string {
  return FULL_CATALOG.recordsById[catalogId as CatalogId]?.displayName ?? catalogId;
}

function sortedRanks(value: Record<string, number> | null | undefined): string {
  if (!value) return "Not recorded locally";
  const ranks = Object.entries(value)
    .filter(([, count]) => count > 0)
    .sort(([left], [right]) => Number(left) - Number(right));
  return ranks.length === 0 ? "No copies" : ranks.map(([rank, count]) => "R" + rank + " × " + count).join(", ");
}

function rankLabel(record: AlecaFrameRecord): string {
  return record.rankCounts ? sortedRanks(record.rankCounts) : "Rank not applicable";
}

function groupRecords(records: AlecaFrameRecord[]): Array<[string, AlecaFrameRecord[]]> {
  const groups = new Map<string, AlecaFrameRecord[]>();
  for (const record of records) {
    for (const section of record.sourceSections) {
      const rows = groups.get(section) ?? [];
      rows.push(record);
      groups.set(section, rows);
    }
  }
  return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
}

function safeFilenameDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatSnapshotJson(value: unknown): string {
  const json = JSON.stringify(value, null, 2) ?? "null";
  const maxChars = 50_000;
  return json.length <= maxChars ? json : json.slice(0, maxChars) + "\n… truncated for display.";
}

export default function AlecaFrameImport({ onImportResult }: { onImportResult?: ImportReceiptHandler } = {}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const confirmDialogRef = useRef<HTMLElement>(null);
  const confirmCancelRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const fileGeneration = useRef(0);
  const previewEpoch = useRef<number | null>(null);
  const confirmedFoundryCounts = useRef<Inventory["foundryCounts"]>(undefined);
  const [preview, setPreview] = useState<AlecaFrameInventorySnapshot | null>(null);
  const [fileName, setFileName] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState<AlecaFrameReconciliationMode>("merge");
  const [keepLocalIds, setKeepLocalIds] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  useAccessibleDialog({
    isOpen: confirmOpen,
    onClose: () => setConfirmOpen(false),
    dialogRef: confirmDialogRef,
    initialFocusRef: confirmCancelRef,
    returnFocusRef,
  });
  const [accountProgress, setAccountProgress] = useState<ReturnType<typeof readAlecaFrameProgression>>({ sections: [] });
  const [importProgression, setImportProgression] = useState(false);

  const [downloadBackupBeforeImport, setDownloadBackupBeforeImport] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const inventory = useTrackerStore((store) => store.state.inventory);
  const alecaFrameProgress = useTrackerStore((store) => store.state.alecaFrameProgress);
  const exportProgressPackJson = useTrackerStore((store) => store.exportProgressPackJson);
  const applyAlecaFrameInventory = useTrackerStore((store) => store.applyAlecaFrameInventory);

  useEffect(() => {
    const generationRef = fileGeneration;
    const unsubscribe = subscribeStorageScope(() => {
      generationRef.current++;
      previewEpoch.current = null;
      returnFocusRef.current = fileInput.current;
      setConfirmOpen(false);
      setPreview(null);
      setFileName("");
      setMode("merge");
      setAccountProgress({ sections: [] });
      setImportProgression(false);
      setMessage("");
      setBusy(false);
    });
    return () => {
      generationRef.current++;
      unsubscribe();
    };
  }, []);

  const review = useMemo(
    () => preview ? buildAlecaFrameReview(preview, inventory) : null,
    [preview, inventory],
  );
  const categoryGroups = useMemo(
    () => groupRecords(preview?.records ?? []),
    [preview],
  );

  async function readFile(file: File): Promise<void> {
    onImportResult?.(null);
    const generation = ++fileGeneration.current;
    const epoch = getStorageScopeEpoch();
    const isCurrent = () => generation === fileGeneration.current && epoch === getStorageScopeEpoch();
    previewEpoch.current = null;
    setPreview(null);
    setAccountProgress({ sections: [] });
    setImportProgression(false);

    setFileName(file.name);
    setQuery("");
    setPage(0);
    setKeepLocalIds(new Set());
    setConfirmOpen(false);
    setDownloadBackupBeforeImport(false);
    setMessage("");
    setBusy(true);
    if (file.size > ALECAFRAME_MAX_FILE_BYTES) {
      setMessage("This file is larger than 25 MB. Select a smaller AlecaFrame snapshot.");
      setBusy(false);
      return;
    }
    try {
      const input = await file.arrayBuffer();
      if (!isCurrent()) return;
      const decrypted = await decryptAlecaFrameDat(input);
      if (!isCurrent()) return;
      const result = await parseAlecaFrameInventory(
        decrypted,
        exactAlecaFrameCatalogMatch,
        async (entry, path, catalogId, index) => {
          // Lazy-loaded on demand so AlecaFrameImport avoids statically bundling weaponCatalog.
          const { parseAlecaFrameRiven } = await import("../domain/rivenFingerprint");
          const normalized = await parseAlecaFrameRiven(entry, path, catalogId, index);
          return { record: normalized.record, warnings: normalized.warnings };
        },
      );
      if (!isCurrent()) return;
      previewEpoch.current = epoch;
      setAccountProgress(readAlecaFrameProgression(decrypted));
      setPreview(result);
    } catch (error) {
      if (isCurrent()) setMessage(error instanceof Error ? error.message : "Unable to analyze this AlecaFrame snapshot.");
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }

  const filteredRows = (review?.rows ?? []).filter((row) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return displayName(row.record.catalogId).toLowerCase().includes(q) ||
      row.record.path.toLowerCase().includes(q) ||
      row.record.sourceSections.some((section) => section.toLowerCase().includes(q));
  });
  const filteredUnresolved = (preview?.unresolvedRecords ?? []).filter((record) => {
    const q = query.trim().toLowerCase();
    return !q || record.path.toLowerCase().includes(q) ||
      record.reason.toLowerCase().includes(q) ||
      record.sourceSections.some((section) => section.toLowerCase().includes(q));
  });
  const pageCount = Math.ceil(filteredRows.length / 40);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const visibleRows = filteredRows.slice(currentPage * 40, currentPage * 40 + 40);
  const hasSavedWeeklyProgress = (alecaFrameProgress?.weeklyGuildVaultBonusInfo.length ?? 0) > 0;
  const emptyWeeklyImportWouldClearSavedProgress = preview?.weeklyGuildVaultBonusInfo?.length === 0 &&
    hasSavedWeeklyProgress;
  const weeklyProgressChanged = preview?.weeklyGuildVaultBonusInfo !== undefined &&
    !emptyWeeklyImportWouldClearSavedProgress &&
    JSON.stringify(preview.weeklyGuildVaultBonusInfo) !==
      JSON.stringify(alecaFrameProgress?.weeklyGuildVaultBonusInfo ?? null);

  const foundrySection = preview?.sections.PendingRecipes;
  const foundryChanges = useMemo(
    () => review ? summarizeAlecaFrameFoundryChanges(review, mode, keepLocalIds) : null,
    [review, mode, keepLocalIds],
  );
  const foundryChangeLabel = foundryChanges?.outputs
    ? `${foundryChanges.addedCopies.toLocaleString()} copies to add, ${foundryChanges.removedCopies.toLocaleString()} copies to remove from In Foundry.`
    : "No In Foundry changes to apply.";
  const plannedChanges = useMemo(() => {
    if (!review) return 0;
    const unresolvedReportChanges = review.unresolvedNewCount + review.unresolvedChangedCount + review.unresolvedRemovedCount;
    const progressChanges = Number(importProgression && !!accountProgress.parsed);
    return countAlecaFrameInventoryChanges(review, mode, keepLocalIds) + (foundryChanges?.outputs ?? 0) +
      unresolvedReportChanges + Number(weeklyProgressChanged) + progressChanges;
  }, [keepLocalIds, mode, review, foundryChanges, weeklyProgressChanged, importProgression, accountProgress]);

  function setModeAndChoices(nextMode: AlecaFrameReconciliationMode): void {
    setMode(nextMode);
    setKeepLocalIds(new Set());
  }

  function toggleKeepLocal(catalogId: string, keep: boolean): void {
    setKeepLocalIds((current) => {
      const next = new Set(current);
      if (keep) next.add(catalogId);
      else next.delete(catalogId);
      return next;
    });
  }

  function openImportConfirmation(event: MouseEvent<HTMLButtonElement>): void {
    if (!preview || previewEpoch.current !== getStorageScopeEpoch()) return;
    returnFocusRef.current = event.currentTarget;
    confirmedFoundryCounts.current = inventory.foundryCounts;
    setConfirmOpen(true);
  }

  function applyImport(): void {
    if (!preview || !confirmOpen || previewEpoch.current !== getStorageScopeEpoch()) return;
    const before = useTrackerStore.getState().state;
    if (preview.foundryCounts !== undefined && before.inventory.foundryCounts !== confirmedFoundryCounts.current) {
      setMessage("Your In Foundry counts changed after opening confirmation. Review the updated counts before importing.");
      setConfirmOpen(false);
      return;
    }

    if (downloadBackupBeforeImport) {
      let backupPayload: unknown;
      try {
        backupPayload = JSON.parse(exportProgressPackJson());
      } catch {
        setMessage("The current Progress Pack backup could not be prepared. No inventory changes were applied.");
        setConfirmOpen(false);
        return;
      }
      try {
        downloadJson("tenno-hub-before-alecaframe-" + safeFilenameDate() + ".json", backupPayload);
      } catch {
        setMessage("The Progress Pack backup could not be downloaded. No inventory changes were applied.");
        setConfirmOpen(false);
        return;
      }
    }
    const importedAtIso = new Date().toISOString();
    const reconciled = reconcileAlecaFrameInventory(
      before.inventory,
      preview,
      mode,
      keepLocalIds,
      importedAtIso,
    );
    const progress: AlecaFrameProgressSnapshot | undefined = preview.weeklyGuildVaultBonusInfo !== undefined
      ? { importedAtIso, weeklyGuildVaultBonusInfo: preview.weeklyGuildVaultBonusInfo }
      : undefined;
    const result = applyAlecaFrameInventory(reconciled, progress, {
      accountId: accountProgress.accountId,
      completedQuestIds: importProgression ? accountProgress.completedQuestIds : undefined,
      progression: importProgression ? accountProgress.parsed : undefined,
    });

    setConfirmOpen(false);
    if (result.ok) {
      const receipt = createImportReceipt("AlecaFrame lastData.dat", before, useTrackerStore.getState().state);
      onImportResult?.(receipt);
      if (!onImportResult) setMessage(receipt.changes.length
        ? "AlecaFrame import complete: " + receipt.changes.join(" · ")
        : "AlecaFrame import complete. No new changes.");
      previewEpoch.current = null;
      setPreview(null);
      returnFocusRef.current = fileInput.current;
    } else {
      setMessage(result.error ?? "Import failed. No inventory changes were applied.");
    }
  }

  function downloadAudit(): void {
    if (!preview) return;
    downloadJson("alecaframe-inventory-audit-" + safeFilenameDate() + ".json", {
      format: "Tenno Hub AlecaFrame inventory audit",
      rootFieldCount: preview.rootFieldCount,
      totalArrayRecords: preview.totalArrayRecords,
      sourceRecords: preview.sourceRecords,
      distinctItems: preview.distinctItems,
      totalCopies: preview.totalCopies,
      rootFields: preview.rootFields,
      coverageComplete: preview.coverageComplete,
      sections: preview.sections,
      lastInventorySyncIso: preview.lastInventorySyncIso,
      excludedSections: preview.excludedSections,
      weeklyGuildVaultBonusInfo: preview.weeklyGuildVaultBonusInfo ?? null,
      foundryCounts: preview.foundryCounts ?? null,
      matches: preview.records.map((record) => ({
        catalogId: record.catalogId,
        kind: record.kind,
        sourceSections: record.sourceSections,
        quantity: record.quantity,
        ranks: record.rankCounts ?? null,
        unknownRankCount: record.unknownRankCount ?? 0,
        rankCountsComplete: record.rankCountsComplete ?? true,
      })),
      unresolvedRecords: preview.unresolvedRecords,
      issues: preview.issues,
      warnings: preview.warnings,
      rivenSummary: {
        personalizedInstances: preview.rivenRecords.length,
        usableForModBuilder: preview.rivenRecords.filter((record) =>
          !record.importStatus || record.importStatus === "ready",
        ).length,
        incomplete: preview.rivenRecords.filter((record) =>
          !!record.importStatus && record.importStatus !== "ready",
        ).length,
      },
    });
  }

  const excludedRecordCount = preview
    ? Object.values(preview.excludedSections).reduce((sum, section) => sum + section.sourceRecords, 0)
    : 0;
  const unresolvedCopies = preview
    ? preview.unresolvedRecords.reduce((sum, record) => sum + record.quantity, 0)
    : 0;
  const missingCoverageSections = preview
    ? Object.entries(preview.sections)
      .filter(([name, section]) => name !== "WeeklyGuildVaultBonusInfo" && section.status === "missing")
      .map(([name]) => name)
    : [];
  const partialCoverageSections = preview
    ? Object.entries(preview.sections).filter(([, section]) => section.status === "partial").map(([name]) => name)
    : [];
  const invalidCoverageSections = preview
    ? Object.entries(preview.sections).filter(([, section]) => section.status === "unclassified").map(([name]) => name)
    : [];

  return (
    <WorkspacePanel>
      <div className="space-y-4 px-4 py-4 sm:px-5">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-[color:var(--wf-text-strong)]">AlecaFrame inventory and progress import</h2>
          <p className="text-sm text-[color:var(--wf-text-muted)]">
            Select your AlecaFrame snapshot. It is decrypted and analyzed in this browser only.
          </p>
          <button type="button" className="rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-2 text-xs text-[color:var(--wf-text-strong)]" onClick={() => void navigator.clipboard?.writeText("%LOCALAPPDATA%\\AlecaFrame\\")}>Copy %LOCALAPPDATA%\\AlecaFrame\\</button>
          <label className="block max-w-xl text-sm text-[color:var(--wf-text-muted)]">
            AlecaFrame snapshot file
            <input
              ref={fileInput}
              type="file"
              accept=".dat,application/octet-stream"
              disabled={busy}
              aria-label="Select AlecaFrame lastData.dat"
              className="mt-2 block min-h-11 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2 text-[color:var(--wf-text-strong)] file:mr-3 file:rounded-md file:border-0 file:bg-[color:var(--wf-accent-primary)] file:px-3 file:py-2 file:font-medium file:text-white focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void readFile(file);
                event.currentTarget.value = "";
              }}
            />
          </label>
          {fileName ? <p className="text-xs text-[color:var(--wf-text-dim)]">Selected: {fileName}</p> : null}
          {busy ? <p role="status" className="text-sm text-[color:var(--wf-text-muted)]">Decrypting and validating locally…</p> : null}
          {message ? <p role="status" className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)]">{message}</p> : null}
          {!preview && inventory.alecaFrameUnresolvedRecords?.length ? (
            <details className="max-w-4xl rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
              <summary className="cursor-pointer text-sm font-medium text-[color:var(--wf-text-strong)]">
                Previous import: {inventory.alecaFrameUnresolvedRecords.length.toLocaleString()} unresolved identities
              </summary>
              <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto text-xs text-[color:var(--wf-text-muted)]">
                {inventory.alecaFrameUnresolvedRecords.map((record) => (
                  <li key={record.kind + ":" + record.path} className="break-all">
                    <span className="font-medium">{record.path}</span>
                    {" · " + record.quantity.toLocaleString() + " copies · " + record.sourceSections.join(", ")}
                    {" · " + record.reason}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {(!preview || preview.weeklyGuildVaultBonusInfo === undefined) && alecaFrameProgress ? (
            <details className="max-w-4xl rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
              <summary className="cursor-pointer text-sm font-medium text-[color:var(--wf-text-strong)]">
                Saved Weekly Personal Rewards snapshot · {alecaFrameProgress.weeklyGuildVaultBonusInfo.length.toLocaleString()} records
              </summary>
              <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                Imported {new Date(alecaFrameProgress.importedAtIso).toLocaleString()}. This is your personal reward-track data and is stored separately from owned item counts.
              </p>
              <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-[color:var(--wf-surface-2)] p-2 text-xs text-[color:var(--wf-text-muted)]">
                {formatSnapshotJson(alecaFrameProgress.weeklyGuildVaultBonusInfo)}
              </pre>
            </details>
          ) : null}
        </div>

        {preview ? (
          <div className="space-y-4">
            <section aria-label="Import summary" className={`grid gap-2 sm:grid-cols-2 ${foundrySection ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
              {[
                ["New Items", ((review?.newCount ?? 0)).toLocaleString(), "New inventory items"],
                ["Updated Items", ((review?.changedCount ?? 0)).toLocaleString(), "Changed quantities or ranks"],
                ["Rivens", ((review?.newRivenCount ?? 0) + (review?.changedRivenCount ?? 0)).toLocaleString(), "New or updated Rivens"],
                ...(foundrySection ? [[
                  "In Foundry",
                  foundryChanges?.outputs
                    ? `+${foundryChanges.addedCopies.toLocaleString()} / −${foundryChanges.removedCopies.toLocaleString()}`
                    : "0",
                  "Planned copy changes (not owned)",
                ]] : []),
                ["Skipped", (preview.unresolvedRecords.length + excludedRecordCount +
                  (foundrySection ? foundrySection.unresolvedRecords + foundrySection.failedRecords + foundrySection.skippedRecords : 0)).toLocaleString(),
                  "Unrecognized, skipped, or excluded records"],
              ].map(([label, value, hint]) => (
                <div key={label} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                  <div className="text-xs text-[color:var(--wf-text-dim)]">{label}</div>
                  <div className="mt-1 text-xl font-semibold text-[color:var(--wf-text-strong)]">{value}</div>
                  <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{hint}</div>
                </div>
              ))}
            </section>

            <section className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
              <h3 className="font-semibold text-[color:var(--wf-text-strong)]">Account progression</h3>
              <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                {accountProgress.accountId ? "The account identity will be checked before applying this snapshot."
                  : "This file has no recognized account identity. Confirm it belongs to your current account before importing."}
              </p>
              <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                {preview.lastInventorySyncIso
                  ? `Snapshot sync time (LastInventorySync ObjectId, community-documented): ${new Date(preview.lastInventorySyncIso).toLocaleString()}.`
                  : "No valid LastInventorySync timestamp was found in this file; snapshot capture time is unknown."}
              </p>
              {accountProgress.parsed ? <label className="mt-2 flex items-start gap-2 text-sm">
                <input type="checkbox" checked={importProgression} onChange={e => setImportProgression(e.target.checked)} />
                Apply recognized progression sections ({accountProgress.sections.join(", ")}). Reported values may update local progression.
              </label> : <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">No compatible progression sections were found.</p>}
            </section>

            {preview.weeklyGuildVaultBonusInfo !== undefined ? (
              <section className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                <h3 className="font-semibold text-[color:var(--wf-text-strong)]">Weekly Personal Rewards</h3>
                <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                  {emptyWeeklyImportWouldClearSavedProgress
                    ? "No weekly progress records were found in this file. Your previously saved weekly progress will be kept."
                    : `${preview.weeklyGuildVaultBonusInfo.length.toLocaleString()} source records found. This tracks your weekly personal rewards earned through Clan Vault bonuses; it will be saved separately from owned inventory counts.`}
                </p>
              </section>
            ) : null}

            {review && review.rivenRows.length > 0 ? (
              <details className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                <summary className="cursor-pointer font-medium text-[color:var(--wf-text-strong)]">
                  Personalized Rivens ({review.rivenRows.length}) · {review.newRivenCount} new · {review.changedRivenCount} changed
                </summary>
                <ul className="mt-3 divide-y divide-[color:var(--wf-border-subtle)]">
                  {review.rivenRows.map(({ record: riven, localRecord, changed, isNew }) => {
                    const keepKey = "riven-instance:" + riven.id;
                    const stats = riven.stats.map((stat) => {
                      const definition = getCustomRivenStatDef(stat.stat);
                      return definition ? formatRivenStatValue(definition, stat.value) : stat.stat;
                    });
                    return (
                    <li key={riven.id} className="py-3">
                      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-[color:var(--wf-text-strong)]">{riven.name}</span>
                            <span className="text-xs text-[color:var(--wf-text-muted)]">{riven.sourceWeaponName || "Weapon compatibility unknown"}</span>
                            <span className="text-xs text-[color:var(--wf-text-muted)]">
                              Snapshot rank {riven.sourceRank === null || riven.sourceRank === undefined ? "not recorded" : riven.sourceRank}
                            </span>
                            {riven.rerolls !== null && riven.rerolls !== undefined
                              ? <span className="text-xs text-[color:var(--wf-text-muted)]">{riven.rerolls} rerolls</span>
                              : null}
                            {riven.importStatus && riven.importStatus !== "ready"
                              ? <span className="rounded bg-[color:var(--wf-surface-2)] px-2 py-0.5 text-xs text-[color:var(--wf-text-muted)]">{riven.importStatus.replaceAll("-", " ")}</span>
                              : null}
                          </div>
                          <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                            Local: {localRecord ? `${localRecord.name}, rank ${localRecord.sourceRank ?? "unknown"}` : "no matching Riven"}
                            {" · Snapshot: " + riven.name + ", rank " + (riven.sourceRank ?? "unknown")}
                          </div>
                          {stats.length > 0
                            ? <div className="mt-2 text-xs text-[color:var(--wf-text-muted)]">Calculated max-rank stats: {stats.join(" · ")}</div>
                            : <div className="mt-2 text-xs text-[color:var(--wf-text-muted)]">The unique Riven is retained; stats are unavailable until its rank, weapon compatibility, and attributes can be verified.</div>}
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-3 text-xs text-[color:var(--wf-text-muted)]">
                          <span>{isNew ? "New" : changed ? "Changed" : "Matches local"}</span>
                          {changed && !isNew && mode === "merge" ? (
                            <label className="flex items-center gap-1 text-[color:var(--wf-text-strong)]">
                              <input
                                type="checkbox"
                                checked={keepLocalIds.has(keepKey)}
                                onChange={(event) => toggleKeepLocal(keepKey, event.currentTarget.checked)}
                              />
                              Keep local Riven
                            </label>
                          ) : null}
                          {changed && !isNew && mode === "keep-local" ? <span>Keeping local Riven</span> : null}
                        </div>
                      </div>
                    </li>
                    );
                  })}
                </ul>
              </details>
            ) : null}

            <section className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
              <h3 className="font-semibold text-[color:var(--wf-text-strong)]">Reconciliation</h3>
              <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                Snapshot quantities replace matching values rather than adding to them. Owned items absent from the file remain local.
                A complete Foundry snapshot can remove local Foundry entries; those changes are reviewed separately.
                Goals and saved builds remain unchanged.
              </p>
              <div className="mt-3 grid gap-2 md:grid-cols-3" role="radiogroup" aria-label="Inventory reconciliation mode">
                {([
                  ["merge", "Update matching items (Recommended)", "Apply the reviewed changes with choices to keep individual local values."],
                  ["overwrite", "Apply all reviewed changes", "Use the reviewed snapshot values, including listed Foundry removals."],
                  ["keep-local", "Only add new items", "Add new records without changing or removing existing owned or Foundry counts."],
                ] as const).map(([value, label, hint]) => (
                  <label key={value} className="flex cursor-pointer gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] p-3">
                    <input
                      type="radio"
                      name="alecaframe-reconciliation"
                      value={value}
                      checked={mode === value}
                      onChange={() => setModeAndChoices(value)}
                    />
                    <span>
                      <span className="block text-sm font-medium text-[color:var(--wf-text-strong)]">{label}</span>
                      <span className="mt-1 block text-xs text-[color:var(--wf-text-muted)]">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </section>

            {foundrySection && review ? (
              <section aria-labelledby="alecaframe-foundry-title" className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                <h3 id="alecaframe-foundry-title" className="font-semibold text-[color:var(--wf-text-strong)]">In Foundry</h3>
                <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                  {foundrySection.importedCopies.toLocaleString()} verified output copies in the snapshot. These are not owned copies and no actions are taken in-game.
                </p>
                <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                  {foundrySection.status === "imported"
                    ? "This file includes the full Foundry queue. A snapshot count of 0 removes that output from local tracking unless you keep its local count."
                    : foundrySection.status === "unclassified"
                      ? `${foundrySection.reason} Your In Foundry counts will be kept.`
                      : "Some jobs could not be matched and were skipped. Verified copies can increase counts, but no local In Foundry copies will be removed."}
                </p>
                <p className="mt-2 text-sm text-[color:var(--wf-text-strong)]">{foundryChangeLabel}</p>
                {review.foundryRows.length > 0 ? (
                  <ul className="mt-2 max-h-72 divide-y divide-[color:var(--wf-border-subtle)] overflow-y-auto">
                    {review.foundryRows.map((row) => {
                      const name = displayName(row.catalogId);
                      return (
                        <li key={row.catalogId} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-2 text-sm">
                          <span className="font-medium text-[color:var(--wf-text-strong)]">{name}</span>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[color:var(--wf-text-muted)]">
                            <span>Local: {row.localQuantity.toLocaleString()} · Snapshot: {row.snapshotQuantity.toLocaleString()}</span>
                            {row.localQuantity > 0 && mode === "merge" ? (
                              <label className="flex items-center gap-1 text-[color:var(--wf-text-strong)]">
                                <input
                                  type="checkbox"
                                  aria-label={`Keep local In Foundry count for ${name}`}
                                  checked={keepLocalIds.has(row.keepKey)}
                                  onChange={(event) => toggleKeepLocal(row.keepKey, event.currentTarget.checked)}
                                />
                                Keep local count
                              </label>
                            ) : null}
                            {row.localQuantity > 0 && mode === "keep-local" ? <span>Keeping local count</span> : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </section>
            ) : null}

            {preview.hasOwnedSections ? <details open className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
              <summary className="cursor-pointer px-3 py-3 font-medium text-[color:var(--wf-text-strong)]">
                Review inventory values
              </summary>
              <div className="space-y-3 border-t border-[color:var(--wf-border-subtle)] p-3">
                <label className="block text-xs text-[color:var(--wf-text-muted)]">
                  Search item name, exact path, or source section
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => { setQuery(event.target.value); setPage(0); }}
                    className="mt-1 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)]"
                    placeholder="Filter the reviewed inventory"
                  />
                </label>
                <p className="text-xs text-[color:var(--wf-text-muted)]">
                  {filteredRows.length.toLocaleString()} matched rows · 40 per page · rank distributions are individual copy counts.
                </p>
                <div className="divide-y divide-[color:var(--wf-border-subtle)]">
                  {visibleRows.map((row) => (
                    <div key={row.record.catalogId} className="flex flex-col gap-2 py-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="font-medium text-[color:var(--wf-text-strong)]">{displayName(row.record.catalogId)}</div>
                        <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{row.record.sourceSections.join(", ")}</div>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-x-5 gap-y-1 text-xs text-[color:var(--wf-text-muted)] lg:justify-end">
                        <span>Local: {row.localQuantity.toLocaleString()}</span>
                        <span>Snapshot: {row.record.quantity.toLocaleString()}</span>
                        {(row.record.kind === "mod" || row.record.kind === "arcane")
                          ? <span>
                              {row.record.rankCountsComplete === false
                                ? "Known ranks: " + sortedRanks(row.record.rankCounts) +
                                  " · Unknown rank × " + (row.record.unknownRankCount ?? 0)
                                : "Ranks: " + sortedRanks(row.record.rankCounts)}
                            </span>
                          : null}
                        {row.record.rankCounts
                          ? <span>Local ranks: {sortedRanks(row.localRankCounts)}</span>
                          : null}
                        {row.changed && !row.isNew && mode === "merge" ? (
                          <label className="flex items-center gap-1 text-[color:var(--wf-text-strong)]">
                            <input
                              type="checkbox"
                              checked={keepLocalIds.has(row.record.catalogId)}
                              onChange={(event) => toggleKeepLocal(row.record.catalogId, event.currentTarget.checked)}
                            />
                            Keep local value
                          </label>
                        ) : null}
                        {row.changed && !row.isNew && mode === "keep-local"
                          ? <span>Keeping local value</span>
                          : null}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" disabled={currentPage === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}
                    className="rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] disabled:opacity-40">
                    Previous
                  </button>
                  <span className="text-xs text-[color:var(--wf-text-muted)]">Page {pageCount ? currentPage + 1 : 0} of {pageCount}</span>
                  <button type="button" disabled={currentPage + 1 >= pageCount} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
                    className="rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] disabled:opacity-40">
                    Next
                  </button>
                </div>
              </div>
            </details> : null}

            <details className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
              <summary className="cursor-pointer font-medium text-[color:var(--wf-text-strong)]">
                Import Audit &amp; Troubleshooting
              </summary>
              <div className="mt-3 space-y-3">
                <section aria-label="Import coverage summary" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  {[
                    ["Source records analyzed", preview.sourceRecords.toLocaleString(), "Every top-level array entry and normalized singleton source record"],
                    ["Distinct matched catalog IDs", preview.distinctItems.toLocaleString(), "Exact canonical paths represented in the catalog"],
                    ["Inventory copies", preview.totalCopies.toLocaleString(), "Matched and unresolved stack quantities plus individual instances (not Foundry)"],
                    ["Personalized Riven instances", preview.rivenRecords.length.toLocaleString(), "Unique Riven records; incomplete fields remain marked unknown"],
                    ["Unresolved identities", preview.unresolvedRecords.length.toLocaleString(), unresolvedCopies.toLocaleString() + " copies kept in the unresolved report"],
                    ["Validation issues", preview.issues.length.toLocaleString(), "Malformed supported data that blocks import; unclassified sections are warnings"],
                    ["New ownership", ((review?.newCount ?? 0) + (review?.newRivenCount ?? 0)).toLocaleString(), "Canonical items and unique Rivens absent locally"],
                    ["Changed records", ((review?.changedCount ?? 0) + (review?.changedRivenCount ?? 0)).toLocaleString(), "Quantity, rank distribution, or same Riven instance differs"],
                    ["Preserved local records", ((review?.localOnlyCount ?? 0) + (review?.localOnlyRivenCount ?? 0)).toLocaleString(), (review?.localOnlyCopies ?? 0).toLocaleString() + " copies and " + (review?.localOnlyRivenCount ?? 0).toLocaleString() + " Rivens absent from this snapshot"],
                    ["Excluded source records", excludedRecordCount.toLocaleString(), "History, in-progress jobs, inbox attachments, and configurations"],
                  ].map(([label, value, hint]) => (
                    <div key={label} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3">
                      <div className="text-xs text-[color:var(--wf-text-dim)]">{label}</div>
                      <div className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)]">{value}</div>
                      <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{hint}</div>
                    </div>
                  ))}
                </section>
                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3 text-xs text-[color:var(--wf-text-muted)]">
                  {preview.coverageComplete
                    ? "All supported inventory sections are present and their records match the catalog."
                    : missingCoverageSections.length > 0
                      ? "Supported sections absent from this file: " + missingCoverageSections.join(", ") + "."
                      : invalidCoverageSections.length > 0
                        ? "Unclassified source sections: " + invalidCoverageSections.join(", ") + "."
                        : partialCoverageSections.length.toLocaleString() + " sections need review."}
                  {preview.playerLevel !== null ? " Mastery Rank " + preview.playerLevel + " detected." : ""}
                </div>
                {preview.weeklyGuildVaultBonusInfo && preview.weeklyGuildVaultBonusInfo.length > 0 ? (
                  <details className="rounded border border-[color:var(--wf-border-subtle)] p-2 text-xs">
                    <summary className="cursor-pointer font-medium text-[color:var(--wf-text-strong)]">Weekly Personal Rewards JSON</summary>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-[color:var(--wf-surface-2)] p-2 text-xs text-[color:var(--wf-text-muted)]">
                      {formatSnapshotJson(preview.weeklyGuildVaultBonusInfo)}
                    </pre>
                  </details>
                ) : null}
                {preview.unresolvedRecords.length > 0 ? (
                  <details className="rounded border border-[color:var(--wf-border-subtle)] p-2 text-xs">
                    <summary className="cursor-pointer font-medium text-[color:var(--wf-text-strong)]">
                      Unresolved catalog identities ({filteredUnresolved.length.toLocaleString()})
                    </summary>
                    <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto text-xs text-[color:var(--wf-text-muted)]">
                      {filteredUnresolved.slice(0, 200).map((record) => (
                        <li key={record.kind + ":" + record.path} className="break-all rounded border border-[color:var(--wf-border-subtle)] p-2">
                          <div className="font-medium text-[color:var(--wf-text-strong)]">{record.path}</div>
                          <div>{record.kind} · {record.quantity.toLocaleString()} copies · {record.sourceSections.join(", ")}</div>
                          <div>{record.reason}</div>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                <details className="rounded border border-[color:var(--wf-border-subtle)] p-2 text-xs">
                  <summary className="cursor-pointer font-medium text-[color:var(--wf-text-strong)]">
                    Source section accounting ({Object.keys(preview.sections).length} sections)
                  </summary>
                  <div className="mt-3 space-y-2">
                    {Object.entries(preview.sections).sort(([left], [right]) => left.localeCompare(right)).map(([section, summary]) => {
                      const sectionRecords = categoryGroups.find(([name]) => name === section)?.[1] ?? [];
                      const reviewById = new Map((review?.rows ?? []).map((row) => [row.record.catalogId, row]));
                      return (
                        <details key={section} className="rounded border border-[color:var(--wf-border-subtle)] p-2 text-xs">
                          <summary className="cursor-pointer font-medium text-[color:var(--wf-text-strong)]">
                            {section}: {summary.sourceRecords} source · {summary.importedRecords} matched ({summary.importedCopies} copies) · {summary.unresolvedRecords} unresolved · {summary.status}
                          </summary>
                          {summary.reason ? <div className="mt-1 text-[color:var(--wf-text-muted)]">{summary.reason}</div> : null}
                          {sectionRecords.length > 0 ? (
                            <ul className="mt-2 divide-y divide-[color:var(--wf-border-subtle)]">
                              {sectionRecords.slice(0, 50).map((record) => {
                                const row = reviewById.get(record.catalogId);
                                return (
                                  <li key={record.catalogId} className="py-2 text-[color:var(--wf-text-muted)]">
                                    <span className="font-medium text-[color:var(--wf-text-strong)]">{displayName(record.catalogId)}</span>
                                    {" · Local " + (row?.localQuantity ?? 0)}
                                    {" → Snapshot " + record.quantity}
                                    {(record.kind === "mod" || record.kind === "arcane") ? " · " + rankLabel(record) : ""}
                                  </li>
                                );
                              })}
                            </ul>
                          ) : null}
                        </details>
                      );
                    })}
                  </div>
                </details>
                {preview.warnings.length > 0 ? (
                  <details className="rounded border border-[color:var(--wf-border-subtle)] p-2 text-xs">
                    <summary className="cursor-pointer font-medium text-[color:var(--wf-text-strong)]">
                      Non-blocking source warnings ({preview.warnings.length})
                    </summary>
                    <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs text-[color:var(--wf-text-muted)]">
                      {preview.warnings.slice(0, 200).map((warning, index) => (
                        <li key={sectionKey(warning.section, warning.index, index)} className="break-all">
                          {warning.section}{warning.index >= 0 ? "[" + warning.index + "]" : ""}{warning.path ? " · " + warning.path : ""}: {warning.reason}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                <button type="button" onClick={downloadAudit}
                  className="rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-2 text-xs text-[color:var(--wf-text-strong)]">
                  Download inventory audit
                </button>
              </div>
            </details>

            {preview.issues.length > 0 ? (
              <section className="rounded-lg border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-surface-1)] p-3">
                <h3 className="font-semibold text-[color:var(--wf-danger)]">
                  Import blocked: {preview.issues.length.toLocaleString()} validation issues
                </h3>
                <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                  These recognized records have invalid structure. Correct the source data before applying any inventory changes.

                </p>
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm text-[color:var(--wf-text-strong)]">Inspect issues</summary>
                  <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto text-xs">
                    {preview.issues.slice(0, 200).map((issue, index) => (
                      <li key={sectionKey(issue.section, issue.index, index)} className="break-all text-[color:var(--wf-text-muted)]">
                        <span className="font-medium">{issue.section}{issue.index >= 0 ? "[" + issue.index + "]" : ""}</span>
                        {issue.path ? " · " + issue.path : ""}
                        {" · " + issue.reason}
                      </li>
                    ))}
                  </ul>
                  {preview.issues.length > 200 ? (
                    <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                      Showing the first 200 issues. Download the audit for the complete list.
                    </p>
                  ) : null}
                </details>
              </section>
            ) : null}

            <div className="flex flex-wrap gap-2 border-t border-[color:var(--wf-border-subtle)] pt-3">
              <button type="button" onClick={openImportConfirmation}
                disabled={!(preview.importable || (importProgression && accountProgress.parsed)) || !!preview.issues.length || !plannedChanges || busy}
                className="min-h-11 rounded-lg bg-[color:var(--wf-accent-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)]">
                Review {plannedChanges.toLocaleString()} planned changes
              </button>
              {!plannedChanges && preview.issues.length === 0 ? (
                <p className="self-center text-sm text-[color:var(--wf-text-muted)]">No new changes to apply.</p>
              ) : null}
            </div>
            {confirmOpen ? (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div className="wf-modal-backdrop absolute inset-0" aria-hidden="true" onClick={() => setConfirmOpen(false)} />
                <section
                  ref={confirmDialogRef}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="alecaframe-confirm-title"
                  aria-describedby="alecaframe-confirm-description"
                  tabIndex={-1}
                  className="wf-dialog relative z-10 w-full max-w-lg rounded-2xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-dialog)] p-5 shadow-[var(--wf-shadow-overlay)]"
                >
                <h3 id="alecaframe-confirm-title" className="font-semibold text-[color:var(--wf-text-strong)]">Confirm AlecaFrame import</h3>
                <p id="alecaframe-confirm-description" className="mt-1 text-sm text-[color:var(--wf-text-muted)]">
                  Apply {plannedChanges.toLocaleString()} reviewed changes using “{mode}”. Goals and saved builds remain unchanged.
                  {importProgression ? " Recognized mastery, missions, challenges, intrinsics, quest completions and syndicate progression may also update." : " Account progression remains unchanged."}
                  {foundrySection ? " " + foundryChangeLabel : " This file has no Foundry section; your In Foundry counts will be kept."}
                  {emptyWeeklyImportWouldClearSavedProgress
                    ? " No new Weekly Personal Rewards records were found; your previously saved weekly progress will be kept."
                    : preview.weeklyGuildVaultBonusInfo !== undefined
                    ? " Personal Weekly Rewards data will be stored separately from owned item counts."
                    : " The existing Personal Weekly Rewards snapshot will be kept because this file has no such section."}
                  {preview.unresolvedRecords.length > 0
                    ? " " + preview.unresolvedRecords.length.toLocaleString() + " unresolved identities will be saved in the local report and excluded from canonical counts."
                    : ""}
                </p>
                <label className="mt-3 flex items-start gap-2 text-sm text-[color:var(--wf-text-strong)]">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={downloadBackupBeforeImport}
                    onChange={(event) => setDownloadBackupBeforeImport(event.currentTarget.checked)}
                  />
                  <span>Download a Progress Pack backup before importing</span>
                </label>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button ref={confirmCancelRef} type="button" onClick={() => setConfirmOpen(false)}
                    className="wf-touch-target min-h-11 rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)]">
                    Cancel
                  </button>
                  <button type="button" onClick={applyImport}
                    className="wf-touch-target min-h-11 rounded-lg bg-[color:var(--wf-accent-primary)] px-4 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)]">
                    {downloadBackupBeforeImport ? "Download backup and import" : "Import without backup"}
                  </button>
                </div>
                </section>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </WorkspacePanel>
  );
}

function sectionKey(section: string, index: number, order: number): string {
  return section + ":" + index + ":" + order;
}
