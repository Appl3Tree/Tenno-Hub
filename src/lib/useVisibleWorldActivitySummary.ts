import { useMemo } from "react";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { useTrackerStore } from "../store/store";
import { getCurrentWorldActivitySummary, type WorldStateData } from "./worldStateCache";
import { getVisibleWorldStateAlerts } from "./worldStateVisibility";
import { useFarmingPlannerPreferences } from "./farmingPlannerPreferences";

const EMPTY_COMPLETIONS: Record<string, boolean> = {};

/** Keep alert details behind the same prerequisites as their star charts. */
export function useVisibleWorldActivitySummary(data: WorldStateData | null, now: number) {
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const prereqs = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_COMPLETIONS);
    const nodes = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_COMPLETIONS);
    const completed = useMemo(() => deriveCompletedMap(prereqs, [], null, nodes), [prereqs, nodes]);
    const summary = getCurrentWorldActivitySummary(data, now);
    const alerts = getVisibleWorldStateAlerts(summary.alerts, completed, spoilerProtection);
    return { ...summary, alerts, total: summary.total - summary.alerts.length + alerts.length };
}
