import type { VaultTrader } from "../../lib/worldStateCache";
import { isFreshTimedWorldStateEntry } from "../../lib/worldStateFreshness";
import vaultStatus from "../../data/_generated/relic-vault-status.v1.auto.json";
import routeAccessJson from "../../data/_generated/farming-route-access.v2.auto.json";
import { getCompactFarmingRouteAccess, type CompactFarmingRouteAccess } from "../items/compactFarmingRouteAccess";
import { getRelicInventoryIds } from "../items/relicInventory";

export type RelicAvailabilityStatus = "available" | "prime_resurgence" | "baro" | "vaulted" | "retired" | "unknown";
export type RelicAvailabilityLabel =
    | "Evergreen (Perita)"
    | "Available via Palladino"
    | "Active"
    | "Prime Resurgence"
    | "Baro"
    | "Vaulted"
    | "Retired"
    | "Availability unverified";

const vaultedKeys = new Set(vaultStatus.vaulted);
// https://wiki.warframe.com/w/Epitaph_Prime (Lith E2)
// https://wiki.warframe.com/w/Vanguard_C1?oldid=2717896 (Vanguard C1)
const documentedVaultedKeys: Readonly<Record<string, true>> = { "lith e2": true, "vanguard c1": true };
const baroKeys = new Set(vaultStatus.baro);
const evergreenRequiemKeys: Readonly<Record<string, true>> = {
    "requiem eterna": true,
    "requiem i": true,
    "requiem ii": true,
    "requiem iii": true,
    "requiem iv": true,
};
const PERITA_NODE_PREFIX = "data:node/perita/";
const PERITA_CATULAST_VENDOR = "data:vendor/tau/catulast/offerings";
const peritaEvergreenCache = new Map<string, boolean>();

const RELIC_NAME_RE = /\b(Lith|Meso|Neo|Axi|Vanguard)\s+([A-Za-z0-9]+)\s+Relic\b/i;

function normalizeRelicKey(input: string): string | null {
    const match = String(input ?? "").match(RELIC_NAME_RE);
    if (!match) return null;
    return `${match[1].toLowerCase()} ${match[2].toLowerCase()}`;
}

/**
 * Classifies Prime Legends Perita evergreen relics strictly from checked-in
 * permanent Perita mission / Catulast route evidence. Excludes retired,
 * vaulted, Baro, and unresolved/vaulted Vanguard variants.
 */
export function isEvergreenPeritaRelicKey(relicKey: string): boolean {
    const normalizedKey = String(relicKey ?? "").trim().toLowerCase();
    if (!normalizedKey) return false;
    if (
        normalizedKey === "meso v20"
        || normalizedKey.startsWith("vanguard ")
        || vaultedKeys.has(normalizedKey)
        || Object.hasOwn(documentedVaultedKeys, normalizedKey)
        || baroKeys.has(normalizedKey)
    ) {
        return false;
    }
    const cached = peritaEvergreenCache.get(normalizedKey);
    if (cached !== undefined) return cached;

    const [tier, name] = normalizedKey.split(/\s+/);
    const access = routeAccessJson as unknown as CompactFarmingRouteAccess;
    const hasPermanentPeritaRoute = Boolean(tier && name)
        && getRelicInventoryIds(`data:relic/${tier}/${name}`).some((id) =>
            getCompactFarmingRouteAccess(access, id).some((route) =>
                route.availability === "permanent"
                && (route.sourceId.startsWith(PERITA_NODE_PREFIX) || route.sourceId === PERITA_CATULAST_VENDOR),
            ),
        );
    peritaEvergreenCache.set(normalizedKey, hasPermanentPeritaRoute);
    return hasPermanentPeritaRoute;
}

export function isEvergreenRelicKey(relicKey: string): boolean {
    const normalizedKey = String(relicKey ?? "").trim().toLowerCase();
    return Object.hasOwn(evergreenRequiemKeys, normalizedKey) || isEvergreenPeritaRelicKey(normalizedKey);
}

export function formatRelicAvailabilityLabel(
    status: RelicAvailabilityStatus,
    relicKey?: string,
): RelicAvailabilityLabel {
    const normalizedKey = String(relicKey ?? "").trim().toLowerCase();
    if (status === "available" && normalizedKey) {
        if (isEvergreenPeritaRelicKey(normalizedKey)) return "Evergreen (Perita)";
        if (/^requiem\s+(?:i|ii|iii|iv)$/i.test(normalizedKey)) return "Available via Palladino";
    }
    if (status === "available") return "Active";
    if (status === "prime_resurgence") return "Prime Resurgence";
    if (status === "baro") return "Baro";
    if (status === "vaulted") return "Vaulted";
    if (status === "retired") return "Retired";
    return "Availability unverified";
}

export function formatRelicStockLabel(
    ownedCount: number | null | undefined,
    stockRecorded: boolean,
): string {
    if (!stockRecorded || ownedCount == null || !Number.isFinite(ownedCount)) {
        return "Relic stock unrecorded";
    }
    return `Owned Relics: ${Math.max(0, Math.floor(ownedCount)).toLocaleString("en-US")}`;
}

export const STALE_MARKET_QUOTE_MS = 7 * 24 * 60 * 60 * 1000;

export function getObservedMarketQuoteFreshness(
    marketIndex: { generatedAtIso?: string; livePrimeUpdatedAtIso?: string | null } | null | undefined,
    nowMs: number,
): { isStale: boolean; snapshotLabel: string | null } {
    if (!marketIndex) return { isStale: false, snapshotLabel: null };
    const timestampIso = marketIndex.livePrimeUpdatedAtIso ?? marketIndex.generatedAtIso;
    if (!timestampIso) return { isStale: false, snapshotLabel: null };
    const parsed = Date.parse(timestampIso);
    if (!Number.isFinite(parsed)) return { isStale: false, snapshotLabel: null };
    const dateLabel = new Date(parsed).toISOString().slice(0, 10);
    return {
        isStale: nowMs - parsed > STALE_MARKET_QUOTE_MS,
        snapshotLabel: marketIndex.livePrimeUpdatedAtIso ? `Live ${dateLabel}` : `Snapshot ${dateLabel}`,
    };
}

export function getRelicAvailabilityStatus(
    relicKey: string,
    hasActiveMissions: boolean,
    vaultTrader?: VaultTrader | null,
    availabilityUnknown = false,
): RelicAvailabilityStatus {
    const normalizedKey = String(relicKey ?? "").trim().toLowerCase();
    // Hotfix 45.0.2 retired V20 from all drop tables and retained owned copies.
    if (normalizedKey === "meso v20") return "retired";
    const hasPrimeResurgence = isFreshTimedWorldStateEntry(vaultTrader) && (vaultTrader?.inventory ?? []).some((item) => {
        const key = normalizeRelicKey(item.item ?? item.uniqueName ?? "");
        return key === normalizedKey;
    });

    if (hasPrimeResurgence) return "prime_resurgence";
    // The Wiki explicitly marks these relics as vaulted. Old mirror mission
    // rows must not override that evidence. Missing rows alone prove nothing.
    if (vaultedKeys.has(normalizedKey) || Object.hasOwn(documentedVaultedKeys, normalizedKey)) return "vaulted";
    if (baroKeys.has(normalizedKey)) return "baro";
    if (Object.hasOwn(evergreenRequiemKeys, normalizedKey) || isEvergreenPeritaRelicKey(normalizedKey)) return "available";
    if (hasActiveMissions && !availabilityUnknown) return "available";
    return "unknown";
}
