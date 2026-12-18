import type { SearchEntityResult } from "./globalSearch";

type PreparedEntry = {
    entity: SearchEntityResult;
    name: string;
    subtitle: string;
    summary: string;
    keywords: string[];
    nameTokens: string[];
    keywordTokens: string[];
};

function normalizeText(value: string): string {
    return value
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

/** Normalize once per index, keeping repeated searches inexpensive. */
export function prepareCatalogSearchIndex(entities: readonly SearchEntityResult[]): PreparedEntry[] {
    return entities.map(entity => {
        const name = normalizeText(entity.name);
        const keywords = entity.keywords.map(normalizeText);
        return { entity, name, subtitle: normalizeText(entity.subtitle), summary: normalizeText(entity.summary),
            keywords, nameTokens: name.split(" ").filter(Boolean), keywordTokens: keywords.flatMap(k => k.split(" ").filter(Boolean)) };
    });
}

function scoreEntity(entry: PreparedEntry, normalizedQuery: string, queryTokens: string[]): number {
    if (!normalizedQuery) return 0;
    const { name, subtitle, summary, keywords, nameTokens, keywordTokens, entity: result } = entry;

    let score = 0;

    if (name === normalizedQuery) score += 400;
    else if (name.startsWith(normalizedQuery)) score += 220;
    else if (name.includes(normalizedQuery)) score += 140;

    if (subtitle.startsWith(normalizedQuery)) score += 70;
    else if (subtitle.includes(normalizedQuery)) score += 35;

    if (summary.includes(normalizedQuery)) score += 28;

    for (const keyword of keywords) {
        if (keyword === normalizedQuery) score += 80;
        else if (keyword.startsWith(normalizedQuery)) score += 45;
        else if (keyword.includes(normalizedQuery)) score += 20;
    }

    for (const token of queryTokens) {
        if (nameTokens.some((nameToken) => nameToken.startsWith(token))) score += 24;
        if (keywordTokens.some((keywordToken) => keywordToken.startsWith(token))) score += 14;
    }

    if (score === 0) return 0;
    if (result.kind === "mod") score += 6;
    if (result.kind === "arcane") score += 8;

    return score;
}

export function searchPreparedCatalogIndex(index: readonly PreparedEntry[], query: string, limit = 10): SearchEntityResult[] {
    const normalized = normalizeText(query);
    if (!normalized) return [];
    const tokens = normalized.split(" ").filter(Boolean);
    return index.map(entry => ({ entity: entry.entity, score: scoreEntity(entry, normalized, tokens) }))
        .filter(entry => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.entity.name.localeCompare(b.entity.name))
        .slice(0, limit).map(entry => entry.entity);
}
