// GoalCard — individual goal expansion card with tree view.
// Extracted from Goals.tsx (Phase 5 decomposition).

import { memo, useState, useCallback } from "react";
import { ItemAcquisitionMethods } from "../../components/acquisition/ItemAcquisitionMethods";
import { createPortal } from "react-dom";
import { useTrackerStore } from "../../store/store";
import { useShallow } from "zustand/react/shallow";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { CARD_STYLE, safeInt } from "./goalsUtils";
import { TreeModal } from "./GoalsModal";
import { getGoalCatalogKind, getOwnedCountForGoal } from "../../domain/goals/catalogGoals";
import type { RequirementPlanNode, RequirementStatus } from "../../domain/logic/sharedRequirementEngine";

function getGoalStatusBadge(status: RequirementStatus): { label: string; className: string } {
    if (status === "complete" || status === "craftable-now") {
        return { label: "Ready", className: "border-emerald-800/60 text-emerald-300" };
    }
    if (status === "progression-locked" || status === "unavailable" || status === "cycle" || status === "work-limit") {
        return { label: "Blocked", className: "border-rose-800/60 text-rose-300" };
    }
    return { label: "Needs materials", className: "border-amber-800/60 text-amber-300" };
}

export const GoalCard = memo(function GoalCard({ goalId, planRoot, previewInactiveGoal }: {
    goalId: string;
    planRoot?: RequirementPlanNode;
    previewInactiveGoal: (goalId: string) => RequirementPlanNode | undefined;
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

    const [inactiveRoot, setInactiveRoot] = useState<RequirementPlanNode>();
    const [isTreeOpen, setIsTreeOpen] = useState(false);
    const [showDetails, setShowDetails] = useState(false);

    const openTree = useCallback(() => {
        if (!d?.catalogId) return;
        if (!planRoot && !d.isActive) setInactiveRoot(previewInactiveGoal(goalId));
        setIsTreeOpen(true);
    }, [d, goalId, planRoot, previewInactiveGoal]);

    if (!d) return null;

    const { catalogId, goalKind, qty, note, isActive } = d;
    const have = planRoot?.owned ?? d.have;
    const name = FULL_CATALOG.recordsById[catalogId]?.displayName ?? "Unknown item";
    const remaining = Math.max(0, qty - have);
    const pct = qty > 0 ? Math.min(100, Math.round((have / qty) * 100)) : 100;
    const done = remaining === 0;
    const nearlyDone = !done && pct >= 90;
    const kindLabel = goalKind === "arcane" ? "Arcane" : goalKind === "mod" ? "Mod" : "Item";

    return (
        <div
            className={[
                "rounded-xl border p-3",
                done ? "border-emerald-800/50 bg-emerald-950/10" :
                nearlyDone ? "border-amber-700/50 bg-amber-950/10" :
                "border-slate-800 bg-slate-950/30",
            ].join(" ")}
            style={CARD_STYLE}
        >
            {/* Row 1: name + active badge + have/need */}
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold break-words">{name}</span>
                    <span className={[
                        "text-[10px] rounded-full border px-1.5 py-0.5 shrink-0",
                        isActive ? "border-emerald-800 text-emerald-300" : "border-slate-700 text-slate-500"
                    ].join(" ")}>
                        {isActive ? "Active" : "Inactive"}
                    </span>
                    <span className="text-[10px] rounded-full border border-slate-700 px-1.5 py-0.5 text-slate-400 shrink-0">
                        {kindLabel}
                    </span>
                </div>
                <div className="shrink-0 flex items-center gap-1.5 text-xs">
                    <span className="text-slate-400">{have.toLocaleString()} / {qty.toLocaleString()}</span>
                    {!done && <span className="text-amber-300 font-semibold">{remaining.toLocaleString()} left</span>}
                    {done && <span className="text-emerald-400 font-semibold">✓ Done</span>}
                </div>
            </div>

            {/* Progress bar */}
            <div className="mt-1.5 h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                    className={["h-full rounded-full transition-[width]",
                        done ? "bg-emerald-500" : nearlyDone ? "bg-amber-500" : "bg-blue-500"
                    ].join(" ")}
                    style={{ width: `${pct}%` }}
                />
            </div>
            {nearlyDone && (
                <div className="mt-1 text-[10px] text-amber-400/80 font-medium">{pct}% — almost done</div>
            )}

            {planRoot && (() => {
                const badge = getGoalStatusBadge(planRoot.status);
                return (
                    <div className="mt-1.5">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] ${badge.className}`}>
                            {badge.label}
                        </span>
                    </div>
                );
            })()}


            {/* Actions row */}
            <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                    className="rounded-md border border-slate-700 bg-slate-950/20 px-2 py-1 text-slate-300 text-xs hover:bg-slate-900/40"
                    onClick={() => toggleGoalActive(goalId)}
                >
                    {isActive ? "Set Inactive" : "Set Active"}
                </button>
                <button
                    className={[
                        "rounded-md border px-2 py-1 text-xs",
                        showDetails
                            ? "border-slate-600 bg-slate-800 text-slate-200"
                            : "border-slate-700 bg-slate-950/20 text-slate-400 hover:bg-slate-900/40"
                    ].join(" ")}
                    onClick={() => setShowDetails((v) => !v)}
                >
                    {showDetails ? "Hide Details" : "Qty / Note / Tree"}
                </button>
                <button
                    className="rounded-md border border-red-900/40 bg-red-950/20 px-2 py-1 text-red-300 text-xs hover:bg-red-950/30"
                    onClick={() => removeGoal(goalId)}
                >
                    Remove
                </button>
            </div>

            {/* Details panel: qty, note, requirements tree */}
            {showDetails && <div className="mt-2"><ItemAcquisitionMethods catalogId={catalogId} defaultExpanded={false} /></div>}
            {showDetails && (
                <div className="mt-3 border-t border-slate-800 pt-3 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-2">
                        <label className="flex flex-col gap-1">
                            <span className="text-xs text-slate-400">Goal Qty</span>
                            <input
                                className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-slate-100 text-sm"
                                type="number"
                                min={1}
                                value={qty}
                                onChange={(e) => setGoalQty(goalId, Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="text-xs text-slate-400">Note</span>
                            <input
                                className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-slate-100 text-sm"
                                value={note}
                                onChange={(e) => setGoalNote(goalId, e.target.value)}
                                placeholder="Optional note"
                            />
                        </label>
                    </div>
                    {goalKind === "item" && (
                        <div className="flex items-center gap-2 flex-wrap">
                            <button
                                className="rounded-lg border border-slate-700 bg-slate-950/40 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-900"
                                onClick={openTree}
                            >
                                Open Requirements Tree
                            </button>
                        </div>
                    )}
                </div>
            )}

            {goalKind === "item" && isTreeOpen && (planRoot ?? inactiveRoot) && createPortal(
                <TreeModal
                    isOpen={true}
                    title={name}
                    subtitle={`Need ${qty.toLocaleString()} · Have ${have.toLocaleString()} · Remaining ${remaining.toLocaleString()}`}
                    onClose={() => setIsTreeOpen(false)}
                    root={(planRoot ?? inactiveRoot)!}
                />,
                document.body
            )}
        </div>
    );
});

