import missionIdentities from "../../data/_generated/acquisition-mission-identities.v1.auto.json";
import type { AcquisitionRoute } from "./normalizedFarmingData";

/** Resolve only the explicit region/node/mode syntax verified by public routes. */
export function resolveAlecaFrameMissionLocation(label: string | null): { sourceId: string; context: AcquisitionRoute["context"] } | null {
    const match = label?.trim().match(/^(Event:\s*)?([^/]+)\/(.+?)\s+\(([^)]+)\)(?:,\s*Rotation\s+([A-Z]))?$/i);
    if (!match) return null;
    const token = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, "-").replace(/^-+|-+$/g, "");
    const sourceId = `data:node/${token(match[2]!)}/${token(match[3]!)}`;
    const modes = (missionIdentities.byNode as unknown as Record<string, Array<[string, boolean]>>)[sourceId];
    const isEvent = Boolean(match[1]);
    const mode = modes?.find(([name, event]) => name.toLowerCase() === match[4]!.trim().toLowerCase() && event === isEvent);
    if (!mode) return null;
    return { sourceId, context: { nodeId: sourceId, gameMode: mode[0], isEvent, ...(match[5] ? { rotation: match[5].toUpperCase() } : {}) } };
}
