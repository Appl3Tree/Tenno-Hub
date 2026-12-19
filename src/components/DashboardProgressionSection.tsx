import { useEffect, useMemo } from "react";
import ProgressionNextStepsPanel from "./ProgressionNextStepsPanel";
import { useTrackerStore } from "../store/store";
import { useShallow } from "zustand/react/shallow";
import { buildProgressionPlan, type ProgressionStep } from "../domain/logic/plannerEngine";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { WorkspaceAction } from "./workspace/WorkspaceChrome";

const EMPTY_COMPLETED: Record<string, boolean> = {};
const EMPTY_SYNDICATES: never[] = [];
const EMPTY_NODE_COMPLETED: Record<string, boolean> = {};
const EMPTY_INVENTORY_COUNTS: Record<string, number> = {};
const EMPTY_INTRINSICS: Record<string, number> = {};

export default function DashboardProgressionSection({
    onNavigate,
    onStepCountChange,
}: {
    onNavigate: (page: "requirements" | "build_planner") => void;
    onStepCountChange?: (count: number) => void;
}) {
    const { completedMap, syndicates, masteryRank, nodeCompletedMap, inventoryCounts, railjackIntrinsics } = useTrackerStore(
        useShallow((s) => ({
            completedMap: s.state.prereqs?.completed ?? EMPTY_COMPLETED,
            syndicates: s.state.syndicates ?? EMPTY_SYNDICATES,
            masteryRank: s.state.player?.masteryRank,
            nodeCompletedMap: s.state.missions?.nodeCompleted ?? EMPTY_NODE_COMPLETED,
            inventoryCounts: s.state.inventory.counts ?? EMPTY_INVENTORY_COUNTS,
            railjackIntrinsics: s.state.intrinsics?.railjack ?? EMPTY_INTRINSICS,
        })),
    );
    const mergedMap = useMemo(
        () => deriveCompletedMap(completedMap, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, inventoryCounts),
        [completedMap, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, inventoryCounts],
    );
    const progressionStepCount = useMemo(() => {
        try {
            const syndicateRankById = Object.fromEntries(syndicates.map((syndicate) => [syndicate.id, syndicate.rank]));
            return (buildProgressionPlan(mergedMap, { masteryRank, nodeCompletedMap, inventoryCounts, railjackIntrinsics, syndicateRankById }).steps ?? [])
                .filter((step: ProgressionStep) => step.id !== "planner_error_no_steps").length;
        } catch {
            return 0;
        }
    }, [inventoryCounts, masteryRank, mergedMap, nodeCompletedMap, syndicates, railjackIntrinsics]);
    const hasProgressionSteps = progressionStepCount > 0;

    useEffect(() => {
        onStepCountChange?.(progressionStepCount);
    }, [onStepCountChange, progressionStepCount]);

    return (
        <div className="min-w-0">
            <div className="mb-5 flex items-end justify-between gap-4 border-b border-[color:var(--wf-border-subtle)] pb-4">
                <div>
                    <div className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Progression Focus</div>
                    <div className="mt-1 text-2xl font-semibold tracking-tight text-[color:var(--wf-text-strong)]">Recommended next unlocks</div>
                    <div className="mt-1 text-sm text-[color:var(--wf-text-muted)]">Advance the systems that open more of the game instead of chasing scattered side tasks.</div>
                </div>
            </div>
            {hasProgressionSteps ? (
                <ProgressionNextStepsPanel embedded />
            ) : (
                <div className="flex min-h-[280px] flex-col justify-between rounded-[28px] border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 p-6">
                    <div>
                        <div className="text-lg font-semibold text-[color:var(--wf-text-strong)]">No progression blockers right now</div>
                        <div className="mt-2 max-w-xl text-sm leading-6 text-[color:var(--wf-text-muted)]">Your current profile does not have any obvious prerequisite gaps in the planner. This is a good time to farm for goals, clean up backlog tasks, or work through the reset tracker.</div>
                    </div>
                    <div className="mt-6 flex flex-wrap gap-2">
                        <WorkspaceAction onClick={() => onNavigate("requirements")}>Review Farming Targets</WorkspaceAction>
                        <WorkspaceAction onClick={() => onNavigate("build_planner")}>Open Build Planner</WorkspaceAction>
                    </div>
                </div>
            )}
        </div>
    );
}
