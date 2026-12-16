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
    if (route.sourceKind === "other" && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Fishing")) {
        if (route.context.availabilityWindow === "Warm weather" && route.sourceId.startsWith("data:fishing/fortuna/warm-")) return "rotational";
        if (["data:fishing/fortuna/caves", "data:fishing/deimos/caves"].includes(route.sourceId)) return "permanent";
    }
    if (route.sourceKind === "other" && ["data:zariman/melica-cache", "data:zariman/quinn-bounties"].includes(route.sourceId)
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Voidplume Quill")) return "permanent";
    if (route.evidence.some((e) => e.source === "warframe-wiki")
        && ["data:tokens/deimos/grandmother", "data:tokens/deimos/mother", "data:activity/kuva-survival"].includes(route.sourceId)) return "permanent";
    if (route.sourceKind === "mission" && route.sourceId.startsWith("data:bounty/tau/")
        && route.evidence.some((e) => e.source === "official" && e.dataset === "Warframe Update 45")) return "permanent";
    // The generic Nightwave source contains both permanent and rotating offerings.
    // A source-wide rotation label would incorrectly hide the permanent ones.
    if (route.sourceKind === "nightwave") {
        return route.context.rotation === "Nightwave Cred Offerings"
            && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Nightwave Offerings")
            ? "rotational" : "unknown";
    }
    if (route.sourceKind === "market" && route.sourceId === "data:market/credits"
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Market blueprints")) return "permanent";
    if (route.sourceKind === "vendor" && route.evidence.some((e) => e.source === "warframe-wiki"
        && ((route.sourceId === "data:vendor/fortuna/smokefinger" && e.dataset === "Warframe Wiki: Smokefinger")
            || (route.sourceId === "data:vendor/deimos/otak" && e.dataset === "Warframe Wiki: Otak")
            || (route.sourceId === "data:vendor/syndicate/the-holdfasts" && e.dataset === "Warframe Wiki: Cavalero")))) return "permanent";
    if (route.sourceKind === "invasion") return "rotational";
    if (route.sourceKind === "circuit" && route.context.rotation && route.context.difficulty === "Steel Path"
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "The Circuit")) return "rotational";
    if (route.sourceKind === "vendor" && route.context.rotation
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Incarnon")) return "rotational";
    if (route.sourceKind === "mission" && route.context.nodeId && route.context.isEvent === false
        && route.evidence.some((e) => e.source === "official" && e.recordKey === "Missions")) return "permanent";
    if (route.sourceKind === "mission" && route.context.nodeId && route.context.isEvent === false
        && route.evidence.some((e) => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Region Resource")) return "permanent";
    return "unknown";
}
