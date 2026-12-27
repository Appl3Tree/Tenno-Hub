import { getAcquisitionByCatalogId, getAcquisitionRoutesByCatalogId } from "../../catalog/items/itemAcquisition";
import { PREREQ_REGISTRY } from "../../catalog/prereqs/prereqRegistry";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { evaluateCatalogRecordEligibility } from "../../domain/catalog/acquisitionEligibility";
import { loadEntityDetail } from "../../domain/catalog/entityDetailsLoader";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { isOverLevelWeapon } from "../../domain/catalog/overLevelWeapons";
import { getPrimeAvailabilityStatus, isItemPrime } from "../../domain/catalog/primeAvailability";
import { formatRelicAvailabilityLabel, getRelicAvailabilityStatus, type RelicAvailabilityLabel } from "../../domain/catalog/relicAvailability";
import { getReconciledRelicAvailabilityStatus } from "../../domain/logic/acquisitionAvailability";
import { getWeaponCatalog, type WeaponEntry } from "../../domain/catalog/weaponCatalog";
import type { ReadableAcquisitionManifest } from "../../domain/items/acquisitionAssetManifest";
import {
    ENDO_CURRENCY_ID, getAcquisitionCurrencyDetailRef, getAcquisitionCurrencyDisplayName, getCurrencyRewardRouteAvailability,
    loadEndoRewardRoutes,
} from "../../domain/items/acquisitionCurrencies";
import { getItemAcquisitionDisposition } from "../../domain/items/itemAcquisitionDispositions";
import { getRelicKeyForInventoryId } from "../../domain/items/relicInventory";
import { findVariantSiblings } from "../../domain/dossier/dossierCrossRefs";
import { isTimedBoosterEffectId } from "../../domain/items/timedBoosterEffects";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import { classifyRouteAvailability, type AcquisitionAvailability } from "../../domain/items/routeAvailabilityClassification";
import { getExactProductionRecipeForBlueprint, getProductionCraftingUses, getProductionRecipesForOutput, PRODUCTION_CRAFTING_RECIPES } from "../../domain/items/productionFarmingRecipes";
import { getWfcdRequirementRecipes } from "../../domain/logic/sharedRequirementCatalog";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import {
    ensureGlobalSearchMeta,
    getCatalogIdForPath,
    getSearchDetailRefForCatalogId,
    getSearchEntity,
    getSearchEntityData,
    getSearchEntityWikiUrl,
    type SearchDetailRef,
} from "../../domain/search/globalSearch";
import { classifyFromRecord, isMasterableItem, type FullCatalogRecord } from "../../pages/inventory/inventoryClassification";
import type { ProjectedCatalogMedia } from "../media/catalogThumbProjection";
import { getCurrencyDossierSummary } from "./projectedDossierAssets";

export type DossierItemRefInfo = {
    name: string;
    kind: "item" | "mod" | "arcane";
    path: string;
};

export type DossierSummaryEntry = {
    kind: "item" | "mod" | "arcane";
    id: string;
    catalogId: string | null;
    name: string;
    subtitle: string;
    categories: string[];
    masteryReq: number | null;
    ducats: number | null;
    rawTradable: boolean | null;
    maxRank: number;
    isOverLevel: boolean;
    isMasterable: boolean;
    isPrime: boolean;
    staticPrimeStatus: "vaulted" | "available" | null;
    isBaroItem: boolean;
    isBuiltPrimeEquipmentPath: boolean;
    wikiUrl: string | null;
    hasHowToGet: boolean;
    hasRelicRewards: boolean;
    hasCraftingTree: boolean;
    hasUsedIn: boolean;
    hasRelationships: boolean;
    buildCredits: number | null;
    buildTimeSeconds: number | null;
    blueprintLinks: Array<{ id: string; name: string; ref: SearchDetailRef }>;
    archiveVariants: Array<{ name: string; ref: SearchDetailRef }>;
    hasFallbackDrops: boolean;
    thumbMedia?: ProjectedCatalogMedia;
};

export type DossierAcquisitionMeta = {
    routeCatalogId: string;
    hasBucketRoutes: boolean;
    vendorRoutes?: AcquisitionRoute[];
    recipes?: RequirementRecipe[];
};

const SOURCE_PREFIX_CLEANUP_RE =
    /^(?:Resource Drop \(Avatar\)|Additional Item Drop \(Avatar\)|Enemy Mod Drop|Blueprint\/Item Drop):\s*/i;

const summaryCache = new Map<string, DossierSummaryEntry | null>();
let weaponByUniqueNameCache: Map<string, WeaponEntry> | null = null;

function getWeaponByUniqueName(uniqueName: string) {
    if (!weaponByUniqueNameCache) {
        weaponByUniqueNameCache = new Map(getWeaponCatalog().map((w) => [w.uniqueName, w]));
    }
    return weaponByUniqueNameCache.get(uniqueName) ?? null;
}


export function classifyDossierRouteAvailability(route: AcquisitionRoute): AcquisitionAvailability {
    return getCurrencyRewardRouteAvailability(route) ?? classifyRouteAvailability(route);
}

export function getAcquisitionSourceDisplayLabel(id: string): string | undefined {
    const label = SOURCE_INDEX[id as keyof typeof SOURCE_INDEX]?.label;
    return label ? label.replace(SOURCE_PREFIX_CLEANUP_RE, "") : undefined;
}

const progressionLabels = new Map<string, string>(PREREQ_REGISTRY.map(definition => [definition.id, definition.label]));

export function getAcquisitionProgressionLabel(id: string): string | undefined {
    return progressionLabels.get(id) ?? SOURCE_INDEX[id as keyof typeof SOURCE_INDEX]?.label;
}

export function isDossierVaultedRelic(id: string): boolean {
    const key = getRelicKeyForInventoryId(id);
    return key !== undefined && getRelicAvailabilityStatus(key, false) === "vaulted";
}

export function getDossierRelicAvailabilityLabel(id: string): RelicAvailabilityLabel | undefined {
    const key = getRelicKeyForInventoryId(id);
    if (!key) return undefined;
    return formatRelicAvailabilityLabel(getReconciledRelicAvailabilityStatus(key, null), key);
}

export function getAcquisitionItemDisplayName(id: string): string | undefined {
    const currency = getAcquisitionCurrencyDisplayName(id);
    if (currency) return currency;
    const direct = FULL_CATALOG.recordsById[id as CatalogId];
    if (direct?.displayName) return direct.displayName;
    const byPathId = getCatalogIdForPath(id);
    return byPathId ? FULL_CATALOG.recordsById[byPathId]?.displayName : undefined;
}

export function getAcquisitionItemDetailRef(id: string): SearchDetailRef | null {
    const currency = getAcquisitionCurrencyDetailRef(id);
    if (currency) return currency;
    const direct = FULL_CATALOG.recordsById[id as CatalogId];
    const resolvedId = direct ? direct.id : getCatalogIdForPath(id);
    return resolvedId ? getSearchDetailRefForCatalogId(resolvedId) : null;
}

function readRecordProp(obj: unknown, key: string): unknown {
    if (!obj || typeof obj !== "object" || !(key in obj)) return undefined;
    return (obj as Record<string, unknown>)[key];
}

export function computeAuthoritativeDossierSummary(
    ref: SearchDetailRef,
    lazyDetail: Record<string, unknown> | null,
): DossierSummaryEntry | null {
    const currency = getCurrencyDossierSummary(ref);
    if (currency) return currency;
    const entity = getSearchEntity(ref);
    const baseEntry = getSearchEntityData(ref);
    const entry = !baseEntry
        ? lazyDetail
        : !lazyDetail || readRecordProp(lazyDetail, "uniqueName") !== ref.id
            ? baseEntry
            : { ...baseEntry, ...lazyDetail };
    if (!entity || !entry) return null;

    const rawDataVal = readRecordProp(entry, "data");
    const rawLotusData = rawDataVal && typeof rawDataVal === "object" ? (rawDataVal as Record<string, unknown>) : null;
    const weapon = ref.kind === "item" ? getWeaponByUniqueName(ref.id) : null;
    const catalogId = getCatalogIdForPath(ref.id);
    const catalogRecord = catalogId ? FULL_CATALOG.recordsById[catalogId] ?? null : null;
    const isAppliedEffect = isTimedBoosterEffectId(catalogId);

    const entryTradable = readRecordProp(entry, "tradable");
    const lotusTradable = rawLotusData ? rawLotusData.tradable : undefined;
    const rawTradable = typeof entryTradable === "boolean"
        ? entryTradable
        : typeof lotusTradable === "boolean"
            ? lotusTradable
            : null;

    const { canShowAcquisitionRoutes, isPlayable, nonPlayableInfo, releaseStatus } = evaluateCatalogRecordEligibility(ref.id, { rawTradable });
    const dropsVal = readRecordProp(entry, "drops");
    const hasFallbackDrops = canShowAcquisitionRoutes && !catalogId && Array.isArray(dropsVal) && dropsVal.length > 0;
    const hasHowToGet = canShowAcquisitionRoutes && Boolean(catalogId || hasFallbackDrops);

    const acquisition = catalogId && canShowAcquisitionRoutes ? getAcquisitionByCatalogId(catalogId) : null;
    const wikiUrl = getSearchEntityWikiUrl(entry, entity.name);

    const recipes = catalogId && isPlayable ? getWfcdRequirementRecipes()[catalogId] : undefined;
    const blueprintRecipe = catalogId && isPlayable ? getExactProductionRecipeForBlueprint(catalogId) : undefined;
    const primaryRecipe = blueprintRecipe ?? recipes?.find(r => r.outputItemId === catalogId);

    const isBlueprint = Boolean(blueprintRecipe) || entity.name.trim().toLowerCase().endsWith(" blueprint")
        || (catalogId ? String(catalogId).toLowerCase().endsWith("blueprint") : false);

    let maxRank = 0;
    const fusionLimit = readRecordProp(entry, "fusionLimit");
    const levelStats = readRecordProp(entry, "levelStats");
    if (typeof fusionLimit === "number") {
        maxRank = fusionLimit;
    } else if (ref.kind === "arcane") {
        if (Array.isArray(levelStats) && levelStats.length > 0) {
            maxRank = Math.max(0, levelStats.length - 1);
        } else {
            const rawRec = catalogRecord?.raw;
            const rawLotus = readRecordProp(rawRec, "rawLotus");
            const rawLevels = readRecordProp(rawLotus, "levelStats");
            maxRank = Array.isArray(rawLevels) && rawLevels.length > 0 ? Math.max(0, rawLevels.length - 1) : 5;
        }
    }

    const isMasterable = Boolean(
        ref.kind === "item" && catalogRecord && (
            weapon || isMasterableItem(classifyFromRecord(catalogId ?? ref.id, catalogRecord as FullCatalogRecord), catalogRecord.path)
        ),
    );

    const entryMr = readRecordProp(entry, "masteryReq");
    const rawMr = typeof entryMr === "number" ? entryMr : Number(rawLotusData?.masteryReq ?? 0);
    const masteryReq = Number.isFinite(rawMr) && rawMr > 0 ? Math.floor(rawMr) : null;

    const isPrime = catalogId ? isItemPrime(catalogId) : false;
    const rawPrimeStatus = catalogId && isPrime ? getPrimeAvailabilityStatus(catalogId, null) : null;
    const staticPrimeStatus = rawPrimeStatus === "vaulted" || rawPrimeStatus === "available" ? rawPrimeStatus : null;

    const isBaroItem = Boolean(acquisition?.sources.some((s) => s.startsWith("data:vendor/baro-ki-teer")));
    const entryDucats = readRecordProp(entry, "ducats");
    const rawDucats = typeof entryDucats === "number" ? entryDucats : Number(rawLotusData?.ducats ?? 0);
    const ducats = Number.isFinite(rawDucats) && rawDucats > 0 ? rawDucats : null;

    const categories = catalogRecord ? [...catalogRecord.categories] : [];
    const isBuiltPrimeEquipmentPath = Boolean(
        ref.id
        && !/\/BeastWeapons\//i.test(ref.id)
        && !/\/SentinelWeapons\//i.test(ref.id)
        && !/\/PhotoBooth\/|PhotoboothTile/i.test(ref.id)
        && !/\/(?:Skins|Glyphs|AvatarImages|Titles|ShipDecos|Sigils|Suits\/.*Helmet)\//i.test(ref.id)
        && !/(?:ExcaliburPrime|SkanaPrime|LatoPrime)$/i.test(ref.id)
        && !(Boolean(weapon) && /^\/Lotus\/Powersuits\//i.test(ref.id))
        && (Boolean(weapon) || categories.some((c) =>
            c === "Warframes" || c === "Primary" || c === "Secondary" || c === "Melee"
            || c === "Archwing" || c === "Arch-Gun" || c === "Arch-Melee" || c === "Sentinels"
        )),
    );

    const hasCraftingTree = Boolean(primaryRecipe);
    const hasRelicRewards = isPlayable && (categories.includes("Relics") || ref.id.startsWith("relic:")
        || /^\/Lotus\/Types\/Game\/Projections\//i.test(ref.id));
    const hasUsedIn = isPlayable && Boolean(catalogId && ref.kind === "item" &&
        (isBlueprint || catalogId.startsWith("currency:") || categories.some((category) => /resource|component|gear|currency|fish|misc/i.test(category))
            || getProductionCraftingUses(catalogId).length || getProductionRecipesForOutput(catalogId).length));
    const hasRelationships = isPlayable && Boolean(catalogId && (ref.kind !== "item" || weapon
        || categories.some((category) => /^(Warframes|Pets|Sentinels|Companions|Robotics)$/i.test(category))));

    const blueprintLinks = catalogId && isPlayable && ref.kind === "item"
        ? [...new Set(isBlueprint
            ? getProductionCraftingUses(catalogId).filter((use) => use.kind === "blueprint").map((use) => use.outputItemId)
            : primaryRecipe?.blueprints.map((blueprint) => blueprint.itemId) ?? [])].flatMap((id) => {
            const nextRef = getSearchDetailRefForCatalogId(id as CatalogId);
            const name = FULL_CATALOG.recordsById[id as CatalogId]?.displayName ?? id;
            return nextRef && evaluateCatalogRecordEligibility(id).isPlayable ? [{ id, name, ref: nextRef }] : [];
        })
        : [];

    const archiveVariants: Array<{ name: string; ref: SearchDetailRef }> = [];
    if (catalogId && (nonPlayableInfo || releaseStatus === "unresolved_release")) {
        for (const sibling of findVariantSiblings(catalogId, ref.kind)) {
            if (sibling.ref && !sibling.isCurrent) {
                archiveVariants.push({ name: sibling.name, ref: sibling.ref });
            }
        }
        const explicitPath = nonPlayableInfo?.distinctFrom?.match(/\((\/Lotus\/[^)]+)\)/)?.[1];
        if (explicitPath && evaluateCatalogRecordEligibility(explicitPath).isPlayable) {
            const exactId = getCatalogIdForPath(explicitPath);
            if (exactId) {
                const explicitRef = getSearchDetailRefForCatalogId(exactId);
                const explicitName = FULL_CATALOG.recordsById[exactId]?.displayName;
                if (explicitRef && explicitName && !archiveVariants.some((item) => item.ref.id === explicitRef.id)) {
                    archiveVariants.push({ name: explicitName, ref: explicitRef });
                }
            }
        }
    }

    const buildPriceVal = rawLotusData ? rawLotusData.buildPrice : undefined;
    const buildTimeVal = rawLotusData ? rawLotusData.buildTime : undefined;
    const buildCredits = primaryRecipe?.buildCredits ?? (typeof buildPriceVal === "number" ? buildPriceVal : null);
    const buildTimeSeconds = primaryRecipe?.buildTimeSeconds ?? (typeof buildTimeVal === "number" ? buildTimeVal : null);

    return {
        kind: ref.kind,
        id: ref.id,
        catalogId: catalogId ? String(catalogId) : null,
        name: entity.name,
        subtitle: isAppliedEffect
            ? "Timed Booster Effect"
            : entity.subtitle.replace(/\s*·\s*Alternate Entry\b/gi, "").replace(/\s*·\s*/g, " · ").replace(/\s+/g, " ").trim(),
        categories,
        masteryReq,
        ducats,
        rawTradable,
        maxRank,
        isOverLevel: isOverLevelWeapon(ref.id),
        isMasterable,
        isPrime,
        staticPrimeStatus,
        isBaroItem,
        isBuiltPrimeEquipmentPath,
        wikiUrl,
        hasHowToGet,
        hasRelicRewards,
        hasCraftingTree,
        hasUsedIn,
        hasRelationships,
        buildCredits,
        buildTimeSeconds,
        blueprintLinks,
        archiveVariants,
        hasFallbackDrops,
    };
}

export function getLoadedDossierSummary(ref: SearchDetailRef): DossierSummaryEntry | null | undefined {
    return summaryCache.get(`${ref.kind}:${ref.id}`);
}

export async function loadDossierSummary(ref: SearchDetailRef): Promise<DossierSummaryEntry | null> {
    const key = `${ref.kind}:${ref.id}`;
    if (summaryCache.has(key)) return summaryCache.get(key) ?? null;
    const currency = getCurrencyDossierSummary(ref);
    if (currency) return currency;
    const [hasMetadata, detail] = await Promise.all([ensureGlobalSearchMeta(), loadEntityDetail(ref.id)]);
    const computed = computeAuthoritativeDossierSummary(ref, detail);
    if (hasMetadata && computed) summaryCache.set(key, computed);
    return computed;
}

export function loadDossierRoutes(id: string, manifest: ReadableAcquisitionManifest): Promise<readonly AcquisitionRoute[]> {
    return id === ENDO_CURRENCY_ID ? loadEndoRewardRoutes(manifest) : getAcquisitionRoutesByCatalogId(id as CatalogId, manifest);
}

export function loadDossierRecipes(id: string): Promise<readonly RequirementRecipe[]> {
    return Promise.resolve(PRODUCTION_CRAFTING_RECIPES[id] ?? []);
}

export { getItemAcquisitionDisposition as loadDossierDisposition };
