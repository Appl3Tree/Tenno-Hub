import {
    DUCAT_QUOTE_MAX_AGE_MS,
    normalizeMarketGameRef,
    type MarketPriceIndex,
    type WarframeMarketPriceSummary,
} from "../../lib/warframeMarket";

export const DEFAULT_DUCAT_PER_PLAT_THRESHOLD = 7;
export const MAX_DUCAT_PER_PLAT_THRESHOLD = 10000;
export const DUCAT_THRESHOLD_STORAGE_KEY = "tnh.inventory.ducatPerPlatThreshold.v1";

export type DucatVerdict = "ducats" | "sell" | "keep" | "checking" | "review";
export type DucatViewMode = "all" | "ducats" | "sell" | "keep" | "review";
export type DucatQuoteStatus = "current" | "stale" | "missing";

export interface InventoryDucatEvaluation {
    id: string;
    label: string;
    ownedCount: number;
    ducats: number;
    avgPrice: number | null;
    ducatsPerPlat: number | null;
    totalDucats: number;
    totalPlat: number | null;
    quoteStatus: DucatQuoteStatus;
    verdict: DucatVerdict;
    reserved: boolean;
    price: WarframeMarketPriceSummary;
    observedAtIso: string | null;
}

export interface InventoryDucatSummary {
    totalParts: number;
    totalCopies: number;
    totalOwnedDucats: number;
    totalOwnedPlat: number;
    convertParts: number;
    convertCopies: number;
    convertDucats: number;
    sellParts: number;
    sellCopies: number;
    sellPlat: number;
    keepParts: number;
    keepCopies: number;
    reviewParts: number;
    reviewCopies: number;
    checkingParts: number;
}

export function parseDucatThreshold(raw: unknown): number | null {
    let parsed: number;
    if (typeof raw === "number") {
        parsed = raw;
    } else if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (trimmed.length === 0) return null;
        parsed = Number(trimmed);
    } else {
        return null;
    }

    if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_DUCAT_PER_PLAT_THRESHOLD) {
        return null;
    }
    return parsed === 0 ? 0 : parsed;
}

export function loadDucatThreshold(): number {
    try {
        const storage = globalThis.localStorage;
        if (!storage) return DEFAULT_DUCAT_PER_PLAT_THRESHOLD;
        return parseDucatThreshold(storage.getItem(DUCAT_THRESHOLD_STORAGE_KEY)) ?? DEFAULT_DUCAT_PER_PLAT_THRESHOLD;
    } catch {
        return DEFAULT_DUCAT_PER_PLAT_THRESHOLD;
    }
}

export function saveDucatThreshold(value: number): void {
    const parsed = parseDucatThreshold(value);
    if (parsed === null) return;
    try {
        const storage = globalThis.localStorage;
        if (!storage) return;
        storage.setItem(DUCAT_THRESHOLD_STORAGE_KEY, String(parsed));
    } catch {
        // Ignore SSR / private-mode / quota errors.
    }
}

export function computeDucatsPerPlat(
    ducats: number | null | undefined,
    avgPrice: number | null | undefined,
): number | null {
    if (
        typeof ducats !== "number"
        || !Number.isFinite(ducats)
        || ducats <= 0
        || typeof avgPrice !== "number"
        || !Number.isFinite(avgPrice)
        || avgPrice <= 0
    ) {
        return null;
    }
    const ratio = ducats / avgPrice;
    return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}

export function formatDucatsPerPlat(ratio: number | null | undefined): string {
    if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0) {
        return "—";
    }
    return String(Math.round(ratio * 100) / 100);
}

function isDucatPartSummary(
    summary: WarframeMarketPriceSummary | null | undefined,
): summary is WarframeMarketPriceSummary & { ducats: number } {
    return Boolean(
        summary
        && !summary.slug.toLowerCase().endsWith("_set")
        && typeof summary.ducats === "number"
        && Number.isFinite(summary.ducats)
        && summary.ducats > 0,
    );
}

export function resolveDucatPartQuote(
    index: MarketPriceIndex | null | undefined,
    id: string,
    path?: string | null,
): (WarframeMarketPriceSummary & { ducats: number }) | null {
    if (!index) return null;
    const gameRef = normalizeMarketGameRef(path) ?? normalizeMarketGameRef(id);
    if (!gameRef) return null;
    const hit = index.byGameRef.get(gameRef);
    return isDucatPartSummary(hit) ? hit : null;
}

export function hasDucatCatalogQuotes(index: MarketPriceIndex | null | undefined): boolean {
    if (!index) return false;
    for (const summary of index.byGameRef.values()) {
        if (isDucatPartSummary(summary)) return true;
    }
    return false;
}

function resolveObservedAtIso(
    price: WarframeMarketPriceSummary,
    marketIndex: MarketPriceIndex | null | undefined,
): string | null {
    if (typeof price.observedAtIso === "string" && price.observedAtIso.trim().length > 0) {
        return price.observedAtIso;
    }
    if (typeof marketIndex?.generatedAtIso === "string" && marketIndex.generatedAtIso.trim().length > 0) {
        return marketIndex.generatedAtIso;
    }
    return null;
}

export function evaluateInventoryDucatRow(args: {
    id: string;
    label: string;
    path?: string | null;
    ownedCount: number;
    marketIndex: MarketPriceIndex | null | undefined;
    threshold: number;
    nowMs: number;
    reserved?: boolean;
    protectionPending?: boolean;
}): InventoryDucatEvaluation | null {
    const price = resolveDucatPartQuote(args.marketIndex, args.id, args.path);
    if (!price) return null;

    const ducats = price.ducats;
    const ownedCount = typeof args.ownedCount === "number" && Number.isFinite(args.ownedCount)
        ? Math.max(0, Math.floor(args.ownedCount))
        : 0;
    const avgPrice = typeof price.avgPrice === "number" && Number.isFinite(price.avgPrice) && price.avgPrice > 0
        ? price.avgPrice
        : null;
    const observedAtIso = resolveObservedAtIso(price, args.marketIndex);

    let quoteStatus: DucatQuoteStatus;
    if (avgPrice === null) {
        quoteStatus = "missing";
    } else if (observedAtIso !== null) {
        const parsedMs = Date.parse(observedAtIso);
        quoteStatus = Number.isFinite(parsedMs) && args.nowMs - parsedMs > DUCAT_QUOTE_MAX_AGE_MS
            ? "stale"
            : "current";
    } else {
        quoteStatus = "current";
    }

    const ducatsPerPlat = quoteStatus === "missing" ? null : computeDucatsPerPlat(ducats, avgPrice);
    const totalDucats = ducats * ownedCount;
    const totalPlat = avgPrice !== null ? avgPrice * ownedCount : null;
    const reserved = Boolean(args.reserved);
    const safeThreshold = parseDucatThreshold(args.threshold) ?? DEFAULT_DUCAT_PER_PLAT_THRESHOLD;

    let verdict: DucatVerdict;
    if (args.protectionPending) {
        verdict = "checking";
    } else if (reserved) {
        verdict = "keep";
    } else if (quoteStatus !== "current" || ducatsPerPlat === null) {
        verdict = "review";
    } else if (ducatsPerPlat > safeThreshold) {
        verdict = "ducats";
    } else {
        verdict = "sell";
    }

    return {
        id: args.id,
        label: args.label,
        ownedCount,
        ducats,
        avgPrice,
        ducatsPerPlat,
        totalDucats,
        totalPlat,
        quoteStatus,
        verdict,
        reserved,
        price,
        observedAtIso,
    };
}

export function compareDucatEvaluations(
    a: InventoryDucatEvaluation | undefined,
    b: InventoryDucatEvaluation | undefined,
    direction: "desc" | "asc",
    aLabel: string,
    bLabel: string,
): number {
    const aRatio = a && typeof a.ducatsPerPlat === "number" && Number.isFinite(a.ducatsPerPlat)
        ? a.ducatsPerPlat
        : null;
    const bRatio = b && typeof b.ducatsPerPlat === "number" && Number.isFinite(b.ducatsPerPlat)
        ? b.ducatsPerPlat
        : null;

    if (aRatio !== null && bRatio === null) return -1;
    if (aRatio === null && bRatio !== null) return 1;
    if (aRatio !== null && bRatio !== null && aRatio !== bRatio) {
        return direction === "desc" ? bRatio - aRatio : aRatio - bRatio;
    }

    const aDucats = a?.ducats ?? -1;
    const bDucats = b?.ducats ?? -1;
    if (aDucats !== bDucats) {
        return bDucats - aDucats;
    }

    return aLabel.localeCompare(bLabel);
}

export function summarizeInventoryDucatPlan(
    evaluations: Iterable<InventoryDucatEvaluation>,
): InventoryDucatSummary {
    let totalParts = 0;
    let totalCopies = 0;
    let totalOwnedDucats = 0;
    let totalOwnedPlatRaw = 0;
    let convertParts = 0;
    let convertCopies = 0;
    let convertDucats = 0;
    let sellParts = 0;
    let sellCopies = 0;
    let sellPlatRaw = 0;
    let keepParts = 0;
    let keepCopies = 0;
    let reviewParts = 0;
    let reviewCopies = 0;
    let checkingParts = 0;

    for (const ev of evaluations) {
        if (ev.ownedCount <= 0) continue;
        totalParts += 1;
        totalCopies += ev.ownedCount;
        totalOwnedDucats += ev.totalDucats;
        if (ev.totalPlat !== null && Number.isFinite(ev.totalPlat)) {
            totalOwnedPlatRaw += ev.totalPlat;
        }

        switch (ev.verdict) {
            case "ducats":
                convertParts += 1;
                convertCopies += ev.ownedCount;
                convertDucats += ev.totalDucats;
                break;
            case "sell":
                sellParts += 1;
                sellCopies += ev.ownedCount;
                if (ev.totalPlat !== null && Number.isFinite(ev.totalPlat)) {
                    sellPlatRaw += ev.totalPlat;
                }
                break;
            case "keep":
                keepParts += 1;
                keepCopies += ev.ownedCount;
                break;
            case "checking":
                keepParts += 1;
                keepCopies += ev.ownedCount;
                checkingParts += 1;
                break;
            case "review":
                reviewParts += 1;
                reviewCopies += ev.ownedCount;
                break;
        }
    }

    return {
        totalParts,
        totalCopies,
        totalOwnedDucats,
        totalOwnedPlat: Math.round(totalOwnedPlatRaw * 10) / 10,
        convertParts,
        convertCopies,
        convertDucats,
        sellParts,
        sellCopies,
        sellPlat: Math.round(sellPlatRaw * 10) / 10,
        keepParts,
        keepCopies,
        reviewParts,
        reviewCopies,
        checkingParts,
    };
}
