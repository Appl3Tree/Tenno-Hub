import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { useTrackerStore } from "../store/store";
import {
    alertCompletionKey,
    eventCompletionKey,
    getCurrentWorldActivitySummary,
    type CurrentWorldActivitySummary,
    type WorldStateData,
} from "./worldStateCache";
import { getVisibleWorldStateAlerts } from "./worldStateVisibility";
import { useFarmingPlannerPreferences } from "./farmingPlannerPreferences";

const EMPTY_COMPLETIONS: Record<string, boolean> = {};
const EMPTY_IDS: string[] = [];

export interface WorldActivityCompletionIds {
    doneActivityInstances: ReadonlyArray<string>;
    doneEventInstances: ReadonlyArray<string>;
    doneInvasions: ReadonlyArray<string>;
    doneNightwaveChallenges: ReadonlyArray<string>;
}

export interface VisibleWorldActivitySummary extends CurrentWorldActivitySummary {
    remainingAlerts: number;
    remainingEvents: number;
    remainingInvasions: number;
    remainingNightwave: number;
    doneAlertsCount: number;
    doneEventsCount: number;
    doneInvasionsCount: number;
    doneNightwaveCount: number;
    remainingTotal: number;
    doneTotal: number;
}

/** Pure remaining/completed breakdown shared across NotificationBell, Dashboard, and WorldState. */
export function summarizeVisibleWorldActivities(
    summary: CurrentWorldActivitySummary,
    completion: WorldActivityCompletionIds,
): VisibleWorldActivitySummary {
    const doneActivities = new Set(completion.doneActivityInstances);
    const doneEvents = new Set(completion.doneEventInstances);
    const doneInvasions = new Set(completion.doneInvasions);
    const doneNightwave = new Set(completion.doneNightwaveChallenges);

    const doneAlertsCount = summary.alerts.reduce((acc, alert) => {
        const key = alertCompletionKey(alert);
        return acc + (key && doneActivities.has(key) ? 1 : 0);
    }, 0);
    const doneEventsCount = summary.events.reduce((acc, event) => {
        const key = eventCompletionKey(event);
        return acc + (key && doneEvents.has(key) ? 1 : 0);
    }, 0);
    const doneInvasionsCount = summary.invasions.reduce(
        (acc, inv) => acc + (doneInvasions.has(inv.id) ? 1 : 0),
        0,
    );
    const doneNightwaveCount = summary.nightwave.reduce(
        (acc, act) => acc + (doneNightwave.has(act.id) ? 1 : 0),
        0,
    );

    const remainingAlerts = summary.alerts.length - doneAlertsCount;
    const remainingEvents = summary.events.length - doneEventsCount;
    const remainingInvasions = summary.invasions.length - doneInvasionsCount;
    const remainingNightwave = summary.nightwave.length - doneNightwaveCount;
    const total = summary.alerts.length + summary.events.length + summary.invasions.length + summary.nightwave.length;
    const doneTotal = doneAlertsCount + doneEventsCount + doneInvasionsCount + doneNightwaveCount;

    return {
        ...summary,
        total,
        remainingAlerts,
        remainingEvents,
        remainingInvasions,
        remainingNightwave,
        doneAlertsCount,
        doneEventsCount,
        doneInvasionsCount,
        doneNightwaveCount,
        remainingTotal: total - doneTotal,
        doneTotal,
    };
}

/** Keep alert details behind the same prerequisites as their star charts and track remaining vs completed counts. */
export function useVisibleWorldActivitySummary(data: WorldStateData | null, now: number): VisibleWorldActivitySummary {
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const {
        prereqs,
        nodes,
        doneActivityInstances,
        doneEventInstances,
        doneInvasions,
        doneNightwaveChallenges,
    } = useTrackerStore(
        useShallow((s) => ({
            prereqs: s.state.prereqs?.completed ?? EMPTY_COMPLETIONS,
            nodes: s.state.missions?.nodeCompleted ?? EMPTY_COMPLETIONS,
            doneActivityInstances: s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_IDS,
            doneEventInstances: s.state.worldState?.doneEventInstances ?? EMPTY_IDS,
            doneInvasions: s.state.worldState?.doneInvasions ?? EMPTY_IDS,
            doneNightwaveChallenges: s.state.worldState?.doneNightwaveChallenges ?? EMPTY_IDS,
        })),
    );
    const completed = useMemo(() => deriveCompletedMap(prereqs, [], null, nodes), [prereqs, nodes]);
    // Keep list references stable when the Dashboard publishes its enriched data to its parent.
    const visibleSummary = useMemo(() => {
        const summary = getCurrentWorldActivitySummary(data, now);
        const alerts = getVisibleWorldStateAlerts(summary.alerts, completed, spoilerProtection);
        return { ...summary, alerts, total: summary.total - summary.alerts.length + alerts.length };
    }, [completed, data, now, spoilerProtection]);

    return useMemo(
        () =>
            summarizeVisibleWorldActivities(visibleSummary, {
                doneActivityInstances,
                doneEventInstances,
                doneInvasions,
                doneNightwaveChallenges,
            }),
        [
            doneActivityInstances,
            doneEventInstances,
            doneInvasions,
            doneNightwaveChallenges,
            visibleSummary,
        ],
    );
}
