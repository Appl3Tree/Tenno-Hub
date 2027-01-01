// GoalCard — individual goal expansion card with tree view.
// Extracted from Goals.tsx (Phase 5 decomposition).

import { Suspense, lazy, memo, useState, useCallback, useMemo } from "react";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { ItemAcquisitionMethods } from "../../components/acquisition/ItemAcquisitionMethods";
import { createPortal } from "react-dom";
import { useTrackerStore } from "../../store/store";
import { useShallow } from "zustand/react/shallow";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { isRecordPlannerEligible } from "../../domain/catalog/acquisitionEligibility";
import { CARD_STYLE, safeInt } from "./goalsUtils";

const LazyCraftingTreeModal = lazy(() =>
    import("./GoalsTreeView").then((m) => ({ default: m.CraftingTreeModal })),
);
import { getGoalCatalogKind, getOwnedCountForGoal } from "../../domain/goals/catalogGoals";
import type { RequirementPlanNode } from "../../domain/logic/sharedRequirementEngine";
import { openSearchDetailFromWorkspace } from "../../domain/search/searchDetailNavigation";
import { getSearchDetailRefForCatalogId } from "../../domain/search/catalogDetailRef";

function getGoalStatusBadge(root: RequirementPlanNode): { label: string; className: string } {
    if (root.status === "complete") {
        return { label: "Ready", className: "border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]" };
    }
    if (root.status === "craftable-now") {
        return {
            label: root.action === "craft" ? "Ready to craft" : "Covered by plan",
            className: "border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
        };
    }
    if (root.status === "pending") {
        return {
            label: root.action === "none" ? "In Foundry" : "Waiting on Foundry",
            className: "border-[color:var(--wf-info)]/50 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
        };
    }
    if (root.status === "progression-locked" || root.status === "unavailable" || root.status === "cycle" || root.status === "work-limit") {
        return { label: "Blocked", className: "border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]" };
    }
    return { label: "Needs materials", className: "border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]" };
}

export const GoalCard = memo(function GoalCard({
    goalId,
    planRoot,
    previewInactiveGoal,
    selected = false,
    onToggleSelected,
}: {
    goalId: string;
    planRoot?: RequirementPlanNode;
    previewInactiveGoal: (goalId: string) => RequirementPlanNode | undefined;
    selected?: boolean;
    onToggleSelected?: (goalId: string, checked: boolean, shiftKey: boolean) => void;
}) {
    const d = useTrackerStore(useShallow((s) => {
        const goals = s.state.goals;
        if (!Array.isArray(goals)) return null;

        const g = goals.find((goal) => String(goal?.id) === goalId);
        if (!g) return null;

        const cid = String(g.catalogId) as CatalogId;
        const have = getOwnedCountForGoal(g, s.state.inventory);
        const qty = Math.max(1, safeInt(g.qty ?? 1, 1));
        const goalKind = getGoalCatalogKind(g);

        return {
            catalogId: cid,
            goalKind,
            qty,
            note: String(g.note ?? ""),
            isActive: g.isActive !== false,
            have,
        };
    }));

    const toggleGoalActive = useTrackerStore((s) => s.toggleGoalActive);
    const removeGoal = useTrackerStore((s) => s.removeGoal);
    const setGoalQty = useTrackerStore((s) => s.setGoalQty);
    const setGoalNote = useTrackerStore((s) => s.setGoalNote);

    const [isTreeOpen, setIsTreeOpen] = useState(false);
    const [showDetails, setShowDetails] = useState(false);
    const closeTree = useCallback(() => setIsTreeOpen(false), []);
    const isInactiveItem = d?.isActive === false && d.goalKind === "item";
    const inactiveRoot = useMemo(() => isTreeOpen && isInactiveItem ? previewInactiveGoal(goalId) : undefined,
        [isTreeOpen, isInactiveItem, goalId, previewInactiveGoal]);

    if (!d) return null;

    const { catalogId, goalKind, qty, note, isActive } = d;
    const have = planRoot?.owned ?? d.have;
    const pending = planRoot?.pending ?? 0;
    const record = FULL_CATALOG.recordsById[catalogId];
    const name = record?.displayName ?? "Unknown item";
    const remaining = Math.max(0, qty - have);
    // A planned recipe is not a batch the player has started in-game.
    const remainingToGet = Math.max(0, remaining - pending);
    const pct = qty > 0 ? Math.min(100, Math.round((have / qty) * 100)) : 100;
    const done = remaining === 0;
    const coveredByFoundry = !done && remainingToGet === 0;
    const nearlyDone = !done && !coveredByFoundry && pct >= 90;
    const kindLabel = goalKind === "arcane" ? "Arcane" : goalKind === "mod" ? "Mod" : "Item";
    const detailRef = getSearchDetailRefForCatalogId(catalogId);
    const canOpenTree = goalKind === "item" && (isActive ? Boolean(planRoot) : isRecordPlannerEligible(catalogId));
    const treeRoot = isActive ? planRoot : inactiveRoot;

    return (
        <div
            data-goal-card-id={goalId}
            className={[
                "flex flex-col justify-between rounded-2xl border p-3.5 transition-colors",
                selected ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]" :
                done ? "border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)]" :
                coveredByFoundry ? "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)]" :
                nearlyDone ? "border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)]" :
                "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
            ].join(" ")}
            style={CARD_STYLE}
        >
            <div>
            {/* Row 1: name + active badge + have/need */}
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="flex-1 min-w-0 flex items-start gap-2">
                    {onToggleSelected && (
                        <label className="-ml-1.5 -mt-1.5 inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg sm:min-h-8 sm:min-w-8 sm:-ml-1 sm:-mt-0.5">
                            <input
                                type="checkbox"
                                checked={selected}
                                aria-label={`Select goal ${name}`}
                                onClick={(event) => {
                                    onToggleSelected(goalId, event.currentTarget.checked, event.shiftKey);
                                }}
                                onChange={() => {
                                    // Handled in onClick so shiftKey is available for range selection.
                                }}
                                className="h-4 w-4 cursor-pointer accent-[color:var(--wf-accent-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
                            />
                        </label>
                    )}
                    <CatalogThumb
                        catalogId={String(catalogId)}
                        entityKind={goalKind}
                        name={name}
                        size="sm"
                        className="mt-0.5 shrink-0"
                    />
                    <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
                    {detailRef ? (
                        <button
                            type="button"
                            onClick={() => openSearchDetailFromWorkspace(detailRef)}
                            className="text-left text-sm font-semibold break-words text-[color:var(--wf-accent-text)] hover:underline"
                        >
                            {name}
                        </button>
                    ) : (
                        <span className="text-sm font-semibold break-words text-[color:var(--wf-text-strong)]">{name}</span>
                    )}
                    <span className={[
                        "text-[10px] rounded-full border px-1.5 py-0.5 shrink-0",
                        isActive ? "border-[color:var(--wf-success)]/60 text-[color:var(--wf-success)]" : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-dim)]"
                    ].join(" ")}>
                        {isActive ? "Active" : "Inactive"}
                    </span>
                    <span className="text-[10px] rounded-full border border-[color:var(--wf-border-subtle)] px-1.5 py-0.5 text-[color:var(--wf-text-muted)] shrink-0">
                        {kindLabel}
                    </span>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-[color:var(--wf-text-muted)]">{have.toLocaleString()} / {qty.toLocaleString()}</span>
                    {pending > 0 && (
                        <span className="text-[color:var(--wf-info)] font-medium">{pending.toLocaleString()} in Foundry</span>
                    )}
                    {!done && remainingToGet > 0 && (
                        <span className="text-[color:var(--wf-warning)] font-semibold">{remainingToGet.toLocaleString()} left</span>
                    )}
                    {coveredByFoundry && (
                        <span className="text-[color:var(--wf-info)] font-semibold">Claim when ready</span>
                    )}
                    {done && <span className="text-[color:var(--wf-success)] font-semibold">✓ Done</span>}
                </div>
            </div>

            {/* Progress bar */}
            <div className="mt-1.5 h-1 w-full rounded-full bg-[color:var(--wf-progress-track)] overflow-hidden">
                <div
                    className={["h-full rounded-full transition-[width]",
                        done ? "bg-[color:var(--wf-success)]" : nearlyDone ? "bg-[color:var(--wf-warning)]" : "bg-[color:var(--wf-progress-fill)]"
                    ].join(" ")}
                    style={{ width: `${pct}%` }}
                />
            </div>
            {nearlyDone && (
                <div className="mt-1 text-[10px] text-[color:var(--wf-warning)] font-medium">{pct}% — almost done</div>
            )}

            {planRoot && (() => {
                const badge = getGoalStatusBadge(planRoot);
                return (
                    <div className="mt-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] ${badge.className}`}>
                            {badge.label}
                        </span>
                    </div>
                );
            })()}


            </div>

            {/* Actions row */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <div className="flex min-h-10 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]">
                    <button
                        type="button"
                        className="min-h-10 min-w-10 rounded-l-lg text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        aria-label={`Decrease ${name} goal quantity`}
                        onClick={() => setGoalQty(goalId, Math.max(1, qty - 1))}
                    >−</button>
                    <span className="min-w-8 px-1 text-center font-mono text-xs tabular-nums text-[color:var(--wf-text-strong)]">{qty}</span>
                    <button
                        type="button"
                        className="min-h-10 min-w-10 rounded-r-lg text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        aria-label={`Increase ${name} goal quantity`}
                        onClick={() => setGoalQty(goalId, qty + 1)}
                    >+</button>
                </div>
                {canOpenTree && (
                    <button
                        type="button"
                        className="min-h-10 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:brightness-105"
                        onClick={() => setIsTreeOpen(true)}
                    >
                        Crafting Tree
                    </button>
                )}
                <button
                    type="button"
                    className="min-h-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2.5 py-1.5 text-[color:var(--wf-text)] text-xs hover:bg-[color:var(--wf-hover)]"
                    onClick={() => toggleGoalActive(goalId)}
                >
                    {isActive ? "Set Inactive" : "Set Active"}
                </button>
                <button
                    type="button"
                    className={[
                        "min-h-10 rounded-lg border px-2.5 py-1.5 text-xs",
                        showDetails
                            ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]"
                    ].join(" ")}
                    onClick={() => setShowDetails((v) => !v)}
                >
                    {showDetails ? "Hide Details" : "Edit / Routes"}
                </button>
                <button
                    type="button"
                    className="min-h-10 rounded-lg border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] px-2.5 py-1.5 text-[color:var(--wf-danger)] text-xs hover:brightness-110"
                    onClick={() => removeGoal(goalId)}
                >
                    Remove
                </button>
            </div>

            {/* Details panel: qty, note, acquisition routes */}
            {showDetails && (
                <div className="mt-3 border-t border-[color:var(--wf-border-subtle)] pt-3 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-2">
                        <label className="flex flex-col gap-1">
                            <span className="text-xs text-[color:var(--wf-text-muted)]">Goal Qty</span>
                            <input
                                className="min-h-10 w-full rounded-lg bg-[color:var(--wf-surface-input)] border border-[color:var(--wf-border-input)] px-2.5 py-1.5 text-[color:var(--wf-text-strong)] text-sm"
                                type="number"
                                min={1}
                                value={qty}
                                onChange={(e) => setGoalQty(goalId, Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="text-xs text-[color:var(--wf-text-muted)]">Note</span>
                            <input
                                className="min-h-10 rounded-lg bg-[color:var(--wf-surface-input)] border border-[color:var(--wf-border-input)] px-2.5 py-1.5 text-[color:var(--wf-text-strong)] text-sm"
                                value={note}
                                onChange={(e) => setGoalNote(goalId, e.target.value)}
                                placeholder="Optional note"
                            />
                        </label>
                    </div>
                    <ItemAcquisitionMethods catalogId={catalogId} defaultExpanded={false} />
                </div>
            )}

            {canOpenTree && isTreeOpen && treeRoot && createPortal(
                <Suspense fallback={null}>
                    <LazyCraftingTreeModal
                        title={name}
                        inactivePreview={!isActive}
                        onClose={closeTree}
                        root={treeRoot}
                    />
                </Suspense>,
                document.body
            )}
        </div>
    );
});

