import { useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
    assignArcaneUnknownToRank,
    computeArcaneInventorySummary,
    stepArcaneRankCount,
    stepArcaneUnknownCount,
    type ExactArcaneInventoryState,
} from "../domain/logic/arcaneInventory";
import { useAccessibleDialog } from "../ui/hooks/useAccessibleDialog";

export interface ArcaneRankInventoryEditorProps {
    arcaneName: string;
    maxRank: number;
    rankCounts: Record<string, number>;
    unknownCount: number;
    onChange: (rankCounts: Record<string, number>, unknownCount: number) => void;
    mode?: "inline" | "popover";
    buttonLabel?: string;
    ariaLabel?: string;
    className?: string;
    disabled?: boolean;
}

const STEP_BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-sm font-semibold enabled:hover:bg-[color:var(--wf-hover)] disabled:opacity-40";

type RankFieldsProps = Pick<ArcaneRankInventoryEditorProps, "arcaneName" | "maxRank" | "onChange" | "disabled"> & {
    inventory: ExactArcaneInventoryState;
};

function ArcaneRankFields({ arcaneName, maxRank, onChange, disabled, inventory }: RankFieldsProps) {
    const { rankCounts, unknownCount, totalCopies, knownR0Equivalent, minimumR0Equivalent } = inventory;

    function step(rank: number | null, delta: 1 | -1) {
        const next = rank === null
            ? stepArcaneUnknownCount(rankCounts, unknownCount, delta)
            : stepArcaneRankCount(rankCounts, unknownCount, rank, delta);
        onChange(next.rankCounts, next.unknownCount);
    }

    function assign(rank: number) {
        const next = assignArcaneUnknownToRank(rankCounts, unknownCount, rank);
        onChange(next.rankCounts, next.unknownCount);
    }

    const row = (rank: number | null) => {
        const label = rank === null ? "Unknown rank" : `R${rank}`;
        const copy = `${rank === null ? "unknown-rank" : label} copy of ${arcaneName}`;
        const count = rank === null ? unknownCount : rankCounts[rank] ?? 0;
        return (
            <div key={label} className="flex flex-wrap items-center justify-between gap-1 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-1.5">
                <span className="text-xs font-semibold">{label}</span>
                <div className="flex items-center gap-1">
                    <button type="button" className={STEP_BUTTON} aria-label={`Remove one ${copy}`} disabled={disabled || count === 0} onClick={() => step(rank, -1)}>−</button>
                    <span
                        className="min-w-5 text-center font-mono text-xs tabular-nums"
                        data-arcane-rank-count={rank ?? undefined}
                        data-arcane-unknown-count={rank === null ? "" : undefined}
                    >{count.toLocaleString()}</span>
                    <button type="button" className={STEP_BUTTON} aria-label={`Add one ${copy}`} disabled={disabled} onClick={() => step(rank, 1)}>+</button>
                    {rank !== null && unknownCount > 0 && (
                        <button
                            type="button"
                            className={STEP_BUTTON}
                            aria-label={`Assign one unknown-rank copy of ${arcaneName} to ${label}`}
                            title={`Assign one unknown-rank copy to ${label}`}
                            disabled={disabled}
                            onClick={() => assign(rank)}
                        >↥</button>
                    )}
                </div>
            </div>
        );
    };

    return (
        <div className="min-w-0 space-y-2 text-[color:var(--wf-text-strong)]">
            <p className="text-xs text-[color:var(--wf-text-muted)]">R0 means unranked. Use ↥ to move a copy whose rank was not recorded into a known rank.</p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-1.5">
                {Array.from({ length: Math.floor(maxRank) + 1 }, (_, rank) => row(rank))}
                {row(null)}
            </div>
            <div role="status" className="flex flex-wrap justify-between gap-2 border-t border-[color:var(--wf-border-subtle)] pt-2 text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                <span data-arcane-total-copies>Total owned: {totalCopies.toLocaleString()}</span>
                <span data-arcane-r0-equivalent>{unknownCount > 0 ? `≥${minimumR0Equivalent.toLocaleString()}` : knownR0Equivalent.toLocaleString()} R0 eq.</span>
            </div>
        </div>
    );
}

export default function ArcaneRankInventoryEditor({
    arcaneName,
    maxRank,
    rankCounts,
    unknownCount,
    onChange,
    mode = "popover",
    buttonLabel = "Copies by rank",
    ariaLabel,
    className = "",
    disabled = false,
}: ArcaneRankInventoryEditorProps) {
    const [expanded, setExpanded] = useState(false);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const dialogRef = useRef<HTMLElement | null>(null);
    const closeRef = useRef<HTMLButtonElement | null>(null);
    const titleId = useId();
    const dialogId = useId();
    const modalOpen = mode === "popover" && expanded;
    const close = () => setExpanded(false);
    const inventory = useMemo(() => computeArcaneInventorySummary(rankCounts, unknownCount), [rankCounts, unknownCount]);

    // Use the shared dialog stack and keep the compact row editor outside its virtual scrollport.
    useAccessibleDialog({ isOpen: modalOpen, dialogRef, onClose: close, initialFocusRef: closeRef, returnFocusRef: triggerRef });

    const title = `Exact Arcane rank quantities for ${arcaneName}`;
    const fields = mode === "inline" || modalOpen
        ? <ArcaneRankFields arcaneName={arcaneName} maxRank={maxRank} onChange={onChange} disabled={disabled} inventory={inventory} />
        : null;
    if (mode === "inline") {
        return (
            <section aria-label={title} className={`rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2 sm:p-3 ${className}`}>
                {fields}
            </section>
        );
    }

    return (
        <div className={className} onClick={(event) => event.stopPropagation()}>
            <button
                ref={triggerRef}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={modalOpen}
                aria-controls={modalOpen ? dialogId : undefined}
                aria-label={ariaLabel ?? `Edit exact owned rank copies for ${arcaneName}`}
                disabled={disabled}
                onClick={() => setExpanded(true)}
                className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2 text-xs font-semibold tabular-nums enabled:hover:bg-[color:var(--wf-hover)] disabled:opacity-40"
            >{buttonLabel} · {inventory.totalCopies.toLocaleString()}</button>
            {modalOpen && createPortal(
                <div className="wf-dialog-frame fixed inset-0 z-[80] flex min-w-0 items-center justify-center">
                    <div className="wf-modal-backdrop absolute inset-0 backdrop-blur-sm" aria-hidden="true" onClick={close} />
                    <section
                        ref={dialogRef}
                        id={dialogId}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby={titleId}
                        className="wf-dialog relative flex max-h-full w-full min-w-0 max-w-lg flex-col rounded-2xl border focus:outline-none"
                    >
                        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] p-2 sm:p-3">
                            <h2 id={titleId} className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{title}</h2>
                            <button ref={closeRef} type="button" className={`${STEP_BUTTON} shrink-0`} onClick={close} aria-label={`Close rank editor for ${arcaneName}`}>×</button>
                        </div>
                        <div className="min-h-0 overflow-y-auto overscroll-contain p-2 sm:p-3">{fields}</div>
                    </section>
                </div>,
                document.body,
            )}
        </div>
    );
}
