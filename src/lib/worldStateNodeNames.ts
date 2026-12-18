import names from "../data/_generated/world-state-node-names.auto.json";
import regions from "../data/_generated/world-state-node-regions.auto.json";

type RestrictedRegion = "fornax" | "perita" | "tau" | "duviri";
export type WorldStateNodeRegion = "tau" | "duviri";

const nodeNames = new Map<string, string>(Object.entries(names));
const nodeRegions = new Map<string, RestrictedRegion>(Object.entries(regions) as [string, RestrictedRegion][]);
const duviriNames = new Set([...nodeRegions].filter(([, region]) => region === "duviri")
    .map(([id]) => nodeNames.get(id)?.replace(/\s*\(Duviri\)\s*$/i, "")));
const nodeLikeId = /^[A-Za-z]+(?:Node|Hub|HUB)\d*$/;
const nodeFields = new Set(["node", "nodeKey", "nodes", "location", "victimNode", "locationTag"]);
const liveSources = [
    "https://raw.githubusercontent.com/WFCD/warframe-worldstate-data/master/data/solNodes.json",
    "https://raw.githubusercontent.com/WFCD/warframe-items/master/data/json/Node.json",
];
let refresh: Promise<void> | undefined;
let lastRefresh = 0;

function nodeId(value: unknown): string {
    if (typeof value !== "string") return "";
    const trimmed = value.trim();
    if (nodeNames.has(trimmed)) return trimmed;
    const candidate = trimmed.match(/^([A-Za-z]+\d+)(?:\s*\([^)]*\))?$/)?.[1] ?? trimmed;
    return nodeNames.has(candidate) || nodeLikeId.test(candidate) ? candidate : "";
}

function regionFromLabel(label: string): RestrictedRegion | undefined {
    const region = label.match(/\((Fornax|Perita|Duviri)\)\s*$/i)?.[1].toLowerCase();
    return region as RestrictedRegion | undefined;
}

function restrictedRegion(value: unknown, key?: unknown): RestrictedRegion | undefined {
    const unknownId = typeof value === "string" ? value.match(/^Unknown node \(([^)]+)\)$/)?.[1] : undefined;
    const id = nodeId(value) || nodeId(key) || unknownId || "";
    const region = nodeRegions.get(id);
    if (region) return region;
    if (/^TauNode\d+$/i.test(id)) return "tau";
    if (typeof value !== "string") return undefined;
    return regionFromLabel(value) ?? (duviriNames.has(value) ? "duviri" : undefined);
}

export function getWorldStateNodeRegion(value: unknown, key?: unknown): WorldStateNodeRegion | undefined {
    const region = restrictedRegion(value, key);
    return region === "duviri" ? "duviri" : region ? "tau" : undefined;
}

export function getWorldStateAlertRegion(value: unknown, key: unknown, faction: unknown): WorldStateNodeRegion | undefined {
    const region = getWorldStateNodeRegion(value, key);
    if (region) return region;
    return typeof faction === "string" && /^(?:FC_TAU_SENTIENT|TAU_SENTIENT|Fornax Drowners|Sump Dazannah)$/i.test(faction)
        ? "tau" : undefined;
}

/** Resolve node IDs consistently across alerts, missions, fissures and hubs. */
export function resolveWorldStateNode(value: unknown, key?: unknown): string {
    const label = typeof value === "string" ? value : "";
    const id = nodeId(label) || nodeId(key);
    return nodeNames.get(id) ?? (id ? `Unknown node (${id})` : label);
}

export function resolveWorldStateFaction(value: unknown, node: unknown, key?: unknown): string {
    const faction = typeof value === "string" ? value : "";
    if (/^(?:FC_)?TAU_SENTIENT$/i.test(faction)) {
        return restrictedRegion(node, key) === "fornax" ? "Fornax Drowners" : "Tau Sentient";
    }
    return faction;
}

function visitNodeFields(value: unknown, visit: (object: Record<string, unknown>, field: string, item: string) => void): void {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
        for (const item of value) visitNodeFields(item, visit);
        return;
    }
    const object = value as Record<string, unknown>;
    for (const [field, item] of Object.entries(object)) {
        if (nodeFields.has(field) && typeof item === "string") visit(object, field, item);
        else if (field === "nodes" && Array.isArray(item)) {
            for (let index = 0; index < item.length; index++) {
                if (typeof item[index] === "string") visit(item as unknown as Record<string, unknown>, String(index), item[index]);
                else visitNodeFields(item[index], visit);
            }
        } else visitNodeFields(item, visit);
    }
}

function addLiveNodes(data: unknown, source: "worldstate" | "items"): void {
    if (!data || typeof data !== "object") return;
    const add = (id: string, label: unknown) => {
        if (typeof label !== "string" || !label || label === id || nodeNames.has(id)) return;
        nodeNames.set(id, label);
        const region = regionFromLabel(label);
        if (region) nodeRegions.set(id, region);
    };
    if (source === "items" && Array.isArray(data)) {
        for (const node of data) {
            if (!node || typeof node.uniqueName !== "string" || !node.name || !node.systemName) continue;
            const system = node.systemName === "FORNAX" ? "Fornax" : node.systemName;
            add(node.uniqueName, `${node.name} (${system})`);
        }
    } else if (source === "worldstate" && !Array.isArray(data)) {
        for (const [id, node] of Object.entries(data)) add(id, (node as { value?: unknown })?.value);
    }
}

/** Refresh only when a feed introduces an ID absent from both bundled catalogs. */
export async function prepareWorldStateNodeNames(data: unknown): Promise<void> {
    let missing = false;
    visitNodeFields(data, (_object, _field, item) => {
        const id = nodeId(item);
        if (id && !nodeNames.has(id)) missing = true;
    });
    if (!missing) return;
    if (refresh) return refresh;
    if (Date.now() - lastRefresh < 5 * 60 * 1000) return;
    lastRefresh = Date.now();
    refresh = (async () => {
        const results = await Promise.allSettled(liveSources.map(async (url) => {
            const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
            if (!response.ok) throw new Error(`Node catalog returned ${response.status}`);
            return response.json();
        }));
        // Prefer the item catalog for IDs reassigned by the game.
        if (results[1].status === "fulfilled") addLiveNodes(results[1].value, "items");
        if (results[0].status === "fulfilled") addLiveNodes(results[0].value, "worldstate");
    })().finally(() => { refresh = undefined; });
    return refresh;
}

/** Normalize nested API node fields while retaining their original keys. */
export function normalizeWorldStateNodeFields(data: unknown): void {
    visitNodeFields(data, (object, field, item) => {
        if (field === "nodeKey") {
            if (!object.node && nodeId(item)) object.node = resolveWorldStateNode(item);
            return;
        }
        const key = field === "node" ? object.nodeKey : undefined;
        object[field] = resolveWorldStateNode(item, key);
    });
}
