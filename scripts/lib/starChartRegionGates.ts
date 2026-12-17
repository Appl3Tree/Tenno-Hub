import { PR } from "../../src/domain/ids/prereqIds";

// Planet access gates for published standard Star Chart relic rewards.
export const regionGates: Record<string, string[]> = {
    earth: [], venus: [PR.JUNCTION_VENUS_EARTH], mercury: [PR.JUNCTION_MERCURY_VENUS],
    mars: [PR.JUNCTION_EARTH_MARS], phobos: [PR.JUNCTION_MARS_PHOBOS], ceres: [PR.JUNCTION_MARS_CERES],
    jupiter: [PR.JUNCTION_CERES_JUPITER], deimos: [PR.JUNCTION_EARTH_MARS], europa: [PR.JUNCTION_JUPITER_EUROPA], saturn: [PR.JUNCTION_EUROPA_SATURN],
    uranus: [PR.JUNCTION_SATURN_URANUS], neptune: [PR.JUNCTION_URANUS_NEPTUNE], pluto: [PR.JUNCTION_NEPTUNE_PLUTO],
    "eris-mortem": [PR.JUNCTION_PLUTO_SEDNA], eris: [PR.JUNCTION_PLUTO_SEDNA], sedna: [PR.JUNCTION_SEDNA_ERIS], lua: [PR.SECOND_DREAM],
    "kuva-fortress": [PR.WAR_WITHIN], zariman: [PR.ANGELS_ZARIMAN], hollvania: [PR.THE_HEX],
    fornax: [PR.TAU_QUEST], perita: [PR.TAU_QUEST],
};

/** Necessary region access gates for ordinary regional pickups. Node-level gates remain separate. */
export function regionalResourceMissionGates(sourceId: string): string[] | undefined {
    const match = sourceId.match(/^data:node\/([^/]+)\/([^/]+)$/);
    if (!match) return undefined;
    const [, region, node] = match;
    if (region === "void") return [PR.JUNCTION_EARTH_MARS]; // Necessary for every branch; branch access remains untracked.
    if (region === "jupiter" && node === "the-ropalolyst") return [PR.CHIMERA_PROLOGUE];
    return regionGates[region!];
}

/** These regions need access beyond a generic planet label. */
export function regionalAccessEvidence(sourceId: string) {
    if (sourceId.startsWith("data:node/void/")) return [{
        source: "warframe-wiki" as const, dataset: "Warframe Wiki: Void",
        sourceUrl: "https://wiki.warframe.com/w/Void", field: "Four separate access branches; Earth to Mars is a necessary earlier unlock",
        confidence: "inferred" as const,
    }];
    if (sourceId.startsWith("data:node/eris-mortem/")) return [{
        source: "warframe-wiki" as const, dataset: "Warframe Wiki: Junction",
        sourceUrl: "https://wiki.warframe.com/w/Junction", field: "Pluto to Eris Junction unlock",
        confidence: "inferred" as const,
    }];
    return [];
}
