import type { CatalogId } from "../catalog/loadFullCatalog";
import { FULL_CATALOG } from "../catalog/loadFullCatalog";
import type { UserGoalV1 } from "../models/userState";
import { canShowFarmingCatalogItem } from "./farmingPlannerAccess";

export function getVisibleFarmingGoalLabelsById(
    goals: readonly UserGoalV1[],
    completedPrereqs: Record<string, boolean | undefined>,
    spoilerProtection: boolean,
): ReadonlyMap<string, string> {
    const labels = new Map<string, string>();
    for (const goal of goals) {
        if (!goal?.isActive || !canShowFarmingCatalogItem(goal.catalogId, completedPrereqs, spoilerProtection)) continue;
        const record = FULL_CATALOG.recordsById[goal.catalogId as CatalogId];
        labels.set(goal.id, record?.displayName ?? goal.catalogId);
    }
    return labels;
}
