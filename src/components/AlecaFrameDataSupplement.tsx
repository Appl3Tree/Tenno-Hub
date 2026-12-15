import { useEffect, useMemo, useRef, useState } from "react";
import { activateAlecaFrameSupplement, removeAlecaFrameSupplementAndDeactivate } from "../domain/items/alecaFrameLocalRuntime";
import type { AlecaFrameSupplementManifest } from "../domain/items/alecaFrameLocalSupplement";
import { useAlecaFrameLocalSupplement } from "../domain/items/useAlecaFrameLocalSupplement";
import { WorkspaceSection } from "./workspace/WorkspaceChrome";

const MAX_ARCHIVE_BYTES = 32 * 1024 * 1024;

type WorkerResponse =
  | { type: "progress"; stage: string; counts: Record<string, number> }
  | { type: "complete"; manifest: AlecaFrameSupplementManifest }
  | { type: "validated"; itemCount: number; recipeCount: number; routeCount: number; issueCount: number; errorCount: number; issueSummary: Record<string, number> }
  | { type: "error"; message: string };

function stageLabel(stage: string): string {
  const labels: Record<string, string> = {
    "decoder-start": "Starting the local archive decoder",
    "archive-validated": "Checking archive paths and size limits",
    "archive-parsed": "Reading the catalog and crafting records",
    "integrity-audit-start": "Checking item, recipe, and route references",
    "integrity-audit-complete": "Finished the integrity checks",
    "normalization-complete": "Normalized exact item identities and acquisition routes",
    "persisted": "Saved the local supplement in IndexedDB",
    "validation-start": "Reading the saved supplement in a Worker",
  };
  return labels[stage] ?? stage.replace(/[-:]/g, " ");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "Unknown";
  return new Date(value).toLocaleString();
}

export default function AlecaFrameDataSupplement() {
  const fileInput = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const runtime = useAlecaFrameLocalSupplement();
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [storage, setStorage] = useState<{ usage?: number; quota?: number } | null>(null);
  const manifest = runtime.manifest;

  useEffect(() => {
    let mounted = true;
    void navigator.storage?.estimate?.().then((estimate) => {
      if (mounted) setStorage({ usage: estimate.usage, quota: estimate.quota });
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, [runtime.revision]);

  useEffect(() => () => workerRef.current?.terminate(), []);

  const coverageRows = useMemo(() => Object.entries(manifest?.coverageByCategory ?? {})
    .sort(([, left], [, right]) => right.itemCount - left.itemCount)
    .slice(0, 30), [manifest]);
  const sourceAgeDays = manifest?.archiveLastModifiedIso
    ? Math.max(0, Math.floor((Date.now() - Date.parse(manifest.archiveLastModifiedIso)) / 86_400_000))
    : null;

  function startWorker(): Worker {
    workerRef.current?.terminate();
    const worker = new Worker(new URL("../workers/alecaFrameDataset.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    return worker;
  }

  async function importArchive(file: File): Promise<void> {
    setMessage("");
    setError("");
    setStage("Preparing the local file");
    if (!file.name.toLowerCase().endsWith(".7z")) {
      setError("Select the AlecaFrame json.7z archive.");
      return;
    }
    if (file.size === 0 || file.size > MAX_ARCHIVE_BYTES) {
      setError("Select a non-empty .7z archive up to 32 MB.");
      return;
    }
    setBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      const worker = startWorker();
      const result = await new Promise<WorkerResponse>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
          const response = event.data;
          if (response.type === "progress") {
            setStage(stageLabel(response.stage));
            return;
          }
          if (response.type === "error") {
            reject(new Error(response.message));
            return;
          }
          if (response.type === "complete") resolve(response);
        };
        worker.onerror = (event) => reject(new Error(event.message || "The local data Worker stopped unexpectedly."));
        worker.postMessage({ type: "import", bytes, archiveLastModifiedMs: file.lastModified }, [bytes]);
      });
      if (result.type === "complete") {
        await activateAlecaFrameSupplement(true);
        setMessage(`Imported ${result.manifest.itemCount.toLocaleString()} exact item identities, ${result.manifest.recipeCount.toLocaleString()} recipes, and ${result.manifest.routeCount.toLocaleString()} local acquisition routes.`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to process this local AlecaFrame archive.");
    } finally {
      workerRef.current?.terminate();
      workerRef.current = null;
      setBusy(false);
      setStage("");
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function validateDataset(): Promise<void> {
    setMessage("");
    setError("");
    setBusy(true);
    setStage("Starting local data validation");
    const worker = startWorker();
    try {
      const result = await new Promise<WorkerResponse>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
          const response = event.data;
          if (response.type === "progress") {
            setStage(stageLabel(response.stage));
            return;
          }
          if (response.type === "error") {
            reject(new Error(response.message));
            return;
          }
          if (response.type === "validated") resolve(response);
        };
        worker.onerror = (event) => reject(new Error(event.message || "The local validation Worker stopped unexpectedly."));
        worker.postMessage({ type: "validate" });
      });
      if (result.type === "validated") {
        setMessage(result.errorCount === 0
          ? `Validation passed: ${result.itemCount.toLocaleString()} items, ${result.recipeCount.toLocaleString()} recipes, ${result.routeCount.toLocaleString()} routes; ${result.issueCount.toLocaleString()} non-blocking diagnostics.`
          : `Validation found ${result.errorCount.toLocaleString()} blocking issues. The saved dataset remains local and unchanged.`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to validate the saved local dataset.");
    } finally {
      worker.terminate();
      if (workerRef.current === worker) workerRef.current = null;
      setBusy(false);
      setStage("");
    }
  }

  async function removeDataset(): Promise<void> {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      await removeAlecaFrameSupplementAndDeactivate();
      setConfirmRemove(false);
      setMessage("Removed the local AlecaFrame supplement. Your profile inventory and Progress Pack were not changed.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to remove the local AlecaFrame supplement.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceSection title="Local AlecaFrame game data" subtitle="Optional local catalog supplement">
      <div className="space-y-4 text-sm">
        <p className="max-w-4xl text-[color:var(--wf-text-muted)]">
          Import AlecaFrame&apos;s <code>json.7z</code> to add exact item identities, crafting recipes, acquisition routes, and relic rewards to this browser&apos;s catalog. The archive is decoded in a local Worker and is never uploaded; only normalized game data is saved in this browser&apos;s IndexedDB. The separate personal inventory import below remains unchanged.
        </p>
        <p className="text-xs text-[color:var(--wf-text-dim)]">
          Local decoder: <a className="underline" href="https://github.com/use-strict/7z-wasm/tree/v1.2.0" target="_blank" rel="noreferrer">7z-wasm 1.2.0</a> · <a className="underline" href="https://raw.githubusercontent.com/use-strict/7z-wasm/v1.2.0/License.txt" target="_blank" rel="noreferrer">7-Zip LGPL notice</a> · <a className="underline" href="https://raw.githubusercontent.com/use-strict/7z-wasm/v1.2.0/unRarLicense.txt" target="_blank" rel="noreferrer">unRAR restriction</a>
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileInput} type="file" accept=".7z,application/x-7z-compressed" className="sr-only" onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) void importArchive(file);
          }} />
          <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}
            className="rounded-lg bg-[color:var(--wf-accent)] px-4 py-2 font-semibold text-[color:var(--wf-accent-contrast)] disabled:opacity-40">
            {manifest ? "Refresh or replace local data" : "Import json.7z locally"}
          </button>
          <button type="button" disabled={busy || !manifest} onClick={() => void validateDataset()}
            className="rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-2 text-[color:var(--wf-text-strong)] disabled:opacity-40">
            Validate saved data
          </button>
          {manifest ? (
            <button type="button" disabled={busy} onClick={() => setConfirmRemove(true)}
              className="rounded-lg border border-[color:var(--wf-danger)]/60 px-3 py-2 text-[color:var(--wf-danger)] disabled:opacity-40">
              Remove supplement
            </button>
          ) : null}
          {busy ? <span role="status" className="text-xs text-[color:var(--wf-text-muted)]">{stage || "Working locally…"}</span> : null}
        </div>

        {error ? <div role="alert" className="rounded-lg border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-surface-1)] p-3 text-sm text-[color:var(--wf-danger)]">{error}</div> : null}
        {message ? <div role="status" className="rounded-lg border border-[color:var(--wf-accent)]/40 bg-[color:var(--wf-surface-1)] p-3 text-sm text-[color:var(--wf-text-strong)]">{message}</div> : null}

        {confirmRemove ? (
          <div role="dialog" aria-modal="true" aria-labelledby="remove-alecaframe-title" className="rounded-lg border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-surface-1)] p-4">
            <h3 id="remove-alecaframe-title" className="font-semibold text-[color:var(--wf-text-strong)]">Remove the local data supplement?</h3>
            <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">This deletes the normalized AlecaFrame game data from this browser only. It does not change owned inventory or other saved progress.</p>
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={busy} onClick={() => void removeDataset()} className="rounded-lg bg-[color:var(--wf-danger)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">Remove local data</button>
              <button type="button" disabled={busy} onClick={() => setConfirmRemove(false)} className="rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)]">Cancel</button>
            </div>
          </div>
        ) : null}

        {manifest ? (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <section className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
              <h3 className="font-semibold text-[color:var(--wf-text-strong)]">Saved dataset</h3>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-[color:var(--wf-text-muted)]">
                <dt>Imported</dt><dd>{formatDate(manifest.importedAtIso)}</dd>
                <dt>Archive modified</dt><dd>{formatDate(manifest.archiveLastModifiedIso)}{sourceAgeDays !== null ? ` · ${sourceAgeDays} days old` : ""}</dd>
                <dt>Source hash</dt><dd className="break-all font-mono">SHA-256 {manifest.sourceSha256}</dd>
                <dt>Archive size</dt><dd>{formatBytes(manifest.archiveBytes)}</dd>
                <dt>Exact items</dt><dd>{manifest.namedItemCount.toLocaleString()} named / {manifest.itemCount.toLocaleString()}</dd>
                <dt>Crafting recipes</dt><dd>{manifest.recipeCount.toLocaleString()}</dd>
                <dt>Acquisition routes</dt><dd>{manifest.routeCount.toLocaleString()} across {manifest.rewardItemCount.toLocaleString()} exact reward identities</dd>
                <dt>Diagnostics</dt><dd>{manifest.warningCount.toLocaleString()} non-blocking normalization and integrity warnings</dd>
                <dt>Local storage</dt><dd>{storage?.usage !== undefined ? formatBytes(storage.usage) : "Usage unavailable"}{storage?.quota ? ` / ${formatBytes(storage.quota)} browser quota` : ""}</dd>
              </dl>
              <p className="mt-3 text-xs text-[color:var(--wf-text-dim)]">AlecaFrame evidence stays local. Its route availability and prerequisites remain unknown unless a verified source reconciles that exact context.</p>
            </section>

            <section className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
              <h3 className="font-semibold text-[color:var(--wf-text-strong)]">Route coverage by item category</h3>
              <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">Category labels overlap. Counts show named AlecaFrame identities and which have at least one resolved route.</p>
              <div className="mt-2 max-h-64 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-dim)]"><tr><th className="py-1 pr-2">Category</th><th className="py-1 pr-2">Items</th><th className="py-1">Routed</th></tr></thead>
                  <tbody>{coverageRows.map(([category, counts]) => <tr key={category} className="border-t border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-muted)]"><td className="py-1 pr-2">{category}</td><td className="py-1 pr-2">{counts.itemCount.toLocaleString()}</td><td className="py-1">{counts.routedItemCount.toLocaleString()}</td></tr>)}</tbody>
                </table>
              </div>
            </section>

            <details className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 lg:col-span-2">
              <summary className="cursor-pointer font-semibold text-[color:var(--wf-text-strong)]">Source provenance and unresolved records</summary>
              <div className="mt-3 grid gap-4 md:grid-cols-2">
                <div>
                  <h4 className="text-xs font-semibold text-[color:var(--wf-text-strong)]">Archive members used</h4>
                  <ul className="mt-1 max-h-48 overflow-auto text-xs text-[color:var(--wf-text-muted)]">{manifest.sourceDatasets.map((source) => <li key={source.dataset} className="break-all py-0.5">{source.dataset}{source.observedDate ? ` · ${source.observedDate}` : ""}{source.sourceUrl ? ` · ${source.sourceUrl}` : ""}</li>)}</ul>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-[color:var(--wf-text-strong)]">Record diagnostics</h4>
                  <ul className="mt-1 max-h-48 overflow-auto text-xs text-[color:var(--wf-text-muted)]">{Object.entries(manifest.warningSummary).sort(([left], [right]) => left.localeCompare(right)).map(([code, count]) => <li key={code} className="py-0.5">{code}: {count.toLocaleString()}</li>)}</ul>
                  {Object.keys(manifest.warningSummary).length === 0 ? <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">No unresolved or ambiguous records were reported.</p> : null}
                </div>
              </div>
            </details>
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-[color:var(--wf-border-subtle)] p-3 text-xs text-[color:var(--wf-text-dim)]">No supplemental dataset is installed. The public catalog and planner continue to work without this optional local import.</p>
        )}
      </div>
    </WorkspaceSection>
  );
}
