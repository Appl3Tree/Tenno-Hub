import { canRevealSpoilerRegion, TAU_PROLOGUE_PREREQUISITES } from "../../domain/logic/farmingPlannerAccess";

export { TAU_PROLOGUE_PREREQUISITES };

export function hasTauProloguePrerequisites(completed: Record<string, boolean | undefined>): boolean {
    return TAU_PROLOGUE_PREREQUISITES.every((prerequisiteId) => completed[prerequisiteId] === true);
}

export function canAccessTauStarChart(completed: Record<string, boolean | undefined>, spoilerProtection = true): boolean {
    return canRevealSpoilerRegion("tau", completed, spoilerProtection);
}

export function canAccessDuviriStarChart(completed: Record<string, boolean | undefined>, spoilerProtection = true): boolean {
    return canRevealSpoilerRegion("duviri", completed, spoilerProtection);
}
