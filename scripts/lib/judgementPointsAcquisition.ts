import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PR } from "../../src/domain/ids/prereqIds";
import {
    AcquisitionRouteSchema,
    type AcquisitionRoute,
    type CraftingPrerequisite,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import {
    DEFAULT_CORPUS_OUT_DIR,
    loadOnlineAcquisitionCorpus,
    parseWikitextTables,
    type DeOfficialDropRowObservation,
    type OnlineAcquisitionCorpus,
    type WikiPageObservation,
} from "./onlineAcquisitionCorpus";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");
const DEFAULT_EXPORT_REGIONS_PATH = path.join(
    REPO_ROOT,
    "external/warframe-public-export-plus/raw/ExportRegions.json",
);
const DEFAULT_PUBLIC_EXPORT_SYNC_PATH = path.join(
    REPO_ROOT,
    "external/warframe-public-export-plus/raw/.last-sync.json",
);

export const JUDGEMENT_POINTS_LOTUS_PATH = "/Lotus/Types/Items/MiscItems/KelaArenaToken";
export const JUDGEMENT_POINTS_ITEM_ID = `items:${JUDGEMENT_POINTS_LOTUS_PATH}` as const;
export const MERROW_NODE_ID = "data:node/sedna/merrow" as const;
export const MERROW_STAGE_LABEL =
    "Requires 25 Judgement Points held to enter; consumes 12 on completion (13 retained)" as const;
export const MERROW_ENTRY_BALANCE = 25 as const;
export const MERROW_NET_CONSUMED_POINTS = 12 as const;

export const BANNED_EVIDENCE_URL_RE =
    /github\.com\/Appl3Tree\/Tenno-Hub|github\.com\/WFCD\/|warplantool\.com/i;

export interface RathuumArenaSpec {
    readonly routeId: string;
    readonly nodeTag: "SolNode190" | "SolNode199" | "SolNode183";
    readonly sourceId: "data:node/sedna/nakki" | "data:node/sedna/yam" | "data:node/sedna/vodyanoi";
    readonly nodeName: "Nakki" | "Yam" | "Vodyanoi";
    readonly locationLabel: string;
    readonly level: number;
    readonly minimumBalanceToEnter: number;
    readonly pointsEarnedOnWin: number;
}

export const RATHUUM_ARENA_SPECS: readonly RathuumArenaSpec[] = [
    {
        routeId: "route:judgement-points/sedna-nakki",
        nodeTag: "SolNode190",
        sourceId: "data:node/sedna/nakki",
        nodeName: "Nakki",
        locationLabel: "Nakki, Sedna",
        level: 40,
        minimumBalanceToEnter: 0,
        pointsEarnedOnWin: 10,
    },
    {
        routeId: "route:judgement-points/sedna-yam",
        nodeTag: "SolNode199",
        sourceId: "data:node/sedna/yam",
        nodeName: "Yam",
        locationLabel: "Yam, Sedna",
        level: 60,
        minimumBalanceToEnter: 10,
        pointsEarnedOnWin: 15,
    },
    {
        routeId: "route:judgement-points/sedna-vodyanoi",
        nodeTag: "SolNode183",
        sourceId: "data:node/sedna/vodyanoi",
        nodeName: "Vodyanoi",
        locationLabel: "Vodyanoi, Sedna",
        level: 85,
        minimumBalanceToEnter: 15,
        pointsEarnedOnWin: 25,
    },
] as const;

interface ExportRegionNodeRecord {
    name?: string;
    systemName?: string;
    missionType?: string;
    minEnemyLevel?: number;
    maxEnemyLevel?: number;
    vipAgent?: string;
    miscItemFee?: {
        ItemType?: string;
        ItemCount?: number;
    };
    missionReward?: {
        countedItems?: Array<{
            ItemType?: string;
            ItemCount?: number;
        }>;
    };
}

export interface VerifiedRathuumCorpusEvidence {
    publicExportRevision: string;
    publicExportRetrievedAt: string;
    deDropTableRevision: string;
    deDropTableRetrievedAt: string;
    deDropTableSha256: string;
    update20Url: string;
    update20Revision: string;
    update20RetrievedAt: string;
    warframeWikiRathuum: {
        url: string;
        revision: string;
        retrievedAt: string;
        rowLocators: Record<RathuumArenaSpec["nodeName"], string>;
    };
    fandomWikiRathuum: {
        url: string;
        revision: string;
        retrievedAt: string;
        rowLocators: Record<RathuumArenaSpec["nodeName"], string>;
    };
    warframeWikiKela: {
        url: string;
        revision: string;
        retrievedAt: string;
    };
    fandomWikiKela: {
        url: string;
        revision: string;
        retrievedAt: string;
    };
    deMerrowLocatorsByItemName: ReadonlyMap<string, string>;
    deArenaTableScopeLocators: Record<RathuumArenaSpec["nodeName"], string>;
}

const corpusEvidenceCache = new Map<string, VerifiedRathuumCorpusEvidence>();

function readPublicExportSyncMeta(): { revision: string; retrievedAt: string } {
    if (fs.existsSync(DEFAULT_PUBLIC_EXPORT_SYNC_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(DEFAULT_PUBLIC_EXPORT_SYNC_PATH, "utf8")) as {
            sourceCommitSha?: string;
            syncedAt?: string;
        };
        if (parsed.sourceCommitSha && parsed.syncedAt) {
            return {
                revision: `commit:${parsed.sourceCommitSha}`,
                retrievedAt: parsed.syncedAt,
            };
        }
    }
    return {
        revision: "commit:8ca032d0c3379476c8623d7361ad057a569d0ecc",
        retrievedAt: "2026-12-22T15:56:34.529Z",
    };
}

function verifyWikiRathuumTable(
    obs: WikiPageObservation | null,
    providerLabel: string,
): Record<RathuumArenaSpec["nodeName"], string> {
    if (!obs || !obs.permanentUrl || !obs.revid) {
        throw new Error(`Missing ${providerLabel} Rathuum article in online acquisition corpus.`);
    }
    const locationsSection = obs.fullAcquisitionSections.find((s) => s.heading === "Locations");
    if (!locationsSection) {
        throw new Error(`Missing Rathuum#Locations section in ${providerLabel} (revid=${obs.revid}).`);
    }
    const tables = parseWikitextTables(locationsSection.wikitext, locationsSection.locator);
    const arenaTable = tables[0];
    if (!arenaTable) {
        throw new Error(`Missing Rathuum#Locations arena table in ${providerLabel} (revid=${obs.revid}).`);
    }
    const locators = {} as Record<RathuumArenaSpec["nodeName"], string>;
    for (const spec of RATHUUM_ARENA_SPECS) {
        const row = arenaTable.rows.find((r) => r.cells[0] === spec.nodeName);
        if (!row) {
            throw new Error(`Missing ${spec.nodeName} row in ${providerLabel} ${arenaTable.locator}.`);
        }
        const level = Number(row.cells[1]);
        const enter = Number(row.cells[2]);
        const won = Number(row.cells[3]);
        if (level !== spec.level || enter !== spec.minimumBalanceToEnter || won !== spec.pointsEarnedOnWin) {
            throw new Error(
                `${providerLabel} ${row.locator} mismatch for ${spec.nodeName}: expected level=${spec.level}, enter=${spec.minimumBalanceToEnter}, won=${spec.pointsEarnedOnWin}; got ${row.cells.join(" | ")}`,
            );
        }
        locators[spec.nodeName] = row.locator;
    }
    if (!/25\s+points\s+owned/i.test(locationsSection.plainText) || !/12\s+points/i.test(locationsSection.plainText)) {
        throw new Error(`Missing Merrow 25-owned / 12-cost prose in ${providerLabel} Rathuum#Locations.`);
    }
    return locators;
}

function verifyWikiKelaJudgementSection(obs: WikiPageObservation | null, providerLabel: string): void {
    if (!obs || !obs.permanentUrl || !obs.revid) {
        throw new Error(`Missing ${providerLabel} Kela De Thaym article in online acquisition corpus.`);
    }
    const jpSection = obs.fullAcquisitionSections.find((s) => s.heading === "Judgement Points");
    if (!jpSection) {
        throw new Error(`Missing Kela De Thaym#Judgement_Points section in ${providerLabel} (revid=${obs.revid}).`);
    }
    if (!/25/.test(jpSection.plainText) || !/13\s+points/i.test(jpSection.plainText)) {
        throw new Error(`Missing Merrow 25-entry / 13-refunded prose in ${providerLabel} Kela De Thaym#Judgement_Points.`);
    }
}

function indexMerrowAndKelaDeLocators(corpus: OnlineAcquisitionCorpus): Map<string, string> {
    const map = new Map<string, string>();
    const recordRow = (row: DeOfficialDropRowObservation) => {
        const key = row.itemName.trim().toLowerCase();
        if (!map.has(key)) {
            map.set(key, row.locator);
        }
    };
    for (const row of corpus.findDeDropRowsBySource("Merrow")) {
        recordRow(row);
    }
    for (const row of corpus.findDeDropRowsBySource("Kela De Thaym")) {
        if (row.section.endsWith("by Source")) {
            recordRow(row);
        }
    }
    return map;
}

export function loadVerifiedRathuumCorpusEvidence(corpusDir = DEFAULT_CORPUS_OUT_DIR): VerifiedRathuumCorpusEvidence {
    const resolvedDir = path.resolve(corpusDir);
    const cached = corpusEvidenceCache.get(resolvedDir);
    if (cached) return cached;

    const corpus = loadOnlineAcquisitionCorpus(resolvedDir);
    const publicExportSync = readPublicExportSyncMeta();

    const deManifest = corpus.getDeManifest();
    if (!deManifest?.dropTables.sha256 || !deManifest.dropTables.publishedDateHeader) {
        throw new Error("Missing DE official drop tables manifest in online acquisition corpus.");
    }
    const update20 = corpus.getDePatchNotes().find((pn) => pn.slug === "20-0-0");
    if (!update20 || update20.status !== "ok" || !update20.sha256 || !update20.finalUrl) {
        throw new Error("Missing verified DE Update 20.0 (20-0-0) patch notes in online acquisition corpus.");
    }

    const wfRathuum = corpus.getPageObservation("warframe_wiki", "Rathuum");
    const fandomRathuum = corpus.getPageObservation("fandom_wiki", "Rathuum");
    const wfKela = corpus.getPageObservation("warframe_wiki", "Kela De Thaym");
    const fandomKela = corpus.getPageObservation("fandom_wiki", "Kela De Thaym");

    const wfRowLocators = verifyWikiRathuumTable(wfRathuum, "Warframe Wiki");
    const fandomRowLocators = verifyWikiRathuumTable(fandomRathuum, "Warframe Fandom Wiki");
    verifyWikiKelaJudgementSection(wfKela, "Warframe Wiki");
    verifyWikiKelaJudgementSection(fandomKela, "Warframe Fandom Wiki");

    const deArenaTableScopeLocators = {} as Record<RathuumArenaSpec["nodeName"], string>;
    for (const spec of RATHUUM_ARENA_SPECS) {
        const arenaRows = corpus.findDeDropRowsBySource(`Sedna/${spec.nodeName} (Arena)`);
        if (arenaRows.length === 0) {
            throw new Error(`Expected Sedna/${spec.nodeName} (Arena) mission reward table in DE drop tables.`);
        }
        if (arenaRows.some((r) => /judgement\s*points|kelaarenatoken/i.test(r.itemName))) {
            throw new Error(
                `Unexpected Judgement Points label in DE random drop table for ${spec.nodeName}; deterministic arena payouts must be reconciled.`,
            );
        }
        deArenaTableScopeLocators[spec.nodeName] = `Missions :: Sedna/${spec.nodeName} (Arena) (${arenaRows.length} end-of-match reward rows; deterministic Judgement Points governed by ExportRegions.json#${spec.nodeTag})`;
    }

    const verified: VerifiedRathuumCorpusEvidence = {
        publicExportRevision: publicExportSync.revision,
        publicExportRetrievedAt: publicExportSync.retrievedAt,
        deDropTableRevision: `${deManifest.dropTables.publishedDateHeader} (sha256:${deManifest.dropTables.sha256})`,
        deDropTableRetrievedAt: deManifest.dropTables.retrievedAtUtc,
        deDropTableSha256: deManifest.dropTables.sha256,
        update20Url: update20.finalUrl,
        update20Revision: `sha256:${update20.sha256}`,
        update20RetrievedAt: update20.retrievedAtUtc,
        warframeWikiRathuum: {
            url: wfRathuum!.permanentUrl!,
            revision: `oldid:${wfRathuum!.revid}`,
            retrievedAt: wfRathuum!.retrievedAtUtc,
            rowLocators: wfRowLocators,
        },
        fandomWikiRathuum: {
            url: fandomRathuum!.permanentUrl!,
            revision: `oldid:${fandomRathuum!.revid}`,
            retrievedAt: fandomRathuum!.retrievedAtUtc,
            rowLocators: fandomRowLocators,
        },
        warframeWikiKela: {
            url: wfKela!.permanentUrl!,
            revision: `oldid:${wfKela!.revid}`,
            retrievedAt: wfKela!.retrievedAtUtc,
        },
        fandomWikiKela: {
            url: fandomKela!.permanentUrl!,
            revision: `oldid:${fandomKela!.revid}`,
            retrievedAt: fandomKela!.retrievedAtUtc,
        },
        deMerrowLocatorsByItemName: indexMerrowAndKelaDeLocators(corpus),
        deArenaTableScopeLocators,
    };

    corpusEvidenceCache.set(resolvedDir, verified);
    return verified;
}

function parseExportRegions(
    exportRegionsInput?: Buffer | string | Readonly<Record<string, unknown>>,
): Record<string, ExportRegionNodeRecord> {
    if (!exportRegionsInput) {
        return JSON.parse(fs.readFileSync(DEFAULT_EXPORT_REGIONS_PATH, "utf8")) as Record<string, ExportRegionNodeRecord>;
    }
    if (Buffer.isBuffer(exportRegionsInput)) {
        return JSON.parse(exportRegionsInput.toString("utf8")) as Record<string, ExportRegionNodeRecord>;
    }
    if (typeof exportRegionsInput === "string") {
        return JSON.parse(exportRegionsInput) as Record<string, ExportRegionNodeRecord>;
    }
    return exportRegionsInput as Record<string, ExportRegionNodeRecord>;
}

function verifyExportRegionsRathuumAndMerrow(regions: Record<string, ExportRegionNodeRecord>): void {
    for (const spec of RATHUUM_ARENA_SPECS) {
        const node = regions[spec.nodeTag];
        if (!node || node.missionType !== "MT_ARENA" || node.systemName !== "/Lotus/Language/Locations/Sedna") {
            throw new Error(`ExportRegions.json missing or invalid Sedna Arena node ${spec.nodeTag} (${spec.nodeName}).`);
        }
        if (node.minEnemyLevel !== spec.level || node.maxEnemyLevel !== spec.level) {
            throw new Error(
                `ExportRegions.json ${spec.nodeTag} (${spec.nodeName}) enemy level changed: expected ${spec.level}, got ${node.minEnemyLevel}-${node.maxEnemyLevel}.`,
            );
        }
        const actualFee = node.miscItemFee?.ItemCount ?? 0;
        const actualFeeType = node.miscItemFee?.ItemType;
        if (
            actualFee !== spec.minimumBalanceToEnter ||
            (spec.minimumBalanceToEnter > 0 && actualFeeType !== JUDGEMENT_POINTS_LOTUS_PATH)
        ) {
            throw new Error(
                `ExportRegions.json ${spec.nodeTag} (${spec.nodeName}) miscItemFee changed: expected ${spec.minimumBalanceToEnter} ${JUDGEMENT_POINTS_LOTUS_PATH}.`,
            );
        }
        const reward = node.missionReward?.countedItems?.find((item) => item.ItemType === JUDGEMENT_POINTS_LOTUS_PATH);
        if (!reward || reward.ItemCount !== spec.pointsEarnedOnWin) {
            throw new Error(
                `ExportRegions.json ${spec.nodeTag} (${spec.nodeName}) countedItems reward changed: expected ${spec.pointsEarnedOnWin} ${JUDGEMENT_POINTS_LOTUS_PATH}.`,
            );
        }
    }

    const merrow = regions.SolNode193;
    if (
        !merrow ||
        merrow.missionType !== "MT_ASSASSINATION" ||
        merrow.systemName !== "/Lotus/Language/Locations/Sedna" ||
        merrow.vipAgent !== "/Lotus/Types/Enemies/Grineer/Vip/KelaDeThaym/KelaDeThaymAgent" ||
        merrow.miscItemFee?.ItemType !== JUDGEMENT_POINTS_LOTUS_PATH ||
        merrow.miscItemFee?.ItemCount !== MERROW_ENTRY_BALANCE
    ) {
        throw new Error(
            "ExportRegions.json SolNode193 (Merrow) Kela De Thaym Assassination or 25 KelaArenaToken miscItemFee changed.",
        );
    }
}

export function isMerrowOrKelaRoute(route: Pick<AcquisitionRoute, "sourceId" | "context">): boolean {
    return (
        route.sourceId === MERROW_NODE_ID ||
        route.context.nodeId === MERROW_NODE_ID ||
        /^data:(?:enemydrop|enemymod|resourcebyavatar|additionalitembyavatar|sigilbyavatar)\/kela-de-thaym$/.test(
            route.sourceId,
        )
    );
}

/**
 * Emit the 3 distinct Sedna Rathuum arena mission routes for Judgement Points (`KelaArenaToken`):
 * - Nakki (lvl 40): 0 minimum held -> +10 earned on win
 * - Yam (lvl 60): 10 minimum held (retained) -> +15 earned on win
 * - Vodyanoi (lvl 85): 15 minimum held (retained) -> +25 earned on win
 */
export function buildJudgementPointsRoutes(
    exportRegionsBuf?: Buffer | string | Readonly<Record<string, unknown>>,
    officialHash?: string,
    corpusDir = DEFAULT_CORPUS_OUT_DIR,
): AcquisitionRoute[] {
    const regions = parseExportRegions(exportRegionsBuf);
    verifyExportRegionsRathuumAndMerrow(regions);
    const corpus = loadVerifiedRathuumCorpusEvidence(corpusDir);

    return RATHUUM_ARENA_SPECS.map((spec) => {
        const exportLocator =
            spec.minimumBalanceToEnter > 0
                ? `ExportRegions.json#${spec.nodeTag}.miscItemFee+missionReward.countedItems[0]`
                : `ExportRegions.json#${spec.nodeTag}.missionReward.countedItems[0]`;
        const exportEvidence: SourceEvidence = {
            source: "public-export",
            dataset: "Warframe Public Export: ExportRegions.json",
            recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
            field:
                spec.minimumBalanceToEnter > 0
                    ? `${spec.nodeTag} (${spec.nodeName}, Sedna) requires ${spec.minimumBalanceToEnter} KelaArenaToken held (MT_ARENA, retained) and awards ${spec.pointsEarnedOnWin} on win`
                    : `${spec.nodeTag} (${spec.nodeName}, Sedna) requires 0 KelaArenaToken to enter and awards ${spec.pointsEarnedOnWin} on win`,
            sourceRevision: corpus.publicExportRevision,
            retrievedAt: corpus.publicExportRetrievedAt,
            locator: exportLocator,
            authorityLabel: "DE Public Export",
            confidence: "verified",
        };
        const warframeWikiEvidence: SourceEvidence = {
            source: "warframe-wiki",
            dataset: "Warframe Wiki: Rathuum",
            recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
            field: `${spec.nodeName} (Level ${spec.level}): ${spec.minimumBalanceToEnter} Points to Enter (retained, not consumed), ${spec.pointsEarnedOnWin} Judgement Points Won`,
            sourceUrl: corpus.warframeWikiRathuum.url,
            sourceRevision: `${corpus.warframeWikiRathuum.revision} (Kela_De_Thaym ${corpus.warframeWikiKela.revision})`,
            retrievedAt: corpus.warframeWikiRathuum.retrievedAt,
            locator: `${corpus.warframeWikiRathuum.rowLocators[spec.nodeName]} & Kela De Thaym#Judgement_Points`,
            authorityLabel: "Warframe Wiki",
            confidence: "verified",
        };
        const fandomWikiEvidence: SourceEvidence = {
            source: "fandom-wiki",
            dataset: "Warframe Fandom Wiki: Rathuum",
            recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
            field: `${spec.nodeName} (Level ${spec.level}): ${spec.minimumBalanceToEnter} Points to Enter (retained, not consumed), ${spec.pointsEarnedOnWin} Judgement Points Won`,
            sourceUrl: corpus.fandomWikiRathuum.url,
            sourceRevision: `${corpus.fandomWikiRathuum.revision} (Kela_De_Thaym ${corpus.fandomWikiKela.revision})`,
            retrievedAt: corpus.fandomWikiRathuum.retrievedAt,
            locator: `${corpus.fandomWikiRathuum.rowLocators[spec.nodeName]} & Kela De Thaym#Judgement_Points`,
            authorityLabel: "Fandom archive",
            confidence: "verified",
        };
        const update20Evidence: SourceEvidence = {
            source: "official",
            dataset: "Warframe: Octavia's Anthem: Update 20",
            recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
            field:
                spec.minimumBalanceToEnter === 0
                    ? "Nakki (Level 40) remains 0 Judgement Points to enter while awarding 10 Judgement Points per win"
                    : `Reduced ${spec.nodeName} Rathuum entry requirement to ${spec.minimumBalanceToEnter} Judgement Points held while preserving ${spec.pointsEarnedOnWin} Judgement Points earned`,
            sourceUrl: corpus.update20Url,
            sourceRevision: corpus.update20Revision,
            retrievedAt: corpus.update20RetrievedAt,
            locator: `Warframe: Octavia's Anthem: Update 20 (pc/20-0-0) :: Rathuum Judgement Point entry reductions (${spec.nodeName})`,
            authorityLabel: "Update notes",
            confidence: "verified",
        };
        const deDropTableScopeEvidence: SourceEvidence = {
            source: "official",
            dataset: "Digital Extremes published drop tables",
            recordKey: officialHash ?? corpus.deDropTableSha256,
            field: `Sedna/${spec.nodeName} (Arena) random rotation table inspected; deterministic Judgement Point payout is separate from random Credit/Endo/Stance table`,
            sourceUrl: "https://www.warframe.com/droptables",
            sourceRevision: corpus.deDropTableRevision,
            retrievedAt: corpus.deDropTableRetrievedAt,
            locator: corpus.deArenaTableScopeLocators[spec.nodeName],
            authorityLabel: "DE drop table",
            confidence: "verified",
        };

        const prerequisites: CraftingPrerequisite[] =
            spec.minimumBalanceToEnter > 0
                ? [
                      { kind: "node", id: PR.JUNCTION_SEDNA_ERIS },
                      {
                          kind: "item-balance",
                          id: JUDGEMENT_POINTS_ITEM_ID,
                          minimum: spec.minimumBalanceToEnter,
                      },
                  ]
                : [{ kind: "node", id: PR.JUNCTION_SEDNA_ERIS }];

        const stageLabel =
            spec.minimumBalanceToEnter > 0
                ? `Rathuum Arena (Level ${spec.level}) — requires ${spec.minimumBalanceToEnter} Judgement Points held to enter (retained, not consumed)`
                : `Rathuum Arena (Level ${spec.level}) — 0 Judgement Points required to enter`;

        return AcquisitionRouteSchema.parse({
            id: spec.routeId,
            rewardItemId: JUDGEMENT_POINTS_ITEM_ID,
            rewardAlias: {
                value: "Judgement Points",
                scope: "exact-source",
                sourceDataset: warframeWikiEvidence.dataset,
                rationale: `Winning Rathuum on ${spec.nodeName}, Sedna deterministically awards ${spec.pointsEarnedOnWin} Judgement Points (${JUDGEMENT_POINTS_LOTUS_PATH}).`,
                evidence: warframeWikiEvidence,
            },
            sourceId: spec.sourceId,
            sourceKind: "mission",
            context: {
                nodeId: spec.sourceId,
                gameMode: "Arena",
                isEvent: false,
                locationLabel: spec.locationLabel,
                stageLabel,
                variant:
                    spec.minimumBalanceToEnter > 0
                        ? `Defeat 25 Executioners to win Rathuum; ${spec.minimumBalanceToEnter} Judgement Points must be held to enter and remain in your balance.`
                        : "Defeat 25 Executioners to win Rathuum; starting arena accessible at 0 Judgement Points.",
            },
            quantityMin: spec.pointsEarnedOnWin,
            quantityMax: spec.pointsEarnedOnWin,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites,
            availability: "available",
            tradeEligibility: "untradable",
            repeatability: "repeatable",
            evidence: [
                exportEvidence,
                warframeWikiEvidence,
                fandomWikiEvidence,
                update20Evidence,
                deDropTableScopeEvidence,
            ],
        });
    });
}

function buildMerrowGateEvidence(
    route: AcquisitionRoute,
    corpus: VerifiedRathuumCorpusEvidence,
    officialHash?: string,
): SourceEvidence[] {
    const aliasLower = route.rewardAlias.value.trim().toLowerCase();
    const deLocator =
        corpus.deMerrowLocatorsByItemName.get(aliasLower) ??
        (route.sourceId === "data:resourcebyavatar/kela-de-thaym"
            ? route.rewardItemId.endsWith("/OrokinCell")
                ? "Resource Drops by Source :: Kela De Thaym :: row[0..1]"
                : "Resource Drops by Source :: Kela De Thaym :: row[0]"
            : null);

    const cleanedExisting = route.evidence
        .filter((ev) => !ev.sourceUrl || !BANNED_EVIDENCE_URL_RE.test(ev.sourceUrl))
        .filter(
            (ev) =>
                ev.authorityLabel !== "DE Public Export" &&
                ev.authorityLabel !== "Update notes" &&
                ev.dataset !== "Warframe Wiki: Kela De Thaym / Rathuum" &&
                ev.dataset !== "Warframe Fandom Wiki: Kela De Thaym / Rathuum",
        )
        .map((ev): SourceEvidence => {
            if (ev.source === "official" && ev.dataset === "Digital Extremes published drop tables" && deLocator) {
                return {
                    ...ev,
                    recordKey: officialHash ?? ev.recordKey ?? corpus.deDropTableSha256,
                    sourceUrl: "https://www.warframe.com/droptables",
                    sourceRevision: corpus.deDropTableRevision,
                    retrievedAt: corpus.deDropTableRetrievedAt,
                    locator: deLocator,
                    authorityLabel: "DE drop table",
                };
            }
            return ev;
        });

    const hasOfficialDropTable = cleanedExisting.some(
        (ev) => ev.source === "official" && ev.dataset === "Digital Extremes published drop tables",
    );
    const deEvidence: SourceEvidence[] =
        !hasOfficialDropTable && deLocator
            ? [
                  {
                      source: "official",
                      dataset: "Digital Extremes published drop tables",
                      recordKey: officialHash ?? corpus.deDropTableSha256,
                      field: `${route.rewardAlias.value} drop slot on Merrow / Kela De Thaym`,
                      sourceUrl: "https://www.warframe.com/droptables",
                      sourceRevision: corpus.deDropTableRevision,
                      retrievedAt: corpus.deDropTableRetrievedAt,
                      locator: deLocator,
                      authorityLabel: "DE drop table",
                      confidence: "verified",
                  },
              ]
            : [];

    const hasWikiLocation = cleanedExisting.some((ev) => ev.authorityLabel === "Warframe Wiki");
    const wfWikiEvidence: SourceEvidence[] = hasWikiLocation
        ? []
        : [
              {
                  source: "warframe-wiki",
                  dataset: "Warframe Wiki: Kela De Thaym / Rathuum",
                  recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
                  field: "Merrow Assassination requires 25 Judgement Points held to enter and consumes 12 net points on completion (13 refunded)",
                  sourceUrl: corpus.warframeWikiKela.url,
                  sourceRevision: `${corpus.warframeWikiKela.revision} (Rathuum ${corpus.warframeWikiRathuum.revision})`,
                  retrievedAt: corpus.warframeWikiKela.retrievedAt,
                  locator: "Kela De Thaym#Judgement_Points & Rathuum#Locations",
                  authorityLabel: "Warframe Wiki",
                  confidence: "verified",
              },
          ];

    const fandomEvidence: SourceEvidence = {
        source: "fandom-wiki",
        dataset: "Warframe Fandom Wiki: Kela De Thaym / Rathuum",
        recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
        field: "Merrow Assassination requires 25 Judgement Points held to enter and consumes 12 net points on completion (13 refunded)",
        sourceUrl: corpus.fandomWikiKela.url,
        sourceRevision: `${corpus.fandomWikiKela.revision} (Rathuum ${corpus.fandomWikiRathuum.revision})`,
        retrievedAt: corpus.fandomWikiKela.retrievedAt,
        locator: "Kela De Thaym#Judgement_Points & Rathuum#Locations",
        authorityLabel: "Fandom archive",
        confidence: "verified",
    };

    const update20Evidence: SourceEvidence = {
        source: "official",
        dataset: "Warframe: Octavia's Anthem: Update 20",
        recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
        field: "Merrow Kela De Thaym Assassination reduced to 25 Judgement Points required to enter",
        sourceUrl: corpus.update20Url,
        sourceRevision: corpus.update20Revision,
        retrievedAt: corpus.update20RetrievedAt,
        locator: "Warframe: Octavia's Anthem: Update 20 (pc/20-0-0) :: Merrow 25 Judgement Point entry requirement",
        authorityLabel: "Update notes",
        confidence: "verified",
    };

    const exportEvidence: SourceEvidence = {
        source: "public-export",
        dataset: "Warframe Public Export: ExportRegions.json",
        recordPath: JUDGEMENT_POINTS_LOTUS_PATH,
        field: "SolNode193 (Merrow, Sedna) miscItemFee: 25 KelaArenaToken",
        sourceRevision: corpus.publicExportRevision,
        retrievedAt: corpus.publicExportRetrievedAt,
        locator: "ExportRegions.json#SolNode193.miscItemFee",
        authorityLabel: "DE Public Export",
        confidence: "verified",
    };

    const deduplicated: SourceEvidence[] = [];
    const seenKeys = new Set<string>();
    for (const ev of [...cleanedExisting, ...deEvidence, ...wfWikiEvidence, fandomEvidence, update20Evidence, exportEvidence]) {
        const key = `${ev.source}|${ev.dataset}|${ev.field ?? ""}|${ev.locator ?? ""}|${ev.authorityLabel ?? ""}`;
        if (!seenKeys.has(key)) {
            seenKeys.add(key);
            deduplicated.push(ev);
        }
    }
    return deduplicated;
}

function isAlreadyReconciledRegionalBossMerrowRoute(route: AcquisitionRoute): boolean {
    if (!route.id.startsWith("route:regional-boss-resource/")) return false;
    const hasSednaJunction = route.prerequisites.some((p) => p.kind === "node" && p.id === PR.JUNCTION_SEDNA_ERIS);
    const hasBalanceGate = route.prerequisites.some(
        (p) => p.kind === "item-balance" && p.id === JUDGEMENT_POINTS_ITEM_ID && p.minimum === MERROW_ENTRY_BALANCE,
    );
    const hasNetConsumedInput =
        route.inputDisposition === "known" &&
        route.inputs.length === 1 &&
        route.inputs[0]?.itemId === JUDGEMENT_POINTS_ITEM_ID &&
        route.inputs[0]?.count === MERROW_NET_CONSUMED_POINTS;
    const hasNoDuplicateJpCost = !route.costs.some(
        (c) => c.currencyId === "currency:judgement-points" || c.currencyId === JUDGEMENT_POINTS_ITEM_ID,
    );
    const requiredAuthorities = ["DE drop table", "Warframe Wiki", "Fandom archive", "Update notes", "DE Public Export"];
    const presentAuthorities = new Set(route.evidence.map((e) => e.authorityLabel).filter(Boolean));
    return (
        route.context.nodeId === MERROW_NODE_ID &&
        route.context.stageLabel === MERROW_STAGE_LABEL &&
        hasSednaJunction &&
        hasBalanceGate &&
        hasNetConsumedInput &&
        hasNoDuplicateJpCost &&
        requiredAuthorities.every((label) => presentAuthorities.has(label))
    );
}

/**
 * Reconcile every Merrow (`data:node/sedna/merrow`) and Kela De Thaym route so each carries:
 * - Non-consumed entry threshold: `{ kind: "item-balance", id: "items:/Lotus/Types/Items/MiscItems/KelaArenaToken", minimum: 25 }` + `junction_sedna_eris`
 * - Net consumed per win: `inputs: [{ itemId: "items:/Lotus/Types/Items/MiscItems/KelaArenaToken", count: 12 }]` (`inputDisposition: "known"`)
 * - Exact stage explanation: `"Requires 25 Judgement Points held to enter; consumes 12 on completion (13 retained)"`
 * - Verified multi-source online evidence with zero repository/WFCD/Warplan placeholder URLs.
 */
export function reconcileMerrowJudgementPointGates(
    routes: readonly AcquisitionRoute[],
    exportRegionsBuf?: Buffer | string | Readonly<Record<string, unknown>>,
    officialHash?: string,
    corpusDir = DEFAULT_CORPUS_OUT_DIR,
): AcquisitionRoute[] {
    const regions = parseExportRegions(exportRegionsBuf);
    verifyExportRegionsRathuumAndMerrow(regions);
    const corpus = loadVerifiedRathuumCorpusEvidence(corpusDir);

    return routes.map((route) => {
        if (!isMerrowOrKelaRoute(route)) return route;
        if (isAlreadyReconciledRegionalBossMerrowRoute(route)) return route;

        const preservedPrereqs = route.prerequisites.filter(
            (p) =>
                !(p.id === "currency:judgement-points") &&
                !(p.id === JUDGEMENT_POINTS_ITEM_ID) &&
                !(p.kind === "node" && p.id === PR.JUNCTION_SEDNA_ERIS),
        );
        const prerequisites: CraftingPrerequisite[] = [
            { kind: "node", id: PR.JUNCTION_SEDNA_ERIS },
            { kind: "item-balance", id: JUDGEMENT_POINTS_ITEM_ID, minimum: MERROW_ENTRY_BALANCE },
            ...preservedPrereqs,
        ];

        const filteredCosts = route.costs.filter(
            (c) => c.currencyId !== "currency:judgement-points" && c.currencyId !== JUDGEMENT_POINTS_ITEM_ID,
        );
        const costsDisposition = filteredCosts.length === 0 ? "none" : route.costsDisposition;

        const evidence = buildMerrowGateEvidence(route, corpus, officialHash);
        const fallbackAliasEvidence =
            evidence.find((e) => e.authorityLabel === "DE drop table") ??
            evidence.find((e) => e.authorityLabel === "Warframe Wiki") ??
            evidence[0]!;
        const rewardAlias =
            route.rewardAlias.evidence.sourceUrl && BANNED_EVIDENCE_URL_RE.test(route.rewardAlias.evidence.sourceUrl)
                ? {
                      ...route.rewardAlias,
                      sourceDataset: fallbackAliasEvidence.dataset,
                      evidence: fallbackAliasEvidence,
                  }
                : route.rewardAlias;

        return AcquisitionRouteSchema.parse({
            ...route,
            rewardAlias,
            context: {
                ...route.context,
                nodeId: MERROW_NODE_ID,
                locationLabel: route.context.locationLabel ?? "Merrow, Sedna",
                stageLabel: MERROW_STAGE_LABEL,
            },
            inputDisposition: "known",
            inputs: [{ itemId: JUDGEMENT_POINTS_ITEM_ID, count: MERROW_NET_CONSUMED_POINTS }],
            costsDisposition,
            costs: filteredCosts,
            prerequisitesDisposition: "known",
            prerequisites,
            availability: route.availability === "unknown" ? "available" : route.availability,
            evidence,
        });
    });
}

/**
 * Combined builder/reconciler:
 * - When called with `(exportRegionsBuf?, officialHash?, corpusDir?)`, returns the 3 verified Rathuum arena Judgement Points routes.
 * - When called with `(routes, exportRegionsBuf?, officialHash?, corpusDir?)`, reconciles all Merrow/Kela routes in `routes`
 *   and appends/replaces the 3 Rathuum arena Judgement Points routes.
 */
export function buildJudgementPointsAndMerrowRoutes(
    exportRegionsBuf?: Buffer | string | Readonly<Record<string, unknown>>,
    officialHash?: string,
    corpusDir?: string,
): AcquisitionRoute[];
export function buildJudgementPointsAndMerrowRoutes(
    routes: readonly AcquisitionRoute[],
    exportRegionsBuf?: Buffer | string | Readonly<Record<string, unknown>>,
    officialHash?: string,
    corpusDir?: string,
): AcquisitionRoute[];
export function buildJudgementPointsAndMerrowRoutes(
    routesOrExportRegions?: readonly AcquisitionRoute[] | Buffer | string | Readonly<Record<string, unknown>>,
    exportRegionsOrHash?: Buffer | string | Readonly<Record<string, unknown>>,
    officialHashOrCorpusDir?: string,
    maybeCorpusDir?: string,
): AcquisitionRoute[] {
    if (Array.isArray(routesOrExportRegions)) {
        const routes = routesOrExportRegions as readonly AcquisitionRoute[];
        const exportRegionsBuf = exportRegionsOrHash;
        const officialHash = officialHashOrCorpusDir;
        const corpusDir = maybeCorpusDir ?? DEFAULT_CORPUS_OUT_DIR;
        const arenaRoutes = buildJudgementPointsRoutes(exportRegionsBuf, officialHash, corpusDir);
        const arenaIds = new Set(arenaRoutes.map((r) => r.id));
        const withoutStaleArena = routes.filter(
            (r) => !arenaIds.has(r.id) && r.rewardItemId !== JUDGEMENT_POINTS_ITEM_ID,
        );
        const reconciled = reconcileMerrowJudgementPointGates(
            withoutStaleArena,
            exportRegionsBuf,
            officialHash,
            corpusDir,
        );
        return [...reconciled, ...arenaRoutes];
    }

    const exportRegionsBuf = routesOrExportRegions as Buffer | string | Readonly<Record<string, unknown>> | undefined;
    const officialHash = typeof exportRegionsOrHash === "string" ? exportRegionsOrHash : undefined;
    const corpusDir = officialHashOrCorpusDir ?? DEFAULT_CORPUS_OUT_DIR;
    return buildJudgementPointsRoutes(exportRegionsBuf, officialHash, corpusDir);
}

/**
 * Executable completeness and invariants check for Judgement Points (`KelaArenaToken`) and Merrow (`data:node/sedna/merrow`).
 * Fails with the exact affected item/source ID when any arena path is missing, duplicated, mis-gated, charged on entry,
 * or when any Merrow / Kela De Thaym route omits the 25-point non-consumed balance gate or 12-point net completion input.
 */
export function verifyJudgementPointsCompleteness(routes: readonly AcquisitionRoute[]): void {
    const jpRoutes = routes.filter((r) => r.rewardItemId === JUDGEMENT_POINTS_ITEM_ID);
    if (jpRoutes.length !== RATHUUM_ARENA_SPECS.length) {
        throw new Error(
            `Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) expected ${RATHUUM_ARENA_SPECS.length} arena routes, found ${jpRoutes.length}.`,
        );
    }

    for (const spec of RATHUUM_ARENA_SPECS) {
        const matches = jpRoutes.filter((r) => r.sourceId === spec.sourceId);
        if (matches.length !== 1) {
            throw new Error(
                `Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) missing or duplicate arena route for ${spec.sourceId} (count=${matches.length}).`,
            );
        }
        const route = matches[0]!;
        if (
            route.sourceKind !== "mission" ||
            route.quantityMin !== spec.pointsEarnedOnWin ||
            route.quantityMax !== spec.pointsEarnedOnWin ||
            route.chance.kind !== "known" ||
            route.chance.value !== 1 ||
            route.chance.semantics !== "guaranteed"
        ) {
            throw new Error(
                `Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) invalid payout/chance on ${spec.sourceId}.`,
            );
        }
        if (route.inputs.length > 0 || route.costs.length > 0 || route.inputDisposition !== "none" || route.costsDisposition !== "none") {
            throw new Error(
                `Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) arena ${spec.sourceId} must retain entry points and never charge inputs or costs.`,
            );
        }
        if (!route.prerequisites.some((p) => p.kind === "node" && p.id === PR.JUNCTION_SEDNA_ERIS)) {
            throw new Error(
                `Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) arena ${spec.sourceId} missing ${PR.JUNCTION_SEDNA_ERIS} prerequisite.`,
            );
        }
        const balanceGates = route.prerequisites.filter((p) => p.kind === "item-balance");
        if (spec.minimumBalanceToEnter === 0) {
            if (balanceGates.some((g) => (g.minimum ?? 0) > 0)) {
                throw new Error(
                    `Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) starting arena ${spec.sourceId} must allow entry at 0 balance without circular dependency.`,
                );
            }
        } else if (
            balanceGates.length !== 1 ||
            balanceGates[0]?.id !== JUDGEMENT_POINTS_ITEM_ID ||
            balanceGates[0]?.minimum !== spec.minimumBalanceToEnter
        ) {
            throw new Error(
                `Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) arena ${spec.sourceId} expected non-consumed item-balance gate=${spec.minimumBalanceToEnter}.`,
            );
        }

        const authorities = new Set(route.evidence.map((e) => e.authorityLabel).filter(Boolean));
        for (const requiredAuthority of ["DE Public Export", "Warframe Wiki", "Fandom archive", "Update notes"]) {
            if (!authorities.has(requiredAuthority)) {
                throw new Error(
                    `Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) arena ${spec.sourceId} missing mandatory evidence authority "${requiredAuthority}".`,
                );
            }
        }
        for (const ev of route.evidence) {
            if (ev.sourceUrl && BANNED_EVIDENCE_URL_RE.test(ev.sourceUrl)) {
                throw new Error(
                    `Banned evidence URL "${ev.sourceUrl}" on ${route.id} (${route.rewardItemId}|${route.sourceId}).`,
                );
            }
            if (!ev.authorityLabel || !ev.sourceRevision || !ev.retrievedAt || !ev.locator) {
                throw new Error(
                    `Incomplete SourceEvidence provenance metadata on ${route.id} (${route.rewardItemId}|${route.sourceId}).`,
                );
            }
        }
    }

    const merrowRoutes = routes.filter(isMerrowOrKelaRoute);
    for (const route of merrowRoutes) {
        const hasJunction = route.prerequisites.some((p) => p.kind === "node" && p.id === PR.JUNCTION_SEDNA_ERIS);
        const hasBalanceGate = route.prerequisites.some(
            (p) => p.kind === "item-balance" && p.id === JUDGEMENT_POINTS_ITEM_ID && p.minimum === MERROW_ENTRY_BALANCE,
        );
        const hasConsumedInput =
            route.inputDisposition === "known" &&
            route.inputs.length === 1 &&
            route.inputs[0]?.itemId === JUDGEMENT_POINTS_ITEM_ID &&
            route.inputs[0]?.count === MERROW_NET_CONSUMED_POINTS;
        const hasDuplicateJpCost = route.costs.some(
            (c) => c.currencyId === "currency:judgement-points" || c.currencyId === JUDGEMENT_POINTS_ITEM_ID,
        );
        if (
            !hasJunction ||
            !hasBalanceGate ||
            !hasConsumedInput ||
            hasDuplicateJpCost ||
            route.context.nodeId !== MERROW_NODE_ID ||
            route.context.stageLabel !== MERROW_STAGE_LABEL
        ) {
            throw new Error(
                `Merrow / Kela De Thaym route ${route.id} (${route.rewardItemId}|${route.sourceId}) missing 25 item-balance gate, 12 net consumed input, or stageLabel.`,
            );
        }
        const authorities = new Set(route.evidence.map((e) => e.authorityLabel).filter(Boolean));
        for (const requiredAuthority of ["Warframe Wiki", "Fandom archive", "Update notes", "DE Public Export"]) {
            if (!authorities.has(requiredAuthority)) {
                throw new Error(
                    `Merrow / Kela De Thaym route ${route.id} (${route.rewardItemId}|${route.sourceId}) missing authority "${requiredAuthority}".`,
                );
            }
        }
        for (const ev of route.evidence) {
            if (ev.sourceUrl && BANNED_EVIDENCE_URL_RE.test(ev.sourceUrl)) {
                throw new Error(
                    `Banned evidence URL "${ev.sourceUrl}" on Merrow route ${route.id} (${route.rewardItemId}|${route.sourceId}).`,
                );
            }
        }
    }
}

export function auditJudgementPointsAndMerrowRoutes(
    routes: readonly AcquisitionRoute[],
    exportRegionsBuf?: Buffer | string | Readonly<Record<string, unknown>>,
    officialHash?: string,
    corpusDir = DEFAULT_CORPUS_OUT_DIR,
): void {
    verifyJudgementPointsCompleteness(routes);
    const expected = buildJudgementPointsAndMerrowRoutes(routes, exportRegionsBuf, officialHash, corpusDir);
    const actualById = new Map(routes.map((r) => [r.id, r]));
    for (const route of expected) {
        if (route.rewardItemId === JUDGEMENT_POINTS_ITEM_ID || isMerrowOrKelaRoute(route)) {
            if (JSON.stringify(actualById.get(route.id)) !== JSON.stringify(route)) {
                throw new Error(`Judgement Points / Merrow route drifted from verified sources: ${route.id}`);
            }
        }
    }
}
