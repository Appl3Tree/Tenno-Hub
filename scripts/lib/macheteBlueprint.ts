import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const macheteBlueprintId = "items:/Lotus/Types/Recipes/Weapons/MacheteBlueprint";
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Machete blueprint acquisition",
    recordKey: "revision:2826172", field: "Daily Tribute blueprint and historical Market sale",
    sourceUrl: "https://wiki.warframe.com/w/Machete?oldid=2826172", confidence: "verified" };
const simaris: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Simaris Machete offering",
    recordKey: "revision:2827805", field: "100,000 Standing blueprint unlocked through Daily Tribute",
    sourceUrl: "https://wiki.warframe.com/w/Cephalon_Simaris?oldid=2827805", confidence: "verified" };
const official: SourceEvidence = { source: "official", dataset: "Warframe Update 29.5: Deimos Arcana",
    field: "Machete Blueprint added to Simaris offerings",
    sourceUrl: "https://forums.warframe.com/topic/1236257-update-295-deimos-arcana/page/4/", confidence: "verified" };

export function reconcileMacheteBlueprint(routes: readonly AcquisitionRoute[]): AcquisitionRoute[] {
    const selected = routes.filter(r => r.rewardItemId === macheteBlueprintId);
    if (selected.length !== 3 || !["data:market/credits", "data:vendor/simaris", "data:system/daily-tribute"]
        .every(source => selected.filter(r => r.sourceId === source).length === 1))
        throw new Error("Review Machete acquisition methods.");
    return routes.map(route => {
        if (route.rewardItemId !== macheteBlueprintId) return route;
        const extra = route.sourceId === "data:vendor/simaris" ? [wiki, simaris, official] : [wiki];
        const evidence = [...route.evidence.filter(e => ![wiki.dataset, simaris.dataset, official.dataset].includes(e.dataset)), ...extra];
        if (route.sourceId === "data:market/credits") {
            if (route.availability !== "retired" || route.costs[0]?.amount !== 25000) throw new Error("Review retired Machete sale.");
            return { ...route, prerequisitesDisposition: "known", evidence };
        }
        if (route.sourceId === "data:vendor/simaris") {
            if (route.costs[0]?.amount !== 100000 || route.availability !== "available") throw new Error("Review Machete Simaris price.");
            return { ...route, context: { ...route.context, variant: "Unlocked after obtaining Machete through Daily Tribute or an earlier grant" },
                prerequisitesDisposition: "known", evidence };
        }
        return { ...route, context: { ...route.context, variant: "Random blueprint before first acquisition" },
            chance: { kind: "unknown", reason: "Individual blueprint selection probability is unpublished.", reasonCode: "not-published" }, evidence };
    });
}

export function auditMacheteBlueprint(routes: readonly AcquisitionRoute[]) {
    const expected = reconcileMacheteBlueprint(routes);
    if (expected.some((r, i) => r !== routes[i] && JSON.stringify(r) !== JSON.stringify(routes[i])))
        throw new Error("Machete acquisition evidence changed.");
}
