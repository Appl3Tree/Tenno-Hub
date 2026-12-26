import {
    PR_DUVIRI_PARADOX,
    PR_JUNCTION_SATURN_URANUS,
    PR_TAU_PROLOGUE_ERIS_MORTEM,
    PR_TAU_PROLOGUE_LUA,
    PR_TAU_PROLOGUE_VESSEL,
    PR_TAU_QUEST,
} from "../ids/spoilerPrereqIds";

export type SpoilerRegion = "duviri" | "tau";

export const TAU_PROLOGUE_PREREQUISITES = [
    PR_TAU_PROLOGUE_LUA,
    PR_TAU_PROLOGUE_VESSEL,
    PR_TAU_PROLOGUE_ERIS_MORTEM,
] as const;

export function canRevealSpoilerRegion(
    region: SpoilerRegion,
    completedPrereqs: Record<string, boolean | undefined>,
    spoilerProtection: boolean,
): boolean {
    if (!spoilerProtection) return true;
    if (region === "duviri") {
        return completedPrereqs[PR_DUVIRI_PARADOX] === true && completedPrereqs[PR_JUNCTION_SATURN_URANUS] === true;
    }
    return TAU_PROLOGUE_PREREQUISITES.every((id) => completedPrereqs[id] === true)
        && completedPrereqs[PR_TAU_QUEST] === true;
}

/** An exact media prerequisite can require the whole region's spoiler gate. */
export function isSpoilerPrereqConcealed(
    prereqId: string | undefined,
    spoilerProtection: boolean | undefined,
    completedPrereqs: Readonly<Record<string, boolean>> | null | undefined,
): boolean {
    if (!prereqId || !spoilerProtection) return false;
    const completed = completedPrereqs ?? {};
    if (prereqId === PR_DUVIRI_PARADOX) return !canRevealSpoilerRegion("duviri", completed, true);
    if (prereqId === PR_TAU_QUEST) return !canRevealSpoilerRegion("tau", completed, true);
    return completed[prereqId] !== true;
}
