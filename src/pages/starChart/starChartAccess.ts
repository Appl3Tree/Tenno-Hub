import { PR } from "../../domain/ids/prereqIds";

export const TAU_PROLOGUE_PREREQUISITES = [
    PR.TAU_PROLOGUE_LUA,
    PR.TAU_PROLOGUE_VESSEL,
    PR.TAU_PROLOGUE_ERIS_MORTEM,
] as const;

export function hasTauProloguePrerequisites(completed: Record<string, boolean | undefined>): boolean {
    return TAU_PROLOGUE_PREREQUISITES.every((prerequisiteId) => completed[prerequisiteId] === true);
}

export function canAccessTauStarChart(completed: Record<string, boolean | undefined>): boolean {
    return hasTauProloguePrerequisites(completed) && completed[PR.TAU_QUEST] === true;
}

export function canAccessDuviriStarChart(completed: Record<string, boolean | undefined>): boolean {
    return completed[PR.DUVIRI_PARADOX] === true && completed[PR.JUNCTION_SATURN_URANUS] === true;
}
