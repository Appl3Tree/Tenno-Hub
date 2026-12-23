import { FACTION_INITIATIONS, FACTION_SIGIL_RANKS } from "../../domain/catalog/syndicates/factionAugmentRanks";
import { PREREQ_REGISTRY } from "../../catalog/prereqs/prereqRegistry";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import type { ItemAcquisitionDisposition } from "../../domain/items/itemAcquisitionDispositions";
import { classifyRouteAvailability } from "../../domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute, CraftingPrerequisite, SourceEvidence } from "../../domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { JUDGEMENT_POINTS_ITEM_ID, parseItemBalanceGateId, resolveItemBalanceGate } from "../../domain/logic/sourcePrerequisiteAccess";
import { dedupeAcquisitionRoutes } from "./groupAcquisitionRoutes";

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

export type AcquisitionRouteGroup = "current" | "owned" | "limited" | "historical" | "unverified" | "platform";

export function acquisitionRouteGroup(route: AcquisitionRoute): AcquisitionRouteGroup {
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

const REPO_OR_MIRROR_URL_PATTERN = /(?:^https?:\/\/(?:www\.)?github\.com\/Appl3Tree\/Tenno-Hub(?:\/|$|\?|#)|^https?:\/\/(?:[^/]+\.)?warplantool\.com(?:\/|$|\?|#))/i;

const EVIDENCE_AUTHORITY_ORDER: Record<string, number> = {
    "DE drop table": 0,
    "Update notes": 1,
    "Warframe Wiki": 2,
    "Fandom archive": 3,
    "DE Public Export": 4,
    "WFCD dataset": 5,
    "AlecaFrame": 6,
    "Reference": 7,
};

export function isPlayerFacingMirrorOrRepoUrl(url?: string | null): boolean {
    if (!url) return false;
    return REPO_OR_MIRROR_URL_PATTERN.test(url.trim());
}

/** Label an evidence citation by its true authority rather than a catch-all "Wiki" string. */
export function formatEvidenceAuthorityLabel(
    evidence: Pick<SourceEvidence, "source" | "sourceUrl" | "authorityLabel"> & { dataset?: string },
): string {
    const explicit = evidence.authorityLabel?.trim();
    if (explicit) return explicit;

    const url = evidence.sourceUrl?.trim().toLowerCase() ?? "";
    if (url.includes("warframe.com/droptables")) return "DE drop table";
    if (/warframe\.com\/(?:[a-z]{2}\/)?patch-notes(?:\/|$|\?|#)/i.test(url)) return "Update notes";
    if (url.includes("wiki.warframe.com")) return "Warframe Wiki";
    if (url.includes("warframe.fandom.com")) return "Fandom archive";
    if (url.includes("github.com/wfcd/")) return "WFCD dataset";
    if (url.includes("github.com/calamity-inc/warframe-public-export")) return "DE Public Export";
    if (url.includes("alecaframe.com")) return "AlecaFrame";
    if (url.includes("github.com/appl3tree/tenno-hub") || url.includes("warplantool.com")) return "Reference";

    switch (evidence.source) {
        case "official":
            return evidence.dataset && /patch|update|hotfix/i.test(evidence.dataset) ? "Update notes" : "DE drop table";
        case "warframe-wiki":
            return "Warframe Wiki";
        case "fandom-wiki":
            return "Fandom archive";
        case "public-export":
            return "DE Public Export";
        case "wfcd":
            return "WFCD dataset";
        case "alecaframe":
            return "AlecaFrame";
        case "overframe":
        case "maintainer":
        default:
            return "Reference";
    }
}

export type PlayerFacingEvidenceLink = {
    url: string;
    authorityLabel: string;
    locator?: string;
    revision?: string;
    source: SourceEvidence["source"];
};

function formatPlayerFacingLocator(raw?: string): string | undefined {
    if (!raw) return undefined;
    const cleaned = raw
        .replace(/\s*\((?:sha256|commit):[^)]+\)/gi, "")
        .replace(/\s*\(pc\/[0-9-]+\)/gi, "")
        .replace(/:(?:table\[\d+\]\.)?row\[\d+\](?:\([^)]*\))?/gi, "")
        .replace(/&?\s*Module:[A-Za-z0-9_/]+(?:\s*::\s*[^·]+)?/g, "")
        .replace(/\{\{|\}\}/g, "")
        .replace(/\/Main(?=[#\s:›]|$)/g, "")
        .replace(/\s*::\s*/g, " › ")
        .replace(/#([A-Za-z0-9_'-]+)/g, (_, anchor: string) => ` › ${anchor.replaceAll("_", " ")}`)
        .replace(/(?:\s*›\s*)+/g, " › ")
        .replace(/^\s*›\s*|\s*›\s*$/g, "")
        .replace(/\s{2,}/g, " ")
        .trim();
    return cleaned || undefined;
}

function formatPlayerFacingRevision(raw?: string): string | undefined {
    if (!raw) return undefined;
    const trimmed = raw.trim();
    if (/^(?:sha256|commit):[0-9a-f]+$/i.test(trimmed)) return undefined;
    const withoutParenNoise = trimmed
        .replace(/\s*\((?:sha256|commit):[^)]+\)/gi, "")
        .replace(/^((?:oldid|revid)[:\s]*\d+)\s*\([^)]*\)$/i, "$1")
        .replace(/^(?:oldid|revid):(\d+)$/i, "oldid $1")
        .trim();
    return withoutParenNoise || undefined;
}

/** Select deduplicated player-facing evidence links, preferring primary authorities over repo/mirror URLs. */
export function selectPlayerFacingEvidenceLinks(evidence: readonly SourceEvidence[]): PlayerFacingEvidenceLink[] {
    const withUrl = evidence.filter((entry): entry is SourceEvidence & { sourceUrl: string } => Boolean(entry.sourceUrl?.trim()));
    if (withUrl.length === 0) return [];

    const primary = withUrl.filter((entry) => !isPlayerFacingMirrorOrRepoUrl(entry.sourceUrl));
    const candidates = primary.length > 0 ? primary : withUrl;

    const byKey = new Map<string, PlayerFacingEvidenceLink>();
    for (const entry of candidates) {
        const url = entry.sourceUrl.trim();
        const authorityLabel = formatEvidenceAuthorityLabel(entry);
        const locator = formatPlayerFacingLocator(entry.locator);
        const revision = formatPlayerFacingRevision(entry.sourceRevision);
        const key = `${authorityLabel}|${url}`;
        const existing = byKey.get(key);
        if (!existing) {
            byKey.set(key, { url, authorityLabel, locator, revision, source: entry.source });
            continue;
        }
        byKey.set(key, {
            ...existing,
            locator: existing.locator ?? locator,
            revision: existing.revision ?? revision,
        });
    }

    return [...byKey.values()].sort((a, b) => {
        const rankA = EVIDENCE_AUTHORITY_ORDER[a.authorityLabel] ?? 99;
        const rankB = EVIDENCE_AUTHORITY_ORDER[b.authorityLabel] ?? 99;
        return rankA - rankB || a.authorityLabel.localeCompare(b.authorityLabel) || a.url.localeCompare(b.url);
    });
}

function resolveCatalogOrCurrencyName(id: string): string {
    if (id === "currency:judgement-points" || id === JUDGEMENT_POINTS_ITEM_ID) return "Judgement Points";
    const currency = describeAcquisitionCurrency(id);
    if (currency) return currency;
    const record = FULL_CATALOG.recordsById[id as CatalogId];
    if (record?.displayName) return record.displayName;
    return describeAcquisitionPrerequisite(id);
}

/** Describe a non-consumed minimum held-balance entry requirement in plain player language. */
export function describeItemBalanceRequirement(
    gate: Pick<CraftingPrerequisite, "kind" | "id" | "minimum"> | { itemId: string; minimum: number },
): string {
    if ("itemId" in gate) {
        const name = resolveCatalogOrCurrencyName(gate.itemId);
        return `Requires at least ${gate.minimum.toLocaleString()} ${name} held to enter (not consumed)`;
    }
    const resolved = resolveItemBalanceGate(gate);
    if (resolved) {
        const name = resolveCatalogOrCurrencyName(resolved.itemId);
        return `Requires at least ${resolved.minimum.toLocaleString()} ${name} held to enter (not consumed)`;
    }
    const name = resolveCatalogOrCurrencyName(gate.id);
    if (gate.minimum != null && Number.isFinite(gate.minimum)) {
        return `Requires at least ${gate.minimum.toLocaleString()} ${name} held to enter (not consumed)`;
    }
    return `Requires ${name} held to enter (not consumed)`;
}

/** Check whether a route prerequisite represents a non-consumed item-balance threshold. */
export function isItemBalancePrerequisite(gate: Pick<CraftingPrerequisite, "kind" | "id" | "minimum">): boolean {
    return gate.kind === "item-balance" || resolveItemBalanceGate(gate) !== null;
}

/** Resolve tracked requirements to the same labels used by the progression UI. */
export function describeAcquisitionPrerequisite(id: string): string {
    const parsedBalance = parseItemBalanceGateId(id);
    if (parsedBalance) {
        return describeItemBalanceRequirement(parsedBalance);
    }
    if (id === "clan_room_dagaths_hollow") return "Dagath’s Hollow built in the Clan Dojo";
    if (id.startsWith("clan_research_")) return id.slice("clan_research_".length).replace(/^./, c => c.toUpperCase()) + " blueprint researched in the Tenno Lab";
    if (id === "platform/pc") return "PC";
    if (id === "account/steam-linked") return "Steam-linked Warframe account";
    if (id === "platform/licensed-non-pc") return "A licensed non-PC platform";
    if (id === "currency:judgement-points" || id === JUDGEMENT_POINTS_ITEM_ID) return "Judgement Points";
    if (id === "activity/mission-caches/all-three") return "Find all three resource caches in the mission";
    if (id === "activity/assassin-death-mark-or-beacon") return "An eligible assassin encounter through a Death Mark or beacon";
    if (id.startsWith("items:") || id.startsWith("mods:") || id.startsWith("modsets:") || id.startsWith("rivens:")) {
        const record = FULL_CATALOG.recordsById[id as CatalogId];
        if (record?.displayName) return record.displayName;
    }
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

const ACTION_FAMILY_LABELS: Record<AcquisitionRoute["sourceKind"], string> = {
    mission: "mission drops",
    enemy: "enemy drops",
    relic: "Void Relics",
    vendor: "vendor exchange",
    quest: "quests",
    clan: "Clan research",
    market: "Market purchase",
    invasion: "Invasions",
    alert: "Alerts",
    circuit: "The Circuit",
    nightwave: "Nightwave",
    event: "events",
    crafting: "Foundry crafting",
    other: "special activities",
    unknown: "other methods",
};

export type AcquisitionRoutesSummary = {
    methodFamiliesCount: number;
    locationsCount: number;
    totalRoutesCount: number;
    currentCount: number;
    ownedCount: number;
    limitedCount: number;
    historicalCount: number;
    platformCount: number;
    unverifiedCount: number;
    methodFamilyLabels: string[];
    reconciledCountLabel: string;
    actionSummary: string;
};

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
    return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}

function joinWithAnd(parts: readonly string[]): string {
    if (parts.length === 0) return "";
    if (parts.length === 1) return parts[0]!;
    if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
    return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

/** Reconcile method families, unique locations, availability buckets, and a concise lead sentence. */
export function summarizeAcquisitionRoutes(
    routes: readonly AcquisitionRoute[] | null | undefined,
    blueprintRoutes: readonly AcquisitionRoute[] = [],
    recipes: readonly RequirementRecipe[] = [],
    disposition?: ItemAcquisitionDisposition | null,
): AcquisitionRoutesSummary {
    const dedupedDirect = dedupeAcquisitionRoutes(routes ?? []);
    const directIds = new Set(dedupedDirect.map((route) => route.id));
    const dedupedBlueprints = dedupeAcquisitionRoutes(blueprintRoutes).filter((route) => !directIds.has(route.id));
    const allRoutes = [...dedupedDirect, ...dedupedBlueprints];

    let currentCount = 0;
    let ownedCount = 0;
    let limitedCount = 0;
    let historicalCount = 0;
    let platformCount = 0;
    let unverifiedCount = 0;

    const familySet = new Set<string>();
    const locationSet = new Set<string>();

    if (recipes.length > 0) {
        familySet.add("Foundry crafting");
    }

    for (const route of allRoutes) {
        locationSet.add(route.sourceId);
        familySet.add(ACTION_FAMILY_LABELS[route.sourceKind] ?? "other methods");
        const bucket = acquisitionRouteGroup(route);
        if (bucket === "current") currentCount += 1;
        else if (bucket === "owned") ownedCount += 1;
        else if (bucket === "limited") limitedCount += 1;
        else if (bucket === "historical") historicalCount += 1;
        else if (bucket === "platform") platformCount += 1;
        else unverifiedCount += 1;
    }

    const methodFamilyLabels = [...familySet];
    const methodFamiliesCount = methodFamilyLabels.length;
    const locationsCount = locationSet.size;
    const totalRoutesCount = allRoutes.length;

    const reconciledCountLabel = totalRoutesCount > 0
        ? `${pluralize(methodFamiliesCount, "method family", "method families")} across ${pluralize(locationsCount, "location")} (${pluralize(totalRoutesCount, "route")})`
        : recipes.length > 0
            ? `${pluralize(recipes.length, "Foundry recipe")} recorded`
            : disposition
                ? disposition.label
                : "0 routes recorded";

    let actionSummary: string;
    if (totalRoutesCount === 0 && recipes.length === 0) {
        actionSummary = disposition
            ? `${disposition.label}: ${disposition.reason}`
            : "No direct drop table route or Foundry recipe is recorded in the current snapshot.";
    } else if (totalRoutesCount === 0 && recipes.length > 0) {
        actionSummary = `Crafted in the Foundry (${pluralize(recipes.length, "recipe")}); inspect the blueprint and ingredient links below for component sources.`;
    } else {
        const directGameplay = dedupedDirect.filter((route) => route.sourceKind !== "market");
        const directMarket = dedupedDirect.filter((route) => route.sourceKind === "market");
        const highlights: string[] = [];

        if (recipes.length > 0) {
            highlights.push(
                dedupedBlueprints.length > 0
                    ? `Craft in the Foundry using ${pluralize(dedupedBlueprints.length, "blueprint route")}`
                    : "Craft in the Foundry",
            );
        }
        if (directGameplay.length > 0) {
            const directFamilies = [...new Set(directGameplay.map((route) => ACTION_FAMILY_LABELS[route.sourceKind]))];
            highlights.push(`earn directly via ${joinWithAnd(directFamilies.slice(0, 3))}`);
        }
        if (directMarket.length > 0) {
            highlights.push("purchase in the Market");
        }

        const availabilityNotes: string[] = [];
        if (currentCount > 0) availabilityNotes.push(`${currentCount.toLocaleString()} current`);
        if (ownedCount > 0) availabilityNotes.push(`${ownedCount.toLocaleString()} owned-relic`);
        if (limitedCount > 0) availabilityNotes.push(`${limitedCount.toLocaleString()} rotating/limited`);
        if (platformCount > 0) availabilityNotes.push(`${platformCount.toLocaleString()} platform-specific`);
        if (historicalCount > 0) availabilityNotes.push(`${historicalCount.toLocaleString()} unavailable/historical`);

        const lead = highlights.length > 0
            ? highlights[0]!.charAt(0).toUpperCase() + highlights[0]!.slice(1)
                + (highlights.length > 1 ? `, or ${joinWithAnd(highlights.slice(1))}` : "")
            : `Available across ${reconciledCountLabel}`;

        actionSummary = availabilityNotes.length > 0
            ? `${lead} — ${reconciledCountLabel} (${availabilityNotes.join(", ")}).`
            : `${lead} — ${reconciledCountLabel}.`;
    }

    return {
        methodFamiliesCount,
        locationsCount,
        totalRoutesCount,
        currentCount,
        ownedCount,
        limitedCount,
        historicalCount,
        platformCount,
        unverifiedCount,
        methodFamilyLabels,
        reconciledCountLabel,
        actionSummary,
    };
}
