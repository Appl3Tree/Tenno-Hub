import { canonicalizeVendorSourceId } from "../../domain/syndicates/vendorAcquisition";
export type SourceFamily =
    | "all" | "vendor" | "mission" | "cache" | "relic" | "enemy" | "activity" | "market" | "quest" | "crafting" | "other";
export type SourceBadgeTone = "neutral" | "vendor" | "mission" | "cache" | "relic" | "warning" | "success";
export type GroupedSourceBadge = { label: string; tone?: SourceBadgeTone; title?: string };
export type GroupedSourceEntry = {
    id: string; family: Exclude<SourceFamily, "all">; dedupeKey?: string; title: string; subtitle?: string; meta?: string;
    sortValue?: number; href?: string; badges?: GroupedSourceBadge[];
};

type GroupedSourceListEntry = GroupedSourceEntry & { _sortIndex: number };
const KNOWN_VENDOR_PREFIXES = ["New Loka", "Steel Meridian", "Arbiters of Hexis", "Cephalon Suda", "The Perrin Sequence", "Red Veil", "Conclave", "Cephalon Simaris", "Operational Supply", "The Quills", "Vox Solaris", "Ventkids", "Ostron", "Solaris United", "Entrati", "The Holdfasts", "NecraLoid", "Kahl's Garrison", "Arbitrations", "Nokko", "Hollvania", "Hollvania Central Mall"];

export function extractInlinePriceMeta(text: string): string | null {
    const normalized = String(text ?? "").replace(/\s+/g, " ").trim();
    if (!normalized) return null;
    const match = normalized.match(/\b\d[\d,]*(?:\.\d+)?\s*(standing|credits|credit|platinum|ducats|steel essence|nightwave cred(?:s)?|aya|regal aya|pathos clamps?)\b/i);
    if (!match) return null;
    return match[0].replace(/\bcredit\b/i, "Credits").replace(/\bcredits\b/i, "Credits").replace(/\bstanding\b/i, "Standing").replace(/\bplatinum\b/i, "Platinum").replace(/\bducats\b/i, "Ducats").replace(/\bsteel essence\b/i, "Steel Essence").replace(/\bnightwave cred(?:s)?\b/i, "Nightwave Creds").replace(/\baya\b/i, "Aya").replace(/\bregal aya\b/i, "Regal Aya").replace(/\bpathos clamps?\b/i, "Pathos Clamps");
}

export function classifySourceFamilyFromCatalog(sourceId: string, label: string): Exclude<SourceFamily, "all"> {
    const sid = String(sourceId ?? "").toLowerCase(); const normalized = String(label ?? "").toLowerCase();
    if (sid === "data:crafting") return "crafting";
    if (sid.startsWith("data:vendor/") || normalized.startsWith("syndicate vendor:")) return "vendor";
    if (sid.startsWith("data:market/")) return "market";
    if (sid.startsWith("data:quest/")) return "quest";
    if (sid === "data:conclave" || sid.startsWith("data:conclave/") || normalized.includes("conclave")) return "activity";
    if (sid.startsWith("data:cache:") || sid.startsWith("data:caches/") || normalized.includes("cache")) return "cache";
    if (sid.startsWith("data:missionreward/") || sid.includes("missionreward/") || sid.includes("missionreward:") || sid.startsWith("data:node/") || sid.startsWith("data:drop:node:") || sid.startsWith("data:bounty/") || normalized.includes("mission reward") || normalized.includes("bounty") || normalized.includes("rotation ") || normalized.includes("cascade") || normalized.includes("flood") || normalized.includes("survival") || normalized.includes("defense")) return "mission";
    if (sid.includes("relic") || normalized.includes("relic")) return "relic";
    if (sid.startsWith("data:activity/") || sid.startsWith("data:events/") || normalized.includes("circuit") || normalized.includes("sortie") || normalized.includes("sanctuary") || normalized.includes("eidolon") || normalized.includes("arbitration") || normalized.includes("invasion")) return "activity";
    if (sid.startsWith("src:") || sid.startsWith("data:enemy/") || sid.startsWith("data:enemyitem/") || sid.startsWith("data:resourcebyavatar/") || normalized.startsWith("resource drop (avatar):") || normalized.startsWith("additional drop (avatar):") || normalized.startsWith("enemy item drop:") || normalized.startsWith("enemy drop:") || normalized.startsWith("enemy:")) return "enemy";
    if (!normalized.includes("/") && !normalized.includes(",") && !normalized.includes(":")) return "enemy";
    return "other";
}

export function classifySourceFamilyFromDropLocation(location: string): Exclude<SourceFamily, "all"> {
    const normalized = String(location ?? "").trim(); const lower = normalized.toLowerCase();
    if (!normalized) return "other"; if (lower.includes("cache")) return "cache"; if (normalized.includes("Relic")) return "relic"; if (lower.includes("conclave")) return "activity";
    if (lower.includes("bounty") || lower.includes("rotation ") || lower.includes("cascade") || lower.includes("flood") || lower.includes("armageddon")) return "mission";
    if (/^[A-Z][a-zA-Z ]+\/[A-Z]/.test(normalized) || normalized.startsWith("Duviri/")) return "mission";
    const commaIndex = normalized.indexOf(", "); if (commaIndex > 0 && KNOWN_VENDOR_PREFIXES.some((vendor) => normalized.slice(0, commaIndex).startsWith(vendor))) return "vendor";
    if (lower.includes("sortie") || lower.includes("sanctuary") || lower.includes("arbitration") || lower.includes("circuit")) return "activity";
    if (!normalized.includes("/") && !normalized.includes(", ")) return "enemy";
    return "other";
}
function normalizeEntryToken(value: string | undefined): string {
    const normalized = String(value ?? "").toLowerCase().replace(/\s+/g, " ").replace(/[(),]/g, " ").trim();
    const vendorMatch = normalized.match(/data:vendor\/[^|\s]+/);
    return vendorMatch ? normalized.replace(vendorMatch[0], canonicalizeVendorSourceId(vendorMatch[0])) : normalized;
}
function familyPriority(family: Exclude<SourceFamily, "all">): number { return ({ vendor: 9, market: 8, mission: 7, cache: 6, relic: 5, enemy: 4, activity: 3, quest: 2, crafting: 1, other: 0 })[family] ?? 0; }
export function dedupeGroupedSourceEntries(entries: GroupedSourceEntry[]): GroupedSourceEntry[] {
    const merged = new Map<string, GroupedSourceListEntry>();
    entries.forEach((entry, index) => {
        const sourceId = entry.id.startsWith("catalog:") ? entry.id.slice("catalog:".length) : "";
        const canonicalSource = sourceId.startsWith("data:vendor/") ? canonicalizeVendorSourceId(sourceId) : "";
        const key = entry.dedupeKey
            ? `explicit|${normalizeEntryToken(entry.dedupeKey)}`
            : canonicalSource
                ? `source|${canonicalSource}`
                : [normalizeEntryToken(entry.title), normalizeEntryToken(entry.subtitle), normalizeEntryToken(entry.meta)].join("|");
        const candidate = { ...entry, _sortIndex: index }; const existing = merged.get(key);
        if (!existing) { merged.set(key, candidate); return; }
        const preferred = familyPriority(candidate.family) > familyPriority(existing.family) || ((candidate.sortValue ?? Number.NEGATIVE_INFINITY) > (existing.sortValue ?? Number.NEGATIVE_INFINITY)) || (Boolean(candidate.meta) && !existing.meta) || (Boolean(candidate.href) && !existing.href) ? candidate : existing;
        const secondary = preferred === candidate ? existing : candidate; const badgeMap = new Map<string, GroupedSourceBadge>();
        for (const badge of [...(preferred.badges ?? []), ...(secondary.badges ?? [])]) badgeMap.set(`${badge.label}|${badge.tone ?? "neutral"}`, badge);
        merged.set(key, { ...preferred, meta: preferred.meta ?? secondary.meta, sortValue: preferred.sortValue ?? secondary.sortValue, href: preferred.href ?? secondary.href, badges: [...badgeMap.values()], _sortIndex: Math.min(existing._sortIndex, candidate._sortIndex) });
    });
    return [...merged.values()].sort((a, b) => a._sortIndex - b._sortIndex);
}
