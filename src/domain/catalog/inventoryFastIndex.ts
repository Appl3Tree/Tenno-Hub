import FAST_INDEX_RAW from "../../data/_generated/inventory-fast-index.v1.auto.json";
import { FULL_CATALOG, type CatalogId } from "./loadFullCatalog";
import { PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH } from "./primeInheritedParents";
import type { PrimeAvailabilityStatus } from "./primeAvailability";
import type { SafeToSellProtectionKey, WeaponIngredientUse } from "../logic/safeToSell";
import type {
    CatalogSourceAccessState,
    CatalogSourceAccessSummary,
} from "../logic/sharedRequirementCatalog";
import type { VaultTrader } from "../../lib/worldStateCache";

type CompactAccessEntry =
    | CatalogSourceAccessState
    | [CatalogSourceAccessState, number | null, number[]?];

interface InventoryFastIndexPayload {
    schemaVersion: number;
    supplementalCatalogIds: string[];
    specificityByCatalogId: Record<string, number>;
    weaponIngredientsByCatalogId: Record<string, WeaponIngredientUse[]>;
    protectionPool: SafeToSellProtectionKey[];
    safeToSellProtectionsByCatalogId: Record<string, number[]>;
    reasonPool: string[];
    prereqPool: string[];
    defaultAccessByCatalogId: Record<string, CompactAccessEntry>;
    prime: {
        primePaths: string[];
        vaultedPaths: string[];
        vaultedProjectionStems: string[];
        activeRelicPaths: string[];
        activeMissionRelicKeys: string[];
        vaultedRelicKeysByPath: Record<string, string[]>;
        componentsByPath: Record<string, string[]>;
        projectionRelicKeyByStem: Record<string, string>;
    };
}

const FAST_INDEX = FAST_INDEX_RAW as unknown as InventoryFastIndexPayload;

export const FAST_SUPPLEMENTAL_CATALOG_IDS: readonly CatalogId[] =
    FAST_INDEX.supplementalCatalogIds as CatalogId[];

export function getFastSourceSpecificityScore(id: CatalogId | string): number {
    return FAST_INDEX.specificityByCatalogId[String(id)] ?? 0;
}

let cachedWeaponIngredientMap: Map<string, WeaponIngredientUse[]> | null = null;

export function getFastWeaponIngredientIndex(): Map<string, WeaponIngredientUse[]> {
    if (!cachedWeaponIngredientMap) {
        cachedWeaponIngredientMap = new Map(
            Object.entries(FAST_INDEX.weaponIngredientsByCatalogId),
        );
    }
    return cachedWeaponIngredientMap;
}

const decodedProtectionCache = new Map<string, SafeToSellProtectionKey[]>();
const EMPTY_PROTECTION_KEYS: SafeToSellProtectionKey[] = [];

export function getFastSafeToSellProtectionKeys(id: CatalogId | string): SafeToSellProtectionKey[] {
    const key = String(id);
    const cached = decodedProtectionCache.get(key);
    if (cached) return cached;
    const rawIndices = FAST_INDEX.safeToSellProtectionsByCatalogId[key];
    if (!rawIndices || rawIndices.length === 0) return EMPTY_PROTECTION_KEYS;
    const decoded = rawIndices
        .map((idx) => FAST_INDEX.protectionPool[idx])
        .filter((v): v is SafeToSellProtectionKey => Boolean(v));
    decodedProtectionCache.set(key, decoded);
    return decoded;
}

const decodedAccessCache = new Map<string, CatalogSourceAccessSummary>();
const UNKNOWN_ACCESS_SUMMARY: CatalogSourceAccessSummary = {
    state: "unknown",
    missing: [],
};

export function evaluateFastDefaultSourceAccess(catalogId: CatalogId | string): CatalogSourceAccessSummary {
    const key = String(catalogId);
    const cached = decodedAccessCache.get(key);
    if (cached) return cached;

    const raw = FAST_INDEX.defaultAccessByCatalogId[key];
    if (raw === undefined) {
        return UNKNOWN_ACCESS_SUMMARY;
    }

    let summary: CatalogSourceAccessSummary;
    if (typeof raw === "string") {
        summary = { state: raw, missing: [] };
    } else {
        const [state, reasonIdx, missingIndices] = raw;
        const missing = missingIndices
            ? missingIndices
                  .map((idx) => FAST_INDEX.prereqPool[idx])
                  .filter((v): v is string => Boolean(v))
            : [];
        const reason =
            reasonIdx !== null && reasonIdx !== undefined
                ? FAST_INDEX.reasonPool[reasonIdx]
                : undefined;
        summary = reason ? { state, missing, reason } : { state, missing };
    }

    decodedAccessCache.set(key, summary);
    return summary;
}

const RELIC_NAME_RE = /\b(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)\s+Relic\b/i;

const UPDATE_45_VAULTED_PRIME_PATHS = new Set<string>([
    "/Lotus/Powersuits/Alchemist/LavosPrime",
    "/Lotus/Weapons/Tenno/LongGuns/PrimeCedo/PrimeCedoWeapon",
    "/Lotus/Weapons/Tenno/Melee/Axe/PrimeZoren/PrimeZorenAxeWeapon",
]);

const _primePathSet = new Set<string>(FAST_INDEX.prime.primePaths);
const _vaultedPathSet = new Set<string>(FAST_INDEX.prime.vaultedPaths);
const _vaultedProjectionStemSet = new Set<string>(FAST_INDEX.prime.vaultedProjectionStems);
const _activeRelicPathSet = new Set<string>(FAST_INDEX.prime.activeRelicPaths);

function isPathVaultedFlag(itemPath: string): boolean {
    if (_vaultedPathSet.has(itemPath)) return true;
    if (itemPath.startsWith("/Lotus/Types/Game/Projections/")) {
        const shortId = itemPath.split("/").pop() ?? itemPath;
        const stem = shortId.replace(/(?:Bronze|Silver|Gold|Platinum)$/, "");
        return _vaultedProjectionStemSet.has(stem);
    }
    return false;
}

function resolveFastProjectionRelicKey(input: string): string | null {
    const trimmed = String(input ?? "").trim();
    if (!trimmed) return null;
    if (!trimmed.includes("/Projections/") && !/^T\dVoidProjection/i.test(trimmed)) {
        return null;
    }
    const shortId = trimmed.split("/").pop() ?? trimmed;
    const stem = shortId.replace(/(?:Bronze|Silver|Gold|Platinum)$/, "");
    return FAST_INDEX.prime.projectionRelicKeyByStem[stem] ?? null;
}

function normalizeFastRelicKey(input: string): string | null {
    const match = input.match(RELIC_NAME_RE);
    if (match) return `${match[1].toLowerCase()} ${match[2].toLowerCase()}`;
    return resolveFastProjectionRelicKey(input);
}

function normalizeVarziaInventoryPath(input: string): string {
    const raw = String(input ?? "").trim();
    if (!raw) return "";
    if (raw.startsWith("/Lotus/StoreItems/")) {
        return raw.replace("/Lotus/StoreItems/", "/Lotus/");
    }
    return raw;
}

function isKnownCatalogItemPath(itemPath: string): boolean {
    if (_primePathSet.has(itemPath) || _vaultedPathSet.has(itemPath)) return true;
    if (_activeRelicPathSet.has(itemPath) || FAST_INDEX.prime.vaultedRelicKeysByPath[itemPath]) {
        return true;
    }
    if (itemPath.startsWith("/Lotus/Types/Game/Projections/")) {
        const shortId = itemPath.split("/").pop() ?? itemPath;
        const stem = shortId.replace(/(?:Bronze|Silver|Gold|Platinum)$/, "");
        return Boolean(FAST_INDEX.prime.projectionRelicKeyByStem[stem]);
    }
    return Boolean(FULL_CATALOG.recordsById[`items:${itemPath}` as CatalogId]);
}

function isFastVaultTraderActive(vaultTrader?: VaultTrader | null, nowMs = Date.now()): boolean {
    if (!vaultTrader) return false;
    if (vaultTrader.active === false) return false;
    if (vaultTrader.activation) {
        const actMs = Date.parse(vaultTrader.activation);
        if (Number.isFinite(actMs) && nowMs < actMs) return false;
    }
    if (vaultTrader.expiry) {
        const expMs = Date.parse(vaultTrader.expiry);
        if (Number.isFinite(expMs) && nowMs > expMs) return false;
    }
    return true;
}

function getPrimeResurgenceSets(
    worldState?: { vaultTrader?: VaultTrader | null } | null,
    nowMs = Date.now(),
): {
    relicKeys: Set<string>;
    directPaths: Set<string>;
} {
    const relicKeys = new Set<string>();
    const directPaths = new Set<string>();
    if (!isFastVaultTraderActive(worldState?.vaultTrader, nowMs)) return { relicKeys, directPaths };

    for (const item of worldState?.vaultTrader?.inventory ?? []) {
        const key = normalizeFastRelicKey(item.uniqueName ?? item.item ?? "");
        if (key) relicKeys.add(key);

        const normPath = normalizeVarziaInventoryPath(item.uniqueName ?? "");
        if (normPath && isKnownCatalogItemPath(normPath)) {
            directPaths.add(normPath);
        }
    }
    return { relicKeys, directPaths };
}

function getFastDirectSourceStatus(
    itemPath: string,
    primeResurgenceRelicKeys: Set<string>,
): PrimeAvailabilityStatus | undefined {
    if (_activeRelicPathSet.has(itemPath)) {
        return "available";
    }
    const vaultedRelicKeys = FAST_INDEX.prime.vaultedRelicKeysByPath[itemPath];
    if (!vaultedRelicKeys || vaultedRelicKeys.length === 0) {
        return undefined;
    }
    if (
        primeResurgenceRelicKeys.size > 0 &&
        vaultedRelicKeys.some((k) => primeResurgenceRelicKeys.has(k))
    ) {
        return "prime_resurgence";
    }
    return "vaulted";
}

function resolveFastPathStatus(
    itemPath: string,
    primeResurgenceRelicKeys: Set<string>,
    primeResurgenceDirectPaths: Set<string>,
    memo: Map<string, PrimeAvailabilityStatus>,
): PrimeAvailabilityStatus {
    const cached = memo.get(itemPath);
    if (cached) return cached;

    if (primeResurgenceDirectPaths.has(itemPath)) {
        memo.set(itemPath, "prime_resurgence");
        return "prime_resurgence";
    }

    const inheritedParent = PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH[itemPath];
    if (inheritedParent && inheritedParent !== itemPath) {
        const parentStatus = resolveFastPathStatus(
            inheritedParent,
            primeResurgenceRelicKeys,
            primeResurgenceDirectPaths,
            memo,
        );
        memo.set(itemPath, parentStatus);
        return parentStatus;
    }

    const directStatus = getFastDirectSourceStatus(itemPath, primeResurgenceRelicKeys);
    if (UPDATE_45_VAULTED_PRIME_PATHS.has(itemPath)) {
        // For Update 45 vaulted Primes, check whether any relic (even if still listed in mission rewards) is in Varzia's rotation
        const vaultedRelics = FAST_INDEX.prime.vaultedRelicKeysByPath[itemPath];
        const viaVarzia =
            directStatus === "prime_resurgence" ||
            Boolean(
                vaultedRelics &&
                    primeResurgenceRelicKeys.size > 0 &&
                    vaultedRelics.some((k) => primeResurgenceRelicKeys.has(k)),
            );
        const status: PrimeAvailabilityStatus = viaVarzia ? "prime_resurgence" : "vaulted";
        memo.set(itemPath, status);
        return status;
    }

    if (directStatus === "available" || directStatus === "prime_resurgence") {
        memo.set(itemPath, directStatus);
        return directStatus;
    }

    const components = FAST_INDEX.prime.componentsByPath[itemPath];
    if (components && components.length > 0) {
        let sawPrimeResurgence = false;
        for (const compPath of components) {
            if (!compPath) continue;
            const compStatus = resolveFastPathStatus(
                compPath,
                primeResurgenceRelicKeys,
                primeResurgenceDirectPaths,
                memo,
            );
            if (compStatus === "vaulted") {
                memo.set(itemPath, "vaulted");
                return "vaulted";
            }
            if (compStatus === "prime_resurgence") {
                sawPrimeResurgence = true;
            }
        }
        if (sawPrimeResurgence) {
            memo.set(itemPath, "prime_resurgence");
            return "prime_resurgence";
        }
    }

    const fallback: PrimeAvailabilityStatus =
        directStatus ?? (isPathVaultedFlag(itemPath) ? "vaulted" : "available");
    memo.set(itemPath, fallback);
    return fallback;
}

let cachedPrimeAvailabilityCtx: {
    vaultTrader: VaultTrader | null | undefined;
    inventory: VaultTrader["inventory"] | undefined;
    inventoryLen: number;
    active: boolean;
    relicKeys: Set<string>;
    directPaths: Set<string>;
    memo: Map<string, PrimeAvailabilityStatus>;
} | null = null;

function getCachedPrimeAvailabilityContext(
    worldState?: { vaultTrader?: VaultTrader | null } | null,
    nowMs = Date.now(),
) {
    const vaultTrader = worldState?.vaultTrader;
    const inventory = vaultTrader?.inventory;
    const inventoryLen = inventory?.length ?? 0;
    const active = isFastVaultTraderActive(vaultTrader, nowMs);
    if (
        cachedPrimeAvailabilityCtx &&
        cachedPrimeAvailabilityCtx.vaultTrader === vaultTrader &&
        cachedPrimeAvailabilityCtx.inventory === inventory &&
        cachedPrimeAvailabilityCtx.inventoryLen === inventoryLen &&
        cachedPrimeAvailabilityCtx.active === active
    ) {
        return cachedPrimeAvailabilityCtx;
    }
    const { relicKeys, directPaths } = getPrimeResurgenceSets(worldState, nowMs);
    cachedPrimeAvailabilityCtx = {
        vaultTrader,
        inventory,
        inventoryLen,
        active,
        relicKeys,
        directPaths,
        memo: new Map(),
    };
    return cachedPrimeAvailabilityCtx;
}

export function getFastPrimeAvailabilityStatus(
    catalogId: string,
    worldState?: { vaultTrader?: VaultTrader | null } | null,
    nowMs = Date.now(),
): PrimeAvailabilityStatus {
    const itemPath = catalogId.startsWith("items:") ? catalogId.slice(6) : catalogId;
    const ctx = getCachedPrimeAvailabilityContext(worldState, nowMs);
    return resolveFastPathStatus(itemPath, ctx.relicKeys, ctx.directPaths, ctx.memo);
}

/**
 * Non-granting pending/error access evaluator used only while dynamic player progression
 * modules are loading or if their chunk load failed. Never returns "available" or "partial".
 */
export function createPendingProgressionAccessEvaluator(args: {
    worldState?: { vaultTrader?: VaultTrader | null } | null;
    hasOwnedRelics?: boolean;
    errorReason?: string | null;
}): (catalogId: string) => CatalogSourceAccessSummary {
    const reason =
        args.errorReason || "Checking progression and inventory access…";
    return (catalogId: string): CatalogSourceAccessSummary => {
        const baseline = evaluateFastDefaultSourceAccess(catalogId);
        if (baseline.state === "retired" || baseline.state === "market") {
            return baseline;
        }
        if (
            !args.hasOwnedRelics &&
            baseline.state === "vaulted" &&
            getFastPrimeAvailabilityStatus(catalogId, args.worldState) === "vaulted"
        ) {
            return baseline;
        }
        return {
            state: "unknown",
            missing: [],
            reason,
        };
    };
}
