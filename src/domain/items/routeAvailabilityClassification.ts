import type { AcquisitionRoute } from "./normalizedFarmingData";

export type AcquisitionAvailability = "permanent" | "vaulted" | "retired" | "event-limited" | "rotational" | "currently-inaccessible" | "unknown";

export function classifyRouteAvailability(route: AcquisitionRoute): AcquisitionAvailability {
    if (route.availability === "retired") return "retired";
    if (route.availability === "temporarily-unavailable") return "currently-inaccessible";
    if (route.sourceKind === "event") return "event-limited";
    // The generic Nightwave source contains both permanent and rotating offerings.
    // A source-wide rotation label would incorrectly hide the permanent ones.
    if (route.sourceKind === "nightwave") return "unknown";
    if (route.sourceKind === "invasion") return "rotational";
    if (route.sourceKind === "mission" && route.context.nodeId && route.context.isEvent === false
        && route.evidence.some((e) => e.source === "official" && e.recordKey === "Missions")) return "permanent";
    return "unknown";
}
