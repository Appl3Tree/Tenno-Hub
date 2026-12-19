import { PR } from "../../src/domain/ids/prereqIds";
import { type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

export const danteBlueprints = [
    {stem: "", label: "Dante", chance: 0.0682, cost: 270},
    {stem: "Chassis", label: "Dante Chassis", chance: 0.0455, cost: 90},
    {stem: "Helmet", label: "Dante Neuroptics", chance: 0.0455, cost: 90},
    {stem: "Systems", label: "Dante Systems", chance: 0.0455, cost: 90}
] as const;
export function reconcileDanteBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Array<{sourceId: string; label: string; chance: number; rotation?: string}>, officialHash: string) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const updates = new Map<string, AcquisitionRoute>();
    for (const entry of danteBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Pagemaster" + entry.stem + "Blueprint", id = "items:" + path;
        const result = entry.stem ? "/Lotus/Types/Recipes/WarframeRecipes/Pagemaster" + entry.stem + "Component" : "/Lotus/Powersuits/Pagemaster/Pagemaster";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) throw new Error("Review Dante recipe: " + id);
        const current = routes.filter(r => r.rewardItemId === id);
        const mission = current.filter(r => r.sourceId === "data:node/deimos/armatus" && r.context.rotation === "C");
        const vendor = current.filter(r => r.sourceId === "data:vendor/sanctum/loid" && r.context.variant === "Research Dante");
        const published = rows.filter(r => r.sourceId === "data:node/deimos/armatus" && r.rotation === "C" && r.label === entry.label + " Blueprint");
        if (current.length !== 2 || mission.length !== 1 || vendor.length !== 1 || published.length !== 1
            || published[0]!.chance !== entry.chance || !mission[0]!.evidence.some(e => e.source === "official" && e.recordKey === officialHash)
            || vendor[0]!.costs.length !== 1 || vendor[0]!.costs[0]?.amount !== entry.cost
            || vendor[0]!.costs[0]?.currencyId !== "items:/Lotus/Types/Gameplay/EntratiLab/Resources/VesselCapillaries")
            throw new Error("Review Dante sources: " + id);
        const questGates = [{kind: "quest" as const, id: PR.WHISPERS_WALL}, {kind: "quest" as const, id: PR.DEADLOCK_PROTOCOL}];
        for (const route of current) {
            const isMission = route.sourceKind === "mission";
            updates.set(route.id, {...route, quantityMin: 1, quantityMax: 1, inputDisposition: "none", inputs: [],
                chance: {kind: "known", value: isMission ? entry.chance : 1, semantics: isMission ? "table-slot" : "guaranteed"},
                costsDisposition: isMission ? "none" : "known", costs: isMission ? [] : route.costs,
                prerequisitesDisposition: "known", prerequisites: [...questGates, ...(isMission ? [] : [{kind: "other" as const, id: PR.HUB_SANCTUM}])], availability: "available",
                evidence: route.evidence});
        }
    }
    return routes.map(r => updates.get(r.id) ?? r);
}
export function auditDanteBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Parameters<typeof reconcileDanteBlueprints>[2], officialHash: string) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileDanteBlueprints(routes, recipes, rows, officialHash))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Dante acquisition changed: " + route.rewardItemId);
}
