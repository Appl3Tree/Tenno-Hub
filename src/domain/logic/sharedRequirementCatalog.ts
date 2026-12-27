import { FACTION_INITIATIONS, FACTION_OFFER_RANK_IDS } from "../catalog/syndicates/factionAugmentRanks";
import { getRelicRefinementInputOptions } from "../items/relicRefinementInputs";
import { canonicalizeCatalogCounts, getCanonicalCatalogId } from "../catalog/catalogIdentity";
import { isRecordPlannerEligible, isRecordRecipeOutputEligible } from "../catalog/acquisitionEligibility";
import { getSyndicateAcquisitionRoutes, getSyndicateSourcePrerequisites, evaluateSyndicateAcquisitionRoute } from "../syndicates/vendorAcquisition";
import { canonicalizeVendorSourceId } from "../syndicates/vendorSourceCanonical";
import type { SyndicateState } from "../types";
import acquisitionRouteSourcesJson from "../../data/_generated/acquisition-route-sources.v2.auto.json";
import routeAccessJson from "../../data/_generated/farming-route-access.v2.auto.json";
import { getRelicInventoryIds } from "../items/relicInventory";
import acquisitionInputsJson from "../../data/_generated/farming-acquisition-inputs.v1.auto.json";
import { getCompactFarmingRouteAccess, type CompactFarmingRouteAccess } from "../items/compactFarmingRouteAccess";
import type { FarmingRouteAccess } from "../items/routeAvailabilityClassification";
import { PR } from "../ids/prereqIds";
import { PERITA_GARNET_PRECEDING_NODES } from "../catalog/starChart/peritaAccess";
import internalFarmingRecords from "../../data/_generated/internal-farming-exceptions.v1.auto.json";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { alternatePrefixCatalogId } from "../../catalog/items/itemAcquisition";
import { getOwnedCountForCatalogId } from "../goals/catalogGoals";
import { FULL_CATALOG, type CatalogId } from "../catalog/loadFullCatalog";
import { getPrimeAvailabilityStatus } from "../catalog/vaultedItems";
import { PRODUCTION_CRAFTING_RECIPES } from "../items/productionFarmingRecipes";
import { isInternalFarmingRecord, isInherentFarmingRecord, isMissionLaunchDescriptor, isRetiredTowerKey } from "../items/internalFarmingRecord";
import { getLoadedItemAcquisitionDisposition } from "../items/itemAcquisitionDispositions";
import {
    JUDGEMENT_POINTS_ITEM_ID,
    evaluateFarmingRouteAccess,
    isClaimedOneTimeQuestReward,
    resolveItemBalanceGate,
} from "./sourcePrerequisiteAccess";
import { canShowFarmingCatalogItem, canShowFarmingSource } from "./farmingPlannerAccess";
import { isEntitySpoilerConcealed } from "./spoilerVisibility";
import { foundryCountsToPendingCrafts, normalizeFoundryCounts } from "../items/foundryInventory";
import type { FarmingAccessibilityMode } from "../../lib/farmingPlannerPreferences";
import type { VaultTrader } from "../../lib/worldStateCache";
import { getAcquisitionSourceAvailability, getReconciledRelicAvailabilityStatus, isActiveRelicOffer } from "./acquisitionAvailability";
import {
    buildSharedRequirementPlan,
    isActionableAcquisitionSource,
    type AcquisitionInputOption,
    type BalanceRequirement,
    type PendingCraft,
    type RequirementAcquisitionOption,
    type RequirementItemDefinition,
    type RequirementRecipe,
    type SharedRequirementInput,
    type SharedRequirementPlan,
} from "./sharedRequirementEngine";

export type SharedCatalogGoal = {
    id: string;
    type: string;
    catalogId: string;
    qty: number;
    isActive: boolean;
    priority?: number;
};

export type SharedCatalogInventory = {
    counts?: Record<string, number>;
    foundryCounts?: Record<string, number>;
    credits?: number;
    arcaneRanks?: Record<string, Record<string, number>>;
    hasInventorySnapshot?: boolean;
};

export type SharedCatalogPlanArgs = {
    goals: SharedCatalogGoal[];
    inventory: SharedCatalogInventory;
    completedPrereqs: Record<string, boolean>;
    pendingCrafts?: PendingCraft[];
    planPreferenceByItem?: Record<string, "acquire" | "craft">;
    preferredRecipeIdByItem?: Record<string, string>;
    accessibilityMode?: FarmingAccessibilityMode;
    spoilerProtection?: boolean;
    explicitCompletedPrereqs?: Record<string, boolean>;
    maxDepth?: number;
    maxWork?: number;
    vaultTrader?: VaultTrader | null;
    syndicates?: Record<string, SyndicateState>;
};

type CatalogRecipeIndex = {
    recipesByOutput: Record<string, RequirementRecipe[]>;
    blueprintIds: Set<string>;
    itemIds: Set<string>;
    revision: number;
};

let catalogRecipeIndex: CatalogRecipeIndex | null = null;
const internalRecordIds = new Set(internalFarmingRecords.ids);
// The compact projections may still use a vendor's legacy source ID. Keep
// its access and input data attached when coalescing equivalent offers.
const sourceAliases = new Map<string, string[]>();
const routeAccess: CompactFarmingRouteAccess = {
    ...routeAccessJson as unknown as CompactFarmingRouteAccess,
    sources: routeAccessJson.sources.map((sourceId) => {
        const canonical = canonicalizeVendorSourceId(sourceId);
        if (canonical !== sourceId) {
            const aliases = sourceAliases.get(canonical);
            if (aliases) aliases.push(sourceId);
            else sourceAliases.set(canonical, [sourceId]);
        }
        return canonical;
    }),
};
const acquisitionInputs = acquisitionInputsJson as Record<string, Record<string, AcquisitionInputOption[]>>;
const trackedPrerequisites = new Set<string>([...Object.values(PR), ...PERITA_GARNET_PRECEDING_NODES, ...FACTION_OFFER_RANK_IDS, ...FACTION_INITIATIONS.flatMap(f => [f.initiationId, f.firstInitiationId, f.disfavorId])]);

type CompactRouteSourceIndex = { sourcePool?: unknown; byCatalogId?: unknown; canonicalByCatalogId?: unknown };
const COMPACT_ROUTE_SOURCE_INDEX = acquisitionRouteSourcesJson as CompactRouteSourceIndex;
const ROUTE_SOURCE_POOL = Array.isArray(COMPACT_ROUTE_SOURCE_INDEX.sourcePool)
    ? COMPACT_ROUTE_SOURCE_INDEX.sourcePool.map((value) => typeof value === "string" ? canonicalizeVendorSourceId(value) : "")
    : [];
const ROUTE_SOURCE_IDS_BY_CATALOG_ID = COMPACT_ROUTE_SOURCE_INDEX.byCatalogId && typeof COMPACT_ROUTE_SOURCE_INDEX.byCatalogId === "object" && !Array.isArray(COMPACT_ROUTE_SOURCE_INDEX.byCatalogId)
    ? COMPACT_ROUTE_SOURCE_INDEX.byCatalogId as Record<string, unknown>
    : {};
const ROUTE_CANONICAL_BY_CATALOG_ID = COMPACT_ROUTE_SOURCE_INDEX.canonicalByCatalogId && typeof COMPACT_ROUTE_SOURCE_INDEX.canonicalByCatalogId === "object" && !Array.isArray(COMPACT_ROUTE_SOURCE_INDEX.canonicalByCatalogId)
    ? COMPACT_ROUTE_SOURCE_INDEX.canonicalByCatalogId as Record<string, string>
    : {};

function asCatalogId(value: string): CatalogId {
    return value as CatalogId;
}

type CachedSourceAccess = Pick<
    RequirementAcquisitionOption,
    "state" | "availability" | "missingPrereqs" | "unconfirmedPrereqs" | "balanceRequirements"
>;

function canonicalizePlannerItemId(rawId: string): string {
    if (rawId === "currency:judgement-points") return JUDGEMENT_POINTS_ITEM_ID;
    return getCanonicalCatalogId(rawId);
}

function canonicalizeInventoryCountsWithCurrencies(rawCounts: Record<string, number> | undefined): Record<string, number> {
    const counts = canonicalizeCatalogCounts(rawCounts);
    if (rawCounts && Object.prototype.hasOwnProperty.call(rawCounts, "currency:judgement-points")) {
        const rawJp = rawCounts["currency:judgement-points"];
        const jpAmount = typeof rawJp === "number" && Number.isFinite(rawJp) ? Math.max(0, Math.floor(rawJp)) : 0;
        counts[JUDGEMENT_POINTS_ITEM_ID] = (counts[JUDGEMENT_POINTS_ITEM_ID] ?? 0) + jpAmount;
    }
    return counts;
}

function extractScopedBalanceRequirements(
    scoped: readonly FarmingRouteAccess[],
): BalanceRequirement[] | undefined {
    if (!scoped.length) return undefined;
    const perRow = scoped.map((row) => {
        const byItem = new Map<string, number>();
        for (const gate of row.prerequisites) {
            const resolved = resolveItemBalanceGate(gate);
            if (resolved && resolved.minimum > 0) {
                byItem.set(resolved.itemId, Math.max(byItem.get(resolved.itemId) ?? 0, resolved.minimum));
            }
        }
        return byItem;
    });
    const firstRow = perRow[0]!;
    const shared: BalanceRequirement[] = [];
    for (const [itemId, firstMin] of firstRow.entries()) {
        let minAcrossRows = firstMin;
        let requiredInEveryRow = true;
        for (let i = 1; i < perRow.length; i += 1) {
            const otherMin = perRow[i]!.get(itemId);
            if (otherMin === undefined) {
                requiredInEveryRow = false;
                break;
            }
            if (otherMin < minAcrossRows) minAcrossRows = otherMin;
        }
        if (requiredInEveryRow) {
            shared.push({ itemId, minimum: minAcrossRows });
        }
    }
    if (!shared.length) return undefined;
    return shared.sort((a, b) => a.itemId.localeCompare(b.itemId));
}

function getAcquisitionInputOptions(catalogId: string | null | undefined, sourceId: string): AcquisitionInputOption[] | undefined {
    const inputs = catalogId ? acquisitionInputs[catalogId] : undefined;
    if (!inputs) return undefined;
    const direct = inputs[sourceId];
    if (direct) return direct;
    const aliases = sourceAliases.get(sourceId);
    if (aliases) {
        for (const alias of aliases) {
            const options = inputs[alias];
            if (options) return options;
        }
    }
    return undefined;
}

function normalizeAcquisitionInputOptions(
    rawOptions: readonly AcquisitionInputOption[] | undefined,
): AcquisitionInputOption[] | undefined {
    if (!rawOptions?.length) return undefined;
    return rawOptions.map((option) => ({
        ...option,
        inputs: option.inputs.map((part) => ({
            itemId: canonicalizePlannerItemId(part.itemId),
            count: part.count,
        })),
        ...(option.balanceRequirements?.length
            ? {
                balanceRequirements: option.balanceRequirements.map((req) => ({
                    itemId: canonicalizePlannerItemId(req.itemId),
                    minimum: req.minimum,
                })),
            }
            : {}),
    }));
}

function sourceOptionsForCatalogId(
    catalogId: string,
    completedPrereqs: Record<string, boolean>,
    explicitCompletedPrereqs: Record<string, boolean>,
    spoilerProtection: boolean,
    vaultTrader?: VaultTrader | null,
    counts: Record<string, number> = {},
    accessCache = new Map<string, CachedSourceAccess>(),
    syndicates?: Record<string, SyndicateState>,
    hasInventorySnapshot = false,
): { options: RequirementAcquisitionOption[]; hiddenBySpoiler: boolean } {
    if (!isRecordPlannerEligible(catalogId)) return { options: [], hiddenBySpoiler: false };
    if (!canShowFarmingCatalogItem(catalogId, explicitCompletedPrereqs, spoilerProtection)) {
        return { options: [], hiddenBySpoiler: true };
    }
    const altId = alternatePrefixCatalogId(catalogId);
    const mappedId = ROUTE_CANONICAL_BY_CATALOG_ID[catalogId] ?? (altId ? ROUTE_CANONICAL_BY_CATALOG_ID[altId] : undefined);
    const lookupIds = [...new Set([catalogId, mappedId, altId].filter((value): value is string => Boolean(value)))];
    const sourceIndexes = lookupIds.map((id) => ROUTE_SOURCE_IDS_BY_CATALOG_ID[id]).find((value) => Array.isArray(value));
    const publicSourceIds = Array.isArray(sourceIndexes)
        ? sourceIndexes.map((value) => typeof value === "number" ? ROUTE_SOURCE_POOL[value] : null).filter((value): value is string => Boolean(value))
        : [];
    const vendorRoutes = [
        ...getSyndicateAcquisitionRoutes(catalogId),
        ...(altId ? getSyndicateAcquisitionRoutes(altId) : []),
    ];
    const sourceIds = new Set([...publicSourceIds, ...vendorRoutes.map(route => canonicalizeVendorSourceId(route.sourceId))]);
    const output: RequirementAcquisitionOption[] = [];
    let spoilerHiddenSourceCount = 0;
    let nonSpoilerSourceCount = 0;

    for (const sourceId of sourceIds) {
        // This legacy marker means the source is not known. It must never be
        // presented to the planner as a real route.
        if (sourceId === "data:blueprint/unclassified" || sourceId === "data:crafting") continue;
        const source = SOURCE_INDEX[sourceId as keyof typeof SOURCE_INDEX];
        const label = source?.label ?? sourceId;
        if (!canShowFarmingSource(sourceId, label, explicitCompletedPrereqs, spoilerProtection)) {
            spoilerHiddenSourceCount += 1;
            continue;
        }
        nonSpoilerSourceCount += 1;
        const relic = sourceId.match(/^data:relic\/(lith|meso|neo|axi|requiem|vanguard)\/([a-z0-9]+)$/i);
        const relicIds = relic ? getRelicInventoryIds(sourceId) : [];
        const accessKey = `${catalogId}\0${sourceId}`;
        let sourceAccess = accessCache.get(accessKey);
        if (!sourceAccess) {
            let scoped = getCompactFarmingRouteAccess(routeAccess, catalogId, sourceId);
            if (!scoped.length && mappedId && mappedId !== catalogId) {
                scoped = getCompactFarmingRouteAccess(routeAccess, mappedId, sourceId);
            }
            if (!scoped.length && altId) {
                scoped = getCompactFarmingRouteAccess(routeAccess, altId, sourceId);
            }
            const globalAvailability = getAcquisitionSourceAvailability(sourceId, vaultTrader);
            const knownWindows = scoped.map((row) => row.availability).filter((value) => value !== "unknown");
            const restricted = scoped.length > 0 && scoped.every((row) => row.availability === scoped[0]!.availability)
                && ["retired", "currently-inaccessible", "event-limited"].includes(scoped[0]!.availability) ? scoped[0]!.availability : null;
            const vendorRoute = vendorRoutes.find(route => canonicalizeVendorSourceId(route.sourceId) === sourceId);
            const availability = restricted ?? (vendorRoute ? (vendorRoute.rotating ? "rotational" : "permanent")
                : globalAvailability !== "unknown" ? globalAvailability
                : knownWindows.includes("permanent") ? "permanent"
                : knownWindows.length && knownWindows.every((value) => value === knownWindows[0]) ? knownWindows[0]!
                : "unknown");
            const sourceGates = source?.prereqIds ?? (source && scoped.length ? [] : undefined);
            const access = evaluateFarmingRouteAccess(
                sourceGates,
                scoped,
                completedPrereqs,
                trackedPrerequisites,
                { inventoryCounts: counts, hasInventorySnapshot, syndicates },
            );
            const balanceRequirements = extractScopedBalanceRequirements(scoped);
            const missingPrereqs = [...new Set(access.missing)];
            const ownedRelic = relicIds.some((id) => (counts[id] ?? 0) > 0) ? true
                : relicIds.length && relicIds.every((id) => Object.prototype.hasOwnProperty.call(counts, id)) ? false : undefined;
            let state: RequirementAcquisitionOption["state"] = access.state;
            if (vendorRoute) {
                const prereq = getSyndicateSourcePrerequisites(catalogId, sourceId, completedPrereqs);
                const rank = evaluateSyndicateAcquisitionRoute(vendorRoute, syndicates ?? {}, { counts }, catalogId).rank;
                missingPrereqs.push(...prereq.missing);
                if (state === "progression-locked" || (!prereq.accessible && !prereq.unknown) || rank === "locked") {
                    state = "progression-locked";
                } else if (prereq.unknown || access.unconfirmed?.length || (rank === "unknown" && (!scoped.length || state !== "available"))) {
                    state = "unknown";
                } else {
                    state = "available";
                }
            }
            if (relic && relic[1]?.toLowerCase() !== "requiem"
                && (ownedRelic || availability === "permanent" || availability === "vaulted" || isActiveRelicOffer(sourceId, vaultTrader))) {
                const segment = completedPrereqs[PR.JUNCTION_EARTH_MARS];
                state = segment === false ? "progression-locked" : segment === true ? "available" : "unknown";
                if (segment === false) missingPrereqs.push(PR.JUNCTION_EARTH_MARS);
            }
            if (isClaimedOneTimeQuestReward(sourceId, completedPrereqs, catalogId)) state = "unavailable";
            else if ((availability === "retired" && !(relic && ownedRelic)) || availability === "currently-inaccessible") state = "unavailable";
            else if (availability === "vaulted") {
                if (ownedRelic === false) state = "unavailable";
                else if (ownedRelic === undefined) state = "unknown";
            } else if ((availability === "event-limited" || availability === "rotational") && !ownedRelic && !isActiveRelicOffer(sourceId, vaultTrader)) {
                if (state !== "progression-locked") state = "unknown";
            }
            if (availability === "unknown" && state === "available" && !(relic && ownedRelic)) state = "unknown";
            const unconfirmedPrereqs = state === "unknown" && availability === "permanent" ? access.unconfirmed : undefined;
            sourceAccess = {
                state,
                availability,
                ...(missingPrereqs.length ? { missingPrereqs } : {}),
                ...(unconfirmedPrereqs?.length ? { unconfirmedPrereqs } : {}),
                ...(balanceRequirements?.length ? { balanceRequirements } : {}),
            };
            accessCache.set(accessKey, sourceAccess);
        }
        const ownedRelicId = relicIds.find((id) => (counts[id] ?? 0) > 0);
        const rawInputOptions = getAcquisitionInputOptions(catalogId, sourceId)
            ?? getAcquisitionInputOptions(mappedId, sourceId)
            ?? getAcquisitionInputOptions(altId, sourceId)
            ?? (sourceId === "data:resourcebyavatar/kela-de-thaym"
                ? [{ outputQuantity: 1, inputs: [{ itemId: JUDGEMENT_POINTS_ITEM_ID, count: 12 }] }]
                : undefined);
        const inputOptions = sourceId === "data:relic-refinement" ? getRelicRefinementInputOptions(catalogId)
            : relic && relicIds[0]
            ? [{ outputQuantity: 1, inputs: [{ itemId: ownedRelicId ?? relicIds[0], count: 1 }] }]
            : normalizeAcquisitionInputOptions(rawInputOptions);
        output.push({
            sourceId: String(sourceId),
            label,
            ...sourceAccess,
            ...(relic && ownedRelicId ? { ownedRelic: true } : {}),
            ...(isActiveRelicOffer(sourceId, vaultTrader) ? { availabilityConfirmed: true } : {}),
            ...(inputOptions ? { inputOptions } : {}),
        });
    }

    return {
        options: output.sort((a, b) => a.label.localeCompare(b.label) || a.sourceId.localeCompare(b.sourceId)),
        hiddenBySpoiler: spoilerHiddenSourceCount > 0 && nonSpoilerSourceCount === 0,
    };
}

export type CatalogSourceAccessState =
    | "available"
    | "partial"
    | "blocked"
    | "vaulted"
    | "limited"
    | "retired"
    | "market"
    | "unknown";

export type CatalogSourceAccessSummary = {
    state: CatalogSourceAccessState;
    missing: string[];
    reason?: string;
};

const MARKET_ONLY_SOURCE_RE = /^data:market\/(?:platinum|tennogen(?:-|$))/;
const RELIC_DISPLAY_NAME_RE = /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)(?:\s+Relic)?(?:\s+\((?:Intact|Exceptional|Flawless|Radiant)\))?$/i;


const ACCESS_STATE_RANK: Record<CatalogSourceAccessState, number> = {
    available: 7,
    partial: 6,
    blocked: 5,
    limited: 4,
    vaulted: 3,
    market: 2,
    retired: 1,
    unknown: 0,
};

/** Summarize the same source access decisions used by the shared planner, including crafting recipes. */
export function createCatalogSourceAccessEvaluator(args: {
    completedPrereqs: Record<string, boolean>;
    counts?: Record<string, number>;
    hasInventorySnapshot?: boolean;
    vaultTrader?: VaultTrader | null;
}): (id: string) => CatalogSourceAccessSummary {
    const accessCache = new Map<string, CachedSourceAccess>();
    const summaries = new Map<string, CatalogSourceAccessSummary>();
    const counts = canonicalizeInventoryCountsWithCurrencies(args.counts);
    const hasInventorySnapshot = Boolean(args.hasInventorySnapshot);
    const hasRecordedProgression = Object.keys(args.completedPrereqs).length > 0;
    const junctionEarthMarsBlocked = args.completedPrereqs[PR.JUNCTION_EARTH_MARS] === false;

    const isOptionEffectivelyActionable = (option: RequirementAcquisitionOption): boolean => {
        if (isActionableAcquisitionSource(option)) return true;
        if (option.state === "progression-locked" || option.state === "unavailable") return false;
        if (option.sourceId.startsWith("data:relic/") && !junctionEarthMarsBlocked) {
            if (option.ownedRelic === true || option.availability === "permanent" || option.availabilityConfirmed === true) {
                return true;
            }
        }
        if (option.availability === "permanent" || (option.availability === "unknown" && option.sourceId.startsWith("data:vendor/"))) {
            if (!hasRecordedProgression) return true;
            if (!(option.missingPrereqs?.length) && !(option.unconfirmedPrereqs?.length)
                && !option.sourceId.startsWith("data:vendor/")) {
                return true;
            }
        }
        return false;
    };

    const classifyDirectOptions = (options: RequirementAcquisitionOption[]): CatalogSourceAccessSummary | null => {
        if (!options.length) return null;
        const gameplay = options.filter((option) => !MARKET_ONLY_SOURCE_RE.test(option.sourceId));
        const market = options.filter((option) => MARKET_ONLY_SOURCE_RE.test(option.sourceId));

        if (gameplay.length > 0) {
            const actionable = gameplay.filter(isOptionEffectivelyActionable);
            const blocked = gameplay.filter((option) =>
                !isOptionEffectivelyActionable(option)
                && (option.state === "progression-locked"
                    || (option.availability === "permanent" && option.state === "unknown")),
            );
            const limited = gameplay.filter((option) =>
                option.availability === "event-limited" || option.availability === "rotational",
            );
            const vaulted = gameplay.filter((option) =>
                option.availability === "vaulted" && option.ownedRelic !== true,
            );
            const retired = gameplay.filter((option) =>
                option.availability === "retired"
                || option.availability === "currently-inaccessible"
                || option.state === "unavailable",
            );

            if (actionable.length > 0) {
                if (blocked.length > 0) {
                    return {
                        state: "partial",
                        missing: [...new Set(blocked.flatMap((option) => option.missingPrereqs ?? option.unconfirmedPrereqs ?? []))],
                        reason: "At least one farmable route is available; other permanent routes require additional progression.",
                    };
                }
                return { state: "available", missing: [] };
            }
            if (blocked.length > 0) {
                const missing = [...new Set(blocked.flatMap((option) => option.missingPrereqs ?? option.unconfirmedPrereqs ?? []))];
                return {
                    state: "blocked",
                    missing,
                    reason: missing.length > 0
                        ? "Farmable routes require prerequisites not yet completed."
                        : "Permanent vendor or progression requirements are not yet met.",
                };
            }
            if (limited.length > 0) {
                return {
                    state: "limited",
                    missing: [],
                    reason: "Available only during rotating vendors (Baro Ki'Teer, Prime Resurgence, Nightwave) or limited-time events.",
                };
            }
            if (vaulted.length > 0) {
                return {
                    state: "vaulted",
                    missing: [],
                    reason: "Only drops from vaulted Void Relics not currently in active drop tables.",
                };
            }
            if (retired.length === gameplay.length) {
                return {
                    state: "retired",
                    missing: [],
                    reason: "All known gameplay sources are retired, one-time claimed, or currently inaccessible.",
                };
            }
        }

        if (market.length > 0) {
            return {
                state: "market",
                missing: [],
                reason: "Available via Platinum or TennoGen Market purchase.",
            };
        }

        return null;
    };

    const evaluateRecursive = (canonical: string, visited: Set<string>, depth: number): CatalogSourceAccessSummary => {
        if (!isRecordRecipeOutputEligible(canonical)) return { state: "retired", missing: [] };
        const cached = summaries.get(canonical);
        if (cached) return cached;
        if (visited.has(canonical) || depth > 4) {
            return { state: "unknown", missing: [] };
        }
        visited.add(canonical);

        const { options } = sourceOptionsForCatalogId(
            canonical,
            args.completedPrereqs,
            args.completedPrereqs,
            false,
            args.vaultTrader,
            counts,
            accessCache,
            undefined,
            hasInventorySnapshot,
        );
        const direct = classifyDirectOptions(options);
        if (direct && (direct.state === "available" || direct.state === "partial")) {
            visited.delete(canonical);
            summaries.set(canonical, direct);
            return direct;
        }

        const recipes = PRODUCTION_CRAFTING_RECIPES[canonical];
        let bestRecipeSummary: CatalogSourceAccessSummary | null = null;
        if (recipes && recipes.length > 0 && depth < 4) {
            for (const recipe of recipes) {
                const requirements = [
                    ...recipe.blueprints.map((part) => ({ itemId: part.itemId, count: part.count })),
                    ...recipe.ingredients.map((part) => ({ itemId: part.itemId, count: part.count })),
                ];
                if (!requirements.length) continue;

                const partSummaries: CatalogSourceAccessSummary[] = requirements.map((part) => {
                    if (!isRecordPlannerEligible(part.itemId)) return { state: "retired", missing: [] };
                    const partCanonical = getCanonicalCatalogId(part.itemId);
                    const owned = counts[partCanonical] ?? counts[part.itemId] ?? 0;
                    if (owned >= part.count) {
                        return { state: "available", missing: [] };
                    }
                    return evaluateRecursive(partCanonical, visited, depth + 1);
                });

                const states = partSummaries.map((entry) => entry.state);
                let recipeSummary: CatalogSourceAccessSummary;
                if (states.every((s) => s === "available")) {
                    recipeSummary = {
                        state: "available",
                        missing: [],
                        reason: "Craftable in Foundry; blueprint and all required ingredients are currently farmable or owned.",
                    };
                } else if (states.every((s) => s === "available" || s === "partial")) {
                    recipeSummary = {
                        state: "partial",
                        missing: [...new Set(partSummaries.flatMap((entry) => entry.missing))],
                        reason: "Craftable in Foundry; all parts have at least one available route while some alternate routes are locked.",
                    };
                } else if (states.includes("retired")) {
                    recipeSummary = {
                        state: "retired",
                        missing: [],
                        reason: "Crafting requires a retired or currently inaccessible blueprint or component.",
                    };
                } else if (states.includes("vaulted")) {
                    recipeSummary = {
                        state: "vaulted",
                        missing: [],
                        reason: "Crafting requires vaulted Prime Relic blueprints or components.",
                    };
                } else if (states.includes("limited")) {
                    recipeSummary = {
                        state: "limited",
                        missing: [],
                        reason: "Crafting requires a rotating or event-limited blueprint or component.",
                    };
                } else if (states.includes("blocked")) {
                    const missing = [...new Set(partSummaries.flatMap((entry) => entry.missing))];
                    recipeSummary = {
                        state: "blocked",
                        missing,
                        reason: "Crafting requires progression prerequisites for its blueprint or components.",
                    };
                } else if (states.includes("market")) {
                    recipeSummary = {
                        state: "market",
                        missing: [],
                        reason: "Crafting requires a Market-purchased component.",
                    };
                } else {
                    recipeSummary = { state: "unknown", missing: [] };
                }

                if (!bestRecipeSummary || ACCESS_STATE_RANK[recipeSummary.state] > ACCESS_STATE_RANK[bestRecipeSummary.state]) {
                    bestRecipeSummary = recipeSummary;
                }
            }
        }

        let summary: CatalogSourceAccessSummary | null = null;
        if (direct && bestRecipeSummary) {
            if (direct.state === "market" && bestRecipeSummary.state !== "unknown") {
                summary = bestRecipeSummary;
            } else {
                summary = ACCESS_STATE_RANK[bestRecipeSummary.state] > ACCESS_STATE_RANK[direct.state]
                    ? bestRecipeSummary
                    : direct;
            }
        } else {
            summary = bestRecipeSummary ?? direct;
        }

        if (!summary || summary.state === "unknown") {
            const record = FULL_CATALOG.recordsById[canonical as CatalogId];
            if (record) {
                if (isInherentFarmingRecord(canonical)) {
                    summary = {
                        state: "available",
                        missing: [],
                        reason: "Inherent form or default equipment granted automatically with its parent Warframe or progression unlock.",
                    };
                } else if (isRetiredTowerKey(canonical, record.categories)) {
                    summary = {
                        state: "retired",
                        missing: [],
                        reason: "Legacy Tower Void Key replaced by Void Relics.",
                    };
                } else if (
                    record.categories.includes("Arcanes")
                    && /(?:Puncture|Poison|Gas|Corrosive|Impact)ProcResist$|SlowerBleedOutOnPredeath$|DamageReductionDuringRevive$/i.test(canonical)
                ) {
                    summary = {
                        state: "retired",
                        missing: [],
                        reason: "Legacy or unreleased Arcane variant not present in active drop tables.",
                    };
                } else if (record.categories.includes("Relics") || canonical.includes("/Types/Game/Projections/")) {
                    const relicMatch = record.displayName.match(RELIC_DISPLAY_NAME_RE);
                    if (relicMatch) {
                        const relicStatus = getReconciledRelicAvailabilityStatus(
                            `${relicMatch[1]} ${relicMatch[2]}`,
                            args.vaultTrader,
                        );
                        if (relicStatus === "available") {
                            summary = { state: "available", missing: [], reason: "Actively drops from Star Chart missions." };
                        } else if (relicStatus === "prime_resurgence" || relicStatus === "baro") {
                            summary = {
                                state: "limited",
                                missing: [],
                                reason: relicStatus === "baro"
                                    ? "Rotating Baro Ki'Teer Void Trader relic."
                                    : "Currently available via Varzia's Prime Resurgence.",
                            };
                        } else if (relicStatus === "vaulted") {
                            summary = {
                                state: "vaulted",
                                missing: [],
                                reason: "Vaulted Void Relic (no longer drops from active missions; owned copies remain openable).",
                            };
                        } else if (relicStatus === "retired") {
                            summary = {
                                state: "retired",
                                missing: [],
                                reason: "Retired Void Relic removed from drop tables.",
                            };
                        }
                    }
                } else {
                    const primeStatus = getPrimeAvailabilityStatus(canonical, args.vaultTrader ? { vaultTrader: args.vaultTrader } as Parameters<typeof getPrimeAvailabilityStatus>[1] : null);
                    if (primeStatus === "vaulted") {
                        summary = { state: "vaulted", missing: [], reason: "Vaulted Prime item." };
                    } else if (primeStatus === "prime_resurgence") {
                        summary = { state: "limited", missing: [], reason: "Available during Prime Resurgence rotation." };
                    } else {
                        const loadedDisp = getLoadedItemAcquisitionDisposition(canonical);
                        if (loadedDisp) {
                            const stateMap: Record<string, CatalogSourceAccessState> = {
                                vaulted: "vaulted",
                                retired: "retired",
                                "event-or-promo": "limited",
                                "market-cosmetic": "market",
                                "achievement-title": "blocked",
                                "recent-update": "available",
                                "auto-granted": "available",
                                inherent: "available",
                                "quest-one-time": "blocked",
                                "trade-only": "limited",
                                entitlement: "limited",
                            };
                            const mappedState = stateMap[loadedDisp.status];
                            if (mappedState) {
                                summary = { state: mappedState, missing: [], reason: loadedDisp.reason };
                            }
                        } else if (/Anniversary|Login\s*Music|Dex\s|Conquera|TennoCon|Twitch|Prime\s*Gaming/i.test(`${record.displayName} ${canonical}`)) {
                            summary = {
                                state: "limited",
                                missing: [],
                                reason: "Anniversary, promotional, or limited-time event reward.",
                            };
                        } else if (/\/Types\/Items\/Titles\//i.test(canonical)) {
                            summary = {
                                state: "blocked",
                                missing: [],
                                reason: "Unlocked by completing its associated account challenge or milestone.",
                            };
                        }
                    }
                }
            }
        }

        const resolved: CatalogSourceAccessSummary = summary ?? { state: "unknown", missing: [] };
        visited.delete(canonical);
        summaries.set(canonical, resolved);
        return resolved;
    };

    return (id: string): CatalogSourceAccessSummary => {
        const canonical = getCanonicalCatalogId(id);
        const cached = summaries.get(canonical);
        if (cached) return cached;
        return evaluateRecursive(canonical, new Set<string>(), 0);
    };
}

function buildCatalogRecipeIndex(): CatalogRecipeIndex {
    if (catalogRecipeIndex) return catalogRecipeIndex;
    const blueprintIds = new Set<string>();
    const itemIds = new Set<string>();
    const recipesByOutput: Record<string, RequirementRecipe[]> = {};
    for (const [id, recipes] of Object.entries(PRODUCTION_CRAFTING_RECIPES)) {
        if (!isRecordRecipeOutputEligible(id)) continue;
        const playable = recipes.filter((recipe) => isRecordRecipeOutputEligible(recipe.outputItemId)
            && recipe.ingredients.every((part) => isRecordPlannerEligible(part.itemId))
            && recipe.blueprints.every((part) => isRecordPlannerEligible(part.itemId)));
        if (!playable.length) continue;
        recipesByOutput[id] = playable.length === recipes.length ? recipes : playable;
        for (const recipe of playable) {
            itemIds.add(recipe.outputItemId);
            for (const part of recipe.ingredients) itemIds.add(part.itemId);
            for (const part of recipe.blueprints) { itemIds.add(part.itemId); blueprintIds.add(part.itemId); }
        }
    }
    catalogRecipeIndex = { recipesByOutput, blueprintIds, itemIds, revision: 0 };
    return catalogRecipeIndex;
}

function catalogItemName(itemId: string): string {
    const record = FULL_CATALOG.recordsById[asCatalogId(itemId)];
    if (record?.displayName) return record.displayName;
    const pathTail = itemId.slice(itemId.lastIndexOf("/") + 1);
    return pathTail.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
}

function inventoryCountWasRecorded(itemId: string, inventory: SharedCatalogInventory): boolean {
    if (Object.prototype.hasOwnProperty.call(inventory.counts ?? {}, itemId)) return true;
    const rawPath = itemId.startsWith("mods:") ? itemId.slice("mods:".length) : itemId;
    return Object.prototype.hasOwnProperty.call(inventory.arcaneRanks ?? {}, rawPath);
}

function buildSharedRequirementInput(args: SharedCatalogPlanArgs): SharedRequirementInput {
    const index = buildCatalogRecipeIndex();
    const items: Record<string, RequirementItemDefinition> = Object.create(null) as Record<string, RequirementItemDefinition>;
    const spoilerProtection = args.spoilerProtection !== false;
    const explicitCompletedPrereqs = args.explicitCompletedPrereqs ?? args.completedPrereqs;
    const accessCache = new Map<string, CachedSourceAccess>();
    const hasInventorySnapshot = Boolean(args.inventory.hasInventorySnapshot);
    const counts = canonicalizeInventoryCountsWithCurrencies(args.inventory.counts);
    for (const goal of args.goals) {
        const canonical = canonicalizePlannerItemId(goal.catalogId);
        if (inventoryCountWasRecorded(canonical, { ...args.inventory, counts }))
            counts[canonical] = getOwnedCountForCatalogId(canonical, args.inventory);
    }

    // Expand only the exact transitive dependency closure reachable from the requested
    // goals and pending crafts (recipes + acquisition inputs + balance gates + relic refinement inputs).
    const visited = new Set<string>();
    const queue: string[] = [];
    const enqueue = (rawId: string | undefined) => {
        if (!rawId) return;
        const normalizedId = rawId === "currency:judgement-points" ? JUDGEMENT_POINTS_ITEM_ID : rawId;
        if (!visited.has(normalizedId)) {
            visited.add(normalizedId);
            queue.push(normalizedId);
        }
        const canonical = canonicalizePlannerItemId(normalizedId);
        if (!visited.has(canonical)) {
            visited.add(canonical);
            queue.push(canonical);
        }
    };

    for (const goal of args.goals) enqueue(goal.catalogId);

    for (let cursor = 0; cursor < queue.length; cursor += 1) {
        const itemId = queue[cursor]!;
        const record = FULL_CATALOG.recordsById[itemId as CatalogId];
        const isInternal = internalRecordIds.has(itemId) || isInternalFarmingRecord(itemId, record?.displayName) || isInherentFarmingRecord(itemId)
            || isMissionLaunchDescriptor(itemId, record?.categories ?? []);
        const sourceResolution = sourceOptionsForCatalogId(
            itemId,
            args.completedPrereqs,
            explicitCompletedPrereqs,
            spoilerProtection,
            args.vaultTrader,
            counts,
            accessCache,
            args.syndicates,
            hasInventorySnapshot,
        );
        items[itemId] = {
            itemId,
            name: sourceResolution.hiddenBySpoiler ? "Spoiler-protected item" : catalogItemName(itemId),
            isBlueprint: index.blueprintIds.has(itemId),
            isInternal,
            acquisitions: isInternal ? [] : sourceResolution.options,
        };

        const recipes = index.recipesByOutput[itemId];
        if (recipes) {
            for (const recipe of recipes) {
                for (const part of recipe.ingredients) enqueue(part.itemId);
                for (const part of recipe.blueprints) enqueue(part.itemId);
            }
        }
        if (!isInternal) {
            for (const option of sourceResolution.options) {
                for (const req of option.balanceRequirements ?? []) enqueue(req.itemId);
                for (const inputOption of option.inputOptions ?? []) {
                    for (const part of inputOption.inputs) enqueue(part.itemId);
                    for (const req of inputOption.balanceRequirements ?? []) enqueue(req.itemId);
                }
            }
        }
    }

    return {
        goals: args.goals.map((goal) => ({
            id: goal.id,
            itemId: canonicalizePlannerItemId(goal.catalogId),
            quantity: goal.qty,
            isActive: goal.isActive,
            ...(typeof goal.priority === "number" ? { priority: goal.priority } : {}),
        })),
        items,
        recipesByOutput: index.recipesByOutput,
        inventory: {
            counts,
            credits: args.inventory.credits,
            ...(hasInventorySnapshot ? { hasInventorySnapshot: true } : {}),
        },
        pendingCrafts: args.pendingCrafts?.map(craft => ({ ...craft, itemId: getCanonicalCatalogId(craft.itemId) })),
        planPreferenceByItem: args.planPreferenceByItem && Object.fromEntries(Object.entries(args.planPreferenceByItem)
            .sort(([a], [b]) => Number(a === getCanonicalCatalogId(a)) - Number(b === getCanonicalCatalogId(b)))
            .map(([id, preference]) => [getCanonicalCatalogId(id), preference])),
        preferredRecipeIdByItem: args.preferredRecipeIdByItem && Object.fromEntries(Object.entries(args.preferredRecipeIdByItem)
            .sort(([a], [b]) => Number(a === getCanonicalCatalogId(a)) - Number(b === getCanonicalCatalogId(b)))
            .map(([id, recipeId]) => [getCanonicalCatalogId(id), recipeId])),
        accessibilityMode: args.accessibilityMode,
        maxDepth: args.maxDepth,
        maxWork: args.maxWork,
    };
}

const SHARED_PLAN_LRU_MAX = 8;
const sharedPlanCache = new Map<string, SharedRequirementPlan>();

function stableRecordSignature(
    record: Record<string, unknown> | undefined,
    skipZero = false,
): string {
    if (!record) return "";
    const keys = Object.keys(record);
    if (keys.length === 0) return "";
    keys.sort();
    let out = "";
    for (let i = 0; i < keys.length; i += 1) {
        const k = keys[i]!;
        const v = record[k];
        if (v === undefined || (skipZero && v === 0)) continue;
        out += `${k}:${typeof v === "object" ? JSON.stringify(v) : String(v)};`;
    }
    return out;
}

function computeSharedPlanCacheKey(args: SharedCatalogPlanArgs): string {
    const goalsKey = args.goals
        .map((g) => `${g.id}|${g.type}|${g.catalogId}|${g.qty}|${g.isActive ? 1 : 0}|${g.priority ?? ""}`)
        .join(",");
    const countsKey = `${args.inventory.hasInventorySnapshot ? "snap:" : ""}${stableRecordSignature(args.inventory.counts, false)}`;
    const creditsKey = String(args.inventory.credits ?? 0);
    const arcaneKey = stableRecordSignature(args.inventory.arcaneRanks);
    const prereqKey = stableRecordSignature(args.completedPrereqs);
    const explicitPrereqKey =
        args.explicitCompletedPrereqs && args.explicitCompletedPrereqs !== args.completedPrereqs
            ? stableRecordSignature(args.explicitCompletedPrereqs)
            : "=";
    const craftsKey = args.pendingCrafts?.length ? JSON.stringify(args.pendingCrafts) : "";
    const prefsKey = stableRecordSignature(args.planPreferenceByItem);
    const vaultKey = args.vaultTrader
        ? `${args.vaultTrader.activation ?? ""}|${args.vaultTrader.expiry ?? ""}|${args.vaultTrader.inventory?.length ?? 0}`
        : "";
    const synKey = args.syndicates ? stableRecordSignature(args.syndicates as Record<string, unknown>) : "";
    return [
        goalsKey,
        countsKey,
        creditsKey,
        arcaneKey,
        prereqKey,
        explicitPrereqKey,
        craftsKey,
        prefsKey,
        stableRecordSignature(args.preferredRecipeIdByItem),
        args.accessibilityMode ?? "",
        args.spoilerProtection !== false ? "1" : "0",
        String(args.maxDepth ?? ""),
        String(args.maxWork ?? ""),
        vaultKey,
        synKey,
    ].join("#");
}

export function resolveCatalogPendingCrafts(args: {
    inventory: SharedCatalogInventory;
    pendingCrafts?: PendingCraft[];
    completedPrereqs: Record<string, boolean>;
    explicitCompletedPrereqs?: Record<string, boolean>;
    spoilerProtection?: boolean;
}): PendingCraft[] | undefined {
    const derivedFromInventory = args.pendingCrafts === undefined;
    const rawPending = derivedFromInventory
        ? foundryCountsToPendingCrafts(normalizeFoundryCounts(args.inventory.foundryCounts))
        : args.pendingCrafts;
    if (!rawPending || rawPending.length === 0) return undefined;
    const spoilerProtection = args.spoilerProtection !== false;
    const explicitCompletedPrereqs = args.explicitCompletedPrereqs ?? args.completedPrereqs;
    const filtered: PendingCraft[] = [];
    for (const craft of rawPending) {
        if (!craft?.itemId) continue;
        const quantity = typeof craft.quantity === "number" && Number.isFinite(craft.quantity)
            ? Math.floor(craft.quantity)
            : 0;
        if (quantity <= 0) continue;
        const canonical = canonicalizePlannerItemId(craft.itemId);
        if (!isRecordPlannerEligible(craft.itemId) || !isRecordPlannerEligible(canonical)) continue;
        if (derivedFromInventory) {
            const record = FULL_CATALOG.recordsById[canonical as CatalogId];
            if (!record?.displayName || !record.isDisplayable) continue;
        }
        if (!canShowFarmingCatalogItem(craft.itemId, explicitCompletedPrereqs, spoilerProtection)) continue;
        if (canonical !== craft.itemId && !canShowFarmingCatalogItem(canonical, explicitCompletedPrereqs, spoilerProtection)) continue;
        if (isEntitySpoilerConcealed({
            catalogId: canonical,
            spoilerProtection,
            completedPrereqs: explicitCompletedPrereqs,
        })) continue;
        filtered.push({ ...craft, itemId: canonical, quantity });
    }
    return filtered.length > 0 ? filtered : undefined;
}

export function buildCatalogSharedRequirementPlan(args: SharedCatalogPlanArgs): SharedRequirementPlan {
    const goals = args.goals.filter((goal) => isRecordPlannerEligible(goal.catalogId));
    const pendingCrafts = resolveCatalogPendingCrafts(args);
    const effectiveArgs: SharedCatalogPlanArgs = { ...args, goals, pendingCrafts };
    const hasActiveGoal = effectiveArgs.goals.some((g) => g.isActive);
    if (!hasActiveGoal) {
        const cacheKey = `empty#${effectiveArgs.goals.map((g) => `${g.id}:${g.catalogId}:${g.qty}`).join(",")}`;
        const hit = sharedPlanCache.get(cacheKey);
        if (hit) return hit;
        const emptyPlan = buildSharedRequirementPlan({
            goals: effectiveArgs.goals.map((goal) => ({
                id: goal.id,
                itemId: getCanonicalCatalogId(goal.catalogId),
                quantity: goal.qty,
                isActive: false,
                ...(typeof goal.priority === "number" ? { priority: goal.priority } : {}),
            })),
            items: {},
            recipesByOutput: {},
            inventory: { counts: {}, credits: effectiveArgs.inventory.credits },
        });
        sharedPlanCache.set(cacheKey, emptyPlan);
        return emptyPlan;
    }

    const key = computeSharedPlanCacheKey(effectiveArgs);
    const cached = sharedPlanCache.get(key);
    if (cached) {
        sharedPlanCache.delete(key);
        sharedPlanCache.set(key, cached);
        return cached;
    }

    const computed = buildSharedRequirementPlan(buildSharedRequirementInput(effectiveArgs));
    if (sharedPlanCache.size >= SHARED_PLAN_LRU_MAX) {
        const oldestKey = sharedPlanCache.keys().next().value;
        if (oldestKey !== undefined) sharedPlanCache.delete(oldestKey);
    }
    sharedPlanCache.set(key, computed);
    return computed;
}

export function getWfcdRequirementRecipes(): Readonly<Record<string, readonly RequirementRecipe[]>> {
    return buildCatalogRecipeIndex().recipesByOutput;
}

