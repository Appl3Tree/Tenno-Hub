import { evaluateCatalogRecordEligibility } from "../catalog/acquisitionEligibility";
import { getCanonicalCatalogId } from "../catalog/catalogIdentity";
import type { PendingCraft } from "../logic/sharedRequirementEngine";

export function isFoundryItemId(id: string): boolean {
    return id.length <= 512 && /^items:\/Lotus\/[^\s]+$/.test(id);
}

/**
 * Normalize a sparse Foundry output-copy map to positive safe integers keyed by
 * canonical catalog ID. Matches `canonicalizeCatalogCounts`: alias keys describe
 * the same stock, so the largest recorded positive integer wins. Returns undefined
 * when no positive entries remain.
 */
export function normalizeFoundryCounts(raw: unknown): Record<string, number> | undefined {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const normalized: Record<string, number> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (!isFoundryItemId(key) || typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) continue;
        const canonical = getCanonicalCatalogId(evaluateCatalogRecordEligibility(key).canonicalId);
        if (!isFoundryItemId(canonical)) continue;
        normalized[canonical] = Math.max(normalized[canonical] ?? 0, value);
    }
    return Object.keys(normalized).length > 0 ? normalized : undefined;
}

/** Saved Foundry maps have one entry per canonical output. */
export function getFoundryCount(
    counts: Readonly<Record<string, number>> | undefined,
    catalogId: string,
): number {
    if (!counts) return 0;
    const key = getCanonicalCatalogId(catalogId);
    return Object.hasOwn(counts, key) ? counts[key]! : 0;
}

export function foundryCountsToPendingCrafts(
    counts: Readonly<Record<string, number>> | undefined,
): PendingCraft[] | undefined {
    if (!counts) return undefined;
    const ids = Object.keys(counts);
    if (!ids.length) return undefined;
    return ids.sort().map(itemId => ({ itemId, quantity: counts[itemId]! }));
}
