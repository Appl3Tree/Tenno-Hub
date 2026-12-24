import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
    INVASION_WEAPON_MARKET_ITEMS,
    normalizeMarketLookupKey,
    summarizeWarframeMarketCandles,
    type CompactMarketCatalogEntry,
    type FullMarketPriceSnapshot,
    type InvasionMarketPriceSnapshot,
    type WarframeMarketPriceSummary,
    type WfInfoPriceRow,
} from "../src/lib/warframeMarket";

const FULL_OUTPUT_PATH = resolve("public/data/market-prices.v1.json");
const INVASION_OUTPUT_PATH = resolve("public/data/invasion-market-prices.v1.json");
const WFM_V2_ITEMS_URL = "https://api.warframe.market/v2/items";
const WFINFO_PRICES_URL = "https://api.warframestat.us/wfinfo/prices";

// Polite <= 2.7 req/s spacing (warframe.market enforces 3 req/s).
const REQUEST_SPACING_MS = 370;
const MARKET_HEADERS = {
    Accept: "application/json",
    "User-Agent": "Tenno-Hub/1.0 (https://appl3tree.github.io/Tenno-Hub/)",
    Platform: "pc",
    Language: "en",
    Crossplay: "true",
};

interface WfmV2Item {
    id?: string;
    slug: string;
    gameRef?: string;
    tags?: string[];
    ducats?: number;
    maxRank?: number;
    i18n?: { en?: { name?: string } };
}

function sleep(ms: number): Promise<void> {
    return new Promise((res) => setTimeout(res, ms));
}

function loadExistingSnapshot(): FullMarketPriceSnapshot | null {
    if (!existsSync(FULL_OUTPUT_PATH)) return null;
    try {
        const raw = JSON.parse(readFileSync(FULL_OUTPUT_PATH, "utf8")) as FullMarketPriceSnapshot;
        if (raw && raw.schemaVersion === 1 && raw.items && typeof raw.items === "object") {
            return raw;
        }
    } catch {
        // Ignore corrupt/unreadable prior snapshot.
    }
    return null;
}

const INVASION_SLUG_SET = new Set(INVASION_WEAPON_MARKET_ITEMS.map((item) => item.slug));

function isPriorityItem(item: WfmV2Item): boolean {
    if (INVASION_SLUG_SET.has(item.slug)) return true;
    const tags = new Set(item.tags ?? []);
    const slug = item.slug.toLowerCase();
    // All Arcanes
    if (tags.has("arcane_enhancement")) return true;
    // All Primed, Galvanized, Archon, Corrupted, Nightmare, Amalgam, and Syndicate Augment mods
    if (tags.has("mod")) {
        if (tags.has("legendary") || tags.has("augment")) return true;
        if (slug.startsWith("primed_") || slug.startsWith("galvanized_") || slug.startsWith("archon_")) return true;
        if (slug.includes("corrupted") || tags.has("corrupted")) return true;
    }
    // Syndicate & Baro tradable weapons
    if (tags.has("syndicate") && tags.has("weapon")) return true;
    if (slug.startsWith("prisma_") || slug.startsWith("mara_") || slug.includes("_vandal") || slug.includes("_wraith")) {
        return true;
    }
    return false;
}

async function fetchJsonWithRetry(url: string, maxAttempts = 3): Promise<unknown | null> {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
            const res = await fetch(url, { headers: MARKET_HEADERS });
            if (res.status === 429 || res.status >= 500) {
                const backoff = attempt * 1500;
                await sleep(backoff);
                continue;
            }
            if (!res.ok) return null;
            return await res.json();
        } catch {
            if (attempt < maxAttempts) await sleep(attempt * 1000);
        }
    }
    return null;
}

async function fetchWfmItemStats(item: WfmV2Item): Promise<{
    p: number | null;
    w?: "48h" | "90d" | "top";
    v?: number;
    p90?: number;
    v90?: number;
    pm?: number;
    vm?: number;
    avg48h: number | null;
    med48h: number | null;
    med90d: number | null;
} | null> {
    const statsUrl = `https://api.warframe.market/v1/items/${encodeURIComponent(item.slug)}/statistics`;
    const raw = await fetchJsonWithRetry(statsUrl);
    if (!raw || typeof raw !== "object" || !("payload" in raw)) return null;
    const payload = raw.payload as { statistics_closed?: { "48hours"?: unknown; "90days"?: unknown } } | undefined;
    const closed = payload?.statistics_closed;
    if (!closed) return null;

    const maxRank = typeof item.maxRank === "number" && item.maxRank > 0 ? item.maxRank : null;

    // For ranked Mods & Arcanes, compute R0 and Max Rank separately so R0 prices aren't inflated by Max Rank trades.
    const r0_48h = summarizeWarframeMarketCandles(closed["48hours"], maxRank ? 0 : undefined);
    const r0_90d = summarizeWarframeMarketCandles(closed["90days"], maxRank ? 0 : undefined);

    // Fallback to all-ranks if an item has no R0 candles (rare, e.g. only traded maxed).
    const base48h = r0_48h.avgPrice !== null ? r0_48h : summarizeWarframeMarketCandles(closed["48hours"]);
    const base90d = r0_90d.avgPrice !== null ? r0_90d : summarizeWarframeMarketCandles(closed["90days"]);

    let p: number | null = null;
    let w: "48h" | "90d" | undefined;
    if (base48h.avgPrice !== null && base48h.volume >= 3) {
        p = base48h.avgPrice;
        w = "48h";
    } else if (base90d.avgPrice !== null && base90d.volume > 0) {
        p = base90d.avgPrice;
        w = "90d";
    } else if (base48h.avgPrice !== null) {
        p = base48h.avgPrice;
        w = "48h";
    }

    let pm: number | undefined;
    let vm: number | undefined;
    if (maxRank !== null) {
        const max48h = summarizeWarframeMarketCandles(closed["48hours"], maxRank);
        const max90d = summarizeWarframeMarketCandles(closed["90days"], maxRank);
        if (max48h.avgPrice !== null && max48h.volume >= 2) {
            pm = max48h.avgPrice;
            vm = max48h.volume;
        } else if (max90d.avgPrice !== null && max90d.volume > 0) {
            pm = max90d.avgPrice;
            vm = max90d.volume;
        } else if (max48h.avgPrice !== null) {
            pm = max48h.avgPrice;
            vm = max48h.volume;
        }
    }

    return {
        p,
        w,
        v: base48h.volume > 0 ? base48h.volume : undefined,
        p90: base90d.avgPrice !== null ? base90d.avgPrice : undefined,
        v90: base90d.volume > 0 ? base90d.volume : undefined,
        pm,
        vm,
        avg48h: base48h.avgPrice,
        med48h: base48h.medianPrice,
        med90d: base90d.medianPrice,
    };
}

async function main(): Promise<void> {
    const args = new Set(process.argv.slice(2));
    const priorityOnly = args.has("--priority");
    const limitArg = process.argv.find((a) => a.startsWith("--limit="));
    const maxFetches = limitArg ? Math.max(1, Number(limitArg.split("=")[1]) || 0) : Infinity;

    console.log(`[market-refresh] Starting mode=${priorityOnly ? "priority" : "full"} maxFetches=${Number.isFinite(maxFetches) ? maxFetches : "all"}`);

    // 1. Fetch full WFM v2/items catalog (~4,005 items with exact gameRef & ducats)
    const v2Raw = await fetchJsonWithRetry(WFM_V2_ITEMS_URL, 4);
    const v2Items: WfmV2Item[] = v2Raw && typeof v2Raw === "object" && "data" in v2Raw && Array.isArray(v2Raw.data)
        ? (v2Raw.data as WfmV2Item[])
        : [];
    if (v2Items.length === 0) {
        throw new Error("Could not fetch warframe.market v2/items catalog.");
    }
    console.log(`[market-refresh] Loaded ${v2Items.length} tradable items from WFM v2/items`);

    // 2. Fetch live WFInfo Prime prices in one single request (covers all ~772 Prime Parts & Sets immediately!)
    const wfInfoByName = new Map<string, { avg: number; vol: number }>();
    try {
        const wfRaw = await fetchJsonWithRetry(WFINFO_PRICES_URL, 2);
        if (Array.isArray(wfRaw)) {
            for (const row of wfRaw as WfInfoPriceRow[]) {
                if (!row || typeof row.name !== "string") continue;
                const avg = Number(row.custom_avg);
                if (!Number.isFinite(avg) || avg <= 0) continue;
                const vol = (Number(row.today_vol ?? 0) || 0) + (Number(row.yesterday_vol ?? 0) || 0);
                wfInfoByName.set(normalizeMarketLookupKey(row.name), {
                    avg: Math.round(avg * 10) / 10,
                    vol,
                });
            }
        }
        console.log(`[market-refresh] Loaded ${wfInfoByName.size} Prime prices from WFInfo`);
    } catch {
        console.warn("[market-refresh] WFInfo fetch unavailable; continuing with WFM statistics.");
    }

    // 3. Seed catalog entries (preserving existing snapshot prices for items skipped in --priority mode)
    const existing = loadExistingSnapshot();
    const items: Record<string, CompactMarketCatalogEntry> = {};
    const invasionItems: Record<string, WarframeMarketPriceSummary> = {};

    for (const item of v2Items) {
        const name = item.i18n?.en?.name?.trim() || item.slug;
        const prev = existing?.items[item.slug];
        const wfHit = wfInfoByName.get(normalizeMarketLookupKey(name));
        const entry: CompactMarketCatalogEntry = {
            s: item.slug,
            n: name,
            ...(item.gameRef ? { g: item.gameRef } : {}),
            p: wfHit ? wfHit.avg : (prev?.p ?? null),
            ...(wfHit ? { w: "wfinfo" as const, ...(wfHit.vol > 0 ? { v: wfHit.vol } : {}) } : prev?.w ? { w: prev.w } : {}),
            ...(!wfHit && prev?.v !== undefined ? { v: prev.v } : {}),
            ...(prev?.p90 !== undefined ? { p90: prev.p90 } : {}),
            ...(prev?.v90 !== undefined ? { v90: prev.v90 } : {}),
            ...(prev?.pm !== undefined ? { pm: prev.pm } : {}),
            ...(prev?.vm !== undefined ? { vm: prev.vm } : {}),
            ...(typeof item.maxRank === "number" && item.maxRank > 0 ? { mr: item.maxRank } : {}),
            ...(typeof item.ducats === "number" && item.ducats > 0 ? { d: item.ducats } : {}),
        };
        items[item.slug] = entry;
    }

    // 4. Select items to crawl directly against WFM v1/statistics
    //    Skip Prime parts already freshly priced by WFInfo unless doing a full crawl without WFInfo.
    const toCrawl = v2Items
        .filter((item) => {
            if (priorityOnly && !isPriorityItem(item)) return false;
            const name = item.i18n?.en?.name?.trim() || item.slug;
            const hasFreshWfInfo = wfInfoByName.has(normalizeMarketLookupKey(name));
            if (hasFreshWfInfo && !INVASION_SLUG_SET.has(item.slug)) return false;
            return true;
        })
        // Crawl Invasion parts first, then Arcanes & Primed/Galvanized mods, then everything else
        .sort((a, b) => {
            const score = (x: WfmV2Item) => {
                if (INVASION_SLUG_SET.has(x.slug)) return 0;
                const tags = x.tags ?? [];
                if (tags.includes("arcane_enhancement")) return 1;
                if (x.slug.startsWith("primed_") || x.slug.startsWith("galvanized_") || x.slug.startsWith("archon_")) return 2;
                if (tags.includes("syndicate")) return 3;
                if (tags.includes("mod")) return 4;
                if (tags.includes("relic")) return 5;
                return 6;
            };
            return score(a) - score(b);
        })
        .slice(0, maxFetches);

    console.log(`[market-refresh] Crawling ${toCrawl.length} items from warframe.market v1/statistics...`);

    let crawledSuccess = 0;
    for (let i = 0; i < toCrawl.length; i += 1) {
        const item = toCrawl[i];
        if (i > 0) await sleep(REQUEST_SPACING_MS);
        const stats = await fetchWfmItemStats(item);
        const entry = items[item.slug];
        if (stats && entry) {
            if (stats.p !== null) {
                entry.p = stats.p;
                entry.w = stats.w;
                if (stats.v !== undefined) entry.v = stats.v;
                if (stats.p90 !== undefined) entry.p90 = stats.p90;
                if (stats.v90 !== undefined) entry.v90 = stats.v90;
                crawledSuccess += 1;
            }
            if (stats.pm !== undefined) entry.pm = stats.pm;
            if (stats.vm !== undefined) entry.vm = stats.vm;

            if (INVASION_SLUG_SET.has(item.slug) && stats.p !== null) {
                invasionItems[item.slug] = {
                    slug: item.slug,
                    name: entry.n,
                    avgPrice: stats.p,
                    priceWindow: stats.w === "48h" ? "48h" : stats.w === "90d" ? "90d" : null,
                    avgPrice48h: stats.avg48h,
                    median48h: stats.med48h,
                    volume48h: stats.v ?? 0,
                    avgPrice90d: stats.p90 ?? null,
                    median90d: stats.med90d,
                    volume90d: stats.v90 ?? 0,
                    marketUrl: `https://warframe.market/items/${item.slug}`,
                };
            }
        }
        if ((i + 1) % 100 === 0 || i + 1 === toCrawl.length) {
            console.log(`[market-refresh] Progress: ${i + 1}/${toCrawl.length} (${crawledSuccess} priced)`);
        }
    }

    const pricedCount = Object.values(items).filter((entry) => entry.p !== null).length;
    if (pricedCount === 0) {
        throw new Error("Could not fetch any warframe.market prices; keeping existing snapshot.");
    }

    const generatedAtIso = new Date().toISOString();
    const fullSnapshot: FullMarketPriceSnapshot = {
        schemaVersion: 1,
        source: "warframe.market",
        platform: "pc",
        generatedAtIso,
        catalogCount: Object.keys(items).length,
        pricedCount,
        items,
    };

    mkdirSync(dirname(FULL_OUTPUT_PATH), { recursive: true });
    writeFileSync(FULL_OUTPUT_PATH, `${JSON.stringify(fullSnapshot)}\n`, "utf8");
    console.log(`[market-refresh] Wrote ${pricedCount}/${fullSnapshot.catalogCount} priced items to ${FULL_OUTPUT_PATH}`);

    // Also update invasion-market-prices.v1.json if we refreshed all 28 Invasion items
    if (Object.keys(invasionItems).length >= INVASION_WEAPON_MARKET_ITEMS.length) {
        const invasionSnapshot: InvasionMarketPriceSnapshot = {
            schemaVersion: 1,
            source: "warframe.market",
            platform: "pc",
            generatedAtIso,
            itemCount: Object.keys(invasionItems).length,
            items: invasionItems,
        };
        writeFileSync(INVASION_OUTPUT_PATH, `${JSON.stringify(invasionSnapshot, null, 2)}\n`, "utf8");
        console.log(`[market-refresh] Updated ${INVASION_OUTPUT_PATH} (${invasionSnapshot.itemCount} invasion items)`);
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
