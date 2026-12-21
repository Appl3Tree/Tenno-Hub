import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTrackerStore } from "../store/store";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { filterWorldStateNodeContent } from "./worldStateVisibility";
import { useFarmingPlannerPreferences } from "./farmingPlannerPreferences";
import {
    getWorldStateSnapshot,
    subscribeWorldState,
    type WorldStateData,
    type WorldStateSnapshot,
} from "./worldStateCache";

const EMPTY_COMPLETIONS: Record<string, boolean> = {};

export function useWorldStateSnapshot(): WorldStateSnapshot {
    const snapshot = useSyncExternalStore(subscribeWorldState, getWorldStateSnapshot, getWorldStateSnapshot);
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const prereqs = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_COMPLETIONS);
    const nodes = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_COMPLETIONS);
    const completed = useMemo(() => deriveCompletedMap(prereqs, [], null, nodes), [prereqs, nodes]);
    return useMemo(() => ({
        ...snapshot,
        data: snapshot.data ? filterWorldStateNodeContent(snapshot.data, completed, spoilerProtection) : null,
    }), [snapshot, completed, spoilerProtection]);
}

export function useWorldStateData(): WorldStateData | null {
    return useWorldStateSnapshot().data;
}

/** Local clock for expiry-aware World State selectors; it does not trigger network requests. */
export function useWorldStateNow(intervalMs = 1000): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), intervalMs);
        return () => clearInterval(timer);
    }, [intervalMs]);
    return now;
}
