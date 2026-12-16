import type { VaultTrader } from "../../lib/worldStateCache";
import vaultStatus from "../../data/_generated/relic-vault-status.v1.auto.json";

export type RelicAvailabilityStatus = "available" | "prime_resurgence" | "baro" | "vaulted" | "unknown";
const vaultedKeys = new Set(vaultStatus.vaulted);
// The Epitaph Prime page explicitly marks Lith E2 as vaulted.
// https://wiki.warframe.com/w/Epitaph_Prime (checked 2026-12-16)
const documentedVaultedKeys = new Set(["lith e2"]);
const baroKeys = new Set(vaultStatus.baro);

const RELIC_NAME_RE = /\b(Lith|Meso|Neo|Axi)\s+([A-Za-z0-9]+)\s+Relic\b/i;

function normalizeRelicKey(input: string): string | null {
    const match = String(input ?? "").match(RELIC_NAME_RE);
    if (!match) return null;
    return `${match[1].toLowerCase()} ${match[2].toLowerCase()}`;
}

export function getRelicAvailabilityStatus(
    relicKey: string,
    hasActiveMissions: boolean,
    vaultTrader?: VaultTrader | null,
    availabilityUnknown = false,
): RelicAvailabilityStatus {
    const normalizedKey = String(relicKey ?? "").trim().toLowerCase();
    const hasPrimeResurgence = vaultTrader?.active && (vaultTrader.inventory ?? []).some((item) => {
        const key = normalizeRelicKey(item.item ?? item.uniqueName ?? "");
        return key === normalizedKey;
    });

    if (hasPrimeResurgence) return "prime_resurgence";
    // The Wiki explicitly marks these relics as vaulted. Old mirror mission
    // rows must not override that evidence. Missing rows alone prove nothing.
    if (vaultedKeys.has(normalizedKey)) return "vaulted";
    if (baroKeys.has(normalizedKey)) return "baro";
    if (hasActiveMissions && !availabilityUnknown) return "available";
    if (documentedVaultedKeys.has(normalizedKey)) return "vaulted";
    return "unknown";
}
