import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { SOURCE_INDEX } from "../../src/catalog/sources/sourceCatalog";
import { getCanonicalCatalogId } from "../../src/domain/catalog/catalogIdentity";
import { resolveVerifiedStandardModIdentity } from "./officialRewardIdentityOverrides";
import { isNonPlayableCatalogRecord } from "../../src/domain/catalog/unreleasedCatalogRecords";
import { SYNDICATE_RANK_TITLES } from "../../src/domain/catalog/syndicates/rankTitles";
import { PR } from "../../src/domain/ids/prereqIds";
import { PIX_CHIP_ID } from "../../src/domain/items/pixChipPayoutScope";
import { buildPixChipPayoutSpecs } from "./pixChipPayouts";
import { SY } from "../../src/domain/ids/syndicateIds";
import { canonicalizeVendorSourceId } from "../../src/domain/syndicates/vendorSourceCanonical";
import type { ItemAcquisitionDispositionStatus } from "../../src/domain/items/itemAcquisitionDispositions";
import { getThumperResourceFaction } from "../../src/domain/items/thumperResourceAccess";
import {
    AcquisitionRouteSchema,
    type AcquisitionRoute,
    type CraftingPrerequisite,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import { parseQuantityLabel, type OfficialRow } from "./officialDropTables";
import { loadOnlineAcquisitionCorpus, type DeOfficialDropRowObservation, type OnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { quotePassBOfficialRow, ST_JUDE_2026_TILTIFY_CLOSURE } from "./passBRetiredAndExcerpts";
import {
    annotateProfitTakerPhaseThree, annotateTemporalArchimedea, appendAdditionalRegionalMissionPickups, appendArmatusCapillaryDrops,
    appendAcrithisOffers, appendAdversaryBonusPayouts, appendAirSupportBlueprintPayouts, appendBashLabScrawls, appendCambionRaceBlueprints,
    appendCambionRevivificationPayouts, appendClanMembershipRewards,
    appendCrystalFragments, appendDailyTributeMilestones,
    appendDagathsHollowOffers, appendDocumentedHubOffers, appendDojoGearReplication, appendDuviriActivityPayouts, appendExportedQuestGrants, appendExtractorRegionPayouts,
    appendFactionInitiationRewards, appendFishingCatches, appendGalleonInboxPayouts, appendHeistInboxReward, appendHunhowOffers,
    appendDeepminesCaveArt, appendJunctionTaskRewards, appendKinematicDateScenes, appendKinematicGiftOffers, appendLaboratoryGathering, appendLocalEnemyPayouts,
    appendNamedEquipmentOffers, appendOullPayouts, appendRecurringEventPayouts, readCodaWeaponOffer, readDescendiaBossDeck,
    appendMelicaWeaponOffers, appendMiningPayouts, appendNightwaveAugmentOffers, appendReviewedCapturaPayouts,
    appendNightwaveCosmeticOffers, appendNightwaveGalleryOffers, appendNightwaveRankRewards, appendQuestWalkthroughGrants,
    appendPatchDocumentedPayouts, appendPlutoAndVallisEncounterDrops, appendQuestSpecialRewards, appendQuestWarframeBlueprints, appendSigmaRailjackArmaments,
    appendSimarisDocumentedOffers, appendSisterHoundBlueprints, appendSomachordVendorSongs, appendSyandanaOffers, appendTeshinCaveBlueprints,
    appendSyndicateMedallionSpawns, appendTauPatchAcquisition, appendTauVendorOffers, appendVarziaEquipmentOffers, enumerateIndependentRegionalMissionPickups,
    appendAcquiredEquipmentUnlocks, appendArchivedEventPayouts, appendDocumentedActivityPayouts, appendFalseProfitBlueprintOffers, appendInvasionWeaponParts,
    appendPrimeLegendsExtractorBlueprintOffers, appendRecordedActivityPayouts, appendSentinelDefaultWeapons, appendSteelEssencePayouts,
    createCatalogResolverContext, enumeratePublishedSupplementalOccurrences, readPinnedPatchLogs, readRetiredPlayerPayouts, readRopalolystExtraPool, unwrapStoreItemPaths,
    type CatalogResolutionResult, type CatalogResolverContext, type IndependentOpportunityOccurrence,
} from "../buildIndependentSourcesToItemsInventory";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { MACHETE, MACHETE_BLUEPRINT } from "./reconcilePlatinumMarket";
import { OFFICIAL_DROP_TABLE_URL } from "./normalizedAcquisitionRoutes";
import { REGIONAL_MISSION_PICKUP_STAGE } from "./independentRegionalEnemyResources";
import { MERROW_STAGE_LABEL } from "./judgementPointsAcquisition";
import { tennoLabWarframeBlueprintResearchId } from "./tennoLabBlueprintResearch";
import {
    hasVerifiedWikiVendorTable,
    hasWikiVendorListingEvidence,
    readExportSyndicatePackQuantity,
    readWikiVendorListing,
    ROATHE_HONORIA_PRICE_SOURCE,
    wikiVendorCostAlias,
    wikiVendorGate,
    wikiVendorListingLocator,
    wikiVendorStock,
    wikiVendorStockUrl,
    wikiVendorSyndicateStage,
    wikiVendorTableId,
    WIKI_VENDOR_MODULE,
    type WikiVendorTable,
} from "../../src/domain/items/wikiVendorOfferFacts";
import { ACRITHIS_ARCANE_UNLOCK, ACRITHIS_DAILY_SCENE_STAGE, ACRITHIS_OPPORTUNITY_RULE, ACRITHIS_SOURCE,
    BUTCHERS_REVELRY, FASS_RESIDUE_BOUNTY, FASS_RESIDUE_ID, GRANDMOTHER_RANDOM_PRICE, HOMBASK_WASTE_EXTRACTORS_ID, HUNHOW_SOURCE,
    exportSyndicateSourceKey, foldSyndicateStage, getShippedMarketBundleTitle, URANUS_EXTRA_NODES,
    nightwaveListingField, ORVIUS_RECIPE_ID, PERITA_COUNTED_NODES, readAcrithisDailyScenes, readAcrithisKuvaProof,
    readCompleteOfficialCategoricalPools, readExactOpenWorldBountyStages,
    passBOpportunitySourceKey, passBShippedRouteSourceKey, publishedResourceRollVariant, readDojoReplicationOffers, readFassResidueIdentity, readHombaskWasteExtractorsProof,
    readConstellationTalentPayouts, readHelamekStandingOffers, readHokButchersRevelryRank, readNightwaveBlueprintOffers, readOrviusStandingProof,
    TAU_FORNAX_TUTORIAL_WINDOW, TAU_QUEST_SOURCE,
    TEMPORAL_REWARD_POOLS, TEMPORAL_WEEKLY_WINDOW, RECONCILED_WIKI_PAYOUT_KINDS, ROPALOLOLYST_NODE,
    readSimarisRebuyUnlock, readSimarisSheduBlueprint, readSuumbaatDecorationDiscount, readSyandanaBundleOffers,
    SHEDU_BLUEPRINT, suumbaatDecorationPrice, wfcdCompanionRewardLabel,
    type NightwaveBlueprintOffer, type PassBPrimarySourceRef } from "./passBRouteOpportunityBridge";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");
const PRIMARY_CORPUS_DIR = path.join(REPO_ROOT, ".cache/online-acquisition-corpus");
const CORROBORATED_RETRIEVED_AT = "2026-12-22T23:44:47.286Z";

const BANNED_URL_RE = /(?:github\.com\/Appl3Tree\/Tenno-Hub|github\.com\/WFCD\/|warplantool\.com)/i;
const ROOT_HOMEPAGE_RE = /^https?:\/\/(?:wiki\.warframe\.com|warframe\.fandom\.com|www\.warframe\.com)\/?(?:w\/(?:Main_Page|WARFRAME_Wiki)|wiki\/(?:Main_Page|WARFRAME_Wiki))?$/i;

type PrimarySupplementBundle = {
    vaultedRelics: Set<string>;
    baroRelics: Set<string>;
    exportMarketPriceByPath: Map<string, { price: number; file: string }>;
    exportMarketExclusions: Set<string>;
    wikiRevByTitle: Map<string, { resolvedTitle: string; revid: number }>;
    wikiRedirects: Map<string, string>;
};

let cachedPrimaryBundle: PrimarySupplementBundle | null = null;

function readJsonGzIfExists<T>(relPath: string): T | null {
    const abs = path.join(REPO_ROOT, relPath);
    if (!fs.existsSync(abs)) return null;
    const raw = abs.endsWith(".gz") ? gunzipSync(fs.readFileSync(abs)).toString("utf8") : fs.readFileSync(abs, "utf8");
    return JSON.parse(raw) as T;
}

/**
 * Load ONLY primary provider snapshots (DE Public Export JSON, primary Warframe Wiki
 * Lua modules & page-index cache, and generated relic vault status).
 * ZERO circular reads of downstream `scripts/data/acquisition-verification/*.json.gz`.
 */
export function loadPrimarySupplementDataCached(): PrimarySupplementBundle {
    if (cachedPrimaryBundle) return cachedPrimaryBundle;

    const relicVaultRaw = readJsonGzIfExists<{ vaulted?: string[]; baro?: string[] }>(
        "src/data/_generated/relic-vault-status.v1.auto.json",
    );
    const vaultedRelics = new Set((relicVaultRaw?.vaulted ?? []).map((k) => k.trim().toLowerCase()));
    const baroRelics = new Set((relicVaultRaw?.baro ?? []).map((k) => k.trim().toLowerCase()));

    // Augment vaulted/baro relic status directly from primary Module:Void/data when cached
    const luaDoc = readJsonGzIfExists<{ modules?: Array<{ title?: string; content?: string }> }>(
        ".cache/online-acquisition-corpus/warframe_wiki/lua-modules.v1.json.gz",
    );
    const voidModule = luaDoc?.modules?.find((m) => m.title === "Module:Void/data")?.content ?? "";
    if (voidModule) {
        const blocks = voidModule.split(/\n\s*\["/);
        for (let i = 1; i < blocks.length; i++) {
            const block = blocks[i]!;
            const closeIdx = block.indexOf('"]');
            if (closeIdx <= 0) continue;
            const relicName = block.slice(0, closeIdx).trim();
            if (!/^(?:Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+[A-Za-z0-9]+$/i.test(relicName)) continue;
            const key = relicName.toLowerCase();
            if (/IsBaro\s*=\s*true/.test(block)) {
                baroRelics.add(key);
            }
            if (/Vaulted\s*=\s*"[^"]+"/.test(block)) {
                vaultedRelics.add(key);
            }
        }
    }

    const exportMarketPriceByPath = new Map<string, { price: number; file: string }>();
    const exportMarketExclusions = new Set<string>();
    for (const file of [
        "ExportCustoms.json",
        "ExportFlavour.json",
        "ExportGear.json",
        "ExportResources.json",
        "ExportSentinels.json",
        "ExportWarframes.json",
        "ExportWeapons.json",
    ]) {
        const data = readJsonGzIfExists<Record<string, { platinumCost?: number; excludeFromMarket?: boolean }>>(
            `external/warframe-public-export-plus/raw/${file}`,
        );
        if (!data) continue;
        for (const [itemPath, rec] of Object.entries(data)) {
            if (rec?.excludeFromMarket === true) exportMarketExclusions.add(itemPath);
            if (
                rec &&
                !rec.excludeFromMarket &&
                typeof rec.platinumCost === "number" &&
                Number.isInteger(rec.platinumCost) &&
                rec.platinumCost > 0 &&
                !exportMarketPriceByPath.has(itemPath)
            ) {
                exportMarketPriceByPath.set(itemPath, { price: rec.platinumCost, file });
            }
        }
    }

    const wikiRevByTitle = new Map<string, { resolvedTitle: string; revid: number }>();
    const wikiRedirects = new Map<string, string>();
    const pageIndex = readJsonGzIfExists<{
        byResolvedTitle?: Record<string, { resolvedTitle?: string; revid?: number }>;
        redirectsToResolved?: Record<string, string | { resolvedTitle?: string }>;
    }>(".cache/online-acquisition-corpus/warframe_wiki/page-index.v1.json.gz");
    if (pageIndex?.byResolvedTitle) {
        for (const [title, info] of Object.entries(pageIndex.byResolvedTitle)) {
            if (typeof info.revid === "number" && info.revid > 0) {
                wikiRevByTitle.set(title.toLowerCase(), {
                    resolvedTitle: info.resolvedTitle || title,
                    revid: info.revid,
                });
            }
        }
    }
    if (pageIndex?.redirectsToResolved) {
        for (const [from, to] of Object.entries(pageIndex.redirectsToResolved)) {
            const target = typeof to === "string" ? to : to?.resolvedTitle;
            if (typeof target === "string" && target.length > 0) {
                wikiRedirects.set(from.toLowerCase(), target);
            }
        }
    }

    cachedPrimaryBundle = {
        vaultedRelics,
        baroRelics,
        exportMarketPriceByPath,
        exportMarketExclusions,
        wikiRevByTitle,
        wikiRedirects,
    };
    return cachedPrimaryBundle;
}

export function isCleanEvidenceUrl(url: string | null | undefined): url is string {
    if (!url) return false;
    const trimmed = url.trim();
    return (
        trimmed.startsWith("https://") &&
        !BANNED_URL_RE.test(trimmed) &&
        !ROOT_HOMEPAGE_RE.test(trimmed)
    );
}

export function makePinnedWikiEvidence(
    urlWithOldid: string,
    revision: string,
    datasetTitle: string,
    locator: string,
    field: string,
    source: "warframe-wiki" | "fandom-wiki" = "warframe-wiki",
    retrievedAt = CORROBORATED_RETRIEVED_AT,
): SourceEvidence {
    return {
        source,
        dataset: `${source === "warframe-wiki" ? "Warframe Wiki" : "Warframe Fandom Wiki"}: ${datasetTitle}`,
        field,
        sourceUrl: urlWithOldid,
        sourceRevision: revision,
        retrievedAt,
        locator,
        authorityLabel: source === "warframe-wiki" ? "Warframe Wiki" : "Fandom archive",
        confidence: "verified",
    };
}

export function pinWarframeWikiTitleUrl(
    titleOrSlug: string,
    fallback?: { url: string; revision: string },
): { url: string; revision: string } | null {
    const { wikiRevByTitle, wikiRedirects } = loadPrimarySupplementDataCached();
    const decoded = decodeURIComponent(titleOrSlug).replace(/_/g, " ").trim();
    const lower = decoded.toLowerCase();
    const resolvedName = wikiRedirects.get(lower) ?? decoded;
    const hit = wikiRevByTitle.get(resolvedName.toLowerCase()) ?? wikiRevByTitle.get(lower);
    if (hit) {
        const slug = encodeURIComponent(hit.resolvedTitle.replace(/\s+/g, "_")).replace(/%2F/gi, "/").replace(/%3A/gi, ":");
        return {
            url: `https://wiki.warframe.com/w/${slug}?oldid=${hit.revid}`,
            revision: `revid:${hit.revid}`,
        };
    }
    return fallback ?? null;
}

export function buildCorpusEvidenceForItem(
    _itemId: string,
    fallbackWiki: { url: string; revision: string; title: string; locator: string },
    field: string,
    extra: readonly SourceEvidence[] = [],
): SourceEvidence[] {
    const out: SourceEvidence[] = [
        makePinnedWikiEvidence(fallbackWiki.url, fallbackWiki.revision, fallbackWiki.title, fallbackWiki.locator, field),
    ];
    for (const ev of extra) {
        if (!ev.sourceUrl || isCleanEvidenceUrl(ev.sourceUrl)) {
            out.push(ev);
        }
    }
    return out;
}

function routeId(prefix: string, rewardItemId: string, sourceId: string, discriminator = ""): string {
    const hash = createHash("sha256")
        .update(`${rewardItemId}|${sourceId}|${discriminator}`)
        .digest("hex")
        .slice(0, 24);
    return `route:${prefix}/${hash}`;
}

function formatCostKey(
    costs: ReadonlyArray<{ currencyId: string | null; amount: number | null }>,
    inputs: ReadonlyArray<{ itemId: string; count: number }> = [],
): string {
    return [
        ...costs.map((c) => `${c.currencyId ?? "null"}:${c.amount ?? "null"}`),
        ...inputs.map((i) => `${i.itemId}:${i.count}`),
    ]
        .sort()
        .join(",");
}

type RouteCollector = {
    catalogById: Readonly<Record<string, unknown>>;
    knownSourceIds: ReadonlySet<string> | null;
    emitted: AcquisitionRoute[];
    seenRouteTables: Map<string, string | undefined>;
    seenExactKeys: Set<string>;
    seenSourceCostKeys: Set<string>;
    seenItemSourceSlotKeys: Set<string>;
    seenMarketPlatRewards: Set<string>;
};

function createRouteCollector(
    existingRoutes: readonly AcquisitionRoute[],
    catalogById: Readonly<Record<string, unknown>>,
    knownSourceIds: ReadonlySet<string> | null = null,
): RouteCollector {
    const seenRouteTables = new Map<string, string | undefined>();
    const seenExactKeys = new Set<string>();
    const seenSourceCostKeys = new Set<string>();
    const seenItemSourceSlotKeys = new Set<string>();
    const seenMarketPlatRewards = new Set<string>();

    for (const r of existingRoutes) {
        seenRouteTables.set(r.id, r.context.tableId);
        const cKey = formatCostKey(r.costs, r.inputs);
        const vKey = r.context.variant ?? r.context.rotation ?? r.context.stageLabel ?? "";
        seenExactKeys.add(`${r.rewardItemId}|${r.sourceId}|${vKey}|${cKey}`);
        seenSourceCostKeys.add(`${r.rewardItemId}|${r.sourceId}|${cKey}`);
        seenItemSourceSlotKeys.add(
            `${r.rewardItemId}|${r.sourceId}|${r.context.rotation ?? ""}|${r.context.stageLabel ?? ""}|${r.context.refinement ?? ""}`,
        );
        if (r.sourceId === "data:market/platinum") {
            seenMarketPlatRewards.add(r.rewardItemId);
        }
    }

    return {
        catalogById,
        knownSourceIds,
        emitted: [],
        seenRouteTables,
        seenExactKeys,
        seenSourceCostKeys,
        seenItemSourceSlotKeys,
        seenMarketPlatRewards,
    };
}

function getCatalogDisplayName(catalogById: Readonly<Record<string, unknown>>, itemId: string, fallback: string): string {
    const rec = catalogById[itemId] as { displayName?: string | null } | undefined;
    return rec?.displayName?.trim() || fallback;
}

type SupplementRouteSpec = Omit<AcquisitionRoute, "id" | "rewardAlias"> & {
    alias?: string;
    discriminator?: string;
    matchBySourceCost?: boolean;
    exactListing?: boolean;
};

function pushSupplementRoute(collector: RouteCollector, prefix: string, spec: SupplementRouteSpec): void {
    if (isNonPlayableCatalogRecord(spec.rewardItemId)) return;
    if (!collector.catalogById[spec.rewardItemId]) return;
    if (collector.knownSourceIds && !collector.knownSourceIds.has(spec.sourceId)) return;
    if (!/^(items|mods|modsets|rivens):\/Lotus\//.test(spec.rewardItemId)) return;
    for (const input of spec.inputs) {
        if (!collector.catalogById[input.itemId]) return;
    }
    for (const cost of spec.costs) {
        if (
            cost.currencyId
            && !cost.currencyId.startsWith("currency:")
            && !collector.catalogById[cost.currencyId]
        ) {
            return;
        }
    }
    const cKey = formatCostKey(spec.costs, spec.inputs);
    const vKey = spec.context.variant ?? spec.context.rotation ?? spec.context.stageLabel ?? "";
    const exactKey = `${spec.rewardItemId}|${spec.sourceId}|${vKey}|${cKey}`;
    const sourceCostKey = `${spec.rewardItemId}|${spec.sourceId}|${cKey}`;
    const slotKey = `${spec.rewardItemId}|${spec.sourceId}|${spec.context.rotation ?? ""}|${spec.context.stageLabel ?? ""}|${spec.context.refinement ?? ""}`;
    if (!spec.exactListing) {
        if (collector.seenExactKeys.has(exactKey)) return;
        if (spec.matchBySourceCost !== false && cKey.length > 0 && collector.seenSourceCostKeys.has(sourceCostKey)) return;
        if (spec.matchBySourceCost !== false && cKey.length === 0 && collector.seenItemSourceSlotKeys.has(slotKey)) return;
    }

    const primaryEv = spec.evidence[0];
    if (!primaryEv) return;
    const aliasValue = spec.alias ?? getCatalogDisplayName(collector.catalogById, spec.rewardItemId, spec.rewardItemId);

    const discriminator = spec.discriminator ?? `${vKey}|${cKey}`;
    let computedId = routeId(prefix, spec.rewardItemId, spec.sourceId, discriminator);
    if (spec.exactListing && spec.context.tableId !== undefined && collector.seenRouteTables.has(computedId)
        && collector.seenRouteTables.get(computedId) !== spec.context.tableId) {
        computedId = routeId(prefix, spec.rewardItemId, spec.sourceId, `${discriminator}|${spec.context.tableId}`);
    }
    if (collector.seenRouteTables.has(computedId)) return;

    const parsed = AcquisitionRouteSchema.parse({
        id: computedId,
        rewardItemId: spec.rewardItemId,
        rewardAlias: {
            value: aliasValue,
            scope: "exact-source",
            sourceDataset: primaryEv.dataset,
            rationale: "Verified against online acquisition corpus and canonical game export.",
            evidence: primaryEv,
        },
        sourceId: spec.sourceId,
        sourceKind: spec.sourceKind,
        context: spec.context,
        quantityMin: spec.quantityMin,
        quantityMax: spec.quantityMax,
        chance: spec.chance,
        inputDisposition: spec.inputDisposition,
        inputs: spec.inputs,
        costsDisposition: spec.costsDisposition,
        costs: spec.costs,
        prerequisitesDisposition: spec.prerequisitesDisposition,
        prerequisites: spec.prerequisites,
        availability: spec.availability,
        ...(spec.tradeEligibility ? { tradeEligibility: spec.tradeEligibility } : {}),
        ...(spec.repeatability ? { repeatability: spec.repeatability } : {}),
        evidence: spec.evidence,
    });

    collector.emitted.push(parsed);
    collector.seenRouteTables.set(parsed.id, parsed.context.tableId);
    collector.seenExactKeys.add(exactKey);
    collector.seenSourceCostKeys.add(sourceCostKey);
    collector.seenItemSourceSlotKeys.add(slotKey);
    if (parsed.sourceId === "data:market/platinum") {
        collector.seenMarketPlatRewards.add(parsed.rewardItemId);
    }
}

function makeExportSyndicateEv(storePath: string, syndicateKey: string): SourceEvidence {
    return {
        source: "public-export",
        dataset: "Warframe Public Export: ExportSyndicates.json",
        recordPath: storePath,
        field: "favours standingCost, creditsCost and requiredLevel",
        locator: `ExportSyndicates.json#${syndicateKey}.favours[${storePath}]`,
        authorityLabel: "DE Public Export",
        confidence: "verified",
    };
}

const TYPHOON_WARFRAME_PATHS: Readonly<Record<string, string>> = {
    Excalibur: "/Lotus/Powersuits/Excalibur/Excalibur", Mag: "/Lotus/Powersuits/Mag/Mag", Volt: "/Lotus/Powersuits/Volt/Volt",
};

function appendMissingSyndicateVendorRoutes(
    collector: RouteCollector,
    exportSyndicatesRaw: Record<string, unknown>,
): void {

    // 1. Ostron Hok's 6 Zaw Strike Blueprints (1,000 Ostron Standing)
    const hokStrikes: ReadonlyArray<[string, string, string, string]> = [
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipOneBlueprint", "Balla Blueprint", "https://wiki.warframe.com/w/Balla?oldid=2690741", "revid:2690741"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipTwoBlueprint", "Ooltha Blueprint", "https://wiki.warframe.com/w/Ooltha?oldid=2585985", "revid:2585985"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipThreeBlueprint", "Mewan Blueprint", "https://wiki.warframe.com/w/Mewan?oldid=2616822", "revid:2616822"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipFourBlueprint", "Cyath Blueprint", "https://wiki.warframe.com/w/Cyath?oldid=2800827", "revid:2800827"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipFiveBlueprint", "Dehtat Blueprint", "https://wiki.warframe.com/w/Dehtat?oldid=2584786", "revid:2584786"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipSixBlueprint", "Kronsh Blueprint", "https://wiki.warframe.com/w/Kronsh?oldid=2609991", "revid:2609991"],
    ];
    for (const [itemId, name, url, rev] of hokStrikes) {
        const storePath = itemId.slice("items:".length).replace("/Lotus/Weapons/", "/Lotus/StoreItems/Weapons/");
        pushSupplementRoute(collector, "verified-vendor", {
            alias: name,
            rewardItemId: itemId,
            sourceId: "data:vendor/syndicate/ostron",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/cetus/hok", locationLabel: "Hok, Cetus", variant: "Hok's Anvil (Neutral)" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/ostron", amount: 1000 }],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: PR.HUB_CETUS }],
            availability: "available",
            repeatability: "repeatable",
            evidence: buildCorpusEvidenceForItem(
                itemId,
                { url, revision: rev, title: name.replace(" Blueprint", ""), locator: `${name.replace(" Blueprint", "")}#Acquisition` },
                "Hok Ostron Standing blueprint offering (1,000 Standing)",
                [makeExportSyndicateEv(storePath, "CetusSyndicate")],
            ),
        });
    }

    // 2. Plague Kripath & Plague Keewar Blueprints (Operational Supply 2,000 Standing, event-limited)
    const eventSyn = exportSyndicatesRaw.EventSyndicate as { favours?: Array<{ storeItem?: string; creditsCost?: number }> } | undefined;
    const plagueStrikes: ReadonlyArray<[string, string, string, string]> = [
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Tips/InfestedTipOneBlueprint", "Plague Kripath Blueprint", "https://wiki.warframe.com/w/Plague_Kripath?oldid=2801725", "revid:2801725"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Tips/InfestedTipTwoBlueprint", "Plague Keewar Blueprint", "https://wiki.warframe.com/w/Plague_Keewar?oldid=2801726", "revid:2801726"],
    ];
    for (const [itemId, name, url, rev] of plagueStrikes) {
        const storePath = itemId.slice("items:".length).replace("/Lotus/Weapons/", "/Lotus/StoreItems/Weapons/");
        const matchedFavour = eventSyn?.favours?.find((f) => f.storeItem === storePath);
        const creditsCost = typeof matchedFavour?.creditsCost === "number" && matchedFavour.creditsCost > 0 ? matchedFavour.creditsCost : 3500;
        pushSupplementRoute(collector, "verified-vendor", {
            alias: name,
            rewardItemId: itemId,
            sourceId: "data:vendor/syndicate/operational-supply",
            sourceKind: "vendor",
            context: {
                vendorId: "data:vendor/cetus/nakak/operational-supply",
                locationLabel: "Nakak, Cetus",
                variant: "Operational Supply Rank 3 (Champion)",
                isEvent: true,
                availabilityWindow: "Operation: Plague Star",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [
                { currencyId: "currency:standing/operational-supply", amount: 2000 },
                { currencyId: "currency:credits", amount: creditsCost },
            ],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "syndicate-rank", id: "syndicate_operational_supply_rank3" },
                { kind: "other", id: PR.HUB_CETUS },
            ],
            availability: "available",
            repeatability: "event-limited",
            evidence: buildCorpusEvidenceForItem(
                itemId,
                { url, revision: rev, title: name.replace(" Blueprint", ""), locator: `${name.replace(" Blueprint", "")}#Acquisition` },
                "Operational Supply Plague Star Strike Blueprint offering (2,000 Standing)",
                [makeExportSyndicateEv(storePath, "EventSyndicate")],
            ),
        });
    }

    // 3. Conclave Rank 5 (Typhoon) Warframes: Excalibur, Mag, Volt (60,000 Conclave Standing)
    const conclaveFrames = [
        ["Excalibur", "https://wiki.warframe.com/w/Excalibur?oldid=2827753", "revid:2827753"],
        ["Mag", "https://wiki.warframe.com/w/Mag?oldid=2760585", "revid:2760585"],
        ["Volt", "https://wiki.warframe.com/w/Volt?oldid=2760659", "revid:2760659"],
    ] as const;
    for (const [name, url, rev] of conclaveFrames) {
        const itemId = `items:${TYPHOON_WARFRAME_PATHS[name]}`;
        const storePath = itemId.slice("items:".length).replace("/Lotus/Powersuits/", "/Lotus/StoreItems/Powersuits/");
        pushSupplementRoute(collector, "verified-vendor", {
            alias: name,
            rewardItemId: itemId,
            sourceId: "data:vendor/syndicate/conclave",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/syndicate/conclave", locationLabel: "Teshin, Relay", variant: "Rank 5: Typhoon" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/conclave", amount: 60000 }],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "syndicate-rank", id: "syndicate_conclave_rank5" },
                { kind: "other", id: PR.HUB_RELAY },
            ],
            availability: "available",
            repeatability: "repeatable",
            evidence: buildCorpusEvidenceForItem(
                itemId,
                { url, revision: rev, title: name, locator: `${name}#Acquisition` },
                "Conclave Rank 5 (Typhoon) built Warframe offering (60,000 Standing)",
                [
                    makePinnedWikiEvidence("https://wiki.warframe.com/w/Conclave?oldid=2813487", "revid:2813487", "Conclave", "Conclave#Offerings", "Typhoon Warframe offerings"),
                    makeExportSyndicateEv(storePath, "ConclaveSyndicate"),
                ],
            ),
        });
    }

    // 4. The Hex (Eleanor / Amir): Elemental Vice (50,000 Hex Standing, Rank 5)
    pushSupplementRoute(collector, "verified-vendor", {
        alias: "Elemental Vice",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/ValenceAdapter",
        sourceId: "data:vendor/syndicate/the-hex",
        sourceKind: "vendor",
        context: {
            vendorId: "data:vendor/hollvania/the-hex",
            locationLabel: "Eleanor Nightingale, Höllvania Central Mall",
            variant: "Rank 5: Pizza Party",
        },
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "known",
        costs: [{ currencyId: "currency:standing/the-hex", amount: 50000 }],
        prerequisitesDisposition: "known",
        prerequisites: [
            { kind: "quest", id: PR.THE_HEX },
            { kind: "syndicate-rank", id: "syndicate_hex_rank5" },
        ],
        availability: "available",
        repeatability: "repeatable",
        evidence: buildCorpusEvidenceForItem(
            "items:/Lotus/Types/Items/MiscItems/ValenceAdapter",
            { url: "https://wiki.warframe.com/w/Elemental_Vice?oldid=2788466", revision: "revid:2788466", title: "Elemental Vice", locator: "Elemental Vice#Acquisition:line[0]" },
            "The Hex Rank 5 offering from Eleanor (50,000 Standing)",
            [makeExportSyndicateEv("/Lotus/StoreItems/Types/Items/MiscItems/ValenceAdapter", "HexSyndicate")],
        ),
    });

    // 5. 6 Main Relay Syndicates: Abyssal Beacon (5,000 Standing, Rank 2)
    const relaySyndicates: ReadonlyArray<[string, string, string, string]> = [
        ["data:vendor/syndicate/arbiters-of-hexis", "currency:standing/arbiters-of-hexis", "syndicate_arbiters_of_hexis_rank2", "ArbitersSyndicate"],
        ["data:vendor/syndicate/cephalon-suda", "currency:standing/cephalon-suda", "syndicate_cephalon_suda_rank2", "CephalonSudaSyndicate"],
        ["data:vendor/syndicate/new-loka", "currency:standing/new-loka", "syndicate_new_loka_rank2", "NewLokaSyndicate"],
        ["data:vendor/syndicate/the-perrin-sequence", "currency:standing/the-perrin-sequence", "syndicate_perrin_sequence_rank2", "PerrinSyndicate"],
        ["data:vendor/syndicate/red-veil", "currency:standing/red-veil", "syndicate_red_veil_rank2", "RedVeilSyndicate"],
        ["data:vendor/syndicate/steel-meridian", "currency:standing/steel-meridian", "syndicate_steel_meridian_rank2", "SteelMeridianSyndicate"],
    ];
    for (const [sourceId, currencyId, rankPrereqId, synExportKey] of relaySyndicates) {
        pushSupplementRoute(collector, "verified-vendor", {
            alias: "Abyssal Beacon",
            rewardItemId: "items:/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem",
            sourceId,
            sourceKind: "vendor",
            context: { vendorId: sourceId, locationLabel: "Relay Syndicate Room", variant: "Rank 2 Offering" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId, amount: 5000 }],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "syndicate-rank", id: rankPrereqId },
                { kind: "other", id: PR.HUB_RELAY },
            ],
            availability: "available",
            repeatability: "repeatable",
            evidence: buildCorpusEvidenceForItem(
                "items:/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem",
                { url: "https://wiki.warframe.com/w/Abyssal_Beacon?oldid=2728033", revision: "revid:2728033", title: "Abyssal Beacon", locator: "Abyssal Beacon#Acquisition:line[0]" },
                "Relay Syndicate Rank 2 Abyssal Beacon offering (5,000 Standing)",
                [makeExportSyndicateEv("/Lotus/StoreItems/Types/Keys/SyndicateCacheHuntBaseKeyItem", synExportKey)],
            ),
        });
    }

    // 6. Operational Supply (Nakak, Plague Star): Umbra Forma (20,000 Standing + 50,000 Credits, event-limited)
    pushSupplementRoute(collector, "verified-vendor", {
        alias: "Umbra Forma",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/FormaUmbra",
        sourceId: "data:vendor/syndicate/operational-supply",
        sourceKind: "vendor",
        context: {
            vendorId: "data:vendor/cetus/nakak/operational-supply",
            locationLabel: "Nakak, Cetus",
            variant: "Operational Supply Rank 3 (Champion)",
            isEvent: true,
            availabilityWindow: "Operation: Plague Star",
        },
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "known",
        costs: [
            { currencyId: "currency:standing/operational-supply", amount: 20000 },
            { currencyId: "currency:credits", amount: 50000 },
        ],
        prerequisitesDisposition: "known",
        prerequisites: [
            { kind: "syndicate-rank", id: "syndicate_operational_supply_rank3" },
            { kind: "other", id: PR.HUB_CETUS },
        ],
        availability: "available",
        repeatability: "event-limited",
        evidence: buildCorpusEvidenceForItem(
            "items:/Lotus/Types/Items/MiscItems/FormaUmbra",
            { url: "https://wiki.warframe.com/w/Umbra_Forma?oldid=2836439", revision: "revid:2836439", title: "Umbra Forma", locator: "Umbra Forma#Acquisition:line[0]" },
            "Operational Supply Rank 3 built Umbra Forma offering (20,000 Standing + 50,000 Credits)",
            [
                makePinnedWikiEvidence("https://wiki.warframe.com/w/Operational_Supply?oldid=2807610", "revid:2807610", "Operational Supply", "Operational Supply#Offerings", "Operational Supply Umbra Forma offering"),
                makeExportSyndicateEv("/Lotus/StoreItems/Types/Items/MiscItems/FormaUmbra", "EventSyndicate"),
            ],
        ),
    });
}

function appendPlatinumMarketCatalogRoutes(
    collector: RouteCollector,
    existingRoutes: readonly AcquisitionRoute[],
    allItemsRaw: readonly unknown[],
): void {
    const { exportMarketPriceByPath, exportMarketExclusions } = loadPrimarySupplementDataCached();
    for (const route of existingRoutes) {
        if (route.sourceId !== "data:market/platinum" || route.sourceKind !== "market" || route.availability !== "available"
            || !route.rewardItemId.startsWith("items:/Lotus/Weapons/") || route.context.isEvent || route.context.availabilityWindow
            || route.context.rotation || getShippedMarketBundleTitle(route) || route.inputs.length || route.costs.length !== 1
            || route.costs[0]?.currencyId !== "currency:platinum" || route.quantityMin !== 1 || route.quantityMax !== 1) continue;
        const itemPath = route.rewardItemId.slice("items:".length);
        const current = exportMarketPriceByPath.get(itemPath);
        if (current?.file !== "ExportWeapons.json" || route.costs[0].amount === current.price
            || !route.evidence.some(ev => ev.source === "wfcd" && ev.dataset === "WFCD: Market item prices" && ev.recordPath === itemPath)) continue;
        const evidence: SourceEvidence = {
            source: "public-export", dataset: `Warframe Public Export: ${current.file}`, recordPath: itemPath,
            locator: `${current.file}#${itemPath}.platinumCost`, field: `platinumCost: ${current.price}`,
            authorityLabel: "DE Public Export", confidence: "verified",
        };
        Object.assign(route, { costs: [{ currencyId: "currency:platinum", amount: current.price }], costsDisposition: "known",
            rewardAlias: { ...route.rewardAlias, evidence, sourceDataset: evidence.dataset },
            evidence: [evidence, ...route.evidence.filter(ev => !(ev.source === "wfcd" && ev.dataset === "WFCD: Market item prices")
                && !(ev.source === "overframe" && ev.field?.includes("PremiumPrice")))],
        });
    }
    const candidates = new Map<string, { price: number; origin: "wfcd" | "public-export"; originLabel: string; name?: string }>();
    for (const [itemPath, info] of exportMarketPriceByPath.entries()) {
        if (isNonPlayableCatalogRecord(itemPath)) continue;
        const catRec = collector.catalogById[`items:${itemPath}`] as { displayName?: string | null } | undefined;
        const nameStr = catRec?.displayName ?? "";
        const isCosmeticOrFlavourExport =
            info.file === "ExportCustoms.json"
            || info.file === "ExportFlavour.json"
            || info.file === "ExportResources.json";
        if (!isCosmeticOrFlavourExport && (/\bPrime\b/i.test(nameStr) || /\/Prime/i.test(itemPath))) continue;
        if (!isCosmeticOrFlavourExport && /TennoGen|Steam/i.test(itemPath)) continue;
        candidates.set(itemPath, {
            price: info.price,
            origin: "public-export",
            originLabel: `${info.file}#platinumCost`,
            name: nameStr || undefined,
        });
    }

    for (const raw of allItemsRaw) {
        if (!raw || typeof raw !== "object") continue;
        const item = raw as {
            uniqueName?: unknown;
            name?: unknown;
            marketCost?: unknown;
            excludeFromMarket?: unknown;
            isPrime?: unknown;
            description?: unknown;
        };
        if (typeof item.uniqueName !== "string" || candidates.has(item.uniqueName)) continue;
        // An explicit exclusion in the publisher export outweighs a scraper's
        // saved price. This does not restrict independently documented bundles.
        if (item.excludeFromMarket === true || exportMarketExclusions.has(item.uniqueName)) continue;
        if (typeof item.marketCost !== "number" || !Number.isInteger(item.marketCost) || item.marketCost <= 0) continue;
        const nameStr = typeof item.name === "string" ? item.name : "";
        const descStr = typeof item.description === "string" ? item.description : "";
        if (item.isPrime === true || /\bPrime\b/i.test(nameStr) || /\/Prime/i.test(item.uniqueName)) continue;
        if (/TennoGen|Steam/i.test(item.uniqueName) || /TennoGen/i.test(descStr)) continue;
        candidates.set(item.uniqueName, {
            price: item.marketCost,
            origin: "wfcd",
            originLabel: "All.json#marketCost",
            name: nameStr || undefined,
        });
    }

    for (const [itemPath, info] of [...candidates.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        if (isNonPlayableCatalogRecord(itemPath)) continue;
        const itemId = `items:${itemPath}`;
        if (!collector.catalogById[itemId] || collector.seenMarketPlatRewards.has(itemId)) continue;
        if (collector.knownSourceIds && !collector.knownSourceIds.has("data:market/platinum")) continue;
        const datasetEv: SourceEvidence =
            info.origin === "wfcd"
                ? {
                      source: "wfcd",
                      dataset: "WFCD Catalog Market Metadata",
                      recordPath: itemPath,
                      field: "marketCost",
                      locator: `${info.originLabel}[${itemPath}]`,
                      authorityLabel: "WFCD dataset",
                      confidence: "verified",
                  }
                : {
                      source: "public-export",
                      dataset: `Warframe Public Export: ${info.originLabel.split("#")[0]}`,
                      recordPath: itemPath,
                      field: "platinumCost",
                      locator: `${info.originLabel}[${itemPath}]`,
                      authorityLabel: "DE Public Export",
                      confidence: "verified",
                  };

        const parsedId = routeId("verified-catalog-market", itemId, "data:market/platinum", String(info.price));
        if (collector.seenRouteTables.has(parsedId)) continue;
        const evidence = buildCorpusEvidenceForItem(
            itemId,
            {
                url: "https://wiki.warframe.com/w/Market?oldid=2808502",
                revision: "revid:2808502",
                title: info.name || "Market",
                locator: "Market#In-Game_Market",
            },
            `Direct Market Platinum purchase (${info.price} Platinum)`,
            [datasetEv],
        );
        const aliasValue = info.name || getCatalogDisplayName(collector.catalogById, itemId, itemPath);
        const route = AcquisitionRouteSchema.parse({
            id: parsedId,
            rewardItemId: itemId,
            rewardAlias: {
                value: aliasValue,
                scope: "exact-source",
                sourceDataset: evidence[0]!.dataset,
                rationale: "Verified direct Platinum Market listing in canonical item catalog and online corpus.",
                evidence: evidence[0]!,
            },
            sourceId: "data:market/platinum",
            sourceKind: "market",
            context: { vendorId: "data:market/platinum", locationLabel: "In-Game Market" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:platinum", amount: info.price }],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            repeatability: "repeatable",
            evidence,
        });
        collector.emitted.push(route);
        collector.seenRouteTables.set(route.id, route.context.tableId);
        collector.seenMarketPlatRewards.add(itemId);
        collector.seenExactKeys.add(`${itemId}|data:market/platinum||currency:platinum:${info.price}`);
        collector.seenSourceCostKeys.add(`${itemId}|data:market/platinum|currency:platinum:${info.price}`);
    }
}

type CuratedRouteRow = {
    itemId: string;
    sourceId: string;
    sourceKind: AcquisitionRoute["sourceKind"];
    locationLabel: string;
    wikiUrl: string;
    wikiRev: string;
    wikiTitle: string;
    locator: string;
    field: string;
    costs?: Array<{ currencyId: string; amount: number }>;
    costsUnknown?: boolean;
    prereqs?: CraftingPrerequisite[];
    qtyMin?: number;
    qtyMax?: number;
    chance?: AcquisitionRoute["chance"];
    isEvent?: boolean;
    window?: string;
    repeatability?: AcquisitionRoute["repeatability"];
};

const CURATED_338_OBTAINABLE_ROWS: readonly CuratedRouteRow[] = [
    // Kavat Genetic Code starter pack + scan & Market
    { itemId: "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignatureStarterPack", sourceId: "data:market/platinum", sourceKind: "market", locationLabel: "In-Game Market", wikiUrl: "https://wiki.warframe.com/w/Kavat_Genetic_Code?oldid=2831675", wikiRev: "revid:2831675", wikiTitle: "Kavat Genetic Code", locator: "Kavat Genetic Code#Acquisition", field: "Market Kavat Genetic Code purchase (5 Platinum)", costs: [{ currencyId: "currency:platinum", amount: 5 }] },
    { itemId: "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignatureStarterPack", sourceId: "data:activity/deimos/conservation", sourceKind: "other", locationLabel: "Deimos Missions (Feral Kavats)", wikiUrl: "https://wiki.warframe.com/w/Kavat_Genetic_Code?oldid=2831675", wikiRev: "revid:2831675", wikiTitle: "Kavat Genetic Code", locator: "Kavat Genetic Code#Acquisition", field: "25% scan reward from Feral Kavats on Deimos", chance: { kind: "known", value: 0.25, semantics: "independent-roll" } },
    // Brysko Component Blueprints (Tau Fornax Bounties + Takkatamma)
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoChassisBlueprint", sourceId: "data:bounty/tau/elder-rustgarden", sourceKind: "mission", locationLabel: "Tau Fornax Junkyard Bounty", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Tau Fornax Junkyard Bounty Final Stage (13.89%)", chance: { kind: "known", value: 0.1389, semantics: "table-slot" }, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoChassisBlueprint", sourceId: "data:vendor/tau/takkatamma", sourceKind: "vendor", locationLabel: "Takkatamma, Lastbloom Lounge (Fornax)", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Fornax Alliance vendor offering (Takkatamma)", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoHelmetBlueprint", sourceId: "data:bounty/tau/lastbloom-lounge", sourceKind: "mission", locationLabel: "Tau Fornax Lastbloom Lounge Bounty", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Tau Fornax Lastbloom Lounge Bounty Final Stage (13.89%)", chance: { kind: "known", value: 0.1389, semantics: "table-slot" }, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoHelmetBlueprint", sourceId: "data:vendor/tau/takkatamma", sourceKind: "vendor", locationLabel: "Takkatamma, Lastbloom Lounge (Fornax)", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Fornax Alliance vendor offering (Takkatamma)", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoSystemsBlueprint", sourceId: "data:bounty/tau/manifold-90bf", sourceKind: "mission", locationLabel: "Tau Fornax Docks Bounty", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Tau Fornax Docks Bounty Final Stage (13.89%)", chance: { kind: "known", value: 0.1389, semantics: "table-slot" }, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoSystemsBlueprint", sourceId: "data:vendor/tau/takkatamma", sourceKind: "vendor", locationLabel: "Takkatamma, Lastbloom Lounge (Fornax)", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Fornax Alliance vendor offering (Takkatamma)", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    // Primed Shred
    { itemId: "mods:/Lotus/Upgrades/Mods/Rifle/DualStat/PrimedShredMod", sourceId: "data:system/daily-tribute", sourceKind: "other", locationLabel: "Daily Tribute Milestone (Days 200 / 400 / 600 / 900)", wikiUrl: "https://wiki.warframe.com/w/Primed_Shred?oldid=2619447", wikiRev: "revid:2619447", wikiTitle: "Primed Shred", locator: "Primed Shred#Acquisition", field: "Chosen once from Primed Mod Daily Tribute milestones", repeatability: "one-time" },
    // Resources & Upgrades
    { itemId: "items:/Lotus/Types/Items/MiscItems/CodaWeaponBucks", sourceId: "data:lich/infested-coda", sourceKind: "other", locationLabel: "Technocyte Coda Showdown (Earth Proxima)", wikiUrl: "https://wiki.warframe.com/w/Live_Heartcell?oldid=2802644", wikiRev: "revid:2802644", wikiTitle: "Live Heartcell", locator: "Live Heartcell#Drop_Locations", field: "10–15 Live Heartcells awarded on Vanquishing a Technocyte Coda", qtyMin: 10, qtyMax: 15, prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/DuviriGuidingHandPuzzleUpgrade", sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone", wikiUrl: "https://wiki.warframe.com/w/Enigma_Sense?oldid=2803551", wikiRev: "revid:2803551", wikiTitle: "Enigma Sense", locator: "Enigma Sense#Acquisition", field: "Permanent Drifter upgrade sold by Acrithis (10 Pathos Clamp + 5 Enigma Gyrum)", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem", amount: 10 }, { currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriPuzzleItem", amount: 5 }], prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }], repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Items/MiscItems/FoilModUnlocker", sourceId: "data:vendor/relay/aspirant-zorba", sourceKind: "vendor", locationLabel: "Aspirant Zorba, Tenno Relay", wikiUrl: "https://wiki.warframe.com/w/Chromatic_Atramentum?oldid=2805257", wikiRev: "revid:2805257", wikiTitle: "Chromatic Atramentum", locator: "Chromatic Atramentum#Acquisition", field: "Sold by Aspirant Zorba for 360 Atramentum", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource", amount: 360 }], prereqs: [{ kind: "quest", id: PR.CHAINS_HARROW }] },

    // Grounded Foundry recipe blueprints (Steel Path Honors, Naberus, Nightcap, Clan/Quest keys)
    { itemId: "items:/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinArmsBlueprint", sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Steel Path Honors)", wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660", wikiRev: "revid:2832660", wikiTitle: "The Steel Path", locator: "The Steel Path#Steel_Essence_Offerings", field: "Bishamo Pauldrons Blueprint sold by Teshin for 15 Steel Essence", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 15 }], prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] },
    { itemId: "items:/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinBodyBlueprint", sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Steel Path Honors)", wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660", wikiRev: "revid:2832660", wikiTitle: "The Steel Path", locator: "The Steel Path#Steel_Essence_Offerings", field: "Bishamo Cuirass Blueprint sold by Teshin for 25 Steel Essence", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 25 }], prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] },
    { itemId: "items:/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinLegsBlueprint", sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Steel Path Honors)", wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660", wikiRev: "revid:2832660", wikiTitle: "The Steel Path", locator: "The Steel Path#Steel_Essence_Offerings", field: "Bishamo Greaves Blueprint sold by Teshin for 25 Steel Essence", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 25 }], prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeSkins/AvatarBatBlueprint", sourceId: "data:vendor/deimos/daughter", sourceKind: "vendor", locationLabel: "Daughter, Necralisk (Nights of Naberus)", wikiUrl: "https://wiki.warframe.com/w/Nights_of_Naberus?oldid=2825874", wikiRev: "revid:2825874", wikiTitle: "Nights of Naberus", locator: "Nights of Naberus#Offerings[Naberus Ephemera]", field: "Naberus Ephemera Blueprint sold by Daughter for 45 Mother Tokens", costs: [{ currencyId: "items:/Lotus/Types/Items/Deimos/EntratiFragmentUncommonB", amount: 45 }], prereqs: [{ kind: "other", id: PR.HUB_NECRALISK }], isEvent: true, window: "Nights of Naberus seasonal event", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/Keys/DojoKeyBlueprint", sourceId: "data:clan/join", sourceKind: "clan", locationLabel: "Join or create a Clan", wikiUrl: "https://wiki.warframe.com/w/Clan?oldid=2813578", wikiRev: "revid:2813578", wikiTitle: "Clan", locator: "Clan#Clan_Key", field: "Automatically delivered to Inbox upon joining or founding a Clan", repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Keys/InfestedAladVQuest/InfestedAladKeyBlueprint", sourceId: "data:quest/patient-zero", sourceKind: "quest", locationLabel: "Patient Zero Quest", wikiUrl: "https://wiki.warframe.com/w/Patient_Zero?oldid=2738604", wikiRev: "revid:2738604", wikiTitle: "Patient Zero", locator: "Patient Zero#Rewards", field: "Reusable Mutalist Alad V Assassinate Key Blueprint awarded on completing Patient Zero", repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Keys/MummyQuestKeyBlueprint", sourceId: "data:baro/void-trader", sourceKind: "vendor", locationLabel: "Baro Ki'Teer, Tenno Relay", wikiUrl: "https://wiki.warframe.com/w/Sands_of_Inaros?oldid=2822768", wikiRev: "revid:2822768", wikiTitle: "Sands of Inaros", locator: "Sands of Inaros#Acquisition", field: "Sands of Inaros Blueprint sold by Baro Ki'Teer every visit (100 Ducats + 25,000 Credits)", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", amount: 100 }, { currencyId: "currency:credits", amount: 25000 }], prereqs: [{ kind: "other", id: PR.HUB_RELAY }], window: "Every biweekly Baro Ki'Teer visit" },
    // Simulacrum Arenas & Gear
    { itemId: "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileArena", sourceId: "data:vendor/deimos/daughter", sourceKind: "vendor", locationLabel: "Daughter, Necralisk (Nights of Naberus)", wikiUrl: "https://wiki.warframe.com/w/Nights_of_Naberus?oldid=2825874", wikiRev: "revid:2825874", wikiTitle: "Nights of Naberus", locator: "Nights of Naberus#Offerings[The Ballroom Simulacrum]", field: "Recurring seasonal offering from Daughter for 55 Mother Tokens", costs: [{ currencyId: "items:/Lotus/Types/Items/Deimos/EntratiFragmentUncommonB", amount: 55 }], prereqs: [{ kind: "other", id: PR.HUB_NECRALISK }], isEvent: true, window: "Nights of Naberus seasonal event", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileDevilTowerUrielArena", sourceId: "data:vendor/roathe/la-cathedrale", sourceKind: "vendor", locationLabel: "Roathe, La Cathédrale", wikiUrl: "https://wiki.warframe.com/w/Maphica?oldid=2824943", wikiRev: "revid:2824943", wikiTitle: "Maphica", locator: "Maphica#Roathe_Offerings[Roathe's Oblivion Arena]", field: "Sold by Roathe for 150 Maphica", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Tau/Resources/CoHResourceRareItem", amount: 150 }], prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    { itemId: "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileDuviriDragonArena", sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone / Duviri", wikiUrl: "https://wiki.warframe.com/w/Acrithis?oldid=2823699", wikiRev: "revid:2823699", wikiTitle: "Acrithis", locator: "Acrithis#Offerings[Orowyrm Arena Simulacrum]", field: "Sold by Acrithis for 20 Pathos Clamps", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem", amount: 20 }], prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    // Vendor & Activity Cosmetics / Captura Scenes with verified costs
    { itemId: "items:/Lotus/Types/Game/ShipScenes/CorpusShipScene", sourceId: "data:vendor/relay/varzia", sourceKind: "vendor", locationLabel: "Varzia, Maroo's Bazaar", wikiUrl: "https://wiki.warframe.com/w/Varzia?oldid=2827183", wikiRev: "revid:2827183", wikiTitle: "Varzia", locator: "Varzia#Evergreen_Offerings[Corpus Interior Decorations]", field: "Sold by Varzia for 7 Aya", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SchismKey", amount: 7 }] },
    { itemId: "items:/Lotus/Types/Game/ShipScenes/NidusPrimeScene", sourceId: "data:vendor/relay/varzia", sourceKind: "vendor", locationLabel: "Varzia, Maroo's Bazaar", wikiUrl: "https://wiki.warframe.com/w/Prime_Resurgence?oldid=2830107", wikiRev: "revid:2830107", wikiTitle: "Prime Resurgence", locator: "Prime Resurgence#Accessories[Infested Orbiter Decorations]", field: "Sold by Varzia during Nidus Prime Resurgence for 1 Regal Aya", costs: [{ currencyId: "currency:regal-aya", amount: 1 }], window: "Nidus Prime Resurgence rotation", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/StoreItems/AvatarImages/FireIceCompanionGlyph", sourceId: "data:nightwave/cred-offerings", sourceKind: "nightwave", locationLabel: "Nightwave Cred Offerings", wikiUrl: "https://wiki.warframe.com/w/Glyph?oldid=2836708", wikiRev: "revid:2836708", wikiTitle: "Glyph", locator: "Glyph#Contrathermal_Companion_Glyph", field: "Rotating Nightwave Cred Offering (30 Cred)", costs: [{ currencyId: "currency:nightwave-cred", amount: 30 }], window: "Rotating Nightwave Cred Offerings", prereqs: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileMuseHub", sourceId: "data:vendor/relay/aspirant-zorba", sourceKind: "vendor", locationLabel: "Aspirant Zorba, Tenno Relay", wikiUrl: "https://wiki.warframe.com/w/Aspirant_Zorba?oldid=2825811", wikiRev: "revid:2825811", wikiTitle: "Aspirant Zorba", locator: "Aspirant Zorba#Offerings[Haunted Vesper Relay Scene]", field: "Sold by Aspirant Zorba for 600 Atramentum", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource", amount: 600 }], prereqs: [{ kind: "quest", id: PR.CHAINS_HARROW }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/TauOldPeace/PhotoboothTileTauOldPeaceObjLiminalBossArena", sourceId: "data:vendor/roathe/la-cathedrale", sourceKind: "vendor", locationLabel: "Roathe, La Cathédrale", wikiUrl: "https://wiki.warframe.com/w/Roathe?oldid=2836993", wikiRev: "revid:2836993", wikiTitle: "Roathe", locator: "Roathe#Offerings[Perita Manifestation Scene]", field: "Sold by Roathe for 100 Maphica", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Tau/Resources/CoHResourceRareItem", amount: 100 }], prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/TauOldPeace/PhotoboothTileTauOldPeaceCathedral1799ProtoframeRoom", sourceId: "data:vendor/lyon/la-cathedrale", sourceKind: "vendor", locationLabel: "Lyon, La Cathédrale", wikiUrl: "https://wiki.warframe.com/w/Lyon?oldid=2836991", wikiRev: "revid:2836991", wikiTitle: "Lyon", locator: "Lyon#Offerings", field: "Always available from Father Lyon Allard in La Cathédrale for 10 Echo Voca and 20 Servoris", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLabDogTagRare", amount: 10 }, { currencyId: "items:/Lotus/Types/Gameplay/Tau/Resources/TwelveResourceRareItem", amount: 20 }], prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/Vania/PhotoboothTileMallHubTennoProtoRelayBase", sourceId: "data:vendor/hollvania/amir", sourceKind: "vendor", locationLabel: "Amir Beckett, Höllvania Central Mall", wikiUrl: "https://wiki.warframe.com/w/Amir?oldid=2836983", wikiRev: "revid:2836983", wikiTitle: "Amir", locator: "Amir#Fables_&_Frontiers_Store", field: "DominionOfHöllvandeimScene.png|[[Captura|Dominion of Höllvandeim Scene]]<br / >{{sc|25,000}}", costs: [{ currencyId: "currency:standing/the-hex", amount: 25000 }], prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/JadeShadows/PhotoboothTileJS2GarShipInterior", sourceId: "data:vendor/uranus-proxima/hunhow", sourceKind: "vendor", locationLabel: "Hunhow, Pontis Tower (Uranus Proxima)", wikiUrl: "https://wiki.warframe.com/w/Crimson_Talent?oldid=2823892", wikiRev: "revid:2823892", wikiTitle: "Crimson Talent", locator: "Crimson Talent#Offerings[Kuva Wytch Scene]", field: "Sold by Hunhow for 50 Crimson Talent", costs: [{ currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor", amount: 50 }], prereqs: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/JadeShadows/PhotoboothTileJS2Hub", sourceId: "data:vendor/uranus-proxima/hunhow", sourceKind: "vendor", locationLabel: "Hunhow, Pontis Tower (Uranus Proxima)", wikiUrl: "https://wiki.warframe.com/w/Crimson_Talent?oldid=2823892", wikiRev: "revid:2823892", wikiTitle: "Crimson Talent", locator: "Crimson Talent#Offerings[Pontis Tower Scene]", field: "Sold by Hunhow for 25 Crimson Talent", costs: [{ currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor", amount: 25 }], prereqs: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/JadeShadows/PhotoboothTileJS2AshShipInterior", sourceId: "data:vendor/uranus-proxima/hunhow", sourceKind: "vendor", locationLabel: "Hunhow, Pontis Tower (Uranus Proxima)", wikiUrl: "https://wiki.warframe.com/w/Emerald_Talent?oldid=2818219", wikiRev: "revid:2818219", wikiTitle: "Emerald Talent", locator: "Emerald Talent#Offerings[Scoria's Angel Scene]", field: "Sold by Hunhow for 50 Emerald Talent", costs: [{ currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/AshFavor", amount: 50 }], prereqs: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileIronwakeHub", sourceId: "data:vendor/iron-wake/palladino", sourceKind: "vendor", locationLabel: "Palladino, Iron Wake (Earth)", wikiUrl: "https://wiki.warframe.com/w/Riven_Sliver?oldid=2779528", wikiRev: "revid:2779528", wikiTitle: "Riven Sliver", locator: "Riven Sliver#Palladino_Offerings[Iron Wake Scene]", field: "Sold by Palladino for 10 Riven Slivers", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/RivenFragment", amount: 10 }], prereqs: [{ kind: "quest", id: PR.CHAINS_HARROW }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileHydroidRelay", sourceId: "data:vendor/cetus/nakak/dog-days", sourceKind: "vendor", locationLabel: "Nakak, Cetus", wikiUrl: "https://wiki.warframe.com/w/Dog_Days?oldid=2827167", wikiRev: "revid:2827167", wikiTitle: "Dog Days", locator: "Dog Days#Offerings[Hydroid's Relay Scene]", field: "Sold by Nakak during Dog Days for 490 Nakak Pearls", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/WaterFightBucks", amount: 490 }], isEvent: true, window: "Dog Days summer event", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileBeachNight", sourceId: "data:vendor/cetus/nakak/dog-days", sourceKind: "vendor", locationLabel: "Nakak, Cetus", wikiUrl: "https://wiki.warframe.com/w/Dog_Days?oldid=2827167", wikiRev: "revid:2827167", wikiTitle: "Dog Days", locator: "Dog Days#Offerings[Dog Days Night Scene]", field: "Sold by Nakak during Dog Days for Nakak Pearls", costsUnknown: true, isEvent: true, window: "Dog Days summer event", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriIsleSignatureDungeon", sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone / Duviri", wikiUrl: "https://wiki.warframe.com/w/Acrithis?oldid=2823699", wikiRev: "revid:2823699", wikiTitle: "Acrithis", locator: "Acrithis#Offerings[Kullervo's Hold Scene]", field: "Sold by Acrithis for 15 Kullervo's Bane", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriKullervoDropItem", amount: 15 }], prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriScholarsLandingMITW", sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone / Duviri", wikiUrl: "https://wiki.warframe.com/w/Acrithis?oldid=2823699", wikiRev: "revid:2823699", wikiTitle: "Acrithis", locator: "Acrithis#Offerings[Scholar's Landing Scene]", field: "Sold by Acrithis for 25 Scuttler Husks", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB", amount: 25 }], prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothFiveFates", sourceId: "data:vendor/cetus/koumei-shrine", sourceKind: "vendor", locationLabel: "Koumei's Shrine, Cetus", wikiUrl: "https://wiki.warframe.com/w/Koumei's_Shrine?oldid=2823852", wikiRev: "revid:2823852", wikiTitle: "Koumei's Shrine", locator: "Koumei's Shrine#Patch_History[Update 40]", field: "Sold at Koumei's Shrine in Cetus for Fate Pearls", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.SAYA_VIGIL }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileRJLasXStadiumBossArena", sourceId: "data:lich/infested-coda", sourceKind: "other", locationLabel: "Technocyte Coda Showdown (Earth Proxima)", wikiUrl: "https://wiki.warframe.com/w/Adversary_System?oldid=2833541", wikiRev: "revid:2833541", wikiTitle: "Adversary System", locator: "Adversary System#Technocyte_Coda_Reward_Pool_1", field: "Cosmetic reward pool drop from Technocyte Coda confrontation", chance: { kind: "unknown", reason: "Per-cosmetic Technocyte Coda Reward Pool 1 weights are not published in official drop tables.", reasonCode: "not-published" }, prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTilePurgatory", sourceId: "data:quest/the-deadlock-protocol", sourceKind: "quest", locationLabel: "The Deadlock Protocol", wikiUrl: "https://wiki.warframe.com/w/The_Deadlock_Protocol?oldid=2795851", wikiRev: "revid:2795851", wikiTitle: "The Deadlock Protocol", locator: "The Deadlock Protocol#Lead", field: "Awarded upon completing The Deadlock Protocol quest", prereqs: [{ kind: "quest", id: PR.DEADLOCK_PROTOCOL }], repeatability: "one-time" },
];

const TEACHER_SCENE_IDS = [
    "items:/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothTheTeacherDojo",
    "items:/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothTheTeacherEarth",
    "items:/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothTheTeacherReactor",
    "items:/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothTheTeacherShip",
] as const;

function appendObtainable338Routes(collector: RouteCollector): void {
    // Curated primary-verified obtainable rows + batched scene groups (zero circular ledger reads)
    const allCuratedRows: CuratedRouteRow[] = [
        ...CURATED_338_OBTAINABLE_ROWS,
        ...TEACHER_SCENE_IDS.map((itemId): CuratedRouteRow => ({
            itemId,
            sourceId: "data:vendor/steel-path/teshin",
            sourceKind: "vendor",
            locationLabel: "Teshin, Tenno Relay (Steel Path Honors)",
            wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660",
            wikiRev: "revid:2832660",
            wikiTitle: "The Steel Path",
            locator: "The Steel Path#Steel_Essence_Offerings",
            field: "Sold by Teshin in Steel Path Honors for 50 Steel Essence",
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 50 }],
            prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }],
        })),
        ...[
            "items:/Lotus/Types/Items/PhotoBooth/TauFornax/PhotoboothTileLandmarkCasino",
            "items:/Lotus/Types/Items/PhotoBooth/TauFornax/PhotoboothTileLandmarkDocks",
            "items:/Lotus/Types/Items/PhotoBooth/TauFornax/PhotoboothTileLandmarkJunkyard",
        ].map((itemId): CuratedRouteRow => ({
            itemId,
            sourceId: "data:activity/tau/fornax-resources",
            sourceKind: "other",
            locationLabel: "Nightwalk, Fornax (Tau System)",
            wikiUrl: "https://wiki.warframe.com/w/Nightwalk?oldid=2835643",
            wikiRev: "revid:2835643",
            wikiTitle: "Nightwalk",
            locator: "Nightwalk#Rewards",
            field: "Awarded via Fonties Inbox message upon completing the corresponding Fornax Nightwalk route",
            prereqs: [{ kind: "quest", id: PR.TAU_QUEST }],
            repeatability: "one-time",
        })),
    ];

    for (const row of allCuratedRows) {
        pushSupplementRoute(collector, "verified-338", {
            rewardItemId: row.itemId,
            sourceId: row.sourceId,
            sourceKind: row.sourceKind,
            context: {
                locationLabel: row.locationLabel,
                ...(row.sourceKind === "vendor" ? { vendorId: row.sourceId } : {}),
                ...(row.sourceKind === "mission" && row.sourceId.startsWith("data:node/") ? { nodeId: row.sourceId, gameMode: "Sabotage", isEvent: false } : {}),
                ...(row.isEvent ? { isEvent: true } : {}),
                ...(row.window ? { availabilityWindow: row.window } : {}),
            },
            quantityMin: row.qtyMin ?? 1,
            quantityMax: row.qtyMax ?? 1,
            chance: row.chance ?? { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: row.costs && row.costs.length > 0 ? "known" : row.costsUnknown ? "unknown" : "none",
            costs: row.costs ?? [],
            prerequisitesDisposition: row.prereqs && row.prereqs.length > 0 ? "known" : "none",
            prerequisites: row.prereqs ?? [],
            availability: "available",
            repeatability: row.repeatability ?? (row.isEvent ? "event-limited" : "repeatable"),
            evidence: buildCorpusEvidenceForItem(
                row.itemId,
                { url: row.wikiUrl, revision: row.wikiRev, title: row.wikiTitle, locator: row.locator },
                row.field,
                [makePinnedWikiEvidence(row.wikiUrl, row.wikiRev, row.wikiTitle, row.locator, row.field)],
            ),
        });
    }
}


function slugTokenLocal(value: string): string {
    return value
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function normLabelKey(value: string): string {
    return value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

const RELAY_SYNDICATE_VENDORS: Readonly<Record<string, true>> = {
    "Steel Meridian": true, "Arbiters of Hexis": true, "Cephalon Suda": true, "The Perrin Sequence": true, "Red Veil": true, "New Loka": true,
};

const KUVA_REWARD_ID = "items:/Lotus/Types/Items/MiscItems/Kuva";

const KUVA_VENDOR_TERMS: Readonly<Record<string, { access?: readonly string[]; limit?: number } | undefined>> = {
    "Arbitration Honors": { access: [PR.ACTIVITY_ARBITRATIONS, PR.HUB_RELAY] },
    "Archimedean Supplies": { access: [PR.HUB_ZARIMAN], limit: 1 },
    Flare: { limit: 3 },
    Nightwave: { access: [PR.ACTIVITY_NIGHTWAVE] },
    Palladino: { access: [PR.CHAINS_HARROW], limit: 1 },
    "The Steel Path Honors": { access: [PR.ACTIVITY_STEEL_PATH_HONORS], limit: 25 },
};

const PRIMARY_HISTORICAL_OPERATION_VENDORS: Readonly<Record<string, true>> = {
    "Belly of the Beast": true,
    "Blood of Perita": true,
    "Orphix Venom": true,
    "Scarlet Spear": true,
    Taubound: true,
    "Eight Claw": true,
    "Ambulas Reborn": true,
};

const PRIMARY_WIKI_VENDOR_SOURCE_MAP: Readonly<Record<string, { sourceId: string; vendorId?: string; standingCurrency?: string; locationLabel: string }>> = {
    "Arbitration Honors": { sourceId: "data:vendor/arbitrations/galatea", locationLabel: "Arbitration Honors (Arbiters of Hexis, Relay)" },
    "The Steel Path Honors": { sourceId: "data:vendor/steel-path/teshin", locationLabel: "Teshin's Steel Path Honors (Relay)" },
    "Cephalon Simaris": { sourceId: "data:vendor/simaris", standingCurrency: "currency:standing/cephalon-simaris", locationLabel: "Cephalon Simaris (Sanctuary, Relay)" },
    Varzia: { sourceId: "data:vendor/relay/varzia", locationLabel: "Varzia (Prime Resurgence, Maroo's Bazaar)" },
    Acrithis: { sourceId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis (Dormizone / Duviri)" },
    "Exchange Scuttler Husks": { sourceId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis (Scuttler Husk Exchange, Duviri)" },
    "Enigma Archives": { sourceId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis (Enigma Archives, Duviri)" },
    "Kullervo's Archive": { sourceId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis (Kullervo's Archive, Duviri)" },
    "Ergo Glast Merchandise": { sourceId: "data:vendor/relay/ergo-glast", locationLabel: "Ergo Glast (Perrin Sequence, Relay)" },
    Atramentum: { sourceId: "data:vendor/relay/aspirant-zorba", locationLabel: "Aspirant Zorba (Operation: Atramentum, Relays)" },
    "Unearth Citrine": { sourceId: "data:vendor/deimos/otak", locationLabel: "Otak (Unearth Citrine, Necralisk, Deimos)" },
    Otak: { sourceId: "data:vendor/deimos/otak", standingCurrency: "currency:standing/entrati", locationLabel: "Otak (Necralisk, Deimos)" },
    Son: { sourceId: "data:vendor/deimos/son", standingCurrency: "currency:standing/entrati", locationLabel: "Son (Necralisk, Deimos)" },
    Daughter: { sourceId: "data:vendor/deimos/daughter", standingCurrency: "currency:standing/entrati", locationLabel: "Daughter (Necralisk, Deimos)" },
    "Nights of Naberus": { sourceId: "data:vendor/deimos/daughter", locationLabel: "Daughter (Nights of Naberus, Necralisk, Deimos)" },
    Father: { sourceId: "data:vendor/deimos/father", standingCurrency: "currency:standing/entrati", locationLabel: "Father (Necralisk, Deimos)" },
    Grandmother: { sourceId: "data:vendor/deimos/grandmother", standingCurrency: "currency:standing/entrati", locationLabel: "Grandmother (Necralisk, Deimos)" },
    "Fisher Hai-Luk": { sourceId: "data:vendor/cetus/hai-luk", standingCurrency: "currency:standing/ostron", locationLabel: "Fisher Hai-Luk (Cetus, Earth)" },
    "Old Man Suumbaat": { sourceId: "data:vendor/cetus/suumbaat", standingCurrency: "currency:standing/ostron", locationLabel: "Old Man Suumbaat (Cetus, Earth)" },
    "Master Teasonai": { sourceId: "data:vendor/cetus/teasonai", standingCurrency: "currency:standing/ostron", locationLabel: "Master Teasonai (Cetus, Earth)" },
    "Dog Days": { sourceId: "data:vendor/cetus/nakak/dog-days", locationLabel: "Nakak (Dog Days Beach Toys, Cetus)" },
    "Koumei's Shrine": { sourceId: "data:vendor/cetus/koumei-shrine", locationLabel: "Koumei's Shrine (Cetus, Earth)" },
    Hok: { sourceId: "data:vendor/syndicate/ostron", vendorId: "data:vendor/cetus/hok", standingCurrency: "currency:standing/ostron", locationLabel: "Hok (Cetus, Earth)" },
    "The Business": { sourceId: "data:vendor/fortuna/business", standingCurrency: "currency:standing/solaris-united", locationLabel: "The Business (Fortuna, Venus)" },
    Smokefinger: { sourceId: "data:vendor/fortuna/smokefinger", standingCurrency: "currency:standing/solaris-united", locationLabel: "Smokefinger (Fortuna, Venus)" },
    "Rude Zuud": { sourceId: "data:vendor/syndicate/solaris-united", vendorId: "data:vendor/fortuna/rude-zuud", standingCurrency: "currency:standing/solaris-united", locationLabel: "Rude Zuud (Fortuna, Venus)" },
    Legs: { sourceId: "data:vendor/syndicate/solaris-united", vendorId: "data:vendor/fortuna/legs", standingCurrency: "currency:standing/solaris-united", locationLabel: "Legs (Fortuna, Venus)" },
    Ticker: { sourceId: "data:vendor/fortuna/ticker", standingCurrency: "currency:standing/solaris-united", locationLabel: "Ticker (Fortuna, Venus)" },
    "Star Days": { sourceId: "data:vendor/fortuna/ticker", locationLabel: "Ticker (Star Days, Fortuna, Venus)" },
    Hombask: { sourceId: "data:vendor/syndicate/the-holdfasts", standingCurrency: "currency:standing/the-holdfasts", locationLabel: "Hombask (Chrysalith, Zariman)" },
    Cavalero: { sourceId: "data:vendor/syndicate/the-holdfasts", vendorId: "data:vendor/zariman/cavalero", standingCurrency: "currency:standing/the-holdfasts", locationLabel: "Cavalero (Chrysalith, Zariman)" },
    "Archimedean Yonta": { sourceId: "data:vendor/zariman/yonta", standingCurrency: "currency:standing/the-holdfasts", locationLabel: "Archimedean Yonta (Chrysalith, Zariman)" },
    "Archimedean Supplies": { sourceId: "data:vendor/zariman/yonta", locationLabel: "Archimedean Yonta (Chrysalith, Zariman)" },
    "Bird 3": { sourceId: "data:vendor/sanctum/cavia", standingCurrency: "currency:standing/cavia", locationLabel: "Bird 3 (Sanctum Anatomica, Deimos)" },
    "Research Dante": { sourceId: "data:vendor/sanctum/loid", locationLabel: "Loid (Research Dante, Sanctum Anatomica)" },
    "Release Vestigial Motes": { sourceId: "data:vendor/earth/ordis/vestigial-motes", locationLabel: "Ordis (Vestigial Motes, Drifter's Camp)" },
    Palladino: { sourceId: "data:vendor/iron-wake/palladino", locationLabel: "Palladino (Iron Wake, Earth)" },
    Roathe: { sourceId: "data:vendor/roathe/la-cathedrale", locationLabel: "Roathe (La Cathédrale, Dark Refractory)" },
    "Chief Neressh": { sourceId: "data:vendor/tau/chief-neressh", standingCurrency: "currency:standing/cleaving-glaive", locationLabel: "Chief Neressh (Tau)" },
    Amir: { sourceId: "data:vendor/syndicate/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Amir (The Hex, Höllvania)" },
    Aoi: { sourceId: "data:vendor/syndicate/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Aoi (The Hex, Höllvania)" },
    Eleanor: { sourceId: "data:vendor/syndicate/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Eleanor (The Hex, Höllvania)" },
    Quincy: { sourceId: "data:vendor/syndicate/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Quincy (The Hex, Höllvania)" },
    Velimir: { sourceId: "data:vendor/hollvania/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Velimir (Höllvania Central Mall)" },
    Minerva: { sourceId: "data:vendor/hollvania/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Minerva (Höllvania Central Mall)" },
    Flare: { sourceId: "data:vendor/hollvania/flare", locationLabel: "Flare (Höllvania Central Mall)" },
    Kaya: { sourceId: "data:vendor/hollvania/peely-pak", locationLabel: "Kaya (Höllvania Central Mall)" },
    Nightwave: { sourceId: "data:nightwave/cred-offerings", locationLabel: "Nightwave Cred Offerings" },
    Nightcap: { sourceId: "data:vendor/fortuna/nightcap", locationLabel: "Nightcap (Fortuna Airlock)" },
    "Arbiters of Hexis": { sourceId: "data:vendor/syndicate/arbiters-of-hexis", standingCurrency: "currency:standing/arbiters-of-hexis", locationLabel: "Arbiters of Hexis (Relay)" },
    "Cephalon Suda": { sourceId: "data:vendor/syndicate/cephalon-suda", standingCurrency: "currency:standing/cephalon-suda", locationLabel: "Cephalon Suda (Relay)" },
    "New Loka": { sourceId: "data:vendor/syndicate/new-loka", standingCurrency: "currency:standing/new-loka", locationLabel: "New Loka (Relay)" },
    "The Perrin Sequence": { sourceId: "data:vendor/syndicate/the-perrin-sequence", standingCurrency: "currency:standing/the-perrin-sequence", locationLabel: "The Perrin Sequence (Relay)" },
    "Red Veil": { sourceId: "data:vendor/syndicate/red-veil", standingCurrency: "currency:standing/red-veil", locationLabel: "Red Veil (Relay)" },
    "Steel Meridian": { sourceId: "data:vendor/syndicate/steel-meridian", standingCurrency: "currency:standing/steel-meridian", locationLabel: "Steel Meridian (Relay)" },
    Conclave: { sourceId: "data:vendor/syndicate/conclave", standingCurrency: "currency:standing/conclave", locationLabel: "Teshin (Conclave, Relay)" },
    Necraloid: { sourceId: "data:vendor/syndicate/necraloid", standingCurrency: "currency:standing/necraloid", locationLabel: "Loid (Necraloid, Necralisk)" },
    "The Quills": { sourceId: "data:vendor/syndicate/the-quills", standingCurrency: "currency:standing/the-quills", locationLabel: "Quill Onkko (The Quills, Cetus)" },
    "Vox Solaris": { sourceId: "data:vendor/syndicate/vox-solaris", standingCurrency: "currency:standing/vox-solaris", locationLabel: "Little Duck (Vox Solaris, Fortuna)" },
    Ventkids: { sourceId: "data:vendor/syndicate/ventkids", standingCurrency: "currency:standing/ventkids", locationLabel: "Roky (Ventkids, Fortuna)" },
    "Kahl's Garrison": { sourceId: "data:vendor/syndicate/kahls-garrison", standingCurrency: "currency:standing/kahls-garrison", locationLabel: "Chipper (Kahl's Garrison, Drifter's Camp)" },
    "Operational Supply": { sourceId: "data:vendor/syndicate/operational-supply", standingCurrency: "currency:standing/operational-supply", locationLabel: "Nakak (Operational Supply, Cetus)" },
};

type CatalogNameLookup = { itemsByName: Map<string, string[]>; modsByName: Map<string, string[]> };

function buildCatalogNameLookup(
    catalogById: Readonly<Record<string, unknown>>,
    exportRecipesRaw?: Record<string, unknown>,
): CatalogNameLookup {
    const itemsByName = new Map<string, string[]>();
    const modsByName = new Map<string, string[]>();
    const addKey = (map: Map<string, string[]>, rawKey: string, id: string) => {
        const key = normLabelKey(rawKey);
        if (!key) return;
        const arr = map.get(key) ?? [];
        if (!arr.includes(id)) arr.push(id);
        map.set(key, arr);
    };

    for (const [id, raw] of Object.entries(catalogById)) {
        const rec = raw as { displayName?: string | null; categories?: readonly string[] } | undefined;
        const name = rec?.displayName?.trim();
        // NPC names are source identities, never a candidate for a vendor's reward or currency.
        if (!name || rec?.categories?.includes("Enemy")) continue;
        const targetMap = id.startsWith("mods:") ? modsByName : id.startsWith("items:") ? itemsByName : null;
        if (!targetMap) continue;
        addKey(targetMap, name, id);
        // Also index Intact Void/Requiem Relic by "<Era> <Code> Relic"
        if (id.startsWith("items:/Lotus/Types/Game/Projections/") && /\bIntact$/i.test(name)) {
            addKey(itemsByName, name.replace(/\s+Intact$/i, " Relic"), id);
            addKey(itemsByName, name.replace(/\s+Intact$/i, ""), id);
        }
    }

    // Index Warframe & Weapon component blueprints from ExportRecipes.json (e.g. "Ash Neuroptics Blueprint",
    // "Vauban Chassis Blueprint", "Harrow Chassis Blueprint", "Sagek Prime Barrel Blueprint") whose
    // FULL_CATALOG displayName is generic ("Neuroptics", "Barrel Blueprint", etc.).
    if (exportRecipesRaw) {
        const bpByResultPath = new Map<string, string>();
        for (const [bpPath, rawRec] of Object.entries(exportRecipesRaw)) {
            const rec = rawRec as { resultType?: string } | undefined;
            if (typeof rec?.resultType === "string") {
                bpByResultPath.set(rec.resultType, bpPath);
            }
        }
        const isGenericBpDisplay = (disp: string | null | undefined): boolean => {
            const d = (disp ?? "").trim();
            return (
                !d
                || /^(?:Blueprint|(?:Helmet|Neuroptics|Chassis|Systems|Barrel|Receiver|Stock|Blade|Handle|Hilt|Gauntlet|String|Limb|Grip|Link|Disc|Head|Guard|Pouch|Stars|Motor|Ornament|Chain|Boot|Band|Buckle)(?:\s+Blueprint)?)$/i.test(d)
            );
        };
        for (const [bpPath, rawRec] of Object.entries(exportRecipesRaw)) {
            const rec = rawRec as {
                resultType?: string;
                ingredients?: Array<{ ItemType?: string }>;
            } | undefined;
            if (!rec?.resultType) continue;
            const resultRec = catalogById[`items:${rec.resultType}`] as { displayName?: string | null } | undefined;
            const parentName = resultRec?.displayName?.trim();
            if (!parentName) continue;
            const bpId = `items:${bpPath}`;
            const bpRec = catalogById[bpId] as { displayName?: string | null } | undefined;
            if (bpRec && isGenericBpDisplay(bpRec.displayName)) {
                addKey(itemsByName, `${parentName} Blueprint`, bpId);
            }
            const bpStem = bpPath.split("/").pop()?.replace(/Blueprint$/i, "").toLowerCase() ?? "";
            for (const ing of rec.ingredients ?? []) {
                if (typeof ing?.ItemType !== "string") continue;
                const ingPath = ing.ItemType;
                const ingId = `items:${ingPath}`;
                const ingRec = catalogById[ingId] as { displayName?: string | null } | undefined;
                const ingDisplay = ingRec?.displayName?.trim() ?? "";
                const subBpPath = bpByResultPath.get(ingPath);
                const subBpId = subBpPath ? `items:${subBpPath}` : null;
                const targetPartId = subBpId && catalogById[subBpId] ? subBpId : catalogById[ingId] ? ingId : null;
                if (!targetPartId) continue;
                const targetPartRec = catalogById[targetPartId] as { displayName?: string | null } | undefined;
                if (!isGenericBpDisplay(targetPartRec?.displayName)) continue;
                // Avoid cross-Warframe recipe ingredients (e.g. Chroma requiring Volt/Ember/Frost/Saryn parts)
                const partBase = targetPartId.split("/").pop()?.replace(/(?:Helmet|Chassis|Systems)(?:Blueprint|Component)?$/i, "").toLowerCase() ?? "";
                if (
                    targetPartId.includes("/WarframeRecipes/")
                    && bpStem.length >= 3
                    && partBase.length >= 3
                    && partBase !== bpStem
                    && !bpStem.startsWith(partBase)
                    && !partBase.startsWith(bpStem)
                ) {
                    continue;
                }

                if (/Helmet(?:Component|Blueprint)?$/i.test(ingPath)) {
                    addKey(itemsByName, `${parentName} Neuroptics Blueprint`, targetPartId);
                    addKey(itemsByName, `${parentName} Helmet Blueprint`, targetPartId);
                } else if (/Chassis(?:Component|Blueprint)?$/i.test(ingPath)) {
                    addKey(itemsByName, `${parentName} Chassis Blueprint`, targetPartId);
                } else if (/Systems(?:Component|Blueprint)?$/i.test(ingPath)) {
                    addKey(itemsByName, `${parentName} Systems Blueprint`, targetPartId);
                } else if (ingDisplay && !ingDisplay.toLowerCase().startsWith(parentName.toLowerCase())) {
                    addKey(itemsByName, `${parentName} ${ingDisplay}`, targetPartId);
                    if (!ingDisplay.toLowerCase().endsWith("blueprint") && targetPartId.endsWith("Blueprint")) {
                        addKey(itemsByName, `${parentName} ${ingDisplay} Blueprint`, targetPartId);
                    }
                }
            }
        }
    }

    for (const arr of itemsByName.values()) arr.sort();
    for (const arr of modsByName.values()) arr.sort();
    return { itemsByName, modsByName };
}

function resolveAllCatalogIdsByLabel(
    rawLabel: string,
    lookup: { itemsByName: Map<string, string[]>; modsByName: Map<string, string[]> },
    catalogById: Readonly<Record<string, unknown>>,
    exportRecipesRaw: Record<string, unknown>,
    preferredNamespace?: "mods" | "items",
): string[] {
    const clean = rawLabel.replace(/^\d+\s*x\s+/i, "").trim();
    const candidateLabels = [clean];
    const batch = /^(.+) x([1-9]\d*) Blueprint$/i.exec(clean);
    if (batch) {
        const candidates = lookup.itemsByName.get(normLabelKey(`${batch[1]} Blueprint`));
        const matching = candidates?.filter(id => (exportRecipesRaw[id.slice("items:".length)] as { num?: number } | undefined)?.num === Number(batch[2]));
        if (matching?.length === 1) return matching;
    }
    if (/\s*\((?:Left|Right)\)\s*$/i.test(clean)) {
        candidateLabels.push(clean.replace(/\s*\((?:Left|Right)\)\s*$/i, "").trim());
    }

    const pickAll = (ids: string[] | undefined): string[] => {
        if (!ids || ids.length === 0) return [];
        const valid = ids.filter((id) => !isNonPlayableCatalogRecord(id));
        if (valid.length === 0) return [];
        const nonStore = valid.filter((id) => !id.includes("/StoreItems/"));
        return nonStore.length > 0 ? nonStore : valid;
    };
    const redirectCompToBp = (id: string): string => {
        if (!id.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/") || !id.endsWith("Component")) {
            return id;
        }
        const compPath = id.slice("items:".length);
        const bpPath = compPath.replace(/Component$/, "Blueprint");
        const rec = exportRecipesRaw[bpPath] as { resultType?: string } | undefined;
        const bpId = `items:${bpPath}`;
        return rec?.resultType === compPath && catalogById[bpId] ? bpId : id;
    };

    for (const label of candidateLabels) {
        const key = normLabelKey(label);
        if (preferredNamespace === "mods") {
            const m = pickAll(lookup.modsByName.get(key));
            if (m.length > 0) return m;
            const it = pickAll(lookup.itemsByName.get(key)).map(redirectCompToBp);
            if (it.length > 0) return [...new Set(it)];
        } else if (preferredNamespace === "items") {
            const it = pickAll(lookup.itemsByName.get(key)).map(redirectCompToBp);
            if (it.length > 0) return [...new Set(it)];
            const m = pickAll(lookup.modsByName.get(key));
            if (m.length > 0) return m;
        } else {
            const it = pickAll(lookup.itemsByName.get(key)).map(redirectCompToBp);
            if (it.length > 0) return [...new Set(it)];
            const m = pickAll(lookup.modsByName.get(key));
            if (m.length > 0) return m;
        }
        if (label.endsWith(" Blueprint")) {
            const baseKey = normLabelKey(label.slice(0, -" Blueprint".length));
            const baseHits = pickAll(lookup.itemsByName.get(baseKey))
                .map((id) => `${id}Blueprint`)
                .filter((cand) => Boolean(catalogById[cand]));
            if (baseHits.length > 0) return [...new Set(baseHits)];
        }
    }
    return [];
}


function parsePrimaryVendorCostSpec(
    rawCost: unknown,
    defaultCurrency: string | readonly string[] | undefined,
    standingCurrency: string | undefined,
    vendorName: string,
    itemName: string,
    lookup: { itemsByName: Map<string, string[]>; modsByName: Map<string, string[]> },
    catalogById: Readonly<Record<string, unknown>>,
    exportRecipesRaw: Record<string, unknown>,
): { costs: Array<{ currencyId: string; amount: number }>; costsDisposition: AcquisitionRoute["costsDisposition"]; aliasObserved: boolean } {
    const costs: Array<{ currencyId: string; amount: number }> = [];
    let incomplete = false;
    let priced = false;
    let aliasObserved = false;
    const pushLine = (label: string, amount: unknown) => {
        if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0) {
            incomplete = true;
            return;
        }
        priced = true;
        if (amount === 0) return;
        const scopedAlias = wikiVendorCostAlias(vendorName, itemName, label);
        if (scopedAlias && catalogById[scopedAlias]) {
            costs.push({ currencyId: scopedAlias, amount });
            aliasObserved = true;
            return;
        }
        const lower = label.toLowerCase().trim();
        if (lower.includes("standing")) {
            costs.push({ currencyId: standingCurrency ?? `currency:standing/${slugTokenLocal(vendorName)}`, amount });
            return;
        }
        if (lower.includes("credit")) {
            costs.push({ currencyId: "currency:credits", amount });
            return;
        }
        if (lower.includes("platinum")) {
            costs.push({ currencyId: "currency:platinum", amount });
            return;
        }
        if (lower.includes("ducat")) {
            costs.push({ currencyId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", amount });
            return;
        }
        if (lower === "steel essence") {
            costs.push({ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount });
            return;
        }
        if (lower === "nakak pearl" || lower === "nakak pearls") {
            costs.push({ currencyId: "items:/Lotus/Types/Items/MiscItems/WaterFightBucks", amount });
            return;
        }
        if (lower.includes("nora") && lower.includes("cred")) {
            costs.push({ currencyId: "currency:nightwave-cred", amount });
            return;
        }
        if (lower === "regal aya") {
            costs.push({ currencyId: "currency:regal-aya", amount });
            return;
        }
        const explicitCostAliases: Readonly<Record<string, string>> = {
            "nano spore": "items:/Lotus/Types/Items/MiscItems/Nanospores",
            "nano spores": "items:/Lotus/Types/Items/MiscItems/Nanospores",
            "nav coordinate": "items:/Lotus/Types/Items/MiscItems/NavCode",
            "nav coordinates": "items:/Lotus/Types/Items/MiscItems/NavCode",
            salvage: "items:/Lotus/Types/Items/MiscItems/Salvage",
            "river sliver": "items:/Lotus/Types/Items/MiscItems/RivenFragment",
            "riven sliver": "items:/Lotus/Types/Items/MiscItems/RivenFragment",
            "familial debt bond": "items:/Lotus/Types/Items/Solaris/DebtTokenE",
            "stormer horrasque tag": "items:/Lotus/Types/Items/Solaris/AnimalTagHorrasqueRare",
            "stock (kahl)": "items:/Lotus/Types/Items/MiscItems/KahlCreds",
        };
        const aliasedItem = explicitCostAliases[lower];
        if (aliasedItem && catalogById[aliasedItem]) {
            costs.push({ currencyId: aliasedItem, amount });
            return;
        }
        const candidates = resolveAllCatalogIdsByLabel(label, lookup, catalogById, exportRecipesRaw, "items");
        if (candidates.length === 1 && candidates[0]!.startsWith("items:")) {
            costs.push({ currencyId: candidates[0]!, amount });
        } else {
            incomplete = true;
        }
    };

    if (typeof rawCost === "number") {
        if (typeof defaultCurrency === "string" && defaultCurrency.trim()) {
            pushLine(defaultCurrency, rawCost);
        } else {
            priced = true;
            incomplete = true;
        }
    } else if (rawCost && typeof rawCost === "object" && !Array.isArray(rawCost)) {
        for (const [label, amt] of Object.entries(rawCost)) pushLine(label, amt);
    }
    return { costs, aliasObserved, costsDisposition: !priced ? "unknown"
        : incomplete ? costs.length ? "partially-known" : "unknown" : costs.length ? "known" : "none" };
}

let cachedPrimaryCorpus: OnlineAcquisitionCorpus | undefined;

function loadPrimaryCorpusSafe() {
    if (cachedPrimaryCorpus) return cachedPrimaryCorpus;
    if (!fs.existsSync(path.join(PRIMARY_CORPUS_DIR, "corpus-manifest.v1.json"))) return null;
    return cachedPrimaryCorpus = loadOnlineAcquisitionCorpus(PRIMARY_CORPUS_DIR);
}

/** Complete existing routes in place from the pinned storefronts and game export. */
export function enrichPrimaryVendorAndBaroRouteCosts(
    routes: AcquisitionRoute[],
    catalogById: Readonly<Record<string, unknown>>,
    exportRecipesRaw: Record<string, unknown>,
    protectedItemIds: ReadonlySet<string>,
): void {
    const corpus = loadPrimaryCorpusSafe();
    if (!corpus) return;
    attachConclaveMatchEvidence(routes, corpus);
    const lookup = buildCatalogNameLookup(catalogById, exportRecipesRaw);
    const exportSyndicatesRaw = readJsonGzIfExists<Record<string, unknown>>("external/warframe-public-export-plus/raw/ExportSyndicates.json") ?? {};
    reconcileOperationalSupplyExport(routes, exportSyndicatesRaw, corpus, protectedItemIds);
    reconcilePrimaryShopOffers(routes, readPrimaryShopOffers(catalogById, lookup, exportRecipesRaw, exportSyndicatesRaw, protectedItemIds));

    // Pin exact Clan Dojo lab attribution from Module:Research/data + Module:Blueprints/data for generic data:dojo/research rows.
    const dojoLabSources: Readonly<Record<string, readonly [sourceId: string, label: string]>> = {
        tenno: ["data:clan/tenno-lab", "Tenno Lab, Clan Dojo"],
        chem: ["data:dojo/chem-lab", "Chem Lab, Clan Dojo"],
        chemical: ["data:dojo/chem-lab", "Chem Lab, Clan Dojo"],
        grineer: ["data:dojo/chem-lab", "Chem Lab, Clan Dojo"],
        bio: ["data:dojo/bio-lab", "Bio Lab, Clan Dojo"],
        infested: ["data:dojo/bio-lab", "Bio Lab, Clan Dojo"],
        energy: ["data:dojo/energy-lab", "Energy Lab, Clan Dojo"],
        corpus: ["data:dojo/energy-lab", "Energy Lab, Clan Dojo"],
        orokin: ["data:dojo/orokin-lab", "Orokin Lab, Clan Dojo"],
        ventkids: ["data:dojo/bash-lab", "Ventkids' Bash Lab, Clan Dojo"],
        "ventkids' bash": ["data:dojo/bash-lab", "Ventkids' Bash Lab, Clan Dojo"],
        "ventkids' bash lab": ["data:dojo/bash-lab", "Ventkids' Bash Lab, Clan Dojo"],
        "bash lab": ["data:dojo/bash-lab", "Ventkids' Bash Lab, Clan Dojo"],
        bash: ["data:dojo/bash-lab", "Ventkids' Bash Lab, Clan Dojo"],
        "dagath's hollow": ["data:dojo/dagaths-hollow", "Dagath's Hollow, Clan Dojo"],
    };
    const dojoResearchMod = corpus.getLuaModule("warframe_wiki", "Module:Research/data");
    const dojoBlueprintsMod = corpus.getLuaModule("warframe_wiki", "Module:Blueprints/data");
    type DojoOffer = { sourceId: string; locationLabel: string; cost: number; key: string; costFromBlueprint: boolean; gearPrice?: SourceEvidence };
    const dojoLabByBlueprint = new Map<string, DojoOffer | null>();
    if (dojoResearchMod?.resolvedTitle === "Module:Research/data" && dojoResearchMod.permanentUrl && dojoResearchMod.revid && dojoResearchMod.sha256
        && dojoBlueprintsMod?.resolvedTitle === "Module:Blueprints/data" && dojoBlueprintsMod.permanentUrl && dojoBlueprintsMod.revid && dojoBlueprintsMod.sha256) {
        const resData = corpus.getParsedLuaModule<{ Research?: Record<string, { Lab?: string; ReplicationCost?: number }> }>("warframe_wiki", "Module:Research/data");
        const resourceTitle = "Module:Resources/data";
        const resourcePage = corpus.getLuaModule("warframe_wiki", resourceTitle);
        const resources = resourcePage?.resolvedTitle === resourceTitle && resourcePage.revid && resourcePage.sha256 && resourcePage.permanentUrl
            ? corpus.getParsedLuaModule<{ Resources?: Record<string, { InternalName?: string; Type?: string }> }>("warframe_wiki", resourceTitle)?.Resources
            : undefined;
        const gearByResult = new Map<string, string | null>();
        for (const [key, row] of Object.entries(resources ?? {})) {
            if (row.Type === "Gear" && row.InternalName) gearByResult.set(row.InternalName, gearByResult.has(row.InternalName) ? null : key);
        }
        type BpEntry = { Name?: string; InternalName?: string; BPCost?: number };
        const bpData = corpus.getParsedLuaModule<{ Blueprints?: Record<string, BpEntry>; Suits?: Record<string, BpEntry> }>("warframe_wiki", "Module:Blueprints/data");
        for (const [key, row] of Object.entries(resData?.Research ?? {})) {
            const labSpec = row?.Lab ? dojoLabSources[row.Lab.trim().toLowerCase()] : undefined;
            if (!labSpec) continue;
            const label = key.endsWith(" Blueprint") ? key : `${key} Blueprint`;
            const entries = [bpData?.Blueprints?.[key], bpData?.Suits?.[key]].filter((bp): bp is BpEntry => bp?.Name === label);
            if (entries.length > 1) continue;
            const bp = entries[0];
            const amount = row.ReplicationCost ?? bp?.BPCost;
            if (amount == null || !Number.isSafeInteger(amount) || amount < 0 || (bp?.BPCost !== undefined && bp.BPCost !== amount)) continue;
            const ids = bp?.InternalName
                ? (catalogById[`items:${bp.InternalName}`] ? [`items:${bp.InternalName}`] : [])
                : resolveAllCatalogIdsByLabel(label, lookup, catalogById, exportRecipesRaw, "items");
            if (ids.length !== 1 || ids[0]!.endsWith("Component")) continue;
            dojoLabByBlueprint.set(ids[0]!, dojoLabByBlueprint.has(ids[0]!) ? null : {
                sourceId: labSpec[0], locationLabel: labSpec[1], cost: amount, key, costFromBlueprint: row.ReplicationCost === undefined,
            });
        }
        for (const route of routes) {
            if (route.sourceKind !== "clan" || dojoLabByBlueprint.has(route.rewardItemId)) continue;
            const recipe = exportRecipesRaw[route.rewardItemId.slice("items:".length)] as { resultType?: string; excludeFromMarket?: boolean } | undefined;
            const key = recipe?.excludeFromMarket && recipe.resultType ? gearByResult.get(recipe.resultType) : undefined;
            const lab = key && resData?.Research?.[key]?.Lab;
            const labSpec = lab ? dojoLabSources[normLabelKey(lab)] : undefined;
            if (!key || !labSpec || labSpec[0] !== route.sourceId) continue;
            const title = key.endsWith(" Dragon Key") && labSpec[0] === "data:dojo/orokin-lab" ? "Dragon Key" : key;
            const page = corpus.getPageObservation("warframe_wiki", title);
            const section = page?.fullAcquisitionSections.find(s => s.headingPath === "Acquisition");
            const line = section?.wikitext.match(/^\|blueprint\s*=\s*([\d,]+)\s*$/m);
            const amount = Number(line?.[1]?.replaceAll(",", ""));
            if (page?.resolvedTitle !== title || !page.permanentUrl || !page.revid || !page.sha256 || !section || !line
                || !Number.isSafeInteger(amount) || amount <= 0) continue;
            dojoLabByBlueprint.set(route.rewardItemId, { sourceId: labSpec[0], locationLabel: labSpec[1], cost: amount, key,
                costFromBlueprint: false, gearPrice: makePinnedWikiEvidence(page.permanentUrl, `revid:${page.revid}`, title, section.locator,
                    line[0], "warframe-wiki", page.retrievedAtUtc) });
        }
    }

    // ExportGear / ExportResources creditsCost lookup (e.g. CameraConsumable Remote Observer = 10 Credits)
    const exportCreditsByPath = new Map<string, { price: number; quantity: number; file: string }>();
    for (const file of ["ExportGear.json", "ExportResources.json", "ExportCustoms.json", "ExportWeapons.json"]) {
        const raw = readJsonGzIfExists<Record<string, { creditsCost?: number; purchaseQuantity?: number; excludeFromMarket?: boolean }>>(
            `external/warframe-public-export-plus/raw/${file}`,
        );
        if (!raw) continue;
        for (const [p, rec] of Object.entries(raw)) {
            if (rec && !rec.excludeFromMarket && Number.isSafeInteger(rec.creditsCost) && rec.creditsCost! > 0
                && Number.isSafeInteger(rec.purchaseQuantity ?? 1) && (rec.purchaseQuantity ?? 1) > 0) {
                exportCreditsByPath.set(p, { price: rec.creditsCost!, quantity: rec.purchaseQuantity ?? 1, file });
            }
        }
    }
    const nightwaveOffers = new Map<string, NightwaveBlueprintOffer | null>();
    for (const offer of readNightwaveBlueprintOffers(corpus.getPageObservation("warframe_wiki", "Nightwave/Offerings"))) {
        const ids = resolveAllCatalogIdsByLabel(offer.label, lookup, catalogById, exportRecipesRaw, "items");
        if (ids.length === 1 && ids[0]!.startsWith("items:")) nightwaveOffers.set(ids[0]!, nightwaveOffers.has(ids[0]!) ? null : offer);
    }

    for (const route of routes) {
        if (protectedItemIds.has(route.rewardItemId)) continue;
        if (route.sourceKind === "clan" && dojoResearchMod?.permanentUrl && dojoResearchMod.revid
            && dojoBlueprintsMod?.permanentUrl && dojoBlueprintsMod.revid && !route.inputs.length) {
            const lab = dojoLabByBlueprint.get(route.rewardItemId);
            const routeCredits = route.costsDisposition === "known" && route.costs.length === 1 && route.costs[0]?.currencyId === "currency:credits"
                ? route.costs[0].amount : route.costsDisposition === "none" && route.costs.length === 0 ? 0 : null;
            const path = route.rewardItemId.slice("items:".length);
            const recipe = exportRecipesRaw[path] as { excludeFromMarket?: boolean; creditsCost?: number; buildPrice?: number } | undefined;
            const milestoneExport = route.evidence.find(e => e.source === "public-export" && e.confidence === "verified"
                && e.recordPath === path && e.dataset === "Warframe Public Export: ExportRecipes.json"
                && e.field === "Exact blueprint result, excludeFromMarket and replication price");
            // ExportRecipes excludes these blueprints from the Market; its generic
            // creditsCost alone did not substantiate a Clan replication price.
            const unpinnedGearBuildPrice = lab?.gearPrice && routeCredits !== null && routeCredits === recipe?.creditsCost
                && routeCredits === recipe?.buildPrice
                && route.evidence.length === 1 && route.evidence[0]?.source === "warframe-wiki" && !route.evidence[0].sourceRevision
                && route.evidence[0].sourceUrl === lab.gearPrice.sourceUrl?.split("?oldid=", 1)[0];
            const misattributedPrice = recipe?.excludeFromMarket === true && routeCredits === recipe.creditsCost
                && (milestoneExport || unpinnedGearBuildPrice);
            const unpriced = !route.costs.length && (route.costsDisposition === "unknown"
                || route.costsDisposition === "none" && route.chance.kind === "unknown" && route.quantityMin === null && route.quantityMax === null);
            if (lab && (route.sourceId === "data:dojo/research" || route.sourceId === lab.sourceId
                    || route.sourceId === "data:dojo/tenno-lab" && lab.sourceId === "data:clan/tenno-lab")
                && (!route.context.vendorId || route.context.vendorId === lab.sourceId)
                && (route.availability === "unknown" || route.availability === "available")
                && (route.quantityMin == null || route.quantityMin === 1) && (route.quantityMax == null || route.quantityMax === 1)
                && (route.chance.kind === "unknown" || (route.chance.kind === "known" && route.chance.semantics === "guaranteed" && route.chance.value === 1))
                && (routeCredits === lab.cost || unpriced || misattributedPrice)) {
                const locator = lab.gearPrice ? `Module:Research/data#Research[${lab.key}].Lab` : `Module:Research/data#${lab.key}`;
                const evidence = makePinnedWikiEvidence(dojoResearchMod.permanentUrl, `revid:${dojoResearchMod.revid}`, "Module:Research/data",
                    locator, lab.costFromBlueprint || lab.gearPrice ? `${lab.key} (${lab.locationLabel})` : `${lab.key} (${lab.locationLabel}, ${lab.cost} Credits)`,
                    "warframe-wiki", dojoResearchMod.retrievedAtUtc);
                const price = lab.gearPrice ?? (lab.costFromBlueprint ? makePinnedWikiEvidence(dojoBlueprintsMod.permanentUrl,
                    `revid:${dojoBlueprintsMod.revid}`, "Module:Blueprints/data", `Module:Blueprints/data#${lab.key}`,
                    `${lab.key} Blueprint — BPCost ${lab.cost} Credits`, "warframe-wiki", dojoBlueprintsMod.retrievedAtUtc) : undefined);
                Object.assign(route, { quantityMin: 1, quantityMax: 1, availability: "available",
                    chance: { kind: "known", value: 1, semantics: "guaranteed" },
                    costs: lab.cost ? [{ currencyId: "currency:credits", amount: lab.cost }] : [], costsDisposition: lab.cost ? "known" : "none",
                    context: { ...route.context, vendorId: lab.sourceId, locationLabel: lab.locationLabel },
                    ...(lab.gearPrice && !route.prerequisites.some(p => p.id === PR.CLAN_DOJO)
                        ? { prerequisites: [...route.prerequisites, { kind: "other", id: PR.CLAN_DOJO }] } : {}),
                    evidence: [...route.evidence.filter(e => !unpinnedGearBuildPrice && e.locator !== evidence.locator && (!price || e.locator !== price.locator))
                        .map(e => e === milestoneExport ? { ...e, field: "Exact blueprint result and excludeFromMarket" } : e), evidence, ...(price ? [price] : [])],
                });
            }
        }
        if (route.rewardItemId === MACHETE && route.sourceKind === "market" && route.sourceId === "data:market/platinum"
            && route.availability === "retired" && route.context.isEvent === true && route.context.availabilityWindow === "May 25–June 1, 2017 only"
            && !route.inputs.length && route.costs.length === 1 && route.costs[0]?.currencyId === "currency:platinum" && route.costs[0].amount === 90
            && route.chance.kind === "unknown" && route.quantityMin === null && route.quantityMax === null
            && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
                && e.dataset === "Warframe Wiki: Machete" && e.field === "Market sale limited to May 25–June 1, 2017")) {
            Object.assign(route, { quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" } });
        }
        if (route.sourceId === "data:market/credits" && (route.sourceKind === "market" || route.sourceKind === "vendor")
            && !route.context.isEvent && !route.context.rotation && !route.context.variant && !route.context.availabilityWindow
            && route.availability !== "retired" && route.availability !== "temporarily-unavailable"
            && !route.inputs.length && route.rewardItemId.startsWith("items:")) {
            const recordPath = route.rewardItemId.slice("items:".length);
            const offer = exportCreditsByPath.get(recordPath);
            if (offer && (route.costs.length === 0 && route.costsDisposition === "unknown"
                || route.costs.length === 1 && route.costs[0]?.currencyId === "currency:credits" && route.costs[0]?.amount === offer.price)
                && (route.quantityMin == null || route.quantityMin === offer.quantity)
                && (route.quantityMax == null || route.quantityMax === offer.quantity)
                && (route.chance.kind === "unknown" || route.chance.kind === "known" && route.chance.semantics === "guaranteed" && route.chance.value === 1)) {
                const locator = `${offer.file}#${recordPath}`;
                const evidence: SourceEvidence = { source: "public-export", dataset: `Warframe Public Export: ${offer.file}`,
                    recordPath, locator, field: `creditsCost ${offer.price}; purchase quantity ${offer.quantity}`,
                    authorityLabel: "DE Public Export", confidence: "verified" };
                Object.assign(route, { sourceKind: "market", quantityMin: offer.quantity, quantityMax: offer.quantity,
                    chance: { kind: "known", value: 1, semantics: "guaranteed" }, availability: "available",
                    costs: [{ currencyId: "currency:credits", amount: offer.price }], costsDisposition: "known",
                    evidence: route.evidence.some(e => e.locator === locator) ? route.evidence : [...route.evidence, evidence] });
            }
        }
        if (route.sourceKind === "nightwave" && route.sourceId === "data:nightwave/cred-offerings" && !route.context.isEvent
            && !route.inputs.length && (route.availability === "available" || route.availability === "unknown")) {
            const offer = nightwaveOffers.get(route.rewardItemId);
            if (!offer || (route.quantityMin != null && route.quantityMin !== 1) || (route.quantityMax != null && route.quantityMax !== 1)
                || (route.chance.kind !== "unknown" && !(route.chance.kind === "known" && route.chance.semantics === "guaranteed" && route.chance.value === 1))) continue;
            if (route.costs.length ? route.costs.length !== 1 || route.costs[0]!.currencyId !== "currency:nightwave-cred"
                || route.costs[0]!.amount !== offer.amount : route.costsDisposition !== "unknown") continue;
            const { label, amount, evergreen, ref } = offer;
            const evidence = makePinnedWikiEvidence(ref.url, `revid:${ref.revision}`, "Nightwave/Offerings",
                ref.locator, nightwaveListingField(label, amount, evergreen), "warframe-wiki", ref.retrievedAtUtc);
            Object.assign(route, { quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                costs: [{ currencyId: "currency:nightwave-cred", amount }], costsDisposition: "known", availability: "available",
                context: evergreen ? { ...route.context, stageLabel: "Always available" } : route.context,
                evidence: route.evidence.some(e => e.locator === evidence.locator && e.field === evidence.field) ? route.evidence : [...route.evidence, evidence] });
        }
    }
}

const BARO_MODULE = "Module:Baro/data";
const BARO_SOURCE = "data:baro/void-trader";
const OPERATIONAL_SUPPLY_SOURCE = "data:vendor/syndicate/operational-supply";
const NIGHTCAP_SOURCE = "data:vendor/fortuna/nightcap";
const STOCK_ID = "items:/Lotus/Types/Items/MiscItems/KahlCreds";
const SAGEK_BARREL_PATH = "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeBarrelBlueprint";
const SAGEK_BARREL = `items:${SAGEK_BARREL_PATH}`;
const SAGEK_STOCK_STUB = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeStockBlueprint";
const SNIPETRON_BLUEPRINT_PATH = "/Lotus/Types/Recipes/Weapons/SnipetronBlueprint";

type PrimaryShopOffer = {
    vendor: string;
    prefix: string;
    spec: SupplementRouteSpec;
    matchable: boolean;
    costKey: string;
    alternateSourceId?: string;
    evidenceOnly?: boolean;
};

function* readPrimaryBaroOffers(
    corpus: OnlineAcquisitionCorpus,
    catalogById: Readonly<Record<string, unknown>>,
    lookup: CatalogNameLookup,
    exportRecipesRaw: Record<string, unknown>,
    protectedItemIds: ReadonlySet<string> | undefined,
): Iterable<PrimaryShopOffer> {
    const module = corpus.getLuaModule("warframe_wiki", BARO_MODULE);
    const items = corpus.getParsedLuaModule<{ Items?: Record<string, Record<string, unknown>> }>("warframe_wiki", BARO_MODULE)?.Items;
    if (!items || !module?.revid || !module.sha256 || module.resolvedTitle !== BARO_MODULE
        || module.permanentUrl !== `https://wiki.warframe.com/w/${BARO_MODULE}?oldid=${module.revid}`) return;
    const relay = makePinnedWikiEvidence("https://wiki.warframe.com/w/Baro_Ki'Teer?oldid=2824148", "revid:2824148", "Baro Ki'Teer",
        "Baro Ki'Teer#Lead", "Trades in Tenno Relays every two weeks for 48 hours");

    for (const [rawName, rec] of Object.entries(items).sort(([a], [b]) => a.localeCompare(b))) {
        if (!rec || typeof rec !== "object") continue;
        const mod = typeof rec.Type === "string" && /\b(?:mod|arcane)\b/i.test(rec.Type);
        const itemIds = resolveAllCatalogIdsByLabel(rawName, lookup, catalogById, exportRecipesRaw, mod ? "mods" : undefined);
        if (itemIds.length !== 1) continue;
        const itemId = itemIds[0]!;
        if (protectedItemIds?.has(itemId) || itemId === MACHETE || itemId === MACHETE_BLUEPRINT
            || itemId === "items:/Lotus/Types/Items/SongItems/CrashCourseSongItem" || isRefinedRelic(catalogById, itemId, rawName)) continue;
        const costs: AcquisitionRoute["costs"] = [];
        if (typeof rec.DucatCost === "number" && Number.isSafeInteger(rec.DucatCost) && rec.DucatCost > 0) {
            costs.push({ currencyId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", amount: rec.DucatCost });
        }
        if (typeof rec.CreditCost === "number" && Number.isSafeInteger(rec.CreditCost) && rec.CreditCost > 0) {
            costs.push({ currencyId: "currency:credits", amount: rec.CreditCost });
        }
        if (!costs.length) continue;
        const qty = Number(/^(\d+)\s*x\s+/i.exec(rawName)?.[1] ?? 1);
        yield {
            vendor: "Baro Ki'Teer", prefix: "verified-primary-baro", matchable: true, costKey: formatCostKey(costs),
            spec: {
                alias: rawName.replace(/^\d+\s*x\s+/i, "").trim(), rewardItemId: itemId, sourceId: BARO_SOURCE, sourceKind: "vendor",
                context: { vendorId: BARO_SOURCE, locationLabel: "Baro Ki'Teer (Void Trader, Tenno Relay)",
                    tableId: `wiki-baro/${encodeURIComponent(rawName)}`, availabilityWindow: "Rotating biweekly Void Trader inventory" },
                quantityMin: qty, quantityMax: qty, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none", inputs: [], costsDisposition: "known", costs,
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.HUB_RELAY }],
                availability: "available", repeatability: "event-limited",
                exactListing: true,
                evidence: [makePinnedWikiEvidence(module.permanentUrl, `revid:${module.revid}`, BARO_MODULE, `${BARO_MODULE}#Items[${rawName}]`,
                    `${rawName}, quantity ${qty}; ${costs.map(cost => `${cost.amount} ${cost.currencyId === "currency:credits" ? "Credits" : "Ducats"}`).join(" + ")}`,
                    "warframe-wiki", module.retrievedAtUtc), relay],
            },
        };
    }
}

function reconcileOperationalSupplyExport(
    routes: readonly AcquisitionRoute[], exportSyndicates: Record<string, unknown>, corpus: OnlineAcquisitionCorpus,
    protectedItemIds: ReadonlySet<string>,
): void {
    const vendor = "Operational Supply";
    const page = corpus.getPageObservation("warframe_wiki", vendor);
    const section = page?.fullAcquisitionSections.find(s => s.headingPath === "Offerings");
    if (page?.resolvedTitle !== vendor || !page.permanentUrl || !page.revid || !page.sha256 || !section) return;
    const proofs = new Map<string, { stage: string; row: string } | null>();
    for (const match of section.wikitext.matchAll(/^\{\{SynOfferBox2\|[^|\n]+\|[^|\n]+\|([^|\n]+)\|([\d,]+)\|([\d,]+)\|Rank (\d+): ([^|}\n]+)(?:\|[^}\n]+)?\}\}$/gm)) {
        const [row, label, standing, credits, rank, title] = match;
        const key = JSON.stringify([normLabelKey(label!), Number(standing!.replaceAll(",", "")), Number(credits!.replaceAll(",", "")), Number(rank)]);
        proofs.set(key, proofs.has(key) ? null : { stage: `${vendor}, ${title}`, row });
    }
    const favours = indexExportFavours(exportSyndicates);
    for (const route of routes) {
        if (protectedItemIds.has(route.rewardItemId) || route.sourceKind !== "vendor" || vendorAliasGroupKey(route.sourceId) !== OPERATIONAL_SUPPLY_SOURCE
            || !route.context.isEvent || route.inputs.length || route.costsDisposition !== "known" || route.costs.length !== 2
            || route.quantityMin !== 1 || route.quantityMax !== 1 || route.chance.kind !== "known" || route.chance.semantics !== "guaranteed"
            || route.chance.value !== 1 || (route.availability !== "unknown" && route.availability !== "available")) continue;
        const rankGate = route.prerequisites.find(gate => gate.kind === "syndicate-rank");
        const rank = rankGate ? rankGate.id === SY.OPERATIONAL_SUPPLY ? rankGate.minimum
            : Number(/^syndicate_operational_supply_rank([1-3])$/.exec(rankGate.id)?.[1]) : 0;
        const standing = route.costs.find(cost => cost.currencyId === "currency:standing/operational-supply")?.amount;
        const credits = route.costs.find(cost => cost.currencyId === "currency:credits")?.amount;
        if (rank == null || !Number.isInteger(rank) || standing == null || credits == null) continue;
        const path = route.rewardItemId.slice(route.rewardItemId.indexOf(":") + 1);
        const favour = favours.get(favourKey(OPERATIONAL_SUPPLY_SOURCE, path, rank, standing, credits));
        const proof = proofs.get(JSON.stringify([normLabelKey(route.rewardAlias.value), standing, credits, rank]));
        if (!favour || !proof || (route.context.stageLabel && route.context.stageLabel !== proof.stage)) continue;
        const locator = `${section.locator}[${route.rewardAlias.value}]`;
        const exportProof = makeExportSyndicateEv(favour.storeItem, favour.tag);
        if (!route.evidence.some(e => e.locator === exportProof.locator)) route.evidence.push(exportProof);
        if (!route.evidence.some(e => e.locator === locator)) route.evidence.push(makePinnedWikiEvidence(page.permanentUrl, `revid:${page.revid}`,
            page.resolvedTitle, locator, proof.row, "warframe-wiki", page.retrievedAtUtc));
        route.context = { ...route.context, stageLabel: proof.stage, availabilityWindow: "Operation: Plague Star" };
        route.availability = "available";
        route.repeatability = "event-limited";
    }
}

function vendorAliasGroupKey(sourceId: string): string {
    if (sourceId === "data:vendor/cetus/nakak/operational-supply") return OPERATIONAL_SUPPLY_SOURCE;
    if (sourceId === "data:vendor/baro/void-trader") return BARO_SOURCE;
    if (sourceId === "data:vendor/syndicate/nightcap") return NIGHTCAP_SOURCE;
    return canonicalizeVendorSourceId(sourceId);
}

function isRefinedRelic(catalog: Readonly<Record<string, unknown>>, itemId: string, fallbackLabel: string): boolean {
    return itemId.includes("/Types/Game/Projections/") && /\b(?:Exceptional|Flawless|Radiant)\b/i.test(getCatalogDisplayName(catalog, itemId, fallbackLabel));
}

function primaryVendorRankTitle(vendor: string, rank: number | string | undefined, luaTitle: string | undefined): string | undefined {
    // The Lua Quills ladder repeats Vox Solaris titles; use The Quills#Ranks.
    return vendor === "The Quills" && typeof rank === "number" ? SYNDICATE_RANK_TITLES[SY.THE_QUILLS]?.[rank] : luaTitle;
}

function disagreeingSimarisPrice(exportSyndicatesRaw: Record<string, unknown>, vendor: string, itemName: string, luaPrice: unknown): SourceEvidence | undefined {
    if (vendor !== "Cephalon Simaris" || typeof luaPrice !== "number") return undefined;
    const storePath = itemName === "Orvius Blueprint" ? "/Lotus/StoreItems/Types/Recipes/Weapons/TeshinGlaiveBlueprint"
        : itemName === "Paracesis Sheath" ? "/Lotus/StoreItems/Types/Items/ShipDecos/LisetPropBallasSwordSheath" : undefined;
    if (!storePath) return undefined;
    const library = exportSyndicatesRaw.LibrarySyndicate as { favours?: Array<{ storeItem: string; standingCost: number; creditsCost: number }> } | undefined;
    const row = library?.favours?.find(favour => favour.storeItem === storePath);
    if (!row || !(row.standingCost > 0) || row.creditsCost !== 0 || row.standingCost === luaPrice) return undefined;
    return { source: "public-export", dataset: "Warframe Public Export: ExportSyndicates.json", recordPath: storePath,
        locator: `ExportSyndicates.json#LibrarySyndicate.favours[${storePath}]`, field: `standingCost ${row.standingCost} (disagrees with Lua price ${luaPrice})`,
        authorityLabel: "DE Public Export", confidence: "verified" };
}

type ExportFavour = { tag: string; storeItem: string; standingCost: number; creditsCost: number; requiredLevel: number };

function favourKey(source: string, path: string, rank: number, standing: number, credits: number): string {
    return `${source}|${path.replace(/^\/Lotus\/StoreItems\//, "/Lotus/")}|${rank}|${standing}|${credits}`;
}

function indexExportFavours(exportSyndicates: Record<string, unknown>) {
    const favours = new Map<string, ExportFavour | null>();
    for (const [tag, raw] of Object.entries(exportSyndicates)) {
        const source = exportSyndicateSourceKey(tag);
        if (!source) continue;
        for (const row of (raw as { favours?: Array<Omit<ExportFavour, "tag">> } | undefined)?.favours ?? []) {
            if (typeof row.storeItem !== "string" || !row.storeItem.startsWith("/Lotus/")
                || ![row.requiredLevel, row.standingCost, row.creditsCost].every(value => Number.isSafeInteger(value) && value >= 0)) continue;
            const key = favourKey(source, row.storeItem, row.requiredLevel, row.standingCost, row.creditsCost);
            favours.set(key, favours.has(key) ? null : { ...row, tag });
        }
    }
    return favours;
}

function corroboratingExportFavour(favours: ReadonlyMap<string, ExportFavour | null>, vendors: Readonly<Record<string, WikiVendorTable>>,
    source: string, standingCurrency: string | undefined, itemId: string, costs: AcquisitionRoute["costs"], quantity: number,
    vendor: string, listingIndex: number, rank: number): ExportFavour | undefined {
    const standing = costs.find(cost => cost.currencyId === standingCurrency);
    const credit = costs.find(cost => cost.currencyId === "currency:credits");
    if (costs.length !== Number(!!standing) + Number(!!credit)) return undefined;
    // Named hub vendors pay in their owning faction's Standing. For non-Standing
    // payments, the only eligible export row is an exact match on the named store.
    const path = itemId.slice(itemId.indexOf(":") + 1);
    const owner = standingCurrency?.startsWith("currency:standing/")
        ? `data:vendor/syndicate/${standingCurrency.slice("currency:standing/".length)}` : vendorAliasGroupKey(source);
    const row = favours.get(favourKey(owner, path, rank, standing?.amount ?? 0, credit?.amount ?? 0));
    if (!row) return undefined;
    if (quantity === 1) return row;
    const pack = readExportSyndicatePackQuantity(vendors, `${row.tag}:${row.storeItem}`, row.standingCost, row.creditsCost, row.requiredLevel);
    return pack?.vendorKey === vendor && pack.listingIndex === listingIndex && pack.quantity === quantity ? row : undefined;
}

function* readNewWarSimarisOffers(corpus: OnlineAcquisitionCorpus, favours: readonly Omit<ExportFavour, "tag">[] | undefined,
    catalog: Readonly<Record<string, unknown>>, protectedItems: ReadonlySet<string> | undefined): Iterable<PrimaryShopOffer> {
    for (const [name, path] of [["Nataruk", "/Lotus/Weapons/Tenno/Bows/Omicrus/OmicrusPlayerWep"],
        ["Rumblejack", "/Lotus/Weapons/Operator/Melee/DrifterTazer/DrifterTazerPlayerWep"]] as const) {
        const rewardItemId = `items:${path}`;
        if (!catalog[rewardItemId] || protectedItems?.has(rewardItemId)) continue;
        const storePath = path.replace(/^\/Lotus\//, "/Lotus/StoreItems/");
        if (favours?.filter(row => row.storeItem === storePath && row.standingCost === 100000 && row.creditsCost === 0 && row.requiredLevel === 0).length !== 1) continue;
        const page = corpus.getPageObservation("warframe_wiki", name);
        if (page?.resolvedTitle !== name || page.missing || page.isExternalOrInterwikiRedirect || !page.permanentUrl || !page.revid || !page.sha256) continue;
        const acquisition = page.fullAcquisitionSections.find(section => section.headingPath === "Acquisition");
        const lines = acquisition?.wikitext.split("\n");
        const unlock = lines?.find(line => line.startsWith(`${name} is given upon completion of [[The New War]]`));
        const price = `Additional copies of ${name} can be bought from [[Cephalon Simaris]] for {{sc|100,000}}.`;
        if (!acquisition || !unlock || !lines?.includes(price)) continue;
        const sourceId = "data:vendor/syndicate/cephalon-simaris";
        const costs = [{ currencyId: "currency:standing/cephalon-simaris", amount: 100000 }];
        yield { vendor: "Cephalon Simaris", prefix: "verified-primary-simaris", costKey: formatCostKey(costs), matchable: true,
            spec: { rewardItemId, sourceId, sourceKind: "vendor", alias: name, quantityMin: 1, quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" }, availability: "available",
                context: { vendorId: sourceId, locationLabel: "Cephalon Simaris (Sanctuary, Relay)", stageLabel: "Cephalon Simaris, Complete The New War" },
                inputDisposition: "none", inputs: [], costsDisposition: "known", costs, prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.NEW_WAR }],
                evidence: [makePinnedWikiEvidence(page.permanentUrl, `revid:${page.revid}`, name, acquisition.locator,
                    `${unlock}\n${price}`, "warframe-wiki", page.retrievedAtUtc), makeExportSyndicateEv(storePath, "LibrarySyndicate")],
            },
        };
    }
}

function* readPrimaryWikiVendorOffers(
    corpus: OnlineAcquisitionCorpus,
    catalogById: Readonly<Record<string, unknown>>,
    lookup: CatalogNameLookup,
    exportRecipesRaw: Record<string, unknown>,
    exportSyndicatesRaw: Record<string, unknown>,
    protectedItemIds: ReadonlySet<string> | undefined,
): Iterable<PrimaryShopOffer> {
    const vendorMod = corpus.getLuaModule("warframe_wiki", WIKI_VENDOR_MODULE);
    const vendorParsed = corpus.getParsedLuaModule<{ Vendors?: Record<string, WikiVendorTable> }>("warframe_wiki", WIKI_VENDOR_MODULE)?.Vendors;
    if (!vendorParsed || !vendorMod?.revid || !vendorMod.sha256 || vendorMod.resolvedTitle !== WIKI_VENDOR_MODULE
        || vendorMod.permanentUrl !== `https://wiki.warframe.com/w/${WIKI_VENDOR_MODULE}?oldid=${vendorMod.revid}`) return;

    const vendorUrl = vendorMod.permanentUrl;
    const vendorRev = `revid:${vendorMod.revid}`;
    const modsTitle = "Module:Mods/data";
    const modsModule = corpus.getLuaModule("warframe_wiki", modsTitle);
    const namedMods = modsModule?.resolvedTitle === modsTitle && modsModule.permanentUrl && modsModule.sha256 && modsModule.revid
        ? corpus.getParsedLuaModule<{ Mods?: Record<string, { Name?: string; InternalName?: string; Class?: string }> }>("warframe_wiki", modsTitle)?.Mods : undefined;
    const favoursByIdentity = indexExportFavours(exportSyndicatesRaw);
    const nightwaveProof = new Map<string, NightwaveBlueprintOffer | null>();
    for (const offer of readNightwaveBlueprintOffers(corpus.getPageObservation("warframe_wiki", "Nightwave/Offerings"))) {
        const key = normLabelKey(offer.label);
        nightwaveProof.set(key, nightwaveProof.has(key) ? null : offer);
    }
    const acrithis = corpus.getPageObservation("warframe_wiki", "Acrithis");
    const kuvaProof = readAcrithisKuvaProof(corpus.getPageObservation("warframe_wiki", "Kuva (Resource)"));
    const relayVosforProof = readPinnedWikiLine(corpus, "Vosfor", "Acquisition", line => line.startsWith("*A 200 Vosfor Pack can be purchased from any of the six main")
        && line.includes("'''Rank 5''' for {{sc|30,000}}") && line.endsWith("completed [[Whispers in the Walls]]."));
    const kayaVosforProof = readPinnedWikiLine(corpus, "Vosfor", "Acquisition", line => line === "*A 200 Vosfor Pack can be purchased from [[Kaya]] in [[Höllvania]] for 6 [[Pix Chip]]s");
    const atramentumVosforProof = readPinnedWikiLine(corpus, "Operation: Atramentum", "Rewards", line => line ===
        "{{SynOfferBoxM|Vosfor.png|Vosfor|200 Vosfor|Nightmare Tatters|20}}");
    const atramentumVosforCap = readPinnedWikiLine(corpus, "Operation: Atramentum", "Rewards", line => line ===
        "* {{Resource|Vosfor}} is limited to '''7''' bundles of 200 (total '''1400''') per week.");
    const teshinKuvaProof = readPinnedWikiLine(corpus, "The Steel Path", "Rewards > Steel Essence > Teshin's Steel Path Honors shop - Evergreen Items",
        line => line === "{{OfferingsBox|Kuva.png|Kuva (Resource)|10,000 Kuva|Steel Essence|15|resource=t}}");
    const yontaKuvaProof = readPinnedWikiLine(corpus, "Archimedean Yonta", "Offerings > Archimedean Supplies",
        line => line === "Kuva.png|[[Kuva (Resource)|35,000 x Kuva]]<br />5 {{Resource|Voidplume Pinion}}");
    const uncapped = "Acquisition > Vendor Sources > Uncapped";
    const capped = "Acquisition > Vendor Sources > Capped";
    const arbitrationKuva = readPinnedWikiLine(corpus, "Kuva (Resource)", uncapped, line => line ===
        "*{{kc|10,000}} can be purchased for 25 {{Resource|Vitus Essence}} from the [[Arbitrations]] Vendor in the [[Arbiters of Hexis]] room of any relay.");
    const nightwaveKuva = readPinnedWikiLine(corpus, "Kuva (Resource)", uncapped, line => line ===
        "*{{kc|10,000}} can be purchased from [[Nightwave]] [[Nightwave/Offerings|Offerings]] for {{Nc|50}}.");
    const palladinoKuva = readPinnedWikiLine(corpus, "Riven Sliver", "Usage", line => line ===
        "{{OfferingsBox|Kuva.png|Kuva (Resource)|35,000 Kuva|Riven Sliver|10}}");
    const flareKuva = readPinnedWikiLine(corpus, "Kuva (Resource)", capped, line => line.startsWith(
        "*{{kc|14,000}} can be purchased for 100 {{Resource|Beating Heartstrings}} from [[Flare]]")
        && line.includes("Rank 4 - Hot & Fresh"));
    const nightcapKuva = readPinnedWikiLine(corpus, "Kuva (Resource)", "Patch History", line => line ===
        "***Increased to 14,000 Kuva for 75 Fergolyte (was 7,000 for 75)");
    const snipetronStarDays = readPinnedWikiLine(corpus, "Snipetron", "Acquisition", line => line ===
        "The blueprint is available from [[Ticker]] in [[Fortuna]] during the [[Star Days]] event for 8 {{Resource|Advances Debt-Bond}}s.");
    const orviusProof = readOrviusStandingProof(corpus.getPageObservation("warframe_wiki", "Orvius"));
    const library = exportSyndicatesRaw.LibrarySyndicate as { favours?: readonly Omit<ExportFavour, "tag">[] } | undefined;
    const sheduProof = readSimarisSheduBlueprint(corpus.getPageObservation("warframe_wiki", "Cephalon Simaris"), library?.favours);
    const cetusExport = exportSyndicatesRaw.CetusSyndicate as { favours?: readonly Omit<ExportFavour, "tag">[] } | undefined;
    const hokRank = readHokButchersRevelryRank(corpus.getPageObservation("warframe_wiki", "Butcher's Revelry"), cetusExport?.favours);
    const suumbaatDiscount = readSuumbaatDecorationDiscount(corpus.getPageObservation("warframe_wiki", "Old Man Suumbaat"));
    const zarimanExport = exportSyndicatesRaw.ZarimanSyndicate as { favours?: readonly Omit<ExportFavour, "tag">[] } | undefined;
    const hombaskProof = readHombaskWasteExtractorsProof(corpus.getPageObservation("warframe_wiki", "Hombask"), zarimanExport?.favours);
    const arcaneGate = acrithis?.resolvedTitle === "Acrithis" && acrithis.revid === 2823699
        && acrithis.permanentUrl && acrithis.sha256 && acrithis.fullAcquisitionSections.some(section =>
            section.locator === "Acrithis#Wares" && section.wikitext.split("\n").includes(ACRITHIS_OPPORTUNITY_RULE))
        ? makePinnedWikiEvidence(acrithis.permanentUrl, "revid:2823699", "Acrithis", "Acrithis#Wares", ACRITHIS_OPPORTUNITY_RULE,
            "warframe-wiki", acrithis.retrievedAtUtc) : undefined;
    const airlock = makePinnedWikiEvidence("https://wiki.warframe.com/w/Nightcap?oldid=2825300", "revid:2825300",
        "Nightcap", "Nightcap#Lead", "Fortuna Airlock access requires completion of The New War");

    for (const [vendorName, vendorDef] of Object.entries(vendorParsed).sort(([a], [b]) => a.localeCompare(b))) {
        if (PRIMARY_HISTORICAL_OPERATION_VENDORS[vendorName] || vendorName === "Market") continue;
        const meta = PRIMARY_WIKI_VENDOR_SOURCE_MAP[vendorName];
        if (!meta || !Array.isArray(vendorDef?.Offerings)) continue;
        for (const [index, rawOff] of vendorDef.Offerings.entries()) {
            const listing = readWikiVendorListing(rawOff, vendorDef.Ranks);
            if (!listing) continue;
            const { name: itemName, type: itemType, price: rawCost, quantity: moduleQuantity, prerequisite: rawPrerequisite } = listing;
            const kuvaRow = itemName === "Kuva" && itemType === "Resource";
            const correctedKuva = vendorName === "Acrithis" && kuvaRow && rawCost === 10 && moduleQuantity === 5000
                && listing.timer === 604800 && index === 14 ? kuvaProof : undefined;
            const correctedFlare = vendorName === "Flare" && kuvaRow && index === 20 && rawCost === 110 && moduleQuantity === 6000
                && rawPrerequisite === 5 && listing.timer === 604800 ? flareKuva : undefined;
            const correctedNightcap = vendorName === "Nightcap" && kuvaRow && rawCost === 75 && [7000, 14000].includes(moduleQuantity)
                && rawPrerequisite === 3 ? nightcapKuva : undefined;
            const correctedSnipetron = vendorName === "Star Days" && itemName === "Snipetron Blueprint" && index === 10 && moduleQuantity === 1
                && rawCost && typeof rawCost === "object" && !Array.isArray(rawCost) && Object.keys(rawCost).length === 1
                && "Advances Debt-Bond" in rawCost && rawCost["Advances Debt-Bond"] === 10 ? snipetronStarDays : undefined;
            const qty = correctedKuva ? 10000 : correctedFlare || correctedNightcap ? 14000 : moduleQuantity;
            const prerequisite = correctedFlare ? 4 : rawPrerequisite;
            const selectedRankTitle = primaryVendorRankTitle(vendorName, prerequisite, correctedFlare ? vendorDef.Ranks?.[4] : listing.rankTitle);

            const isSomachord = /somachord/i.test(itemType);
            const pref: "mods" | "items" | undefined = /mod|arcane/i.test(itemType)
                ? "mods"
                : isSomachord
                  ? "items"
                  : undefined;
            const isSheduBlueprint = sheduProof && vendorName === "Cephalon Simaris" && itemName === "Shedu" && itemType === "Blueprint"
                && prerequisite === "Erra (Quest)" && rawCost === 100000;
            const typhoonPath = vendorName === "Conclave" && itemType === "Warframe" && rawCost === 60000 && qty === 1 && prerequisite === 5
                && Object.hasOwn(TYPHOON_WARFRAME_PATHS, itemName) ? TYPHOON_WARFRAME_PATHS[itemName] : undefined;
            const typhoon = typhoonPath && favoursByIdentity.get(favourKey(meta.sourceId, typhoonPath, 5, 60000, 0));
            const mod = pref === "mods" ? namedMods?.[itemName] : undefined;
            const luaModId = mod?.Name === itemName && mod.InternalName?.startsWith("/Lotus/") ? `mods:${mod.InternalName}` : undefined;
            // Riven siblings share descriptions, and the Lua Companion entry incorrectly repeats the Rifle path.
            const modId = luaModId && (mod?.Class !== "Riven" || normLabelKey(getCatalogDisplayName(catalogById, luaModId, "")) === normLabelKey(itemName))
                ? luaModId : undefined;
            // The unused Stock recipe copies the Barrel result in ExportRecipes.
            // The named Roathe slot sells the Barrel recipe, not its sibling.
            const sagekBarrel = vendorName === "Roathe" && itemName === "Sagek Prime Barrel Blueprint" && itemType === "Blueprint"
                && qty === 1 && rawCost === 25 && vendorDef.Currency === "Maphica" && catalogById[SAGEK_BARREL]
                && (exportRecipesRaw[SAGEK_BARREL_PATH] as { resultType?: string } | undefined)?.resultType === SAGEK_BARREL_PATH.replace(/Blueprint$/, "");
            const starDays = correctedSnipetron && (exportRecipesRaw[SNIPETRON_BLUEPRINT_PATH] as { resultType?: string } | undefined)?.resultType === "/Lotus/Weapons/Tenno/Rifle/SniperRifle";
            if (correctedSnipetron && !starDays) continue;
            const itemIds = isSheduBlueprint ? [SHEDU_BLUEPRINT]
                : starDays ? [`items:${SNIPETRON_BLUEPRINT_PATH}`]
                : kuvaRow && catalogById["items:/Lotus/Types/Items/MiscItems/Kuva"] ? ["items:/Lotus/Types/Items/MiscItems/Kuva"]
                : sagekBarrel ? [SAGEK_BARREL]
                : typhoon && catalogById[`items:${typhoonPath}`] ? [`items:${typhoonPath}`]
                : modId && catalogById[modId] ? [modId]
                : isSomachord && itemName.toLowerCase() === "crash course" ? ["items:/Lotus/Types/Items/SongItems/CrashCourseSongItem"]
                : resolveAllCatalogIdsByLabel(itemName, lookup, catalogById, exportRecipesRaw, pref);
            if (itemIds.length !== 1) continue;
            const itemId = itemIds[0]!;
            const correctedHokRank = vendorName === "Hok" && itemId === BUTCHERS_REVELRY && index === 40
                && prerequisite === 3 && rawCost === 20000 && moduleQuantity === 1 ? hokRank : undefined;
            const rankTitle = correctedHokRank ? "Visitor" : selectedRankTitle;
            // Kuva is a bounded resource: inspect the payment and its pinned
            // storefront proof before rejecting unreviewed edits to the certification.
            if (protectedItemIds?.has(itemId) && !kuvaRow && !correctedHokRank && vendorName !== "Exchange Scuttler Husks"
                && vendorName !== "Kullervo's Archive" && vendorName !== "Cephalon Simaris" && vendorName !== "Ventkids") continue;

            const { costs, costsDisposition, aliasObserved } = parsePrimaryVendorCostSpec(
                starDays ? { "Advances Debt-Bond": 8 } : rawCost,
                vendorDef.Currency,
                meta.standingCurrency,
                vendorName,
                itemName,
                lookup,
                catalogById,
                exportRecipesRaw,
            );
            if (correctedFlare && costs.length === 1 && costs[0]?.currencyId === "items:/Lotus/Types/Gameplay/1999Wf/Resources/1999ResourceDefense") costs[0]!.amount = 100;
            if (starDays && (costs.length !== 1 || costs[0]?.currencyId !== "items:/Lotus/Types/Items/Solaris/DebtTokenD" || costs[0].amount !== 8)) continue;
            const gate = wikiVendorGate(vendorName, correctedHokRank ? 2 : prerequisite);
            const stock = wikiVendorStock(vendorName, listing);
            const opportunityNine = vendorName === "Acrithis" && stock?.unmodeledPrerequisite === "Drifter Intrinsics Opportunity Rank 9" ? arcaneGate : undefined;
            const simarisUnlock = vendorName === "Cephalon Simaris" && rawCost === 100000
                ? readSimarisRebuyUnlock(corpus, itemName, itemId, typeof prerequisite === "string" ? prerequisite : undefined) : undefined;
            const unmodeled = !gate && !opportunityNine && !simarisUnlock && (prerequisite || stock?.unmodeledPrerequisite);
            const grandmotherDaily = vendorName === "Grandmother" && listing.timer === 86400 && itemType === "Glyph";
            const grandmotherVariable = vendorName === "Grandmother" && listing.timer === 86400 && itemType === "Decoration"
                && rawCost !== null && typeof rawCost === "object" && Object.keys(rawCost).length === 1
                && "Random Entrati Tokens" in rawCost && rawCost["Random Entrati Tokens"] === 10;
            const variant = typeof prerequisite === "number"
                ? `Rank ${prerequisite}${selectedRankTitle ? `: ${selectedRankTitle}` : ""}`
                : prerequisite || unmodeled ? `Requires: ${prerequisite || unmodeled}` : undefined;
            const tableId = wikiVendorTableId(vendorName, index + 1);
            const price = typeof rawCost === "number" ? `${rawCost} ${vendorDef.Currency ?? ""}`.trim()
                : rawCost && typeof rawCost === "object" && !Array.isArray(rawCost)
                    ? Object.entries(rawCost).map(([currency, amount]) => `${amount} ${currency}`).join(" + ") : undefined;
            const listingEvidence = makePinnedWikiEvidence(vendorUrl, vendorRev, WIKI_VENDOR_MODULE,
                wikiVendorListingLocator(vendorName, index + 1),
                `${itemName} (${itemType}), quantity ${moduleQuantity}${price ? `; ${price}` : ""}${correctedFlare ? `; Rank ${rawPrerequisite}` : variant ? `; ${variant}` : ""}`,
                "warframe-wiki", vendorMod.retrievedAtUtc);
            const evidence = [listingEvidence];
            if (correctedSnipetron) evidence.push(occurrenceWikiEvidence(correctedSnipetron, itemName));
            if (suumbaatDiscount && vendorName === "Old Man Suumbaat" && itemType === "Decoration" && qty === 1 && typeof prerequisite === "number"
                && costs.length === 1 && costs[0]!.currencyId === "currency:standing/ostron") {
                const corrected = suumbaatDecorationPrice(itemId, prerequisite, costs[0]!.amount, cetusExport?.favours);
                if (corrected !== undefined) {
                    costs[0]!.amount = corrected;
                    evidence.push(occurrenceWikiEvidence(suumbaatDiscount, itemName));
                }
            }
            if (correctedHokRank) evidence.push(occurrenceWikiEvidence(correctedHokRank, "Butcher's Revelry"));
            if (isSheduBlueprint) evidence.push(occurrenceWikiEvidence(sheduProof, "Shedu Blueprint"));
            if (opportunityNine) evidence.push(opportunityNine);
            if (simarisUnlock) {
                const { title, ref } = simarisUnlock;
                evidence.push(makePinnedWikiEvidence(ref.url, `revid:${ref.revision}`, title, ref.locator, ref.excerpt!, "warframe-wiki", ref.retrievedAtUtc));
            }
            if (correctedKuva) evidence.push({ source: "official", confidence: "verified", dataset: "Warframe Update 44.1.0",
                sourceUrl: "https://www.warframe.com/en/patch-notes/pc/44-1-0", locator: "Update 44.1.0#Acrithis’ Wares",
                field: "Acrithis’ Wares: Increased to 10,000 Kuva for 10 Pathos Clamps (was 5,000 for 10).", authorityLabel: "DE Official Patch Notes" });
            const nightwave = vendorName === "Nightwave" && qty === 1 && costs.length === 1 && costs[0]?.currencyId === "currency:nightwave-cred"
                ? nightwaveProof.get(normLabelKey(itemName)) : undefined;
            if (nightwave && costs[0]?.amount === nightwave.amount) {
                const { label, amount, evergreen, ref } = nightwave;
                evidence.push(makePinnedWikiEvidence(ref.url, `revid:${ref.revision}`, "Nightwave/Offerings", ref.locator,
                    nightwaveListingField(label, amount, evergreen), "warframe-wiki", ref.retrievedAtUtc));
            }
            if (stock) evidence.push(makePinnedWikiEvidence(wikiVendorStockUrl(stock), `revid:${stock.revision}`,
                stock.title, `${stock.title}#${stock.section}`, stock.window));
            if (stock?.relocation) {
                const pin = stock.relocation;
                evidence.push(makePinnedWikiEvidence(wikiVendorStockUrl(pin), `revid:${pin.revision}`,
                    pin.title, `${pin.title}#${pin.section}`, stock.window));
            }
            if (rankTitle !== listing.rankTitle && vendorName === "The Quills") evidence.push(makePinnedWikiEvidence(
                "https://wiki.warframe.com/w/The_Quills?oldid=2805195", "revid:2805195", "The Quills", "The Quills#Ranks", `Rank ${prerequisite}: ${rankTitle}`));
            if (aliasObserved) {
                const { url, revision, title, locator } = ROATHE_HONORIA_PRICE_SOURCE;
                evidence.push(makePinnedWikiEvidence(url, `revid:${revision}`, title, locator, `${itemName} payment labels`));
            }
            const exportPriceConflict = disagreeingSimarisPrice(exportSyndicatesRaw, vendorName, itemName, rawCost);
            const correctedOrvius = orviusProof && itemId === ORVIUS_RECIPE_ID && gate?.id === PR.WAR_WITHIN
                && exportPriceConflict?.recordPath && exportPriceConflict.field === "standingCost 100000 (disagrees with Lua price 50000)"
                && costs.length === 1 && costs[0]!.currencyId === "currency:standing/cephalon-simaris";
            if (hombaskProof && vendorName === "Hombask" && itemId === HOMBASK_WASTE_EXTRACTORS_ID && index === 71 && moduleQuantity === 1
                && gate?.id === SY.THE_HOLDFASTS && gate.minimum === 2 && costs.length === 1
                && costs[0]!.currencyId === "currency:standing/the-holdfasts" && costs[0]!.amount === 7500) {
                costs[0]!.amount = 5000;
                evidence.push(makePinnedWikiEvidence(hombaskProof.url, `revid:${hombaskProof.revision}`, "Hombask", hombaskProof.locator,
                    hombaskProof.excerpt!, "warframe-wiki", hombaskProof.retrievedAtUtc));
            }
            const conflictingExportPrice = correctedOrvius ? undefined : exportPriceConflict;
            if (correctedOrvius) {
                costs[0]!.amount = 100000;
                evidence.push(makePinnedWikiEvidence(orviusProof.url, `revid:${orviusProof.revision}`, "Orvius", orviusProof.locator,
                    orviusProof.excerpt!, "warframe-wiki", orviusProof.retrievedAtUtc));
            } else if (conflictingExportPrice) evidence.push(conflictingExportPrice);

            const relayVosfor = itemName === "Vosfor" && qty === 200 && rawCost === 30000 && prerequisite === 5
                && !!meta.standingCurrency && Object.hasOwn(RELAY_SYNDICATE_VENDORS, vendorName) ? relayVosforProof : undefined;
            const kayaVosfor = vendorName === "Kaya" && itemName === "Vosfor" && qty === 200 && prerequisite === 5 && costs.length === 1
                && costs[0]?.currencyId === "items:/Lotus/Types/Items/MiscItems/1999ConquestBucks" && costs[0].amount === 6 ? kayaVosforProof : undefined;
            const currentKuva = kuvaRow && costs.length === 1
                ? vendorName === "The Steel Path Honors" && qty === 10000 && costs[0]?.currencyId === "items:/Lotus/Types/Items/MiscItems/SteelEssence"
                    && costs[0].amount === 15 ? teshinKuvaProof
                : vendorName === "Archimedean Supplies" && qty === 35000 && costs[0]?.currencyId === "items:/Lotus/Types/Gameplay/Zariman/Resources/VoidAngelItem"
                    && costs[0].amount === 5 ? yontaKuvaProof
                : vendorName === "Palladino" && qty === 35000 && costs[0]?.currencyId === "items:/Lotus/Types/Items/MiscItems/RivenFragment"
                    && costs[0].amount === 10 ? palladinoKuva
                : vendorName === "Arbitration Honors" && qty === 10000 && costs[0]?.currencyId === "items:/Lotus/Types/Items/MiscItems/Elitium"
                    && costs[0].amount === 25 ? arbitrationKuva
                : vendorName === "Nightwave" && qty === 10000 && costs[0]?.currencyId === "currency:nightwave-cred"
                    && costs[0].amount === 50 ? nightwaveKuva
                : vendorName === "Flare" && costs[0]?.currencyId === "items:/Lotus/Types/Gameplay/1999Wf/Resources/1999ResourceDefense"
                    && costs[0].amount === 100 ? correctedFlare
                : vendorName === "Nightcap" && costs[0]?.currencyId === "items:/Lotus/Types/Items/MiscItems/MushroomFood"
                    && costs[0].amount === 75 ? correctedNightcap : undefined : undefined;
            const atramentumVosfor = vendorName === "Atramentum" && index === 12 && itemName === "Vosfor" && qty === 200
                && costs.length === 1 && costs[0]?.currencyId === "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherEventResource"
                && costs[0].amount === 20 && stock?.availability === "currently-inaccessible"
                && atramentumVosforProof !== undefined && atramentumVosforCap !== undefined;
            if (relayVosfor) evidence.push(occurrenceWikiEvidence(relayVosfor, itemName));
            if (kayaVosfor) evidence.push(occurrenceWikiEvidence(kayaVosfor, itemName));
            if (atramentumVosfor) {
                evidence.push(occurrenceWikiEvidence(atramentumVosforProof, itemName), occurrenceWikiEvidence(atramentumVosforCap, itemName));
            }
            if (currentKuva) evidence.push(occurrenceWikiEvidence(currentKuva, itemName));
            const protectedItem = protectedItemIds?.has(itemId) && !correctedKuva && !currentKuva && !correctedHokRank;
            // Only exact catalog identities; keep independently reconciled routes and source conflicts separate.
            if (itemId === MACHETE || itemId === MACHETE_BLUEPRINT && !simarisUnlock
                || (itemId === KUVA_REWARD_ID && !correctedKuva && !currentKuva)
                || (itemId === "items:/Lotus/Types/Items/MiscItems/DistillPoints" && !relayVosfor && !kayaVosfor && !atramentumVosfor)
                || (itemName === "Paracesis Sheath" && !!conflictingExportPrice)
                || itemId === "items:/Lotus/Weapons/Sentients/Shedu/SheduHeavyWeapon"
                || itemId === "items:/Lotus/Types/StoreItems/SlotItems/PvPLoadoutSlotItem"
                || itemId === "items:/Lotus/Types/StoreItems/SuitCustomizations/ColourPickerTwitchItemA"
                || (itemId.startsWith("items:/Lotus/Upgrades/Focus/") && !itemId.endsWith("LensOstron"))
                || (itemId.includes("/Eidolon/TrophyBlueprints/") && (meta.sourceId.includes("/fortuna/") || meta.sourceId.includes("/solaris")))
                || (itemId.includes("/Solaris/TrophyBlueprints/") && (meta.sourceId.includes("/cetus/") || meta.sourceId.includes("/ostron")))
                || (itemId.startsWith("items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilSteelMeridian") && vendorName === "Conclave")
                || (itemId === "mods:/Lotus/Upgrades/Mods/Rifle/WeaponEventRifleImpactDamageMod" && vendorName === "Aoi")
                // Jade's weapon pages and the Vestigial Motes page show 300 Motes, not Lua's 150.
                || (vendorName === "Release Vestigial Motes" && rawCost === 150
                    && /^items:\/Lotus\/Types\/Recipes\/Weapons\/TnChoir(?:Bow|Kunai|Scythe)Blueprint$/.test(itemId))
                || isRefinedRelic(catalogById, itemId, itemName)) continue;

            let alternateSourceId: string | undefined;
            const exportOffer = !conflictingExportPrice && !unmodeled && (costsDisposition === "known" || costsDisposition === "none")
                ? corroboratingExportFavour(favoursByIdentity, vendorParsed, meta.sourceId, meta.standingCurrency, itemId, costs, qty,
                    vendorName, index + 1, gate?.kind === "syndicate-rank" ? gate.minimum ?? 0 : 0) : undefined;
            if (exportOffer) {
                evidence.push(makeExportSyndicateEv(exportOffer.storeItem, exportOffer.tag));
                if (vendorName === "Conclave" && rankTitle && gate?.kind === "syndicate-rank") alternateSourceId = `data:conclave/${slugTokenLocal(rankTitle)}`;
            }
            const isNightcap = meta.sourceId === NIGHTCAP_SOURCE;
            if (isNightcap) evidence.push(airlock);
            const prerequisites: AcquisitionRoute["prerequisites"] = isNightcap ? [{ kind: "quest", id: PR.NEW_WAR }] : [];
            if (gate) prerequisites.push(gate);
            if (opportunityNine) prerequisites.push({ kind: "other", id: ACRITHIS_ARCANE_UNLOCK });
            if (simarisUnlock) prerequisites.push({ kind: "other", id: simarisUnlock.id });
            if (correctedKuva) prerequisites.push({ kind: "quest", id: PR.DUVIRI_PARADOX });
            if (relayVosfor) prerequisites.push({ kind: "quest", id: PR.WHISPERS_WALL });
            if (grandmotherDaily || grandmotherVariable) prerequisites.push({ kind: "quest", id: PR.HEART_OF_DEIMOS });
            if (atramentumVosfor) prerequisites.push(sourcePrerequisiteGate(PR.HUB_RELAY), sourcePrerequisiteGate(PR.CHAINS_HARROW));
            const kuvaTerms = currentKuva ? KUVA_VENDOR_TERMS[vendorName] : undefined;
            for (const id of kuvaTerms?.access ?? []) prerequisites.push(sourcePrerequisiteGate(id));
            // The per-week purchase cap does not rotate otherwise evergreen stock.
            const weeklyLimit = kuvaTerms?.limit;
            const displayedVariant = weeklyLimit === undefined && !atramentumVosfor ? variant
                : [variant, `Purchase limit: ${weeklyLimit ?? 7} per week`].filter(Boolean).join(" · ");
            const costKey = formatCostKey(costs);
            const matchable = !unmodeled && !conflictingExportPrice && (costsDisposition === "known" || costsDisposition === "none" || grandmotherVariable);
            yield {
                vendor: vendorName, prefix: "verified-primary-vendor", matchable, costKey, alternateSourceId, evidenceOnly: protectedItem || grandmotherVariable,
                spec: {
                    alias: itemName, rewardItemId: itemId, sourceId: meta.sourceId,
                    sourceKind: meta.sourceId === "data:nightwave/cred-offerings" ? "nightwave" : "vendor",
                    context: {
                        tableId, vendorId: meta.vendorId ?? meta.sourceId, locationLabel: meta.locationLabel,
                        stageLabel: nightwave?.evergreen && costs[0]?.amount === nightwave.amount ? "Always available"
                            : vendorName === "Cephalon Simaris" && !unmodeled
                                ? gate && typeof prerequisite === "string" ? `${vendorName}, Complete ${prerequisite}`
                                    : simarisUnlock?.title === "Vitrica" ? `${vendorName}, Defeat the Glassmaker`
                                    : simarisUnlock && simarisUnlock.title !== "Machete" ? `${vendorName}, Unlock through Daily Tribute` : vendorName
                                : wikiVendorSyndicateStage(vendorName, rankTitle),
                        ...(correctedHokRank ? { variant: "Rank 2: Visitor" } : displayedVariant ? { variant: displayedVariant } : {}),
                        ...(grandmotherDaily || grandmotherVariable ? { rotation: "Daily", availabilityWindow: "Daily rotation",
                            ...(grandmotherVariable ? { variant: GRANDMOTHER_RANDOM_PRICE } : {}) } : {}),
                        ...(stock ? { availabilityWindow: stock.window } : currentKuva && vendorName === "Nightwave"
                            ? { availabilityWindow: "Weekly Cred Offerings rotation" } : {}),
                        ...(stock?.repeatability === "event-limited" ? { isEvent: true } : {}),
                    },
                    quantityMin: qty, quantityMax: qty, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                    inputDisposition: "none", inputs: [], costsDisposition: grandmotherVariable ? "partially-known" : conflictingExportPrice ? "unknown" : costsDisposition,
                    costs: conflictingExportPrice ? [] : costs,
                    prerequisitesDisposition: unmodeled ? prerequisites.length ? "partially-known" : "unknown" : prerequisites.length ? "known" : "none",
                    prerequisites, availability: stock?.availability === "currently-inaccessible" ? "temporarily-unavailable" : "available",
                    ...(stock?.repeatability ? { repeatability: stock.repeatability } : weeklyLimit !== undefined ? { repeatability: "weekly" }
                        : grandmotherDaily || grandmotherVariable ? { repeatability: "daily" } : {}),
                    discriminator: `|${costKey}`, exactListing: matchable, evidence,
                },
            };
        }
    }
}

const NAMED_VENDOR_PARENT: Readonly<Record<string, string>> = {
    "data:vendor/deimos/grandmother": "data:vendor/syndicate/entrati",
    "data:vendor/deimos/daughter": "data:vendor/syndicate/entrati", "data:vendor/deimos/son": "data:vendor/syndicate/entrati",
    "data:vendor/deimos/father": "data:vendor/syndicate/entrati", "data:vendor/deimos/otak": "data:vendor/syndicate/entrati",
    "data:vendor/cetus/hai-luk": "data:vendor/syndicate/ostron", "data:vendor/cetus/suumbaat": "data:vendor/syndicate/ostron",
    "data:vendor/cetus/teasonai": "data:vendor/syndicate/ostron", "data:vendor/fortuna/business": "data:vendor/syndicate/solaris-united",
    "data:vendor/fortuna/smokefinger": "data:vendor/syndicate/solaris-united", "data:vendor/fortuna/ticker": "data:vendor/syndicate/solaris-united",
    "data:vendor/sanctum/cavia": "data:vendor/syndicate/cavia",
};

const VENDOR_CADENCE: Readonly<Record<string, string>> = {
    "data:nightwave/cred-offerings": "Nightwave Cred Offerings", "data:vendor/duviri/acrithis": "Weekly Wares",
    "data:vendor/steel-path/teshin": "Steel Path Honors", "data:vendor/relay/ergo-glast": "Ergo Glast four-day rotation",
};

function* readFactionRankOneSigils(corpus: OnlineAcquisitionCorpus, exportSyndicates: Record<string, unknown>,
    catalog: Readonly<Record<string, unknown>>): Iterable<PrimaryShopOffer> {
    const identities = [
        ["Steel Meridian", "SteelMeridianSyndicate", "SteelMeridian", "Steel Meridian Sigil"],
        ["Arbiters of Hexis", "ArbitersSyndicate", "ArbitersOfHexis", "Arbiter Of Hexis Sigil"],
        ["Cephalon Suda", "CephalonSudaSyndicate", "CephalonSuda", "Cephalon Suda Sigil"],
        ["The Perrin Sequence", "PerrinSyndicate", "PerrinSequence", "Perrin Sequence Sigil"],
        ["Red Veil", "RedVeilSyndicate", "RedVeil", "Red Veil Sigil"],
        ["New Loka", "NewLokaSyndicate", "NewLoka", "New Loka Sigil"],
    ] as const;
    for (const [vendor, tag, model, label] of identities) {
        const itemPath = `/Lotus/Upgrades/Skins/Sigils/SyndicateSigil${model}A`;
        const rewardItemId = `items:${itemPath}`;
        const storefront = PRIMARY_WIKI_VENDOR_SOURCE_MAP[vendor];
        const gate = wikiVendorGate(vendor, 1);
        const rank = gate && SYNDICATE_RANK_TITLES[gate.id as keyof typeof SYNDICATE_RANK_TITLES]?.[1];
        if (!catalog[rewardItemId] || !storefront?.standingCurrency || gate?.kind !== "syndicate-rank" || !rank) continue;
        const storePath = itemPath.replace("/Lotus/", "/Lotus/StoreItems/");
        const favours = (exportSyndicates[tag] as { favours?: readonly Omit<ExportFavour, "tag">[] } | undefined)?.favours;
        if (favours?.filter(row => row.storeItem === storePath && row.requiredLevel === 1 && row.standingCost === 1000 && row.creditsCost === 0).length !== 1) continue;
        const proof = readPinnedWikiLine(corpus, vendor, "Offerings", line => line.startsWith("{{SynOfferBox|")
            && line.endsWith(`|Sigils|${label}|1,000|Rank 1: ${rank}}}`));
        if (!proof) continue;
        const costs = [{ currencyId: storefront.standingCurrency, amount: 1000 }];
        const costKey = formatCostKey(costs);
        const stageLabel = `${vendor}, ${rank}`;
        yield { vendor, prefix: "verified-primary-syndicate-sigil", costKey, matchable: true,
            spec: { rewardItemId, sourceId: storefront.sourceId, sourceKind: "vendor", alias: label,
                context: { stageLabel, vendorId: storefront.sourceId, locationLabel: storefront.locationLabel },
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none", inputs: [], costsDisposition: "known", costs,
                prerequisitesDisposition: "known", prerequisites: [gate, sourcePrerequisiteGate(PR.HUB_RELAY)], availability: "available",
                evidence: [occurrenceWikiEvidence(proof, label), makeExportSyndicateEv(storePath, tag)], exactListing: true,
            },
        };
    }
}

function readPrimaryShopOffers(
    catalogById: Readonly<Record<string, unknown>>,
    lookup: CatalogNameLookup,
    exportRecipesRaw: Record<string, unknown>,
    exportSyndicatesRaw: Record<string, unknown>,
    protectedItemIds?: ReadonlySet<string>,
): PrimaryShopOffer[] {
    const corpus = loadPrimaryCorpusSafe();
    const library = exportSyndicatesRaw.LibrarySyndicate as { favours?: readonly Omit<ExportFavour, "tag">[] } | undefined;
    if (!corpus) return [];
    const rankOne = [...readFactionRankOneSigils(corpus, exportSyndicatesRaw, catalogById)];
    const sigils = new Set(rankOne.map(offer => `${offer.vendor}|${offer.spec.rewardItemId}`));
    return [
        ...readPrimaryBaroOffers(corpus, catalogById, lookup, exportRecipesRaw, protectedItemIds),
        ...[...readPrimaryWikiVendorOffers(corpus, catalogById, lookup, exportRecipesRaw, exportSyndicatesRaw, protectedItemIds)]
            .filter(offer => !sigils.has(`${offer.vendor}|${offer.spec.rewardItemId}`) || !offer.spec.context.variant?.startsWith("Rank 0")),
        ...rankOne,
        ...readNewWarSimarisOffers(corpus, library?.favours, catalogById, protectedItemIds),
    ];
}

function legacySyndicateStage(route: AcquisitionRoute): string | undefined {
    return route.context.stageLabel ?? /^syndicates\/[^/]+\/([^/]+)/.exec(route.context.tableId ?? "")?.[1];
}

function matchesNamedVendorStage(offer: PrimaryShopOffer, stage: string | undefined): boolean {
    if (!stage) return false;
    const observed = foldSyndicateStage(stage);
    const proved = foldSyndicateStage(offer.spec.context.stageLabel ?? offer.vendor);
    if (observed === proved) return true;
    if (offer.vendor !== "Cephalon Simaris") return false;
    // The quest display title and unlock wording change, not the actual store gate.
    const quest = /^cephalon simaris, (?:unlock through|complete) (.+)$/.exec(observed)?.[1];
    return !!quest && proved === `cephalon simaris, complete ${quest}`;
}

function isLegacyOstronPreview(route: AcquisitionRoute, offer: PrimaryShopOffer, stage: string | undefined): boolean {
    if (route.sourceId !== "data:vendor/syndicate/ostron" || !route.context.tableId?.startsWith("syndicates/Ostron/")
        || (!offer.spec.sourceId.startsWith("data:vendor/cetus/") && offer.vendor !== "Hok")) return false;
    const parentStage = /^Ostron \([^()]+\), ([^,]+)$/.exec(stage ?? "");
    const pinnedStage = /^Ostron \([^()]+\), ([^,]+)$/.exec(offer.spec.context.stageLabel ?? "");
    if (!parentStage || !pinnedStage || parentStage[1] !== pinnedStage[1]) return false;
    const explicit = route.context.tableId.split("/")[3];
    if (explicit) {
        const name = normLabelKey(explicit);
        const vendor = normLabelKey(offer.vendor);
        return name === vendor || ((vendor === "fisher hai-luk" || vendor === "old man suumbaat" || vendor === "master teasonai")
            && vendor.endsWith(` ${name}`)) || (vendor === "master teasonai" && route.rewardItemId.startsWith("mods:")
            && /^(?:companion|robotic|beast)$/.test(name) && wfcdCompanionRewardLabel(route.rewardAlias.value) === offer.spec.alias);
    }
    // A bare copied WFCD heading does not prove a second NPC. Require the
    // same exact export offer on both sides; caller also checks unique payout.
    return (route.context.vendorId === undefined || route.context.vendorId === route.sourceId)
        && offer.spec.evidence.some(e => e.source === "public-export" && e.confidence === "verified" && e.locator?.startsWith("ExportSyndicates.json#CetusSyndicate.favours[")
            && route.evidence.some(old => old.source === "public-export" && old.confidence === "verified" && old.locator === e.locator && old.recordPath === e.recordPath));
}

function primaryPaymentId(id: string | null): string | null {
    if (id === "currency:standing/holdfasts") return "currency:standing/the-holdfasts";
    if (id === "currency:standing/kahl-s-garrison" || id === "currency:standing/kahls-garrison") return STOCK_ID;
    return id;
}

function isLegacyBaroDuplicate(route: AcquisitionRoute, spec: SupplementRouteSpec, costKey: string): boolean {
    return route.id.startsWith("route:reaudit-v2/") && route.sourceId === BARO_SOURCE && spec.sourceId === BARO_SOURCE
        && route.availability === "available" && route.repeatability === "repeatable" && route.context.tableId === undefined
        && route.context.vendorId === BARO_SOURCE && route.context.availabilityWindow === "Rotating biweekly Baro Ki'Teer visit"
        && route.context.stageLabel?.startsWith("Rotating biweekly Void Trader offering") === true
        && route.quantityMin === spec.quantityMin && route.quantityMax === spec.quantityMax
        && route.chance.kind === "known" && route.chance.semantics === "guaranteed" && route.chance.value === 1
        && route.costsDisposition === "known" && !route.inputs.length && costKey === formatCostKey(spec.costs)
        && route.prerequisites.length === 1 && route.prerequisites[0]?.id === PR.HUB_RELAY && route.prerequisites[0]?.kind === "other";
}

function correctsLegacyHokRank(spec: SupplementRouteSpec): boolean {
    return spec.rewardItemId === BUTCHERS_REVELRY && spec.context.tableId === "wiki-vendors/Hok/41"
        && spec.prerequisites.some(gate => gate.id === SY.OSTRON && gate.minimum === 2)
        && spec.evidence.some(e => e.source === "warframe-wiki" && e.locator === "Butcher's Revelry#Acquisition" && e.confidence === "verified");
}

function isReviewedVarziaTraceExchange(route: AcquisitionRoute, spec: SupplementRouteSpec): boolean {
    const traces = "items:/Lotus/Types/Items/MiscItems/VoidTearDrop";
    const aya = "items:/Lotus/Types/Items/MiscItems/SchismKey";
    return route.id === "route:void-traces/varzia-aya" && route.rewardItemId === traces && spec.rewardItemId === traces
        && route.sourceId === "data:vendor/relay/varzia" && spec.sourceId === route.sourceId && spec.context.tableId === "wiki-vendors/Varzia/24"
        && route.quantityMin === 5 && route.quantityMax === 5 && spec.quantityMin === 5 && spec.quantityMax === 5
        && route.costs.length === 1 && route.costs[0]?.currencyId === aya && route.costs[0]?.amount === 1 && !route.inputs.length
        && spec.costs.length === 1 && spec.costs[0]?.currencyId === aya && spec.costs[0]?.amount === 1
        && route.prerequisites.some(gate => gate.id === PR.HUB_RELAY && gate.kind === "other")
        && route.evidence.some(evidence => evidence.source === "official" && evidence.confidence === "verified"
            && evidence.sourceUrl === "https://www.warframe.com/en/patch-notes/pc/32-0-3" && evidence.field === "Five Void Traces per Aya");
}

function matchesLegacyShop(route: AcquisitionRoute, offer: PrimaryShopOffer, stage: string | undefined, costKey: string): boolean {
    const { spec } = offer;
    const from = vendorAliasGroupKey(route.sourceId);
    const owner = NAMED_VENDOR_PARENT[spec.sourceId];
    const preview = isLegacyOstronPreview(route, offer, stage);
    const alternate = preview || route.sourceId === offer.alternateSourceId || (!!owner && from === vendorAliasGroupKey(owner) && matchesNamedVendorStage(offer, stage));
    if (from !== vendorAliasGroupKey(spec.sourceId) && from !== spec.context.vendorId && !alternate) return false;
    const { tableId, rotation, vendorId, isEvent, refinement } = route.context;
    // The Wiki faction page and ExportSyndicates agree on Rank 1. Rank 0
    // grants the same sigil via initiation, not this Standing purchase.
    if (offer.prefix === "verified-primary-syndicate-sigil" && route.sourceId === spec.sourceId && costKey === offer.costKey
        && !route.inputs.length && !isEvent && !rotation && !refinement && route.quantityMin === 1 && route.quantityMax === 1
        && route.chance.kind === "known" && route.chance.value === 1 && route.chance.semantics === "guaranteed"
        && stage === `${offer.vendor}, Initiation` && (route.id.startsWith("route:initial-faction-sigil/")
            || tableId === wikiVendorTableId(offer.vendor, 1) && route.context.variant?.startsWith("Rank 0"))) return true;
    const samePinnedSlot = tableId === spec.context.tableId && tableId?.startsWith("wiki-vendors/")
        && route.evidence.some(ev => ev.source === "warframe-wiki" && ev.confidence === "verified"
            && ev.locator === spec.evidence[0]?.locator && ev.sourceRevision === spec.evidence[0]?.sourceRevision);
    // These earlier re-audit records describe the same purchase in prose and
    // encode the currency as inputs. The unique pinned storefront owns the slot.
    const curatedExchange = from === spec.sourceId && route.id.startsWith("route:reaudit-v2/") && costKey === offer.costKey
        && route.repeatability === "repeatable" && (offer.vendor === "Arbitration Honors" && stage?.startsWith("Purchase for ")
            || (offer.vendor === "The Business" || offer.vendor === "Son" || offer.vendor === "Master Teasonai")
                && stage?.startsWith("Trade Conservation Tags (") && !spec.prerequisites.some(p => p.kind === "syndicate-rank"));
    if (stage && !curatedExchange && !isReviewedVarziaTraceExchange(route, spec) && !matchesNamedVendorStage(offer, stage)
        && !samePinnedSlot && !preview && !isLegacyBaroDuplicate(route, spec, costKey)) return false;
    if ((tableId?.startsWith("wiki-vendors/") || tableId?.startsWith("wiki-baro/")) && tableId !== spec.context.tableId) return false;
    if (rotation && rotation !== spec.context.rotation && VENDOR_CADENCE[spec.sourceId] !== rotation
        || refinement || (isEvent ?? false) !== (spec.context.isEvent ?? false)) return false;
    if (offer.vendor === "Exchange Scuttler Husks" || offer.vendor === "Kullervo's Archive") {
        if (!tableId?.startsWith("wiki-vendors/") && route.context.variant !== offer.vendor) return false;
    }
    if (spec.context.variant === GRANDMOTHER_RANDOM_PRICE && (route.context.variant !== GRANDMOTHER_RANDOM_PRICE
        || route.costsDisposition !== "partially-known" || route.costs.length || route.inputs.length
        || !route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.dataset === "Warframe Wiki: Grandmother decorations" && e.field === "Daily rotation and randomized Entrati Token prices"))) return false;
    if (rotation === "Weekly Wares" && (offer.vendor !== "Acrithis" || spec.repeatability !== "weekly")) return false;
    if (vendorId && vendorAliasGroupKey(vendorId) !== from && vendorId !== spec.context.vendorId && vendorId !== slugTokenLocal(offer.vendor)) return false;
    if (route.availability !== "unknown" && route.availability !== spec.availability) return false;
    if (route.chance.kind !== "unknown" && (route.chance.kind !== "known" || route.chance.semantics !== "guaranteed" || route.chance.value !== 1)) return false;
    if ((route.quantityMin != null && route.quantityMin !== spec.quantityMin) || (route.quantityMax != null && route.quantityMax !== spec.quantityMax)) return false;
    if (costKey !== offer.costKey && !(route.costsDisposition === "unknown" && !route.inputs.length && !route.costs.length)) return false;
    if (route.repeatability && route.repeatability !== "repeatable" && route.repeatability !== "unknown"
        && spec.repeatability && route.repeatability !== spec.repeatability) return false;

    const rank = spec.prerequisites.find(p => p.kind === "syndicate-rank");
    const milestone = rank && `${rank.id === SY.THE_HEX ? "syndicate_hex" : rank.id}_rank${rank.minimum}`;
    if (samePinnedSlot && correctsLegacyHokRank(spec) && route.prerequisites.some(p => p.kind === "syndicate-rank"
        && p.id === SY.OSTRON && p.minimum === 3)) return true;
    return !route.prerequisites.some(p => p.kind === "syndicate-rank" && (rank
        ? !(p.id === rank.id && p.minimum === rank.minimum || p.id === milestone && (p.minimum == null || p.minimum === rank.minimum))
        : p.minimum !== 0 && !p.id.endsWith("_rank0")));
}

function mergePrimaryShopOffer(offer: PrimaryShopOffer, routes: AcquisitionRoute[]): void {
    const { spec } = offer;
    // Prefer the exact table already shipped, then a named syndicate stage (which
    // can also corroborate WFCD), and keep the richer route over a local stub.
    const priority = (route: AcquisitionRoute) => isReviewedVarziaTraceExchange(route, spec) ? 4
        : route.context.tableId === spec.context.tableId ? 3
        : matchesNamedVendorStage(offer, legacySyndicateStage(route)) ? 2 : route.chance.kind === "known" ? 1 : 0;
    routes.sort((a, b) => priority(b) - priority(a) || a.id.localeCompare(b.id));
    const route = routes[0]!;
    const correctedSigil = offer.prefix === "verified-primary-syndicate-sigil";
    const gates = new Map(spec.prerequisites.map(gate => [gate.id, gate]));
    const evidence: SourceEvidence[] = [...spec.evidence];
    const evidenceKeys = new Set<string>();
    const evidenceKey = (ev: SourceEvidence) => JSON.stringify([ev.source, ev.dataset, ev.sourceRevision, ev.locator, ev.recordPath, ev.field]);
    for (const ev of evidence) evidenceKeys.add(evidenceKey(ev));
    const listing = spec.evidence[0]!;
    for (const old of routes) {
        const verified = old.evidence.some(ev => ev.confidence === "verified" && ["warframe-wiki", "public-export", "official"].includes(ev.source));
        for (const gate of old.prerequisites) {
            if (gate.kind !== "syndicate-rank" && !gates.has(gate.id)
                && (verified || (SOURCE_INDEX[old.sourceId as keyof typeof SOURCE_INDEX]?.prereqIds as readonly string[] | undefined)?.includes(gate.id))) gates.set(gate.id, gate);
        }
        for (const ev of old.evidence) {
            if (correctedSigil && (ev.locator === wikiVendorListingLocator(offer.vendor, 1) || ev.dataset === "Warframe Wiki: Vendors/data")) continue;
            if (old !== route && (ev.confidence !== "verified" || !["warframe-wiki", "public-export", "official"].includes(ev.source))) continue;
            if (ev.locator === listing.locator && ev.sourceRevision === listing.sourceRevision
                && ev.sourceUrl === listing.sourceUrl && ev.confidence === "verified") continue;
            const key = evidenceKey(ev);
            if (!evidenceKeys.has(key)) {
                evidenceKeys.add(key);
                evidence.push(ev);
            }
        }
    }
    const from = vendorAliasGroupKey(route.sourceId);
    const parent = NAMED_VENDOR_PARENT[spec.sourceId];
    // Exact named NPC stages can stay under their parent source; unlike a bare
    // faction name, that is enough to identify the storefront on both sides.
    const keepSource = parent && from === vendorAliasGroupKey(parent) && matchesNamedVendorStage(offer, legacySyndicateStage(route))
        || from === "data:vendor/simaris" || from === "data:vendor/kahl-garrison/chipper" || from === OPERATIONAL_SUPPLY_SOURCE;
    const context = { ...route.context, ...spec.context,
        locationLabel: priority(route) > 1 && route.context.locationLabel ? route.context.locationLabel : spec.context.locationLabel,
        stageLabel: spec.context.stageLabel ?? legacySyndicateStage(route),
        variant: (correctsLegacyHokRank(spec) ? spec.context.variant : route.context.variant) ?? spec.context.variant ?? (spec.context.availabilityWindow
            && route.context.availabilityWindow !== spec.context.availabilityWindow ? route.context.availabilityWindow : undefined),
    };
    const replaceLegacyBaro = isLegacyBaroDuplicate(route, spec, offer.costKey);
    const preserveInputs = route.inputs.length > 0 && formatCostKey(route.costs, route.inputs) === offer.costKey;
    const baroTrade = spec.sourceId === BARO_SOURCE ? new Set(routes.flatMap(r => r.tradeEligibility ? [r.tradeEligibility] : [])) : undefined;
    Object.assign(route, AcquisitionRouteSchema.parse({ ...route,
        ...(replaceLegacyBaro ? { id: routeId(offer.prefix, spec.rewardItemId, spec.sourceId, `|${offer.costKey}`),
            rewardAlias: { ...route.rewardAlias, value: spec.alias ?? route.rewardAlias.value, evidence: listing, sourceDataset: listing.dataset } } : {}),
        ...(correctedSigil ? { rewardAlias: { ...route.rewardAlias, value: spec.alias ?? route.rewardAlias.value, evidence: listing,
            sourceDataset: listing.dataset, rationale: "The faction's pinned storefront and DE ExportSyndicates identify the exact Rank 1 offer." } } : {}),
        sourceId: keepSource ? route.sourceId : spec.sourceId,
        sourceKind: spec.sourceKind, context: replaceLegacyBaro || correctedSigil ? spec.context : context, quantityMin: spec.quantityMin, quantityMax: spec.quantityMax,
        chance: spec.chance, availability: spec.availability, repeatability: spec.repeatability ?? route.repeatability,
        tradeEligibility: baroTrade?.size === 1 ? baroTrade.values().next().value : route.tradeEligibility,
        ...(preserveInputs ? {} : { costs: spec.costs, costsDisposition: spec.costsDisposition, inputs: [], inputDisposition: "none" }),
        prerequisites: [...gates.values()].sort((a, b) => a.id.localeCompare(b.id)),
        prerequisitesDisposition: gates.size ? "known" : "none", evidence,
    }));
}

/** Return represented primary slots; remove only duplicates of the same exact proved offer. */
function reconcilePrimaryShopOffers(routes: AcquisitionRoute[], offers: readonly PrimaryShopOffer[], supplements: AcquisitionRoute[] = []) {
    const byItem = new Map<string, PrimaryShopOffer[]>();
    for (const offer of offers) {
        if (!offer.matchable) continue;
        const itemId = offer.spec.rewardItemId;
        const group = byItem.get(itemId);
        if (group) group.push(offer);
        else byItem.set(itemId, [offer]);
    }
    const byOffer = new Map<PrimaryShopOffer, AcquisitionRoute[]>();
    for (const list of [routes, supplements]) for (const route of list) {
        if (route.sourceKind !== "vendor" && route.sourceKind !== "nightwave") continue;
        const candidates = byItem.get(route.rewardItemId);
        if (!candidates) continue;
        const costKey = formatCostKey(route.costs.map(cost => ({ ...cost, currencyId: primaryPaymentId(cost.currencyId) })), route.inputs);
        const stage = legacySyndicateStage(route);
        let matched: PrimaryShopOffer | undefined;
        for (const offer of candidates) {
            if (!matchesLegacyShop(route, offer, stage, costKey)) continue;
            if (matched) { matched = undefined; break; }
            matched = offer;
        }
        if (!matched) continue;
        const group = byOffer.get(matched);
        if (group) group.push(route);
        else byOffer.set(matched, [route]);
    }
    const duplicates = new Set<AcquisitionRoute>();
    for (const [offer, group] of byOffer) {
        if (offer.evidenceOnly) {
            if (group.length !== 1) continue;
            const route = group[0]!;
            const { spec } = offer;
            if (route.quantityMin !== spec.quantityMin || route.quantityMax !== spec.quantityMax
                || route.chance.kind !== "known" || route.availability !== "available"
                || (spec.context.variant !== GRANDMOTHER_RANDOM_PRICE && formatCostKey(route.costs, route.inputs) !== offer.costKey)
                || !spec.prerequisites.every(gate => route.prerequisites.some(p => p.kind === gate.kind && p.id === gate.id && p.minimum === gate.minimum))) continue;
            for (const evidence of spec.evidence) if (!route.evidence.some(existing => existing.sourceUrl === evidence.sourceUrl && existing.locator === evidence.locator
                && existing.field === evidence.field)) route.evidence.push(evidence);
            continue;
        }
        mergePrimaryShopOffer(offer, group);
        for (let i = 1; i < group.length; i++) duplicates.add(group[i]!);
    }
    if (duplicates.size) for (const list of [routes, supplements]) {
        let next = 0;
        for (const route of list) if (!duplicates.has(route)) list[next++] = route;
        list.length = next;
    }
    return byOffer;
}

function appendOfficialSigilByAvatarRoutes(
    collector: RouteCollector,
    existingRoutes: readonly AcquisitionRoute[],
    exportRecipesRaw: Record<string, unknown>,
): void {
    const corpus = loadPrimaryCorpusSafe();
    const de = corpus?.getDeManifest()?.dropTables;
    if (!corpus || de?.status !== "ok" || !de.sha256 || !/^[a-f0-9]{64}$/.test(de.sha256)
        || !fs.existsSync(path.join(PRIMARY_CORPUS_DIR, "de_official/droptables.raw.html.gz"))) return;
    // These sigil rows come from the retained corpus, not the approved general
    // drop-row snapshot. getDeDropRows checks the raw HTML against its own manifest.
    const rows = corpus.getDeDropRows().filter(row => row.section === "Sigil Drops by Source");
    const existingByAvatar = new Map<string, AcquisitionRoute[]>();
    for (const route of existingRoutes) {
        if (route.sourceKind !== "enemy") continue;
        const slug = /^data:(?:enemydrop|enemymod|resourcebyavatar|additionalitembyavatar|enemy|heist)\/(.+)$/.exec(route.sourceId)?.[1];
        if (!slug) continue;
        const key = `${route.rewardItemId}|${slug}`;
        const group = existingByAvatar.get(key);
        if (group) group.push(route);
        else existingByAvatar.set(key, [route]);
    }
    const raw = readJsonGzIfExists<{
        sigilByAvatar?: Array<{
            _id?: string;
            source?: string;
            sigilDropChance?: number;
            items?: Array<{ _id?: string; item?: string; rarity?: string; chance?: number }>;
        }>;
    }>("external/warframe-drop-data/raw/sigilByAvatar.json");
    if (!raw?.sigilByAvatar) return;

    const seenIdenticalTables = new Set<string>();

    const deRevision = `sha256:${de.sha256.slice(0, 12)}`;
    const lookup = buildCatalogNameLookup(collector.catalogById, exportRecipesRaw);
    const known = collector.knownSourceIds;

    for (const avatar of raw.sigilByAvatar) {
        if (!avatar || typeof avatar.source !== "string" || !Array.isArray(avatar.items)) continue;
        const sourceName = avatar.source.trim();
        const slug = slugTokenLocal(sourceName);
        if (slug.includes("thumper")) continue;
        const trigger = (avatar.sigilDropChance ?? 100) / 100;
        if (!Number.isFinite(trigger) || trigger < 0 || trigger > 1) continue;
        const table = JSON.stringify([sourceName, trigger, avatar.items.map(r => [r._id, r.item, r.chance])]);
        if (seenIdenticalTables.has(table)) continue;
        seenIdenticalTables.add(table);

        const ghoulAlpha = slug === "ghoul-auger-alpha" || slug === "ghoul-rictus-alpha";
        const candidates =
            ghoulAlpha ? [`data:enemydrop/${slug}`] : slug === "profit-taker"
                ? ["data:heist/profit-taker", "data:enemymod/profittaker"]
                : slug === "zanuka-hunter"
                  ? ["data:enemy/zanuka-hunter", "data:enemydrop/zanuka-hunter"]
                  : [
                        `data:resourcebyavatar/${slug}`,
                        `data:enemymod/${slug}`,
                        `data:additionalitembyavatar/${slug}`,
                        `data:enemy/${slug}`,
                    ];
        const sourceId = candidates.find((cand) => !known || known.has(cand));
        if (!sourceId) continue;

        // Count duplicate slots per reward item within this enemy's SigilByAvatar pool (e.g. Deimos Saxum rows 62 & 63)
        const itemSlotTotals = new Map<string, number>();
        const resolvedRows: Array<{ itemId: string; label: string; rowKey: string }> = [];
        for (let idx = 0; idx < avatar.items.length; idx++) {
            const row = avatar.items[idx]!;
            if (!row || typeof row.item !== "string" || typeof row.chance !== "number") continue;
            const ids = resolveAllCatalogIdsByLabel(row.item, lookup, collector.catalogById, exportRecipesRaw, "items");
            const itemId = ids.length === 1 ? ids[0] : undefined;
            if (!itemId || !(itemId.includes("/Skins/Sigils/") || slug === "wolf-of-saturn-six" && itemId === "items:/Lotus/Upgrades/Skins/Events/WolfStalkerMask"
                || ghoulAlpha && itemId.startsWith("items:/Lotus/")
                    && /^(?:Tak & Lug (?:Blade|Guard|Handle|Blueprint)|Tonkkatt (?:Blade|Handle|Blueprint))$/.test(row.item))) continue;
            itemSlotTotals.set(itemId, (itemSlotTotals.get(itemId) ?? 0) + 1);
            resolvedRows.push({ itemId, label: row.item, rowKey: `${avatar._id ?? slug}:${idx}` });
        }

        const seenSlotByItem = new Map<string, number>();
        for (const r of resolvedRows) {
            const slotIdx = seenSlotByItem.get(r.itemId) ?? 0;
            seenSlotByItem.set(r.itemId, slotIdx + 1);
            // The mirror can flatten the trigger into the slot odds. Use it
            // only to identify the legacy record, and read both rolls from DE.
            const actual = rows.filter(row => row.sourceHeader === sourceName && row.itemName === r.label && row.quantity === 1)[slotIdx];
            const slot = actual?.chanceFraction;
            const publishedTrigger = Number(/^Sigil Drop Chance: (\d+(?:\.\d+)?)%$/.exec(actual?.sourceDropChanceText ?? "")?.[1]) / 100;
            if (!actual || slot == null || slot < 0 || slot > 1 || !Number.isFinite(publishedTrigger) || publishedTrigger < 0 || publishedTrigger > 1) continue;
            const totalSlots = itemSlotTotals.get(r.itemId) ?? 1;
            const evidence: SourceEvidence = {
                source: "official", dataset: "Digital Extremes published drop tables (SigilByAvatar)", sourceUrl: OFFICIAL_DROP_TABLE_URL,
                sourceRevision: deRevision, recordKey: actual.locator, locator: `Sigil Drops by Source#${sourceName}[${slotIdx}]`,
                field: `${r.label} (${(slot * 100).toFixed(2)}%)`, authorityLabel: "DE Official Drop Tables", confidence: "verified",
            };
            const chance: AcquisitionRoute["chance"] = publishedTrigger === 1 ? { kind: "known", value: slot, semantics: "table-slot" }
                : { kind: "conditional", value: slot, semantics: "table-slot", condition: "The enemy sigil roll occurs.",
                    trigger: { kind: "known", value: publishedTrigger, semantics: "independent-roll" } };
            const existing = existingByAvatar.get(`${r.itemId}|${slug}`);
            if (totalSlots === 1 && existing) {
                const [prior] = existing;
                if (existing.length === 1 && prior?.chance.kind === "unknown"
                    && (prior.availability === "unknown" || prior.availability === "available")
                    && prior.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified")
                    && (prior.quantityMin == null || prior.quantityMin === 1) && (prior.quantityMax == null || prior.quantityMax === 1)) {
                    Object.assign(prior, { chance, quantityMin: 1, quantityMax: 1, availability: "available", evidence: [...prior.evidence, evidence] });
                }
                continue;
            }
            const variant = totalSlots > 1 ? `Sigil drop slot ${slotIdx + 1}` : undefined;
            pushSupplementRoute(collector, "verified-primary-sigil", {
                alias: r.label,
                rewardItemId: r.itemId,
                sourceId,
                sourceKind: "enemy",
                context: {
                    locationLabel: `${sourceName} (Sigil Drop)`,
                    ...(variant ? { variant } : {}),
                },
                quantityMin: 1,
                quantityMax: 1,
                chance,
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "none",
                prerequisites: [],
                availability: "available",
                evidence: [evidence],
                discriminator: `sigil:${r.rowKey}:${slotIdx}`,
                matchBySourceCost: totalSlots <= 1,
            });
        }
    }
}

function appendNormalCircuitRoutes(
    collector: RouteCollector,
    existingRoutes: readonly AcquisitionRoute[],
    exportRecipesRaw: Record<string, unknown>,
): void {
    const raw = readJsonGzIfExists<{
        revision: number;
        rewards?: Array<{ week?: number; warframe?: string; augment?: string }>;
    }>("scripts/data/wiki-normal-circuit-augments.v1.json");
    if (!raw?.rewards || !Number.isSafeInteger(raw.revision) || raw.revision <= 0) return;

    const circuitRoutesByItem = new Map<string, AcquisitionRoute[]>();
    for (const route of existingRoutes) {
        if (route.sourceKind !== "circuit") continue;
        const existing = circuitRoutesByItem.get(route.rewardItemId);
        if (existing) existing.push(route);
        else circuitRoutesByItem.set(route.rewardItemId, [route]);
    }

    const revid = raw.revision;
    const circUrl = `https://wiki.warframe.com/w/The_Circuit?oldid=${revid}`;
    const circRev = `revid:${revid}`;
    const lookup = buildCatalogNameLookup(collector.catalogById, exportRecipesRaw);

    const milestones: ReadonlyArray<{ tier: string; suffix: string | null }> = [
        { tier: "Tier 2", suffix: "Neuroptics Blueprint" },
        { tier: "Tier 5", suffix: "Chassis Blueprint" },
        { tier: "Tier 7", suffix: null },
        { tier: "Tier 8", suffix: "Systems Blueprint" },
        { tier: "Tier 10", suffix: "Blueprint" },
    ];

    for (const entry of raw.rewards) {
        if (!entry || typeof entry.warframe !== "string" || typeof entry.week !== "number") continue;
        const rotation = `Week ${entry.week}`;
        for (const m of milestones) {
            const label = m.suffix === null ? entry.augment ?? null : `${entry.warframe} ${m.suffix}`;
            if (!label) continue;
            const pref: "mods" | "items" = m.suffix === null ? "mods" : "items";
            const itemIds = resolveAllCatalogIdsByLabel(label, lookup, collector.catalogById, exportRecipesRaw, pref);
            if (itemIds.length !== 1) continue;
            const itemId = itemIds[0]!;
            const evidence = makePinnedWikiEvidence(circUrl, circRev, "The Circuit", "The Circuit#Tiers_and_Weekly_Rewards",
                `Normal Circuit ${rotation} ${m.tier}: ${label}`);
            const existing = circuitRoutesByItem.get(itemId);
            if (existing) {
                const [legacy] = existing;
                if (existing.length === 1 && legacy?.sourceId === "data:duviri/circuit/warframe-rewards" && !legacy.context.rotation
                    && !legacy.context.stageLabel && legacy.chance.kind === "unknown" && legacy.availability === "unknown"
                    && legacy.quantityMin === null && legacy.quantityMax === null && !legacy.inputs.length && !legacy.costs.length
                    && legacy.prerequisites.some(p => p.kind === "quest" && p.id === PR.DUVIRI_PARADOX)) {
                    Object.assign(legacy, AcquisitionRouteSchema.parse({ ...legacy, quantityMin: 1, quantityMax: 1, availability: "available",
                        chance: { kind: "known", value: 1, semantics: "guaranteed" }, repeatability: "event-limited",
                        context: { ...legacy.context, gameMode: "The Circuit", difficulty: "Normal", rotation, stageLabel: m.tier,
                            locationLabel: `The Circuit (Normal, ${rotation} — ${entry.warframe})` },
                        rewardAlias: { ...legacy.rewardAlias, value: label, sourceDataset: evidence.dataset, evidence },
                        evidence: [...legacy.evidence, evidence] }));
                }
                continue;
            }
            pushSupplementRoute(collector, "verified-primary-circuit", {
                alias: label,
                rewardItemId: itemId,
                sourceId: "data:duviri/circuit/warframe-rewards",
                sourceKind: "circuit",
                context: {
                    locationLabel: `The Circuit (Normal, ${rotation} — ${entry.warframe})`,
                    gameMode: "The Circuit",
                    rotation,
                    stageLabel: m.tier,
                    availabilityWindow: `Normal Circuit ${rotation} Warframe Path`,
                },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }],
                availability: "available",
                repeatability: "event-limited",
                evidence: [evidence],
                discriminator: `normal-circuit:${rotation}:${m.tier}`,
                matchBySourceCost: false,
            });
        }
    }
}

function exactCountedRewardEvidence(tag: string, payout: { ItemType: string; ItemCount: number }): SourceEvidence {
    return { source: "public-export", dataset: "Warframe Public Export: ExportRegions.json", recordKey: tag, recordPath: payout.ItemType,
        field: `missionReward.countedItems[0]: ${payout.ItemCount} × ${payout.ItemType}`, locator: `ExportRegions.json#${tag}.missionReward.countedItems[0]`,
        authorityLabel: "DE Public Export", confidence: "verified" };
}

function readPeritaCountedRewards(regions: Readonly<Record<string, { missionType?: string; missionReward?: { countedItems?: readonly { ItemType: string; ItemCount: number }[] } }>> | null) {
    const scopes = new Map<string, { tag: string; payout: { ItemType: string; ItemCount: number } }>();
    for (const [tag, source] of Object.entries(PERITA_COUNTED_NODES)) {
        const node = regions?.[tag];
        const payout = node?.missionReward?.countedItems?.length === 1 ? node.missionReward.countedItems[0] : undefined;
        if (node?.missionType === "MT_TAU_WAR" && payout?.ItemCount === 10) scopes.set(source, { tag, payout });
    }
    return scopes;
}

function appendRemainingExportSyndicateAndRegionRoutes(
    collector: RouteCollector,
    exportSyndicatesRaw: Record<string, unknown>,
    existingRoutes: readonly AcquisitionRoute[],
): void {
    const explicitSyndicateRows = [
        { itemId: "items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilConclaveA", syndicateId: SY.CONCLAVE,
            slug: "conclave", tag: "ConclaveSyndicate", locationLabel: "Teshin (Conclave Initiation, Relay)", initiation: true },
        { itemId: "mods:/Lotus/Powersuits/DemonFrame/DemonFrameFireBallAugmentCard", syndicateId: SY.THE_PERRIN_SEQUENCE,
            slug: "the-perrin-sequence", tag: "PerrinSyndicate", locationLabel: "The Perrin Sequence (Relay)" },
        { itemId: "mods:/Lotus/Powersuits/Frost/IceShieldAugmentTwoCard", syndicateId: SY.CEPHALON_SUDA,
            slug: "cephalon-suda", tag: "CephalonSudaSyndicate", locationLabel: "Cephalon Suda (Relay)" },
    ] as const;

    for (const row of explicitSyndicateRows) {
        const sourceId = `data:vendor/syndicate/${row.slug}`;
        const storePath = row.itemId.replace(/^(?:items|mods):\/Lotus\//, "/Lotus/StoreItems/");
        const raw = exportSyndicatesRaw[row.tag] as {
            initiationReward?: string;
            favours?: Array<{ storeItem?: string; standingCost?: number; creditsCost?: number; requiredLevel?: number }>;
        } | undefined;
        const initiation = "initiation" in row;
        const costs: AcquisitionRoute["costs"] = [];
        const prerequisites: AcquisitionRoute["prerequisites"] = [];
        if (initiation) {
            if (raw?.initiationReward !== storePath) continue;
        } else {
            const offers = raw?.favours?.filter(favour => favour.storeItem === storePath);
            if (offers?.length !== 1) continue;
            const { standingCost, creditsCost, requiredLevel } = offers[0]!;
            if (standingCost === undefined || creditsCost === undefined || requiredLevel === undefined
                || ![standingCost, creditsCost, requiredLevel].every(value => Number.isSafeInteger(value) && value >= 0)) continue;
            if (standingCost > 0) costs.push({ currencyId: `currency:standing/${row.slug}`, amount: standingCost });
            if (creditsCost > 0) costs.push({ currencyId: "currency:credits", amount: creditsCost });
            if (requiredLevel > 0) prerequisites.push({ kind: "syndicate-rank", id: row.syndicateId, minimum: requiredLevel });
        }
        pushSupplementRoute(collector, "verified-primary-syndicate", {
            rewardItemId: row.itemId,
            sourceId,
            sourceKind: "vendor",
            context: { vendorId: sourceId, locationLabel: row.locationLabel,
                tableId: `syndicates/${row.tag}/${initiation ? "initiationReward" : storePath}` },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: costs.length ? "known" : "none",
            costs,
            prerequisitesDisposition: prerequisites.length ? "known" : "none",
            prerequisites,
            availability: "available",
            ...(initiation ? { repeatability: "one-time" } : {}),
            evidence: [{
                source: "public-export", dataset: "Warframe Public Export: ExportSyndicates.json",
                recordPath: storePath, field: initiation ? "initiationReward" : "favours standingCost, creditsCost and requiredLevel",
                locator: initiation ? `ExportSyndicates.json#${row.tag}.initiationReward`
                    : `ExportSyndicates.json#${row.tag}.favours[${storePath}]`,
                authorityLabel: "DE Public Export", confidence: "verified",
            }],
        });
    }

    type Counted = { ItemType: string; ItemCount: number };
    const regions = readJsonGzIfExists<Record<string, { missionType?: string; missionReward?: { countedItems?: Counted[] }; miscItemFee?: Counted }>>(
        "external/warframe-public-export-plus/raw/ExportRegions.json",
    );
    const perita = readPeritaCountedRewards(regions);
    for (const route of existingRoutes) {
        if (route.sourceId === "data:bounty/solaris/level-40-60-profittaker-phase-3"
            && route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/HeavyWeaponCatalyst" && route.context.stageLabel === "First Completion"
            && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
                && e.sourceUrl === "https://www.warframe.com/en/patch-notes/pc/24-2-0" && e.field === "Phase 3 Gravimag one-time reward")) {
            route.repeatability = "one-time";
        }
        const scope = perita.get(route.sourceId);
        if (!scope || route.sourceKind !== "mission" || route.context.nodeId !== route.sourceId || route.context.gameMode !== "The Perita Rebellion"
            || route.context.rotation !== "B" || route.context.isEvent || route.rewardItemId !== `items:${scope.payout.ItemType}`
            || route.chance.kind !== "known" || route.chance.value !== 1 || route.quantityMin !== scope.payout.ItemCount
            || route.quantityMax !== scope.payout.ItemCount || route.inputs.length || route.costs.length
            || (route.availability !== "unknown" && route.availability !== "available")
            || !route.evidence.some(e => e.source === "official" && e.sourceUrl === OFFICIAL_DROP_TABLE_URL && e.confidence === "verified")) continue;
        const ev = exactCountedRewardEvidence(scope.tag, scope.payout);
        if (!route.evidence.some(e => e.locator === ev.locator)) route.evidence = [...route.evidence, ev];
        route.availability = "available";
    }
    const hades = regions?.SolNode51;
    const beacon = "/Lotus/Types/Items/Events/AmbulasDataFragment";
    const hadesPayout = hades?.missionReward?.countedItems?.length === 1 ? hades.missionReward.countedItems[0] : undefined;
    if (hades?.missionType !== "MT_ASSASSINATION" || hadesPayout?.ItemType !== beacon || hadesPayout.ItemCount !== 3
        || hades.miscItemFee?.ItemType !== beacon || hades.miscItemFee.ItemCount !== 5) return;
    const hadesRoute: SupplementRouteSpec = {
        alias: "Animo Nav Beacon",
        rewardItemId: `items:${beacon}`,
        sourceId: "data:node/pluto/hades",
        sourceKind: "mission",
        context: {
            nodeId: "data:node/pluto/hades",
            locationLabel: "Hades, Pluto",
            gameMode: "Assassination",
        },
        quantityMin: 3,
        quantityMax: 3,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "known",
        inputs: [{ itemId: `items:${beacon}`, count: 5 }],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "none",
        prerequisites: [],
        availability: "available",
        evidence: [exactCountedRewardEvidence("SolNode51", hadesPayout), {
            source: "public-export", dataset: "Warframe Public Export: ExportRegions.json", recordKey: "SolNode51", recordPath: beacon,
            field: "miscItemFee: 5 Animo Nav Beacons", locator: "ExportRegions.json#SolNode51.miscItemFee",
            authorityLabel: "DE Public Export", confidence: "verified",
        }],
        discriminator: "|",
    };
    const legacy = existingRoutes.find(route => route.rewardItemId === hadesRoute.rewardItemId && route.sourceId === hadesRoute.sourceId
        && route.id === routeId("verified-primary-region", hadesRoute.rewardItemId, hadesRoute.sourceId, "|")
        && route.evidence.some(e => e.source === "public-export" && e.locator === "ExportRegions.json#SolNode51.missionReward"));
    if (legacy) Object.assign(legacy, { inputs: hadesRoute.inputs, inputDisposition: hadesRoute.inputDisposition, evidence: hadesRoute.evidence });
    else pushSupplementRoute(collector, "verified-primary-region", hadesRoute);
}

function reconcileExactEnemyModTableIds(routes: readonly AcquisitionRoute[], officialRows: readonly OfficialRow[]): void {
    const signature = (sourceId: string, label: string, slot: number, trigger: number) =>
        JSON.stringify([sourceId, normLabelKey(label), Math.round(slot * 10000), Math.round(trigger * 10000)]);
    const tableIdsBySource = new Map<string, Set<string>>();
    const verifiedSlot = new Map<string, OfficialRow | null>();
    for (const row of officialRows) {
        if (row.section !== "Mod Drops by Source" || !row.sourceTableId || !row.tableFingerprint || row.trigger === undefined || row.suppressedDuplicate) continue;
        let tables = tableIdsBySource.get(row.sourceId);
        if (!tables) tableIdsBySource.set(row.sourceId, tables = new Set());
        tables.add(row.sourceTableId);
        const key = signature(row.sourceId, row.label, row.chance, row.trigger);
        const previous = verifiedSlot.get(key);
        verifiedSlot.set(key, previous === undefined || previous?.tableFingerprint === row.tableFingerprint ? row : null);
    }
    for (const route of routes) {
        const { chance, context } = route;
        if (route.sourceKind !== "enemy" || !route.id.startsWith("official-route:") || !context.tableId?.startsWith("enemyModTables/")
            || chance.kind !== "conditional" || chance.semantics !== "table-slot"
            || chance.trigger.kind !== "known" || chance.trigger.semantics !== "independent-roll") continue;
        const tables = tableIdsBySource.get(route.sourceId);
        if (!tables || tables.size < 2 || !tables.has(context.tableId.split("/").at(-1)!)) continue;
        const row = verifiedSlot.get(signature(route.sourceId, route.rewardAlias.value, chance.value, chance.trigger.value));
        // A matching displayed rate is not enough when it is repeated in a
        // sibling table. A unique full-table link from the DE parser is required.
        if (row?.sourceTableId && !context.tableId.endsWith(`/${row.sourceTableId}`)
            && route.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.sourceUrl === OFFICIAL_DROP_TABLE_URL)) {
            context.tableId = context.tableId.slice(0, context.tableId.lastIndexOf("/") + 1) + row.sourceTableId;
        }
    }
}

type RawCategoricalSlot = { _id: string; chance: number; modName?: string; itemName?: string; rotation?: string };
type RawCategoricalPool = { _id: string; slots: readonly RawCategoricalSlot[] };

/** Restore the categorical sum for exact mod payouts lost when equivalent route rows were merged. */
function reconcileExactRepeatedCategoricalPayouts(
    routes: readonly AcquisitionRoute[], printed: readonly DeOfficialDropRowObservation[], sha256: string,
): void {
    const routesBySource = new Map<string, AcquisitionRoute[]>();
    let hasEnemyRoutes = false, hasKeyRoutes = false;
    for (const route of routes) {
        if (!route.rewardItemId.startsWith("mods:/") || !route.context.tableId) continue;
        if (route.sourceKind === "enemy" && route.sourceId.startsWith("data:enemymod/")) hasEnemyRoutes = true;
        else if (route.sourceKind === "mission" && route.sourceId.startsWith("data:key/") && route.context.rotation) hasKeyRoutes = true;
        else continue;
        const group = routesBySource.get(route.sourceId);
        if (group) group.push(route);
        else routesBySource.set(route.sourceId, [route]);
    }
    if (!routesBySource.size) return;
    const folder = "external/warframe-drop-data/raw/";
    const enemies = hasEnemyRoutes ? readJsonGzIfExists<{ enemyModTables: readonly {
        _id: string; enemyName: string; enemyModDropChance: string | number; mods: readonly RawCategoricalSlot[];
    }[] }>(`${folder}enemyModTables.json`)?.enemyModTables : undefined;
    const keys = hasKeyRoutes ? readJsonGzIfExists<{ keyRewards: readonly {
        _id: string; keyName: string; rewards: Partial<Record<string, readonly RawCategoricalSlot[]>>;
    }[] }>(`${folder}keyRewards.json`)?.keyRewards : undefined;
    const enemiesByHeader = Map.groupBy(enemies ?? [], parent => parent.enemyName);
    const keysByHeader = Map.groupBy(keys ?? [], parent => parent.keyName);
    type Patch = { chance: AcquisitionRoute["chance"]; tableId: string; slots: DeOfficialDropRowObservation[] };
    const patches = new Map<AcquisitionRoute, Patch | null>();
    const seenPrints = new Set<string>();
    for (const { sourceId, rotation, trigger, rows } of readCompleteOfficialCategoricalPools(printed)) {
        const sourceRoutes = routesBySource.get(sourceId);
        if (!sourceRoutes) continue;
        const header = rows[0]!.sourceHeader;
        const mods = trigger !== undefined;
        const dataset = mods ? "enemyModTables" : "keyRewards";
        const rewards = Map.groupBy(rows, row => row.rawItemCell);
        if (![...rewards.values()].some(slots => slots.length > 1)) continue;
        const parents: RawCategoricalPool[] = mods
            ? (enemiesByHeader.get(header) ?? []).filter(p => Number(p.enemyModDropChance) / 100 === trigger)
                .map(p => ({ _id: p._id, slots: p.mods }))
            : (keysByHeader.get(header) ?? []).flatMap(p => {
                const slots = p.rewards[rotation!];
                return slots ? [{ _id: p._id, slots }] : [];
            });
        // Match the entire ordered block, not the display name or rates of the
        // repeated reward alone. Projections can share those across parent IDs.
        const exactParents = parents.filter(p => p._id && p.slots.length === rows.length && p.slots.every((slot, i) =>
            (mods ? slot.modName : slot.itemName) === rows[i]!.rawItemCell && slot.chance === rows[i]!.chancePercent
            && (slot.rotation === undefined || slot.rotation === rotation)));
        if (exactParents.length !== 1) continue;
        const parent = exactParents[0]!;
        const printKey = JSON.stringify([parent._id, rows.map(quotePassBOfficialRow)]);
        if (seenPrints.has(printKey)) continue;
        seenPrints.add(printKey);
        const tableId = `${dataset}/${header}/${parent._id}${rotation ? `/${rotation}` : ""}`;
        const displayTableId = mods ? `${dataset}/Enemy Mod Drop: ${header}/${parent._id}` : tableId;
        for (const [label, slots] of rewards) {
            if (slots.length < 2) continue;
            const summed = slots.reduce((sum, slot) => sum + slot.chanceFraction!, 0);
            if (summed > 1) continue;
            const quantity = slots[0]!.quantity;
            const recordKeys = new Set(slots.map(row => parent.slots[row.rowIndex]!._id));
            const matches = sourceRoutes.filter(route => {
                const { chance, context, rewardAlias } = route;
                if (rewardAlias.value !== label || rewardAlias.scope !== "exact-source"
                    || rewardAlias.evidence.recordPath !== route.rewardItemId.slice(route.rewardItemId.indexOf(":") + 1)
                    || context.rotation !== rotation || context.stageLabel !== undefined
                    || (route.quantityMin ?? 1) !== quantity || (route.quantityMax ?? quantity) !== quantity
                    || chance.kind === "unknown" || chance.semantics !== "table-slot" || !route.evidence.some(e =>
                        e.source === "wfcd" && e.confidence === "verified" && e.dataset === `${folder}${dataset}.json`
                        && e.recordKey !== undefined && recordKeys.has(e.recordKey))) return false;
                if (mods ? context.enemyId !== sourceId || chance.kind !== "conditional"
                    || chance.trigger.kind !== "known" || chance.trigger.semantics !== "independent-roll" || chance.trigger.value !== trigger
                    : chance.kind !== "known") return false;
                if (context.tableId !== tableId && context.tableId !== displayTableId
                    && !(mods && context.tableId === "json/Mods.json" && route.evidence.some(e => e.source === "wfcd"
                        && e.confidence === "verified" && e.dataset === `${folder}modLocations.json` && e.recordKey === parent._id))) return false;
                return Math.abs(chance.value - summed) <= 8 * Number.EPSILON
                    || slots.some(slot => Math.abs(chance.value - slot.chanceFraction!) <= 8 * Number.EPSILON);
            });
            if (matches.length !== 1) continue;
            const route = matches[0]!;
            if (route.chance.kind === "unknown") continue;
            patches.set(route, patches.has(route) ? null : { chance: { ...route.chance, value: summed },
                tableId: route.context.tableId === "json/Mods.json" ? tableId : route.context.tableId!, slots });
        }
    }
    for (const [route, patch] of patches) {
        if (!patch) continue;
        route.chance = patch.chance;
        route.context.tableId = patch.tableId;
        for (const row of patch.slots) {
            const field = quotePassBOfficialRow(row);
            if (route.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.sourceUrl === OFFICIAL_DROP_TABLE_URL
                && e.recordKey === sha256 && e.locator === row.locator && e.field === field)) continue;
            route.evidence.push({ source: "official", confidence: "verified", dataset: "Digital Extremes published drop tables",
                sourceUrl: OFFICIAL_DROP_TABLE_URL, sourceRevision: `sha256:${sha256.slice(0, 12)}`, recordKey: sha256, locator: row.locator,
                field, authorityLabel: "DE Official Drop Tables" });
        }
    }
}

function reconcileExactBountyStages(routes: readonly AcquisitionRoute[], officialRows: readonly OfficialRow[], sha256: string): void {
    const fassProof = readFassResidueIdentity(loadPrimaryCorpusSafe());
    const fassSlots = fassProof ? officialRows.filter(row => row.sourceId === FASS_RESIDUE_BOUNTY && row.section === "Cambion Drift Bounty Rewards"
        && row.rotation === "A" && row.label === "5X Fass Residue" && row.stage) : [];
    if (fassProof && fassSlots.length) {
        const evidence = makePinnedWikiEvidence(fassProof.url, `revid:${fassProof.revision}`, "Module:Resources/data", fassProof.locator,
            fassProof.excerpt!, "warframe-wiki", fassProof.retrievedAtUtc);
        for (const route of routes) {
            const { context, chance } = route;
            if (route.sourceId !== FASS_RESIDUE_BOUNTY || route.rewardItemId !== FASS_RESIDUE_ID || route.sourceKind !== "mission"
                || context.rotation !== "A" || route.quantityMin !== 5 || route.quantityMax !== 5 || chance.kind !== "known"
                || chance.semantics !== "table-slot" || !fassSlots.some(row => row.stage === context.stageLabel
                    && Math.abs(row.chance - chance.value) <= 8 * Number.EPSILON)
                || route.evidence.some(e => e.locator === evidence.locator && e.sourceRevision === evidence.sourceRevision)) continue;
            route.evidence.push(evidence);
        }
    }
    const stages = readExactOpenWorldBountyStages(officialRows);
    if (stages.length === 0) return;
    const key = (source: string, rotation: string | undefined, stage: string | undefined, label: string, quantity: number) =>
        JSON.stringify([source, rotation, stage, normLabelKey(label), quantity]);
    type VerifiedSlot = { label: string; chance: number; locator: string };
    const payouts = new Map<string, VerifiedSlot[]>();
    for (const stage of stages) for (const [index, row] of stage.entries()) {
        const parsed = parseQuantityLabel(row.label);
        const signature = key(row.sourceId, row.rotation, row.stage, parsed?.rewardLabel ?? row.label, parsed?.quantity ?? 1);
        const proof = { label: row.label, chance: row.chance,
            locator: `${row.section}#${row.sourceId}/Rotation ${row.rotation}/${row.stage}/row[${index}]` };
        const prior = payouts.get(signature);
        if (prior) prior.push(proof);
        else payouts.set(signature, [proof]);
    }
    const candidates = new Map<VerifiedSlot[], AcquisitionRoute[]>();
    for (const route of routes) {
        const { context, chance } = route;
        if (route.sourceKind !== "mission" || !context.bountyTier || !context.rotation || !context.stageLabel
            || chance.kind !== "known" || chance.semantics !== "table-slot" || route.costs.length || route.inputs.length
            || !route.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.sourceUrl === OFFICIAL_DROP_TABLE_URL)) continue;
        const parsed = parseQuantityLabel(route.rewardAlias.value);
        const quantity = route.quantityMin ?? parsed?.quantity ?? 1;
        if (route.quantityMax !== null && route.quantityMax !== quantity) continue;
        const slots = payouts.get(key(route.sourceId, context.rotation, context.stageLabel, parsed?.rewardLabel ?? route.rewardAlias.value, quantity));
        if (!slots || (!slots.some(slot => Math.abs(slot.chance - chance.value) <= 8 * Number.EPSILON)
            && Math.abs(slots.reduce((sum, slot) => sum + slot.chance, 0) - chance.value) > 8 * Number.EPSILON)) continue;
        const event = route.sourceId.endsWith("-ghoul-bounty") || route.sourceId.endsWith("-plague-star");
        if (context.isEvent === true && !event) continue;
        const group = candidates.get(slots);
        if (group) group.push(route);
        else candidates.set(slots, [route]);
    }
    for (const [slots, group] of candidates) {
        if (group.length !== 1) continue;
        const route = group[0]!;
        const ghoul = route.sourceId.endsWith("-ghoul-bounty");
        const plague = route.sourceId.endsWith("-plague-star");
        if (slots.length === 1 && !ghoul && !plague) continue;
        if (ghoul || plague) {
            const event = ghoul ? "Ghoul Purge" : "Operation: Plague Star";
            const page = loadPrimaryCorpusSafe()?.getPageObservation("warframe_wiki", event);
            const intro = page?.fullAcquisitionSections.find(s => s.headingPath === "Lead");
            const line = intro?.wikitext.split("\n").find(text => text.startsWith(`'''${event}''' is a re`) && text.includes("event"));
            if (page?.resolvedTitle !== event || !page.permanentUrl || !page.revid || !page.sha256 || !intro || !line) continue;
            route.context = { ...route.context, isEvent: true, availabilityWindow: event };
            if (!route.evidence.some(e => e.sourceUrl === page.permanentUrl && e.locator === intro.locator)) route.evidence.push(
                makePinnedWikiEvidence(page.permanentUrl, `revid:${page.revid}`, event, intro.locator, line, "warframe-wiki", page.retrievedAtUtc));
        }
        route.availability = "available";
        route.chance = { kind: "known", semantics: "table-slot", value: slots.reduce((sum, slot) => sum + slot.chance, 0) };
        for (const { label, chance, locator } of slots) if (!route.evidence.some(e => e.source === "official" && e.locator === locator)) {
            route.evidence.push({ source: "official", confidence: "verified", dataset: "Digital Extremes published drop tables",
                sourceUrl: OFFICIAL_DROP_TABLE_URL, sourceRevision: `sha256:${sha256.slice(0, 12)}`, locator,
                field: `${label} (${(chance * 100).toFixed(2)}%)`, authorityLabel: "DE Official Drop Tables" });
        }
    }
}

function attachConclaveMatchEvidence(routes: readonly AcquisitionRoute[], corpus: OnlineAcquisitionCorpus): void {
    const title = "Conclave/Rewards";
    const page = corpus.getPageObservation("warframe_wiki", title);
    const lead = page?.fullAcquisitionSections.find(section => section.headingPath === "Lead");
    const shared = lead?.wikitext.split("\n").find(line => line.includes("These rewards are offered to players at the end of any Conclave match."));
    if (page?.resolvedTitle !== title || !page.permanentUrl || !page.revid || !page.sha256 || !lead || !shared) return;
    const evidence = makePinnedWikiEvidence(page.permanentUrl, `revid:${page.revid}`, title, lead.locator, shared,
        "warframe-wiki", page.retrievedAtUtc);
    for (const route of routes) {
        if (route.sourceId !== "data:conclave" || route.sourceKind !== "mission" || route.context.tableId !== "conclave/match-rewards"
            || route.context.gameMode !== "Conclave" || !/^conclave-(?:match|resource):/.test(route.id)
            || !route.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.recordKey === "Missions")
            || route.evidence.some(e => e.sourceUrl === evidence.sourceUrl && e.locator === evidence.locator)) continue;
        route.evidence.push(evidence);
    }
}

function reconcilePinnedPageShops(
    collector: RouteCollector, routes: readonly AcquisitionRoute[], lookup: CatalogNameLookup,
    exportRecipes: Record<string, unknown>, protectedItems: ReadonlySet<string> | undefined,
): void {
    const corpus = loadPrimaryCorpusSafe();
    if (!corpus) return;
    const pinnedEvidence = (title: string, ref: PassBPrimarySourceRef) => makePinnedWikiEvidence(ref.url, `revid:${ref.revision}`,
        title, ref.locator, ref.excerpt!, "warframe-wiki", ref.retrievedAtUtc);
    const existingByItem = new Map<string, AcquisitionRoute[]>();
    for (const list of [routes, collector.emitted]) for (const route of list) {
        if (route.sourceId !== ACRITHIS_SOURCE && route.sourceId !== "data:market/platinum") continue;
        const group = existingByItem.get(route.rewardItemId);
        if (group) group.push(route);
        else existingByItem.set(route.rewardItemId, [route]);
    }
    const payout = { quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], availability: "available" } as const;
    for (const { label, title, amount, ref } of readSyandanaBundleOffers(corpus.getPageObservation("warframe_wiki", "Syandana"))) {
        const ids = resolveAllCatalogIdsByLabel(label, lookup, collector.catalogById, exportRecipes, "items");
        if (ids.length !== 1 || !ids[0]!.startsWith("items:/Lotus/Upgrades/Skins/Scarves/")) continue;
        const rewardItemId = ids[0]!;
        const exact = existingByItem.get(rewardItemId)?.filter(route => getShippedMarketBundleTitle(route) === title);
        const evidence = pinnedEvidence("Syandana", ref);
        if (exact?.length) {
            const prior = exact[0]!;
            if (exact.length === 1 && !prior.inputs.length && prior.costs.length === 1
                && prior.costs[0]!.currencyId === "currency:platinum" && prior.costs[0]!.amount === amount
                && !prior.evidence.some(e => e.locator === ref.locator && e.sourceUrl === ref.url)) prior.evidence.push(evidence);
            continue;
        }
        // The seasonal bundle's separate builder carries the official event accessibility proof.
        if (protectedItems?.has(rewardItemId) || title === "Day of the Dead VI: Complete Collection") continue;
        pushSupplementRoute(collector, "verified-primary-market-bundle", { ...payout, inputs: [], alias: label,
            rewardItemId, sourceId: "data:market/platinum", sourceKind: "market",
            context: { vendorId: "data:market/platinum", locationLabel: "In-Game Market (Bundles)", variant: `${title} — Full bundle price` },
            costsDisposition: "partially-known", costs: [{ currencyId: "currency:platinum", amount }],
            prerequisitesDisposition: "none", prerequisites: [], evidence: [evidence],
        });
    }
    for (const { label, ref } of readAcrithisDailyScenes(corpus.getPageObservation("warframe_wiki", "Acrithis"))) {
        const ids = resolveAllCatalogIdsByLabel(label, lookup, collector.catalogById, exportRecipes, "items");
        if (ids.length !== 1 || !ids[0]!.startsWith("items:/Lotus/") || protectedItems?.has(ids[0]!)) continue;
        const rewardItemId = ids[0]!;
        if (existingByItem.get(rewardItemId)?.some(route => route.sourceId === ACRITHIS_SOURCE
            && route.context.stageLabel === ACRITHIS_DAILY_SCENE_STAGE)) continue;
        pushSupplementRoute(collector, "verified-primary-acrithis-scene", { ...payout, inputs: [], alias: label,
            rewardItemId, sourceId: ACRITHIS_SOURCE, sourceKind: "vendor",
            context: { vendorId: ACRITHIS_SOURCE, locationLabel: "Acrithis, Dormizone / Duviri", stageLabel: ACRITHIS_DAILY_SCENE_STAGE,
                availabilityWindow: "Daily rotating Acrithis stock" },
            costsDisposition: "unknown", costs: [], repeatability: "daily",
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }],
            evidence: [pinnedEvidence("Acrithis", ref)],
        });
    }
}

const VESPER_RELAY = "data:node/venus/vesper-relay";
const FORNAX_LEGACY_BOUNTIES: Readonly<Record<string, true>> = {
    "data:bounty/tau/elder-rustgarden": true, "data:bounty/tau/lastbloom-lounge": true, "data:bounty/tau/manifold-90bf": true,
};

type PayoutExport = { name?: string; productCategory?: string; fillRate?: number };

function scopedCanonicalId(catalog: Readonly<Record<string, unknown>>, id: string): string {
    const canonical = getCanonicalCatalogId(id);
    const candidate = catalog[canonical] ? canonical : id;
    // A mod is often also imported into the general item catalogue. Only the
    // same asset path and display name establish the namespace alias.
    if (!candidate.startsWith("items:/Lotus/")) return candidate;
    const mod = `mods:${candidate.slice("items:".length)}`;
    const display = getCatalogDisplayName(catalog, candidate, "");
    return display && display === getCatalogDisplayName(catalog, mod, "") ? mod : candidate;
}

function scopedCatalogResolver(catalog: Readonly<Record<string, unknown>>, lookup: CatalogNameLookup,
    recipes: Record<string, unknown>, mods: Readonly<Record<string, Record<string, unknown>>> | undefined): Pick<CatalogResolverContext, "resolveLabel" | "resolvePath"> {
    const resolve = (ids: string[]): CatalogResolutionResult => ({
        canonicalId: ids.length === 1 ? ids[0]! : null, candidateIds: ids,
        resolutionStatus: ids.length === 1 ? "resolved_exact" : ids.length ? "ambiguous_candidates" : "unmatched_label",
        resolutionNote: "Exact generated catalog path or unique indexed payout label.",
    });
    const canonicalize = (ids: readonly string[]) => [...new Set(ids.filter(id => catalog[id] && !isNonPlayableCatalogRecord(id))
        .map(id => scopedCanonicalId(catalog, id)))];
    return {
        resolvePath: path => {
            for (const unwrapped of unwrapStoreItemPaths(path).candidates) {
                const ids = canonicalize([`items:${unwrapped}`, `mods:${unwrapped}`]);
                if (ids.length) return resolve(ids);
            }
            return resolve([]);
        },
        resolveLabel: (label, options) => {
            const quantity = parseQuantityLabel(label);
            const baseLabel = quantity?.rewardLabel ?? label;
            const preferred = options?.preferredNamespace ?? (options?.sourceKey === HUNHOW_SOURCE
                || options?.sourceKey === "data:vendor/tau/catulast/arcanes"
                || options?.sourceKey && Object.hasOwn(TEMPORAL_REWARD_POOLS, options.sourceKey) ? "mods" : undefined);
            const relic = /^((?:Lith|Meso|Neo|Axi|Requiem|Vanguard) [A-Z0-9]+) Relic \((Intact|Exceptional|Flawless|Radiant)\)$/.exec(baseLabel);
            let ids = canonicalize(resolveAllCatalogIdsByLabel(relic ? `${relic[1]} ${relic[2]}` : baseLabel, lookup, catalog, recipes, preferred));
            if (ids.length > 1 && options?.sourceKey === "data:nightwave/cred-offerings") {
                const recipes = ids.filter(id => !id.includes("/Conversion") && id.endsWith("Blueprint"));
                if (recipes.length === 1) ids = recipes;
            }
            if (ids.length !== 1) {
                const exactPath = mods?.[baseLabel]?.InternalName;
                const pinnedMod = typeof exactPath === "string" ? canonicalize([`mods:${exactPath}`, `items:${exactPath}`]) : [];
                const standard = ids.length > 1 ? resolveVerifiedStandardModIdentity(baseLabel, ids) : null;
                if (pinnedMod.length === 1 && (ids.length === 0 || ids.includes(pinnedMod[0]!))) ids = pinnedMod;
                else if (standard) ids = [standard.id];
            }
            return { parsed: { quantity: quantity?.quantity ?? 1, baseLabel }, resolution: resolve(ids) };
        },
    };
}

function occurrenceWikiEvidence(ref: PassBPrimarySourceRef, label: string): SourceEvidence {
    const title = ref.locator.split("#", 1)[0]!;
    return { ...makePinnedWikiEvidence(ref.url, `revid:${ref.revision}`, title, ref.locator, ref.excerpt ?? label,
        "warframe-wiki", ref.retrievedAtUtc), recordKey: ref.sha256 };
}

const REGISTERED_SOURCE_ALIAS: Readonly<Record<string, string>> = {
    "data:syndicate/arbiters-of-hexis-medallions": "data:syndicate/arbiters-medallions",
    "data:syndicate/the-perrin-sequence-medallions": "data:syndicate/perrin-sequence-medallions",
};
const PHASE_THREE = "data:bounty/solaris/level-40-60-profittaker-phase-3";
const AMIR = "data:vendor/hollvania/amir";
const WOLF_HUNT = "data:alert/wolf-hunt-2019-1";
const SCARLET_SPEAR = "data:events/scarlet-spear";
const SNIPETRON_VANDAL = "items:/Lotus/Types/Recipes/Weapons/SnipetronVandalBlueprint";
const COMMANDEERED_PRIMES = "data:activity/steel-path/perita-commandeered";
const FIRST_WEAPON_GRANTS: Readonly<Record<string, true>> = {
    "items:/Lotus/Types/Sentinels/SentinelWeapons/PrismaBurstLaserPistol": true,
    "items:/Lotus/Types/Friendly/Pets/MoaPets/MoaPetComponents/HextraWeapon": true,
};
const ARCHIVED_PERSONAL_PAYOUT_IDS: Readonly<Record<string, AcquisitionRoute["sourceKind"] | undefined>> = {
    "items:/Lotus/Types/Items/RelayRebuild/PhaseThreeEarthEssence": "event",
    "items:/Lotus/Types/Recipes/Components/RelayThermicStrutBlueprint": "event",
    "items:/Lotus/Types/Recipes/WarframeRecipes/NezhaBlueprint": "market",
};
const DOCUMENTED_ACTIVITY_KINDS: Readonly<Record<string, AcquisitionRoute["sourceKind"] | undefined>> = {
    "data:enemy-item/prosecutors": "enemy",
    "data:quest/the-limbo-theorem": "quest",
    "data:openworld/deimos/orokin-vault": "other",
    "data:events/thermia-fractures": "event",
    "data:events/fomorian-sabotage": "event",
    "data:node/murex/20-sentients": "mission",
    "data:activity/fables-frontiers/weekly-exterminate": "mission",
    "data:key/baro-voidsignal": "mission",
    "data:events/razorback-armada": "event",
    "data:container/storage-containers": "other",
    "data:tokens/deimos/mother": "mission",
};

function activityPayoutKind(occ: IndependentOpportunityOccurrence): AcquisitionRoute["sourceKind"] | undefined {
    switch (occ.section) {
        case "DocumentedActivityPayouts": return DOCUMENTED_ACTIVITY_KINDS[occ.sourceId];
        case "EternaAdversaryDrops": return "enemy";
        case "EternaMarketPack": return "market";
        case "FassResidueDeposits": case "QuinnBountyQuills": case "MelicaCachePayouts":
        case "DailyTributeFirstBlueprints": case "EquipmentUnlockGrants": case "LandingCraftAirSupportUnlocks": return "other";
        case "KuvaHarvestRewards": case "ShrineDefensePearls": case "GarnetCompletionRewards": return "mission";
        case "DogDaysMissionPearls": case "CommunityCampaignPayouts": return "event";
        case "AmirFablesOffers": return "vendor";
        case "ArchivedOperationPayouts": return occ.sourceId === WOLF_HUNT ? "alert" : occ.sourceId === SCARLET_SPEAR && occ.rawReward === "OpLink" ? "vendor" : undefined;
        case "ArchivedPersonalPayouts": return occ.canonicalId ? ARCHIVED_PERSONAL_PAYOUT_IDS[occ.canonicalId] : undefined;
        case "FalseProfitBlueprintOffers": return "market";
        case "InvasionBattlePay": return occ.canonicalId === SNIPETRON_VANDAL ? "invasion" : undefined;
        case "SteelEssenceActivities": return occ.sourceId === COMMANDEERED_PRIMES ? "enemy" : undefined;
        case "SentinelDefaultWeapons": return occ.canonicalId && FIRST_WEAPON_GRANTS[occ.canonicalId] ? "other" : undefined;
    }
}

function buildScopedPayoutSpec(occ: IndependentOpportunityOccurrence, sha: string): SupplementRouteSpec | undefined {
    const activityKind = activityPayoutKind(occ);
    const timeLimited = occ.section === "PrimeSyandanaAccess" || occ.section === "NaberusSeasonalOffers"
        || occ.section === "SeasonalMarketSyandanas" || occ.section === "SyandanaMarketBundles" || occ.section === "GalleonOfGhoulsInbox";
    if (occ.resolutionStatus !== "resolved_exact" || !occ.canonicalId || occ.duplicateOfOccurrenceId || occ.archiveOnly
        || (!activityKind && occ.availability === "retired") || (!timeLimited && occ.availability === "historical")) return;
    const fornaxTutorial = occ.section === "TauFornaxBounties" && occ.availabilityWindow?.startsWith(TAU_FORNAX_TUTORIAL_WINDOW);
    const canonicalSource = fornaxTutorial ? TAU_QUEST_SOURCE : occ.section === "AmirFablesOffers" ? AMIR : passBOpportunitySourceKey(occ);
    const sourceId = REGISTERED_SOURCE_ALIAS[canonicalSource] ?? canonicalSource;
    const evidence = occ.primarySources?.map(ref => occurrenceWikiEvidence(ref, occ.rawReward)) ?? [];
    const regional = occ.regionalMissionEvidence;
    const regionalEntry = regional?.itemEntry;
    const stageScoped = occ.section === "DocumentedActivityPayouts" &&
        (sourceId === "data:quest/the-limbo-theorem" || sourceId === "data:activity/fables-frontiers/weekly-exterminate");
    if (regional) for (const ref of [regional.selection, regional.membership, regional.access]) {
        evidence.push(occurrenceWikiEvidence({ ...ref, url: ref.permanentUrl }, occ.rawReward));
    }
    for (const row of occ.publishedRows ?? []) evidence.push({
        source: "official", dataset: "Digital Extremes published drop tables", sourceUrl: OFFICIAL_DROP_TABLE_URL,
        sourceRevision: `sha256:${sha}`, recordKey: sha, locator: row.locator, field: row.excerpt,
        authorityLabel: "DE Official Drop Tables", confidence: "verified",
    });
    if (occ.patchSource) {
        const { url, locator, revision, excerpt, sha256 } = occ.patchSource;
        evidence.push({ source: "official", dataset: locator.split("#", 1)[0]!, sourceUrl: url, sourceRevision: revision, recordKey: sha256,
            locator, field: excerpt, authorityLabel: url.startsWith("https://www.warframe.com/en/news/") ? "DE Official Announcement" : "DE Official Patch Notes",
            confidence: "verified" });
    }
    if (occ.section === "SentinelDefaultWeapons" && activityKind) {
        const path = occ.acquisitionParentId?.slice("items:".length);
        if (!path || !occ.exportLocator?.startsWith(`ExportSentinels.json#${path}.defaultWeapon`)) return;
        evidence.push({ source: "public-export", dataset: "Warframe Public Export: ExportSentinels.json",
            sourceRevision: "8ca032d0c3379476c8623d7361ad057a569d0ecc", recordPath: path,
            locator: `ExportSentinels.json#${path}.defaultWeapon`, field: `defaultWeapon: ${occ.canonicalId.slice("items:".length)}`,
            authorityLabel: "DE Public Export", confidence: "verified" });
    } else if (occ.exportLocator || occ.exportRecipePricePath) {
        const locator = occ.exportLocator ?? `ExportRecipes.json#${occ.exportRecipePricePath}.creditsCost`;
        const name = locator.split("#", 1)[0]!;
        const field = occ.exportRecipePricePath ? `${occ.rawReward} — ${occ.costs?.[0]?.amount} Credits (creditsCost)` : occ.rawReward;
        evidence.push({ source: "public-export", dataset: `Warframe Public Export: ${name}`, locator, field,
            ...(occ.unwrappedPath || occ.exportRecipePricePath ? { recordPath: occ.unwrappedPath ?? occ.exportRecipePricePath } : {}),
            authorityLabel: "DE Public Export", confidence: "verified" });
    }
    if (!evidence.length) return;
    const costs: AcquisitionRoute["costs"] = [];
    const inputs: AcquisitionRoute["inputs"] = [];
    for (const cost of occ.costs ?? []) {
        if (!cost.consumed || cost.currencyOrItemId === null || cost.amount === null) return;
        if ((occ.section === "FactionInitiationRewards" || regionalEntry) && cost.kind === "item") {
            inputs.push({ itemId: cost.currencyOrItemId, count: cost.amount });
        } else costs.push({ currencyId: cost.currencyOrItemId, amount: cost.amount });
    }
    if (occ.section === "EnemyEncounterRewards" && occ.entryFee?.consumed && occ.entryFee.canonicalItemId) {
        inputs.push({ itemId: occ.entryFee.canonicalItemId, count: occ.entryFee.count });
    }
    const prerequisites = fornaxTutorial ? [] : occ.prerequisiteIds?.map(sourcePrerequisiteGate) ?? [];
    const context: AcquisitionRoute["context"] = {
        ...(occ.stage ? { stageLabel: occ.stage } : {}), ...(occ.rotation ? { rotation: occ.rotation } : {}),
        ...(occ.gameMode ? { gameMode: occ.gameMode } : {}), ...(occ.sourceLocation ? { locationLabel: occ.sourceLocation } : {}),
        ...(occ.sourceVariant ? { variant: occ.sourceVariant } : {}), ...(occ.availabilityWindow ? { availabilityWindow: occ.availabilityWindow } : {}),
        ...(occ.sourceNodeId ? { nodeId: occ.sourceNodeId } : {}), ...(occ.isEvent !== undefined ? { isEvent: occ.isEvent } : {}),
    };
    let sourceKind: AcquisitionRoute["sourceKind"] = "other";
    let repeatability: AcquisitionRoute["repeatability"];
    if (activityKind) {
        sourceKind = activityKind;
        if (sourceKind === "vendor") context.vendorId = sourceId;
        if (sourceKind === "enemy") context.enemyId = sourceId;
        if (occ.sourceVariant === "Normal" || occ.sourceVariant === "Steel Path") context.difficulty = occ.sourceVariant;
        switch (occ.section) {
            case "EternaMarketPack":
                context.variant = `Bundle: ${occ.marketBundleTitle}`;
                context.locationLabel = occ.marketBundleTitle;
                break;
            case "SentinelDefaultWeapons":
                prerequisites.push({ kind: "item-balance", id: occ.acquisitionParentId!, minimum: 1 });
                repeatability = "one-time";
                break;
            case "EquipmentUnlockGrants": case "LandingCraftAirSupportUnlocks": case "DailyTributeFirstBlueprints":
                repeatability = "one-time";
                break;
            case "DogDaysMissionPearls": case "FalseProfitBlueprintOffers": repeatability = "event-limited"; break;
            case "InvasionBattlePay":
                context.locationLabel = "Invasion";
                context.availabilityWindow = "Active Invasion rotation";
                break;
            case "CommunityCampaignPayouts":
                context.availabilityWindow = "September 2026 campaign ended";
                repeatability = "event-limited";
                evidence.push({
                    source: "official",
                    dataset: ST_JUDE_2026_TILTIFY_CLOSURE.title,
                    sourceUrl: ST_JUDE_2026_TILTIFY_CLOSURE.url,
                    sourceRevision: ST_JUDE_2026_TILTIFY_CLOSURE.revision,
                    recordKey: ST_JUDE_2026_TILTIFY_CLOSURE.sha256,
                    locator: ST_JUDE_2026_TILTIFY_CLOSURE.locator,
                    field: ST_JUDE_2026_TILTIFY_CLOSURE.excerpt,
                    retrievedAt: ST_JUDE_2026_TILTIFY_CLOSURE.retrievedAtUtc,
                    authorityLabel: "Official Campaign Archive",
                    confidence: "verified",
                });
                break;
            case "ArchivedPersonalPayouts":
                if (occ.canonicalId === "items:/Lotus/Types/Recipes/WarframeRecipes/NezhaBlueprint") {
                    context.vendorId = sourceId;
                    context.availabilityWindow = occ.stage;
                }
                break;
            case "SteelEssenceActivities": context.difficulty = "Steel Path"; break;
            case "GarnetCompletionRewards":
                context.difficulty = occ.prerequisiteIds?.includes(PR.ACTIVITY_STEEL_PATH) ? "Steel Path" : "Normal";
                break;
            case "ArchivedOperationPayouts":
                if (sourceId === WOLF_HUNT) {
                    repeatability = "one-time";
                    prerequisites.push(sourcePrerequisiteGate("nightwave_rank_5"));
                }
                break;
            case "DocumentedActivityPayouts":
                if (sourceId === "data:events/razorback-armada") repeatability = "event-limited";
                if (sourceId === "data:activity/fables-frontiers/weekly-exterminate") repeatability = "weekly";
                if (sourceId === "data:quest/the-limbo-theorem") repeatability = "repeatable";
                break;
        }
    } else switch (occ.section) {
        case "RegionalMissionPickups":
            if (!regional || occ.chance === null || occ.triggerChance != null || occ.effectiveChance !== null) return;
            sourceKind = "mission";
            context.nodeId = sourceId;
            context.locationLabel = regional.locationLabel;
            context.isEvent = false;
            prerequisites.push(...regional.prerequisiteIds.map(sourcePrerequisiteGate));
            if (regionalEntry) {
                prerequisites.push({ kind: "item-balance", id: regionalEntry.itemId, minimum: regionalEntry.minimumHeld });
                repeatability = "repeatable";
            }
            break;
        case "NightwaveCredOfferings":
            if (!occ.primarySources?.length || occ.costs?.length !== 1 || costs[0]?.currencyId !== "currency:nightwave-cred") return;
            sourceKind = "nightwave";
            context.vendorId = sourceId;
            context.locationLabel = occ.sourceLabel;
            if (occ.stage !== "Always available") context.availabilityWindow = "Weekly Cred Offerings rotation";
            if (!prerequisites.length) prerequisites.push(sourcePrerequisiteGate(PR.ACTIVITY_NIGHTWAVE));
            break;
        case "NightwaveSeasonRankRewards":
            if (occ.availability !== "current" || !occ.isEvent || !occ.sourceVariant || !occ.stage || !occ.exportLocator) return;
            sourceKind = "nightwave";
            context.locationLabel = "Nightwave";
            repeatability = "one-time";
            break;
        case "JunctionTaskRewards":
            repeatability = "one-time";
            break;
        case "FactionMedallionSpawns":
            repeatability = "daily";
            prerequisites.push(sourcePrerequisiteGate(PR.HUB_RELAY));
            break;
        case "FactionInitiationRewards":
            repeatability = "one-time";
            break;
        case "SisterHoundBlueprints":
            repeatability = "repeatable";
            break;
        case "QuestExportedCompletionRewards":
        case "QuestStageGrants":
        case "QuestRewards":
        case "QuestBlueprintRewards":
        case "RailjackQuestArmaments":
            sourceKind = "quest";
            context.locationLabel ??= occ.sourceLabel;
            repeatability = "one-time";
            break;
        case "ThermiaMilestones":
        case "AnniversaryDexRewards":
        case "GalleonOfGhoulsInbox":
            sourceKind = "event";
            repeatability = occ.section === "AnniversaryDexRewards" ? "event-limited" : "one-time";
            break;
        case "PrimeSyandanaAccess":
            sourceKind = "market";
            if (!occ.sourceLabel?.endsWith(" Prime Access") || !occ.isEvent) return;
            context.variant = `${occ.sourceLabel} · Accessories`;
            if (occ.availability === "conditional") context.availabilityWindow = "Original Prime Access ended";
            break;
        case "PrimeSyandanaResurgence":
            sourceKind = "vendor";
            context.vendorId = sourceId;
            context.locationLabel ??= "Maroo’s Bazaar";
            break;
        case "ConstellationTalentPayouts":
            sourceKind = "mission";
            if (occ.sourceVariant === "Steel Path") context.difficulty = "Steel Path";
            break;
        case "MirrorDefenseCrystalFragments":
            sourceKind = "mission";
            context.nodeId = sourceId;
            context.locationLabel = occ.sourceLabel;
            context.difficulty = occ.prerequisiteIds?.includes(PR.ACTIVITY_STEEL_PATH) ? "Steel Path" : "Normal";
            break;
        case "LaboratoryDemolisherDrops":
            if (occ.sourceVariant !== "Normal" && occ.sourceVariant !== "Steel Path") return;
            sourceKind = "enemy";
            context.enemyId = sourceId;
            context.difficulty = occ.sourceVariant;
            break;
        case "LaboratoryResourcePickups":
            break;
        case "DeepminesCaveArt":
        case "AirSupportDefaultBlueprint":
            repeatability = "one-time";
            break;
        case "CambionCompanionRevivification":
        case "NamedEquipmentOffers":
        case "SimarisDocumentedOffers":
        case "MelicaWeaponOffers":
            sourceKind = "vendor";
            context.vendorId = sourceId;
            if (occ.section === "MelicaWeaponOffers") {
                // Receipt excerpts can select one line, so retain the price sentence as
                // its own quote as well as the complete two-line acquisition proof.
                const acquisition = occ.primarySources?.[0];
                const price = acquisition?.excerpt?.split("\n").find(line => line.startsWith("The main blueprint costs "));
                if (acquisition && price) evidence.splice(1, 0, occurrenceWikiEvidence({ ...acquisition, excerpt: price }, occ.rawReward));
            }
            break;
        case "SolarisBounties":
            if (sourceId !== PHASE_THREE || occ.availabilityWindow !== "Subsequent Completions" || occ.stage !== "Final Stage") return;
            sourceKind = "mission";
            context.bountyTier = occ.sourceLabel;
            context.stageLabel = "Subsequent Completions";
            context.refinement = /\bRelic \(Radiant\)$/.test(occ.rawReward) ? "radiant" : undefined;
            context.tableId = occ.publishedRows?.[0]?.locator;
            repeatability = "repeatable";
            break;
        case "SigmaRailjackArmaments":
            sourceKind = "clan";
            prerequisites.push(sourcePrerequisiteGate(PR.CLAN_DRY_DOCK));
            break;
        case "WikiClanResearch": {
            sourceKind = "clan";
            context.vendorId = sourceId;
            context.locationLabel = occ.sourceLabel;
            context.variant = sourceId === "data:dojo/dagaths-hollow" ? "Replicate after the room is built" : "Replicate after clan research";
            if (!prerequisites.some(p => p.id === PR.CLAN_DOJO)) prerequisites.push(sourcePrerequisiteGate(PR.CLAN_DOJO));
            const blueprintResearch = sourceId === "data:clan/tenno-lab" ? tennoLabWarframeBlueprintResearchId(occ.canonicalId) : undefined;
            prerequisites.push({ kind: "clan-research", id: blueprintResearch ?? (sourceId === "data:dojo/dagaths-hollow"
                ? "clan_room_dagaths_hollow" : `clan_research_${sourceId.split("/").at(-1)}`) });
            break;
        }
        case "SomachordVendorOffers":
        case "HunhowTalentOffers":
            sourceKind = "vendor";
            context.vendorId = sourceId;
            context.locationLabel ??= occ.sourceLabel;
            if (occ.rankRequired) {
                if (sourceId !== "data:vendor/syndicate/the-hex") return;
                prerequisites.push({ kind: "syndicate-rank", id: SY.THE_HEX, minimum: occ.rankRequired });
            }
            if (occ.availability === "rotating") context.availabilityWindow = "Rotating stock";
            if (sourceId === HUNHOW_SOURCE) context.tableId = `${occ.rawSection}/${formatCostKey(costs)}`;
            break;
        case "SomachordMarketOffers":
            if (!occ.marketBundleTitle) return;
            sourceKind = "market";
            context.vendorId = sourceId;
            context.locationLabel = occ.sourceLabel;
            context.variant = `Bundle: ${occ.marketBundleTitle}`;
            break;
        case "KinematicDateScenes":
            repeatability = "one-time";
            break;
        case "KinematicGiftOffers":
        case "HelamekChipsOffers":
        case "HelamekStandingOffers":
        case "TauStandingOffers":
        case "CatulastAyaOffers":
            sourceKind = "vendor";
            context.vendorId = sourceId;
            if (occ.section === "CatulastAyaOffers") repeatability = "weekly";
            break;
        case "ExtractorRegionPayouts":
            context.stageLabel = "Unlock all region missions and deploy a reusable extractor";
            break;
        case "LandscapeMiningPayouts":
            break;
        case "ResourceByAvatar":
            if (!occ.publishedResourceRolls || !getThumperResourceFaction(sourceId) || !occ.stage || occ.availability === "unknown") return;
            sourceKind = "enemy";
            repeatability = "repeatable";
            context.enemyId = sourceId;
            context.tableId = occ.publishedRows?.[0]?.locator;
            context.variant = publishedResourceRollVariant(occ.publishedResourceRolls);
            break;
        case "FishingCatches":
            context.locationLabel = occ.sourceLabel;
            context.availabilityWindow = occ.primarySources?.[0]?.excerpt?.split("\n").at(-1)?.match(/\(([^()]+)\)$/)?.[1];
            break;
        case "FornaxResourcePickups":
            sourceKind = "mission";
            break;
        case "TauFornaxBounties":
            sourceKind = fornaxTutorial ? "quest" : "mission";
            repeatability = fornaxTutorial ? "one-time" : "repeatable";
            context.bountyTier = occ.sourceLabel;
            context.locationLabel = occ.sourceLabel;
            context.tableId = occ.publishedRows?.[0]?.locator;
            if (!fornaxTutorial && !prerequisites.some(p => p.id === PR.TAU_QUEST)) prerequisites.push(sourcePrerequisiteGate(PR.TAU_QUEST));
            break;
        case "MissionExtraRewards": {
            const uranus = URANUS_EXTRA_NODES[sourceId];
            const ropalolyst = sourceId === ROPALOLOLYST_NODE;
            if (!uranus && !ropalolyst && sourceId !== `${VESPER_RELAY}-extra`) return;
            sourceKind = "mission";
            context.nodeId = uranus ?? (ropalolyst ? ROPALOLOLYST_NODE : VESPER_RELAY);
            context.isEvent = false;
            context.locationLabel = uranus ? "Uranus Proxima" : ropalolyst ? "The Ropalolyst, Jupiter" : "Vesper Relay, Venus";
            context.tableId = occ.publishedRows?.[0]?.locator;
            if (ropalolyst) {
                if (!occ.primarySources?.length || occ.gameMode !== "Assassination") return;
                prerequisites.push(sourcePrerequisiteGate(PR.CHIMERA_PROLOGUE));
            } else if (uranus) {
                if (!occ.primarySources?.length || occ.gameMode !== "Skirmish") return;
                prerequisites.push(sourcePrerequisiteGate(PR.JADE_SHADOWS_CONSTELLATIONS));
            } else {
                context.difficulty = "Steel Path";
                prerequisites.push(sourcePrerequisiteGate(PR.ACTIVITY_STEEL_PATH));
            }
            break;
        }
        case "Transient": {
            if (sourceId === "data:transient/the-descendia-roathe" && occ.publishedRows?.length && occ.primarySources?.length) {
                sourceKind = "mission";
                context.tableId = "transientRewards/The Descendia: Roathe/flat";
                repeatability = "repeatable";
                break;
            }
            const header = TEMPORAL_REWARD_POOLS[sourceId];
            if (!header || !occ.publishedRows?.length || !occ.primarySources?.length || occ.availability !== "rotating") return;
            sourceKind = "mission";
            context.tableId = `transientRewards/${header}/flat`;
            context.availabilityWindow = TEMPORAL_WEEKLY_WINDOW;
            repeatability = "weekly";
            break;
        }
        default: {
            const kind = RECONCILED_WIKI_PAYOUT_KINDS[occ.section];
            if (!kind) return;
            sourceKind = kind;
            if (kind === "vendor") context.vendorId = sourceId;
            if (occ.marketBundleTitle) {
                context.variant = `${occ.marketBundleTitle} — Full bundle price`;
                context.locationLabel = "In-Game Market (Bundles)";
            }
            if (["DailyTributeMilestones", "ProfitTakerInboxRewards", "TeshinCaveBlueprintOffers", "CapturaQuestUnlocks"].includes(occ.section)) repeatability = "one-time";
            if (occ.section === "NakakSynthicatorOffers") repeatability = "daily";
            if (occ.section === "AcrithisWeeklyOffers") repeatability = "weekly";
            if (occ.isEvent) repeatability = "event-limited";
            if (occ.section === "EnemyEncounterRewards" && sourceId === "data:node/eris-mortem/oestrus"
                && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/SyringeComponent" && occ.availability === "current") {
                repeatability = "repeatable";
            }
            if (occ.section === "DuviriLandscapePayouts") context.difficulty = occ.sourceVariant;
            break;
        }
    }
    // The listed invasion pays once the winning requirement (three missions on the listed side) is met.
    const guaranteed = occ.chanceSemantics === "vendor_offer" || occ.chanceSemantics === "market_offer" || occ.chanceSemantics === "deterministic"
        || (activityKind === "invasion" && occ.canonicalId === SNIPETRON_VANDAL);
    const chance: AcquisitionRoute["chance"] = guaranteed ? { kind: "known", value: 1, semantics: "guaranteed" }
        : regional && occ.chance !== null ? { kind: "conditional", value: occ.chance, semantics: "table-slot",
            condition: "Selection after an enemy or container rolls a regional pickup",
            trigger: { kind: "unknown", reason: "The enemy or container's initial pickup roll is not published." } }
        : occ.chance === null ? occ.publishedResourceRolls
            ? { kind: "unknown", reason: "The published slot and roll count do not establish the probability of receiving this resource on one defeat.", reasonCode: "unresolved" }
            : { kind: "unknown", reason: "The source does not publish a fixed probability for this payout.", reasonCode: "not-published" }
        : occ.publishedResourceRolls && occ.triggerChance != null ? { kind: "conditional", value: occ.chance, semantics: "table-slot",
            condition: "Resource selection after the published enemy roll", trigger: { kind: "known", value: occ.triggerChance, semantics: "independent-roll" } }
        : { kind: "known", value: occ.chance, semantics: occ.chanceSemantics === "independent_roll" ? "independent-roll" : "table-slot" };
    return { alias: occ.section === "SolarisBounties" ? occ.rawReward : occ.parsed.baseLabel, rewardItemId: occ.canonicalId, sourceId, sourceKind, context, chance,
        quantityMin: occ.unknownQuantity ? null : occ.parsed.quantity, quantityMax: occ.unknownQuantity ? null : occ.parsed.quantityMax ?? occ.parsed.quantity,
        inputDisposition: inputs.length ? "known" : "none", inputs, costs,
        costsDisposition: occ.costsDisposition ?? (occ.section === "PrimeSyandanaAccess" ? "unknown"
            : occ.marketBundleTitle && occ.section !== "EternaMarketPack" ? "partially-known" : costs.length ? "known" : "none"),
        prerequisites, prerequisitesDisposition: (regional && !regionalEntry) || stageScoped || occ.section === "ExtractorRegionPayouts"
            || occ.publishedResourceRolls ? "partially-known" : prerequisites.length ? "known" : "none",
        availability: (regional && !regionalEntry) || occ.availability === "unknown" ? "unknown"
                : occ.availability === "retired" || occ.section === "CommunityCampaignPayouts" ? "retired"
                : timeLimited && (occ.availability === "historical" || occ.availability === "conditional") ? "temporarily-unavailable" : "available",
        ...(repeatability ? { repeatability } : {}), evidence, exactListing: true,
        discriminator: JSON.stringify([occ.poolKey, occ.rawReward, occ.publishedRows?.[0]?.locator, occ.slotIndex]) };
}

function hasPinnedSeasonalMarketEvidence(route: AcquisitionRoute): boolean {
    return route.evidence.some(e => e.source === "official" && e.confidence === "verified"
        && e.sourceUrl === "https://www.warframe.com/en/patch-notes/pc/37-0-0"
        && e.field === "Limited-time Day of the Dead Market collection");
}
function existingScopedPayout(occ: IndependentOpportunityOccurrence, spec: SupplementRouteSpec, route: AcquisitionRoute): boolean {
    const { context } = route;
    if (activityPayoutKind(occ)) {
        if (route.rewardItemId !== spec.rewardItemId || route.sourceId !== spec.sourceId || context.rotation || route.inputs.length) return false;
        // The open-world tierless form is the old Normal route, not the second payout.
        if (occ.section === "QuinnBountyQuills" || occ.section === "ShrineDefensePearls")
            return (context.variant ?? context.difficulty ?? "Normal") === spec.context.variant;
        if (occ.section === "GarnetCompletionRewards")
            return (context.difficulty ?? "Normal") === spec.context.difficulty && route.quantityMin === spec.quantityMin;
        if (occ.section === "DogDaysMissionPearls") return context.stageLabel === spec.context.stageLabel;
        if (occ.section === "EternaMarketPack") return getShippedMarketBundleTitle(route) === occ.marketBundleTitle
            || context.locationLabel === occ.marketBundleTitle && formatCostKey(route.costs) === formatCostKey(spec.costs);
        // Each other reviewed item/source pair here has one payout; the pinned slot replaces its former generic projection.
        return route.sourceKind === spec.sourceKind || route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts";
    }
    const implicitEvent = (occ.section === "ThermiaMilestones" || occ.section === "AnniversaryDexRewards") && route.sourceKind === "event"
        && context.isEvent === undefined && route.chance.kind === "known" && route.chance.value === 1;
    const implicitNightwave = occ.section === "NightwaveSeasonRankRewards" && route.sourceKind === "nightwave"
        && context.isEvent === undefined && context.availabilityWindow === `Active Nightwave: ${spec.context.variant} series`;
    if (!implicitEvent && !implicitNightwave && (context.isEvent ?? false) !== (spec.context.isEvent ?? false)
        || route.availability === "retired" || route.availability === "temporarily-unavailable" && spec.availability !== "temporarily-unavailable") return false;
    const sameSource = passBShippedRouteSourceKey(route) === passBOpportunitySourceKey(occ) || route.sourceId === spec.sourceId;
    const oldAya = occ.section === "CatulastAyaOffers" && sameSource && context.vendorId === "catulast"
        && context.variant === `${spec.quantityMin} Aya bundle` && context.locationLabel === "World-Seeder Oasis, Perita"
        && context.availabilityWindow === "Weekly purchase limit"
        && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.dataset === "Warframe Update 45: Tau" && e.recordKey === "New Aya Source");
    const oldTakkatamma = spec.sourceId === "data:vendor/tau/takkatamma" && context.vendorId === spec.sourceId
        && context.locationLabel === "Takkatamma, Lastbloom Lounge (Fornax)";
    const exactQty = (route.quantityMin ?? spec.quantityMin) === spec.quantityMin && (route.quantityMax ?? spec.quantityMax) === spec.quantityMax;
    switch (occ.section) {
        case "RegionalMissionPickups": {
            const entry = occ.regionalMissionEvidence?.itemEntry;
            return sameSource && route.sourceKind === "mission" && context.nodeId === spec.context.nodeId
                && !context.rotation && !context.difficulty && !route.costs.length && exactQty
                && (entry ? context.stageLabel === MERROW_STAGE_LABEL
                    && route.inputs.length === 1 && route.inputs[0]?.itemId === entry.itemId && route.inputs[0]?.count === entry.consumedOnCompletion
                    && route.evidence.some(e => e.dataset === "Warframe Wiki: Region Resource")
                    : context.stageLabel === REGIONAL_MISSION_PICKUP_STAGE && !route.inputs.length);
        }
        case "NightwaveCredOfferings":
            return sameSource && route.sourceKind === "nightwave" && !route.inputs.length && exactQty
                && (context.stageLabel !== "Always available" || occ.stage === context.stageLabel)
                && (formatCostKey(route.costs, route.inputs) === formatCostKey(spec.costs)
                    || !route.costs.length && route.costsDisposition === "unknown" && !context.tableId);
        case "NightwaveSeasonRankRewards":
            return sameSource && route.sourceKind === "nightwave" && !route.costs.length && !route.inputs.length && exactQty
                && (context.stageLabel === spec.context.stageLabel && context.variant === spec.context.variant
                    || !!spec.context.variant && context.availabilityWindow === `Active Nightwave: ${spec.context.variant} series`
                        && context.stageLabel?.startsWith(`${spec.context.stageLabel} Reward (`) === true);
        case "FactionMedallionSpawns":
            return sameSource && route.sourceKind === "other" && !route.costs.length && !route.inputs.length && exactQty
                && context.stageLabel === spec.context.stageLabel && context.availabilityWindow === spec.context.availabilityWindow;
        case "FactionInitiationRewards":
            return sameSource && route.id.startsWith("route:first-faction-sigil/") && exactQty
                && formatCostKey(route.costs, route.inputs) === formatCostKey(spec.costs, spec.inputs);
        case "SisterHoundBlueprints":
        case "JunctionTaskRewards":
            return sameSource && route.sourceKind === "other" && !route.inputs.length && !route.costs.length && exactQty && !context.rotation;
        case "QuestStageGrants":
        case "QuestExportedCompletionRewards":
        case "QuestRewards":
        case "QuestBlueprintRewards":
        case "RailjackQuestArmaments":
            return sameSource && route.sourceKind === "quest" && !route.inputs.length && !route.costs.length && exactQty
                && (!context.stageLabel || !spec.context.stageLabel || context.stageLabel === spec.context.stageLabel
                    || route.id.startsWith("route:wave3-4/") || occ.rawReward === "Balanced Posture" && route.id.startsWith("route:reaudit-v2/"));
        case "CambionCompanionRevivification":
            return sameSource && route.sourceKind === "vendor" && !route.inputs.length && !route.costs.length
                && !context.rotation && (!context.stageLabel || context.stageLabel === spec.context.stageLabel);
        case "NamedEquipmentOffers":
            return sameSource && route.sourceKind === "vendor" && exactQty && !route.id.startsWith("route:forma-progression/")
                && (!context.rotation || context.rotation === "Steel Path Honors" && spec.sourceId === "data:vendor/steel-path/teshin"
                    && context.availabilityWindow === spec.context.availabilityWindow)
                && formatCostKey(route.costs, route.inputs) === formatCostKey(spec.costs, spec.inputs)
                && (!context.availabilityWindow || context.availabilityWindow === spec.context.availabilityWindow);
        case "DuviriMawFeeding":
            return sameSource && route.sourceKind === "other" && route.chance.kind === "unknown" && !route.costs.length && !route.inputs.length
                && (!context.stageLabel || context.stageLabel === "Maw Feeding" || context.stageLabel === spec.context.stageLabel);
        case "AirSupportDefaultBlueprint":
            return sameSource && route.sourceKind === "other" && !route.costs.length && !route.inputs.length && !context.rotation;
        case "DeepminesCaveArt":
            return sameSource && route.sourceKind === "other" && !route.costs.length && !route.inputs.length
                && context.stageLabel === spec.context.stageLabel && context.locationLabel === spec.context.locationLabel;
        case "SimarisDocumentedOffers":
        case "MelicaWeaponOffers":
            return sameSource && route.sourceKind === "vendor" && !route.inputs.length && exactQty && !context.rotation
                && (formatCostKey(route.costs, route.inputs) === formatCostKey(spec.costs) || !route.costs.length && route.costsDisposition === "unknown")
                && (!context.availabilityWindow || context.availabilityWindow === spec.context.availabilityWindow);
        case "LaboratoryDemolisherDrops":
            return sameSource && route.sourceKind === "enemy" && context.nodeId === spec.context.nodeId
                && context.difficulty === spec.context.difficulty && !route.inputs.length && !route.costs.length && exactQty;
        case "LaboratoryResourcePickups":
            return sameSource && route.sourceKind === "other" && context.stageLabel === spec.context.stageLabel && !route.inputs.length && !route.costs.length;
        case "SolarisBounties":
            if (!sameSource || route.sourceKind !== "mission" || !["Subsequent Completions", "Final Stage"].includes(context.stageLabel ?? "")
                || !route.evidence.some(e => e.source === "official" && e.confidence === "verified")) return false;
            break;
        case "AnniversaryDexRewards":
        case "ThermiaMilestones":
            return sameSource && route.sourceKind === "event" && exactQty && !route.costs.length && !route.inputs.length
                && (!context.stageLabel || context.stageLabel === spec.context.stageLabel)
                && route.chance.kind === "known" && route.chance.value === 1 && route.chance.semantics === "guaranteed";
        case "GalleonOfGhoulsInbox":
            return sameSource && route.id.startsWith("route:galleon-of-ghouls/inbox/") && route.sourceKind === "event" && exactQty
                && context.stageLabel === spec.context.stageLabel && !route.costs.length && !route.inputs.length;
        case "PrimeSyandanaAccess":
        case "PrimeSyandanaResurgence":
            return sameSource && route.id.startsWith("route:prime-syandana/") && route.sourceKind === spec.sourceKind && exactQty
                && (!spec.context.variant || route.context.variant === spec.context.variant)
                && formatCostKey(route.costs, route.inputs) === formatCostKey(spec.costs);
        case "ConstellationTalentPayouts":
            return sameSource && route.sourceKind === "mission" && exactQty && context.difficulty === spec.context.difficulty
                && (context.stageLabel === spec.context.stageLabel
                    || route.chance.kind === "unknown" && context.variant === spec.context.variant && spec.quantityMin === null)
                && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
                    && e.dataset === "Warframe Update 43: Jade Shadows: Constellations");
        case "MirrorDefenseCrystalFragments":
            return sameSource && route.id.startsWith("route:tyana-fragment/") && route.sourceKind === "mission" && exactQty
                && context.stageLabel === spec.context.stageLabel && context.difficulty === spec.context.difficulty;
        case "SeasonalMarketSyandanas":
        case "SyandanaMarketBundles":
            return sameSource && route.sourceKind === "market" && exactQty && !context.rotation
                && getShippedMarketBundleTitle(route) === occ.marketBundleTitle && !route.prerequisites.length
                && formatCostKey(route.costs, route.inputs) === formatCostKey(spec.costs);
        case "WikiClanResearch":
            return route.sourceKind === "clan" && (sameSource || route.sourceId === "data:dojo/research"
                && (context.vendorId === spec.sourceId || context.vendorId === undefined && !context.locationLabel?.includes("Lab")))
                && (!context.vendorId || context.vendorId === spec.sourceId) && !route.inputs.length && !context.rotation
                && (formatCostKey(route.costs) === formatCostKey(spec.costs)
                    || occ.costsDisposition === "unknown" && route.id.startsWith("route:reaudit-v2/") && spec.sourceId === "data:dojo/bash-lab"
                    || route.sourceId === "data:dojo/research" && route.evidence.some(e => e.source === "public-export"
                        && e.recordPath === route.rewardItemId.slice("items:".length) && e.dataset === "Warframe Public Export: ExportRecipes.json"
                        && e.field === "Exact blueprint result, excludeFromMarket and replication price")
                    || occ.costsDisposition === "unknown" && occ.rawReward.startsWith("100x Squad ")
                        && route.evidence.some(e => e.source === "public-export" && e.dataset === "Warframe Public Export: Clan restore recipes"
                            && e.recordPath === route.rewardItemId.slice("items:".length))
                    || !route.costs.length && (route.costsDisposition === "unknown" || route.chance.kind === "unknown"
                        && route.quantityMin === null && route.quantityMax === null));
        case "ExtractorRegionPayouts":
            return sameSource && route.sourceKind === "other" && context.variant === spec.context.variant
                && context.availabilityWindow === spec.context.availabilityWindow && !route.inputs.length && !route.costs.length
                && (context.locationLabel === spec.context.locationLabel || route.sourceId === "data:extractor/zariman" && context.locationLabel === "Zariman")
                && route.chance.kind === "unknown" && route.quantityMin === null && route.quantityMax === null;
        case "LandscapeMiningPayouts":
            return sameSource && route.sourceKind === "other" && context.locationLabel === spec.context.locationLabel
                && !route.inputs.length && !route.costs.length && !context.rotation && !context.availabilityWindow
                && route.chance.kind === "unknown" && route.quantityMin === null && route.quantityMax === null;
        case "KinematicGiftOffers":
        case "HelamekChipsOffers":
        case "HelamekStandingOffers":
        case "TauStandingOffers":
        case "CatulastAyaOffers":
            return sameSource && route.sourceKind === "vendor" && !route.inputs.length && !context.rotation
                && (oldAya || oldTakkatamma || !context.locationLabel || context.locationLabel === spec.context.locationLabel)
                && (oldAya || context.availabilityWindow === spec.context.availabilityWindow || context.availabilityWindow === undefined)
                && (route.quantityMin ?? 1) === spec.quantityMin && (route.quantityMax ?? route.quantityMin ?? 1) === spec.quantityMax
                && (route.chance.kind === "unknown" || route.chance.kind === "known" && route.chance.value === 1 && route.chance.semantics === "guaranteed")
                && (formatCostKey(route.costs) === formatCostKey(spec.costs)
                    || route.costsDisposition === "unknown" && !route.costs.length
                    || route.costsDisposition === "partially-known" && route.costs.length === 1
                        && route.costs[0]!.amount === null && route.costs[0]!.currencyId === spec.costs[0]?.currencyId)
                && route.prerequisites.every(p => spec.prerequisites.some(gate => gate.id === p.id && gate.kind === p.kind && gate.minimum === p.minimum));
        case "ResourceByAvatar":
            return sameSource && route.sourceKind === "enemy" && !route.inputs.length && !route.costs.length
                && (!context.enemyId || context.enemyId === spec.sourceId) && !context.isEvent && !context.rotation
                && (context.tableId === spec.context.tableId || route.evidence.some(e => e.dataset === "Warframe Rebalance: Open World Economies"
                    || e.dataset === "Warframe Wiki: Tusk Thumper & Module:DropTables/data"));
        case "FishingCatches":
            return sameSource && route.sourceKind === "other" && route.chance.kind === "unknown" && !route.costs.length && !route.inputs.length;
        case "FornaxResourcePickups":
            return sameSource && route.id.startsWith("route:official/tau/fornax-resource/") && route.chance.kind === "unknown";
        case "HunhowTalentOffers":
        case "SomachordVendorOffers":
            return sameSource && route.sourceKind === "vendor" && formatCostKey(route.costs, route.inputs) === formatCostKey(spec.costs)
                && route.quantityMin === spec.quantityMin && route.quantityMax === spec.quantityMax && !context.rotation;
        case "TauFornaxBounties":
            if ((!sameSource && !(spec.sourceKind === "quest" && route.sourceId === occ.sourceId))
                || (route.sourceKind !== spec.sourceKind && !(spec.sourceKind === "quest" && route.sourceKind === "mission"))
                || context.availabilityWindow !== spec.context.availabilityWindow || context.bountyTier !== spec.context.bountyTier
                || context.tableId !== spec.context.tableId) return false;
            break;
        case "Transient":
        case "MissionExtraRewards": {
            const roatheDeck = occ.sourceId === "data:transient/the-descendia-roathe";
            if (roatheDeck && route.sourceId === "data:activity/the-descendia/oblivion-on-infernium-21"
                && route.sourceKind === "other" && route.chance.kind === "unknown" && !route.inputs.length && !route.costs.length
                && route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts") return true;
            const oldTransient = route.rewardAlias.sourceDataset === "external/warframe-drop-data/raw/transientRewards.json"
                && !route.inputs.length && !route.costs.length && (roatheDeck && route.sourceKind === "event" && !context.stageLabel
                    || Object.hasOwn(TEMPORAL_REWARD_POOLS, occ.sourceId) && route.sourceKind === "other");
            if (!sameSource || route.sourceKind !== "mission" && !oldTransient
                || ((occ.section === "Transient" || occ.sourceId === ROPALOLOLYST_NODE) && context.tableId !== spec.context.tableId)
                || (occ.section === "MissionExtraRewards" && context.difficulty !== undefined && context.difficulty !== spec.context.difficulty)) return false;
            break;
        }
        default: {
            const exploiterDeck12 = occ.section === "EnemyEncounterRewards" && occ.sourceId === "data:orb-vallis/exploiter-deck-12"
                && sameSource && exactQty && route.sourceKind === "enemy" && !route.costs.length
                && (context.stageLabel === spec.context.stageLabel || context.stageLabel === "Insert Diluted Thermia at Deck 12; one summon can serve the squad")
                && formatCostKey(route.costs, route.inputs) === formatCostKey(spec.costs, spec.inputs);
            if (exploiterDeck12) return true;
            if (!sameSource || !Object.hasOwn(RECONCILED_WIKI_PAYOUT_KINDS, occ.section) || context.rotation && occ.section !== "GlastDocumentedOffers"
                || route.inputs.length) return false;
            const manualStub = route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts"
                && route.chance.kind === "unknown" && !route.costs.length;
            if (occ.section === "EnemyEncounterRewards" && route.sourceKind === "other") {
                if (manualStub || (occ.sourceId === "data:orb-vallis/exploiter-deck-12" && exactQty && !route.costs.length
                    && route.chance.kind === "known" && route.chance.value === 1 && route.chance.semantics === "guaranteed"
                    && context.stageLabel === "Insert Diluted Thermia at Deck 12; one summon can serve the squad")) return true;
            }
            if (route.sourceKind !== spec.sourceKind) return false;
            if (context.stageLabel && context.stageLabel !== spec.context.stageLabel && !manualStub
                && !["CambionRaceBlueprints", "ProfitTakerInboxRewards"].includes(occ.section)) return false;
            if (occ.section === "DuviriLandscapePayouts" && !exactQty) return false;
            if (occ.section !== "AdversaryBonusPayouts" && occ.section !== "EnemyEncounterRewards" && !exactQty && !manualStub && !occ.unknownQuantity) return false;
            return formatCostKey(route.costs) === formatCostKey(spec.costs) || (!route.costs.length && (route.costsDisposition === "unknown" || manualStub));
        }
    }
    return context.rotation === spec.context.rotation && (route.quantityMin ?? 1) === spec.quantityMin
        && (route.quantityMax ?? route.quantityMin ?? 1) === spec.quantityMax && route.chance.kind === "known"
        && route.chance.semantics === "table-slot" && occ.chance !== null && Math.abs(route.chance.value - occ.chance) <= 8 * Number.EPSILON;
}

function readPinnedWikiLine(corpus: OnlineAcquisitionCorpus, title: string, heading: string,
    accepts: (line: string) => boolean): PassBPrimarySourceRef | undefined {
    const page = corpus.getPageObservation("warframe_wiki", title);
    if (!page?.permanentUrl || page.resolvedTitle !== title || page.missing || page.isExternalOrInterwikiRedirect || !page.revid || !page.sha256) return;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === heading);
    const line = section?.wikitext.split("\n").find(accepts)?.trimEnd();
    if (section && line) return { url: page.permanentUrl, revision: page.revid, sha256: page.sha256, retrievedAtUtc: page.retrievedAtUtc,
        locator: section.locator, excerpt: line };
}

function removeBuiltClanProjections(routes: readonly AcquisitionRoute[], superseded: Set<AcquisitionRoute>,
    occurrences: readonly IndependentOpportunityOccurrence[], exportRecipes: Record<string, unknown>, corpus: OnlineAcquisitionCorpus): void {
    const manual = routes.filter(r => r.sourceKind === "clan" && r.availability === "unknown" && r.chance.kind === "unknown"
        && r.quantityMin === null && r.quantityMax === null && !r.costs.length && !r.inputs.length
        && r.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts");
    if (!manual.length) return;
    const blueprintLabs = new Set(occurrences.filter(o => o.section === "WikiClanResearch" && o.resolutionStatus === "resolved_exact" && o.canonicalId)
        .map(o => `${o.canonicalId}|${o.sourceId}`));
    const recipesByOutput = Map.groupBy(Object.entries(exportRecipes as Record<string, { resultType?: string; excludeFromMarket?: boolean }>).filter(([path, recipe]) =>
        path.endsWith("Blueprint") && recipe.excludeFromMarket && recipe.resultType), ([, recipe]) => `items:${recipe.resultType}`);
    const title = "Module:Research/data";
    const module = corpus.getLuaModule("warframe_wiki", title);
    const archwings = module?.resolvedTitle === title && module.permanentUrl && module.revid && module.sha256
        ? corpus.getParsedLuaModule<{ Research?: Record<string, { Lab?: string }> }>("warframe_wiki", title)?.Research : undefined;
    for (const route of manual) {
        const recipes = recipesByOutput.get(route.rewardItemId);
        if (recipes?.length !== 1) continue;
        const path = recipes[0]![0];
        const source = passBShippedRouteSourceKey(route);
        const archwingBlueprint = /^\/Lotus\/Types\/Recipes\/ArchwingRecipes\/(?:Support|Stealth|Demolition)Archwing\/[^/]+Blueprint$/.test(path)
            && /^(?:Amesha|Itzal|Elytron)(?: (?:Harness|Systems|Wings))?$/.test(route.rewardAlias.value)
            && source === "data:clan/tenno-lab" && archwings?.[route.rewardAlias.value]?.Lab === "Tenno";
        // These manual projections describe researching the blueprint, not a second payout of the crafted result.
        if (blueprintLabs.has(`items:${path}|${source}`) || archwingBlueprint) superseded.add(route);
    }
}

function reconcileExactNewPayouts(collector: RouteCollector, routes: AcquisitionRoute[], lookup: CatalogNameLookup,
    exportRecipes: Record<string, unknown>, exportSyndicatesRaw: Record<string, unknown>, allItems: readonly unknown[],
    protectedItems: ReadonlySet<string> | undefined): void {
    const corpus = loadPrimaryCorpusSafe();
    if (!corpus) return;
    const { catalogById: catalog } = collector;
    const module = corpus.getLuaModule("warframe_wiki", "Module:Mods/data");
    const mods = module?.resolvedTitle === "Module:Mods/data" && module.permanentUrl && module.sha256 && module.revid
        ? corpus.getParsedLuaModule<{ Mods?: Record<string, Record<string, unknown>> }>("warframe_wiki", "Module:Mods/data")?.Mods : undefined;
    const resolver: CatalogResolverContext = { ...scopedCatalogResolver(catalog, lookup, exportRecipes, mods),
        catalog: { recordsById: catalog } as CatalogResolverContext["catalog"], toCanonicalId: id => scopedCanonicalId(catalog, id),
        recipeNumByCanonicalBpId: new Map(), syndicateSubVendorByPath: new Map() };
    const dict = readJsonGzIfExists<Record<string, string>>("external/warframe-public-export-plus/raw/dict.en.json") ?? {};
    const readExport = (name: string) => readJsonGzIfExists<Record<string, PayoutExport>>(`external/warframe-public-export-plus/raw/${name}.json`) ?? {};
    const keys = Object.keys(catalog);
    const occurrences: IndependentOpportunityOccurrence[] = [];
    if (keys.some(id => id.startsWith("items:/Lotus/Weapons/CrewShip/"))) appendSigmaRailjackArmaments(occurrences, corpus, readExport("ExportRailjackWeapons"), dict, resolver);
    const gifts = keys.some(id => id.startsWith("items:/Lotus/Types/Gameplay/1999Wf/Gifts/"));
    const mining = keys.some(id => /^items:\/Lotus\/Types\/Items\/Gems\/(?:Eidolon|Solaris|Deimos)\//.test(id));
    const factions = keys.some(id => /\/(?:SyndicateDogTags\/|Sigils\/SyndicateSigil)/.test(id));
    const readsResources = gifts || mining || factions || keys.some(id => id.includes("/SongItems/") || id.includes("/PhotoboothTileDate")
        || id.startsWith("items:/Lotus/Types/Items/Fish/") || id.includes("/Gameplay/Duviri/Resource/Fish/")
        || id.includes("/JadeShadowsPart2Mission/Gameplay/Resources/") || id.includes("ScytheBladeBlueprint"));
    const resources = readsResources ? readExport("ExportResources") : {};
    const exportSyndicates = exportSyndicatesRaw as Parameters<typeof appendFactionInitiationRewards>[2];
    const regions = readJsonGzIfExists<Parameters<typeof enumerateIndependentRegionalMissionPickups>[0]["exportRegions"]>(
        "external/warframe-public-export-plus/raw/ExportRegions.json") ?? {};
    const questKeys = readJsonGzIfExists<Parameters<typeof appendQuestWalkthroughGrants>[2]>(
        "external/warframe-public-export-plus/raw/ExportKeys.json") ?? {};
    const customs = readExport("ExportCustoms");
    const weapons = readExport("ExportWeapons");
    const warframes = readExport("ExportWarframes");
    const flavour = readExport("ExportFlavour");
    const recipes = exportRecipes as Parameters<typeof createCatalogResolverContext>[0]["exportRecipes"];
    const primaryResolver = createCatalogResolverContext({ catalog: resolver.catalog, dict, exportRecipes: recipes,
        exportCustoms: customs, exportFlavour: flavour, exportBoosterPacks: {}, namedMods: new Map(),
        publicExportItemMaps: [{ file: "ExportWeapons.json", map: weapons }, { file: "ExportWarframes.json", map: warframes },
            { file: "ExportCustoms.json", map: customs }, { file: "ExportFlavour.json", map: flavour }, { file: "ExportResources.json", map: resources }],
        wfcdItems: allItems as Parameters<typeof createCatalogResolverContext>[0]["wfcdItems"],
    });
    appendJunctionTaskRewards(occurrences, corpus, regions, dict, resolver);
    const refineRelic = occurrences.find(occ => occ.section === "JunctionTaskRewards" && occ.sourceId === "data:junction/task/phobos/refine-relic"
        && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/Salvage");
    const salvageLocator = "Module:Resources/data#Resources[Salvage].InternalName";
    if (refineRelic && !refineRelic.primarySources?.some(ref => ref.locator === salvageLocator)) {
        const page = corpus.getLuaModule("warframe_wiki", "Module:Resources/data");
        const salvage = corpus.getParsedLuaModule<{ Resources?: Record<string, { InternalName?: string }> }>("warframe_wiki", "Module:Resources/data")?.Resources?.Salvage;
        if (page?.resolvedTitle === "Module:Resources/data" && page.permanentUrl && page.revid && page.sha256 && salvage?.InternalName
            && `items:${salvage.InternalName}` === refineRelic.canonicalId) {
            refineRelic.primarySources = [...(refineRelic.primarySources ?? []), { url: page.permanentUrl, revision: page.revid,
                sha256: page.sha256, retrievedAtUtc: page.retrievedAtUtc, locator: salvageLocator,
                excerpt: `InternalName = ${JSON.stringify(salvage.InternalName)}` }];
        }
    }
    const patches = readPinnedPatchLogs(REPO_ROOT);
    if (patches && catalog[PIX_CHIP_ID] && !protectedItems?.has(PIX_CHIP_ID)) {
        for (const spec of buildPixChipPayoutSpecs(corpus, { entries: patches.patchLogs, sha256: patches.sha256 })) {
            pushSupplementRoute(collector, "verified-primary-payout", spec);
        }
    }
    if (keys.some(id => FIRST_WEAPON_GRANTS[id])) appendSentinelDefaultWeapons(occurrences, corpus, readExport("ExportSentinels"), weapons, recipes, dict, primaryResolver);
    if (keys.includes(SNIPETRON_VANDAL)) appendInvasionWeaponParts(occurrences, corpus, recipes, primaryResolver);
    const gear = readExport("ExportGear");
    appendAcquiredEquipmentUnlocks(occurrences, corpus, gear, dict, resolver);
    appendFalseProfitBlueprintOffers(occurrences, corpus, recipes, gear, dict, resolver);
    appendArchivedEventPayouts(occurrences, corpus, resolver);
    for (const payout of readRetiredPlayerPayouts(corpus)) {
        const canonicalId = `items:${payout.path}`;
        if (!ARCHIVED_PERSONAL_PAYOUT_IDS[canonicalId] || !catalog[canonicalId]) continue;
        const resolved = resolver.resolvePath(payout.path);
        if (resolved.resolutionStatus !== "resolved_exact" || !resolved.canonicalId) continue;
        occurrences.push({
            ...resolved,
            occurrenceId: `wiki:ArchivedPersonalPayouts:${routeId("occ", canonicalId, payout.sourceId, payout.stage)}`,
            dataset: "wiki_primary_mechanics",
            section: "ArchivedPersonalPayouts",
            rawSection: payout.primarySources[0]?.locator ?? "ArchivedPersonalPayouts",
            rowIndex: occurrences.length,
            sourceId: payout.sourceId,
            sourceLabel: payout.stage,
            stage: payout.stage,
            rawReward: payout.rawReward,
            unwrappedPath: payout.path,
            parsed: { baseLabel: payout.rawReward, quantity: payout.quantity ?? 1, ...(payout.quantityMax !== undefined ? { quantityMax: payout.quantityMax } : {}) },
            ...(payout.quantity === undefined ? { unknownQuantity: true } : {}),
            ...(payout.isEvent !== undefined ? { isEvent: payout.isEvent } : {}),
            chance: payout.chance,
            effectiveChance: payout.chance,
            chanceSemantics: payout.chanceSemantics,
            poolKey: JSON.stringify(["ArchivedPersonalPayouts", payout.sourceId, payout.stage]),
            slotIndex: 0,
            slotCount: 1,
            availability: payout.availability,
            ...(payout.costs ? { costs: payout.costs } : {}),
            primarySources: [...payout.primarySources],
        });
    }
    appendDocumentedActivityPayouts(occurrences, corpus, primaryResolver);
    appendRecordedActivityPayouts(occurrences, patches, corpus, resolver);
    appendSteelEssencePayouts(occurrences, corpus, patches, primaryResolver);
    if (patches) appendPatchDocumentedPayouts(occurrences, primaryResolver, patches.patchLogs, patches.sha256, weapons, dict, corpus);
    appendTeshinCaveBlueprints(occurrences, corpus, primaryResolver);
    appendDeepminesCaveArt(occurrences, corpus, recipes, primaryResolver);
    appendAirSupportBlueprintPayouts(occurrences, corpus, recipes, primaryResolver);
    appendCambionRevivificationPayouts(occurrences, corpus, primaryResolver);
    appendOullPayouts(occurrences, corpus, resolver);
    appendRecurringEventPayouts(occurrences, corpus, primaryResolver);
    appendNamedEquipmentOffers(occurrences, corpus, recipes, primaryResolver, []);
    appendReviewedCapturaPayouts(occurrences, corpus, primaryResolver);
    appendAcrithisOffers(occurrences, corpus, primaryResolver, []);
    appendSyandanaOffers(occurrences, corpus, primaryResolver, customs, patches);
    const drones = readExport("ExportDrones");
    appendVarziaEquipmentOffers(occurrences, corpus, drones, flavour, dict, resolver);
    appendPrimeLegendsExtractorBlueprintOffers(occurrences, corpus, patches, recipes, drones, dict, resolver);
    appendCambionRaceBlueprints(occurrences, corpus, recipes, resolver);
    appendDuviriActivityPayouts(occurrences, corpus, resources, dict, resolver);
    appendPlutoAndVallisEncounterDrops(occurrences, corpus, primaryResolver);
    appendHeistInboxReward(occurrences, corpus, primaryResolver);
    appendLocalEnemyPayouts(occurrences, corpus, primaryResolver);
    appendAdversaryBonusPayouts(occurrences, corpus, resolver);
    appendCrystalFragments(occurrences, corpus, resolver);
    appendGalleonInboxPayouts(occurrences, corpus, resolver);
    if (keys.some(id => /\/Gameplay\/Resources\/(?:AshFavor|GarudaFavor)$/.test(id))) {
        occurrences.push(...readConstellationTalentPayouts({ corpus, resolver }));
    }
    appendClanMembershipRewards(occurrences, corpus, recipes, resolver);
    appendDailyTributeMilestones(occurrences, corpus, resolver);
    appendQuestSpecialRewards(occurrences, corpus, resolver);
    appendQuestWarframeBlueprints(occurrences, corpus, questKeys, recipes, warframes, dict, resolver);
    if (factions) {
        appendFactionInitiationRewards(occurrences, corpus, exportSyndicates, customs, resources, dict, resolver);
        appendSyndicateMedallionSpawns(occurrences, corpus, exportSyndicates, dict, resolver);
    }
    const basePickups = enumerateIndependentRegionalMissionPickups({ corpus, resolver, exportRegions: regions, dict });
    occurrences.push(...basePickups);
    appendAdditionalRegionalMissionPickups(occurrences, { corpus, resolver, existing: basePickups, exportRegions: regions, exportKeys: questKeys, dict });
    appendExportedQuestGrants(occurrences, corpus, questKeys, dict, resolver, allItems as Parameters<typeof appendExportedQuestGrants>[5], []);
    appendQuestWalkthroughGrants(occurrences, corpus, questKeys, dict, resolver);
    appendLaboratoryGathering(occurrences, corpus, resolver);
    appendArmatusCapillaryDrops(occurrences, corpus, resolver);
    appendMelicaWeaponOffers(occurrences, corpus, primaryResolver);
    appendSimarisDocumentedOffers(occurrences, corpus, resolver, []);
    appendNightwaveAugmentOffers(occurrences, corpus, mods ?? null, resolver);
    appendNightwaveCosmeticOffers(occurrences, corpus, resolver);
    appendNightwaveGalleryOffers(occurrences, corpus, resolver, [], recipes);
    appendNightwaveRankRewards(occurrences, corpus, exportSyndicates, resolver);
    appendBashLabScrawls(occurrences, corpus, recipes, customs, dict, resolver);
    if (keys.some(id => id.includes("/ZanukaPetParts/"))) appendSisterHoundBlueprints(occurrences, REPO_ROOT, corpus, resolver, recipes);
    if (gifts) appendKinematicGiftOffers(occurrences, corpus, resources, dict, resolver);
    if (mining) {
        // Join the Wiki table's labels to exact exported resource names and paths.
        const raw = readJsonGzIfExists<Array<{ uniqueName?: string; name?: string }>>("external/warframe-items/raw/Resources.json");
        appendMiningPayouts(occurrences, corpus, raw ?? [], resources, dict, resolver);
    }
    if (keys.some(id => id.includes("/TauFornax/Resources/") || id.includes("/Gameplay/TauPerita/Resources/"))
        || routes.some(route => route.sourceId.startsWith("data:vendor/tau/"))) {
        appendTauVendorOffers(occurrences, corpus, resolver);
        occurrences.push(...readHelamekStandingOffers({ corpus, resolver }));
    }
    if (keys.some(id => id.includes("/SongItems/"))) {
        const songs = allItems.filter((row): row is { uniqueName: string; name: string; codexSecret: false } => !!row && typeof row === "object"
            && "uniqueName" in row && typeof row.uniqueName === "string" && row.uniqueName.includes("/SongItems/")
            && "name" in row && typeof row.name === "string" && "codexSecret" in row && row.codexSecret === false);
        appendSomachordVendorSongs(occurrences, corpus, resources, dict, resolver, [], songs);
    }
    appendDocumentedHubOffers(occurrences, corpus, primaryResolver, []);
    const amirOffer = occurrences.find(occ => occ.section === "AmirFablesOffers" && occ.resolutionStatus === "resolved_exact");
    if (amirOffer?.primarySources?.length) {
        const identity = readPinnedWikiLine(corpus, "Amir", "Lead", line => line.startsWith("'''Amir Beckett''' is the technician, gamer, and hacker of {{Faction|The Hex}}."));
        if (identity) amirOffer.primarySources = [...amirOffer.primarySources, identity];
    }
    if (keys.some(id => id.includes("/PhotoboothTileDate"))) appendKinematicDateScenes(occurrences, corpus, resources, dict, resolver);
    if (keys.some(id => id.includes("/PhotoboothTileDate") || id.includes("/TauFornax/Resources/"))) {
        // The complete named catalog sets identify the scenes; the published patch supplies the inbox unlock.
        const hexDates: Array<{ uniqueName: string; name: string; description: string; codexSecret: false }> = [];
        for (const item of allItems) {
            if (!item || typeof item !== "object" || !("uniqueName" in item) || typeof item.uniqueName !== "string"
                || !/\/CapturaDates\/Hex\/PhotoboothTileDate(?:Amir|Aoi|Arthur|Eleanor|Lettie|Quincy)[A-Z]/.test(item.uniqueName)
                || !("codexSecret" in item) || item.codexSecret !== false || !("name" in item) || typeof item.name !== "string"
                || !("description" in item) || typeof item.description !== "string") continue;
            if (catalog[`items:${item.uniqueName}`]) hexDates.push({ uniqueName: item.uniqueName, name: item.name,
                codexSecret: false, description: item.description });
        }
        appendTauPatchAcquisition(occurrences, REPO_ROOT, corpus, resolver, hexDates);
    }
    if (keys.some(id => id.startsWith("items:/Lotus/Types/Ship/Basic") && id.endsWith("ResourceDrone"))) {
        appendExtractorRegionPayouts(occurrences, corpus, readExport("ExportDrones"), dict, resolver);
    }
    if (keys.some(id => id.startsWith("items:/Lotus/Types/Items/Fish/"))) appendFishingCatches(occurrences, corpus, resources, dict, resolver);
    if (routes.some(route => route.sourceId === HUNHOW_SOURCE) || keys.some(id => id.includes("/JadeShadowsPart2Mission/Gameplay/Resources/"))) {
        const bladeRecipes = new Map<string, string>();
        for (const path of ["/Lotus/Types/Recipes/Weapons/WeaponParts/SiriusScytheBlade", "/Lotus/Types/Recipes/Weapons/WeaponParts/OrionScytheBlade"]) {
            const bp = `${path}Blueprint`;
            const token = resources[path]?.name;
            const label = token && dict[token];
            // The separately named exported part and its recipe disambiguate the "Blade" records.
            if (recipes[bp]?.resultType === path && label) bladeRecipes.set(`${label} Blueprint`, bp);
        }
        appendHunhowOffers(occurrences, corpus, {
            resolveLabel(rawLabel, options) {
                const recipe = bladeRecipes.get(rawLabel);
                if (recipe && options?.sourceKey === HUNHOW_SOURCE) {
                    return { parsed: { quantity: 1, baseLabel: rawLabel }, resolution: resolver.resolvePath(recipe) };
                }
                return primaryResolver.resolveLabel(rawLabel, options);
            },
        });
    }
    if (routes.some(route => route.sourceKind === "clan")) {
        const gear: IndependentOpportunityOccurrence[] = [];
        appendDojoGearReplication(gear, corpus, recipes, resolver);
        const replication = readDojoReplicationOffers({ corpus, resolver, exportRecipes: recipes });
        const pricedWiki = new Set(replication.map(occ => `${occ.sourceId}|${occ.canonicalId}`));
        occurrences.push(...replication, ...gear.filter(occ => !pricedWiki.has(`${occ.sourceId}|${occ.canonicalId}`)
            && !(occ.exportRecipePricePath && /^Squad (?:Ammo|Energy|Health|Shield) Restore/.test(occ.rawReward))));
        appendDagathsHollowOffers(occurrences, REPO_ROOT, corpus, resolver, recipes, id =>
            (catalog[id] as { displayName?: string } | undefined)?.displayName);
    }

    const de = corpus.getDeManifest()?.dropTables;
    const exactThumperTables = new Map<string, Set<string>>();
    if (de?.status === "ok" && de.sha256) {
        const printed = corpus.getDeDropRows();
        occurrences.push(...readDescendiaBossDeck(printed, corpus, primaryResolver));
        if (fs.existsSync(path.join(corpus.outDir, "de_official/droptables.raw.html.gz"))) {
            reconcileExactRepeatedCategoricalPayouts(routes, printed, de.sha256);
        }
        const thumperHeader = /^(?:Tusk|Narmer) Thumper(?: Bull| Doma)?$/;
        const thumperRows = printed.filter(row => (row.section === "Resource Drops by Source" || row.section === "Sigil Drops by Source")
            && thumperHeader.test(row.sourceHeader));
        const printedBySource = Map.groupBy(thumperRows, row => `${row.section}|${row.sourceHeader}`);
        const exactThumper = enumeratePublishedSupplementalOccurrences({ corpus, resolver, rows: thumperRows }).filter(occ =>
            occ.canonicalId && occ.publishedResourceRolls && occ.stage && occ.availability !== "unknown" && getThumperResourceFaction(occ.sourceId));
        for (const [source, group] of Map.groupBy(exactThumper, occ => occ.sourceId)) {
            const sample = group[0]!;
            const full = printedBySource.get(`${sample.rawSection}|${sample.sourceLabel}`);
            const ids = new Set(group.map(row => row.canonicalId!));
            if (full && group.length === full.length && ids.size === full.length) exactThumperTables.set(source, ids);
        }
        occurrences.push(...exactThumper);
        const hunt = corpus.getPageObservation("warframe_wiki", "Follie's Hunt");
        const huntRewards = hunt?.fullAcquisitionSections.find(s => s.headingPath === "Rewards");
        const steelPathExtra = "|-|Steel Path={{Rewards|Follie's Hunt Extra}}";
        const vesper = hunt?.resolvedTitle === "Follie's Hunt" && !hunt.missing && !hunt.isExternalOrInterwikiRedirect
            && hunt.permanentUrl && hunt.sha256 && hunt.revid && huntRewards?.wikitext.split("\n").includes(steelPathExtra)
            ? { url: hunt.permanentUrl, revision: hunt.revid, sha256: hunt.sha256, locator: huntRewards.locator,
                retrievedAtUtc: hunt.retrievedAtUtc, excerpt: steelPathExtra } : undefined;
        const uranusAccess = readPinnedWikiLine(corpus, "Jade Shadows: Constellations", "Walkthrough > Conclusion", line =>
            line.startsWith("Completion of the quest unlocks the [[Uranus Proxima]] [[Empyrean]] missions, featuring [[Railjack]] [[Skirmish]]es"));
        const ropalolyst = readRopalolystExtraPool(corpus);
        for (const occ of enumeratePublishedSupplementalOccurrences({ corpus, resolver,
            rows: printed.filter(row => row.section === "Tau Fornax Bounty Rewards" || row.section === "Missions" && (
                !!vesper && row.sourceHeader === "Venus/Vesper Relay (Follie's Hunt) Extra"
                || !!uranusAccess && /^Uranus\/(?:The Kuva Wytch|Scoria's Angel) \(Skirmish\) Extra$/.test(row.sourceHeader)
                || !!ropalolyst && row.sourceHeader === "Jupiter/The Ropalolyst (Assassination) Extra")) })) {
            if (occ.section === "MissionExtraRewards") {
                const ropalolystSlot = occ.sourceId === `${ROPALOLOLYST_NODE}-extra` || occ.sourceId === ROPALOLOLYST_NODE;
                const proof = ropalolystSlot ? ropalolyst : URANUS_EXTRA_NODES[occ.sourceId] ? uranusAccess : vesper;
                if (!proof) continue;
                if (ropalolystSlot) occ.sourceId = ROPALOLOLYST_NODE;
                occ.primarySources = [proof];
            }
            occurrences.push(occ);
        }
        const phaseRows = printed.filter(row => row.section === "Orb Vallis Bounty Rewards"
            && row.sourceHeader === "Level 40 - 60 PROFIT-TAKER - PHASE 3" && row.rotationOrStage === "Final Stage");
        if (phaseRows[0]?.rawItemCell === "Gravimag" && phaseRows[0].chanceFraction === 1
            && phaseRows[0].rowIndex === 0 && phaseRows.slice(1).every((row, i) => row.rowIndex === i)) {
            const phase = phaseRows.flatMap((row, i): IndependentOpportunityOccurrence[] => {
                if (row.chanceFraction == null) return [];
                const { parsed, resolution } = resolver.resolveLabel(row.rawItemCell, { sourceKey: PHASE_THREE });
                return [{ ...resolution, parsed, occurrenceId: `official:${row.locator}`, dataset: "official_drop_tables", section: "SolarisBounties",
                    rawSection: row.section, sourceId: `data:bounty/solaris/${i === 0 ? "first-completion" : "subsequent-completions"}`,
                    rawReward: row.rawItemCell, rowIndex: row.rowIndex, poolKey: row.sourceHeader, slotIndex: 0, slotCount: 1,
                    chance: row.chanceFraction, chanceSemantics: "table_slot", stage: "Final Stage" }];
            });
            annotateProfitTakerPhaseThree(phase, phaseRows, corpus);
            occurrences.push(...phase);
        }
        const sources = new Map(Object.entries(TEMPORAL_REWARD_POOLS).map(([id, header]) => [header, id]));
        const temporal: IndependentOpportunityOccurrence[] = [];
        for (const row of printed) {
            if (row.section !== "Dynamic Location Rewards" || row.rotationOrStage || row.sourceDropChanceText || row.chanceFraction === null) continue;
            const sourceId = sources.get(row.sourceHeader);
            if (!sourceId) continue;
            const { parsed, resolution } = resolver.resolveLabel(row.rawItemCell, { sourceKey: sourceId });
            if (!resolution.canonicalId) continue;
            temporal.push({ ...resolution, occurrenceId: `official:${row.locator}`, dataset: "official_drop_tables", section: "Transient",
                sourceId, sourceLabel: row.sourceHeader, rawSection: row.section, rowIndex: row.rowIndex, rawReward: row.rawItemCell, parsed,
                chance: row.chanceFraction, chanceSemantics: "table_slot", poolKey: row.sourceHeader, slotIndex: row.rowIndex, slotCount: 1 });
        }
        if (temporal.length) {
            annotateTemporalArchimedea(temporal, corpus, printed);
            occurrences.push(...temporal);
        }
    }

    const byItem = Map.groupBy(routes, route => scopedCanonicalId(catalog, route.rewardItemId));
    for (const route of collector.emitted) {
        const id = scopedCanonicalId(catalog, route.rewardItemId);
        const group = byItem.get(id);
        if (group) group.push(route); else byItem.set(id, [route]);
    }
    const seen = new Set<string>();
    const superseded = new Set<AcquisitionRoute>();
    for (const group of byItem.values()) {
        const operational = group.filter(route => route.sourceId === OPERATIONAL_SUPPLY_SOURCE && route.sourceKind === "vendor");
        if (operational.length < 2) continue;
        const normalizeOperationalCosts = (route: AcquisitionRoute): string => {
            const hasStanding = route.costs.some(other => other.currencyId?.startsWith("currency:standing/"));
            const normalized = hasStanding
                ? route.costs.map(cost => cost.currencyId === null && typeof cost.amount === "number" && cost.amount > 0
                    ? { ...cost, currencyId: "currency:credits" } : cost)
                : route.costs;
            return formatCostKey(normalized, route.inputs);
        };
        for (const route of operational) {
            if (route.availability !== "unknown" || route.chance.kind !== "unknown" || route.context.isEvent
                || route.rewardAlias.sourceDataset !== "external/warframe-drop-data/raw/syndicates.json"
                || !route.context.tableId?.startsWith("syndicates/Operational Supply/Operational Supply, ")) continue;
            const rank = route.context.tableId.split(", ").at(-1)!;
            const routeCostKey = normalizeOperationalCosts(route);
            const verified = operational.filter(other => other.context.isEvent && other.availability === "available"
                && other.context.availabilityWindow === "Operation: Plague Star" && normalizeOperationalCosts(other) === routeCostKey
                && (other.context.stageLabel === `Operational Supply, ${rank}` || other.context.variant?.endsWith(`(${rank})`))
                && other.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified" && e.locator === "Operational Supply#Offerings")
                && other.evidence.some(e => e.source === "public-export" && e.confidence === "verified"
                    && e.locator?.startsWith("ExportSyndicates.json#EventSyndicate.favours[")));
            if (verified.length === 1) superseded.add(route);
        }
    }
    // Defeating the Coda gives Heartcells, not a second copy of an Eleanor
    // weapon. Only remove a legacy projection when both exact sources agree.
    for (const group of byItem.values()) {
        const mistaken = group.filter(route => route.sourceId === "data:lich/infested-coda" && route.sourceKind === "other"
            && route.chance.kind === "unknown" && !route.costs.length && !route.inputs.length
            && route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts");
        if (!mistaken.length) continue;
        const purchase = group.find(route => route.sourceId === "data:vendor/syndicate/the-hex" && route.sourceKind === "vendor"
            && route.costs.some(cost => cost.currencyId === "items:/Lotus/Types/Items/MiscItems/CodaWeaponBucks" && cost.amount === 10)
            && route.evidence.some(ev => ev.source === "warframe-wiki" && ev.confidence === "verified"
                && ev.locator?.startsWith("Module:Vendors/data#Vendors[Eleanor].Offerings[")));
        if (!purchase || !readCodaWeaponOffer(corpus, purchase.rewardAlias.value)) continue;
        for (const route of mistaken) superseded.add(route);
    }
    for (const group of byItem.values()) {
        // An exact named Simaris storefront plus the identical Export favour
        // is one Credits purchase, not two suppliers at the same Relay.
        const wikiOffers = group.filter(route => hasVerifiedWikiVendorTable(route)
            && passBShippedRouteSourceKey(route) === "data:vendor/syndicate/cephalon-simaris"
            && /^(?:Synthesis Scanner|Kinetic Siphon Trap)s?$/.test(route.rewardAlias.value));
        if (wikiOffers.length !== 1) continue;
        const canonical = wikiOffers[0]!;
        for (const route of group) {
            // Public Export's favour carries price and rank, but no pack size.
            // A default 1..1 on that projection is not a second purchase.
            if (route === canonical || hasVerifiedWikiVendorTable(route) || passBShippedRouteSourceKey(route) !== passBShippedRouteSourceKey(canonical)
                || !route.context.tableId?.startsWith("syndicates/LibrarySyndicate/") || route.context.isEvent || route.context.rotation
                || !(route.quantityMin === canonical.quantityMin && route.quantityMax === canonical.quantityMax
                    || route.quantityMin === 1 && route.quantityMax === 1)
                || formatCostKey(route.costs, route.inputs) !== formatCostKey(canonical.costs, canonical.inputs)
                || [...route.prerequisites, ...canonical.prerequisites].some(gate => gate.kind !== "other" || gate.id !== PR.HUB_RELAY)) continue;
            if (!route.evidence.some(ev => ev.source === "public-export" && ev.confidence === "verified" && ev.recordPath
                && ev.locator?.startsWith("ExportSyndicates.json#LibrarySyndicate.favours[") && canonical.evidence.some(proof =>
                    proof.source === ev.source && proof.confidence === ev.confidence && proof.locator === ev.locator && proof.recordPath === ev.recordPath))) continue;
            canonical.prerequisites = [sourcePrerequisiteGate(PR.HUB_RELAY)];
            canonical.prerequisitesDisposition = "known";
            superseded.add(route);
        }
    }
    const seenBountyIds = new Set<string>();
    const ambiguousBountyIds = new Set<string>();
    for (const occ of occurrences) if (occ.section === "TauFornaxBounties") {
        if (seenBountyIds.has(occ.occurrenceId)) ambiguousBountyIds.add(occ.occurrenceId);
        else seenBountyIds.add(occ.occurrenceId);
    }
    for (const occ of occurrences) {
        // The retained parser must distinguish publisher windows before the same printed locator can represent two payouts.
        if (ambiguousBountyIds.has(occ.occurrenceId)) continue;
        const spec = buildScopedPayoutSpec(occ, de?.sha256 ?? "");
        if (!spec || collector.knownSourceIds && !collector.knownSourceIds.has(spec.sourceId)) continue;
        const payment = spec.costs.length === 1 ? spec.costs[0] : undefined;
        const kuvaExchange = spec.rewardItemId === KUVA_REWARD_ID && payment && (
            occ.section === "AcrithisFixedOffers" && spec.sourceId === ACRITHIS_SOURCE && spec.quantityMin === 14_000
                && payment.currencyId === "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB" && payment.amount === 25
                && occ.primarySources?.some(ref => ref.locator === "Acrithis#Exchange_Scuttler_Husks" && ref.sha256)
                ? { limit: 3, vendor: "Acrithis", payment: "25 {{Resource|Scuttler Husk}}" }
                : occ.section === "AspirantZorbaOffers" && spec.sourceId === "data:vendor/relay/aspirant-zorba" && spec.quantityMin === 6_000
                    && payment.currencyId === "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource" && payment.amount === 500
                    && occ.primarySources?.some(ref => ref.locator === "Aspirant Zorba#Wares" && ref.sha256)
                    ? { limit: 7, vendor: "Aspirant Zorba", payment: "500 {{Resource|Atramentum}}" }
                    : undefined);
        const exchangeCap = kuvaExchange && readPinnedWikiLine(corpus, "Kuva (Resource)", "Acquisition > Vendor Sources > Capped", line =>
            line.includes(`for ${kuvaExchange.payment} from [[${kuvaExchange.vendor}]]`) && line.includes(`purchase limit of ${kuvaExchange.limit} per week`));
        if (protectedItems?.has(spec.rewardItemId) && !exchangeCap && occ.section !== "ExtractorRegionPayouts"
                && occ.section !== "LandscapeMiningPayouts" && occ.section !== "JunctionTaskRewards" && occ.section !== "KuvaHarvestRewards"
                && occ.section !== "ArchivedOperationPayouts" && occ.section !== "ArchivedPersonalPayouts"
                && occ.section !== "DailyTributeFirstBlueprints" && occ.section !== "SteelEssenceActivities"
                && !occ.publishedResourceRolls && !occ.regionalMissionEvidence) continue;
        if (kuvaExchange && exchangeCap) {
            spec.repeatability = "weekly";
            spec.context.availabilityWindow = `Weekly limit ${kuvaExchange.limit}`;
            if (kuvaExchange.vendor === "Acrithis" && !spec.prerequisites.some(gate => gate.id === PR.THE_HEX)) {
                spec.prerequisites.push(sourcePrerequisiteGate(PR.THE_HEX));
            }
            if (!occ.primarySources?.some(ref => ref.locator === exchangeCap.locator && ref.excerpt === exchangeCap.excerpt)) {
                spec.evidence.push(occurrenceWikiEvidence(exchangeCap, occ.rawReward));
            }
        }
        const exactKey = JSON.stringify([spec.rewardItemId, spec.sourceId, spec.discriminator]);
        if (seen.has(exactKey)) continue;
        seen.add(exactKey);
        const group = byItem.get(scopedCanonicalId(catalog, spec.rewardItemId));
        if (occ.section === "GrandmotherDocumentedOffers") {
            for (const route of group ?? []) if (route.sourceId === spec.sourceId && route.sourceKind === "vendor"
                && route.context.rotation === "Daily" && route.context.variant === GRANDMOTHER_RANDOM_PRICE
                && route.costsDisposition === "partially-known" && route.quantityMin === 1 && route.quantityMax === 1) {
                superseded.add(route);
            }
        }
        if ((occ.section === "AcrithisWeeklyOffers" || occ.section === "OtakDocumentedOffers" || occ.section === "NamedEquipmentOffers")
            && group?.some(route => !superseded.has(route)
                && (hasVerifiedWikiVendorTable(route) || occ.section === "NamedEquipmentOffers" && route.id === "route:forma-progression/teshin")
                && passBShippedRouteSourceKey(route) === passBOpportunitySourceKey(occ) && route.quantityMin === spec.quantityMin
                && route.quantityMax === spec.quantityMax && formatCostKey(route.costs, route.inputs) === formatCostKey(spec.costs, spec.inputs))) continue;
        if (occ.section === "SyandanaMarketBundles" && group?.some(route => route.context.isEvent && route.availability === "available"
            && hasPinnedSeasonalMarketEvidence(route) && getShippedMarketBundleTitle(route) === occ.marketBundleTitle
            && formatCostKey(route.costs, route.inputs) === formatCostKey(spec.costs, spec.inputs))) continue;
        const existing = group?.filter(route => !superseded.has(route) && existingScopedPayout(occ, spec, route)) ?? [];
        const prior = existing.find(route => route.sourceId === spec.sourceId && route.rewardItemId === spec.rewardItemId
            && route.sourceKind === spec.sourceKind && route.context.stageLabel === spec.context.stageLabel) ?? existing[0];
        if (prior) {
            const primary = spec.evidence[0]!;
            const { alias, ...rawFields } = spec;
            const fields: Omit<typeof rawFields, "discriminator" | "exactListing" | "matchBySourceCost"> & {
                discriminator?: unknown;
                exactListing?: unknown;
                matchBySourceCost?: unknown;
            } = { ...rawFields };
            delete fields.discriminator;
            delete fields.exactListing;
            delete fields.matchBySourceCost;
            // Retain existing independently verified tool restrictions and audit lineage,
            // but replace the legacy prose describing a mixture of gathering methods.
            const rareMiningTool = occ.section === "LandscapeMiningPayouts" && prior.evidence.some(e => e.source === "official"
                && e.confidence === "verified" && e.field === "Rare gems require Advanced Nosam Cutter or Sunpoint Plasma Drill");
            const thumper = occ.section === "ResourceByAvatar";
            const regional = !!occ.regionalMissionEvidence;
            const nightwave = occ.section === "NightwaveCredOfferings";
            const retainRecordedGates = nightwave || occ.section === "MelicaWeaponOffers" || occ.section === "MelicaNarinOffers"
                || occ.section === "SolarisBounties" || occ.section === "QuestBlueprintRewards" || occ.section === "QuestStageGrants"
                || occ.section === "QuestRewards" || occ.section === "QuestExportedCompletionRewards"
                || occ.section === "ProfitTakerInboxRewards" || occ.section === "AspirantZorbaOffers" || occ.section === "GarnetCompletionRewards";
            const gates = retainRecordedGates ? [...new Map([...prior.prerequisites, ...spec.prerequisites].map(g => [g.id, g])).values()] : spec.prerequisites;
            const exactActivity = activityPayoutKind(occ) !== undefined;
            const exactBladeOffer = occ.section === "HunhowTalentOffers" && /^items:\/Lotus\/Types\/Recipes\/Weapons\/WeaponParts\/(?:Orion|Sirius)ScytheBladeBlueprint$/.test(spec.rewardItemId);
            Object.assign(prior, AcquisitionRouteSchema.parse({ ...prior, ...fields, prerequisites: gates,
                prerequisitesDisposition: retainRecordedGates && gates.length > spec.prerequisites.length ? prior.prerequisitesDisposition : spec.prerequisitesDisposition,
                rewardAlias: { ...prior.rewardAlias, value: alias ?? prior.rewardAlias.value, sourceDataset: primary.dataset, evidence: primary },
                context: exactActivity || thumper || regional || occ.section === "Transient" || occ.section === "NightwaveSeasonRankRewards" ? spec.context : { ...prior.context, ...spec.context,
                    ...(rareMiningTool ? { variant: "Requires an Advanced Nosam Cutter or Sunpoint Plasma Drill" } : {}) },
                evidence: exactActivity || exactBladeOffer || regional || occ.section === "MelicaSceneOffers" ? spec.evidence : [...spec.evidence, ...prior.evidence.filter(ev => (!thumper || ev.source === "official" || ev.source === "warframe-wiki")
                    && !(occ.section === "WikiClanResearch" && occ.costsDisposition === "unknown" && /replication price/.test(ev.field ?? ""))
                    && spec.evidence.every(proof => proof.locator !== ev.locator || proof.sourceUrl !== ev.sourceUrl))],
            }));
            for (const duplicate of existing) if (duplicate !== prior) superseded.add(duplicate);
        } else {
            const before = collector.emitted.length;
            pushSupplementRoute(collector, "verified-primary-payout", spec);
            if (collector.emitted.length === before) continue;
        }
        if (occ.section === "JunctionTaskRewards") {
            for (const route of group ?? []) if (route !== prior && route.sourceKind === "other"
                && (spec.sourceId === "data:junction/task/venus/complete-quest" && route.sourceId === "data:junction/venus-mercury"
                    && route.repeatability === "one-time" && route.id.startsWith("route:reaudit-v2/") && route.rewardAlias.value === "Dreamer's Bond"
                    || spec.sourceId === "data:junction/task/phobos/refine-relic" && route.sourceId === "data:junction/phobos/refine-relic"
                    && route.quantityMin === spec.quantityMin)) superseded.add(route);
        } else if (occ.section === "EnemyEncounterRewards" && occ.sourceId === "data:node/eris-mortem/oestrus") {
            for (const route of group ?? []) if (route.sourceId === spec.sourceId && route.id === "route:wiki/antiserum-fragment-oestrus"
                && route.chance.kind === "unknown" && !route.context.stageLabel) superseded.add(route);
        } else if (occ.section === "FactionMedallionSpawns") {
            for (const route of group ?? []) if (route.sourceKind === "other" && !route.context.stageLabel
                && passBShippedRouteSourceKey(route) === passBOpportunitySourceKey(occ)) superseded.add(route);
        } else if (occ.section === "QuestStageGrants" && occ.rawReward === "Nai-Zhen Kubrow Collar") {
            for (const route of group ?? []) if (route.sourceId === "data:pets/kubrow" && route.id.startsWith("route:wave3-4/")
                && route.chance.kind === "unknown" && !route.costs.length && !route.inputs.length) superseded.add(route);
        } else if (occ.section === "WikiClanResearch" && spec.rewardItemId === "items:/Lotus/Types/StoreItems/Consumables/LisetAirSupportHundredBlueprint") {
            for (const route of group ?? []) if (route.sourceId === "data:foundry/air-support-blueprint" && route.chance.kind === "unknown"
                && !route.costs.length && !route.inputs.length) superseded.add(route);
        } else if (occ.section === "CambionCompanionRevivification") {
            // A weakened animal is one input. A capture is not a second
            // acquisition of the already-revivified companion.
            for (const route of group ?? []) if (route.sourceId === "data:activity/deimos/conservation" && route.sourceKind === "other"
                && route.chance.kind === "unknown" && !route.costs.length && !route.inputs.length
                && route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts") superseded.add(route);
        } else if (occ.section === "MissionExtraRewards" && Object.hasOwn(URANUS_EXTRA_NODES, occ.sourceId)) {
            // This Arcane is paid by the printed extra table, not as a distinct
            // mission-completion payout on the same node.
            for (const route of group ?? []) if (route.sourceId === spec.context.nodeId && route.sourceKind === "mission"
                && route.context.tableId === "json/Arcanes.json" && route.chance.kind === "unknown"
                && route.rewardAlias.sourceDataset === "json/Arcanes.json") superseded.add(route);
        } else if (occ.section === "TauFornaxBounties") {
            // The legacy labels omitted the actual printed bounty level and final-stage payout.
            for (const route of group ?? []) if (Object.hasOwn(FORNAX_LEGACY_BOUNTIES, route.sourceId)) superseded.add(route);
        } else if (occ.section === "MelicaWeaponOffers" && /^items:\/Lotus\/Types\/Recipes\/Weapons\/WeaponParts\/Duelist.+Blueprint$/.test(spec.rewardItemId)) {
            const recipe = exportRecipes[spec.rewardItemId.slice("items:".length)] as { resultType?: string } | undefined;
            if (recipe?.resultType) for (const route of byItem.get(`items:${recipe.resultType}`) ?? []) {
                if (route.sourceId === spec.sourceId && route.sourceKind === "vendor" && route.chance.kind === "unknown"
                    && !route.costs.length && !route.inputs.length && `${route.rewardAlias.value} Blueprint` === occ.rawReward
                    && route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts") superseded.add(route);
            }
        } else if (occ.section === "HelamekStandingOffers") {
            for (const route of group ?? []) if (route.sourceId === "data:vendor/tau/vyathan" && route.sourceKind === "vendor"
                && route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 45" && e.field === "vyathan: Tau Arcane offerings")) superseded.add(route);
        } else if (occ.section === "TauStandingOffers" && spec.sourceId === "data:vendor/tau/takkatamma"
            && /^Brysko (?:Chassis|Neuroptics|Systems) Blueprint$/.test(occ.rawReward)) {
            const componentId = spec.rewardItemId.replace(/Blueprint$/, "Component");
            for (const route of byItem.get(componentId) ?? []) if (route.sourceId === spec.sourceId && route.sourceKind === "vendor"
                && `${route.rewardAlias.value} Blueprint` === occ.rawReward && route.evidence.some(e => e.source === "official"
                    && e.dataset === "Warframe Update 45" && e.field === "Brysko: Takkatamma offerings")) superseded.add(route);
        } else if (occ.section === "SentinelDefaultWeapons" && spec.rewardItemId === "items:/Lotus/Types/Sentinels/SentinelWeapons/PrismaBurstLaserPistol") {
            for (const route of group ?? []) if (route.sourceId === "data:baro/void-trader" && route.chance.kind === "unknown"
                && route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts") superseded.add(route);
        } else if (occ.section === "HunhowTalentOffers" && /^items:\/Lotus\/Types\/Recipes\/Weapons\/WeaponParts\/(?:Orion|Sirius)ScytheBladeBlueprint$/.test(spec.rewardItemId)) {
            for (const route of group ?? []) if (route !== prior && route.sourceId === HUNHOW_SOURCE && route.sourceKind === "vendor"
                && route.context.vendorId === "hunhow" && formatCostKey(route.costs) !== formatCostKey(spec.costs)) superseded.add(route);
        } else if (occ.section === "QuestRewards" && spec.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoBlueprint"
            && spec.sourceId === "data:quest/tau") {
            for (const route of group ?? []) if (route !== prior && route.id === "route:official/tau/brysko-blueprint"
                && route.sourceId === "data:quest/tau" && route.availability === "unknown") superseded.add(route);
        } else if (occ.section === "NaberusSeasonalOffers" && (spec.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeSortieBlueprint"
            || spec.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/OperationsLaceraBlueprint")) {
            for (const route of group ?? []) if (route.sourceId === "data:events/naberus" && route.chance.kind === "unknown"
                && route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts") superseded.add(route);
        } else if (occ.section === "NaberusSeasonalOffers" && spec.rewardItemId === "items:/Lotus/Upgrades/Skins/Scarves/DOTD2025MonarchSyandana") {
            for (const route of group ?? []) if (route.id.startsWith("route:seasonal-vendor-cosmetic/")
                && (route.sourceId === "data:nightwave/rank-reward" || route.sourceId === "data:nightwave/cred-offerings" && !route.costs.length)) {
                superseded.add(route);
            }
        } else if (occ.section === "SyandanaMarketBundles" && spec.rewardItemId === "items:/Lotus/Upgrades/Skins/Scarves/HolidayTurtleNeckScarf") {
            for (const route of group ?? []) if (route !== prior && route.id.startsWith("route:solstice-market/")
                && route.sourceId === "data:market/platinum" && route.availability === "available"
                && formatCostKey(route.costs) === formatCostKey(spec.costs)) superseded.add(route);
        }
    }
    removeBuiltClanProjections(routes, superseded, occurrences, exportRecipes, corpus);
    if (de?.status === "ok" && de.sha256) {
        const header = "Duviri/Endless: Repeated Rewards (Hard)";
        const slots = corpus.getDeDropRows().filter(row => row.section === "Missions" && row.sourceHeader === header);
        if (slots.length === 11 && slots.every(row => row.rotationOrStage == null && row.chanceFraction === .0909)
            && new Set(slots.map(row => row.rawItemCell)).size === slots.length) {
            const labels = new Set(slots.map(row => normLabelKey(row.rawItemCell)));
            for (const route of routes) if (route.sourceId === "data:node/duviri/endless-repeated-rewards-hard" && route.sourceKind === "mission"
                && route.context.tableId === `missionRewards/${header}/flat`
                && route.rewardAlias.sourceDataset === "external/warframe-drop-data/raw/missionRewards.json"
                && !labels.has(normLabelKey(route.rewardAlias.value))) superseded.add(route);
        }
    }
    for (const group of byItem.values()) {
        for (const route of group) {
            if (superseded.has(route)) continue;
            const manual = route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts"
                && route.chance.kind === "unknown" && !route.costs.length && !route.inputs.length;
            if (route.sourceKind === "vendor" && !route.context.isEvent && !route.context.rotation && !route.context.availabilityWindow
                && !hasVerifiedWikiVendorTable(route) && (route.id.startsWith("route:reaudit-v2/") || route.rewardAlias.sourceDataset === "Grendel locator missions")) {
                const costKey = formatCostKey(route.costs, route.inputs);
                const source = passBShippedRouteSourceKey(route);
                if (group.some(other => hasVerifiedWikiVendorTable(other) && !superseded.has(other) && passBShippedRouteSourceKey(other) === source
                    && other.quantityMin === route.quantityMin && other.quantityMax === route.quantityMax && !other.context.isEvent && !other.context.rotation
                    && !other.context.availabilityWindow && formatCostKey(other.costs, other.inputs) === costKey)) superseded.add(route);
            } else if ((route.sourceId === "data:vendor/syndicate/ostron" && route.context.tableId?.startsWith("syndicates/Ostron/")
                || route.sourceId === "data:vendor/cetus/suumbaat" && !hasVerifiedWikiVendorTable(route))
                && route.costs.length === 1 && route.costs[0]?.currencyId === "currency:standing/ostron" && !route.inputs.length) {
                const price = route.costs[0].amount;
                if (group.some(other => other !== route && !superseded.has(other) && hasVerifiedWikiVendorTable(other)
                    && (price === 7500 && other.sourceId === "data:vendor/cetus/suumbaat" && other.costs[0]?.amount === 7000
                        && (other.context.tableId === wikiVendorTableId("Old Man Suumbaat", 11) || other.context.tableId === wikiVendorTableId("Old Man Suumbaat", 12))
                        || price === 100 && other.sourceId === "data:vendor/cetus/teasonai" && other.context.tableId === wikiVendorTableId("Master Teasonai", 4)
                        && other.costs[0]?.amount === 200))) superseded.add(route);
            } else if (route.sourceId === "data:vendor/syndicate/the-holdfasts" && route.context.tableId === "syndicates/The Holdfasts/The Holdfasts (Cavalero), Angel"
                && route.rewardAlias.sourceDataset === "external/warframe-drop-data/raw/syndicates.json"
                && /^items:\/Lotus\/Upgrades\/Skins\/Effects\/VoidAngelEphemera[AB]$/.test(route.rewardItemId)
                && group.some(other => other !== route && !superseded.has(other) && other.sourceId === route.sourceId
                    && other.rewardAlias.sourceDataset === "Warframe Wiki: Cavalero" && other.costs[0]?.amount === route.costs[0]?.amount)) {
                superseded.add(route);
            } else if (route.sourceId === "data:additionalitembyavatar/void-surplus"
                && route.rewardAlias.sourceDataset === "external/warframe-drop-data/raw/additionalItemByAvatar.json"
                && group.some(other => other !== route && !superseded.has(other) && other.sourceId === "data:vendor/baro-ki-teer/void-surplus")) {
                superseded.add(route);
            } else if (route.id.startsWith("route:ambulas-regional-resource/") && route.sourceId === "data:resourcebyavatar/ambulas"
                && group.some(other => other !== route && !superseded.has(other) && other.sourceId === route.sourceId
                    && other.id.startsWith("route:regional-enemy-resource/pinned/"))) {
                superseded.add(route);
            } else if (route.sourceId === "data:openworld/deimos/entrati-lab" && route.rewardItemId === "items:/Lotus/Types/Gameplay/EntratiLab/Quest/GargoyleRecipeItem"
                && group.some(other => other !== route && !superseded.has(other) && other.sourceId === "data:quest/whispers-in-the-walls")) {
                superseded.add(route);
            } else if (/^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/Brysko\/Brysko(?:Chassis|Helmet|Systems)Component$/.test(route.rewardItemId)
                && /^data:bounty\/tau\/(?:elder-rustgarden|lastbloom-lounge|manifold-90bf)$/.test(route.sourceId)
                && route.rewardAlias.sourceDataset === "Warframe Update 45") {
                superseded.add(route);
            } else if (manual && (
                route.sourceId === "data:bounty/solaris-united" && group.some(other => other.sourceId.startsWith("data:bounty/solaris/"))
                || route.sourceId === "data:activity/deepmines/bounties" && group.some(other => other.sourceId.startsWith("data:transient/nokko-"))
                || route.sourceId === "data:lich/infested-coda" && route.rewardItemId === "items:/Lotus/Types/Restoratives/Consumable/NemesisBait"
                    && group.some(other => other.sourceId === "data:lich/kuva") && group.some(other => other.sourceId === "data:lich/tenet")
                || route.sourceId === "data:vendor/simaris" && group.some(other => passBShippedRouteSourceKey(other) === "data:vendor/syndicate/cephalon-simaris" && other !== route)
                || route.sourceId === "data:vendor/cetus/quills" && group.some(other => other.sourceId === "data:vendor/syndicate/the-quills")
                || route.sourceId === "data:vendor/cetus/nakak/operational-supply" && group.some(other => other.sourceId === OPERATIONAL_SUPPLY_SOURCE)
                || route.sourceId === "data:quest/the-teacher" && route.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/TnModQuestRifleWeaponBlueprint"
                || route.sourceId === "data:quest/whispers-in-the-walls" && route.rewardItemId === "items:/Lotus/Weapons/Tenno/Grimoire/TnDoppelgangerGrimoire"
            )) {
                superseded.add(route);
            }
        }
    }
    for (const route of routes) {
        const verifiedPool = exactThumperTables.get(route.sourceId);
        if (verifiedPool && !verifiedPool.has(route.rewardItemId) && route.sourceKind === "enemy"
            && route.evidence.some(e => e.dataset === "Warframe Rebalance: Open World Economies")
            && !route.evidence.some(e => e.source === "official" && e.sourceUrl === OFFICIAL_DROP_TABLE_URL)) superseded.add(route);
    }
    if (superseded.size) for (const list of [routes, collector.emitted]) {
        let next = 0;
        for (const route of list) if (!superseded.has(route)) list[next++] = route;
        list.length = next;
    }
}

/** Reconcile the caller's legacy shop routes in place, then return only new route slots. */
export function buildVerifiedCatalogSupplementRoutes(args: {
    existingRoutes: AcquisitionRoute[];
    catalogById: Readonly<Record<string, unknown>>;
    allItemsRaw: readonly unknown[];
    exportSyndicatesRaw: Record<string, unknown>;
    exportRecipesRaw: Record<string, unknown>;
    officialRows: readonly OfficialRow[];
    /** Digest of the approved general drop-row snapshot, not the retained sigil HTML. */
    officialSha256: string;
    protectedItemIds?: ReadonlySet<string>;
    knownSourceIds?: ReadonlySet<string>;
}): AcquisitionRoute[] {
    const defaultSourceIds = args.knownSourceIds ?? new Set(Object.keys(SOURCE_INDEX));
    const collector = createRouteCollector(args.existingRoutes, args.catalogById, defaultSourceIds);
    appendMissingSyndicateVendorRoutes(collector, args.exportSyndicatesRaw);
    appendPlatinumMarketCatalogRoutes(collector, args.existingRoutes, args.allItemsRaw);
    appendObtainable338Routes(collector);
    reconcileExactEnemyModTableIds(args.existingRoutes, args.officialRows);
    reconcileExactBountyStages(args.existingRoutes, args.officialRows, args.officialSha256);
    const lookup = buildCatalogNameLookup(args.catalogById, args.exportRecipesRaw);
    // The export's named product identifies these blueprint rows even when the recipe itself is called only “Blueprint”.
    const abbreviated = Object.entries(args.exportRecipesRaw).filter(([path]) => args.catalogById[`items:${path}`]
        && /^\/Lotus\/Types\/Recipes\/(?:OperatorArmour\/Solaris\/|ArchwingRecipes\/StandardArchwing\/|WarframeRecipes\/Brysko\/|Helmets\/|Weapons\/Skins\/)/.test(path));
    if (abbreviated.length) {
        const base = "external/warframe-public-export-plus/raw/";
        const dict = readJsonGzIfExists<Record<string, string>>(`${base}dict.en.json`);
        const custom = readJsonGzIfExists<Record<string, PayoutExport>>(`${base}ExportCustoms.json`);
        const resources = readJsonGzIfExists<Record<string, PayoutExport>>(`${base}ExportResources.json`);
        for (const [path, value] of abbreviated) {
            if (!value || typeof value !== "object" || !("resultType" in value) || typeof value.resultType !== "string") continue;
            const result = value.resultType;
            const token = (custom?.[result] ?? resources?.[result])?.name;
            const name = token && (dict?.[token] ?? (token.startsWith("/Lotus/Language/") ? undefined : token));
            if (!name) continue;
            const id = `items:${path}`;
            const key = normLabelKey(`${name.replace(/\s+Blueprint$/i, "")} Blueprint`);
            const matches = lookup.itemsByName.get(key);
            if (!matches) lookup.itemsByName.set(key, [id]);
            else if (!matches.includes(id)) matches.push(id);
        }
    }
    const offers = readPrimaryShopOffers(args.catalogById, lookup, args.exportRecipesRaw, args.exportSyndicatesRaw, args.protectedItemIds);
    reconcilePinnedPageShops(collector, args.existingRoutes, lookup, args.exportRecipesRaw, args.protectedItemIds);
    const represented = reconcilePrimaryShopOffers(args.existingRoutes, offers, collector.emitted);
    for (const offer of offers) if (!offer.evidenceOnly && !represented.has(offer)) pushSupplementRoute(collector, offer.prefix, offer.spec);
    const rivenPath = "mods:/Lotus/Upgrades/Mods/Randomized/";
    const companion = `${rivenPath}RawSentinelWeaponRandomMod`;
    const rifle = `${rivenPath}LotusRifleRandomModRare`;
    const incorrectSiblings = new Set<AcquisitionRoute>();
    for (const [correct, wrong, source, vendor, slot] of [
        [SAGEK_BARREL, SAGEK_STOCK_STUB, "data:vendor/roathe/la-cathedrale", "Roathe", 16],
        [companion, rifle, "data:vendor/duviri/acrithis", "Acrithis", 14],
        [companion, rifle, "data:vendor/syndicate/cephalon-simaris", "Cephalon Simaris", 35],
    ] as const) {
        const table = wikiVendorTableId(vendor, slot);
        let replacement: AcquisitionRoute | undefined;
        for (const list of [collector.emitted, args.existingRoutes]) {
            replacement = list.find(route => route.rewardItemId === correct && route.sourceKind === "vendor"
                && passBShippedRouteSourceKey(route) === source && route.context.tableId === table
                && hasWikiVendorListingEvidence(route.evidence, vendor, slot));
            if (replacement) break;
        }
        if (!replacement) continue;
        const payment = formatCostKey(replacement.costs, replacement.inputs);
        for (const route of args.existingRoutes) if (route.rewardItemId === wrong && route.sourceKind === "vendor"
            && passBShippedRouteSourceKey(route) === source && route.context.tableId === table && formatCostKey(route.costs, route.inputs) === payment
            && hasWikiVendorListingEvidence(route.evidence, vendor, slot)) incorrectSiblings.add(route);
    }
    if (incorrectSiblings.size) {
        let next = 0;
        for (const route of args.existingRoutes) if (!incorrectSiblings.has(route)) args.existingRoutes[next++] = route;
        args.existingRoutes.length = next;
    }
    appendOfficialSigilByAvatarRoutes(collector, args.existingRoutes, args.exportRecipesRaw);
    appendNormalCircuitRoutes(collector, args.existingRoutes, args.exportRecipesRaw);
    appendRemainingExportSyndicateAndRegionRoutes(collector, args.exportSyndicatesRaw, args.existingRoutes);
    reconcileExactNewPayouts(collector, args.existingRoutes, lookup, args.exportRecipesRaw, args.exportSyndicatesRaw, args.allItemsRaw, args.protectedItemIds);
    return collector.emitted;
}

export type Curated338DispositionSpec = {
    status: Exclude<ItemAcquisitionDispositionStatus, "gameplay-unverified" | "recent-update">;
    label: string;
    reason: string;
    wikiUrl: string;
    wikiRevision: string;
    locator: string;
    originalRoute?: string;
    changedIn?: string;
    redirectTargetId?: string;
    tradableNote?: string;
};

const WRAPPER_REDIRECT_BY_ID: Readonly<Record<string, [string, string, string, string, string]>> = {
    "items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLanthornBundle": ["items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB", "Fixed-quantity 3x Entrati Lanthorn pickup bundle wrapper awarded by Gruzzlings and Netracells; inventory balance credits canonical Entrati Lanthorn.", "https://wiki.warframe.com/w/Entrati_Lanthorn?oldid=2827118", "revid:2827118", "Entrati Lanthorn#Acquisition"],
    "items:/Lotus/Types/Items/MiscItems/PolymerBundle240TutorialQuest": ["items:/Lotus/Types/Items/MiscItems/PolymerBundle", "Tutorial quest 240x Polymer Bundle delivery wrapper; unpacks directly into canonical Polymer Bundle.", "https://wiki.warframe.com/w/Polymer_Bundle?oldid=2816361", "revid:2816361", "Polymer Bundle#Lead"],
    "items:/Lotus/Types/Items/MiscItems/PolymerBundleRaidTutorial": ["items:/Lotus/Types/Items/MiscItems/PolymerBundle", "Tutorial raid Polymer Bundle delivery wrapper; unpacks directly into canonical Polymer Bundle.", "https://wiki.warframe.com/w/Polymer_Bundle?oldid=2816361", "revid:2816361", "Polymer Bundle#Lead"],
    "items:/Lotus/Types/Items/MiscItems/Salvage1000JunctionReward": ["items:/Lotus/Types/Items/MiscItems/Salvage", "Junction completion 1,000x Salvage delivery wrapper; unpacks directly into canonical Salvage.", "https://wiki.warframe.com/w/Salvage?oldid=2815841", "revid:2815841", "Salvage#Lead"],
    "items:/Lotus/Types/Items/MiscItems/Salvage450TutorialQuest": ["items:/Lotus/Types/Items/MiscItems/Salvage", "Tutorial quest 450x Salvage delivery wrapper; unpacks directly into canonical Salvage.", "https://wiki.warframe.com/w/Salvage?oldid=2815841", "revid:2815841", "Salvage#Lead"],
    "items:/Lotus/Types/Items/MiscItems/Salvage500JunctionReward": ["items:/Lotus/Types/Items/MiscItems/Salvage", "Junction completion 500x Salvage delivery wrapper; unpacks directly into canonical Salvage.", "https://wiki.warframe.com/w/Salvage?oldid=2815841", "revid:2815841", "Salvage#Lead"],
    "items:/Lotus/Types/Items/MiscItems/SalvageRaidTutorial": ["items:/Lotus/Types/Items/MiscItems/Salvage", "Tutorial raid Salvage delivery wrapper; unpacks directly into canonical Salvage.", "https://wiki.warframe.com/w/Salvage?oldid=2815841", "revid:2815841", "Salvage#Lead"],
    "items:/Lotus/Types/Items/MiscItems/SteelEssence20Pack": ["items:/Lotus/Types/Items/MiscItems/SteelEssence", "Fixed-quantity 20x Steel Essence bundle wrapper; unpacks directly into canonical Steel Essence.", "https://wiki.warframe.com/w/Steel_Essence?oldid=2819427", "revid:2819427", "Steel Essence#Acquisition"],
    "items:/Lotus/Types/Recipes/Weapons/LowKatanaBlueprint": ["items:/Lotus/Types/Recipes/Weapons/ConvertKatanaBlueprint", "Alternate internal recipe wrapper for Dragon Nikana Blueprint; players purchase the canonical Dragon Nikana Blueprint from the Market for Credits.", "https://wiki.warframe.com/w/Dragon_Nikana?oldid=2797803", "revid:2797803", "Dragon Nikana#Acquisition"],
    "items:/Lotus/Types/Items/Deimos/InfestedWyrmBlood": ["items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA", "Duplicate internal Deimos wyrm-residue record — canonical Fass Residue and its Cambion Drift bounty/scavenging routes are tracked under Cambion Drift Wyrm Residue (items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA).", "https://wiki.warframe.com/w/Fass_Residue?oldid=2795942", "revid:2795942", "Fass Residue#Acquisition"],
    "items:/Lotus/Types/Recipes/Weapons/BratonBlueprint": ["items:/Lotus/Weapons/Tenno/Rifle/Braton", "Unused internal blueprint wrapper for Braton; Braton is purchased pre-built for 25,000 Credits in the Market.", "https://wiki.warframe.com/w/Braton?oldid=2818120", "revid:2818120", "Braton#Acquisition"],
    "items:/Lotus/Types/Recipes/Weapons/LatoBlueprint": ["items:/Lotus/Weapons/Tenno/Pistol/Pistol", "Unused internal blueprint wrapper for Lato; Lato is acquired pre-built for 10,000 Credits in the Market or chosen during Awakening.", "https://wiki.warframe.com/w/Lato?oldid=2817277", "revid:2817277", "Lato#Acquisition"],
    "items:/Lotus/Types/Game/CatbrowPet/CatbrowPetRecipe": ["items:/Lotus/Types/Game/CatbrowPet/CheshireCatbrowPetPowerSuit", "Internal Incubator random-incubation recipe record triggered when breeding a Kavat with 10 Kavat Genetic Codes and an Incubator Power Core.", "https://wiki.warframe.com/w/Kavat_Genetic_Code?oldid=2831675", "revid:2831675", "Kavat Genetic Code#Acquisition"],
    "items:/Lotus/Types/Game/CatbrowPet/CatbrowPetUpgradedRecipe": ["items:/Lotus/Types/Game/CatbrowPet/CheshireCatbrowPetPowerSuit", "Internal upgraded Incubator Segment random-incubation recipe record triggered when breeding a Kavat in the Orbiter Incubator.", "https://wiki.warframe.com/w/Kavat_Genetic_Code?oldid=2831675", "revid:2831675", "Kavat Genetic Code#Acquisition"],
    "items:/Lotus/Types/Game/KubrowPet/KubrowPetRecipe": ["items:/Lotus/Types/Game/KubrowPet/AdventurerKubrowPetPowerSuit", "Internal Incubator random-incubation recipe record triggered when hatching a Kubrow Egg with an Incubator Power Core.", "https://wiki.warframe.com/w/Howl_of_the_Kubrow?oldid=2808142", "revid:2808142", "Howl of the Kubrow#Walkthrough"],
    "items:/Lotus/Types/Game/KubrowPet/KubrowPetUpgradedRecipe": ["items:/Lotus/Types/Game/KubrowPet/AdventurerKubrowPetPowerSuit", "Internal Nutrio Incubator Segment random-incubation recipe record triggered when hatching a Kubrow Egg.", "https://wiki.warframe.com/w/Howl_of_the_Kubrow?oldid=2808142", "revid:2808142", "Howl of the Kubrow#Walkthrough"],
    "items:/Lotus/Types/Game/KubrowPet/KubrowQuestPetRecipe": ["items:/Lotus/Types/Game/KubrowPet/AdventurerKubrowPetPowerSuit", "Internal quest incubation recipe record executed once during Howl of the Kubrow.", "https://wiki.warframe.com/w/Howl_of_the_Kubrow?oldid=2808142", "revid:2808142", "Howl of the Kubrow#Walkthrough"],
    "items:/Lotus/Types/Recipes/Lens/AttackLensLuaBlueprint": ["items:/Lotus/Types/Recipes/Lens/GenericLensLuaBlueprint", "School-specific Foundry conversion recipe for Lua Madurai Lens; Apollo (Lua) Disruption Rotation C drops the generic Lua Lens Blueprint, which crafts into any Focus School using that school's Eidolon Lens.", "https://wiki.warframe.com/w/Lua_Lens?oldid=2797097", "revid:2797097", "Lua Lens#Acquisition"],
    "items:/Lotus/Types/Recipes/Lens/DefenseLensLuaBlueprint": ["items:/Lotus/Types/Recipes/Lens/GenericLensLuaBlueprint", "School-specific Foundry conversion recipe for Lua Vazarin Lens; Apollo (Lua) Disruption Rotation C drops the generic Lua Lens Blueprint, which crafts into any Focus School using that school's Eidolon Lens.", "https://wiki.warframe.com/w/Lua_Lens?oldid=2797097", "revid:2797097", "Lua Lens#Acquisition"],
    "items:/Lotus/Types/Recipes/Lens/PowerLensLuaBlueprint": ["items:/Lotus/Types/Recipes/Lens/GenericLensLuaBlueprint", "School-specific Foundry conversion recipe for Lua Zenurik Lens; Apollo (Lua) Disruption Rotation C drops the generic Lua Lens Blueprint, which crafts into any Focus School using that school's Eidolon Lens.", "https://wiki.warframe.com/w/Lua_Lens?oldid=2797097", "revid:2797097", "Lua Lens#Acquisition"],
    "items:/Lotus/Types/Recipes/Lens/TacticLensLuaBlueprint": ["items:/Lotus/Types/Recipes/Lens/GenericLensLuaBlueprint", "School-specific Foundry conversion recipe for Lua Naramon Lens; Apollo (Lua) Disruption Rotation C drops the generic Lua Lens Blueprint, which crafts into any Focus School using that school's Eidolon Lens.", "https://wiki.warframe.com/w/Lua_Lens?oldid=2797097", "revid:2797097", "Lua Lens#Acquisition"],
    "items:/Lotus/Types/Recipes/Lens/WardLensLuaBlueprint": ["items:/Lotus/Types/Recipes/Lens/GenericLensLuaBlueprint", "School-specific Foundry conversion recipe for Lua Unairu Lens; Apollo (Lua) Disruption Rotation C drops the generic Lua Lens Blueprint, which crafts into any Focus School using that school's Eidolon Lens.", "https://wiki.warframe.com/w/Lua_Lens?oldid=2797097", "revid:2797097", "Lua Lens#Acquisition"],
};

const EXACT_338_DISPOSITIONS: Readonly<Record<string, Curated338DispositionSpec>> = {
    // Quest-one-time Captura scenes & quest-exclusive items
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDrifterCamp": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted automatically upon completing The New War quest when unlocking the Drifter's Camp on Earth.", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Quest_Scenes", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileSacrificeCourtyard": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted automatically via Inbox upon completing The Sacrifice quest.", wikiUrl: "https://wiki.warframe.com/w/The_Sacrifice?oldid=2825951", wikiRevision: "revid:2825951", locator: "The Sacrifice#Rewards", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileTWWTeshinEnding": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted automatically via Inbox upon completing The War Within quest for the first time (added in Update 22.9).", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Patch_History[Update 22.9]", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileTWWMountainPeakHub": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Unlocked through The War Within / Yuvan Peak story progression.", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Quest_Scenes", tradableNote: "Untradable quest scene." },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileWraithQuestArena": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted upon completing the Call of the Tempestarii quest.", wikiUrl: "https://wiki.warframe.com/w/Call_of_the_Tempestarii?oldid=2833532", wikiRevision: "revid:2833532", locator: "Call of the Tempestarii#Rewards", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/PhotoBooth/JadeShadows/PhotoboothTileStalkerCave": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted upon completing the Jade Shadows quest (Stalker's Lair).", wikiUrl: "https://wiki.warframe.com/w/Stalker's_Lair?oldid=2720808", wikiRevision: "revid:2720808", locator: "Stalker's Lair#Lead", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/PhotoBooth/TauFornax/PhotoboothTileQuestAlbrechtsHideaway": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted upon completing the Tau story quest.", wikiUrl: "https://wiki.warframe.com/w/Tau_(Quest)?oldid=2836974", wikiRevision: "revid:2836974", locator: "Tau (Quest)#Rewards", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileQuestTauNarmerThroneRoom": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted through Tau / Prologue to Tau story quest completion.", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Patch_History[Update 45.0.3]", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/MiscItems/ArchWingNavCode": { status: "quest-one-time", label: "One-Time Quest Item", reason: "Quest-only Orokin Archive Excavation objective item collected exclusively during The Archwing quest.", wikiUrl: "https://wiki.warframe.com/w/The_Archwing?oldid=2775207", wikiRevision: "revid:2775207", locator: "The Archwing#Walkthrough" },
    "items:/Lotus/Types/Gameplay/JadeShadows/Resources/BioplasmaItem": { status: "quest-one-time", label: "One-Time Quest Item", reason: "Quest-only Spy vault objective item retrieved by Stalker on Phobos during the Jade Shadows quest.", wikiUrl: "https://wiki.warframe.com/w/Jade_Shadows?oldid=2796507", wikiRevision: "revid:2796507", locator: "Jade Shadows#Walkthrough" },
    "items:/Lotus/Types/TauFornax/Quest/OneMillionChipsItem": { status: "quest-one-time", label: "One-Time Quest Item", reason: "Quest-exclusive casino stake item used during The Fornax Ante story sequence on Fornax.", wikiUrl: "https://wiki.warframe.com/w/Fornax?oldid=2836928", wikiRevision: "revid:2836928", locator: "Fornax#Lead" },
    "items:/Lotus/Types/Keys/AssassinateVayHekKey": { status: "quest-one-time", label: "Quest-Unlocked Mission Key", reason: "Crafted from the reusable Mutalist Alad V Assassinate Key Blueprint awarded once upon completing the Patient Zero quest (using Mutalist Alad V Nav Coordinates from Infested Outbreak Invasions).", wikiUrl: "https://wiki.warframe.com/w/Mutalist_Alad_V_Assassinate?oldid=2568088", wikiRevision: "revid:2568088", locator: "Mutalist Alad V Assassinate#Notes", tradableNote: "Crafted Mutalist Alad V Assassinate Keys are tradable between players." },
    // Inherent / Auto-granted
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTilePlayerShip": { status: "inherent", label: "Inherent Default Scene", reason: "Default Orbiter Captura scene automatically unlocked for all Tenno accounts (added in Update 26.1).", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Patch_History[Update 26.1]" },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileCorpusShipMedCargoRoom": { status: "inherent", label: "Inherent Default Scene", reason: "Default Corpus Ship Captura scene (renamed from Corpus Ship Freight Scene in Update 28) automatically unlocked for all Tenno accounts.", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Patch_History[Update 28]" },

    "items:/Lotus/Types/Restoratives/Consumable/RecallToRailjack": { status: "auto-granted", label: "Intrinsic Capability", reason: "Omni Recall Warp function automatically enabled inside Empyrean missions upon unlocking Tactical Intrinsic Rank 4.", wikiUrl: "https://wiki.warframe.com/w/Railjack/Intrinsics?oldid=2827320", wikiRevision: "revid:2827320", locator: "Railjack/Intrinsics#Tactical" },
    "items:/Lotus/Types/Items/MiscItems/1999FixedStickersPack": { status: "auto-granted", label: "Activity Sticker Container", reason: "Internal Peely Pix sticker pack container opened automatically when earning Pix Chips / Temporal Archimedea rewards from Kaya Velasco in Höllvania.", wikiUrl: "https://www.warframe.com/en/patch-notes/pc/38-5-0", wikiRevision: "update:38.5.0", locator: "Update 38.5#Temporal_Archimedea" },
    "items:/Lotus/Types/Items/MiscItems/1999FreeStickersPack": { status: "auto-granted", label: "Activity Sticker Container", reason: "Internal starter Peely Pix sticker pack container granted automatically when unlocking Kaya Velasco's Temporal Archimedea in Höllvania.", wikiUrl: "https://www.warframe.com/en/patch-notes/pc/38-5-0", wikiRevision: "update:38.5.0", locator: "Update 38.5#Temporal_Archimedea" },
    // Entitlements & Seasonal / Historical Event items
    "items:/Lotus/Types/Items/Emotes/GeminiEmote": { status: "entitlement", label: "Bundle Entitlement", reason: "Automatically granted alongside any Gemini Series Skin purchase (275 Platinum) or Gemini Collection in the in-game Market.", wikiUrl: "https://wiki.warframe.com/w/Gemini_Skins?oldid=2830189", wikiRevision: "revid:2830189", locator: "Gemini Skins#Acquisition" },
    "items:/Lotus/Types/Items/PhotoBooth/CinematicTiles/YareliPrimeEndPose": { status: "entitlement", label: "Prime Access Exclusive", reason: "Exclusive Captura scene bundled with Yareli Prime Access / Prime Accessories (marked untradable in Hotfix 40.0.2).", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Patch_History[Hotfix 40.0.2]", changedIn: "Hotfix 40.0.2", tradableNote: "Untradable Prime Accessories item." },
    "items:/Lotus/Types/Game/ShipScenes/ChineseNewYearScene": { status: "event-or-promo", label: "Seasonal Holiday Cosmetic", reason: "Seasonal Lunar Renewal Orbiter interior decoration sold in the Market during annual Lunar Renewal celebrations.", wikiUrl: "https://wiki.warframe.com/w/Lunar_Renewal?oldid=2825909", wikiRevision: "revid:2825909", locator: "Lunar Renewal#Overview", originalRoute: "Lunar Renewal Market seasonal listing" },
    "items:/Lotus/Types/Items/ShipLayerCNY": { status: "event-or-promo", label: "Seasonal Holiday Cosmetic", reason: "Seasonal Lunar Renewal Orbiter interior decoration layer sold in the Market during annual Lunar Renewal celebrations.", wikiUrl: "https://wiki.warframe.com/w/Lunar_Renewal?oldid=2825909", wikiRevision: "revid:2825909", locator: "Lunar Renewal#Overview", originalRoute: "Lunar Renewal Market seasonal listing" },
    "items:/Lotus/Types/Game/ShipScenes/ChristmasScene": { status: "event-or-promo", label: "Seasonal Holiday Cosmetic", reason: "Seasonal winter Festive Interior Decorations sold in the Market for 1 Credit during Tennobaum / winter holidays.", wikiUrl: "https://wiki.warframe.com/w/Orbiter?oldid=2832503", wikiRevision: "revid:2832503", locator: "Orbiter#Appearance", originalRoute: "Winter Holiday Market 1-Credit listing" },
    "items:/Lotus/Types/Items/ShipChristmasifier": { status: "event-or-promo", label: "Seasonal Holiday Cosmetic", reason: "Seasonal winter Festive Interior Decorations toggle sold in the Market for 1 Credit during Tennobaum / winter holidays.", wikiUrl: "https://wiki.warframe.com/w/Orbiter?oldid=2832503", wikiRevision: "revid:2832503", locator: "Orbiter#Appearance", originalRoute: "Winter Holiday Market 1-Credit listing" },
    "items:/Lotus/Types/Items/ShipDecos/EmberVermillionBobbleHead": { status: "event-or-promo", label: "Historical Nightwave Reward", reason: "Awarded at Rank 2 (20,000 Standing) during Nightwave: Nora's Mix Volume 5; eligible for future Nightwave or Baro Ki'Teer rotations.", wikiUrl: "https://wiki.warframe.com/w/Nightwave/Nora's_Mix_Volume_5?oldid=2815350", wikiRevision: "revid:2815350", locator: "Nightwave/Nora's Mix Volume 5#Rank_2", originalRoute: "Nightwave: Nora's Mix Vol. 5 Rank 2" },
    "items:/Lotus/Types/Items/ShipDecos/FrostHarkaBobbleHead": { status: "event-or-promo", label: "Historical Nightwave Reward", reason: "Awarded at Rank 10 (100,000 Standing) during Nightwave: Nora's Mix Volume 5; eligible for future Nightwave or Baro Ki'Teer rotations.", wikiUrl: "https://wiki.warframe.com/w/Nightwave/Nora's_Mix_Volume_5?oldid=2815350", wikiRevision: "revid:2815350", locator: "Nightwave/Nora's Mix Volume 5#Rank_10", originalRoute: "Nightwave: Nora's Mix Vol. 5 Rank 10" },
    "items:/Lotus/Types/Items/MiscItems/NoraIntermissionSixteenCreds": { status: "event-or-promo", label: "Historical Nightwave Currency", reason: "Series-specific Cred earned from rank tiers during Nightwave: Amir's Shockwave; unspent Creds from concluded series remain in inventory for Credit sale.", wikiUrl: "https://wiki.warframe.com/w/Nightwave/Amir's_Shockwave?oldid=2827166", wikiRevision: "revid:2827166", locator: "Nightwave/Amir's Shockwave#Ranking_Rewards", originalRoute: "Nightwave: Amir's Shockwave rank rewards" },
    "items:/Lotus/Types/StoreItems/Consumables/Restoratives/RazorbackCipherBlueprint": { status: "event-or-promo", label: "Recurring Event Inbox Blueprint", reason: "Reusable blueprint delivered automatically via Lotus Inbox message whenever a Razorback Armada Invasion reaches 100% construction.", wikiUrl: "https://wiki.warframe.com/w/Razorback_Cipher?oldid=2726235", wikiRevision: "revid:2726235", locator: "Razorback Cipher#Acquisition", originalRoute: "Lotus Inbox during Razorback Armada" },
};

export function getCurated338DispositionOverride(itemId: string): Curated338DispositionSpec | null {
    const exact = EXACT_338_DISPOSITIONS[itemId];
    if (exact) return exact;

    const wrap = WRAPPER_REDIRECT_BY_ID[itemId];
    if (wrap) {
        const [redirectTargetId, reason, wikiUrl, wikiRevision, locator] = wrap;
        return {
            status: "wrapper-redirect",
            label: "Reward Bundle Wrapper",
            reason,
            wikiUrl,
            wikiRevision,
            locator,
            redirectTargetId,
        };
    }

    // 15 KIM Protoframe Date Captura Scenes (Lyon, Marie Leroux, Roathe)
    if (/\/PhotoboothTileDate(Lyon|Marie|Roathe)/.test(itemId)) {
        const partner = itemId.includes("DateLyon") ? "Lyon" : itemId.includes("DateMarie") ? "Marie Leroux" : "Roathe";
        return {
            status: "auto-granted",
            label: "KIM Relationship Unlock",
            reason: `Unlocked automatically upon reaching the Kinemantik Instant Messenger (KIM) date milestone with ${partner} in La Cathédrale.`,
            wikiUrl: "https://wiki.warframe.com/w/Kinemantik_Instant_Messenger?oldid=2827213",
            wikiRevision: "revid:2827213",
            locator: `Kinemantik Instant Messenger#Date_Scene_Checklist[${partner}]`,
            tradableNote: "Untradable personal relationship milestone scene.",
        };
    }

    // Retired Operation: Sling-Stone Corruptors
    if (/(?:Alpha|Beta|Stable)Corruptor/.test(itemId)) {
        return {
            status: "retired",
            label: "Retired Event Item",
            reason: "Permanently retired Fomorian sabotage item from Operation: Sling-Stone (Update 9.3, July 2013).",
            wikiUrl: "https://wiki.warframe.com/w/Operation_Sling-Stone?oldid=2760540",
            wikiRevision: "revid:2760540",
            locator: "Operation Sling-Stone#Overview",
            originalRoute: "Infested drops during Operation: Sling-Stone (July 26–29, 2013)",
            changedIn: "Update 9.4 (2013)",
        };
    }

    // Retired Vay Hek Frequency Triangulator
    if (itemId === "items:/Lotus/Types/Keys/VeyHekKey") {
        return {
            status: "retired",
            label: "Permanently Retired Key",
            reason: "Permanently retired Councilor Vay Hek boss key; Update 15.13 (2015-02-05) opened Oro (Earth) to Mastery Rank 5+ Tenno without requiring a key.",
            wikiUrl: "https://wiki.warframe.com/w/Vay_Hek_Frequency_Triangulator?oldid=2224966",
            wikiRevision: "revid:2224966",
            locator: "Vay Hek Frequency Triangulator#Acquisition",
            originalRoute: "Crafted from Ceres Prosecutor Beacon drops (Update 13.0–15.12)",
            changedIn: "Update 15.13 (2015-02-05)",
        };
    }

    // Retired Rare Resource Market Blueprints
    if (/\/(ControlModule|Gallium|Morphics)ResourceBlueprint$/.test(itemId)) {
        const resName = itemId.includes("ControlModule") ? "Control Module" : itemId.includes("Gallium") ? "Gallium" : "Morphics";
        const urlMap: Record<string, [string, string]> = {
            "Control Module": ["https://wiki.warframe.com/w/Control_Module?oldid=2816372", "revid:2816372"],
            Gallium: ["https://wiki.warframe.com/w/Gallium?oldid=2824457", "revid:2824457"],
            Morphics: ["https://wiki.warframe.com/w/Morphics?oldid=2786507", "revid:2786507"],
        };
        const [wikiUrl, wikiRevision] = urlMap[resName]!;
        return {
            status: "retired",
            label: "Retired Market Blueprint",
            reason: `Retired rare-resource conversion blueprint excluded from the current Market (excludeFromMarket: true); ${resName} is farmed directly from planetary missions and containers.`,
            wikiUrl,
            wikiRevision,
            locator: `${resName}#Drop_Locations`,
            originalRoute: "Legacy Platinum Market rare-resource blueprint",
        };
    }

    // Retired Update 1–10 Single-Use Ammo Boxes & Small Restores
    if (/\/Restoratives\/(SelfHealSmall|SelfShieldHeal|TeamHeal|SelfPistolAmmo|SelfRifleAmmo|SelfShotgunAmmo|SelfSniperAmmo)$/.test(itemId)) {
        return {
            status: "retired",
            label: "Permanently Retired Gear",
            reason: "Legacy Update 1–9 single-use Market/Login Gear consumable retired in Update 10.0 when replaced by reusable Clan and Syndicate Squad Restore blueprints.",
            wikiUrl: "https://wiki.warframe.com/w/Squad_Health_Restore?oldid=2792338",
            wikiRevision: "revid:2792338",
            locator: "Squad Health Restore#Notes",
            originalRoute: "Market Credits & Daily Login Rewards prior to Update 10.0",
            changedIn: "Update 10.0",
        };
    }

    // Unused internal upgrade/plant export records (confirmed non-playable records are handled first by getNonPlayableRecordInfo)
    if (
        /(?:LibraryScannerUpgrade|SolarisMiningToolUpgrade|IresPlantItem|OroFungusAPlantItem|OroPorcelainBushAPlantItem)$/.test(
            itemId,
        )
    ) {
        return {
            status: "unreleased",
            label: "Unobtainable Export Record",
            reason: "Internal game-export item record with zero verified active drop tables, vendor offerings, quest grants, or Market listings in the current PC build.",
            wikiUrl: "https://wiki.warframe.com/w/Module:Resources/data?oldid=2836811",
            wikiRevision: "revid:2836811",
            locator: `Module:Resources/data#${itemId.split("/").pop()}`,
        };
    }

    return null;
}
