import { SOURCE_INDEX } from "../src/catalog/sources/sourceCatalog";
import { PREREQ_REGISTRY } from "../src/catalog/prereqs/prereqRegistry";
import { STAR_CHART_DATA } from "../src/domain/catalog/starChart";
import rawNodes from "../external/warframe-items/raw/Node.json";
import { EXPORT_REGIONS, PLANET_ENTRY_NODE_IDS } from "../src/domain/catalog/starChart/exportRegions";
import { FORNAX_ROUTES, FORNAX_HUBS } from "../src/domain/catalog/starChart/fornaxRotation";
import { STAR_CHART_TAG_CROSSWALK, getStarChartTagLocation } from "../src/domain/catalog/starChart/starChartTagCrosswalk";
import { STAR_CHART_ACTIVITIES } from "../src/domain/catalog/starChart/starChartModeMetadata";
import { getStarChartRealm, STAR_CHART_REALMS } from "../src/domain/catalog/starChart/starChartRealms";
import { getRegionResourceProfile } from "../src/domain/catalog/starChart/regionResources";
import { STAR_CHART_NODE_TO_DROP_SOURCES } from "../src/domain/catalog/starChart/nodeDropSourceMap";
import { summarizeStarChartProgress } from "../src/domain/logic/starChartMastery";
import { normalizeSourceId } from "../src/domain/ids/sourceIds";
import { groupPlanetNodesForDisplay, MANUAL_POS, isInMainMap } from "../src/pages/starChart/starChartMapData";

const issues: string[] = [];
const nodes = new Map(STAR_CHART_DATA.nodes.map((node) => [node.id, node] as const));
const planets = new Map(STAR_CHART_DATA.planets.map((planet) => [planet.id, planet] as const));
const prereqs = new Set<string>(PREREQ_REGISTRY.map((entry) => entry.id));
const groups = groupPlanetNodesForDisplay(STAR_CHART_DATA.nodes);
const groupsByPlanet = new Map<string, string[]>();
const activityIds = new Set<string>();
const visitedHostPlanets = new Set<string>();
let checkedSources = 0;

function requireSource(owner: string, source: string) {
    checkedSources++;
    try {
        if (!Object.hasOwn(SOURCE_INDEX, normalizeSourceId(source))) issues.push(`${owner}: unknown source ${source}`);
    } catch {
        issues.push(`${owner}: invalid source ID ${source}`);
    }
}

if (nodes.size !== STAR_CHART_DATA.nodes.length) issues.push("Duplicate Star Chart node ID.");
if (planets.size !== STAR_CHART_DATA.planets.length) issues.push("Duplicate Star Chart planet ID.");
for (const group of groups) {
    const existing = groupsByPlanet.get(group.planetId) ?? [];
    existing.push(group.baseNodeId);
    groupsByPlanet.set(group.planetId, existing);
}
for (const activity of STAR_CHART_ACTIVITIES) {
    if (activityIds.has(activity.id)) issues.push(`Duplicate activity ID ${activity.id}`);
    activityIds.add(activity.id);
    if (!activity.evidence.length) issues.push(`${activity.id}: missing provenance`);
    if (activity.nodeId && !nodes.has(activity.nodeId)) issues.push(`${activity.id}: missing node ${activity.nodeId}`);
    for (const id of activity.hostNodeIds ?? []) if (!nodes.has(id)) issues.push(`${activity.id}: missing host node ${id}`);
    for (const id of activity.hostPlanetIds) {
        if (!planets.has(id)) issues.push(`${activity.id}: missing host region ${id}`);
        else visitedHostPlanets.add(id);
    }
    for (const source of activity.sourceIds) requireSource(activity.id, source);
    for (const route of activity.access) for (const gate of route.prereqIds ?? []) {
        if (!prereqs.has(gate)) issues.push(`${activity.id}: unknown prerequisite ${gate}`);
    }
}
for (const node of nodes.values()) {
    if (!planets.has(node.planetId)) issues.push(`${node.id}: missing region ${node.planetId}`);
    if (node.unlocksPlanetId && !planets.has(node.unlocksPlanetId)) issues.push(`${node.id}: missing destination ${node.unlocksPlanetId}`);
    if (node.junctionTag && !prereqs.has(node.id.slice(5))) issues.push(`${node.id}: missing Junction prerequisite`);
    if (node.pos && (!Number.isFinite(node.pos.x) || !Number.isFinite(node.pos.y) || Math.hypot(node.pos.x, node.pos.y) > 1)) issues.push(`${node.id}: position is outside its region disk`);
    for (const edge of node.edges) if (!nodes.has(edge)) issues.push(`${node.id}: missing edge target ${edge}`);
}
for (const [id, sources] of Object.entries(STAR_CHART_NODE_TO_DROP_SOURCES)) {
    if (!nodes.has(id)) issues.push(`${id}: drop source override has no node`);
    for (const source of sources) requireSource(id, source);
}
for (const [planetId, ids] of Object.entries(PLANET_ENTRY_NODE_IDS)) {
    for (const id of ids) if (nodes.get(id)?.planetId !== planetId) issues.push(`${planetId}: invalid entry node ${id}`);
}
for (const [id, planet] of planets) {
    const displayIds = groupsByPlanet.get(id) ?? [];
    const realm = getStarChartRealm(id);
    // Hubs are represented by their actual parent-planet node, not a second planet button.
    const representedHub = planet.kind === "hub" && groups.some(({ displayName, nodeType }) => nodeType === "hub" && displayName === planet.name);
    const mapBody = (realm === "origin" && isInMainMap(planet)) || realm === "tau" || realm === "proxima";
    if (!displayIds.length && !representedHub && !visitedHostPlanets.has(id) && !mapBody && planet.kind !== "hub") issues.push(`${id}: no player-facing region or activity`);
    if (mapBody && !Object.hasOwn(MANUAL_POS, id)) issues.push(`${id}: map body has no coordinates`);
    if (planet.kind !== "hub" && displayIds.length && getRegionResourceProfile(id).evidence.length === 0) {
        issues.push(`${id}: missing resource disposition`);
    }
    if (!mapBody) continue;
    const positioned = displayIds.flatMap((nodeId) => {
        const pos = nodes.get(nodeId)?.pos;
        return pos ? [{ nodeId, pos }] : [];
    });
    for (let i = 0; i < positioned.length; i++) {
        const a = positioned[i];
        for (let j = i + 1; j < positioned.length; j++) {
            const b = positioned[j];
            if (Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) < 0.20) issues.push(`${a.nodeId} and ${b.nodeId}: less than 0.20 apart`);
        }
    }
}
for (const realm of STAR_CHART_REALMS) if (!groups.some((group) => getStarChartRealm(group.planetId) === realm.id)) issues.push(`No display nodes for ${realm.label}.`);
for (const [tag, location] of Object.entries(STAR_CHART_TAG_CROSSWALK)) {
    if (nodes.get(location.nodeId)?.planetId !== location.planetId) issues.push(`${tag}: incorrect chart location ${location.nodeId}`);
    if (getStarChartTagLocation(`${tag}_HM`) !== location) issues.push(`${tag}: invalid Steel Path identity mapping`);
}
for (const [tag, published] of Object.entries(EXPORT_REGIONS)) if (!published.hidden && !getStarChartTagLocation(tag)) {
    issues.push(`${tag} (${published.systemName}/${published.name}): public export tag has no chart identity`);
}
for (const node of rawNodes) if (!EXPORT_REGIONS[node.uniqueName]?.hidden && !getStarChartTagLocation(node.uniqueName)) {
    issues.push(`${node.uniqueName}: current Node.json tag has no chart identity`);
}
const logicalNodes = groups.flatMap((group) => nodes.get(group.baseNodeId) ?? []);
for (const steelPath of [false, true]) {
    const summary = summarizeStarChartProgress(logicalNodes, {}, steelPath);
    if (summary.get("origin")?.totalXp !== 27_569 || summary.get("tau")?.totalXp !== 2_000) issues.push(
        `${steelPath ? "Steel Path" : "Normal"} mastery drift: Origin ${summary.get("origin")?.totalXp}, Tau ${summary.get("tau")?.totalXp}`,
    );
}
const routes = Object.values(FORNAX_ROUTES);
if (routes.length !== 12 || Object.keys(FORNAX_HUBS).length !== 3 || routes.filter((route) => route.set === "A").length !== 6) issues.push("Fornax must have 3 hubs and two distinct six-route sets.");
for (const [id, route] of Object.entries(FORNAX_ROUTES)) {
    if (!nodes.has(id) || !nodes.has(route.fromHubId) || !nodes.has(route.toHubId) || !nodes.has(route.rewardNodeId)) issues.push(`${id}: incomplete route/host/reward identity`);
}
for (const id of ["node:duviri/isleweaver", "node:hub/perita/world-seeder-oasis", "node:hub/tau/natahgasa"]) {
    if (!logicalNodes.some((node) => node.id === id)) issues.push(`${id}: not reachable in the chart`);
}
if (issues.length) {
    for (const issue of issues) console.error(`Star Chart: ${issue}`);
    console.error(`Star Chart validation failed (${issues.length} errors).`);
    process.exitCode = 1;
} else {
    console.log(`Star Chart validation passed: ${STAR_CHART_REALMS.length} realms, ${groups.length} logical nodes, ${activityIds.size} activities, ${Object.keys(STAR_CHART_TAG_CROSSWALK).length} canonical tags, ${checkedSources} source references, 0 errors.`);
}
