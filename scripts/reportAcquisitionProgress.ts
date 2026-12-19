import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { buildAcquisitionSemanticReview } from "./lib/acquisitionSemanticReview";
import { readSimarisVendorAliasCrosswalk } from "./lib/reconcileSimarisVendorAliases";
import { routeSemanticMatchKey } from "./lib/normalizedAcquisitionRoutes";
import type { OfficialRow } from "./lib/officialDropTables";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";

const dir = "scripts/data/acquisition-overhaul/";
const readGz = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const readLines = (path: string) => gunzipSync(readFileSync(path)).toString("utf8").trim().split("\n").map(line => JSON.parse(line));
const items = readLines(dir + "candidate-items.v1.jsonl.gz");
const queue = readLines(dir + "candidate-research-queue.v1.jsonl.gz");
const sourceQueue = readLines(dir + "candidate-source-gaps.v1.jsonl.gz");
const routes: AcquisitionRoute[] = readGz("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const summary = JSON.parse(readFileSync(dir + "candidate-summary.v1.json", "utf8"));
const official = readGz("scripts/data/official-drop-rows.v1.json.gz");
const baseline = JSON.parse(gunzipSync(execFileSync("git", ["show", "c76cedf4dfbcbff49242c74205b7eb015e7dcf62:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 64 * 1024 * 1024 })).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const histogram = (values: string[]) => values.reduce<Record<string, number>>((out, value) => { out[value] = (out[value] ?? 0) + 1; return out; }, {});
const semantic = new Map<string, string[]>();
for (const r of routes) {
    const key = routeSemanticMatchKey(r);
    semantic.set(key, [...(semantic.get(key) ?? []), r.id]);
}
const old = new Map(baseline.map(r => [r.id, r]));
const current = new Map(routes.map(r => [r.id, r]));
const added = routes.filter(r => !old.has(r.id)).length;
const removed = baseline.filter(r => !current.has(r.id)).length;
const changed = routes.filter(r => old.has(r.id) && JSON.stringify(old.get(r.id)) !== JSON.stringify(r)).length;
const normalize = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const officialIndex = new Map<string, OfficialRow[]>();
for (const row of official.rows) {
    if (!Number.isFinite(row.chance)) continue;
    const key = row.sourceId + "|" + normalize(row.label);
    officialIndex.set(key, [...(officialIndex.get(key) ?? []), row]);
}
// Strict matches are research leads. A matching label does not establish a
// reward identity or prove that a table roll is the route's missing chance.
const missingChanceLeads = routes.filter(r => r.chance.kind === "unknown" && r.chance.reasonCode !== "not-published").flatMap(r => {
    const matches = (officialIndex.get(r.sourceId + "|" + normalize(r.rewardAlias.value)) ?? []).filter(row =>
        (!row.rotation || row.rotation === r.context.rotation)
        && (!row.refinement || row.refinement === r.context.refinement)
        && (!row.gameMode || row.gameMode === r.context.gameMode)
        && (!row.stage || row.stage === r.context.stageLabel)
        && (row.isEvent === undefined || row.isEvent === r.context.isEvent));
    return matches.length ? [{ routeId: r.id, itemId: r.rewardItemId, sourceId: r.sourceId,
        publishedRolls: [...new Set(matches.map(row => JSON.stringify([row.chance, row.trigger ?? null])))].map(value => JSON.parse(value)), officialSnapshot: official.sha256 }] : [];
});
const nonItems = items.filter(x => x.disposition === "verified non-item entity").length;
const certified = items.filter(x => x.disposition === "verified current in-game acquisition").length;
if (new Set(queue.map(x => x.id)).size !== items.length || queue.length !== items.length) throw new Error("Item queue does not reconcile");
const semanticContext = buildAcquisitionSemanticReview(routes);
const simarisAliasesRemoved = readSimarisVendorAliasCrosswalk().entries.filter(e => !routes.some(r => r.id === e.removed.id)).length;
const groups = [...semantic.values()].filter(ids => ids.length > 1);
// Categories overlap. Each identity is counted once per category and once in the global census.
const categoryProgress: Record<string, { identities: number; verified: number; unverified: number; noRecordedMethod: number }> = {};
for (const item of items) for (const category of new Set<string>(item.categories?.length ? item.categories : ["Uncategorized"])) {
    const row = categoryProgress[category] ??= { identities: 0, verified: 0, unverified: 0, noRecordedMethod: 0 };
    row.identities++;
    if (item.status === "verified") row.verified++; else row.unverified++;
    if (item.disposition !== "verified non-item entity" && !item.routeIds.length && !item.recipeIds.length) row.noRecordedMethod++;
}
const sourceFamilyProgress: Record<string, Record<string, number>> = {};
for (const source of sourceQueue) {
    const row = sourceFamilyProgress[source.family] ??= {};
    row[source.status] = (row[source.status] ?? 0) + 1;
}
const optimizerQueue = JSON.parse(readFileSync(dir + "optimizer-work-queue.v1.json", "utf8")).queue as Array<{ state: string }>;
const sourceCatalog = JSON.parse(readFileSync("src/data/_generated/farming-source-catalog.v1.auto.json", "utf8")) as { byId: Record<string, unknown> };
const routeSources = new Set(routes.map(r => r.sourceId));
const acceptanceMeasurements = {
    universe: { identities: items.length, verified: certified + nonItems, unverified: items.length - certified - nonItems, targetUnverified: 0 },
    acquisitionCompleteness: { noRecordedMethod: items.filter(x => x.disposition !== "verified non-item entity" && !x.routeIds.length && !x.recipeIds.length).length,
        exactKeyDuplicateGroups: groups.length, crossSourceSemanticClearance: "open", sourceCatalogEntries: Object.keys(sourceCatalog.byId).length,
        sourcesUsedByRoutes: routeSources.size, sourceReviewQueue: sourceQueue.length, verifiedSourceReviews: sourceQueue.filter(x => x.status === "verified").length },
    fields: { unknownChanceRoutes: routes.filter(r => r.chance.kind === "unknown").length,
        unpublishedChanceRoutes: routes.filter(r => r.chance.kind === "unknown" && r.chance.reasonCode === "not-published").length,
        documentedProbabilityLeads: missingChanceLeads.length, conflictingProbabilityLeads: missingChanceLeads.filter(x => x.publishedRolls.length > 1).length,
        unrecordedQuantityRoutes: routes.filter(r => r.quantityMin === null || r.quantityMax === null).length },
    consistency: { unknownAvailabilityRoutes: routes.filter(r => r.availability === "unknown").length, fullConsumerReview: "open" },
    durability: { scopedFieldReviews: summary.research.fieldReviews, reviewedRoutes: summary.research.reviewedRoutes, deterministicCheck: "required" },
    practicalQuality: { browserAndPerformanceAcceptance: "open", optimizerQueue: histogram(optimizerQueue.map(x => x.state)) },
    delivery: { reviewReadyPullRequest: "open", releaseApproval: "not requested" },
};
const report = {
    schemaVersion: 1, baselineCommit: "c76cedf4dfbcbff49242c74205b7eb015e7dcf62",
    routeSnapshot: "public/data/acquisition-routes.v2.auto.json.gz", officialSnapshot: official.sha256,
    identities: { total: items.length, certifiedAcquisition: certified, verifiedNonItem: nonItems,
        fullyVerifiedIncludingNonItems: certified + nonItems, remainingUnverified: items.length - certified - nonItems,
        statuses: histogram(items.map(x => x.status)), noDirectRouteOrRecipe: items.filter(x => !x.routeIds.length && !x.recipeIds.length).length,
        unprovenStructuralPath: items.filter(x => !x.structuralPath).length,
        unknownAcquisitionDisposition: items.filter(x => x.status !== "verified").length,
        noRecordedMethodExcludingNonItems: items.filter(x => x.disposition !== "verified non-item entity" && !x.routeIds.length && !x.recipeIds.length).length,
        blockedAcquisition: items.filter(x => x.status === "blocked").length },
    acquisition: { routes: routes.length, recipes: summary.recipeCount, unknownChanceRoutes: routes.filter(r => r.chance.kind === "unknown").length,
        explicitlyUnpublishedChanceRoutes: routes.filter(r => r.chance.kind === "unknown" && r.chance.reasonCode === "not-published").length,
        missingDocumentedProbabilityLeads: missingChanceLeads.length,
        conflictingProbabilityLeads: missingChanceLeads.filter(x => x.publishedRolls.length > 1).length,
        semanticContextReview: semanticContext.counts, simarisVendorAliasesRemoved: simarisAliasesRemoved,
        semanticDuplicateGroups: groups.length, excessSemanticRoutes: groups.reduce((n, x) => n + x.length - 1, 0),
        unknownAvailabilityRoutes: routes.filter(r => r.availability === "unknown").length,
        unrecordedQuantityRoutes: routes.filter(r => r.quantityMin === null || r.quantityMax === null).length },
    correctionsAgainstBaseline: { addedRouteIds: added, removedRouteIds: removed, changedExistingRouteIds: changed,
        implementedRouteChangesIncludingMigrations: added + removed + changed,
        dailyTributeWarframeBlueprintsAdded: routes.filter(r => r.id.startsWith("route:daily-tribute-warframe-blueprint/")).length,
        normalCircuitWarframeBlueprintsAdded: routes.filter(r => r.id.startsWith("route:normal-circuit-warframe-blueprint/")).length,
        oraxiaBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:oraxia-husk-exchange/")).length,
        nokkoBlueprintsReviewed: routes.filter(r => r.sourceId === "data:vendor/fortuna/nightcap" && r.evidence.some(e => e.dataset === "Warframe Wiki: Nokko acquisition")).length,
        narinBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:narin-melica/")).length,
        lavosBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:lavos-father/")).length,
        kullervoBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:kullervo-archive/")).length,
        gyreBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:gyre-zariman/")).length,
        follieBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:zorba-follie/")).length,
        cyteBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:cyte-amir/")).length,
        danteBlueprintsReviewed: routes.filter(r => r.sourceId === "data:vendor/sanctum/loid" && r.evidence.some(e => e.dataset === "Warframe Wiki: Dante acquisition")).length,
        wispBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:wisp-ropalolyst/")).length,
        vorunaBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:yonta-voruna-blueprint/")).length,
        qorvexBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:qorvex-cavia/")).length,
        styanaxBlueprintsReviewed: routes.filter(r => r.sourceId === "data:vendor/kahl-garrison/chipper" && r.evidence.some(e => e.dataset === "Warframe Wiki: Styanax acquisition")).length,
        citrineBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:otak-citrine-blueprint/")).length,
        dagathRoomBlueprintsReviewed: routes.filter(r => r.sourceId === "data:dojo/dagaths-hollow"
            && r.evidence.some(e => e.dataset === "Warframe: Update 34: Abyss of Dagath")).length,
        dagathExpiredAlertRewards: routes.filter(r => r.sourceId === "data:transient/dagath-alerts-2026" && r.availability === "retired").length,
        voxWarframeBlueprintsReviewed: routes.filter(r => r.evidence.some(e => e.dataset === "Warframe Wiki: Vox Solaris Warframe blueprints")
            && r.sourceId === "data:vendor/syndicate/vox-solaris").length,
        questWarframeBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:quest-warframe-blueprint/")).length,
        simarisWarframeBlueprintsReviewed: routes.filter(r => r.id.startsWith("route:simaris-warframe-blueprint/")).length,
        questWarframeCircuitAlternatives: routes.filter(r => r.id.startsWith("route:normal-circuit-warframe-blueprint/")
            && r.evidence.some(e => e.dataset === "Warframe Wiki: Normal Circuit Warframe rotation")).length,
        tennoLabWarframeBlueprintsReviewed: routes.filter(r => r.sourceId === "data:clan/tenno-lab"
            && r.evidence.some(e => e.dataset === "Warframe Wiki: Tenno Lab Warframe blueprint")).length,
        nezhaHistoricalMarketSalesRetired: routes.filter(r => r.id === "route:nezha-legacy-market-blueprint" && r.availability === "retired").length,
        marketWarframeBlueprintsReviewed: routes.filter(r => r.evidence.some(e => e.dataset === "Warframe Wiki: Market Warframe blueprint acquisition")
            && r.sourceId === "data:market/credits").length,
        dailyTributeWeaponBlueprintsAdded: routes.filter(r => r.id.startsWith("route:daily-tribute-weapon-blueprint/")).length,
        burstonQuestRewardAdded: routes.filter(r => r.id === "route:vors-prize/burston-blueprint").length,
        junctionWeaponRewardsAdded: routes.filter(r => r.id.startsWith("route:junction-weapon-reward/")).length,
        circuitBlueprintSlotsCorrected: routes.filter(r => r.evidence.some(e => e.field === "Normal Circuit Tier 6 blueprint reward and chance")).length,
        creditBlueprintsCertified: routes.filter(r => r.evidence.some(e => e.dataset === "Warframe Wiki: Credit blueprint acquisition")).length,
        radiantProfitTakerSlotsReviewed: routes.filter(r => r.evidence.some(e => e.dataset === "WFCD: Profit-Taker phase reward slots")).length,
        radiantVoidStormRewardsCorrected: routes.filter(r => r.evidence.some(e => e.field === "Void Storm Radiant relic reward and chance")).length,
        radiantMissionIdentityCorrections: routes.filter(r => r.sourceKind === "mission" && r.context.refinement === "radiant"
            && r.context.baseRelicId && r.rewardItemId !== r.context.baseRelicId
            && r.sourceId.startsWith("data:node/") && r.evidence.some(e => e.source === "official" && e.recordKey === "Missions")).length,
        peritaSupersededProjections: JSON.parse(readFileSync(dir + "perita-projection-crosswalk.v1.auto.json", "utf8")).entries.length,
        jadeSupersededProjections: JSON.parse(readFileSync(dir + "jade-projection-crosswalk.v1.auto.json", "utf8")).entries.length,
        distinctEnemyModSlots: routes.filter(r => r.evidence.some(e => e.field === "Distinct enemy mod table distribution")).length,
        silverGroveLegacyRecipeOverrides: (JSON.parse(readFileSync("scripts/data/farmingPlannerOverrides.v1.json", "utf8")) as { overrides: { id: string }[] }).overrides.filter(o => o.id === "recipe.silver-grove-legacy-quest-key").length,
        silverGroveInternalIdentities: items.filter(i => ["items:/Lotus/Types/Keys/FairyQuest/FairyQuestKeyChain", "items:/Lotus/Types/Keys/FairyQuestKeyBlueprint"].includes(i.id) && i.disposition === "verified non-item entity").length,
        primeSyandanaVarziaOffers: routes.filter(r => r.id.startsWith("route:prime-syandana/") && r.sourceId === "data:vendor/relay/varzia").length,
        primeSyandanaAccessOffers: routes.filter(r => r.id.startsWith("route:prime-syandana/") && r.sourceId === "data:market/prime-access").length,
        expandedSyandanaIndividualOffers: routes.filter(r => r.id.startsWith("route:syandana-expanded/") && !r.context.variant).length,
        expandedSyandanaBundleOffers: routes.filter(r => r.id.startsWith("route:syandana-expanded/") && !!r.context.variant).length,
        seasonalSyandanaOffers: routes.filter(r => r.id.startsWith("route:seasonal-syandana/")).length,
        factionSyandanaDuplicateProjectionsRemoved: JSON.parse(readFileSync(dir + "faction-syandana-projection-review.v1.json", "utf8")).entries.length,
        seasonalVendorCosmeticOffers: routes.filter(r => r.id.startsWith("route:seasonal-vendor-cosmetic/")).length,
        solsticeRewardOffers: routes.filter(r => r.id.startsWith("route:solstice-reward/")).length,
        solsticeMarketOffers: routes.filter(r => r.id.startsWith("route:solstice-market/")).length,
        dayOfDeadMarketOffers: routes.filter(r => r.id.startsWith("route:day-of-dead-market/")).length,
        suparnaMarketOffers: routes.filter(r => r.id.startsWith("route:syandana-suparna/")).length,
        expandedTennoGenPlatformOffers: routes.filter(r => r.id.startsWith("route:syandana-tennogen-expanded/")).length,
        expandedTennoGenIdentities: new Set(routes.filter(r => r.id.startsWith("route:syandana-tennogen-expanded/")).map(r => r.rewardItemId)).size,
        tennoGenPlatformOffers: routes.filter(r => r.id.startsWith("route:syandana-tennogen/")).length,
        tennoGenPlatformIdentities: new Set(routes.filter(r => r.id.startsWith("route:syandana-tennogen/")).map(r => r.rewardItemId)).size,
        syandanaMarketOffers: routes.filter(r => r.id.startsWith("route:syandana-market/") && !r.context.variant).length,
        syandanaBundleOffers: routes.filter(r => r.id.startsWith("route:syandana-market/") && !!r.context.variant).length,
        railjackBattleEnemyRoutes: routes.filter(r => r.evidence.some(e => e.field === "Railjack Battle mod enemy table and independent mod-drop trigger")).length,
        railjackBattleEnemySupported: routes.filter(r => r.evidence.some(e => e.field === "Railjack Battle mod enemy source corroboration")).length,
        railjackBattleEnemyUnconfirmed: routes.filter(r => r.evidence.some(e => e.field === "Railjack Battle mod enemy table and independent mod-drop trigger") && r.availability === "unknown").length,
        railjackBattleEnemyQuantitiesRecovered: (JSON.parse(gunzipSync(readFileSync(dir + "railjack-battle-enemy-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
            previous: Array<{ quantityMin: number | null }> }).previous.filter(r => r.quantityMin === null).length,
        railjackPointOfInterestCacheSlots: routes.filter(r => r.rewardItemId.startsWith("mods:/Lotus/Upgrades/Mods/Railjack/Abilities/")
            && r.context.gameMode === "Caches" && r.evidence.some(e => e.field === "Point of Interest cache access for Railjack Battle mods")).length,
        railjackPointOfInterestUnconfirmedSlots: routes.filter(r => r.rewardItemId.startsWith("mods:/Lotus/Upgrades/Mods/Railjack/Abilities/")
            && r.context.gameMode === "Caches" && r.availability === "unknown"
            && r.evidence.some(e => e.field === "Point of Interest cache access for Railjack Battle mods")).length,
        railjackPointOfInterestQuantitiesRecovered: (JSON.parse(gunzipSync(readFileSync(dir + "railjack-poi-cache-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
            previous: Array<{ quantityMin: number | null }> }).previous.filter(r => r.quantityMin === null).length,
        currencyCachePublishedRows: (JSON.parse(readFileSync(dir + "cache-currency-audit.v1.json", "utf8")) as { publishedRows: number }).publishedRows,
        currencyCacheRedundantProjectionsRemoved: (JSON.parse(readFileSync(dir + "cache-currency-audit.v1.json", "utf8")) as { redundantPayoutProjectionsRemoved: number }).redundantPayoutProjectionsRemoved,
        rareResourceCacheSlots: routes.filter(r => ["Gallium", "ArgonCrystal", "Tellurium"].some(path =>
            r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/" + path) && r.context.gameMode === "Caches").length,
        rareResourceCacheDuplicateProjectionsRemoved: (JSON.parse(gunzipSync(readFileSync(dir + "rare-resource-cache-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
            removed: unknown[] }).removed.length,
        additionalResourceCacheSlots: routes.filter(r => ["Morphic", "PolymerBundle", "Nanospores", "Neurode", "Plastids", "Circuits"].some(path =>
            r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/" + path) && r.context.gameMode === "Caches").length,
        additionalResourceCacheQuantitiesRecovered: (JSON.parse(gunzipSync(readFileSync(dir + "additional-resource-cache-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
            previous: Array<{ quantityMin: number | null }> }).previous.filter(r => r.quantityMin === null).length,
        alloyFerriteRubedoCacheSlots: routes.filter(r => ["AlloyPlate", "Ferrite", "Rubedo"].some(path =>
            r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/" + path) && r.context.gameMode === "Caches").length,
        alloyFerriteRubedoUnconfirmedCacheSlots: routes.filter(r => ["AlloyPlate", "Ferrite", "Rubedo"].some(path =>
            r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/" + path) && r.context.gameMode === "Caches" && r.availability === "unknown").length,
        orokinCellCacheSlots: routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/OrokinCell" && r.context.gameMode === "Caches").length,
        orokinCellUnconfirmedCacheSlots: routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/OrokinCell" && r.context.gameMode === "Caches" && r.availability === "unknown").length,
        voidTracesRoutes: routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/VoidTearDrop").length,
        voidTracesAddedMethods: routes.filter(r => r.id.startsWith("route:void-traces/")).length,
        regionalPlantGatheringRoutes: routes.filter(r => r.sourceId.startsWith("data:plant/") && r.sourceId !== "data:plant/earth/grineer-forest").length,
        earthPlantGatheringRoutes: routes.filter(r => r.sourceId === "data:plant/earth/grineer-forest").length,
        salvageSupersededMissionProjections: (JSON.parse(gunzipSync(readFileSync(dir + "salvage-container-crosswalk.v1.json.gz")).toString("utf8")) as { projections: unknown[] }).projections.length,
        salvageContainerRoutes: routes.filter(r => r.evidence.some(e => e.field === "Container Region Resource trigger and table selection")).length,
        salvageUnresolvedContainerVariants: routes.filter(r => r.evidence.some(e => e.field === "Container Region Resource trigger and table selection") && r.chance.kind === "unknown").length,
        salvageRegionalPickupProjections: routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Salvage"
            && r.context.stageLabel === "Regional enemy and container pickups").length,
        salvageRegionalEnemyRoutes: routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Salvage"
            && r.id.startsWith("route:regional-enemy-resource/")).length,
        salvageExtractorRoutes: routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Salvage"
            && r.evidence.some(e => e.field === "Regional extraction and reusable extractor deployment")).length,
        deimosJuggernautConflictEvidence: routes.filter(r => r.sourceId === "data:enemydrop/deimos-juggernaut"
            && r.evidence.some(e => e.dataset === "Warframe Wiki: Juggernaut")).length,
        conclaveSupersededProjections: JSON.parse(gunzipSync(readFileSync(dir + "conclave-tempest-crosswalk.v1.auto.json.gz")).toString("utf8")).entries.length,
        conclavePromotionChoices: routes.filter(r => r.id.startsWith("route:conclave-tempest-promotion/")).length,
        normalCircuitAugmentRewards: routes.filter(r => r.id.startsWith("route:normal-circuit-augment/")).length,
        enduringBastilleVendorOffers: routes.filter(r => r.id.startsWith("route:normal-circuit-augment-vendor/")).length,
        navCoordinateContainerRolls: routes.filter(r => r.id.startsWith("resource-roll:") && r.rewardAlias.value === "Nav Coordinate").length,
        exoTelluriumPublishedRolls: routes.filter(r => /^data:resourcebyavatar\/exo-/.test(r.sourceId) && r.id.startsWith("resource-roll:")).length,
        linkedEnemySupersededProjections: readGz(dir + "linked-enemy-mod-crosswalk.v1.auto.json.gz").entries.length,
        syzygySupersededProjections: JSON.parse(readFileSync(dir + "syzygy-mod-table-crosswalk.v1.auto.json", "utf8")).entries.length,
        hydrolystFurySupersededProjections: JSON.parse(readFileSync(dir + "hydrolyst-fury-crosswalk.v1.auto.json", "utf8")).original ? 1 : 0,
        bailiffFlowProbabilityCorrections: routes.filter(r => r.sourceId === "data:enemymod/bailiff" && r.evidence.some(e => e.field === "Bailiff Flow mod slot and source roll")).length,
        vayHekProbabilityCorrections: routes.filter(r => r.sourceId === "data:enemymod/councilor-vay-hek" && r.evidence.some(e => e.field === "Councilor Vay Hek mod slot and source roll")).length,
        jadeQuestRewards: routes.filter(r => r.sourceId === "data:quest/jade-shadows" && r.rewardItemId.endsWith("/ChoirBlueprint")).length,
        jadeWeaponExchanges: routes.filter(r => r.sourceId === "data:vendor/earth/ordis/vestigial-motes" && r.costs.some(c => c.amount === 300)).length,
        jadeExchangeRoutes: routes.filter(r => r.sourceId === "data:vendor/earth/ordis/vestigial-motes" && r.costs.some(c => c.amount !== 300)).length },
    research: { itemQueue: queue.length, itemStatuses: histogram(queue.map(x => x.status)),
        creditWeaponBlueprintInventory: (() => {
            const inventory = JSON.parse(readFileSync(dir + "credit-weapon-blueprint-review-queue.v1.json", "utf8")) as { entries: { itemId: string }[] };
            const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8")) as { items: { itemId: string }[] };
            const verified = new Set(certificates.items.map(e => e.itemId));
            const done = verified;
            return { total: inventory.entries.length, certified: inventory.entries.filter(e => done.has(e.itemId)).length,
                remaining: inventory.entries.filter(e => !done.has(e.itemId)).length };
        })(),
        warframeBlueprintInventory: (() => {
            const inventory = JSON.parse(readFileSync(dir + "warframe-blueprint-review-queue.v1.json", "utf8")) as { total: number; certified: number };
            return { total: inventory.total, certified: inventory.certified, remaining: inventory.total - inventory.certified };
        })(),
        itemCompletionPercent: Number((100 * (certified + nonItems) / items.length).toFixed(3)),
        scopedFieldReviews: summary.research.fieldReviews, reviewedRoutes: summary.research.reviewedRoutes,
        sourceQueue: sourceQueue.length, sourceStatuses: histogram(sourceQueue.map(x => x.status)),
        sourceCompletionPercent: Number((100 * sourceQueue.filter(x => x.status === "verified").length / sourceQueue.length).toFixed(3)) },
    acceptanceMeasurements, categoryProgress, sourceFamilyProgress,
    acceptance: { universe: "open", acquisitionCompleteness: "open", fields: "open", consistency: "open",
        durability: "partial", practicalQuality: "partial", delivery: "open" },
    limitations: [
        "Certified acquisitions and verified non-items are separate dispositions. Unknown acquisition disposition means no final evidenced classification; it includes items with known but incompletely reviewed methods.",
        "No direct route or recipe and unproven structural paths are investigation signals, not proof of unknown acquisition or unobtainability.",
        "Semantic duplicate groups use the exact normalized key. Cross-source aliases and distinct context equivalence still require review, so this is not a full semantic clearance.",
        "Documented probability leads are source/label/context matches on unknown-chance routes without an explicit unpublished disposition. They need identity and roll-unit verification.",
        "Route deltas are implementation changes against the pinned base, including enrichment and migration, not a count of independently verified corrections.",
        "Acceptance states reflect the original goal and remain open until independent full-corpus validation."
    ]
};
const output = dir + "progress-metrics.v1.json";
const leads = dir + "missing-probability-leads.v1.json.gz";
const serialized = JSON.stringify(report, null, 2) + "\n";
import { gzipSync } from "node:zlib";
const compressed = gzipSync(JSON.stringify(missingChanceLeads) + "\n", { level: 9 });
if (process.argv.includes("--check")) {
    if (readFileSync(output, "utf8") !== serialized || !gunzipSync(readFileSync(leads)).equals(gunzipSync(compressed)))
        throw new Error("Acquisition progress report is stale");
} else {
    writeFileSync(output, serialized);
    writeFileSync(leads, compressed);
}
console.log(serialized);
