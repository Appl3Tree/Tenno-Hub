import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { STAR_CHART_SOURCE_ID_TO_NODE_ID } from "../../src/domain/catalog/starChart/nodes";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { researchFingerprint } from "./researchFingerprint";
import type { OfficialRow } from "./officialDropTables";

export const BASE_RESOURCE_CACHE_FAMILIES = [
    { path: "AlloyPlate", name: "Alloy Plate", slots: 4 },
    { path: "Ferrite", name: "Ferrite", slots: 1 },
    { path: "Rubedo", name: "Rubedo", slots: 18 },
];
export const ADDITIONAL_RESOURCE_CACHE_FAMILIES = [
    { path: "Morphic", name: "Morphics", slots: 8 },
    { path: "PolymerBundle", name: "Polymer Bundle", slots: 14 },
    { path: "Nanospores", name: "Nano Spores", slots: 6 },
    { path: "Neurode", name: "Neurodes", slots: 54 },
    { path: "Plastids", name: "Plastids", slots: 25 },
    { path: "Circuits", name: "Circuits", slots: 14 },
];
export const RARE_RESOURCE_CACHE_FAMILIES = [
    { path: "Gallium", name: "Gallium", slots: 46 },
    { path: "ArgonCrystal", name: "Argon Crystal", slots: 23 },
    { path: "Tellurium", name: "Tellurium", slots: 22 },
];
type CacheFamily = typeof BASE_RESOURCE_CACHE_FAMILIES[number];
const cachesForRotation: Record<string, number> = { A: 1, B: 2, C: 3 };
const itemId = (path: string) => "items:/Lotus/Types/Items/MiscItems/" + path;
const unresolved = new Set(["eris-mortem/candiru", "eris-mortem/lepis", "eris-mortem/psoro", "eris-mortem/viver", "uranus/prospero", "uranus/setebos", "mercury/neruda", "saturn/pallene", "uranus/portia", "neptune/thalassa", "neptune/halimede", "pluto/charon", "sedna/phithale"]);
type NodeRow = { uniqueName: string; name: string; systemName: string };
const slug = (name: string) => name.toLowerCase().replace(/ /g, "-");
const cacheWiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Resource Cache",
    sourceUrl: "https://wiki.warframe.com/w/Resource_Cache?oldid=2787973", field: "Three caches award rotation C", confidence: "verified" };

function officialKey(source: string, rotation: string | undefined, quantity: number | null, chance: number) {
    return [source, rotation, quantity, Math.round(chance * 1e8)].join("|");
}
function indexOfficial(official: readonly OfficialRow[], families: readonly CacheFamily[]) {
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
    sha256: string, rawNodes: unknown, families: readonly CacheFamily[] = BASE_RESOURCE_CACHE_FAMILIES) {
    if (!Array.isArray(rawNodes)) throw new Error("Review cache node data.");
    const nodes = rawNodes as NodeRow[];
    const familyByItem = new Map(families.map(f => [itemId(f.path), f]));
    const slots = indexOfficial(official, families);
    const seen = new Set<string>();
    const previous: AcquisitionRoute[] = [];
    const evidence: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
        recordKey: "Missions", sourceUrl: "https://www.warframe.com/droptables",
        field: "Resource cache slot, snapshot " + sha256, confidence: "verified" };
    const result = routes.map(r => {
        if (!familyByItem.has(r.rewardItemId) || r.context.gameMode !== "Caches") return r;
        if (r.chance.kind !== "known") throw new Error("Review Resource cache chance: " + r.id);
        const chance = r.chance.value;
        let quantity = r.quantityMin;
        if (quantity === null && r.quantityMax === null) {
            const family = familyByItem.get(r.rewardItemId)!;
            const matches = [...slots.values()].filter(o => o.sourceId === r.sourceId && o.rotation === r.context.rotation
                && Math.abs(o.chance - chance) < 1e-9
                && o.label.replace(/^\d+X /, "") === family.name);
            if (matches.length !== 1) throw new Error("Review missing resource cache quantity: " + r.id);
            quantity = Number(matches[0]!.label.match(/^(\d+)X /)?.[1] ?? 1);
        }
        const key = r.rewardItemId + "|" + officialKey(r.sourceId, r.context.rotation, quantity, chance);
        const row = slots.get(key);
        const name = r.sourceId.match(/^data:node\/(.+)-caches$/)?.[1];
        if (!row || !name || (r.quantityMax !== null && r.quantityMax !== quantity) || seen.has(key))
            throw new Error("Review Resource cache slot: " + key);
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
            return { ...r, quantityMin: quantity, quantityMax: quantity, context: { ...context, stageLabel: "Published cache reward; current node access unconfirmed." },
                inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
                prerequisitesDisposition: "unknown" as const, prerequisites: [], availability: "unknown" as const,
                evidence: [...r.evidence, evidence, cacheWiki] };
        }
        if (unresolved.has(name) || row.isEvent === true) throw new Error("Review recovered Resource cache access: " + name);
        return { ...r, quantityMin: quantity, quantityMax: quantity, context: { ...r.context, nodeId, isEvent: false, stageLabel: "Open " + (cachesForRotation[r.context.rotation ?? ""] ?? 0) + " Resource Cache(s)" },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
            prerequisitesDisposition: "partially-known" as const, prerequisites: gates.map(sourcePrerequisiteGate),
            availability: "available" as const, evidence: [...r.evidence, evidence, cacheWiki] };
    });
    if (seen.size !== slots.size || seen.size !== families.reduce((n, f) => n + f.slots, 0)) throw new Error("Resource cache coverage changed: matched " + seen.size + ", official " + slots.size + ", expected " + families.reduce((n, f) => n + f.slots, 0));
    return { routes: result, previous };
}

export function buildResourceCacheFamilyReviews(routes: readonly AcquisitionRoute[], families: readonly CacheFamily[] = BASE_RESOURCE_CACHE_FAMILIES) {
    const familyByItem = new Map(families.map(f => [itemId(f.path), f]));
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

/** Remove only projections already represented by distinct official quantity slots. */
export function reconcileRareResourceCaches(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[],
    sha256: string, nodes: unknown) {
    const paths = new Set(RARE_RESOURCE_CACHE_FAMILIES.map(f => itemId(f.path)));
    const previous = routes.filter(r => paths.has(r.rewardItemId) && r.context.gameMode === "Caches");
    const discarded = previous.filter(r => r.rewardItemId === itemId("Gallium") && r.quantityMin === null && r.quantityMax === null);
    const expected = new Set(["data:node/uranus/setebos-caches", "data:node/uranus/prospero-caches", "data:node/uranus/desdemona-caches"]);
    if (previous.length !== 94 || discarded.length !== 3 || discarded.some(r => !expected.delete(r.sourceId)) || expected.size)
        throw new Error("Review Gallium aggregate cache projections.");
    const removed = discarded.map(r => {
        if (r.chance.kind !== "known") throw new Error("Review Gallium aggregate chance.");
        const chance = r.chance.value;
        const replacements = previous.filter(x => x.rewardItemId === r.rewardItemId && x.sourceId === r.sourceId
            && x.context.rotation === r.context.rotation && x.chance.kind === "known" && Math.abs(x.chance.value - chance) < 1e-9
            && (x.quantityMin === 2 || x.quantityMin === 3) && x.quantityMin === x.quantityMax).sort((a,b) => a.quantityMin! - b.quantityMin!);
        const published = official.filter(x => x.section === "Missions" && x.gameMode === "Caches" && x.sourceId === r.sourceId
            && x.rotation === r.context.rotation && Math.abs(x.chance - chance) < 1e-9 && /^(2|3)X Gallium$/.test(x.label));
        if (replacements.length !== 2 || replacements[0]?.quantityMin !== 2 || replacements[1]?.quantityMin !== 3 || published.length !== 2)
            throw new Error("Review Gallium aggregate replacements: " + r.sourceId);
        return { previousId: r.id, replacementIds: replacements.map(x => x.id), reason: "The published two- and three-Gallium slots already represent this projection." };
    });
    const ids = new Set(discarded.map(r => r.id));
    const reconciled = reconcileResourceCacheFamilies(routes.filter(r => !ids.has(r.id)), official, sha256, nodes, RARE_RESOURCE_CACHE_FAMILIES);
    return { routes: reconciled.routes, previous, removed };
}
