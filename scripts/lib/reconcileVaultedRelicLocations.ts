import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { relicKeyFromRewardName } from "./relicData";
import { researchFingerprint } from "./researchFingerprint";

type Definition = { uniqueName: string; name: string };
type VaultSnapshot = { sha256: string; vaulted: string[]; source: string };
export type VaultedLocationEntry = {
    originalId: string; sourceId: string; itemId: string; variant: string;
    originalFingerprint: string; originalEvidence: AcquisitionRoute["evidence"];
};

function relicIdentity(variant: string | undefined): string | null {
    const match = variant?.match(/^(Lith|Meso|Neo|Axi) ([a-z0-9]+) Intact$/i);
    return match ? `${match[1]!.toLowerCase()} ${match[2]!.toLowerCase()}` : null;
}

function officialMissionRelics(rows: readonly OfficialRow[]) {
    return new Set(rows.filter(row => row.section === "Missions" && Number.isFinite(row.chance) && row.chance > 0)
        .map(row => relicKeyFromRewardName(row.label)).filter((key): key is string => key !== null));
}

/** Discard unverified legacy location projections only for explicitly vaulted relics
 * absent from the official mission snapshot. Opening and vendor routes are retained. */
export function reconcileVaultedRelicLocations(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    definitions: readonly Definition[], vault: VaultSnapshot, protectedItems: ReadonlySet<string>) {
    const byPath = new Map(definitions.map(d => [d.uniqueName, d]));
    if (byPath.size !== definitions.length) throw new Error("Duplicate relic definition.");
    const vaulted = new Set(vault.vaulted), official = officialMissionRelics(rows);
    const entries: VaultedLocationEntry[] = [];
    const kept = routes.filter(route => {
        const c = route.context, key = relicIdentity(c.variant);
        if (protectedItems.has(route.rewardItemId) || route.sourceKind !== "mission" || !route.sourceId.startsWith("data:node/")
            || !c.tableId?.startsWith("relic-location/") || c.refinement !== "intact" || !key || !vaulted.has(key)
            || official.has(key) || c.baseRelicId !== route.rewardItemId || !route.rewardItemId.startsWith("items:")
            || !route.id.startsWith("local-route:") || route.chance.kind !== "unknown"
            || route.evidence.some(e => e.source === "official") || route.availability !== "unknown") return true;
        const path = route.rewardItemId.slice("items:".length), definition = byPath.get(path);
        if (!definition || definition.name !== c.variant || c.tableId !== "relic-location/" + path) return true;
        entries.push({ originalId: route.id, sourceId: route.sourceId, itemId: route.rewardItemId, variant: c.variant!,
            originalFingerprint: researchFingerprint(route), originalEvidence: route.evidence });
        return false;
    });
    entries.sort((a, b) => a.originalId.localeCompare(b.originalId, "en"));
    return { routes: kept, entries };
}

export function auditVaultedRelicLocations(entries: readonly VaultedLocationEntry[], routes: readonly AcquisitionRoute[],
    rows: readonly OfficialRow[], definitions: readonly Definition[], vault: VaultSnapshot) {
    const ids = new Set(routes.map(r => r.id)), seen = new Set<string>(), vaulted = new Set(vault.vaulted);
    const official = officialMissionRelics(rows), byPath = new Map(definitions.map(d => [d.uniqueName, d]));
    for (const entry of entries) {
        const key = relicIdentity(entry.variant), path = entry.itemId.slice("items:".length);
        if (!key || !vaulted.has(key) || official.has(key) || ids.has(entry.originalId) || seen.has(entry.originalId)
            || !entry.originalId.startsWith("local-route:") || !entry.sourceId.startsWith("data:node/")
            || !entry.itemId.startsWith("items:") || byPath.get(path)?.name !== entry.variant
            || !/^[a-f0-9]{64}$/.test(entry.originalFingerprint) || !entry.originalEvidence.length)
            throw new Error("Invalid vaulted relic location exclusion: " + entry.originalId);
        seen.add(entry.originalId);
    }
    if (!seen.size) throw new Error("Vaulted relic location crosswalk is empty.");
    const remaining = reconcileVaultedRelicLocations(routes, rows, definitions, vault, new Set());
    if (remaining.entries.length) throw new Error("Unreconciled vaulted relic locations remain.");
}
