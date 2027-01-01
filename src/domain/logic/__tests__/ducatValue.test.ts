import { afterEach, describe, expect, it, vi } from "vitest";
import {
    DUCAT_QUOTE_MAX_AGE_MS,
    buildMarketPriceIndex,
    type FullMarketPriceSnapshot,
    type MarketPriceIndex,
} from "../../../lib/warframeMarket";
import {
    DEFAULT_DUCAT_PER_PLAT_THRESHOLD,
    DUCAT_THRESHOLD_STORAGE_KEY,
    MAX_DUCAT_PER_PLAT_THRESHOLD,
    compareDucatEvaluations,
    computeDucatsPerPlat,
    evaluateInventoryDucatRow,
    formatDucatsPerPlat,
    hasDucatCatalogQuotes,
    loadDucatThreshold,
    parseDucatThreshold,
    resolveDucatPartQuote,
    saveDucatThreshold,
    summarizeInventoryDucatPlan,
} from "../ducatValue";

const SNAPSHOT_ISO = "2026-12-24T20:00:00.000Z";
const NOW_FRESH_MS = Date.parse("2026-12-26T20:00:00.000Z");

function makeSnapshot(
    items: FullMarketPriceSnapshot["items"],
    generatedAtIso = SNAPSHOT_ISO,
): FullMarketPriceSnapshot {
    const count = Object.keys(items).length;
    return {
        schemaVersion: 1,
        source: "warframe.market",
        platform: "pc",
        generatedAtIso,
        catalogCount: count,
        pricedCount: count,
        items,
    };
}

function makeIndex(
    items: FullMarketPriceSnapshot["items"],
    opts?: {
        generatedAtIso?: string;
        wfInfoRows?: Parameters<typeof buildMarketPriceIndex>[0]["wfInfoRows"];
        livePrimeUpdatedAtIso?: string | null;
    },
): MarketPriceIndex {
    return buildMarketPriceIndex({
        fullSnapshot: makeSnapshot(items, opts?.generatedAtIso ?? SNAPSHOT_ISO),
        wfInfoRows: opts?.wfInfoRows,
        livePrimeUpdatedAtIso: opts?.livePrimeUpdatedAtIso,
    });
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("ducatValue threshold math and boundary semantics", () => {
    it("enforces strict > threshold for ducats and <= threshold for sell", () => {
        const refExact7 = "/Lotus/Types/Recipes/Weapons/PartExact7Blueprint";
        const refJustAbove7 = "/Lotus/Types/Recipes/Weapons/PartAbove7Blueprint";
        const refJustBelow7 = "/Lotus/Types/Recipes/Weapons/PartBelow7Blueprint";
        const refExact75 = "/Lotus/Types/Recipes/Weapons/PartExact75Blueprint";
        const refAbove75 = "/Lotus/Types/Recipes/Weapons/PartAbove75Blueprint";

        const index = makeIndex({
            part_exact_7: { s: "part_exact_7", n: "Part Exact 7", g: refExact7, p: 6.428571428571429, w: "48h", d: 45 },
            part_above_7: { s: "part_above_7", n: "Part Above 7", g: refJustAbove7, p: 6.4, w: "48h", d: 45 },
            part_below_7: { s: "part_below_7", n: "Part Below 7", g: refJustBelow7, p: 14.3, w: "48h", d: 100 },
            part_exact_75: { s: "part_exact_75", n: "Part Exact 7.5", g: refExact75, p: 2, w: "48h", d: 15 },
            part_above_75: { s: "part_above_75", n: "Part Above 7.5", g: refAbove75, p: 100 / 7.51, w: "48h", d: 100 },
        });

        // ratio === 7 => "sell"
        const exact7 = evaluateInventoryDucatRow({
            id: `items:${refExact7}`,
            label: "Part Exact 7",
            ownedCount: 1,
            marketIndex: index,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
        });
        expect(exact7?.ducatsPerPlat).toBe(7);
        expect(exact7?.verdict).toBe("sell");

        // ratio = 7.03125 > 7 => "ducats"
        const above7 = evaluateInventoryDucatRow({
            id: `items:${refJustAbove7}`,
            label: "Part Above 7",
            ownedCount: 1,
            marketIndex: index,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
        });
        expect(above7?.ducatsPerPlat).toBeCloseTo(7.03125, 10);
        expect(above7?.verdict).toBe("ducats");

        // ratio = 6.993... <= 7 => "sell"
        const below7 = evaluateInventoryDucatRow({
            id: `items:${refJustBelow7}`,
            label: "Part Below 7",
            ownedCount: 1,
            marketIndex: index,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
        });
        expect(below7?.ducatsPerPlat).toBeLessThan(7);
        expect(below7?.verdict).toBe("sell");

        // threshold = 0 => any positive price gives "ducats"
        const zeroThreshold = evaluateInventoryDucatRow({
            id: `items:${refJustBelow7}`,
            label: "Part Below 7",
            ownedCount: 1,
            marketIndex: index,
            threshold: 0,
            nowMs: NOW_FRESH_MS,
        });
        expect(zeroThreshold?.verdict).toBe("ducats");

        // Decimal threshold 7.5: 7.5 -> "sell", 7.51 -> "ducats"
        const exact75 = evaluateInventoryDucatRow({
            id: `items:${refExact75}`,
            label: "Part Exact 7.5",
            ownedCount: 1,
            marketIndex: index,
            threshold: 7.5,
            nowMs: NOW_FRESH_MS,
        });
        expect(exact75?.ducatsPerPlat).toBe(7.5);
        expect(exact75?.verdict).toBe("sell");

        const above75 = evaluateInventoryDucatRow({
            id: `items:${refAbove75}`,
            label: "Part Above 7.5",
            ownedCount: 1,
            marketIndex: index,
            threshold: 7.5,
            nowMs: NOW_FRESH_MS,
        });
        expect(above75?.ducatsPerPlat).toBeCloseTo(7.51, 10);
        expect(above75?.verdict).toBe("ducats");
    });

    it("computes and formats ducats-per-plat ratios cleanly", () => {
        expect(computeDucatsPerPlat(45, 3)).toBe(15);
        expect(computeDucatsPerPlat(0, 3)).toBeNull();
        expect(computeDucatsPerPlat(45, 0)).toBeNull();
        expect(computeDucatsPerPlat(45, -2)).toBeNull();
        expect(computeDucatsPerPlat(null, 5)).toBeNull();

        expect(formatDucatsPerPlat(15)).toBe("15");
        expect(formatDucatsPerPlat(22.5)).toBe("22.5");
        expect(formatDucatsPerPlat(14.2857)).toBe("14.29");
        expect(formatDucatsPerPlat(null)).toBe("—");
        expect(formatDucatsPerPlat(0)).toBe("—");
        expect(formatDucatsPerPlat(-3)).toBe("—");
        expect(formatDucatsPerPlat(Number.NaN)).toBe("—");
    });
});

describe("exact gameRef matching and Prime Set / non-ducat exclusion", () => {
    const partRef = "/Lotus/Types/Recipes/WarframeRecipes/FrostPrimeChassisBlueprint";
    const setRef = "/Lotus/Powersuits/Frost/FrostPrime";
    const modRef = "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarPowerMaxModExpert";
    const craftedComponentRef = "/Lotus/Types/Recipes/WarframeRecipes/FrostPrimeChassisComponent";

    const index = makeIndex({
        frost_prime_chassis_blueprint: {
            s: "frost_prime_chassis_blueprint",
            n: "Frost Prime Chassis Blueprint",
            g: partRef,
            p: 12,
            w: "48h",
            d: 25,
        },
        frost_prime_set: {
            s: "frost_prime_set",
            n: "Frost Prime Set",
            g: setRef,
            p: 52,
            w: "48h",
            d: 175,
        },
        primed_flow: {
            s: "primed_flow",
            n: "Primed Flow",
            g: modRef,
            p: 34.5,
            w: "48h",
        },
    });

    it("resolves exact Prime part by gameRef and excludes Prime Sets, non-ducat items, and unindexed crafted components", () => {
        expect(hasDucatCatalogQuotes(index)).toBe(true);
        expect(hasDucatCatalogQuotes(makeIndex({
            frost_prime_set: { s: "frost_prime_set", n: "Frost Prime Set", g: setRef, p: 52, w: "48h", d: 175 },
            primed_flow: { s: "primed_flow", n: "Primed Flow", g: modRef, p: 34.5, w: "48h" },
        }))).toBe(false);
        expect(hasDucatCatalogQuotes(null)).toBe(false);

        expect(resolveDucatPartQuote(index, `items:${partRef}`)?.slug).toBe("frost_prime_chassis_blueprint");
        expect(resolveDucatPartQuote(index, "custom-id", partRef)?.slug).toBe("frost_prime_chassis_blueprint");

        // Prime Set excluded even though it has ducats > 0 and exact gameRef
        expect(resolveDucatPartQuote(index, `items:${setRef}`)).toBeNull();
        // Non-ducat item excluded
        expect(resolveDucatPartQuote(index, `mods:${modRef}`)).toBeNull();
        // Crafted component with no market entry excluded (no name fallback)
        expect(resolveDucatPartQuote(index, `items:${craftedComponentRef}`)).toBeNull();
        expect(evaluateInventoryDucatRow({
            id: `items:${craftedComponentRef}`,
            label: "Frost Prime Chassis Blueprint",
            ownedCount: 2,
            marketIndex: index,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
        })).toBeNull();
    });
});

describe("quote freshness and missing/invalid price handling", () => {
    const partRef = "/Lotus/Types/Recipes/Weapons/BratonPrimeStockBlueprint";

    it("marks <= 7d snapshot quotes as current, live WFInfo overlay as current over stale snapshot, and > 7d as stale review with ratio retained", () => {
        const snapshotMs = Date.parse(SNAPSHOT_ISO);
        const index = makeIndex({
            braton_prime_stock: {
                s: "braton_prime_stock",
                n: "Braton Prime Stock",
                g: partRef,
                p: 5,
                w: "48h",
                d: 45,
            },
        });

        // Exactly 7d old => still "current"
        const exactBoundary = evaluateInventoryDucatRow({
            id: partRef,
            label: "Braton Prime Stock",
            ownedCount: 2,
            marketIndex: index,
            threshold: 7,
            nowMs: snapshotMs + DUCAT_QUOTE_MAX_AGE_MS,
        });
        expect(exactBoundary?.quoteStatus).toBe("current");
        expect(exactBoundary?.verdict).toBe("ducats");

        // > 7d old => "stale" and verdict "review", but ratio still computed for transparency
        const stale = evaluateInventoryDucatRow({
            id: partRef,
            label: "Braton Prime Stock",
            ownedCount: 2,
            marketIndex: index,
            threshold: 7,
            nowMs: snapshotMs + DUCAT_QUOTE_MAX_AGE_MS + 1,
        });
        expect(stale?.quoteStatus).toBe("stale");
        expect(stale?.verdict).toBe("review");
        expect(stale?.ducatsPerPlat).toBe(9);

        // Live WFInfo overlay is fresh even when underlying snapshot is > 7d old
        const staleSnapshotIso = "2026-12-01T00:00:00.000Z";
        const freshLiveIso = "2026-12-26T18:00:00.000Z";
        const liveOverlayIndex = makeIndex(
            {
                braton_prime_stock: {
                    s: "braton_prime_stock",
                    n: "Braton Prime Stock",
                    g: partRef,
                    p: 5,
                    w: "48h",
                    d: 45,
                },
            },
            {
                generatedAtIso: staleSnapshotIso,
                wfInfoRows: [{ name: "Braton Prime Stock", custom_avg: "4.5", today_vol: "10", yesterday_vol: "8" }],
                livePrimeUpdatedAtIso: freshLiveIso,
            },
        );
        const liveEval = evaluateInventoryDucatRow({
            id: partRef,
            label: "Braton Prime Stock",
            ownedCount: 1,
            marketIndex: liveOverlayIndex,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
        });
        expect(liveEval?.quoteStatus).toBe("current");
        expect(liveEval?.observedAtIso).toBe(freshLiveIso);
        expect(liveEval?.ducatsPerPlat).toBe(10);
        expect(liveEval?.verdict).toBe("ducats");
    });

    it("marks missing, zero, and negative prices as review with null ratio", () => {
        const refNull = "/Lotus/Types/Recipes/Weapons/NullPricePart";
        const refZero = "/Lotus/Types/Recipes/Weapons/ZeroPricePart";
        const refNeg = "/Lotus/Types/Recipes/Weapons/NegPricePart";

        const index = makeIndex({
            null_part: { s: "null_part", n: "Null Part", g: refNull, p: null, d: 45 },
            zero_part: { s: "zero_part", n: "Zero Part", g: refZero, p: 0, w: "48h", d: 45 },
            neg_part: { s: "neg_part", n: "Neg Part", g: refNeg, p: -3, w: "48h", d: 45 },
        });

        for (const [ref, label] of [[refNull, "Null Part"], [refZero, "Zero Part"], [refNeg, "Neg Part"]] as const) {
            const ev = evaluateInventoryDucatRow({
                id: ref,
                label,
                ownedCount: 1,
                marketIndex: index,
                threshold: 7,
                nowMs: NOW_FRESH_MS,
            });
            expect(ev?.quoteStatus).toBe("missing");
            expect(ev?.avgPrice).toBeNull();
            expect(ev?.ducatsPerPlat).toBeNull();
            expect(ev?.totalPlat).toBeNull();
            expect(ev?.verdict).toBe("review");
        }
    });
});

describe("verdict precedence and plan summary", () => {
    it("applies checking > keep > review > ducats/sell and excludes reserved/checking from convert/sell totals", () => {
        const refConvert = "/Lotus/Types/Recipes/Weapons/ConvertPart";
        const refSell = "/Lotus/Types/Recipes/Weapons/SellPart";
        const refReservedConvert = "/Lotus/Types/Recipes/Weapons/ReservedConvertPart";
        const refReservedSell = "/Lotus/Types/Recipes/Weapons/ReservedSellPart";
        const refChecking = "/Lotus/Types/Recipes/Weapons/CheckingPart";
        const refReview = "/Lotus/Types/Recipes/Weapons/ReviewPart";

        const index = makeIndex({
            convert_part: { s: "convert_part", n: "Convert Part", g: refConvert, p: 3, w: "48h", d: 45 },
            sell_part: { s: "sell_part", n: "Sell Part", g: refSell, p: 18.4, w: "48h", d: 45 },
            reserved_convert: { s: "reserved_convert", n: "Reserved Convert", g: refReservedConvert, p: 2, w: "48h", d: 100 },
            reserved_sell: { s: "reserved_sell", n: "Reserved Sell", g: refReservedSell, p: 50, w: "48h", d: 45 },
            checking_part: { s: "checking_part", n: "Checking Part", g: refChecking, p: 2, w: "48h", d: 100 },
            review_part: { s: "review_part", n: "Review Part", g: refReview, p: null, d: 15 },
        });

        const evConvert = evaluateInventoryDucatRow({
            id: refConvert,
            label: "Convert Part",
            ownedCount: 3,
            marketIndex: index,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
        })!;
        const evSell = evaluateInventoryDucatRow({
            id: refSell,
            label: "Sell Part",
            ownedCount: 2,
            marketIndex: index,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
        })!;
        const evReservedConvert = evaluateInventoryDucatRow({
            id: refReservedConvert,
            label: "Reserved Convert",
            ownedCount: 2,
            marketIndex: index,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
            reserved: true,
        })!;
        const evReservedSell = evaluateInventoryDucatRow({
            id: refReservedSell,
            label: "Reserved Sell",
            ownedCount: 1,
            marketIndex: index,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
            reserved: true,
        })!;
        const evChecking = evaluateInventoryDucatRow({
            id: refChecking,
            label: "Checking Part",
            ownedCount: 4,
            marketIndex: index,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
            reserved: true,
            protectionPending: true,
        })!;
        const evReview = evaluateInventoryDucatRow({
            id: refReview,
            label: "Review Part",
            ownedCount: 5,
            marketIndex: index,
            threshold: 7,
            nowMs: NOW_FRESH_MS,
        })!;

        expect(evConvert.verdict).toBe("ducats");
        expect(evSell.verdict).toBe("sell");
        expect(evReservedConvert.verdict).toBe("keep");
        expect(evReservedSell.verdict).toBe("keep");
        expect(evChecking.verdict).toBe("checking");
        expect(evReview.verdict).toBe("review");

        const summary = summarizeInventoryDucatPlan([
            evConvert,
            evSell,
            evReservedConvert,
            evReservedSell,
            evChecking,
            evReview,
        ]);

        expect(summary).toEqual({
            totalParts: 6,
            totalCopies: 3 + 2 + 2 + 1 + 4 + 5,
            totalOwnedDucats: (45 * 3) + (45 * 2) + (100 * 2) + (45 * 1) + (100 * 4) + (15 * 5),
            totalOwnedPlat: 9 + 36.8 + 4 + 50 + 8,
            convertParts: 1,
            convertCopies: 3,
            convertDucats: 135,
            sellParts: 1,
            sellCopies: 2,
            sellPlat: 36.8,
            keepParts: 3,
            keepCopies: 2 + 1 + 4,
            reviewParts: 1,
            reviewCopies: 5,
            checkingParts: 1,
        });

        // Multi-row sellPlat rounds once on the sum rather than accumulating per-row rounding drift.
        const driftIndex = makeIndex({
            drift_a: { s: "drift_a", n: "Drift A", g: "/Lotus/Types/Recipes/Weapons/DriftA", p: 2.15, w: "48h", d: 15 },
            drift_b: { s: "drift_b", n: "Drift B", g: "/Lotus/Types/Recipes/Weapons/DriftB", p: 2.15, w: "48h", d: 15 },
        });
        const evA = evaluateInventoryDucatRow({ id: "/Lotus/Types/Recipes/Weapons/DriftA", label: "Drift A", ownedCount: 3, marketIndex: driftIndex, threshold: 7, nowMs: NOW_FRESH_MS })!;
        const evB = evaluateInventoryDucatRow({ id: "/Lotus/Types/Recipes/Weapons/DriftB", label: "Drift B", ownedCount: 3, marketIndex: driftIndex, threshold: 7, nowMs: NOW_FRESH_MS })!;
        expect(summarizeInventoryDucatPlan([evA, evB]).sellPlat).toBe(12.9);
    });
});

describe("threshold parsing and localStorage persistence", () => {
    it("parses valid numbers and strings and rejects invalid/out-of-range inputs", () => {
        expect(parseDucatThreshold(7)).toBe(7);
        expect(parseDucatThreshold(0)).toBe(0);
        expect(parseDucatThreshold(-0)).toBe(0);
        expect(parseDucatThreshold(" 7.5 ")).toBe(7.5);
        expect(parseDucatThreshold(String(MAX_DUCAT_PER_PLAT_THRESHOLD))).toBe(MAX_DUCAT_PER_PLAT_THRESHOLD);

        expect(parseDucatThreshold("")).toBeNull();
        expect(parseDucatThreshold("   ")).toBeNull();
        expect(parseDucatThreshold("abc")).toBeNull();
        expect(parseDucatThreshold(Number.NaN)).toBeNull();
        expect(parseDucatThreshold(Number.POSITIVE_INFINITY)).toBeNull();
        expect(parseDucatThreshold(-0.1)).toBeNull();
        expect(parseDucatThreshold(MAX_DUCAT_PER_PLAT_THRESHOLD + 1)).toBeNull();
        expect(parseDucatThreshold(null)).toBeNull();
        expect(parseDucatThreshold(undefined)).toBeNull();
        expect(parseDucatThreshold(false)).toBeNull();
        expect(parseDucatThreshold([])).toBeNull();
    });

    it("loads and saves threshold safely across normal, corrupt, throwing, and SSR storage states", () => {
        const store = new Map<string, string>();
        const mockStorage = {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, value); },
        };
        vi.stubGlobal("localStorage", mockStorage);

        expect(loadDucatThreshold()).toBe(DEFAULT_DUCAT_PER_PLAT_THRESHOLD);

        saveDucatThreshold(9.25);
        expect(store.get(DUCAT_THRESHOLD_STORAGE_KEY)).toBe("9.25");
        expect(loadDucatThreshold()).toBe(9.25);

        // Invalid save is ignored
        saveDucatThreshold(-5);
        expect(store.get(DUCAT_THRESHOLD_STORAGE_KEY)).toBe("9.25");

        // Corrupt stored value falls back to default
        store.set(DUCAT_THRESHOLD_STORAGE_KEY, "not-a-number");
        expect(loadDucatThreshold()).toBe(DEFAULT_DUCAT_PER_PLAT_THRESHOLD);

        // Throwing storage fails safely
        vi.stubGlobal("localStorage", {
            getItem: () => { throw new Error("SecurityError"); },
            setItem: () => { throw new Error("QuotaExceededError"); },
        });
        expect(loadDucatThreshold()).toBe(DEFAULT_DUCAT_PER_PLAT_THRESHOLD);
        expect(() => saveDucatThreshold(8)).not.toThrow();

        // Missing localStorage (SSR) fails safely
        vi.stubGlobal("localStorage", undefined);
        expect(loadDucatThreshold()).toBe(DEFAULT_DUCAT_PER_PLAT_THRESHOLD);
        expect(() => saveDucatThreshold(8)).not.toThrow();
    });
});

describe("compareDucatEvaluations", () => {
    it("sorts finite ratios by direction, pushes null/undefined ratios to the end in both directions, and breaks ties by ducats desc then label", () => {
        const refA = "/Lotus/Types/Recipes/Weapons/PartA";
        const refB = "/Lotus/Types/Recipes/Weapons/PartB";
        const refC = "/Lotus/Types/Recipes/Weapons/PartC";
        const refNull = "/Lotus/Types/Recipes/Weapons/PartNull";

        const index = makeIndex({
            part_a: { s: "part_a", n: "Alpha", g: refA, p: 5, w: "48h", d: 100 }, // ratio 20, ducats 100
            part_b: { s: "part_b", n: "Beta", g: refB, p: 1.5, w: "48h", d: 15 }, // ratio 10, ducats 15
            part_c: { s: "part_c", n: "Gamma", g: refC, p: 4.5, w: "48h", d: 45 }, // ratio 10, ducats 45
            part_null: { s: "part_null", n: "Delta", g: refNull, p: null, d: 65 }, // ratio null
        });

        const rows = [
            { label: "Delta", ev: evaluateInventoryDucatRow({ id: refNull, label: "Delta", ownedCount: 1, marketIndex: index, threshold: 7, nowMs: NOW_FRESH_MS }) ?? undefined },
            { label: "Missing", ev: undefined },
            { label: "Beta", ev: evaluateInventoryDucatRow({ id: refB, label: "Beta", ownedCount: 1, marketIndex: index, threshold: 7, nowMs: NOW_FRESH_MS }) ?? undefined },
            { label: "Alpha", ev: evaluateInventoryDucatRow({ id: refA, label: "Alpha", ownedCount: 1, marketIndex: index, threshold: 7, nowMs: NOW_FRESH_MS }) ?? undefined },
            { label: "Gamma", ev: evaluateInventoryDucatRow({ id: refC, label: "Gamma", ownedCount: 1, marketIndex: index, threshold: 7, nowMs: NOW_FRESH_MS }) ?? undefined },
        ];

        const desc = [...rows].sort((x, y) => compareDucatEvaluations(x.ev, y.ev, "desc", x.label, y.label)).map((r) => r.label);
        expect(desc).toEqual(["Alpha", "Gamma", "Beta", "Delta", "Missing"]);

        const asc = [...rows].sort((x, y) => compareDucatEvaluations(x.ev, y.ev, "asc", x.label, y.label)).map((r) => r.label);
        expect(asc).toEqual(["Gamma", "Beta", "Alpha", "Delta", "Missing"]);
    });
});
