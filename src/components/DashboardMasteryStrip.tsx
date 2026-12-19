import { useMemo } from "react";
import { WorkspaceAction, WorkspacePanel } from "./workspace/WorkspaceChrome";
import { computeMasteryPlannerSummary } from "../domain/logic/masteryPlanner";
import { formatMasteryRankLabel } from "../domain/logic/masteryEngine";
import { useTrackerStore } from "../store/store";

export default function DashboardMasteryStrip({ onOpenMastery }: { onOpenMastery: () => void }) {
    const state = useTrackerStore((store) => store.state);
    const summary = useMemo(() => computeMasteryPlannerSummary(state), [state]);
    const mastery = summary.mastery;
    return (
        <WorkspacePanel className="px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-4">
                <div className="min-w-[90px]">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">Mastery</div>
                    <div className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)]">{formatMasteryRankLabel(mastery.effectiveMr)}</div>
                </div>
                <div className="min-w-[180px] flex-1">
                    <div className="flex justify-between text-xs text-[color:var(--wf-text-muted)]"><span>{mastery.isMaxRank ? "Legendary cap reached" : `${mastery.xpRemainingToNextRank.toLocaleString()} XP to next rank`}</span><span>{Math.round(mastery.progressFraction * 100)}%</span></div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)]"><div className="h-full rounded-full bg-[color:var(--wf-accent-primary)]" style={{ width: `${Math.round(mastery.progressFraction * 100)}%` }} /></div>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[color:var(--wf-text-muted)]"><span><strong className="text-[color:var(--wf-text-strong)]">{summary.levelUpNow.length}</strong> ready to level</span><span><strong className="text-[color:var(--wf-text-strong)]">{summary.craftRightNow.length}</strong> craftable now</span><span><strong className="text-[color:var(--wf-text-strong)]">{summary.almostReady.length}</strong> almost ready</span></div>
                <WorkspaceAction onClick={onOpenMastery}>Open Mastery Planner</WorkspaceAction>
            </div>
        </WorkspacePanel>
    );
}
