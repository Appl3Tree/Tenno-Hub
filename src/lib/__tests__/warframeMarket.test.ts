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
    loadMarketPrices,
    lookupExactDucats,
    lookupMarketPrice,
    resolveInvasionWeaponMarketSlug,
    summarizeWarframeMarketCandles,
    type FullMarketPriceSnapshot,
    type InvasionMarketPriceSnapshot,
} from "../warframeMarket";

afterEach(() => {
    __resetWarframeMarketCacheForTests();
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
});
