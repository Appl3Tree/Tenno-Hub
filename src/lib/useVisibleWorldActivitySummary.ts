import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import type { WorldStateCategoryKey } from "../domain/models/userState";
import { useTrackerStore } from "../store/store";
import {
    alertCompletionKey,
    eventCompletionKey,
    getCurrentWorldActivitySummary,
    type CurrentWorldActivitySummary,
    type NightwaveAct,
    type ProcessedInvasion,
    type WorldStateAlert,
    type WorldStateData,
    type WsEvent,
} from "./worldStateCache";
import { getVisibleWorldStateAlerts } from "./worldStateVisibility";
import { useFarmingPlannerPreferences } from "./farmingPlannerPreferences";

const EMPTY_COMPLETIONS: Record<string, boolean> = {};
const EMPTY_IDS: string[] = [];
const EMPTY_CATEGORIES: WorldStateCategoryKey[] = [];
const EMPTY_ALERTS: WorldStateAlert[] = [];
const EMPTY_EVENTS: WsEvent[] = [];
const EMPTY_INVASIONS: ProcessedInvasion[] = [];
const EMPTY_NIGHTWAVE: NightwaveAct[] = [];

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

/** Apply user category visibility settings before deriving activity rows and counts. */
export function applyWorldActivityCategoryVisibility(
    summary: CurrentWorldActivitySummary,
    hiddenCategories?: ReadonlyArray<WorldStateCategoryKey>,
): CurrentWorldActivitySummary {
    if (!hiddenCategories || hiddenCategories.length === 0) return summary;
    const hidden = new Set(hiddenCategories);
    const alerts = hidden.has("alerts") ? EMPTY_ALERTS : summary.alerts;
    const events = hidden.has("events") ? EMPTY_EVENTS : summary.events;
    const invasions = hidden.has("invasions") ? EMPTY_INVASIONS : summary.invasions;
    const nightwave = hidden.has("nightwave") ? EMPTY_NIGHTWAVE : summary.nightwave;
    if (
        alerts === summary.alerts
        && events === summary.events
        && invasions === summary.invasions
        && nightwave === summary.nightwave
    ) {
        return summary;
    }
    return {
        alerts,
        events,
        invasions,
        nightwave,
        total: alerts.length + events.length + invasions.length + nightwave.length,
    };
}

/** Pure remaining/completed breakdown shared across NotificationBell, Dashboard, and WorldState. */
export function summarizeVisibleWorldActivities(
    summary: CurrentWorldActivitySummary,
    completion: WorldActivityCompletionIds,
    hiddenCategories?: ReadonlyArray<WorldStateCategoryKey>,
): VisibleWorldActivitySummary {
    const visible = applyWorldActivityCategoryVisibility(summary, hiddenCategories);
    const doneActivities = new Set(completion.doneActivityInstances);
    const doneEvents = new Set(completion.doneEventInstances);
    const doneInvasions = new Set(completion.doneInvasions);
    const doneNightwave = new Set(completion.doneNightwaveChallenges);

    const doneAlertsCount = visible.alerts.reduce((acc, alert) => {
        const key = alertCompletionKey(alert);
        return acc + (key && doneActivities.has(key) ? 1 : 0);
    }, 0);
    const doneEventsCount = visible.events.reduce((acc, event) => {
        const key = eventCompletionKey(event);
        return acc + (key && doneEvents.has(key) ? 1 : 0);
    }, 0);
    const doneInvasionsCount = visible.invasions.reduce(
        (acc, inv) => acc + (doneInvasions.has(inv.id) ? 1 : 0),
        0,
    );
    const doneNightwaveCount = visible.nightwave.reduce(
        (acc, act) => acc + (doneNightwave.has(act.id) ? 1 : 0),
        0,
    );

    const remainingAlerts = visible.alerts.length - doneAlertsCount;
    const remainingEvents = visible.events.length - doneEventsCount;
    const remainingInvasions = visible.invasions.length - doneInvasionsCount;
    const remainingNightwave = visible.nightwave.length - doneNightwaveCount;
    const total = visible.alerts.length + visible.events.length + visible.invasions.length + visible.nightwave.length;
    const doneTotal = doneAlertsCount + doneEventsCount + doneInvasionsCount + doneNightwaveCount;

    return {
        ...visible,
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

/** Keep alert details behind prerequisite gates, apply World Events category visibility, and track remaining vs completed counts. */
export function useVisibleWorldActivitySummary(data: WorldStateData | null, now: number): VisibleWorldActivitySummary {
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const {
        prereqs,
        nodes,
        hiddenCategories,
        doneActivityInstances,
        doneEventInstances,
        doneInvasions,
        doneNightwaveChallenges,
    } = useTrackerStore(
        useShallow((s) => ({
            prereqs: s.state.prereqs?.completed ?? EMPTY_COMPLETIONS,
            nodes: s.state.missions?.nodeCompleted ?? EMPTY_COMPLETIONS,
            hiddenCategories: s.state.ui.hiddenWorldStateCategories ?? EMPTY_CATEGORIES,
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
        return applyWorldActivityCategoryVisibility(
            { ...summary, alerts, total: summary.total - summary.alerts.length + alerts.length },
            hiddenCategories,
        );
    }, [completed, data, hiddenCategories, now, spoilerProtection]);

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
