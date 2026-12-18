import SEARCH_SOURCES from "../../data/_generated/acquisition-search-sources.auto.json";

export type AcquisitionSearchFilter = {
    mode: "source" | "only";
    excluded: boolean;
    sourceIds: string[];
    sourceIdSet: ReadonlySet<string>;
};

export type ParsedAcquisitionSearch = {
    textQuery: string;
    filters: AcquisitionSearchFilter[];
};

export type AcquisitionSearchSuggestion = {
    value: string;
    label: string;
    description: string;
};

type SourceSearchRecord = {
    id: string;
    label: string;
    type: string;
    suffix: string;
    normalizedId: string;
    normalizedLabel: string;
};

function normalizeSearchTerm(value: string): string {
    return value
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

const SOURCE_RECORDS: SourceSearchRecord[] = (SEARCH_SOURCES as Array<{ id: string; label: string; type: string }>).map((source) => {
    const id = String(source.id);
    const colon = id.indexOf(":");
    const suffix = colon >= 0 ? id.slice(colon + 1) : id;
    return {
        id,
        label: source.label,
        type: source.type,
        suffix,
        normalizedId: normalizeSearchTerm(suffix),
        normalizedLabel: normalizeSearchTerm(source.label),
    };
});

const GENERIC_SOURCE_SEGMENTS = new Set([
    "blueprint", "blueprints", "cache", "caches", "data", "drop", "drops", "enemy-drop",
    "enemy-item", "enemy-mod", "event", "events", "item", "items", "location", "mission",
    "missions", "node", "nodes", "relic", "relics", "reward", "rewards", "src", "vendor",
]);

const SOURCE_ALIAS_IDS = new Map<string, Set<string>>();
const SOURCE_EXACT_IDS = new Map<string, Set<string>>();

function addSourceLookupTerm(term: string, sourceId: string): void {
    if (!term) return;
    const ids = SOURCE_EXACT_IDS.get(term) ?? new Set<string>();
    ids.add(sourceId);
    SOURCE_EXACT_IDS.set(term, ids);
}

for (const source of SOURCE_RECORDS) {
    addSourceLookupTerm(source.id.toLowerCase(), source.id);
    addSourceLookupTerm(source.suffix.toLowerCase(), source.id);
    addSourceLookupTerm(source.normalizedId, source.id);
    addSourceLookupTerm(source.normalizedLabel, source.id);

    const segments = source.suffix.split(/[/:]+/).map((segment) => segment.trim().toLowerCase()).filter(Boolean);
    for (const segment of segments) {
        if (segment.length < 3 || GENERIC_SOURCE_SEGMENTS.has(segment)) continue;
        const ids = SOURCE_ALIAS_IDS.get(segment) ?? new Set<string>();
        ids.add(source.id);
        SOURCE_ALIAS_IDS.set(segment, ids);
    }
}

type SourceTermOption = AcquisitionSearchSuggestion & {
    token: string;
    isAlias: boolean;
    normalizedToken: string;
    normalizedLabel: string;
};

const SOURCE_TERM_OPTIONS: SourceTermOption[] = (() => {
    const byToken = new Map<string, SourceTermOption>();

    for (const [token, sourceIds] of SOURCE_ALIAS_IDS) {
        const title = token.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
        byToken.set(token, {
            token,
            value: token,
            label: sourceIds.size > 1 ? `${title} source family` : title,
            description: sourceIds.size > 1 ? `Matches ${sourceIds.size} recorded acquisition sources.` : "Matches this acquisition source.",
            isAlias: true,
            normalizedToken: normalizeSearchTerm(token),
            normalizedLabel: normalizeSearchTerm(title),
        });
    }

    for (const source of SOURCE_RECORDS) {
        const token = source.suffix.toLowerCase();
        const existing = byToken.get(token);
        byToken.set(token, {
            token,
            value: token,
            label: source.label,
            description: existing?.description ?? "Matches this acquisition source.",
            isAlias: false,
            normalizedToken: normalizeSearchTerm(token),
            normalizedLabel: normalizeSearchTerm(source.label),
        });
    }

    return Array.from(byToken.values()).sort((left, right) => left.label.localeCompare(right.label));
})();

function getSourceIdsForTerm(term: string): string[] {
    const raw = term.trim().toLowerCase();
    if (!raw) return [];

    const aliasIds = SOURCE_ALIAS_IDS.get(raw);
    if (aliasIds) return Array.from(aliasIds);

    const normalized = normalizeSearchTerm(term);
    if (!normalized) return [];

    return Array.from(SOURCE_EXACT_IDS.get(raw) ?? SOURCE_EXACT_IDS.get(normalized) ?? []);
}

export function parseAcquisitionSearchQuery(query: string): ParsedAcquisitionSearch {
    const textTerms: string[] = [];
    const filters: AcquisitionSearchFilter[] = [];

    for (const token of query.trim().split(/\s+/).filter(Boolean)) {
        const match = token.match(/^(-)?(source|only):(.+)$/i);
        if (!match) {
            textTerms.push(token);
            continue;
        }

        const sourceIds = getSourceIdsForTerm(match[3]);
        if (sourceIds.length === 0) {
            textTerms.push(token);
            continue;
        }

        filters.push({
            mode: match[2].toLowerCase() as "source" | "only",
            excluded: match[1] === "-",
            sourceIds,
            sourceIdSet: new Set(sourceIds),
        });
    }

    return { textQuery: textTerms.join(" "), filters };
}

export function matchesAcquisitionSearch(sources: readonly string[] | null | undefined, filters: AcquisitionSearchFilter[]): boolean {
    if (filters.length === 0) return true;

    const acquisitionSources = sources ?? [];
    return filters.every((filter) => {
        const matched = filter.mode === "source"
            ? acquisitionSources.some((sourceId) => filter.sourceIdSet.has(sourceId))
            : (() => {
                const nonCraftingSources = acquisitionSources.filter((sourceId) =>
                    SOURCE_TYPE_BY_ID.get(sourceId) !== "crafting",
                );
                return nonCraftingSources.length > 0
                    && nonCraftingSources.every((sourceId) => filter.sourceIdSet.has(sourceId));
            })();
        return filter.excluded ? !matched : matched;
    });
}

const SOURCE_TYPE_BY_ID = new Map(SOURCE_RECORDS.map((source) => [source.id, source.type] as const));

function getSourceTermSuggestions(term: string, operator: "source" | "only", excluded: boolean): AcquisitionSearchSuggestion[] {
    const normalizedTerm = normalizeSearchTerm(term);
    const preferredTokens = ["nightwave", "nightwave/cred-offerings", "conclave", "baro", "simaris"];
    type RankedOption = { option: SourceTermOption; exact: boolean; prefix: boolean };
    const ranked: RankedOption[] = [];
    const compare = (left: RankedOption, right: RankedOption): number => {
        if (left.exact !== right.exact) return left.exact ? -1 : 1;
        if (left.prefix !== right.prefix) return left.prefix ? -1 : 1;
        if (left.option.isAlias !== right.option.isAlias) return left.option.isAlias ? -1 : 1;
        return left.option.label.localeCompare(right.option.label);
    };

    for (const option of SOURCE_TERM_OPTIONS) {
        if (normalizedTerm) {
            if (!option.normalizedToken.includes(normalizedTerm) && !option.normalizedLabel.includes(normalizedTerm)) continue;
        } else if (!preferredTokens.includes(option.token)) {
            continue;
        }

        const candidate: RankedOption = {
            option,
            exact: Boolean(normalizedTerm) && option.normalizedToken === normalizedTerm,
            prefix: Boolean(normalizedTerm) && option.normalizedToken.startsWith(normalizedTerm),
        };
        const insertAt = ranked.findIndex((current) => compare(candidate, current) < 0);
        if (insertAt < 0) ranked.push(candidate);
        else ranked.splice(insertAt, 0, candidate);
        if (ranked.length > 8) ranked.pop();
    }

    const prefix = `${excluded ? "-" : ""}${operator}:`;
    return ranked.map(({ option }) => ({
            value: `${prefix}${option.token}`,
            label: option.label,
            description: option.description,
        }));
}

function getExamples(): AcquisitionSearchSuggestion[] {
    const candidates: AcquisitionSearchSuggestion[] = [
        { value: "source:nightwave", label: "Any Nightwave source", description: "Find items with a recorded Nightwave acquisition path." },
        { value: "only:nightwave", label: "Only Nightwave sources", description: "Find items whose recorded acquisition sources are all Nightwave." },
        { value: "source:nightwave/cred-offerings", label: "Nightwave Cred Offerings", description: "Find items associated with Nightwave Cred Offerings." },
        { value: "-source:conclave", label: "Exclude Conclave sources", description: "Hide items with any recorded Conclave source." },
        { value: "-only:conclave", label: "Exclude Conclave only", description: "Hide items whose recorded sources are exclusively Conclave." },
    ];
    return candidates.filter((suggestion) => {
        const parsed = parseAcquisitionSearchQuery(suggestion.value);
        return parsed.filters.length > 0;
    });
}

export type AcquisitionSuggestionContext = {
    start: number;
    end: number;
    suggestions: AcquisitionSearchSuggestion[];
};

export function getAcquisitionSearchSuggestions(query: string, caretPosition = query.length): AcquisitionSuggestionContext {
    const caret = Math.max(0, Math.min(caretPosition, query.length));
    const start = query.lastIndexOf(" ", Math.max(0, caret - 1)) + 1;
    const nextSpace = query.indexOf(" ", caret);
    const end = nextSpace < 0 ? query.length : nextSpace;
    const token = query.slice(start, end);

    if (!token) {
        return { start, end, suggestions: getExamples() };
    }

    const sourceToken = token.match(/^(-?)(source|only):([^\s]*)$/i);
    if (sourceToken) {
        return {
            start,
            end,
            suggestions: getSourceTermSuggestions(sourceToken[3], sourceToken[2].toLowerCase() as "source" | "only", sourceToken[1] === "-"),
        };
    }

    if (/^-?(?:s|so|sou|sour|source|o|on|only)$/i.test(token)) {
        const negative = token.startsWith("-");
        return {
            start,
            end,
            suggestions: [
                { value: `${negative ? "-" : ""}source:`, label: `${negative ? "-" : ""}source:`, description: "Match items with at least one matching source." },
                { value: `${negative ? "-" : ""}only:`, label: `${negative ? "-" : ""}only:`, description: "Match items whose recorded sources are all from this source." },
            ],
        };
    }

    return { start, end, suggestions: [] };
}
