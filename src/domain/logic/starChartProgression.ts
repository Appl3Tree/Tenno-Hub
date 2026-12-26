import { STAR_CHART_NODES } from "../catalog/starChart/nodes";
import type { StarChartNode } from "../models/starChart";

export const RETIRED_MAP_NODE_IDS: Record<string, true> = {
    "node:hub/venus/vesper-relay": true,
    "node:mr/venus/vesper-relay-(extra)": true,
    "node:mr/deimos/testudo": true,
    "node:mr/uranus/trinculo": true,
    "node:mr/sedna/phithale-(caches)": true,
    "node:mr/sedna/tikoloshe": true,
    "node:mr/eris/sporid": true,
    "node:hub/europa/leonov-relay": true,
    "node:hub/eris/kuiper-relay": true,
    "node:mr/veil/gian-point": true,
    "node:mr/veil/rya": true,
    "node:mr/veil/galanens-grave": true,
    "node:mr/veil/ruse-war-field": true,
    "node:hub/zariman/yuvan-peak": true,
    "node:hub/hollvania/sanctum-anatomica": true,
    "node:mr/hollvania/antivirus-bounty": true,
    "node:mr/hollvania/antivirus-bounty-(caches)": true,
    "node:mr/duviri/endless-repeated-rewards": true,
    "node:mr/duviri/endless-repeated-rewards-hard": true,
    "node:mr/duviri/endless-tier-1": true,
    "node:mr/duviri/endless-tier-1-hard": true,
    "node:mr/duviri/endless-tier-2": true,
    "node:mr/duviri/endless-tier-3": true,
    "node:mr/duviri/endless-tier-3-hard": true,
    "node:mr/duviri/endless-tier-4": true,
    "node:mr/duviri/endless-tier-4-hard": true,
    "node:mr/duviri/endless-tier-6": true,
    "node:mr/duviri/endless-tier-6-hard": true,
    "node:mr/duviri/endless-tier-7": true,
    "node:mr/duviri/endless-tier-8": true,
    "node:mr/duviri/endless-tier-9": true,
    "node:mr/duviri/endless-tier-9-hard": true,
    "node:mr/europa/cryotic-front": true,
    "node:mr/europa/eligor": true,
    "node:mr/europa/shax": true,
    "node:mr/pluto/corb": true,
    "node:mr/mercury/caduceus": true,
    "node:mr/uranus/miranda": true,
    "node:mr/eris/ixodes": true,
    "node:mr/saturn/annihilation": true,
    "node:mr/saturn/cephalon-capture": true,
    "node:mr/saturn/team-annihilation": true,
    "node:mr/saturn/lunaro-arena": true,
    "node:mr/saturn/variant-annihilation": true,
    "node:mr/saturn/variant-cephalon-capture": true,
    "node:mr/saturn/variant-team-annihilation": true,
    "node:mr/saturn/annihilation-(extra)": true,
    "node:mr/saturn/cephalon-capture-(extra)": true,
    "node:mr/saturn/lunaro-arena-(extra)": true,
    "node:mr/saturn/team-annihilation-(extra)": true,
    "node:mr/saturn/variant-annihilation-(extra)": true,
    "node:mr/saturn/variant-cephalon-capture-(extra)": true,
    "node:mr/saturn/variant-team-annihilation-(extra)": true,
    "node:mr/neptune/cephalon-capture": true,
    "node:mr/neptune/the-index-endurance-high-risk": true,
    "node:mr/neptune/the-index-endurance-low-risk": true,
    "node:mr/neptune/the-index-endurance-medium-risk": true,
};

export function isRetiredOrClutterMapNode(n: StarChartNode): boolean {
    if (n.missionType === "Ancient Retribution") return true;
    // Simaris offers both hidden-from-the-map launchers in the Syndicate tab and
    // at relays; list them in the activities directory, not as planet markers.
    if (n.isHiddenNode === true && n.planetId !== "region:sanctuary") return true;
    const id = String(n.id);
    if (RETIRED_MAP_NODE_IDS[id]) return true;
    if (
        n.nodeType === "mission" &&
        n.planetId.startsWith("planet:") &&
        !n.sourceUniqueName &&
        !n.missionType &&
        n.id !== "node:mr/neptune/the-index-endurance"
    ) {
        return true;
    }
    return false;
}

export function isIndexEnduranceRiskVariant(n: Pick<StarChartNode, "id" | "name">): boolean {
    const id = String(n.id).toLowerCase();
    const name = String(n.name ?? "").toLowerCase();
    return (
        id === "node:mr/neptune/the-index-endurance-high-risk" ||
        id === "node:mr/neptune/the-index-endurance-low-risk" ||
        id === "node:mr/neptune/the-index-endurance-medium-risk" ||
        /^the index: endurance \((?:high|low|medium) risk\)$/.test(name)
    );
}

export function collapseIndexEnduranceNodes<T extends Pick<StarChartNode, "id" | "name">>(
    nodes: readonly T[],
): T[] {
    const hasCanonical = nodes.some((n) => n.id === "node:mr/neptune/the-index-endurance");
    let keptFallback = false;
    const out: T[] = [];
    for (const node of nodes) {
        if (isIndexEnduranceRiskVariant(node)) {
            if (hasCanonical || keptFallback) continue;
            keptFallback = true;
        }
        out.push(node);
    }
    return out;
}

export function isStarChartDisplayNode(n: StarChartNode): boolean {
    return !isRetiredOrClutterMapNode(n) && !isIndexEnduranceRiskVariant(n);
}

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
