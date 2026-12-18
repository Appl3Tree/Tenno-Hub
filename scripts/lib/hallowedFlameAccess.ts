import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { CurrencyReward } from "../../src/domain/items/currencyRewardData";

export const isHallowedFlameSource = (id: string) => [
    "data:transient/hallowed-flame-mission-caches", "data:transient/hallowed-flame-endurance-caches",
].includes(id);
const alert: SourceEvidence = { source: "official", dataset: "Hallowed Flame Tactical Alert",
    sourceUrl: "https://www.warframe.com/en/news/hallowed-flame-tactical-alert",
    field: "Historical limited-time alert, October 25 to November 1, 2019", confidence: "verified" };

/** The published tables remain in the export after the alert ended. Preserve
 * the historical rewards while identifying their event access in every view. */
export function applyHallowedFlameAccess(routes: AcquisitionRoute[]): AcquisitionRoute[] {
    return routes.map(route => {
        if (!isHallowedFlameSource(route.sourceId)) return route;
        if (route.context.isEvent === true && route.prerequisites.some(p => p.id === "activity_hallowed_flame")) return route;
        return { ...route, context: { ...route.context, isEvent: true,
            locationLabel: route.sourceId.endsWith("mission-caches") ? "Hallowed Flame Mission Caches" : "Hallowed Flame Endurance Caches",
            availabilityWindow: "Hallowed Flame Tactical Alert" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "other", id: "activity_hallowed_flame" }],
            availability: "unknown", evidence: [...route.evidence, alert] };
    });
}

export function applyHallowedFlameCurrencyAccess(reward: CurrencyReward): CurrencyReward {
    if (!isHallowedFlameSource(reward.sourceId)) return reward;
    return { ...reward, context: { ...reward.context, isEvent: true, availabilityWindow: "Hallowed Flame Tactical Alert" },
        evidence: [...reward.evidence, alert] };
}
