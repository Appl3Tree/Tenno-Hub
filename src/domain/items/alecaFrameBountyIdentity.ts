import type { AcquisitionRoute } from "./normalizedFarmingData";

export function indexAlecaFrameBountySources(sources: Record<string, { label: string }>): Map<string, string[]> {
    const index = new Map<string, string[]>();
    for (const [id, source] of Object.entries(sources)) {
        if (!id.startsWith("data:bounty/")) continue;
        const label = source.label.toLowerCase();
        index.set(label, [...(index.get(label) ?? []), id]);
    }
    return index;
}

/** Match explicit bounty labels to an existing source identity. */
export function resolveAlecaFrameBountyLocation(
    label: string | null,
    sources: ReadonlyMap<string, string[]>,
): { sourceId: string; sourceKind: "mission" | "event"; context: AcquisitionRoute["context"] } | null {
    const match = label?.trim().match(/^(Deimos\/Cambion Drift|Cetus\/Plains of Eidolon) \(Level (\d+)\s*-\s*(\d+) (Arcana Isolation Vault|Isolation Vault|Plague Star)\)(?:,\s*Rotation ([A-Z]))?$/i);
    if (!match) return null;
    const region = match[1]!.split("/")[0]!;
    const mode = match[4]!;
    if ((region.toLowerCase() === "deimos" && /plague star/i.test(mode))
        || (region.toLowerCase() === "cetus" && !/plague star/i.test(mode))) return null;
    const tier = `${match[2]} - ${match[3]}`;
    const expected = `${region} Bounty: Level ${tier} ${mode}`.toLowerCase();
    const candidates = sources.get(expected) ?? [];
    if (candidates.length !== 1) return null;
    const sourceId = candidates[0]!;
    const isEvent = /plague star/i.test(mode);
    return { sourceId, sourceKind: isEvent ? "event" : "mission", context: {
        bountyTier: tier, gameMode: mode, isEvent, ...(match[5] ? { rotation: match[5].toUpperCase() } : {}),
    } };
}
