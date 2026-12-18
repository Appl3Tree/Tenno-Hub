import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { STAR_CHART_SOURCE_ID_TO_NODE_ID } from "../../src/domain/catalog/starChart/nodes";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";
import type { OfficialRow } from "./officialDropTables";

const families = [
    { path: "AlloyPlate", name: "Alloy Plate", slots: 4 },
    { path: "Ferrite", name: "Ferrite", slots: 1 },
    { path: "Rubedo", name: "Rubedo", slots: 18 },
];
const cachesForRotation: Record<string, number> = { A: 1, B: 2, C: 3 };
const itemId = (path: string) => "items:/Lotus/Types/Items/MiscItems/" + path;
const familyByItem = new Map(families.map(f => [itemId(f.path), f]));
const unresolved = new Set(["mercury/neruda", "saturn/pallene", "uranus/portia", "neptune/thalassa", "neptune/halimede", "pluto/charon", "sedna/phithale"]);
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
        if (row.section !== "Missions" || row.gameMode !== "Caches") continue;
        const label = row.label.match(/^(?:(\d+)X )?(.+)$/);
        const family = families.find(f => f.name === label?.[2]);
        if (!label || !family) continue;
        const key = itemId(family.path) + "|" + officialKey(row.sourceId, row.rotation, Number(label[1] ?? 1), row.chance);
        if (slots.has(key)) throw new Error("Duplicate official resource cache slot: " + key);
        slots.set(key, row);
    }
    return slots;
}

export function reconcileResourceCacheFamilies(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[],
    sha256: string, rawNodes: unknown) {
    if (!Array.isArray(rawNodes)) throw new Error("Review cache node data.");
    const nodes = rawNodes as NodeRow[];
    const slots = indexOfficial(official);
    const seen = new Set<string>();
    const previous: AcquisitionRoute[] = [];
    const evidence: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
        recordKey: "Missions", sourceUrl: "https://www.warframe.com/droptables",
        field: "Resource cache slot, snapshot " + sha256, confidence: "verified" };
    const result = routes.map(r => {
        if (!familyByItem.has(r.rewardItemId) || r.context.gameMode !== "Caches") return r;
        if (r.chance.kind !== "known") throw new Error("Review Resource cache chance: " + r.id);
        const key = r.rewardItemId + "|" + officialKey(r.sourceId, r.context.rotation, r.quantityMin, r.chance.value);
        const row = slots.get(key);
        const name = r.sourceId.match(/^data:node\/(.+)-caches$/)?.[1];
        if (!row || !name || r.quantityMax !== r.quantityMin || seen.has(key)) throw new Error("Review Resource cache slot: " + key);
        seen.add(key);
        previous.push(r);
        const [region, node] = name.split("/");
        const matches = nodes.filter(n => slug(n.systemName) === region && slug(n.name) === node);
        const sourceNode = matches.length === 1 ? matches[0] : undefined;
        const nodeId = sourceNode && STAR_CHART_SOURCE_ID_TO_NODE_ID[sourceNode.uniqueName];
        const gates = regionalResourceMissionGates(r.sourceId.replace(/-caches$/, ""));
        if (!nodeId || !gates) {
            if (!unresolved.has(name) || row.isEvent !== true) throw new Error("Review Resource cache access: " + name);
            const { nodeId: _nodeId, ...context } = r.context;
            void _nodeId;
            return { ...r, context: { ...context, stageLabel: "Published cache reward; current node access unconfirmed." },
                inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
                prerequisitesDisposition: "unknown" as const, prerequisites: [], availability: "unknown" as const,
                evidence: [...r.evidence, evidence, cacheWiki] };
        }
        if (unresolved.has(name) || row.isEvent === true) throw new Error("Review recovered Resource cache access: " + name);
        return { ...r, context: { ...r.context, nodeId, isEvent: false, stageLabel: "Open " + (cachesForRotation[r.context.rotation ?? ""] ?? 0) + " Resource Cache(s)" },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
            prerequisitesDisposition: "partially-known" as const, prerequisites: gates.map(sourcePrerequisiteGate),
            availability: "available" as const, evidence: [...r.evidence, evidence, cacheWiki] };
    });
    if (seen.size !== slots.size || seen.size !== families.reduce((n, f) => n + f.slots, 0)) throw new Error("Resource cache coverage changed: matched " + seen.size + ", official " + slots.size + ", expected " + families.reduce((n, f) => n + f.slots, 0));
    return { routes: result, previous };
}

export function buildResourceCacheFamilyReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const route of routes.filter(r => familyByItem.has(r.rewardItemId) && r.context.gameMode === "Caches")) {
        const key = route.rewardItemId + "|" + route.sourceId;
        const group = groups.get(key) ?? [];
        group.push(route); groups.set(key, group);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([key, group]) => {
        group.sort((a,b) => a.id.localeCompare(b.id));
        return { key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId, routeIds: group.map(r => r.id),
            fingerprint: researchFingerprint(group), scope: "resource-cache-family",
            status: group[0]!.availability === "unknown" ? "blocked" : "in progress",
            nextAction: group[0]!.availability === "unknown" ? "Verify a current node for this published cache source."
                : "Verify node-level access and remaining alternative methods." };
    });
}
