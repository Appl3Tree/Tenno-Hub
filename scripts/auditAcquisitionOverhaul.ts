import { auditSimarisVendorAliases, readSimarisVendorAliasCrosswalk } from "./lib/reconcileSimarisVendorAliases";
import { MILESTONE5_REVIEW_SCOPES } from "./lib/milestone5AcquisitionRoutes";
import { MILESTONE6_REVIEW_SCOPE } from "./lib/reconcileMilestone6";
import { auditOraxiaBlueprints } from "./lib/oraxiaBlueprints";
import { auditKoumeiBlueprints } from "./lib/koumeiBlueprints";
import { auditSiriusOrionBlueprints } from "./lib/siriusOrionBlueprints";
import { auditTempleBlueprints } from "./lib/templeBlueprints";
import { auditUrielBlueprints } from "./lib/urielBlueprints";
import { auditKahlStockRoutes, BREAK_NARMER_SOURCE_ID, KAHL_STOCK_ID } from "./lib/kahlStockRoutes";
import { auditNokkoBlueprints, FERGOLYTE } from "./lib/nokkoBlueprints";
import { PR } from "../src/domain/ids/prereqIds";
import { auditNarinBlueprints } from "./lib/narinBlueprints";
import { auditLavosBlueprints } from "./lib/lavosBlueprints";
import { auditKullervoBlueprints } from "./lib/kullervoBlueprints";
import { auditGyreBlueprints } from "./lib/gyreBlueprints";
import { auditFollieBlueprints } from "./lib/follieBlueprints";
import { auditCyteBlueprints } from "./lib/cyteBlueprints";
import { auditDanteBlueprints } from "./lib/danteBlueprints";
import { auditWispBlueprints } from "./lib/wispBlueprints";
import { auditVorunaBlueprints } from "./lib/vorunaBlueprints";
import { auditQorvexBlueprints } from "./lib/qorvexBlueprints";
import { auditStyanaxBlueprints } from "./lib/styanaxBlueprints";
import { auditCitrineBlueprints } from "./lib/citrineBlueprints";
import { auditDagathBlueprints, dagathBlueprintIds } from "./lib/dagathBlueprints";
import { auditVoxWarframeBlueprints } from "./lib/voxWarframeBlueprints";
import { auditQuestWarframeBlueprints } from "./lib/questWarframeBlueprints";
import { auditTennoLabWarframeBlueprints } from "./lib/tennoLabWarframeBlueprints";
import { auditJudgementPointsAndMerrowRoutes } from "./lib/judgementPointsAcquisition";
import { auditMarketWarframeBlueprints } from "./lib/marketWarframeBlueprints";
import { auditMacheteBlueprint, macheteBlueprintId } from "./lib/macheteBlueprint";
import { auditDailyTributeWeaponBlueprints } from "./lib/dailyTributeWeaponBlueprints";
import { auditJunctionWeaponRewards } from "./lib/junctionWeaponRewards";
import { auditCircuitBlueprints } from "./lib/duviriCircuitBlueprints";
import { auditCreditBlueprintCertifications } from "./lib/creditBlueprintCertifications";
import { auditProfitTakerRadiantRewards } from "./lib/profitTakerRadiantRewards";
import { auditRadiantVoidStormRewards } from "./lib/radiantVoidStormRewards";
import { buildSolsticeRewards, buildSolsticeRewardReviews, type SolsticeRewards } from "./lib/solsticeRewards";
import { buildSeasonalVendorCosmetics, buildSeasonalVendorCosmeticReviews, type SeasonalVendorCosmetics } from "./lib/seasonalVendorCosmetics";
import { buildPrimeSyandanaRoutes, buildPrimeSyandanaReviews, type PrimeSyandanaResearch } from "./lib/primeSyandanaResearch";
import { buildExpandedSyandanaRoutes, buildExpandedSyandanaReviews, type ExpandedSyandanaResearch } from "./lib/expandedSyandanaMarket";
import { buildSeasonalSyandanaRoutes, buildSeasonalSyandanaReviews, type SeasonalSyandanaResearch } from "./lib/seasonalSyandanaResearch";
import { buildTennoGenSyandanaRoutes, buildTennoGenSyandanaReviews, type TennoGenSyandanaResearch } from "./lib/tennogenSyandanaResearch";
import { buildSyandanaMarketRoutes, buildSyandanaMarketReviews, type SyandanaMarketResearch } from "./lib/syandanaMarketResearch";
import { reconcileRailjackBattleEnemyDrops, buildRailjackBattleEnemyReviews, type RailjackBattleWiki } from "./lib/railjackBattleModEnemyDrops";
import { reconcileRailjackPointOfInterestCaches, buildRailjackPointOfInterestReviews } from "./lib/railjackPointOfInterestCaches";
import { ADDITIONAL_RESOURCE_CACHE_FAMILIES, RARE_RESOURCE_CACHE_FAMILIES, reconcileRareResourceCaches, reconcileResourceCacheFamilies, buildResourceCacheFamilyReviews } from "./lib/resourceCacheFamilies";
import { reconcileOrokinCellCaches, buildOrokinCellCacheReviews } from "./lib/orokinCellCaches";
import { auditVoidTraces, buildVoidTracesReviews } from "./lib/voidTracesAcquisition";
import { buildRegionalPlantGathering, buildRegionalPlantReviews } from "./lib/regionalPlantGathering";
import { buildEarthPlantGathering, buildEarthPlantReviews } from "./lib/earthPlantGathering";
import salvageRegionalLocations from "../src/domain/items/salvageRegionalLocations.v1.json";
import { buildSalvageContainerRoutes } from "./lib/salvageContainers";
import { auditSalvageExtractors, buildSalvageExtractorReviews } from "./lib/salvageExtractors";
import { auditConclaveTempest, buildConclaveTempestReviews } from "./lib/conclaveTempest";
import { auditNormalCircuitAugments, buildNormalCircuitAugmentReviews } from "./lib/normalCircuitAugments";
import { auditDistinctEnemyModTables, buildDistinctEnemyModReviews } from "./lib/distinctEnemyModTables";
import { auditLinkedEnemyMods, buildLinkedEnemyModReviews, type LinkedProjection } from "./lib/linkedEnemyModBatches";
import { linkOfficialModTables } from "./lib/officialModTableCrosswalk";
import { auditSyzygyTables, type SyzygyProjection } from "./lib/syzygyModTables";
import { auditHydrolystFury, buildHydrolystFuryReviews, type FuryCrosswalk } from "./lib/hydrolystFury";
import { auditBailiffFlow, buildBailiffFlowReviews } from "./lib/bailiffFlow";
import { auditVayHekMods, buildVayHekModReviews } from "./lib/vayHekModDrops";
import { auditJadeAscension, auditJadeQuest, auditJadeWeapons, type JadeProjection } from "./lib/jadeAscension";
import { auditPeritaProjections, PERITA_OFFICIAL_SHA256, type PeritaProjection } from "./lib/peritaProjections";
import { auditRaptorRegionalResources } from "./lib/raptorRegionalResources";
import { auditQuestBossRegionalResources } from "./lib/questBossRegionalResources";
import { buildAmbulasRegionalResources } from "./lib/ambulasRegionalResources";
import { auditIsolationVaultRelicSummaries, type VaultRelicSummary } from "./lib/isolationVaultRelicSummaries";
import { buildWeeklyTrackBoosters, buildWeeklyTrackBoosterReviews } from "./lib/weeklyTrackBoosters";
import { buildRestorativeBatchRecipes } from "./lib/restorativeBatchRecipes";
import { buildClanRestoreResearchRoutes, buildClanRestoreReviews } from "./lib/clanRestoreResearch";
import { CLAN_RESTORE_BLUEPRINTS, MARKET_RESTORATIVE_BATCHES } from "../src/domain/items/clanRestoreBlueprints";
import { buildCipherResearchRoute, CIPHER_BATCH_ID } from "./lib/cipherResearch";
import { auditConflictingTables, buildConflictingTableReviews } from "./lib/conflictingPublishedTables";
import { auditCorpusRamsled, buildCorpusRamsledReviews, type RamsledProjection } from "./lib/corpusRamsledResources";
import { validateTauSpecimenSource, auditTauSpecimen, buildTauSpecimenReviews } from "./lib/tauSpecimenIdentity";
import { TAU_COLEOPTERA_ID, TAU_SPECIMEN_BASE_ID } from "../src/domain/items/tauSpecimenIdentity";
import { auditScuttler, buildScuttlerReviews } from "./lib/scuttlerHuskRewards";
import { auditFergolyte, buildFergolyteReviews } from "./lib/fergolyteRewards";
import { auditEterna, buildEternaReviews } from "./lib/requiemEterna";
import { currencyRewardBucket, currencyRewardBucketPath } from "../src/domain/items/currencyRewardData";
import { auditIdentifiedModRewards, buildIdentifiedModReviews } from "./lib/identifiedModRewards";
import { auditAbyssalVainthorn, buildAbyssalReviews } from "./lib/abyssalVainthorn";
import { auditSortie, buildSortieReviews } from "./lib/sortieRewards";
import { auditKullervoBane, buildKullervoBaneReviews } from "./lib/kullervoBane";
import { auditIcebind, buildIcebindReviews } from "./lib/icebindRewards";
import { auditOrphix, buildOrphixCurrencyRewards, buildOrphixReviews, ORPHIX_VENOM, type OrphixProjection } from "./lib/orphixVenom";
import { auditGhoulWeaponDrops, buildGhoulWeaponReviews } from "./lib/ghoulWeaponDrops";
import { auditGalleon, buildGalleonReviews } from "./lib/galleonOfGhouls";
import { applyHallowedFlameAccess } from "./lib/hallowedFlameAccess";
import { auditHallowedFlameItemSlots, parseQuantityLabel } from "./lib/officialDropTables";
import { auditCannonBatteryResources, type CannonResourceProjection } from "./lib/cannonBatteryResources";
import { auditProfitTakerPhases124, buildProfitTakerPhases124Reviews } from "./lib/profitTakerPhases124";
import { auditProfitTakerPhase3, buildProfitTakerPhase3Reviews } from "./lib/profitTakerPhase3";
import { auditVoidSurplus, buildVoidSurplusReviews } from "./lib/voidSurplus";
import { auditNetracellLanthorn, buildNetracellLanthornReviews } from "./lib/netracellLanthorn";
import { buildVendorIdentityReviews } from "./lib/vendorIdentityReviews";
import vendorIdentities from "./data/vendor-identity-crosswalk.v1.json";
import { auditGrandmotherFixedOffers, buildGrandmotherFixedReviews } from "./lib/grandmotherFixedOffers";
import { auditDeimosSurfaceResources, buildDeimosSurfaceResourceReviews } from "./lib/deimosSurfaceResources";
import { auditThumperResourceTables, buildThumperResourceReviews } from "./lib/thumperResourceTables";
import { auditCetusGathering, buildCetusGatheringReviews, auditFortunaGathering, buildFortunaGatheringReviews } from "./lib/openWorldResourceRoutes";
import { auditGrandmotherDecorationOffers, buildGrandmotherDecorationReviews } from "./lib/grandmotherDecorationReviews";
import { auditSyndicatePackAya, buildSyndicatePackAyaReviews, buildSyndicatePackPoolResearch } from "./lib/reconcileSyndicatePackAya";
import { auditFactionSpecters, buildFactionSpecterReviews } from "./lib/reconcileFactionSpecters";
import { auditInitialFactionSigils, buildInitialFactionSigilReviews } from "./lib/reconcileInitialFactionSigils";
import { auditFactionSyandanaProjections } from "./lib/factionSyandanaProjections";
import { auditFactionCosmetics, buildFactionCosmeticReviews } from "./lib/reconcileFactionCosmetics";
import { auditFactionSigils, buildFactionSigilReviews } from "./lib/reconcileFactionSigils";
import { auditFactionRestoreBlueprints, auditFactionRestoreRecipeProjection, buildFactionRestoreReviews } from "./lib/reconcileFactionRestoreBlueprints";
import { auditFactionWeaponAugments, buildFactionWeaponAugmentReviews } from "./lib/reconcileFactionWeaponAugments";
import { auditFactionAugmentOffers, buildFactionAugmentReviews } from "./lib/reconcileFactionAugmentOffers";
import { auditLandingCraftDrops, buildLandingCraftDropReviews, reconcileLandingCraftDrops } from "./lib/reconcileLandingCraftDrops";
import { auditVaultedRelicLocations, type VaultedLocationEntry } from "./lib/reconcileVaultedRelicLocations";
import relicVaultStatus from "../src/data/_generated/relic-vault-status.v1.auto.json";
import { auditOfficialArcaneQuantities, buildOfficialArcaneQuantityReviews, auditOfficialArcaneProjections, type ArcaneProjectionCrosswalk } from "./lib/officialArcaneQuantities";
import { auditOfficialItemQuantities, buildOfficialItemQuantityReviews, protectedQuantityItems } from "./lib/officialItemQuantities";
import { hasLithG12Alias } from "./lib/catalogAcquisitionAliases";
import { refinementOptionsForFamily, VOID_TRACES_ID } from "../src/domain/items/relicRefinementInputs";
import { auditRelicRefinementRoutes, buildRelicRefinementFamilies, buildRelicRefinementReviewLedger } from "./lib/relicRefinementRoutes";
import { auditQuestBossCellSources } from "./lib/reconcileQuestBossCellSources";
import { buildOfficialModQuantityReviewLedger, auditOfficialEnemyModQuantities, auditOfficialMissionModQuantities } from "./lib/officialEnemyModQuantities";
import { auditFixedOrokinCellSources } from "./lib/reconcileFixedOrokinCellSources";
import { sha256SourceText } from "./lib/sourceTextHash";
import { auditResearchDante, VESSEL_CAPILLARIES } from "./lib/reconcileResearchDante";
import { auditAdversaryWeaponRoutes } from "./lib/adversaryWeaponRoutes";
import { auditOmniFormaSources } from "./lib/auditOmniFormaSources";
import { OMNI_FORMA_ID } from "./lib/omniFormaMarket";
import { buildSentinelMarketAliases } from "./lib/reconcileWikiMarketEvidence";
import { auditWikiMarketEvidence } from "./lib/auditWikiMarketEvidence";
import { auditPlatinumMarket, readPinnedPlatinumPrices } from "./lib/auditPlatinumMarket";
import { auditMarketBlueprints } from "./lib/auditMarketBlueprints";
import { BARO_FORMA_SOURCE, ARCHON_FORMA_SOURCE } from "./lib/reconcileFormaActivities";
import { LUA_FORMA_SOURCE, normalizeFormaContainerRows } from "./lib/reconcileFormaContainers";
import { OPERATIONAL_SUPPLY_SOURCE } from "./lib/reconcileOperationalSupply";
import { FORMA_STORE_ID, FORMA_CANONICAL_ID, hasVerifiedFormaStoreAlias, hasVerifiedOrokinBlueprintAlias } from "./lib/catalogAcquisitionAliases";
import { FORMA_ID } from "./lib/reconcileFormaMarket";
import { auditRareResourceBlueprints, auditRareResourceCraftingRecipes } from "./lib/auditRareResourceBlueprints";
import { reconcileNitainMissionSources } from "./lib/reconcileNitainMissionSources";
import { NITAIN_ID } from "./lib/nitainCredOffering";
import { buildMesoD1FormaReviews, normalizeMesoD1FormaRows, reconcileMesoD1Forma } from "./lib/reconcileMesoD1Forma";
import { reconcileRelicOpeningFacts } from "./lib/reconcileRelicOpeningFacts";
import { auditConclaveResourceTables, auditConclaveVariantSlotCrosswalk, auditUnsupportedConclaveResources,
    type ConclaveVariantSlotCrosswalkEntry, type UnsupportedConclaveResource } from "./lib/conclaveResourceRewards";
import { auditLaboratoryResources } from "./lib/laboratoryResourceRoutes";
import { auditBountySummaryCrosswalk, type BountySummaryCrosswalk } from "./lib/reconcileBountySummaries";
import { auditOfficialCacheBundles } from "./lib/auditOfficialCacheBundles";
import { buildRegionResourceSourceResearch } from "./lib/regionResourceSourceResearch";
import { buildRegionalEnemySourceCoverage } from "./lib/regionalEnemySourceCoverage";
import { buildNonItemDispositions } from "./lib/nonItemDispositions";
import { auditRegionalBossResourceRoutes } from "./lib/regionalBossResourceRoutes";
import { auditRegionalEnemyResourceRoutes } from "./lib/regionalEnemyResourceRoutes";
import { SOURCE_INDEX_BASE } from "../src/catalog/sources/sourceCatalogBuilder";
import { auditRegionalResourceFacts, loadIndependentRegionalMissionPickups } from "./lib/auditRegionalResourceFacts";
import { auditCoreResourceFacts } from "./lib/reconcileCoreResourceFacts";
import { buildLandingCraftRewardIndex } from "./lib/landingCraftRewardIndex";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { blueprintAuditCorpus } from "./lib/auditWarframeBlueprintRoutes";
import { FACTION_AUGMENT_RANKS, FACTION_SIGIL_RANKS } from "../src/domain/catalog/syndicates/factionAugmentRanks";
import { hasVerifiedWikiVendorTable, readWikiVendorListing, wikiVendorListingLocator, type WikiVendorTable } from "../src/domain/items/wikiVendorOfferFacts";
import { gunzipSync, gzipSync } from "node:zlib";
import { FULL_CATALOG, FULL_CATALOG_BASE, applyGeneratedItemOverrides } from "../src/domain/catalog/loadFullCatalog";
import { PRODUCTION_CRAFTING_RECIPES } from "../src/domain/items/productionFarmingRecipes";
import type { AcquisitionRoute, NormalizedAcquisitionRouteDataset, SourceEvidence } from "../src/domain/items/normalizedFarmingData";
import { routeSemanticMatchKey } from "./lib/normalizedAcquisitionRoutes";
import { researchFingerprint } from "./lib/researchFingerprint";
import { acquisitionDependencyPaths } from "./lib/acquisitionDependencyPaths";
import { CANDIDATE_RECIPE_SNAPSHOT_PATH } from "./lib/acquisitionCandidateSnapshot";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { buildBoundedCoreResourceReviews, buildRelicOpeningReviews, validateBoundedCertification, validateBoundedReviewLedger, type BoundedCertification, type BoundedReviewLedger } from "./lib/boundedAcquisitionCertifications";

const hashText = sha256SourceText;
const candidate = process.argv.includes("--candidate");
const currentMain = process.argv.includes("--current-main");
const prefix = candidate ? "candidate" : currentMain ? "current-main" : "baseline";
const baseCommit = currentMain ? "c76cedf4dfbcbff49242c74205b7eb015e7dcf62" : "54eea79a168747c2e6124b9d162d778914f87c82";
async function snapshot(path: string): Promise<Buffer> {
    return candidate ? readFile(path) : execFileSync("git", ["show", `${baseCommit}:${path}`], { maxBuffer: 64 * 1024 * 1024 });
}
const routeBytes = gunzipSync(await snapshot("public/data/acquisition-routes.v2.auto.json.gz"));
const routes = (JSON.parse(routeBytes.toString("utf8")) as NormalizedAcquisitionRouteDataset).acquisitionRoutes;

const releaseReviewScope = "reaudit-v2-verified-route";
const validFingerprint = (value: string | undefined) => value !== undefined && /^[a-f0-9]{64}$/.test(value);
type FingerprintChange = { from: string; to: string };
type ItemFingerprintChange = FingerprintChange & { itemId: string };
type Dec26ReleaseReconcile = {
    schemaVersion: number;
    reason: string;
    migrations: Array<FingerprintChange & { key: string; scope: string; previousStatus?: string; currentStatus?: string }>;
    archivedReviews: Array<{ review: { key: string; itemId: string; sourceId: string; fingerprint: string; scope: string }; reason: string }>;
    addedReviewKeys: string[];
    grandmotherRouteMigrations: Array<FingerprintChange & { currentRouteId: string }>;
    priorResearchDanteUnlockRoutes: AcquisitionRoute[];
    coverageMigrations: Array<ItemFingerprintChange & {
        previousReviewFingerprint: string;
        historicalProjectionFingerprint?: string;
        preDec23Projection: { previousRoutes: AcquisitionRoute[]; addedRouteIds: string[] };
    }>;
    dec22CertificationBridge: { previousCommit: string; currentCommit: string; migrations: ItemFingerprintChange[] };
    certificationMigrations: Array<ItemFingerprintChange & { previousReviewKeys?: string[]; currentReviewKeys?: string[] }>;
    archivedCertifications: Array<{ certification: { itemId: string; fingerprint: string; reviewKeys: string[] }; reason: string }>;
};
const dec26ReleaseReconcile = candidate ? JSON.parse(await readFile(
    "scripts/data/acquisition-overhaul/dec26-release-reconcile-migration.v1.json", "utf8")) as Dec26ReleaseReconcile : null;
const dec26ReconcileByKey = new Map(dec26ReleaseReconcile?.migrations.map(m => [m.key, m]));
const dec26ArchivedByKey = new Map(dec26ReleaseReconcile?.archivedReviews.map(a => [a.review.key, a.review]));
const dec26CoverageByItem = new Map(dec26ReleaseReconcile?.coverageMigrations.map(m => [m.itemId, m]));
const dec26CertificationByItem = new Map(dec26ReleaseReconcile?.certificationMigrations.map(m => [m.itemId, m]));
const dec26GrandmotherById = new Map(dec26ReleaseReconcile?.grandmotherRouteMigrations.map(m => [m.currentRouteId, m]));

function followDec26Reconcile(key: string, fingerprint: string): string {
    const entry = dec26ReconcileByKey.get(key);
    return entry?.from === fingerprint ? entry.to : fingerprint;
}

function followDec26Coverage(itemId: string, fingerprint: string): string {
    const entry = dec26CoverageByItem.get(itemId);
    return entry?.from === fingerprint ? entry.to : fingerprint;
}

// Earlier coverage audits compared a historical cache projection, not the live inventory.
function releaseCoverageProjection(itemId: string, fingerprint: string): string {
    const entry = dec26CoverageByItem.get(itemId);
    if (entry?.from === fingerprint && entry.historicalProjectionFingerprint) return entry.historicalProjectionFingerprint;
    return followDec26Coverage(itemId, fingerprint);
}

function followDec26Certification(itemId: string, fingerprint: string): string {
    const entry = dec26CertificationByItem.get(itemId);
    return entry?.from === fingerprint ? entry.to : fingerprint;
}

function verifyPinnedWikiReceipt(evidence: SourceEvidence): boolean {
    if (evidence.source !== "warframe-wiki" || evidence.confidence !== "verified" || !evidence.locator || !evidence.field
        || !evidence.sourceRevision?.startsWith("revid:") || !evidence.recordKey) return false;
    const rev = Number(evidence.sourceRevision.slice("revid:".length));
    const match = /^https:\/\/wiki\.warframe\.com\/w\/([^?#]+)\?oldid=(\d+)/.exec(evidence.sourceUrl ?? "");
    if (!match || Number(match[2]) !== rev) return false;
    const title = decodeURIComponent(match[1]!).replaceAll("_", " ");
    if (title.startsWith("Module:")) {
        const mod = blueprintAuditCorpus.getLuaModule("warframe_wiki", title);
        return Boolean(mod && mod.revid === rev && mod.sha256 === evidence.recordKey);
    }
    const page = blueprintAuditCorpus.getPageObservation("warframe_wiki", title);
    return Boolean(page && page.revid === rev && page.sha256 === evidence.recordKey && evidence.field
        && evidence.field.split("\n").every(line => page.fullAcquisitionSections.some(s =>
            s.wikitext.includes(line) || s.plainText.includes(line) || s.heading === line)));
}

function hasExpectedEvidence(actual: readonly SourceEvidence[], expected: readonly SourceEvidence[]): boolean {
    return expected.every(proof => actual.some(item => isDeepStrictEqual(item, proof)));
}

const wikiVendorTables = blueprintAuditCorpus.getParsedLuaModule<{ Vendors?: Record<string, WikiVendorTable> }>(
    "warframe_wiki", "Module:Vendors/data")?.Vendors;

function hasVerifiedSyndicateModuleListing(
    route: AcquisitionRoute,
    factionName: string,
    expectedType: "Mod" | "Gear",
    expectedRank: number,
    expectedTitle: string,
): boolean {
    if (!hasVerifiedWikiVendorTable(route)) return false;
    const parsed = /^wiki-vendors\/([^/]+)\/([1-9]\d*)$/.exec(route.context.tableId ?? "");
    if (!parsed || decodeURIComponent(parsed[1]!) !== factionName) return false;
    const index = Number(parsed[2]);
    const table = wikiVendorTables?.[factionName];
    const row = readWikiVendorListing(table?.Offerings?.[index - 1], table?.Ranks);
    if (!row || row.type !== expectedType || row.quantity !== route.quantityMin || row.quantity !== route.quantityMax
        || row.price !== route.costs[0]?.amount || row.prerequisite !== expectedRank || row.rankTitle !== expectedTitle)
        return false;
    const label = route.rewardAlias.value.replace(/^\d+x /, "").replace(/ \([^()]+\)$/, "");
    if (row.name.toLowerCase() !== label.toLowerCase()
        && !(label === "Gaseous Quake" && row.name === "Resonating Quake")) return false;
    const quote = `${row.name} (${row.type}), quantity ${row.quantity}; ${row.price} Standing; Rank ${row.prerequisite}: ${row.rankTitle}`;
    const locator = wikiVendorListingLocator(factionName, index);
    return route.evidence.some(e => e.locator === locator && e.field === quote);
}

function sameCosts(a: AcquisitionRoute["costs"], b: AcquisitionRoute["costs"]): boolean {
    if (a.length !== b.length) return false;
    if (isDeepStrictEqual(a, b)) return true;
    const unmatched = [...b];
    return a.every(cost => {
        const index = unmatched.findIndex(other => isDeepStrictEqual(cost, other));
        if (index < 0) return false;
        unmatched.splice(index, 1);
        return true;
    });
}

function restorePreCleanupEvidence(evidence: AcquisitionRoute["evidence"][number]): AcquisitionRoute["evidence"][number] {
    const {
        authorityLabel: _authorityLabel,
        sourceRevision: _sourceRevision,
        retrievedAt: _retrievedAt,
        locator: _locator,
        ...rest
    } = evidence;
    void _authorityLabel;
    void _sourceRevision;
    void _retrievedAt;
    void _locator;
    if (rest.source === "overframe" && rest.confidence === "inferred" && !rest.sourceUrl
        && (rest.dataset === "external/overframe-gg/items.json" || rest.dataset === "Tenno-Hub canonical catalog")) {
        return { ...rest, sourceUrl: "https://github.com/Appl3Tree/Tenno-Hub" };
    }
    return rest;
}

function restorePreCleanupRoute(route: AcquisitionRoute): AcquisitionRoute {
    const {
        disagreements: _disagreements,
        repeatability: _repeatability,
        tradeEligibility: _tradeEligibility,
        ...restRoute
    } = route;
    void _disagreements;
    void _repeatability;
    void _tradeEligibility;
    return {
        ...restRoute,
        rewardAlias: {
            ...route.rewardAlias,
            evidence: restorePreCleanupEvidence(route.rewardAlias.evidence),
        },
        evidence: route.evidence
            .filter(e => e.source !== "fandom-wiki")
            .map(restorePreCleanupEvidence),
    };
}

if (candidate) {
    auditAdversaryWeaponRoutes(routes, FULL_CATALOG.recordsById);
    const perita = JSON.parse((await readFile("scripts/data/acquisition-overhaul/perita-projection-crosswalk.v1.auto.json")).toString("utf8")) as { entries: PeritaProjection[]; officialSha256: string };
    const peritaOfficial = JSON.parse(gunzipSync(await readFile("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8"));
    if (perita.officialSha256 !== peritaOfficial.sha256 || peritaOfficial.sha256 !== PERITA_OFFICIAL_SHA256) throw new Error("Stale Perita official snapshot");
    auditPeritaProjections(perita.entries, routes, peritaOfficial.rows);
    const jade = JSON.parse((await readFile("scripts/data/acquisition-overhaul/jade-projection-crosswalk.v1.auto.json")).toString("utf8")) as { entries: JadeProjection[]; officialSha256: string };
    if (jade.officialSha256 !== peritaOfficial.sha256) throw new Error("Stale Jade official snapshot");
    auditJadeAscension(jade.entries, routes, peritaOfficial.rows);
    auditJadeWeapons(routes, peritaOfficial.rows);
    auditJadeQuest(routes);
    auditVayHekMods(routes, peritaOfficial.rows);
    auditBailiffFlow(routes, peritaOfficial.rows);
    const fury = JSON.parse((await readFile("scripts/data/acquisition-overhaul/hydrolyst-fury-crosswalk.v1.auto.json")).toString("utf8")) as FuryCrosswalk & { officialSha256: string };
    if (fury.officialSha256 !== peritaOfficial.sha256) throw new Error("Stale Hydrolyst Fury snapshot");
    auditHydrolystFury(routes, peritaOfficial.rows, fury);
    const syzygy = JSON.parse((await readFile("scripts/data/acquisition-overhaul/syzygy-mod-table-crosswalk.v1.auto.json")).toString("utf8")) as { entries: SyzygyProjection[]; officialSha256: string };
    if (syzygy.officialSha256 !== peritaOfficial.sha256) throw new Error("Stale Syzygy snapshot");
    auditSyzygyTables(routes, peritaOfficial.rows, syzygy.entries);
    const linked = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/linked-enemy-mod-crosswalk.v1.auto.json.gz")).toString("utf8")) as { officialSha256: string; entries: LinkedProjection[] };
    if (linked.officialSha256 !== peritaOfficial.sha256) throw new Error("Stale linked enemy snapshot");
    const linkedRows = linkOfficialModTables(peritaOfficial.rows, JSON.parse((await readFile("external/warframe-drop-data/raw/enemyModTables.json")).toString("utf8")));
    auditLinkedEnemyMods(routes, linkedRows, linked.entries);
    auditDistinctEnemyModTables(routes, linkedRows);
    const [wikiMarket, allItems, platinumCrosswalk, exportWeapons, exportWarframes] = await Promise.all([
        readFile("scripts/data/acquisition-overhaul/wiki-market-evidence.v1.json"),
        readFile("external/warframe-items/raw/All.json"),
        readFile("scripts/data/acquisition-overhaul/platinum-market-crosswalk.v1.auto.json"),
        readFile("external/warframe-public-export-plus/raw/ExportWeapons.json"),
        readFile("external/warframe-public-export-plus/raw/ExportWarframes.json"),
    ]);
    const platinumPrices = readPinnedPlatinumPrices(exportWeapons, exportWarframes);
    auditWikiMarketEvidence(routes, wikiMarket, platinumPrices);
    auditPlatinumMarket(routes, allItems, platinumCrosswalk, platinumPrices);
    auditMarketBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"));
    const operational = routes.filter(r => r.sourceId === OPERATIONAL_SUPPLY_SOURCE
        && r.evidence.some(e => e.dataset === "Warframe Wiki: Operational Supply"));
    const costAmount = (r: typeof routes[number], currencyId: string) => r.costs.find(c => c.currencyId === currencyId)?.amount;
    if (operational.length !== 41 || operational.some(r => r.quantityMin !== 1 || r.quantityMax !== 1
        || r.costsDisposition !== "known" || r.costs.length !== 2
        || costAmount(r, "currency:standing/operational-supply") === undefined
        || costAmount(r, "currency:credits") === undefined
        || classifyRouteAvailability(r) !== "event-limited"
        || (r.availability !== "unknown" && !(r.availability === "available" && r.repeatability === "event-limited"))
        || !(r.context.vendorId?.includes("nakak") || r.context.vendorId === OPERATIONAL_SUPPLY_SOURCE)))
        throw new Error("Operational Supply event listings changed.");
    const formaSupply = operational.find(r => r.rewardItemId === FORMA_ID);
    if (!formaSupply || costAmount(formaSupply, "currency:standing/operational-supply") !== 3000
        || costAmount(formaSupply, "currency:credits") !== 5000)
        throw new Error("Operational Supply Forma cost changed.");
    const formaContainers = routes.filter(r => r.rewardItemId === FORMA_ID
        && r.evidence.some(e => e.dataset === "Warframe Wiki: Forma Containers"));
    const luaContainer = formaContainers.find(r => r.sourceId === LUA_FORMA_SOURCE);
    if (formaContainers.length !== 5 || !luaContainer || luaContainer.chance.kind !== "conditional"
        || luaContainer.chance.value !== 0.5 || luaContainer.chance.trigger.kind !== "known"
        || luaContainer.chance.trigger.value !== 0.25 || !luaContainer.prerequisites.some(p => p.id === "quest_the_second_dream")
        || formaContainers.some(r => r.quantityMin !== 1 || classifyRouteAvailability(r) !== "permanent")
        || formaContainers.filter(r => r.sourceId !== LUA_FORMA_SOURCE).some(r => r.chance.kind !== "known" || r.chance.value !== 1))
        throw new Error("Forma container variants changed.");
    const baroForma = routes.find(r => r.rewardItemId === FORMA_ID && r.sourceId === BARO_FORMA_SOURCE);
    const archonForma = routes.find(r => r.rewardItemId === FORMA_ID && r.sourceId === ARCHON_FORMA_SOURCE);
    const sortieForma = routes.find(r => r.rewardItemId === FORMA_ID && r.sourceId === "data:sortie");
    const icebindForma = routes.find(r => r.rewardItemId === FORMA_ID && r.sourceId === "data:transient/the-icebind-frozen-chests");
    const cervantesForma = routes.find(r => r.rewardItemId === FORMA_ID && r.sourceId === "data:node/earth/cervantes-caches");
    if (!baroForma || baroForma.quantityMin !== 2 || baroForma.costs[0]?.currencyId !== "currency:credits"
        || baroForma.costs[0]?.amount !== 50000 || baroForma.chance.kind !== "known" || baroForma.chance.value !== 0.1
        || !archonForma || archonForma.quantityMin !== 3 || archonForma.chance.kind !== "known" || archonForma.chance.value !== 0.025
        || !sortieForma || sortieForma.quantityMin !== 1 || !sortieForma.prerequisites.some(p => p.id === "mastery_rank_5")
        || !icebindForma || icebindForma.quantityMin !== 1 || !icebindForma.prerequisites.some(p => p.id === "quest_whispers_in_the_walls")
        || !cervantesForma || cervantesForma.context.rotation !== "C" || cervantesForma.quantityMin !== 1
        || [baroForma, archonForma, sortieForma, icebindForma].some(r => classifyRouteAvailability(r) !== "rotational"))
        throw new Error("Forma activity rewards or access changed.");
    auditRegionalResourceFacts(routes, { independentPickups: loadIndependentRegionalMissionPickups() });
    const earthPlants = buildEarthPlantGathering(JSON.parse(await readFile("external/warframe-items/raw/Resources.json", "utf8")),
        FULL_CATALOG.recordsById, SOURCE_INDEX_BASE);
    const regionalPlants = buildRegionalPlantGathering(JSON.parse(await readFile("external/warframe-items/raw/Resources.json", "utf8")),
        FULL_CATALOG.recordsById, SOURCE_INDEX_BASE);
    const actualRegionalPlants = routes.filter(r => r.sourceId.startsWith("data:plant/") && r.sourceId !== "data:plant/earth/grineer-forest");
    const regionalPlantFacts = (r: typeof routes[number]) => researchFingerprint({ ...r, id: undefined,
        evidence: [...r.evidence].sort((a,b) => researchFingerprint(a).localeCompare(researchFingerprint(b))) });
    if (actualRegionalPlants.length !== regionalPlants.length || regionalPlants.some(r =>
        !actualRegionalPlants.some(a => regionalPlantFacts(a) === regionalPlantFacts(r))))
        throw new Error("Regional plant gathering facts changed.");
    const actualEarthPlants = routes.filter(r => r.sourceId === "data:plant/earth/grineer-forest");
    const plantFacts = (r: typeof routes[number]) => researchFingerprint({ ...r, id: undefined,
        evidence: [...r.evidence].sort((a,b) => researchFingerprint(a).localeCompare(researchFingerprint(b))) });
    if (actualEarthPlants.length !== earthPlants.length || earthPlants.some(r =>
        !actualEarthPlants.some(a => plantFacts(a) === plantFacts(r))))
        throw new Error("Earth plant gathering facts changed.");
    const containerOfficial = JSON.parse(gunzipSync(await readFile("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
        rows: Parameters<typeof buildSalvageContainerRoutes>[0]; sha256: string };
    const expectedSalvageContainers = buildSalvageContainerRoutes(containerOfficial.rows, containerOfficial.sha256, FULL_CATALOG.recordsById, SOURCE_INDEX_BASE);
    const actualSalvageContainers = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Salvage"
        && r.evidence.some(e => e.field === "Container Region Resource trigger and table selection"));
    const containerFacts = (r: typeof routes[number]) => JSON.stringify([r.rewardItemId, r.sourceId, r.sourceKind,
        r.context, r.quantityMin, r.quantityMax, r.chance, r.prerequisites, r.availability]);
    if (actualSalvageContainers.length !== expectedSalvageContainers.length || expectedSalvageContainers.some(expected =>
        !actualSalvageContainers.some(actual => containerFacts(actual) === containerFacts(expected))))
        throw new Error("Salvage container facts changed.");
    const progressionForma = routes.filter(r => r.id.startsWith("route:forma-progression/"));
    const progressionById = new Map(progressionForma.map(r => [r.id.split("/").at(-1), r]));
    const teshin = progressionById.get("teshin"), hex = progressionById.get("hex"), acrithis = progressionById.get("acrithis");
    if (progressionForma.length !== 7 || !teshin || teshin.quantityMin !== 3 || teshin.costs[0]?.amount !== 75
        || !hex || hex.rewardItemId !== FORMA_ID || !hex.prerequisites.some(p => p.id === "quest_the_lotus_eaters")
        || !acrithis || acrithis.costs[0]?.amount !== 10 || classifyRouteAvailability(teshin) !== "rotational"
        || classifyRouteAvailability(acrithis) !== "rotational" || classifyRouteAvailability(hex) !== "unknown"
        || ["calendar-built", "calendar-blueprint"].some(id => progressionById.get(id)?.chance.kind !== "unknown"
            || classifyRouteAvailability(progressionById.get(id)!) !== "rotational")
        || progressionById.get("tribute-blueprint")?.quantityMax !== 9
        || progressionById.get("tribute-evergreen")?.quantityMin !== 3)
        throw new Error("Forma progression rewards changed.");
    const omniOffers = routes.filter(r => r.rewardItemId === OMNI_FORMA_ID && r.sourceId === "data:market/platinum");
    if (omniOffers.length !== 2 || ![[1, 80], [3, 150]].every(([quantity, price]) => omniOffers.some(r =>
        r.quantityMin === quantity && r.quantityMax === quantity && r.costs[0]?.amount === price
        && classifyRouteAvailability(r) === "permanent"))) throw new Error("Omni Forma Market offers changed.");
    const formaOffers = routes.filter(r => r.rewardItemId === FORMA_ID && r.sourceId === "data:market/platinum");
    if (FULL_CATALOG.recordsById[FORMA_ID]?.displayName !== "Forma" || formaOffers.length !== 2
        || ![[1, 20], [3, 35]].every(([quantity, price]) => formaOffers.some(r => r.quantityMin === quantity
            && r.quantityMax === quantity && r.costs.length === 1 && r.costs[0]?.currencyId === "currency:platinum"
            && r.costs[0]?.amount === price && classifyRouteAvailability(r) === "permanent")))
        throw new Error("Forma identity or Market offers changed.");
    const historicalNitain = routes.filter(r => r.rewardItemId === NITAIN_ID && (r.sourceId === "data:alert/wolf-hunt-2019-1"
        || r.sourceId === "data:promotion/twitch-december-2018"));
    const wolfHunt = historicalNitain[0];
    if (historicalNitain.length !== 1 || !wolfHunt || wolfHunt.sourceId !== "data:alert/wolf-hunt-2019-1" || wolfHunt.sourceKind !== "alert"
        || wolfHunt.quantityMin !== 10 || wolfHunt.quantityMax !== 10 || wolfHunt.chance.kind !== "known" || wolfHunt.chance.value !== 1
        || wolfHunt.chance.semantics !== "guaranteed" || wolfHunt.repeatability !== "one-time"
        || wolfHunt.context.stageLabel !== "First mission completion inbox" || wolfHunt.context.availabilityWindow !== "2019-05-10 – 2019-05-13"
        || !wolfHunt.prerequisites.some(gate => gate.id === "nightwave_rank_5") || classifyRouteAvailability(wolfHunt) !== "retired"
        || !wolfHunt.evidence.some(e => e.source === "warframe-wiki" && e.sourceRevision === "revid:2815585"
            && e.locator === "Tactical Alert/Archive#Lead[tacalert_alert_WolfHunt2019]"
            && e.field?.includes("Attached: {{Resource|Nitain Extract}} (10x)"))) throw new Error("Historical Nitain routes changed.");
    const nitain = routes.filter(r => r.rewardItemId === NITAIN_ID && r.sourceId === "data:nightwave/cred-offerings");
    const offer = nitain[0];
    if (nitain.length !== 1 || !offer || offer.quantityMin !== 5 || offer.quantityMax !== 5
        || offer.costs.length !== 1 || offer.costs[0]?.currencyId !== "currency:nightwave-cred" || offer.costs[0]?.amount !== 15
        || classifyRouteAvailability(offer) !== "permanent" || !offer.prerequisites.some(p => p.id === "activity_nightwave"))
        throw new Error("Nitain evergreen offering changed.");

    const official = JSON.parse(gunzipSync(await readFile("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8"));
    auditCoreResourceFacts(routes, official.rows, official.sha256,
        JSON.parse(await readFile("external/warframe-items/raw/Node.json", "utf8")));
    normalizeFormaContainerRows(official.rows);
    auditOmniFormaSources(routes, official.rows);
    const nitainMissions = reconcileNitainMissionSources(routes, official.rows, official.sha256);
    const nitainMissionIds = new Set(nitainMissions.reviewed);
    for (const route of routes.filter(r => nitainMissionIds.has(r.id))) {
        if (route.quantityMin !== 1 || route.quantityMax !== 1 || !["known", "partially-known"].includes(route.prerequisitesDisposition)
            || !route.prerequisites.length || route.context.isEvent !== (route.sourceId.startsWith("data:bounty/") || route.sourceId.startsWith("data:transient/")))
            throw new Error("Nitain mission access changed: " + route.id);
    }
    normalizeMesoD1FormaRows(official.rows);
    const mesoLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/meso-d1-forma-reviews.v1.auto.json.gz")).toString("utf8"));
    const mesoReviews = buildMesoD1FormaReviews(routes);
    if (mesoReviews.length !== 8 || JSON.stringify(mesoLedger) !== JSON.stringify({schemaVersion: 1, reviews: mesoReviews}))
        throw new Error("Stale Meso D1 Forma reviews.");
    const formaRoutes = reconcileMesoD1Forma(routes, official.rows, official.sha256);
    const nitainCrosswalk = JSON.parse(await readFile("scripts/data/acquisition-overhaul/nitain-enemy-crosswalk.v1.auto.json", "utf8")) as {
        schemaVersion: number; sourceSha256: string; crosswalk: Array<{ originalId: string; originalSourceId: string; fingerprint: string; canonicalId: string }>;
    };
    const nitainById = new Map(routes.map(r => [r.id, r]));
    if (nitainCrosswalk.schemaVersion !== 1 || nitainCrosswalk.sourceSha256 !== official.sha256
        || nitainCrosswalk.crosswalk.length !== 2 || new Set(nitainCrosswalk.crosswalk.map(e => e.originalId)).size !== 2)
        throw new Error("Invalid Nitain enemy crosswalk.");
    for (const entry of nitainCrosswalk.crosswalk) {
        const route = nitainById.get(entry.canonicalId);
        if (nitainById.has(entry.originalId) || !/^[a-f0-9]{64}$/.test(entry.fingerprint)
            || !route || route.rewardItemId !== NITAIN_ID || !entry.originalSourceId.startsWith("data:enemydrop/")
            || route.chance.kind !== "conditional" || route.chance.value !== 0.0258
            || route.chance.trigger.kind !== "known" || route.chance.trigger.value !== 0.05
            || route.quantityMin !== 1 || route.quantityMax !== 1 || classifyRouteAvailability(route) !== "permanent")
            throw new Error("Stale Nitain enemy crosswalk: " + entry.originalId);
    }
    const beacon = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Restoratives/Consumable/AssassinBaitD"
        && r.sourceId === "data:nightwave/cred-offerings");
    if (beacon.length !== 1 || beacon[0]?.costs[0]?.amount !== 50 || beacon[0]?.quantityMin !== 1
        || classifyRouteAvailability(beacon[0]) !== "permanent") throw new Error("Wolf Beacon offer changed.");

    const relicBytes = await readFile("external/warframe-items/raw/Relics.json");
    const relicFacts = reconcileRelicOpeningFacts(formaRoutes, relicBytes);
    const vaultedCrosswalk = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/vaulted-relic-location-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
        schemaVersion: number; officialSha256: string; vaultSnapshotSha256: string; relicDefinitionsSha256: string;
        vaultSource: string; officialSource: string; entries: VaultedLocationEntry[];
    };
    if (vaultedCrosswalk.schemaVersion !== 1 || vaultedCrosswalk.officialSha256 !== official.sha256
        || vaultedCrosswalk.vaultSnapshotSha256 !== relicVaultStatus.sha256 || vaultedCrosswalk.vaultSource !== relicVaultStatus.source
        || vaultedCrosswalk.relicDefinitionsSha256 !== sha256SourceText(relicBytes.toString("utf8"))
        || vaultedCrosswalk.officialSource !== "https://www.warframe.com/droptables") throw new Error("Stale vaulted relic crosswalk.");
    auditVaultedRelicLocations(vaultedCrosswalk.entries, routes, official.rows, JSON.parse(relicBytes.toString("utf8")), relicVaultStatus);
    const isolationRelics = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/isolation-vault-relic-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
        schemaVersion: number; officialSha256: string; relicDefinitionsSha256: string; officialSource: string; entries: VaultRelicSummary[] };
    if (isolationRelics.schemaVersion !== 1 || isolationRelics.officialSha256 !== official.sha256
        || isolationRelics.relicDefinitionsSha256 !== sha256SourceText(relicBytes.toString("utf8"))
        || isolationRelics.officialSource !== "https://www.warframe.com/droptables") throw new Error("Stale Isolation Vault relic crosswalk.");
    auditIsolationVaultRelicSummaries(isolationRelics.entries, routes, official.rows, JSON.parse(relicBytes.toString("utf8")));
    const relicReport = JSON.parse(await readFile("scripts/data/acquisition-overhaul/relic-opening-facts.v1.auto.json", "utf8"));
    if (JSON.stringify(relicFacts.report) !== JSON.stringify(relicReport)
        || JSON.stringify(relicFacts.routes) !== JSON.stringify(routes))
        throw new Error("Relic opening facts disagree with pinned definitions.");
    const relicCrosswalk = JSON.parse(await readFile("scripts/data/acquisition-overhaul/legacy-relic-crosswalk.v1.auto.json", "utf8")) as {
        schemaVersion: number; sourceSha256: string; entries: import("./lib/reconcileLegacyRelicViews").RelicCrosswalkEntry[];
    };
    const definitions = new Map<string, { name: string; rewards: Array<{ chance: number; item: { uniqueName: string } }> }>(
        JSON.parse(relicBytes.toString("utf8")).map((d: { uniqueName: string }) => [d.uniqueName, d]));
    const byId = new Map(routes.map(r => [r.id, r]));
    if (relicCrosswalk.schemaVersion !== 1 || relicCrosswalk.sourceSha256 !== relicFacts.report.sourceSha256
        || new Set(relicCrosswalk.entries.map(e => e.originalId)).size !== relicCrosswalk.entries.length
        || new Set(relicCrosswalk.entries.map(e => e.canonicalId)).size !== relicCrosswalk.entries.length) throw new Error("Invalid relic relicCrosswalk.");
    for (const e of relicCrosswalk.entries) {
        const target = byId.get(e.canonicalId), definition = definitions.get(e.definitionPath);
        if (byId.has(e.originalId) || !/^[a-f0-9]{64}$/.test(e.originalFingerprint)
            || !e.originalSourceId.startsWith("data:alecaframe-relic-") || !target || target.sourceId !== e.canonicalSourceId
            || target.rewardItemId !== e.rewardItemId || target.context.refinement !== e.refinement
            || target.context.tableId !== "relic-opening/" + e.definitionPath || target.inputs[0]?.itemId !== "items:" + e.definitionPath
            || target.chance.kind !== "known" || Math.abs(target.chance.value - e.chance) > 1e-6
            || !definition?.rewards.some(r => e.rewardItemId.endsWith(":" + r.item.uniqueName) && Math.abs(r.chance / 100 - e.chance) <= 1e-6))
            throw new Error("Stale relic relicCrosswalk: " + e.originalId);
    }
    const g12 = JSON.parse(await readFile("scripts/data/acquisition-overhaul/lith-g12-crosswalk.v1.auto.json", "utf8")) as {
        schemaVersion: number; sourceSha256: string; marketId: string;
        entries: Array<{ originalId: string; originalSourceId: string; fingerprint: string; canonicalId: string; definitionPath: string }>;
    };
    const inventoryIds = JSON.parse(await readFile("src/data/_generated/farming-relic-inventory-ids.v1.auto.json", "utf8")) as Record<string, string[]>;
    const g12Ids = inventoryIds["data:relic/lith/g12"] ?? [];
    if (g12.schemaVersion !== 1 || g12.sourceSha256 !== relicFacts.report.sourceSha256 || !g12.marketId
        || g12.entries.length !== 48 || new Set(g12.entries.map(e => e.originalId)).size !== 48 || g12Ids.length !== 8)
        throw new Error("Invalid Lith G12 crosswalk.");
    for (const e of g12.entries) {
        const target = byId.get(e.canonicalId);
        const original = definitions.get(e.definitionPath) as (typeof definitions extends Map<string, infer T> ? T : never) & { marketInfo?: { id?: string } } | undefined;
        const primaryPath = target?.context.tableId?.slice("relic-opening/".length);
        const primary = primaryPath ? definitions.get(primaryPath) : undefined;
        if (byId.has(e.originalId) || !e.originalSourceId.startsWith("data:alecaframe-relic-")
            || !/^[a-f0-9]{64}$/.test(e.fingerprint) || !target || target.sourceId !== "data:relic/lith/g12"
            || !original || original.marketInfo?.id !== g12.marketId || !g12Ids.includes("items:" + e.definitionPath)
            || !primary || researchFingerprint(primary.rewards) !== researchFingerprint(original.rewards)
            || !original.rewards.some(r => target.rewardItemId.endsWith(":" + r.item.uniqueName)
                && target.chance.kind === "known" && Math.abs(target.chance.value - r.chance / 100) <= 1e-6))
            throw new Error("Stale Lith G12 crosswalk: " + e.originalId);
    }
    const restoreRecipeBytes = await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json");
    const researchTitle = "Module:Research/data";
    const research = blueprintAuditCorpus.getParsedLuaModule<{ Research?: Record<string, { Lab?: string }> }>(
        "warframe_wiki", researchTitle)?.Research;
    const labFacts: Readonly<Record<string, readonly [string, string]>> = {
        "data:dojo/chem-lab": ["Grineer", "Chem Lab"],
        "data:dojo/energy-lab": ["Corpus", "Energy Lab"],
        "data:dojo/bio-lab": ["Infested", "Bio Lab"],
        "data:clan/tenno-lab": ["Tenno", "Tenno Lab"],
    };
    function auditClanReplication(expected: AcquisitionRoute, key: string, price: number | undefined, quote: string, locator: string, pageTitle: string) {
        const [moduleLab, lab] = labFacts[expected.sourceId]!;
        const matches = routes.filter(r => r.rewardItemId === expected.rewardItemId);
        const shipped = matches[0];
        const cipher = expected.rewardItemId === CIPHER_BATCH_ID;
        const proofs = price === undefined ? expected.evidence.filter(e => e.source === "public-export") : expected.evidence;
        const labReceipt = shipped?.evidence.find(e => e.dataset === `Warframe Wiki: ${researchTitle}`
            && e.locator === `${researchTitle}#Research[${key}].Lab`
            && e.field === (cipher ? expected.rewardAlias.value : `${key} — ${moduleLab} Lab`) && verifyPinnedWikiReceipt(e));
        const itemReceipt = shipped?.evidence.find(e => e.dataset === `Warframe Wiki: ${pageTitle}`
            && e.locator === locator && e.field === quote && verifyPinnedWikiReceipt(e));
        const aliasReceipt = cipher ? labReceipt : itemReceipt;
        if (matches.length !== 1 || !shipped || research?.[key]?.Lab !== moduleLab || !labReceipt || !itemReceipt || !aliasReceipt
            || shipped.sourceId !== expected.sourceId || shipped.sourceKind !== expected.sourceKind
            || !isDeepStrictEqual(shipped.context, { vendorId: expected.sourceId, locationLabel: `Clan Dojo (${lab})`, variant: "Replicate after clan research" })
            || !isDeepStrictEqual(shipped.rewardAlias, { ...expected.rewardAlias, sourceDataset: aliasReceipt.dataset, evidence: aliasReceipt })
            || shipped.quantityMin !== expected.quantityMin || shipped.quantityMax !== expected.quantityMax
            || !isDeepStrictEqual(shipped.chance, expected.chance) || shipped.inputDisposition !== expected.inputDisposition
            || !isDeepStrictEqual(shipped.inputs, expected.inputs) || shipped.availability !== expected.availability
            || !isDeepStrictEqual(shipped.costs, price === undefined ? [] : expected.costs)
            || shipped.costsDisposition !== (price === undefined ? "unknown" : expected.costsDisposition)
            || (price !== undefined && expected.costs[0]?.amount !== price)
            || shipped.prerequisitesDisposition !== "known" || !isDeepStrictEqual(shipped.prerequisites, [
                ...expected.prerequisites, { kind: "clan-research", id: `clan_research_${expected.sourceId.split("/").at(-1)}` },
            ]) || !hasExpectedEvidence(shipped.evidence, proofs))
            throw new Error("Invalid Clan research route: " + expected.rewardItemId);
    }
    for (const expected of buildClanRestoreResearchRoutes(restoreRecipeBytes, FULL_CATALOG.recordsById)) {
        const restore = CLAN_RESTORE_BLUEPRINTS.find(entry => entry.id === expected.rewardItemId)!;
        const title = restore.wiki.replaceAll("_", " ");
        const size = restore.quantity === 100 ? "Large" : "Medium";
        const label = restore.baseName.slice(0, -" Blueprint".length);
        const lab = labFacts[restore.sourceId]![1];
        const section = blueprintAuditCorpus.getPageObservation("warframe_wiki", title)?.fullAcquisitionSections
            .find(s => s.headingPath === `Acquisition > ${size}`);
        const line = section?.wikitext.split("\n").find(text => text.includes(`[[Research/${lab}|${lab}]]`)
            && (size === "Medium" ? text.includes(`1x and 10x ${label} can be acquired`) : /^The reusable '''100\s*x /.test(text)));
        if (!section || !line) throw new Error("Missing pinned Clan restore replication: " + restore.id);
        const key = restore.quantity === 1 ? label : `${label} x ${restore.quantity}`;
        if (size === "Medium") {
            const prices = /replicated \(bought\) for \{\{cc\|([\d,]+)\}\} \(1x\) and \{\{cc\|([\d,]+)\}\} \(10x\)\.$/.exec(line);
            if (!prices) throw new Error("Missing pinned Clan restore price: " + restore.id);
            auditClanReplication(expected, key, Number(prices[restore.quantity === 1 ? 1 : 2]!.replaceAll(",", "")), line, section.locator, title);
        } else {
            // Only the BuildRequire after the Dojo paragraph prices this blueprint, not the earlier Syndicate offer.
            const template = /^\s*\{\{BuildRequire\b([\s\S]*?)\}\}/.exec(section.wikitext.slice(section.wikitext.indexOf(line) + line.length))?.[1];
            if (!template) throw new Error("Missing pinned Clan restore recipe: " + restore.id);
            const price = !/^\|blueprintunit\s*=/m.test(template) && /^\|blueprint\s*=\s*([\d,]+)\s*$/m.exec(template);
            auditClanReplication(expected, key, price ? Number(price[1]!.replaceAll(",", "")) : undefined,
                price ? `${line}\n${price[0].trim()}` : line, section.locator, title);
        }
    }
    const cipherResearch = buildCipherResearchRoute(restoreRecipeBytes, FULL_CATALOG.recordsById);
    const cipherSection = blueprintAuditCorpus.getPageObservation("warframe_wiki", "Cipher")?.fullAcquisitionSections
        .find(s => s.headingPath === "Acquisition");
    const cipherPrice = /^'''\+100x Cipher'''[^\n]*\n(?:(?!'''\+)[^\n]*\n)*?(\|blueprint=\s*(\d+))$/m.exec(cipherSection?.wikitext ?? "");
    if (!cipherSection || !cipherPrice) throw new Error("Missing pinned 100x Cipher blueprint price.");
    auditClanReplication(cipherResearch, "Cipher x 100", Number(cipherPrice[2]),
        `'''+100x Cipher'''\n${cipherPrice[1]}`, cipherSection.locator, "Cipher");
    auditRegionalBossResourceRoutes(routes, official.rows, FULL_CATALOG.recordsById);
    auditJudgementPointsAndMerrowRoutes(routes, await readFile("external/warframe-public-export-plus/raw/ExportRegions.json"), official.sha256);
    const expectedAmbulasRegional = buildAmbulasRegionalResources(official.rows, FULL_CATALOG.recordsById);
    const actualAmbulasRegional = routes.filter(r => r.sourceId === "data:resourcebyavatar/ambulas"
        && r.id.startsWith("route:regional-enemy-resource/"));
    if (actualAmbulasRegional.length !== expectedAmbulasRegional.length || expectedAmbulasRegional.some(expected => {
        const shipped = actualAmbulasRegional.find(r => r.rewardItemId === expected.rewardItemId);
        return !shipped || shipped.sourceKind !== "enemy" || shipped.context.enemyId !== expected.sourceId
            || shipped.context.locationLabel !== "Pluto"
            || shipped.quantityMin !== expected.quantityMin || shipped.quantityMax !== expected.quantityMax
            || shipped.chance.kind !== "conditional" || expected.chance.kind !== "conditional"
            || Math.abs(shipped.chance.value - expected.chance.value) > 1e-12
            || !isDeepStrictEqual(shipped.chance.trigger, expected.chance.trigger)
            || !isDeepStrictEqual(shipped.prerequisites, expected.prerequisites) || shipped.availability !== "available"
            || !shipped.evidence.some(e => e.source === "official" && e.dataset === "Digital Extremes published drop tables" && e.confidence === "verified")
            || !shipped.evidence.some(e => e.dataset === "Warframe Wiki: Region Resource" && verifyPinnedWikiReceipt(e))
            || !shipped.evidence.some(e => e.dataset === "Warframe Wiki: Ambulas" && verifyPinnedWikiReceipt(e));
    })) throw new Error("Ambulas regional resource routes changed.");
    auditQuestBossRegionalResources(routes, official.rows, FULL_CATALOG.recordsById);
    auditRaptorRegionalResources(routes, official.rows, FULL_CATALOG.recordsById);
    auditRegionalEnemyResourceRoutes(routes, official.rows, FULL_CATALOG.recordsById, SOURCE_INDEX_BASE, official.sha256);
    auditResearchDante(routes.map(r => {
        if (r.rewardItemId !== VESSEL_CAPILLARIES || !r.id.startsWith("route:research-dante/capillaries/")) return r;
        if (r.chance.kind !== "unknown" || r.chance.reasonCode !== "not-published"
            || !r.evidence.some(e => e.dataset === "Warframe Wiki: Vessel Capillaries" && verifyPinnedWikiReceipt(e)))
            throw new Error("Research Dante audit: Demolisher Capillaries " + r.id);
        return { ...r, chance: { kind: "known", value: 1, semantics: "guaranteed" } };
    }), official.rows, official.sha256);
    const bossCellCrosswalk = JSON.parse(await readFile("scripts/data/acquisition-overhaul/official-boss-cell-crosswalk.v1.auto.json", "utf8")) as {
        schemaVersion: number; sourceSha256: string; entries: Array<{ originalId: string; sourceId: string; fingerprint: string; canonicalIds: string[] }>;
    };
    const bossRouteById = new Map(routes.map(route => [route.id, route]));
    if (bossCellCrosswalk.schemaVersion !== 1 || bossCellCrosswalk.sourceSha256 !== official.sha256
        || bossCellCrosswalk.entries.length !== 9 || new Set(bossCellCrosswalk.entries.map(entry => entry.originalId)).size !== 9
        || bossCellCrosswalk.entries.some(entry => bossRouteById.has(entry.originalId) || !/^[a-f0-9]{64}$/.test(entry.fingerprint)
            || !entry.canonicalIds.length || entry.canonicalIds.some(id => {
                const route = bossRouteById.get(id);
                return !id.startsWith("route:regional-boss-resource/") || route?.sourceId !== entry.sourceId
                    || route?.rewardItemId !== "items:/Lotus/Types/Items/MiscItems/OrokinCell";
            }))) throw new Error("Invalid direct boss cell crosswalk");

    const cellViews = JSON.parse(await readFile("scripts/data/acquisition-overhaul/orokin-cell-enemy-crosswalk.v1.auto.json", "utf8")) as {
        schemaVersion: number; sourceSha256: string; entries: Array<{ originalId: string; sourceId: string; canonicalSourceId: string; fingerprint: string; canonicalIds: string[] }>;
    };
    if (cellViews.schemaVersion !== 1 || cellViews.sourceSha256 !== official.sha256 || cellViews.entries.length !== 17
        || new Set(cellViews.entries.map(entry => entry.originalId)).size !== 17
        || cellViews.entries.some(entry => bossRouteById.has(entry.originalId) || !/^[a-f0-9]{64}$/.test(entry.fingerprint)
            || entry.canonicalSourceId !== entry.sourceId.replace("data:enemydrop/", "data:resourcebyavatar/")
            || !official.rows.some(row => row.section === "Resource Drops by Source" && row.sourceId === entry.canonicalSourceId && row.label === "Orokin Cell")
            || !entry.canonicalIds.length || entry.canonicalIds.some(id => {
                const route = bossRouteById.get(id);
                return route?.sourceId !== entry.canonicalSourceId || route.rewardItemId !== "items:/Lotus/Types/Items/MiscItems/OrokinCell";
            }))) throw new Error("Invalid Orokin Cell enemy crosswalk");

    const factionDropBytes = await readFile("external/warframe-drop-data/raw/syndicates.json");
    const factionModBytes = await readFile("external/warframe-items/raw/Mods.json");
    const factionDropSync = JSON.parse(await readFile("external/warframe-drop-data/raw/.last-sync.json", "utf8")) as { sourceCommitSha: string };
    const factionModSync = JSON.parse(await readFile("external/warframe-items/raw/.last-sync.json", "utf8")) as { sourceCommitSha: string };
    auditFactionAugmentOffers(routes.map(r => {
        if (!hasVerifiedWikiVendorTable(r)) return r;
        const faction = FACTION_AUGMENT_RANKS.find(f => r.sourceId === "data:vendor/syndicate/" + f.slug);
        const frame = r.rewardAlias.value.match(/\(([^()]+)\)$/)?.[1];
        if (!faction || !frame || !hasVerifiedSyndicateModuleListing(r, faction.name, "Mod", 5, faction.title)
            || !isDeepStrictEqual(r.prerequisites, [{ kind: "syndicate-rank", id: faction.syndicateId, minimum: 5 }]))
            return r;
        return {
            ...r,
            context: { ...r.context, tableId: `syndicates/${faction.name}/${faction.name}, ${faction.title}/${frame}` },
            prerequisites: [{ kind: "syndicate-rank", id: faction.rankId }],
        };
    }), JSON.parse(factionDropBytes.toString("utf8")), JSON.parse(factionModBytes.toString("utf8")),
        factionDropSync.sourceCommitSha, factionModSync.sourceCommitSha);
    const factionLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/faction-augment-offer-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(factionLedger) !== JSON.stringify({ schemaVersion: 1, dropCommit: factionDropSync.sourceCommitSha,
        modCommit: factionModSync.sourceCommitSha, dropsSha256: hashText(factionDropBytes), modsSha256: hashText(factionModBytes),
        reviews: buildFactionAugmentReviews(routes) })) throw new Error("Stale faction augment reviews.");
    auditFactionWeaponAugments(routes, JSON.parse(factionDropBytes.toString("utf8")), JSON.parse(factionModBytes.toString("utf8")),
        factionDropSync.sourceCommitSha, factionModSync.sourceCommitSha);
    const weaponFactionLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/faction-weapon-augment-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(weaponFactionLedger) !== JSON.stringify({ schemaVersion: 1, dropCommit: factionDropSync.sourceCommitSha,
        modCommit: factionModSync.sourceCommitSha, dropsSha256: hashText(factionDropBytes), modsSha256: hashText(factionModBytes),
        reviews: buildFactionWeaponAugmentReviews(routes) })) throw new Error("Stale faction weapon augment reviews.");
    auditFactionRestoreRecipeProjection(JSON.parse(restoreRecipeBytes.toString("utf8")), PRODUCTION_CRAFTING_RECIPES);
    for (const expected of buildRestorativeBatchRecipes(restoreRecipeBytes, FULL_CATALOG.recordsById)) {
        const matches = (PRODUCTION_CRAFTING_RECIPES[expected.outputItemId] ?? [])
            .filter(r => r.blueprints.some(b => b.itemId === expected.blueprints[0]!.itemId));
        const facts = (r: typeof expected) => ({ ...r, id: undefined,
            ingredients: [...r.ingredients].sort((a, b) => a.itemId.localeCompare(b.itemId)) });
        if (matches.length !== 1 || !matches[0] || researchFingerprint(facts(matches[0])) !== researchFingerprint(facts(expected)))
            throw new Error("Invalid restorative Foundry projection: " + expected.blueprints[0]!.itemId);
    }
    auditFactionRestoreBlueprints(routes, JSON.parse(factionDropBytes.toString("utf8")), JSON.parse(restoreRecipeBytes.toString("utf8")),
        factionDropSync.sourceCommitSha, hashText(restoreRecipeBytes));
    const restoreLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/faction-restore-blueprint-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(restoreLedger) !== JSON.stringify({ schemaVersion: 1, dropCommit: factionDropSync.sourceCommitSha,
        dropsSha256: hashText(factionDropBytes), recipesSha256: hashText(restoreRecipeBytes),
        reviews: buildFactionRestoreReviews(routes) })) throw new Error("Stale faction restore reviews.");
    const sigilItemBytes = await readFile("external/warframe-items/raw/All.json");
    auditFactionSigils(routes, JSON.parse(factionDropBytes.toString("utf8")), JSON.parse(sigilItemBytes.toString("utf8")),
        factionDropSync.sourceCommitSha, factionModSync.sourceCommitSha);
    const sigilLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/faction-sigil-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(sigilLedger) !== JSON.stringify({ schemaVersion: 1, dropCommit: factionDropSync.sourceCommitSha,
        itemCommit: factionModSync.sourceCommitSha, dropsSha256: hashText(factionDropBytes), itemsSha256: hashText(sigilItemBytes),
        reviews: buildFactionSigilReviews(routes) })) throw new Error("Stale faction Sigil reviews.");
    const blueprintCrosswalk = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/orokin-blueprint-projection-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
        schemaVersion: number; entries: Array<{ removedRouteId: string; originalItemId: string; canonicalItemId: string;
            targetRouteId: string; fingerprint: string; evidence: unknown[] }>;
    };
    const blueprintRouteById = new Map(routes.map(r => [r.id, r]));
    if (blueprintCrosswalk.schemaVersion !== 1 || !blueprintCrosswalk.entries.length
        || blueprintCrosswalk.entries.some(e => {
            const target = blueprintRouteById.get(e.targetRouteId);
            return blueprintRouteById.has(e.removedRouteId) || !target || target.rewardItemId !== e.canonicalItemId
                || !hasVerifiedOrokinBlueprintAlias(e.originalItemId, e.canonicalItemId, FULL_CATALOG.recordsById)
                || !/^[a-f0-9]{64}$/.test(e.fingerprint)
                || e.evidence.some(proof => !target.evidence.some(actual => researchFingerprint(actual) === researchFingerprint(proof)));
        })) throw new Error("Invalid Orokin blueprint projection crosswalk.");
    const thumperCrosswalk = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/thumper-resource-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
            entries: { routeId: string; sourceId: string; itemId: string; beforeFingerprint: string; beforeChance: { kind: string } }[]
        };
    const thumperRouteMap = new Map(routes.map(r => [r.id, r]));
    const thumperPromotedKeys = new Set(routes
        .filter(r => /^(?:data:resourcebyavatar|data:enemydrop)\/(?:tusk|narmer)-thumper(?:-bull|-doma)?$/.test(r.sourceId)
            && r.evidence.some(ev => ev.source === "official" && ev.dataset === "Digital Extremes published drop tables" && ev.confidence === "verified"))
        .map(r => `${r.sourceId.replace("data:enemydrop/", "data:resourcebyavatar/")}|${r.rewardItemId}`));
    if (thumperCrosswalk.entries.length !== 152 || new Set(thumperCrosswalk.entries.map(e => e.routeId)).size !== 152
        || thumperCrosswalk.entries.filter(e => e.beforeChance.kind === "known").length !== 144
        || thumperCrosswalk.entries.some(e => !/^[a-f0-9]{64}$/.test(e.beforeFingerprint)
            || !((thumperRouteMap.get(e.routeId)?.sourceId === e.sourceId && thumperRouteMap.get(e.routeId)?.rewardItemId === e.itemId)
                || thumperPromotedKeys.has(`${e.sourceId}|${e.itemId}`))))
        throw new Error("Invalid Thumper resource crosswalk.");
    auditThumperResourceTables(routes);
    const thumperLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/thumper-resource-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(thumperLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildThumperResourceReviews(routes) }))
        throw new Error("Stale Thumper resource reviews.");
    auditCetusGathering(routes.map(r => {
        if (r.sourceId !== "data:openworld/cetus/mining"
            || !(r.rewardItemId.endsWith("/EidolonGemAItem") || r.rewardItemId.endsWith("/EidolonGemBItem"))) return r;
        if (r.prerequisitesDisposition !== "known" || !isDeepStrictEqual(r.prerequisites, [{ kind: "other", id: "hub_cetus" }])
            || !r.evidence.some(e => e.locator === "Mining#Gear_Acquisition" && verifyPinnedWikiReceipt(e)))
            throw new Error("Invalid Plains gathering: " + r.rewardItemId);
        return { ...r, prerequisitesDisposition: "partially-known" };
    }));
    const cetusLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/cetus-gathering-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(cetusLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildCetusGatheringReviews(routes) }))
        throw new Error("Stale Plains gathering reviews.");
    auditFortunaGathering(routes);
    const fortunaLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/fortuna-gathering-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(fortunaLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildFortunaGatheringReviews(routes) }))
        throw new Error("Stale Fortuna gathering reviews.");
    auditDeimosSurfaceResources(routes);
    const surfaceLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/deimos-surface-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(surfaceLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildDeimosSurfaceResourceReviews(routes) }))
        throw new Error("Stale Deimos surface resource reviews.");
    auditHallowedFlameItemSlots(routes, official.rows);
    const cannonResourceProjection = JSON.parse(await readFile("scripts/data/acquisition-overhaul/cannon-battery-resource-crosswalk.v1.auto.json", "utf8")) as {
        schemaVersion: number; officialSha256: string; removed: CannonResourceProjection[] };
    if (cannonResourceProjection.schemaVersion !== 1 || cannonResourceProjection.officialSha256 !== official.sha256)
        throw new Error("Stale Cannon Battery resource crosswalk.");
    auditCannonBatteryResources(routes, official.rows, cannonResourceProjection.removed);
    const cannonProjection = JSON.parse(await readFile("scripts/data/acquisition-overhaul/cannon-battery-projection-crosswalk.v1.auto.json", "utf8")) as {
        schemaVersion: number; officialSha256: string; removed: Array<{ removedId: string; targetId: string; itemId: string; fingerprint: string }> };
    const cannonRoutes = new Map(routes.map(r => [r.id, r]));
    if (cannonProjection.schemaVersion !== 1 || cannonProjection.officialSha256 !== official.sha256
        || cannonProjection.removed.length !== 3 || new Set(cannonProjection.removed.map(r => r.removedId)).size !== 3
        || cannonProjection.removed.some(r => cannonRoutes.has(r.removedId) || !/^[a-f0-9]{64}$/.test(r.fingerprint)
            || cannonRoutes.get(r.targetId)?.rewardItemId !== r.itemId
            || cannonRoutes.get(r.targetId)?.sourceId !== "data:enemymod/mutalist-cannon-battery"))
        throw new Error("Invalid Cannon Battery projection crosswalk.");
    auditProfitTakerPhases124(routes, official.rows);
    const heistReviews = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/profit-taker-phases-124-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(heistReviews) !== JSON.stringify({ schemaVersion: 1, reviews: buildProfitTakerPhases124Reviews(routes) }))
        throw new Error("Stale Profit-Taker phase reviews.");
    const heistProjections = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/profit-taker-phases-124-projections.v1.auto.json.gz")).toString("utf8")) as {
        schemaVersion: number; entries: Array<{ removedId: string; itemId: string; fingerprint: string; targetId: string | null; evidence: unknown[] }>;
    };
    const heistRoutes = new Map(routes.map(r => [r.id, r]));
    if (heistProjections.schemaVersion !== 1 || !heistProjections.entries.length || heistProjections.entries.some(e =>
        heistRoutes.has(e.removedId) || !/^[a-f0-9]{64}$/.test(e.fingerprint)
        || (e.targetId && (heistRoutes.get(e.targetId)?.rewardItemId !== e.itemId
            || e.evidence.some(proof => !heistRoutes.get(e.targetId!)?.evidence.some(actual => researchFingerprint(actual) === researchFingerprint(proof)))))))
        throw new Error("Invalid Profit-Taker phase projections.");
    const profitProjections = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/profit-taker-phase-3-projections.v1.auto.json.gz")).toString("utf8")) as {
        schemaVersion: number; entries: Array<{ removedId: string; itemId: string; fingerprint: string; targetId: string | null; evidence: unknown[] }>;
    };
    const profitRoutes = new Map(routes.map(r => [r.id, r]));
    if (profitProjections.schemaVersion !== 1 || !profitProjections.entries.length || profitProjections.entries.some(e =>
        profitRoutes.has(e.removedId) || !/^[a-f0-9]{64}$/.test(e.fingerprint)
        || (e.targetId && (profitRoutes.get(e.targetId)?.rewardItemId !== e.itemId
            || e.evidence.some(proof => !profitRoutes.get(e.targetId!)?.evidence.some(actual => researchFingerprint(actual) === researchFingerprint(proof)))))))
        throw new Error("Invalid Profit-Taker Phase 3 projection crosswalk.");
    auditProfitTakerPhase3(routes, official.rows, FULL_CATALOG.recordsById);
    const profitTakerLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/profit-taker-phase-3-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(profitTakerLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildProfitTakerPhase3Reviews(routes) }))
        throw new Error("Stale Profit-Taker Phase 3 reviews.");
    auditKullervoBane(routes, official.rows);
    const kullervoLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/kullervo-bane-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(kullervoLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildKullervoBaneReviews(routes) })) throw new Error("Stale Kullervo's Bane reviews.");
    auditConflictingTables(routes, official.rows, JSON.parse((await readFile("external/warframe-drop-data/raw/resourceByAvatar.json")).toString("utf8")));
    const conflictLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/conflicting-table-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(conflictLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildConflictingTableReviews(routes) })) throw new Error("Stale conflicting table reviews.");
    const ramsledCrosswalk = JSON.parse(await readFile("scripts/data/acquisition-overhaul/corpus-ramsled-crosswalk.v1.auto.json", "utf8")) as { officialSha256: string; removed: RamsledProjection[] };
    if (ramsledCrosswalk.officialSha256 !== official.sha256) throw new Error("Stale Corpus Ramsled source fingerprint.");
    auditCorpusRamsled(routes, official.rows, ramsledCrosswalk.removed);
    const ramsledLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/corpus-ramsled-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(ramsledLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildCorpusRamsledReviews(routes) })) throw new Error("Stale Corpus Ramsled reviews.");
    validateTauSpecimenSource(JSON.parse(await readFile("external/warframe-items/raw/Misc.json", "utf8")));
    auditTauSpecimen(routes, official.rows);
    const tauLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/tau-specimen-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(tauLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildTauSpecimenReviews(routes) })) throw new Error("Stale Tau specimen reviews.");
    auditScuttler(routes, official.rows);
    const scuttlerLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/scuttler-husk-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(scuttlerLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildScuttlerReviews(routes) })) throw new Error("Stale Scuttler Husk reviews.");
    auditFergolyte(routes, official.rows);
    const fergolyteLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/fergolyte-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(fergolyteLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildFergolyteReviews(routes) })) throw new Error("Stale Fergolyte reviews.");
    auditEterna(routes, official.rows);
    const eternaLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/requiem-eterna-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(eternaLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildEternaReviews(routes) })) throw new Error("Stale Eterna reviews.");
    auditIdentifiedModRewards(routes, official.rows);
    const identifiedLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/identified-mod-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(identifiedLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildIdentifiedModReviews(routes) })) throw new Error("Stale identified mod reviews.");
    auditAbyssalVainthorn(routes, official.rows);
    const abyssalLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/abyssal-vainthorn-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(abyssalLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildAbyssalReviews(routes) })) throw new Error("Stale Abyssal reviews.");
    const conclaveSlots = JSON.parse(await readFile("scripts/data/acquisition-overhaul/conclave-variant-slot-crosswalk.v1.auto.json", "utf8")) as {
        schemaVersion: number; officialSha256: string; entries: ConclaveVariantSlotCrosswalkEntry[];
    };
    if (conclaveSlots.schemaVersion !== 1 || conclaveSlots.officialSha256 !== official.sha256 || !Array.isArray(conclaveSlots.entries)) {
        throw new Error("Stale or malformed Conclave variant slot crosswalk.");
    }
    auditConclaveVariantSlotCrosswalk(routes, official.rows, conclaveSlots.entries);
    for (const expected of buildWeeklyTrackBoosters(official.rows, FULL_CATALOG.recordsById)) {
        const matches = routes.filter(r => r.rewardItemId === expected.rewardItemId && r.sourceId === expected.sourceId);
        if (matches.length !== 1 || !matches[0] || researchFingerprint(matches[0]) !== researchFingerprint(expected))
            throw new Error("Invalid weekly booster route: " + expected.id);
    }
    const weeklyLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/weekly-track-booster-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(weeklyLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildWeeklyTrackBoosterReviews(routes) }))
        throw new Error("Stale weekly booster reviews.");
    auditSortie(routes, official.rows);
    const sortieLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/sortie-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(sortieLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildSortieReviews(routes) })) throw new Error("Stale Sortie reviews.");
    const sortieCore = JSON.parse(await readFile(
        "scripts/data/acquisition-overhaul/sortie-legendary-core-review-migration.v1.json", "utf8")) as {
            schemaVersion: number; reason: string; itemId: string; routeId: string; previousReview: { key: string } };
    if (sortieCore.schemaVersion !== 1 || !sortieCore.reason || !sortieCore.previousReview.key
        || !routes.some(r => r.id === sortieCore.routeId && r.rewardItemId === sortieCore.itemId
            && r.sourceId === "data:sortie" && r.chance.kind === "known" && r.chance.value === .0019))
        throw new Error("Stale Sortie Legendary Core review migration.");
    const sortieBoosters = JSON.parse(await readFile(
        "scripts/data/acquisition-overhaul/sortie-booster-review-migration.v1.json", "utf8")) as {
            schemaVersion: number; reason: string; migrations: Array<{ previousReview: { key: string }; effectId: string; routeId: string }>;
        };
    if (sortieBoosters.schemaVersion !== 1 || !sortieBoosters.reason || sortieBoosters.migrations.length !== 3
        || new Set(sortieBoosters.migrations.map(m => m.effectId)).size !== 3
        || sortieBoosters.migrations.some(m => !routes.some(r => r.id === m.routeId && r.rewardItemId === m.effectId
            && r.rewardDurationSeconds === 259200 && r.sourceId === "data:sortie")))
        throw new Error("Stale Sortie booster review migration.");
    const icebindCrosswalk = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/icebind-crosswalk.v1.auto.json.gz")).toString("utf8"));
    if (icebindCrosswalk.schemaVersion !== 1) throw new Error("Invalid Icebind crosswalk version.");
    auditIcebind(routes, official.rows, icebindCrosswalk.removed);
    const icebindLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/icebind-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(icebindLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildIcebindReviews(routes) })) throw new Error("Stale Icebind reviews.");
    const orphixCrosswalk = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/orphix-venom-crosswalk.v1.auto.json.gz")).toString("utf8")) as { schemaVersion: number; removed: OrphixProjection[] };
    if (orphixCrosswalk.schemaVersion !== 1) throw new Error("Invalid Orphix crosswalk version.");
    auditOrphix(routes, official.rows, orphixCrosswalk.removed);
    const orphixCurrencyBucket = JSON.parse(gunzipSync(await readFile("public/" + currencyRewardBucketPath(currencyRewardBucket(ORPHIX_VENOM)))).toString("utf8"));
    const actualOrphixCurrency = orphixCurrencyBucket[ORPHIX_VENOM] as unknown[];
    const expectedOrphixCurrency = buildOrphixCurrencyRewards(official.rows).rewards.sort((a, b) => a.id.localeCompare(b.id));
    if (!actualOrphixCurrency || JSON.stringify(actualOrphixCurrency) !== JSON.stringify(expectedOrphixCurrency))
        throw new Error("Stale Orphix currency rewards.");
    const orphixLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/orphix-venom-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(orphixLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildOrphixReviews(routes) }))
        throw new Error("Stale Orphix reviews.");
    auditGhoulWeaponDrops(routes, official.rows);
    const ghoulLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/ghoul-weapon-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(ghoulLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildGhoulWeaponReviews(routes) }))
        throw new Error("Stale Ghoul weapon reviews.");
    auditGalleon(routes.map(r => {
        if (r.id !== "route:galleon-of-ghouls/inbox/5" || r.sourceId !== "data:key/galleon-of-ghouls") return r;
        if (r.context.variant !== "Log in during a weekend Alert"
            || r.context.tableId !== "galleon-of-ghouls/event/Inbox delivery while a weekend Alert is active"
            || !r.evidence.some(e => e.locator === "Volatile Ogris Skin#History" && verifyPinnedWikiReceipt(e)))
            throw new Error("Invalid Galleon inbox reward: " + r.rewardItemId);
        return { ...r, context: { ...r.context, variant: "Inbox delivery while a weekend Alert is active" } };
    }), official.rows, FULL_CATALOG.recordsById);
    const galleonLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/galleon-of-ghouls-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(galleonLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildGalleonReviews(routes) }))
        throw new Error("Stale Galleon of Ghouls reviews.");
    auditVoidSurplus(routes, official.rows, FULL_CATALOG.recordsById);
    const voidLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/void-surplus-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(voidLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildVoidSurplusReviews(routes) }))
        throw new Error("Stale Void Surplus reviews.");
    const boosterMigration = JSON.parse(await readFile(
        "scripts/data/acquisition-overhaul/void-surplus-booster-review-migration.v1.json", "utf8")) as {
            schemaVersion: number; reason: string; migrations: Array<{ previousReview: { key: string; disposition: string }; effectId: string; routeId: string }>;
        };
    if (boosterMigration.schemaVersion !== 1 || !boosterMigration.reason || boosterMigration.migrations.length !== 5
        || new Set(boosterMigration.migrations.map(m => m.effectId)).size !== 5
        || boosterMigration.migrations.some(m => m.previousReview.disposition !== "Exact 24-hour booster catalog identity unverified"
            || !routes.some(r => r.id === m.routeId && r.rewardItemId === m.effectId && r.rewardDurationSeconds === 86400)))
        throw new Error("Stale Void Surplus booster review migration.");
    const icebindBoosters = JSON.parse(await readFile(
        "scripts/data/acquisition-overhaul/icebind-booster-review-migration.v1.json", "utf8")) as {
            schemaVersion: number; reason: string; migrations: Array<{ previousReview: { key: string }; effectId: string; routeId: string }>;
        };
    if (icebindBoosters.schemaVersion !== 1 || !icebindBoosters.reason || icebindBoosters.migrations.length !== 4
        || new Set(icebindBoosters.migrations.map(m => m.effectId)).size !== 4
        || icebindBoosters.migrations.some(m => !routes.some(r => r.id === m.routeId
            && r.rewardItemId === m.effectId && r.rewardDurationSeconds === 259200)))
        throw new Error("Stale Icebind booster review migration.");
    auditNetracellLanthorn(routes, official.rows, FULL_CATALOG.recordsById, SOURCE_INDEX_BASE);
    const netracellLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/netracell-lanthorn-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(netracellLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildNetracellLanthornReviews(routes) }))
        throw new Error("Stale Netracell Lanthorn reviews.");
    const vendorReviews = buildVendorIdentityReviews(routes);
    const vendorReviewedIds = new Set(vendorReviews.flatMap(review => review.routeIds));
    const vendorRecipes = JSON.parse(restoreRecipeBytes.toString("utf8")) as Record<string, {
        resultType?: string; excludeFromCodex?: boolean; num?: number; consumeOnUse?: boolean;
    }>;
    if (vendorIdentities.schemaVersion !== 1 || vendorReviewedIds.size !== vendorReviews.length)
        throw new Error("Invalid vendor identity coverage.");
    for (const offer of vendorIdentities.offers) {
        const matches = routes.filter(r => r.sourceId === offer.sourceId && r.rewardItemId === "items:" + offer.path);
        const route = matches[0];
        const nightwave = offer.sourceId === "data:nightwave/cred-offerings";
        const vaporSpecter = offer.offer === "Vapor Specter x10 Blueprint";
        if (matches.length !== 1 || !route || route.rewardAlias.value !== offer.offer
            || route.sourceKind !== (nightwave ? "nightwave" : "vendor") || route.context.vendorId !== route.sourceId
            || !["permanent", "rotational"].includes(classifyRouteAvailability(route))
            || route.quantityMin !== (offer.offer === "Kuva" ? 14000 : 1) || route.quantityMax !== route.quantityMin
            || route.chance.kind !== "known" || route.chance.value !== 1 || route.chance.semantics !== "guaranteed"
            || route.costsDisposition !== "known" || route.costs.length !== 1 || route.inputs.length || route.inputDisposition !== "none")
            throw new Error("Invalid vendor identity: " + offer.offer);
        const recipe = vendorRecipes[offer.path];
        if (offer.result && (recipe?.resultType !== offer.result || recipe.excludeFromCodex || !recipe.consumeOnUse
            || recipe.num !== (vaporSpecter ? 10 : 1))) throw new Error("Changed vendor recipe: " + offer.path);
        const price = route.costs[0]!;
        const marked = vendorReviewedIds.delete(route.id);
        if (nightwave) {
            if (price.currencyId !== "currency:nightwave-cred" || price.amount !== 35
                || classifyRouteAvailability(route) !== "rotational"
                || !route.prerequisites.some(gate => gate.kind === "other" && gate.id === PR.ACTIVITY_NIGHTWAVE)
                || !route.evidence.some(e => e.locator === "Nightwave/Offerings#Alternate_Helmets_Blueprints_(35_each)"
                    && e.field.includes(`[[${offer.offer.replace(/ Blueprint$/, "")}|${offer.offer}]]`) && verifyPinnedWikiReceipt(e))
                || (!marked && !route.evidence.some(e => e.source === "public-export" && e.confidence === "verified"
                    && e.locator === `ExportRecipes.json#${offer.path}.resultType` && e.field === offer.offer)))
                throw new Error("Invalid Nightwave helmet offer: " + offer.offer);
        } else if (!marked || price.currencyId !== FERGOLYTE) {
            throw new Error("Missing Nightcap exact offer proof: " + offer.offer);
        } else if (vaporSpecter) {
            if (price.amount !== 50 || route.context.availabilityWindow !== "Weekly limit 7" || !route.context.variant?.includes("rank disputed")
                || route.prerequisitesDisposition !== "known" || !isDeepStrictEqual(route.prerequisites, [
                    { kind: "quest", id: PR.NEW_WAR }, { kind: "syndicate-rank", id: "syndicate_nightcap_rank2" },
                ]) || !route.evidence.some(e => e.locator === "Nightcap#Wares" && e.field.includes("|50|Rank 2: Curious|")
                    && e.field.includes("purchase limit of 7 per week") && verifyPinnedWikiReceipt(e)))
                throw new Error("Invalid Nightcap Vapor Specter offer.");
        } else if (price.amount !== 75 || route.context.availabilityWindow !== "Weekly limit 3" || !hasVerifiedWikiVendorTable(route)
            || !route.evidence.some(e => e.locator === "Kuva (Resource)#Patch_History" && e.field.includes("14,000 Kuva for 75 Fergolyte")
                && verifyPinnedWikiReceipt(e))) {
            throw new Error("Invalid Nightcap Kuva offer.");
        }
    }
    if (vendorReviewedIds.size) throw new Error("Unexpected vendor identity coverage.");
    const vendorIdentityLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/vendor-identity-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(vendorIdentityLedger) !== JSON.stringify({ schemaVersion: 1, reviews: vendorReviews }))
        throw new Error("Stale vendor identity reviews.");
    auditGrandmotherFixedOffers(routes);
    const fixedCrosswalk = JSON.parse(await readFile("scripts/data/acquisition-overhaul/grandmother-fixed-route-crosswalk.v1.json", "utf8")) as {
        schemaVersion: number; entries: Array<{ previousRoute: AcquisitionRoute; currentRouteId: string; currentFingerprint: string; reason: string }>;
    };
    const fixedById = new Map(routes.map(route => [route.id, route]));
    const dec22GrandmotherMap = new Map(
        ((JSON.parse(await readFile("scripts/data/acquisition-overhaul/dec22-three-source-reconcile-migration.v1.json", "utf8")) as {
            grandmotherRouteMigrations: Array<{ currentRouteId: string; from: string; to: string }>;
        }).grandmotherRouteMigrations ?? []).map(m => [m.currentRouteId, m]),
    );
    if (fixedCrosswalk.schemaVersion !== 1 || fixedCrosswalk.entries.length !== 21
        || new Set(fixedCrosswalk.entries.map(entry => entry.previousRoute.id)).size !== 21
        || dec26GrandmotherById.size !== dec26ReleaseReconcile!.grandmotherRouteMigrations.length
        || dec26ReleaseReconcile!.grandmotherRouteMigrations.some(m => !fixedCrosswalk.entries.some(e => e.currentRouteId === m.currentRouteId))
        || fixedCrosswalk.entries.some(entry => {
            const current = fixedById.get(entry.currentRouteId);
            const gmMig = dec22GrandmotherMap.get(entry.currentRouteId);
            const priorFp = gmMig?.from === entry.currentFingerprint ? gmMig.to : entry.currentFingerprint;
            const release = dec26GrandmotherById.get(entry.currentRouteId);
            return fixedById.has(entry.previousRoute.id) || !current || !entry.reason
                || current.rewardItemId !== entry.previousRoute.rewardItemId || current.sourceId !== entry.previousRoute.sourceId
                || (release && (!validFingerprint(release.from) || !validFingerprint(release.to) || release.from === release.to || release.from !== priorFp))
                || researchFingerprint([current]) !== (release?.to ?? priorFp);
        })) throw new Error("Stale Grandmother fixed offer crosswalk.");
    auditGrandmotherDecorationOffers(routes);
    const grandmotherLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/grandmother-decoration-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(grandmotherLedger) !== JSON.stringify({ schemaVersion: 1, reviews: buildGrandmotherDecorationReviews(routes) }))
        throw new Error("Stale Grandmother decoration reviews.");
    auditFactionSyandanaProjections(routes);
    auditFactionCosmetics(routes, JSON.parse(factionDropBytes.toString("utf8")), JSON.parse(sigilItemBytes.toString("utf8")),
        factionDropSync.sourceCommitSha, factionModSync.sourceCommitSha);
    const cosmeticLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/faction-cosmetic-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(cosmeticLedger) !== JSON.stringify({ schemaVersion: 1, dropCommit: factionDropSync.sourceCommitSha,
        itemCommit: factionModSync.sourceCommitSha, dropsSha256: hashText(factionDropBytes), itemsSha256: hashText(sigilItemBytes),
        reviews: buildFactionCosmeticReviews(routes) })) throw new Error("Stale faction cosmetic reviews.");
    auditInitialFactionSigils(routes, JSON.parse(factionDropBytes.toString("utf8")), JSON.parse(sigilItemBytes.toString("utf8")),
        factionDropSync.sourceCommitSha, factionModSync.sourceCommitSha);
    const initialSigilLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/initial-faction-sigil-reviews.v1.auto.json.gz")).toString("utf8"));
    if (researchFingerprint(initialSigilLedger.removed) !== "378faed2af6fffa9006e6c498f751e7a1567938335a161ff434001938d00bdf4")
        throw new Error("Initial Sigil superseded-route crosswalk changed. Review the original routes.");
    if (initialSigilLedger.dropCommit !== factionDropSync.sourceCommitSha || initialSigilLedger.itemCommit !== factionModSync.sourceCommitSha
        || initialSigilLedger.dropsSha256 !== hashText(factionDropBytes) || initialSigilLedger.itemsSha256 !== hashText(sigilItemBytes)
        || JSON.stringify(initialSigilLedger.reviews) !== JSON.stringify(buildInitialFactionSigilReviews(routes)))
        throw new Error("Stale initial faction Sigil ledger.");
    auditFactionSpecters(routes.map(r => {
        if (!hasVerifiedWikiVendorTable(r) || !r.evidence.some(e => e.source === "warframe-wiki" && e.field === "Faction Specter bundle and rank"))
            return r;
        const rank = FACTION_SIGIL_RANKS.find(f => r.sourceId === "data:vendor/syndicate/" + f.slug && f.rank === 1);
        if (!rank || !hasVerifiedSyndicateModuleListing(r, rank.name, "Gear", 1, rank.title)
            || !isDeepStrictEqual(r.prerequisites, [{ kind: "syndicate-rank", id: rank.syndicateId, minimum: 1 }])) return r;
        return {
            ...r,
            context: { ...r.context, tableId: `syndicates/${rank.name}/${rank.name}, ${rank.title}` },
            prerequisites: [{ kind: "syndicate-rank", id: rank.rankId }],
        };
    }), JSON.parse(factionDropBytes.toString("utf8")), JSON.parse(restoreRecipeBytes.toString("utf8")),
        PRODUCTION_CRAFTING_RECIPES, factionDropSync.sourceCommitSha, hashText(restoreRecipeBytes));
    const specterLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/faction-specter-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(specterLedger) !== JSON.stringify({ schemaVersion: 1, dropCommit: factionDropSync.sourceCommitSha,
        dropsSha256: hashText(factionDropBytes), recipesSha256: hashText(restoreRecipeBytes),
        reviews: buildFactionSpecterReviews(routes) })) throw new Error("Stale faction Specter reviews.");
    auditSyndicatePackAya(routes, JSON.parse(factionDropBytes.toString("utf8")), JSON.parse(sigilItemBytes.toString("utf8")),
        factionDropSync.sourceCommitSha, factionModSync.sourceCommitSha);
    const packAyaLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/syndicate-pack-aya-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(packAyaLedger) !== JSON.stringify({ schemaVersion: 1, dropCommit: factionDropSync.sourceCommitSha,
        itemCommit: factionModSync.sourceCommitSha, dropsSha256: hashText(factionDropBytes), itemsSha256: hashText(sigilItemBytes),
        reviews: buildSyndicatePackAyaReviews(routes), poolResearch: buildSyndicatePackPoolResearch(JSON.parse(factionDropBytes.toString("utf8"))) })) throw new Error("Stale Syndicate Pack Aya ledger.");
    auditLandingCraftDrops(routes, official.rows);
    const landingDropLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/landing-craft-drop-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(landingDropLedger) !== JSON.stringify({ schemaVersion: 1, officialSha256: official.sha256,
        reviews: buildLandingCraftDropReviews(routes) })) throw new Error("Stale landing craft drop reviews.");
    auditOfficialEnemyModQuantities(routes, official.rows, FULL_CATALOG.recordsById, official.sha256);
    auditOfficialMissionModQuantities(routes, official.rows, FULL_CATALOG.recordsById, official.sha256);
    const quantityReviews = JSON.parse(await readFile("scripts/data/acquisition-overhaul/research-reviews.v1.json", "utf8")) as {
        reviews: Array<{ key: string; itemId: string; scope?: string }>
    };
    // Preserve the protection set used for the original quantity reconciliation.
    const addedReviewKeys = new Set(dec26ReleaseReconcile!.addedReviewKeys);
    const quantityCoverage = JSON.parse(await readFile("scripts/data/acquisition-overhaul/item-source-coverage.v1.json", "utf8")) as { items: Array<{ itemId: string }> };
    const milestone4BQuantityScopes = new Set(["syndicate-vendor-offering", "clan-lab-research", "three-source-certified-route"]);
    const quantityProtectedItems = protectedQuantityItems(
        [...quantityReviews.reviews.filter(r => !addedReviewKeys.has(r.key)),
            ...dec26ReleaseReconcile!.archivedReviews.map(a => a.review)]
            .filter(r => !milestone4BQuantityScopes.has(r.scope ?? "")
                && !MILESTONE5_REVIEW_SCOPES[r.scope ?? ""] && r.scope !== MILESTONE6_REVIEW_SCOPE),
        quantityCoverage.items,
    );
    auditOfficialItemQuantities(routes, official.rows, FULL_CATALOG.recordsById, official.sha256, quantityProtectedItems);
    const arcaneProjectionLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/official-arcane-projection-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
            schemaVersion: number; officialSha256: string; entries: ArcaneProjectionCrosswalk[] };
    if (arcaneProjectionLedger.schemaVersion !== 1 || arcaneProjectionLedger.officialSha256 !== official.sha256)
        throw new Error("Stale Arcane projection source.");
    auditOfficialArcaneProjections(routes, official.rows, FULL_CATALOG.recordsById, official.sha256, arcaneProjectionLedger.entries);
    auditOfficialArcaneQuantities(routes, official.rows, FULL_CATALOG.recordsById, official.sha256, quantityProtectedItems);
    const expectedArcaneQuantityLedger = { schemaVersion: 1, officialSha256: official.sha256,
        evidence: ["https://www.warframe.com/droptables", "https://wiki.warframe.com/w/Arcane_Enhancement"],
        reviews: buildOfficialArcaneQuantityReviews(routes) };
    const savedArcaneQuantityLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/official-arcane-quantity-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(expectedArcaneQuantityLedger) !== JSON.stringify(savedArcaneQuantityLedger))
        throw new Error("Stale official Arcane quantity review ledger.");
    const expectedItemQuantityLedger = { schemaVersion: 1, officialSha256: official.sha256,
        evidence: ["https://www.warframe.com/droptables"], reviews: buildOfficialItemQuantityReviews(routes) };
    const savedItemQuantityLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/official-item-quantity-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(expectedItemQuantityLedger) !== JSON.stringify(savedItemQuantityLedger))
        throw new Error("Stale official item quantity review ledger.");
    const expectedModLedger = buildOfficialModQuantityReviewLedger(routes, official.sha256);
    const savedModLedger = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/official-mod-quantity-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(savedModLedger) !== JSON.stringify(expectedModLedger)) throw new Error("Stale official mod quantity review ledger.");

    auditFixedOrokinCellSources(routes, official.rows);
    auditQuestBossCellSources(routes, official.rows);
    const relicDefinitionBytes = await readFile("external/warframe-items/raw/Relics.json");
    auditRelicRefinementRoutes(routes, relicDefinitionBytes, FULL_CATALOG.recordsById);
    auditMarketWarframeBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"),
        await readFile("external/warframe-public-export-plus/raw/ExportWarframes.json"));
    auditSimarisVendorAliases(routes, readSimarisVendorAliasCrosswalk());
    auditOraxiaBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
    const finalWarframeRecipes = await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json");
    auditKoumeiBlueprints(routes, finalWarframeRecipes, official.rows, official.sha256);
    auditSiriusOrionBlueprints(routes, finalWarframeRecipes, official.rows, official.sha256);
    auditTempleBlueprints(routes, finalWarframeRecipes, official.rows, official.sha256);
    auditUrielBlueprints(routes, finalWarframeRecipes, official.rows, official.sha256);
    auditKahlStockRoutes(routes, FULL_CATALOG.recordsById);
    auditNokkoBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
    auditNarinBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
    auditLavosBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"));
    auditKullervoBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"));
    auditGyreBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
    auditFollieBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"),
        await readFile("external/warframe-drop-data/raw/missionRewards.json"), official.rows, official.sha256);
    auditCyteBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
    auditDanteBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
    auditWispBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"),
        await readFile("external/warframe-drop-data/raw/missionRewards.json"));
    auditVorunaBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
    auditQorvexBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
    auditStyanaxBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"));
    auditCitrineBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
    auditDagathBlueprints(routes.map(r => {
        if (!dagathBlueprintIds.includes(r.rewardItemId) || r.sourceId !== "data:dojo/dagaths-hollow") return r;
        if (r.context.vendorId !== "data:dojo/dagaths-hollow"
            || !isDeepStrictEqual(r.prerequisites, [
                { kind: "other", id: "system_clan_dojo_access" },
                { kind: "clan-research", id: PR.CLAN_DAGATHS_HOLLOW },
            ])
            || !r.evidence.some(e => e.dataset === "Warframe Wiki: Module:Blueprints/data" && verifyPinnedWikiReceipt(e)))
            throw new Error("Dagath acquisition changed: " + r.rewardItemId);
        return {
            ...r,
            context: { locationLabel: "Dagath's Hollow, Clan Dojo", variant: r.context.variant },
            prerequisites: [
                { kind: "other", id: "system_clan_dojo_access" },
                { kind: "other", id: PR.CLAN_DAGATHS_HOLLOW },
            ],
        };
    }), await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"),
        await readFile("external/warframe-public-export-plus/raw/ExportWarframes.json"));
    auditVoxWarframeBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"));
    auditQuestWarframeBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"));
    auditTennoLabWarframeBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"));
    auditMacheteBlueprint(routes);
    auditDailyTributeWeaponBlueprints(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"),
        await readFile("external/warframe-public-export-plus/raw/ExportWeapons.json"));
    auditJunctionWeaponRewards(routes, FULL_CATALOG.recordsById);
    auditCircuitBlueprints(routes, official.rows, official.sha256);
    auditCreditBlueprintCertifications(routes, await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"));
    auditRadiantVoidStormRewards(routes, official.rows, JSON.parse(relicDefinitionBytes.toString("utf8")));
    auditProfitTakerRadiantRewards(routes, official.rows, JSON.parse(relicDefinitionBytes.toString("utf8")),
        JSON.parse(await readFile("external/warframe-drop-data/raw/solarisBountyRewards.json", "utf8")));
    const refinementFamilies = buildRelicRefinementFamilies(routes);
    const publishedFamilies = JSON.parse(await readFile(
        "src/data/_generated/farming-relic-refinement-families.v1.auto.json", "utf8"));
    if (JSON.stringify(refinementFamilies) !== JSON.stringify(publishedFamilies))
        throw new Error("Stale relic refinement family index.");
    const refinementRoutes = new Map(routes.filter(r => r.sourceId === "data:relic-refinement")
        .map(r => [r.rewardItemId + "|" + r.inputs[0]?.itemId, r]));
    for (const family of refinementFamilies) for (const target of family.slice(1)) {
        for (const option of refinementOptionsForFamily(family, target)) {
            const route = refinementRoutes.get(target + "|" + option.inputs[0]?.itemId);
            if (!route || route.costs[0]?.currencyId !== VOID_TRACES_ID || route.costs[0]?.amount !== option.inputs[1]?.count)
                throw new Error("Relic refinement planner inputs differ: " + target);
        }
    }
    const expectedRefinementLedger = buildRelicRefinementReviewLedger(routes, relicDefinitionBytes);
    const savedRefinementLedger = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/relic-refinement-reviews.v1.auto.json.gz")).toString("utf8"));
    if (JSON.stringify(expectedRefinementLedger) !== JSON.stringify(savedRefinementLedger))
        throw new Error("Stale relic refinement review ledger.");
    const fixedCellCrosswalk = JSON.parse(await readFile("scripts/data/acquisition-overhaul/orokin-cell-fixed-source-crosswalk.v1.auto.json", "utf8")) as {
        schemaVersion: number; sourceSha256: string; entries: Array<{ originalId: string; fingerprint: string; canonicalIds: string[] }>;
    };
    const fixedCellById = new Map(routes.map(route => [route.id, route]));
    if (fixedCellCrosswalk.schemaVersion !== 1 || fixedCellCrosswalk.sourceSha256 !== official.sha256
        || fixedCellCrosswalk.entries.length !== 1 || fixedCellCrosswalk.entries.some(entry =>
            fixedCellById.has(entry.originalId) || !/^[a-f0-9]{64}$/.test(entry.fingerprint)
            || entry.canonicalIds.length !== 4 || new Set(entry.canonicalIds).size !== 4
            || entry.canonicalIds.some(id => !/^data:resourcebyavatar\/hyena-(th|ng|pb|ln2)$/.test(fixedCellById.get(id)?.sourceId ?? "")
                || fixedCellById.get(id)?.rewardItemId !== "items:/Lotus/Types/Items/MiscItems/OrokinCell")))
        throw new Error("Invalid fixed Cell aggregate crosswalk");

    auditOfficialCacheBundles(official.rows, routes);
    auditConclaveResourceTables(routes, official.rows);
    const crosswalk = JSON.parse(await readFile("scripts/data/acquisition-overhaul/official-conclave-crosswalk.v1.auto.json", "utf8")) as {
        schemaVersion: number; sourceSha256: string; entries: Array<{ sourceId: string; routeId: string; canonicalRouteId: string; fingerprint: string }>;
    };
    const routeById = new Map(routes.map(route => [route.id, route]));
    if (crosswalk.schemaVersion !== 1 || crosswalk.sourceSha256 !== official.sha256 || crosswalk.entries.length !== 756
        || new Set(crosswalk.entries.map(entry => entry.routeId)).size !== crosswalk.entries.length
        || crosswalk.entries.some(entry => routeById.has(entry.routeId) || !/^[a-f0-9]{64}$/.test(entry.fingerprint)
            || routeById.get(entry.canonicalRouteId)?.context.tableId !== "conclave/match-rewards"))
        throw new Error("Invalid Conclave source crosswalk");
}
const recipeBytes = await snapshot(CANDIDATE_RECIPE_SNAPSHOT_PATH);
const auditRecipes = JSON.parse(recipeBytes.toString("utf8")) as typeof PRODUCTION_CRAFTING_RECIPES;
if (candidate) {
    const forma = auditRecipes[FORMA_ID];
    const recipe = forma?.[0];
    if (forma?.length !== 1 || recipe?.outputQuantity !== 1 || recipe.buildCredits !== 35000
        || recipe.buildTimeSeconds !== 82800 || recipe.blueprints.length !== 1
        || recipe.blueprints[0]?.itemId !== "items:/Lotus/Types/Recipes/Components/FormaBlueprint"
        || recipe.blueprints[0]?.consumption !== "consumed")
        throw new Error("Forma blueprint consumption or recipe changed.");
}

if (candidate) {
    const { entries: rareResourceBlueprints } = auditRareResourceBlueprints(await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"), routes);
    auditRareResourceCraftingRecipes(rareResourceBlueprints, auditRecipes);
}

const auditCatalog = candidate ? FULL_CATALOG : applyGeneratedItemOverrides(FULL_CATALOG_BASE,
    JSON.parse((await snapshot("src/data/_generated/farming-item-overrides.v1.auto.json")).toString("utf8")));
// Historical snapshots retain their original catalog labels.
if (!candidate) for (const blueprint of [...CLAN_RESTORE_BLUEPRINTS, ...MARKET_RESTORATIVE_BATCHES]) {
    const record = auditCatalog.recordsById[blueprint.id as keyof typeof auditCatalog.recordsById];
    if (record) auditCatalog.recordsById[record.id] = { ...record, displayName: blueprint.baseName };
}
if (!candidate && auditCatalog.recordsById[CIPHER_BATCH_ID]) {
    const record = auditCatalog.recordsById[CIPHER_BATCH_ID]!;
    auditCatalog.recordsById[CIPHER_BATCH_ID] = { ...record, displayName: "Cipher Blueprint" };
}
const catalog = auditCatalog.recordsById;
type Entry = { id: string; name: string | null; categories: string[]; inCatalog: boolean; roles: Set<string>; routes: string[]; recipes: string[]; dependents: Set<string> };
const entries = new Map<string, Entry>();
const recipeDependents = new Map<string, Set<string>>();
function entry(id: string): Entry {
    let e = entries.get(id);
    if (!e) {
        const record = catalog[id as keyof typeof catalog];
        e = { id, name: record?.displayName ?? null, categories: [...(record?.categories ?? [])].sort(),
            inCatalog: Boolean(record), roles: new Set(), routes: [], recipes: [], dependents: new Set() };
        entries.set(id, e);
    }
    return e;
}
for (const id of Object.keys(catalog)) entry(id).roles.add("catalog");
for (const recipes of Object.values(auditRecipes)) for (const recipe of recipes) {
    entry(recipe.outputItemId).roles.add("recipe-output");
    entry(recipe.outputItemId).recipes.push(recipe.id);
    for (const part of [...recipe.ingredients, ...recipe.blueprints]) {
        const e = entry(part.itemId); e.roles.add("recipe-input"); e.dependents.add(recipe.outputItemId);
        const dependents = recipeDependents.get(part.itemId) ?? new Set<string>();
        dependents.add(recipe.outputItemId); recipeDependents.set(part.itemId, dependents);
    }
}
const counts: Record<string, Record<string, number>> = {};
function count(group: string, key: string) { const bucket = counts[group] ??= {}; bucket[key] = (bucket[key] ?? 0) + 1; }
const routeKeys = new Map<string, string[]>();
const routeRows: Array<{ id: string; itemId: string; sourceId: string; kind: string; evidence: string[]; fields: Record<string, string>; status: "pending" | "in progress" | "verified"; reviewKeys: string[] }> = [];
for (const route of [...routes].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const e = entry(route.rewardItemId); e.roles.add("route-reward"); e.routes.push(route.id);
    for (const part of route.inputs) { const input = entry(part.itemId); input.roles.add("route-input"); input.dependents.add(route.rewardItemId); }
    for (const cost of route.costs) if (cost.currencyId && /^(items|mods|modsets|rivens):/.test(cost.currencyId)) {
        const input = entry(cost.currencyId); input.roles.add("route-cost"); input.dependents.add(route.rewardItemId);
    }
    if (route.context.baseRelicId && /^(items|mods|modsets|rivens):/.test(route.context.baseRelicId)) {
        const input = entry(route.context.baseRelicId); input.roles.add("relic-input"); input.dependents.add(route.rewardItemId);
    }
    count("sourceKinds", route.sourceKind); count("chance", route.chance.kind);
    count("availability", route.availability); count("cost", route.costsDisposition);
    count("prerequisites", route.prerequisitesDisposition);
    count("quantity", route.quantityMin === null || route.quantityMax === null ? "unrecorded" : "recorded");
    const key = routeSemanticMatchKey(route);
    const matches = routeKeys.get(key) ?? []; matches.push(route.id); routeKeys.set(key, matches);
    routeRows.push({ id: route.id, itemId: route.rewardItemId, sourceId: route.sourceId, kind: route.sourceKind,
        evidence: route.evidence.map(x => [x.source, x.dataset, x.recordKey ?? x.recordPath ?? "", x.field ?? ""].join("|")).sort(),
        fields: { chance: route.chance.kind, quantity: route.quantityMin === null || route.quantityMax === null ? "unrecorded" : "recorded",
            cost: route.costsDisposition, prerequisites: route.prerequisitesDisposition, availability: route.availability }, status: "pending", reviewKeys: [] });
}
const aliasReport = candidate ? JSON.parse((await snapshot("scripts/data/acquisition-overhaul/catalog-identity-aliases.v1.auto.json")).toString("utf8")) as { aliases: Record<string, string> } : { aliases: {} as Record<string, string> };
if (candidate && (!hasVerifiedFormaStoreAlias(catalog) || aliasReport.aliases[FORMA_STORE_ID] !== FORMA_CANONICAL_ID
    || FULL_CATALOG.recordsById[FORMA_STORE_ID]?.displayAliasOf !== FORMA_CANONICAL_ID))
    throw new Error("Forma store alias changed; review the catalog identity.");
const sentinelAliases = candidate ? buildSentinelMarketAliases(catalog) : {};
const aliasesByCanonical = new Map<string, string[]>();
for (const [alias, canonical] of Object.entries(aliasReport.aliases)) {
    const original = catalog[alias as keyof typeof catalog];
    const target = catalog[canonical as keyof typeof catalog];
    const formaAlias = alias === FORMA_STORE_ID && canonical === FORMA_CANONICAL_ID
        && hasVerifiedFormaStoreAlias(catalog);
    const blueprintAlias = hasVerifiedOrokinBlueprintAlias(alias, canonical, catalog);
    const sentinelAlias = sentinelAliases[alias] === canonical;
    const relicAlias = hasLithG12Alias(alias, canonical, catalog);
    const tauAlias = alias === TAU_SPECIMEN_BASE_ID && canonical === TAU_COLEOPTERA_ID
        && FULL_CATALOG.recordsById[alias]?.displayAliasOf === canonical
        && original?.displayName === "Coleoptera Lashalus" && target?.displayName === original.displayName;
    if (!original || !target || (!formaAlias && !blueprintAlias && !sentinelAlias && !relicAlias && !tauAlias && (alias.slice(alias.indexOf(":") + 1) !== canonical.slice(canonical.indexOf(":") + 1)
        || !canonical.startsWith("mods:"))) || !original.displayName || !target.displayName
        || (!blueprintAlias && original.displayName.trim().toLowerCase() !== target.displayName.trim().toLowerCase()))
        throw new Error("Invalid catalog acquisition alias: " + alias);
    const aliases = aliasesByCanonical.get(canonical) ?? [];
    aliases.push(alias); aliasesByCanonical.set(canonical, aliases);
}
const aliasRoutes = routes.flatMap(route => (aliasesByCanonical.get(route.rewardItemId) ?? []).map(alias => {
    const item = entry(alias);
    item.roles.add("route-alias"); item.routes.push(route.id);
    return { ...route, rewardItemId: alias };
}));
const paths = acquisitionDependencyPaths([...routes, ...aliasRoutes], Object.values(auditRecipes).flat());
const items = [...entries.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(e => {
    for (const category of e.categories.length ? e.categories : ["uncategorized"]) count("categories", category);
    count("itemRoutePresence", e.routes.length ? "direct" : e.recipes.length ? "recipe-only" : "neither");
    return { id: e.id, name: e.name, categories: e.categories, inCatalog: e.inCatalog, roles: [...e.roles].sort(),
        routeIds: e.routes.sort(), recipeIds: e.recipes.sort(), dependentCount: e.dependents.size,
        structuralPath: paths.get(e.id) ?? null, disposition: "unassessed", status: "pending" as "pending" | "in progress" | "verified" | "blocked" };
});
const duplicateCandidates = [...routeKeys.values()].filter(x => x.length > 1);
const gaps = JSON.parse((await snapshot("src/data/_generated/acquisition-route-audit.v2.auto.json")).toString("utf8"));
const official = JSON.parse((await snapshot("src/data/_generated/farming-official-reconciliation.v1.auto.json")).toString("utf8"));
const officialGaps = JSON.parse(gunzipSync(await snapshot("src/data/_generated/farming-official-gaps.v1.auto.json.gz")).toString("utf8"));
const vendor = JSON.parse((await snapshot("src/data/_generated/farming-vendor-route-integration.v1.auto.json")).toString("utf8"));
const sourceQueue = [
    ...officialGaps.gaps.map((row: unknown) => ({ family: "official-drop-table", record: row, status: "pending",
        evidenceUrl: "https://www.warframe.com/droptables", snapshotSha256: officialGaps.sourceSha256 })),
    ...vendor.unresolvedOffers.map((row: unknown) => ({ family: "vendor", record: row, status: "pending",
        evidenceUrl: null, snapshotSha256: null })),
];
const sourceOccurrences = new Map<string, number>();
for (const row of sourceQueue) {
    const fingerprint = row.family + ":" + researchFingerprint(row.record);
    const occurrence = (sourceOccurrences.get(fingerprint) ?? 0) + 1; sourceOccurrences.set(fingerprint, occurrence);
    Object.assign(row, { key: fingerprint + ":" + occurrence });
}
if (candidate) {
    const sourceReviews = JSON.parse(await readFile("scripts/data/acquisition-overhaul/source-gap-reviews.v1.json", "utf8")) as {
        schemaVersion: number; reviews: Array<{ key: string; snapshotSha256: string; status: string; disposition?: string; evidence: unknown[]; nextAction: string }>;
    };
    if (sourceReviews.schemaVersion !== 1) throw new Error("Unsupported source review schema");
    const byKey = new Map(sourceQueue.map(row => [(row as typeof row & { key: string }).key, row]));
    const reviewedKeys = new Set<string>();
    for (const review of sourceReviews.reviews) {
        const row = byKey.get(review.key);
        if (!row || reviewedKeys.has(review.key) || row.snapshotSha256 !== review.snapshotSha256
            || !["pending", "in progress", "blocked", "verified"].includes(review.status) || !review.evidence.length || !review.nextAction
            || (review.status === "verified" && !["mission-local pickup", "mission-local coolant canister"].includes(review.disposition ?? "")))
            throw new Error("Stale or invalid source review: " + review.key);
        reviewedKeys.add(review.key);
        Object.assign(row, { status: review.status, review });
    }
}
const obtainability = JSON.parse((await snapshot("src/data/_generated/farming-obtainability-audit.v1.auto.json")).toString("utf8"));
const routeSnapshotSha256 = createHash("sha256").update(routeBytes).digest("hex");
const recipeSnapshotSha256 = createHash("sha256").update(recipeBytes).digest("hex");
if (candidate && (obtainability.routeSnapshotSha256 !== routeSnapshotSha256
    || obtainability.recipeSnapshotSha256 !== recipeSnapshotSha256)) {
    throw new Error("Obtainability report does not match the candidate routes and recipes. Run 'npm run audit:farming-obtainability' first.");
}
const structuralPaths = { permanent: 0, conditional: 0, unproven: 0 };
for (const item of items) structuralPaths[item.structuralPath?.state ?? "unproven"]++;
const summary = { schemaVersion: 1, canonicalNamespaceAliases: Object.keys(aliasReport.aliases).length, structuralPaths, plannerObtainability: { total: obtainability.total, candidateDenominator: obtainability.candidateDenominator, supported: obtainability.supported, byStatus: obtainability.byStatus }, routeSnapshotSha256, recipeSnapshotSha256, totalIdentities: items.length,
    canonicalCatalog: Object.keys(catalog).length,
    // Historical snapshots predate the Tau alias and displayed its base ID.
    displayableInventory: auditCatalog.displayableInventoryItemIds.length
        + (!candidate && auditCatalog.recordsById[TAU_SPECIMEN_BASE_ID]?.displayAliasOf === TAU_COLEOPTERA_ID ? 1 : 0),
    missingCatalogReferences: items.filter(e => !e.inCatalog).map(e => e.id), totalRoutes: routes.length,
    recipeCount: Object.values(auditRecipes).flat().length,
    candidateDuplicateGroups: duplicateCandidates.length, candidateDuplicateExamples: duplicateCandidates.slice(0, 12),
    counts, sourceDiagnostics: {
        byDataset: gaps.current.unresolvedByDataset, officialBySection: official.bySection,
        officialUnmatched: official.unmatchedAfterOfficialAdditions, officialConflictingContexts: official.conflictingOfficialContexts,
        vendorUnresolved: vendor.unresolvedByReason, queuedSourceRecords: sourceQueue.length,
    },
    note: "Candidate duplicates require context review. Existing evidence is indexed, not independently verified. Categories overlap." };
function transitiveRecipeImpact(id: string): number {
    const seen = new Set<string>([id]);
    const stack = [...(recipeDependents.get(id) ?? [])];
    while (stack.length) {
        const next = stack.pop()!;
        if (seen.has(next)) continue;
        seen.add(next);
        stack.push(...(recipeDependents.get(next) ?? []));
    }
    return seen.size - 1;
}
const reviews = candidate ? JSON.parse(await readFile("scripts/data/acquisition-overhaul/research-reviews.v1.json", "utf8")) : { reviews: [] };
const dec18MainReconcile = candidate ? JSON.parse(await readFile("scripts/data/acquisition-overhaul/dec18-main-reconcile-migration.v1.json", "utf8")) as {
    schemaVersion: number; reason: string; previousAllSha256: string; currentAllSha256: string;
    previousAllUrl: string; currentAllUrl: string; previousDropUrl: string; currentDropUrl: string;
    previousRecipesSha256: string; currentRecipesSha256: string;
    migrations: Array<{ key: string; scope: string; from: string; to: string }>;
    certificationMigrations: Array<{ itemId: string; from: string; to: string }>;
} : null;
const dec18ReconcileByKey = new Map((dec18MainReconcile?.migrations ?? []).map(m => [m.key, m]));
const dec19MainReconcile = candidate ? JSON.parse(await readFile("scripts/data/acquisition-overhaul/dec19-main-reconcile-migration.v1.json", "utf8")) as {
    schemaVersion: number; reason: string; previousAllSha256: string; currentAllSha256: string;
    previousAllUrl: string; currentAllUrl: string;
    migrations: Array<{ key: string; scope: string; from: string; to: string }>;
    certificationMigrations: Array<{ itemId: string; from: string; to: string }>;
} : null;
const dec19ReconcileByKey = new Map((dec19MainReconcile?.migrations ?? []).map(m => [m.key, m]));
const dec22ThreeSourceReconcile = candidate ? JSON.parse(await readFile("scripts/data/acquisition-overhaul/dec22-three-source-reconcile-migration.v1.json", "utf8")) as {
    schemaVersion: number;
    reason: string;
    previousAllSha256?: string;
    currentAllSha256?: string;
    migrations: Array<{ key: string; scope: string; from: string; to: string }>;
    archivedReviews: Array<{ review: { key: string; fingerprint?: string; scope?: string }; reason: string }>;
    grandmotherRouteMigrations: Array<{ currentRouteId: string; from: string; to: string }>;
    coverageMigrations: Array<{ itemId: string; from: string; to: string }>;
    nodeCoverageCrosswalk?: Record<string, { previousRoutes: AcquisitionRoute[]; addedRouteIds: string[]; removedRouteIds: string[] }>;
    priorAdditionalCacheRoutes?: AcquisitionRoute[];
} : null;
const dec23ReauditV2Reconcile = candidate ? JSON.parse(await readFile("scripts/data/acquisition-overhaul/dec23-reaudit-v2-reconcile-migration.v1.json", "utf8")) as {
    schemaVersion: number;
    reason: string;
    migrations: Array<{ key: string; scope: string; from: string; to: string }>;
    archivedReviews: Array<{ review: { key: string; fingerprint?: string; scope?: string }; reason: string }>;
    coverageMigrations?: ItemFingerprintChange[];
    certificationMigrations: ItemFingerprintChange[];
} : null;
const dec22ReconcileByKey = new Map((dec22ThreeSourceReconcile?.migrations ?? []).map(m => [m.key, m]));
const dec22CoverageByItem = new Map((dec22ThreeSourceReconcile?.coverageMigrations ?? []).map(m => [m.itemId, m]));
const dec23CoverageByItem = new Map((dec23ReauditV2Reconcile?.coverageMigrations ?? []).map(m => [m.itemId, m]));
const dec23ReconcileByKey = new Map((dec23ReauditV2Reconcile?.migrations ?? []).map(m => [m.key, m]));
const dec23ArchivedByKey = new Map((dec23ReauditV2Reconcile?.archivedReviews ?? []).map(a => [a.review.key, a.review.fingerprint]));
function followDec23Coverage(itemId: string, fp: string): string {
    const entry = dec23CoverageByItem.get(itemId);
    return entry?.from === fp ? entry.to : fp;
}
function followDec23Reconcile(key: string, fingerprint: string): string {
    const entry = dec23ReconcileByKey.get(key);
    return followDec26Reconcile(key, entry?.from === fingerprint ? entry.to : fingerprint);
}
function followDec22Reconcile(key: string, fingerprint: string): string {
    const entry = dec22ReconcileByKey.get(key);
    const dec22 = entry?.from === fingerprint ? entry.to : fingerprint;
    return followDec23Reconcile(key, dec22);
}
function followDec18Reconcile(key: string, fingerprint: string): string {
    const entry = dec18ReconcileByKey.get(key);
    const dec18 = entry?.from === fingerprint ? entry.to : fingerprint;
    const refreshed = dec19ReconcileByKey.get(key);
    const dec19 = refreshed?.from === dec18 ? refreshed.to : dec18;
    return followDec22Reconcile(key, dec19);
}
const routeFacts = new Map<string, AcquisitionRoute[]>();
for (const route of [...routes, ...aliasRoutes]) {
    const key = route.rewardItemId + "|" + route.sourceId;
    const rows = routeFacts.get(key) ?? []; rows.push(route); routeFacts.set(key, rows);
}
const sortedReviewScopes: Readonly<Record<string, true>> = {
    "oraxia-blueprint": true, "nokko-blueprint": true, "narin-blueprint": true, "lavos-blueprint": true,
    "railjack-battle-enemy-drop": true, "syandana-market": true, "tennogen-syandana-platform": true, "seasonal-syandana": true,
    "expanded-syandana-market": true, "prime-syandana": true, "seasonal-vendor-cosmetic": true, "solstice-reward": true,
};
function reviewRouteFingerprint(key: string, scope: string | undefined): string | undefined {
    const facts = routeFacts.get(key);
    return facts && researchFingerprint(scope && Object.hasOwn(sortedReviewScopes, scope)
        ? [...facts].sort((a, b) => a.id.localeCompare(b.id)) : facts);
}
const reviewsByKey = new Map<string, { key: string; status: string; scope?: string; fingerprint?: string;
    evidence: Array<{ url: string; scope: string; version: string }> }>(
    reviews.reviews.map((review: { key: string; status: string }) => [review.key, review]));
if (candidate) {
    const familyCrosswalk = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/resource-cache-families-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
        officialSha256: string; previous: typeof routes };
    const familyOfficial = JSON.parse(gunzipSync(await readFile("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
        rows: Parameters<typeof reconcileResourceCacheFamilies>[1]; sha256: string };
    const familyExpected = reconcileResourceCacheFamilies(familyCrosswalk.previous, familyOfficial.rows, familyOfficial.sha256,
        JSON.parse(await readFile("external/warframe-items/raw/Node.json", "utf8"))).routes.sort((a,b) => a.id.localeCompare(b.id));
    const familyActual = routes.filter(r => ["AlloyPlate", "Ferrite", "Rubedo"].some(path =>
        r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/" + path) && r.context.gameMode === "Caches").sort((a,b) => a.id.localeCompare(b.id));
    if (familyCrosswalk.officialSha256 !== familyOfficial.sha256 || researchFingerprint(familyExpected) !== researchFingerprint(familyActual))
        throw new Error("Stale resource cache family crosswalk.");
    const familyMigrations = JSON.parse(await readFile("scripts/data/acquisition-overhaul/resource-cache-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; priorReview: { key: string; itemId: string; sourceId: string; fingerprint: string };
            currentFingerprint: string; reason: string }> };
    if (familyMigrations.schemaVersion !== 1 || familyMigrations.migrations.length !== 5
        || new Set(familyMigrations.migrations.map(m => m.key)).size !== 5
        || familyMigrations.migrations.some(m => m.key !== m.priorReview.key || !m.reason
            || researchFingerprint(familyCrosswalk.previous.filter(r => r.rewardItemId === m.priorReview.itemId
                && r.sourceId === m.priorReview.sourceId).map(restorePreCleanupRoute).sort((a,b) => a.id.localeCompare(b.id))) !== m.priorReview.fingerprint
            || reviews.reviews.find((r: { key: string }) => r.key === m.key)?.fingerprint !== followDec18Reconcile(m.key, m.currentFingerprint)))
        throw new Error("Stale resource cache review migration.");
    const additionalCrosswalk = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/additional-resource-cache-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
        officialSha256: string; previous: typeof routes };
    const additionalExpected = reconcileResourceCacheFamilies(additionalCrosswalk.previous, familyOfficial.rows, familyOfficial.sha256,
        JSON.parse(await readFile("external/warframe-items/raw/Node.json", "utf8")), ADDITIONAL_RESOURCE_CACHE_FAMILIES).routes.sort((a,b) => a.id.localeCompare(b.id));
    const additionalActual = routes.filter(r => ADDITIONAL_RESOURCE_CACHE_FAMILIES.some(f =>
        r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/" + f.path) && r.context.gameMode === "Caches").sort((a,b) => a.id.localeCompare(b.id));
    if (additionalCrosswalk.officialSha256 !== familyOfficial.sha256 || researchFingerprint(additionalExpected) !== researchFingerprint(additionalActual))
        throw new Error("Stale additional resource cache crosswalk.");
    const additionalMigrations = JSON.parse(await readFile("scripts/data/acquisition-overhaul/additional-resource-cache-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; priorReview: { key: string; itemId: string; sourceId: string; fingerprint: string };
            currentFingerprint: string; reason: string }> };
    const historicalAdditionalPrior = dec22ThreeSourceReconcile?.priorAdditionalCacheRoutes ?? additionalCrosswalk.previous.map(restorePreCleanupRoute);
    if (additionalMigrations.schemaVersion !== 1 || additionalMigrations.migrations.length !== 20
        || new Set(additionalMigrations.migrations.map(m => m.key)).size !== 20
        || additionalMigrations.migrations.some(m => m.key !== m.priorReview.key || !m.reason
            || researchFingerprint(historicalAdditionalPrior.filter(r => r.rewardItemId === m.priorReview.itemId
                && r.sourceId === m.priorReview.sourceId).sort((a,b) => a.id.localeCompare(b.id))) !== m.priorReview.fingerprint
            || reviews.reviews.find((r: { key: string }) => r.key === m.key)?.fingerprint !== followDec18Reconcile(m.key, m.currentFingerprint)))
        throw new Error("Stale additional resource cache review migration.");
    const rareCrosswalk = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/rare-resource-cache-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
        officialSha256: string; previous: typeof routes; removed: ReturnType<typeof reconcileRareResourceCaches>["removed"] };
    const rareExpected = reconcileRareResourceCaches(rareCrosswalk.previous, familyOfficial.rows, familyOfficial.sha256,
        JSON.parse(await readFile("external/warframe-items/raw/Node.json", "utf8")));
    const rareActual = routes.filter(r => RARE_RESOURCE_CACHE_FAMILIES.some(f =>
        r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/" + f.path) && r.context.gameMode === "Caches");
    const byRouteId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    if (rareCrosswalk.officialSha256 !== familyOfficial.sha256 || rareCrosswalk.previous.length !== 94
        || rareCrosswalk.removed.length !== 3 || rareActual.length !== 91
        || researchFingerprint(rareExpected.removed) !== researchFingerprint(rareCrosswalk.removed)
        || researchFingerprint(rareExpected.routes.sort(byRouteId)) !== researchFingerprint(rareActual.sort(byRouteId)))
        throw new Error("Stale rare resource cache crosswalk.");
    const cacheCrosswalk = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/orokin-cell-cache-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
        officialSha256: string; previous: typeof routes };
    const cacheOfficial = JSON.parse(gunzipSync(await readFile("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
        rows: Parameters<typeof reconcileOrokinCellCaches>[1]; sha256: string };
    const expectedCaches = reconcileOrokinCellCaches(cacheCrosswalk.previous, cacheOfficial.rows, cacheOfficial.sha256,
        JSON.parse(await readFile("external/warframe-items/raw/Node.json", "utf8"))).routes.sort((a,b) => a.id.localeCompare(b.id));
    const actualCaches = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/OrokinCell"
        && r.context.gameMode === "Caches").sort((a,b) => a.id.localeCompare(b.id));
    if (cacheCrosswalk.officialSha256 !== cacheOfficial.sha256 || researchFingerprint(expectedCaches) !== researchFingerprint(actualCaches))
        throw new Error("Stale Orokin Cell cache crosswalk.");
    const railjackEnemyWiki = JSON.parse(await readFile("scripts/data/acquisition-overhaul/railjack-battle-mod-wiki-tables.v1.json", "utf8")) as RailjackBattleWiki;
    const railjackEnemyCrosswalk = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/railjack-battle-enemy-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
        officialSha256: string; previous: typeof routes };
    const railjackEnemyExpected = reconcileRailjackBattleEnemyDrops(railjackEnemyCrosswalk.previous, familyOfficial.rows, railjackEnemyWiki, familyOfficial.sha256).routes.sort((a,b) => a.id.localeCompare(b.id));
    const railjackEnemyIds = new Set(railjackEnemyExpected.map(r => r.id));
    const railjackEnemyActual = routes.filter(r => railjackEnemyIds.has(r.id)).sort((a,b) => a.id.localeCompare(b.id));
    if (railjackEnemyCrosswalk.officialSha256 !== familyOfficial.sha256 || railjackEnemyActual.length !== railjackEnemyIds.size
        || researchFingerprint(railjackEnemyExpected) !== researchFingerprint(railjackEnemyActual))
        throw new Error("Stale Railjack Battle mod enemy crosswalk.");
    const syandanaResearch = JSON.parse(await readFile("scripts/data/acquisition-overhaul/syandana-market-wiki-research.v1.json", "utf8")) as SyandanaMarketResearch;
    const syandanaExports = JSON.parse(await readFile("external/warframe-public-export-plus/raw/ExportCustoms.json", "utf8"));
    const syandanaRoutes = routes.filter(r => r.id.startsWith("route:syandana-market/")).sort((a,b) => a.id.localeCompare(b.id));
    const syandanaCatalog = Object.fromEntries(syandanaResearch.entries.map(f => [f.itemId, { displayName: f.name }]));
    const winterBundleRouteId = "route:verified-primary-payout/d6dd4c9b32bcc825e5d2119a";
    function verifyCosmeticCohort(expected: readonly AcquisitionRoute[], actual: readonly AcquisitionRoute[], errorMessage: string) {
        const actualById = new Map(actual.map(r => [r.id, r]));
        if (actual.length !== expected.length || actualById.size !== actual.length) throw new Error(errorMessage);
        for (const base of expected) {
            const shipped = actualById.get(base.id);
            const error = `${errorMessage} ${base.id}`;
            if (!shipped) throw new Error(error);
            if (isDeepStrictEqual(shipped, base)) continue;
            const { evidence: expectedProofs, rewardAlias: expectedAlias, costs: expectedCosts, ...expectedFacts } = base;
            const { evidence, rewardAlias, costs, ...shippedFacts } = shipped;
            const aliasProof = isDeepStrictEqual(rewardAlias, expectedAlias) || (rewardAlias.scope === expectedAlias.scope
                && rewardAlias.sourceDataset === rewardAlias.evidence.dataset && verifyPinnedWikiReceipt(rewardAlias.evidence)
                && hasExpectedEvidence(evidence, [rewardAlias.evidence]));
            if (!sameCosts(costs, expectedCosts) || !aliasProof
                || rewardAlias.value.toLowerCase() !== expectedAlias.value.toLowerCase()) throw new Error(error);
            const retainedProofs = hasExpectedEvidence(evidence, expectedProofs);
            if (retainedProofs && isDeepStrictEqual(shippedFacts, expectedFacts)) continue;
            const context = { ...base.context };
            const bundle = /^(.*) \(full bundle price(?:; owned items may reduce cost)?\)$/.exec(context.variant ?? "")?.[1];
            if (bundle) {
                context.locationLabel = "In-Game Market (Bundles)";
                context.variant = `${bundle} — Full bundle price`;
                expectedFacts.prerequisitesDisposition = "none";
            }
            if (base.sourceId === "data:market/platinum" && context.isEvent && base.repeatability === undefined) {
                expectedFacts.prerequisitesDisposition = "none";
                expectedFacts.repeatability = "event-limited";
                if (context.availabilityWindow === "Tennobaum Market, when available") {
                    const quote = rewardAlias.evidence.field;
                    if (!quote.includes("[[Tennobaum]]")) throw new Error(error);
                    const retired = quote.includes("Not available. Originally purchaseable");
                    expectedFacts.availability = retired ? "temporarily-unavailable" : "available";
                    context.availabilityWindow = retired ? "Originally during Tennobaum" : "During Tennobaum";
                }
            }
            if (base.sourceId === "data:vendor/relay/varzia") {
                context.vendorId = base.sourceId;
                if (shipped.context.tableId !== undefined) {
                    if (!hasVerifiedWikiVendorTable(shipped) || !shipped.context.tableId.startsWith("wiki-vendors/Varzia/")) throw new Error(error);
                    context.tableId = shipped.context.tableId;
                    context.locationLabel = "Varzia (Prime Resurgence, Maroo's Bazaar)";
                }
            } else if (base.sourceId === "data:vendor/fortuna/ticker") {
                if (!hasVerifiedWikiVendorTable(shipped) || shipped.context.tableId !== "wiki-vendors/Star%20Days/21"
                    || !evidence.some(e => e.locator === "Module:Vendors/data#Vendors[Star Days].Offerings[21]"
                        && e.field === `${expectedAlias.value} (Cosmetic), quantity 1; 5 Medical Debt-Bond`)) throw new Error(error);
                Object.assign(context, { tableId: "wiki-vendors/Star%20Days/21", vendorId: base.sourceId,
                    locationLabel: "Ticker (Star Days, Fortuna, Venus)" });
                expectedFacts.repeatability = "event-limited";
            } else if (base.sourceId === "data:vendor/deimos/daughter") {
                if (rewardAlias.evidence.locator !== "Nights of Naberus#Previous_Dates"
                    || !rewardAlias.evidence.field.includes(`(${expectedCosts[0]?.amount} {{Resource|Mother Token}})`)) throw new Error(error);
                Object.assign(context, { vendorId: base.sourceId, locationLabel: "Necralisk", availabilityWindow: "October 1 – November 2, 2026" });
                expectedFacts.prerequisites = [{ kind: "quest", id: PR.HEART_OF_DEIMOS }];
                expectedFacts.availability = "temporarily-unavailable";
                expectedFacts.repeatability = "event-limited";
            } else if (base.sourceId === "data:baro/void-trader") {
                const baro = evidence.find(e => e.locator === `Module:Baro/data#Items[${expectedAlias.value}]`);
                if (!baro || baro.source !== "warframe-wiki" || baro.confidence !== "verified" || baro.sourceRevision !== "revid:2829606"
                    || baro.sourceUrl !== "https://wiki.warframe.com/w/Module:Baro/data?oldid=2829606"
                    || baro.field !== `${expectedAlias.value}, quantity 1; ${expectedCosts.find(c => c.currencyId?.endsWith("/PrimeBucks"))?.amount} Ducats + ${expectedCosts.find(c => c.currencyId === "currency:credits")?.amount} Credits`)
                    throw new Error(error);
                Object.assign(context, { tableId: `wiki-baro/${encodeURIComponent(expectedAlias.value)}`, vendorId: base.sourceId,
                    locationLabel: "Baro Ki'Teer (Void Trader, Tenno Relay)", variant: context.availabilityWindow,
                    availabilityWindow: "Rotating biweekly Void Trader inventory" });
                expectedFacts.repeatability = "event-limited";
            }
            let proofsMatch = retainedProofs;
            if (base.sourceId === "data:event/level-up-for-st-jude-2026") {
                expectedFacts.prerequisitesDisposition = "none";
                expectedFacts.costsDisposition = "none";
                expectedFacts.repeatability = "event-limited";
                proofsMatch = rewardAlias.evidence.locator === "Bombyx Syandana#Acquisition" && evidence.some(e => e.source === "official"
                    && e.confidence === "verified" && e.locator === "Level Up for St. Jude 2026 Marathon#Rewards"
                    && e.sourceRevision === "sha256:f130f4e0e68e60f62c00710023d923934df270ecae3df8b418178d676965df53"
                    && e.field.includes(`${expectedAlias.value}. One code per account. Expires 12/31/26. This reward is no longer available.`));
            } else if (base.id === winterBundleRouteId) {
                const price = expectedCosts[0]?.amount;
                // The published bundle receipt names the accessories-only offer and the legacy article names its umbrella bundle.
                context.variant = "Winter Accessories Bundle — Full bundle price";
                proofsMatch = rewardAlias.evidence.field.includes(`[[Winter Bundle]] for {{pc|${price}}} for the accessory pack`)
                    && evidence.some(e => e.dataset === "Warframe Wiki: Winter Bundle" && verifyPinnedWikiReceipt(e)
                        && e.field.includes("Winter Accessories Bundle") && e.field.includes(`{{pc|${price}}}`));
            }
            if (!proofsMatch || !isDeepStrictEqual(shippedFacts, { ...expectedFacts, context })) throw new Error(error);
        }
    }
    const syandanaExpected = buildSyandanaMarketRoutes([], syandanaCatalog,
        syandanaExports, syandanaResearch).sort((a,b) => a.id.localeCompare(b.id));
    verifyCosmeticCohort(syandanaExpected, syandanaRoutes, "Stale Syandana Market routes.");
    const solsticeMarket = JSON.parse(await readFile("scripts/data/acquisition-overhaul/solstice-market-research.v1.json", "utf8")) as ExpandedSyandanaResearch;
    const solsticeCatalog = Object.fromEntries(solsticeMarket.entries.map(e => [e.itemId, { displayName: e.name }]));
    const solsticeExpectedAll = buildExpandedSyandanaRoutes([], solsticeCatalog,
        syandanaExports, solsticeMarket, { count: 2, prefix: "route:solstice-market/", allowExcluded: true }).sort((a,b) => a.id.localeCompare(b.id));
    const solsticeActual = routes.filter(r => r.id.startsWith("route:solstice-market/") || r.id === winterBundleRouteId);
    const solsticeExpected = solsticeExpectedAll.map(r => r.id === "route:solstice-market/aaf178372e9099adee2d6756"
        ? { ...r, id: winterBundleRouteId } : r);
    verifyCosmeticCohort(solsticeExpected, solsticeActual, "Stale Solstice Market offers.");
    const deadMarket = JSON.parse(await readFile("scripts/data/acquisition-overhaul/day-of-dead-market-research.v1.json", "utf8")) as ExpandedSyandanaResearch;
    const deadCatalog = Object.fromEntries(deadMarket.entries.map(e => [e.itemId, { displayName: e.name }]));
    const deadExpected = buildExpandedSyandanaRoutes([], deadCatalog,
        syandanaExports, deadMarket, { count: 4, prefix: "route:day-of-dead-market/", allowExcluded: true }).sort((a,b) => a.id.localeCompare(b.id));
    const deadActual = routes.filter(r => r.id.startsWith("route:day-of-dead-market/")).sort((a,b) => a.id.localeCompare(b.id));
    verifyCosmeticCohort(deadExpected, deadActual, "Stale Day of the Dead offers.");
    const suparnaResearch = JSON.parse(await readFile("scripts/data/acquisition-overhaul/suparna-syandana-research.v1.json", "utf8")) as ExpandedSyandanaResearch;
    const suparnaCatalog = Object.fromEntries(suparnaResearch.entries.map(e => [e.itemId, { displayName: e.name }]));
    const suparnaExpected = buildExpandedSyandanaRoutes([], suparnaCatalog,
        syandanaExports, suparnaResearch, { count: 1, prefix: "route:syandana-suparna/" }).sort((a,b) => a.id.localeCompare(b.id));
    const suparnaActual = routes.filter(r => r.id.startsWith("route:syandana-suparna/")).sort((a,b) => a.id.localeCompare(b.id));
    verifyCosmeticCohort(suparnaExpected, suparnaActual, "Stale Suparna routes.");
    const solsticeRewards = JSON.parse(await readFile("scripts/data/acquisition-overhaul/solstice-reward-research.v1.json", "utf8")) as SolsticeRewards;
    const solsticeRewardCatalog = Object.fromEntries(solsticeRewards.entries.map(e => [e.itemId, { displayName: e.name }]));
    const solsticeRewardExpected = buildSolsticeRewards([], solsticeRewardCatalog,
        solsticeRewards).sort((a,b) => a.id.localeCompare(b.id));
    const solsticeRewardActual = routes.filter(r => r.id.startsWith("route:solstice-reward/")).sort((a,b) => a.id.localeCompare(b.id));
    verifyCosmeticCohort(solsticeRewardExpected, solsticeRewardActual, "Stale Solstice rewards.");
    for (const expected of buildSolsticeRewardReviews(routes)) {
        const saved = reviews.reviews.find((r: { key: string }) => r.key === expected.key);
        if (!saved || saved.fingerprint !== expected.fingerprint || saved.scope !== expected.scope || saved.status !== expected.status)
            throw new Error("Stale Solstice reward review: " + expected.key);
    }
    const seasonalVendors = JSON.parse(await readFile("scripts/data/acquisition-overhaul/seasonal-vendor-cosmetics.v1.json", "utf8")) as SeasonalVendorCosmetics;
    const vendorCatalog = Object.fromEntries(seasonalVendors.entries.map(e => [e.itemId, { displayName: e.name }]));
    const vendorExpectedAll = buildSeasonalVendorCosmetics([], vendorCatalog,
        seasonalVendors).sort((a,b) => a.id.localeCompare(b.id));
    const vendorActual = routes.filter(r => r.id.startsWith("route:seasonal-vendor-cosmetic/")).sort((a,b) => a.id.localeCompare(b.id));
    const retainedVendorRoutes = vendorExpectedAll.filter(r => {
        if (r.sourceKind !== "nightwave") return true;
        const archived = dec26ArchivedByKey.get(r.rewardItemId + "|" + r.sourceId);
        if (!archived || archived.fingerprint !== researchFingerprint([r]))
            throw new Error("Missing seasonal vendor retirement: " + r.id);
        return false;
    });
    verifyCosmeticCohort(retainedVendorRoutes, vendorActual, "Stale seasonal vendor cosmetics.");
    for (const expected of buildSeasonalVendorCosmeticReviews(routes)) {
        const saved = reviews.reviews.find((r: { key: string }) => r.key === expected.key);
        if (!saved || saved.fingerprint !== expected.fingerprint || saved.scope !== expected.scope || saved.status !== expected.status)
            throw new Error("Stale seasonal vendor review: " + expected.key);
    }
    const primeSyandanaResearch = JSON.parse(await readFile("scripts/data/acquisition-overhaul/prime-syandana-wiki-research.v1.json", "utf8")) as PrimeSyandanaResearch;
    const primeCatalog = Object.fromEntries(primeSyandanaResearch.entries.map(e => [e.itemId, { displayName: e.name }]));
    const primeExpected = buildPrimeSyandanaRoutes([], primeCatalog,
        primeSyandanaResearch).sort((a,b) => a.id.localeCompare(b.id));
    const primeActual = routes.filter(r => r.id.startsWith("route:prime-syandana/")).sort((a,b) => a.id.localeCompare(b.id));
    verifyCosmeticCohort(primeExpected, primeActual, "Stale Prime Syandana routes.");
    for (const expected of buildPrimeSyandanaReviews(routes)) {
        const saved = reviews.reviews.find((r: { key: string }) => r.key === expected.key);
        if (!saved || saved.fingerprint !== expected.fingerprint || saved.scope !== expected.scope || saved.status !== expected.status)
            throw new Error("Stale Prime Syandana review: " + expected.key);
    }
    const expandedResearch = JSON.parse(await readFile("scripts/data/acquisition-overhaul/syandana-market-expanded-research.v1.json", "utf8")) as ExpandedSyandanaResearch;
    const expandedCatalog = Object.fromEntries(expandedResearch.entries.map(e => [e.itemId, { displayName: e.name }]));
    const expandedExpected = buildExpandedSyandanaRoutes([], expandedCatalog,
        syandanaExports, expandedResearch).sort((a,b) => a.id.localeCompare(b.id));
    const expandedActual = routes.filter(r => r.id.startsWith("route:syandana-expanded/")).sort((a,b) => a.id.localeCompare(b.id));
    verifyCosmeticCohort(expandedExpected, expandedActual, "Stale expanded Syandana routes.");
    for (const expected of buildExpandedSyandanaReviews(routes)) {
        const saved = reviewsByKey.get(expected.key);
        if (!saved || saved.fingerprint !== reviewRouteFingerprint(expected.key, expected.scope)
            || saved.scope !== expected.scope || saved.status !== expected.status)
            throw new Error("Stale expanded Syandana review: " + expected.key);
    }
    const seasonalResearch = JSON.parse(await readFile("scripts/data/acquisition-overhaul/seasonal-syandana-wiki-research.v1.json", "utf8")) as SeasonalSyandanaResearch;
    const seasonalCatalog = Object.fromEntries(seasonalResearch.entries.map(e => [e.itemId, { displayName: e.name }]));
    const seasonalExpected = buildSeasonalSyandanaRoutes([], seasonalCatalog,
        syandanaExports, seasonalResearch).sort((a,b) => a.id.localeCompare(b.id));
    const seasonalActual = routes.filter(r => r.id.startsWith("route:seasonal-syandana/")).sort((a,b) => a.id.localeCompare(b.id));
    verifyCosmeticCohort(seasonalExpected, seasonalActual, "Stale seasonal Syandana routes.");
    for (const expected of buildSeasonalSyandanaReviews(routes)) {
        const saved = reviews.reviews.find((r: { key: string }) => r.key === expected.key);
        if (!saved || saved.fingerprint !== expected.fingerprint || saved.scope !== expected.scope || saved.status !== expected.status)
            throw new Error("Stale seasonal Syandana review: " + expected.key);
    }
    const expandedTennoGen = JSON.parse(await readFile("scripts/data/acquisition-overhaul/tennogen-syandana-expanded-research.v1.json", "utf8")) as TennoGenSyandanaResearch;
    const expandedTennoGenIds = new Set(expandedTennoGen.entries.map(e => e.itemId));
    const expandedTennoGenCatalog = Object.fromEntries(expandedTennoGen.entries.map(e => [e.itemId, { displayName: e.name }]));
    const expandedTennoGenExpected = buildTennoGenSyandanaRoutes(routes.filter(r => !expandedTennoGenIds.has(r.rewardItemId)),
        expandedTennoGenCatalog, syandanaExports, expandedTennoGen, { count: 43, prefix: "route:syandana-tennogen-expanded/" }).sort((a,b) => a.id.localeCompare(b.id));
    const expandedTennoGenActual = routes.filter(r => r.id.startsWith("route:syandana-tennogen-expanded/")).sort((a,b) => a.id.localeCompare(b.id));
    if (researchFingerprint(expandedTennoGenExpected) !== researchFingerprint(expandedTennoGenActual)) throw new Error("Stale expanded TennoGen routes.");
    const tennogenResearch = JSON.parse(await readFile("scripts/data/acquisition-overhaul/tennogen-syandana-wiki-research.v1.json", "utf8")) as TennoGenSyandanaResearch;
    const tennogenIds = new Set(tennogenResearch.entries.map(e => e.itemId));
    const tennogenCatalog = Object.fromEntries(tennogenResearch.entries.map(e => [e.itemId, { displayName: e.name }]));
    const tennogenExpected = buildTennoGenSyandanaRoutes(routes.filter(r => !tennogenIds.has(r.rewardItemId)), tennogenCatalog,
        syandanaExports, tennogenResearch).sort((a,b) => a.id.localeCompare(b.id));
    const tennogenActual = routes.filter(r => r.id.startsWith("route:syandana-tennogen/")).sort((a,b) => a.id.localeCompare(b.id));
    if (researchFingerprint(tennogenExpected) !== researchFingerprint(tennogenActual)) throw new Error("Stale TennoGen routes.");
    for (const expected of buildTennoGenSyandanaReviews(routes)) {
        const saved = reviews.reviews.find((r: { key: string }) => r.key === expected.key);
        if (!saved || saved.fingerprint !== expected.fingerprint || saved.scope !== expected.scope || saved.status !== expected.status)
            throw new Error("Stale TennoGen review: " + expected.key);
    }
    const syandanaMigration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/syandana-bundle-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; reason: string; entries: Array<{ priorReview: { key: string; fingerprint: string };
            priorRoutes: typeof routes; currentFingerprint: string }> };
    if (syandanaMigration.schemaVersion !== 1 || !syandanaMigration.reason || syandanaMigration.entries.length !== 3)
        throw new Error("Invalid Syandana bundle review migration.");
    for (const entry of syandanaMigration.entries) {
        const current = syandanaRoutes.filter(r => r.rewardItemId + "|" + r.sourceId === entry.priorReview.key).sort((a,b) => a.id.localeCompare(b.id));
        const expectedBundleFp = followDec18Reconcile(entry.priorReview.key, entry.currentFingerprint);
        if (researchFingerprint(entry.priorRoutes) !== entry.priorReview.fingerprint
            || researchFingerprint(current) !== expectedBundleFp || entry.priorReview.fingerprint === entry.currentFingerprint)
            throw new Error("Stale Syandana bundle review migration.");
    }
    for (const expected of buildSyandanaMarketReviews(routes)) {
        const saved = reviews.reviews.find((r: { key: string }) => r.key === expected.key);
        if (!saved || saved.fingerprint !== expected.fingerprint || saved.scope !== expected.scope || saved.status !== expected.status)
            throw new Error("Stale Syandana Market review: " + expected.key);
    }
    for (const expected of buildRailjackBattleEnemyReviews(routes)) {
        const saved = reviewsByKey.get(expected.key);
        if (!saved || saved.fingerprint !== expected.fingerprint || saved.status !== expected.status || saved.scope !== expected.scope)
            throw new Error("Stale Railjack enemy review: " + expected.key);
    }
    const railjackMigrations = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/railjack-poi-review-migrations.v1.auto.json.gz")).toString("utf8")) as {
        schemaVersion: number; reason: string; entries: Array<{ priorReview: { key: string; fingerprint: string }; priorRoute: typeof routes[number] }> };
    if (railjackMigrations.schemaVersion !== 1 || !railjackMigrations.reason || railjackMigrations.entries.length !== 84
        || new Set(railjackMigrations.entries.map(e => e.priorReview.key)).size !== 84
        || railjackMigrations.entries.some(e => researchFingerprint([e.priorRoute]) !== e.priorReview.fingerprint))
        throw new Error("Stale Railjack Point of Interest review migration.");
    const railjackCrosswalk = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/railjack-poi-cache-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
        officialSha256: string; previous: typeof routes };
    const railjackExpected = reconcileRailjackPointOfInterestCaches(railjackCrosswalk.previous, familyOfficial.rows, familyOfficial.sha256).routes.sort((a,b) => a.id.localeCompare(b.id));
    const railjackIds = new Set(railjackCrosswalk.previous.map(r => r.id));
    const railjackActual = routes.filter(r => railjackIds.has(r.id)).sort((a,b) => a.id.localeCompare(b.id));
    if (railjackCrosswalk.officialSha256 !== familyOfficial.sha256 || railjackActual.length !== 84
        || researchFingerprint(railjackExpected) !== researchFingerprint(railjackActual))
        throw new Error("Stale Railjack Point of Interest cache crosswalk.");
    auditVoidTraces(routes);
    for (const expected of [...buildEarthPlantReviews(routes), ...buildRegionalPlantReviews(routes), ...buildVoidTracesReviews(routes), ...buildOrokinCellCacheReviews(routes), ...buildResourceCacheFamilyReviews(routes), ...buildResourceCacheFamilyReviews(routes, ADDITIONAL_RESOURCE_CACHE_FAMILIES), ...buildResourceCacheFamilyReviews(routes, RARE_RESOURCE_CACHE_FAMILIES), ...buildRailjackPointOfInterestReviews(routes)]) {
        const saved = reviews.reviews.find((r: { key: string }) => r.key === expected.key);
        if (!saved || saved.fingerprint !== expected.fingerprint || saved.scope !== expected.scope
            || JSON.stringify(saved.routeIds) !== JSON.stringify(expected.routeIds))
            throw new Error("Stale scoped acquisition review: " + expected.key);
    }
}
const modQuantityReviews = candidate ? buildOfficialModQuantityReviewLedger(routes, official.sha256).reviews : [];
const itemQuantityReviews = candidate ? [...buildOfficialItemQuantityReviews(routes), ...buildOfficialArcaneQuantityReviews(routes)] : [];
const itemQuantityByItem = new Map<string, typeof itemQuantityReviews>();
const itemQuantityByRoute = new Map<string, string>();
for (const review of itemQuantityReviews) {
    const group = itemQuantityByItem.get(review.itemId) ?? [];
    group.push(review);
    itemQuantityByItem.set(review.itemId, group);
    for (const id of review.routeIds) itemQuantityByRoute.set(id, review.key);
}
const refinementReviews = candidate ? buildRelicRefinementReviewLedger(routes,
    await readFile("external/warframe-items/raw/Relics.json")).reviews : [];
const refinementByItem = new Map(refinementReviews.map(review => [review.itemId, review]));
const refinementByRoute = new Map(refinementReviews.flatMap(review => review.routeIds.map(id => [id, review.key] as const)));
if (candidate) {
    auditNormalCircuitAugments(routes.map(r => {
        const faction = FACTION_AUGMENT_RANKS.find(f => r.sourceId === "data:vendor/syndicate/" + f.slug);
        if (!faction || !hasVerifiedSyndicateModuleListing(r, faction.name, "Mod", 5, faction.title)
            || !isDeepStrictEqual(r.prerequisites, [{ kind: "syndicate-rank", id: faction.syndicateId, minimum: 5 }])) return r;
        return { ...r, prerequisites: [{ kind: "syndicate-rank", id: faction.rankId }] };
    }));
    auditSalvageExtractors(routes);
    const crosswalk = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/conclave-tempest-crosswalk.v1.auto.json.gz")).toString("utf8"));
    auditConclaveTempest(routes, crosswalk.entries);
}
const scopedReviews = candidate ? [...buildBoundedCoreResourceReviews(routes), ...buildRelicOpeningReviews(routes), ...buildSalvageExtractorReviews(routes), ...buildConclaveTempestReviews(routes), ...buildNormalCircuitAugmentReviews(routes), ...buildDistinctEnemyModReviews(routes), ...buildLinkedEnemyModReviews(routes), ...buildHydrolystFuryReviews(routes), ...buildBailiffFlowReviews(routes), ...buildVayHekModReviews(routes), ...buildConflictingTableReviews(routes), ...buildCorpusRamsledReviews(routes), ...buildFactionAugmentReviews(routes), ...buildFactionWeaponAugmentReviews(routes), ...buildFactionRestoreReviews(routes), ...buildClanRestoreReviews(routes), ...buildFactionSigilReviews(routes), ...buildFactionCosmeticReviews(routes), ...buildGrandmotherDecorationReviews(routes), ...buildGrandmotherFixedReviews(routes), ...buildDeimosSurfaceResourceReviews(routes), ...buildFortunaGatheringReviews(routes), ...buildCetusGatheringReviews(routes), ...buildThumperResourceReviews(routes), ...buildVendorIdentityReviews(routes), ...buildNetracellLanthornReviews(routes), ...buildVoidSurplusReviews(routes), ...buildGalleonReviews(routes), ...buildGhoulWeaponReviews(routes), ...buildOrphixReviews(routes), ...buildIcebindReviews(routes), ...buildKullervoBaneReviews(routes), ...buildMesoD1FormaReviews(routes), ...buildSortieReviews(routes), ...buildWeeklyTrackBoosterReviews(routes), ...buildAbyssalReviews(routes), ...buildEternaReviews(routes), ...buildFergolyteReviews(routes), ...buildScuttlerReviews(routes), ...buildTauSpecimenReviews(routes), ...buildIdentifiedModReviews(routes), ...buildProfitTakerPhase3Reviews(routes), ...buildProfitTakerPhases124Reviews(routes), ...buildInitialFactionSigilReviews(routes), ...buildFactionSpecterReviews(routes), ...buildSyndicatePackAyaReviews(routes)] : [];
const scopedByItem = new Map<string, typeof scopedReviews>();
const scopedByRoute = new Map<string, string>();
for (const review of scopedReviews) {
    const group = scopedByItem.get(review.itemId) ?? [];
    group.push(review);
    scopedByItem.set(review.itemId, group);
    for (const id of review.routeIds) scopedByRoute.set(id, review.key);
}
const modQuantityByItem = new Map<string, typeof modQuantityReviews>();
const modQuantityByRoute = new Map<string, string>();
for (const review of modQuantityReviews) {
    const group = modQuantityByItem.get(review.itemId) ?? [];
    group.push(review);
    modQuantityByItem.set(review.itemId, group);
    for (const id of review.routeIds) modQuantityByRoute.set(id, review.key);
}

const marketRefresh = candidate ? JSON.parse(await readFile("scripts/data/acquisition-overhaul/market-source-refresh-migration.v1.json", "utf8")) as {
    schemaVersion: number; previousSourceSha256: string; currentSourceSha256: string; previousSourceUrl: string;
    currentSourceUrl: string; reason: string; migrations: Array<{key: string; from: string; to: string}>;
} : null;
const marketRefreshByKey = new Map((marketRefresh?.migrations ?? []).map(entry => [entry.key, entry]));
const creditBlueprintMigrations = candidate ? JSON.parse(await readFile(
    "scripts/data/acquisition-overhaul/credit-blueprint-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; reason: string; migrations: Array<{ key: string; from: string; to: string }> } : null;
const creditBlueprintByKey = new Map((creditBlueprintMigrations?.migrations ?? []).map(m => [m.key, m]));
const macheteMigrations = candidate ? JSON.parse(await readFile("scripts/data/acquisition-overhaul/machete-review-migration.v1.json", "utf8")) as {
    schemaVersion: number; migrations: Array<{ key: string; from: string; to: string; previousRoutes: typeof routes }> } : null;
const macheteByKey = new Map((macheteMigrations?.migrations ?? []).map(m => [m.key, m]));
const frameBlueprintMigrations = candidate ? JSON.parse(await readFile("scripts/data/acquisition-overhaul/warframe-blueprint-review-migrations.v1.json", "utf8")) as {
    schemaVersion: number; migrations: Array<{ key: string; from: string; to: string; previousRoutes: typeof routes }> } : null;
const frameBlueprintByKey = new Map((frameBlueprintMigrations?.migrations ?? []).map(m => [m.key, m]));
const dagathMarketMigration = candidate ? JSON.parse(await readFile("scripts/data/acquisition-overhaul/dagath-review-migrations.v1.json", "utf8")) as {
    migrations: Array<{previousRoutes: AcquisitionRoute[]; previousReview?: {key: string; fingerprint: string}; current: Array<{key: string; fingerprint: string}>}> } : null;
const dagathMarketByKey = new Map((dagathMarketMigration?.migrations ?? []).flatMap(m => m.previousReview
    ? m.current.map(c => [c.key, {from: m.previousReview!.fingerprint, to: c.fingerprint}] as const) : []));
function followMarketRefresh(key: string, fingerprint: string): string {
    const migration = marketRefreshByKey.get(key);
    const refreshed = migration?.from === fingerprint ? migration.to : fingerprint;
    const blueprint = creditBlueprintByKey.get(key);
    const certified = blueprint?.from === refreshed ? blueprint.to : refreshed;
    const machete = macheteByKey.get(key);
    const corrected = machete?.from === certified ? machete.to : certified;
    const frame = frameBlueprintByKey.get(key);
    const framed = frame?.from === corrected ? frame.to : corrected;
    const dagath = dagathMarketByKey.get(key);
    const dagathed = dagath?.from === framed ? dagath.to : framed;
    return followDec18Reconcile(key, dagathed);
}
const reviewKeys = new Set<string>();
for (const review of reviews.reviews) {
    if (reviewKeys.has(review.key) || !["pending", "in progress", "verified", "blocked"].includes(review.status)
        || !review.itemId || !review.sourceId || !review.evidence?.length || !review.nextAction) {
        throw new Error("Invalid research review: " + review.key);
    }
    reviewKeys.add(review.key);
}
const recipesById = new Map(Object.values(auditRecipes).flat().map(recipe => [recipe.id, recipe]));

if (candidate) {
    const migration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/salvage-extractor-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; previousReview: { key: string; fingerprint: string };
            previousRoutes: typeof routes; currentFingerprint: string; reason: string }> };
    if (migration.schemaVersion !== 1 || migration.migrations.length !== 4) throw new Error("Invalid Salvage review migration.");
    for (const entry of migration.migrations) {
        const review = reviews.reviews.find((r: { key: string }) => r.key === entry.key);
        const expected = followDec18Reconcile(entry.key, entry.currentFingerprint);
        if (entry.previousReview.key !== entry.key || researchFingerprint(entry.previousRoutes) !== entry.previousReview.fingerprint
            || review?.fingerprint !== expected || reviewRouteFingerprint(entry.key, review.scope) !== expected
            || !entry.reason) throw new Error("Stale Salvage review migration: " + entry.key);
    }
}
const landingCraftBytes = candidate && reviews.reviews.some((review: { scope?: string }) => review.scope === "landing-craft-drop")
    ? await readFile("external/warframe-items/raw/All.json") : null;
const landingCraftRecipeBytes = landingCraftBytes ? await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json") : null;
const landingCraftIndex = landingCraftBytes ? buildLandingCraftRewardIndex(JSON.parse(landingCraftBytes.toString("utf8"))) : new Map();
const regionalPoolBytes = candidate ? await readFile("scripts/data/region-resource-pools.v1.json") : null;
const regionalPools = regionalPoolBytes ? JSON.parse(regionalPoolBytes.toString("utf8")) as {
    ids: Record<string, string>; pools: Record<string, Array<string | [string, number, number, number]>>;
} : null;
const rareBlueprintSourceHash = candidate ? hashText(await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json")) : null;
for (const review of reviews.reviews) {
    if (review.scope === "rare-resource-market-excluded"
        && (review.sourceFingerprint !== rareBlueprintSourceHash || review.status !== "blocked"
            || routes.some(route => route.rewardItemId === review.itemId)))
        throw new Error("Recheck excluded rare resource blueprint: " + review.itemId);
    if (review.previousSourceFingerprint && (review.scope !== "landing-craft-drop"
        || !["4cfc189b616d43b8ef3457751258a90202b7d936c18354974c6ee01e036ddbeb", "f4bcb6c2268e899860c659d8d417fd03100a5a5db037ff63fe737adc0ef3840e", "c5ddb7c95bd6f5d29d47f68b010a3712350a5cf435a0e628790ca324120a863d", "9280e166bc32506060b8803c5eb37e01c881cf17d13bd5d0475c085f57b15935"].includes(review.previousSourceFingerprint)
        || !review.sourceRefreshReason)) throw new Error("Invalid source refresh lineage: " + review.key);
    if (review.scope === "landing-craft-drop") {
        const entry = landingCraftIndex.get(String(review.fields?.identity ?? "").toLowerCase());
        if (!landingCraftBytes || !landingCraftRecipeBytes || review.recipeSourceFingerprint !== hashText(landingCraftRecipeBytes)
            || review.sourceFingerprint !== hashText(landingCraftBytes)
            || entry?.id !== review.itemId || !routeFacts.has(review.key)) {
            throw new Error("Stale landing craft review, recheck source facts: " + review.key);
        }
    }
    if (review.scope === "regional-pool") {
        const entries = regionalPools?.pools[review.sourceId] ?? [];
        const matches = entries.some(entry => Array.isArray(entry)
            && "items:/Lotus/Types/" + regionalPools?.ids[entry[0]] === review.itemId);
        if (!regionalPoolBytes || review.sourceFingerprint !== hashText(regionalPoolBytes) || !matches) {
            throw new Error("Stale regional pool review, recheck source facts: " + review.key);
        }
    }
    if (!review.fingerprint) continue;
    const recipe = review.scope === "recipe" ? recipesById.get(review.sourceId) : undefined;
    const fingerprint = review.scope === "recipe" ? recipe && researchFingerprint(recipe) : reviewRouteFingerprint(review.key, review.scope);
    if (fingerprint !== review.fingerprint) {
        throw new Error("Stale research review, recheck source facts: " + review.key);
    }
}
if (candidate) {
    const migration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/cipher-research-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; reason: string; migrations: Array<{ key: string; from: string; to: string;
            priorReview: { key: string; fingerprint: string; scope: string }; priorRoutes: typeof routes }> };
    const entry = migration.migrations[0];
    const review = reviews.reviews.find((r: { key: string }) => r.key === entry?.key);
    const cipherExpected = entry ? followDec18Reconcile(entry.key, entry.to) : "";
    if (migration.schemaVersion !== 1 || !migration.reason || migration.migrations.length !== 1 || !entry
        || entry.priorReview.key !== entry.key || entry.priorReview.fingerprint !== entry.from
        || researchFingerprint(entry.priorRoutes) !== entry.from || entry.from === entry.to
        || researchFingerprint(routeFacts.get(entry.key)) !== cipherExpected || review?.fingerprint !== cipherExpected
        || review.scope !== entry.priorReview.scope)
        throw new Error("Stale Cipher research review migration.");
}
if (candidate) {
    const sortieMigration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/sortie-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; from: string; to: string;
            priorReview: { key: string; fingerprint: string; scope: string }; priorRoutes: typeof routes }> };
    if (sortieMigration.schemaVersion !== 1 || sortieMigration.migrations.length !== 7
        || new Set(sortieMigration.migrations.map(m => m.key)).size !== 7) throw new Error("Invalid Sortie review migration.");
    for (const entry of sortieMigration.migrations) {
        const review = reviews.reviews.find((r: {key: string}) => r.key === entry.key);
        const expectedSortie = followDec18Reconcile(entry.key, entry.to);
        if (entry.priorReview.key !== entry.key || entry.priorReview.fingerprint !== entry.from
            || researchFingerprint(entry.priorRoutes) !== entry.from || entry.from === entry.to
            || researchFingerprint(routeFacts.get(entry.key)) !== expectedSortie || review?.fingerprint !== expectedSortie
            || review.scope !== entry.priorReview.scope) throw new Error("Stale Sortie review migration: " + entry.key);
    }
}
if (candidate) {
    const migration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/icebind-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; reason: string; migrations: Array<{ key: string; from: string; to: string;
            priorReview: { key: string; fingerprint: string; scope: string }; priorRoutes: typeof routes }> };
    if (migration.schemaVersion !== 1 || !migration.reason || migration.migrations.length !== 10
        || new Set(migration.migrations.map(m => m.key)).size !== 10) throw new Error("Invalid Icebind review migration.");
    for (const entry of migration.migrations) {
        const review = reviews.reviews.find((r: {key: string}) => r.key === entry.key);
        const expectedIcebind = followDec18Reconcile(entry.key, entry.to);
        if (entry.priorReview.key !== entry.key || entry.priorReview.fingerprint !== entry.from
            || researchFingerprint(entry.priorRoutes) !== entry.from || entry.from === entry.to
            || researchFingerprint(routeFacts.get(entry.key)) !== expectedIcebind || review?.fingerprint !== expectedIcebind
            || review.scope !== entry.priorReview.scope) throw new Error("Stale Icebind review migration: " + entry.key);
    }
}
if (candidate) {
    const migration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/hallowed-flame-access-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; from: string; to: string;
            priorReview: { key: string; scope: string; fingerprint: string }; priorRoutes: typeof routes }> };
    if (migration.schemaVersion !== 1 || migration.migrations.length !== 7 || new Set(migration.migrations.map(m => m.key)).size !== 7)
        throw new Error("Invalid Hallowed Flame review migration.");
    for (const entry of migration.migrations) {
        const review = reviews.reviews.find(r => r.key === entry.key);
        const expectedHallowed = followDec18Reconcile(entry.key, entry.to);
        if (entry.priorReview.key !== entry.key || entry.priorReview.fingerprint !== entry.from
            || researchFingerprint(entry.priorRoutes) !== entry.from
            || researchFingerprint(applyHallowedFlameAccess(entry.priorRoutes)) !== entry.to
            || researchFingerprint(routeFacts.get(entry.key)) !== expectedHallowed || review?.fingerprint !== expectedHallowed
            || review.scope !== entry.priorReview.scope)
            throw new Error("Stale Hallowed Flame review migration: " + entry.key);
    }
}
if (candidate) {
    const migration = JSON.parse(gunzipSync(await readFile("scripts/data/acquisition-overhaul/landing-craft-drop-review-migration.v1.json.gz")).toString("utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; from: string; to: string;
            priorReview: { key: string; fingerprint: string; scope: string }; priorRoutes: typeof routes }>;
    };
    const officialRows = JSON.parse(gunzipSync(await readFile("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")).rows;
    if (migration.schemaVersion !== 1 || migration.migrations.length !== 33
        || new Set(migration.migrations.map(m => m.key)).size !== 33) throw new Error("Invalid landing craft review migration.");
    for (const entry of migration.migrations) {
        const review = reviews.reviews.find(r => r.key === entry.key);
        const transformed = reconcileLandingCraftDrops(entry.priorRoutes, officialRows, new Set()).routes;
        const expectedLanding = followDec18Reconcile(entry.key, entry.to);
        if (entry.priorReview.key !== entry.key || entry.priorReview.scope !== "landing-craft-drop"
            || entry.priorReview.fingerprint !== entry.from || researchFingerprint(entry.priorRoutes) !== entry.from
            || researchFingerprint(transformed) !== entry.to || researchFingerprint(routeFacts.get(entry.key)) !== expectedLanding
            || review?.fingerprint !== expectedLanding || review.scope !== "landing-craft-drop")
            throw new Error("Stale landing craft review migration: " + entry.key);
    }
}
if (candidate) {
    const migration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/bounty-summary-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; key: string; from: string; to: string; priorReview: { key: string; fingerprint: string };
        priorRoute: (typeof routes)[number]; reason: string };
    const crosswalk = JSON.parse(await readFile("scripts/data/acquisition-overhaul/bounty-summary-crosswalk.v1.auto.json", "utf8")) as {
        entries: BountySummaryCrosswalk[] };
    const officialSnapshot = JSON.parse(gunzipSync(await readFile("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as { sha256: string; rows: Parameters<typeof auditBountySummaryCrosswalk>[1] };
    const normBountyLabel = (name: string) => (parseQuantityLabel(name)?.rewardLabel ?? name).normalize("NFKC").trim().toLowerCase();
    const officialBountyRows = Map.groupBy(
        officialSnapshot.rows.filter(row => row.rotation && row.stage),
        row => JSON.stringify([row.sourceId, row.rotation, row.stage]),
    );
    const bountyStageTargetIds = new Set(crosswalk.entries.flatMap(entry => entry.stageRouteIds));
    auditBountySummaryCrosswalk(routes.map(r => {
        if (!bountyStageTargetIds.has(r.id) || r.chance.kind !== "known") return r;
        const key = JSON.stringify([r.sourceId, r.context.rotation, r.context.stageLabel]);
        const label = normBountyLabel(r.rewardAlias.value);
        const slots = (officialBountyRows.get(key) ?? []).flatMap((row, index) =>
            normBountyLabel(row.label) === label && (parseQuantityLabel(row.label)?.quantity ?? r.quantityMin) === r.quantityMin
                ? [{ row, locator: `${row.section}#${row.sourceId}/Rotation ${row.rotation}/${row.stage}/row[${index}]` }] : []);
        const chance = r.chance.value;
        if (slots.some(({ row }) => Math.abs(row.chance - chance) <= 0.00005001)) return r;
        const combinedChance = slots.reduce((sum, { row }) => sum + row.chance, 0);
        if (slots.length < 2 || Math.abs(combinedChance - chance) > 0.00005001 * slots.length
            || slots.some(({ row, locator }) => !r.evidence.some(e => e.source === "official" && e.confidence === "verified"
                && e.sourceUrl === "https://www.warframe.com/droptables" && e.sourceRevision === `sha256:${officialSnapshot.sha256.slice(0, 12)}`
                && e.locator === locator && e.field === `${row.label} (${(row.chance * 100).toFixed(2)}%)`)))
            throw new Error("Unpublished bounty stage target: " + r.id);
        // Replay the legacy single-slot crosswalk after proving every constituent of the published aggregate.
        return { ...r, chance: { ...r.chance, value: slots[0]!.row.chance } };
    }), officialSnapshot.rows, crosswalk.entries);
    const excluded = JSON.parse(await readFile("scripts/data/acquisition-overhaul/unsupported-conclave-resources.v1.auto.json", "utf8")) as {
        schemaVersion: number; sourceSha256: string; entries: UnsupportedConclaveResource[] };
    if (excluded.schemaVersion !== 1 || excluded.entries.length !== 4 || excluded.sourceSha256 !== (officialSnapshot as { sha256?: string }).sha256)
        throw new Error("Stale unsupported Conclave resource snapshot");
    auditUnsupportedConclaveResources(routes, officialSnapshot.rows, excluded.entries);
    auditLaboratoryResources(routes);
    const current = routeFacts.get(migration.key) as (typeof routes) | undefined;
    const preCleanupCurrent = current ? current.map(restorePreCleanupRoute) : [];
    const previous = current ? [...preCleanupCurrent, migration.priorRoute].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : [];
    const entry = crosswalk.entries.find(e => e.summaryId === migration.priorRoute.id);
    const expectedBountySummary = followDec18Reconcile(migration.key, migration.to);
    if (migration.schemaVersion !== 1 || !migration.reason || migration.priorReview.key !== migration.key
        || migration.priorReview.fingerprint !== migration.from || migration.from === migration.to
        || migration.priorRoute.rewardItemId + "|" + migration.priorRoute.sourceId !== migration.key
        || !current || researchFingerprint(previous) !== migration.from
        || researchFingerprint(preCleanupCurrent) !== migration.to
        || researchFingerprint(current) !== expectedBountySummary
        || !entry || entry.summaryFingerprint !== researchFingerprint(migration.priorRoute)
        || JSON.stringify(entry.stageRouteIds) !== JSON.stringify(current.map(r => r.id).sort())
        || reviews.reviews.find((r: { key: string }) => r.key === migration.key)?.fingerprint !== expectedBountySummary)
        throw new Error("Stale bounty summary review migration.");
}
if (candidate) {
    const migration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/laboratory-resource-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; reason: string; migrations: Array<{ key: string; from: string; to: string;
            priorReview: { key: string; fingerprint: string }; priorRoutes: (typeof routes); currentFields: Record<string, string> }> };
    if (migration.schemaVersion !== 1 || !migration.reason || migration.migrations.length !== 16
        || new Set(migration.migrations.map(m => m.key)).size !== 16) throw new Error("Invalid laboratory review migrations");
    for (const entry of migration.migrations) {
        const current = routeFacts.get(entry.key) as (typeof routes) | undefined;
        const ids = new Set(entry.priorRoutes.map(r => r.id));
        const previous = current ? [...current.filter(r => !ids.has(r.id)), ...entry.priorRoutes]
            .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : [];
        const review = reviews.reviews.find((r: { key: string }) => r.key === entry.key);
        const expected = followDec18Reconcile(entry.key, entry.to);
        if (!current || !entry.priorRoutes.length || entry.priorReview.key !== entry.key || entry.priorReview.fingerprint !== entry.from
            || entry.from === entry.to || researchFingerprint(previous) !== entry.from || researchFingerprint(current) !== expected
            || review?.fingerprint !== expected || review.scope !== "laboratory-eximus-resource"
            || JSON.stringify(review.fields) !== JSON.stringify(entry.currentFields)
            || entry.priorRoutes.some(r => r.rewardItemId + "|" + r.sourceId !== entry.key || r.context.stageLabel !== "Regional enemy and container pickups"))
            throw new Error("Stale laboratory resource review migration: " + entry.key);
    }
}

function reviewLineageMatches(key: string, previous: string): boolean {
    const expected = followDec18Reconcile(key, previous);
    const review = reviewsByKey.get(key);
    if (review) return review.fingerprint === expected && reviewRouteFingerprint(key, review.scope) === expected;
    return !routeFacts.has(key) && dec26ArchivedByKey.get(key)?.fingerprint === expected;
}
if (candidate) {
    const migration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/research-dante-unlock-migration.v1.json", "utf8")) as {
        schemaVersion: number; key: string; from: string; to: string; priorReview: { key: string; fingerprint: string }; reason: string };
    const group = routeFacts.get(migration.key);
    const preRelease = dec26ReleaseReconcile!.priorResearchDanteUnlockRoutes;
    const previous = preRelease.map(route => {
        const context = { ...route.context };
        delete context.availabilityWindow;
        return { ...route, context };
    });
    if (migration.schemaVersion !== 1 || !migration.reason || !group || !preRelease.length
        || preRelease.some(r => r.rewardItemId + "|" + r.sourceId !== migration.key)
        || migration.priorReview.key !== migration.key || migration.priorReview.fingerprint !== migration.from
        || migration.from === migration.to || researchFingerprint(previous) !== migration.from
        || researchFingerprint(preRelease) !== migration.to || !reviewLineageMatches(migration.key, migration.to))
        throw new Error("Stale Research Dante unlock review migration");
}

if (candidate) {
    const migrations = JSON.parse(await readFile("scripts/data/acquisition-overhaul/relic-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; from: string; to: string; reason: string }>;
    };
    const rareMigrations = JSON.parse(await readFile("scripts/data/acquisition-overhaul/rare-resource-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; from: string; to: string; reason: string }> };
    if (rareMigrations.schemaVersion !== 1 || rareMigrations.migrations.length !== 6
        || rareMigrations.migrations.some(m => !/^[a-f0-9]{64}$/.test(m.from) || !/^[a-f0-9]{64}$/.test(m.to)
            || m.from === m.to || !m.reason || (reviews.reviews.find((r: { key: string }) => r.key === m.key)?.fingerprint
                ?? salvageHistoricalReviews.find(r => r.key === m.key)?.fingerprint) !== followMarketRefresh(m.key, m.to)))
        throw new Error("Stale rare-resource review migration.");
    const wikiMarketMigrations = JSON.parse(await readFile("scripts/data/acquisition-overhaul/wiki-market-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; from: string; to: string; reason: string }> };
    const wikiReviews = new Map(reviews.reviews.map((r: { key: string; fingerprint?: string }) => [r.key, r.fingerprint]));
    if (wikiMarketMigrations.schemaVersion !== 1 || wikiMarketMigrations.migrations.length !== 523
        || new Set(wikiMarketMigrations.migrations.map(m => m.key)).size !== 523
        || wikiMarketMigrations.migrations.some(m => !/^[a-f0-9]{64}$/.test(m.from) || !/^[a-f0-9]{64}$/.test(m.to)
            || m.from === m.to || !m.reason || wikiReviews.get(m.key) !== followMarketRefresh(m.key, m.to))) throw new Error("Stale Wiki Market review migration.");
    const platinumMigrations = JSON.parse(await readFile("scripts/data/acquisition-overhaul/platinum-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; from: string; to: string; reason: string }> };
    if (platinumMigrations.schemaVersion !== 1 || platinumMigrations.migrations.length !== 1
        || platinumMigrations.migrations.some(m => !/^[a-f0-9]{64}$/.test(m.from) || !/^[a-f0-9]{64}$/.test(m.to)
            || m.from === m.to || !m.reason || (reviews.reviews.find((r: { key: string }) => r.key === m.key)?.fingerprint
                ?? salvageHistoricalReviews.find(r => r.key === m.key)?.fingerprint) !== followMarketRefresh(m.key, m.to)))
        throw new Error("Stale Platinum Market review migration.");
    const reviewByKey = new Map(reviews.reviews.map((r: { key: string; fingerprint?: string }) => [r.key, r]));
    const eternaMigrations = JSON.parse(await readFile("scripts/data/acquisition-overhaul/eterna-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ key: string; from: string; to: string; reason: string }> };
    const eternaByKey = new Map(eternaMigrations.migrations.map(m => [m.key, m]));
    if (eternaMigrations.schemaVersion !== 1 || eternaByKey.size !== 8 || eternaMigrations.migrations.length !== 8
        || eternaMigrations.migrations.some(m => !m.key.endsWith("|data:relic/requiem/eterna") || !m.reason
            || !/^[a-f0-9]{64}$/.test(m.from) || !/^[a-f0-9]{64}$/.test(m.to) || m.from === m.to
            || migrations.migrations.find(prior => prior.key === m.key)?.to !== m.from
            || (reviewByKey.get(m.key) as { fingerprint?: string } | undefined)?.fingerprint !== followDec18Reconcile(m.key, m.to)))
        throw new Error("Stale Eterna review migration.");
    if (migrations.schemaVersion !== 1 || new Set(migrations.migrations.map(m => m.key)).size !== migrations.migrations.length
        || migrations.migrations.some(m => !/^[a-f0-9]{64}$/.test(m.from) || !/^[a-f0-9]{64}$/.test(m.to)
            || m.from === m.to || !m.reason || (reviewByKey.get(m.key) as { fingerprint?: string } | undefined)?.fingerprint !== (eternaByKey.get(m.key)?.from === m.to ? followDec18Reconcile(m.key, eternaByKey.get(m.key)!.to) : followMarketRefresh(m.key, m.to))))
        throw new Error("Stale relic review migration.");
}

if (candidate) {
    const archive = JSON.parse(await readFile("scripts/data/acquisition-overhaul/superseded-research-reviews.v1.json", "utf8")) as {
        schemaVersion: number; reviews: Array<{ original: { key: string; itemId: string; scope: string }; canonicalKey: string }>;
    };
    if (archive.schemaVersion !== 1 || new Set(archive.reviews.map(r => r.original.key)).size !== archive.reviews.length
        || archive.reviews.some(r => r.original.scope !== "conclave-resource"
            || r.canonicalKey !== r.original.itemId + "|data:conclave"
            || (!reviewsByKey.has(r.canonicalKey) && !dec23ArchivedByKey.has(r.canonicalKey))))
        throw new Error("Invalid superseded Conclave review lineage");
}
if (candidate) {
    const migration = marketRefresh!;
    const dec18 = dec18MainReconcile!;
    const dec19 = dec19MainReconcile!;
    const currentAllSha = hashText(await readFile("external/warframe-items/raw/All.json"));
    const currentRecipesSha = hashText(await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json"));
    const byKey = new Map(reviews.reviews.map((review: {key: string; fingerprint?: string}) => [review.key, review.fingerprint]));
    const hex = validFingerprint;
    const dec26 = dec26ReleaseReconcile!;
    const passB = JSON.parse(await readFile("scripts/data/acquisition-reaudit/reaudit-report.v2.json", "utf8")) as {
        schemaVersion: number; fingerprints: { productionRoutesUncompressedSha256: string };
    };
    if (passB.schemaVersion !== 2 || passB.fingerprints.productionRoutesUncompressedSha256 !== routeSnapshotSha256)
        throw new Error("Candidate routes do not match the published Pass B release snapshot.");
    if (dec26.schemaVersion !== 1 || !dec26.reason || !dec26.migrations.length
        || dec26ReconcileByKey.size !== dec26.migrations.length || dec26ArchivedByKey.size !== dec26.archivedReviews.length
        || !dec26.coverageMigrations.length || dec26CoverageByItem.size !== dec26.coverageMigrations.length
        || !dec26.certificationMigrations.length || dec26CertificationByItem.size !== dec26.certificationMigrations.length
        || new Set(dec26.addedReviewKeys).size !== dec26.addedReviewKeys.length)
        throw new Error("Invalid Dec 26 release reconcile migration.");
    for (const entry of dec26.migrations) {
        const review = reviewsByKey.get(entry.key);
        if (!hex(entry.from) || !hex(entry.to) || entry.from === entry.to || byKey.get(entry.key) !== entry.to
            || (review?.scope ?? "unscoped") !== entry.scope || reviewRouteFingerprint(entry.key, entry.scope) !== entry.to
            || ((entry.previousStatus !== undefined || entry.currentStatus !== undefined)
                && (!entry.previousStatus || entry.previousStatus === entry.currentStatus || review?.status !== entry.currentStatus)))
            throw new Error("Stale Dec 26 release reconcile entry: " + entry.key);
    }
    for (const { review, reason } of dec26.archivedReviews) {
        if (!reason || !review.scope || !hex(review.fingerprint) || review.key !== review.itemId + "|" + review.sourceId
            || byKey.has(review.key) || dec26ReconcileByKey.has(review.key) || routeFacts.has(review.key))
            throw new Error("Invalid Dec 26 archived review: " + review.key);
    }
    for (const key of dec26.addedReviewKeys) {
        const review = reviewsByKey.get(key);
        const group = routeFacts.get(key);
        if (review?.scope !== releaseReviewScope || review.status !== "verified" || !hex(review.fingerprint) || !group?.length
            || dec26ReconcileByKey.has(key) || researchFingerprint(group) !== review.fingerprint)
            throw new Error("Invalid Dec 26 added review: " + key);
        const matched = new Set<typeof review.evidence[number]>();
        for (const route of group) {
            let hasProof = false;
            for (const proof of route.evidence) {
                if (proof.confidence !== "verified" || !["official", "warframe-wiki", "public-export"].includes(proof.source)) continue;
                for (const receipt of review.evidence) {
                    if (receipt.url === proof.sourceUrl && receipt.version === (proof.sourceRevision ?? proof.recordKey)
                        && receipt.scope === (proof.locator ?? proof.field)) {
                        matched.add(receipt);
                        hasProof = true;
                    }
                }
            }
            if (!hasProof) throw new Error("Missing Dec 26 review receipt: " + route.id);
        }
        if (matched.size !== review.evidence.length) throw new Error("Unmatched Dec 26 review receipt: " + key);
    }
    if (dec18.schemaVersion !== 1 || !dec18.reason
        || dec18.previousAllSha256 !== migration.currentSourceSha256
        || dec18.currentAllSha256 !== dec19.previousAllSha256
        || dec18.currentRecipesSha256 !== currentRecipesSha
        || !dec18.migrations.length || new Set(dec18.migrations.map(m => m.key)).size !== dec18.migrations.length)
        throw new Error("Invalid Dec 18 main reconcile migration.");
    const dec22 = dec22ThreeSourceReconcile!;
    if (dec22.schemaVersion !== 1 || !dec22.reason || !dec22.migrations.length
        || new Set(dec22.migrations.map(m => m.key)).size !== dec22.migrations.length)
        throw new Error("Invalid Dec 22 three-source reconcile migration.");
    const dec23 = dec23ReauditV2Reconcile!;
    if (dec23.schemaVersion !== 1 || !dec23.reason || !dec23.migrations.length
        || new Set(dec23.migrations.map(m => m.key)).size !== dec23.migrations.length)
        throw new Error("Invalid Dec 23 re-audit v2 reconcile migration.");
    const releaseInput = (key: string) => dec26ReconcileByKey.get(key)?.from ?? dec26ArchivedByKey.get(key)?.fingerprint ?? byKey.get(key);
    for (const entry of dec23.migrations) {
        const releaseFp = followDec26Reconcile(entry.key, entry.to);
        const archived = dec26ArchivedByKey.get(entry.key);
        const matches = archived ? archived.fingerprint === releaseFp && !routeFacts.has(entry.key)
            : byKey.get(entry.key) === releaseFp && reviewRouteFingerprint(entry.key, reviewsByKey.get(entry.key)?.scope) === releaseFp;
        if (!hex(entry.from) || !hex(entry.to) || entry.from === entry.to || releaseInput(entry.key) !== entry.to || !matches)
            throw new Error("Stale Dec 23 re-audit v2 reconcile entry: " + entry.key);
    }
    for (const entry of dec22.migrations) {
        if (!hex(entry.from) || !hex(entry.to) || entry.from === entry.to
            || (dec23ReconcileByKey.get(entry.key)?.from ?? dec23ArchivedByKey.get(entry.key) ?? releaseInput(entry.key)) !== entry.to)
            throw new Error("Stale Dec 22 three-source reconcile entry: " + entry.key);
    }
    const archivedByKey = new Map([
        ...dec22.archivedReviews.map(a => [a.review.key, a.review.fingerprint] as const),
        ...dec23.archivedReviews.map(a => [a.review.key, a.review.fingerprint] as const),
    ]);
    for (const entry of dec18.migrations) {
        if (!hex(entry.from) || !hex(entry.to) || entry.from === entry.to
            || (dec19ReconcileByKey.get(entry.key)?.from ?? dec22ReconcileByKey.get(entry.key)?.from ?? dec23ReconcileByKey.get(entry.key)?.from ?? archivedByKey.get(entry.key) ?? releaseInput(entry.key)) !== entry.to)
            throw new Error("Stale Dec 18 reconcile entry: " + entry.key);
    }
    if (dec19.schemaVersion !== 1 || !dec19.reason || dec19.previousAllSha256 !== dec18.currentAllSha256
        || (dec22.previousAllSha256 ? dec19.currentAllSha256 !== dec22.previousAllSha256 || dec22.currentAllSha256 !== currentAllSha : dec19.currentAllSha256 !== currentAllSha)
        || !dec19.migrations.length
        || new Set(dec19.migrations.map(m => m.key)).size !== dec19.migrations.length)
        throw new Error("Invalid Dec 19 reconcile migration.");
    for (const entry of dec19.migrations) {
        if (!hex(entry.from) || !hex(entry.to) || entry.from === entry.to
            || (dec22ReconcileByKey.get(entry.key)?.from ?? dec23ReconcileByKey.get(entry.key)?.from ?? archivedByKey.get(entry.key) ?? releaseInput(entry.key)) !== entry.to)
            throw new Error("Stale Dec 19 reconcile entry: " + entry.key);
    }
    if (migration.schemaVersion !== 1 || !migration.reason
        || migration.currentSourceSha256 !== dec18.previousAllSha256 || !hex(migration.previousSourceSha256)
        || migration.migrations.length !== 336 || new Set(migration.migrations.map(m => m.key)).size !== 336)
        throw new Error("Invalid Market source refresh migration.");
    for (const entry of migration.migrations) {
        const expectedCurrentFp = followMarketRefresh(entry.key, entry.to);
        if (!hex(entry.from) || !hex(entry.to) || entry.from === entry.to
            || byKey.get(entry.key) !== expectedCurrentFp
            || researchFingerprint(routeFacts.get(entry.key)) !== expectedCurrentFp)
            throw new Error("Stale Market refresh: " + entry.key);
    }
}
if (candidate) {
    // Historical coverage fingerprints describe the pre-cache-review facts. The
    // current facts are independently checked against the official crosswalk above.
    const priorCacheRows = (JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/resource-cache-families-crosswalk.v1.auto.json.gz")).toString("utf8")) as { previous: typeof routes }).previous;
    const priorAdditionalCacheRows = (JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/additional-resource-cache-crosswalk.v1.auto.json.gz")).toString("utf8")) as { previous: typeof routes }).previous;
    const priorRareCacheCrosswalk = (JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/rare-resource-cache-crosswalk.v1.auto.json.gz")).toString("utf8"))) as {
            previous: typeof routes; removed: Array<{ previousId: string }> };
    const priorCacheRowsAll = [...priorCacheRows, ...priorAdditionalCacheRows, ...priorRareCacheCrosswalk.previous];
    const priorCacheById = new Map(priorCacheRowsAll.map(r => [r.id, r]));
    const currentIds = new Set(routes.map(r => r.id));
    const removedIds = new Set(priorRareCacheCrosswalk.removed.map(r => r.previousId));
    if (priorCacheById.size !== 238 || removedIds.size !== 3
        || priorCacheRowsAll.some(r => !currentIds.has(r.id) && !removedIds.has(r.id))
        || [...removedIds].some(id => currentIds.has(id) || !priorCacheById.has(id)))
        throw new Error("Invalid historical resource cache coverage.");
    const rawHistoricalCoverageRoutes = [...routes.map(r => priorCacheById.get(r.id) ?? r),
        ...priorRareCacheCrosswalk.previous.filter(r => removedIds.has(r.id))];
    const nodeCrosswalkByItem = dec22ThreeSourceReconcile?.nodeCoverageCrosswalk ?? {};
    const historicalCoverageRoutes = [
        ...rawHistoricalCoverageRoutes.filter(r => !nodeCrosswalkByItem[r.rewardItemId]),
        ...Object.values(nodeCrosswalkByItem).flatMap(c => c.previousRoutes),
    ];
    const coverage = JSON.parse(await readFile("scripts/data/acquisition-overhaul/item-source-coverage.v1.json", "utf8")) as {
        schemaVersion: number; items: Array<{ itemId: string; status: string; routeFingerprint: string;
            sources: Array<{ sourceId: string; reviewKey: string }>; findings: Array<{ url: string }>; openQuestions: string[]; nextAction: string }>;
    };
    const coverageById = new Map(coverage.items.map(item => [item.itemId, item]));
    const routeIdOrder = (a: AcquisitionRoute, b: AcquisitionRoute) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    const preDec23CoverageByItem = new Map<string, AcquisitionRoute[]>();
    for (const entry of dec26ReleaseReconcile!.coverageMigrations) {
        const prior = dec23CoverageByItem.get(entry.itemId);
        const older = dec22CoverageByItem.get(entry.itemId);
        const item = coverageById.get(entry.itemId);
        const live = routes.filter(route => route.rewardItemId === entry.itemId).sort(routeIdOrder);
        const projection = rawHistoricalCoverageRoutes.filter(route => route.rewardItemId === entry.itemId).sort(routeIdOrder);
        const { previousRoutes, addedRouteIds } = entry.preDec23Projection;
        const previousIds = new Set(previousRoutes.map(route => route.id));
        const added = new Set(addedRouteIds);
        const preDec23 = [...projection.filter(route => !added.has(route.id) && !previousIds.has(route.id)), ...previousRoutes].sort(routeIdOrder);
        if (!item || !prior || !older || !validFingerprint(older.from) || !validFingerprint(older.to)
            || !validFingerprint(prior.from) || !validFingerprint(entry.from) || !validFingerprint(entry.to)
            || !validFingerprint(entry.previousReviewFingerprint) || older.to !== prior.from || prior.to !== entry.from
            || older.from === older.to || prior.from === prior.to || entry.from === entry.to
            || !live.length || item.routeFingerprint !== followDec26Coverage(entry.itemId, prior.to)
            || researchFingerprint(live) !== entry.to || researchFingerprint(projection) !== releaseCoverageProjection(entry.itemId, prior.to)
            || previousIds.size !== previousRoutes.length || added.size !== addedRouteIds.length
            || previousRoutes.some(route => route.rewardItemId !== entry.itemId || added.has(route.id))
            || addedRouteIds.some(id => !projection.some(route => route.id === id))
            || researchFingerprint(preDec23) !== prior.from
            || (entry.historicalProjectionFingerprint !== undefined
                && (!validFingerprint(entry.historicalProjectionFingerprint) || entry.historicalProjectionFingerprint === entry.to)))
            throw new Error("Stale Dec 26 source coverage migration: " + entry.itemId);
        preDec23CoverageByItem.set(entry.itemId, preDec23);
        const xw = nodeCrosswalkByItem[entry.itemId];
        if (xw) {
            const prevIds = new Set(xw.previousRoutes.map(r => r.id));
            const curIds = new Set(preDec23.map(r => r.id));
            if (researchFingerprint([...xw.previousRoutes].sort(routeIdOrder)) !== older.from
                || xw.addedRouteIds.some(id => !curIds.has(id) || prevIds.has(id))
                || xw.removedRouteIds.some(id => !prevIds.has(id) || curIds.has(id)))
                throw new Error("Stale WFCD node coverage crosswalk: " + entry.itemId);
        }
    }
    if ([...dec23CoverageByItem.keys(), ...Object.keys(nodeCrosswalkByItem)].some(id => !dec26CoverageByItem.has(id))) {
        throw new Error("Incomplete Dec 26 source coverage lineage.");
    }
    const storedHistoricalCoverageFingerprint = (item: typeof coverage.items[number]) =>
        dec26CoverageByItem.get(item.itemId)?.previousReviewFingerprint ?? item.routeFingerprint;
    const questRegionalMigration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/quest-regional-coverage-migration.v1.json", "utf8")) as {
        schemaVersion: number; reason: string; migrations: Array<{ itemId: string; from: string; to: string;
            addedSources: string[]; addedRouteIds: string[]; reviewKeys: string[] }> };
    const priorCoverageFingerprint = (item: typeof coverage.items[number]) =>
        questRegionalMigration.migrations.find(m => m.itemId === item.itemId)?.from ?? storedHistoricalCoverageFingerprint(item);
    if (questRegionalMigration.schemaVersion !== 1 || !questRegionalMigration.reason || questRegionalMigration.migrations.length !== 3)
        throw new Error("Invalid quest regional coverage migration.");
    for (const migration of questRegionalMigration.migrations) {
        const item = coverage.items.find(i => i.itemId === migration.itemId);
        const facts = historicalCoverageRoutes.filter(r => r.rewardItemId === migration.itemId).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        const added = new Set(migration.addedRouteIds);
        const sources = [...new Set(facts.filter(r => added.has(r.id)).map(r => r.sourceId))].sort();
        if (!item || storedHistoricalCoverageFingerprint(item) !== migration.to || researchFingerprint(facts) !== migration.to
            || researchFingerprint(facts.filter(r => !added.has(r.id))) !== migration.from || added.size !== migration.addedRouteIds.length
            || added.size !== facts.filter(r => added.has(r.id) && (r.id.startsWith("route:ambulas-regional-resource/")
                || r.id.startsWith("route:quest-boss-regional-resource/"))).length
            || JSON.stringify(sources) !== JSON.stringify(migration.addedSources)
            || migration.reviewKeys.length !== sources.length || sources.some((source, index) =>
                !item.sources.some(s => s.sourceId === source && s.reviewKey === migration.reviewKeys[index])))
            throw new Error("Stale quest regional coverage migration: " + migration.itemId);
    }
    if (coverage.schemaVersion !== 1 || new Set(coverage.items.map(item => item.itemId)).size !== coverage.items.length)
        throw new Error("Invalid item source coverage");
    const salvageCoverage = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/salvage-coverage-migration.v1.json.gz")).toString("utf8")) as {
            schemaVersion: number; itemId: string; previousCoverage: typeof coverage.items[number];
            previousRoutes: typeof routes; currentFingerprint: string; reason: string };
    const containerCrosswalk = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/salvage-container-crosswalk.v1.json.gz")).toString("utf8")) as {
            schemaVersion: number; itemId: string; previousFingerprint: string; currentFingerprint: string;
            previousRoutes: typeof routes; projections: typeof routes; previousReviews: Array<{key: string; fingerprint: string}>;
            containerRouteIds: string[]; locationGuidance: Array<{sourceId: string}>; reason: string };
    const currentSalvage = historicalCoverageRoutes.filter(r => r.rewardItemId === salvageCoverage.itemId).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const containerIds = new Set(containerCrosswalk.containerRouteIds);
    const historicalSalvage = preDec23CoverageByItem.get(salvageCoverage.itemId);
    const salvageMig = dec22CoverageByItem.get(salvageCoverage.itemId);
    const expectedSalvageDec22Fp = salvageMig?.from === containerCrosswalk.currentFingerprint ? salvageMig.to : containerCrosswalk.currentFingerprint;
    const expectedSalvageFp = releaseCoverageProjection(salvageCoverage.itemId, followDec23Coverage(salvageCoverage.itemId, expectedSalvageDec22Fp));
    if (containerCrosswalk.schemaVersion !== 1 || containerCrosswalk.itemId !== salvageCoverage.itemId
        || !containerCrosswalk.reason || containerCrosswalk.previousFingerprint !== salvageCoverage.currentFingerprint
        || researchFingerprint(containerCrosswalk.previousRoutes) !== containerCrosswalk.previousFingerprint
        || researchFingerprint(currentSalvage) !== expectedSalvageFp
        || containerCrosswalk.projections.length !== 47 || containerCrosswalk.previousReviews.length !== 47
        || containerCrosswalk.locationGuidance.length !== 47 || containerIds.size !== 8
        || JSON.stringify(salvageRegionalLocations) !== JSON.stringify(containerCrosswalk.locationGuidance)
        || !historicalSalvage || historicalSalvage.filter(r => containerIds.has(r.id)
            && r.evidence.some(e => e.field === "Container Region Resource trigger and table selection")).length !== 8
        || historicalSalvage.some(r => r.context.stageLabel === "Regional enemy and container pickups")
        || currentSalvage.some(r => r.context.stageLabel === "Regional enemy and container pickups"
            && (r.chance.kind !== "conditional" || r.chance.trigger.kind !== "unknown"
                || !r.evidence.some(e => e.locator === "Region Resource#Calculated_Drop_Chances" && verifyPinnedWikiReceipt(e))))
        || containerCrosswalk.previousReviews.some(r => researchFingerprint(containerCrosswalk.previousRoutes.filter(
            route => route.rewardItemId + "|" + route.sourceId === r.key)) !== r.fingerprint))
        throw new Error("Stale Salvage container crosswalk.");
    const salvageItem = coverage.items.find(item => item.itemId === salvageCoverage.itemId);
    const salvageRoutes = historicalCoverageRoutes.filter(r => r.rewardItemId === salvageCoverage.itemId).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    if (salvageCoverage.schemaVersion !== 1 || !salvageItem || !salvageCoverage.reason
        || researchFingerprint(salvageCoverage.previousRoutes) !== salvageCoverage.previousCoverage.routeFingerprint
        || researchFingerprint(salvageRoutes) !== expectedSalvageFp
        || JSON.stringify({ ...salvageItem, routeFingerprint: storedHistoricalCoverageFingerprint(salvageItem) })
            !== JSON.stringify(salvageCoverage.previousCoverage))
        throw new Error("Stale Salvage coverage migration.");
    for (const item of coverage.items) {
        const facts = historicalCoverageRoutes.filter(route => route.rewardItemId === item.itemId).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        const sourceIds = [...new Set((item.itemId === salvageCoverage.itemId ? containerCrosswalk.previousRoutes : facts).map(route => route.sourceId))].sort();
        const reviewedSources = item.sources.map(source => source.sourceId).sort();
        const baseCovFp = item.itemId === salvageCoverage.itemId ? containerCrosswalk.currentFingerprint : storedHistoricalCoverageFingerprint(item);
        const covMig = dec22CoverageByItem.get(item.itemId);
        const expectedCovDec22Fp = nodeCrosswalkByItem[item.itemId]
            ? baseCovFp
            : covMig?.from === baseCovFp ? covMig.to : baseCovFp;
        const expectedCovFp = nodeCrosswalkByItem[item.itemId]
            ? expectedCovDec22Fp
            : releaseCoverageProjection(item.itemId, followDec23Coverage(item.itemId, expectedCovDec22Fp));
        if (item.status !== "in progress" || !facts.length || researchFingerprint(facts) !== expectedCovFp
            || JSON.stringify(sourceIds) !== JSON.stringify(reviewedSources) || !item.findings.length || !item.openQuestions.length || !item.nextAction
            || item.sources.some(source => !reviews.reviews.some((review: { key: string; itemId: string; sourceId: string; fingerprint?: string }) =>
                review.key === source.reviewKey && review.itemId === item.itemId && review.sourceId === source.sourceId && review.fingerprint)
                && !(item.itemId === salvageCoverage.itemId && containerCrosswalk.previousReviews.some(review => review.key === source.reviewKey))
                && !dec22ThreeSourceReconcile?.archivedReviews.some(a => a.review.key === source.reviewKey && a.review.fingerprint)
                && !dec23ReauditV2Reconcile?.archivedReviews.some(a => a.review.key === source.reviewKey && a.review.fingerprint)
                && !(dec26ArchivedByKey.get(source.reviewKey)?.itemId === item.itemId
                    && dec26ArchivedByKey.get(source.reviewKey)?.sourceId === source.sourceId)))
            throw new Error("Stale item source coverage: " + item.itemId);
    }
    const hallowedCoverage = JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/hallowed-flame-coverage-migration.v1.json.gz")).toString("utf8")) as {
        schemaVersion: number; migrations: Array<{ itemId: string; from: string; to: string; priorRoutes: typeof routes }> };
    if (hallowedCoverage.schemaVersion !== 1 || hallowedCoverage.migrations.length !== 1)
        throw new Error("Invalid Hallowed Flame coverage migration.");
    for (const entry of hallowedCoverage.migrations) {
        const current = historicalCoverageRoutes.filter(r => r.rewardItemId === entry.itemId).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        const covered = coverage.items.find(item => item.itemId === entry.itemId);
        const later = new Set(questRegionalMigration.migrations.find(m => m.itemId === entry.itemId)?.addedRouteIds ?? []);
        if (!covered || priorCoverageFingerprint(covered) !== entry.to || researchFingerprint(entry.priorRoutes) !== entry.from
            || researchFingerprint(applyHallowedFlameAccess(entry.priorRoutes)) !== entry.to || researchFingerprint(current.filter(r => !later.has(r.id))) !== entry.to)
            throw new Error("Stale Hallowed Flame coverage migration: " + entry.itemId);
    }
    const tusk = JSON.parse(await readFile("scripts/data/acquisition-overhaul/regional-tusk-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; itemId: string; previousFingerprint: string; currentFingerprint: string;
        addedSources: string[]; addedRouteIds: string[]; reviewKeys: string[]; listSha256: string; poolSha256: string; reason: string };
    const frontier = JSON.parse(await readFile("scripts/data/acquisition-overhaul/regional-frontier-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; itemId: string; previousFingerprint: string; currentFingerprint: string;
        addedSources: string[]; addedRouteIds: string[]; reviewKeys: string[]; listSha256: string; poolSha256: string; reason: string };
    const frontierItem = coverage.items.find(item => item.itemId === frontier.itemId);
    const frontierIds = new Set(frontier.addedRouteIds);
    const questAdded = new Set(questRegionalMigration.migrations.flatMap(m => m.addedRouteIds));
    const frontierFacts = historicalCoverageRoutes.filter(r => r.rewardItemId === frontier.itemId && !questAdded.has(r.id)).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const tuskIds = new Set(tusk.addedRouteIds);
    const priorFrontierFacts = frontierFacts.filter(r => !frontierIds.has(r.id) && !tuskIds.has(r.id));
    const frontierSnapshot = frontierFacts.filter(r => !tuskIds.has(r.id));
    const reviewScopesForFrontier = new Map(reviews.reviews.map((r: { key: string; scope: string }) => [r.key, r.scope]));
    const frontierRoutes = historicalCoverageRoutes.filter(r => r.id.startsWith("route:regional-enemy-resource/") && frontier.addedSources.includes(r.sourceId));
    if (frontier.schemaVersion !== 1 || frontier.itemId !== "items:/Lotus/Types/Items/MiscItems/Ferrite"
        || !frontierItem || tusk.previousFingerprint !== frontier.currentFingerprint
        || researchFingerprint(priorFrontierFacts) !== frontier.previousFingerprint
        || researchFingerprint(frontierSnapshot) !== frontier.currentFingerprint || !frontier.reason
        || frontier.addedSources.length !== 9 || new Set(frontier.addedSources).size !== 9
        || frontier.addedSources.some(id => !frontierItem.sources.some(s => s.sourceId === id))
        || frontierIds.size !== 9 || frontier.addedRouteIds.length !== 9
        || frontier.addedRouteIds.some(id => !frontierFacts.some(r => r.id === id && frontier.addedSources.includes(r.sourceId)))
        || frontierRoutes.length !== 36 || frontier.reviewKeys.length !== 36 || new Set(frontier.reviewKeys).size !== 36
        || frontier.reviewKeys.some(key => reviewScopesForFrontier.get(key) !== "regional-enemy-resource")
        || frontierRoutes.some(r => !frontier.reviewKeys.includes(r.rewardItemId + "|" + r.sourceId))
        || frontier.listSha256 !== hashText(await readFile("scripts/data/regional-frontier-enemies.v1.json"))
        || frontier.poolSha256 !== hashText(await readFile("scripts/data/region-resource-pools.v1.json")))
        throw new Error("Stale Frontier regional review migration");
    const tuskRoutes = historicalCoverageRoutes.filter(r => r.id.startsWith("route:regional-enemy-resource/") && tusk.addedSources.includes(r.sourceId));
    if (tusk.schemaVersion !== 1 || tusk.itemId !== frontier.itemId || !frontierItem
        || priorCoverageFingerprint(frontierItem) !== tusk.currentFingerprint || researchFingerprint(frontierSnapshot) !== tusk.previousFingerprint
        || researchFingerprint(frontierFacts) !== tusk.currentFingerprint || !tusk.reason
        || tusk.addedSources.length !== 13 || new Set(tusk.addedSources).size !== 13
        || tusk.addedSources.some(id => !frontierItem.sources.some(s => s.sourceId === id))
        || tuskIds.size !== 13 || tusk.addedRouteIds.length !== 13
        || tusk.addedRouteIds.some(id => !frontierFacts.some(r => r.id === id && tusk.addedSources.includes(r.sourceId)))
        || tuskRoutes.length !== 52 || tusk.reviewKeys.length !== 52 || new Set(tusk.reviewKeys).size !== 52
        || tusk.reviewKeys.some(key => reviewScopesForFrontier.get(key) !== "regional-enemy-resource")
        || tuskRoutes.some(r => r.context.locationLabel !== "Plains of Eidolon" || !tusk.reviewKeys.includes(r.rewardItemId + "|" + r.sourceId))
        || tusk.listSha256 !== hashText(await readFile("scripts/data/regional-tusk-enemies.v1.json"))
        || tusk.poolSha256 !== hashText(await readFile("scripts/data/region-resource-pools.v1.json")))
        throw new Error("Stale Tusk regional review migration");
    const regional = JSON.parse(await readFile("scripts/data/acquisition-overhaul/regional-source-registration-review.v1.json", "utf8")) as {
        schemaVersion: number; itemId: string; previousFingerprint: string; currentFingerprint: string;
        addedSources: string[]; reviewMigrations: Array<{ key: string; from: string; to: string; reason: string }> };
    const item = coverage.items.find(i => i.itemId === regional.itemId);
    const validHash = (value: string) => /^[a-f0-9]{64}$/.test(value);
    const migrationSpecs = [
        ["regional-enemy-review-migration.v1.json", 16, 64],
        ["regional-variant-review-migration.v1.json", 17, 104],
        ["regional-faction-review-migration.v1.json", 10, 100],
        ["regional-ranger-review-migration.v1.json", 5, 20],
        ["regional-native-review-migration.v1.json", 14, 306],
    ] as const;
    let previousFingerprint = regional.currentFingerprint;
    const reviewScopes = new Map(reviews.reviews.map((r: { key: string; scope: string }) => [r.key, r.scope]));
    const poolHash = hashText(await readFile("scripts/data/region-resource-pools.v1.json"));
    for (const [file, sourceCount, reviewCount] of migrationSpecs) {
        const migration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/" + file, "utf8")) as {
            schemaVersion: number; itemId: string; previousFingerprint: string; currentFingerprint: string;
            addedSources: string[]; reviewKeys: string[]; poolSha256: string; listSha256?: string; reason: string };
        if (migration.schemaVersion !== 1 || migration.itemId !== regional.itemId || migration.previousFingerprint !== previousFingerprint
            || !validHash(migration.currentFingerprint) || migration.currentFingerprint === previousFingerprint
            || migration.poolSha256 !== poolHash || migration.addedSources.length !== sourceCount
            || new Set(migration.addedSources).size !== sourceCount || migration.addedSources.some(id => !item?.sources.some(s => s.sourceId === id))
            || migration.reviewKeys.length !== reviewCount || new Set(migration.reviewKeys).size !== reviewCount
            || migration.reviewKeys.some(key => reviewScopes.get(key) !== "regional-enemy-resource") || !migration.reason
            || (migration.listSha256 && migration.listSha256 !== hashText(await readFile("scripts/data/regional-enemy-lists.v1.json"))))
            throw new Error("Stale regional review migration: " + file);
        previousFingerprint = migration.currentFingerprint;
    }
    const contexts = JSON.parse(await readFile("scripts/data/acquisition-overhaul/regional-context-review-migration.v1.json", "utf8")) as {
        schemaVersion: number; listSha256: string; poolSha256: string; addedRouteIds: string[];
        changed: Array<{ key: string; from: string; to: string; priorReview: { key: string; fingerprint: string } }>;
        created: string[]; reason: string };
    const currentReviewFingerprints = new Map(reviews.reviews.map((r: { key: string; fingerprint?: string }) => [r.key, r.fingerprint]));
    const routeIds = new Set(routes.map(r => r.id));
    if (contexts.schemaVersion !== 1 || contexts.listSha256 !== hashText(await readFile("scripts/data/regional-enemy-existing-lists.v1.json"))
        || contexts.poolSha256 !== poolHash || contexts.addedRouteIds.length !== 64 || new Set(contexts.addedRouteIds).size !== 64
        || contexts.addedRouteIds.some(id => !routeIds.has(id)) || contexts.changed.length !== 8 || contexts.created.length !== 32
        || new Set([...contexts.changed.map(m => m.key), ...contexts.created]).size !== 40 || !contexts.reason
        || contexts.changed.some(m => !validHash(m.from) || !validHash(m.to) || m.from === m.to
            || m.priorReview.key !== m.key || m.priorReview.fingerprint !== m.from || !reviewLineageMatches(m.key, m.to))
        || contexts.created.some(key => !currentReviewFingerprints.has(key) || reviewScopes.get(key) !== "regional-enemy-resource"))
        throw new Error("Stale regional context review migration");
    const salvageHistoricalReviews = (JSON.parse(gunzipSync(await readFile(
        "scripts/data/acquisition-overhaul/salvage-container-crosswalk.v1.json.gz")).toString("utf8")) as {
            previousReviews: Array<{key: string; fingerprint: string}> }).previousReviews;
    if (regional.schemaVersion !== 1 || !item || priorCoverageFingerprint(item) !== previousFingerprint
        || !validHash(regional.previousFingerprint) || regional.previousFingerprint === regional.currentFingerprint
        || regional.addedSources.length !== 12 || new Set(regional.addedSources).size !== 12
        || regional.addedSources.some(id => !item.sources.some(s => s.sourceId === id))
        || regional.reviewMigrations.length !== 4 || new Set(regional.reviewMigrations.map(m => m.key)).size !== 4
        || regional.reviewMigrations.some(m => !validHash(m.from) || !validHash(m.to) || m.from === m.to || !m.reason
            || (reviews.reviews.find((r: { key: string }) => r.key === m.key)?.fingerprint
                ?? salvageHistoricalReviews.find(r => r.key === m.key)?.fingerprint) !== followMarketRefresh(m.key, m.to)))
        throw new Error("Stale regional source registration review");
}
const certifications = candidate ? JSON.parse(await readFile("scripts/data/acquisition-overhaul/item-certifications.v1.json", "utf8")) : { items: [] };
const wave1QuarantinedIds = candidate
    ? new Set((JSON.parse(await readFile("scripts/data/acquisition-overhaul/quarantined-routes.v1.auto.json", "utf8")) as {
        entries: Array<{ routeId: string }>;
    }).entries.map((entry) => entry.routeId))
    : new Set<string>();
if (candidate) {
    const boundedLedger = JSON.parse(await readFile("scripts/data/acquisition-overhaul/bounded-resource-review-ledger.v1.json", "utf8")) as BoundedReviewLedger;
    validateBoundedReviewLedger(boundedLedger, routes, certifications.items as BoundedCertification[]);
}
const nonItemSourceBytes = candidate ? await readFile("external/warframe-items/raw/All.json") : null;
if (nonItemSourceBytes && hashText(nonItemSourceBytes) !== "afabf8200cb77ddb8d356cbe61bf84401f3230d1cf8a26dd35d74e0bef63d855")
    throw new Error("Review non-item dispositions against the updated WFCD source.");
const nonItemDispositions = nonItemSourceBytes ? buildNonItemDispositions(items, JSON.parse(nonItemSourceBytes.toString("utf8")),
    id => Boolean(catalog[id as keyof typeof catalog]?.isInventoryItem)) : [];
const nonItemIds = new Set(nonItemDispositions.map(row => row.id));
const regionOfficialBytes = candidate ? await readFile("scripts/data/official-drop-rows.v1.json.gz") : null;
const regionPoolBytes = candidate ? await readFile("scripts/data/region-resource-pools.v1.json") : null;
const regionResearch = nonItemSourceBytes && regionOfficialBytes ? buildRegionResourceSourceResearch(
    JSON.parse(gunzipSync(regionOfficialBytes).toString("utf8")).rows, JSON.parse(nonItemSourceBytes.toString("utf8"))) : [];
const regionResearchById = new Map(regionResearch.map(row => [row.sourceId, row]));
const regionalEnemyCoverage = candidate ? buildRegionalEnemySourceCoverage(routes, regionResearch) : [];
const regionalEnemyCoverageById = new Map(regionalEnemyCoverage.map(row => [row.sourceId, row]));
if (candidate) for (const row of sourceQueue) {
    const record = row.record as { row?: { label?: string; sourceId?: string } };
    if (row.family !== "official-drop-table" || record.row?.label !== "Region Resource" || !record.row.sourceId) continue;
    const research = regionResearchById.get(record.row.sourceId);
    if (!research) continue;
    const coverage = regionalEnemyCoverageById.get(research.sourceId);
    Object.assign(row, { regionResearchKey: research.sourceId,
        documentedRegionalLocations: coverage?.documentedRegions.map(r => r.location) ?? [] });
    if (row.status === "pending" && coverage?.status === "in progress") row.status = "in progress";
}
const certifiedItems = new Set<string>();
const routesByItem = new Map<string, typeof routes>();
for (const route of [...routes, ...aliasRoutes]) {
    const rows = routesByItem.get(route.rewardItemId) ?? [];
    rows.push(route); routesByItem.set(route.rewardItemId, rows);
}
const recipesByOutput = new Map<string, Array<(typeof auditRecipes)[string][number]>>();
for (const recipe of Object.values(auditRecipes).flat()) {
    const rows = recipesByOutput.get(recipe.outputItemId) ?? [];
    rows.push(recipe); recipesByOutput.set(recipe.outputItemId, rows);
}
if (candidate) {
    if (creditBlueprintMigrations?.schemaVersion !== 1 || !creditBlueprintMigrations.reason
        || creditBlueprintByKey.size !== 138) throw new Error("Invalid credit blueprint review migrations.");
    for (const m of creditBlueprintMigrations.migrations) {
        const actualGroup = routeFacts.get(m.key);
        const expectedCurrent = followDec18Reconcile(m.key, m.to);
        if (!actualGroup || m.from === m.to || !/^[a-f0-9]{64}$/.test(m.from) || !/^[a-f0-9]{64}$/.test(m.to)
            || researchFingerprint(actualGroup) !== expectedCurrent
            || reviews.reviews.find((r: { key: string }) => r.key === m.key)?.fingerprint !== expectedCurrent)
            throw new Error("Stale credit blueprint review migration: " + m.key);
    }
}
if (candidate) {
    const dagath = JSON.parse(await readFile("scripts/data/acquisition-overhaul/dagath-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (dagath.schemaVersion !== 1 || dagath.migrations.length !== 8) throw new Error("Invalid Dagath migrations.");
    for (const migration of dagath.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from
            || migration.current.some(c => !reviewLineageMatches(c.key, c.fingerprint)))
            throw new Error("Stale Dagath migration: " + migration.itemId);
    }
    const oraxia = JSON.parse(await readFile("scripts/data/acquisition-overhaul/oraxia-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (oraxia.schemaVersion !== 1 || oraxia.migrations.length !== 4) throw new Error("Invalid Oraxia migrations.");
    for (const migration of oraxia.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from || migration.current.some(c => {
            const expected = followDec18Reconcile(c.key, c.fingerprint);
            return researchFingerprint([...(routeFacts.get(c.key) ?? [])].sort((a, b) => a.id.localeCompare(b.id))) !== expected
                || reviewsByKey.get(c.key)?.fingerprint !== expected;
        })) throw new Error("Stale Oraxia migration: " + migration.itemId);
    }
    const nokko = JSON.parse(await readFile("scripts/data/acquisition-overhaul/nokko-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (nokko.schemaVersion !== 1 || nokko.migrations.length !== 4) throw new Error("Invalid Nokko migrations.");
    for (const migration of nokko.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from || migration.current.some(c => {
            const expected = followDec18Reconcile(c.key, c.fingerprint);
            return researchFingerprint([...(routeFacts.get(c.key) ?? [])].sort((a, b) => a.id.localeCompare(b.id))) !== expected
                || reviewsByKey.get(c.key)?.fingerprint !== expected;
        })) throw new Error("Stale Nokko migration: " + migration.itemId);
    }
    const narin = JSON.parse(await readFile("scripts/data/acquisition-overhaul/narin-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (narin.schemaVersion !== 1 || narin.migrations.length !== 4) throw new Error("Invalid Narin migrations.");
    for (const migration of narin.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from
            || migration.current.some(c => !reviewLineageMatches(c.key, c.fingerprint)))
            throw new Error("Stale Narin migration: " + migration.itemId);
    }
    const lavos = JSON.parse(await readFile("scripts/data/acquisition-overhaul/lavos-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (lavos.schemaVersion !== 1 || lavos.migrations.length !== 7) throw new Error("Invalid Lavos migrations.");
    for (const migration of lavos.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from || migration.current.some(c => {
            const expected = followDec18Reconcile(c.key, c.fingerprint);
            return researchFingerprint([...(routeFacts.get(c.key) ?? [])].sort((a,b) => (a as {id: string}).id.localeCompare((b as {id: string}).id))) !== expected
                || reviewsByKey.get(c.key)?.fingerprint !== expected;
        })
            || (!migration.current.length && routes.some(r => r.rewardItemId === migration.itemId && r.sourceId === "data:vendor/syndicate/entrati")))
            throw new Error("Stale Lavos migration: " + migration.itemId);
    }
    const kullervo = JSON.parse(await readFile("scripts/data/acquisition-overhaul/kullervo-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (kullervo.schemaVersion !== 1 || kullervo.migrations.length !== 4) throw new Error("Invalid Kullervo migrations.");
    for (const migration of kullervo.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from
            || migration.current.some(c => !reviewLineageMatches(c.key, c.fingerprint)))
            throw new Error("Stale Kullervo migration: " + migration.itemId);
    }
    const gyre = JSON.parse(await readFile("scripts/data/acquisition-overhaul/gyre-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (gyre.schemaVersion !== 1 || gyre.migrations.length !== 4) throw new Error("Invalid Gyre migrations.");
    for (const migration of gyre.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from
            || migration.current.some(c => !reviewLineageMatches(c.key, c.fingerprint)))
            throw new Error("Stale Gyre migration: " + migration.itemId);
    }
    const follie = JSON.parse(await readFile("scripts/data/acquisition-overhaul/follie-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (follie.schemaVersion !== 1 || follie.migrations.length !== 4) throw new Error("Invalid Follie migrations.");
    for (const migration of follie.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from
            || migration.current.some(c => !reviewLineageMatches(c.key, c.fingerprint)))
            throw new Error("Stale Follie migration: " + migration.itemId);
    }
    const cyte = JSON.parse(await readFile("scripts/data/acquisition-overhaul/cyte-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (cyte.schemaVersion !== 1 || cyte.migrations.length !== 4) throw new Error("Invalid Cyte-09 migrations.");
    for (const migration of cyte.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from
            || migration.current.some(c => !reviewLineageMatches(c.key, c.fingerprint)))
            throw new Error("Stale Cyte-09 migration: " + migration.itemId);
    }
    const dante = JSON.parse(await readFile("scripts/data/acquisition-overhaul/dante-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{key: string; priorReview: {fingerprint: string}; priorRoutes: typeof routes; currentFingerprint: string}> };
    if (dante.schemaVersion !== 1 || dante.migrations.length !== 8 || new Set(dante.migrations.map(m => m.key)).size !== 8
        || dante.migrations.some(m => {
            const expected = followDec18Reconcile(m.key, m.currentFingerprint);
            return researchFingerprint(m.priorRoutes) !== m.priorReview.fingerprint
                || researchFingerprint(routeFacts.get(m.key)) !== expected
                || reviewsByKey.get(m.key)?.fingerprint !== expected;
        })) throw new Error("Stale Dante review migration.");
    const wisp = JSON.parse(await readFile("scripts/data/acquisition-overhaul/wisp-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (wisp.schemaVersion !== 1 || wisp.migrations.length !== 4) throw new Error("Invalid Wisp migrations.");
    for (const migration of wisp.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from
            || migration.current.some(c => !reviewLineageMatches(c.key, c.fingerprint)))
            throw new Error("Stale Wisp migration: " + migration.itemId);
    }
    const voruna = JSON.parse(await readFile("scripts/data/acquisition-overhaul/voruna-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (voruna.schemaVersion !== 1 || voruna.migrations.length !== 4) throw new Error("Invalid Voruna migrations.");
    for (const migration of voruna.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from || migration.current.some(c => {
            const expected = followDec18Reconcile(c.key, c.fingerprint);
            return researchFingerprint(routeFacts.get(c.key)) !== expected || reviewsByKey.get(c.key)?.fingerprint !== expected;
        }))
            throw new Error("Stale Voruna migration: " + migration.itemId);
    }
    const qorvex = JSON.parse(await readFile("scripts/data/acquisition-overhaul/qorvex-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (qorvex.schemaVersion !== 1 || qorvex.migrations.length !== 4) throw new Error("Invalid Qorvex migrations.");
    for (const migration of qorvex.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from || migration.current.some(c => {
            const expected = followDec18Reconcile(c.key, c.fingerprint);
            return researchFingerprint(routeFacts.get(c.key)) !== expected || reviewsByKey.get(c.key)?.fingerprint !== expected;
        }))
            throw new Error("Stale Qorvex migration: " + migration.itemId);
    }
    const styanax = JSON.parse(await readFile("scripts/data/acquisition-overhaul/styanax-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (styanax.schemaVersion !== 1 || styanax.migrations.length !== 4) throw new Error("Invalid Styanax migrations.");
    for (const migration of styanax.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from || migration.current.some(c => {
            const expected = followDec18Reconcile(c.key, c.fingerprint);
            return researchFingerprint(routeFacts.get(c.key)) !== expected || reviewsByKey.get(c.key)?.fingerprint !== expected;
        }))
            throw new Error("Stale Styanax migration: " + migration.itemId);
    }
    const citrine = JSON.parse(await readFile("scripts/data/acquisition-overhaul/citrine-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (citrine.schemaVersion !== 1 || citrine.migrations.length !== 4) throw new Error("Invalid Citrine migrations.");
    for (const migration of citrine.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from || migration.current.some(c => {
            const expected = followDec18Reconcile(c.key, c.fingerprint);
            return researchFingerprint(routeFacts.get(c.key)) !== expected || reviewsByKey.get(c.key)?.fingerprint !== expected;
        }))
            throw new Error("Stale Citrine migration: " + migration.itemId);
    }
    const voxFrames = JSON.parse(await readFile("scripts/data/acquisition-overhaul/vox-warframe-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (voxFrames.schemaVersion !== 1 || voxFrames.migrations.length !== 2) throw new Error("Invalid Vox Warframe migrations.");
    for (const migration of voxFrames.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from || migration.current.some(c => {
            const expected = followDec18Reconcile(c.key, c.fingerprint);
            return researchFingerprint(routeFacts.get(c.key)) !== expected || reviewsByKey.get(c.key)?.fingerprint !== expected;
        }))
            throw new Error("Stale Vox Warframe migration: " + migration.itemId);
    }
    const unlocks = JSON.parse(await readFile("scripts/data/acquisition-overhaul/quest-warframe-unlock-corrections.v1.json", "utf8")) as {
        schemaVersion: number; corrections: Array<{key: string; from: string; to: string; previousRoutes: typeof routes}> };
    if (unlocks.schemaVersion !== 1 || unlocks.corrections.length !== 14) throw new Error("Invalid quest unlock corrections.");
    for (const c of unlocks.corrections) if (researchFingerprint(c.previousRoutes) !== c.from
        || !reviewLineageMatches(c.key, c.to))
        throw new Error("Stale quest unlock correction: " + c.key);
    const questFrames = JSON.parse(await readFile("scripts/data/acquisition-overhaul/quest-warframe-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{itemId: string; previousRoutes: typeof routes; from: string; current: Array<{key: string; fingerprint: string}>}> };
    if (questFrames.schemaVersion !== 1 || questFrames.migrations.length !== 14) throw new Error("Invalid quest Warframe migrations.");
    for (const migration of questFrames.migrations) {
        if (researchFingerprint(migration.previousRoutes) !== migration.from
            || migration.current.some(c => !reviewLineageMatches(c.key, c.fingerprint)))
            throw new Error("Stale quest Warframe migration: " + migration.itemId);
    }
    const tennoLabMigration = JSON.parse(await readFile("scripts/data/acquisition-overhaul/tenno-lab-review-migrations.v1.json", "utf8")) as {
        schemaVersion: number; migrations: Array<{ oldKey: string; key: string; from: string; to: string; previousRoutes: typeof routes }> };
    if (tennoLabMigration.schemaVersion !== 1 || tennoLabMigration.migrations.length !== 5) throw new Error("Invalid Tenno Lab review migration.");
    for (const m of tennoLabMigration.migrations) {
        const expected = followDec18Reconcile(m.key, m.to);
        if (researchFingerprint(m.previousRoutes) !== m.from || researchFingerprint(routeFacts.get(m.key)) !== expected
            || reviewsByKey.get(m.key)?.fingerprint !== expected || reviewsByKey.has(m.oldKey))
            throw new Error("Stale Tenno Lab review migration: " + m.key);
    }
    if (frameBlueprintMigrations?.schemaVersion !== 1 || frameBlueprintMigrations.migrations.length !== 25)
        throw new Error("Invalid Warframe blueprint review migration.");
    for (const m of frameBlueprintMigrations.migrations) {
        const expected = followDec18Reconcile(m.key, m.to);
        if (researchFingerprint(m.previousRoutes) !== m.from || researchFingerprint(routeFacts.get(m.key)) !== expected
            || reviewsByKey.get(m.key)?.fingerprint !== expected) throw new Error("Stale Warframe blueprint migration: " + m.key);
    }
    if (macheteMigrations?.schemaVersion !== 1 || macheteMigrations.migrations.length !== 3) throw new Error("Invalid Machete review migration.");
    for (const m of macheteMigrations.migrations) {
        const expected = followDec18Reconcile(m.key, m.to);
        if (researchFingerprint(m.previousRoutes) !== m.from || researchFingerprint(routeFacts.get(m.key)) !== expected
            || reviewsByKey.get(m.key)?.fingerprint !== expected) throw new Error("Stale Machete review migration: " + m.key);
    }
}
if (candidate) {
    const current = new Map<string, { fingerprint: string; reviewKeys: string[] }>(
        certifications.items.map((c: { itemId: string }) => [c.itemId, c]));
    const archived = new Map(dec26ReleaseReconcile!.archivedCertifications.map(a => [a.certification.itemId, a.certification.fingerprint]));
    if (current.size !== certifications.items.length || archived.size !== dec26ReleaseReconcile!.archivedCertifications.length)
        throw new Error("Duplicate item certification.");
    for (const { certification, reason } of dec26ReleaseReconcile!.archivedCertifications) {
        if (!reason || !validFingerprint(certification.fingerprint) || current.has(certification.itemId)
            || dec26CertificationByItem.has(certification.itemId) || routesByItem.has(certification.itemId)
            || recipesByOutput.has(certification.itemId) || !certification.reviewKeys.length
            || certification.reviewKeys.some(key => !dec26ArchivedByKey.has(key)))
            throw new Error("Invalid Dec 26 archived certification: " + certification.itemId);
    }
    for (const entry of dec26ReleaseReconcile!.certificationMigrations) {
        const certificate = current.get(entry.itemId);
        const { previousReviewKeys: previousKeys, currentReviewKeys: currentKeys } = entry;
        if (!validFingerprint(entry.from) || !validFingerprint(entry.to) || entry.from === entry.to || certificate?.fingerprint !== entry.to
            || ((previousKeys || currentKeys) && (!previousKeys || !currentKeys
                || new Set(previousKeys).size !== previousKeys.length || new Set(currentKeys).size !== currentKeys.length
                || JSON.stringify(certificate.reviewKeys) !== JSON.stringify(currentKeys)
                || JSON.stringify([...previousKeys].sort()) === JSON.stringify(currentKeys)
                || previousKeys.some(key => !key.startsWith(entry.itemId + "|")
                    || (!currentKeys.includes(key) && !dec26ArchivedByKey.has(key)))
                || currentKeys.some(key => !previousKeys.includes(key) && !dec26ReleaseReconcile!.addedReviewKeys.includes(key)))))
            throw new Error("Stale Dec 26 certification migration: " + entry.itemId);
    }
    const previous = dec23ReauditV2Reconcile!.certificationMigrations;
    const dec23CertificationByItem = new Map(previous.map(m => [m.itemId, m]));
    if (!previous.length || dec23CertificationByItem.size !== previous.length)
        throw new Error("Invalid Dec 23 certification migration.");
    for (const entry of previous) {
        const next = dec26CertificationByItem.get(entry.itemId);
        const active = current.get(entry.itemId)?.fingerprint;
        if (!validFingerprint(entry.from) || !validFingerprint(entry.to) || entry.from === entry.to
            || (next?.from ?? archived.get(entry.itemId) ?? active) !== entry.to
            || (active !== undefined && active !== followDec26Certification(entry.itemId, entry.to)))
            throw new Error("Stale Dec 23 certification migration: " + entry.itemId);
    }
    // Dec 22 refreshed the certification ledger without recording per-item edges.
    // The bridge records those fingerprints from the published commits, not from the new routes.
    const dec18Certifications = dec18MainReconcile!.certificationMigrations;
    const dec19Certifications = dec19MainReconcile!.certificationMigrations;
    const bridge = dec26ReleaseReconcile!.dec22CertificationBridge;
    const dec18ByItem = new Map(dec18Certifications.map(m => [m.itemId, m]));
    const dec19ByItem = new Map(dec19Certifications.map(m => [m.itemId, m]));
    const bridgeByItem = new Map(bridge.migrations.map(m => [m.itemId, m]));
    if (dec18ByItem.size !== dec18Certifications.length || dec19ByItem.size !== dec19Certifications.length
        || !/^[a-f0-9]{40}$/.test(bridge.previousCommit) || !/^[a-f0-9]{40}$/.test(bridge.currentCommit)
        || bridge.previousCommit === bridge.currentCommit || bridgeByItem.size !== bridge.migrations.length)
        throw new Error("Invalid historical certification lineage.");
    const laterInput = (itemId: string) => dec23CertificationByItem.get(itemId)?.from
        ?? dec26CertificationByItem.get(itemId)?.from ?? archived.get(itemId) ?? current.get(itemId)?.fingerprint;
    for (const entry of bridge.migrations) {
        const origin = dec19ByItem.get(entry.itemId) ?? dec18ByItem.get(entry.itemId);
        if (!validFingerprint(entry.from) || !validFingerprint(entry.to) || entry.from === entry.to
            || origin?.to !== entry.from || laterInput(entry.itemId) !== entry.to)
            throw new Error("Stale Dec 22 certification bridge: " + entry.itemId);
    }
    for (const entry of dec18Certifications) {
        if (!validFingerprint(entry.from) || !validFingerprint(entry.to) || entry.from === entry.to
            || (dec19ByItem.get(entry.itemId)?.from ?? bridgeByItem.get(entry.itemId)?.from ?? laterInput(entry.itemId)) !== entry.to)
            throw new Error("Stale Dec 18 certification migration: " + entry.itemId);
    }
    for (const entry of dec19Certifications) {
        if (!validFingerprint(entry.from) || !validFingerprint(entry.to) || entry.from === entry.to
            || (bridgeByItem.get(entry.itemId)?.from ?? laterInput(entry.itemId)) !== entry.to)
            throw new Error("Stale Dec 19 certification migration: " + entry.itemId);
    }
}
for (const certificate of certifications.items) {
    const itemRoutes = [...(routesByItem.get(certificate.itemId) ?? [])].sort((a, b) => a.id.localeCompare(b.id));
    const itemRecipes = [...(recipesByOutput.get(certificate.itemId) ?? [])].sort((a, b) => a.id.localeCompare(b.id));
    if (certificate.scope === "bounded-core-resource" || certificate.scope === "relic-opening") {
        const effectiveCertificate = certificate.scope === "bounded-core-resource" && Array.isArray(certificate.excludedRoutes)
            ? {
                ...certificate,
                excludedRoutes: certificate.excludedRoutes.filter((entry: { routeId: string }) => !wave1QuarantinedIds.has(entry.routeId)),
            }
            : certificate;
        validateBoundedCertification(effectiveCertificate as BoundedCertification, itemRoutes, itemRecipes);
        certifiedItems.add(certificate.itemId);
        continue;
    }
    const keys = [...new Set(itemRoutes.map(route => route.rewardItemId + "|" + route.sourceId))].sort();
    // This independently audited source publishes a weekly cap, not a per-challenge quantity.
    const weeklyStock = (route: AcquisitionRoute) => route.rewardItemId === KAHL_STOCK_ID
        && route.sourceId === BREAK_NARMER_SOURCE_ID && route.repeatability === "weekly"
        && classifyRouteAvailability(route) === "rotational" && route.quantityMin === null && route.quantityMax === null;
    if (certifiedItems.has(certificate.itemId) || !itemRoutes.length || itemRecipes.length || !certificate.evidence?.length
        || JSON.stringify(keys) !== JSON.stringify([...certificate.reviewKeys].sort())
        || keys.some(key => reviewsByKey.get(key)?.status !== "verified")
        || itemRoutes.some(route => !(classifyRouteAvailability(route) === "permanent" || weeklyStock(route)
            || (route.rewardItemId.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/Lavos") && route.availability === "retired"
                && route.sourceId === "data:key/operation-orphix-venom" && route.evidence.some(e => e.source === "official"
                    && e.dataset === "Digital Extremes published drop tables"))
            || (route.id.startsWith("route:normal-circuit-warframe-blueprint/") && classifyRouteAvailability(route) === "rotational")
            || ((route.sourceId === "data:node/duviri/the-circuit" || route.sourceId === "data:duviri/circuit/warframe-rewards") && classifyRouteAvailability(route) === "rotational")
            || (route.sourceId === "data:baro/void-trader" && classifyRouteAvailability(route) === "rotational")
            || (route.sourceId === "data:vendor/fortuna/ticker" && classifyRouteAvailability(route) === "event-limited")
            || (route.sourceId === "data:vendor/relay/ergo-glast" && route.availability === "retired")
            || (route.id.startsWith("route:daily-tribute-warframe-blueprint/") && route.sourceId === "data:system/daily-tribute"
                && route.chance.kind === "unknown" && route.chance.reasonCode === "not-published"
                && route.evidence.some(e => e.dataset === "Warframe Wiki: Daily Tribute Warframe blueprints"))
            || (route.id.startsWith("route:dagath-alert-2026/") && route.availability === "retired"
                && route.sourceId === "data:transient/dagath-alerts-2026"
                && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe: Dagath Alerts 2026"))
            // auditNokkoBlueprints independently checks each official rarity slot, amount, and unlock.
            || (route.sourceKind === "mission" && route.availability === "available" && route.context.difficulty === "Steel Path"
                && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/Nokko(?:Chassis|Helmet|Systems)?Blueprint$/.test(route.rewardItemId)
                && /^data:transient\/nokko-(?:(?:critter-liberation|weed-the-gardens)-rewards|corporate-restructuring)-steel-path$/.test(route.sourceId)
                && route.context.availabilityWindow === "Steel Path bounty types rotate every 2.5 hours after all three bounties are completed."
                && /^(?:Uncommon|Rare) completion reward$/.test(route.context.stageLabel ?? "")
                && route.prerequisites.length === 2 && route.prerequisites.some(p => p.kind === "quest" && p.id === PR.NEW_WAR)
                && route.prerequisites.some(p => p.kind === "steel-path" && p.id === PR.ACTIVITY_STEEL_PATH)
                && classifyRouteAvailability(route) === "rotational")
            || (route.id === "route:nezha-legacy-market-blueprint" && route.availability === "retired"
                && route.sourceId === "data:market/credits" && route.context.availabilityWindow === "Before Update 19.0"
                && route.costs.length === 1 && route.costs[0]?.currencyId === "currency:credits" && route.costs[0]?.amount === 100000
                && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
                    && e.locator === "Nezha/Main#Acquisition" && e.sourceRevision === "revid:2827549"
                    && e.field?.includes("100,000")))
            || (route.rewardItemId === macheteBlueprintId && route.availability === "retired" && route.sourceId === "data:market/credits"
                && route.evidence.some(e => e.dataset === "Warframe Wiki: Machete blueprint acquisition"))
            || (route.id.startsWith("route:normal-circuit-augment/") && classifyRouteAvailability(route) === "rotational")
            || (route.id.startsWith("route:daily-tribute-weapon-blueprint/") && route.sourceId === "data:system/daily-tribute"
                && route.chance.kind === "unknown" && route.chance.reasonCode === "not-published"
                && route.evidence.some(e => e.dataset === "Warframe Wiki: Daily Tribute blueprint eligibility"))
            || (route.id.startsWith("route:junction-weapon-reward/") && route.evidence.some(e => e.dataset === "Warframe Update 39: Junction completion rewards"))
            || (route.id === "route:vors-prize/burston-blueprint" && route.evidence.some(e => e.dataset === "Warframe Hotfix 36.0.5"))
            || (route.sourceId === "data:node/duviri/endless-tier-6" && route.evidence.some(e => e.field === "Normal Circuit Tier 6 blueprint reward and chance"))) || (route.chance.kind !== "known" && !route.id.startsWith("route:daily-tribute-weapon-blueprint/")
                && !((route.sourceId === "data:vendor/sanctum/arcane-dissolution" || route.sourceId === "data:foundry/mod-transmutation")
                    && route.chance.kind === "unknown" && route.chance.reasonCode === "not-published")
                && !(route.id.startsWith("route:daily-tribute-warframe-blueprint/") && route.sourceId === "data:system/daily-tribute"
                    && route.chance.kind === "unknown" && route.chance.reasonCode === "not-published"
                    && route.evidence.some(e => e.dataset === "Warframe Wiki: Daily Tribute Warframe blueprints"))
                && !(route.rewardItemId === macheteBlueprintId && route.sourceId === "data:system/daily-tribute"
                    && route.chance.kind === "unknown" && route.chance.reasonCode === "not-published"
                    && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
                        && e.locator === "Machete#Acquisition" && e.sourceRevision === "revid:2826172"))
                && !(route.rewardItemId === VESSEL_CAPILLARIES && route.id.startsWith("route:research-dante/capillaries/")
                    && route.chance.kind === "unknown" && route.chance.reasonCode === "not-published"
                    && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
                        && e.locator === "Vessel Capillaries#Acquisition" && e.sourceRevision === "revid:2817242")))
            || ((route.quantityMin === null || route.quantityMax === null) && !weeklyStock(route))
            || !["none", "known"].includes(route.inputDisposition) || !["none", "known"].includes(route.costsDisposition)
            || !["none", "known"].includes(route.prerequisitesDisposition))
        || researchFingerprint({ routes: itemRoutes, recipes: itemRecipes }) !== certificate.fingerprint) {
        throw new Error("Stale or incomplete item certification: " + certificate.itemId);
    }
    certifiedItems.add(certificate.itemId);
}
for (const row of routeRows) {
    const review = reviewsByKey.get(row.itemId + "|" + row.sourceId) as { key: string } | undefined;
    if (review) { row.status = certifiedItems.has(row.itemId) ? "verified" : "in progress"; row.reviewKeys.push(review.key); }
    const itemQuantityReview = itemQuantityByRoute.get(row.id);
    if (itemQuantityReview) {
        row.status = certifiedItems.has(row.itemId) ? "verified" : "in progress";
        row.reviewKeys.push(itemQuantityReview);
    }
    const refinementReview = refinementByRoute.get(row.id);
    if (refinementReview) {
        row.status = certifiedItems.has(row.itemId) ? "verified" : "in progress";
        row.reviewKeys.push(refinementReview);
    }
    const factionReview = scopedByRoute.get(row.id);
    if (factionReview) {
        row.status = certifiedItems.has(row.itemId) ? "verified" : "in progress";
        row.reviewKeys.push(factionReview);
    }
    const modReview = modQuantityByRoute.get(row.id);
    if (modReview) {
        row.status = certifiedItems.has(row.itemId) ? "verified" : "in progress";
        row.reviewKeys.push(modReview);
    }

}
const reviewsByItem = new Map<string, typeof reviews.reviews>();
for (const review of reviews.reviews) {
    const rows = reviewsByItem.get(review.itemId) ?? [];
    rows.push(review); reviewsByItem.set(review.itemId, rows);
}
for (const item of items) {
    const rows = reviewsByItem.get(item.id) ?? [];
    if (certifiedItems.has(item.id)) {
        item.status = "verified";
        item.disposition = "verified current in-game acquisition";
    } else if (nonItemIds.has(item.id)) {
        item.status = "verified";
        item.disposition = "verified non-item entity";
    } else if (!item.routeIds.length && rows.length && rows.every((r: { status: string; scope: string }) =>
        r.status === "blocked" && r.scope === "rare-resource-market-excluded")) {
        item.status = "blocked";
        item.disposition = "acquisition evidence blocked";
    } else if (candidate && item.id === TAU_SPECIMEN_BASE_ID) {
        item.status = "in progress";
        item.disposition = "verified identity alias; acquisition review follows canonical item";
    } else if (rows.length || modQuantityByItem.has(item.id) || refinementByItem.has(item.id) || itemQuantityByItem.has(item.id) || scopedByItem.has(item.id)) {
        item.status = "in progress";
        item.disposition = "field review in progress";
    }
}
const queue = candidate ? items.map(item => ({
    id: item.id, name: item.name, displayable: Boolean(catalog[item.id as keyof typeof catalog]?.isDisplayable),
    transitiveRecipeImpact: transitiveRecipeImpact(item.id), status: item.status,
    fieldReviewKeys: [...(reviewsByItem.get(item.id) ?? []).map((review: { key: string }) => review.key),
        ...(modQuantityByItem.get(item.id) ?? []).map(review => review.key),
        ...(scopedByItem.get(item.id) ?? []).map(review => review.key),
        ...(itemQuantityByItem.get(item.id) ?? []).map(review => review.key),
        ...(refinementByItem.has(item.id) ? [refinementByItem.get(item.id)!.key] : [])].sort(),
    nextAction: nonItemIds.has(item.id) ? "Recheck upstream category and graph roles" : certifiedItems.has(item.id) ? "Recheck when source evidence changes"
        : item.id === TAU_SPECIMEN_BASE_ID ? "Continue the canonical Coleoptera Lashalus acquisition review"
        : reviewsByItem.get(item.id)?.[0]?.nextAction ?? "Verify identity, all acquisition methods and disposition against authoritative sources",
})).sort((a, b) => b.transitiveRecipeImpact - a.transitiveRecipeImpact
    || Number(b.displayable) - Number(a.displayable) || a.id.localeCompare(b.id, "en")) : [];
if (candidate) {
    summary.research = { regionalEnemySourcesWithRoutes: regionalEnemyCoverage.filter(r => r.documentedRegions.length).length,
        regionalEnemySourceCount: regionalEnemyCoverage.length, sourceWorkStatuses: sourceQueue.reduce<Record<string, number>>((counts, row) => { counts[row.status] = (counts[row.status] ?? 0) + 1; return counts; }, {}), verifiedNonItemEntities: nonItemDispositions.length, verifiedAcquisitionItems: certifiedItems.size, fieldReviews: reviews.reviews.length + modQuantityReviews.length + refinementReviews.length + itemQuantityReviews.length + scopedReviews.length, identifiedModReviews: scopedReviews.filter(r => r.scope === "identified-mod-reward").length, abyssalVainthornReviews: scopedReviews.filter(r => r.scope === "abyssal-vainthorn").length, sortieRewardReviews: scopedReviews.filter(r => r.scope === "sortie-reward").length, factionAugmentReviews: scopedReviews.filter(r => r.scope === "faction-warframe-augment-offer").length, syndicatePackAyaReviews: scopedReviews.filter(r => r.scope === "syndicate-pack-aya").length, factionSpecterReviews: scopedReviews.filter(r => r.scope === "faction-specter").length, initialFactionSigilReviews: scopedReviews.filter(r => r.scope === "initial-faction-sigil").length, factionCosmeticReviews: scopedReviews.filter(r => r.scope === "faction-cosmetic-offer").length, factionSigilReviews: scopedReviews.filter(r => r.scope === "faction-sigil-offer").length, factionRestoreReviews: scopedReviews.filter(r => r.scope === "faction-restore-blueprint").length, factionWeaponAugmentReviews: scopedReviews.filter(r => r.scope === "faction-weapon-augment-offer").length, officialItemQuantityReviews: itemQuantityReviews.filter(r => r.scope === "published-item-quantity").length, officialArcaneQuantityReviews: itemQuantityReviews.filter(r => r.scope === "published-arcane-quantity").length, relicRefinementReviews: refinementReviews.length, officialModQuantityReviews: modQuantityReviews.length, reviewedRoutes: routeRows.filter(row => row.reviewKeys.length).length,
        itemStatuses: items.reduce<Record<string, number>>((counts, item) => { counts[item.status] = (counts[item.status] ?? 0) + 1; return counts; }, {}), queuedItems: queue.length,
        firstItem: queue[0]?.id ?? null };
}
const dir = "scripts/data/acquisition-overhaul";
await mkdir(dir, { recursive: true });
const jsonl = (rows: unknown[]) => rows.map(row => JSON.stringify(row)).join("\n") + "\n";
await writeFile(dir + "/" + prefix + "-items.v1.jsonl.gz", gzipSync(jsonl(items), { level: 9 }));
await writeFile(dir + "/" + prefix + "-routes.v1.jsonl.gz", gzipSync(jsonl(routeRows), { level: 9 }));
await writeFile(dir + "/" + prefix + "-source-gaps.v1.jsonl.gz", gzipSync(jsonl(sourceQueue), { level: 9 }));
if (candidate) {
    await writeFile(dir + "/candidate-research-queue.v1.jsonl.gz", gzipSync(jsonl(queue), { level: 9 }));
    await writeFile(dir + "/candidate-non-item-dispositions.v1.jsonl.gz", gzipSync(jsonl(nonItemDispositions), { level: 9 }));
    await writeFile(dir + "/candidate-region-resource-research.v1.jsonl.gz", gzipSync(jsonl(regionResearch), { level: 9 }));
    await writeFile(dir + "/candidate-regional-enemy-source-coverage.v1.jsonl.gz", gzipSync(jsonl(regionalEnemyCoverage), { level: 9 }));
    await writeFile(dir + "/candidate-region-resource-research.v1.meta.json", JSON.stringify({ schemaVersion: 1,
        catalogSha256: hashText(nonItemSourceBytes!), officialSnapshotSha256: hashText(regionOfficialBytes!),
        regionalPoolSha256: hashText(regionPoolBytes!), sourceCount: regionResearch.length,
        candidateSourceCount: regionResearch.filter(row => row.status === "in progress").length,
        scope: "Provisional name and region-bit research leads. No mission spawn or acquisition is certified." }, null, 2) + "\n");
    await writeFile(dir + "/candidate-non-item-dispositions.v1.meta.json", JSON.stringify({ schemaVersion: 1,
        sourcePath: "external/warframe-items/raw/All.json", sourceSha256: hashText(nonItemSourceBytes!),
        count: nonItemDispositions.length, scope: "Exact non-inventory catalog-only Enemy, Node and legacy Silver Grove quest records" }, null, 2) + "\n");
}
await writeFile(dir + "/" + prefix + "-summary.v1.json", JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify({ ...summary, counts: { ...counts, categories: Object.keys(counts.categories ?? {}).length },
    missingCatalogReferences: summary.missingCatalogReferences.length, candidateDuplicateExamples: undefined }, null, 2));
