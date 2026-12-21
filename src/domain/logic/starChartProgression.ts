import { STAR_CHART_NODES } from "../catalog/starChart/nodes";
import type { StarChartNode } from "../models/starChart";
import { isStarChartDisplayNode } from "../../pages/starChart/starChartMapData";

const STEEL_PATH_PLANET_IDS: Record<string, true> = {
    "planet:mercury": true,
    "planet:venus": true,
    "planet:earth": true,
    "planet:mars": true,
    "planet:phobos": true,
    "planet:ceres": true,
    "planet:jupiter": true,
    "planet:europa": true,
    "planet:saturn": true,
    "planet:uranus": true,
    "planet:neptune": true,
    "planet:pluto": true,
    "planet:sedna": true,
    "planet:eris": true,
    "planet:deimos": true,
    "region:void": true,
    "region:lua": true,
    "region:kuva_fortress": true,
};

/** Nodes that are not part of DE's pre-New-War Steel Path completion gate. */
const STEEL_PATH_EXCLUDED_NODE_IDS: Record<string, true> = {
    "node:mr/earth/sayas-visions": true,
    "node:mr/mars/tyana-pass": true,
    "node:mr/uranus/brutus": true,
    "node:mr/lua/yuvarium": true,
    "node:mr/lua/circulus": true,
    "node:mr/deimos/effervo": true,
    "node:mr/deimos/nex": true,
    "node:mr/deimos/persto": true,
    "node:mr/deimos/cambire": true,
    "node:mr/deimos/munio": true,
    "node:mr/deimos/armatus": true,
    "node:mr/venus/deepmines": true,
    "node:mr/neptune/the-index-endurance": true,
    "node:mr/eris/jordas-golem": true,
    "node:mr/eris/mutalist-alad-v": true,
};

const NIGHTMARE_ALLOWED_PLANET_IDS: Record<string, true> = {
    "planet:mercury": true, "planet:venus": true, "planet:earth": true, "planet:mars": true,
    "planet:phobos": true, "planet:ceres": true, "planet:jupiter": true, "planet:europa": true,
    "planet:saturn": true, "planet:uranus": true, "planet:neptune": true, "planet:pluto": true,
    "planet:sedna": true, "planet:eris": true, "planet:deimos": true,
};

/** Keep cache-only canonical DE nodes, but drop cache/extra rows with a base twin. */
function buildVariantTwinSet(nodes: readonly StarChartNode[]): Set<string> {
    return new Set(nodes
        .filter((node) => /-\((?:caches|extra)\)$/i.test(node.id))
        .filter((node) => nodes.some((other) => other.id === node.id.replace(/-\((?:caches|extra)\)$/i, "")
            || (other.planetId === node.planetId && other.name.replace(/\s*\([^)]*\)\s*$/, "") === node.name.replace(/\s*\([^)]*\)\s*$/, "")
                && !/-\((?:caches|extra)\)$/i.test(other.id))))
        .map((node) => node.id));
}

function buildRequiredNodeIds(): { steelPath: string[]; nightmareByPlanet: Record<string, string[]> } {
    const steelPath = new Set<string>();
    const nightmareByPlanet = new Map<string, Set<string>>();
    const duplicateVariants = buildVariantTwinSet(STAR_CHART_NODES);

    for (const node of STAR_CHART_NODES) {
        const metadata = node as StarChartNode & { isHiddenNode?: boolean; isTrackedForCompletion?: boolean };
        if (node.nodeType === "hub" || !isStarChartDisplayNode(node)
            || metadata.isHiddenNode === true || metadata.isTrackedForCompletion === false) continue;
        if (duplicateVariants.has(node.id)) continue;
        if (STEEL_PATH_PLANET_IDS[node.planetId] === true && STEEL_PATH_EXCLUDED_NODE_IDS[node.id] !== true) {
            steelPath.add(node.id);
        }

        if (node.nodeType === "junction") continue;
        if (NIGHTMARE_ALLOWED_PLANET_IDS[node.planetId] !== true || STEEL_PATH_EXCLUDED_NODE_IDS[node.id] === true) continue;
        const set = nightmareByPlanet.get(node.planetId) ?? new Set<string>();
        set.add(node.id);
        nightmareByPlanet.set(node.planetId, set);
    }

    return {
        steelPath: [...steelPath].sort(),
        nightmareByPlanet: Object.fromEntries(
            [...nightmareByPlanet.entries()]
                .map(([planetId, ids]) => [planetId, [...ids].sort()] as const)
        ),
    };
}

const REQUIRED = buildRequiredNodeIds();

function areAllNodesComplete(nodeIds: readonly string[], nodeCompletedMap: Record<string, boolean>): boolean {
    return nodeIds.length > 0 && nodeIds.every((nodeId) => nodeCompletedMap[nodeId] === true);
}

export function isSteelPathUnlockedFromNodeCompletion(nodeCompletedMap: Record<string, boolean> = {}): boolean {
    return areAllNodesComplete(REQUIRED.steelPath, nodeCompletedMap);
}

export function getNightmareUnlockedPlanetIds(nodeCompletedMap: Record<string, boolean> = {}): string[] {
    return Object.entries(REQUIRED.nightmareByPlanet)
        .filter(([, nodeIds]) => areAllNodesComplete(nodeIds, nodeCompletedMap))
        .map(([planetId]) => planetId)
        .sort();
}

export function isNightmareUnlockedFromNodeCompletion(nodeCompletedMap: Record<string, boolean> = {}): boolean {
    return getNightmareUnlockedPlanetIds(nodeCompletedMap).length > 0;
}
