import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { PR } from "../ids/prereqIds";
import type { SourceId } from "../ids/sourceIds";

export type SpoilerRegion = "duviri" | "tau";

export const TAU_PROLOGUE_PREREQUISITES = [
    PR.TAU_PROLOGUE_LUA,
    PR.TAU_PROLOGUE_VESSEL,
    PR.TAU_PROLOGUE_ERIS_MORTEM,
] as const;

export function getSpoilerRegionForSource(sourceId: string, sourceLabel?: string): SpoilerRegion | null {
    if (sourceId === "data:resourcebyavatar/sandstorm-commander") return "tau";
    const source = SOURCE_INDEX[sourceId as SourceId];
    const id = sourceId.toLowerCase();
    const label = (source?.label ?? sourceLabel ?? "").toLowerCase();
    const text = `${id} ${label}`;
    const prereqs = new Set(source?.prereqIds ?? []);
    if (prereqs.has(PR.DUVIRI_PARADOX) || /duviri/.test(text)) return "duviri";
    if (
        prereqs.has(PR.TAU_QUEST) ||
        TAU_PROLOGUE_PREREQUISITES.some((id) => prereqs.has(id)) ||
        /(?:^|[/:])tau(?:[/:]|$)/i.test(id) ||
        /(?:^|[/:])fornax(?:[/:]|$)/i.test(id) ||
        /(?:^|[/:])perita(?:[/:]|$|-)/i.test(id) ||
        /:loc:(?:fornax|perita)/i.test(id) ||
        /(?:^|\s)(fornax|perita)\//i.test(label)
    ) return "tau";
    return null;
}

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

export function canShowFarmingSource(
    sourceId: string,
    sourceLabel: string,
    completedPrereqs: Record<string, boolean | undefined>,
    spoilerProtection: boolean,
): boolean {
    const region = getSpoilerRegionForSource(sourceId, sourceLabel);
    return !region || canRevealSpoilerRegion(region, completedPrereqs, spoilerProtection);
}

export function getSpoilerRegionForCatalogItem(catalogId: string): SpoilerRegion | null {
    const id = catalogId.toLowerCase();
    if (id.includes("/lotus/types/gameplay/taufornax/") || id.includes("/lotus/types/gameplay/tauperita/") || id.includes("/lotus/types/gameplay/tauhighmoon/")) return "tau";
    if (id.includes("/lotus/types/gameplay/duviri/")) return "duviri";
    return null;
}

export function canShowFarmingCatalogItem(
    catalogId: string,
    completedPrereqs: Record<string, boolean | undefined>,
    spoilerProtection: boolean,
): boolean {
    const region = getSpoilerRegionForCatalogItem(catalogId);
    return !region || canRevealSpoilerRegion(region, completedPrereqs, spoilerProtection);
}
