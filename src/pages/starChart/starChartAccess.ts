import { canRevealSpoilerRegion, TAU_PROLOGUE_PREREQUISITES } from "../../domain/logic/spoilerRegionAccess";
import { PR } from "../../domain/ids/prereqIds";
import { getStarChartRealm, type StarChartRealm } from "../../domain/catalog/starChart/starChartRealms";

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

export function canRevealStarChartRealm(
    realm: StarChartRealm,
    completed: Readonly<Record<string, boolean | undefined>>,
    protection: boolean,
): boolean {
    if (!protection) return true;
    switch (realm) {
        case "duviri": return canAccessDuviriStarChart(completed);
        case "tau": return canAccessTauStarChart(completed);
        case "hollvania": return completed[PR.THE_HEX] === true;
        case "dark-refractory": return completed[PR.THE_OLD_PEACE] === true;
        default: return true;
    }
}

export function canRevealStarChartLocation(
    planetId: string,
    completed: Readonly<Record<string, boolean | undefined>>,
    protection: boolean,
): boolean {
    if (!protection) return true;
    if (planetId === "region:zariman" || planetId === "hub:chrysalith") return completed[PR.ANGELS_ZARIMAN] === true;
    if (planetId === "hub:sanctum_anatomica") return completed[PR.WHISPERS_WALL] === true;
    const realm = getStarChartRealm(planetId);
    return realm === "activities" || canRevealStarChartRealm(realm, completed, protection);
}
