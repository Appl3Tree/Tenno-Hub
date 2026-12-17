import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";

const CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const hyenas = ["hyena-th", "hyena-ng", "hyena-pb", "hyena-ln2"];
const locations: Record<string, { node: string; planet: string; page: string; stage: string; trigger: number }> = {
    jackal: { node: "data:node/venus/fossa", planet: "Venus", page: "Jackal", stage: "Defeat the Jackal on Fossa", trigger: 1 },
    ...Object.fromEntries(hyenas.map(name => [name, {
        node: "data:node/neptune/psamathe", planet: "Neptune", page: "Hyena_Pack",
        stage: "Defeat this Hyena on Psamathe", trigger: 1,
    }])),
    ambulas: { node: "data:node/pluto/hades", planet: "Pluto", page: "Ambulas",
        stage: "Defeat a Condor Dropship deployment on Pluto. Ambulas on Hades do not drop items", trigger: 0.5 },
};

/** Resolve fixed boss locations without treating a collective name as another drop. */
export function reconcileFixedOrokinCellSources(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[]) {
    const seen = new Set<string>();
    const removed: Array<{ originalId: string; fingerprint: string; canonicalIds: string[] }> = [];
    const result = routes.flatMap(route => {
        if (route.rewardItemId !== CELL) return [route];
        if (route.sourceId === "data:enemyitem/hyena-pack") {
            const targets = hyenas.map(name => {
                const sourceId = "data:resourcebyavatar/" + name;
                const matches = routes.filter(r => r.rewardItemId === CELL && r.sourceId === sourceId);
                if (matches.length !== 1) throw new Error("Review Hyena member: " + sourceId);
                return matches[0]!.id;
            });
            if (route.sourceKind !== "enemy" || route.chance.kind !== "conditional"
                || Math.abs(route.chance.value - 0.0258) > 1e-10) throw new Error("Review Hyena aggregate: " + route.id);
            removed.push({ originalId: route.id, fingerprint: researchFingerprint(route), canonicalIds: targets.sort() });
            return [];
        }
        const name = route.sourceId.match(/^data:resourcebyavatar\/(.+)$/)?.[1];
        const location = name ? locations[name] : undefined;
        if (!location || !name) return [route];
        const rows = official.filter(r => r.section === "Resource Drops by Source" && r.sourceId === route.sourceId && r.label === "Orokin Cell");
        const gates = regionalResourceMissionGates(location.node);
        if (seen.has(name) || rows.length !== 1 || rows[0]!.trigger !== location.trigger
            || Math.abs(rows[0]!.chance - 0.0258) > 1e-10 || !gates
            || route.sourceKind !== "enemy" || route.chance.kind !== "conditional"
            || Math.abs(route.chance.value - 0.0258) > 1e-10 || route.chance.trigger.kind !== "known"
            || route.chance.trigger.value !== location.trigger) throw new Error("Review fixed Cell source: " + route.id);
        seen.add(name);
        const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + location.page,
            sourceUrl: "https://wiki.warframe.com/w/" + location.page,
            field: "Encounter location and drop eligibility", confidence: "verified" as const };
        return [{ ...route, context: { ...route.context, locationLabel: location.planet, stageLabel: location.stage,
            ...(name !== "ambulas" ? { nodeId: location.node } : {}) }, quantityMin: 1, quantityMax: 1,
            prerequisitesDisposition: "partially-known" as const, prerequisites: gates.map(sourcePrerequisiteGate),
            availability: "available" as const,
            evidence: [...route.evidence, { source: "official" as const, dataset: "Digital Extremes published drop tables",
                sourceUrl: "https://www.warframe.com/droptables", field: "Orokin Cell resource slot and trigger", confidence: "verified" as const },
                wiki, { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Orokin Cell",
                    sourceUrl: "https://wiki.warframe.com/w/Orokin_Cell", field: "Pickup quantity", confidence: "verified" as const }] }];
    });
    if (seen.size !== Object.keys(locations).length || removed.length !== 1)
        throw new Error("Fixed Orokin Cell source coverage changed.");
    return { routes: result, removed };
}

export function auditFixedOrokinCellSources(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[]) {
    if (routes.some(r => r.rewardItemId === CELL && r.sourceId === "data:enemyitem/hyena-pack"))
        throw new Error("Duplicate Hyena Pack aggregate");
    for (const [name, location] of Object.entries(locations)) {
        const matches = routes.filter(r => r.rewardItemId === CELL && r.sourceId === "data:resourcebyavatar/" + name);
        const row = official.filter(r => r.section === "Resource Drops by Source" && r.sourceId === "data:resourcebyavatar/" + name && r.label === "Orokin Cell");
        const route = matches[0];
        if (matches.length !== 1 || row.length !== 1 || row[0]!.trigger !== location.trigger
            || !route || route.quantityMin !== 1 || route.quantityMax !== 1 || route.context.locationLabel !== location.planet
            || route.context.stageLabel !== location.stage || route.chance.kind !== "conditional"
            || Math.abs(route.chance.value - row[0]!.chance) > 1e-10 || route.chance.trigger.kind !== "known"
            || route.chance.trigger.value !== location.trigger || !route.prerequisites.length
            || (name === "ambulas" ? !!route.context.nodeId : route.context.nodeId !== location.node)
            || !route.evidence.some(e => e.sourceUrl === "https://wiki.warframe.com/w/" + location.page))
            throw new Error("Invalid fixed Cell source: " + name);
    }
}
