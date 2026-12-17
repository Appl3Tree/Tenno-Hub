import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { PR } from "../../src/domain/ids/prereqIds";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

const cell = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const sources: Record<string, { page: string; location: string; stage: string; gates: string[]; retired?: boolean; node?: string }> = {
    "councilor-vay-hek": { page: "Councilor_Vay_Hek", location: "Earth", node: "data:node/earth/oro",
        stage: "Defeat Councilor Vay Hek on Oro", gates: [PR.VORS_PRIZE, PR.MR_5] },
    "jordas-golem": { page: "Jordas_Golem", location: "Eris", stage: "Complete The Jordas Precept to unlock the assassination",
        gates: [PR.JORDAS_PRECEPT] },
    "mutalist-alad-v": { page: "Mutalist_Alad_V", location: "Eris",
        stage: "Access with a Mutalist Alad V Assassinate Key. The host consumes the key on completion",
        gates: [PR.PATIENT_ZERO] },
    "j3-jordas-golem": { page: "Jordas_Golem", location: "Jordas Verdict",
        stage: "Historical Jordas Verdict Trial encounter", gates: [], retired: true },
};

/** The retired trial variant and the current assassination are distinct enemies. */
export function reconcileQuestBossCellSources(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[]) {
    const seen = new Set<string>();
    const result = routes.map(route => {
        if (route.rewardItemId !== cell) return route;
        const name = route.sourceId.match(/^data:resourcebyavatar\/(.+)$/)?.[1];
        const source = name ? sources[name] : undefined;
        if (!name || !source) return route;
        const rows = official.filter(row => row.section === "Resource Drops by Source" && row.sourceId === route.sourceId && row.label === "Orokin Cell");
        if (seen.has(name) || !rows.length || rows.some(row => row.trigger !== 1 || Math.abs(row.chance - 0.0258) > 1e-10)
            || route.sourceKind !== "enemy" || route.chance.kind !== "conditional" || Math.abs(route.chance.value - 0.0258) > 1e-10
            || route.chance.trigger.kind !== "known" || route.chance.trigger.value !== 1)
            throw new Error("Review quest boss Cell source: " + route.id);
        seen.add(name);
        return { ...route, quantityMin: 1, quantityMax: 1,
            context: { ...route.context, locationLabel: source.location, stageLabel: source.stage,
                ...(source.node ? { nodeId: source.node } : {}), ...(source.retired ? { isEvent: true } : {}) },
            prerequisitesDisposition: source.retired ? "unknown" as const : "partially-known" as const,
            prerequisites: source.gates.map(sourcePrerequisiteGate),
            availability: source.retired ? "retired" as const : "available" as const,
            evidence: [...route.evidence, { source: "official" as const, dataset: "Digital Extremes published drop tables",
                sourceUrl: "https://www.warframe.com/droptables", field: "Orokin Cell resource slot and trigger", confidence: "verified" as const },
                { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + source.page,
                    sourceUrl: "https://wiki.warframe.com/w/" + source.page, field: "Encounter and access conditions", confidence: "verified" as const },
                { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Orokin Cell",
                    sourceUrl: "https://wiki.warframe.com/w/Orokin_Cell", field: "Pickup quantity", confidence: "verified" as const }] };
    });
    if (seen.size !== Object.keys(sources).length) throw new Error("Quest boss Cell source coverage changed.");
    return result;
}

export function auditQuestBossCellSources(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[]) {
    for (const [name, source] of Object.entries(sources)) {
        const id = "data:resourcebyavatar/" + name;
        const matches = routes.filter(route => route.rewardItemId === cell && route.sourceId === id);
        const rows = official.filter(row => row.section === "Resource Drops by Source" && row.sourceId === id && row.label === "Orokin Cell");
        const route = matches[0];
        if (matches.length !== 1 || !route || !rows.length || rows.some(row => row.trigger !== 1 || Math.abs(row.chance - 0.0258) > 1e-10)
            || route.quantityMin !== 1 || route.quantityMax !== 1 || route.context.locationLabel !== source.location
            || route.context.stageLabel !== source.stage || route.context.nodeId !== source.node
            || route.availability !== (source.retired ? "retired" : "available")
            || JSON.stringify(route.prerequisites.map(g => g.id)) !== JSON.stringify(source.gates)
            || !route.evidence.some(e => e.sourceUrl === "https://wiki.warframe.com/w/" + source.page))
            throw new Error("Invalid quest boss Cell source: " + name);
    }
}
