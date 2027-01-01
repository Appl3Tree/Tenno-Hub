import { useId, useState } from "react";
import {
  MAX_DUCAT_PER_PLAT_THRESHOLD,
  parseDucatThreshold,
  type DucatViewMode,
  type InventoryDucatSummary,
} from "../../domain/logic/ducatValue";
import { formatPlatPrice } from "../../lib/warframeMarket";
import { WorkspaceAction, WorkspacePillButton } from "../../components/workspace/WorkspaceChrome";

const FOCUS_RING = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]";

// eslint-disable-next-line react-refresh/only-export-components
export const DUCAT_VIEW_LABELS: Record<DucatViewMode, string> = {
  all: "All",
  ducats: "Convert to Ducats",
  sell: "Sell for Plat",
  keep: "Keep",
  review: "Review",
};

const DUCAT_VIEW_ORDER: readonly DucatViewMode[] = ["all", "ducats", "sell", "keep", "review"];

export interface InventoryDucatControlsProps {
  threshold: number;
  onThresholdChange: (value: number) => void;
  viewMode: DucatViewMode;
  onViewModeChange: (value: DucatViewMode) => void;
  summary: InventoryDucatSummary;
  refreshing: boolean;
  onRefresh: () => void;
  priceStatus: string;
}

function formatCopiesAndParts(copies: number, parts: number): string {
  const copyUnit = copies === 1 ? "copy" : "copies";
  const partUnit = parts === 1 ? "part" : "parts";
  return `${copies.toLocaleString()} ${copyUnit} · ${parts.toLocaleString()} ${partUnit}`;
}

export function InventoryDucatControls({
  threshold,
  onThresholdChange,
  viewMode,
  onViewModeChange,
  summary,
  refreshing,
  onRefresh,
  priceStatus,
}: InventoryDucatControlsProps) {
  const cutoffId = useId();
  const ruleHintId = useId();
  const [draftState, setDraftState] = useState<{ threshold: number; text: string }>(() => ({
    threshold,
    text: String(threshold),
  }));
  const draft = draftState.threshold === threshold ? draftState.text : String(threshold);

  const viewCounts: Record<DucatViewMode, number> = {
    all: summary.totalParts,
    ducats: summary.convertParts,
    sell: summary.sellParts,
    keep: summary.keepParts,
    review: summary.reviewParts,
  };

  function handleDraftChange(next: string) {
    const parsed = parseDucatThreshold(next);
    if (parsed !== null) {
      setDraftState({ threshold: parsed, text: next });
      onThresholdChange(parsed);
    } else {
      setDraftState({ threshold, text: next });
    }
  }

  function handleDraftBlur() {
    const parsed = parseDucatThreshold(draft);
    if (parsed === null) {
      setDraftState({ threshold, text: String(threshold) });
      return;
    }
    if (parsed !== threshold) {
      onThresholdChange(parsed);
    }
    setDraftState({ threshold: parsed, text: String(parsed) });
  }

  const keepHint = summary.checkingParts > 0
    ? `${summary.keepParts.toLocaleString()} ${summary.keepParts === 1 ? "part" : "parts"} (${summary.checkingParts.toLocaleString()} checking…)`
    : `${summary.keepParts.toLocaleString()} ${summary.keepParts === 1 ? "part" : "parts"} reserved`;

  return (
    <section
      aria-label="Ducats vs Platinum controls"
      className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 sm:px-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <label
            htmlFor={cutoffId}
            className="text-xs font-semibold text-[color:var(--wf-text-strong)]"
          >
            Ducats per Platinum cutoff
          </label>
          <div className="inline-flex items-center gap-1">
            <input
              id={cutoffId}
              type="text"
              inputMode="decimal"
              aria-describedby={ruleHintId}
              value={draft}
              onChange={(event) => handleDraftChange(event.target.value)}
              onBlur={handleDraftBlur}
              placeholder="7"
              className={`min-h-11 w-20 rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1 font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)] sm:min-h-8 ${FOCUS_RING}`}
              title={`Enter a value from 0 to ${MAX_DUCAT_PER_PLAT_THRESHOLD.toLocaleString()}`}
            />
            <span className="text-xs font-medium text-[color:var(--wf-text-muted)]">D/p</span>
          </div>
          <p id={ruleHintId} className="text-[11px] leading-snug text-[color:var(--wf-text-muted)]">
            <span className="font-semibold text-[color:var(--wf-warning)]">&gt; {threshold} D/p</span> → Ducats ·{" "}
            <span className="font-semibold text-[color:var(--wf-success)]">≤ {threshold} D/p</span> → Sell{" "}
            <span title="Compared on the unrounded ratio (displayed up to 2 decimals). Advisory Warframe.Market estimates per copy — not confirmed sale prices. Active goal and syndicate rank-up reservations are kept; stale (>7d) or missing quotes go to Review.">
              (unrounded WFM estimate/copy; goals kept; stale/missing → Review)
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span role="status" className="text-[11px] text-[color:var(--wf-text-muted)]">
            {priceStatus}
          </span>
          <WorkspaceAction
            onClick={onRefresh}
            disabled={refreshing}
            className="min-h-11 px-2.5 py-1 text-xs sm:min-h-8"
          >
            {refreshing ? "Refreshing…" : "Refresh prices"}
          </WorkspaceAction>
        </div>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-1.5 lg:grid-cols-4">
        <div className="min-w-0 rounded-xl border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-surface-1)] px-2.5 py-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">Convert to Ducats</span>
            <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-warning)]">
              {summary.convertDucats.toLocaleString()}D
            </span>
          </div>
          <div className="text-[11px] text-[color:var(--wf-text-muted)]">
            {formatCopiesAndParts(summary.convertCopies, summary.convertParts)}
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-[color:var(--wf-success)]/35 bg-[color:var(--wf-surface-1)] px-2.5 py-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">Sell for Plat (est.)</span>
            <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-success)]">
              ~{formatPlatPrice(summary.sellPlat)}
            </span>
          </div>
          <div className="text-[11px] text-[color:var(--wf-text-muted)]">
            {formatCopiesAndParts(summary.sellCopies, summary.sellParts)}
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-[color:var(--wf-info)]/35 bg-[color:var(--wf-surface-1)] px-2.5 py-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">Keep (Reserved)</span>
            <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-info)]">
              {summary.keepCopies.toLocaleString()} {summary.keepCopies === 1 ? "copy" : "copies"}
            </span>
          </div>
          <div className="text-[11px] text-[color:var(--wf-text-muted)]">
            {keepHint}
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">Review</span>
            <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
              {summary.reviewCopies.toLocaleString()} {summary.reviewCopies === 1 ? "copy" : "copies"}
            </span>
          </div>
          <div className="text-[11px] text-[color:var(--wf-text-muted)]">
            {summary.reviewParts.toLocaleString()} {summary.reviewParts === 1 ? "part" : "parts"} · stale/missing
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by recommendation">
        {DUCAT_VIEW_ORDER.map((mode) => (
          <WorkspacePillButton
            key={mode}
            label={`${DUCAT_VIEW_LABELS[mode]} (${viewCounts[mode].toLocaleString()})`}
            active={viewMode === mode}
            onClick={() => onViewModeChange(mode)}
            className="min-h-11 text-xs sm:min-h-7"
          />
        ))}
      </div>
    </section>
  );
}
