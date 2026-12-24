import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
    INVASION_WEAPON_MARKET_ITEMS,
    summarizeWarframeMarketCandles,
    type InvasionMarketPriceSnapshot,
    type WarframeMarketPriceSummary,
} from "../src/lib/warframeMarket";

const OUTPUT_PATH = resolve("public/data/invasion-market-prices.v1.json");
const REQUEST_SPACING_MS = 400; // <= 2.5 req/s, respecting warframe.market's 3 req/s limit
const MARKET_HEADERS = {
    Accept: "application/json",
    "User-Agent": "Tenno-Hub/1.0 (https://appl3tree.github.io/Tenno-Hub/)",
    Platform: "pc",
    Language: "en",
    Crossplay: "true",
};

function sleep(ms: number): Promise<void> {
    return new Promise((resolvePromise) => {
        setTimeout(resolvePromise, ms);
    });
}

async function fetchItemPrice(slug: string, displayName: string): Promise<WarframeMarketPriceSummary | null> {
    const statsUrl = `https://api.warframe.market/v1/items/${encodeURIComponent(slug)}/statistics`;
    try {
        const res = await fetch(statsUrl, { headers: MARKET_HEADERS });
        if (res.ok) {
            const raw: unknown = await res.json();
            const closed = raw && typeof raw === "object" && "payload" in raw
                && raw.payload && typeof raw.payload === "object" && "statistics_closed" in raw.payload
                && raw.payload.statistics_closed && typeof raw.payload.statistics_closed === "object"
                ? raw.payload.statistics_closed
                : null;
            const summary48h = summarizeWarframeMarketCandles(closed && "48hours" in closed ? closed["48hours"] : undefined);
            const summary90d = summarizeWarframeMarketCandles(closed && "90days" in closed ? closed["90days"] : undefined);

            let avgPrice: number | null = null;
            let priceWindow: "48h" | "90d" | null = null;
            if (summary48h.avgPrice !== null && summary48h.volume >= 3) {
                avgPrice = summary48h.avgPrice;
                priceWindow = "48h";
            } else if (summary90d.avgPrice !== null && summary90d.volume > 0) {
                avgPrice = summary90d.avgPrice;
                priceWindow = "90d";
            } else if (summary48h.avgPrice !== null) {
                avgPrice = summary48h.avgPrice;
                priceWindow = "48h";
            }

            if (avgPrice !== null) {
                return {
                    slug,
                    name: displayName,
                    avgPrice,
                    priceWindow,
                    avgPrice48h: summary48h.avgPrice,
                    median48h: summary48h.medianPrice,
                    volume48h: summary48h.volume,
                    avgPrice90d: summary90d.avgPrice,
                    median90d: summary90d.medianPrice,
                    volume90d: summary90d.volume,
                    marketUrl: `https://warframe.market/items/${slug}`,
                };
            }
        }
    } catch {
        // Fall through to v2 top online sell orders fallback.
    }

    await sleep(REQUEST_SPACING_MS);

    try {
        const topUrl = `https://api.warframe.market/v2/orders/item/${encodeURIComponent(slug)}/top`;
        const topRes = await fetch(topUrl, { headers: MARKET_HEADERS });
        if (!topRes.ok) return null;
        const raw: unknown = await topRes.json();
        const sellOrders = raw && typeof raw === "object" && "data" in raw
            && raw.data && typeof raw.data === "object" && "sell" in raw.data && Array.isArray(raw.data.sell)
            ? raw.data.sell
            : [];
        const prices = sellOrders
            .map((order: unknown) => (
                order && typeof order === "object" && "platinum" in order
                && typeof order.platinum === "number" && Number.isFinite(order.platinum) && order.platinum > 0
                    ? order.platinum
                    : null
            ))
            .filter((p): p is number => p !== null);
        if (prices.length === 0) return null;
        const avgPrice = Math.round((prices.reduce((sum, p) => sum + p, 0) / prices.length) * 10) / 10;
        return {
            slug,
            name: displayName,
            avgPrice,
            priceWindow: "v2-top-sell",
            avgPrice48h: null,
            median48h: null,
            volume48h: 0,
            avgPrice90d: null,
            median90d: null,
            volume90d: 0,
            marketUrl: `https://warframe.market/items/${slug}`,
        };
    } catch {
        return null;
    }
}

async function main(): Promise<void> {
    const items: Record<string, WarframeMarketPriceSummary> = {};
    let succeeded = 0;

    for (let i = 0; i < INVASION_WEAPON_MARKET_ITEMS.length; i += 1) {
        const entry = INVASION_WEAPON_MARKET_ITEMS[i];
        if (i > 0) await sleep(REQUEST_SPACING_MS);
        const summary = await fetchItemPrice(entry.slug, entry.name);
        if (summary) {
            items[entry.slug] = summary;
            succeeded += 1;
        } else {
            console.warn(`[warframe.market] Could not fetch price for ${entry.slug}`);
        }
    }

    if (succeeded === 0) {
        throw new Error("Could not fetch any warframe.market invasion weapon prices; keeping existing snapshot.");
    }

    const snapshot: InvasionMarketPriceSnapshot = {
        schemaVersion: 1,
        source: "warframe.market",
        platform: "pc",
        generatedAtIso: new Date().toISOString(),
        itemCount: succeeded,
        items,
    };

    mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
    writeFileSync(OUTPUT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    console.log(`Wrote ${succeeded}/${INVASION_WEAPON_MARKET_ITEMS.length} invasion weapon market prices to ${OUTPUT_PATH}`);
}

void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
});
