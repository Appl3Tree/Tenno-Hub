import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { STAR_CHART_SOURCE_ID_TO_NODE_ID } from "../../src/domain/catalog/starChart/nodes";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";
import type { OfficialRow } from "./officialDropTables";

const item = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const unresolved = new Set(["saturn/pallene", "uranus/portia", "neptune/thalassa", "neptune/halimede", "pluto/charon", "sedna/phithale"]);
type NodeRow = { uniqueName: string; name: string; systemName: string };
const slug = (name: string) => name.toLowerCase().replace(/ /g, "-");
const cacheWiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Resource Cache",
    sourceUrl: "https://wiki.warframe.com/w/Resource_Cache?oldid=2787973", field: "Three caches award rotation C", confidence: "verified" };

function officialKey(source: string, rotation: string | undefined, quantity: number | null, chance: number) {
    return [source, rotation, quantity, Math.round(chance * 1e8)].join("|");
}
function indexOfficial(official: readonly OfficialRow[]) {
    const slots = new Map<string, OfficialRow>();
    for (const row of official) {
        if (row.section !== "Missions" || row.gameMode !== "Caches" || !/^(?:2X )?Orokin Cell$/.test(row.label)) continue;
        const key = officialKey(row.sourceId, row.rotation, row.label.startsWith("2X ") ? 2 : 1, row.chance);
        if (slots.has(key)) throw new Error("Duplicate official Orokin Cell cache slot: " + key);
        slots.set(key, row);
    }
    return slots;
}

export function reconcileOrokinCellCaches(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[],
    sha256: string, rawNodes: unknown) {
    if (!Array.isArray(rawNodes)) throw new Error("Review cache node data.");
    const nodes = rawNodes as NodeRow[];
    const slots = indexOfficial(official);
    const seen = new Set<string>();
    const previous: AcquisitionRoute[] = [];
    const evidence: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
        recordKey: "Missions", sourceUrl: "https://www.warframe.com/droptables",
        field: "Orokin Cell cache slot, snapshot " + sha256, confidence: "verified" };
    const result = routes.map(r => {
        if (r.rewardItemId !== item || r.context.gameMode !== "Caches") return r;
        if (r.chance.kind !== "known") throw new Error("Review Orokin Cell cache chance: " + r.id);
        const key = officialKey(r.sourceId, r.context.rotation, r.quantityMin, r.chance.value);
        const row = slots.get(key);
        const name = r.sourceId.match(/^data:node\/(.+)-caches$/)?.[1];
        if (!row || !name || r.quantityMax !== r.quantityMin || seen.has(key)) throw new Error("Review Orokin Cell cache slot: " + key);
        seen.add(key);
        previous.push(r);
        const [region, node] = name.split("/");
        const matches = nodes.filter(n => slug(n.systemName) === region && slug(n.name) === node);
        const sourceNode = matches.length === 1 ? matches[0] : undefined;
        const nodeId = sourceNode && STAR_CHART_SOURCE_ID_TO_NODE_ID[sourceNode.uniqueName];
        const gates = regionalResourceMissionGates(r.sourceId.replace(/-caches$/, ""));
        if (!nodeId || !gates) {
            if (!unresolved.has(name) || row.isEvent !== true) throw new Error("Review Orokin Cell cache access: " + name);
            const { nodeId: _nodeId, ...context } = r.context;
            void _nodeId;
            return { ...r, context: { ...context, stageLabel: "Published cache reward; current node access unconfirmed." },
                inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
                prerequisitesDisposition: "unknown" as const, prerequisites: [], availability: "unknown" as const,
                evidence: [...r.evidence, evidence, cacheWiki] };
        }
        if (unresolved.has(name) || row.isEvent === true) throw new Error("Review recovered Orokin Cell cache access: " + name);
        return { ...r, context: { ...r.context, nodeId, isEvent: false, stageLabel: "Open all three Resource Caches" },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
            prerequisitesDisposition: "partially-known" as const, prerequisites: gates.map(sourcePrerequisiteGate),
            availability: "available" as const, evidence: [...r.evidence, evidence, cacheWiki] };
    });
    if (seen.size !== slots.size || seen.size !== 34) throw new Error("Orokin Cell cache coverage changed.");
    return { routes: result, previous };
}

export function buildOrokinCellCacheReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const route of routes.filter(r => r.rewardItemId === item && r.context.gameMode === "Caches")) {
        const group = groups.get(route.sourceId) ?? [];
        group.push(route); groups.set(route.sourceId, group);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([sourceId, group]) => {
        group.sort((a,b) => a.id.localeCompare(b.id));
        return { key: item + "|" + sourceId, itemId: item, sourceId, routeIds: group.map(r => r.id),
            fingerprint: researchFingerprint(group), scope: "orokin-cell-cache-slots",
            status: group[0]!.availability === "unknown" ? "blocked" : "in progress",
            nextAction: group[0]!.availability === "unknown" ? "Verify a current node for this published cache source."
                : "Verify node-level access and remaining Orokin Cell alternatives." };
    });
}
