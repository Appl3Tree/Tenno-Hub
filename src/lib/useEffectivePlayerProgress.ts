import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { useTrackerStore } from "../store/store";

export function useEffectivePlayerProgress(): Record<string, boolean> {
    const inputs = useTrackerStore(useShallow(({ state }) => [
        state.prereqs.completed,
        state.syndicates,
        state.player.masteryRank,
        state.missions.nodeCompleted,
        state.intrinsics?.railjack,
        state.inventory.counts,
        state.accountObservations,
        state.missions.steelPathNodeCompleted,
        undefined,
        state.mastery.mastered,
    ] as const));
    return useMemo(() => deriveCompletedMap(...inputs), [inputs]);
}
