import { PREREQ_REGISTRY } from "../../catalog/prereqs/prereqRegistry";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { classifyRouteAvailability } from "../../domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";

/** Format tracked currency identifiers consistently across acquisition details. */
export function describeAcquisitionCurrency(id: string | null): string | null {
    if (!id) return "Unspecified currency";
    const names: Record<string, string> = { "currency:credits": "Credits", "currency:endo": "Endo",
        "currency:judgement-points": "Judgement Points", "currency:platinum": "Platinum", "currency:nightwave-cred": "Nightwave Cred",
        "currency:standing/fornax-alliance": "Fornax Alliance Standing",
        "currency:standing/cleaving-glaive": "Cleaving Glaive Standing" };
    if (names[id]) return names[id];
    if (id.startsWith("currency:standing/")) return id.slice("currency:standing/".length)
        .split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ") + " Standing";
    return null;
}

export function describeAcquisitionChance(chance: AcquisitionRoute["chance"]): string {
    if (chance.kind === "unknown") return `Chance not established · ${chance.reason}`;
    if (chance.semantics === "guaranteed" && chance.value === 1) return "Guaranteed reward";
    const percent = (chance.value * 100).toLocaleString(undefined, { maximumFractionDigits: 3 }) + "%";
    const unit = chance.semantics === "table-slot" ? "of this reward table" : "per independent roll";
    if (chance.kind === "conditional") {
        const trigger = chance.trigger.kind === "known"
            ? `${(chance.trigger.value * 100).toLocaleString(undefined, { maximumFractionDigits: 3 })}% trigger chance`
            : "trigger chance not established";
        return `${percent} ${unit} · ${chance.condition} · ${trigger}`;
    }
    return `${percent} ${unit}`;
}

export function acquisitionRouteGroup(route: AcquisitionRoute): "current" | "owned" | "limited" | "historical" | "unverified" {
    if (route.sourceKind === "relic" && route.context.baseRelicId) return "owned";
    const availability = classifyRouteAvailability(route);
    if (["retired", "currently-inaccessible", "vaulted"].includes(availability)) return "historical";
    if (availability === "event-limited" || availability === "rotational") return "limited";
    return availability === "permanent" ? "current" : "unverified";
}

/** Remove source catalog bookkeeping prefixes from player-facing labels. */
export function describeAcquisitionSource(id: string): string {
    const label = SOURCE_INDEX[id as keyof typeof SOURCE_INDEX]?.label;
    if (!label) return id.split("/").pop()?.replace(/[-_]/g, " ") ?? id;
    return label.replace(/^(?:Resource Drop \(Avatar\)|Additional Item Drop \(Avatar\)|Enemy Mod Drop|Blueprint\/Item Drop):\s*/i, "");
}
/** Present acquisition context without exposing internal table or item identifiers. */
export function describeAcquisitionContext(context: AcquisitionRoute["context"]): string[] {
    const node = context.nodeId && !context.locationLabel
        ? context.nodeId.replace(/^data:node\//, "").split("/").map(part => part.split("-")
            .map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ")).join(" / ")
        : context.enemyId && context.nodeId ? describeAcquisitionSource(context.nodeId) : undefined;
    const cacheOrdinal: Record<string, string> = { A: "1st", B: "2nd", C: "3rd" };
    const cache = context.gameMode === "Caches" && context.rotation ? cacheOrdinal[context.rotation] : undefined;
    const location = cache ? context.locationLabel?.replace(/\s*\(Caches\),?\s*Rotation [ABC]$/i, "") : context.locationLabel;
    const parts = [location, node, cache ? "Resource caches" : context.gameMode, context.difficulty,
        cache ? cache + " resource cache" : context.rotation ? "Rotation " + context.rotation : undefined,
        context.bountyTier, context.bountyStage === undefined || /^Stage\s+\d+\b/i.test(context.stageLabel ?? "")
        ? undefined : "Stage " + context.bountyStage,
        context.refinement ? context.refinement.charAt(0).toUpperCase() + context.refinement.slice(1) : undefined,
        context.variant, context.stageLabel, context.availabilityWindow];
    return [...new Set(parts.filter((part): part is string => Boolean(part)))];
}

const prerequisiteLabels = new Map(PREREQ_REGISTRY.map(definition => [definition.id as string, definition.label]));

/** Resolve tracked requirements to the same labels used by the progression UI. */
export function describeAcquisitionPrerequisite(id: string): string {
    if (id === "currency:judgement-points") return "Judgement Points";
    const known = prerequisiteLabels.get(id) ?? SOURCE_INDEX[id as keyof typeof SOURCE_INDEX]?.label;
    if (known) return known;
    const readable = id.split("/").pop() ?? id;
    return readable.replace(/[_-]+/g, " ").split(" ").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}
