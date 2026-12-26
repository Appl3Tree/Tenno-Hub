import { useMemo, useSyncExternalStore } from "react";
import { useEffectivePlayerProgress } from "./useEffectivePlayerProgress";
import { filterWorldStateNodeContent } from "./worldStateVisibility";
import { useFarmingPlannerPreferences } from "./farmingPlannerPreferences";
import {
    getWorldStateSnapshot,
    subscribeWorldState,
    type WorldStateData,
    type WorldStateSnapshot,
} from "./worldStateCache";

export function useWorldStateSnapshot(): WorldStateSnapshot {
    const snapshot = useSyncExternalStore(subscribeWorldState, getWorldStateSnapshot, getWorldStateSnapshot);
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const completed = useEffectivePlayerProgress();
    return useMemo(() => ({
        ...snapshot,
        data: snapshot.data ? filterWorldStateNodeContent(snapshot.data, completed, spoilerProtection) : null,
    }), [snapshot, completed, spoilerProtection]);
}

export function useWorldStateData(): WorldStateData | null {
    return useWorldStateSnapshot().data;
}

type WorldStateClock = {
    getSnapshot: () => number;
    subscribe: (listener: () => void) => () => void;
};

function createWorldStateClock(intervalMs: number): WorldStateClock {
    const listeners = new Set<() => void>();
    let now = Date.now();
    let timer: ReturnType<typeof setInterval>;
    return {
        getSnapshot: () => now,
        subscribe(listener: () => void) {
            if (listeners.size === 0) {
                now = Date.now();
                timer = setInterval(() => {
                    now = Date.now();
                    for (const notify of listeners) notify();
                }, intervalMs);
            }
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
                if (listeners.size === 0) clearInterval(timer);
            };
        },
    };
}

const clocks = new Map<number, WorldStateClock>();

/** Share a timer per cadence without causing network requests. */
export function useWorldStateNow(intervalMs = 1000): number {
    let clock = clocks.get(intervalMs);
    if (!clock) {
        clock = createWorldStateClock(intervalMs);
        clocks.set(intervalMs, clock);
    }
    return useSyncExternalStore(clock.subscribe, clock.getSnapshot, Date.now);
}
