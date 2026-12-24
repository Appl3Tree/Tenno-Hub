import { useSyncExternalStore } from "react";

export interface WarframeMarketPriceSummary {
    slug: string;
    name: string;
    avgPrice: number | null;
    priceWindow: "48h" | "90d" | "v2-top-sell" | null;
    avgPrice48h: number | null;
    median48h: number | null;
    volume48h: number;
    avgPrice90d: number | null;
    median90d: number | null;
    volume90d: number;
    marketUrl: string;
}

export interface InvasionMarketPriceSnapshot {
    schemaVersion: 1;
    source: "warframe.market";
    platform: "pc";
    generatedAtIso: string;
    itemCount: number;
    items: Record<string, WarframeMarketPriceSummary>;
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

function normalizeRewardLookupKey(raw: string): string {
    return raw
        .trim()
        // Strip leading/trailing count prefixes/suffixes like "1x ", "2× ", " x1"
        .replace(/^\d+\s*[x×]\s+/i, "")
        .replace(/\s+[x×]\s*\d+$/i, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

const SLUG_BY_NORMALIZED_NAME: ReadonlyMap<string, string> = (() => {
    const map = new Map<string, string>();
    for (const item of INVASION_WEAPON_MARKET_ITEMS) {
        map.set(normalizeRewardLookupKey(item.name), item.slug);
        map.set(normalizeRewardLookupKey(item.slug.replace(/_/g, " ")), item.slug);
        if (item.aliases) {
            for (const alias of item.aliases) {
                map.set(normalizeRewardLookupKey(alias), item.slug);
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
    const normalized = normalizeRewardLookupKey(rewardText);
    if (!normalized) return null;
    return SLUG_BY_NORMALIZED_NAME.get(normalized) ?? null;
}

export interface MarketStatCandleInput {
    readonly volume?: unknown;
    readonly wa_price?: unknown;
    readonly avg_price?: unknown;
    readonly median?: unknown;
}

export function summarizeWarframeMarketCandles(candles: unknown): {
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

export function formatMarketPriceTooltip(
    price: WarframeMarketPriceSummary,
    generatedAtIso?: string,
): string {
    const parts: string[] = [`${price.name} (warframe.market)`];
    if (price.avgPrice48h !== null) {
        parts.push(`48h avg: ${price.avgPrice48h}p (${price.volume48h} sold)`);
    }
    if (price.avgPrice90d !== null) {
        parts.push(`90d avg: ${price.avgPrice90d}p (${price.volume90d} sold)`);
    }
    if (price.priceWindow === "v2-top-sell" && price.avgPrice !== null) {
        parts.push(`Top online sell avg: ${price.avgPrice}p`);
    }
    if (generatedAtIso) {
        const parsed = Date.parse(generatedAtIso);
        if (Number.isFinite(parsed)) {
            parts.push(`Snapshot: ${new Date(parsed).toLocaleDateString()}`);
        }
    }
    return parts.join(" · ");
}

// ── Same-origin snapshot loader & React hook ─────────────────────────────────

type MarketListener = () => void;
const listeners = new Set<MarketListener>();
let cachedSnapshot: InvasionMarketPriceSnapshot | null = null;
let inflightLoad: Promise<InvasionMarketPriceSnapshot | null> | null = null;
let attemptedLoad = false;

function notifyListeners(): void {
    for (const listener of listeners) listener();
}

function getSnapshotUrl(): string {
    const baseUrl = typeof import.meta !== "undefined" && typeof import.meta.env?.BASE_URL === "string"
        ? import.meta.env.BASE_URL
        : "/";
    const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
    return `${normalizedBase}data/invasion-market-prices.v1.json`;
}

function isValidSnapshot(value: unknown): value is InvasionMarketPriceSnapshot {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const obj = value as Record<string, unknown>;
    return obj.schemaVersion === 1
        && typeof obj.generatedAtIso === "string"
        && Boolean(obj.items)
        && typeof obj.items === "object"
        && !Array.isArray(obj.items);
}

export async function loadInvasionMarketPrices(
    fetchFn: typeof fetch = fetch,
): Promise<InvasionMarketPriceSnapshot | null> {
    if (cachedSnapshot) return cachedSnapshot;
    if (inflightLoad) return inflightLoad;

    attemptedLoad = true;
    inflightLoad = (async () => {
        try {
            const res = await fetchFn(getSnapshotUrl(), { headers: { Accept: "application/json" } });
            if (!res.ok) return null;
            const parsed: unknown = await res.json();
            if (!isValidSnapshot(parsed)) return null;
            cachedSnapshot = parsed;
            notifyListeners();
            return cachedSnapshot;
        } catch {
            return null;
        } finally {
            inflightLoad = null;
        }
    })();

    return inflightLoad;
}

export function subscribeInvasionMarketPrices(listener: MarketListener): () => void {
    listeners.add(listener);
    if (!cachedSnapshot && !attemptedLoad && typeof window !== "undefined") {
        void loadInvasionMarketPrices();
    }
    return () => {
        listeners.delete(listener);
    };
}

export function getInvasionMarketPricesSnapshot(): InvasionMarketPriceSnapshot | null {
    return cachedSnapshot;
}

export function useInvasionMarketPrices(): InvasionMarketPriceSnapshot | null {
    return useSyncExternalStore(
        subscribeInvasionMarketPrices,
        getInvasionMarketPricesSnapshot,
        () => null,
    );
}

/** Test-only reset helper for deterministic unit tests. */
export function _resetInvasionMarketPricesCacheForTests(): void {
    cachedSnapshot = null;
    inflightLoad = null;
    attemptedLoad = false;
}
