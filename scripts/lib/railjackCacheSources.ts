import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { currencySourceForStarChartNode } from "../../src/domain/items/currencyRewardData";
import { PR } from "../../src/domain/ids/prereqIds";

const gates: Record<string, string> = {
    earth: PR.SYSTEM_PROXIMA_ACCESS, venus: PR.SYSTEM_PROXIMA_ACCESS,
    saturn: PR.SYSTEM_PROXIMA_SATURN_ACCESS, neptune: PR.SYSTEM_PROXIMA_NEPTUNE_ACCESS,
    pluto: PR.SYSTEM_PROXIMA_PLUTO_ACCESS, veil: PR.SYSTEM_PROXIMA_VEIL_ACCESS,
};
const sources = new Map<string, { nodeId: string; region: string; gate: string; grineer: boolean }>();
for (const node of STAR_CHART_NODES) {
    if (!node.id.endsWith("-(caches)") || !node.planetId.endsWith("_proxima")) continue;
    const region = node.planetId.slice("region:".length, -"_proxima".length);
    const source = currencySourceForStarChartNode(node.id);
    const gate = gates[region];
    if (!source || !gate || sources.has(source)) throw new Error("Review Railjack cache source: " + node.id);
    sources.set(source, { nodeId: node.id, region, gate, grineer: region === "earth" || region === "saturn" });
}
export function railjackCacheSource(sourceId: string) {
    return sources.get(sourceId);
}
export function railjackCacheStage(sourceId: string) {
    const source = railjackCacheSource(sourceId);
    if (!source) return undefined;
    return source.grineer ? "Complete the assigned Railjack Point of Interest and finish the mission"
        : "Complete the Railjack Point of Interest and finish the mission";
}
