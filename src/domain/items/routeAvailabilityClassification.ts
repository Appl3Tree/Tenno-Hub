import type { AcquisitionRoute } from "./normalizedFarmingData";

export type AcquisitionAvailability = "permanent" | "vaulted" | "retired" | "event-limited" | "rotational" | "currently-inaccessible" | "unknown";
export type FarmingRouteAccess = {
    sourceId: string;
    availability: AcquisitionAvailability;
    prerequisitesDisposition: AcquisitionRoute["prerequisitesDisposition"];
    prerequisites: AcquisitionRoute["prerequisites"];
};

export function classifyRouteAvailability(route: AcquisitionRoute): AcquisitionAvailability {
    if (route.availability === "retired") return "retired";
    if (route.availability === "temporarily-unavailable") return "currently-inaccessible";
    if (route.context.isEvent === true) return "event-limited";
    if (route.sourceKind === "event") return "event-limited";
    // The generic Nightwave source contains both permanent and rotating offerings.
    // A source-wide rotation label would incorrectly hide the permanent ones.
    if (route.sourceKind === "nightwave") {
        return route.context.rotation === "Nightwave Cred Offerings"
            && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Nightwave Offerings")
            ? "rotational" : "unknown";
    }
    if (route.sourceKind === "market" && route.sourceId === "data:market/credits"
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Market blueprints")) return "permanent";
    if (route.sourceKind === "invasion") return "rotational";
    if (route.sourceKind === "circuit" && route.context.rotation && route.context.difficulty === "Steel Path"
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "The Circuit")) return "rotational";
    if (route.sourceKind === "vendor" && route.context.rotation
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Incarnon")) return "rotational";
    if (route.sourceKind === "mission" && route.context.nodeId && route.context.isEvent === false
        && route.evidence.some((e) => e.source === "official" && e.recordKey === "Missions")) return "permanent";
    return "unknown";
}
