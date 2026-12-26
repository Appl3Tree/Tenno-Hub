export const CETUS_DAYLIGHT_WINDOW = "Daytime on the Plains of Eidolon";
export const NARMER_THUMPER_ENCOUNTER = "*New Thumper variants have been added to the Post-New War Plains of Eidolon! By selecting the Narmer Bounty you’ll find these Thumpers ambiently patrolling the Plains.";
export const NARMER_BOUNTIES_ALL_DAY = "*Narmer Bounties are now always available on both Venus and Earth, regardless of what time of day it is on the Plains of Eidolon!";

export function isTuskThumperDaylightProof(name: string, line: string): boolean {
    return line.startsWith(`The '''${name}''' is `) && line.includes("[[Plains of Eidolon]] during daytime.");
}

const THUMPER_RESOURCE_SOURCE = /^data:(?:resourcebyavatar|enemydrop)\/(tusk|narmer)-thumper(?:-bull|-doma)?$/;

export function getThumperResourceFaction(sourceId: string): "tusk" | "narmer" | undefined {
    const faction = THUMPER_RESOURCE_SOURCE.exec(sourceId)?.[1];
    return faction === "tusk" || faction === "narmer" ? faction : undefined;
}
