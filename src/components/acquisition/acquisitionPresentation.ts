import type { RelicAvailabilityLabel } from "../../domain/catalog/relicAvailability";
import { FACTION_INITIATIONS, FACTION_SIGIL_RANKS } from "../../domain/catalog/syndicates/factionAugmentRanks";
import { getAcquisitionCurrencyDisplayName } from "../../domain/items/acquisitionCurrencies";
import { LITH_G12_PAIRS } from "../../domain/items/lithG12Identity";
import type { ItemAcquisitionDisposition } from "../../domain/items/itemAcquisitionDispositions";
import type { AcquisitionAvailability } from "../../domain/items/routeAvailabilityClassification";
import { CETUS_DAYLIGHT_WINDOW, getThumperResourceFaction } from "../../domain/items/thumperResourceAccess";
import type { AcquisitionRoute, CraftingPrerequisite, SourceEvidence } from "../../domain/items/normalizedFarmingData";
import {
    recommendRefinement,
    REFINEMENT_DEFINITIONS,
    type RefinementRecommendation,
    type RefinementTier,
    type RelicRarity,
} from "../../domain/logic/relicEfficiency";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { JUDGEMENT_POINTS_ITEM_ID, parseItemBalanceGateId, resolveItemBalanceGate } from "../../domain/logic/itemBalanceGate";
import type { VaultTrader } from "../../lib/worldStateCache";
import { isFreshTimedWorldStateEntry } from "../../lib/worldStateFreshness";
import {
    classifyDossierRouteAvailability,
    getAcquisitionItemDisplayName,
    getAcquisitionProgressionLabel,
    getAcquisitionSourceDisplayLabel,
    getDossierRelicAvailabilityLabel,
    isDossierVaultedRelic,
} from "../dossier/dossierPrebuiltProjection";
import { dedupeAcquisitionRoutes } from "./groupAcquisitionRoutes";

/** Format tracked currency identifiers consistently across acquisition details. */
export function describeAcquisitionCurrency(id: string | null): string | null {
    return id ? getAcquisitionCurrencyDisplayName(id) ?? null : "Unspecified currency";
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

const publishedPercent = new Intl.NumberFormat(undefined, { style: "percent", maximumSignificantDigits: 15 });
const primaryPercent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 });
const breakdownPercent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 3 });

type EffectiveRouteChance = {
    effectiveValue: number | null;
    formattedPrimary: string;
    unit: string | null;
    breakdownText: string | null;
};

/** Unknown triggers are not comparable to unconditional or compound chances. */
export function effectiveRouteChanceValue(chance: AcquisitionRoute["chance"]): number | null {
    if (chance.kind === "known") return chance.value;
    return chance.kind === "conditional" && chance.trigger.kind === "known"
        ? chance.value * chance.trigger.value : null;
}

export function computeEffectiveRouteChance(
    chance: AcquisitionRoute["chance"],
    compoundUnit = "per kill",
    triggerLabel?: string,
): EffectiveRouteChance {
    if (chance.kind === "unknown") {
        return {
            effectiveValue: null,
            formattedPrimary: chance.reasonCode === "not-published" ? "Rate not published" : "Rate unverified",
            unit: null,
            breakdownText: chance.reason,
        };
    }
    if (chance.kind === "known" && chance.semantics === "guaranteed" && chance.value === 1) {
        return { effectiveValue: 1, formattedPrimary: "Guaranteed reward", unit: null, breakdownText: null };
    }
    const published = publishedPercent.format(chance.value);
    const publishedUnit = chance.semantics === "table-slot" ? "of reward table" : "per roll";
    if (chance.kind === "known") {
        return { effectiveValue: chance.value, formattedPrimary: published, unit: publishedUnit, breakdownText: null };
    }
    if (chance.trigger.kind === "unknown") {
        return {
            effectiveValue: null,
            formattedPrimary: published,
            unit: chance.semantics === "table-slot" ? "of conditional table" : "per conditional roll",
            breakdownText: `${chance.condition} · trigger chance not established`,
        };
    }
    const effectiveValue = chance.value * chance.trigger.value;
    const trigger = triggerLabel ?? (/\b(?:mod drop roll|enemy drop-table roll)\b/i.test(chance.condition)
        ? "enemy mod roll" : "trigger chance");
    const share = chance.semantics === "table-slot" ? "table share" : "conditional roll";
    // Below display precision, keep the published digits rather than showing a positive chance as zero.
    const formattedPrimary = (effectiveValue > 0 && effectiveValue < 0.00005 ? publishedPercent : primaryPercent).format(effectiveValue);
    const calculation = (effectiveValue > 0 && effectiveValue < 0.000005 ? publishedPercent : breakdownPercent).format(effectiveValue);
    return {
        effectiveValue,
        formattedPrimary,
        unit: compoundUnit,
        breakdownText: `${publishedPercent.format(chance.trigger.value)} ${trigger} × ${published} ${share} = ${calculation} ${compoundUnit}`,
    };
}

export type AcquisitionRouteGroup = "current" | "owned" | "limited" | "historical" | "unverified" | "platform";
export type AcquisitionMethodFilter = "all" | AcquisitionRoute["sourceKind"];
export type AcquisitionSortMode = "recommended" | "chance_desc" | "source_asc";

export const ACQUISITION_METHOD_NAMES: Record<AcquisitionRoute["sourceKind"], string> = {
    mission: "Missions", enemy: "Enemies and containers", relic: "Relics", vendor: "Vendors", quest: "Quests", clan: "Clan research",
    market: "Market", invasion: "Invasions", alert: "Alerts", circuit: "Circuit", nightwave: "Nightwave",
    event: "Events", crafting: "Crafting", other: "Other", unknown: "Other method",
};

export function acquisitionRouteGroup(route: AcquisitionRoute, availability?: AcquisitionAvailability): AcquisitionRouteGroup {
    if (route.id.startsWith("route:syandana-tennogen/") && route.evidence.some(e => e.dataset === "Warframe: TennoGen 101")) return "platform";
    if (route.sourceKind === "relic" && route.context.baseRelicId) return "owned";
    if (route.sourceKind === "mission" && isDossierVaultedRelic(route.rewardItemId)) return "historical";
    if (route.id.startsWith("route:daily-tribute-weapon-blueprint/")
        || route.id.startsWith("route:daily-tribute-warframe-blueprint/")) return "limited";
    if (route.id === "route:vors-prize/burston-blueprint") return "limited";
    if (route.evidence.some(e => e.field === "Normal Circuit Tier 6 blueprint reward and chance")) return "limited";
    if (route.context.availabilityWindow === "One-time Junction completion"
        && route.evidence.some(e => e.dataset === "Warframe Update 39: Junction completion rewards")) return "limited";
    availability ??= classifyDossierRouteAvailability(route);
    if (availability === "retired" || availability === "currently-inaccessible" || availability === "vaulted") return "historical";
    if (availability === "event-limited" || availability === "rotational"
        || (route.sourceId === "data:system/daily-tribute" && route.availability === "available"
            && route.repeatability === "one-time" && hasVerifiedAcquisitionEvidence(route))) return "limited";
    return availability === "permanent" ? "current" : "unverified";
}

export function isAcquisitionPurchase(route: AcquisitionRoute): boolean {
    return route.sourceKind === "market" || route.sourceKind === "vendor" || route.sourceKind === "clan"
        || route.sourceId === "data:nightwave/cred-offerings";
}

export function getAcquisitionSortRate(route: AcquisitionRoute): number {
    return isAcquisitionPurchase(route) ? -1 : effectiveRouteChanceValue(route.chance) ?? -1;
}

export function compareRecommendedAcquisitionRoutes(a: AcquisitionRoute, b: AcquisitionRoute, rateA: number, rateB: number): number {
    const timeLimitedA = a.repeatability === "one-time" || a.repeatability === "event-limited";
    const timeLimitedB = b.repeatability === "one-time" || b.repeatability === "event-limited";
    const byRate = Number(timeLimitedA) - Number(timeLimitedB) || rateB - rateA;
    if (byRate) return byRate;
    const byMarket = Number(a.sourceKind === "market") - Number(b.sourceKind === "market");
    if (byMarket) return byMarket;
    const byRequirements = a.prerequisites.length - b.prerequisites.length;
    if (byRequirements) return byRequirements;
    if (a.costs.length === 1 && b.costs.length === 1) {
        const left = a.costs[0]!;
        const right = b.costs[0]!;
        if (left.currencyId === right.currencyId && left.amount !== null && right.amount !== null) return left.amount - right.amount;
    }
    return 0;
}

/** Rank verified current alternatives without mistaking deterministic purchases for 100% drops. */
export function selectLeadAcquisitionRouteId(routes: readonly AcquisitionRoute[], progress: RoutePlayerProgress): string | undefined {
    let best: AcquisitionRoute | undefined;
    let bestRate = -1;
    const canBeLocked = progress.hasAccountData || progress.inventoryCounts !== undefined;
    for (const route of routes) {
        if (route.availability === "temporarily-unavailable" || acquisitionRouteGroup(route) !== "current"
            || !hasVerifiedAcquisitionEvidence(route)
            || (isAcquisitionPurchase(route) && !route.inputs.length && !route.costs.some(cost => cost.amount !== null))
            || (canBeLocked && evaluateRoutePlayerAccess(route, progress).status === "locked")) continue;
        const rate = getAcquisitionSortRate(route);
        if (!best || compareRecommendedAcquisitionRoutes(route, best, rate, bestRate) < 0) {
            best = route;
            bestRate = rate;
        }
    }
    return best?.id;
}

export function hasVerifiedAcquisitionEvidence(route: AcquisitionRoute): boolean {
    return route.evidence.some((entry) => entry.confidence === "verified"
        && (entry.source === "official" || entry.source === "warframe-wiki" || entry.source === "fandom-wiki"));
}

function isRepeatableGameplayRoute(route: AcquisitionRoute): boolean {
    if (route.repeatability != null) {
        return route.repeatability === "repeatable" || route.repeatability === "daily" || route.repeatability === "weekly";
    }
    // Legacy normalized rows omit the cadence for regular Star Chart missions and ordinary enemy rolls.
    return (route.sourceKind === "mission" && route.context.nodeId?.startsWith("data:node/") === true && !route.context.isEvent)
        || (route.sourceKind === "enemy" && route.context.enemyId !== undefined);
}

/** True only for verified rotational Tusk Thumper resource routes gated by Cetus daylight. */
export function isCetusDaylightFarmableRoute(route: AcquisitionRoute): boolean {
    if (isAcquisitionPurchase(route)
        || route.sourceKind !== "enemy"
        || route.availability !== "available"
        || route.context.isEvent
        || route.context.availabilityWindow !== CETUS_DAYLIGHT_WINDOW
        || getThumperResourceFaction(route.sourceId) !== "tusk"
        || !hasVerifiedAcquisitionEvidence(route)
        || !isRepeatableGameplayRoute(route)) {
        return false;
    }
    const availability = classifyDossierRouteAvailability(route);
    return availability === "rotational" && acquisitionRouteGroup(route, availability) === "limited";
}

/** A quest replay or a published reward-table slot alone is not proof of repeatable rewards. */
export function isRouteFarmableNow(route: AcquisitionRoute, cetusDaylight = false): boolean {
    if (isAcquisitionPurchase(route) || route.availability === "temporarily-unavailable"
        || !hasVerifiedAcquisitionEvidence(route) || !isRepeatableGameplayRoute(route)) return false;
    const availability = classifyDossierRouteAvailability(route);
    const group = acquisitionRouteGroup(route, availability);
    if (group === "current") return true;
    return cetusDaylight === true
        && route.sourceKind === "enemy"
        && route.availability === "available"
        && !route.context.isEvent
        && route.context.availabilityWindow === CETUS_DAYLIGHT_WINDOW
        && getThumperResourceFaction(route.sourceId) === "tusk"
        && availability === "rotational"
        && group === "limited";
}


/** Vaulting removes normal drops, not vendor offers or openings backed by recorded stock. */
export function isRouteExcludedWhenHidingVaulted(route: AcquisitionRoute, progress: RoutePlayerProgress): boolean {
    if (route.sourceKind === "mission") return isDossierVaultedRelic(route.rewardItemId);
    if (route.sourceKind !== "relic" || !route.context.baseRelicId || !isDossierVaultedRelic(route.context.baseRelicId)) return false;
    return route.inputs.length === 0 || route.inputs.some(({ itemId, count }) => (progress.inventoryCounts?.[itemId] ?? 0) < count);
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
    const label = getAcquisitionSourceDisplayLabel(id);
    if (!label) return id.split("/").pop()?.replace(/[-_]/g, " ") ?? id;
    return label;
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

const CACHE_ORDINALS: Readonly<Record<string, string>> = { A: "1st", B: "2nd", C: "3rd" };
const PERITA_MODES: Readonly<Record<string, string>> = { ooid: "Sandstorm Survival", coral: "Harvest", silica: "Engineer Defense" };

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
    const cache = context.gameMode === "Caches" && context.rotation ? CACHE_ORDINALS[context.rotation] : undefined;
    const location = cache && context.locationLabel ? describeCacheLocation(context.locationLabel) : context.locationLabel;
    const peritaNode = context.nodeId?.startsWith("data:node/perita/") ? context.nodeId.slice("data:node/perita/".length) : undefined;
    const mode = peritaNode ? PERITA_MODES[peritaNode] ?? context.gameMode : context.gameMode;
    const parts = [location, node, cache ? "Resource caches" : mode, context.difficulty,
        cache ? cache + " resource cache" : context.rotation ? context.rotation === "Weekly Warframe choice" ? context.rotation : "Rotation " + context.rotation : undefined,
        context.bountyTier, context.bountyStage === undefined || /^Stage\s+\d+\b/i.test(context.stageLabel ?? "")
        ? undefined : "Stage " + context.bountyStage,
        context.refinement ? context.refinement.charAt(0).toUpperCase() + context.refinement.slice(1) : undefined,
        context.variant, context.stageLabel, context.availabilityWindow];
    const labels: string[] = [];
    for (const part of parts) if (part && !labels.includes(part)) labels.push(part);
    return labels;
}


const SCRAPER_HOSTS = ["warplantool.com", "warframe-tracker.com", "timesaver.gg", "gamers.wiki"];

const EVIDENCE_AUTHORITY_ORDER = {
    "DE drop table": 0,
    "Update notes": 1,
    "Warframe Wiki": 2,
    "Fandom archive": 3,
};

type EvidenceAuthority = keyof typeof EVIDENCE_AUTHORITY_ORDER;

function parseEvidenceUrl(raw?: string | null): URL | null {
    if (!raw) return null;
    try {
        const url = new URL(raw);
        return url.protocol === "https:" || url.protocol === "http:" ? url : null;
    } catch {
        return null;
    }
}

export function isPlayerFacingMirrorOrRepoUrl(raw?: string | null): boolean {
    const url = parseEvidenceUrl(raw);
    if (!url) return false;
    const host = url.hostname.replace(/\.$/, "");
    return SCRAPER_HOSTS.some(domain => host === domain || host.endsWith(`.${domain}`))
        || ((host === "github.com" || host === "www.github.com") && /^\/appl3tree\/tenno-hub(?:\/|$)/i.test(url.pathname));
}

function playerFacingEvidenceAuthority(raw?: string | null): EvidenceAuthority | null {
    const url = parseEvidenceUrl(raw);
    if (!url) return null;
    if (url.hostname === "wiki.warframe.com") return "Warframe Wiki";
    if (url.hostname === "warframe.fandom.com") return "Fandom archive";
    if (url.hostname !== "warframe.com" && url.hostname !== "www.warframe.com") return null;
    if (/^\/droptables(?:\/|$)/i.test(url.pathname)) return "DE drop table";
    return /^\/(?:[a-z]{2}(?:-[a-z]+)?\/)?patch-notes(?:\/|$)/i.test(url.pathname) ? "Update notes" : null;
}

export function isAuthoritativeAcquisitionEvidenceUrl(url: string): boolean {
    return playerFacingEvidenceAuthority(url) !== null;
}

/** Label an evidence citation by its true authority rather than a catch-all "Wiki" string. */
export function formatEvidenceAuthorityLabel(
    evidence: Pick<SourceEvidence, "source" | "sourceUrl" | "authorityLabel"> & { dataset?: string },
): string {
    const explicit = evidence.authorityLabel?.trim();
    if (explicit) return explicit;

    const authority = playerFacingEvidenceAuthority(evidence.sourceUrl);
    if (authority) return authority;
    const url = evidence.sourceUrl?.trim().toLowerCase() ?? "";
    if (url.includes("github.com/wfcd/")) return "WFCD dataset";
    if (url.includes("github.com/calamity-inc/warframe-public-export")) return "DE Public Export";
    if (url.includes("alecaframe.com")) return "AlecaFrame";
    if (isPlayerFacingMirrorOrRepoUrl(url)) return "Reference";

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
    authorityLabel: EvidenceAuthority;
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

/** Cite DE drop tables, patch notes and the Warframe wikis; never fall back to a scraper or repo. */
export function selectPlayerFacingEvidenceLinks(evidence: readonly SourceEvidence[]): PlayerFacingEvidenceLink[] {
    const byUrl = new Map<string, PlayerFacingEvidenceLink>();
    for (const entry of evidence) {
        const url = entry.sourceUrl?.trim();
        if (!url) continue;
        const authorityLabel = playerFacingEvidenceAuthority(url);
        if (!authorityLabel) continue;
        const existing = byUrl.get(url);
        if (existing) {
            existing.locator ??= formatPlayerFacingLocator(entry.locator);
            existing.revision ??= formatPlayerFacingRevision(entry.sourceRevision);
        } else {
            byUrl.set(url, {
                url, authorityLabel, source: entry.source,
                locator: formatPlayerFacingLocator(entry.locator), revision: formatPlayerFacingRevision(entry.sourceRevision),
            });
        }
    }
    return [...byUrl.values()].sort((a, b) => EVIDENCE_AUTHORITY_ORDER[a.authorityLabel] - EVIDENCE_AUTHORITY_ORDER[b.authorityLabel]
        || a.url.localeCompare(b.url));
}

function resolveCatalogOrCurrencyName(id: string): string {
    if (id === "currency:judgement-points" || id === JUDGEMENT_POINTS_ITEM_ID) return "Judgement Points";
    const currency = describeAcquisitionCurrency(id);
    if (currency) return currency;
    const displayName = getAcquisitionItemDisplayName(id);
    if (displayName) return displayName;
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
        const displayName = getAcquisitionItemDisplayName(id);
        if (displayName) return displayName;
    }
    const disfavor = FACTION_INITIATIONS.find(entry => entry.disfavorId === id);
    if (disfavor) return disfavor.name + " rank -1 or -2";
    const firstInitiation = FACTION_INITIATIONS.find(entry => entry.firstInitiationId === id);
    if (firstInitiation) return firstInitiation.name + " first initiation";
    const initiation = FACTION_INITIATIONS.find(entry => entry.initiationId === id);
    if (initiation) return initiation.name + " initiation";
    const faction = FACTION_SIGIL_RANKS.find(entry => entry.rankId === id);
    if (faction) return `${faction.name} Rank ${faction.rank} - ${faction.title}`;
    const known = getAcquisitionProgressionLabel(id);
    if (known) return known;
    const readable = id.split("/").pop() ?? id;
    return readable.replace(/[_-]+/g, " ").split(" ").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

export type RoutePlayerProgress = {
    hasAccountData: boolean;
    completedPrereqs: Readonly<Record<string, boolean>>;
    masteryRank: number | null;
    inventoryCounts?: Readonly<Record<string, number>>;
    hasInventorySnapshot?: boolean;
    quantitySources?: Readonly<Record<string, unknown>>;
    vaultTrader?: VaultTrader | null;
};

function masteryMinimum(gate: CraftingPrerequisite): number | undefined {
    if (gate.kind !== "mastery") return undefined;
    const fromId = /^mastery_rank_(\d+)$/.exec(gate.id);
    return gate.minimum ?? (fromId ? Number(fromId[1]) : undefined);
}

export function describeAcquisitionGate(gate: CraftingPrerequisite): string {
    if (isItemBalancePrerequisite(gate)) return describeItemBalanceRequirement(gate);
    const mastery = masteryMinimum(gate);
    if (mastery !== undefined) return `Mastery Rank ${mastery}`;
    const label = describeAcquisitionPrerequisite(gate.id);
    if (gate.minimum == null || /\brank\s+\d+/i.test(label)) return label;
    return `${label} · ${gate.kind === "syndicate-rank" ? "Rank" : "minimum"} ${gate.minimum.toLocaleString()}`;
}

export type RoutePlayerAccess = {
    status: "accessible" | "locked" | "requirements-unverified" | "no-prerequisites";
    missingLabels: string[];
};

/** Distinguish a recorded blocker from a requirement the player has not recorded. */
export function evaluateRoutePlayerAccess(route: AcquisitionRoute, progress: RoutePlayerProgress): RoutePlayerAccess {
    const opensRelic = route.sourceKind === "relic" && route.context.baseRelicId !== undefined;
    const unknownRequirements = route.prerequisitesDisposition === "unknown" || route.prerequisitesDisposition === "partially-known";
    if (route.prerequisites.length === 0 && !opensRelic && !unknownRequirements) return { status: "no-prerequisites", missingLabels: [] };
    const missing = new Set<string>();
    let locked = false;
    if (opensRelic) {
        for (const { itemId, count } of route.inputs) {
            const recorded = progress.inventoryCounts?.[itemId];
            if (recorded === undefined || recorded < count) missing.add(describeAcquisitionPrerequisite(itemId));
            if (recorded !== undefined && recorded < count) locked = true;
        }
    }
    for (const gate of route.prerequisites) {
        let completed: boolean | undefined;
        if (progress.hasAccountData) {
            completed = progress.completedPrereqs[gate.id];
            const mastery = masteryMinimum(gate);
            const balanceGate = resolveItemBalanceGate(gate) ?? parseItemBalanceGateId(gate.id);
            if (mastery !== undefined && progress.masteryRank !== null) {
                completed = progress.masteryRank >= mastery;
            } else if (balanceGate) {
                const balance = progress.inventoryCounts?.[balanceGate.itemId]
                    ?? (balanceGate.itemId === JUDGEMENT_POINTS_ITEM_ID ? progress.inventoryCounts?.["currency:judgement-points"] : undefined);
                if (balanceGate.minimum === 0 || balance !== undefined) completed = (balance ?? 0) >= balanceGate.minimum;
            }
        }
        if (completed !== true) missing.add(describeAcquisitionGate(gate));
        if (completed === false) locked = true;
    }
    const unverified = unknownRequirements || (opensRelic && route.inputs.length === 0) || missing.size > 0;
    return { status: locked ? "locked" : unverified ? "requirements-unverified" : "accessible", missingLabels: [...missing] };
}

export function describeAcquisitionCost(amount: number, currencyId: string | null, compact = false): string {
    const unit = compact && currencyId === "currency:credits" ? "Cr"
        : compact && currencyId?.startsWith("currency:standing/") ? "Standing"
            : currencyId ? resolveCatalogOrCurrencyName(currencyId) : "Unspecified currency";
    return `${amount.toLocaleString()} ${unit}`;
}

export type AcquisitionAction = {
    action: string;
    destination: string;
    condition: string;
    rateDetail: string | null;
};

export type AcquisitionDirection = Pick<AcquisitionAction, "action" | "destination"> & { container: boolean };

/** Share the displayed action and destination with route search without formatting each rate. */
export function describeAcquisitionDirection(route: AcquisitionRoute, source = describeAcquisitionRouteTitle(route)): AcquisitionDirection {
    const title = source.replace(/^Key Rewards:\s*| \(ExportSyndicates\)$/g, "");
    const purchase = isAcquisitionPurchase(route);
    const container = /^data:container\//.test(route.sourceId) || /\b(?:container|chest|coffer|locker|carrypod|crate)s?\b/i.test(title);
    if (route.sourceId === "data:vendor/iron-wake/steel-meridian-surplus" || route.sourceId === "data:vendor/iron-wake/dumpster") {
        return { action: "Visit Iron Wake on Earth", destination: "Mod Storage Box near Cressa Tal", container };
    }
    const alreadyAction = /^(?:buy|purchase|research|earn|complete|visit|claim|replicate|open|craft)\b/i.test(title);
    let action = title;
    if (route.sourceKind === "enemy") action = `${container ? "Open" : "Defeat"} ${title}`;
    else if (route.sourceKind === "relic") action = alreadyAction ? title : `Open ${title}`;
    else if (route.sourceKind === "mission" || route.sourceKind === "quest") action = alreadyAction ? title : `Complete ${title}`;
    else if (route.sourceKind === "clan") action = alreadyAction ? title : `Replicate at ${title}`;
    else if (purchase) action = alreadyAction ? title : `Buy from ${title}`;
    const { nodeId, gameMode, stageLabel } = route.context;
    const enemyNode = route.sourceKind === "enemy" && nodeId ? describeAcquisitionSource(nodeId) : undefined;
    const parsedNode = enemyNode?.match(/^(.+?) - ([^(]+?)(?:\s+\(([^)]+)\))?$/);
    const context = parsedNode ? {
        ...route.context,
        nodeId: undefined,
        locationLabel: `${parsedNode[2]}, ${parsedNode[1]}`,
        gameMode: gameMode ?? parsedNode[3],
    } : route.context;
    const parts = describeAcquisitionContext(context).filter(part => part !== title
        && !title.includes(`(${part})`) && (!purchase || part !== stageLabel));
    if (route.chance.kind === "conditional" && route.chance.trigger.kind === "unknown") parts.push("Trigger chance not established");
    return { action, destination: parts.join(" · "), container };
}

/** Retain the published payment and keep it separate from drop odds. */
export function describeAcquisitionAction(route: AcquisitionRoute, { action, destination, container } = describeAcquisitionDirection(route)): AcquisitionAction {
    const purchase = isAcquisitionPurchase(route);
    const chance = computeEffectiveRouteChance(route.chance,
        purchase ? "per purchase" : route.sourceKind === "relic" || container ? "per opening"
            : route.sourceKind === "enemy" ? "per kill" : route.sourceKind === "mission" ? "per run" : "per attempt",
        route.sourceId.startsWith("data:enemymod/") && !container ? "enemy mod roll" : undefined);
    const rate = chance.unit ? `${chance.formattedPrimary} · ${chance.unit}` : chance.formattedPrimary;
    const prices: string[] = [];
    if (purchase) {
        for (const cost of route.costs) {
            if (cost.amount !== null) prices.push(describeAcquisitionCost(cost.amount, cost.currencyId, true));
        }
        for (const input of route.inputs) {
            prices.push(describeAcquisitionCost(input.count, input.itemId, true));
        }
    }
    const condition = purchase ? (prices.join(" + ") || "Price not listed") : rate;
    const isGuaranteed = route.chance.kind === "known" && route.chance.semantics === "guaranteed" && route.chance.value === 1;
    const rateDetail = purchase && !isGuaranteed ? [rate, chance.breakdownText].filter(Boolean).join(" · ") : chance.breakdownText;
    return { action, destination, condition, rateDetail };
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

export const RELIC_REFINEMENT_SOURCE_ID = "data:relic-refinement";

/** Remove circular Void Relic Refinement routes from player-facing relic farming tables. */
export function filterRelicFarmingRoutes(routes: readonly AcquisitionRoute[]): AcquisitionRoute[] {
    return [
        ...new Map(
            routes
                .filter(route => route.sourceId !== RELIC_REFINEMENT_SOURCE_ID)
                .map(route => [route.id, route]),
        ).values(),
    ];
}

const RELIC_SOURCE_KEY_RE = /^data:relic\/(lith|meso|neo|axi|vanguard)\/([a-z0-9]+)$/i;
const VARZIA_RELIC_NAME_RE = /\b(Lith|Meso|Neo|Axi|Vanguard)\s+([A-Za-z0-9]+)\s+Relic\b/i;

const REFINEMENT_BY_CONTEXT: Readonly<Record<string, RefinementTier>> = {
    intact: "Intact",
    exceptional: "Exceptional",
    flawless: "Flawless",
    radiant: "Radiant",
};
const REFINEMENT_ORDER: Readonly<Record<RefinementTier | "Unrefinable", number>> = {
    Intact: 0,
    Exceptional: 1,
    Flawless: 2,
    Radiant: 3,
    Unrefinable: 4,
};
const REFINEMENT_TRACES: Readonly<Record<RefinementTier, number>> = {
    Intact: 0,
    Exceptional: 25,
    Flawless: 50,
    Radiant: 100,
};
const RELIC_RARITIES: readonly RelicRarity[] = ["Common", "Uncommon", "Rare"];

export type RelicRefinementTierRow = {
    tier: RefinementTier | "Unrefinable";
    route: AcquisitionRoute;
    rate: number;
    condition: string;
    traces: number | null;
    itemId: string | undefined;
    owned: number;
    isRecommended: boolean;
};

export type RelicOpeningSummary = {
    sourceId: string;
    baseRelicId: string;
    primaryRoute: AcquisitionRoute;
    primaryTier: RelicRefinementTierRow;
    primaryRate: number;
    rarity: RelicRarity | null;
    recommendation: RefinementRecommendation | null;
    availabilityLabel: RelicAvailabilityLabel | undefined;
    isFarmableNow: boolean;
    stockRecorded: boolean;
    totalOwned: number;
    tiers: readonly RelicRefinementTierRow[];
};

export function getRelicOpeningCollapseKey(route: AcquisitionRoute): string | null {
    if (route.sourceKind !== "relic" || !route.context.baseRelicId) return null;
    return `${route.sourceId}|${route.context.baseRelicId}|${route.rewardItemId}`;
}

export function countCollapsedAcquisitionRoutes(routes: readonly AcquisitionRoute[]): number {
    const seenRelics = new Set<string>();
    let total = 0;
    for (const route of routes) {
        const key = getRelicOpeningCollapseKey(route);
        if (key) {
            if (seenRelics.has(key)) continue;
            seenRelics.add(key);
        }
        total += 1;
    }
    return total;
}

export function isFarmableRelicAvailabilityLabel(label: RelicAvailabilityLabel | undefined): boolean {
    return label === "Active"
        || label === "Evergreen (Perita)"
        || label === "Available via Palladino"
        || label === "Prime Resurgence"
        || label === "Baro";
}

function isRelicInLivePrimeResurgence(sourceId: string, vaultTrader: VaultTrader | null | undefined): boolean {
    if (!isFreshTimedWorldStateEntry(vaultTrader)) return false;
    const match = RELIC_SOURCE_KEY_RE.exec(sourceId);
    if (!match) return false;
    const targetKey = `${match[1]!.toLowerCase()} ${match[2]!.toLowerCase()}`;
    return (vaultTrader?.inventory ?? []).some((item) => {
        const offerMatch = VARZIA_RELIC_NAME_RE.exec(item.item ?? item.uniqueName ?? "");
        return Boolean(offerMatch && `${offerMatch[1]!.toLowerCase()} ${offerMatch[2]!.toLowerCase()}` === targetKey);
    });
}

export function resolveRelicOpeningAvailabilityLabel(
    route: AcquisitionRoute,
    vaultTrader?: VaultTrader | null,
): RelicAvailabilityLabel | undefined {
    if (route.sourceKind !== "relic") return undefined;
    if (isRelicInLivePrimeResurgence(route.sourceId, vaultTrader)) return "Prime Resurgence";
    const relicId = route.context.baseRelicId ?? route.rewardItemId;
    return relicId ? getDossierRelicAvailabilityLabel(relicId) : undefined;
}

export function inferRelicRouteRarity(routes: readonly AcquisitionRoute[]): RelicRarity | null {
    const samples: Array<{ tier: RefinementTier; value: number }> = [];
    for (const route of routes) {
        const tier = route.context.refinement ? REFINEMENT_BY_CONTEXT[route.context.refinement] : undefined;
        if (!tier || route.chance.kind !== "known") continue;
        samples.push({ tier, value: route.chance.value });
    }
    if (samples.length === 0) return null;
    let bestRarity: RelicRarity | null = null;
    let bestError = Infinity;
    for (const rarity of RELIC_RARITIES) {
        let error = 0;
        for (const sample of samples) {
            const def = REFINEMENT_DEFINITIONS.find(entry => entry.tier === sample.tier);
            if (!def) continue;
            error += Math.abs(sample.value - def.rates[rarity]);
        }
        const meanError = error / samples.length;
        if (meanError < bestError) {
            bestError = meanError;
            bestRarity = rarity;
        }
    }
    return bestError <= 0.02 ? bestRarity : null;
}

function expandRelicInventoryIds(itemId: string | undefined): readonly string[] {
    if (!itemId) return [];
    const pair = LITH_G12_PAIRS.find(entry => entry.primary === itemId || entry.alternate === itemId);
    return pair ? [pair.primary, pair.alternate] : [itemId];
}

function readRelicInventoryIdStock(
    progress: RoutePlayerProgress,
    itemId: string | undefined,
): { recorded: boolean; owned: number } {
    const ids = expandRelicInventoryIds(itemId);
    if (ids.length === 0) return { recorded: false, owned: 0 };
    const counts = progress.inventoryCounts;
    const sources = progress.quantitySources;
    let recorded = progress.hasInventorySnapshot === true;
    let owned = 0;
    for (const id of ids) {
        if (counts && Object.hasOwn(counts, id)) {
            recorded = true;
            owned += Math.max(0, Math.floor(Number(counts[id] ?? 0) || 0));
        } else if (sources && Object.hasOwn(sources, id)) {
            recorded = true;
        }
    }
    return { recorded, owned };
}

export function buildRelicOpeningSummary(
    routes: readonly AcquisitionRoute[],
    progress: RoutePlayerProgress,
    sortMode: AcquisitionSortMode,
    extraInventoryIds?: ReadonlySet<string>,
    vaultTrader?: VaultTrader | null,
): RelicOpeningSummary {
    const rarity = inferRelicRouteRarity(routes);
    const recommendation = rarity ? recommendRefinement(rarity) : null;
    const tiers: RelicRefinementTierRow[] = routes.map((route) => {
        const tier: RefinementTier | "Unrefinable" = route.context.refinement && REFINEMENT_BY_CONTEXT[route.context.refinement]
            ? REFINEMENT_BY_CONTEXT[route.context.refinement]!
            : "Unrefinable";
        const rate = getAcquisitionSortRate(route);
        const condition = describeAcquisitionAction(route).condition;
        const itemId = route.inputs[0]?.itemId;
        const traces = tier === "Unrefinable" ? null : (route.refinementCostFromIntact ?? REFINEMENT_TRACES[tier]);
        const stock = readRelicInventoryIdStock(progress, itemId);
        return {
            tier,
            route,
            rate,
            condition,
            traces,
            itemId,
            owned: stock.owned,
            isRecommended: Boolean(recommendation && tier === recommendation.tier),
        };
    }).sort((a, b) => REFINEMENT_ORDER[a.tier] - REFINEMENT_ORDER[b.tier] || b.rate - a.rate);

    const countedIds = new Set<string>();
    let totalOwned = 0;
    let stockRecorded = progress.hasInventorySnapshot === true;
    const addOwnedId = (rawId: string | undefined) => {
        for (const id of expandRelicInventoryIds(rawId)) {
            if (countedIds.has(id)) continue;
            countedIds.add(id);
            const counts = progress.inventoryCounts;
            const sources = progress.quantitySources;
            if (counts && Object.hasOwn(counts, id)) {
                stockRecorded = true;
                totalOwned += Math.max(0, Math.floor(Number(counts[id] ?? 0) || 0));
            } else if (sources && Object.hasOwn(sources, id)) {
                stockRecorded = true;
            }
        }
    };
    for (const tier of tiers) addOwnedId(tier.itemId);
    addOwnedId(routes[0]!.context.baseRelicId);
    if (extraInventoryIds) {
        for (const id of extraInventoryIds) addOwnedId(id);
    }

    const highestRateTier = tiers.reduce((best, candidate) => {
        if (candidate.rate !== best.rate) return candidate.rate > best.rate ? candidate : best;
        return (candidate.traces ?? Infinity) < (best.traces ?? Infinity) ? candidate : best;
    }, tiers[0]!);
    const recommendedTier = recommendation ? tiers.find(entry => entry.tier === recommendation.tier) : undefined;
    const primaryTier = sortMode === "chance_desc" ? highestRateTier : (recommendedTier ?? highestRateTier);

    const effectiveVaultTrader = progress.vaultTrader ?? vaultTrader ?? null;
    const availabilityLabel = resolveRelicOpeningAvailabilityLabel(primaryTier.route, effectiveVaultTrader);
    return {
        sourceId: primaryTier.route.sourceId,
        baseRelicId: primaryTier.route.context.baseRelicId ?? "",
        primaryRoute: primaryTier.route,
        primaryTier,
        primaryRate: primaryTier.rate,
        rarity,
        recommendation,
        availabilityLabel,
        isFarmableNow: isFarmableRelicAvailabilityLabel(availabilityLabel),
        stockRecorded,
        totalOwned,
        tiers,
    };
}

/** Evaluate access for a collapsed relic opening across any owned refinement copy plus route prerequisites. */
export function evaluateRelicOpeningAccess(
    summary: RelicOpeningSummary,
    progress: RoutePlayerProgress,
): RoutePlayerAccess {
    const route = summary.primaryRoute;
    const unknownRequirements = route.prerequisitesDisposition === "unknown" || route.prerequisitesDisposition === "partially-known";
    const missing = new Set<string>();
    let locked = false;
    if (summary.totalOwned < 1) {
        missing.add(describeAcquisitionSource(summary.sourceId));
        if (summary.stockRecorded) locked = true;
    }
    for (const gate of route.prerequisites) {
        let completed: boolean | undefined;
        if (progress.hasAccountData) {
            completed = progress.completedPrereqs[gate.id];
            const mastery = masteryMinimum(gate);
            const balanceGate = resolveItemBalanceGate(gate) ?? parseItemBalanceGateId(gate.id);
            if (mastery !== undefined && progress.masteryRank !== null) {
                completed = progress.masteryRank >= mastery;
            } else if (balanceGate) {
                const balance = progress.inventoryCounts?.[balanceGate.itemId]
                    ?? (balanceGate.itemId === JUDGEMENT_POINTS_ITEM_ID ? progress.inventoryCounts?.["currency:judgement-points"] : undefined);
                if (balanceGate.minimum === 0 || balance !== undefined) completed = (balance ?? 0) >= balanceGate.minimum;
            }
        }
        if (completed !== true) missing.add(describeAcquisitionGate(gate));
        if (completed === false) locked = true;
    }
    const unverified = unknownRequirements || missing.size > 0;
    return { status: locked ? "locked" : unverified ? "requirements-unverified" : "accessible", missingLabels: [...missing] };
}

function relicPriorityBucket(summary: RelicOpeningSummary): number {
    if (summary.isFarmableNow) return 0;
    if (summary.totalOwned > 0) return 1;
    return 2;
}

/** Rank relic openings: Active/Rotational first, then Owned Vaulted, then unowned Vaulted (tie-broken by drop %). */
export function compareRelicOpeningSummaries(
    a: RelicOpeningSummary,
    b: RelicOpeningSummary,
    sortMode: AcquisitionSortMode,
): number {
    if (sortMode === "source_asc") return 0;
    if (sortMode === "chance_desc") return b.primaryRate - a.primaryRate;
    const byBucket = relicPriorityBucket(a) - relicPriorityBucket(b);
    if (byBucket) return byBucket;
    const byRate = b.primaryRate - a.primaryRate;
    if (byRate) return byRate;
    return b.totalOwned - a.totalOwned;
}
