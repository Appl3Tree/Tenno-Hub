import type { StarChartNode } from "../../models/starChart";

const groundModes = new Set(["Capture", "Exterminate", "Survival", "Hell-Scrub", "Defense", "Mobile Defense", "Spy", "Sabotage",
    "Rescue", "Hijack", "Interception", "Excavation", "Disruption", "Assassination", "Defection", "Hive", "Alchemy", "Assault"]);

export function isArchwingMissionTileset(tileset: string | undefined): boolean {
    return tileset?.startsWith("Archwing") === true;
}

/** Regional pickups also occur in Dark Sectors. Archwing and special modes use separate pools. */
export function isRegionalResourceMission(node: StarChartNode): boolean {
    if (isArchwingMissionTileset(node.tileset)) return false;
    const mode = (node.missionType ?? "").replace(/^Dark Sector /, "");
    return (node.nodeType === "mission" || node.nodeType === "boss" && mode === "Assassination")
        && node.id.startsWith("node:mr/") && groundModes.has(mode);
}

export function regionalResourceSourceId(node: StarChartNode): string {
    const path = node.id.slice("node:mr/".length);
    const canonicalPath = node.sourceUniqueName ? path.replace(/-\(caches\)$/i, "") : path;
    return "data:node/" + canonicalPath.replace(/^eris\//, "eris-mortem/");
}
