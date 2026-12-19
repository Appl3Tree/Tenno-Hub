import { FACTION_INITIATIONS, FACTION_SIGIL_RANKS } from "../../domain/catalog/syndicates/factionAugmentRanks";
import { PREREQ_REGISTRY } from "../../catalog/prereqs/prereqRegistry";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { classifyRouteAvailability } from "../../domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";

/** Format tracked currency identifiers consistently across acquisition details. */
export function describeAcquisitionCurrency(id: string | null): string | null {
    if (!id) return "Unspecified currency";
    const names: Record<string, string> = { "currency:credits": "Credits", "currency:endo": "Endo",
        "currency:judgement-points": "Judgement Points", "currency:platinum": "Platinum", "currency:regal-aya": "Regal Aya", "currency:nightwave-cred": "Nightwave Cred",
        "currency:standing/fornax-alliance": "Fornax Alliance Standing",
        "currency:standing/cleaving-glaive": "Cleaving Glaive Standing" };
    if (names[id]) return names[id];
    if (id.startsWith("currency:standing/")) return id.slice("currency:standing/".length)
        .split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ") + " Standing";
    return null;
}

export function describeAcquisitionChance(chance: AcquisitionRoute["chance"]): string {
    if (chance.kind === "unknown") return `${chance.reasonCode === "not-published" ? "Chance not published" : "Chance not established"} · ${chance.reason}`;
    if (chance.semantics === "guaranteed" && chance.value === 1) return "Guaranteed reward";
    const percent = (chance.value * 100).toLocaleString(undefined, { maximumFractionDigits: 3 }) + "%";
    const unit = chance.semantics === "table-slot" ? "of this reward table" : "per independent roll";
    if (chance.kind === "conditional") {
        if (chance.value === 1 && chance.trigger.kind === "unknown")
            return "Guaranteed when the condition is met · " + chance.condition;
        const trigger = chance.trigger.kind === "known"
            ? `${(chance.trigger.value * 100).toLocaleString(undefined, { maximumFractionDigits: 3 })}% trigger chance`
            : "trigger chance not established";
        return `${percent} ${unit} · ${chance.condition} · ${trigger}`;
    }
    return `${percent} ${unit}`;
}

export function acquisitionRouteGroup(route: AcquisitionRoute): "current" | "owned" | "limited" | "historical" | "unverified" | "platform" {
    if (route.id.startsWith("route:syandana-tennogen/") && route.evidence.some(e => e.dataset === "Warframe: TennoGen 101")) return "platform";
    if (route.sourceKind === "relic" && route.context.baseRelicId) return "owned";
    if (route.id.startsWith("route:daily-tribute-weapon-blueprint/")
        || route.id.startsWith("route:daily-tribute-warframe-blueprint/")
        || (route.id === "route:machete/daily-tribute" && route.evidence.some(e => e.dataset === "Warframe Wiki: Machete blueprint acquisition"))) return "limited";
    if (route.id === "route:vors-prize/burston-blueprint") return "limited";
    if (route.evidence.some(e => e.field === "Normal Circuit Tier 6 blueprint reward and chance")) return "limited";
    if (route.context.availabilityWindow === "One-time Junction completion"
        && route.evidence.some(e => e.dataset === "Warframe Update 39: Junction completion rewards")) return "limited";
    const availability = classifyRouteAvailability(route);
    if (["retired", "currently-inaccessible", "vaulted"].includes(availability)) return "historical";
    if (availability === "event-limited" || availability === "rotational") return "limited";
    return availability === "permanent" ? "current" : "unverified";
}

/** Remove source catalog bookkeeping prefixes from player-facing labels. */
export function describeAcquisitionSource(id: string): string {
    if (id === "data:market/tennogen-steam") return "TennoGen on Steam";
    if (id === "data:market/tennogen-non-pc") return "TennoGen Market";
    const heist = id.match(/^data:bounty\/solaris\/level-(?:40|50)-60-profittaker-phase-([1-4])$/);
    if (heist) return "Profit-Taker Phase " + heist[1] + ", Orb Vallis";
    if (["data:transient/duviri-murmur-invasion-rewards", "data:transient/duviri-murmur-invasion-rewards-steel-path"].includes(id))
        return "Isleweaver, Duviri";
    const nokko = id.match(/^data:transient\/nokko-(corporate-restructuring|critter-liberation|weed-the-gardens)(?:-rewards)?(?:-steel-path)?$/);
    if (nokko) return "Nokko: " + ({ "corporate-restructuring": "Corporate Restructuring", "critter-liberation": "Critter Liberation",
        "weed-the-gardens": "Weed the Gardens" } as Record<string, string>)[nokko[1]] + ", Deepmines";
    if (id === "data:vendor/baro-ki-teer/void-surplus") return "Baro Ki’Teer · Void Surplus";
    if (id === "data:transient/the-icebind-frozen-chests") return "The Icebind · Frozen Chest";
    if (id === "data:transient/the-icebind-crested-frozen-chests") return "The Icebind · Crested Frozen Chest";
    if (id === "data:additionalitembyavatar/entrati-netracell-coffer") return "Netracells, Sanctum Anatomica";
    const label = SOURCE_INDEX[id as keyof typeof SOURCE_INDEX]?.label;
    if (!label) return id.split("/").pop()?.replace(/[-_]/g, " ") ?? id;
    return label.replace(/^(?:Resource Drop \(Avatar\)|Additional Item Drop \(Avatar\)|Enemy Mod Drop|Blueprint\/Item Drop):\s*/i, "");
}
// The published cache source IDs use base planet names for these Proxima missions.
 // Mission names and regions follow the Wiki mission data and Empyrean location lists.
const proximaCacheLocations: Record<string, { region: string; node: string; corpus: boolean }> = {};
for (const [region, corpus, nodes] of [
    ["venus", true, [["bifrost-echo", "Bifrost Echo"], ["beacon-shield-ring", "Beacon Shield Ring"], ["orvinhaarc", "Orvin-Haarc"],
        ["vesper-strait", "Vesper Strait"], ["luckless-expanse", "Luckless Expanse"], ["falling-glory", "Falling Glory"]]],
    ["neptune", true, [["brom-cluster", "Brom Cluster"], ["enkidu-ice-drifts", "Enkidu Ice Drifts"], ["mammons-prospect", "Mammon's Prospect"],
        ["nugua-mines", "Nugua Mines"], ["arva-vector", "Arva Vector"], ["sovereign-grasp", "Sovereign Grasp"]]],
    ["pluto", true, [["khufu-envoy", "Khufu Envoy"], ["fentons-field", "Fenton's Field"], ["seven-sirens", "Seven Sirens"],
        ["obol-crossing", "Obol Crossing"], ["peregrine-axis", "Peregrine Axis"], ["profit-margin", "Profit Margin"]]],
    ["earth", false, [["bendar-cluster", "Bendar Cluster"], ["ogal-cluster", "Ogal Cluster"], ["korms-belt", "Korm's Belt"],
        ["iota-temple", "Iota Temple"], ["sover-strait", "Sover Strait"]]],
    ["saturn", false, [["lupal-pass", "Lupal Pass"], ["nodo-gap", "Nodo Gap"], ["mordo-cluster", "Mordo Cluster"],
        ["kasios-rest", "Kasio's Rest"], ["vand-cluster", "Vand Cluster"]]],
    ["veil-proxima", false, [["nsu-grid", "Nsu Grid"], ["r9-cloud", "R-9 Cloud"], ["h2-cloud", "H-2 Cloud"],
        ["sabmir-cloud", "Sabmir Cloud"], ["erato", "Erato"], ["luyan", "Lu-yan"], ["arc-silver", "Arc Silver"],
        ["numina", "Numina"], ["calabash", "Calabash"]]],
] as const) {
    for (const [slug, node] of nodes) {
        const label = region === "veil-proxima" ? "Veil Proxima" : region.charAt(0).toUpperCase() + region.slice(1) + " Proxima";
        proximaCacheLocations[`data:node/${region}/${slug}-caches`] = { region: label, node, corpus };
    }
}

function proximaCacheLocation(context: AcquisitionRoute["context"]) {
    return context.gameMode === "Caches" && context.nodeId ? proximaCacheLocations[context.nodeId] : undefined;
}

/** Remove cache bookkeeping suffixes from player-facing mission labels. */
export function describeAcquisitionRouteTitle(route: Pick<AcquisitionRoute, "sourceId" | "context">): string {
    if (route.sourceId === "data:node/venus/vesper-relay-extra" && route.context.nodeId === "data:node/venus/vesper-relay"
        && route.context.difficulty === "Steel Path") return "Vesper Relay, Venus (Follie's Hunt)";
    const proxima = proximaCacheLocation(route.context);
    if (proxima) return proxima.region + " / " + proxima.node;
    const label = describeAcquisitionSource(route.sourceId);
    return route.context.gameMode === "Caches" ? describeCacheLocation(label) : label;
}

function describeCacheLocation(label: string): string {
    return label.replace(/(?:\s*\(Caches\))+(?:,?\s*Rotation [ABC])?$/i, "").trim();
}

/** Present acquisition context without exposing internal table or item identifiers. */
export function describeAcquisitionContext(context: AcquisitionRoute["context"]): string[] {
    const node = context.nodeId && !context.locationLabel
        ? context.nodeId.replace(/^data:node\//, "").split("/").map(part => part.split("-")
            .map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ")).join(" / ")
        : context.enemyId && context.nodeId ? describeAcquisitionSource(context.nodeId) : undefined;
    const proxima = proximaCacheLocation(context);
    if (proxima) {
        const method = proxima.corpus && context.rotation === "A" ? "Complete a Point of Interest"
            : proxima.corpus && context.rotation === "B" ? "Activate the Abandoned Derelict terminal"
                : context.rotation ? "Cache reward · Rotation " + context.rotation : "Railjack cache reward";
        return [proxima.region + " / " + proxima.node, method];
    }
    const cacheOrdinal: Record<string, string> = { A: "1st", B: "2nd", C: "3rd" };
    const cache = context.gameMode === "Caches" && context.rotation ? cacheOrdinal[context.rotation] : undefined;
    const location = cache ? context.locationLabel ? describeCacheLocation(context.locationLabel) : undefined : context.locationLabel;
    const peritaModes: Record<string, string> = { ooid: "Sandstorm Survival", coral: "Harvest", silica: "Engineer Defense" };
    const peritaNode = context.nodeId?.match(/^data:node\/perita\/([^/]+)$/)?.[1];
    const mode = peritaNode ? peritaModes[peritaNode] ?? context.gameMode : context.gameMode;
    const parts = [location, node, cache ? "Resource caches" : mode, context.difficulty,
        cache ? cache + " resource cache" : context.rotation ? context.rotation === "Weekly Warframe choice" ? context.rotation : "Rotation " + context.rotation : undefined,
        context.bountyTier, context.bountyStage === undefined || /^Stage\s+\d+\b/i.test(context.stageLabel ?? "")
        ? undefined : "Stage " + context.bountyStage,
        context.refinement ? context.refinement.charAt(0).toUpperCase() + context.refinement.slice(1) : undefined,
        context.variant, context.stageLabel, context.availabilityWindow];
    return [...new Set(parts.filter((part): part is string => Boolean(part)))];
}

const prerequisiteLabels = new Map(PREREQ_REGISTRY.map(definition => [definition.id as string, definition.label]));

/** Resolve tracked requirements to the same labels used by the progression UI. */
export function describeAcquisitionPrerequisite(id: string): string {
    if (id === "clan_room_dagaths_hollow") return "Dagath’s Hollow built in the Clan Dojo";
    if (id.startsWith("clan_research_")) return id.slice("clan_research_".length).replace(/^./, c => c.toUpperCase()) + " blueprint researched in the Tenno Lab";
    if (id === "platform/pc") return "PC";
    if (id === "account/steam-linked") return "Steam-linked Warframe account";
    if (id === "platform/licensed-non-pc") return "A licensed non-PC platform";
    if (id === "currency:judgement-points") return "Judgement Points";
    if (id === "activity/mission-caches/all-three") return "Find all three resource caches in the mission";
    if (id === "activity/assassin-death-mark-or-beacon") return "An eligible assassin encounter through a Death Mark or beacon";
    const disfavor = FACTION_INITIATIONS.find(entry => entry.disfavorId === id);
    if (disfavor) return disfavor.name + " rank -1 or -2";
    const firstInitiation = FACTION_INITIATIONS.find(entry => entry.firstInitiationId === id);
    if (firstInitiation) return firstInitiation.name + " first initiation";
    const initiation = FACTION_INITIATIONS.find(entry => entry.initiationId === id);
    if (initiation) return initiation.name + " initiation";
    const faction = FACTION_SIGIL_RANKS.find(entry => entry.rankId === id);
    if (faction) return `${faction.name} Rank ${faction.rank} - ${faction.title}`;
    const known = prerequisiteLabels.get(id) ?? SOURCE_INDEX[id as keyof typeof SOURCE_INDEX]?.label;
    if (known) return known;
    const readable = id.split("/").pop() ?? id;
    return readable.replace(/[_-]+/g, " ").split(" ").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}
