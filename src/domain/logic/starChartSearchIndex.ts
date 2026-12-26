export interface StarChartSearchRecord {
    id: string;
    name: string;
    region: string;
    missionType?: string;
    faction?: string;
    aliases?: readonly string[];
    items?: readonly string[];
    resources?: readonly string[];
    endless?: boolean;
}

export interface StarChartSearchContext {
    complete?: Readonly<Record<string, boolean>>;
    wanted?: ReadonlySet<string>;
    live?: ReadonlyMap<string, readonly string[]>;
}

export interface StarChartSearchFilters {
    query: string;
    endlessOnly?: boolean;
    incompleteOnly?: boolean;
    wantedOnly?: boolean;
    liveOnly?: boolean;
}

export function normalizeStarChartQuery(text: string): string {
    return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export interface StarChartSearchEntry {
    id: string;
    text: string;
    endless: boolean;
}

export function buildStarChartSearchIndex(records: Iterable<StarChartSearchRecord>): StarChartSearchEntry[] {
    const entries: StarChartSearchEntry[] = [];
    for (const record of records) {
        entries.push({
            id: record.id,
            text: normalizeStarChartQuery([
                record.name, record.region, record.missionType, record.faction,
                ...(record.aliases ?? []), ...(record.items ?? []), ...(record.resources ?? []),
            ].filter(Boolean).join(" ")),
            endless: record.endless === true,
        });
    }
    return entries;
}

/** Supply only spoiler-visible records and live occurrences for the chosen difficulty. */
export function searchStarChart(
    entries: Iterable<StarChartSearchEntry>,
    filters: StarChartSearchFilters,
    context: StarChartSearchContext = {},
): ReadonlySet<string> {
    const query = normalizeStarChartQuery(filters.query);
    const words = query ? query.split(" ") : [];
    const matches = new Set<string>();
    for (const { id, text, endless } of entries) {
        if (filters.endlessOnly && !endless) continue;
        if (filters.incompleteOnly && context.complete?.[id] !== false) continue;
        if (filters.wantedOnly && !context.wanted?.has(id)) continue;
        const live = context.live?.get(id);
        if (filters.liveOnly && !live?.length) continue;
        if (words.some((word) => !text.includes(word))) {
            if (!live?.length) continue;
            const liveText = normalizeStarChartQuery(live.join(" "));
            if (words.some((word) => !text.includes(word) && !liveText.includes(word))) continue;
        }
        matches.add(id);
    }
    return matches;
}

/** Use the explicit mode when known; don't classify every endless-format activity as a chart node. */
export function isEndlessStarChartMission(missionType: string | undefined): boolean {
    return /\b(?:alchemy|arbitration|circuit|convoy|defection|defense|disruption|excavation|harvest|hell.scrub|infested salvage|interception|mayhem|onslaught|orphix|racket|survival|void armageddon|void cascade|void flood)\b/i.test(missionType ?? "")
        && !/\b(?:engineer defense|mobile defense|faceoff|shrine defense)\b/i.test(missionType ?? "");
}
