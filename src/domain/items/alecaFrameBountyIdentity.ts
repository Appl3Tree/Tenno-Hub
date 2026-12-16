import type { AcquisitionRoute } from "./normalizedFarmingData";

export function indexAlecaFrameBountySources(sources: Record<string, { label: string }>): Map<string, string[]> {
    const index = new Map<string, string[]>();
    for (const [id, source] of Object.entries(sources)) {
        if (!id.startsWith("data:bounty/")) continue;
        const label = normalize(source.label);
        index.set(label, [...(index.get(label) ?? []), id]);
    }
    return index;
}

const normalize = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

const bountyRootByActivity = [
    { root: "cetus", prefix: "Cetus Bounty", activity: /^(?:Cetus Bounty|Ghoul Bounty|Plague Star)$/i },
    { root: "solaris", prefix: "Solaris Bounty", activity: /^(?:Orb Vallis Bounty|Profit-Taker - Phase [1-4])$/i },
    { root: "deimos", prefix: "Deimos Bounty", activity: /^(?:Cambion Drift Bounty|Isolation Vault|Arcana Isolation Vault)$/i },
    { root: "entratilab", prefix: "Entrati Lab Reward", activity: /^Entrati Lab Bounty$/i },
    { root: "zariman", prefix: "Zariman Bounty", activity: /^Zariman Bounty$/i },
    { root: "hex", prefix: "Hex Reward", activity: /^(?:WF1999 Bounty|Höllvania Bounty|Hollvania Bounty)$/i },
] as const;

/** Match explicit bounty labels to an existing source identity. */
export function resolveAlecaFrameBountyLocation(
    label: string | null,
    sources: ReadonlyMap<string, string[]>,
): { sourceId: string; sourceKind: "mission" | "event"; context: AcquisitionRoute["context"] } | null {
    const match = label?.trim().match(/^([^/]+)\/(.+?) \(Level (\d+)\s*-\s*(\d+) (.+?)\)(?:,\s*Rotation ([A-Z]))?$/i);
    if (!match) return null;
    const region = normalize(match[1]!);
    const area = normalize(match[2]!);
    const low = Number(match[3]);
    const high = Number(match[4]);
    const mode = match[5]!.trim();
    const spec = bountyRootByActivity.find((candidate) => candidate.activity.test(mode));
    if (!spec || !Number.isSafeInteger(low) || !Number.isSafeInteger(high) || low > high) return null;
    const expectedRegion = spec.root === "cetus" ? "cetus" : spec.root === "solaris" ? "venus"
        : spec.root === "deimos" || spec.root === "entratilab" ? "deimos"
            : spec.root === "zariman" ? "zariman" : "höllvania";
    if (region !== expectedRegion) return null;
    const areaValid = spec.root === "cetus" ? /cetus|plains of eidolon/.test(area)
        : spec.root === "solaris" ? /orb vallis/.test(area)
            : spec.root === "deimos" ? /cambion drift|necralisk/.test(area)
                : spec.root === "entratilab" ? /laboratories|labs|sanctum/.test(area)
                    : spec.root === "zariman" ? area.length > 0 : /höllvania|hollvania|1999/.test(area);
    if (!areaValid) return null;
    const tier = `${low} - ${high}`;
    const expected = normalize(`${spec.prefix}: Level ${tier} ${mode}`);
    const candidates = (sources.get(expected) ?? []).filter((id) => id.startsWith(`data:bounty/${spec.root}/`));
    if (candidates.length !== 1) return null;
    const sourceId = candidates[0]!;
    const isEvent = /plague star/i.test(mode);
    return { sourceId, sourceKind: isEvent ? "event" : "mission", context: {
        bountyTier: tier, gameMode: mode, isEvent, ...(match[6] ? { rotation: match[6].toUpperCase() } : {}),
    } };
}
