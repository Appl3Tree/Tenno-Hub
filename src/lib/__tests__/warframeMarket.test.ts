// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    INVASION_WEAPON_MARKET_ITEMS,
    __resetWarframeMarketCacheForTests,
    buildMarketPriceIndex,
    compareInvasionRewardPrices,
    computePlatPer100Ducats,
    computePlatPer10kStanding,
    formatMarketPriceTooltip,
    formatPlatPrice,
    loadInvasionMarketPrices,
    loadMarketPrices,
    lookupExactDucats,
    lookupMarketPrice,
    resolveInvasionWeaponMarketSlug,
    summarizeWarframeMarketCandles,
    useInvasionMarketPrices,
    type FullMarketPriceSnapshot,
    type InvasionMarketPriceSnapshot,
} from "../warframeMarket";

afterEach(() => {
    __resetWarframeMarketCacheForTests();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("warframeMarket invasion weapon part pricing", () => {
    it("resolves all 28 invasion weapon parts plus Wraith Twin Vipers aliases and ignores non-weapon resources", () => {
        expect(INVASION_WEAPON_MARKET_ITEMS).toHaveLength(28);
        for (const item of INVASION_WEAPON_MARKET_ITEMS) {
            expect(resolveInvasionWeaponMarketSlug(item.name)).toBe(item.slug);
            expect(resolveInvasionWeaponMarketSlug(`1x ${item.name}`)).toBe(item.slug);
        }

        // DE worldState aliases for Twin Vipers Wraith
        expect(resolveInvasionWeaponMarketSlug("Wraith Twin Vipers Barrel")).toBe("twin_vipers_wraith_barrels");
        expect(resolveInvasionWeaponMarketSlug("Wraith Twin Vipers Barrels")).toBe("twin_vipers_wraith_barrels");
        expect(resolveInvasionWeaponMarketSlug("Wraith Twin Vipers Receiver")).toBe("twin_vipers_wraith_receivers");
        expect(resolveInvasionWeaponMarketSlug("Wraith Twin Vipers Link")).toBe("twin_vipers_wraith_link");
        expect(resolveInvasionWeaponMarketSlug("Wraith Twin Vipers Blueprint")).toBe("twin_vipers_wraith_blueprint");

        // Resources and non-market invasion rewards must return null
        expect(resolveInvasionWeaponMarketSlug("3x Fieldron")).toBeNull();
        expect(resolveInvasionWeaponMarketSlug("3x Detonite Injector")).toBeNull();
        expect(resolveInvasionWeaponMarketSlug("3x Mutagen Mass")).toBeNull();
        expect(resolveInvasionWeaponMarketSlug("Orokin Catalyst Blueprint")).toBeNull();
        expect(resolveInvasionWeaponMarketSlug("Forma Blueprint")).toBeNull();
        expect(resolveInvasionWeaponMarketSlug("Mutalist Alad V Nav Coordinate")).toBeNull();
        expect(resolveInvasionWeaponMarketSlug("")).toBeNull();
    });

    it("computes volume-weighted average and median prices and supports mod_rank filtering", () => {
        const summary = summarizeWarframeMarketCandles([
            { volume: 2, wa_price: 10, median: 10, mod_rank: 0 },
            { volume: 8, wa_price: 20, median: 20, mod_rank: 0 },
            { volume: 5, wa_price: 120, median: 120, mod_rank: 10 },
            { volume: 0, wa_price: 999, median: 999, mod_rank: 0 },
        ]);
        expect(summary).toEqual({
            avgPrice: 52,
            medianPrice: 52,
            volume: 15,
        });

        const r0 = summarizeWarframeMarketCandles([
            { volume: 2, wa_price: 10, median: 10, mod_rank: 0 },
            { volume: 8, wa_price: 20, median: 20, mod_rank: 0 },
            { volume: 5, wa_price: 120, median: 120, mod_rank: 10 },
        ], 0);
        expect(r0).toEqual({ avgPrice: 18, medianPrice: 18, volume: 10 });

        const r10 = summarizeWarframeMarketCandles([
            { volume: 2, wa_price: 10, median: 10, mod_rank: 0 },
            { volume: 5, wa_price: 120, median: 120, mod_rank: 10 },
        ], 10);
        expect(r10).toEqual({ avgPrice: 120, medianPrice: 120, volume: 5 });

        expect(summarizeWarframeMarketCandles([])).toEqual({
            avgPrice: null,
            medianPrice: null,
            volume: 0,
        });
    });

    it("compares two invasion weapon part prices and picks the higher-value side with platinum delta", () => {
        const snapshot: InvasionMarketPriceSnapshot = {
            schemaVersion: 1,
            source: "warframe.market",
            platform: "pc",
            generatedAtIso: "2026-12-24T20:00:00.000Z",
            itemCount: 2,
            items: {
                dera_vandal_barrel: {
                    slug: "dera_vandal_barrel",
                    name: "Dera Vandal Barrel",
                    avgPrice: 18.2,
                    priceWindow: "48h",
                    avgPrice48h: 18.2,
                    median48h: 18,
                    volume48h: 12,
                    avgPrice90d: 17.5,
                    median90d: 17,
                    volume90d: 400,
                    marketUrl: "https://warframe.market/items/dera_vandal_barrel",
                },
                karak_wraith_blueprint: {
                    slug: "karak_wraith_blueprint",
                    name: "Karak Wraith Blueprint",
                    avgPrice: 8.7,
                    priceWindow: "48h",
                    avgPrice48h: 8.7,
                    median48h: 9,
                    volume48h: 9,
                    avgPrice90d: 9.1,
                    median90d: 9,
                    volume90d: 310,
                    marketUrl: "https://warframe.market/items/karak_wraith_blueprint",
                },
            },
        };

        const cmp = compareInvasionRewardPrices("Dera Vandal Barrel", "Karak Wraith Blueprint", snapshot);
        expect(cmp.betterSide).toBe("attacker");
        expect(cmp.deltaPlat).toBe(9.5);
        expect(cmp.attackerPrice?.slug).toBe("dera_vandal_barrel");
        expect(cmp.defenderPrice?.slug).toBe("karak_wraith_blueprint");

        const resourceVsWeapon = compareInvasionRewardPrices("3x Fieldron", "Dera Vandal Barrel", snapshot);
        expect(resourceVsWeapon.attackerPrice).toBeNull();
        expect(resourceVsWeapon.defenderPrice?.slug).toBe("dera_vandal_barrel");
        expect(resourceVsWeapon.betterSide).toBeNull();

        expect(formatMarketPriceTooltip(snapshot.items.dera_vandal_barrel, snapshot.generatedAtIso))
            .toContain("48h avg: 18.2p (12 sold)");
        expect(formatPlatPrice(10.3)).toBe("10.3p");
        expect(formatPlatPrice(12)).toBe("12p");
    });
});

it("does not fetch while disabled and retries a malformed invasion snapshot when the browser reconnects", async () => {
    const part = {
        slug: "dera_vandal_barrel",
        name: "Dera Vandal Barrel",
        avgPrice: 18.2,
        priceWindow: "48h",
        avgPrice48h: 18.2,
        median48h: 18,
        volume48h: 12,
        avgPrice90d: null,
        median90d: null,
        volume90d: 0,
        marketUrl: "https://warframe.market/items/dera_vandal_barrel",
    } satisfies InvasionMarketPriceSnapshot["items"][string];
    const snapshot: InvasionMarketPriceSnapshot = {
        schemaVersion: 1,
        source: "warframe.market",
        platform: "pc",
        generatedAtIso: "2026-12-24T20:00:00.000Z",
        itemCount: 1,
        items: { [part.slug]: part },
    };
    const fetchMock = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ ...snapshot, items: { [part.slug]: { ...part, gameRef: 12 } } }))
        .mockResolvedValueOnce(Response.json(snapshot));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    function InvasionPrice({ enabled }: { enabled: boolean }) {
        const market = useInvasionMarketPrices(enabled);
        const price = compareInvasionRewardPrices("Dera Vandal Barrel", null, market).attackerPrice?.avgPrice;
        return createElement("output", null, price == null ? "Price unavailable" : formatPlatPrice(price));
    }

    const container = document.createElement("div");
    const root = createRoot(container);
    try {
        await act(async () => root.render(createElement(InvasionPrice, { enabled: false })));
        expect(fetchMock).not.toHaveBeenCalled();
        await act(async () => root.render(createElement(InvasionPrice, { enabled: true })));
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await act(async () => { await loadInvasionMarketPrices(); });
        expect(container.textContent).toBe("Price unavailable");

        await act(async () => {
            window.dispatchEvent(new Event("online"));
            expect(fetchMock).toHaveBeenCalledTimes(2);
            await loadInvasionMarketPrices();
        });
        expect(container.textContent).toBe("18.2p");
        expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
            expect.stringMatching(/\/data\/invasion-market-prices\.v1\.json$/),
            expect.stringMatching(/\/data\/invasion-market-prices\.v1\.json$/),
        ]);
    } finally {
        await act(async () => root.unmount());
    }
});

describe("unified Warframe.market economy index", () => {
    const sampleFullSnapshot: FullMarketPriceSnapshot = {
        schemaVersion: 1,
        source: "warframe.market",
        platform: "pc",
        generatedAtIso: "2026-12-24T20:00:00.000Z",
        catalogCount: 4,
        pricedCount: 4,
        items: {
            primed_flow: {
                s: "primed_flow",
                n: "Primed Flow",
                g: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarPowerMaxModExpert",
                p: 34.5,
                w: "48h",
                v: 40,
                pm: 92,
                vm: 15,
                mr: 10,
            },
            arcane_energize: {
                s: "arcane_energize",
                n: "Arcane Energize",
                g: "/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyGainOnEnergyPickup",
                p: 15.2,
                w: "48h",
                v: 110,
                pm: 320,
                vm: 22,
                mr: 5,
            },
            frost_prime_chassis_blueprint: {
                s: "frost_prime_chassis_blueprint",
                n: "Frost Prime Chassis Blueprint",
                g: "/Lotus/Types/Recipes/WarframeRecipes/FrostPrimeChassisBlueprint",
                p: 12,
                w: "48h",
                v: 14,
                d: 25,
            },
            frost_prime_set: {
                s: "frost_prime_set",
                n: "Frost Prime Set",
                g: "/Lotus/Powersuits/Frost/FrostPrime",
                p: 52,
                w: "48h",
                v: 30,
                d: 175,
            },
        },
    };

    it("resolves items by exact Lotus gameRef (with or without catalog prefix), name, blueprint suffix, and Prime Set fallback", () => {
        const index = buildMarketPriceIndex({
            fullSnapshot: sampleFullSnapshot,
            wfInfoRows: [
                { name: "Frost Prime Chassis Blueprint", custom_avg: "18.4", today_vol: "12", yesterday_vol: "20" },
                { name: "Frost Prime Set", custom_avg: "58.9", today_vol: "40", yesterday_vol: "55" },
            ],
            livePrimeUpdatedAtIso: "2026-12-24T21:00:00.000Z",
        });

        // Exact gameRef match with mods: prefix + R0 & Max Rank pricing
        const mod = lookupMarketPrice(index, {
            catalogId: "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarPowerMaxModExpert",
            name: "Primed Flow",
        });
        expect(mod?.avgPrice).toBe(34.5);
        expect(mod?.maxRankAvgPrice).toBe(92);
        expect(mod?.maxRank).toBe(10);
        expect(formatMarketPriceTooltip(mod!)).toContain("R0 48h avg: 34.5p");
        expect(formatMarketPriceTooltip(mod!)).toContain("Max R10 avg: 92p");

        // Live WFInfo price overlays snapshot price while preserving exact 25D Ducat value & gameRef!
        const chassis = lookupMarketPrice(index, { name: "Frost Prime Chassis" });
        expect(chassis?.avgPrice).toBe(18.4);
        expect(chassis?.source).toBe("wfinfo-live");
        expect(chassis?.ducats).toBe(25);
        expect(lookupExactDucats(index, { name: "Frost Prime Chassis Blueprint" })).toBe(25);

        // Prime Set fallback for built Warframe/Weapon dossier
        const set = lookupMarketPrice(index, { name: "Frost Prime", allowPrimeSetFallback: true });
        expect(set?.slug).toBe("frost_prime_set");
        expect(set?.avgPrice).toBe(58.9);
        expect(set?.ducats).toBe(175);
    });

    it("computes Plat per 100 Ducats and Plat per 10k Standing ratios cleanly", () => {
        expect(computePlatPer100Ducats(18, 45)).toBe(40);
        expect(computePlatPer100Ducats(15, 100)).toBe(15);
        expect(computePlatPer100Ducats(null, 100)).toBeNull();
        expect(computePlatPer100Ducats(20, 0)).toBeNull();

        expect(computePlatPer10kStanding(14, 25_000)).toBe(5.6);
        expect(computePlatPer10kStanding(35, 125_000)).toBe(2.8);
        expect(computePlatPer10kStanding(10, 0)).toBeNull();
    });

    it.each(["HTTP 503", "malformed HTTP 200"])("retries the catalog after %s even if live Prime pricing already loaded", async (failure) => {
        vi.useFakeTimers();
        const start = Date.parse("2026-12-24T20:00:00.000Z");
        vi.setSystemTime(start);
        let fullRequests = 0;
        const firstCatalogResponse = failure === "HTTP 503" ? new Response("Offline", { status: 503 }) : Response.json({
            ...sampleFullSnapshot,
            items: {
                ...sampleFullSnapshot.items,
                frost_prime_set: { ...sampleFullSnapshot.items.frost_prime_set, g: 42 },
            },
        });
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.endsWith("/data/market-prices.v1.json")) {
                fullRequests++;
                return fullRequests === 1 ? firstCatalogResponse : Response.json(sampleFullSnapshot);
            }
            if (url.endsWith("/wfinfo/prices")) {
                return Response.json([{ name: "Frost Prime Chassis Blueprint", custom_avg: 19.5, today_vol: { toString: null } }]);
            }
            return new Response("Offline", { status: 503 });
        });
        vi.stubGlobal("fetch", fetchMock);

        const partial = await loadMarketPrices();
        expect(lookupMarketPrice(partial, { name: "Frost Prime Chassis Blueprint" })?.avgPrice).toBe(19.5);
        expect(lookupMarketPrice(partial, { name: "Primed Flow" })).toBeNull();
        expect(await loadMarketPrices()).toBe(partial);
        expect(fullRequests).toBe(1);

        vi.setSystemTime(start + 15_000);
        const recovered = await loadMarketPrices();
        expect(lookupMarketPrice(recovered, { name: "Primed Flow" })?.avgPrice).toBe(34.5);
        expect(lookupMarketPrice(recovered, { name: "Frost Prime Chassis Blueprint" })?.avgPrice).toBe(19.5);
        expect(fullRequests).toBe(2);
        expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/wfinfo/prices"))).toHaveLength(1);
    });

    it("loads and caches both full catalog snapshot and live WFInfo Prime prices in one unified call", async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("market-prices.v1.json")) {
                return new Response(JSON.stringify(sampleFullSnapshot), { status: 200 });
            }
            if (url.includes("wfinfo/prices")) {
                return new Response(JSON.stringify([
                    { name: "Frost Prime Chassis Blueprint", custom_avg: "19.5", today_vol: "10", yesterday_vol: "15" },
                ]), { status: 200 });
            }
            return new Response("not found", { status: 404 });
        });
        vi.stubGlobal("fetch", fetchMock);

        const first = await loadMarketPrices();
        const second = await loadMarketPrices();
        expect(first).not.toBeNull();
        expect(second).toBe(first);
        expect(lookupMarketPrice(first, { name: "Primed Flow" })?.avgPrice).toBe(34.5);
        expect(lookupMarketPrice(first, { name: "Frost Prime Chassis Blueprint" })?.avgPrice).toBe(19.5);
        expect(lookupMarketPrice(first, { name: "Frost Prime Chassis Blueprint" })?.ducats).toBe(25);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("populates observedAtIso per quote from snapshot generation time and live WFInfo timestamp", () => {
        const invasionSnapshot: InvasionMarketPriceSnapshot = {
            schemaVersion: 1,
            source: "warframe.market",
            platform: "pc",
            generatedAtIso: "2026-12-25T10:00:00.000Z",
            itemCount: 1,
            items: {
                dera_vandal_barrel: {
                    slug: "dera_vandal_barrel",
                    name: "Dera Vandal Barrel",
                    avgPrice: 18.2,
                    priceWindow: "48h",
                    avgPrice48h: 18.2,
                    median48h: 18,
                    volume48h: 9,
                    avgPrice90d: 17,
                    median90d: 17,
                    volume90d: 80,
                    marketUrl: "https://warframe.market/items/dera_vandal_barrel",
                },
            },
        };

        const index = buildMarketPriceIndex({
            fullSnapshot: sampleFullSnapshot,
            invasionSnapshot,
            wfInfoRows: [
                { name: "Frost Prime Chassis Blueprint", custom_avg: "18.4", today_vol: "12", yesterday_vol: "20" },
            ],
            livePrimeUpdatedAtIso: "2026-12-26T12:30:00.000Z",
        });

        expect(lookupMarketPrice(index, { name: "Primed Flow" })?.observedAtIso).toBe("2026-12-24T20:00:00.000Z");
        expect(lookupMarketPrice(index, { name: "Dera Vandal Barrel" })?.observedAtIso).toBe("2026-12-25T10:00:00.000Z");
        expect(lookupMarketPrice(index, { name: "Frost Prime Chassis Blueprint" })?.observedAtIso).toBe("2026-12-26T12:30:00.000Z");

        const emptyTsIndex = buildMarketPriceIndex({
            fullSnapshot: { ...sampleFullSnapshot, generatedAtIso: "   " },
            wfInfoRows: [
                { name: "Frost Prime Chassis Blueprint", custom_avg: "18.4" },
            ],
        });
        expect(lookupMarketPrice(emptyTsIndex, { name: "Primed Flow" })?.observedAtIso).toBeNull();
        expect(lookupMarketPrice(emptyTsIndex, { name: "Frost Prime Chassis Blueprint" })?.observedAtIso).toBeNull();
    });
});
