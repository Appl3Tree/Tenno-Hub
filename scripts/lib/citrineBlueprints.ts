import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PR } from "../../src/domain/ids/prereqIds";
import {
    AcquisitionRouteSchema,
    type AcquisitionRoute,
    type SourceDisagreement,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import { auditBlueprintRoutes, publishedBlueprintOffer } from "./auditWarframeBlueprintRoutes";
import { BANNED_EVIDENCE_URL_RE } from "./judgementPointsAcquisition";
import { DEFAULT_CORPUS_OUT_DIR, loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");
const DEFAULT_EXPORT_WARFRAMES_PATH = path.join(
    REPO_ROOT,
    "external/warframe-public-export-plus/raw/ExportWarframes.json",
);
const DEFAULT_PUBLIC_EXPORT_SYNC_PATH = path.join(
    REPO_ROOT,
    "external/warframe-public-export-plus/raw/.last-sync.json",
);

const RECIPE_BASE = "items:/Lotus/Types/Recipes/WarframeRecipes/";
export const CITRINE_FINISHED_ITEM_ID = "items:/Lotus/Powersuits/Geode/Geode" as const;
export const BELRIC_CRYSTAL_ITEM_ID = "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal" as const;
export const RANIA_CRYSTAL_ITEM_ID = "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal" as const;
export const CITRINE_STANDALONE_PLATINUM_COST = 325 as const;
export const CRYSTAL_BASTION_COLLECTION_PLATINUM_COST = 740 as const;
export const CRYSTAL_BASTION_COLLECTION_ROUTE_ID =
    "route:market-bundle/crystal-bastion-collection-citrine" as const;
export const CITRINE_STANDALONE_FALLBACK_ROUTE_ID = "route:market-platinum/citrine-standalone" as const;
export const CITRINE_DISAGREEMENT_REVIEW_DATE = "2026-12-22" as const;

export const citrineBlueprints = [
    {
        stem: "Geode",
        label: "Citrine",
        belric: 500,
        rania: 500,
        chance: 0.0862,
        acceptedOdds: "8.62%",
        competingWikiOdds: "9.30%",
    },
    {
        stem: "GeodeChassis",
        label: "Citrine Chassis",
        belric: 350,
        rania: 350,
        chance: 0.0565,
        acceptedOdds: "5.65%",
        competingWikiOdds: "6.10%",
    },
    {
        stem: "GeodeHelmet",
        label: "Citrine Neuroptics",
        belric: 350,
        rania: 350,
        chance: 0.0565,
        acceptedOdds: "5.65%",
        competingWikiOdds: "6.10%",
    },
    {
        stem: "GeodeSystems",
        label: "Citrine Systems",
        belric: 300,
        rania: 350,
        chance: 0.0565,
        acceptedOdds: "5.65%",
        competingWikiOdds: "6.10%",
    },
] as const;

export const CITRINE_TOTAL_BELRIC_COST = 1500 as const;
export const CITRINE_TOTAL_RANIA_COST = 1550 as const;

interface VerifiedCitrineCorpusEvidence {
    publicExportRevision: string;
    publicExportRetrievedAt: string;
    dePublishedDate: string;
    deDropTableRevision: string;
    deDropTableRetrievedAt: string;
    deDropTableSha256: string;
    deRowLocatorByLabel: ReadonlyMap<string, string>;
    update323Url: string;
    update323Revision: string;
    update323RetrievedAt: string;
    warframeWikiCitrineUrl: string;
    warframeWikiCitrineRevision: string;
    warframeWikiCitrineRetrievedAt: string;
    warframeWikiMirrorDefenseUrl: string;
    warframeWikiMirrorDefenseRevision: string;
    warframeWikiMirrorDefenseRetrievedAt: string;
    warframeWikiCollectionUrl: string;
    warframeWikiCollectionRevision: string;
    warframeWikiCollectionRetrievedAt: string;
    fandomWikiCitrineUrl: string;
    fandomWikiCitrineRevision: string;
    fandomWikiCitrineRetrievedAt: string;
    fandomWikiCollectionUrl: string;
    fandomWikiCollectionRevision: string;
    fandomWikiCollectionRetrievedAt: string;
}

const citrineCorpusCache = new Map<string, VerifiedCitrineCorpusEvidence>();

function readPublicExportMeta(): { revision: string; retrievedAt: string; geodePlatinumCost: number } {
    let revision = "commit:8ca032d0c3379476c8623d7361ad057a569d0ecc";
    let retrievedAt = "2026-12-22T15:56:34.529Z";
    if (fs.existsSync(DEFAULT_PUBLIC_EXPORT_SYNC_PATH)) {
        const sync = JSON.parse(fs.readFileSync(DEFAULT_PUBLIC_EXPORT_SYNC_PATH, "utf8")) as {
            sourceCommitSha?: string;
            syncedAt?: string;
        };
        if (sync.sourceCommitSha) revision = `commit:${sync.sourceCommitSha}`;
        if (sync.syncedAt) retrievedAt = sync.syncedAt;
    }
    const frames = JSON.parse(fs.readFileSync(DEFAULT_EXPORT_WARFRAMES_PATH, "utf8")) as Record<
        string,
        { platinumCost?: number }
    >;
    const geodePlatinumCost = frames["/Lotus/Powersuits/Geode/Geode"]?.platinumCost ?? 0;
    if (geodePlatinumCost !== CITRINE_STANDALONE_PLATINUM_COST) {
        throw new Error(
            `ExportWarframes.json Citrine platinumCost changed: expected ${CITRINE_STANDALONE_PLATINUM_COST}, got ${geodePlatinumCost}.`,
        );
    }
    return { revision, retrievedAt, geodePlatinumCost };
}

export function loadVerifiedCitrineCorpusEvidence(corpusDir = DEFAULT_CORPUS_OUT_DIR): VerifiedCitrineCorpusEvidence {
    const resolvedDir = path.resolve(corpusDir);
    const cached = citrineCorpusCache.get(resolvedDir);
    if (cached) return cached;

    const corpus = loadOnlineAcquisitionCorpus(resolvedDir);
    const exportMeta = readPublicExportMeta();

    const deManifest = corpus.getDeManifest();
    if (!deManifest?.dropTables.sha256 || !deManifest.dropTables.publishedDateHeader) {
        throw new Error("Missing DE official drop tables manifest in online acquisition corpus.");
    }
    const update323 = corpus.getDePatchNotes().find((pn) => pn.slug === "32-3-0");
    if (!update323 || update323.status !== "ok" || !update323.sha256 || !update323.finalUrl) {
        throw new Error("Missing verified DE Update 32.3 (32-3-0) patch notes in online acquisition corpus.");
    }

    const tyanaRows = corpus
        .findDeDropRowsBySource("Mars/Tyana Pass (Defense)")
        .filter((r) => r.rotationOrStage === "Rotation C");
    const deRowLocatorByLabel = new Map<string, string>();
    for (const bp of citrineBlueprints) {
        const label = `${bp.label} Blueprint`;
        const matches = tyanaRows.filter((r) => r.itemName === label);
        if (matches.length !== 1 || Math.abs((matches[0]!.chanceFraction ?? 0) - bp.chance) > 1e-6) {
            throw new Error(`DE corpus Tyana Pass Rotation C mismatch for ${label}.`);
        }
        deRowLocatorByLabel.set(label, matches[0]!.locator);
    }

    const wfCitrinePkg = corpus.getPageWithSubpages("warframe_wiki", "Citrine");
    const wfCitrineMain = wfCitrinePkg?.subpages.find((sp) => sp.resolvedTitle === "Citrine/Main");
    const wfMirror = corpus.getPageObservation("warframe_wiki", "Mirror Defense");
    const wfCollection = corpus.getPageObservation("warframe_wiki", "Crystal Bastion Collection");
    const wfDropTablesLua = corpus.getLuaModule("warframe_wiki", "Module:DropTables/data");
    const wfVendorsLua = corpus.getLuaModule("warframe_wiki", "Module:Vendors/data");

    const fandomCitrinePkg = corpus.getPageWithSubpages("fandom_wiki", "Citrine");
    const fandomCitrineMain = fandomCitrinePkg?.subpages.find((sp) => sp.resolvedTitle === "Citrine/Main");
    const fandomMirror = corpus.getPageObservation("fandom_wiki", "Mirror Defense");
    const fandomCollection = corpus.getPageObservation("fandom_wiki", "Crystal Bastion Collection");
    const fandomDropTablesLua = corpus.getLuaModule("fandom_wiki", "Module:DropTables/data");
    const fandomVendorsLua = corpus.getLuaModule("fandom_wiki", "Module:Vendors/data");

    if (
        !wfCitrinePkg?.primary.permanentUrl ||
        !wfCitrineMain?.revid ||
        !wfMirror?.permanentUrl ||
        !wfCollection?.permanentUrl ||
        !wfDropTablesLua?.revid ||
        !wfVendorsLua?.revid ||
        !fandomCitrinePkg?.primary.permanentUrl ||
        !fandomCitrineMain?.revid ||
        !fandomMirror?.permanentUrl ||
        !fandomCollection?.permanentUrl ||
        !fandomDropTablesLua?.revid ||
        !fandomVendorsLua?.revid
    ) {
        throw new Error("Incomplete Citrine / Mirror Defense / Crystal Bastion Collection wiki corpus records.");
    }

    // Verify competing 9.3% / 6.1% in both wikis' DropTables Lua modules and 1,500 / 1,550 in both Citrine/Main pages
    for (const [label, lua] of [
        ["Warframe Wiki", wfDropTablesLua.content],
        ["Fandom Wiki", fandomDropTablesLua.content],
    ] as const) {
        if (!lua.includes('"Citrine Blueprint", "Blueprint", 9.3') || !lua.includes('"Citrine Systems Blueprint", "Blueprint", 6.1')) {
            throw new Error(`Expected competing 9.3% / 6.1% Citrine rows in ${label} Module:DropTables/data.`);
        }
    }
    for (const [label, mainObs] of [
        ["Warframe Wiki", wfCitrineMain],
        ["Fandom Wiki", fandomCitrineMain],
    ] as const) {
        const allText = mainObs.fullAcquisitionSections.map((s) => s.wikitext).join("\n");
        if (!/1,550\s+Rania\s+Crystal\s+Fragments/i.test(allText) || !/1,500\s+Belric\s+Crystal\s+Fragments/i.test(allText)) {
            throw new Error(`Expected 1,500 Belric and 1,550 Rania totals in ${label} Citrine/Main.`);
        }
    }
    for (const [label, colObs] of [
        ["Warframe Wiki", wfCollection],
        ["Fandom Wiki", fandomCollection],
    ] as const) {
        const text = colObs.fullAcquisitionSections.map((s) => s.wikitext).join("\n");
        if (!/\{\{pc\|740\}\}/i.test(text) || !/\{\{pc\|325\}\}/i.test(text)) {
            throw new Error(`Expected 740 Platinum bundle and 325 Platinum standalone Citrine prices in ${label} Crystal Bastion Collection.`);
        }
    }

    const verified: VerifiedCitrineCorpusEvidence = {
        publicExportRevision: exportMeta.revision,
        publicExportRetrievedAt: exportMeta.retrievedAt,
        dePublishedDate: deManifest.dropTables.publishedDateHeader,
        deDropTableRevision: `${deManifest.dropTables.publishedDateHeader} (sha256:${deManifest.dropTables.sha256})`,
        deDropTableRetrievedAt: deManifest.dropTables.retrievedAtUtc,
        deDropTableSha256: deManifest.dropTables.sha256,
        deRowLocatorByLabel,
        update323Url: update323.finalUrl,
        update323Revision: `sha256:${update323.sha256}`,
        update323RetrievedAt: update323.retrievedAtUtc,
        warframeWikiCitrineUrl: wfCitrinePkg.primary.permanentUrl,
        warframeWikiCitrineRevision: `oldid:${wfCitrinePkg.primary.revid} (Citrine/Main oldid:${wfCitrineMain.revid}; Module:Vendors/data oldid:${wfVendorsLua.revid})`,
        warframeWikiCitrineRetrievedAt: wfCitrinePkg.primary.retrievedAtUtc,
        warframeWikiMirrorDefenseUrl: wfMirror.permanentUrl,
        warframeWikiMirrorDefenseRevision: `oldid:${wfMirror.revid} (Module:DropTables/data oldid:${wfDropTablesLua.revid}; Citrine oldid:${wfCitrinePkg.primary.revid})`,
        warframeWikiMirrorDefenseRetrievedAt: wfMirror.retrievedAtUtc,
        warframeWikiCollectionUrl: wfCollection.permanentUrl,
        warframeWikiCollectionRevision: `oldid:${wfCollection.revid}`,
        warframeWikiCollectionRetrievedAt: wfCollection.retrievedAtUtc,
        fandomWikiCitrineUrl: fandomCitrinePkg.primary.permanentUrl,
        fandomWikiCitrineRevision: `oldid:${fandomCitrinePkg.primary.revid} (Citrine/Main oldid:${fandomCitrineMain.revid}; Mirror_Defense oldid:${fandomMirror.revid}; Module:DropTables/data oldid:${fandomDropTablesLua.revid}; Module:Vendors/data oldid:${fandomVendorsLua.revid})`,
        fandomWikiCitrineRetrievedAt: fandomCitrinePkg.primary.retrievedAtUtc,
        fandomWikiCollectionUrl: fandomCollection.permanentUrl,
        fandomWikiCollectionRevision: `oldid:${fandomCollection.revid}`,
        fandomWikiCollectionRetrievedAt: fandomCollection.retrievedAtUtc,
    };

    citrineCorpusCache.set(resolvedDir, verified);
    return verified;
}

export function reconcileCitrineBlueprints(
    routes: readonly AcquisitionRoute[],
    recipes: Buffer,
    rows: Array<{ sourceId: string; label: string; chance: number; rotation?: string }>,
    officialHash: string,
    corpusDir = DEFAULT_CORPUS_OUT_DIR,
): AcquisitionRoute[] {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<
        string,
        { resultType?: string; excludeFromMarket?: boolean }
    >;
    const corpus = loadVerifiedCitrineCorpusEvidence(corpusDir);
    const updates = new Map<string, AcquisitionRoute>();
    const additions: AcquisitionRoute[] = [];

    const update323Evidence: SourceEvidence = {
        source: "official",
        dataset: "Warframe: Update 32.3: Citrine's Last Wish",
        field: "Tyana Pass unlock and Otak exchange",
        sourceUrl: corpus.update323Url,
        sourceRevision: corpus.update323Revision,
        retrievedAt: corpus.update323RetrievedAt,
        locator:
            "Update 32.3: Citrine's Last Wish (pc/32-3-0) :: New Warframe: Citrine — Tyana Pass Mirror Defense & Otak 'Unearth Citrine' Offerings",
        authorityLabel: "Update notes",
        confidence: "verified",
    };

    const wfOtakPricesEvidence: SourceEvidence = {
        source: "warframe-wiki",
        dataset: "Warframe Wiki: Citrine acquisition",
        field: "Otak exchange costs in Belric and Rania Crystal Fragments",
        sourceUrl: corpus.warframeWikiCitrineUrl,
        sourceRevision: corpus.warframeWikiCitrineRevision,
        retrievedAt: corpus.warframeWikiCitrineRetrievedAt,
        locator: "Citrine/Main#Lead :: {{Acquisition}} & Module:Vendors/data :: Otak['Unearth Citrine']",
        authorityLabel: "Warframe Wiki",
        confidence: "verified",
    };

    const fandomOtakPricesEvidence: SourceEvidence = {
        source: "fandom-wiki",
        dataset: "Warframe Fandom Wiki: Citrine acquisition",
        field: "Otak exchange costs in Belric and Rania Crystal Fragments",
        sourceUrl: corpus.fandomWikiCitrineUrl,
        sourceRevision: corpus.fandomWikiCitrineRevision,
        retrievedAt: corpus.fandomWikiCitrineRetrievedAt,
        locator: "Citrine/Main#Acquisition :: {{Acquisition}} & Module:Vendors/data :: Otak['Unearth Citrine']",
        authorityLabel: "Fandom archive",
        confidence: "verified",
    };

    for (const entry of citrineBlueprints) {
        const id = RECIPE_BASE + entry.stem + "Blueprint";
        const lotusPath = id.slice(6);
        const expectedResult =
            entry.stem === "Geode"
                ? "/Lotus/Powersuits/Geode/Geode"
                : "/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Component";
        const recipe = exported[lotusPath];
        const mission = routes.filter((r) => r.rewardItemId === id && r.sourceId === "data:node/mars/tyana-pass");
        const row = rows.filter(
            (r) =>
                r.sourceId === "data:node/mars/tyana-pass" &&
                r.label === entry.label + " Blueprint" &&
                r.rotation === "C",
        );
        if (
            recipe?.resultType !== expectedResult ||
            !recipe.excludeFromMarket ||
            mission.length !== 1 ||
            row.length !== 1 ||
            row[0]?.chance !== entry.chance
        ) {
            throw new Error("Review Citrine blueprint: " + id);
        }

        const route = mission[0]!;
        const deLocator =
            corpus.deRowLocatorByLabel.get(`${entry.label} Blueprint`) ??
            "Missions :: Mars/Tyana Pass (Defense) :: Rotation C";
        const deDropEvidence: SourceEvidence = {
            source: "official",
            dataset: "Digital Extremes published drop tables",
            recordPath: lotusPath,
            recordKey: officialHash,
            field: `${entry.label} Blueprint, Tyana Pass Rotation C (${entry.acceptedOdds})`,
            sourceUrl: "https://www.warframe.com/droptables",
            sourceRevision: corpus.deDropTableRevision,
            retrievedAt: corpus.deDropTableRetrievedAt,
            locator: deLocator,
            authorityLabel: "DE drop table",
            confidence: "verified",
        };
        const wfRotationEvidence: SourceEvidence = {
            source: "warframe-wiki",
            dataset: "Warframe Wiki: Citrine / Mirror Defense",
            recordPath: lotusPath,
            field: `Tyana Pass Rotation C ${entry.label} Blueprint slot (wiki table lists unadjusted ${entry.competingWikiOdds})`,
            sourceUrl: corpus.warframeWikiMirrorDefenseUrl,
            sourceRevision: corpus.warframeWikiMirrorDefenseRevision,
            retrievedAt: corpus.warframeWikiMirrorDefenseRetrievedAt,
            locator: "Mirror Defense#Tyana_Pass (Rewards) -> Module:DropTables/data :: MirrorDefense.Rewards.C",
            authorityLabel: "Warframe Wiki",
            confidence: "verified",
        };
        const fandomRotationEvidence: SourceEvidence = {
            source: "fandom-wiki",
            dataset: "Warframe Fandom Wiki: Citrine / Mirror Defense",
            recordPath: lotusPath,
            field: `Tyana Pass Rotation C ${entry.label} Blueprint slot (historical 7-Axi-relic table lists ${entry.competingWikiOdds})`,
            sourceUrl: corpus.fandomWikiCitrineUrl,
            sourceRevision: corpus.fandomWikiCitrineRevision,
            retrievedAt: corpus.fandomWikiCitrineRetrievedAt,
            locator: "Citrine/Main#Acquisition & Mirror Defense#Tyana_Pass -> Module:DropTables/data :: MirrorDefense.Rewards.C",
            authorityLabel: "Fandom archive",
            confidence: "verified",
        };

        const cleanedMissionEvidence = route.evidence.filter(
            (e) =>
                (!e.sourceUrl || !BANNED_EVIDENCE_URL_RE.test(e.sourceUrl)) &&
                e.dataset !== "Warframe official drop tables" &&
                e.dataset !== "Digital Extremes published drop tables" &&
                e.dataset !== update323Evidence.dataset &&
                e.dataset !== wfRotationEvidence.dataset &&
                e.dataset !== fandomRotationEvidence.dataset &&
                e.field !== "One item per named published blueprint or component slot",
        );

        const cleanedRewardAlias =
            route.rewardAlias.evidence.sourceUrl && BANNED_EVIDENCE_URL_RE.test(route.rewardAlias.evidence.sourceUrl)
                ? {
                      ...route.rewardAlias,
                      sourceDataset: deDropEvidence.dataset,
                      evidence: deDropEvidence,
                  }
                : route.rewardAlias;

        const disagreement: SourceDisagreement = {
            field: "chance.value",
            acceptedValue: entry.acceptedOdds,
            acceptedAuthority: `Digital Extremes Official PC Drop Tables (${corpus.dePublishedDate})`,
            competingValue: entry.competingWikiOdds,
            competingSources: [
                "Warframe Wiki (Citrine / Mirror Defense)",
                "Warframe Fandom Wiki (Citrine)",
            ],
            rationale: `Digital Extremes' current published PC drop table (${corpus.dePublishedDate}; sha256 ${corpus.deDropTableSha256.slice(0, 12)}...) lists 8 unvaulted Axi Relics at 7.32% each (58.56%) in Mars/Tyana Pass Rotation C, rescaling ${entry.label} Blueprint to ${entry.acceptedOdds} (pool sum 100%). Both wikis retain ${entry.competingWikiOdds} from the earlier 7-Axi-relic table (7 × 7.90% = 55.30%), with Warframe Wiki's Module:DropTables/data updating only the 8 Axi Relic rows to 7.32% without rescaling non-relic slots (summing to 103.26%). The current published DE PC table supersedes the unadjusted wiki table percentage.`,
            reviewedDate: CITRINE_DISAGREEMENT_REVIEW_DATE,
        };

        updates.set(
            route.id,
            AcquisitionRouteSchema.parse({
                ...route,
                rewardAlias: { ...cleanedRewardAlias, value: `${entry.label} Blueprint` },
                sourceKind: "mission",
                context: { tableId: route.context.tableId, nodeId: route.sourceId, gameMode: "Mirror Defense",
                    rotation: "C", isEvent: false, locationLabel: route.context.locationLabel },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: entry.chance, semantics: "table-slot" },
                costsDisposition: "none",
                costs: [],
                inputDisposition: "none",
                inputs: [],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
                availability: "available",
                tradeEligibility: "untradable",
                repeatability: "repeatable",
                disagreements: [disagreement],
                evidence: [
                    ...cleanedMissionEvidence,
                    deDropEvidence,
                    update323Evidence,
                    wfRotationEvidence,
                    fandomRotationEvidence,
                ],
            }),
        );

        additions.push(
            AcquisitionRouteSchema.parse({
                id: "route:otak-citrine-blueprint/" + createHash("sha256").update(id).digest("hex").slice(0, 24),
                rewardItemId: id,
                rewardAlias: {
                    value: entry.label + " Blueprint",
                    scope: "exact-source",
                    sourceDataset: wfOtakPricesEvidence.dataset,
                    rationale: "Otak exchanges this blueprint for both Crystal Fragment types.",
                    evidence: wfOtakPricesEvidence,
                },
                sourceId: "data:vendor/deimos/otak",
                sourceKind: "vendor",
                context: {
                    vendorId: "data:vendor/deimos/otak",
                    locationLabel: "Otak, Necralisk, Deimos",
                    variant: "Unearth Citrine",
                },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "known",
                costs: [
                    { currencyId: BELRIC_CRYSTAL_ITEM_ID, amount: entry.belric },
                    { currencyId: RANIA_CRYSTAL_ITEM_ID, amount: entry.rania },
                ],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
                availability: "available",
                tradeEligibility: "untradable",
                repeatability: "repeatable",
                evidence: [update323Evidence, wfOtakPricesEvidence, fandomOtakPricesEvidence],
            }),
        );
    }

    // Finished Warframe `items:/Lotus/Powersuits/Geode/Geode`: standalone 325 Platinum Market offer + Crystal Bastion Collection 740 Platinum Market bundle
    const standaloneMarketEvidence: SourceEvidence[] = [
        {
            source: "public-export",
            dataset: "Warframe Public Export: ExportWarframes.json",
            recordPath: "/Lotus/Powersuits/Geode/Geode",
            field: `platinumCost: ${CITRINE_STANDALONE_PLATINUM_COST}`,
            sourceRevision: corpus.publicExportRevision,
            retrievedAt: corpus.publicExportRetrievedAt,
            locator: "ExportWarframes.json#/Lotus/Powersuits/Geode/Geode.platinumCost",
            authorityLabel: "DE Public Export",
            confidence: "verified",
        },
        {
            source: "official",
            dataset: "Warframe: Update 32.3: Citrine's Last Wish",
            recordPath: "/Lotus/Powersuits/Geode/Geode",
            field: "Finished Citrine Warframe available for Platinum in the in-game Market",
            sourceUrl: corpus.update323Url,
            sourceRevision: corpus.update323Revision,
            retrievedAt: corpus.update323RetrievedAt,
            locator: "Update 32.3: Citrine's Last Wish (pc/32-3-0) :: New Warframe: Citrine Market purchase",
            authorityLabel: "Update notes",
            confidence: "verified",
        },
        {
            source: "warframe-wiki",
            dataset: "Warframe Wiki: Crystal Bastion Collection / Citrine",
            recordPath: "/Lotus/Powersuits/Geode/Geode",
            field: `Finished Citrine Warframe individual Market price (${CITRINE_STANDALONE_PLATINUM_COST} Platinum)`,
            sourceUrl: corpus.warframeWikiCollectionUrl,
            sourceRevision: corpus.warframeWikiCollectionRevision,
            retrievedAt: corpus.warframeWikiCollectionRetrievedAt,
            locator: "Crystal Bastion Collection#Lead :: gallery item Citrine (325 Platinum)",
            authorityLabel: "Warframe Wiki",
            confidence: "verified",
        },
        {
            source: "fandom-wiki",
            dataset: "Warframe Fandom Wiki: Crystal Bastion Collection / Citrine",
            recordPath: "/Lotus/Powersuits/Geode/Geode",
            field: `Finished Citrine Warframe individual Market price (${CITRINE_STANDALONE_PLATINUM_COST} Platinum)`,
            sourceUrl: corpus.fandomWikiCollectionUrl,
            sourceRevision: corpus.fandomWikiCollectionRevision,
            retrievedAt: corpus.fandomWikiCollectionRetrievedAt,
            locator: "Crystal Bastion Collection#Lead :: gallery item Citrine (325 Platinum)",
            authorityLabel: "Fandom archive",
            confidence: "verified",
        },
    ];

    const existingStandalone = routes.find(
        (r) =>
            r.rewardItemId === CITRINE_FINISHED_ITEM_ID &&
            r.sourceId === "data:market/platinum" &&
            r.id !== CRYSTAL_BASTION_COLLECTION_ROUTE_ID &&
            !r.context.variant?.includes("Crystal Bastion Collection"),
    );
    if (existingStandalone) {
        const preservedExisting = existingStandalone.evidence.filter(
            (e) =>
                !standaloneMarketEvidence.some((s) => s.dataset === e.dataset) &&
                (!e.sourceUrl || !/github\.com\/Appl3Tree\/Tenno-Hub|warplantool\.com/i.test(e.sourceUrl)),
        );
        updates.set(
            existingStandalone.id,
            AcquisitionRouteSchema.parse({
                ...existingStandalone,
                context: {
                    ...existingStandalone.context,
                    vendorId: "data:market/platinum",
                    locationLabel: existingStandalone.context.locationLabel ?? "In-Game Market",
                },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "known",
                costs: [{ currencyId: "currency:platinum", amount: CITRINE_STANDALONE_PLATINUM_COST }],
                prerequisitesDisposition: "known",
                prerequisites: [],
                availability: "available",
                tradeEligibility: "untradable",
                repeatability: "repeatable",
                evidence: [...preservedExisting, ...standaloneMarketEvidence],
            }),
        );
    } else {
        additions.push(
            AcquisitionRouteSchema.parse({
                id: CITRINE_STANDALONE_FALLBACK_ROUTE_ID,
                rewardItemId: CITRINE_FINISHED_ITEM_ID,
                rewardAlias: {
                    value: "Citrine",
                    scope: "exact-source",
                    sourceDataset: standaloneMarketEvidence[2]!.dataset,
                    rationale: "Finished Citrine Warframe sold directly in the in-game Market for 325 Platinum.",
                    evidence: standaloneMarketEvidence[2]!,
                },
                sourceId: "data:market/platinum",
                sourceKind: "market",
                context: {
                    vendorId: "data:market/platinum",
                    locationLabel: "In-Game Market",
                    variant: "Individual Warframe purchase (includes Warframe slot and pre-installed Orokin Reactor)",
                },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "known",
                costs: [{ currencyId: "currency:platinum", amount: CITRINE_STANDALONE_PLATINUM_COST }],
                prerequisitesDisposition: "known",
                prerequisites: [],
                availability: "available",
                tradeEligibility: "untradable",
                repeatability: "repeatable",
                evidence: standaloneMarketEvidence,
            }),
        );
    }

    const bundleWfEvidence: SourceEvidence = {
        source: "warframe-wiki",
        dataset: "Warframe Wiki: Crystal Bastion Collection",
        recordPath: "/Lotus/Powersuits/Geode/Geode",
        field: `Crystal Bastion Collection paid Market bundle (${CRYSTAL_BASTION_COLLECTION_PLATINUM_COST} Platinum full bundle price; includes finished Citrine Warframe)`,
        sourceUrl: corpus.warframeWikiCollectionUrl,
        sourceRevision: corpus.warframeWikiCollectionRevision,
        retrievedAt: corpus.warframeWikiCollectionRetrievedAt,
        locator: "Crystal Bastion Collection#Acquisition & #Notes :: Market Bundles tab (740 Platinum full price; prorated when items are owned)",
        authorityLabel: "Warframe Wiki",
        confidence: "verified",
    };
    const bundleFandomEvidence: SourceEvidence = {
        source: "fandom-wiki",
        dataset: "Warframe Fandom Wiki: Crystal Bastion Collection",
        recordPath: "/Lotus/Powersuits/Geode/Geode",
        field: `Crystal Bastion Collection paid Market bundle (${CRYSTAL_BASTION_COLLECTION_PLATINUM_COST} Platinum full bundle price; includes finished Citrine Warframe)`,
        sourceUrl: corpus.fandomWikiCollectionUrl,
        sourceRevision: corpus.fandomWikiCollectionRevision,
        retrievedAt: corpus.fandomWikiCollectionRetrievedAt,
        locator: "Crystal Bastion Collection#Acquisition :: Market Bundles tab (740 Platinum)",
        authorityLabel: "Fandom archive",
        confidence: "verified",
    };
    const bundleUpdate323Evidence: SourceEvidence = {
        source: "official",
        dataset: "Warframe: Update 32.3: Citrine's Last Wish",
        recordPath: "/Lotus/Powersuits/Geode/Geode",
        field: "Crystal Bastion Collection Market bundle release including finished Citrine Warframe",
        sourceUrl: corpus.update323Url,
        sourceRevision: corpus.update323Revision,
        retrievedAt: corpus.update323RetrievedAt,
        locator: "Update 32.3: Citrine's Last Wish (pc/32-3-0) :: Crystal Bastion Collection Market bundle",
        authorityLabel: "Update notes",
        confidence: "verified",
    };

    additions.push(
        AcquisitionRouteSchema.parse({
            id: CRYSTAL_BASTION_COLLECTION_ROUTE_ID,
            rewardItemId: CITRINE_FINISHED_ITEM_ID,
            rewardAlias: {
                value: "Citrine",
                scope: "exact-source",
                sourceDataset: bundleWfEvidence.dataset,
                rationale:
                    "Crystal Bastion Collection is a paid Platinum Market bundle whose contents include the finished Citrine Warframe alongside Steflos, Corufell, and Citrine cosmetics.",
                evidence: bundleWfEvidence,
            },
            sourceId: "data:market/platinum",
            sourceKind: "market",
            context: {
                vendorId: "data:market/platinum",
                locationLabel: "In-Game Market (Bundles)",
                variant:
                    "Crystal Bastion Collection — paid Market bundle (740 Platinum full bundle price; includes finished Citrine Warframe, Steflos, Corufell, Citrine Kalite Helmet, Alumeti Sugatra, Citrine Sigil, and Belric and Rania Reunited decoration; price prorated when eligible items are already owned)",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:platinum", amount: CRYSTAL_BASTION_COLLECTION_PLATINUM_COST }],
            prerequisitesDisposition: "known",
            prerequisites: [],
            availability: "available",
            tradeEligibility: "untradable",
            repeatability: "one-time",
            evidence: [bundleUpdate323Evidence, bundleWfEvidence, bundleFandomEvidence],
        }),
    );

    const additionIds = new Set(additions.map((r) => r.id));
    return [...routes.filter((r) => !additionIds.has(r.id)).map((r) => updates.get(r.id) ?? r), ...additions];
}

export interface RemainingCitrineFragmentSummary {
    belric: number;
    rania: number;
    netBelric: number;
    netRania: number;
    missingBlueprints: string[];
}

/**
 * Compute remaining Belric and Rania Crystal Fragment exchange totals for Citrine,
 * accounting for already-owned blueprints, already-crafted components, owned finished Citrine,
 * and held Belric / Rania Crystal Fragment inventory balances.
 */
export function computeRemainingCitrineFragmentCosts(
    ownedCounts: Readonly<Record<string, number>> = {},
): RemainingCitrineFragmentSummary {
    const qty = (id: string) => {
        const raw = ownedCounts[id];
        return typeof raw === "number" && Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
    };

    if (qty(CITRINE_FINISHED_ITEM_ID) >= 1) {
        return { belric: 0, rania: 0, netBelric: 0, netRania: 0, missingBlueprints: [] };
    }

    let belric = 0;
    let rania = 0;
    const missingBlueprints: string[] = [];

    for (const entry of citrineBlueprints) {
        const bpId = `${RECIPE_BASE}${entry.stem}Blueprint`;
        const componentId = entry.stem === "Geode" ? null : `${RECIPE_BASE}${entry.stem}Component`;
        const ownsBlueprint = qty(bpId) >= 1;
        const ownsBuiltComponent = componentId !== null && qty(componentId) >= 1;
        if (!ownsBlueprint && !ownsBuiltComponent) {
            belric += entry.belric;
            rania += entry.rania;
            missingBlueprints.push(bpId);
        }
    }

    const heldBelric = qty(BELRIC_CRYSTAL_ITEM_ID);
    const heldRania = qty(RANIA_CRYSTAL_ITEM_ID);
    return {
        belric,
        rania,
        netBelric: Math.max(0, belric - heldBelric),
        netRania: Math.max(0, rania - heldRania),
        missingBlueprints,
    };
}

/**
 * Executable completeness and provenance check across Citrine's 4 blueprints, finished Citrine Market/Bundle offers,
 * and optionally Belric/Rania Crystal Fragment routes when present in `routes`.
 */
export function verifyCitrineAcquisitionCompleteness(routes: readonly AcquisitionRoute[]): void {
    let totalBelric = 0;
    let totalRania = 0;

    for (const entry of citrineBlueprints) {
        const bpId = `${RECIPE_BASE}${entry.stem}Blueprint`;
        const bpRoutes = routes.filter((r) => r.rewardItemId === bpId);

        if (bpRoutes.some((r) => r.sourceKind === "market")) {
            throw new Error(`Blueprint ${bpId} must not carry a finished-item Market route.`);
        }

        const tyanaRoutes = bpRoutes.filter((r) => r.sourceId === "data:node/mars/tyana-pass");
        if (tyanaRoutes.length !== 1) {
            throw new Error(`Missing or duplicate Tyana Pass Rotation C route for ${bpId} (count=${tyanaRoutes.length}).`);
        }
        const tyana = tyanaRoutes[0]!;
        if (
            tyana.context.rotation !== "C" ||
            tyana.context.gameMode !== "Mirror Defense" ||
            tyana.chance.kind !== "known" ||
            Math.abs(tyana.chance.value - entry.chance) > 1e-9
        ) {
            throw new Error(`Invalid Tyana Pass Rotation C odds/context on ${bpId}.`);
        }
        const disagreement = tyana.disagreements?.[0];
        if (
            !disagreement ||
            disagreement.acceptedValue !== entry.acceptedOdds ||
            disagreement.competingValue !== entry.competingWikiOdds ||
            !disagreement.acceptedAuthority.includes("Digital Extremes Official PC Drop Tables") ||
            disagreement.competingSources.length < 2 ||
            disagreement.reviewedDate !== CITRINE_DISAGREEMENT_REVIEW_DATE
        ) {
            throw new Error(`Missing or incomplete Rotation C odds disagreement record on ${bpId}.`);
        }
        const tyanaAuthorities = new Set(tyana.evidence.map((e) => e.authorityLabel).filter(Boolean));
        for (const reqAuth of ["DE drop table", "Update notes", "Warframe Wiki", "Fandom archive"]) {
            if (!tyanaAuthorities.has(reqAuth)) {
                throw new Error(`Tyana Pass route for ${bpId} missing mandatory evidence authority "${reqAuth}".`);
            }
        }

        const otakRoutes = bpRoutes.filter((r) => r.sourceId === "data:vendor/deimos/otak");
        if (otakRoutes.length !== 1) {
            throw new Error(`Missing or duplicate Otak Unearth Citrine vendor route for ${bpId} (count=${otakRoutes.length}).`);
        }
        const otak = otakRoutes[0]!;
        const belricCost = otak.costs.find((c) => c.currencyId === BELRIC_CRYSTAL_ITEM_ID)?.amount;
        const raniaCost = otak.costs.find((c) => c.currencyId === RANIA_CRYSTAL_ITEM_ID)?.amount;
        if (
            otak.context.variant !== "Unearth Citrine" ||
            otak.chance.kind !== "known" ||
            otak.chance.value !== 1 ||
            belricCost !== entry.belric ||
            raniaCost !== entry.rania
        ) {
            throw new Error(`Invalid Otak Unearth Citrine fragment cost or context on ${bpId}.`);
        }
        totalBelric += belricCost;
        totalRania += raniaCost;

        const otakAuthorities = new Set(otak.evidence.map((e) => e.authorityLabel).filter(Boolean));
        for (const reqAuth of ["Update notes", "Warframe Wiki", "Fandom archive"]) {
            if (!otakAuthorities.has(reqAuth)) {
                throw new Error(`Otak vendor route for ${bpId} missing mandatory evidence authority "${reqAuth}".`);
            }
        }

        for (const route of [tyana, otak]) {
            if (
                route.rewardAlias.evidence.sourceUrl &&
                BANNED_EVIDENCE_URL_RE.test(route.rewardAlias.evidence.sourceUrl)
            ) {
                throw new Error(`Banned rewardAlias evidence URL on ${bpId} (${route.id}).`);
            }
            for (const ev of route.evidence) {
                if (ev.sourceUrl && BANNED_EVIDENCE_URL_RE.test(ev.sourceUrl)) {
                    throw new Error(`Banned evidence URL "${ev.sourceUrl}" on ${bpId} (${route.id}).`);
                }
            }
        }
    }

    if (totalBelric !== CITRINE_TOTAL_BELRIC_COST || totalRania !== CITRINE_TOTAL_RANIA_COST) {
        throw new Error(
            `Citrine Otak total fragment costs mismatch: expected ${CITRINE_TOTAL_BELRIC_COST}/${CITRINE_TOTAL_RANIA_COST}, got ${totalBelric}/${totalRania}.`,
        );
    }

    const finishedRoutes = routes.filter((r) => r.rewardItemId === CITRINE_FINISHED_ITEM_ID);
    if (finishedRoutes.some((r) => r.sourceKind !== "market")) {
        throw new Error(
            `Finished Citrine (${CITRINE_FINISHED_ITEM_ID}) must not carry blueprint mission/vendor routes directly.`,
        );
    }
    const standalone = finishedRoutes.filter(
        (r) =>
            r.sourceId === "data:market/platinum" &&
            !r.context.variant?.includes("Crystal Bastion Collection") &&
            r.costs[0]?.currencyId === "currency:platinum" &&
            r.costs[0]?.amount === CITRINE_STANDALONE_PLATINUM_COST,
    );
    const bundle = finishedRoutes.filter(
        (r) =>
            r.sourceId === "data:market/platinum" &&
            r.context.variant?.includes("Crystal Bastion Collection") &&
            r.context.variant.toLowerCase().includes("paid market bundle") &&
            r.costs[0]?.currencyId === "currency:platinum" &&
            r.costs[0]?.amount === CRYSTAL_BASTION_COLLECTION_PLATINUM_COST,
    );
    if (standalone.length !== 1) {
        throw new Error(
            `Finished Citrine (${CITRINE_FINISHED_ITEM_ID}) missing standalone ${CITRINE_STANDALONE_PLATINUM_COST} Platinum Market offer.`,
        );
    }
    if (bundle.length !== 1) {
        throw new Error(
            `Finished Citrine (${CITRINE_FINISHED_ITEM_ID}) missing Crystal Bastion Collection (${CRYSTAL_BASTION_COLLECTION_PLATINUM_COST} Platinum) paid Market bundle offer.`,
        );
    }
    const bundleAuthorities = new Set(bundle[0]!.evidence.map((e) => e.authorityLabel).filter(Boolean));
    for (const reqAuth of ["Update notes", "Warframe Wiki", "Fandom archive"]) {
        if (!bundleAuthorities.has(reqAuth)) {
            throw new Error(`Crystal Bastion Collection bundle route missing authority "${reqAuth}".`);
        }
    }
}

export function auditCitrineBlueprints(
    routes: readonly AcquisitionRoute[],
    recipes: Buffer,
    rows: Parameters<typeof reconcileCitrineBlueprints>[2],
    officialHash: string,
    corpusDir = DEFAULT_CORPUS_OUT_DIR,
): void {
    const ids = [...citrineBlueprints.map(({ stem }) => `${RECIPE_BASE}${stem}Blueprint`), CITRINE_FINISHED_ITEM_ID];
    auditBlueprintRoutes("Citrine", routes, ids, scoped => {
        verifyCitrineAcquisitionCompleteness(scoped);
        if (scoped.length !== citrineBlueprints.length * 2 + 2) throw new Error("Unexpected Citrine acquisition route.");
        return reconcileCitrineBlueprints(scoped, recipes, rows, officialHash, corpusDir);
    }, (expected, shipped) => expected.sourceId === "data:vendor/deimos/otak" && shipped.context.tableId !== undefined
        ? publishedBlueprintOffer(expected, shipped, "Unearth Citrine", {
            "Belric Crystal Fragment": BELRIC_CRYSTAL_ITEM_ID, "Rania Crystal Fragment": RANIA_CRYSTAL_ITEM_ID,
        }) : expected);
}
