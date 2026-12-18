import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

type Definition = { name: string; uniqueName: string };
const regions: Record<string, { label: string; gate: string; count: number }> = {
    earth: { label: "Earth", gate: PR.SYSTEM_PROXIMA_ACCESS, count: 7 },
    venus: { label: "Venus", gate: PR.SYSTEM_PROXIMA_ACCESS, count: 7 },
    saturn: { label: "Saturn", gate: PR.SYSTEM_PROXIMA_SATURN_ACCESS, count: 8 },
    neptune: { label: "Neptune", gate: PR.SYSTEM_PROXIMA_NEPTUNE_ACCESS, count: 8 },
    pluto: { label: "Pluto", gate: PR.SYSTEM_PROXIMA_PLUTO_ACCESS, count: 7 },
    "veil-proxima": { label: "Veil", gate: PR.SYSTEM_PROXIMA_VEIL_ACCESS, count: 8 },
};
const evidence: SourceEvidence[] = [
    { source: "official", dataset: "Digital Extremes published drop tables", recordKey: "Dynamic Location Rewards",
        field: "Void Storm Radiant relic reward and chance", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" },
    { source: "warframe-wiki", dataset: "Warframe Wiki: Empyrean", recordKey: "revision:2801308",
        field: "Void Storm reward access and Proxima gates", sourceUrl: "https://wiki.warframe.com/w/Empyrean?oldid=2801308", confidence: "verified" },
    { source: "warframe-wiki", dataset: "Warframe Wiki: Void Fissure", recordKey: "revision:2834817",
        field: "Void Storm rewards do not require opening a relic", sourceUrl: "https://wiki.warframe.com/w/Void_Fissure?oldid=2834817", confidence: "verified" },
];

/** Correct the completion reward independently of the optional relic-opening reward. */
export function reconcileRadiantVoidStormRewards(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], definitions: readonly Definition[]) {
    const byName = new Map<string, Definition[]>();
    for (const d of definitions) byName.set(d.name, [...(byName.get(d.name) ?? []), d]);
    const counts = new Map<string, number>();
    const result = routes.map(route => {
        const regionKey = route.sourceId.match(/^data:transient\/void-storm-(.+)$/)?.[1];
        const region = regionKey ? regions[regionKey] : undefined;
        if (!region || !/ Relic \(Radiant\)$/.test(route.rewardAlias.value)) return route;
        const label = route.rewardAlias.value;
        const rowsForRoute = rows.filter(r => r.section === "Dynamic Location Rewards" && r.sourceId === route.sourceId && r.label === label);
        const name = label.replace(" Relic (Radiant)", "");
        const radiant = byName.get(name + " Radiant") ?? [], intact = byName.get(name + " Intact") ?? [];
        const row = rowsForRoute[0];
        if (rowsForRoute.length !== 1 || !row || radiant.length !== 1 || intact.length !== 1
            || route.rewardItemId !== "items:" + radiant[0]!.uniqueName || route.context.baseRelicId !== "items:" + intact[0]!.uniqueName
            || route.context.refinement !== "radiant" || route.sourceKind !== "mission"
            || route.chance.kind !== "known" || Math.abs(route.chance.value - row.chance) > 1e-9
            || route.inputs.some(i => i.itemId !== route.context.baseRelicId) || route.costs.length)
            throw new Error("Review Void Storm Radiant reward: " + route.id);
        counts.set(regionKey!, (counts.get(regionKey!) ?? 0) + 1);
        return { ...route, quantityMin: 1, quantityMax: 1, inputDisposition: "none" as const, inputs: [],
            costsDisposition: "none" as const, costs: [], availability: "available" as const,
            context: { ...route.context, locationLabel: region.label + " Proxima",
                availabilityWindow: "While a Void Storm is active in " + region.label + " Proxima" },
            prerequisitesDisposition: "known" as const,
            prerequisites: [{ kind: "other" as const, id: PR.ACTIVITY_VOID_STORMS }, { kind: "other" as const, id: region.gate }],
            evidence: [...route.evidence.filter(e => !evidence.some(x => x.dataset === e.dataset && x.field === e.field)), ...evidence] };
    });
    if (Object.entries(regions).some(([key, region]) => counts.get(key) !== region.count))
        throw new Error("Void Storm Radiant reward counts changed.");
    return result;
}

export function auditRadiantVoidStormRewards(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], definitions: readonly Definition[]) {
    const expected = reconcileRadiantVoidStormRewards(routes, rows, definitions);
    for (let i = 0; i < routes.length; i++) {
        if (expected[i] !== routes[i] && JSON.stringify(expected[i]) !== JSON.stringify(routes[i]))
            throw new Error("Void Storm reward differs from its published context: " + routes[i]!.id);
    }
}
