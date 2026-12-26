import { UNVERIFIED_EVENT_NODE_IDS, type AcquisitionAvailability } from "../items/routeAvailabilityClassification";
import { getRelicAvailabilityStatus, type RelicAvailabilityStatus } from "../catalog/relicAvailability";
import type { VaultTrader } from "../../lib/worldStateCache";
import sourceAvailability from "../../data/_generated/acquisition-source-availability.v1.auto.json";
import routeAccessJson from "../../data/_generated/farming-route-access.v2.auto.json";
import { getCompactFarmingRouteAccess, type CompactFarmingRouteAccess } from "../items/compactFarmingRouteAccess";
import { getRelicInventoryIds } from "../items/relicInventory";
import { STAR_CHART_NODES } from "../catalog/starChart/nodes";

// A registered mission node remains on the Star Chart after its access gates
// are met. A source with an explicit event classification still takes priority.
const permanentMissionSources = new Set(STAR_CHART_NODES
    .filter((node) => node.nodeType === "mission" && node.id.startsWith("node:mr/"))
    .map((node) => "data:node/" + node.id.slice("node:mr/".length)));

export function isActiveRelicOffer(sourceId: string, vaultTrader?: VaultTrader | null): boolean {
    const relic = sourceId.match(/^data:relic\/(lith|meso|neo|axi|vanguard)\/([a-z0-9]+)$/i);
    return Boolean(relic && getRelicAvailabilityStatus(`${relic[1]} ${relic[2]}`, false, vaultTrader) === "prime_resurgence");
}

const publishedRelicMission = new Map<string, boolean>();

/** Resolve relic farming status from the same reconciled routes used by the planner. */
export function getReconciledRelicAvailabilityStatus(key: string, vaultTrader?: VaultTrader | null): RelicAvailabilityStatus {
    const normalized = key.trim().toLowerCase();
    const [tier, name] = normalized.split(/\s+/);
    let hasPublishedMission = publishedRelicMission.get(normalized);
    if (hasPublishedMission === undefined) {
        const access = routeAccessJson as unknown as CompactFarmingRouteAccess;
        hasPublishedMission = Boolean(tier && name) && getRelicInventoryIds(`data:relic/${tier}/${name}`).some((id) =>
            getCompactFarmingRouteAccess(access, id).some((route) =>
                route.availability === "permanent" && route.sourceId.startsWith("data:node/")));
        publishedRelicMission.set(normalized, hasPublishedMission);
    }
    return getRelicAvailabilityStatus(normalized, hasPublishedMission, vaultTrader, !hasPublishedMission);
}

export function getAcquisitionSourceAvailability(sourceId: string, vaultTrader?: VaultTrader | null): AcquisitionAvailability {
    if (Object.hasOwn(UNVERIFIED_EVENT_NODE_IDS, sourceId)) return "unknown";
    // Legacy Requiem I–IV no longer drop, but remain obtainable from Palladino.
    if (/^data:relic\/requiem\/(i|ii|iii|iv|eterna)$/i.test(sourceId)) return "permanent";
    const relic = sourceId.match(/^data:relic\/(lith|meso|neo|axi|vanguard)\/([a-z0-9]+)$/i);
    if (relic) {
        const key = `${relic[1]} ${relic[2]}`.toLowerCase();
        const status = getReconciledRelicAvailabilityStatus(key, vaultTrader);
        if (status === "retired") return "retired";
        if (status === "vaulted") return "vaulted";
        if (status === "baro" || status === "prime_resurgence") return "rotational";
        if (status === "available") return "permanent";
        return "unknown";
    }
    return (sourceAvailability.bySource as Record<string, AcquisitionAvailability>)[sourceId]
        ?? (permanentMissionSources.has(sourceId) ? "permanent" : "unknown");
}
