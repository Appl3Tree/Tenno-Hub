const WARFRAMESTAT_IMG_BASE = "https://cdn.warframestat.us/img/";

function sanitizeHttpsImageUrl(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
        const url = new URL(trimmed);
        if (url.protocol !== "https:" || url.username || url.password) return null;
        return url.toString();
    } catch {
        return null;
    }
}

function resolveWarframeStatImageUrl(imageName: unknown): string | null {
    if (typeof imageName !== "string") return null;
    const trimmed = imageName.trim();
    if (!trimmed || trimmed.startsWith("/") || trimmed.includes("://")) return null;
    try {
        const url = new URL(trimmed, WARFRAMESTAT_IMG_BASE);
        if (url.origin !== "https://cdn.warframestat.us" || !url.pathname.startsWith("/img/")) return null;
        return url.toString();
    } catch {
        return null;
    }
}

export function getEntityImageUrl(entry: { wikiaThumbnail?: unknown; imageName?: unknown } | null | undefined): string | null {
    if (!entry || typeof entry !== "object") return null;

    const sanitizedThumb = sanitizeHttpsImageUrl(entry.wikiaThumbnail);
    if (sanitizedThumb) return sanitizedThumb;

    return resolveWarframeStatImageUrl(entry.imageName);
}
