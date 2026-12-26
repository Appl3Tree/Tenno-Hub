import type { StarChartNode } from "../models/starChart";
import { getStarChartRealm, type StarChartRealmRoute } from "../catalog/starChart/starChartRealms";
import { classifySteelPathScope } from "./steelPathScaling";

export function tracksStarChartClear(node: StarChartNode, steelPath: boolean): boolean {
    if (node.nodeType === "hub" || node.isHiddenNode || (steelPath && classifySteelPathScope(node) === "not_applicable")) return false;
    // Activity variants have independent weekly or first-clear semantics, not a
    // permanent Star Chart clear. Keep repeat runs in the activity tracker.
    if (node.missionType === "The Descendia" || node.planetId === "region:sanctuary" || node.id === "node:mr/earth/free-flight") return false;
    return true;
}

export interface ChartCompletionSummary {
    completed: number;
    total: number;
    earnedXp: number;
    totalXp: number;
}

export function summarizeStarChartProgress(
    nodes: Iterable<StarChartNode>,
    completed: Readonly<Record<string, boolean>>,
    steelPath: boolean,
): ReadonlyMap<StarChartRealmRoute, ChartCompletionSummary> {
    const result = new Map<StarChartRealmRoute, ChartCompletionSummary>();
    for (const node of nodes) {
        if (!tracksStarChartClear(node, steelPath)) continue;
        const realm = getStarChartRealm(node.planetId);
        const summary = result.get(realm) ?? { completed: 0, total: 0, earnedXp: 0, totalXp: 0 };
        const mastery = (realm === "origin" && node.isTrackedForCompletion) || realm === "tau"
            ? (node.masteryExp ?? 0) : 0;
        summary.total++;
        summary.totalXp += mastery;
        if (completed[node.id]) {
            summary.completed++;
            summary.earnedXp += mastery;
        }
        result.set(realm, summary);
    }
    return result;
}
