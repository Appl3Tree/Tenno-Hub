import resurgenceIndexRaw from "../../data/_generated/codex-resurgence-index.v1.auto.json";
import type { VaultTrader } from "../../lib/worldStateCache";
import { PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH } from "../catalog/primeInheritedParents";
import { resolvePrimeResurgenceRelicKey } from "../catalog/primeResurgence";
import type { CodexIndexEntry } from "./codexTypes";

export { PRIME_INHERITED_PARENT_PATH_BY_CHILD_PATH };

interface CompactResurgenceIndex {
    schemaVersion: number;
    cids: string[];
    byRelicKey: Record<string, number[]>;
    byDirectPath: Record<string, number[]>;
}

const RESURGENCE_INDEX = resurgenceIndexRaw as unknown as CompactResurgenceIndex;
const RELIC_NAME_RE = /\b(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)\s+Relic\b/i;

function normalizeRelicKey(input: string): string | null {
    const match = input.match(RELIC_NAME_RE);
    if (match) return `${match[1]!.toLowerCase()} ${match[2]!.toLowerCase()}`;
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

export function isVaultTraderActive(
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

export function computeVaultTraderFingerprint(
    vaultTrader?: VaultTrader | null,
    nowMs = Date.now(),
): string {
    if (!isVaultTraderActive(vaultTrader, nowMs)) return "inactive";
    const inv = (vaultTrader?.inventory ?? [])
        .map((it) => `${it.uniqueName ?? ""}|${it.item ?? ""}`)
        .sort()
        .join(";");
    return `active:${vaultTrader?.activation ?? ""}:${vaultTrader?.expiry ?? ""}:${inv}`;
}

/**
 * Resolves all Codex collectible CIDs promoted by active Varzia / Prime Resurgence
 * using the pre-generated compact index (~100 KB), without loading the 19,715-entry
 * Codex dataset or 5.3 MB Prime/Relic catalogs onto the main thread.
 */
export function computeCodexPrimeResurgenceCidsFromWorldState(
    vaultTrader?: VaultTrader | null,
    nowMs = Date.now(),
): string[] {
    if (!isVaultTraderActive(vaultTrader, nowMs)) return [];
    const items = vaultTrader?.inventory ?? [];
    if (items.length === 0) return [];

    const matchedIndices = new Set<number>();
    for (const it of items) {
        const rk = normalizeRelicKey(it.uniqueName ?? it.item ?? "");
        if (rk) {
            const idxList = RESURGENCE_INDEX.byRelicKey[rk];
            if (idxList) {
                for (const idx of idxList) matchedIndices.add(idx);
            }
        }
        const dp = normalizeVarziaInventoryPath(it.uniqueName ?? "");
        if (dp) {
            const idxList = RESURGENCE_INDEX.byDirectPath[dp];
            if (idxList) {
                for (const idx of idxList) matchedIndices.add(idx);
            }
        }
    }
    if (matchedIndices.size === 0) return [];

    const out: string[] = [];
    for (const idx of matchedIndices) {
        const cid = RESURGENCE_INDEX.cids[idx];
        if (cid) out.push(cid);
    }
    out.sort();
    return out;
}

/**
 * Evaluates active Prime Resurgence against a supplied entry list (supporting both real
 * catalog entries via the compact index and synthetic controlled test fixtures).
 */
export function computeCodexPrimeResurgenceCids(
    entries: readonly Pick<CodexIndexEntry, "cid" | "path" | "name" | "cat" | "primeState">[],
    vaultTrader?: VaultTrader | null,
    nowMs = Date.now(),
): string[] {
    if (!isVaultTraderActive(vaultTrader, nowMs)) return [];
    const items = vaultTrader?.inventory ?? [];
    if (items.length === 0) return [];

    const indexPromotedSet = new Set(computeCodexPrimeResurgenceCidsFromWorldState(vaultTrader, nowMs));
    const directVarziaPaths = new Set<string>();
    for (const it of items) {
        const dp = normalizeVarziaInventoryPath(it.uniqueName ?? "");
        if (dp) directVarziaPaths.add(dp);
    }

    const out: string[] = [];
    for (const e of entries) {
        if (e.primeState !== 1 && e.primeState !== 2) continue;
        if (indexPromotedSet.has(e.cid) || directVarziaPaths.has(e.path)) {
            out.push(e.cid);
        }
    }
    return out;
}
