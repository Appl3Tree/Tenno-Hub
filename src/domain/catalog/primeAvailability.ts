// src/domain/catalog/primeAvailability.ts
// Shared prime availability helpers that combine static vaulted flags with
// live Varzia / Prime Resurgence world state.

import ALL_RAW from "../../data/_generated/prime-availability.auto.json";
import RELICS_RAW from "../../data/_generated/relics-lean.auto.json";
import missionIndexRaw from "../../data/_generated/relic-missionRewards-index.auto.json";
import { PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH } from "./primeInheritedParents";
import { resolvePrimeResurgenceRelicKey } from "./primeResurgence";
import type { VaultTrader } from "../../lib/worldStateCache";

type PrimeAvailabilityWorldState = {
    vaultTrader?: VaultTrader | null;
};

export type PrimeAvailabilityStatus = "available" | "prime_resurgence" | "vaulted";

interface AllEntry {
    name?: string;
    vaulted?: boolean;
    isPrime?: boolean;
    components?: string[];
}

interface SourceEntry {
    source?: string;
}

interface MissionEntry {
    relicKey?: string;
}

const RELIC_NAME_RE = /\b(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)\s+Relic\b/i;

const _allByPath = new Map<string, AllEntry>();
const _vaultedByPath = new Map<string, boolean>();
const _isPrimeByPath = new Map<string, boolean>();
const _nameToPath = new Map<string, string>();

const _primeModPathRe = /^(?:\/Lotus\/Upgrades\/Mods\/|\/Lotus\/Types\/Sentinels\/SentinelPrecepts\/Primed)/i;
const _permanentNonRelicPrimePaths = new Set<string>([
    "/Lotus/Weapons/Grineer/Melee/Scythe/GrnDrillScythe/GrnDrillScythe",
    "/Lotus/Weapons/Grineer/Pistols/GrnOrokinPistol/GrnOrokinPistol",
    "/Lotus/Weapons/Tenno/Melee/Swords/PrimeWar/PrimeWarWeapon",
]);

for (const [path, item] of Object.entries(ALL_RAW as Record<string, AllEntry>)) {
    if (!path) continue;
    _allByPath.set(path, item);
    if (item.vaulted) _vaultedByPath.set(path, true);
    // Primed Mods (Baro/Login Expert Mods) are NOT Prime equipment/vaulted Primes.
    if ((item.isPrime && !_primeModPathRe.test(path)) || _permanentNonRelicPrimePaths.has(path)) {
        _isPrimeByPath.set(path, true);
    }
    if (item.name) _nameToPath.set(item.name, path);
}
for (const childPath of Object.keys(PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH)) {
    _isPrimeByPath.set(childPath, true);
}

// Prime relic rewards name individual blueprints and parts (for example,
// "Mag Prime Chassis Blueprint"), while the compact catalog stores those
// components beneath their parent Prime item's path. Resolve those reward
// aliases to the real parent path so current relic rotations affect the set.
const _primeRootAliases = [..._allByPath.entries()]
    .filter(([path, item]) => _isPrimeByPath.get(path) && item.name?.endsWith(" Prime"))
    .map(([path, item]) => ({ path, name: item.name! }))
    .sort((a, b) => b.name.length - a.name.length);

function resolveRelicRewardPath(itemName: string): string | undefined {
    const exactPath = _nameToPath.get(itemName);
    if (exactPath) return exactPath;

    const parent = _primeRootAliases.find(({ name }) => itemName.startsWith(name + " "));
    return parent?.path;
}

// Update 45 moved these sets to the Prime Vault. Their old relic records may
// remain in the catalog, so active mission rows must not make them available.
// A currently offered Varzia relic or direct Varzia item still takes priority.
const _update45VaultedPrimePaths = new Set([
    "/Lotus/Powersuits/Alchemist/LavosPrime",
    "/Lotus/Weapons/Tenno/LongGuns/PrimeCedo/PrimeCedoWeapon",
    "/Lotus/Weapons/Tenno/Melee/Axe/PrimeZoren/PrimeZorenAxeWeapon",
]);

// Build _sourcesByPath from external relics drop data
const _sourcesByPath = new Map<string, SourceEntry[]>();
interface RelicReward { itemName?: string; chance?: number; }
interface RelicEntry { tier?: string; relicName?: string; rewards?: RelicReward[]; }
const _seenRelicItemPairs = new Set<string>();
for (const relic of RELICS_RAW as RelicEntry[]) {
    const { tier, relicName, rewards } = relic;
    if (!tier || !relicName) continue;
    const sourceLabel = `${tier} ${relicName} Relic`;
    for (const reward of rewards ?? []) {
        const itemName = reward.itemName;
        if (!itemName) continue;
        const path = resolveRelicRewardPath(itemName);
        if (!path) continue;
        const pairKey = `${path}|${sourceLabel}`;
        if (_seenRelicItemPairs.has(pairKey)) continue;
        _seenRelicItemPairs.add(pairKey);
        const existing = _sourcesByPath.get(path);
        if (existing) {
            existing.push({ source: sourceLabel });
        } else {
            _sourcesByPath.set(path, [{ source: sourceLabel }]);
        }
    }
}

const _activeMissionRelicKeys = new Set<string>();
for (const row of missionIndexRaw as MissionEntry[]) {
    if (row.relicKey) _activeMissionRelicKeys.add(row.relicKey.toLowerCase());
}

function normalizeRelicKey(input: string): string | null {
    const match = input.match(RELIC_NAME_RE);
    if (match) return `${match[1].toLowerCase()} ${match[2].toLowerCase()}`;
    return resolvePrimeResurgenceRelicKey(input);
}

function normalizeVarziaInventoryPath(input: string): string {
    const raw = String(input ?? "").trim();
    if (!raw) return "";
    if (raw.startsWith("/Lotus/StoreItems/")) {
        return raw.replace("/Lotus/StoreItems/", "/Lotus/");
    }
    return raw;
}

export function isVaultTraderRotationActive(
    vaultTrader?: VaultTrader | null,
    nowMs = Date.now(),
): boolean {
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

function getPrimeResurgenceRelicKeys(
    worldState?: PrimeAvailabilityWorldState | null,
    nowMs = Date.now(),
): Set<string> {
    const keys = new Set<string>();
    if (!isVaultTraderRotationActive(worldState?.vaultTrader, nowMs)) return keys;

    for (const item of worldState?.vaultTrader?.inventory ?? []) {
        const key = normalizeRelicKey(item.uniqueName ?? item.item ?? "");
        if (key) keys.add(key);
    }
    return keys;
}

function getPrimeResurgenceDirectItemPaths(
    worldState?: PrimeAvailabilityWorldState | null,
    nowMs = Date.now(),
): Set<string> {
    const paths = new Set<string>();
    if (!isVaultTraderRotationActive(worldState?.vaultTrader, nowMs)) return paths;

    for (const item of worldState?.vaultTrader?.inventory ?? []) {
        const path = normalizeVarziaInventoryPath(item.uniqueName ?? "");
        if (!path) continue;
        if (!_allByPath.has(path)) continue;
        paths.add(path);
    }
    return paths;
}

function getDirectSourceStatus(
    path: string,
    primeResurgenceRelicKeys: Set<string>
): PrimeAvailabilityStatus | undefined {
    const sources = _sourcesByPath.get(path) ?? [];
    if (sources.length === 0) return undefined;

    let hasNonRelicSource = false;
    let hasRelicSource = false;
    let hasActiveRelic = false;
    let hasPrimeResurgenceRelic = false;

    for (const src of sources) {
        const source = src.source ?? "";
        const relicKey = normalizeRelicKey(source);
        if (relicKey) {
            hasRelicSource = true;
            if (_activeMissionRelicKeys.has(relicKey)) hasActiveRelic = true;
            if (primeResurgenceRelicKeys.has(relicKey)) hasPrimeResurgenceRelic = true;
            continue;
        }
        hasNonRelicSource = true;
    }

    if (hasNonRelicSource || hasActiveRelic) return "available";
    if (hasPrimeResurgenceRelic) return "prime_resurgence";
    if (hasRelicSource) return "vaulted";
    return undefined;
}

function resolvePathStatus(
    path: string,
    primeResurgenceRelicKeys: Set<string>,
    primeResurgenceDirectItemPaths: Set<string>,
    memo: Map<string, PrimeAvailabilityStatus>
): PrimeAvailabilityStatus {
    const cached = memo.get(path);
    if (cached) return cached;

    if (primeResurgenceDirectItemPaths.has(path)) {
        memo.set(path, "prime_resurgence");
        return "prime_resurgence";
    }

    const inheritedParent = PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH[path];
    if (inheritedParent && inheritedParent !== path) {
        const parentStatus = resolvePathStatus(
            inheritedParent,
            primeResurgenceRelicKeys,
            primeResurgenceDirectItemPaths,
            memo,
        );
        memo.set(path, parentStatus);
        return parentStatus;
    }

    const directStatus = getDirectSourceStatus(path, primeResurgenceRelicKeys);
    if (_update45VaultedPrimePaths.has(path)) {
        const status: PrimeAvailabilityStatus = directStatus === "prime_resurgence" ? "prime_resurgence" : "vaulted";
        memo.set(path, status);
        return status;
    }
    if (directStatus === "available" || directStatus === "prime_resurgence") {
        memo.set(path, directStatus);
        return directStatus;
    }

    const item = _allByPath.get(path);
    const components = item?.components ?? [];
    if (components.length > 0) {
        let sawPrimeResurgence = false;

        for (const comp of components) {
            const compPath = String(comp ?? "");
            if (!compPath) continue;

            const compStatus = resolvePathStatus(compPath, primeResurgenceRelicKeys, primeResurgenceDirectItemPaths, memo);
            if (compStatus === "vaulted") {
                memo.set(path, "vaulted");
                return "vaulted";
            }
            if (compStatus === "prime_resurgence") sawPrimeResurgence = true;
        }

        if (sawPrimeResurgence) {
            memo.set(path, "prime_resurgence");
            return "prime_resurgence";
        }
    }

    const fallback: PrimeAvailabilityStatus =
        directStatus ??
        ((_vaultedByPath.get(path) ?? false) ? "vaulted" : "available");

    memo.set(path, fallback);
    return fallback;
}

export function getPrimeAvailabilityStatus(
    catalogId: string,
    worldState?: PrimeAvailabilityWorldState | null,
    nowMs = Date.now(),
): PrimeAvailabilityStatus {
    const path = catalogId.startsWith("items:") ? catalogId.slice(6) : catalogId;
    return resolvePathStatus(
        path,
        getPrimeResurgenceRelicKeys(worldState, nowMs),
        getPrimeResurgenceDirectItemPaths(worldState, nowMs),
        new Map()
    );
}

export function getRelicAvailabilityStatus(
    relicKey: string,
    hasActiveMissions: boolean,
    worldState?: PrimeAvailabilityWorldState | null
): PrimeAvailabilityStatus {
    if (hasActiveMissions) return "available";
    return getPrimeResurgenceRelicKeys(worldState).has(relicKey.toLowerCase())
        ? "prime_resurgence"
        : "vaulted";
}

export function isItemVaulted(catalogId: string, worldState?: PrimeAvailabilityWorldState | null): boolean {
    return getPrimeAvailabilityStatus(catalogId, worldState) === "vaulted";
}

export function isItemPrime(catalogId: string): boolean {
    const path = catalogId.startsWith("items:") ? catalogId.slice(6) : catalogId;
    return _isPrimeByPath.get(path) ?? false;
}
