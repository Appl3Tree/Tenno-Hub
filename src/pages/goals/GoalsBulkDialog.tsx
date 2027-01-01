import { useId, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { WorkspaceAction } from "../../components/workspace/WorkspaceChrome";
import type { UserGoalV1 } from "../../domain/models/userState";
import { useTrackerStore } from "../../store/store";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";
import {
    GOAL_BULK_OPERATION_LABELS,
    GOAL_BULK_SCOPE_LABELS,
    applyGoalsBulkPreview,
    buildGoalsBulkPreview,
    type GoalBulkOperation,
    type GoalBulkScope,
    type GoalsBulkPreview,
    type GoalsBulkSelection,
    type GoalsBulkUndo,
} from "./goalsBulk";

const FOCUS_RING = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]";
const SAMPLE_LIMIT = 8;

export interface GoalsBulkDialogProps {
    selection: GoalsBulkSelection;
    initialScope: GoalBulkScope;
    initialOperation: GoalBulkOperation;
    returnFocusRef: RefObject<HTMLButtonElement | null>;
    onCancel: () => void;
    onExecute?: (preview: GoalsBulkPreview) => GoalsBulkUndo | null;
    onApply: (undo: GoalsBulkUndo) => void;
}

export function GoalsBulkDialog({
    selection,
    initialScope,
    initialOperation,
    returnFocusRef,
    onCancel,
    onExecute = applyGoalsBulkPreview,
    onApply,
}: GoalsBulkDialogProps) {
    const titleId = useId();
    const descId = useId();
    const dialogRef = useRef<HTMLDivElement>(null);
    const cancelRef = useRef<HTMLButtonElement>(null);
    const [snapshotGoals] = useState<readonly UserGoalV1[]>(() => useTrackerStore.getState().state.goals);
    const [scope, setScope] = useState<GoalBulkScope>(initialScope);
    const [operation, setOperation] = useState<GoalBulkOperation>(initialOperation);
    const [qtyDraft, setQtyDraft] = useState("1");
    const [stale, setStale] = useState(false);

    const parsedQty = /^[1-9]\d*$/.test(qtyDraft.trim()) && Number.isSafeInteger(Number(qtyDraft.trim()))
        ? Number(qtyDraft.trim())
        : null;

    const preview = useMemo(
        () => buildGoalsBulkPreview(selection, snapshotGoals, scope, operation, parsedQty),
        [selection, snapshotGoals, scope, operation, parsedQty],
    );

    const scopeCounts = useMemo<Record<GoalBulkScope, number>>(() => {
        let completed = 0;
        let inactive = 0;
        for (const row of selection.allRows) {
            if (row.isDone) completed += 1;
            if (!row.isActive) inactive += 1;
        }
        return {
            selected: selection.selectedIds.size,
            filtered: selection.filteredIds.length,
            completed,
            inactive,
            all: selection.allRows.length,
        };
    }, [selection]);

    useAccessibleDialog({
        isOpen: true,
        onClose: onCancel,
        dialogRef,
        initialFocusRef: cancelRef,
        returnFocusRef,
    });

    const affected = preview.changes.length;
    const isDestructive = operation === "remove";
    const fieldClass = `min-h-11 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-sm text-[color:var(--wf-text-strong)] ${FOCUS_RING}`;

    return createPortal(
        <div className="wf-dialog-frame fixed inset-0 z-[80] flex items-center justify-center p-3">
            <div
                className="absolute inset-0 bg-[color:var(--wf-backdrop)] backdrop-blur-sm"
                aria-hidden="true"
                onClick={onCancel}
            />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={descId}
                tabIndex={-1}
                className="wf-dialog relative max-h-[90dvh] w-full max-w-xl space-y-3 overflow-y-auto rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] p-4 text-sm shadow-[var(--wf-shadow-overlay)] focus:outline-none"
            >
                <h2 id={titleId} className="text-lg font-semibold text-[color:var(--wf-text-strong)]">
                    Review bulk goal changes
                </h2>
                <p id={descId} className="text-[color:var(--wf-text-muted)]">
                    Choose which goals to target and confirm the exact changes. Undo restores your previous goals list while on this page, unless goals change afterward.
                </p>

                <div className="grid gap-2 sm:grid-cols-2">
                    <label className="grid gap-1 text-xs font-medium text-[color:var(--wf-text-muted)]">
                        Goals to target
                        <select
                            className={fieldClass}
                            value={scope}
                            onChange={(event) => setScope(event.target.value as GoalBulkScope)}
                        >
                            {(Object.keys(GOAL_BULK_SCOPE_LABELS) as GoalBulkScope[]).map((key) => (
                                <option key={key} value={key}>
                                    {GOAL_BULK_SCOPE_LABELS[key]} ({scopeCounts[key].toLocaleString()})
                                </option>
                            ))}
                        </select>
                    </label>

                    <label className="grid gap-1 text-xs font-medium text-[color:var(--wf-text-muted)]">
                        Action
                        <select
                            className={fieldClass}
                            value={operation}
                            onChange={(event) => setOperation(event.target.value as GoalBulkOperation)}
                        >
                            {(Object.keys(GOAL_BULK_OPERATION_LABELS) as GoalBulkOperation[]).map((key) => (
                                <option key={key} value={key}>
                                    {GOAL_BULK_OPERATION_LABELS[key]}
                                </option>
                            ))}
                        </select>
                    </label>

                    {operation === "set-qty" && (
                        <label className="grid gap-1 text-xs font-medium text-[color:var(--wf-text-muted)] sm:col-span-2">
                            New target quantity
                            <input
                                className={fieldClass}
                                type="number"
                                min={1}
                                step={1}
                                value={qtyDraft}
                                aria-invalid={parsedQty === null || undefined}
                                onChange={(event) => setQtyDraft(event.target.value)}
                            />
                        </label>
                    )}
                </div>

                <div
                    role="status"
                    className={[
                        "space-y-1 rounded-xl border p-3",
                        isDestructive && affected > 0
                            ? "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)]/50"
                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                    ].join(" ")}
                >
                    <p className="font-semibold text-[color:var(--wf-text-strong)]">
                        {affected.toLocaleString()} of {preview.scopedCount.toLocaleString()} targeted{" "}
                        {preview.scopedCount === 1 ? "goal" : "goals"} will{" "}
                        {operation === "remove" ? "be removed" : "change"}.
                    </p>
                    {affected > 0 && (
                        <p className="text-xs text-[color:var(--wf-text-muted)]">
                            {preview.activeAffectedCount.toLocaleString()} active ·{" "}
                            {(affected - preview.activeAffectedCount).toLocaleString()} inactive ·{" "}
                            {preview.completedAffectedCount.toLocaleString()} already completed
                        </p>
                    )}
                    {operation === "remove" && affected > 0 && (
                        <p className="text-xs text-[color:var(--wf-text-muted)]">
                            {preview.remainingGoalCount.toLocaleString()} personal{" "}
                            {preview.remainingGoalCount === 1 ? "goal" : "goals"} will remain. Stored inventory counts will not change.
                        </p>
                    )}
                    {operation === "set-qty" && parsedQty === null && (
                        <p className="text-xs text-[color:var(--wf-warning)]">Enter a whole number of at least 1.</p>
                    )}
                    {preview.skippedIneligibleCount > 0 && (
                        <p className="text-xs text-[color:var(--wf-warning)]">
                            {preview.skippedIneligibleCount.toLocaleString()} legacy non-eligible{" "}
                            {preview.skippedIneligibleCount === 1 ? "goal is" : "goals are"} skipped for this action.
                        </p>
                    )}
                </div>

                {affected > 0 && (
                    <div>
                        <p className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                            Affected goals{affected > SAMPLE_LIMIT ? " (sample)" : ""}
                        </p>
                        <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs text-[color:var(--wf-text-muted)]">
                            {preview.changes.slice(0, SAMPLE_LIMIT).map((change) => (
                                <li key={change.id} title={change.catalogId}>
                                    <span className="text-[color:var(--wf-text)]">{change.name}</span>
                                    {operation === "set-qty" && parsedQty !== null
                                        ? `: ×${change.beforeQty.toLocaleString()} → ×${parsedQty.toLocaleString()}`
                                        : operation === "activate"
                                            ? " (Inactive → Active)"
                                            : operation === "deactivate"
                                                ? " (Active → Inactive)"
                                                : change.isDone
                                                    ? " (Done)"
                                                    : ""}
                                </li>
                            ))}
                        </ul>
                        {affected > SAMPLE_LIMIT && (
                            <p className="mt-1 text-xs text-[color:var(--wf-text-dim)]">
                                Plus {(affected - SAMPLE_LIMIT).toLocaleString()} more.
                            </p>
                        )}
                    </div>
                )}

                {stale && (
                    <p role="alert" className="text-xs font-medium text-[color:var(--wf-warning)]">
                        Goals or inventory changed while this preview was open. Cancel and reopen to review fresh state.
                    </p>
                )}

                <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <button
                        ref={cancelRef}
                        type="button"
                        onClick={onCancel}
                        className={`min-h-11 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}
                    >
                        Cancel
                    </button>
                    {isDestructive ? (
                        <button
                            type="button"
                            disabled={!affected || stale}
                            onClick={() => {
                                const undo = onExecute(preview);
                                if (undo) onApply(undo);
                                else setStale(true);
                            }}
                            className={`wf-touch-target inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] px-3.5 py-2 text-sm font-semibold text-[color:var(--wf-danger)] transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
                        >
                            Remove {affected.toLocaleString()} {affected === 1 ? "goal" : "goals"}
                        </button>
                    ) : (
                        <WorkspaceAction
                            variant="primary"
                            className="min-h-11 disabled:opacity-50"
                            disabled={!affected || stale}
                            onClick={() => {
                                const undo = onExecute(preview);
                                if (undo) onApply(undo);
                                else setStale(true);
                            }}
                        >
                            Apply changes
                        </WorkspaceAction>
                    )}
                </div>
            </div>
        </div>,
        document.body,
    );
}
