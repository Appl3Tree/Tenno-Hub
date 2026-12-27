import {
    evaluateCatalogRecordEligibility,
    formatPlayerAuthoritativeDisposition,
    type CatalogRecordEligibility,
} from "../../domain/catalog/acquisitionEligibility";
import { getAdversaryBlueprintWrapperInfo, type AdversaryBlueprintWrapperInfo } from "../../domain/catalog/adversaryBlueprintWrappers";
import { getResourceRewardInventoryId } from "../../domain/catalog/resourceRewardRecords";
import {
    getActiveAcquisitionManifest,
    type ReadableAcquisitionManifest,
} from "../../domain/items/acquisitionAssetManifest";
import { EndoRewardLoadError } from "../../domain/items/acquisitionCurrencies";
import type { ItemAcquisitionDisposition } from "../../domain/items/acquisitionDispositionSnapshot";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { parseSearchDetailHash } from "../../domain/search/searchDetailHash";
import { canonicalizeVendorSourceId } from "../../domain/syndicates/vendorSourceCanonical";
import { loadDossierDisposition, loadDossierRecipes, loadDossierRoutes, loadDossierSummary } from "../dossier/dossierPrebuiltProjection";
import { RELIC_REFINEMENT_SOURCE_ID } from "./acquisitionPresentation";

export type RefinedRelicAcquisitionNote = {
    baseRelicId: string;
    baseRelicName: string;
    targetRelicName: string;
    traceCost: number | null;
};

export type ItemAcquisitionMethodsData = {
    routes: readonly AcquisitionRoute[];
    blueprintRoutes: readonly AcquisitionRoute[];
    recipes: readonly RequirementRecipe[];
    adversaryWrapper?: AdversaryBlueprintWrapperInfo | null;
    refinedRelicNote?: RefinedRelicAcquisitionNote | null;
    disposition?: ItemAcquisitionDisposition | null;
    error: boolean;
    partialError: boolean;
    failedBlueprintIds: string[];
    errorMessage?: string;
};

function extractRefinedRelicNote(refinementRows: readonly AcquisitionRoute[]): RefinedRelicAcquisitionNote | null {
    const intactRow = refinementRows.find(row => row.inputs.some(input => /Bronze$/i.test(input.itemId)))
        ?? refinementRows[0];
    const baseRelicId = intactRow?.inputs[0]?.itemId;
    if (!intactRow || !baseRelicId) return null;
    const targetRelicName = intactRow.rewardAlias.value.trim();
    const baseRelicName = targetRelicName.replace(/\s+(Exceptional|Flawless|Radiant)$/i, " Intact");
    const traceCost = intactRow.costs.find(cost => cost.amount !== null)?.amount ?? null;
    return { baseRelicId, baseRelicName, targetRelicName, traceCost };
}

type VersionedMethodsData = ItemAcquisitionMethodsData & { requestVersion: string };

const completedLoads = new Map<string, VersionedMethodsData>();
const inFlightLoads = new Map<string, Promise<VersionedMethodsData>>();
const MAX_CACHED_DOSSIERS = 128;

function buildLoadCacheKey(
    manifestVersion: string,
    requestedCatalogId: string,
    targetCatalogId: string,
    sourceIds?: readonly string[],
): { key: string; filter: ReadonlySet<string> | null } {
    const filter = sourceIds ? new Set(sourceIds.map(canonicalizeVendorSourceId)) : null;
    const key = JSON.stringify([
        manifestVersion,
        requestedCatalogId,
        targetCatalogId,
        filter ? [...filter].sort() : null,
    ]);
    return { key, filter };
}

function resolveFastEligibilityTarget(catalogId: string) {
    const requested = evaluateCatalogRecordEligibility(catalogId);
    const adversaryWrapper = getAdversaryBlueprintWrapperInfo(requested.canonicalId);
    const redirectId = adversaryWrapper?.parentWeaponId ?? getResourceRewardInventoryId(requested.canonicalId);
    const target = redirectId && requested.canShowAcquisitionRoutes
        ? evaluateCatalogRecordEligibility(redirectId)
        : requested;
    return { requested, adversaryWrapper, redirectId, target };
}

export function getCachedItemAcquisitionMethodsData(
    catalogId: string,
    sourceIds?: readonly string[],
): VersionedMethodsData | null {
    const manifest = getActiveAcquisitionManifest();
    const { requested, target } = resolveFastEligibilityTarget(catalogId);
    if (!target.canShowAcquisitionRoutes) return blockedMethods(target, manifest.manifestVersion);
    const { key } = buildLoadCacheKey(manifest.manifestVersion, requested.canonicalId, target.canonicalId, sourceIds);
    return completedLoads.get(key) ?? null;
}

/** Resolve acquisitions for an exact dossier. Aborting detaches only this caller from shared asset loads. */
export async function loadItemAcquisitionMethodsData(
    catalogId: string,
    sourceIds?: readonly string[],
    signal?: AbortSignal,
): Promise<VersionedMethodsData> {
    signal?.throwIfAborted();
    const manifest = getActiveAcquisitionManifest();
    const { requested, adversaryWrapper, redirectId, target } = resolveFastEligibilityTarget(catalogId);
    if (!target.canShowAcquisitionRoutes) return blockedMethods(target, manifest.manifestVersion);

    const { key, filter } = buildLoadCacheKey(manifest.manifestVersion, requested.canonicalId, target.canonicalId, sourceIds);
    const cached = completedLoads.get(key);
    if (cached) return cached;

    let pending = inFlightLoads.get(key);
    if (!pending) {
        pending = loadMethods(redirectId ?? catalogId, target.canonicalId, adversaryWrapper, filter, manifest)
            .then((result) => {
                if (!result.error && !result.partialError) {
                    completedLoads.set(key, result);
                    if (completedLoads.size > MAX_CACHED_DOSSIERS) completedLoads.delete(completedLoads.keys().next().value!);
                }
                return result;
            })
            .finally(() => inFlightLoads.delete(key));
        inFlightLoads.set(key, pending);
    }
    if (!signal) return pending;

    let onAbort: () => void;
    const aborted = new Promise<never>((_, reject) => {
        onAbort = () => reject(signal.reason);
        if (signal.aborted) onAbort();
        else signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
        const result = await Promise.race([pending, aborted]);
        signal.throwIfAborted();
        return result;
    } finally {
        signal.removeEventListener("abort", onAbort!);
    }
}

function blockedMethods(eligibility: CatalogRecordEligibility, requestVersion: string): VersionedMethodsData {
    return {
        routes: [], blueprintRoutes: [], recipes: [],
        disposition: formatPlayerAuthoritativeDisposition(eligibility),
        error: false, partialError: false, failedBlueprintIds: [], requestVersion,
    };
}

async function loadMethods(
    routeRequestId: string,
    recipeCatalogId: string,
    adversaryWrapper: AdversaryBlueprintWrapperInfo | null,
    filter: ReadonlySet<string> | null,
    manifest: ReadableAcquisitionManifest,
): Promise<VersionedMethodsData> {
    const requestVersion = manifest.manifestVersion;
    const [routeResult, recipeResult] = await Promise.allSettled([
        loadDossierRoutes(routeRequestId, manifest),
        adversaryWrapper || (filter && !filter.has("data:crafting")) ? Promise.resolve([]) : loadDossierRecipes(recipeCatalogId),
    ]);
    const recipes = recipeResult.status === "fulfilled" ? recipeResult.value : [];
    let error = routeResult.status === "rejected" || recipeResult.status === "rejected";
    const rawRows = routeResult.status === "fulfilled" ? routeResult.value
        : routeResult.reason instanceof EndoRewardLoadError ? routeResult.reason.routes : [];
    const allowRefinement = Boolean(filter?.has(RELIC_REFINEMENT_SOURCE_ID));
    const refinementRows = allowRefinement ? [] : rawRows.filter(row => row.sourceId === RELIC_REFINEMENT_SOURCE_ID);
    let rows = allowRefinement ? rawRows : rawRows.filter(row => row.sourceId !== RELIC_REFINEMENT_SOURCE_ID);
    let refinedRelicNote: RefinedRelicAcquisitionNote | null = null;
    let dispositionLookupId = routeRequestId;
    if (!allowRefinement && rows.length === 0 && refinementRows.length > 0) {
        const note = extractRefinedRelicNote(refinementRows);
        if (note) {
            refinedRelicNote = note;
            dispositionLookupId = note.baseRelicId;
            try {
                const baseRows = await loadDossierRoutes(note.baseRelicId, manifest);
                rows = baseRows.filter(row => row.sourceId !== RELIC_REFINEMENT_SOURCE_ID);
            } catch {
                error = true;
            }
        }
    }
    const routes = filter ? rows.filter(row => filter.has(row.sourceId)) : rows;

    const blueprintRoutes: AcquisitionRoute[] = [];
    const failedBlueprintIds: string[] = [];
    if (recipes.length > 0) {
        const blueprintIds = [...new Set(recipes.flatMap(recipe => recipe.blueprints.map(blueprint => blueprint.itemId)))];
        if (blueprintIds.length > 0) {
            const settled = await Promise.allSettled(blueprintIds.map(id => loadDossierRoutes(id, manifest)));
            const seenIds = new Set(routes.map(route => route.id));
            for (let index = 0; index < settled.length; index += 1) {
                const entry = settled[index]!;
                if (entry.status !== "fulfilled") {
                    failedBlueprintIds.push(blueprintIds[index]!);
                    continue;
                }
                for (const route of entry.value) {
                    if (seenIds.has(route.id) || (filter && !filter.has(route.sourceId))) continue;
                    seenIds.add(route.id);
                    blueprintRoutes.push(route);
                }
            }
        }
    }

    const partialError = failedBlueprintIds.length > 0;
    let errorMessage: string | undefined;
    if (routeResult.status === "rejected") {
        errorMessage = routeResult.reason instanceof Error ? routeResult.reason.message : "Failed to load direct acquisition methods.";
    } else if (recipeResult.status === "rejected") {
        errorMessage = recipeResult.reason instanceof Error ? recipeResult.reason.message : "Failed to load Foundry crafting recipes.";
    } else if (partialError) {
        errorMessage = `Failed to load blueprint acquisition methods for ${failedBlueprintIds.length} blueprint${failedBlueprintIds.length === 1 ? "" : "s"} (${failedBlueprintIds.map(id => id.split("/").pop() ?? id).join(", ")}). Showing loaded methods; retry to load the remaining blueprint routes.`;
    }

    let disposition: ItemAcquisitionDisposition | null = null;
    // A source-scoped dossier cannot establish that an item has no global acquisition methods.
    if (!filter && !error && !partialError && rows.length === 0 && recipes.length === 0) {
        try {
            disposition = await loadDossierDisposition(dispositionLookupId, manifest);
        } catch (reason) {
            error = true;
            errorMessage = reason instanceof Error ? reason.message : "Failed to load acquisition disposition.";
        }
    }

    return {
        routes,
        blueprintRoutes,
        recipes,
        adversaryWrapper,
        ...(refinedRelicNote ? { refinedRelicNote } : {}),
        disposition,
        error,
        partialError,
        failedBlueprintIds,
        ...(errorMessage ? { errorMessage } : {}),
        requestVersion,
    };
}

// Warm only the dossier summary header on cold #search-detail links; leave
// acquisition bucket loading to ItemAcquisitionMethods once spoiler visibility
// and component error/retry state are mounted.
if (typeof window !== "undefined" && typeof document !== "undefined") {
    const initialRef = parseSearchDetailHash(window.location.hash);
    if (initialRef) {
        void loadDossierSummary(initialRef).catch(() => undefined);
    }
}
