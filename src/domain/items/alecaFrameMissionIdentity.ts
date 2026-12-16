import missionIdentities from "../../data/_generated/acquisition-mission-identities.v1.auto.json";
import type { AcquisitionRoute } from "./normalizedFarmingData";

/** Resolve only the explicit region/node/mode syntax verified by public routes. */
export function resolveAlecaFrameMissionLocation(
    label: string | null,
    sources?: Record<string, { label: string }>,
): { sourceId: string; context: AcquisitionRoute["context"] } | null {
    const match = label?.trim().match(/^(Event:\s*)?([^/]+)\/(.+?)\s+\(([^)]+)\)(?:,\s*Rotation\s+([A-Z]))?$/i);
    if (!match) return null;
    const token = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, "-").replace(/^-+|-+$/g, "");
    const baseNode = token(match[3]!);
    const isCaches = match[4]!.trim().toLowerCase() === "caches";
    const nodeNames = isCaches ? [`${baseNode}-caches`, baseNode] : [baseNode];
    const nodes = missionIdentities.byNode as unknown as Record<string, Array<[string, boolean]>>;
    const gameMode = match[4]!.trim().toLowerCase();
    const candidates = nodeNames.flatMap((node) => {
        const sourceId = `data:node/${token(match[2]!)}/${node}`;
        return (nodes[sourceId] ?? [])
            .filter(([name, event]) => name.toLowerCase() === gameMode && (!match[1] || event))
            .map(([name, isEvent]) => ({ sourceId, name, isEvent }));
    });
    const unique = [...new Map(candidates.map((candidate) => [JSON.stringify(candidate), candidate])).values()];
    if (unique.length !== 1) return null;
    const mission = unique[0]!;
    if (sources && !sources[mission.sourceId]) return null;
    return { sourceId: mission.sourceId, context: {
        nodeId: mission.sourceId, gameMode: mission.name, isEvent: mission.isEvent,
        ...(match[5] ? { rotation: match[5].toUpperCase() } : {}),
    } };
}
