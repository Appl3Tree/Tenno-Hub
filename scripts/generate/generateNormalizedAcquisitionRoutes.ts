import { buildAcquisitionQuarantineLedger, reconcileWave1SecondaryRoutes } from "../lib/reconcileWave1SecondaryRoutes";
import { collapseDuplicateStructuralOffers } from "../lib/normalizedAcquisitionRoutes";
import { reconcileWave3And4Obtainability } from "../lib/reconcileWave3And4Obtainability";
import { buildRuntimeAcquisitionDispositions, reconcileCatalogAcquisitionCoverage } from "../lib/reconcileCatalogAcquisitionCoverage";
import { buildJudgementPointsAndMerrowRoutes, reconcileMerrowJudgementPointGates } from "../lib/judgementPointsAcquisition";
import {
    buildVerifiedCatalogSupplementRoutes,
    enrichPrimaryVendorAndBaroRouteCosts,
} from "../lib/verified338CatalogResolutions";
import { buildVerifiedReauditAcquisitionRoutes } from "../lib/verifiedReauditAcquisitionRoutes";
import { getStandaloneCatalogRedirect } from "../../src/domain/catalog/acquisitionEligibility";
import { isNonPlayableCatalogRecord, isRecordUnresolvedReleaseHold } from "../../src/domain/catalog/unreleasedCatalogRecords";
import { PR } from "../../src/domain/ids/prereqIds";
import relicVaultStatusJson from "../../src/data/_generated/relic-vault-status.v1.auto.json";
import inventoryMetaJson from "../../src/data/_generated/inventory-item-meta.auto.json";
import { seedInventoryMeta, type InventoryMetaRecord } from "../../src/domain/catalog/inventoryMetaLoader";
import { getCatalogSearchEntries } from "../../src/domain/search/globalSearch";
import { PRODUCTION_CRAFTING_RECIPES } from "../../src/domain/items/productionFarmingRecipes";
import { readSimarisVendorAliasCrosswalk, reconcileSimarisVendorAliases } from "../lib/reconcileSimarisVendorAliases";
import { reconcileOraxiaBlueprints } from "../lib/oraxiaBlueprints";
import { reconcileKoumeiBlueprints } from "../lib/koumeiBlueprints";
import { reconcileSiriusOrionBlueprints } from "../lib/siriusOrionBlueprints";
import { reconcileTempleBlueprints } from "../lib/templeBlueprints";
import { reconcileUrielBlueprints } from "../lib/urielBlueprints";
import { buildKahlStockRoutes } from "../lib/kahlStockRoutes";
import { nokkoBlueprints, reconcileNokkoBlueprints } from "../lib/nokkoBlueprints";
import { reconcileNarinBlueprints } from "../lib/narinBlueprints";
import { reconcileLavosBlueprints } from "../lib/lavosBlueprints";
import { reconcileKullervoBlueprints } from "../lib/kullervoBlueprints";
import { reconcileGyreBlueprints } from "../lib/gyreBlueprints";
import { reconcileFollieBlueprints } from "../lib/follieBlueprints";
import { reconcileCyteBlueprints } from "../lib/cyteBlueprints";
import { reconcileDanteBlueprints } from "../lib/danteBlueprints";
import { reconcileWispBlueprints } from "../lib/wispBlueprints";
import { reconcileVorunaBlueprints } from "../lib/vorunaBlueprints";
import { reconcileQorvexBlueprints } from "../lib/qorvexBlueprints";
import { reconcileStyanaxBlueprints } from "../lib/styanaxBlueprints";
import { reconcileCitrineBlueprints } from "../lib/citrineBlueprints";
import { reconcileDagathBlueprints } from "../lib/dagathBlueprints";
import { reconcileVoxWarframeBlueprints } from "../lib/voxWarframeBlueprints";
import { reconcileQuestWarframeBlueprints } from "../lib/questWarframeBlueprints";
import { reconcileTennoLabWarframeBlueprints } from "../lib/tennoLabWarframeBlueprints";
import { reconcileMarketWarframeBlueprints } from "../lib/marketWarframeBlueprints";
import { reconcileMacheteBlueprint } from "../lib/macheteBlueprint";
import { buildDailyTributeWeaponBlueprints } from "../lib/dailyTributeWeaponBlueprints";
import { buildBurstonQuestReward, buildJunctionWeaponRewards } from "../lib/junctionWeaponRewards";
import { reconcileCircuitBlueprints } from "../lib/duviriCircuitBlueprints";
import { reconcileCreditBlueprintCertifications } from "../lib/creditBlueprintCertifications";
import { reconcileProfitTakerRadiantRewards } from "../lib/profitTakerRadiantRewards";
import { reconcileRadiantVoidStormRewards } from "../lib/radiantVoidStormRewards";
import { buildSolsticeRewards, type SolsticeRewards } from "../lib/solsticeRewards";
import { buildSeasonalVendorCosmetics, type SeasonalVendorCosmetics } from "../lib/seasonalVendorCosmetics";
import { buildPrimeSyandanaRoutes, type PrimeSyandanaResearch } from "../lib/primeSyandanaResearch";
import { buildExpandedSyandanaRoutes, type ExpandedSyandanaResearch } from "../lib/expandedSyandanaMarket";
import { buildSeasonalSyandanaRoutes, type SeasonalSyandanaResearch } from "../lib/seasonalSyandanaResearch";
import { buildTennoGenSyandanaRoutes, type TennoGenSyandanaResearch } from "../lib/tennogenSyandanaResearch";
import { buildSyandanaMarketRoutes, type SyandanaMarketResearch } from "../lib/syandanaMarketResearch";
import { reconcileRailjackBattleEnemyDrops, reconcileScopedOrmBasiliskSupportMods, type RailjackBattleWiki } from "../lib/railjackBattleModEnemyDrops";
import { reconcileRailjackPointOfInterestCaches } from "../lib/railjackPointOfInterestCaches";
import { buildRegionalPlantGathering } from "../lib/regionalPlantGathering";
import { buildEarthPlantGathering } from "../lib/earthPlantGathering";
import { buildSalvageContainerRoutes, reconcileRailjackStorageContainerRoutes } from "../lib/salvageContainers";
import { loadOnlineAcquisitionCorpus } from "../lib/onlineAcquisitionCorpus";
import { reconcileSalvageExtractors } from "../lib/salvageExtractors";
import { reconcileConclaveTempest } from "../lib/conclaveTempest";
import { buildNormalCircuitAugments, normalCircuitAugmentIdentities } from "../lib/normalCircuitAugments";
import { reconcileDistinctEnemyModTables, reconcileReviewedBossModPools } from "../lib/distinctEnemyModTables";
import { reconcileLinkedEnemyMods, reviewedLinkedSources } from "../lib/linkedEnemyModBatches";
import { reconcileSyzygyTables } from "../lib/syzygyModTables";
import { reconcileHydrolystFury } from "../lib/hydrolystFury";
import { reconcileBailiffFlow } from "../lib/bailiffFlow";
import { reconcileVayHekMods } from "../lib/vayHekModDrops";
import { buildJadeQuestRoute, buildJadeExchangeRoutes, buildJadeWeaponExchanges, reconcileJadeAscension, reconcileJadeWeapons } from "../lib/jadeAscension";
import { PERITA_OFFICIAL_SHA256, reconcilePeritaProjections } from "../lib/peritaProjections";
import { buildRaptorRegionalResources, reconcileRaptorSensorSources } from "../lib/raptorRegionalResources";
import { buildQuestBossRegionalResources } from "../lib/questBossRegionalResources";
import { buildAmbulasRegionalResources } from "../lib/ambulasRegionalResources";
import { reconcileIsolationVaultRelicSummaries } from "../lib/isolationVaultRelicSummaries";
import { normalizeResolvedConclaveVariantSlots, buildConclaveVariantSlotCrosswalk } from "../lib/conclaveResourceRewards";
import { reconcileCoreResourceFacts } from "../lib/reconcileCoreResourceFacts";
import { CORE_RESOURCE_IDS, isCompleteCoreRoute } from "../lib/boundedAcquisitionCertifications";
import { normalizeWeeklyTrackBoosters, buildWeeklyTrackBoosters, buildWeeklyTrackBoosterReviews } from "../lib/weeklyTrackBoosters";
import { annotateConflictingTables, buildConflictingTableReviews } from "../lib/conflictingPublishedTables";
import { normalizeCorpusRamsledRows, reconcileCorpusRamsled, buildCorpusRamsledReviews } from "../lib/corpusRamsledResources";
import { validateTauSpecimenSource, buildTauSpecimenReviews, reconcileTauSpecimen } from "../lib/tauSpecimenIdentity";
import { normalizeScuttlerRows, reconcileScuttler, buildScuttlerReviews } from "../lib/scuttlerHuskRewards";
import { normalizeFergolyteRows, reconcileFergolyte, buildFergolyteReviews } from "../lib/fergolyteRewards";
import { normalizeEternaRows, reconcileEterna, buildEternaReviews } from "../lib/requiemEterna";
import { reconcileIdentifiedModRewards, buildIdentifiedModReviews } from "../lib/identifiedModRewards";
import { normalizeAbyssalRows, reconcileAbyssalVainthorn, buildAbyssalReviews } from "../lib/abyssalVainthorn";
import { normalizeKullervoRows, reconcileKullervoBane, buildKullervoBaneReviews } from "../lib/kullervoBane";
import { normalizeSortieRows, reconcileSortie, buildSortieReviews } from "../lib/sortieRewards";
import { normalizeIcebindRows, reconcileIcebind, buildIcebindReviews } from "../lib/icebindRewards";
import { normalizeOrphixRows, reconcileOrphix, buildOrphixReviews } from "../lib/orphixVenom";
import { reconcileGhoulWeaponDrops, buildGhoulWeaponReviews } from "../lib/ghoulWeaponDrops";
import { normalizeGalleonRows, reconcileGalleon, buildGalleonReviews } from "../lib/galleonOfGhouls";
import { applyHallowedFlameAccess } from "../lib/hallowedFlameAccess";
import { normalizeCannonBatteryResourceRows, reconcileCannonBatteryResources, reconcileScopedTicorPlate } from "../lib/cannonBatteryResources";
import { reconcileProfitTakerPhases124, buildProfitTakerPhases124Reviews, type HeistProjection } from "../lib/profitTakerPhases124";
import { profitTakerPhase3Rows, reconcileProfitTakerPhase3, buildProfitTakerPhase3Reviews, type ProfitTakerProjection } from "../lib/profitTakerPhase3";
import { researchFingerprint } from "../lib/researchFingerprint";
import { auditRareResourceBlueprints, migrateRemovedRareResourceRecipeFingerprint } from "../lib/auditRareResourceBlueprints";
import { buildVoidSurplusReport, reconcileVoidSurplus, buildVoidSurplusReviews } from "../lib/voidSurplus";
import { buildNetracellLanthorn, buildNetracellLanthornReviews } from "../lib/netracellLanthorn";
import { buildVendorIdentityReviews } from "../lib/vendorIdentityReviews";
import { buildGrandmotherDecorationReviews } from "../lib/grandmotherDecorationReviews";
import { buildSyndicatePackAya, buildSyndicatePackAyaReviews, buildSyndicatePackPoolResearch } from "../lib/reconcileSyndicatePackAya";
import { reconcileFactionSpecters, buildFactionSpecterReviews } from "../lib/reconcileFactionSpecters";
import { reconcileInitialFactionSigils, buildInitialFactionSigilReviews } from "../lib/reconcileInitialFactionSigils";
import { mergeFactionSyandanaProjections } from "../lib/factionSyandanaProjections";
import { reconcileFactionCosmetics, buildFactionCosmeticReviews } from "../lib/reconcileFactionCosmetics";
import { reconcileFactionSigils, buildFactionSigilReviews } from "../lib/reconcileFactionSigils";
import { reconcileFactionRestoreBlueprints, buildFactionRestoreReviews } from "../lib/reconcileFactionRestoreBlueprints";
import { reconcileFactionWeaponAugments, buildFactionWeaponAugmentReviews } from "../lib/reconcileFactionWeaponAugments";
import { reconcileFactionAugmentOffers, buildFactionAugmentReviews } from "../lib/reconcileFactionAugmentOffers";
import { reconcileLandingCraftDrops, buildLandingCraftDropReviews } from "../lib/reconcileLandingCraftDrops";
import { reconcileVaultedRelicLocations } from "../lib/reconcileVaultedRelicLocations";
import { fillOfficialArcaneQuantities, buildOfficialArcaneQuantityReviews, reconcileOfficialArcaneProjections } from "../lib/officialArcaneQuantities";
import { fillOfficialItemQuantities, buildOfficialItemQuantityReviews, protectedQuantityItems } from "../lib/officialItemQuantities";
import { buildRelicRefinementFamilies, buildRelicRefinementReviewLedger, buildRelicRefinementRoutes } from "../lib/relicRefinementRoutes";
import { reconcileQuestBossCellSources } from "../lib/reconcileQuestBossCellSources";
import { buildOfficialModQuantityReviewLedger, fillOfficialEnemyModQuantities, fillOfficialMissionModQuantities } from "../lib/officialEnemyModQuantities";
import { refreshOfficialModTables, annotateRefreshedModTables } from "../lib/refreshOfficialModTables";
import { reconcileLaboratoryResources } from "../lib/laboratoryResourceRoutes";
import { reconcileConclaveVariantResourceSlots, reconcileUnsupportedConclaveResources, type UnsupportedConclaveResource } from "../lib/conclaveResourceRewards";
import { reconcileBountySummaries, type BountySummaryCrosswalk } from "../lib/reconcileBountySummaries";
import { reconcileResearchDante } from "../lib/reconcileResearchDante";
import { reconcileOmniFormaSources } from "../lib/reconcileOmniFormaSources";
import { addOmniFormaBundle } from "../lib/omniFormaMarket";
import { buildSentinelMarketAliases, reconcileWikiMarketEvidence } from "../lib/reconcileWikiMarketEvidence";
import { reconcilePlatinumMarket } from "../lib/reconcilePlatinumMarket";
import { reconcileMarketBlueprints } from "../lib/reconcileMarketBlueprints";
import { buildFormaProgressionRewards } from "../lib/formaProgressionRewards";
import { reconcileFormaActivities } from "../lib/reconcileFormaActivities";
import { normalizeFormaContainerRows, reconcileFormaContainers } from "../lib/reconcileFormaContainers";
import { reconcileOperationalSupply } from "../lib/reconcileOperationalSupply";
import { reconcileFormaMarket } from "../lib/reconcileFormaMarket";
import { buildClanRestoreResearchRoutes, buildClanRestoreReviews } from "../lib/clanRestoreResearch";
import { buildCipherResearchRoute } from "../lib/cipherResearch";
import { reconcileNitainMissionSources } from "../lib/reconcileNitainMissionSources";
import { reconcileFixedOrokinCellSources } from "../lib/reconcileFixedOrokinCellSources";
import { reconcileOrokinCellEnemyViews } from "../lib/reconcileOrokinCellEnemyViews";
import { reconcileNitainSources } from "../lib/reconcileNitainSources";
import { buildNitainCredOffering, NITAIN_ID } from "../lib/nitainCredOffering";
import { reconcileLithG12Views } from "../lib/reconcileLithG12Views";
import { normalizeMesoD1FormaRows, buildMesoD1FormaReviews, reconcileMesoD1Forma } from "../lib/reconcileMesoD1Forma";
import { reconcileLegacyRelicViews } from "../lib/reconcileLegacyRelicViews";
import { reconcileRelicOpeningFacts } from "../lib/reconcileRelicOpeningFacts";
import { buildRegionalBossResourceRoutes, reconcileBossDirectCellViews } from "../lib/regionalBossResourceRoutes";
import { buildNarmerBountyRoutes, reconcileNarmerBountyRoutes } from "../lib/narmerBountyRoutes";
import { buildConstellationTalentRoutes, reconcileConstellationMissionRoutes } from "../lib/constellationMissionRoutes";
import { buildRegionalResourceExtractorRoutes } from "../lib/regionalResourceExtractorRoutes";
import { buildJunctionResourceTaskRoutes } from "../lib/junctionResourceTaskRoutes";
import { buildCommonResourceExtractorRoutes } from "../lib/commonResourceExtractorRoutes";
import { buildNanoSporesExtractorRoutes } from "../lib/nanoSporesExtractorRoutes";
import { consolidateConclaveResourceTables, reconcileConclaveResourceRewards, type ConclaveCrosswalkEntry } from "../lib/conclaveResourceRewards";
import { OROKIN_BLUEPRINT_STORE_ALIASES, buildCatalogAcquisitionAliases, canonicalizeAcquisitionRewards, hasVerifiedFormaStoreAlias } from "../lib/catalogAcquisitionAliases";
import { reconcileRareResourceCaches } from "../lib/resourceCacheFamilies";
import { ADDITIONAL_RESOURCE_CACHE_FAMILIES, reconcileResourceCacheFamilies } from "../lib/resourceCacheFamilies";
import { reconcileOrokinCellCaches } from "../lib/orokinCellCaches";
import { reconcileVoidTraces } from "../lib/voidTracesAcquisition";
import { reconcileSteelEssence } from "../lib/steelEssenceAcquisition";
import { reconcileEternaRelic } from "../lib/eternaRelicAcquisition";
import { reconcileRequiemRelics } from "../lib/requiemRelicAcquisition";
import { buildOfficialCurrencyRewards } from "../lib/officialCurrencyRewards";
import { buildLandingCraftRewardIndex, reconcileLandingCraftBlueprints, reconcileLandingCraftContainerRoutes, resolveLandingCraftReward } from "../lib/landingCraftRewardIndex";
import { currencyRewardBucket, currencyRewardBucketPath, CURRENCY_REWARD_BUCKET_COUNT, type CurrencyReward } from "../../src/domain/items/currencyRewardData";
import { linkOfficialModTables, OFFICIAL_MOD_TABLE_DUPLICATE_ALIASES, removeCannonBatteryDuplicateProjections } from "../lib/officialModTableCrosswalk";
import { reconcileEnemyResourceCrosswalk } from "../lib/enemyResourceCrosswalk";
import { buildRareResourceExtractorRoutes } from "../lib/rareResourceExtractorRoutes";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildFullCatalog, FULL_CATALOG_BASE, rebuildFullCatalogFromRecords } from "../../src/domain/catalog/loadFullCatalog";
import {
    AcquisitionRouteSchema,
    NormalizedAcquisitionRoutesSchema,
    type AcquisitionRoute,
    type FarmingSource,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { MANUAL_ACQUISITION_BY_CATALOG_ID } from "../../src/catalog/items/manualAcquisitionByCatalogId";
import publicExportItems from "../../src/data/_generated/public-export-items.auto.json";
import publicExportMods from "../../src/data/_generated/public-export-mods.auto.json";
import overframeItems from "../../src/data/_generated/items-lean.auto.json";
import legacyAcquisitionIndex from "../../src/data/_generated/item-acquisition.byCatalogId.auto.json";
import { buildFarmingCoverageReport } from "../lib/farmingCoverageReport";
import { readApprovedAlecaFrame } from "../lib/alecaFrameApproved";
import { prepareAlecaFrameRoutes, reconcileProductionAcquisition } from "../lib/reconcileProductionAcquisition";
import { projectRecipeStoreRoutes } from "../lib/projectRecipeStoreRoutes";
import wikiCircuitSnapshot from "../data/wiki-circuit-rewards.v1.json";
import { buildWikiCircuitRoutes, type WikiCircuitSnapshot } from "../lib/wikiCircuitRewards";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../../src/domain/items/internalFarmingRecord";
import { buildReconciledRelicTables } from "../lib/buildReconciledRelicTables";
import { buildAlecaFrameRouteDiagnostics } from "../lib/alecaFrameRouteDiagnostics";
import { buildCuratedSyndicateVendorRoutes } from "../lib/curatedSyndicateVendorRoutes";
import { buildCuratedMarketBlueprintRoutes } from "../lib/curatedMarketBlueprintRoutes";
import { buildCuratedGrendelRoutes } from "../lib/curatedGrendelRoutes";
import { buildOfficialRelicAcquisitionRoutes, reconcileOfficialRelicLocations, officialRelicRowKey, officialRelicRouteKey, removeCircularRelicMissionInputs } from "../lib/officialRelicAcquisition";
import { buildNamedModIndex, resolveNamedModIdentity, resolveVerifiedOfficialIdentity } from "../lib/officialRewardIdentityOverrides";
import { buildCetusFishCatchRoutes, buildFortunaFishCatchRoutes, buildOpenWorldMiningRoutes } from "../lib/openWorldResourceRoutes";
import { buildFishProcessingRoutes } from "../lib/fishProcessingRoutes";
import { buildAcquisitionInputIndex } from "../lib/buildAcquisitionInputIndex";
import { buildPlanetaryResourceRoutes } from "../lib/planetaryResourceRoutes";
import { buildZarimanAndDeimosResourceRoutes } from "../lib/zarimanAndDeimosResourceRoutes";
import { reconcileThumperResourceTables, buildThumperResourceReviews } from "../lib/thumperResourceTables";
import { buildDeimosSurfaceResourceRoutes, buildDeimosSurfaceResourceReviews } from "../lib/deimosSurfaceResources";
import { buildCetusGatheringReviews, buildFortunaGatheringReviews } from "../lib/openWorldResourceRoutes";
import { buildEntratiTokenExchangeRoutes } from "../lib/entratiTokenExchangeRoutes";
import { buildSpecialWarframeRoutes } from "../lib/specialWarframeRoutes";
import { buildHighImpactResourceRoutes } from "../lib/highImpactResourceRoutes";
import { buildMilestone4AcquisitionRoutes, buildMilestone4IngredientRoutes } from "../lib/milestone4AcquisitionRoutes";
import { reconcileMilestone4B } from "../lib/reconcileMilestone4B";
import { MILESTONE5_CERT_SCOPE, MILESTONE5_REVIEW_SCOPES, reconcileMilestone5Routes } from "../lib/milestone5AcquisitionRoutes";
import { MILESTONE6_REVIEW_SCOPE, reconcileMilestone6Routes } from "../lib/reconcileMilestone6";
import { sha256SourceText } from "../lib/sourceTextHash";
import { buildPriorityResourceRoutes } from "../lib/priorityResourceRoutes";
import { buildAdversaryWeaponRoutes } from "../lib/adversaryWeaponRoutes";
import { reconcileMissingPlayerAcquisitionRoutes } from "../lib/reconcileMissingPlayerAcquisitionRoutes";
import { reconcileVerifiedPrimaryPayoutRoutes } from "../lib/verifiedPrimaryPayoutRoutes";
import { buildCatulastAyaRoutes } from "../lib/catulastAyaRoutes";
import { buildPeritaThumperRoutes } from "../lib/peritaThumperRoutes";
import { buildSalvageExtractorRoutes } from "../lib/salvageRoutes";
import { preserveCorrectedMissionRouteIds } from "../lib/preserveCorrectedMissionRouteIds";
import { buildRegionalEnemyResourceRoutes } from "../lib/regionalEnemyResourceRoutes";
import { correctResourceMarketPurchase } from "../lib/resourceMarketBundles";
import { buildRetiredRelicOpeningRoutes } from "../lib/retiredRelicOpeningRoutes";
import relicVaultStatus from "../../src/data/_generated/relic-vault-status.v1.auto.json";
import { buildFarmingRouteAccess } from "../lib/buildFarmingRouteAccess";
import { packFarmingRouteAccess } from "../../src/domain/items/compactFarmingRouteAccess";
import { applyOfficialDropPatches, buildOfficialRouteAdditionReport, combineHallowedFlameItemSlots, combineVerifiedMissionSlots, normalizeOfficialMissionRows, reconcileOfficialDropTables, type OfficialRow } from "../lib/officialDropTables";
import { ACQUISITION_BUCKET_COUNT, acquisitionBucketForId, acquisitionBucketPath } from "../../src/domain/items/acquisitionRouteBuckets";
import { classifyRouteAvailability, type AcquisitionAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { writeFileAtomically } from "../lib/warframeItemsData";
import {
    applyFarmingPlannerOverrides,
    FARMING_OVERRIDE_ENTITY_KINDS,
    FarmingPlannerOverrideSetSchema,
} from "../lib/farmingPlannerOverrides";
import {
    buildExactCatalogAliasIndex,
    isFalseDerivedCatalogAlias,
    resolveExactCatalogAlias,
    buildNormalizedMarketRoutes,
    buildNormalizedResearchRoutes,
    buildMaintainerSourceRoutes,
    buildNormalizedAcquisitionRoutes,
    modDropIdentityKey,
    reconcileSemanticRouteDuplicates,
    routeSemanticMatchKey,
    type CatalogAliasCandidate,
    OFFICIAL_DROP_TABLE_URL,
    WARFRAME_WIKI_SYNDICATE_URL,
    WFCD_REPOSITORY_URL,
} from "../lib/normalizedAcquisitionRoutes";

/** Preserve the checked-in gzip encoding when its JSON payload is unchanged. */
async function writeGzipIfChanged(target: string, contents: string | Buffer, level = 6): Promise<void> {
    const payload = Buffer.isBuffer(contents) ? contents : Buffer.from(contents, "utf8");
    try {
        const existing = await readFile(target);
        if (gunzipSync(existing).equals(payload)) return;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await writeFileAtomically(target, gzipSync(payload, { level }));
}
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const RAW_DROP_DIR = path.join(ROOT, "external/warframe-drop-data/raw");
const OUTPUT = path.join(ROOT, "public/data/acquisition-routes.v2.auto.json.gz");
const RELIC_REWARD_IDS_OUTPUT = path.join(ROOT, "src/data/_generated/relic-reward-identities.v2.auto.json");
const ROUTE_SOURCE_INDEX_OUTPUT = path.join(ROOT, "src/data/_generated/acquisition-route-sources.v2.auto.json");
const ROUTE_AUDIT_OUTPUT = path.join(ROOT, "src/data/_generated/acquisition-route-audit.v2.auto.json");
const FARMING_OVERRIDE_FILE = path.join(ROOT, "scripts/data/farmingPlannerOverrides.v1.json");
const FARMING_SOURCE_OVERRIDES_OUTPUT = path.join(ROOT, "src/data/_generated/farming-source-overrides.v1.auto.json");
const FARMING_ITEM_OVERRIDES_OUTPUT = path.join(ROOT, "src/data/_generated/farming-item-overrides.v1.auto.json");

const DROP_FILES = [
    "missionRewards.json",
    "transientRewards.json",
    "cetusBountyRewards.json",
    "solarisBountyRewards.json",
    "deimosRewards.json",
    "entratiLabRewards.json",
    "hexRewards.json",
    "zarimanRewards.json",
    "keyRewards.json",
    "sortieRewards.json",
    "relics.json",
    "miscItems.json",
    "resourceByAvatar.json",
    "additionalItemByAvatar.json",
    "blueprintLocations.json",
    "enemyBlueprintTables.json",
    "modLocations.json",
    "enemyModTables.json",
    "syndicates.json",
] as const;

const DROP_SOURCE_URLS: Partial<Record<typeof DROP_FILES[number], string>> = {
    "syndicates.json": WARFRAME_WIKI_SYNDICATE_URL,
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function normalizeRewardAlias(value: string): string {
    return value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

const BANNED_PUBLISHABLE_EVIDENCE_URL_RE =
    /(?:github\.com\/Appl3Tree\/Tenno-Hub|warplantool\.com|destructoid\.com|primagames\.com|shacknews\.com|gamesfuze\.com|gosunoob\.com|warframe\.today|orokinarchives\.com)/i;

const MOD_BEARING_OFFICIAL_SECTIONS: Readonly<Record<string, true>> = {
    "Mod Drops by Source": true,
    "Missions": true,
    "Keys": true,
    "Dynamic Location Rewards": true,
    "Sorties": true,
};

function sourceEvidence(source: FarmingSource, dataset: string, pathKey: string, field: string): SourceEvidence {
    if (source === "wfcd") {
        return {
            source,
            dataset,
            recordPath: pathKey,
            field,
            confidence: "inferred",
            sourceUrl: "https://github.com/WFCD/warframe-items",
            authorityLabel: "WFCD dataset",
        };
    }
    return {
        source,
        dataset,
        recordPath: pathKey,
        field,
        confidence: "inferred",
    };
}

function normalizeOverframeEvidence(evidence: SourceEvidence): SourceEvidence {
    if (evidence.sourceUrl && /^https?:\/\/(?:www\.)?overframe\.gg(?:\/|$|\?|#)/i.test(evidence.sourceUrl) && !evidence.authorityLabel) {
        return { ...evidence, authorityLabel: "Reference" };
    }
    return evidence;
}

function normalizeOverframeRouteEvidence(route: AcquisitionRoute): AcquisitionRoute {
    const normalizedAliasEv = normalizeOverframeEvidence(route.rewardAlias.evidence);
    let evidenceChanged = false;
    const normalizedEvidence = route.evidence.map((ev) => {
        const next = normalizeOverframeEvidence(ev);
        if (next !== ev) evidenceChanged = true;
        return next;
    });
    if (!evidenceChanged && normalizedAliasEv === route.rewardAlias.evidence) {
        return route;
    }
    return {
        ...route,
        rewardAlias: normalizedAliasEv === route.rewardAlias.evidence
            ? route.rewardAlias
            : { ...route.rewardAlias, evidence: normalizedAliasEv },
        evidence: evidenceChanged ? normalizedEvidence : route.evidence,
    };
}

function catalogAliases(
    wfcdCatalogFiles: Array<{ name: string; records: unknown }>,
    publicExportMaps: Array<{ name: string; value: unknown }>,
    catalog: typeof FULL_CATALOG_BASE,
): CatalogAliasCandidate[] {
    const candidates: CatalogAliasCandidate[] = [];
    const catalogIds = new Set(Object.keys(catalog.recordsById));
    for (const [catalogId, rawRecord] of Object.entries(catalog.recordsById)) {
        if (!isRecord(rawRecord)) continue;
        const lotusPath = catalogId.slice(catalogId.indexOf(":") + 1);
        if (!lotusPath.startsWith("/Lotus/")) continue;
        const raw = isRecord(rawRecord.raw) ? rawRecord.raw : {};
        const wfcd = isRecord(raw.rawWfcd) ? raw.rawWfcd : {};
        const overframe = isRecord(raw.rawLotus) ? raw.rawLotus : {};
        const hasExactSourceIdentity =
            (wfcd.uniqueName === lotusPath) ||
            (overframe.path === lotusPath) ||
            (overframe.uniqueName === lotusPath);

        if (wfcd.uniqueName === lotusPath && nonEmptyString(wfcd.name)) {
            candidates.push({
                catalogId,
                lotusPath,
                alias: wfcd.name,
                evidence: sourceEvidence("wfcd", "external/warframe-items/raw/All.json", lotusPath, "name"),
            });
        }
        if (wfcd.uniqueName !== lotusPath
            && (overframe.path === lotusPath || overframe.uniqueName === lotusPath)
            && nonEmptyString(overframe.name)) {
            candidates.push({
                catalogId,
                lotusPath,
                alias: overframe.name,
                evidence: sourceEvidence("overframe", "external/overframe-gg/items.json", lotusPath, "name"),
            });
        }
        if (hasExactSourceIdentity && nonEmptyString(rawRecord.displayName)) {
            const evidenceSource = wfcd.uniqueName === lotusPath ? "wfcd" : "overframe";
            candidates.push({
                catalogId,
                lotusPath,
                alias: rawRecord.displayName,
                evidence: sourceEvidence(evidenceSource, "Tenno-Hub canonical catalog", lotusPath, "displayName"),
            });
        }
        candidates.push({
            catalogId,
            lotusPath,
            alias: lotusPath,
            evidence: sourceEvidence("wfcd", "exact Lotus-path identity", lotusPath, "uniqueName"),
        });
    }

    for (const { name: fileName, records } of wfcdCatalogFiles) {
        if (!Array.isArray(records)) continue;
        for (const rawRecord of records) {
            if (!isRecord(rawRecord) || !nonEmptyString(rawRecord.uniqueName) || !nonEmptyString(rawRecord.name)) continue;
            const lotusPath = rawRecord.uniqueName;
            const catalogId = catalogIds.has(`mods:${lotusPath}`)
                ? `mods:${lotusPath}`
                : catalogIds.has(`items:${lotusPath}`)
                    ? `items:${lotusPath}`
                    : null;
            if (!catalogId) continue;
            candidates.push({
                catalogId,
                lotusPath,
                alias: rawRecord.name,
                evidence: sourceEvidence("wfcd", `external/warframe-items/raw/${fileName}`, lotusPath, "name"),
            });
        }
    }

    for (const { name: fileName, value } of publicExportMaps) {
        if (!isRecord(value)) continue;
        for (const [lotusPath, rawRecord] of Object.entries(value)) {
            if (!isRecord(rawRecord) || !nonEmptyString(rawRecord.name) || !lotusPath.startsWith("/Lotus/")) continue;
            const catalogId = catalogIds.has(`mods:${lotusPath}`)
                ? `mods:${lotusPath}`
                : catalogIds.has(`items:${lotusPath}`)
                    ? `items:${lotusPath}`
                    : null;
            if (!catalogId) continue;
            candidates.push({
                catalogId,
                lotusPath,
                alias: rawRecord.name,
                evidence: {
                    source: "public-export",
                    dataset: fileName,
                    recordPath: lotusPath,
                    field: "name",
                    confidence: "inferred",
                    sourceUrl: "https://github.com/calamity-inc/warframe-public-export-plus",
                },
            });
        }
    }
    return candidates;
}

async function sha256File(filePath: string): Promise<string> {
    return sha256SourceText(await readFile(filePath, "utf8"));
}

async function main(): Promise<void> {
    const officialSnapshot = JSON.parse(gunzipSync(await readFile(path.join(ROOT, "scripts/data/official-drop-rows.v1.json.gz"))).toString("utf8")) as {
        schemaVersion: number; sha256: string; rows: OfficialRow[];
    };
    if (officialSnapshot.schemaVersion !== 1 || !officialSnapshot.rows.length || !/^[a-f0-9]{64}$/.test(officialSnapshot.sha256)) {
        throw new Error("The approved official drop-table snapshot is invalid.");
    }
    const currentOfficial = JSON.parse(gunzipSync(await readFile(path.join(ROOT, "scripts/data/official-drop-rows.current.v1.json.gz"))).toString("utf8")) as typeof officialSnapshot;
    const triggerRefresh = refreshOfficialModTables(officialSnapshot, currentOfficial);
    const rawFiles: Record<string, unknown> = {};
    const sourceManifests = [];
    const wfcdCatalogFiles = [] as Array<{ name: string; records: unknown }>;
    for (const name of DROP_FILES) {
        const filePath = path.join(RAW_DROP_DIR, name);
        const content = await readFile(filePath, "utf8");
        rawFiles[name] = JSON.parse(content) as unknown;
        sourceManifests.push({
            source: name === "syndicates.json" ? "warframe-wiki" as const : "wfcd" as const,
            dataset: `external/warframe-drop-data/raw/${name}`,
            sha256: sha256SourceText(content),
            observedDate: "2026-12-12",
            sourceUrl: DROP_SOURCE_URLS[name] ?? WFCD_REPOSITORY_URL,
            licenseDisposition: "permitted" as const,
        });
    }

    const baseOfficialRows = normalizeCorpusRamsledRows(normalizeScuttlerRows(normalizeFergolyteRows(normalizeEternaRows(normalizeAbyssalRows(normalizeMesoD1FormaRows(normalizeKullervoRows(normalizeIcebindRows(normalizeOrphixRows(normalizeGalleonRows(normalizeCannonBatteryResourceRows(linkOfficialModTables(combineHallowedFlameItemSlots(combineVerifiedMissionSlots(normalizeOfficialMissionRows(triggerRefresh.rows))), rawFiles["enemyModTables.json"]))))))))))));
    const officialRows = normalizeResolvedConclaveVariantSlots(normalizeWeeklyTrackBoosters(normalizeSortieRows(normalizeFormaContainerRows(baseOfficialRows))));
    const hallowedSlots = new Map<string, { sourceId: string; rotation?: string; label: string; slotChances: number[]; chance: number }>();
    for (const row of officialRows) {
        if (row.originalSlotChance === undefined || !row.combinedSlotChances) continue;
        hallowedSlots.set(JSON.stringify([row.sourceId, row.rotation, row.label]), {
            sourceId: row.sourceId, rotation: row.rotation, label: row.label, slotChances: row.combinedSlotChances, chance: row.chance });
    }
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/hallowed-flame-item-slots.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256, rewards: [...hallowedSlots.values()] }, null, 2) + "\n");
    const combinedSlots = new Map<string, { sourceId: string; gameMode?: string; isEvent?: boolean; rotation?: string; label: string; slotChances: number[]; chance: number }>();
    for (const row of officialRows) {
        if (row.section !== "Missions" || !row.combinedSlotChances) continue;
        const key = JSON.stringify([row.sourceId, row.gameMode, row.isEvent, row.rotation, row.label]);
        combinedSlots.set(key, { sourceId: row.sourceId, gameMode: row.gameMode, isEvent: row.isEvent,
            rotation: row.rotation, label: row.label, slotChances: row.combinedSlotChances, chance: row.chance });
    }
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/official-mission-slots.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, sourceSha256: officialSnapshot.sha256,
            rule: "Sum mutually exclusive slots only in complete published mission rotation tables within rounding tolerance.",
            rewards: [...combinedSlots.values()] }, null, 2) + "\n");

    for (const name of ["Mods.json", "Arcanes.json"] as const) {
        const filePath = path.join(ROOT, "external/warframe-items/raw", name);
        const content = await readFile(filePath, "utf8");
        const records: unknown = JSON.parse(content);
        wfcdCatalogFiles.push({ name, records });
        sourceManifests.push({
            source: "wfcd" as const,
            dataset: `external/warframe-items/raw/${name}`,
            sha256: sha256SourceText(content),
            observedDate: "2026-12-13",
            sourceUrl: "https://github.com/WFCD/warframe-items",
            licenseDisposition: "permitted" as const,
        });
    }

    const identitiesPath = path.join(ROOT, "external/warframe-items/raw/All.json");
    const identitiesContent = await readFile(identitiesPath, "utf8");
    const identitiesRecords: unknown = JSON.parse(identitiesContent);
    wfcdCatalogFiles.push({ name: "All.json", records: identitiesRecords });
    sourceManifests.push({
        source: "wfcd" as const,
        dataset: "external/warframe-items/raw/All.json",
        sha256: sha256SourceText(identitiesContent),
        observedDate: "2026-12-13",
        sourceUrl: "https://github.com/WFCD/warframe-items",
        licenseDisposition: "permitted" as const,
    });

    for (const name of ["items.json", "mods.json"] as const) {
        const filePath = path.join(ROOT, "external/overframe-gg", name);
        sourceManifests.push({
            source: "overframe" as const,
            dataset: `external/overframe-gg/${name}`,
            sha256: await sha256File(filePath),
            observedDate: "2026-04-17",
            sourceUrl: "https://overframe.gg",
            licenseDisposition: "permitted" as const,
        });
    }
    for (const name of [
        "src/data/_generated/public-export-items.auto.json",
        "src/data/_generated/public-export-mods.auto.json",
    ]) {
        sourceManifests.push({
            source: "public-export" as const,
            dataset: name,
            sha256: await sha256File(path.join(ROOT, name)),
            observedDate: "2026-12-09",
            sourceUrl: "https://github.com/calamity-inc/warframe-public-export-plus",
            licenseDisposition: "permitted" as const,
        });
    }
    for (const name of [
        "src/catalog/items/manualAcquisitionByCatalogId.ts",
        "src/catalog/sources/curatedSources.ts",
        "scripts/data/farmingPlannerOverrides.v1.json",
    ]) {
        sourceManifests.push({
            source: "maintainer" as const,
            dataset: name,
            sha256: await sha256File(path.join(ROOT, name)),
            observedDate: "2026-12-14",
            licenseDisposition: "permitted" as const,
        });
    }
    sourceManifests.push({
        source: "official" as const,
        dataset: "Digital Extremes published drop tables",
        sha256: officialSnapshot.sha256,
        observedDate: "2026-12-14",
        sourceUrl: OFFICIAL_DROP_TABLE_URL,
        licenseDisposition: "permitted" as const,
    });
    const approvedAlecaFrame = await readApprovedAlecaFrame(ROOT);
    sourceManifests.push(...approvedAlecaFrame.sources);

    const overrideSet = FarmingPlannerOverrideSetSchema.parse(JSON.parse(await readFile(FARMING_OVERRIDE_FILE, "utf8")));
    for (const override of overrideSet.overrides.filter((entry) => entry.entity === "item")) {
        if (!override.targetKey.startsWith("items:/Lotus/")) {
            throw new Error(`Item override ${override.id} must target an exact Lotus item catalog ID.`);
        }
    }
    const itemOverrideResult = applyFarmingPlannerOverrides({
        item: FULL_CATALOG_BASE.recordsById as Record<string, unknown>,
    }, overrideSet, { onlyEntities: ["item"] });
    const itemOverrideDiagnostics = itemOverrideResult.diagnostics;
    const staleItemOverrides = itemOverrideDiagnostics.filter((entry) => entry.status === "stale");
    if (staleItemOverrides.length > 0) {
        for (const diagnostic of staleItemOverrides) {
            console.error(`Stale Farming Planner override ${diagnostic.id}: ${diagnostic.message}`);
        }
        throw new Error(`${staleItemOverrides.length} item override(s) are stale; review the versioned override file before regenerating planner data.`);
    }
    const effectiveCatalog = rebuildFullCatalogFromRecords(itemOverrideResult.collections.item ?? {});
    // Preserve the public feed's identity joins and official verification IDs.
    // Approved AlecaFrame routes are already joined by exact Lotus identity.
    const publicCatalog = buildFullCatalog(false);
    const aliasIndex = buildExactCatalogAliasIndex(catalogAliases(wfcdCatalogFiles, [
        { name: "src/data/_generated/public-export-items.auto.json", value: publicExportItems },
        { name: "src/data/_generated/public-export-mods.auto.json", value: publicExportMods },
    ], publicCatalog));
    const namedMods = buildNamedModIndex(JSON.parse(await readFile(path.join(ROOT, "external/overframe-gg/mods.json"), "utf8")));
    const confirmedModDrops = new Set(officialRows
        .filter((row) => MOD_BEARING_OFFICIAL_SECTIONS[row.section] === true || row.section.endsWith("Bounty Rewards"))
        .map((row) => modDropIdentityKey(row.sourceId, row.label)));
    const built = buildNormalizedAcquisitionRoutes(rawFiles, aliasIndex, confirmedModDrops, namedMods);
    const marketRoutes = buildNormalizedMarketRoutes(overframeItems, new Set(Object.keys(publicCatalog.recordsById)))
        .map(normalizeOverframeRouteEvidence);
    const existingRewardSources = new Set(built.acquisitionRoutes.map((route) => `${route.rewardItemId}\u0000${route.sourceId}`));
    const uniqueMarketRoutes = marketRoutes.filter((route) => !existingRewardSources.has(`${route.rewardItemId}\u0000${route.sourceId}`));
    const researchInput: unknown = JSON.parse(await readFile(path.join(ROOT, "external/overframe-gg/items.json"), "utf8"));
    const researchRoutes = buildNormalizedResearchRoutes(researchInput, new Set(Object.keys(effectiveCatalog.recordsById)))
        .map(normalizeOverframeRouteEvidence);
    const uniqueResearchRoutes = researchRoutes.filter((route) => !existingRewardSources.has(`${route.rewardItemId}\u0000${route.sourceId}`));
    const routesBeforeMaintainer = [...built.acquisitionRoutes, ...uniqueMarketRoutes, ...uniqueResearchRoutes];
    const exactRewardSources = new Set(routesBeforeMaintainer.map((route) => `${route.rewardItemId}\u0000${route.sourceId}`));
    const sourceLabelsByReward = new Set(routesBeforeMaintainer.flatMap((route) => {
        const label = SOURCE_INDEX_BASE[route.sourceId as keyof typeof SOURCE_INDEX_BASE]?.label;
        return label ? [`${route.rewardItemId}\u0000${label.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()}`] : [];
    }));
    const maintainerRoutes = buildMaintainerSourceRoutes(
        MANUAL_ACQUISITION_BY_CATALOG_ID,
        SOURCE_INDEX_BASE,
        effectiveCatalog.recordsById,
    );
    const uniqueMaintainerRoutes = maintainerRoutes.filter((route) => {
        if (exactRewardSources.has(`${route.rewardItemId}\u0000${route.sourceId}`)) return false;
        const label = SOURCE_INDEX_BASE[route.sourceId as keyof typeof SOURCE_INDEX_BASE]?.label;
        const labelKey = label
            ? `${route.rewardItemId}\u0000${label.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()}`
            : "";
        return !labelKey || !sourceLabelsByReward.has(labelKey);
    });
    const curatedVendorResult = buildCuratedSyndicateVendorRoutes(aliasIndex, SOURCE_INDEX_BASE);
    const existingRoutePairs = new Set([...routesBeforeMaintainer, ...uniqueMaintainerRoutes]
        .map((route) => `${route.rewardItemId}\u0000${route.sourceId}`));
    const uniqueCuratedVendorRoutes = curatedVendorResult.routes.filter((route) =>
        !existingRoutePairs.has(`${route.rewardItemId}\u0000${route.sourceId}`)
        // The Cavalero and Nightcap listings supply rank and cost details absent from
        // generic or manual vendor rows. Reconcile those scoped records as well.
        || route.evidence.some((e) => e.dataset === "Warframe Wiki: Cavalero" || e.dataset === "Warframe Wiki: Nightcap"));
    const uniqueMarketBlueprintRoutes = buildCuratedMarketBlueprintRoutes(effectiveCatalog.recordsById)
        .filter((route) => !existingRoutePairs.has(`${route.rewardItemId}\u0000${route.sourceId}`));
    const resourceRows: unknown = JSON.parse(await readFile(path.join(ROOT, "external/warframe-items/raw/Resources.json"), "utf8"));
    const miningRoutes = buildOpenWorldMiningRoutes(resourceRows, effectiveCatalog.recordsById)
        .filter((route) => !existingRoutePairs.has(`${route.rewardItemId}\u0000${route.sourceId}`));
    if (existingRoutePairs.has(NITAIN_ID + "\u0000data:nightwave/cred-offerings"))
        throw new Error("Nitain Nightwave offering changed; reconcile the existing listing.");
    const reconciliation = reconcileSemanticRouteDuplicates([
        ...routesBeforeMaintainer.map(correctResourceMarketPurchase).filter((route) => !(route.rewardItemId === "items:/Lotus/Types/Items/Deimos/EntratiFragmentRareA"
            && route.sourceId === "data:tokens/deimos/grandmother")),
        ...uniqueMaintainerRoutes,
        ...uniqueCuratedVendorRoutes,
        buildNitainCredOffering(effectiveCatalog.recordsById),
        buildCipherResearchRoute(await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), effectiveCatalog.recordsById),
        ...buildClanRestoreResearchRoutes(await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), effectiveCatalog.recordsById),
        ...uniqueMarketBlueprintRoutes,
        ...buildCuratedGrendelRoutes(effectiveCatalog.recordsById),
        ...miningRoutes,
        ...buildEarthPlantGathering(resourceRows, effectiveCatalog.recordsById, SOURCE_INDEX_BASE),
        ...buildRegionalPlantGathering(resourceRows, effectiveCatalog.recordsById, SOURCE_INDEX_BASE),
        ...buildCetusFishCatchRoutes(effectiveCatalog.recordsById),
        ...buildFortunaFishCatchRoutes(effectiveCatalog.recordsById),
        ...buildFishProcessingRoutes(effectiveCatalog.recordsById),
        ...buildPlanetaryResourceRoutes(effectiveCatalog.recordsById, SOURCE_INDEX_BASE),
        ...buildZarimanAndDeimosResourceRoutes(effectiveCatalog.recordsById),
        ...buildDeimosSurfaceResourceRoutes(effectiveCatalog.recordsById),
        ...buildEntratiTokenExchangeRoutes(effectiveCatalog.recordsById),
        ...buildSpecialWarframeRoutes(effectiveCatalog.recordsById),
        ...buildJadeExchangeRoutes(effectiveCatalog.recordsById),
        buildJadeQuestRoute(effectiveCatalog.recordsById),
        ...buildJadeWeaponExchanges(effectiveCatalog.recordsById),
        ...buildConstellationTalentRoutes(effectiveCatalog.recordsById),
        ...buildHighImpactResourceRoutes(effectiveCatalog.recordsById),
        ...buildPriorityResourceRoutes(effectiveCatalog.recordsById),
        ...buildMilestone4AcquisitionRoutes(effectiveCatalog.recordsById),
        ...buildMilestone4IngredientRoutes(effectiveCatalog.recordsById),
        ...buildCatulastAyaRoutes(effectiveCatalog.recordsById),
        ...buildPeritaThumperRoutes(effectiveCatalog.recordsById),
        ...buildSalvageContainerRoutes(officialRows, officialSnapshot.sha256, effectiveCatalog.recordsById, SOURCE_INDEX_BASE),
        ...buildSalvageExtractorRoutes(effectiveCatalog.recordsById),
        ...buildJunctionResourceTaskRoutes(effectiveCatalog.recordsById),
        ...buildNanoSporesExtractorRoutes(effectiveCatalog.recordsById),
        ...buildCommonResourceExtractorRoutes(effectiveCatalog.recordsById),
        ...buildRegionalResourceExtractorRoutes(effectiveCatalog.recordsById),
        ...buildRareResourceExtractorRoutes(effectiveCatalog.recordsById),
        ...buildRetiredRelicOpeningRoutes(JSON.parse(await readFile(path.join(ROOT, "external/warframe-items/raw/Relics.json"), "utf8")), effectiveCatalog.recordsById),
    ]);
    const prerequisiteRecords: Record<string, unknown> = {};
    for (const route of reconciliation.acquisitionRoutes) {
        route.prerequisites.forEach((prerequisite, order) => {
            prerequisiteRecords[`${route.id}#${order}`] = { routeId: route.id, order, ...prerequisite };
        });
    }
    const aliasRecords = Object.fromEntries(reconciliation.acquisitionRoutes.map((route) => [
        `${route.id}#rewardAlias`,
        { routeId: route.id, ...route.rewardAlias },
    ]));
    const sourcePrerequisiteOverrideResult = applyFarmingPlannerOverrides({
        source: SOURCE_INDEX_BASE,
        prerequisite: prerequisiteRecords,
        alias: aliasRecords,
    }, overrideSet, { onlyEntities: ["source", "prerequisite", "alias"] });
    const effectiveSourceIndex = sourcePrerequisiteOverrideResult.collections.source as typeof SOURCE_INDEX_BASE;
    const prerequisitesByRoute = new Map<string, Array<{ order: number; value: Record<string, unknown> }>>();
    for (const value of Object.values(sourcePrerequisiteOverrideResult.collections.prerequisite ?? {})) {
        if (!value || typeof value !== "object" || Array.isArray(value)) continue;
        const record = value as Record<string, unknown>;
        if (typeof record.routeId !== "string" || typeof record.order !== "number") continue;
        const rows = prerequisitesByRoute.get(record.routeId) ?? [];
        rows.push({ order: record.order, value: record });
        prerequisitesByRoute.set(record.routeId, rows);
    }
    const routesWithPrerequisiteOverrides = reconciliation.acquisitionRoutes.map((route) => ({
        ...route,
        prerequisites: (prerequisitesByRoute.get(route.id) ?? [])
            .sort((a, b) => a.order - b.order)
            .map(({ value }) => ({ kind: value.kind, id: value.id, ...(value.minimum !== undefined ? { minimum: value.minimum } : {}) })),
    }));
    const aliasesByRoute = new Map<string, Record<string, unknown>>();
    for (const value of Object.values(sourcePrerequisiteOverrideResult.collections.alias ?? {})) {
        if (!value || typeof value !== "object" || Array.isArray(value)) continue;
        const record = value as Record<string, unknown>;
        if (typeof record.routeId !== "string") continue;
        aliasesByRoute.set(record.routeId, record);
    }
    const routesWithAliasOverrides = routesWithPrerequisiteOverrides.map((route) => {
        const alias = aliasesByRoute.get(route.id);
        if (!alias) return { ...route, rewardAlias: undefined };
        return {
            ...route,
            rewardAlias: {
                value: alias.value,
                scope: alias.scope,
                sourceDataset: alias.sourceDataset,
                rationale: alias.rationale,
                evidence: alias.evidence,
            },
        };
    });
    const overrideDiagnostics = [
        ...itemOverrideDiagnostics,
        ...sourcePrerequisiteOverrideResult.diagnostics,
    ];
    const staleOverrides = overrideDiagnostics.filter((entry) => entry.status === "stale");
    if (staleOverrides.length > 0) {
        for (const diagnostic of staleOverrides) {
            console.error(`Stale Farming Planner override ${diagnostic.id}: ${diagnostic.message}`);
        }
        throw new Error(`${staleOverrides.length} Farming Planner override(s) are stale; review the versioned override file before regenerating planner data.`);
    }
    const overriddenRoutes = routesWithAliasOverrides
        .map((route) => AcquisitionRouteSchema.parse(route))
        .sort((a, b) => a.id.localeCompare(b.id));
    const preparedAlecaRoutes = prepareAlecaFrameRoutes(approvedAlecaFrame.acquisitionRoutes, effectiveSourceIndex);
    const unresolvedAlecaRoutes = preparedAlecaRoutes.filter((route) => route.sourceKind === "unknown").length;
    const eligibleAlecaRoutes = approvedAlecaFrame.acquisitionRoutes.filter((route) => !route.context.tableId?.startsWith("relic-location/")
        || (route.context.refinement === "intact" && route.rewardItemId === route.context.baseRelicId));
    const originalUnclassifiedAlecaRoutes = eligibleAlecaRoutes.filter((route) => route.sourceKind === "unknown");
    const preparedAlecaById = new Map(preparedAlecaRoutes.map((route) => [route.id, route]));
    const alecaSourceNormalization = new Map<string, { before: number; resolved: number; remaining: number; resolvedBySourceKind: Record<string, number> }>();
    for (const route of originalUnclassifiedAlecaRoutes) {
        const family = route.context.tableId?.replace(/^json\//, "") ?? "missing source family";
        const report = alecaSourceNormalization.get(family) ?? { before: 0, resolved: 0, remaining: 0, resolvedBySourceKind: {} };
        report.before++;
        const prepared = preparedAlecaById.get(route.id);
        if (prepared && prepared.sourceKind !== "unknown") {
            report.resolved++;
            report.resolvedBySourceKind[prepared.sourceKind] = (report.resolvedBySourceKind[prepared.sourceKind] ?? 0) + 1;
        } else report.remaining++;
        alecaSourceNormalization.set(family, report);
    }
    const wikiCircuit = buildWikiCircuitRoutes(wikiCircuitSnapshot as WikiCircuitSnapshot,
        Object.values(effectiveCatalog.recordsById).map((item) => ({ catalogId: item.id, displayName: item.displayName })));
    console.log(`Wiki Circuit rewards: ${wikiCircuit.routes.length} routes, ${wikiCircuit.unresolved.length} unresolved identities.`);
    const landingCraftRewards = buildLandingCraftRewardIndex(identitiesRecords);
    const linkedModRolls = new Map<string, Set<string>>();
    for (const row of officialRows) if (row.section === "Mod Drops by Source" && row.sourceTableId) {
        const key = row.sourceId + "|" + row.label.normalize("NFKC").trim().toLowerCase();
        const rolls = linkedModRolls.get(key) ?? new Set<string>();
        rolls.add(JSON.stringify([Math.round(row.chance * 10000), row.trigger])); linkedModRolls.set(key, rolls);
    }
    // Enable table separation only for reviewed source families. Extend this list
    // after checking each source's full published and WFCD distributions.
    const reviewedTableSources = new Set(["data:enemymod/syzygy-sniper-ranger", ...reviewedLinkedSources]);
    const linkedEnemyTables = new Set([...linkedModRolls].filter(([key, rolls]) => rolls.size > 1
        && reviewedTableSources.has(key.split("|")[0]!)).map(([key]) => key));
    const productionReconciliation = reconcileProductionAcquisition([
        ...reconcileEternaRelic(reconcileRequiemRelics(reconcileLandingCraftBlueprints([...overriddenRoutes, ...preparedAlecaRoutes.filter((route) => route.sourceKind !== "unknown")], landingCraftRewards),
            effectiveCatalog.recordsById), effectiveCatalog.recordsById), ...wikiCircuit.routes,
        ...buildAdversaryWeaponRoutes(effectiveCatalog.recordsById),
        ...reconcileMissingPlayerAcquisitionRoutes([], effectiveCatalog.recordsById),
    ], { linkedEnemyTables });
    const names = new Map<string, Map<string, typeof effectiveCatalog.recordsById[string]>>();
    for (const record of Object.values(effectiveCatalog.recordsById)) {
        if (!record.isDisplayable || !["items", "mods"].includes(record.source) || record.path.startsWith("/Lotus/StoreItems/") || record.categories.includes("Timed effects")) continue;
        if (isFalseDerivedCatalogAlias(record.id, record.displayName)) continue;
        const name = record.displayName.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
        const paths = names.get(name) ?? new Map();
        if (!paths.has(record.path) || record.source === "mods") paths.set(record.path, record);
        names.set(name, paths);
    }
    const officialCatalogIdMatchesSection = (catalogId: string, section: string) => {
        if (section === "Mod Drops by Source") return catalogId.startsWith("mods:/");
        if (["Blueprint/Item Drops by Source", "Resource Drops by Source", "Additional Item Drops by Source", "Additional Item Drops by Avatar"].includes(section)) {
            return catalogId.startsWith("items:/");
        }
        return true;
    };
    // Persist exact official source-to-name/path joins used to disambiguate mods.
    const namedModCrosswalk = officialRows.flatMap((row, rowIndex) => {
        if (row.section !== "Mod Drops by Source" && row.section !== "Missions" && !row.section.endsWith("Bounty Rewards")) return [];
        const key = row.label.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
        const candidates = [...(names.get(key)?.values() ?? [])].filter((record) => record.id.startsWith("mods:"));
        if (candidates.length < 2 || (row.section !== "Mod Drops by Source" && candidates.length !== (names.get(key)?.size ?? 0))) return [];
        const match = resolveNamedModIdentity(row.label, candidates.map((record) => record.id), namedMods);
        return match ? [{ rowIndex, sourceId: row.sourceId, section: row.section, name: row.label,
            itemId: match.id, evidence: match.evidence, sourceTableId: row.sourceTableId ?? null }] : [];
    });
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/named-mod-identity-crosswalk.v1.auto.jsonl.gz"),
        namedModCrosswalk.map((entry) => JSON.stringify(entry)).join("\n") + "\n", 9);
    const resolveOfficialName = (name: string, row: OfficialRow) => {
        const landingCraft = resolveLandingCraftReward(name, row, landingCraftRewards);
        if (landingCraft && effectiveCatalog.recordsById[landingCraft.id]) return { status: "resolved" as const, ...landingCraft };
        const paths = names.get(name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase());
        const eligiblePaths = [...(paths?.values() ?? [])].filter((record) => officialCatalogIdMatchesSection(record.id, row.section));
        if (eligiblePaths.length === 1) {
            const record = eligiblePaths[0] ?? null;
            if (record) {
                const raw = record.raw as { rawWfcd?: unknown; rawAlecaFrame?: unknown };
                const evidence: SourceEvidence = { source: raw.rawWfcd ? "wfcd" : raw.rawAlecaFrame ? "alecaframe" : "public-export",
                    dataset: "Tenno-Hub canonical catalog", recordPath: record.path, field: "displayName", confidence: "verified" };
                return { status: "resolved" as const, id: record.id, evidence };
            }
        }
        if (eligiblePaths.length > 1) {
            if (eligiblePaths.every((record) => record.id.startsWith("mods:"))) {
                const named = resolveNamedModIdentity(name, eligiblePaths.map((record) => record.id), namedMods);
                if (named) return { status: "resolved" as const, ...named };
            }
            const verified = resolveVerifiedOfficialIdentity(name, row, eligiblePaths.map((record) => record.id));
            if (verified) return { status: "resolved" as const, ...verified };
            return { status: "ambiguous" as const, candidateIds: [...new Set(eligiblePaths.map((record) => record.id))].sort() };
        }

        // Official reward labels sometimes use a verified source alias rather
        // than the catalog's display name. Resolve only a unique exact alias;
        // ambiguous labels remain unassigned for review.
        const alias = resolveExactCatalogAlias(aliasIndex, name,
            (candidate) => officialCatalogIdMatchesSection(candidate.catalogId, row.section));
        if (alias.kind === "resolved") return { status: "resolved" as const, id: alias.candidate.catalogId, evidence: alias.candidate.evidence };
        if (alias.kind === "ambiguous") {
            const verified = resolveVerifiedOfficialIdentity(name, row, alias.candidateIds);
            if (verified) return { status: "resolved" as const, ...verified };
            return { status: "ambiguous" as const, candidateIds: alias.candidateIds };
        }
        return { status: "missing" as const };
    };
    const resolveOfficial = (name: string, row: OfficialRow) => {
        const resolution = resolveOfficialName(name, row);
        return resolution.status === "resolved" ? { id: resolution.id, evidence: resolution.evidence } : null;
    };
    const resolveOfficialIdentity = (name: string, row: OfficialRow) => {
        const resolution = resolveOfficialName(name, row);
        return resolution.status === "resolved"
            ? { status: "resolved" as const, id: resolution.id }
            : resolution.status === "ambiguous"
                ? { status: "ambiguous" as const, candidateIds: resolution.candidateIds }
                : { status: "missing" as const };
    };
    const cannonResources = reconcileCannonBatteryResources(productionReconciliation.routes, effectiveCatalog.recordsById);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/cannon-battery-resource-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256, removed: cannonResources.removed }, null, 2) + "\n");
    const officialCheck = reconcileOfficialDropTables(cannonResources.routes, officialRows, resolveOfficialIdentity,
        (sourceId) => Boolean(effectiveSourceIndex[sourceId]));
    const officialConflicts = new Set(officialCheck.gaps.filter((gap) => gap.reason === "conflicting-official-rows")
        .flatMap((gap) => gap.candidateIds ?? []));
    const verifiedRoutes = applyOfficialDropPatches(cannonResources.routes, officialCheck.patches, officialCheck.verified)
        .map((route) => officialConflicts.has(route.id) ? {
            ...route, chance: { kind: "unknown" as const, reason: "Official rows disagree for this exact context." },
            evidence: [...route.evidence, { source: "official" as const, dataset: "Digital Extremes published drop tables",
                field: "drop chance conflict", sourceUrl: OFFICIAL_DROP_TABLE_URL, confidence: "verified" as const }],
        } : route);
    const unmatchedRowIndexes = new Set(officialCheck.gaps.filter((gap) => gap.rowIndex !== undefined).map((gap) => gap.rowIndex!));
    const officialAdditionReport = buildOfficialRouteAdditionReport(verifiedRoutes, officialRows, resolveOfficial, effectiveSourceIndex, unmatchedRowIndexes);
    const officialAdditions = officialAdditionReport.routes;
    const additionRowIndexes = new Set(officialAdditionReport.coveredRowIndexes);
    const conflictingAdditionRowIndexes = new Set(officialAdditionReport.conflictingRowIndexes);
    const rowsResolvedByAddition = officialAdditionReport.coveredRowIndexes.filter((rowIndex) => unmatchedRowIndexes.has(rowIndex)).length;
    const initialUnresolvedOfficialGaps = officialCheck.gaps
        .filter((gap) => gap.rowIndex === undefined || !additionRowIndexes.has(gap.rowIndex))
        .map((gap) => gap.rowIndex !== undefined && conflictingAdditionRowIndexes.has(gap.rowIndex)
            ? { ...gap, reason: "conflicting-official-rows" } : gap);
    const enemyResourceCrosswalk = reconcileEnemyResourceCrosswalk([...verifiedRoutes, ...officialAdditions], rawFiles["miscItems.json"], rawFiles["resourceByAvatar.json"]);
    const modTableLinks = new Map<string, { sourceId: string; fingerprint: string; sourceTableId: string | null; rows: number }>();
    for (const row of officialRows) {
        if (!row.tableFingerprint || row.suppressedDuplicate) continue;
        const key = JSON.stringify([row.sourceId, row.tableFingerprint]);
        const entry = modTableLinks.get(key) ?? { sourceId: row.sourceId, fingerprint: row.tableFingerprint, sourceTableId: row.sourceTableId ?? null, rows: 0 };
        entry.rows++;
        modTableLinks.set(key, entry);
    }
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/official-mod-table-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            wfcdFingerprint: sha256SourceText(JSON.stringify(rawFiles["enemyModTables.json"])),
            duplicateAliases: OFFICIAL_MOD_TABLE_DUPLICATE_ALIASES,
            tables: [...modTableLinks.values()].sort((a, b) => a.sourceId.localeCompare(b.sourceId) || a.fingerprint.localeCompare(b.fingerprint)) }, null, 2) + "\n");
    console.log("Linked enemy resource views:", enemyResourceCrosswalk.merged, "conflicts:", enemyResourceCrosswalk.conflicts);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/enemy-resource-crosswalk.v1.auto.json"), JSON.stringify(enemyResourceCrosswalk.report, null, 2) + "\n");
    const officialRoutes = enemyResourceCrosswalk.routes;
    const storeRoutes = projectRecipeStoreRoutes(officialRoutes, Object.values(effectiveCatalog.recordsById));
    const relicAcquisitionRoutes = buildOfficialRelicAcquisitionRoutes(officialRows, officialRoutes, effectiveSourceIndex,
        new Set(relicVaultStatus.vaulted), new Set(relicVaultStatus.baro));
    const relicReconciliation = reconcileOfficialRelicLocations(officialRoutes, relicAcquisitionRoutes);
    const coveredRelicKeys = new Set(relicReconciliation.accepted.map(officialRelicRouteKey).filter((key): key is string => key !== null));
    const profitTakerRows = profitTakerPhase3Rows(officialRows, effectiveCatalog.recordsById);
    const voidSurplus = buildVoidSurplusReport(officialRows, effectiveCatalog.recordsById);
    const netracellLanthorn = buildNetracellLanthorn(officialRows, effectiveCatalog.recordsById, effectiveSourceIndex);
    const regionalBossReport = buildRegionalBossResourceRoutes(officialRows, effectiveCatalog.recordsById);
    const narmerReport = buildNarmerBountyRoutes(officialRows);
    if (narmerReport.routes.length !== 48) throw new Error("Narmer bounty table changed. Review both source tables before replacing routes.");
    const currencyReport = buildOfficialCurrencyRewards(officialRows, effectiveSourceIndex);
    const currencyBuckets = Array.from({ length: CURRENCY_REWARD_BUCKET_COUNT }, () => ({} as Record<string, CurrencyReward[]>));
    for (const reward of currencyReport.rewards) {
        const bucket = currencyBuckets[currencyRewardBucket(reward.sourceId)]!;
        (bucket[reward.sourceId] ??= []).push(reward);
    }
    for (const [index, bucket] of currencyBuckets.entries()) {
        await writeGzipIfChanged(path.join(ROOT, "public", currencyRewardBucketPath(index)), JSON.stringify(bucket));
    }
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/official-currency-rewards.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, sourceSha256: officialSnapshot.sha256, coveredRows: currencyReport.coveredRowIndexes.size,
            withheldRows: currencyReport.withheld, rewards: currencyReport.rewards.length,
            withheldDetails: currencyReport.withheldDetails }, null, 2) + "\n");
    const narmerOriginalIds = new Set(officialRoutes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/NarmerBountyResource" && narmerReport.routes.some(replacement => replacement.sourceId === r.sourceId)).map(r => r.id));
    const unresolvedOfficialGaps = initialUnresolvedOfficialGaps.filter((gap) => {
        if (gap.rowIndex === undefined) return !(gap.reason === "conflicting-official-rows"
            && gap.candidateIds?.length && gap.candidateIds.every(id => narmerOriginalIds.has(id)));
        if (profitTakerRows.has(gap.rowIndex) || voidSurplus.coveredRowIndexes.has(gap.rowIndex) || gap.rowIndex === netracellLanthorn.coveredRowIndex || narmerReport.coveredRowIndexes.has(gap.rowIndex) || regionalBossReport.coveredRowIndexes.has(gap.rowIndex) || currencyReport.coveredRowIndexes.has(gap.rowIndex)) return false;
        return gap.row.section !== "Missions" || !coveredRelicKeys.has(officialRelicRowKey(gap.row));
    });
    const rowsResolvedByCurrencies = initialUnresolvedOfficialGaps.filter(gap => gap.rowIndex !== undefined
        && currencyReport.coveredRowIndexes.has(gap.rowIndex)).length;
    const rowsResolvedByRegionalBosses = initialUnresolvedOfficialGaps.filter(gap => gap.rowIndex !== undefined
        && regionalBossReport.coveredRowIndexes.has(gap.rowIndex)).length;
    const rowsResolvedByNarmer = initialUnresolvedOfficialGaps.filter(gap => gap.rowIndex !== undefined
        && narmerReport.coveredRowIndexes.has(gap.rowIndex)).length;
    const rowsResolvedByRelics = initialUnresolvedOfficialGaps.filter(gap => gap.rowIndex !== undefined
        && gap.row.section === "Missions" && coveredRelicKeys.has(officialRelicRowKey(gap.row))).length;
    const unresolvedOfficialGapCounts = unresolvedOfficialGaps.reduce<Record<string, number>>((counts, gap) => {
        counts[gap.reason] = (counts[gap.reason] ?? 0) + 1;
        return counts;
    }, {});
    const finalReconciliation = reconcileProductionAcquisition([...relicReconciliation.routes, ...storeRoutes, ...relicReconciliation.additions], { preserveCacheBundles: true, linkedEnemyTables });
    const resourceCaches = reconcileResourceCacheFamilies(finalReconciliation.routes, officialSnapshot.rows, officialSnapshot.sha256,
        JSON.parse(await readFile(path.join(ROOT, "external/warframe-items/raw/Node.json"), "utf8")));
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/resource-cache-families-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            previous: resourceCaches.previous.sort((a,b) => a.id.localeCompare(b.id)) }), 9);
    const additionalCaches = reconcileResourceCacheFamilies(resourceCaches.routes, officialSnapshot.rows, officialSnapshot.sha256,
        JSON.parse(await readFile(path.join(ROOT, "external/warframe-items/raw/Node.json"), "utf8")), ADDITIONAL_RESOURCE_CACHE_FAMILIES);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/additional-resource-cache-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            previous: additionalCaches.previous.sort((a,b) => a.id.localeCompare(b.id)) }), 9);
    const rareCaches = reconcileRareResourceCaches(additionalCaches.routes, officialSnapshot.rows, officialSnapshot.sha256,
        JSON.parse(await readFile(path.join(ROOT, "external/warframe-items/raw/Node.json"), "utf8")));
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/rare-resource-cache-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            previous: rareCaches.previous.sort((a,b) => a.id.localeCompare(b.id)), removed: rareCaches.removed.sort((a,b) => a.previousId.localeCompare(b.previousId)) }), 9);
    const orokinCellCaches = reconcileOrokinCellCaches(rareCaches.routes, officialSnapshot.rows, officialSnapshot.sha256,
        JSON.parse(await readFile(path.join(ROOT, "external/warframe-items/raw/Node.json"), "utf8")));
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/orokin-cell-cache-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            previous: orokinCellCaches.previous.sort((a,b) => a.id.localeCompare(b.id)) }), 9);
    const railjackCaches = reconcileRailjackPointOfInterestCaches(orokinCellCaches.routes, officialSnapshot.rows, officialSnapshot.sha256);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/railjack-poi-cache-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            previous: railjackCaches.previous.sort((a,b) => a.id.localeCompare(b.id)) }), 9);
    const finalRouteOverrides = applyFarmingPlannerOverrides({
        route: Object.fromEntries(reconcileVoidTraces(reconcileSteelEssence(railjackCaches.routes, effectiveCatalog.recordsById), effectiveCatalog.recordsById, officialSnapshot.rows).map((route) => [route.id, route])),
    }, overrideSet, { onlyEntities: ["route"] });
    const staleRoutes = finalRouteOverrides.diagnostics.filter((entry) => entry.status === "stale");
    if (staleRoutes.length) throw new Error(`Stale route overrides: ${staleRoutes.map((entry) => `${entry.id}: ${entry.message}`).join("; ")}`);
    if (!hasVerifiedFormaStoreAlias(effectiveCatalog.recordsById)) throw new Error("Forma store identity changed; review the alias.");
    validateTauSpecimenSource(JSON.parse(await readFile(path.join(ROOT, "external/warframe-items/raw/Misc.json"), "utf8")));
    const catalogIdentityAliases = buildCatalogAcquisitionAliases(effectiveCatalog.recordsById);
    const preCanonicalRoutes = Object.values(finalRouteOverrides.collections.route ?? {})
        .map((route) => AcquisitionRouteSchema.parse(route));
    const canonicalRoutes = canonicalizeAcquisitionRewards(preCanonicalRoutes, catalogIdentityAliases);
    const sentinelAliases = buildSentinelMarketAliases(effectiveCatalog.recordsById);
    Object.assign(catalogIdentityAliases, sentinelAliases);
    const bySemanticKey = new Map<string, typeof canonicalRoutes>();
    for (const route of canonicalRoutes) {
        const key = routeSemanticMatchKey(route);
        const group = bySemanticKey.get(key) ?? [];
        group.push(route); bySemanticKey.set(key, group);
    }
    const uniqueRoutes = [...bySemanticKey.values()].flatMap(group => group.length === 1
        ? group : reconcileSemanticRouteDuplicates(group).acquisitionRoutes);
    const blueprintAliasIds = new Set(OROKIN_BLUEPRINT_STORE_ALIASES.map(s => s.alias));
    const originalBlueprintRoutes = new Map(preCanonicalRoutes.filter(r => blueprintAliasIds.has(r.rewardItemId)).map(r => [r.id, r]));
    const blueprintProjectionCrosswalk = [...bySemanticKey.values()].filter(group => group.length > 1).flatMap(group => {
        const target = [...group].sort((a, b) => a.id.localeCompare(b.id))[0]!;
        return group.flatMap(route => {
            const original = originalBlueprintRoutes.get(route.id);
            return original && route.id !== target.id ? [{ removedRouteId: route.id, originalItemId: original.rewardItemId,
                canonicalItemId: route.rewardItemId, targetRouteId: target.id, fingerprint: researchFingerprint(original),
                evidence: original.evidence, reason: "StoreItems blueprint projection shares the exact canonical recipe and source context" }] : [];
        });
    }).sort((a, b) => a.removedRouteId.localeCompare(b.removedRouteId, "en"));
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/orokin-blueprint-projection-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, entries: blueprintProjectionCrosswalk }), 9);
    const bossCells = reconcileBossDirectCellViews(uniqueRoutes, regionalBossReport.routes);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/official-boss-cell-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, sourceSha256: officialSnapshot.sha256, entries: bossCells.crosswalk }, null, 2) + "\n");
    const conclaveCrosswalk: ConclaveCrosswalkEntry[] = [];
    const reconciledRoutes = preserveCorrectedMissionRouteIds(reconcileNarmerBountyRoutes(reconcileConstellationMissionRoutes(consolidateConclaveResourceTables(reconcileConclaveResourceRewards(reconcileLandingCraftContainerRoutes([...bossCells.routes, ...regionalBossReport.routes, ...buildRegionalEnemyResourceRoutes(officialSnapshot.rows, effectiveCatalog.recordsById, SOURCE_INDEX_BASE, officialSnapshot.sha256)])), officialRows, entry => conclaveCrosswalk.push(entry))), narmerReport.routes))
        .sort((a, b) => a.id.localeCompare(b.id));
    const relicBytes = await readFile(path.join(ROOT, "external/warframe-items/raw/Relics.json"));
    const nitain = reconcileNitainSources(reconciledRoutes, officialSnapshot.rows, officialSnapshot.sha256, effectiveCatalog.recordsById);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/nitain-enemy-crosswalk.v1.auto.json"),
        JSON.stringify(nitain.report, null, 2) + "\n");
    const nitainMissions = reconcileNitainMissionSources(nitain.routes, officialSnapshot.rows, officialSnapshot.sha256);
    const legacyRelics = reconcileLegacyRelicViews(nitainMissions.routes, relicBytes, effectiveCatalog.recordsById);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/legacy-relic-crosswalk.v1.auto.json"),
        JSON.stringify(legacyRelics.report, null, 2) + "\n");
    const g12 = reconcileLithG12Views(legacyRelics.routes, relicBytes, effectiveCatalog.recordsById);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/lith-g12-crosswalk.v1.auto.json"),
        JSON.stringify(g12.report, null, 2) + "\n");
    const formaRoutes = reconcileMesoD1Forma(g12.routes, officialSnapshot.rows, officialSnapshot.sha256);
    const relicFacts = reconcileRelicOpeningFacts(formaRoutes, relicBytes);
    const formaActivityRoutes = reconcileFormaActivities(reconcileFormaContainers(reconcileOperationalSupply(reconcileFormaMarket(relicFacts.routes)), officialSnapshot.rows, officialSnapshot.sha256), officialSnapshot.rows, officialSnapshot.sha256);
    const marketBlueprintRoutes = reconcileMarketBlueprints(
        [...formaActivityRoutes, ...buildFormaProgressionRewards(formaActivityRoutes, effectiveCatalog.recordsById)],
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), effectiveCatalog.recordsById);
    const wfcdSync = JSON.parse((await readFile(path.join(ROOT, "external/warframe-items/raw/.last-sync.json"))).toString("utf8")) as { sourceCommitSha: string };
    const platinumMarket = reconcilePlatinumMarket(marketBlueprintRoutes, await readFile(path.join(ROOT, "external/warframe-items/raw/All.json")), wfcdSync.sourceCommitSha);
    const wikiMarketRoutes = reconcileWikiMarketEvidence(platinumMarket.routes, effectiveCatalog.recordsById, sentinelAliases,
        await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/wiki-market-evidence.v1.json")));
    const beforeBountySummaries = removeCircularRelicMissionInputs(reconcileResearchDante(reconcileOmniFormaSources(addOmniFormaBundle(wikiMarketRoutes), officialSnapshot.rows, officialSnapshot.sha256), officialSnapshot.rows, officialSnapshot.sha256, effectiveCatalog.recordsById));
    const bountyCrosswalk: BountySummaryCrosswalk[] = [];
    const laboratoryResources = reconcileLaboratoryResources(beforeBountySummaries, effectiveCatalog.recordsById, effectiveSourceIndex);
    const afterBountySummaries = reconcileBountySummaries(laboratoryResources, officialRows, entry => bountyCrosswalk.push(entry));
    const excludedConclave: UnsupportedConclaveResource[] = [];
    const supportedConclave = reconcileUnsupportedConclaveResources(afterBountySummaries, officialSnapshot.rows, entry => excludedConclave.push(entry));
    let basePublishableRoutes = annotateRefreshedModTables(reconcileConclaveVariantResourceSlots(supportedConclave, officialSnapshot.rows), triggerRefresh.sources, triggerRefresh.sourceSha256, triggerRefresh.rows);
    const cannonBatteryProjections: Array<Parameters<NonNullable<Parameters<typeof removeCannonBatteryDuplicateProjections>[1]>>[0]> = [];
    basePublishableRoutes = removeCannonBatteryDuplicateProjections(basePublishableRoutes, entry => cannonBatteryProjections.push(entry));
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/cannon-battery-projection-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            aliases: OFFICIAL_MOD_TABLE_DUPLICATE_ALIASES, removed: cannonBatteryProjections }, null, 2) + "\n");
    basePublishableRoutes = basePublishableRoutes.filter(
        r => !(r.sourceId === netracellLanthorn.route.sourceId && r.rewardItemId === netracellLanthorn.route.rewardItemId),
    );
    basePublishableRoutes.push(netracellLanthorn.route);
    const orphix = reconcileOrphix(basePublishableRoutes, officialRows);
    basePublishableRoutes = orphix.routes;
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/orphix-venom-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, removed: orphix.removed }), 9);
    basePublishableRoutes = reconcileGhoulWeaponDrops(basePublishableRoutes, officialRows);
    basePublishableRoutes = reconcileGalleon(basePublishableRoutes, officialRows, effectiveCatalog.recordsById);
    basePublishableRoutes = reconcileVoidSurplus(basePublishableRoutes, officialRows, effectiveCatalog.recordsById);
    const profitTakerProjections: ProfitTakerProjection[] = [];
    basePublishableRoutes = reconcileProfitTakerPhase3(basePublishableRoutes, officialRows, effectiveCatalog.recordsById,
        entry => profitTakerProjections.push(entry));
    const otherHeistProjections: HeistProjection[] = [];
    basePublishableRoutes = reconcileProfitTakerPhases124(basePublishableRoutes, officialRows, entry => otherHeistProjections.push(entry));
    const cellViews = reconcileOrokinCellEnemyViews(basePublishableRoutes, officialSnapshot.rows);
    const fixedCells = reconcileFixedOrokinCellSources(cellViews.routes, officialSnapshot.rows);
    const questCells = reconcileQuestBossCellSources([...fixedCells.routes, ...buildAmbulasRegionalResources(officialSnapshot.rows, effectiveCatalog.recordsById)], officialSnapshot.rows);
    const questResources = buildQuestBossRegionalResources(questCells, officialSnapshot.rows, effectiveCatalog.recordsById);
    const raptorRoutes = reconcileRaptorSensorSources([...questCells, ...questResources, ...buildRaptorRegionalResources(officialSnapshot.rows, effectiveCatalog.recordsById)], officialSnapshot.rows);
    const enemyQuantities = fillOfficialEnemyModQuantities(raptorRoutes, officialSnapshot.rows,
        effectiveCatalog.recordsById, officialSnapshot.sha256);
    const reviewedItems = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/research-reviews.v1.json"), "utf8")) as { reviews: Array<{ itemId: string; routeIds?: string[]; scope?: string }> };
    const existingCertifications = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/item-certifications.v1.json"), "utf8")) as { items: Array<{ itemId: string; scope?: string }> };
    const coveredItems = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/item-source-coverage.v1.json"), "utf8")) as { items: Array<{ itemId: string }> };
    const milestone4BScopes = new Set(["syndicate-vendor-offering", "clan-lab-research", "three-source-certified-route", "reaudit-v2-verified-route"]);
    const protectedItems = protectedQuantityItems(
        reviewedItems.reviews.filter(r => !milestone4BScopes.has(r.scope ?? "") && !MILESTONE5_REVIEW_SCOPES[r.scope ?? ""]
            && r.scope !== MILESTONE6_REVIEW_SCOPE),
        coveredItems.items,
    );
    const preMilestone5CertifiedItems = new Set(
        existingCertifications.items
            .filter(item => item.scope !== MILESTONE5_CERT_SCOPE && item.scope !== MILESTONE6_REVIEW_SCOPE)
            .map(item => item.itemId),
    );
    const preFilledBatchQuantities = enemyQuantities.map((r) => {
        if (protectedItems.has(r.rewardItemId)) return r;
        if (
            r.quantityMin === null
            && r.quantityMax === null
            && r.sourceId.startsWith("data:node/dark-refractory-deimos/")
            && /^items:\/Lotus\/Types\/Gameplay\/Tau\/Resources\/TwelveBossResource(?:Dactolyst|Hunhullus|Primes)Item$/.test(r.rewardItemId)
        ) {
            return { ...r, quantityMin: 10, quantityMax: 10 };
        }
        return r;
    });
    const itemQuantities = fillOfficialItemQuantities(
        fillOfficialMissionModQuantities(preFilledBatchQuantities, officialSnapshot.rows, effectiveCatalog.recordsById, officialSnapshot.sha256),
        officialSnapshot.rows, effectiveCatalog.recordsById, officialSnapshot.sha256, protectedItems);
    const arcaneQuantities = fillOfficialArcaneQuantities(itemQuantities, officialSnapshot.rows, effectiveCatalog.recordsById, officialSnapshot.sha256, protectedItems);
    const vaultRelics = reconcileIsolationVaultRelicSummaries(arcaneQuantities, officialSnapshot.rows,
        JSON.parse(relicBytes.toString("utf8")), protectedItems);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/isolation-vault-relic-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            relicDefinitionsSha256: sha256SourceText(relicBytes.toString("utf8")),
            officialSource: "https://www.warframe.com/droptables", entries: vaultRelics.entries }), 9);
    const vaultedLocations = reconcileVaultedRelicLocations(vaultRelics.routes, officialSnapshot.rows,
        JSON.parse(relicBytes.toString("utf8")), relicVaultStatus, protectedItems);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/vaulted-relic-location-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256, vaultSnapshotSha256: relicVaultStatus.sha256,
            relicDefinitionsSha256: sha256SourceText(relicBytes.toString("utf8")), vaultSource: relicVaultStatus.source,
            officialSource: "https://www.warframe.com/droptables", entries: vaultedLocations.entries }), 9);
    const landingDrops = reconcileLandingCraftDrops(vaultedLocations.routes, officialSnapshot.rows,
        new Set(reviewedItems.reviews.filter(r => r.scope !== "landing-craft-drop").flatMap(r => r.routeIds ?? [])));
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/landing-craft-drop-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            reviews: buildLandingCraftDropReviews(landingDrops.routes) }), 9);
    const factionOffersBytes = await readFile(path.join(ROOT, "external/warframe-drop-data/raw/syndicates.json"));
    const factionModsBytes = await readFile(path.join(ROOT, "external/warframe-items/raw/Mods.json"));
    const dropSync = JSON.parse(await readFile(path.join(ROOT, "external/warframe-drop-data/raw/.last-sync.json"), "utf8")) as { sourceCommitSha: string };
    // These certified reviews depend on the faction enrichment below. Reapply it after refresh.
    const relayCertifiedIds = new Set(
        reviewedItems.reviews
            .filter(r => ["relay-warframe-augment", "relay-weapon-augment", "relay-faction-restore", "relay-initial-sigil"].includes(r.scope ?? ""))
            .map(r => r.itemId),
    );
    const augmentIds = new Set(normalCircuitAugmentIdentities(effectiveCatalog.recordsById).map(r => r.itemId));
    const factionProtectedItems = new Set([...protectedItems].filter(id => !augmentIds.has(id) && !relayCertifiedIds.has(id)));
    const factionOffers = reconcileFactionAugmentOffers(landingDrops.routes, JSON.parse(factionOffersBytes.toString("utf8")),
        JSON.parse(factionModsBytes.toString("utf8")), factionProtectedItems, dropSync.sourceCommitSha, wfcdSync.sourceCommitSha);
    const factionWeaponOffers = reconcileFactionWeaponAugments(factionOffers, JSON.parse(factionOffersBytes.toString("utf8")),
        JSON.parse(factionModsBytes.toString("utf8")), factionProtectedItems, dropSync.sourceCommitSha, wfcdSync.sourceCommitSha);
    const restoreRecipeBytes = await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json"));
    const restoreRecipeSha = sha256SourceText(restoreRecipeBytes.toString("utf8"));
    const factionRestoreOffers = reconcileFactionRestoreBlueprints(factionWeaponOffers, JSON.parse(factionOffersBytes.toString("utf8")),
        JSON.parse(restoreRecipeBytes.toString("utf8")), factionProtectedItems, dropSync.sourceCommitSha, restoreRecipeSha);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/clan-restore-blueprint-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, recipesSha256: restoreRecipeSha, reviews: buildClanRestoreReviews(factionRestoreOffers) }), 9);
    const sigilItemsBytes = await readFile(path.join(ROOT, "external/warframe-items/raw/All.json"));
    const factionSigils = reconcileFactionSigils(factionRestoreOffers, JSON.parse(factionOffersBytes.toString("utf8")),
        JSON.parse(sigilItemsBytes.toString("utf8")), factionProtectedItems, dropSync.sourceCommitSha, wfcdSync.sourceCommitSha);
    const mergedFactionSyandanas = mergeFactionSyandanaProjections(factionSigils);
    const factionCosmetics = reconcileFactionCosmetics(mergedFactionSyandanas, JSON.parse(factionOffersBytes.toString("utf8")),
        JSON.parse(sigilItemsBytes.toString("utf8")), factionProtectedItems, dropSync.sourceCommitSha, wfcdSync.sourceCommitSha);
    const initialSigils = reconcileInitialFactionSigils(factionCosmetics, JSON.parse(factionOffersBytes.toString("utf8")),
        JSON.parse(sigilItemsBytes.toString("utf8")), factionProtectedItems, dropSync.sourceCommitSha, wfcdSync.sourceCommitSha);
    const factionSpecters = reconcileFactionSpecters(initialSigils.routes, JSON.parse(factionOffersBytes.toString("utf8")),
        JSON.parse(restoreRecipeBytes.toString("utf8")), protectedItems, dropSync.sourceCommitSha, restoreRecipeSha);
    const syndicatePackAya = buildSyndicatePackAya(JSON.parse(factionOffersBytes.toString("utf8")),
        JSON.parse(sigilItemsBytes.toString("utf8")), dropSync.sourceCommitSha, wfcdSync.sourceCommitSha);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/syndicate-pack-aya-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, dropCommit: dropSync.sourceCommitSha, itemCommit: wfcdSync.sourceCommitSha,
            dropsSha256: sha256SourceText(factionOffersBytes.toString("utf8")), itemsSha256: sha256SourceText(sigilItemsBytes.toString("utf8")),
            reviews: buildSyndicatePackAyaReviews(syndicatePackAya),
            poolResearch: buildSyndicatePackPoolResearch(JSON.parse(factionOffersBytes.toString("utf8"))) }), 9);
    const arcaneProjections = reconcileOfficialArcaneProjections(
        [...factionSpecters, ...syndicatePackAya, ...buildRelicRefinementRoutes(relicBytes, effectiveCatalog.recordsById)],
        officialSnapshot.rows, effectiveCatalog.recordsById, protectedItems);
    const icebind = reconcileIcebind(applyHallowedFlameAccess(arcaneProjections.routes), officialRows, effectiveCatalog.recordsById);
    const kullervo = reconcileKullervoBane(icebind.routes, officialRows);
    const beforeRamsled = reconcileTauSpecimen(reconcileScuttler(reconcileFergolyte(reconcileEterna(reconcileIdentifiedModRewards(reconcileSortie(reconcileAbyssalVainthorn(kullervo.routes, officialRows), officialRows), officialRows), officialRows), officialRows), officialRows));
    const exactTicor = reconcileScopedTicorPlate(beforeRamsled, officialSnapshot.rows, officialSnapshot.sha256, rawFiles["resourceByAvatar.json"]);
    const ramsled = reconcileCorpusRamsled(exactTicor);
    const thumperResources = reconcileThumperResourceTables(ramsled.routes);
    if (officialSnapshot.sha256 !== PERITA_OFFICIAL_SHA256) throw new Error("Review Perita projections after official table refresh.");
    const linked = reconcileLinkedEnemyMods(thumperResources.routes, officialRows);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/linked-enemy-mod-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256, entries: linked.removed }), 9);
    const syzygy = reconcileSyzygyTables(linked.routes, officialRows);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/syzygy-mod-table-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256, entries: syzygy.removed }, null, 2) + "\n");
    const fury = reconcileHydrolystFury(syzygy.routes, officialSnapshot.rows);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/hydrolyst-fury-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256, ...fury.removed }, null, 2) + "\n");
    const jade = reconcileJadeAscension(reconcileJadeWeapons(reconcileBailiffFlow(reconcileVayHekMods(fury.routes, officialSnapshot.rows), officialSnapshot.rows), officialSnapshot.rows), officialSnapshot.rows);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/jade-projection-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256, entries: jade.removed }, null, 2) + "\n");
    const perita = reconcilePeritaProjections(jade.routes, officialSnapshot.rows);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/perita-projection-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256, entries: perita.removed }, null, 2) + "\n");
    const milestone4BFinal = reconcileMilestone4B(perita.routes, {
        recipeBytes: await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")),
        syndicateBytes: await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportSyndicates.json")),
        allItemsBytes: await readFile(path.join(ROOT, "external/warframe-items/raw/All.json")),
        blueprintsDbText: await readFile(path.join(ROOT, "external/wiki/blueprintsDatabase.txt"), "utf8"),
        protectedItems,
        certifiedItems: preMilestone5CertifiedItems,
        catalogItems: new Set(Object.keys(effectiveCatalog.recordsById)),
        sentinelBytes: await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportSentinels.json")),
    });
    const milestone5Routes = reconcileMilestone5Routes(milestone4BFinal.routes, {
        officialRows,
        protectedItems,
        certifiedItems: preMilestone5CertifiedItems,
    });
    const bountyCrosswalkStageIds = new Set(bountyCrosswalk.flatMap((entry) => entry.stageRouteIds));
    const milestone6Routes = reconcileMilestone6Routes(milestone5Routes, officialRows, protectedItems, bountyCrosswalkStageIds);
    const publishableRoutes = [...annotateConflictingTables(reconcileReviewedBossModPools(reconcileDistinctEnemyModTables(milestone6Routes, officialRows), officialSnapshot.rows, officialSnapshot.sha256), officialSnapshot.rows, rawFiles["resourceByAvatar.json"]),
        ...buildWeeklyTrackBoosters(officialRows, effectiveCatalog.recordsById)];
    publishableRoutes.push(...buildJunctionWeaponRewards(effectiveCatalog.recordsById), buildBurstonQuestReward(effectiveCatalog.recordsById));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileCircuitBlueprints(publishableRoutes, officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileCreditBlueprintCertifications(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json"))));
    publishableRoutes.push(...buildDailyTributeWeaponBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")),
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportWeapons.json"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileMarketWarframeBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")),
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportWarframes.json"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileOraxiaBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileKoumeiBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileSiriusOrionBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileTempleBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileUrielBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.push(...buildKahlStockRoutes(effectiveCatalog.recordsById));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileNokkoBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileNarinBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileLavosBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileKullervoBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileGyreBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileFollieBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")),
        await readFile(path.join(ROOT, "external/warframe-drop-data/raw/missionRewards.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileCyteBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileDanteBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileWispBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")),
        await readFile(path.join(ROOT, "external/warframe-drop-data/raw/missionRewards.json"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileVorunaBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileQorvexBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileStyanaxBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileCitrineBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), officialSnapshot.rows, officialSnapshot.sha256));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileDagathBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")),
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportWarframes.json"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileVoxWarframeBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileQuestWarframeBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileTennoLabWarframeBlueprints(publishableRoutes,
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileMacheteBlueprint(publishableRoutes));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileProfitTakerRadiantRewards(publishableRoutes, officialSnapshot.rows,
        JSON.parse(relicBytes.toString("utf8")), JSON.parse(await readFile(path.join(ROOT, "external/warframe-drop-data/raw/solarisBountyRewards.json"), "utf8"))));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileRadiantVoidStormRewards(publishableRoutes, officialSnapshot.rows, JSON.parse(relicBytes.toString("utf8"))));
    publishableRoutes.push(...buildNormalCircuitAugments(publishableRoutes, effectiveCatalog.recordsById));
    const conclave = reconcileConclaveTempest(publishableRoutes);
    publishableRoutes.splice(0, publishableRoutes.length, ...conclave.routes);
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileSalvageExtractors(publishableRoutes));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileSimarisVendorAliases(publishableRoutes, readSimarisVendorAliasCrosswalk()));
    const syandanaResearch = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/syandana-market-wiki-research.v1.json"), "utf8")) as SyandanaMarketResearch;
    const cosmeticExports = JSON.parse(await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportCustoms.json"), "utf8"));
    publishableRoutes.push(...buildSyandanaMarketRoutes(publishableRoutes, effectiveCatalog.recordsById, cosmeticExports, syandanaResearch));
    const tennogenResearch = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/tennogen-syandana-wiki-research.v1.json"), "utf8")) as TennoGenSyandanaResearch;
    publishableRoutes.push(...buildTennoGenSyandanaRoutes(publishableRoutes, effectiveCatalog.recordsById, cosmeticExports, tennogenResearch));
    const seasonalResearch = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/seasonal-syandana-wiki-research.v1.json"), "utf8")) as SeasonalSyandanaResearch;
    publishableRoutes.push(...buildSeasonalSyandanaRoutes(publishableRoutes, effectiveCatalog.recordsById, cosmeticExports, seasonalResearch));
    const expandedResearch = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/syandana-market-expanded-research.v1.json"), "utf8")) as ExpandedSyandanaResearch;
    publishableRoutes.push(...buildExpandedSyandanaRoutes(publishableRoutes, effectiveCatalog.recordsById, cosmeticExports, expandedResearch));
    const expandedTennoGen = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/tennogen-syandana-expanded-research.v1.json"), "utf8")) as TennoGenSyandanaResearch;
    publishableRoutes.push(...buildTennoGenSyandanaRoutes(publishableRoutes, effectiveCatalog.recordsById, cosmeticExports, expandedTennoGen,
        { count: 43, prefix: "route:syandana-tennogen-expanded/" }));
    const solsticeMarket = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/solstice-market-research.v1.json"), "utf8")) as ExpandedSyandanaResearch;
    publishableRoutes.push(...buildExpandedSyandanaRoutes(publishableRoutes, effectiveCatalog.recordsById, cosmeticExports, solsticeMarket,
        { count: 2, prefix: "route:solstice-market/", allowExcluded: true }));
    const deadMarket = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/day-of-dead-market-research.v1.json"), "utf8")) as ExpandedSyandanaResearch;
    publishableRoutes.push(...buildExpandedSyandanaRoutes(publishableRoutes, effectiveCatalog.recordsById, cosmeticExports, deadMarket,
        { count: 4, prefix: "route:day-of-dead-market/", allowExcluded: true }));
    const suparnaResearch = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/suparna-syandana-research.v1.json"), "utf8")) as ExpandedSyandanaResearch;
    publishableRoutes.push(...buildExpandedSyandanaRoutes(publishableRoutes, effectiveCatalog.recordsById, cosmeticExports, suparnaResearch,
        { count: 1, prefix: "route:syandana-suparna/" }));
    const solsticeRewards = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/solstice-reward-research.v1.json"), "utf8")) as SolsticeRewards;
    publishableRoutes.push(...buildSolsticeRewards(publishableRoutes, effectiveCatalog.recordsById, solsticeRewards));
    const seasonalVendors = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/seasonal-vendor-cosmetics.v1.json"), "utf8")) as SeasonalVendorCosmetics;
    publishableRoutes.push(...buildSeasonalVendorCosmetics(publishableRoutes, effectiveCatalog.recordsById, seasonalVendors));
    const primeSyandanaResearch = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/prime-syandana-wiki-research.v1.json"), "utf8")) as PrimeSyandanaResearch;
    publishableRoutes.push(...buildPrimeSyandanaRoutes(publishableRoutes, effectiveCatalog.recordsById, primeSyandanaResearch));
    const railjackEnemyWiki = JSON.parse(await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/railjack-battle-mod-wiki-tables.v1.json"), "utf8")) as RailjackBattleWiki;
    const railjackEnemies = reconcileRailjackBattleEnemyDrops(publishableRoutes, officialSnapshot.rows, railjackEnemyWiki, officialSnapshot.sha256);
    publishableRoutes.splice(0, publishableRoutes.length,
        ...reconcileScopedOrmBasiliskSupportMods(railjackEnemies.routes, officialSnapshot.rows, officialSnapshot.sha256));
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/railjack-battle-enemy-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            previous: railjackEnemies.previous.sort((a,b) => a.id.localeCompare(b.id)) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/conclave-tempest-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, entries: conclave.removed }), 9);
    const coreResourceNodes = JSON.parse(await readFile(path.join(ROOT, "external/warframe-items/raw/Node.json"), "utf8"));
    publishableRoutes.splice(0, publishableRoutes.length,
        ...reconcileCoreResourceFacts(publishableRoutes, officialRows, officialSnapshot.sha256, coreResourceNodes));
    const wave1ExportFiles = [
        "ExportSyndicates.json",
        "ExportRecipes.json",
        "ExportWeapons.json",
        "ExportResources.json",
        "ExportWarframes.json",
        "ExportGear.json",
        "ExportCustoms.json",
        "ExportSentinels.json",
        "ExportUpgrades.json",
    ] as const;
    const wave1ExportData = Object.fromEntries(await Promise.all(wave1ExportFiles.map(async (fileName) => [
        fileName,
        JSON.parse(await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw", fileName), "utf8")) as unknown,
    ])));
    const certifiedItemIds = new Set(existingCertifications.items.map((item) => item.itemId));
    const wave1Reconciliation = reconcileWave1SecondaryRoutes({
        routes: publishableRoutes,
        officialRows,
        officialSha256: officialSnapshot.sha256,
        exportData: wave1ExportData,
        catalogById: effectiveCatalog.recordsById,
        protectedItems: certifiedItemIds,
    });
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileRailjackStorageContainerRoutes(wave1Reconciliation.routes, loadOnlineAcquisitionCorpus()));
    publishableRoutes.splice(0, publishableRoutes.length, ...reconcileWave3And4Obtainability(publishableRoutes, effectiveCatalog.recordsById, certifiedItemIds));
    const exportRegionsBytes = await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRegions.json"));
    publishableRoutes.splice(
        0,
        publishableRoutes.length,
        ...buildJudgementPointsAndMerrowRoutes(publishableRoutes, exportRegionsBytes, officialSnapshot.sha256),
    );
    publishableRoutes.splice(
        0,
        publishableRoutes.length,
        ...reconcileCatalogAcquisitionCoverage({
            routes: publishableRoutes,
            catalog: effectiveCatalog.recordsById,
            sourceIndex: effectiveSourceIndex,
            officialSnapshot,
            certifiedItems: certifiedItemIds,
            baroRelicKeys: relicVaultStatusJson.baro ?? [],
        }),
    );
    const verifiedReauditRoutes = buildVerifiedReauditAcquisitionRoutes({
        existingRoutes: publishableRoutes,
        catalog: effectiveCatalog.recordsById,
        sourceIndex: effectiveSourceIndex,
        certifiedItems: certifiedItemIds,
    });
    publishableRoutes.push(...verifiedReauditRoutes);
    // Exact Fossa, Venus Jackal table enrichment (9fd531ec185b75e7b4f91700eef72478 ONLY).
    // Preserves route ID and all existing evidence while attaching exact node, mode, and Venus unlock
    // so the 20% Jackal table (557274f8...), Terra Jackal, and Circuit Corrupted Jackal remain distinct.
    for (let i = 0; i < publishableRoutes.length; i++) {
        const route = publishableRoutes[i]!;
        if (route.sourceId !== "data:enemymod/jackal" || !route.context.tableId?.endsWith("/9fd531ec185b75e7b4f91700eef72478")) continue;
        const hasVenusGate = route.prerequisites.some((p) => p.id === PR.JUNCTION_VENUS_EARTH);
        const hasJackalWiki = route.evidence.some((e) => e.sourceUrl === "https://wiki.warframe.com/w/Jackal");
        publishableRoutes[i] = {
            ...route,
            context: {
                ...route.context,
                nodeId: "data:node/venus/fossa",
                gameMode: "Assassination",
                locationLabel: "Fossa, Venus · Assassination (Jackal)",
            },
            prerequisitesDisposition: "known",
            prerequisites: hasVenusGate
                ? route.prerequisites
                : [...route.prerequisites, { kind: "node", id: PR.JUNCTION_VENUS_EARTH }],
            evidence: hasJackalWiki
                ? route.evidence
                : [
                    ...route.evidence,
                    {
                        source: "warframe-wiki",
                        dataset: "Warframe Wiki: Jackal",
                        sourceUrl: "https://wiki.warframe.com/w/Jackal",
                        locator: "Jackal#Acquisition",
                        authorityLabel: "Warframe Wiki",
                        confidence: "verified",
                        field: "Fossa, Venus Assassination boss drop table (9fd531ec185b75e7b4f91700eef72478)",
                    },
                ],
        };
    }
    const nokkoRecipeIds = new Set<string>(nokkoBlueprints.map(({ stem }) =>
        `items:/Lotus/Types/Recipes/WarframeRecipes/Nokko${stem}Blueprint`));
    const protectedCertIds = new Set<string>([
        ...CORE_RESOURCE_IDS,
        ...existingCertifications.items
            .filter((item) =>
                item.scope === "relic-opening"
                || item.scope === "bounded-core-resource"
                || (item.scope === "All documented blueprint acquisition methods" && !nokkoRecipeIds.has(item.itemId)))
            .map((item) => item.itemId),
    ]);
    // Enrich existing unknown-cost vendor/baro/nightwave/market routes from primary corpus BEFORE
    // running supplement route generation so deduplication sees their exact costs and never emits duplicates.
    enrichPrimaryVendorAndBaroRouteCosts(
        publishableRoutes,
        effectiveCatalog.recordsById,
        wave1ExportData["ExportRecipes.json"] as Record<string, unknown>,
        protectedCertIds,
    );
    const supplementRoutes = buildVerifiedCatalogSupplementRoutes({
        existingRoutes: publishableRoutes,
        catalogById: effectiveCatalog.recordsById,
        allItemsRaw: JSON.parse(sigilItemsBytes.toString("utf8")) as unknown[],
        exportSyndicatesRaw: wave1ExportData["ExportSyndicates.json"] as Record<string, unknown>,
        exportRecipesRaw: wave1ExportData["ExportRecipes.json"] as Record<string, unknown>,
        officialRows: officialSnapshot.rows,
        officialSha256: officialSnapshot.sha256,
        protectedItemIds: protectedCertIds,
        knownSourceIds: new Set(Object.keys(effectiveSourceIndex)),
    });
    enrichPrimaryVendorAndBaroRouteCosts(
        supplementRoutes,
        effectiveCatalog.recordsById,
        wave1ExportData["ExportRecipes.json"] as Record<string, unknown>,
        protectedCertIds,
    );
    publishableRoutes.push(...supplementRoutes);
    reconcileVerifiedPrimaryPayoutRoutes(publishableRoutes, loadOnlineAcquisitionCorpus());
    publishableRoutes.splice(0, publishableRoutes.length,
        ...reconcileMerrowJudgementPointGates(publishableRoutes, exportRegionsBytes, officialSnapshot.sha256));

    // Keep the printed Variant Team Annihilation table in the forensic crosswalk;
    // it does not establish a separate playable Saturn mission for these resources.
    const conclaveVariantSlotCrosswalkEntries = buildConclaveVariantSlotCrosswalk(publishableRoutes, officialRows);
    const officialConclaveSharedRouteIds = new Set(conclaveCrosswalk.map((entry) => entry.canonicalRouteId));

    const isConclavePvpMissionSource = (route: AcquisitionRoute): boolean =>
        route.sourceId === "data:conclave"
        || route.sourceId === "data:node/saturn/variant-team-annihilation"
        || /^data:node\/(?:saturn|neptune)\/(?:.*annihilation|cephalon-capture|lunaro)/i.test(route.sourceId)
        || (route.sourceKind === "mission" && route.context.gameMode === "Conclave");

    const mergedPublishableRoutes: AcquisitionRoute[] = [];
    for (const rawRoute of publishableRoutes) {
        if (
            isNonPlayableCatalogRecord(rawRoute.rewardItemId)
            || isRecordUnresolvedReleaseHold(rawRoute.rewardItemId)
            || getStandaloneCatalogRedirect(rawRoute.rewardItemId)
        ) continue;
        // Non-mod PvP routes require the independently established shared match payout.
        if (
            isConclavePvpMissionSource(rawRoute)
            && !rawRoute.rewardItemId.startsWith("mods:")
            && !officialConclaveSharedRouteIds.has(rawRoute.id)
        ) {
            continue;
        }
        // Publish-boundary guard: WFCD missionRewards.json accidentally concatenated Recall: Ten-Zero Week 1-5
        // rows (Ayatan Sculptures/Stars, Primary/Secondary Arcane Adapters, Kuva, Rivens) onto
        // Duviri/Endless: Repeated Rewards (Hard). Per official DE PC drop tables, that table contains ONLY
        // 9 Duviri Arcanes, Endo, and Credits Cache (11 x 9.09%).
        if (
            rawRoute.sourceId === "data:node/duviri/endless-repeated-rewards-hard"
            && (rawRoute.rewardItemId.includes("/FusionTreasures/")
                || rawRoute.rewardItemId.includes("ArcaneUnlocker"))
        ) {
            continue;
        }
        const cleanedRoute = normalizeOverframeRouteEvidence(rawRoute);
        // Normalize null credit currencyId when paired with syndicate standing (e.g. Operational Supply Umbra Forma)
        if (
            cleanedRoute.costs.some((c) => c.currencyId === null && typeof c.amount === "number" && c.amount > 0)
            && cleanedRoute.costs.some((c) => c.currencyId?.startsWith("currency:standing/"))
        ) {
            cleanedRoute.costs = cleanedRoute.costs.map((c) =>
                c.currencyId === null && typeof c.amount === "number" && c.amount > 0
                    ? { ...c, currencyId: "currency:credits" }
                    : c,
            );
        }
        // Populate verified batch quantities when explicit DE reward-table prefixes (e.g. "20X Efervon Sample",
        // "150X Entrati Obols", "10X Ren Hypercore") or fixed Simaris pack sizes were left null or 1..1
        if (!protectedCertIds.has(cleanedRoute.rewardItemId)) {
            if (cleanedRoute.quantityMin === null && cleanedRoute.quantityMax === null) {
                const prefixQty = cleanedRoute.rewardAlias.value.match(/^([\d,]+)\s*[xX]\s+/);
                if (prefixQty) {
                    const parsedQty = Number(prefixQty[1]!.replace(/,/g, ""));
                    if (Number.isSafeInteger(parsedQty) && parsedQty >= 1) {
                        cleanedRoute.quantityMin = parsedQty;
                        cleanedRoute.quantityMax = parsedQty;
                    }
                }
            } else if (
                cleanedRoute.quantityMin === 1
                && cleanedRoute.quantityMax === 1
                && cleanedRoute.sourceId === "data:vendor/syndicate/cephalon-simaris"
            ) {
                if (cleanedRoute.rewardItemId === "items:/Lotus/Types/Restoratives/Consumable/LibraryScanner") {
                    cleanedRoute.quantityMin = 25;
                    cleanedRoute.quantityMax = 25;
                } else if (cleanedRoute.rewardItemId === "items:/Lotus/Types/Restoratives/Consumable/HunterTool") {
                    cleanedRoute.quantityMin = 10;
                    cleanedRoute.quantityMax = 10;
                }
            }
        }
        const allEvidence = [cleanedRoute.rewardAlias.evidence, ...cleanedRoute.evidence];
        // ExportRegions establishes node identity and access, not a regional resource payout.
        // Retain inferred rows for review without promoting them into actionable sources.
        if (cleanedRoute.availability === "available" && !allEvidence.some(e => e.confidence === "verified"
            && (e.source === "official" || e.source === "public-export" || e.source === "warframe-wiki" || e.source === "fandom-wiki"))) {
            cleanedRoute.availability = "unknown";
        }
        for (const ev of allEvidence) {
            if (ev.sourceUrl && BANNED_PUBLISHABLE_EVIDENCE_URL_RE.test(ev.sourceUrl)) {
                throw new Error(`Banned evidence URL "${ev.sourceUrl}" entered publishable route ${cleanedRoute.id} (${cleanedRoute.rewardItemId}|${cleanedRoute.sourceId}).`);
            }
        }
        mergedPublishableRoutes.push(cleanedRoute);
    }
    publishableRoutes.splice(0, publishableRoutes.length, ...collapseDuplicateStructuralOffers(mergedPublishableRoutes));
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/faction-augment-offer-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, dropCommit: dropSync.sourceCommitSha, modCommit: wfcdSync.sourceCommitSha,
            dropsSha256: sha256SourceText(factionOffersBytes.toString("utf8")), modsSha256: sha256SourceText(factionModsBytes.toString("utf8")),
            reviews: buildFactionAugmentReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/faction-weapon-augment-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, dropCommit: dropSync.sourceCommitSha, modCommit: wfcdSync.sourceCommitSha,
            dropsSha256: sha256SourceText(factionOffersBytes.toString("utf8")), modsSha256: sha256SourceText(factionModsBytes.toString("utf8")),
            reviews: buildFactionWeaponAugmentReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/faction-restore-blueprint-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, dropCommit: dropSync.sourceCommitSha,
            dropsSha256: sha256SourceText(factionOffersBytes.toString("utf8")), recipesSha256: restoreRecipeSha,
            reviews: buildFactionRestoreReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/faction-sigil-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, dropCommit: dropSync.sourceCommitSha, itemCommit: wfcdSync.sourceCommitSha,
            dropsSha256: sha256SourceText(factionOffersBytes.toString("utf8")), itemsSha256: sha256SourceText(sigilItemsBytes.toString("utf8")),
            reviews: buildFactionSigilReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/faction-cosmetic-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, dropCommit: dropSync.sourceCommitSha, itemCommit: wfcdSync.sourceCommitSha,
            dropsSha256: sha256SourceText(factionOffersBytes.toString("utf8")), itemsSha256: sha256SourceText(sigilItemsBytes.toString("utf8")),
            reviews: buildFactionCosmeticReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/initial-faction-sigil-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, dropCommit: dropSync.sourceCommitSha, itemCommit: wfcdSync.sourceCommitSha,
            dropsSha256: sha256SourceText(factionOffersBytes.toString("utf8")), itemsSha256: sha256SourceText(sigilItemsBytes.toString("utf8")),
            removed: initialSigils.removed, reviews: buildInitialFactionSigilReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/faction-specter-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, dropCommit: dropSync.sourceCommitSha,
            dropsSha256: sha256SourceText(factionOffersBytes.toString("utf8")), recipesSha256: restoreRecipeSha,
            reviews: buildFactionSpecterReviews(publishableRoutes) }), 9);
    const wave1QuarantineLedger = buildAcquisitionQuarantineLedger(wave1Reconciliation.quarantined);
    await writeGzipIfChanged(
        path.join(ROOT, "public/data/acquisition-quarantine.v1.auto.json.gz"),
        JSON.stringify(wave1QuarantineLedger),
    );
    await writeFileAtomically(
        path.join(ROOT, "scripts/data/acquisition-overhaul/quarantined-routes.v1.auto.json"),
        JSON.stringify(wave1QuarantineLedger, null, 2) + "\n",
    );
    const boundedCoreReview = CORE_RESOURCE_IDS.map(itemId => {
        const itemRoutes = publishableRoutes.filter(route => route.rewardItemId === itemId).sort((a, b) => a.id.localeCompare(b.id));
        return { itemId, routeFingerprint: researchFingerprint(itemRoutes), completeRouteCount: itemRoutes.filter(isCompleteCoreRoute).length,
            excludedRouteCount: itemRoutes.filter(route => !isCompleteCoreRoute(route)).length };
    });
    const boundedRelicItemIds = [...new Set(publishableRoutes.filter(route => route.sourceKind === "relic").map(route => route.rewardItemId))]
        .filter(itemId => publishableRoutes.filter(route => route.rewardItemId === itemId).every(route => route.sourceKind === "relic"))
        .sort((a, b) => a.localeCompare(b));
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/bounded-resource-review-ledger.v1.json"), JSON.stringify({
        schemaVersion: 1, core: boundedCoreReview,
        relicOpening: { itemCount: boundedRelicItemIds.length, routeCount: boundedRelicItemIds.reduce((count, itemId) => count + publishableRoutes.filter(route => route.rewardItemId === itemId).length, 0), itemIds: boundedRelicItemIds },
    }, null, 2) + "\n");
    {
        const certsDocPath = path.join(ROOT, "scripts/data/acquisition-overhaul/item-certifications.v1.json");
        const certsDoc = JSON.parse(await readFile(certsDocPath, "utf8")) as {
            schemaVersion?: number;
            items: Array<Record<string, unknown> & { itemId: string; scope?: string }>;
        };
        const coreIdSet = new Set<string>(CORE_RESOURCE_IDS);
        const relicIdSet = new Set<string>(boundedRelicItemIds);
        const nonRelicItems = certsDoc.items.filter((entry) => entry.scope !== "relic-opening");
        const { entries: rareResourceBlueprints } = auditRareResourceBlueprints(
            await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportRecipes.json")), publishableRoutes);
        for (const entry of nonRelicItems) {
            if (entry.scope === "bounded-core-resource" && coreIdSet.has(entry.itemId)) {
                const itemRoutes = publishableRoutes.filter((r) => r.rewardItemId === entry.itemId).sort((a, b) => a.id.localeCompare(b.id));
                const complete = itemRoutes.filter(isCompleteCoreRoute);
                const excluded = itemRoutes.filter((r) => !isCompleteCoreRoute(r));
                const prevDispById = new Map<string, string>(
                    ((entry.excludedRoutes as Array<{ routeId: string; disposition: string }> | undefined) ?? []).map((x) => [x.routeId, x.disposition]),
                );
                const removedBlueprint = rareResourceBlueprints.find(({ market, outputId }) => !market && outputId === entry.itemId);
                if (removedBlueprint && typeof entry.fingerprint === "string"
                    && entry.recipeDisposition === "resource blueprint projection outside acquisition scope") {
                    const next = migrateRemovedRareResourceRecipeFingerprint(removedBlueprint, entry.fingerprint, complete,
                        PRODUCTION_CRAFTING_RECIPES[entry.itemId] ?? []);
                    if (next !== entry.fingerprint) {
                        entry.fingerprint = next;
                        delete entry.recipeDisposition;
                    }
                }
                entry.routeIds = complete.map((r) => r.id);
                entry.excludedRoutes = excluded.map((r) => ({
                    routeId: r.id,
                    disposition: prevDispById.get(r.id) ?? "regional-pickup-unpublished-rate",
                }));
            }
        }
        const prevRelicById = new Map(
            certsDoc.items.filter((entry) => entry.scope === "relic-opening").map((entry) => [entry.itemId, entry]),
        );
        const updatedRelicItems = boundedRelicItemIds.map((itemId) => {
            const itemRoutes = publishableRoutes.filter((r) => r.rewardItemId === itemId).sort((a, b) => a.id.localeCompare(b.id));
            const prev = prevRelicById.get(itemId);
            return {
                ...(prev ?? { itemId, scope: "relic-opening", status: "certified" }),
                itemId,
                scope: "relic-opening",
                routeIds: itemRoutes.map((r) => r.id),
            };
        });
        void relicIdSet;
        certsDoc.items = [...nonRelicItems, ...updatedRelicItems];
        await writeFileAtomically(certsDocPath, JSON.stringify(certsDoc, null, 2) + "\n");
    }
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/conclave-variant-slot-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            entries: conclaveVariantSlotCrosswalkEntries }, null, 2) + "\n");
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/weekly-track-booster-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildWeeklyTrackBoosterReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/conflicting-table-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildConflictingTableReviews(publishableRoutes) }), 9);
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/corpus-ramsled-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256, removed: ramsled.removed }, null, 2) + "\n");
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/corpus-ramsled-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildCorpusRamsledReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/tau-specimen-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildTauSpecimenReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/scuttler-husk-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildScuttlerReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/fergolyte-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildFergolyteReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/requiem-eterna-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildEternaReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/identified-mod-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildIdentifiedModReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/abyssal-vainthorn-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildAbyssalReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/sortie-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildSortieReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/meso-d1-forma-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildMesoD1FormaReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/kullervo-bane-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildKullervoBaneReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/icebind-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, removed: icebind.removed }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/icebind-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildIcebindReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/profit-taker-phases-124-projections.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, entries: otherHeistProjections.sort((a, b) => a.removedId.localeCompare(b.removedId, "en")) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/profit-taker-phases-124-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildProfitTakerPhases124Reviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/profit-taker-phase-3-projections.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, entries: profitTakerProjections.sort((a, b) => a.removedId.localeCompare(b.removedId, "en")) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/profit-taker-phase-3-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildProfitTakerPhase3Reviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/orphix-venom-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildOrphixReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/ghoul-weapon-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildGhoulWeaponReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/galleon-of-ghouls-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildGalleonReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/void-surplus-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildVoidSurplusReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/netracell-lanthorn-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildNetracellLanthornReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/vendor-identity-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildVendorIdentityReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/thumper-resource-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, entries: thumperResources.crosswalk }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/thumper-resource-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildThumperResourceReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/cetus-gathering-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildCetusGatheringReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/fortuna-gathering-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildFortunaGatheringReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/deimos-surface-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildDeimosSurfaceResourceReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/grandmother-decoration-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, reviews: buildGrandmotherDecorationReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/official-arcane-projection-crosswalk.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256, entries: arcaneProjections.crosswalk }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/official-arcane-quantity-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            evidence: ["https://www.warframe.com/droptables", "https://wiki.warframe.com/w/Arcane_Enhancement"],
            reviews: buildOfficialArcaneQuantityReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/official-item-quantity-reviews.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, officialSha256: officialSnapshot.sha256,
            evidence: ["https://www.warframe.com/droptables"], reviews: buildOfficialItemQuantityReviews(publishableRoutes) }), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/relic-refinement-reviews.v1.auto.json.gz"),
        JSON.stringify(buildRelicRefinementReviewLedger(publishableRoutes, relicBytes)), 9);
    await writeGzipIfChanged(path.join(ROOT, "scripts/data/acquisition-overhaul/official-mod-quantity-reviews.v1.auto.json.gz"),
        JSON.stringify(buildOfficialModQuantityReviewLedger(publishableRoutes, officialSnapshot.sha256)), 9);

    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/orokin-cell-fixed-source-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, sourceSha256: officialSnapshot.sha256, entries: fixedCells.removed }, null, 2) + "\n");
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/orokin-cell-enemy-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, sourceSha256: officialSnapshot.sha256, entries: cellViews.crosswalk }, null, 2) + "\n");
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/unsupported-conclave-resources.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, sourceSha256: officialSnapshot.sha256, entries: excludedConclave.sort((a, b) => a.routeId.localeCompare(b.routeId)) }, null, 2) + "\n");
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/bounty-summary-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, entries: bountyCrosswalk.sort((a, b) => a.summaryId.localeCompare(b.summaryId)) }, null, 2) + "\n");
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/platinum-market-crosswalk.v1.auto.json"),
        JSON.stringify(platinumMarket.report, null, 2) + "\n");
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/relic-opening-facts.v1.auto.json"),
        JSON.stringify(relicFacts.report, null, 2) + "\n");
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/official-conclave-crosswalk.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, sourceSha256: officialSnapshot.sha256,
            entries: conclaveCrosswalk.sort((a, b) => a.routeId.localeCompare(b.routeId)) }, null, 2) + "\n");
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/farming-relic-refinement-families.v1.auto.json"),
        JSON.stringify(buildRelicRefinementFamilies(publishableRoutes)));
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/farming-acquisition-inputs.v1.auto.json"),
        JSON.stringify(buildAcquisitionInputIndex(publishableRoutes)));
    const relicTables = buildReconciledRelicTables(publishableRoutes, effectiveCatalog.recordsById);
    const relicInventoryIds: Record<string, string[]> = {};
    const relicBaseIds = new Map<string, string>();
    for (const route of publishableRoutes) {
        if (route.sourceKind !== "relic" || !route.context.baseRelicId) continue;
        const previousBase = relicBaseIds.get(route.sourceId);
        if (previousBase && previousBase !== route.context.baseRelicId && /^data:relic\//.test(route.sourceId))
            throw new Error(`Conflicting base relic identities for ${route.sourceId}`);
        relicBaseIds.set(route.sourceId, route.context.baseRelicId);
        const ids = relicInventoryIds[route.sourceId] ??= [];
        for (const id of [route.context.baseRelicId, ...route.inputs.map((input) => input.itemId)]) {
            if (!ids.includes(id)) ids.push(id);
        }
    }
    relicInventoryIds["data:relic/lith/g12"] = [...g12.inventoryIds];
    for (const [sourceId, ids] of Object.entries(relicInventoryIds)) {
        const base = relicBaseIds.get(sourceId);
        ids.sort((a, b) => Number(b === base) - Number(a === base) || a.localeCompare(b));
    }
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/farming-relic-inventory-ids.v1.auto.json"),
        JSON.stringify(Object.fromEntries(Object.entries(relicInventoryIds).sort(([a], [b]) => a.localeCompare(b)))));
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/farming-relics.v1.auto.json"), JSON.stringify(relicTables));
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/farming-route-access.v2.auto.json"), JSON.stringify(packFarmingRouteAccess(buildFarmingRouteAccess(publishableRoutes, effectiveSourceIndex))));
    console.log(`AlecaFrame reconciliation: ${unresolvedAlecaRoutes} unclassified source rows retained in the build report, ${productionReconciliation.merged} duplicate contexts merged, ${productionReconciliation.conflicts} unresolved field conflicts, ${productionReconciliation.resolvedConflicts} conflicts resolved by priority.`);

    const catalogIds = new Set(Object.keys(effectiveCatalog.recordsById));
    const sourceIds = new Set(Object.keys(effectiveSourceIndex));
    const routeIds = new Set<string>();
    const rewardCategories = new Map<string, Set<string>>();
    const routeCountsByKind = new Map<string, number>();
    const routeCountsByChance = new Map<string, number>();
    const routeCountsByCostKnowledge = new Map<string, number>();
    const routeCountsByPrerequisiteKnowledge = new Map<string, number>();
    const routeCountsByAvailability = new Map<string, number>();
    for (const route of publishableRoutes) {
        if (!catalogIds.has(route.rewardItemId)) {
            throw new Error(`Normalized route ${route.id} references an unknown exact reward catalog ID.`);
        }
        for (const input of route.inputs) {
            if (!catalogIds.has(input.itemId)) throw new Error(`Normalized route ${route.id} references an unknown exact input catalog ID.`);
        }
        for (const cost of route.costs) {
            if (cost.currencyId && !cost.currencyId.startsWith("currency:") && !catalogIds.has(cost.currencyId)) {
                throw new Error(`Normalized route ${route.id} references an unknown exact currency catalog ID.`);
            }
        }
        if (!sourceIds.has(route.sourceId)) {
            throw new Error(`Normalized route ${route.id} references unknown source ${route.sourceId}: ${JSON.stringify({ rewardItemId: route.rewardItemId, context: route.context, evidence: route.evidence[0] })}`);
        }
        if (routeIds.has(route.id)) {
            throw new Error(`Duplicate normalized route ID ${route.id}: ${JSON.stringify({ rewardItemId: route.rewardItemId, sourceId: route.sourceId, context: route.context, evidence: route.evidence[0] })}`);
        }
        routeIds.add(route.id);
        const record = effectiveCatalog.recordsById[route.rewardItemId];
        const categories = record && Array.isArray(record.categories)
            ? record.categories.filter(nonEmptyString)
            : [];
        const fallbackCategory = route.rewardItemId.startsWith("mods:") ? "Mods" : "unclassified";
        for (const category of categories.length > 0 ? categories : [fallbackCategory]) {
            const categoryRewards = rewardCategories.get(category) ?? new Set<string>();
            categoryRewards.add(route.rewardItemId);
            rewardCategories.set(category, categoryRewards);
        }
        routeCountsByKind.set(route.sourceKind, (routeCountsByKind.get(route.sourceKind) ?? 0) + 1);
        routeCountsByChance.set(route.chance.kind, (routeCountsByChance.get(route.chance.kind) ?? 0) + 1);
        routeCountsByCostKnowledge.set(route.costsDisposition, (routeCountsByCostKnowledge.get(route.costsDisposition) ?? 0) + 1);
        routeCountsByPrerequisiteKnowledge.set(route.prerequisitesDisposition, (routeCountsByPrerequisiteKnowledge.get(route.prerequisitesDisposition) ?? 0) + 1);
        routeCountsByAvailability.set(route.availability, (routeCountsByAvailability.get(route.availability) ?? 0) + 1);
    }

    const resolutionTotals = Object.values(built.diagnosticsByDataset).reduce((totals, stats) => ({
        rows: totals.rows + stats.rows,
        resolved: totals.resolved + stats.resolved,
        missing: totals.missing + stats.missing,
        ambiguous: totals.ambiguous + stats.ambiguous,
    }), { rows: 0, resolved: 0, missing: 0, ambiguous: 0 });
    const routedCatalogIds = new Set(publishableRoutes.map((route) => route.rewardItemId));
    for (const [alias, canonical] of Object.entries(catalogIdentityAliases)) if (routedCatalogIds.has(canonical)) routedCatalogIds.add(alias);
    const displayableCatalogIds = effectiveCatalog.displayableInventoryItemIds;
    const routedDisplayableCatalogIds = new Set(displayableCatalogIds.filter((catalogId) => routedCatalogIds.has(catalogId)));
    const displayableByCategory = new Map<string, Set<string>>();
    for (const catalogId of displayableCatalogIds) {
        const record = effectiveCatalog.recordsById[catalogId];
        const categories = record && Array.isArray(record.categories)
            ? record.categories.filter(nonEmptyString)
            : [catalogId.startsWith("mods:") ? "Mods" : "unclassified"];
        for (const category of categories.length > 0 ? categories : ["unclassified"]) {
            const categoryItems = displayableByCategory.get(category) ?? new Set<string>();
            categoryItems.add(catalogId);
            displayableByCategory.set(category, categoryItems);
        }
    }
    const catalogCoverageByCategory = Object.fromEntries([...displayableByCategory.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([category, catalogIdsInCategory]) => {
            const withRoutes = [...catalogIdsInCategory].filter((catalogId) => routedCatalogIds.has(catalogId)).length;
            return [category, {
                total: catalogIdsInCategory.size,
                withRoutes,
                withoutRoutes: catalogIdsInCategory.size - withRoutes,
            }];
        }));
    const explicitlyUnavailableIds = new Set<string>();
    const internalIds = new Set<string>();
    const legacySourcesById = new Map<string, string[]>();
    if (isRecord(legacyAcquisitionIndex)) {
        const legacySourcePool = Array.isArray(legacyAcquisitionIndex.sourcePool)
            ? legacyAcquisitionIndex.sourcePool.filter(nonEmptyString)
            : [];
        const legacyByCatalogId = isRecord(legacyAcquisitionIndex.byCatalogId)
            ? legacyAcquisitionIndex.byCatalogId
            : {};
        for (const [catalogId, rawIndices] of Object.entries(legacyByCatalogId)) {
            if (!displayableCatalogIds.includes(catalogId) || !Array.isArray(rawIndices)) continue;
            const sourceIds = rawIndices
                .filter((index): index is number => typeof index === "number" && Number.isInteger(index) && index >= 0)
                .map((index) => legacySourcePool[index])
                .filter(nonEmptyString);
            legacySourcesById.set(catalogId, sourceIds);
            if (sourceIds.some((sourceId) => sourceId === "data:system/set-bonus-record" || sourceId === "data:unobtainable/dev-only")) {
                internalIds.add(catalogId);
            } else if (sourceIds.some((sourceId) => sourceId.startsWith("data:unobtainable/"))) {
                explicitlyUnavailableIds.add(catalogId);
            }
        }
    }
    const nonRetiredRoutedIds = new Set(publishableRoutes
        .filter((route) => route.sourceKind !== "unknown" && route.sourceKind !== "crafting" && route.availability !== "retired")
        .map((route) => route.rewardItemId));
    for (const route of publishableRoutes) {
        if (route.availability !== "retired" || nonRetiredRoutedIds.has(route.rewardItemId)) continue;
        explicitlyUnavailableIds.add(route.rewardItemId);
        const existingHints = legacySourcesById.get(route.rewardItemId) ?? [];
        if (!existingHints.some((hint) => hint.startsWith("data:unobtainable/"))) {
            legacySourcesById.set(route.rewardItemId, [...existingHints, "data:unobtainable/legacy"]);
        }
    }
    const noRouteIds = displayableCatalogIds.filter((catalogId) => !routedCatalogIds.has(catalogId));
    const canonicalRecipes = Object.values(PRODUCTION_CRAFTING_RECIPES).flat();
    const coverageReport = buildFarmingCoverageReport({
        ids: displayableCatalogIds,
        items: effectiveCatalog.recordsById,
        routes: publishableRoutes,
        recipeOutputs: new Set(canonicalRecipes.map((recipe) => recipe.outputItemId)),
        recipeInputs: new Set(canonicalRecipes.flatMap((recipe) => [
            ...recipe.ingredients.map((component) => component.itemId),
            ...recipe.blueprints.map((bp) => bp.itemId),
        ])),
        legacySources: legacySourcesById,
    });
    const noRouteClassifications = {
        internal: noRouteIds.filter((catalogId) => internalIds.has(catalogId)).length,
        explicitlyUnavailable: noRouteIds.filter((catalogId) => !internalIds.has(catalogId) && explicitlyUnavailableIds.has(catalogId)).length,
        unclassifiedGap: noRouteIds.filter((catalogId) => !internalIds.has(catalogId) && !explicitlyUnavailableIds.has(catalogId)).length,
    };
    const retiredRouteCatalogIds = new Set(publishableRoutes
        .filter((route) => route.availability === "retired")
        .map((route) => route.rewardItemId));
    const routeAudit = {
        schemaVersion: 2,
        sources: sourceManifests,
        baseline: {
            label: "First exact-ID route pass before All.json alias expansion and structured supplements",
            sourceRows: 55840,
            resolvedSourceRows: 34665,
            unmatchedLabels: 12753,
            ambiguousLabels: 8422,
            duplicateRowsRemoved: 281,
            routeCount: 34384,
            routeRewardCatalogIds: 2592,
            displayableCatalogItemsWithRoutes: null,
            displayableCoverageNote: "The first pass compared all reward IDs to the displayable catalog denominator without checking membership; a comparable subset count is not available.",
        },
        deltaFromBaseline: {
            resolvedSourceRows: resolutionTotals.resolved - 34665,
            unmatchedLabels: resolutionTotals.missing - 12753,
            ambiguousLabels: resolutionTotals.ambiguous - 8422,
            rawDropRouteCount: (publishableRoutes.length - uniqueMarketRoutes.length - uniqueMaintainerRoutes.length) - 34384,
            allRouteCount: publishableRoutes.length - 34384,
            routeRewardCatalogIds: routedCatalogIds.size - 2592,
            displayableCoverage: null,
        },
        current: {
            rawSourceRows: resolutionTotals.rows,
            resolvedSourceRows: resolutionTotals.resolved,
            unmatchedLabels: resolutionTotals.missing,
            ambiguousLabels: resolutionTotals.ambiguous,
            addedMarketRoutes: uniqueMarketRoutes.length,
            addedMaintainerRoutes: uniqueMaintainerRoutes.length,
            duplicateRowsRemoved: reconciliation.duplicateRowsRemoved,
            routeCount: publishableRoutes.length,
            routeRewardCatalogIds: routedCatalogIds.size,
            routeRewardCatalogIdsOutsideDisplayable: routedCatalogIds.size - routedDisplayableCatalogIds.size,
            displayableCatalogItems: displayableCatalogIds.length,
            catalogItemsWithRoutes: routedDisplayableCatalogIds.size,
            catalogItemsWithoutRoutes: noRouteIds.length,
            explicitlyUnavailableCatalogItems: explicitlyUnavailableIds.size,
            catalogItemsWithRetiredRoutes: retiredRouteCatalogIds.size,
            internalCatalogItems: internalIds.size,
            noRouteItemsByStatus: noRouteClassifications,
            byCatalogCategory: catalogCoverageByCategory,
            bySourceKind: Object.fromEntries([...routeCountsByKind.entries()].sort(([a], [b]) => a.localeCompare(b))),
            byChanceKnowledge: Object.fromEntries([...routeCountsByChance.entries()].sort(([a], [b]) => a.localeCompare(b))),
            byCostKnowledge: Object.fromEntries([...routeCountsByCostKnowledge.entries()].sort(([a], [b]) => a.localeCompare(b))),
            byPrerequisiteKnowledge: Object.fromEntries([...routeCountsByPrerequisiteKnowledge.entries()].sort(([a], [b]) => a.localeCompare(b))),
            byAvailability: Object.fromEntries([...routeCountsByAvailability.entries()].sort(([a], [b]) => a.localeCompare(b))),
            maintainerOverrides: {
                schemaVersion: overrideSet.schemaVersion,
                revision: overrideSet.revision,
                configuredCount: overrideSet.overrides.length,
                appliedInAcquisitionGenerator: overrideDiagnostics.filter((entry) => entry.status === "applied").length,
                staleCount: staleOverrides.length,
                staleIds: staleOverrides.map((entry) => entry.id),
                byEntity: Object.fromEntries(FARMING_OVERRIDE_ENTITY_KINDS.map((entity) => [
                    entity,
                    overrideSet.overrides.filter((entry) => entry.entity === entity).length,
                ])),
            },
            conflicts: {
                probability: reconciliation.probabilityConflicts,
                probabilityResolvedByPriority: reconciliation.probabilityConflictsResolvedByPriority,
                cost: reconciliation.costConflicts,
                costResolvedByPriority: reconciliation.costConflictsResolvedByPriority,
                prerequisites: reconciliation.prerequisiteConflicts,
                prerequisitesResolvedByPriority: reconciliation.prerequisiteConflictsResolvedByPriority,
                availability: reconciliation.availabilityConflicts,
                availabilityResolvedByPriority: reconciliation.availabilityConflictsResolvedByPriority,
            },
            unresolvedByDataset: built.diagnosticsByDataset,
        },
    };

    const normalized = NormalizedAcquisitionRoutesSchema.parse({
        schemaVersion: 2,
        sources: sourceManifests,
        acquisitionRoutes: publishableRoutes,
    });
    const serialized = JSON.stringify(normalized);
    await writeGzipIfChanged(OUTPUT, serialized);
    const compressed = await readFile(OUTPUT);
    const availabilityBySource = new Map<string, Set<AcquisitionAvailability>>();
    for (const route of publishableRoutes) {
        // Opening a stocked relic does not establish how the relic is obtained.
        if (route.sourceKind === "relic") continue;
        const states = availabilityBySource.get(route.sourceId) ?? new Set<AcquisitionAvailability>();
        states.add(classifyRouteAvailability(route)); availabilityBySource.set(route.sourceId, states);
    }
    const bySource = Object.fromEntries([...availabilityBySource.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, states]) => {
        // A known route does not establish availability for other rewards from
        // the same source. Only promote a unanimous, fully known source.
        const values = [...states];
        return [id, values.length === 1 ? values[0] : "unknown"];
    }).filter(([, state]) => state !== "unknown"));
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/acquisition-source-availability.v1.auto.json"), JSON.stringify({ schemaVersion: 1, bySource }));
    const missionModes = new Map<string, Map<string, [string, boolean]>>();
    for (const route of publishableRoutes) {
        const context = route.context;
        if (route.sourceKind !== "mission" || context.nodeId !== route.sourceId || !context.gameMode || context.difficulty || context.variant) continue;
        const modes = missionModes.get(route.sourceId) ?? new Map<string, [string, boolean]>();
        const mode: [string, boolean] = [context.gameMode, context.isEvent ?? false];
        modes.set(JSON.stringify(mode), mode); missionModes.set(route.sourceId, modes);
    }
    const byNode = Object.fromEntries([...missionModes].sort(([a], [b]) => a.localeCompare(b))
        .map(([id, modes]) => [id, [...modes.values()].sort(([a, x], [b, y]) => a.localeCompare(b) || Number(x) - Number(y))]));
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/acquisition-mission-identities.v1.auto.json"), JSON.stringify({ schemaVersion: 1, byNode }));
    const buckets: typeof normalized.acquisitionRoutes[] = Array.from({ length: ACQUISITION_BUCKET_COUNT }, () => []);
    for (const route of normalized.acquisitionRoutes) buckets[acquisitionBucketForId(route.rewardItemId)]!.push(route);
    for (let bucket = 0; bucket < buckets.length; bucket++) {
        const payload = JSON.stringify({ schemaVersion: 1, bucket, routes: buckets[bucket] });
        await writeGzipIfChanged(path.join(ROOT, "public", acquisitionBucketPath(bucket)), payload);
    }
    const relicRewardIdentities = new Map<string, [string, string, string]>();
    for (const route of publishableRoutes) {
        if (route.sourceKind !== "relic" || route.context.refinement !== "intact") continue;
        const normalizedAlias = normalizeRewardAlias(route.rewardAlias.value);
        const identity = [route.sourceId, normalizedAlias, route.rewardItemId] as [string, string, string];
        relicRewardIdentities.set(JSON.stringify(identity), identity);
    }
    const relicRewardIdentityRows = [...relicRewardIdentities.values()].sort((a, b) =>
        a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]));
    await writeFileAtomically(RELIC_REWARD_IDS_OUTPUT, JSON.stringify(relicRewardIdentityRows));
    const sourcePool = [...new Set(publishableRoutes.map((route) => route.sourceId))].sort((a, b) => a.localeCompare(b));
    const sourceIndexById = new Map(sourcePool.map((sourceId, index) => [sourceId, index]));
    const sourceIdsByReward = new Map<string, Set<string>>();
    for (const route of publishableRoutes) {
        const sourceIds = sourceIdsByReward.get(route.rewardItemId) ?? new Set<string>();
        sourceIds.add(route.sourceId);
        sourceIdsByReward.set(route.rewardItemId, sourceIds);
    }
    const compactSourcesByCatalogId = Object.fromEntries([...sourceIdsByReward.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([catalogId, sourceIds]) => [catalogId, [...sourceIds]
            .map((sourceId) => sourceIndexById.get(sourceId)!)
            .sort((a, b) => a - b)]));
    const canonicalByCatalogId = Object.fromEntries(Object.entries(catalogIdentityAliases)
        .filter(([, canonical]) => compactSourcesByCatalogId[canonical]));
    for (const [alias, canonical] of Object.entries(canonicalByCatalogId)) {
        compactSourcesByCatalogId[alias] = compactSourcesByCatalogId[canonical]!;
    }
    const routeSourceIndex = { sourcePool, byCatalogId: compactSourcesByCatalogId, canonicalByCatalogId };
    await writeFileAtomically(path.join(ROOT, "scripts/data/acquisition-overhaul/catalog-identity-aliases.v1.auto.json"),
        JSON.stringify({ schemaVersion: 1, rule: "Identical Lotus path and matching display name across namespaces, or verified Forma, Orokin blueprint StoreItems, sentinel base links and Tau specimen projections.", aliases: catalogIdentityAliases }, null, 2) + "\n");
    await writeFileAtomically(ROUTE_SOURCE_INDEX_OUTPUT, JSON.stringify(routeSourceIndex));

    // Generate compact gzipped runtime dispositions asset for searchable items without direct routes or recipes.
    seedInventoryMeta(inventoryMetaJson as InventoryMetaRecord[]);
    const searchableEntries = getCatalogSearchEntries();
    const searchableCatalogIdSet = new Set<string>(
        searchableEntries.map((entry) =>
            entry.kind === "mod" || entry.kind === "arcane"
                ? (effectiveCatalog.recordsById[`mods:${entry.id}`] ? `mods:${entry.id}` : `items:${entry.id}`)
                : `items:${entry.id}`,
        ),
    );
    // Union pure upstream canonical scope inventory IDs (non-item canonical prefixes + pack/blessing/package records;
    // ZERO verification ledger data — purely the scope inventory produced by auditCanonicalAcquisitionScope.ts).
    const canonicalInventoryPath = path.join(ROOT, "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz");
    if (existsSync(canonicalInventoryPath)) {
        const canonicalInventoryRaw = JSON.parse(
            gunzipSync(await readFile(canonicalInventoryPath)).toString("utf8"),
        ) as { canonicalEntries?: Array<{ canonicalId?: string }> };
        for (const entry of canonicalInventoryRaw.canonicalEntries ?? []) {
            if (typeof entry?.canonicalId === "string" && entry.canonicalId.length > 0) {
                searchableCatalogIdSet.add(entry.canonicalId);
            }
        }
    }
    const searchableCatalogIds = [...searchableCatalogIdSet];
    const remainingDispositionsRaw = JSON.parse(
        await readFile(path.join(ROOT, "scripts/data/acquisition-overhaul/remaining-item-dispositions.v1.json"), "utf8"),
    ) as { entries?: Array<{ itemId: string; name: string; disposition: string; reason: string; evidenceUrl: string }> };
    const exportCustomsRaw = JSON.parse(
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportCustoms.json"), "utf8"),
    ) as Record<string, unknown>;
    const exportFlavourRaw = JSON.parse(
        await readFile(path.join(ROOT, "external/warframe-public-export-plus/raw/ExportFlavour.json"), "utf8"),
    ) as Record<string, unknown>;
    const marketMetaByPath = new Map<string, { uniqueName?: string; name?: string; marketCost?: number; tradable?: boolean; category?: string; type?: string; description?: string }>();
    for (const raw of inventoryMetaJson as Array<{ uniqueName?: string; name?: string; marketCost?: number; tradable?: boolean; category?: string; type?: string; description?: string }>) {
        if (raw.uniqueName && !marketMetaByPath.has(raw.uniqueName)) marketMetaByPath.set(raw.uniqueName, raw);
    }
    const recipeOutputIds = new Set<string>(Object.keys(PRODUCTION_CRAFTING_RECIPES));
    const exactRoutedCatalogIds = new Set<string>(publishableRoutes.map((r) => r.rewardItemId));
    const dispositionsSnapshot = buildRuntimeAcquisitionDispositions({
        catalog: effectiveCatalog.recordsById,
        searchableCatalogIds,
        routedCatalogIds: exactRoutedCatalogIds,
        recipeOutputIds,
        remainingDispositions: remainingDispositionsRaw.entries ?? [],
        vaultedRelicKeys: relicVaultStatusJson.vaulted ?? [],
        baroRelicKeys: relicVaultStatusJson.baro ?? [],
        marketMetaByPath,
        exportCustomsPaths: new Set(Object.keys(exportCustomsRaw)),
        exportFlavourPaths: new Set(Object.keys(exportFlavourRaw)),
    });
    await writeGzipIfChanged(
        path.join(ROOT, "public/data/acquisition-dispositions.v1.auto.json.gz"),
        JSON.stringify(dispositionsSnapshot),
        9,
    );
    console.log(`Runtime acquisition dispositions: ${Object.keys(dispositionsSnapshot.byCatalogId).length} entries written.`);
    await writeFileAtomically(ROUTE_AUDIT_OUTPUT, JSON.stringify(routeAudit, null, 2));
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/farming-acquisition-gaps.v1.auto.json"), JSON.stringify(coverageReport, null, 2));
    const unclassifiedByLabel = new Map<string, { count: number; examples: string[] }>();
    for (const route of preparedAlecaRoutes) {
        if (route.sourceKind !== "unknown") continue;
        const key = route.context.locationLabel ?? "Missing location";
        const row = unclassifiedByLabel.get(key) ?? { count: 0, examples: [] };
        row.count++;
        if (row.examples.length < 5) row.examples.push(route.id);
        unclassifiedByLabel.set(key, row);
    }
    const alternateRewardIds = new Set(productionReconciliation.routes.map((route) => route.rewardItemId));
    const alecaFrameRouteDiagnostics = buildAlecaFrameRouteDiagnostics(
        preparedAlecaRoutes, new Set(Object.keys(effectiveCatalog.recordsById)), alternateRewardIds,
    );
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/farming-alecaframe-reconciliation.v1.auto.json"), JSON.stringify({
        schemaVersion: 1,
        archiveSha256: approvedAlecaFrame.sources[0]?.sha256,
        counts: { items: approvedAlecaFrame.items.length, recipes: approvedAlecaFrame.recipes.length,
            inputRoutes: approvedAlecaFrame.acquisitionRoutes.length, unclassifiedRoutes: unresolvedAlecaRoutes,
            unclassifiedRoutesBeforeNormalization: originalUnclassifiedAlecaRoutes.length,
            sourceRoutesResolvedByExactIdentity: originalUnclassifiedAlecaRoutes.length - unresolvedAlecaRoutes,
            sourceNormalizationByFamily: Object.fromEntries([...alecaSourceNormalization].sort(([a], [b]) => a.localeCompare(b))),
            excludedRelicLocationVariants: approvedAlecaFrame.acquisitionRoutes.length - preparedAlecaRoutes.length,
            mergedContexts: productionReconciliation.merged, conflicts: productionReconciliation.conflicts,
            conflictsResolvedByPriority: productionReconciliation.resolvedConflicts },
        unclassified: Object.fromEntries([...unclassifiedByLabel].sort(([a], [b]) => a.localeCompare(b))),
        unclassifiedDiagnostics: alecaFrameRouteDiagnostics,
    }, null, 2));
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/farming-official-reconciliation.v1.auto.json"), JSON.stringify({
        schemaVersion: 1, sourceSha256: officialSnapshot.sha256, parsedBySection: officialSnapshot.sections,
        ...officialCheck.report, addedRoutes: officialAdditions.length,
        additionsWithheldForOfficialConflicts: officialAdditionReport.conflictingRowIndexes.length,
        rowsResolvedByOfficialAdditions: rowsResolvedByAddition,
        rowsResolvedByRelicReconciliation: rowsResolvedByRelics,
        rowsResolvedByCurrencyPayouts: rowsResolvedByCurrencies,
        rowsResolvedByNarmerBounties: rowsResolvedByNarmer,
        rowsResolvedByRegionalBosses,
        ambiguousRelicLocations: relicReconciliation.ambiguous.length,
        rowsCoveredByOfficialEvidence: officialCheck.report.matched + rowsResolvedByAddition + rowsResolvedByRelics + rowsResolvedByCurrencies + rowsResolvedByNarmer + rowsResolvedByRegionalBosses,
        unmatchedAfterOfficialAdditions: Math.max(0, officialCheck.report.unmatched - rowsResolvedByAddition - rowsResolvedByRelics - rowsResolvedByCurrencies - rowsResolvedByNarmer - rowsResolvedByRegionalBosses),
        unresolvedGapCountsByReason: unresolvedOfficialGapCounts,
        limitations: ["Only exact reward identities and matching source contexts are verified.",
            "Unmatched official rows do not establish unavailability."],
    }, null, 2));
    await writeGzipIfChanged(path.join(ROOT, "src/data/_generated/farming-official-gaps.v1.auto.json.gz"),
        JSON.stringify({ schemaVersion: 1, sourceSha256: officialSnapshot.sha256, gaps: unresolvedOfficialGaps }), 9);
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/farming-vendor-route-integration.v1.auto.json"), JSON.stringify({
        schemaVersion: 1,
        generatedRoutes: uniqueCuratedVendorRoutes.length,
        alreadyRepresented: curatedVendorResult.routes.length - uniqueCuratedVendorRoutes.length,
        bySource: curatedVendorResult.bySource,
        unresolvedByReason: curatedVendorResult.diagnostics.reduce<Record<string, number>>((counts, row) => {
            counts[row.reason] = (counts[row.reason] ?? 0) + 1;
            return counts;
        }, {}),
        unresolvedOffers: curatedVendorResult.diagnostics,
    }, null, 2));
    await writeFileAtomically(path.join(ROOT, "src/data/_generated/internal-farming-exceptions.v1.auto.json"), JSON.stringify({
        schemaVersion: 1, ids: coverageReport.gaps.filter((gap) => gap.cause === "internal"
            && !isInternalFarmingRecord(gap.id, gap.name) && !isMissionLaunchDescriptor(gap.id, gap.categories)).map((gap) => gap.id).sort(),
    }));
    await writeFileAtomically(FARMING_SOURCE_OVERRIDES_OUTPUT, JSON.stringify({
        schemaVersion: 1,
        revision: overrideSet.revision,
        overrides: overrideSet.overrides.filter((entry) => entry.entity === "source"),
    }));
    await writeFileAtomically(FARMING_ITEM_OVERRIDES_OUTPUT, JSON.stringify({
        schemaVersion: 1,
        revision: overrideSet.revision,
        overrides: overrideSet.overrides.filter((entry) => entry.entity === "item"),
    }));

    console.log(`Normalized acquisition routes: ${publishableRoutes.length} exact-ID routes written.`);
    console.log(`Compressed route snapshot: ${compressed.byteLength} bytes; exact intact-relic reward identities: ${relicRewardIdentityRows.length}.`);
    console.log(`Compact source index: ${sourcePool.length} unique source IDs across ${sourceIdsByReward.size} rewards.`);
    console.log(`Distinct route reward IDs: ${routedCatalogIds.size} total; ${routedDisplayableCatalogIds.size}/${displayableCatalogIds.length} displayable; ${routedCatalogIds.size - routedDisplayableCatalogIds.size} outside the displayable inventory set.`);
    for (const [category, rewards] of [...rewardCategories.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        console.log(`  reward category ${category}: ${rewards.size} distinct exact IDs.`);
    }
    console.log(`Routes by source kind: ${JSON.stringify(Object.fromEntries([...routeCountsByKind.entries()].sort(([a], [b]) => a.localeCompare(b))))}`);
    console.log(`Routes by chance knowledge: ${JSON.stringify(Object.fromEntries([...routeCountsByChance.entries()].sort(([a], [b]) => a.localeCompare(b))))}`);
    console.log(`Routes by cost knowledge: ${JSON.stringify(Object.fromEntries([...routeCountsByCostKnowledge.entries()].sort(([a], [b]) => a.localeCompare(b))))}`);
    console.log(`Routes by prerequisite knowledge: ${JSON.stringify(Object.fromEntries([...routeCountsByPrerequisiteKnowledge.entries()].sort(([a], [b]) => a.localeCompare(b))))}`);
    console.log(`Routes by availability knowledge: ${JSON.stringify(Object.fromEntries([...routeCountsByAvailability.entries()].sort(([a], [b]) => a.localeCompare(b))))}`);
    console.log(`Semantic route reconciliation: ${reconciliation.duplicateRowsRemoved} duplicate rows removed; conflicts left unknown: ${reconciliation.probabilityConflicts} probability, ${reconciliation.costConflicts} cost, ${reconciliation.prerequisiteConflicts} prerequisite, ${reconciliation.availabilityConflicts} availability; resolved by source priority: ${reconciliation.probabilityConflictsResolvedByPriority} probability, ${reconciliation.costConflictsResolvedByPriority} cost, ${reconciliation.prerequisiteConflictsResolvedByPriority} prerequisite, ${reconciliation.availabilityConflictsResolvedByPriority} availability.`);
    console.log(`Explicit Overframe Market price routes: ${uniqueMarketRoutes.length} added (${marketRoutes.length - uniqueMarketRoutes.length} already covered by a richer exact source route).`);
    console.log(`Explicit Overframe Clan research routes: ${uniqueResearchRoutes.length} added (${researchRoutes.length - uniqueResearchRoutes.length} already covered).`);
    console.log(`Evidence-backed curated vendor routes: ${uniqueCuratedVendorRoutes.length} added (${curatedVendorResult.routes.length - uniqueCuratedVendorRoutes.length} already represented).`);
    console.log(`Curated vendor routes by source: ${JSON.stringify(curatedVendorResult.bySource)}; unresolved offers: ${curatedVendorResult.diagnostics.length}.`);
    console.log(`Explicit maintainer source routes: ${uniqueMaintainerRoutes.length} added (${maintainerRoutes.length - uniqueMaintainerRoutes.length} already represented by an exact source or source label).`);
    console.log(`Reward label resolution: ${resolutionTotals.resolved}/${resolutionTotals.rows} resolved; ${resolutionTotals.missing} unmatched; ${resolutionTotals.ambiguous} ambiguous.`);
    console.log(`Dataset-wide audit report: ${ROUTE_AUDIT_OUTPUT}`);
    for (const [dataset, stats] of Object.entries(built.diagnosticsByDataset).sort(([a], [b]) => a.localeCompare(b))) {
        console.log(`  ${dataset}: ${stats.resolved}/${stats.rows} resolved; ${stats.missing} unmatched; ${stats.ambiguous} ambiguous.`);
        const topLabels = (counts: Record<string, number>) => Object.entries(counts)
            .sort(([labelA, countA], [labelB, countB]) => countB - countA || labelA.localeCompare(labelB))
            .slice(0, 8)
            .map(([label, count]) => `${label} (${count})`);
        const missingSamples = topLabels(stats.missingLabelCounts);
        const ambiguousSamples = topLabels(stats.ambiguousLabelCounts);
        if (missingSamples.length > 0) console.log(`    unmatched labels: ${missingSamples.join("; ")}`);
        if (ambiguousSamples.length > 0) console.log(`    ambiguous labels: ${ambiguousSamples.join("; ")}`);
    }
    console.log(`Wave 1 secondary route validation: ${wave1Reconciliation.stats.secondaryOnlyRoutes} reviewed; ${wave1Reconciliation.stats.upgradedOfficial} official, ${wave1Reconciliation.stats.upgradedPublicExport} public-export, ${wave1Reconciliation.stats.upgradedWiki} wiki, ${wave1Reconciliation.stats.retiredRoutes} retired, ${wave1Reconciliation.stats.quarantinedRoutes} quarantined (${JSON.stringify(wave1Reconciliation.stats.quarantinedByReason)}), ${wave1Reconciliation.stats.certificationConflicts} certificationConflicts (${wave1Reconciliation.stats.certificationConflictRouteIds.join(", ")}).`);
    console.log(`Written to ${OUTPUT}`);
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
