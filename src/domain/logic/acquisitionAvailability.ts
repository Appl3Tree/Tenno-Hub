import type { AcquisitionAvailability } from "../items/routeAvailabilityClassification";
import { getRelicByKey } from "../catalog/relicCatalog";
import { getRelicAvailabilityStatus } from "../catalog/relicAvailability";
import type { VaultTrader } from "../../lib/worldStateCache";
import sourceAvailability from "../../data/_generated/acquisition-source-availability.v1.auto.json";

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
    return (sourceAvailability.bySource as Record<string, AcquisitionAvailability>)[sourceId] ?? "unknown";
}
