import { FACTION_INITIATIONS, FACTION_OFFER_RANK_IDS } from "../catalog/syndicates/factionAugmentRanks";
import { getRelicRefinementInputOptions, VOID_TRACES_ID } from "../items/relicRefinementInputs";
import { canonicalizeCatalogCounts, getCanonicalCatalogId } from "../catalog/catalogIdentity";
import { getSyndicateAcquisitionRoutes, getSyndicateSourcePrerequisites, evaluateSyndicateAcquisitionRoute } from "../syndicates/vendorAcquisition";
import type { SyndicateState } from "../types";
import acquisitionRouteSourcesJson from "../../data/_generated/acquisition-route-sources.v2.auto.json";
import routeAccessJson from "../../data/_generated/farming-route-access.v2.auto.json";
import { getRelicInventoryIds } from "../items/relicInventory";
import acquisitionInputsJson from "../../data/_generated/farming-acquisition-inputs.v1.auto.json";
import { getCompactFarmingRouteAccess, type CompactFarmingRouteAccess } from "../items/compactFarmingRouteAccess";
import { PR } from "../ids/prereqIds";
import { PERITA_GARNET_PRECEDING_NODES } from "../catalog/starChart/peritaAccess";
import internalFarmingRecords from "../../data/_generated/internal-farming-exceptions.v1.auto.json";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { getOwnedCountForCatalogId } from "../goals/catalogGoals";
import { FULL_CATALOG, type CatalogId } from "../catalog/loadFullCatalog";
import { PRODUCTION_CRAFTING_RECIPES } from "../items/productionFarmingRecipes";
import { isInternalFarmingRecord, isInherentFarmingRecord, isMissionLaunchDescriptor } from "../items/internalFarmingRecord";
import { evaluateFarmingRouteAccess, isClaimedOneTimeQuestReward } from "./sourcePrerequisiteAccess";
import { canShowFarmingCatalogItem, canShowFarmingSource } from "./farmingPlannerAccess";
import type { FarmingAccessibilityMode } from "../../lib/farmingPlannerPreferences";
import type { VaultTrader } from "../../lib/worldStateCache";
import { getAcquisitionSourceAvailability, isActiveRelicOffer } from "./acquisitionAvailability";
import {
    buildSharedRequirementPlan,
    isActionableAcquisitionSource,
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
    credits?: number;
    arcaneRanks?: Record<string, Record<string, number>>;
};

export type SharedCatalogPlanArgs = {
    goals: SharedCatalogGoal[];
    inventory: SharedCatalogInventory;
    completedPrereqs: Record<string, boolean>;
    pendingCrafts?: PendingCraft[];
    planPreferenceByItem?: Record<string, "acquire" | "craft">;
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
const routeAccess = routeAccessJson as unknown as CompactFarmingRouteAccess;
const acquisitionInputs = acquisitionInputsJson as unknown as Record<string, Record<string, import("./sharedRequirementEngine").AcquisitionInputOption[]>>;
const acquisitionInputIds = new Set<string>([VOID_TRACES_ID]);
for (const sources of Object.values(acquisitionInputs)) for (const options of Object.values(sources))
    for (const option of options) for (const part of option.inputs) acquisitionInputIds.add(part.itemId);
const trackedPrerequisites = new Set<string>([...Object.values(PR), ...PERITA_GARNET_PRECEDING_NODES, ...FACTION_OFFER_RANK_IDS, ...FACTION_INITIATIONS.flatMap(f => [f.initiationId, f.firstInitiationId, f.disfavorId])]);

type CompactRouteSourceIndex = { sourcePool?: unknown; byCatalogId?: unknown };
const COMPACT_ROUTE_SOURCE_INDEX = acquisitionRouteSourcesJson as CompactRouteSourceIndex;
const ROUTE_SOURCE_POOL = Array.isArray(COMPACT_ROUTE_SOURCE_INDEX.sourcePool)
    ? COMPACT_ROUTE_SOURCE_INDEX.sourcePool.filter((value): value is string => typeof value === "string")
    : [];
const ROUTE_SOURCE_IDS_BY_CATALOG_ID = COMPACT_ROUTE_SOURCE_INDEX.byCatalogId && typeof COMPACT_ROUTE_SOURCE_INDEX.byCatalogId === "object" && !Array.isArray(COMPACT_ROUTE_SOURCE_INDEX.byCatalogId)
    ? COMPACT_ROUTE_SOURCE_INDEX.byCatalogId as Record<string, unknown>
    : {};

function asCatalogId(value: string): CatalogId {
    return value as CatalogId;
}

function sourceOptionsForCatalogId(
    catalogId: string,
    completedPrereqs: Record<string, boolean>,
    explicitCompletedPrereqs: Record<string, boolean>,
    spoilerProtection: boolean,
    vaultTrader?: VaultTrader | null,
    counts: Record<string, number> = {},
    accessCache = new Map<string, Pick<RequirementAcquisitionOption, "state" | "availability" | "missingPrereqs" | "unconfirmedPrereqs">>(),
    syndicates?: Record<string, SyndicateState>,
): { options: RequirementAcquisitionOption[]; hiddenBySpoiler: boolean } {
    if (!canShowFarmingCatalogItem(catalogId, explicitCompletedPrereqs, spoilerProtection)) {
        return { options: [], hiddenBySpoiler: true };
    }
    const sourceIndexes = ROUTE_SOURCE_IDS_BY_CATALOG_ID[catalogId];
    const publicSourceIds = Array.isArray(sourceIndexes)
        ? sourceIndexes.map((value) => typeof value === "number" ? ROUTE_SOURCE_POOL[value] : null).filter((value): value is string => Boolean(value))
        : [];
    const vendorRoutes = getSyndicateAcquisitionRoutes(catalogId);
    const sourceIds = [...new Set([...publicSourceIds, ...vendorRoutes.map(route => route.sourceId)])];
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
            const scoped = getCompactFarmingRouteAccess(routeAccess, catalogId, sourceId);
            const globalAvailability = getAcquisitionSourceAvailability(sourceId, vaultTrader);
            const knownWindows = scoped.map((row) => row.availability).filter((value) => value !== "unknown");
            const restricted = scoped.length > 0 && scoped.every((row) => row.availability === scoped[0]!.availability)
                && ["retired", "currently-inaccessible", "event-limited"].includes(scoped[0]!.availability) ? scoped[0]!.availability : null;
            const vendorRoute = vendorRoutes.find(route => route.sourceId === sourceId);
            const availability = vendorRoute ? (vendorRoute.rotating ? "rotational" as const : "permanent" as const) : restricted ?? (globalAvailability !== "unknown" ? globalAvailability
                : knownWindows.includes("permanent") ? "permanent"
                : knownWindows.length && knownWindows.every((value) => value === knownWindows[0]) ? knownWindows[0]!
                : "unknown");
            const sourceGates = source?.prereqIds ?? (source && scoped.length ? [] : undefined);
            const access = evaluateFarmingRouteAccess(sourceGates, scoped, completedPrereqs, trackedPrerequisites);
            const missingPrereqs = [...new Set(access.missing)];
            const ownedRelic = relicIds.some((id) => (counts[id] ?? 0) > 0) ? true
                : relicIds.length && relicIds.every((id) => Object.prototype.hasOwnProperty.call(counts, id)) ? false : undefined;
            let state: RequirementAcquisitionOption["state"] = access.state;
            const vendor = vendorRoute;
            if (vendor) {
                const prereq = getSyndicateSourcePrerequisites(catalogId, sourceId, completedPrereqs);
                const rank = evaluateSyndicateAcquisitionRoute(vendor, syndicates ?? {}, { counts }, catalogId).rank;
                missingPrereqs.push(...prereq.missing);
                state = state === "progression-locked" || !prereq.accessible && !prereq.unknown || rank === "locked" ? "progression-locked"
                    : prereq.unknown || rank === "unknown" ? "unknown" : "available";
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
            sourceAccess = { state, availability, ...(missingPrereqs.length ? { missingPrereqs } : {}),
                ...(unconfirmedPrereqs?.length ? { unconfirmedPrereqs } : {}) };
            accessCache.set(accessKey, sourceAccess);
        }
        const ownedRelicId = relicIds.find((id) => (counts[id] ?? 0) > 0);
        const inputOptions = sourceId === "data:relic-refinement" ? getRelicRefinementInputOptions(catalogId)
            : relic && relicIds[0]
            ? [{ outputQuantity: 1, inputs: [{ itemId: ownedRelicId ?? relicIds[0], count: 1 }] }]
            : acquisitionInputs[catalogId]?.[sourceId];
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

/** Summarize the same source access decisions used by the shared planner. */
export function createCatalogSourceAccessEvaluator(args: {
    completedPrereqs: Record<string, boolean>;
    counts?: Record<string, number>;
    vaultTrader?: VaultTrader | null;
}) {
    const accessCache = new Map<string, Pick<RequirementAcquisitionOption, "state" | "availability" | "missingPrereqs" | "unconfirmedPrereqs">>();
    const summaries = new Map<string, { state: "available" | "partial" | "blocked" | "unknown"; missing: string[] }>();
    return (id: string) => {
        const canonical = getCanonicalCatalogId(id);
        const cached = summaries.get(canonical);
        if (cached) return cached;
        const { options } = sourceOptionsForCatalogId(canonical, args.completedPrereqs, args.completedPrereqs,
            false, args.vaultTrader, args.counts, accessCache);
        const accessible = options.filter(option => isActionableAcquisitionSource(option));
        const state = accessible.length
            ? accessible.length === options.length ? "available" as const : "partial" as const
            : !options.length || options.some(option => option.state === "unknown") ? "unknown" as const : "blocked" as const;
        const missing = state === "blocked" ? [...new Set(options.flatMap(option => option.missingPrereqs ?? []))] : [];
        const summary = { state, missing };
        summaries.set(canonical, summary);
        return summary;
    };
}

function buildCatalogRecipeIndex(): CatalogRecipeIndex {
    if (catalogRecipeIndex) return catalogRecipeIndex;
    const blueprintIds = new Set<string>();
    const itemIds = new Set<string>();
    for (const recipes of Object.values(PRODUCTION_CRAFTING_RECIPES)) {
        for (const recipe of recipes) {
            itemIds.add(recipe.outputItemId);
            for (const part of recipe.ingredients) itemIds.add(part.itemId);
            for (const part of recipe.blueprints) { itemIds.add(part.itemId); blueprintIds.add(part.itemId); }
        }
    }
    catalogRecipeIndex = { recipesByOutput: PRODUCTION_CRAFTING_RECIPES, blueprintIds, itemIds, revision: 0 };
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
    const itemIds = new Set(index.itemIds);
    for (const itemId of acquisitionInputIds) itemIds.add(itemId);
    for (const goal of args.goals) itemIds.add(getCanonicalCatalogId(goal.catalogId));

    const items: Record<string, RequirementItemDefinition> = Object.create(null) as Record<string, RequirementItemDefinition>;
    const spoilerProtection = args.spoilerProtection !== false;
    const explicitCompletedPrereqs = args.explicitCompletedPrereqs ?? args.completedPrereqs;
    const accessCache = new Map<string, Pick<RequirementAcquisitionOption, "state" | "availability" | "missingPrereqs" | "unconfirmedPrereqs">>();
    for (const itemId of itemIds) {
        const record = FULL_CATALOG.recordsById[itemId as CatalogId];
        const isInternal = internalRecordIds.has(itemId) || isInternalFarmingRecord(itemId, record?.displayName) || isInherentFarmingRecord(itemId)
            || isMissionLaunchDescriptor(itemId, record?.categories ?? []);
        const sourceResolution = sourceOptionsForCatalogId(itemId, args.completedPrereqs, explicitCompletedPrereqs, spoilerProtection, args.vaultTrader, args.inventory.counts, accessCache, args.syndicates);
        items[itemId] = {
            itemId,
            name: sourceResolution.hiddenBySpoiler ? "Spoiler-protected item" : catalogItemName(itemId),
            isBlueprint: index.blueprintIds.has(itemId),
            isInternal,
            acquisitions: isInternal ? [] : sourceResolution.options,
        };
    }

    const counts = canonicalizeCatalogCounts(args.inventory.counts);
    for (const goal of args.goals) {
        const canonical = getCanonicalCatalogId(goal.catalogId);
        if (inventoryCountWasRecorded(canonical, { ...args.inventory, counts }))
            counts[canonical] = getOwnedCountForCatalogId(canonical, args.inventory);
    }

    return {
        goals: args.goals.map((goal) => ({
            id: goal.id,
            itemId: getCanonicalCatalogId(goal.catalogId),
            quantity: goal.qty,
            isActive: goal.isActive,
            ...(typeof goal.priority === "number" ? { priority: goal.priority } : {}),
        })),
        items,
        recipesByOutput: index.recipesByOutput,
        inventory: {
            counts,
            credits: args.inventory.credits,
        },
        pendingCrafts: args.pendingCrafts?.map(craft => ({ ...craft, itemId: getCanonicalCatalogId(craft.itemId) })),
        planPreferenceByItem: args.planPreferenceByItem && Object.fromEntries(Object.entries(args.planPreferenceByItem)
            .sort(([a], [b]) => Number(a === getCanonicalCatalogId(a)) - Number(b === getCanonicalCatalogId(b)))
            .map(([id, preference]) => [getCanonicalCatalogId(id), preference])),
        accessibilityMode: args.accessibilityMode,
        maxDepth: args.maxDepth,
        maxWork: args.maxWork,
    };
}

export function buildCatalogSharedRequirementPlan(args: SharedCatalogPlanArgs): SharedRequirementPlan {
    return buildSharedRequirementPlan(buildSharedRequirementInput(args));
}

export function getWfcdRequirementRecipes(): Readonly<Record<string, readonly RequirementRecipe[]>> {
    return buildCatalogRecipeIndex().recipesByOutput;
}

