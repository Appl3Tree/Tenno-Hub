export function normalize(value: string): string {
    return value.trim().toLowerCase();
}

export function formatDropPercent(chance: number): string {
    return `${chance.toFixed(2)}%`;
}

export function normalizeCacheKey(value: string): string | null {
    const normalized = String(value ?? "").trim();
    if (!normalized) return null;
    const dropMatch = normalized.match(/^([^/]+)\/([^,(]+)\s+\(Caches\)/i);
    if (dropMatch) return `cache:${dropMatch[1].trim().toLowerCase()}/${dropMatch[2].trim().toLowerCase()}`;
    const labelMatch = normalized.match(/^Caches:\s+(.+?)\s*(?:\/|-)\s*(.+)$/i);
    if (labelMatch) return `cache:${labelMatch[1].trim().toLowerCase()}/${labelMatch[2].trim().toLowerCase()}`;
    const nodeLikeLabelMatch = normalized.match(/^(.+?)\s+-\s+(.+?)\s+\(Caches\)(?:\s+\(Caches\))?$/i);
    if (nodeLikeLabelMatch) return `cache:${nodeLikeLabelMatch[1].trim().toLowerCase()}/${nodeLikeLabelMatch[2].trim().toLowerCase()}`;
    return null;
}
