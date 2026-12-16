import type { AcquisitionAvailability } from "../items/routeAvailabilityClassification";
import { getRelicByKey } from "../catalog/relicCatalog";
import { getRelicAvailabilityStatus } from "../catalog/relicAvailability";
import type { VaultTrader } from "../../lib/worldStateCache";
import sourceAvailability from "../../data/_generated/acquisition-source-availability.v1.auto.json";
import { STAR_CHART_NODES } from "../catalog/starChart/nodes";

// A registered mission node remains on the Star Chart after its access gates
// are met. A source with an explicit event classification still takes priority.
const permanentMissionSources = new Set(STAR_CHART_NODES
    .filter((node) => node.nodeType === "mission" && node.id.startsWith("node:mr/"))
    .map((node) => "data:node/" + node.id.slice("node:mr/".length)));

export function isActiveRelicOffer(sourceId: string, vaultTrader?: VaultTrader | null): boolean {
    const relic = sourceId.match(/^data:relic\/(lith|meso|neo|axi)\/([a-z0-9]+)$/i);
    return Boolean(relic && getRelicAvailabilityStatus(`${relic[1]} ${relic[2]}`, false, vaultTrader) === "prime_resurgence");
}

export function getAcquisitionSourceAvailability(sourceId: string, vaultTrader?: VaultTrader | null): AcquisitionAvailability {
    const relic = sourceId.match(/^data:relic\/(lith|meso|neo|axi)\/([a-z0-9]+)$/i);
    if (relic) {
        const key = `${relic[1]} ${relic[2]}`.toLowerCase();
        const entry = getRelicByKey(key);
        const status = getRelicAvailabilityStatus(key, entry?.isActive ?? false, vaultTrader, entry?.availabilityUnknown);
        if (status === "vaulted") return "vaulted";
        if (status === "baro" || status === "prime_resurgence") return "rotational";
        if (status === "available") return "permanent";
        return "unknown";
    }
    return (sourceAvailability.bySource as Record<string, AcquisitionAvailability>)[sourceId]
        ?? (permanentMissionSources.has(sourceId) ? "permanent" : "unknown");
}
