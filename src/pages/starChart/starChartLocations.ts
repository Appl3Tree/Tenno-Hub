import { STAR_CHART_DATA } from "../../domain/catalog/starChart";
import { getStarChartTagLocation } from "../../domain/catalog/starChart/starChartTagCrosswalk";
import { normalizeStarChartQuery } from "../../domain/logic/starChartSearchIndex";
import type { StarChartLiveLocationLookup } from "../../domain/logic/starChartWorldStateOverlay";
import worldStateNodeNames from "../../data/_generated/world-state-node-names.auto.json";
import { groupPlanetNodesForDisplay } from "./starChartMapData";

export const chartPlanets = new Map(STAR_CHART_DATA.planets.map((planet) => [planet.id, planet] as const));
export const chartNodes = new Map(STAR_CHART_DATA.nodes.map((node) => [node.id, node] as const));
export const chartGroups = groupPlanetNodesForDisplay(STAR_CHART_DATA.nodes);
export const chartGroupsByKey = new Map(chartGroups.map((group) => [group.key, group] as const));
export const chartGroupsByNode = new Map(chartGroups.flatMap((group) =>
    Object.values(group.kinds).flatMap((ids) => ids.map((id) => [id, group] as const)),
));

type ChartLocation = { nodeId?: string; planetId: string };
const chartLabels = new Map<string, ChartLocation | null>();
function addLabel(label: string, location: ChartLocation) {
    const key = normalizeStarChartQuery(label);
    if (!key) return;
    if (!chartLabels.has(key)) {
        chartLabels.set(key, location);
    } else {
        const current = chartLabels.get(key);
        if (current?.nodeId !== location.nodeId || current?.planetId !== location.planetId) chartLabels.set(key, null);
    }
}

function displayLocation(tag: string) {
    const location = getStarChartTagLocation(tag);
    if (!location) return undefined;
    const group = chartGroupsByNode.get(location.nodeId);
    return group ? { planetId: group.planetId, nodeId: group.baseNodeId } : { planetId: location.planetId };
}

for (const planet of chartPlanets.values()) addLabel(planet.name, { planetId: planet.id });
for (const group of chartGroups) {
    const planet = chartPlanets.get(group.planetId);
    if (planet) addLabel(`${group.displayName} (${planet.name})`, { planetId: planet.id, nodeId: group.baseNodeId });
}
for (const [tag, label] of Object.entries(worldStateNodeNames)) {
    const location = displayLocation(tag);
    if (location && typeof label === "string") addLabel(label, location);
}

/** Prefer an exact game identity. Ambiguous display labels never select a node. */
export const resolveStarChartLiveLocation: StarChartLiveLocationLookup = (value) =>
    displayLocation(value.trim()) ?? chartLabels.get(normalizeStarChartQuery(value)) ?? undefined;
