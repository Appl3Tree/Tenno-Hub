import { PR } from "../ids/prereqIds";

export type SpoilerRegion = "duviri" | "tau";

export const TAU_PROLOGUE_PREREQUISITES = [
    PR.TAU_PROLOGUE_LUA,
    PR.TAU_PROLOGUE_VESSEL,
    PR.TAU_PROLOGUE_ERIS_MORTEM,
] as const;

export function canRevealSpoilerRegion(
    region: SpoilerRegion,
    completedPrereqs: Record<string, boolean | undefined>,
    spoilerProtection: boolean,
): boolean {
    if (!spoilerProtection) return true;
    if (region === "duviri") {
        return completedPrereqs[PR.DUVIRI_PARADOX] === true && completedPrereqs[PR.JUNCTION_SATURN_URANUS] === true;
    }
    return TAU_PROLOGUE_PREREQUISITES.every((id) => completedPrereqs[id] === true)
        && completedPrereqs[PR.TAU_QUEST] === true;
}
