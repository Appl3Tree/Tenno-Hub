import { afterEach, describe, expect, it, vi } from "vitest";
import {
    INVASION_WEAPON_MARKET_ITEMS,
    _resetInvasionMarketPricesCacheForTests,
    compareInvasionRewardPrices,
    formatMarketPriceTooltip,
    formatPlatPrice,
    loadInvasionMarketPrices,
    resolveInvasionWeaponMarketSlug,
    summarizeWarframeMarketCandles,
    type InvasionMarketPriceSnapshot,
} from "../warframeMarket";

afterEach(() => {
    _resetInvasionMarketPricesCacheForTests();
    vi.unstubAllGlobals();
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

    it("computes volume-weighted average and median prices from closed-sales candles", () => {
        const summary = summarizeWarframeMarketCandles([
            { volume: 2, wa_price: 10, median: 10 },
            { volume: 8, wa_price: 20, median: 20 },
            { volume: 0, wa_price: 999, median: 999 },
        ]);
        expect(summary).toEqual({
            avgPrice: 18,
            medianPrice: 18,
            volume: 10,
        });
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

    it("loads and caches the same-origin snapshot JSON once", async () => {
        const snapshot: InvasionMarketPriceSnapshot = {
            schemaVersion: 1,
            source: "warframe.market",
            platform: "pc",
            generatedAtIso: "2026-12-24T20:00:00.000Z",
            itemCount: 1,
            items: {
                sheev_blade: {
                    slug: "sheev_blade",
                    name: "Sheev Blade",
                    avgPrice: 12,
                    priceWindow: "90d",
                    avgPrice48h: null,
                    median48h: null,
                    volume48h: 0,
                    avgPrice90d: 12,
                    median90d: 12,
                    volume90d: 80,
                    marketUrl: "https://warframe.market/items/sheev_blade",
                },
            },
        };
        const fetchFn = vi.fn(async () => new Response(JSON.stringify(snapshot), { status: 200 }));
        const first = await loadInvasionMarketPrices(fetchFn as typeof fetch);
        const second = await loadInvasionMarketPrices(fetchFn as typeof fetch);
        expect(first).toEqual(snapshot);
        expect(second).toBe(first);
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });
});
