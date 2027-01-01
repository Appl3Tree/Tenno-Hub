import { useSyncExternalStore } from "react";

export const DUCAT_QUOTE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface WarframeMarketPriceSummary {
    slug: string;
    name: string;
    avgPrice: number | null;
    priceWindow: "48h" | "90d" | "v2-top-sell" | "wfinfo-live" | null;
    avgPrice48h: number | null;
    median48h: number | null;
    volume48h: number;
    avgPrice90d: number | null;
    median90d: number | null;
    volume90d: number;
    maxRankAvgPrice?: number | null;
    maxRankVolume?: number;
    maxRank?: number | null;
    ducats?: number | null;
    gameRef?: string;
    marketUrl: string;
    source?: "wfm-snapshot" | "wfinfo-live";
    observedAtIso?: string | null;
}

export interface InvasionMarketPriceSnapshot {
    schemaVersion: 1;
    source: "warframe.market";
    platform: "pc";
    generatedAtIso: string;
    itemCount: number;
    items: Record<string, WarframeMarketPriceSummary>;
}

/** Compact on-disk entry for public/data/market-prices.v1.json (all ~4,000 tradable WFM items). */
export interface CompactMarketCatalogEntry {
    /** warframe.market slug */
    s: string;
    /** Display name */
    n: string;
    /** Canonical /Lotus/... path from WFM v2/items */
    g?: string;
    /** Average price (R0 for ranked mods/arcanes, or unranked item price) */
    p: number | null;
    /** Price window code */
    w?: "48h" | "90d" | "top" | "wfinfo";
    /** 48h or daily sales volume */
    v?: number;
    /** 90d average price */
    p90?: number;
    /** 90d sales volume */
    v90?: number;
    /** Max-rank average price (Mods & Arcanes) */
    pm?: number;
    /** Max-rank sales volume */
    vm?: number;
    /** Max rank of the Mod or Arcane */
    mr?: number;
    /** Exact Ducat value (Prime parts & sets) */
    d?: number;
}

export interface FullMarketPriceSnapshot {
    schemaVersion: 1;
    source: "warframe.market";
    platform: "pc";
    generatedAtIso: string;
    catalogCount: number;
    pricedCount: number;
    items: Record<string, CompactMarketCatalogEntry>;
}

export interface MarketPriceIndex {
    generatedAtIso: string;
    livePrimeUpdatedAtIso: string | null;
    bySlug: ReadonlyMap<string, WarframeMarketPriceSummary>;
    byGameRef: ReadonlyMap<string, WarframeMarketPriceSummary>;
    byNormalizedName: ReadonlyMap<string, WarframeMarketPriceSummary>;
    /** Back-compat view for Invasion reward comparison helpers. */
    snapshot: InvasionMarketPriceSnapshot;
}

export interface InvasionMarketItemDef {
    readonly slug: string;
    readonly name: string;
    readonly aliases?: readonly string[];
}

/**
 * All 28 tradable Warframe Invasion weapon parts verified against api.warframe.market/v2/items.
 * Non-tradable invasion resources (Fieldron, Detonite Injector, Mutagen Mass, Forma, etc.)
 * are intentionally excluded so no market prices are shown or fetched for them.
 */
export const INVASION_WEAPON_MARKET_ITEMS: readonly InvasionMarketItemDef[] = [
    // Dera Vandal
    { slug: "dera_vandal_blueprint", name: "Dera Vandal Blueprint" },
    { slug: "dera_vandal_barrel", name: "Dera Vandal Barrel" },
    { slug: "dera_vandal_receiver", name: "Dera Vandal Receiver" },
    { slug: "dera_vandal_stock", name: "Dera Vandal Stock" },
    // Karak Wraith
    { slug: "karak_wraith_blueprint", name: "Karak Wraith Blueprint" },
    { slug: "karak_wraith_barrel", name: "Karak Wraith Barrel" },
    { slug: "karak_wraith_receiver", name: "Karak Wraith Receiver" },
    { slug: "karak_wraith_stock", name: "Karak Wraith Stock" },
    // Latron Wraith
    { slug: "latron_wraith_blueprint", name: "Latron Wraith Blueprint" },
    { slug: "latron_wraith_barrel", name: "Latron Wraith Barrel" },
    { slug: "latron_wraith_receiver", name: "Latron Wraith Receiver" },
    { slug: "latron_wraith_stock", name: "Latron Wraith Stock" },
    // Snipetron Vandal
    { slug: "snipetron_vandal_blueprint", name: "Snipetron Vandal Blueprint" },
    { slug: "snipetron_vandal_barrel", name: "Snipetron Vandal Barrel" },
    { slug: "snipetron_vandal_receiver", name: "Snipetron Vandal Receiver" },
    { slug: "snipetron_vandal_stock", name: "Snipetron Vandal Stock" },
    // Strun Wraith
    { slug: "strun_wraith_blueprint", name: "Strun Wraith Blueprint" },
    { slug: "strun_wraith_barrel", name: "Strun Wraith Barrel" },
    { slug: "strun_wraith_receiver", name: "Strun Wraith Receiver" },
    { slug: "strun_wraith_stock", name: "Strun Wraith Stock" },
    // Twin Vipers Wraith (DE worldState often uses "Wraith Twin Vipers ..." and singular Barrel/Receiver)
    {
        slug: "twin_vipers_wraith_blueprint",
        name: "Twin Vipers Wraith Blueprint",
        aliases: ["Wraith Twin Vipers Blueprint"],
    },
    {
        slug: "twin_vipers_wraith_barrels",
        name: "Twin Vipers Wraith Barrels",
        aliases: ["Twin Vipers Wraith Barrel", "Wraith Twin Vipers Barrels", "Wraith Twin Vipers Barrel"],
    },
    {
        slug: "twin_vipers_wraith_receivers",
        name: "Twin Vipers Wraith Receivers",
        aliases: ["Twin Vipers Wraith Receiver", "Wraith Twin Vipers Receivers", "Wraith Twin Vipers Receiver"],
    },
    {
        slug: "twin_vipers_wraith_link",
        name: "Twin Vipers Wraith Link",
        aliases: ["Wraith Twin Vipers Link"],
    },
    // Sheev
    { slug: "sheev_blueprint", name: "Sheev Blueprint" },
    { slug: "sheev_blade", name: "Sheev Blade" },
    { slug: "sheev_heatsink", name: "Sheev Heatsink" },
    { slug: "sheev_hilt", name: "Sheev Hilt" },
];

export function normalizeMarketLookupKey(raw: string): string {
    return raw
        .trim()
        // Strip leading/trailing count prefixes/suffixes like "1x ", "2× ", " x1"
        .replace(/^\d+\s*[x×]\s+/i, "")
        .replace(/\s+[x×]\s*\d+$/i, "")
        .toLowerCase()
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

export function normalizeMarketGameRef(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const stripped = raw
        .trim()
        .replace(/^(items|mods|arcanes|relics):/i, "")
        .trim();
    if (!stripped.startsWith("/")) return null;
    return stripped.toLowerCase();
}

const SLUG_BY_NORMALIZED_NAME: ReadonlyMap<string, string> = (() => {
    const map = new Map<string, string>();
    for (const item of INVASION_WEAPON_MARKET_ITEMS) {
        map.set(normalizeMarketLookupKey(item.name), item.slug);
        map.set(normalizeMarketLookupKey(item.slug.replace(/_/g, " ")), item.slug);
        if (item.aliases) {
            for (const alias of item.aliases) {
                map.set(normalizeMarketLookupKey(alias), item.slug);
            }
        }
    }
    return map;
})();

/**
 * Resolve an Invasion reward label (e.g. "Dera Vandal Barrel", "Wraith Twin Vipers Receiver")
 * to its verified warframe.market slug, or null for non-weapon resources.
 */
export function resolveInvasionWeaponMarketSlug(rewardText: string | null | undefined): string | null {
    if (!rewardText) return null;
    const normalized = normalizeMarketLookupKey(rewardText);
    if (!normalized) return null;
    return SLUG_BY_NORMALIZED_NAME.get(normalized) ?? null;
}

export interface MarketStatCandleInput {
    readonly volume?: unknown;
    readonly wa_price?: unknown;
    readonly avg_price?: unknown;
    readonly median?: unknown;
    readonly mod_rank?: unknown;
}

export function summarizeWarframeMarketCandles(
    candles: unknown,
    filterModRank?: number,
): {
    avgPrice: number | null;
    medianPrice: number | null;
    volume: number;
} {
    if (!Array.isArray(candles) || candles.length === 0) {
        return { avgPrice: null, medianPrice: null, volume: 0 };
    }
    let weightedSum = 0;
    let medianWeightedSum = 0;
    let medianVolume = 0;
    let totalVolume = 0;

    for (const entry of candles) {
        if (!entry || typeof entry !== "object") continue;
        const candle = entry as MarketStatCandleInput;
        if (filterModRank !== undefined) {
            const rank = typeof candle.mod_rank === "number" ? candle.mod_rank : 0;
            if (rank !== filterModRank) continue;
        }
        const vol = typeof candle.volume === "number" && Number.isFinite(candle.volume) && candle.volume > 0
            ? candle.volume
            : 0;
        const price = typeof candle.wa_price === "number" && Number.isFinite(candle.wa_price) && candle.wa_price > 0
            ? candle.wa_price
            : typeof candle.avg_price === "number" && Number.isFinite(candle.avg_price) && candle.avg_price > 0
                ? candle.avg_price
                : null;
        if (vol > 0 && price !== null) {
            weightedSum += price * vol;
            totalVolume += vol;
        }
        const med = typeof candle.median === "number" && Number.isFinite(candle.median) && candle.median > 0
            ? candle.median
            : null;
        if (vol > 0 && med !== null) {
            medianWeightedSum += med * vol;
            medianVolume += vol;
        }
    }

    return {
        avgPrice: totalVolume > 0 ? Math.round((weightedSum / totalVolume) * 10) / 10 : null,
        medianPrice: medianVolume > 0 ? Math.round((medianWeightedSum / medianVolume) * 10) / 10 : null,
        volume: totalVolume,
    };
}

export interface InvasionPriceComparison {
    attackerPrice: WarframeMarketPriceSummary | null;
    defenderPrice: WarframeMarketPriceSummary | null;
    betterSide: "attacker" | "defender" | "tie" | null;
    deltaPlat: number;
}

/**
 * Compare warframe.market average sales prices for both sides of an Invasion.
 * Only picks a winner when both sides are tradable weapon parts with valid average prices.
 */
export function compareInvasionRewardPrices(
    attackerRewardText: string | null | undefined,
    defenderRewardText: string | null | undefined,
    snapshot: InvasionMarketPriceSnapshot | null,
): InvasionPriceComparison {
    const attackerSlug = resolveInvasionWeaponMarketSlug(attackerRewardText);
    const defenderSlug = resolveInvasionWeaponMarketSlug(defenderRewardText);
    const attackerPrice = attackerSlug && snapshot ? (snapshot.items[attackerSlug] ?? null) : null;
    const defenderPrice = defenderSlug && snapshot ? (snapshot.items[defenderSlug] ?? null) : null;

    if (
        !attackerPrice || attackerPrice.avgPrice === null
        || !defenderPrice || defenderPrice.avgPrice === null
    ) {
        return { attackerPrice, defenderPrice, betterSide: null, deltaPlat: 0 };
    }

    const diff = Math.round((attackerPrice.avgPrice - defenderPrice.avgPrice) * 10) / 10;
    if (Math.abs(diff) < 0.5) {
        return { attackerPrice, defenderPrice, betterSide: "tie", deltaPlat: 0 };
    }
    return {
        attackerPrice,
        defenderPrice,
        betterSide: diff > 0 ? "attacker" : "defender",
        deltaPlat: Math.abs(diff),
    };
}

export function formatPlatPrice(avgPrice: number): string {
    const rounded = Math.round(avgPrice * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded}p` : `${rounded.toFixed(1)}p`;
}

/**
 * Compute Platinum per 100 Ducats (e.g. 45p for a 100D part => 45.0p/100D;
 * 18p for a 45D part => 40.0p/100D). Useful for deciding sell-for-plat vs melt-for-ducats
 * and ranking Baro Ki'Teer flips.
 */
export function computePlatPer100Ducats(
    avgPrice: number | null | undefined,
    ducats: number | null | undefined,
): number | null {
    if (
        typeof avgPrice !== "number" || !Number.isFinite(avgPrice) || avgPrice <= 0
        || typeof ducats !== "number" || !Number.isFinite(ducats) || ducats <= 0
    ) {
        return null;
    }
    return Math.round(((avgPrice / ducats) * 100) * 10) / 10;
}

/**
 * Compute Platinum per 10,000 Syndicate Standing (e.g. 14p for a 25,000 Standing augment => 5.6p/10k).
 */
export function computePlatPer10kStanding(
    avgPrice: number | null | undefined,
    standingCost: number | null | undefined,
): number | null {
    if (
        typeof avgPrice !== "number" || !Number.isFinite(avgPrice) || avgPrice <= 0
        || typeof standingCost !== "number" || !Number.isFinite(standingCost) || standingCost <= 0
    ) {
        return null;
    }
    return Math.round(((avgPrice / standingCost) * 10_000) * 10) / 10;
}

export function formatMarketPriceTooltip(
    price: WarframeMarketPriceSummary,
    generatedAtIso?: string,
): string {
    const parts: string[] = [`${price.name} (warframe.market)`];
    if (price.source === "wfinfo-live" && price.avgPrice !== null) {
        parts.push(`Live avg: ${formatPlatPrice(price.avgPrice)}${price.volume48h > 0 ? ` (${price.volume48h} vol)` : ""}`);
    } else {
        if (price.avgPrice48h !== null) {
            const rankLabel = typeof price.maxRank === "number" && price.maxRank > 0 ? "R0 " : "";
            parts.push(`${rankLabel}48h avg: ${formatPlatPrice(price.avgPrice48h)} (${price.volume48h} sold)`);
        }
        if (price.avgPrice90d !== null) {
            parts.push(`90d avg: ${formatPlatPrice(price.avgPrice90d)} (${price.volume90d} sold)`);
        }
        if (price.priceWindow === "v2-top-sell" && price.avgPrice !== null) {
            parts.push(`Top online sell avg: ${formatPlatPrice(price.avgPrice)}`);
        }
    }
    if (
        typeof price.maxRankAvgPrice === "number"
        && Number.isFinite(price.maxRankAvgPrice)
        && price.maxRankAvgPrice > 0
        && typeof price.maxRank === "number"
        && price.maxRank > 0
    ) {
        parts.push(`Max R${price.maxRank} avg: ${formatPlatPrice(price.maxRankAvgPrice)}${price.maxRankVolume ? ` (${price.maxRankVolume} sold)` : ""}`);
    }
    if (typeof price.ducats === "number" && price.ducats > 0) {
        const ppd = computePlatPer100Ducats(price.avgPrice, price.ducats);
        parts.push(
            ppd !== null
                ? `${price.ducats} Ducats (${formatPlatPrice(ppd)}/100D)`
                : `${price.ducats} Ducats`,
        );
    }
    if (generatedAtIso && price.source !== "wfinfo-live") {
        const parsed = Date.parse(generatedAtIso);
        if (Number.isFinite(parsed)) {
            parts.push(`Snapshot: ${new Date(parsed).toLocaleDateString()}`);
        }
    }
    return parts.join(" · ");
}

// ── Unified lookup helpers ───────────────────────────────────────────────────

export interface MarketLookupQuery {
    catalogId?: string | null;
    uniqueName?: string | null;
    name?: string | null;
    slug?: string | null;
    /** When true, also check "<name> Set" (useful on Warframe/Weapon dossiers where the whole Prime is traded as a Set). */
    allowPrimeSetFallback?: boolean;
}

/**
 * Resolve any Tenno Hub item, mod, arcane, prime part, relic, syndicate offering, or Baro item
 * to its warframe.market summary using exact gameRef first, then slug / normalized name / aliases.
 */
export function lookupMarketPrice(
    index: MarketPriceIndex | null | undefined,
    query: MarketLookupQuery,
): WarframeMarketPriceSummary | null {
    if (!index) return null;

    if (query.slug) {
        const bySlug = index.bySlug.get(query.slug.trim().toLowerCase());
        if (bySlug) return bySlug;
    }

    const gameRef = normalizeMarketGameRef(query.uniqueName) ?? normalizeMarketGameRef(query.catalogId);
    if (gameRef) {
        const exactRef = index.byGameRef.get(gameRef);
        if (exactRef) return exactRef;
    }

    if (query.name) {
        const norm = normalizeMarketLookupKey(query.name);
        if (norm) {
            const direct = index.byNormalizedName.get(norm);
            if (direct) return direct;

            // Invasion weapon alias resolution (e.g. "Wraith Twin Vipers Receiver")
            const invSlug = SLUG_BY_NORMALIZED_NAME.get(norm);
            if (invSlug) {
                const invEntry = index.bySlug.get(invSlug);
                if (invEntry) return invEntry;
            }

            // Prime component blueprint suffix normalization:
            // Warframe drop tables write "Frost Prime Chassis Blueprint" while WFM uses "Frost Prime Chassis Blueprint"
            // or for weapons "Braton Prime Barrel" vs "Braton Prime Barrel Blueprint".
            if (norm.endsWith(" blueprint")) {
                const withoutBp = norm.slice(0, -" blueprint".length).trim();
                const hit = index.byNormalizedName.get(withoutBp);
                if (hit) return hit;
            } else {
                const withBp = index.byNormalizedName.get(`${norm} blueprint`);
                if (withBp) return withBp;
            }

            // Relic normalization: "Lith A1 Relic" <-> "Lith A1 Intact"
            if (norm.endsWith(" relic")) {
                const baseRelic = norm.slice(0, -" relic".length).trim();
                const intactHit = index.byNormalizedName.get(`${baseRelic} intact`);
                if (intactHit) return intactHit;
            }

            // Prime Set fallback for full Prime Warframes / Weapons / Companions
            if (query.allowPrimeSetFallback && !norm.endsWith(" set")) {
                const setHit = index.byNormalizedName.get(`${norm} set`);
                if (setHit) return setHit;
            }
        }
    }

    return null;
}

export function lookupExactDucats(
    index: MarketPriceIndex | null | undefined,
    query: MarketLookupQuery,
): number | null {
    const hit = lookupMarketPrice(index, query);
    if (hit && typeof hit.ducats === "number" && Number.isFinite(hit.ducats) && hit.ducats >= 0) {
        return hit.ducats;
    }
    return null;
}

// ── Index builder & multi-source reactive store ──────────────────────────────

function normalizeObservedAtIso(raw: string | null | undefined): string | null {
    return typeof raw === "string" && raw.trim().length > 0 ? raw : null;
}

function expandCompactEntry(
    entry: CompactMarketCatalogEntry,
    observedAtIso: string | null = null,
): WarframeMarketPriceSummary {
    const priceWindow: WarframeMarketPriceSummary["priceWindow"] =
        entry.w === "48h"
            ? "48h"
            : entry.w === "90d"
                ? "90d"
                : entry.w === "top"
                    ? "v2-top-sell"
                    : entry.w === "wfinfo"
                        ? "wfinfo-live"
                        : null;
    return {
        slug: entry.s,
        name: entry.n,
        avgPrice: typeof entry.p === "number" && Number.isFinite(entry.p) ? entry.p : null,
        priceWindow,
        avgPrice48h: entry.w === "48h" && typeof entry.p === "number" ? entry.p : null,
        median48h: null,
        volume48h: typeof entry.v === "number" && Number.isFinite(entry.v) ? entry.v : 0,
        avgPrice90d: typeof entry.p90 === "number" && Number.isFinite(entry.p90)
            ? entry.p90
            : entry.w === "90d" && typeof entry.p === "number"
                ? entry.p
                : null,
        median90d: null,
        volume90d: typeof entry.v90 === "number" && Number.isFinite(entry.v90) ? entry.v90 : 0,
        maxRankAvgPrice: typeof entry.pm === "number" && Number.isFinite(entry.pm) ? entry.pm : null,
        maxRankVolume: typeof entry.vm === "number" && Number.isFinite(entry.vm) ? entry.vm : 0,
        maxRank: typeof entry.mr === "number" && Number.isFinite(entry.mr) ? entry.mr : null,
        ducats: typeof entry.d === "number" && Number.isFinite(entry.d) ? entry.d : null,
        gameRef: entry.g,
        marketUrl: `https://warframe.market/items/${entry.s}`,
        source: entry.w === "wfinfo" ? "wfinfo-live" : "wfm-snapshot",
        observedAtIso,
    };
}

export interface WfInfoPriceRow {
    readonly name?: unknown;
    readonly custom_avg?: unknown;
    readonly today_vol?: unknown;
    readonly yesterday_vol?: unknown;
}

export function buildMarketPriceIndex(args: {
    fullSnapshot?: FullMarketPriceSnapshot | null;
    invasionSnapshot?: InvasionMarketPriceSnapshot | null;
    wfInfoRows?: readonly WfInfoPriceRow[] | null;
    livePrimeUpdatedAtIso?: string | null;
}): MarketPriceIndex {
    const bySlug = new Map<string, WarframeMarketPriceSummary>();
    const byGameRef = new Map<string, WarframeMarketPriceSummary>();
    const byNormalizedName = new Map<string, WarframeMarketPriceSummary>();

    const register = (summary: WarframeMarketPriceSummary) => {
        bySlug.set(summary.slug.toLowerCase(), summary);
        const normName = normalizeMarketLookupKey(summary.name);
        if (normName) byNormalizedName.set(normName, summary);
        const ref = normalizeMarketGameRef(summary.gameRef);
        if (ref) byGameRef.set(ref, summary);
    };

    const fullObservedAtIso = normalizeObservedAtIso(args.fullSnapshot?.generatedAtIso);
    const invasionObservedAtIso = normalizeObservedAtIso(args.invasionSnapshot?.generatedAtIso);
    const snapshotObservedAtIso = fullObservedAtIso ?? invasionObservedAtIso;
    const liveObservedAtIso = normalizeObservedAtIso(args.livePrimeUpdatedAtIso);

    // 1. Base: full catalog snapshot (exact gameRefs, ducats, mods, arcanes, invasion parts, relics)
    if (args.fullSnapshot?.items) {
        for (const entry of Object.values(args.fullSnapshot.items)) {
            if (!entry || typeof entry.s !== "string" || typeof entry.n !== "string") continue;
            register(expandCompactEntry(entry, snapshotObservedAtIso));
        }
    }

    // 2. Invasion snapshot fallback / merge (guarantees Invasion parts always resolve even if full snapshot is absent)
    if (args.invasionSnapshot?.items) {
        for (const summary of Object.values(args.invasionSnapshot.items)) {
            if (!summary || typeof summary.slug !== "string") continue;
            const existing = bySlug.get(summary.slug.toLowerCase());
            if (!existing || existing.avgPrice === null) {
                register({
                    ...summary,
                    gameRef: existing?.gameRef ?? summary.gameRef,
                    ducats: existing?.ducats ?? summary.ducats ?? null,
                    source: "wfm-snapshot",
                    observedAtIso: invasionObservedAtIso ?? snapshotObservedAtIso,
                });
            }
        }
    }

    // 3. Live WFInfo Prime prices overlay (fresh browser-fetched WFM averages for all ~772 Prime Parts & Sets)
    if (Array.isArray(args.wfInfoRows)) {
        for (const row of args.wfInfoRows) {
            if (!row || typeof row.name !== "string") continue;
            const avgRaw = typeof row.custom_avg === "number"
                ? row.custom_avg
                : typeof row.custom_avg === "string"
                    ? Number(row.custom_avg)
                    : NaN;
            if (!Number.isFinite(avgRaw) || avgRaw <= 0) continue;
            const avgPrice = Math.round(avgRaw * 10) / 10;
            const today = row.today_vol;
            const yesterday = row.yesterday_vol;
            const volToday = typeof today === "number" || typeof today === "string" ? Number(today) : 0;
            const volYest = typeof yesterday === "number" || typeof yesterday === "string" ? Number(yesterday) : 0;
            const volume48h = (Number.isFinite(volToday) ? volToday : 0) + (Number.isFinite(volYest) ? volYest : 0);

            const normName = normalizeMarketLookupKey(row.name);
            const existing = byNormalizedName.get(normName)
                ?? (normName.endsWith(" blueprint")
                    ? byNormalizedName.get(normName.slice(0, -" blueprint".length).trim())
                    : byNormalizedName.get(`${normName} blueprint`));

            const slug = existing?.slug
                ?? row.name.trim().toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

            const merged: WarframeMarketPriceSummary = {
                slug,
                name: existing?.name ?? row.name.trim(),
                avgPrice,
                priceWindow: "wfinfo-live",
                avgPrice48h: avgPrice,
                median48h: existing?.median48h ?? null,
                volume48h: volume48h > 0 ? volume48h : (existing?.volume48h ?? 0),
                avgPrice90d: existing?.avgPrice90d ?? null,
                median90d: existing?.median90d ?? null,
                volume90d: existing?.volume90d ?? 0,
                maxRankAvgPrice: existing?.maxRankAvgPrice ?? null,
                maxRankVolume: existing?.maxRankVolume ?? 0,
                maxRank: existing?.maxRank ?? null,
                ducats: existing?.ducats ?? null,
                gameRef: existing?.gameRef,
                marketUrl: `https://warframe.market/items/${slug}`,
                source: "wfinfo-live",
                observedAtIso: liveObservedAtIso,
            };
            register(merged);
            // Also register the WFInfo exact name if it differs (e.g. with/without "Blueprint")
            if (normName && !byNormalizedName.has(normName)) {
                byNormalizedName.set(normName, merged);
            }
        }
    }

    // Build backward-compatible InvasionMarketPriceSnapshot view
    const invasionItems: Record<string, WarframeMarketPriceSummary> = {};
    for (const def of INVASION_WEAPON_MARKET_ITEMS) {
        const hit = bySlug.get(def.slug);
        if (hit) invasionItems[def.slug] = hit;
    }
    const generatedAtIso = args.fullSnapshot?.generatedAtIso
        ?? args.invasionSnapshot?.generatedAtIso
        ?? args.livePrimeUpdatedAtIso
        ?? "";

    return {
        generatedAtIso,
        livePrimeUpdatedAtIso: args.livePrimeUpdatedAtIso ?? null,
        bySlug,
        byGameRef,
        byNormalizedName,
        snapshot: {
            schemaVersion: 1,
            source: "warframe.market",
            platform: "pc",
            generatedAtIso,
            itemCount: Object.keys(invasionItems).length,
            items: invasionItems,
        },
    };
}

// ── Reactive client store ────────────────────────────────────────────────────

const WFINFO_PRICES_URL = "https://api.warframestat.us/wfinfo/prices";
const LIVE_PRIME_TTL_MS = 15 * 60 * 1000;
const MARKET_RETRY_DELAY_MS = 15_000;

type MarketListener = () => void;

function createPriceSubscriptions(load: (online?: boolean) => Promise<unknown>) {
    const listeners = new Set<MarketListener>();
    const onOnline = () => { void load(true); };
    return {
        subscribe(listener: MarketListener) {
            if (listeners.size === 0 && typeof window !== "undefined") window.addEventListener("online", onOnline);
            listeners.add(listener);
            void load();
            return () => {
                listeners.delete(listener);
                if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("online", onOnline);
            };
        },
        notify() {
            for (const listener of listeners) listener();
        },
        reset() {
            if (typeof window !== "undefined") window.removeEventListener("online", onOnline);
            listeners.clear();
        },
    };
}

let cachedFullSnapshot: FullMarketPriceSnapshot | null = null;
let cachedInvasionSnapshot: InvasionMarketPriceSnapshot | null = null;
let unifiedInvasionFallback: InvasionMarketPriceSnapshot | null = null;
let cachedWfInfoRows: WfInfoPriceRow[] | null = null;
let cachedWfInfoFetchedAt = 0;
let cachedIndex: MarketPriceIndex | null = null;

let inflightUnifiedLoad: Promise<MarketPriceIndex | null> | null = null;
let inflightInvasionLoad: Promise<InvasionMarketPriceSnapshot | null> | null = null;
let retryUnifiedAt = 0;
let retryInvasionAt = 0;

const marketSubscriptions = createPriceSubscriptions((online) => {
    if (online) retryUnifiedAt = 0;
    return loadMarketPrices();
});
const invasionSubscriptions = createPriceSubscriptions((online) => {
    if (online) retryInvasionAt = 0;
    return loadInvasionMarketPrices();
});

function rebuildCachedIndex(): void {
    cachedIndex = buildMarketPriceIndex({
        fullSnapshot: cachedFullSnapshot,
        invasionSnapshot: unifiedInvasionFallback,
        wfInfoRows: cachedWfInfoRows,
        livePrimeUpdatedAtIso: cachedWfInfoRows ? new Date(cachedWfInfoFetchedAt).toISOString() : null,
    });
    marketSubscriptions.notify();
}

function getBaseUrl(): string {
    const baseUrl = typeof import.meta !== "undefined" && typeof import.meta.env?.BASE_URL === "string"
        ? import.meta.env.BASE_URL
        : "/";
    return baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
}

async function fetchMarketJson(url: string): Promise<unknown> {
    try {
        const response = await fetch(url, { headers: { Accept: "application/json" } });
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
}

function isMarketRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function hasSnapshotItems(value: unknown): value is Record<string, unknown> & { items: Record<string, unknown> } {
    return isMarketRecord(value) && value.schemaVersion === 1 && value.source === "warframe.market"
        && value.platform === "pc" && typeof value.generatedAtIso === "string" && isMarketRecord(value.items);
}

function isFullMarketPriceSnapshot(value: unknown): value is FullMarketPriceSnapshot {
    if (!hasSnapshotItems(value) || typeof value.catalogCount !== "number" || typeof value.pricedCount !== "number") return false;
    for (const slug in value.items) {
        const item = value.items[slug];
        // Price fields are normalized by the index builder; it needs valid item identities.
        if (!isMarketRecord(item) || item.s !== slug || typeof item.n !== "string"
            || (item.g !== undefined && typeof item.g !== "string")
            || (item.p !== null && typeof item.p !== "number")) return false;
    }
    return true;
}

const INVASION_PRICE_FIELDS = ["avgPrice", "avgPrice48h", "avgPrice90d", "median48h", "median90d"] as const;

function isInvasionMarketPriceSnapshot(value: unknown): value is InvasionMarketPriceSnapshot {
    if (!hasSnapshotItems(value) || typeof value.itemCount !== "number") return false;
    for (const slug in value.items) {
        const item = value.items[slug];
        if (!isMarketRecord(item) || item.slug !== slug || typeof item.name !== "string"
            || (item.gameRef !== undefined && typeof item.gameRef !== "string")
            || typeof item.marketUrl !== "string" || typeof item.volume48h !== "number" || typeof item.volume90d !== "number") return false;
        for (const key of INVASION_PRICE_FIELDS) {
            if (item[key] !== null && typeof item[key] !== "number") return false;
        }
    }
    return true;
}

export function loadMarketPrices(force = false): Promise<MarketPriceIndex | null> {
    if (inflightUnifiedLoad) return inflightUnifiedLoad;
    const now = Date.now();
    const liveStale = !cachedWfInfoRows || now - cachedWfInfoFetchedAt >= LIVE_PRIME_TTL_MS;
    if (!force && ((cachedFullSnapshot && !liveStale) || now < retryUnifiedAt)) {
        return Promise.resolve(cachedIndex);
    }

    const fetchCatalog = async () => {
        if (!force && cachedFullSnapshot) return;
        const parsed = await fetchMarketJson(`${getBaseUrl()}data/market-prices.v1.json`);
        if (isFullMarketPriceSnapshot(parsed)) {
            cachedFullSnapshot = parsed;
            rebuildCachedIndex();
        } else if (!cachedFullSnapshot) {
            const fallback = await loadInvasionMarketPrices(force);
            if (fallback && fallback !== unifiedInvasionFallback) {
                unifiedInvasionFallback = fallback;
                rebuildCachedIndex();
            }
        }
    };

    const fetchLiveWfInfo = async () => {
        if (!force && !liveStale) return;
        const parsed = await fetchMarketJson(WFINFO_PRICES_URL);
        if (Array.isArray(parsed) && parsed.length > 0) {
            cachedWfInfoRows = parsed as WfInfoPriceRow[];
            cachedWfInfoFetchedAt = Date.now();
            rebuildCachedIndex();
        }
    };

    inflightUnifiedLoad = Promise.all([fetchCatalog(), fetchLiveWfInfo()])
        .then(() => cachedIndex)
        .finally(() => {
            retryUnifiedAt = Date.now() + MARKET_RETRY_DELAY_MS;
            inflightUnifiedLoad = null;
        });

    return inflightUnifiedLoad;
}

/** Load just the weapon-part snapshot needed to compare invasion rewards. */
export function loadInvasionMarketPrices(force = false): Promise<InvasionMarketPriceSnapshot | null> {
    if (inflightInvasionLoad) return inflightInvasionLoad;
    if (!force && (cachedInvasionSnapshot || Date.now() < retryInvasionAt)) return Promise.resolve(cachedInvasionSnapshot);
    inflightInvasionLoad = fetchMarketJson(`${getBaseUrl()}data/invasion-market-prices.v1.json`)
        .then((parsed) => {
            if (isInvasionMarketPriceSnapshot(parsed)) {
                cachedInvasionSnapshot = parsed;
                invasionSubscriptions.notify();
            }
            return cachedInvasionSnapshot;
        })
        .finally(() => {
            retryInvasionAt = Date.now() + MARKET_RETRY_DELAY_MS;
            inflightInvasionLoad = null;
        });
    return inflightInvasionLoad;
}

function getMarketIndexSnapshot(): MarketPriceIndex | null {
    return cachedIndex;
}

function getInvasionSnapshot(): InvasionMarketPriceSnapshot | null {
    return cachedInvasionSnapshot;
}

const getDisabledSnapshot = () => null;
const subscribeDisabled = () => () => {};

/**
 * React hook for the full Warframe.market economy index (live Prime prices + daily full catalog snapshot).
 */
export function useMarketPrices(): MarketPriceIndex | null {
    return useSyncExternalStore(marketSubscriptions.subscribe, getMarketIndexSnapshot, getMarketIndexSnapshot);
}

/** Read only the lightweight invasion snapshot, and only subscribe when enabled. */
export function useInvasionMarketPrices(enabled = true): InvasionMarketPriceSnapshot | null {
    return useSyncExternalStore(
        enabled ? invasionSubscriptions.subscribe : subscribeDisabled,
        enabled ? getInvasionSnapshot : getDisabledSnapshot,
        getDisabledSnapshot,
    );
}

export function __resetWarframeMarketCacheForTests(): void {
    cachedFullSnapshot = null;
    cachedInvasionSnapshot = null;
    unifiedInvasionFallback = null;
    cachedWfInfoRows = null;
    cachedWfInfoFetchedAt = 0;
    cachedIndex = null;
    inflightUnifiedLoad = null;
    inflightInvasionLoad = null;
    retryUnifiedAt = 0;
    retryInvasionAt = 0;
    marketSubscriptions.reset();
    invasionSubscriptions.reset();
}
