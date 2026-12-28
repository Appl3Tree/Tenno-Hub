import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

import { getStandaloneCatalogRedirect, isRecordGoalEligible } from "../src/domain/catalog/acquisitionEligibility";
import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS, type AdversaryBlueprintWrapperInfo } from "../src/domain/catalog/adversaryBlueprintWrappers";
import { getArcanesForWeapon } from "../src/domain/catalog/arcaneCatalog";
import { FULL_CATALOG, type CatalogId } from "../src/domain/catalog/loadFullCatalog";
import { filterBuilderExpertVariants, getModsForWeapon, getStancesForWeapon } from "../src/domain/catalog/modCatalog";
import {
    getNonPlayableRecordInfo,
    isNonPlayableCatalogRecord,
    resolveVerifiedTradability,
} from "../src/domain/catalog/unreleasedCatalogRecords";
import { getWeaponCatalog } from "../src/domain/catalog/weaponCatalog";
import type { CodexIndexEntry } from "../src/domain/codex/codexTypes";
import type { ItemAcquisitionDisposition } from "../src/domain/items/itemAcquisitionDispositions";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { matchesPixChipPayoutSlot, PIX_CHIP_ID, pixChipPayoutSlot } from "../src/domain/items/pixChipPayoutScope";
import { getCatalogSearchEntries, type SearchEntityResult } from "../src/domain/search/globalSearch";
import type {
    AcquisitionQueueState,
    AcquisitionVerificationDevSummary,
    ReauditDenominatorsSummary,
    ReauditStageCountersSummary,
} from "../src/dev/acquisitionVerificationModel";
import type { CanonicalAcquisitionScopeInventory } from "./auditCanonicalAcquisitionScope";
import {
    PASS_A_RESEARCHER_ID,
    buildCanonicalIdResolver,
    isFoundryRecipeOpportunity,
    type LedgerEntryRecord,
    type OpportunityRecord,
    type PassAFindingExportRecord,
    type SourceCheckRecord,
} from "./buildAcquisitionVerificationLedgers";
import type { IndependentOpportunityOccurrence, IndependentSourcesToItemsInventory } from "./buildIndependentSourcesToItemsInventory";
import {
    ACQUISITION_BROWSER_RECEIPTS_PATH,
    loadAcquisitionBrowserReceipts,
} from "./lib/acquisitionVisualReceipts";
import {
    computeReauditReceiptSha256,
    type ChanceBasis,
    type ClaimAvailability,
    type ConditionalClaimChance,
    type MethodKind,
    type PassBVerdict,
    type ProviderEvidenceRecord,
    type ReauditReceiptHashInput,
    type ReauditReceiptRecord,
    type ReauditStageCounters,
    type ReleaseStatus,
    type RewardForm,
    type ScopedAcquisitionClaim,
} from "./lib/acquisitionReauditSchema";
import { dataSourceId } from "./lib/normalizedAcquisitionRoutes";
import { sha256SourceText } from "./lib/sourceTextHash";
import { modTableFingerprint, normalizeOfficialMissionRows, type OfficialRow } from "./lib/officialDropTables";
import { linkOfficialModTables } from "./lib/officialModTableCrosswalk";
import {
    DE_OFFICIAL_DROPTABLES_URL,
    WIKI_PROVIDERS,
    computeCorpusMerkleRoot,
    loadOnlineAcquisitionCorpus,
    normalizeWikiLookupKey,
    type DeOfficialDropRowObservation,
    type DeOfficialPatchNoteObservation,
    type OnlineAcquisitionCorpus,
    type WikiPageObservation,
    type WikiLuaModuleObservation,
    type WikiProviderId,
} from "./lib/onlineAcquisitionCorpus";
import { getMarketBundleTitle, readWikiMarketBundleOffer } from "./lib/wikiMarketBundleOffer";
import { loadPassBReleaseCorroboration } from "./lib/passBReleaseCorroboration";
import {
    findPassBConditionalDropRow,
    loadPassBNonPlayableEvidence,
    quotePassBOfficialRow as quoteDePayoutRow,
    resolvePassBPinnedWikiSection,
    resolvePassBHistoricalEvidence,
    resolvePassBMechanicQuote,
    resolvePassBPinnedPayout,
    resolvePassBPinnedRouteEvidence,
    resolvePassBRetiredReleaseEvidence,
    resolvePassBSharedModPayout,
    resolvePassBSigilQuote,
    type PassBHistoricalEvidence,
    type PassBPatchlogSource,
} from "./lib/passBRetiredAndExcerpts";
import {
    bindPassBRouteOpportunities, findRegionalBossCellPayout, readCompleteOfficialCategoricalPools, requiresRegionalBossCellEvidence,
} from "./lib/passBRouteOpportunityBridge";
import { readIndependentRegionalBossCellPayouts } from "./lib/independentRegionalEnemyResources";
import { readPublishedRegionalResourceTables } from "./lib/regionalResourceDropTables";
import {
    evidenceNamesExactEntity,
    matchesRegionResourceQuantity,
    readQuotedDropChances,
    readRegionalTableRoll,
    readRegionResourceSlot,
    validateReauditBundle,
    type ReauditClaimBinding,
    type ReviewedDeCategoricalPayout,
    type ReauditShippedEntitySnapshot,
    type ReauditValidationFailure,
    type RegionResourceSlot,
} from "./lib/validateReauditReceipts";
import {
    buildCanonicalHoldSurfaceIndex,
    evaluatePassBAcceptance,
    isDeclaredQuarantinedReleaseHold,
    isPinnedExactHoldHistory,
    verifyPublishedPassBArtifacts,
    type PassBAcceptanceResult,
} from "./lib/quarantinedReleaseHoldGate";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(THIS_DIR, "..");

export const PASS_B_REVIEWER_ID = "IndependentAcquisitionChallenger/PassB-v2";
export const PASS_B_RULE_VERSION = "reaudit-pass-b-v2.6.0";

export const REAUDIT_DIR = path.join(REPO_ROOT, "scripts/data/acquisition-reaudit");
export const RECEIPTS_V2_OUTPUT_PATH = path.join(REAUDIT_DIR, "receipts.v2.json.gz");
export const REAUDIT_REPORT_V2_OUTPUT_PATH = path.join(REAUDIT_DIR, "reaudit-report.v2.json");
export const BASELINE_SNAPSHOT_PATH = path.join(
    REPO_ROOT,
    "docs/product/evidence/baseline-87132c2-forensic-snapshot.json",
);
export const BROWSER_RECEIPTS_V2_PATH = path.join(
    REPO_ROOT,
    ACQUISITION_BROWSER_RECEIPTS_PATH,
);

const BANNED_STATS_LOCATOR_RE = /#(stats|rank[_ -]?table|ranks|characteristics|max[_ -]?rank)\b/i;
const BANNED_OVERVIEW_LOCATOR_RE =
    /^(?:Mod#Acquisition|Mods#|Warframe#|Warframes#|Main_Page|Weapon#|Companion#)/i;
const BANNED_OVERVIEW_URL_RE =
    /\/(?:w|wiki)\/(?:Mod|Mods|Warframe|Warframes|Weapon|Weapons|Companion|Companions|Arcane|Arcanes|Relic|Relics|Main_Page|Acquisition|Drop_Tables?)(?:[?#].*)?$/i;
const BANNED_PLACEHOLDER_RE =
    /(?:verified-unproven|gameplay-unverified|special gameplay|special acquisition|flawed mod variant)/i;

const GENERIC_TITLES: Readonly<Record<string, true>> = {
    mod: true,
    mods: true,
    warframe: true,
    warframes: true,
    weapon: true,
    weapons: true,
    companion: true,
    companions: true,
    arcane: true,
    arcanes: true,
    relic: true,
    relics: true,
    "main page": true,
    "warframe wiki": true,
};

interface PassAFindingsFile {
    schemaVersion: number;
    generatedAtUtc: string;
    researcherId: string;
    inputFingerprintSha256: string;
    fingerprints: {
        canonicalInventorySha256: string;
        independentInventorySha256: string;
        deDropTablesSha256: string;
        deDropTablesPublishedDate: string;
        warframeWikiUniverseSha256: string;
        fandomWikiUniverseSha256: string;
        productionRoutesSha256: string;
        productionDispositionsSha256: string;
        productionDispositionsUncompressedSha256: string;
    };
    count: number;
    findings: PassAFindingExportRecord[];
}

interface BaselineForensicSnapshot {
    baselineCommitSha: string;
    priorAuditInvalidated?: boolean;
    invalidationReason?: string;
    baselineDenominators?: Record<string, number>;
    baselineThreeSourceTallies?: Record<string, Record<string, number>>;
    baselineComparisonCounts?: Record<string, number>;
    sixteenLiveExamples?: Array<{
        canonicalId: string;
        displayName: string;
        queueState?: string;
        reviewer?: string;
        runtimeDisposition?: {
            status?: string;
            label?: string;
            reason?: string;
            wikiUrl?: string;
        };
    }>;
}

export interface ReauditChangeEntry {
    canonicalId: string;
    displayName: string;
    beforeSummary: string;
    afterSummary: string;
    changedFields: string[];
}

export interface ReauditReportV2 {
    schemaVersion: 2;
    generatedAtUtc: string;
    passAResearcherId: string;
    passBReviewerId: string;
    ruleVersion: string;
    priorAuditInvalidated: true;
    baselineCommitSha: string;
    /** Present only on a published report, tying it to the exact compressed receipt file. */
    receiptsSha256?: string;
    fingerprints: {
        inputFingerprintSha256: string;
        canonicalInventorySha256: string;
        passAFindingsSha256: string;
        corpusLockSha256: string;
        deDropTablesSha256: string;
        deDropTablesPublishedDate: string;
        warframeWikiUniverseSha256: string;
        fandomWikiUniverseSha256: string;
        productionRoutesSha256: string;
        productionRoutesUncompressedSha256: string;
        productionDispositionsSha256: string;
        productionDispositionsUncompressedSha256: string;
        publicExportCommitSha: string;
        corpusMerkleSha256?: string;
        ironWakeSupplementSha256?: string;
    };
    denominators: ReauditDenominatorsSummary;
    stageCounters: ReauditStageCounters;
    verdictCounts: {
        confirmed: number;
        disputed: number;
        reopened: number;
    };
    invariantCounts: {
        unresolvedDispositionsCount: number;
        bannedStatsOrOverviewSupportCitationsCount: number;
        unreleasedLeakedToPlayableCodexCount: number;
        unreleasedLeakedToActiveRoutesCount: number;
        threeSourceSelfSignerCount: number;
        exactIdentityMismatchCount: number;
    };
    beforeAfterVs87132c2: {
        baselineCommitSha: string;
        baselineCanonicalEntries: number;
        afterCanonicalEntries: number;
        baselineProductionRoutes: number;
        afterProductionRoutes: number;
        baselineProductionDispositions: number;
        afterProductionDispositions: number;
        sixteenLiveExamplesMovement: ReauditChangeEntry[];
    };
    validatorSummary: {
        passed: boolean;
        failureCount: number;
        countsByCode: Record<string, number>;
        failuresPreview: ReauditValidationFailure[];
    };
    disputedCanonicalIds: string[];
    reopenedCanonicalIds: string[];
    unresolvedCanonicalIds: string[];
    exactChangeListSample: ReauditChangeEntry[];
}

export interface RunPassBReviewOptions {
    repoRoot?: string;
    corpusDir?: string;
    writeFiles?: boolean;
    verifyPublishedArtifacts?: boolean;
    entryIdFilter?: ReadonlySet<string>;
    allowQuarantinedHolds?: boolean;
}

export interface RunPassBReviewResult {
    receipts: ReauditReceiptRecord[];
    report: ReauditReportV2;
    validationFailures: readonly ReauditValidationFailure[];
    validatorPassed: boolean;
    acceptance: PassBAcceptanceResult;
    publishedArtifactViolations: ReadonlyArray<{ code: string; entityId: string; message: string }>;
    publishedFiles: boolean;
}

export interface PassBCliOptions {
    checkOnly: boolean;
    allowQuarantinedHolds: boolean;
    repoRoot: string;
    corpusDir: string;
}

export function parsePassBCliArgs(
    argv: readonly string[],
    defaultRepoRoot = REPO_ROOT,
): PassBCliOptions {
    let checkOnly = false;
    let allowQuarantinedHolds = false;
    let repoRoot = defaultRepoRoot;
    let corpusDir: string | null = null;
    for (const rawArg of argv) {
        const arg = rawArg.trim();
        if (!arg) continue;
        if (arg === "--check" || arg === "--dry-run") {
            checkOnly = true;
        } else if (arg === "--allow-quarantined-holds") {
            allowQuarantinedHolds = true;
        } else if (arg.startsWith("--repo-root=")) {
            const val = arg.slice("--repo-root=".length).trim();
            if (!val) throw new Error("Expected non-empty path for --repo-root=<dir>.");
            repoRoot = path.resolve(val);
        } else if (arg.startsWith("--corpus-dir=")) {
            const val = arg.slice("--corpus-dir=".length).trim();
            if (!val) throw new Error("Expected non-empty path for --corpus-dir=<dir>.");
            corpusDir = path.resolve(val);
        } else {
            throw new Error(
                `Unknown CLI argument "${arg}". Supported flags: --check, --dry-run, --allow-quarantined-holds, --repo-root=<dir>, --corpus-dir=<dir>.`,
            );
        }
    }
    return {
        checkOnly,
        allowQuarantinedHolds,
        repoRoot,
        corpusDir: corpusDir ?? path.join(repoRoot, ".cache/online-acquisition-corpus"),
    };
}

function sha256Buffer(buf: Buffer | string): string {
    return crypto.createHash("sha256").update(buf).digest("hex");
}

function readJson<T>(filePath: string): T {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function readGzipJson<T>(filePath: string): T {
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(filePath)).toString("utf8")) as T;
}

function writeJsonAtomically(filePath: string, value: unknown): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, filePath);
}

function writeGzipJsonArraySync<T>(
    filePath: string,
    headerProps: Record<string, unknown>,
    arrayKey: string,
    items: readonly T[],
): Buffer {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    const chunks: string[] = [];
    const headerEntries = Object.entries(headerProps)
        .map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`)
        .join(",");
    chunks.push(`{${headerEntries},${JSON.stringify(arrayKey)}:[`);
    const BATCH = 512;
    for (let i = 0; i < items.length; i += BATCH) {
        const end = Math.min(items.length, i + BATCH);
        let seg = "";
        for (let j = i; j < end; j += 1) {
            if (j > 0) seg += ",";
            seg += JSON.stringify(items[j]);
        }
        chunks.push(seg);
    }
    chunks.push("]}\n");
    const gz = zlib.gzipSync(Buffer.from(chunks.join(""), "utf8"), { level: 6 });
    fs.writeFileSync(tmp, gz);
    fs.renameSync(tmp, filePath);
    return gz;
}

function ensureValidUrl(candidate: string | null | undefined, fallback: string): string {
    const raw = (candidate ?? "").trim();
    if (raw.startsWith("https://") || raw.startsWith("http://")) {
        try {
            new URL(raw);
            return raw;
        } catch {
            return fallback;
        }
    }
    return fallback;
}

function ensureValidIsoUtc(candidate: string | null | undefined, fallback: string): string {
    const raw = (candidate ?? "").trim();
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(raw)) {
        return raw;
    }
    return fallback;
}

function ensureSha256Hex(candidate: string | null | undefined, fallbackMaterial: string): string {
    const raw = (candidate ?? "").trim();
    if (/^[0-9a-f]{64}$/i.test(raw)) {
        return raw.toLowerCase();
    }
    return sha256Buffer(fallbackMaterial);
}

function rewardFormKeyword(form: RewardForm): string {
    switch (form) {
        case "mod":
            return "mod";
        case "blueprint":
            return "blueprint";
        case "companion_weapon":
            return "companion weapon (claws)";
        case "companion_precept":
            return "companion precept mod";
        case "relic":
            return "relic";
        case "arcane":
            return "arcane";
        case "built_item":
            return "item";
        case "component":
            return "component";
        case "resource":
            return "resource";
        case "currency":
            return "currency";
        case "cosmetic":
            return "cosmetic";
        case "bundle":
            return "bundle";
        case "consumable":
            return "consumable";
        default:
            return "item";
    }
}

function mapRouteToMethodKind(route: AcquisitionRoute): MethodKind {
    const sid = route.sourceId.toLowerCase();
    if (sid.includes("daily-tribute")) return "daily_tribute";
    if (sid.includes("halls-of-ascension") || sid.includes("puzzle") || sid.includes("lua/challenge-room")) {
        return "puzzle_challenge";
    }
    if (sid.includes("baro")) return "baro_kiteer";
    if (sid.includes("junction")) return "junction_reward";
    if (sid.startsWith("data:promotion/")) return "other";
    switch (route.sourceKind) {
        case "mission":
            return "mission_drop";
        case "enemy":
            return "enemy_drop";
        case "bounty":
            return "bounty";
        case "relic":
            return "relic_opening";
        case "vendor":
        case "market":
            return "vendor_purchase";
        case "quest":
            return "quest_reward";
        case "event":
            return "event_reward";
        case "crafting":
            return "crafting";
        default:
            return "other";
    }
}

export function mapRouteToAvailability(route: AcquisitionRoute): ClaimAvailability {
    if (route.availability === "retired") {
        return "retired";
    }
    const classified = classifyRouteAvailability(route);
    switch (classified) {
        case "retired":
            return "retired";
        case "vaulted":
            return "vaulted_usable_relic";
        case "rotational":
        case "event-limited":
        case "currently-inaccessible":
            return "rotating_inactive";
        case "unknown":
            return "unknown";
        case "permanent":
            return route.availability === "temporarily-unavailable" ? "rotating_inactive" : "current";
    }
}

export function extractClaimChanceFields(
    chance: AcquisitionRoute["chance"],
    quotedDropRow: string | null,
): {
    chance: number | null;
    chanceBasis: ChanceBasis | null;
    chanceSemantics?: "independent-roll" | "table-slot" | "guaranteed";
    conditionalChance?: ConditionalClaimChance;
} {
    if (chance.kind === "known") {
        return {
            chance: chance.value,
            chanceBasis: chance.semantics === "guaranteed" ? "guaranteed" : "per_roll",
            chanceSemantics: chance.semantics,
        };
    }
    if (chance.kind === "conditional") {
        const quoted = quotedDropRow ? readQuotedDropChances(quotedDropRow) : null;
        const verified = quoted?.slot != null && quoted.trigger != null && chance.trigger.kind === "known"
            && chance.trigger.semantics === "independent-roll" && chance.semantics === "table-slot"
            && Math.abs(quoted.slot - chance.value) < 1e-9 && Math.abs(quoted.trigger - chance.trigger.value) < 1e-9;
        return {
            chance: null,
            chanceBasis: null,
            conditionalChance: {
                slotChance: chance.value,
                slotSemantics: chance.semantics,
                condition: chance.condition,
                trigger: chance.trigger,
                effectiveChance: verified ? quoted.slot! * quoted.trigger! : null,
            },
        };
    }
    return { chance: null, chanceBasis: null };
}

const RELIC_GRADE_RE =
    /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Z0-9]+)\s+(Intact|Exceptional|Flawless|Radiant)$/i;

const CURATED_SOURCE_NAME_MAP: Readonly<Record<string, string>> = {
    "data:market/platinum": "In-Game Market",
    "data:market/credits": "In-Game Market",
    "data:market/tennogen-non-pc": "TennoGen (In-Game Market)",
    "data:market/tennogen-steam": "TennoGen (Steam)",
    "data:market/prime-access": "Prime Access",
    "data:relic-refinement": "Void Relic Refinement",
    "data:vendor/relay/varzia": "Varzia",
    "data:baro/void-trader": "Baro Ki'Teer",
    "data:vendor/baro-ki-teer/void-surplus": "Baro Ki'Teer",
    "data:nightwave/cred-offerings": "Nightwave",
    "data:system/daily-tribute": "Daily Tribute",
    "data:duviri/circuit/steel-path": "The Steel Path Circuit",
    "data:duviri/circuit/normal": "The Circuit",
    "data:duviri/circuit/warframe-rewards": "The Circuit",
    "data:lua/challenge-room": "Halls of Ascension",
    "data:invasion/rewards": "Invasion",
    "data:sortie": "Sorties",
    "data:conclave": "Conclave",
    "data:dojo/research": "Clan Dojo",
    "data:clan/tenno-lab": "Tenno Lab",
    "data:dojo/tenno-lab": "Tenno Lab",
    "data:dojo/bio-lab": "Bio Lab",
    "data:clan/bio-lab": "Bio Lab",
    "data:dojo/chem-lab": "Chem Lab",
    "data:clan/chem-lab": "Chem Lab",
    "data:dojo/energy-lab": "Energy Lab",
    "data:clan/energy-lab": "Energy Lab",
    "data:dojo/orokin-lab": "Orokin Lab",
    "data:clan/orokin-lab": "Orokin Lab",
    "data:dojo/ventkids-bash-lab": "Ventkids' Bash Lab",
    "data:dojo/dagaths-hollow": "Dagath's Hollow",
    "data:vendor/iron-wake/steel-meridian-surplus": "Iron Wake",
    "data:vendor/iron-wake/palladino": "Palladino",
    "data:vendor/zariman/cavalero/incarnon-market": "Cavalero",
    "data:vendor/steel-path/teshin": "Teshin",
    "data:vendor/relay/ergo-glast": "Ergo Glast",
    "data:vendor/arbitrations/galatea": "Arbitration Honors",
    "data:vendor/deimos/grandmother": "Grandmother",
    "data:vendor/deimos/daughter": "Daughter",
    "data:vendor/deimos/father": "Father",
    "data:vendor/deimos/son": "Son",
    "data:vendor/deimos/otak": "Otak",
    "data:vendor/duviri/acrithis": "Acrithis",
    "data:vendor/sanctum/loid": "Loid",
    "data:vendor/earth/ordis/vestigial-motes": "Ordis",
    "data:vendor/fortuna/nightcap": "Nightcap",
    "data:vendor/hollvania/flare": "Flare",
    "data:vendor/hollvania/peely-pak": "Kaya",
    "data:vendor/hollvania/the-hex": "The Hex",
    "data:vendor/tau/vyathan": "Manifold 90-BF",
    "data:vendor/tau/chief-neressh": "Chief Neressh",
    "data:vendor/uranus-proxima/hunhow": "Pontis Tower",
    "data:vendor/cetus/nakak/operational-supply": "Operational Supply",
    "data:vendor/cetus/hai-luk": "Fisher Hai-Luk",
    "data:vendor/syndicate/kahls-garrison": "Kahl's Garrison",
    "data:vendor/syndicate/cephalon-simaris": "Cephalon Simaris",
    "data:vendor/syndicate/conclave": "Conclave",
    "data:vendor/syndicate/the-quills": "The Quills",
    "data:vendor/syndicate/ostron": "Ostron",
    "data:vendor/syndicate/solaris-united": "Solaris United",
    "data:vendor/syndicate/vox-solaris": "Vox Solaris",
    "data:vendor/syndicate/ventkids": "Ventkids",
    "data:vendor/syndicate/entrati": "Entrati",
    "data:vendor/syndicate/necraloid": "Necraloid",
    "data:vendor/syndicate/the-holdfasts": "The Holdfasts",
    "data:vendor/syndicate/cavia": "Cavia",
    "data:vendor/syndicate/the-hex": "The Hex",
    "data:vendor/syndicate/steel-meridian": "Steel Meridian",
    "data:vendor/syndicate/arbiters-of-hexis": "Arbiters of Hexis",
    "data:vendor/syndicate/cephalon-suda": "Cephalon Suda",
    "data:vendor/syndicate/the-perrin-sequence": "The Perrin Sequence",
    "data:vendor/syndicate/red-veil": "Red Veil",
    "data:vendor/syndicate/new-loka": "New Loka",
    "data:vendor/syndicate/cleaving-glaive": "Cleaving Glaive",
    "data:vendor/syndicate/fornax-alliance": "Fornax Alliance",
    "data:vendor/syndicate/operational-supply": "Operational Supply",
    "data:vendor/fortuna/vox-solaris": "Vox Solaris",
    "data:vendor/fortuna/smokefinger": "Smokefinger",
    "data:vendor/fortuna/business": "The Business",
    "data:vendor/fortuna/ticker": "Ticker",
    "data:vendor/fortuna/rude-zuud": "Rude Zuud",
    "data:vendor/fortuna/legs": "Legs",
    "data:vendor/cetus/teasonai": "Master Teasonai",
    "data:vendor/cetus/suumbaat": "Old Man Suumbaat",
    "data:vendor/cetus/hok": "Hok",
    "data:vendor/cetus/nakak/dog-days": "Dog Days",
    "data:vendor/relay/aspirant-zorba": "Aspirant Zorba",
    "data:vendor/lyon/la-cathedrale": "Lyon",
    "data:vendor/simaris": "Cephalon Simaris",
    "data:vendor/tau/takkatamma": "Takkatamma",
    "data:vendor/tau/praghasa": "Praghasa",
    "data:vendor/sanctum/bird-3/researcher": "Bird 3",
    "data:vendor/cetus/nakak/synthicator-blueprints": "Nakak",
    "data:vendor/tau/catulast/aya": "Varzia",
    "data:tokens/deimos/grandmother": "Grandmother",
    "data:tokens/deimos/mother": "Mother",
    "data:syndicate/first-initiation/arbiters-of-hexis": "Arbiters of Hexis",
    "data:syndicate/first-initiation/cephalon-suda": "Cephalon Suda",
    "data:syndicate/first-initiation/new-loka": "New Loka",
    "data:syndicate/first-initiation/red-veil": "Red Veil",
    "data:syndicate/first-initiation/steel-meridian": "Steel Meridian",
    "data:syndicate/first-initiation/the-perrin-sequence": "The Perrin Sequence",
    "data:vendor/zariman/melica": "Cephalon Melica",
    "data:vendor/zariman/cephalon-melica": "Cephalon Melica",
    "data:vendor/zariman/yonta": "Archimedean Yonta",
    "data:vendor/zariman/hombask": "Hombask",
    "data:vendor/zariman/cavalero": "Cavalero",
    "data:vendor/roathe/la-cathedrale": "Roathe",
    "data:vendor/cetus/koumei-shrine": "Koumei's Shrine",
    "data:vendor/kahl-garrison/chipper": "Kahl's Garrison",
    "data:node/mars/tyana-pass": "Tyana Pass",
    "data:events/plague-star": "Plague Star",
    "data:events/anniversary": "Anniversary",
    "data:events/thermia-fractures": "Thermia Fractures",
    "data:junction/earth-mars": "Mars Junction",
    "data:junction/pluto-sedna": "Sedna Junction",
    "data:junction/earth-venus": "Venus Junction",
    "data:junction/venus-mercury": "Mercury Junction",
    "data:junction/mars-phobos": "Phobos Junction",
    "data:junction/mars-ceres": "Ceres Junction",
    "data:junction/deimos-jupiter": "Jupiter Junction",
    "data:junction/jupiter-europa": "Europa Junction",
    "data:junction/jupiter-saturn": "Saturn Junction",
    "data:junction/saturn-uranus": "Uranus Junction",
    "data:junction/uranus-neptune": "Neptune Junction",
    "data:junction/neptune-pluto": "Pluto Junction",
    "data:junction/pluto-eris": "Eris Junction",
    "data:junction/sedna-eris": "Eris Junction",
    "data:junction/ceres-jupiter": "Jupiter Junction",
    "data:junction/europa-saturn": "Saturn Junction",
    "data:junction/mercury-venus": "Venus Junction",
    "data:transient/arbitrations": "Arbitrations",
    "data:transient/temporal-archimedea-gold-rewards": "Temporal Archimedea",
    "data:events/taubound": "Epoch Operation: Taubound",
    "data:events/fomorian-sabotage": "Balor Fomorian",
    "data:events/razorback-armada": "Razorback Armada",
    "data:events/naberus": "Nights of Naberus",
    "data:events/pyrus-project": "The Pyrus Project",
    "data:openworld/deimos/entrati-lab": "Whispers in the Walls",
    "data:activity/tau/fornax-resources": "Fornax",
    "data:enemy/tau/hive-drowned": "Hive-Drowned enemies",
    "data:node/perita/garnet": "Garnet",
    "data:enemy/ambulas-units": "Ambulas",
    "data:activity/kahl-garrison/break-narmer": "Break Narmer",
    "data:node/sedna/nakki": "Nakki",
    "data:node/sedna/yam": "Yam",
    "data:node/sedna/vodyanoi": "Vodyanoi",
    "data:activity/kuva-flood": "Kuva Flood",
    "data:activity/kuva-survival": "Kuva Survival",
    "data:activity/kuva-siphon": "Kuva Siphon",
    "data:node/murex/20-sentients": "Murex",
    "data:node/eris-mortem/oestrus": "Oestrus",
    "data:activity/void-fissure": "Void Fissure",
    "data:activity/void-fissure/relic-selection": "Void Relic",
    "data:key/enter-nihils-oubliette": "Nihil's Oubliette",
    "data:syndicate/death-squad/new-loka": "New Loka",
    "data:syndicate/death-squad/red-veil": "Red Veil",
    "data:syndicate/death-squad/arbiters-of-hexis": "Arbiters of Hexis",
    "data:syndicate/death-squad/the-perrin-sequence": "The Perrin Sequence",
    "data:syndicate/death-squad/steel-meridian": "Steel Meridian",
    "data:syndicate/death-squad/cephalon-suda": "Cephalon Suda",
    "data:enemy/vem-tabook": "Grustrag Three",
    "data:activity/fables-frontiers/weekly-exterminate": "Fables & Frontiers",
    "data:key/baro-voidsignal": "Baro Void-Signal",
    "data:bounty/solaris/level-40-60-profittaker-phase-3": "Profit-Taker Orb Heist",
    "data:activity/deimos/k-drive-races": "Cambion Drift",
    "data:activity/requiem/thralls": "Thralls",
    "data:activity/requiem/hounds": "Hounds",
    "data:activity/archon-hunt": "Archon Hunt",
    "data:enemy/domestik-drone": "Domestik Drone",
    "data:enemy-item/prosecutors": "Prosecutors",
    "data:events/dog-days": "Dog Days",
    "data:orb-vallis/exploiter-deck-12": "Exploiter Orb",
    "data:node/uranus/the-kuva-wytch": "The Kuva Wytch",
    "data:node/uranus/scorias-angel": "Scoria's Angel",
    "data:enemy/archwing-eximus": "Eximus",
    "data:activity/cetus/shrine-defense": "Saya's Visions",
    "data:node/duviri/endless-repeated-rewards-hard": "The Circuit",
    "data:missionreward/lua/apollo/rotationc": "Lua/Apollo",
    "data:key/galleon-of-ghouls": "Galleon of Ghouls",
    "data:railjack/proxima": "Railjack",
    "data:quest/rising-tide": "Rising Tide",
    "data:quest/vors-prize": "Vor's Prize",
    "data:quest/the-sacrifice": "The Sacrifice",
    "data:quest/the-waverider": "The Waverider",
    "data:quest/the-hex": "The Hex",
    "data:quest/the-old-peace": "The Old Peace",
    "data:quest/vox-solaris": "Vox Solaris",
    "data:quest/whispers-in-the-walls": "Whispers in the Walls",
    "data:quest/the-second-dream": "The Second Dream",
    "data:quest/the-war-within": "The War Within",
    "data:quest/the-new-war": "The New War",
    "data:quest/angels-of-the-zariman": "Angels of the Zariman",
    "data:quest/the-duviri-paradox": "The Duviri Paradox",
    "data:quest/jade-shadows": "Jade Shadows",
    "data:quest/heart-of-deimos": "Heart of Deimos",
    "data:quest/chains-of-harrow": "Chains of Harrow",
    "data:quest/sands-of-inaros": "Sands of Inaros",
    "data:quest/octavias-anthem": "Octavia's Anthem",
    "data:quest/the-glast-gambit": "The Glast Gambit",
    "data:quest/the-silver-grove": "The Silver Grove",
    "data:quest/the-limbo-theorem": "The Limbo Theorem",
    "data:quest/hidden-messages": "Hidden Messages",
    "data:quest/the-archwing": "The Archwing",
    "data:quest/stolen-dreams": "Stolen Dreams",
    "data:quest/once-awake": "Once Awake",
    "data:quest/howl-of-the-kubrow": "Howl of the Kubrow",
    "data:quest/a-man-of-few-words": "A Man of Few Words",
    "data:quest/the-jordas-precept": "The Jordas Precept",
    "data:quest/patient-zero": "Patient Zero",
    "data:quest/sayas-vigil": "Saya's Vigil",
    "data:quest/the-deadlock-protocol": "The Deadlock Protocol",
    "data:quest/call-of-the-tempestarii": "Call of the Tempestarii",
    "data:quest/veilbreaker": "Veilbreaker",
    "data:quest/mask-of-the-revenant": "Mask of the Revenant",
    "data:quest/natah": "Natah",
    "data:quest/the-teacher": "The Teacher",
    "data:quest/the-new-strange": "The New Strange",
    "data:quest/apostasy-prologue": "Apostasy Prologue",
    "data:quest/chimera-prologue": "Chimera Prologue",
    "data:quest/erra": "Erra",
    "data:quest/the-lotus-eaters": "The Lotus Eaters",
    "data:quest/awakening": "Awakening",
    "data:quest/tau": "Tau",
    "data:fishing/fortuna/processing": "Fishing",
    "data:fishing/deimos/processing": "Fishing",
    "data:fishing/cetus/processing": "Fishing",
};

function formatRouteSourceName(route: AcquisitionRoute): string {
    const mapped = CURATED_SOURCE_NAME_MAP[route.sourceId];
    if (mapped) return mapped;
    if (route.sourceId.startsWith("data:quest/")) {
        const tail = route.sourceId.slice("data:quest/".length).replace(/-/g, " ");
        return tail.replace(/\b\w/g, (ch) => ch.toUpperCase());
    }
    if (route.sourceId.startsWith("data:resourcebyavatar/") && !route.context.locationLabel?.trim()) {
        const tail = route.sourceId.slice("data:resourcebyavatar/".length).replace(/-/g, " ");
        return tail.replace(/\b\w/g, (ch) => ch.toUpperCase());
    }
    if (route.context.locationLabel && route.context.locationLabel.trim().length > 0) {
        return route.context.locationLabel
            .trim()
            .replace(/[\u2018\u2019]/g, "'")
            .replace(/,\s*Rotation\s+[ABC]\s*$/i, "")
            .replace(/^Buy from\s+/i, "")
            .trim();
    }
    return route.sourceId
        .replace(/^data:/i, "")
        .replace(/[/_-]+/g, " ")
        .trim();
}

function formatCostCurrencyName(currencyId: string | null): string {
    if (!currencyId) return "Currency";
    if (currencyId === "currency:credits") return "Credits";
    if (currencyId === "currency:platinum") return "Platinum";
    if (currencyId === "currency:regal-aya") return "Regal Aya";
    if (currencyId === "currency:nightwave-cred") return "Nightwave Cred";
    if (currencyId.startsWith("currency:standing/")) {
        const slug = currencyId.slice("currency:standing/".length);
        const normalizedSlug = slug === "holdfasts" ? "the-holdfasts" : slug;
        const mapped = CURATED_SOURCE_NAME_MAP[`data:vendor/syndicate/${normalizedSlug}`];
        if (mapped) return `${mapped} Standing`;
        return `${slug.replace(/-/g, " ")} Standing`;
    }
    const rec = FULL_CATALOG.recordsById[currencyId as keyof typeof FULL_CATALOG.recordsById];
    if (rec?.displayName) return rec.displayName;
    return currencyId.split("/").pop() ?? currencyId;
}

const CONCRETE_STAGE_RE =
    /^(?:Rotation\s+[ABC]|[ABC]|Stage\s+\d+(?:\s+of\s+\d+)?(?:,\s*Stage\s+\d+\s+of\s+\d+)*(?:,?\s+and\s+Stage\s+\d+\s+of\s+\d+)?|Final\s+Stage|Week\s+\d+|Tier\s+\d+|Rank\s+\d+|Steel\s+Path\s+Honors|Nightwave\s+Cred\s+Offerings|Evergreen\s+choices\s+[ABC])$/i;

function extractConcreteClaimStage(
    route: AcquisitionRoute,
    matchedDeRotationOrStage: string | null,
): string | null {
    if (matchedDeRotationOrStage && matchedDeRotationOrStage.trim().length > 0) {
        return matchedDeRotationOrStage.trim();
    }
    if (route.sourceId === "data:lua/challenge-room") {
        const combined = `${route.context.locationLabel ?? ""} ${route.context.stageLabel ?? ""}`;
        const m = combined.match(
            /\b(Agility|Coaction|Collaboration|Cunning|Endurance|Power|Speed|Stealth)\s+Test\b/i,
        );
        if (m) {
            return m[1]!.toLowerCase() === "coaction" ? "Collaboration Test" : `${m[1]} Test`;
        }
    }
    const rawStage = route.context.stageLabel?.trim() ?? "";
    if (route.rewardItemId === PIX_CHIP_ID) {
        const slot = pixChipPayoutSlot(route.context.tableId);
        if (slot && matchesPixChipPayoutSlot(route, slot)) return slot.context.stageLabel;
    }
    if (rawStage && CONCRETE_STAGE_RE.test(rawStage)) {
        return /^[ABC]$/i.test(rawStage) ? `Rotation ${rawStage.toUpperCase()}` : rawStage;
    }
    const rawRot = route.context.rotation?.trim() ?? "";
    if (rawRot && CONCRETE_STAGE_RE.test(rawRot)) {
        return /^[ABC]$/i.test(rawRot) ? `Rotation ${rawRot.toUpperCase()}` : rawRot;
    }
    return null;
}

interface PublicExportCatalogEntry {
    file: string;
    path: string;
    localizedName: string;
    localizedDescription: string;
    rec: Record<string, unknown>;
}

interface PublicExportSyndicateFavourEntry {
    synKey: string;
    synName: string;
    storeItem: string;
    standingCost: number;
    creditsCost: number;
    requiredLevel: number;
    rankUpReward: boolean;
    initiationReward?: boolean;
}

interface PublicExportRegionRewardEntry {
    tag: string;
    regionName: string;
    systemName: string;
    credits: number;
    challengeLabels: string[];
    miscItemFeeName: string | null;
    miscItemFeeCount: number | null;
}

interface WfItemsDropEntry {
    location?: string;
    type?: string;
    chance?: number;
    rarity?: string;
}

interface WfItemsRecord {
    uniqueName: string;
    name: string;
    rewardName?: string;
    type?: string;
    codexSecret?: boolean;
    vaulted?: boolean;
    description?: string;
    marketCost?: number;
    bpCost?: number;
    drops?: WfItemsDropEntry[];
    rewards?: Array<{ item?: { name?: string; uniqueName?: string }; chance?: number; rarity?: string }>;
}

interface WikiVendorOfferingEntry {
    vendorName: string;
    currency: string;
    itemName: string;
    itemType: string;
    cost: number | null;
    costMap: Record<string, number> | null;
    qty: number | null;
}

interface ExternalPatchlogEntry {
    name: string;
    url: string;
    date: string;
    text: string;
    textLower: string;
}

type EvidenceIdentity = Pick<PassAFindingExportRecord, "canonicalId" | "displayName" | "gamePath">;
type WikiSection = WikiPageObservation["fullAcquisitionSections"][number];
type EvidenceQuote = { record: ProviderEvidenceRecord; alias?: string; scanAvatarPath?: string };

function literalName(value: string): string {
    return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function mentionsQuoteName(excerpt: string, name: string): boolean {
    const key = literalName(name);
    const text = literalName(excerpt);
    if (!key) return false;
    let at = text.indexOf(key);
    while (at !== -1) {
        if (!/[\p{L}\p{N}]/u.test(text[at - 1] ?? "") && !/[\p{L}\p{N}]/u.test(text[at + key.length] ?? "")) return true;
        at = text.indexOf(key, at + key.length);
    }
    return false;
}

function wikiQuote(
    identity: EvidenceIdentity,
    page: WikiPageObservation,
    section: WikiSection,
    excerpt: string,
    purpose: string,
    evidenceRole: ProviderEvidenceRecord["evidenceRole"],
): ProviderEvidenceRecord {
    return {
        evidenceId: `check:warframe_wiki:${purpose}:${identity.canonicalId}`,
        provider: "warframe_wiki", displayLabel: `Warframe Wiki (${page.resolvedTitle})`,
        url: page.url, finalUrl: page.url, permanentUrl: page.permanentUrl!,
        revision: `revid:${page.revid}`, retrievedAtUtc: page.retrievedAtUtc, contentSha256: page.sha256,
        section: section.heading, locator: section.locator, exactEntityMatched: true,
        matchedEntityName: identity.displayName, excerpt, evidenceRole,
        queryTerms: [identity.displayName, page.resolvedTitle], upstreamLineage: { originFamily: "wiki_community" },
        limitations: [],
    };
}

function validWikiPage(page: WikiPageObservation | null | undefined): page is WikiPageObservation {
    return Boolean(page && !page.missing && page.permanentUrl && page.revid && page.sha256
        && !page.isExternalOrInterwikiRedirect && !BANNED_OVERVIEW_URL_RE.test(page.url));
}

interface PublicExportQuoteIndex {
    dictEn: Readonly<Record<string, string>>;
    snapshotUnixSeconds: number;
    row(entry: PublicExportCatalogEntry): string | null;
    record(identity: EvidenceIdentity, entry: PublicExportCatalogEntry, excerpt: string): ProviderEvidenceRecord;
}

function publicExportQuoteIndex(
    peDir: string, commit: string, dictEn: Readonly<Record<string, string>>, reviewedAtUtc: string,
): PublicExportQuoteIndex {
    const files = new Map<string, { text: string; sha256: string }>();
    const load = (name: string) => {
        let file = files.get(name);
        if (!file) {
            const bytes = fs.readFileSync(path.join(peDir, name));
            file = { text: bytes.toString("utf8").replace(/\r\n/g, "\n"), sha256: sha256SourceText(bytes) };
            files.set(name, file);
        }
        return file;
    };
    const url = (file: string) => `https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/${commit}/${file}`;
    return {
        dictEn,
        snapshotUnixSeconds: Date.parse(reviewedAtUtc) / 1000,
        row(entry) {
            const { text } = load(entry.file);
            const key = JSON.stringify(entry.path);
            // The exporter indents keyed objects by four spaces (eight for grouped Codex and enemy rows).
            const indent = entry.file === "ExportCodex.json" || entry.file === "ExportEnemies.json" ? "        " : "    ";
            const start = text.indexOf(`\n${indent}${key}: {`);
            if (start < 0) return null;
            const end = text.indexOf(`\n${indent}}`, start + indent.length + key.length + 4);
            return end < 0 ? null : text.slice(start + indent.length + 1, end + indent.length + 2);
        },
        record(identity, entry, excerpt) {
            const pinned = url(entry.file);
            return {
                evidenceId: `check:public_export:release:${identity.canonicalId}`, provider: "public_export",
                displayLabel: "DE Public Export Plus", url: pinned, finalUrl: pinned, permanentUrl: pinned,
                revision: `commit:${commit}`, retrievedAtUtc: reviewedAtUtc, contentSha256: load(entry.file).sha256,
                section: entry.file, locator: `${entry.file}#${entry.path}`, exactEntityMatched: true,
                matchedEntityName: identity.displayName, excerpt, evidenceRole: "supports_release",
                queryTerms: [identity.displayName, entry.path], upstreamLineage: { originFamily: "de_public_export_primary" },
                limitations: [`English export strings are from ${url("dict.en.json")} when not inlined.`],
            };
        },
    };
}

const CHALLENGE_PATH_PREFIX = "/Lotus/Types/Challenges/";

type ExactChallengeReleaseRecord = ProviderEvidenceRecord & {
    matchedEntityName: string;
    contentSha256: string;
    evidenceRole: "supports_release" | "historical_only";
};

interface PinnedChallengeReleaseSource extends Pick<ExactChallengeReleaseRecord,
    "provider" | "displayLabel" | "url" | "revision" | "retrievedAtUtc" | "contentSha256" | "section" | "evidenceRole"> {
    rows: readonly {
        name: string;
        objective: string;
        key?: string;
        context?: string;
        verbatimExcerpt?: string;
    }[];
}

// Retained primary rows, with the digest and retrieval time of the original response.
// Steam's English app 230410 schema and global unlocks are joined by internal_key
// in the same response. Only published, non-archived rows with observed unlocks are retained.
const CHALLENGE_RELEASE_SOURCES: readonly PinnedChallengeReleaseSource[] = [
    {
        provider: "corroborating", displayLabel: "Steam Community: Warframe Achievements",
        url: "https://steamcommunity.com/achievements/230410?l=english", revision: "steam-schema:230410:33:3356797492",
        retrievedAtUtc: "2026-12-25T04:03:43.702Z", contentSha256: "3376fee365e872a8fffe7466482d25fcc21be2d4aa9b5d5b9182346ea95c4958",
        section: "Published achievements", evidenceRole: "supports_release",
        rows: [
            { key: "ACHIEVEMENT_21", name: "Weaponsmith", objective: "Build an item in the Foundry.", context: "archived: false; global unlocks: 49.2%" },
            { key: "ACHIEVEMENT_136", name: "Dark Sectors", objective: "Complete 5 Dark Sector missions", context: "archived: false; global unlocks: 17.0%" },
            { key: "ACHIEVEMENT_178", name: "Bounty Hunter", objective: "Complete 6 Bounties within 60 minutes while in Orb Vallis", context: "archived: false; global unlocks: 2.1%" },
            { key: "ACHIEVEMENT_181", name: "Money Can't Buy Happiness", objective: "Reach top standing with Solaris United", context: "archived: false; global unlocks: 5.0%" },
        ],
    },
    {
        provider: "de_patch_notes", displayLabel: "Digital Extremes: Fortuna: Update 24.0",
        url: "https://www.warframe.com/en/patch-notes/pc/24-0-0", revision: "de_patch_note:24-0-0",
        retrievedAtUtc: "2026-12-25T04:03:43.685Z", contentSha256: "17c5bc05e7f574af6ae87be83456ed210d82b766b0db6891305db36f1a6ac1c4",
        section: "NEW CHALLENGES", evidenceRole: "historical_only",
        rows: [
            { name: "Bounty Hunter", objective: "Complete 6 Bounties within 60 minutes while in Orb Vallis." },
            { name: "Money Can't Buy Happiness", objective: "Reach top standing with Solaris United." },
        ],
    },
    {
        provider: "de_patch_notes", displayLabel: "Digital Extremes: Heart of Deimos: Update 29",
        url: "https://www.warframe.com/en/patch-notes/pc/29-0-0", revision: "de_patch_note:29-0-0",
        retrievedAtUtc: "2026-12-25T04:03:43.471Z", contentSha256: "427859ddf1c7395a2a983bd0d9b8909bb74c61835c710e866b2d8e3618f2fb0c",
        section: "Added new Deimos Challenges:", evidenceRole: "historical_only",
        rows: [{ name: "Kill It With Fire", objective: "Burn 100 Infested pods." }],
    },
    {
        provider: "de_patch_notes", displayLabel: "Digital Extremes: Update 38.5: Techrot Encore",
        url: "https://www.warframe.com/en/patch-notes/pc/38-5-0", revision: "de_patch_note:38-5-0",
        retrievedAtUtc: "2026-12-25T04:05:01.153Z", contentSha256: "5d9e2cc447cd764f571776220372f8ac7d539693e2782372fd8a30f5807b7fb7",
        section: "Fixes", evidenceRole: "historical_only",
        rows: [{
            name: "Chains of Harrow", objective: "Complete Quest: Chains of Harrow",
            verbatimExcerpt: "Fixed the Chains of Harrow Steam Achievement not being awarded upon Quest completion.",
        }],
    },
    {
        provider: "de_official", displayLabel: "Digital Extremes: Achievement Contest Winners",
        url: "https://www.warframe.com/en/news/achievement-contest-winners", revision: "de_news:achievement-contest-winners",
        retrievedAtUtc: "2026-12-25T04:03:43.462Z", contentSha256: "8fd2798b07162d0a59960e0b99fe1db4120a0a4b975bf48736ce98486ab42b3f",
        section: "Achievement Contest Winners", evidenceRole: "historical_only",
        rows: [{
            name: "Dedication to the Cause", objective: "Reach the highest rank of any Syndicate.",
            context: "These Achievements are now in game -- and won't be retroactively unlocked -- so log in and get them now!",
        }],
    },
];

function challengeObjectiveKey(name: string, objective: string, fromChecklist = false): string {
    const title = literalName(name).replaceAll("’", "'").replace(/^weapon smith$/, "weaponsmith");
    const quest = objective.trim().match(/^Complete (?:the )?\[\[([^|\]]+)(?:\|[^\]]+)?\]\] quest\.?$/i);
    const text = quest ? `Complete Quest: ${quest[1]}` : objective.replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, "$1");
    let goal = literalName(text).replaceAll("’", "'").replace(/\.$/, "").replace(/\bfocus skill tree\b/, "focus tree");
    if (fromChecklist) {
        goal = goal.replace(/\bmetres\b/g, "meters").replace(/\b(\d+)s\b/g, "$1 seconds")
            .replace(/\bcorpus crewmen helmets\b/, "corpus crewman helmets");
        // The parenthesis names the same region's boss; it is not part of
        // the condition. Keep revised boss-node objectives separate.
        if (title.startsWith("saviour of ")) {
            goal = goal.replace(/^kill the boss(?:es)? (?:of|in) the (\w+) region(?: \([^)]+\))?,? and get to extraction$/,
                "kill the boss in the $1 region and get to extraction");
        }
    }
    return JSON.stringify([title, goal]);
}

function loadExactAchievementReleaseEvidence(
    repoRoot: string,
    index: PrimaryCorpusIndex,
    corpus: OnlineAcquisitionCorpus,
): Map<string, ExactChallengeReleaseRecord[]> {
    const dictionary = index.dictEn;
    const byGamePath = new Map<string, ExactChallengeReleaseRecord[]>();
    const exportPath = path.join(repoRoot, "external/browse-wf/challenges.json");
    if (!fs.existsSync(exportPath)) return byGamePath;

    const exportRows = readJson<Record<string, {
        uniqueName: string; name?: string; description?: string; hidden?: boolean; requiredCount?: number; progressIndicatorFreq?: number;
    }>>(exportPath);
    type ChallengeIdentity = { gamePath: string; name: string };
    const gamePathByObjective = new Map<string, ChallengeIdentity | null>();
    const checklistMatches = new Map<string, ChallengeIdentity | null>();
    const localize = (value: string | undefined) => value?.startsWith("/") ? dictionary[value] : value;
    for (const [shortName, row] of Object.entries(exportRows)) {
        // Account achievements are distinct from dated Nightwave rotations and other nested challenges.
        if (row.hidden || shortName.includes("/") || row.uniqueName !== `${CHALLENGE_PATH_PREFIX}${shortName}`) continue;
        const name = localize(row.name);
        const objective = localize(row.description);
        if (!name?.trim() || !objective?.trim()) continue;
        const identity = { gamePath: row.uniqueName, name };
        const key = challengeObjectiveKey(name, objective);
        gamePathByObjective.set(key, gamePathByObjective.has(key) ? null : identity);
        // Both Mercenary entries share localization text; the 100,000-credit
        // legacy tracker cannot be proved by the five-invasion checklist row.
        if ((shortName === "Mercenary" || shortName === "Mercenary2") && row.requiredCount !== 5
            && literalName(objective) === "earn battle pay from 5 unique invasions.") continue;
        const checklistKey = challengeObjectiveKey(name, objective, true);
        checklistMatches.set(checklistKey, checklistMatches.has(checklistKey) ? null : identity);
    }

    const steamSnapshotPath = path.join(repoRoot, "scripts/data/acquisition-overhaul/steam-achievements-230410.v1.json");
    const steamSnapshot = fs.existsSync(steamSnapshotPath)
        ? readJson<{ schemaVersion: number; source: PinnedChallengeReleaseSource }>(steamSnapshotPath)
        : null;
    if (steamSnapshot && steamSnapshot.schemaVersion !== 1) throw new Error("Unsupported pinned Steam achievement snapshot schema.");
    // Avoid duplicating Steam rows when the full pinned Steam achievements snapshot is present.
    const releaseSources = steamSnapshot
        ? [...CHALLENGE_RELEASE_SOURCES.filter((s) => !s.revision.startsWith("steam-schema:")), steamSnapshot.source]
        : CHALLENGE_RELEASE_SOURCES;
    for (const { rows, ...source } of releaseSources) {
        for (const row of rows) {
            const match = gamePathByObjective.get(challengeObjectiveKey(row.name, row.objective));
            if (!match) continue;
            const { gamePath } = match;
            const record: ExactChallengeReleaseRecord = {
                ...source,
                evidenceId: `check:challenge-release:${source.revision}:challenge:${gamePath}`,
                finalUrl: source.url, permanentUrl: source.url,
                locator: `${source.section}#${row.key ?? row.name}`,
                exactEntityMatched: true, matchedEntityName: row.name,
                excerpt: row.verbatimExcerpt ?? `${source.section} | ${row.name}: ${row.objective}${row.context ? ` | ${row.context}` : ""}`,
                queryTerms: [row.name, gamePath],
                upstreamLineage: { originFamily: source.provider === "corroborating" ? "steam_achievement_service" : "de_official_primary" },
                limitations: source.evidenceRole === "historical_only"
                    ? ["This publication establishes prior distribution, not current availability."]
                    : ["This Steam snapshot records published achievements and prior unlocks; it does not establish a first release date or availability outside Steam."],
                httpStatus: 200,
            };
            const records = byGamePath.get(gamePath);
            if (records) records.push(record);
            else byGamePath.set(gamePath, [record]);
        }
    }
    const page = corpus.getPageObservation("warframe_wiki", "Challenges");
    const bossNodeRule = "Boss achievements are now unlocked by completing the appropriate node, rather than being tied to the enemy.";
    const bossNodePatch = index.externalPatchlogs.find((patch) => patch.name === "Update 13: Dark Sectors"
        && /^https:\/\/forums\.warframe\.com\/topic\//.test(patch.url)
        && patch.text.split("\n").some((line) => line.trim() === bossNodeRule));
    if (validWikiPage(page) && page.resolvedTitle === "Challenges") {
        const section = page.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
        const checklist = section?.wikitext.match(/^\{\|[^\n]*data-tableid="Challenge Checklist"[^\n]*\n([\s\S]*?)^\|\}/m)?.[1];
        if (section && checklist) for (const row of checklist.split(/^\|-.*$/m)) {
            const cells = row.trim().split(/\n\|\s*\n?/).map((cell) => cell.trim());
            if (cells.length !== 3 || !cells[0]!.startsWith("|[[File:")) continue;
            const [,, objective] = cells;
            const title = cells[1]!;
            let match = checklistMatches.get(challengeObjectiveKey(title, objective!, true));
            let verifiedNodeCompletion = false;
            if (!match && index.externalPatchlogsSource && bossNodePatch) {
                // The Wiki describes the encounter. Bind the revised objective
                // only for the same region and the publisher's node-completion rule.
                const region = /^Saviour of (Europa|Phobos)$/.exec(title)?.[1];
                if (region && /^Kill the boss(?:es)? of the \[\[(Europa|Phobos)\]\] region \([^)]+\) and get to extraction\.$/.exec(objective!)?.[1] === region) {
                    match = checklistMatches.get(challengeObjectiveKey(title, `Complete the boss node in the ${region} region.`, true));
                    verifiedNodeCompletion = Boolean(match);
                }
            }
            if (!match || !mentionsQuoteName(row, match.name)) continue;
            const { gamePath, name } = match;
            const record = wikiQuote({ canonicalId: `challenge:${gamePath}`, displayName: name, gamePath }, page, section,
                row.trim(), "achievement", "supports_release");
            const wikiRecord: ExactChallengeReleaseRecord = { ...record, matchedEntityName: name, contentSha256: page.sha256,
                locator: `${section.locator}/Challenge Checklist/${cells[1]}`, evidenceRole: "supports_release",
                limitations: verifiedNodeCompletion
                    ? [`${bossNodePatch!.url} (${bossNodePatch!.name}, patchlogs SHA-256 ${index.externalPatchlogsSource!.sha256}): ${bossNodeRule}`]
                    : ["The current in-game challenge checklist documents this objective, not availability on any specific third-party platform."] };
            const existing = byGamePath.get(gamePath);
            if (existing) existing.push(wikiRecord);
            else byGamePath.set(gamePath, [wikiRecord]);
        }
    }
    // Require the preserved publisher text for a correction or a replay award.
    // Checking the localized objective keeps same-title quests and Acts out.
    for (const [leaf, name, objective, update, statement, limitation] of [
        ["MoaMoneyMoaProblems", "Moa Money, Moa Problems", "Configure a Moa companion.",
            "Fortuna: Hotfix 24.1.2 + 24.1.2.1", /^Changed Moa Money, Moa Problems challenge to read “Configure” to stay consistent with Legs’ prompt\.$/m,
            "The publisher updated this in-game challenge; the full objective is from the matching English Public Export localization."],
        ["FromOnHigh", "From on High", "Kill 100 grounded enemies while soaring above the Plains of Eidolon, Orb Vallis, or Cambion Drift on your K-Drive or Archwing.",
            "Nights of Naberus: Update 30.8.0", /^Updated ‘From On High’ Challenge description to include Orb Vallis and the Cambion Drift\.$/m,
            "The publisher updated the supported locations of this in-game challenge; the full objective is from the matching English Public Export localization."],
        ["ChainsOfHarrow", "Chains of Harrow", "Complete Quest: Chains of Harrow", "Update 38.5: Techrot Encore",
            /^Fixed the Chains of Harrow Steam Achievement not being awarded upon Quest completion\.\r?\nWe’ll have a retroactive fix to award this achievement later, but you can replay the Quest if you wish to earn it back immediately!$/m,
            "The retained note explicitly confirms the award on quest replay; the retroactive fix and availability outside Steam are not asserted."],
    ] as const) {
        const match = gamePathByObjective.get(challengeObjectiveKey(name, objective));
        if (!match || match.gamePath !== `${CHALLENGE_PATH_PREFIX}${leaf}`) continue;
        const patch = index.externalPatchlogs.find(({ name }) => name === update);
        const excerpt = patch && statement.exec(patch.text)?.[0];
        if (!patch || !excerpt) continue;
        const record = externalPatchQuote({ canonicalId: `challenge:${match.gamePath}`, displayName: match.name, gamePath: match.gamePath },
            index, patch, excerpt, "achievement_objective_update", "supports_release");
        if (!record?.contentSha256) continue;
        const records = byGamePath.get(match.gamePath);
        const exact: ExactChallengeReleaseRecord = { ...record, matchedEntityName: name, contentSha256: record.contentSha256, evidenceRole: "supports_release",
            limitations: [limitation] };
        if (records) records.push(exact);
        else byGamePath.set(match.gamePath, [exact]);
    }
    // The publisher's historical note names the exact challenge. Only a
    // matching, non-archived Steam objective with observed unlocks establishes
    // that the publication is still current; the cited excerpt is the pinned
    // Wiki's retained wording, not an unrelated quest or Nightwave Act.
    for (const [leaf, name, objective, steamObjective, title, pattern] of [
        ["SharpShooter", "Sharp Shooter", "Kill an enemy from over 100 meters away across the Plains of Eidolon.",
            "Kill an enemy from over 100 metres away across the Plains of Eidolon.", "Update 22",
            /^\*Fixed the Sharp Shooter Achievement reading ‘100 meters’ but not actually functioning properly \(it was triggering at 10 vs 100\)\.$/],
        ["TheSacrifice", "The Sacrifice", "Complete Quest: The Sacrifice", 'Complete "The Sacrifice" quest.', "Update 23",
            /^\*Added a new Challenge for completing THE SACRIFICE quest!$/],
    ] as const) {
        const match = gamePathByObjective.get(challengeObjectiveKey(name, objective));
        if (match?.gamePath !== `${CHALLENGE_PATH_PREFIX}${leaf}`) continue;
        const patch = corpus.getPageObservation("warframe_wiki", title);
        if (!validWikiPage(patch) || !patch.sha256 || patch.resolvedTitle !== title) continue;
        const section = patch.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
        const line = section?.wikitext.split("\n").find((text) => pattern.test(text.trim()));
        if (!section || !line) continue;
        const published = steamSnapshot?.source.rows.some((row) => literalName(row.name) === literalName(name)
            && row.objective === steamObjective && /archived: false; global unlocks: [\d.]+%$/.test(row.context ?? "")
            && Number.parseFloat(row.context!.split("global unlocks: ")[1]!) > 0);
        const evidenceRole = published ? "supports_release" : "historical_only";
        const record = wikiQuote({ canonicalId: `challenge:${match.gamePath}`, displayName: match.name, gamePath: match.gamePath },
            patch, section, line.trim(), "achievement_patch_history", evidenceRole);
        const exact: ExactChallengeReleaseRecord = { ...record, matchedEntityName: match.name,
            contentSha256: patch.sha256, evidenceRole, limitations: [published
                ? "The pinned achievement snapshot documents unlocks for the same objective on Steam. Availability on other platforms is not established."
                : "The pinned patch documents prior release; current platform availability was not established."] };
        const records = byGamePath.get(match.gamePath);
        if (records) records.push(exact);
        else byGamePath.set(match.gamePath, [exact]);
    }
    // Update 15 identifies the original Mercenary by its disabled progress
    // counter. The five-invasion tracker has the same localized title but is
    // not the 100,000-credit challenge fixed by that note.
    const legacy = exportRows.Mercenary;
    const replacement = exportRows.Mercenary2;
    if (legacy?.uniqueName === `${CHALLENGE_PATH_PREFIX}Mercenary` && !legacy.hidden
        && localize(legacy.name) === "Mercenary" && legacy.requiredCount === 100_000 && legacy.progressIndicatorFreq === 0
        && replacement?.uniqueName === `${CHALLENGE_PATH_PREFIX}Mercenary2`
        && replacement.requiredCount === 5 && replacement.progressIndicatorFreq !== 0) {
        const patch = corpus.getPageObservation("warframe_wiki", "Update 15");
        const lead = patch?.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
        const excerpt = lead?.wikitext.split("\n").find((line) => line === "*Fixed several broken Achievements: Dark Sectors, Mercenary, Shield Saver, and Martial Prowess challenges and any other challenge configured to not show incremental progress never could be unlocked.");
        if (validWikiPage(patch) && patch.sha256 && patch.resolvedTitle === "Update 15" && lead && excerpt) {
            const gamePath = legacy.uniqueName;
            const record = wikiQuote({ canonicalId: `challenge:${gamePath}`, gamePath, displayName: "Mercenary" }, patch, lead,
                excerpt, "legacy_achievement", "historical_only");
            byGamePath.set(gamePath, [{ ...record, contentSha256: patch.sha256, matchedEntityName: "Mercenary", evidenceRole: "historical_only",
                limitations: ["The export's original 100,000-count challenge disables incremental progress. This patch confirms the original achievement could be unlocked after the fix, not its present availability or the later five-invasion objective."] }]);
        }
    }
    return byGamePath;
}

interface PrimaryCorpusIndex {
    publicExportCommitSha: string;
    wfItemsCommitSha: string;
    wfItemsRetrievedAtUtc: string;
    dictEn: Record<string, string>;
    peByPath: Map<string, PublicExportCatalogEntry>;
    peModSetMembers: Map<string, PublicExportCatalogEntry[]>;
    peLocalizedNameCounts: Map<string, number>;
    peQuestChains: Map<string, PublicExportCatalogEntry[]>;
    peQuestGrants: Map<string, Array<{ quest: PublicExportCatalogEntry; stageIndex: number }>>;
    peQuestStageAwards: Map<string, { quest: PublicExportCatalogEntry; key: PublicExportCatalogEntry }>;
    peScans: Map<string, { entry: PublicExportCatalogEntry; group: "Enemy" | "Object"; agent?: PublicExportCatalogEntry }>;
    peScanNameCounts: Map<string, number>;
    peRegions: PublicExportCatalogEntry[];
    peSyndicates: Map<string, PublicExportCatalogEntry>;
    peSyndByPath: Map<string, PublicExportSyndicateFavourEntry[]>;
    peRecipesByResult: Map<string, PublicExportCatalogEntry[]>;
    peSentinelByWeaponPath: Map<string, { sentinelPath: string; sentinelName: string }>;
    peRegionRewardsByPath: Map<string, PublicExportRegionRewardEntry[]>;
    peRegionsByNameNorm: Map<string, PublicExportRegionRewardEntry>;
    wfByPath: Map<string, WfItemsRecord>;
    wfRelicsByPath: Map<string, WfItemsRecord>;
    wfFileDigests: Map<string, string>;
    deByItemNorm: Map<string, DeOfficialDropRowObservation[]>;
    deRelicRowsByHeader: Map<string, DeOfficialDropRowObservation[]>;
    dePatchNotes: DeOfficialPatchNoteObservation[];
    externalPatchlogs: ExternalPatchlogEntry[];
    externalPatchlogsSource: { sha256: string; retrievedAtUtc: string } | null;
    baroByName: Map<string, { name: string; ducats: number | null; credits: number | null }>;
    vendorByItemName: Map<string, WikiVendorOfferingEntry[]>;
    researchByName: Map<string, { name: string; lab: string; credits: number | null }>;
    blueprintsByName: Map<string, { name: string; bpCost: number | null; credits: number | null; marketCost: number | null }>;
    voidRelicByBaseName: Map<string, { vaulted: boolean; dropsText: string }>;
    tennogenByName: Map<string, { name: string; artists: string[] }>;
    guaranteedByItemName: Map<string, Array<{ sourceName: string; summary: string }>>;
    circuitByName: Map<string, { name: string; week: number; kind: "steel_path" | "normal"; warframe?: string }>;
    grandmotherDecoIds: Set<string>;
    wikiPages: Map<string, WikiPageObservation>;
    wikiSubpages: Map<string, WikiPageObservation[]>;
    normalCircuitWeekByWarframe: Map<string, { week: number; rowText: string }>;
    deModRows: WeakMap<DeOfficialDropRowObservation, OfficialRow>;
    deModRowsBySource: Map<string, DeOfficialDropRowObservation[]>;
    deCategoricalBySource: Map<string, PrintedCategoricalPool[]>;
    deKeyParentsById: Map<string, DeKeyParent>;
    deRegionalRolls: Map<string, DeOfficialDropRowObservation[]>;
    wikiModsRawByIdentity: Map<string, { name: string; rarity: string; locator: string; permanentUrl: string }>;
    ironWakeSupplement: VerifiedIronWakeSupplement | null;
    ironWakeSupplementError: string | null;
}

type PrintedCategoricalPool = typeof readCompleteOfficialCategoricalPools extends
    (rows: readonly DeOfficialDropRowObservation[]) => Generator<infer Pool> ? Pool : never;

type DeKeyParent = {
    _id: string;
    keyName: string;
    rewards: Partial<Record<string, readonly { itemName: string; chance: number }[]>>;
};

interface VerifiedIronWakeWikiExcerpt {
    title: string;
    section: string;
    revid: number;
    url: string;
    permanentUrl: string;
    pageSha256: string | null;
    excerptSha256: string;
    excerpt: string;
}

interface VerifiedIronWakeSupplement {
    fileSha256: string;
    details: VerifiedIronWakeWikiExcerpt;
    notes: VerifiedIronWakeWikiExcerpt;
    ironWakeLead: VerifiedIronWakeWikiExcerpt;
    hotfix3401: {
        slug: string;
        title: string;
        publishedDate: string;
        section: string;
        url: string;
        excerptSha256: string;
        excerpt: string;
    };
}

function loadVerifiedIronWakeSupplement(
    repoRoot: string,
    corpus: OnlineAcquisitionCorpus,
): { supplement: VerifiedIronWakeSupplement | null; error: string | null } {
    const filePath = path.join(repoRoot, "scripts/data/wiki-iron-wake-flawed-mods.v1.json");
    if (!fs.existsSync(filePath)) {
        return { supplement: null, error: null };
    }
    try {
        const rawBytes = fs.readFileSync(filePath);
        const fileSha256 = sha256SourceText(rawBytes);
        const parsed = JSON.parse(rawBytes.toString("utf8")) as {
            schemaVersion?: unknown;
            sources?: Record<string, Record<string, unknown>>;
        };
        if (parsed?.schemaVersion !== 1 || !parsed.sources || typeof parsed.sources !== "object") {
            return { supplement: null, error: "wiki-iron-wake-flawed-mods.v1.json has invalid schemaVersion or missing sources." };
        }
        const checkExcerpt = (label: string, src: Record<string, unknown> | undefined): string => {
            const excerpt = typeof src?.excerpt === "string" ? src.excerpt : "";
            const expectedSha = typeof src?.excerptSha256 === "string" ? src.excerptSha256.toLowerCase() : "";
            if (!excerpt.trim() || !/^[0-9a-f]{64}$/.test(expectedSha)) {
                throw new Error(`Supplement source "${label}" is missing verbatim excerpt or valid excerptSha256.`);
            }
            const actualSha = sha256Buffer(excerpt);
            if (actualSha !== expectedSha) {
                throw new Error(`Supplement source "${label}" excerptSha256 mismatch (expected ${expectedSha}, got ${actualSha}).`);
            }
            return excerpt;
        };
        const parseWikiSrc = (label: string, expectedTitle: string): VerifiedIronWakeWikiExcerpt => {
            const src = parsed.sources![label];
            const excerpt = checkExcerpt(label, src);
            const revid = typeof src?.revid === "number" && Number.isInteger(src.revid) && src.revid > 0 ? src.revid : null;
            const url = `https://wiki.warframe.com/w/${expectedTitle.replaceAll(" ", "_")}`;
            const permanentUrl = `${url}?oldid=${revid}`;
            if (src?.provider !== "warframe_wiki" || src.title !== expectedTitle || !revid
                || src.url !== url || src.permanentUrl !== permanentUrl) {
                throw new Error(`Supplement source "${label}" lacks pinned warframe_wiki revid/permanentUrl.`);
            }
            const pageSha256 = typeof src?.pageSha256 === "string" && /^[0-9a-f]{64}$/i.test(src.pageSha256)
                ? src.pageSha256.toLowerCase()
                : null;
            const corpusPage = corpus.getPageObservation("warframe_wiki", expectedTitle);
            if (corpusPage && !corpusPage.missing) {
                if (corpusPage.revid !== null && corpusPage.revid !== revid) {
                    throw new Error(
                        `Supplement "${label}" revid (${revid}) disagrees with pinned corpus "${expectedTitle}" revid (${corpusPage.revid}).`,
                    );
                }
                if (pageSha256 && corpusPage.sha256 && corpusPage.sha256.toLowerCase() !== pageSha256) {
                    throw new Error(
                        `Supplement "${label}" pageSha256 (${pageSha256}) disagrees with pinned corpus "${expectedTitle}" sha256 (${corpusPage.sha256}).`,
                    );
                }
            }
            return {
                title: typeof src?.title === "string" ? src.title : expectedTitle,
                section: typeof src?.section === "string" ? src.section : "Details",
                revid,
                url,
                permanentUrl,
                pageSha256,
                excerptSha256: String(src!.excerptSha256).toLowerCase(),
                excerpt,
            };
        };

        const details = parseWikiSrc("wikiFlawedModsDetails", "Flawed Mods");
        const notes = parseWikiSrc("wikiFlawedModsNotes", "Flawed Mods");
        const ironWakeLead = parseWikiSrc("wikiIronWakeLead", "Iron Wake");
        const hfSrc = parsed.sources.dePatchNotesHotfix3401;
        const hfExcerpt = checkExcerpt("dePatchNotesHotfix3401", hfSrc);
        const hfUrl = typeof hfSrc?.url === "string" ? hfSrc.url : "";
        const hfSlug = typeof hfSrc?.slug === "string" ? hfSrc.slug.trim() : "";
        if (hfSrc?.provider !== "de_official" || hfSlug !== "34-0-1" || hfUrl !== "https://www.warframe.com/en/patch-notes/pc/34-0-1") {
            throw new Error("Supplement dePatchNotesHotfix3401 lacks valid official DE URL/slug.");
        }

        return {
            supplement: {
                fileSha256,
                details,
                notes,
                ironWakeLead,
                hotfix3401: {
                    slug: hfSlug,
                    title: typeof hfSrc?.title === "string" ? hfSrc.title : "Hotfix 34.0.1",
                    publishedDate: typeof hfSrc?.publishedDate === "string" ? hfSrc.publishedDate : "2023-10-18",
                    section: typeof hfSrc?.section === "string" ? hfSrc.section : "Fixes",
                    url: hfUrl,
                    excerptSha256: String(hfSrc!.excerptSha256).toLowerCase(),
                    excerpt: hfExcerpt,
                },
            },
            error: null,
        };
    } catch (err) {
        return {
            supplement: null,
            error: err instanceof Error ? err.message : String(err),
        };
    }
}

function buildPrimaryCorpusIndex(
    repoRoot: string,
    corpus: OnlineAcquisitionCorpus,
    publicExportCommitSha: string,
): PrimaryCorpusIndex {
    const peDir = path.join(repoRoot, "external/warframe-public-export-plus/raw");
    const dictEn = fs.existsSync(path.join(peDir, "dict.en.json"))
        ? readJson<Record<string, string>>(path.join(peDir, "dict.en.json"))
        : {};

    const resolveDict = (key: unknown): string =>
        typeof key === "string" ? (dictEn[key] ?? key).trim() : "";

    const peByPath = new Map<string, PublicExportCatalogEntry>();
    const peModSetMembers: PrimaryCorpusIndex["peModSetMembers"] = new Map();
    const peLocalizedNameCounts = new Map<string, number>();
    const peQuestChains: PrimaryCorpusIndex["peQuestChains"] = new Map();
    const peQuestGrants: PrimaryCorpusIndex["peQuestGrants"] = new Map();
    const peQuestStageAwards: PrimaryCorpusIndex["peQuestStageAwards"] = new Map();
    const peScans: PrimaryCorpusIndex["peScans"] = new Map();
    const peScanNameCounts: PrimaryCorpusIndex["peScanNameCounts"] = new Map();
    const peRegions: PrimaryCorpusIndex["peRegions"] = [];
    const peSyndicates: PrimaryCorpusIndex["peSyndicates"] = new Map();
    const peRecipesByResult = new Map<string, PublicExportCatalogEntry[]>();
    const entryOf = (file: string, key: string, rec: Record<string, unknown>): PublicExportCatalogEntry => ({
        file, path: key, localizedName: resolveDict(rec.name), localizedDescription: resolveDict(rec.description), rec,
    });
    const addScan = (entry: PublicExportCatalogEntry, group: "Enemy" | "Object") => {
        const name = `${group}:${literalName(entry.localizedName)}`;
        peScanNameCounts.set(name, (peScanNameCounts.get(name) ?? 0) + 1);
        peScans.set(entry.path, { entry, group });
    };
    const peSentinelByWeaponPath = new Map<string, { sentinelPath: string; sentinelName: string }>();
    const peFiles = [
        "ExportWarframes.json",
        "ExportWeapons.json",
        "ExportSentinels.json",
        "ExportCustoms.json",
        "ExportFlavour.json",
        "ExportResources.json",
        "ExportGear.json",
        "ExportKeys.json",
        "ExportBoosterPacks.json",
        "ExportRecipes.json",
        "ExportUpgrades.json",
        "ExportArcanes.json",
        "ExportAvionics.json",
        "ExportAbilities.json",
        "ExportCodex.json",
        "ExportAnimals.json",
        "ExportDrones.json",
        "ExportRailjackWeapons.json",
        "ExportBoosters.json",
        "ExportRelicArcane.json",
    ];
    for (const fn of peFiles) {
        const p = path.join(peDir, fn);
        if (!fs.existsSync(p)) continue;
        const obj = readJson<Record<string, unknown>>(p);
        if (fn === "ExportCodex.json" && obj.objects && typeof obj.objects === "object") {
            for (const [key, row] of Object.entries(obj.objects)) {
                if (row && typeof row === "object") addScan(entryOf(fn, key, row as Record<string, unknown>), "Object");
            }
        }
        const records = fn === "ExportCodex.json"
            ? Object.values(obj).flatMap((group) => group && typeof group === "object" ? Object.entries(group) : [])
            : Object.entries(obj);
        for (const [k, v] of records) {
            if (!v || typeof v !== "object") continue;
            const rec = v as Record<string, unknown>;
            // ExportCodex objects carry secret: boolean; loreFragments/songs/fighterFrames omit secret and have reqScans > 0.
            // Never admit secret === true entries as public release evidence.
            if (fn === "ExportCodex.json" && !(rec.secret !== true && typeof rec.reqScans === "number" && rec.reqScans > 0)) continue;
            const entry = entryOf(fn, k, rec);
            peByPath.set(k, entry);
            if (entry.localizedName) {
                const nameKey = literalName(entry.localizedName);
                peLocalizedNameCounts.set(nameKey, (peLocalizedNameCounts.get(nameKey) ?? 0) + 1);
            }
            if (fn === "ExportUpgrades.json" && typeof rec.modSet === "string") {
                const members = peModSetMembers.get(rec.modSet);
                if (members) members.push(entry);
                else peModSetMembers.set(rec.modSet, [entry]);
            }
            if (fn === "ExportKeys.json" && Array.isArray(rec.chainStages) && rec.chainStages.length > 0 && entry.localizedName) {
                const key = literalName(entry.localizedName);
                const quests = peQuestChains.get(key);
                if (quests) quests.push(entry);
                else peQuestChains.set(key, [entry]);
                if (isVisibleExportRow(entry)) for (const [stageIndex, stage] of rec.chainStages.entries()) {
                    const items = new Set([
                        ...(stage.itemsToGiveWhenTriggered ?? []),
                        ...(stage.messageToSendWhenTriggered?.attachments ?? []),
                        ...(stage.messageToSendWhenTriggered?.countedAttachments ?? []).flatMap(
                            (payout: { ItemType?: unknown; ItemCount?: number }) => (payout.ItemCount ?? 0) > 0 ? [payout.ItemType] : [],
                        ),
                    ]);
                    for (const item of items) {
                        if (typeof item !== "string" || !item.startsWith("/Lotus/")) continue;
                        const grant = { quest: entry, stageIndex };
                        const grants = peQuestGrants.get(item);
                        if (grants) grants.push(grant);
                        else peQuestGrants.set(item, [grant]);
                    }
                }
            }
            if (fn === "ExportRecipes.json" && typeof rec.resultType === "string") {
                const list = peRecipesByResult.get(rec.resultType) ?? [];
                list.push(entry);
                peRecipesByResult.set(rec.resultType, list);
            }
            if (fn === "ExportSentinels.json" && typeof rec.defaultWeapon === "string") {
                peSentinelByWeaponPath.set(rec.defaultWeapon, {
                    sentinelPath: k,
                    sentinelName: entry.localizedName || k,
                });
            }
        }
    }

    for (const quests of peQuestChains.values()) for (const quest of quests) {
        if (!isVisibleExportRow(quest) || !Array.isArray(quest.rec.chainStages)) continue;
        for (const stage of quest.rec.chainStages) {
            const key = typeof stage?.key === "string" ? peByPath.get(stage.key) : undefined;
            if (key?.file !== "ExportKeys.json") continue;
            const reward = key.rec.missionReward as { items?: unknown } | undefined;
            if (!Array.isArray(reward?.items)) continue;
            for (const item of reward.items) {
                if (typeof item === "string" && item.startsWith("/Lotus/") && !peQuestStageAwards.has(item)) {
                    peQuestStageAwards.set(item, { quest, key });
                }
            }
        }
    }

    const enemiesPath = path.join(peDir, "ExportEnemies.json");
    if (fs.existsSync(enemiesPath)) {
        const enemiesObj = readJson<{
            avatars?: Record<string, Record<string, unknown>>;
            agents?: Record<string, { avatarTypes?: Record<string, string> }>;
        }>(enemiesPath);
        const publicAvatarPaths = new Set<string>();
        for (const [k, rec] of Object.entries(enemiesObj.avatars ?? {})) {
            if (!rec || typeof rec !== "object") continue;
            addScan(entryOf("ExportEnemies.json", k, rec), "Enemy");
            if (rec.codexSecret === true || typeof rec.codexScansRequired !== "number" || rec.codexScansRequired <= 0) continue;
            publicAvatarPaths.add(k);
            if (!peByPath.has(k)) {
                peByPath.set(k, {
                    file: "ExportEnemies.json",
                    path: k,
                    localizedName: resolveDict(rec.name),
                    localizedDescription: resolveDict(rec.description),
                    rec,
                });
            }
        }
        for (const [k, agent] of Object.entries(enemiesObj.agents ?? {})) {
            const target = agent?.avatarTypes?.STANDARD;
            const scan = target && peScans.get(target);
            if (scan && scan.group === "Enemy" && !peScans.has(k)) {
                peScans.set(k, { ...scan, agent: entryOf("ExportEnemies.json", k, agent) });
            }
            if (!target || !publicAvatarPaths.has(target) || peByPath.has(k)) continue;
            const targetEntry = peByPath.get(target)!;
            peByPath.set(k, {
                file: "ExportEnemies.json",
                path: k,
                localizedName: targetEntry.localizedName,
                localizedDescription: targetEntry.localizedDescription,
                rec: { ...targetEntry.rec, agentAliasTarget: target },
            });
        }
    }

    const peSyndByPath = new Map<string, PublicExportSyndicateFavourEntry[]>();
    const syndPath = path.join(peDir, "ExportSyndicates.json");
    if (fs.existsSync(syndPath)) {
        const syndObj = readJson<Record<string, Record<string, unknown>>>(syndPath);
        for (const [synKey, synRec] of Object.entries(syndObj)) {
            const syndicate = entryOf("ExportSyndicates.json", synKey, synRec);
            peSyndicates.set(synKey, syndicate);
            const synName = syndicate.localizedName || synKey;
            const favours = Array.isArray(synRec.favours) ? synRec.favours : [];
            for (const rawFav of favours) {
                if (!rawFav || typeof rawFav !== "object") continue;
                const fav = rawFav as Record<string, unknown>;
                if (typeof fav.storeItem !== "string") continue;
                const itemEntry: PublicExportSyndicateFavourEntry = {
                    synKey,
                    synName,
                    storeItem: fav.storeItem,
                    standingCost: typeof fav.standingCost === "number" ? fav.standingCost : 0,
                    creditsCost: typeof fav.creditsCost === "number" ? fav.creditsCost : 0,
                    requiredLevel: typeof fav.requiredLevel === "number" ? fav.requiredLevel : 0,
                    rankUpReward: fav.rankUpReward === true,
                };
                for (const p of [fav.storeItem, fav.storeItem.replace("/Lotus/StoreItems/", "/Lotus/")]) {
                    const list = peSyndByPath.get(p) ?? [];
                    list.push(itemEntry);
                    peSyndByPath.set(p, list);
                }
            }
            if (typeof synRec.initiationReward === "string") {
                const p = synRec.initiationReward;
                const itemEntry: PublicExportSyndicateFavourEntry = {
                    synKey,
                    synName,
                    storeItem: p,
                    standingCost: 0,
                    creditsCost: 0,
                    requiredLevel: 0,
                    rankUpReward: false,
                    initiationReward: true,
                };
                for (const pp of [p, p.replace("/Lotus/StoreItems/", "/Lotus/")]) {
                    const list = peSyndByPath.get(pp) ?? [];
                    list.push(itemEntry);
                    peSyndByPath.set(pp, list);
                }
            }
        }
    }

    const peRegionRewardsByPath = new Map<string, PublicExportRegionRewardEntry[]>();
    const peRegionsByNameNorm = new Map<string, PublicExportRegionRewardEntry>();
    const regionsPath = path.join(peDir, "ExportRegions.json");
    if (fs.existsSync(regionsPath)) {
        const regObj = readJson<Record<string, Record<string, unknown>>>(regionsPath);
        for (const [tag, reg] of Object.entries(regObj)) {
            const region = entryOf("ExportRegions.json", tag, reg);
            peRegions.push(region);
            const regionName = region.localizedName || tag;
            const systemName = resolveDict(reg.systemName);
            const mr =
                reg.missionReward && typeof reg.missionReward === "object"
                    ? (reg.missionReward as Record<string, unknown>)
                    : null;
            const credits = typeof mr?.credits === "number" ? mr.credits : 0;
            const challengeLabels: string[] = [];
            if (Array.isArray(reg.challenges)) {
                for (const ch of reg.challenges) {
                    if (typeof ch !== "string") continue;
                    const shortName = ch.split("/").pop() ?? ch;
                    const langKey = `/Lotus/Language/JunctionReworkChallenges/Challenge_${shortName}_Name`;
                    const rawLabel = dictEn[langKey] ?? shortName;
                    challengeLabels.push(
                        rawLabel
                            .replace(/\|[A-Z_]+\|/g, "")
                            .replace(/<[^>]+>/g, "")
                            .replace(/\s+/g, " ")
                            .trim(),
                    );
                }
            }
            const fee =
                reg.miscItemFee && typeof reg.miscItemFee === "object"
                    ? (reg.miscItemFee as Record<string, unknown>)
                    : null;
            const feeType = typeof fee?.ItemType === "string" ? fee.ItemType : null;
            const feeCount = typeof fee?.ItemCount === "number" ? fee.ItemCount : null;
            const feeEntry = feeType ? peByPath.get(feeType) : null;
            const regEntry: PublicExportRegionRewardEntry = {
                tag,
                regionName,
                systemName,
                credits,
                challengeLabels,
                miscItemFeeName: feeEntry?.localizedName ?? null,
                miscItemFeeCount: feeCount,
            };
            peRegionsByNameNorm.set(normalizeWikiLookupKey(regionName), regEntry);
            if (systemName) {
                peRegionsByNameNorm.set(normalizeWikiLookupKey(`${systemName}/${regionName}`), regEntry);
            }
            const items = Array.isArray(mr?.items) ? mr.items : [];
            for (const item of items) {
                if (typeof item !== "string") continue;
                for (const pp of [item, item.replace("/Lotus/StoreItems/", "/Lotus/")]) {
                    const list = peRegionRewardsByPath.get(pp) ?? [];
                    list.push(regEntry);
                    peRegionRewardsByPath.set(pp, list);
                }
            }
        }
    }

    // Load external/warframe-items/raw/All.json and Relics.json
    const wfDir = path.join(repoRoot, "external/warframe-items/raw");
    const wfSync = fs.existsSync(path.join(wfDir, ".last-sync.json"))
        ? readJson<{ sourceCommitSha?: string; syncedAt?: string }>(path.join(wfDir, ".last-sync.json"))
        : null;
    const wfItemsCommitSha = wfSync?.sourceCommitSha ?? "main";
    const wfItemsRetrievedAtUtc = wfSync?.syncedAt ?? "";
    const wfFileDigests = new Map<string, string>();
    const wfByPath = new Map<string, WfItemsRecord>();
    const wfRelicsByPath = new Map<string, WfItemsRecord>();
    for (const [file, index] of [["All.json", wfByPath], ["Relics.json", wfRelicsByPath]] as const) {
        const filePath = path.join(wfDir, file);
        if (!fs.existsSync(filePath)) continue;
        const bytes = fs.readFileSync(filePath);
        wfFileDigests.set(file, sha256SourceText(bytes));
        for (const item of JSON.parse(bytes.toString("utf8")) as WfItemsRecord[]) {
            if (item?.uniqueName) index.set(item.uniqueName, item);
        }
    }

    const deByItemNorm = new Map<string, DeOfficialDropRowObservation[]>();
    const deRelicRowsByHeader = new Map<string, DeOfficialDropRowObservation[]>();
    const deModRows = new WeakMap<DeOfficialDropRowObservation, OfficialRow>();
    const deModRowsBySource: PrimaryCorpusIndex["deModRowsBySource"] = new Map();
    const allDeRows = corpus.getDeDropRows();
    const modObservations: DeOfficialDropRowObservation[] = [];
    const modRows: OfficialRow[] = [];
    let table: OfficialRow[] = [];
    const finishTable = () => {
        if (table.length === 0) return;
        const fingerprint = modTableFingerprint(table);
        for (const row of table) row.tableFingerprint = fingerprint;
        table = [];
    };
    for (const row of allDeRows) {
        if (row.section !== "Mod Drops by Source" || row.chanceFraction == null) continue;
        const sourceId = dataSourceId(["enemy-mod", row.sourceHeader]);
        if (row.rowIndex === 0 || table[0]?.sourceId !== sourceId) {
            finishTable();
        }
        const trigger = row.sourceDropChanceText?.match(/\bDrop Chance:\s*(\d+(?:\.\d+)?)%$/i)?.[1];
        const material: OfficialRow = { section: row.section, sourceId, label: row.rawItemCell, chance: row.chanceFraction,
            ...(trigger === undefined ? {} : { trigger: Number(trigger) / 100 }) };
        table.push(material);
        modRows.push(material);
        modObservations.push(row);
        const bySource = deModRowsBySource.get(sourceId);
        if (bySource) bySource.push(row);
        else deModRowsBySource.set(sourceId, [row]);
    }
    finishTable();
    const enemyModTablesPath = path.join(repoRoot, "external/warframe-drop-data/raw/enemyModTables.json");
    const linked = modRows.length > 0 && fs.existsSync(enemyModTablesPath)
        ? linkOfficialModTables(modRows, readJson<unknown>(enemyModTablesPath))
        : modRows;
    for (let i = 0; i < linked.length; i += 1) deModRows.set(modObservations[i]!, linked[i]!);

    const deCategoricalBySource: PrimaryCorpusIndex["deCategoricalBySource"] = new Map();
    for (const pool of readCompleteOfficialCategoricalPools(allDeRows)) {
        const distinct = new Set<string>();
        if (!pool.rows.some(({ rawItemCell }) => {
            if (distinct.has(rawItemCell)) return true;
            distinct.add(rawItemCell);
            return false;
        })) continue;
        const list = deCategoricalBySource.get(pool.sourceId);
        if (list) list.push(pool);
        else deCategoricalBySource.set(pool.sourceId, [pool]);
    }
    const keyPath = path.join(repoRoot, "external/warframe-drop-data/raw/keyRewards.json");
    const deKeyParentsById = new Map((fs.existsSync(keyPath) ? readJson<{ keyRewards: DeKeyParent[] }>(keyPath).keyRewards : [])
        .map(parent => [parent._id, parent]));

    const deRegionalRolls: PrimaryCorpusIndex["deRegionalRolls"] = new Map();
    for (const row of allDeRows) {
        const cleanItem = row.rawItemCell.replace(/^\d+\s*x\s+/i, "").trim();
        const k = normalizeWikiLookupKey(cleanItem);
        if (k === "region resource" && row.section === "Resource Drops by Source") {
            const sourceId = dataSourceId(["resource-by-avatar", row.sourceHeader]);
            const rolls = deRegionalRolls.get(sourceId);
            if (rolls) rolls.push(row);
            else deRegionalRolls.set(sourceId, [row]);
        }
        const list = deByItemNorm.get(k) ?? [];
        list.push(row);
        deByItemNorm.set(k, list);
        if (row.section === "Relics") {
            const hk = normalizeWikiLookupKey(row.sourceHeader);
            const rList = deRelicRowsByHeader.get(hk) ?? [];
            rList.push(row);
            deRelicRowsByHeader.set(hk, rList);
        }
    }

    const wikiModsRawByIdentity: PrimaryCorpusIndex["wikiModsRawByIdentity"] = new Map();
    const wwModsObs = corpus.getLuaModule("warframe_wiki", "Module:Mods/data");
    const wwModsParsed = corpus.getParsedLuaModule<{ Mods?: Record<string, Record<string, unknown>> }>("warframe_wiki", "Module:Mods/data");
    if (wwModsObs?.permanentUrl) {
        for (const [modKey, mod] of Object.entries(wwModsParsed?.Mods ?? {})) {
            if (mod?.IsFlawed !== true || typeof mod.Name !== "string" || typeof mod.InternalName !== "string"
                || typeof mod.Rarity !== "string" || !/^(Common|Uncommon|Rare)$/i.test(mod.Rarity)) continue;
            const record = { name: mod.Name, rarity: mod.Rarity, locator: `Module:Mods/data#Mods[${modKey}]`, permanentUrl: wwModsObs.permanentUrl };
            wikiModsRawByIdentity.set(mod.InternalName, record);
            wikiModsRawByIdentity.set(normalizeWikiLookupKey(mod.Name), record);
        }
    }

    const { supplement: ironWakeSupplement, error: ironWakeSupplementError } =
        loadVerifiedIronWakeSupplement(repoRoot, corpus);
    const dePatchNotes = corpus.getDePatchNotes().filter((p) => p.status === "ok" && Boolean(p.textExcerpt));
    const externalPatchlogs: ExternalPatchlogEntry[] = [];
    let externalPatchlogsSource: PrimaryCorpusIndex["externalPatchlogsSource"] = null;
    const patchlogsPath = path.join(repoRoot, "external/warframe-patchlogs/raw/patchlogs.json");
    if (fs.existsSync(patchlogsPath)) {
        const bytes = fs.readFileSync(patchlogsPath);
        const rawLogs = JSON.parse(bytes.toString("utf8")) as Array<Record<string, unknown>>;
        const sync = path.join(path.dirname(patchlogsPath), ".last-sync.json");
        if (fs.existsSync(sync)) {
            const { syncedAt } = readJson<{ syncedAt?: string }>(sync);
            if (syncedAt) externalPatchlogsSource = { sha256: sha256SourceText(bytes), retrievedAtUtc: syncedAt };
        }
        for (const lg of rawLogs) {
            if (!lg || typeof lg !== "object") continue;
            const name = typeof lg.name === "string" ? lg.name : "";
            const url = typeof lg.url === "string" ? lg.url : "https://www.warframe.com/en/patch-notes";
            const date = typeof lg.date === "string" ? lg.date : "";
            const text = [lg.additions, lg.changes, lg.fixes]
                .filter((x): x is string => typeof x === "string" && x.length > 0)
                .join("\n");
            if (name && text) {
                externalPatchlogs.push({ name, url, date, text, textLower: text.toLowerCase() });
            }
        }
    }

    // Load Wiki Lua modules
    const baroByName = new Map<string, { name: string; ducats: number | null; credits: number | null }>();
    const baroParsed = corpus.getParsedLuaModule("warframe_wiki", "Module:Baro/data") as
        | { Items?: Record<string, Record<string, unknown>> }
        | null;
    for (const [k, v] of Object.entries(baroParsed?.Items ?? {})) {
        if (!v || typeof v !== "object") continue;
        const name = typeof v.Name === "string" ? v.Name : k;
        const baroEntry = {
            name,
            ducats: typeof v.DucatCost === "number" ? v.DucatCost : null,
            credits: typeof v.CreditCost === "number" ? v.CreditCost : null,
        };
        baroByName.set(normalizeWikiLookupKey(name), baroEntry);
        const qtyStripped = name.replace(/^\d+\s*x\s+/i, "").trim();
        if (qtyStripped !== name) {
            baroByName.set(normalizeWikiLookupKey(qtyStripped), baroEntry);
        }
    }

    const vendorByItemName = new Map<string, WikiVendorOfferingEntry[]>();
    const vendorsParsed = corpus.getParsedLuaModule("warframe_wiki", "Module:Vendors/data") as
        | { Vendors?: Record<string, Record<string, unknown>> }
        | null;
    for (const [vk, vv] of Object.entries(vendorsParsed?.Vendors ?? {})) {
        if (!vv || typeof vv !== "object") continue;
        const vendorName = typeof vv.Name === "string" ? vv.Name : vk;
        const currency = typeof vv.Currency === "string" ? vv.Currency : "";
        const offerings = vv.Offerings && typeof vv.Offerings === "object" ? Object.values(vv.Offerings) : [];
        for (const rawOff of offerings) {
            if (!rawOff || typeof rawOff !== "object") continue;
            let itemName: string | null = null;
            let itemType = "Item";
            let cost: number | null = null;
            let costMap: Record<string, number> | null = null;
            let qty: number | null = null;
            const parseCostVal = (rawCost: unknown) => {
                if (typeof rawCost === "number") {
                    cost = rawCost;
                } else if (rawCost && typeof rawCost === "object" && !Array.isArray(rawCost)) {
                    const cmap: Record<string, number> = {};
                    for (const [ck, cv] of Object.entries(rawCost as Record<string, unknown>)) {
                        if (typeof cv === "number") cmap[ck] = cv;
                    }
                    if (Object.keys(cmap).length > 0) costMap = cmap;
                }
            };
            if (Array.isArray(rawOff)) {
                itemName = typeof rawOff[0] === "string" ? rawOff[0] : null;
                itemType = typeof rawOff[1] === "string" ? rawOff[1] : "Item";
                parseCostVal(rawOff[2]);
                qty = typeof rawOff[3] === "number" ? rawOff[3] : null;
            } else {
                const off = rawOff as Record<string, unknown>;
                itemName = typeof off["1"] === "string" ? off["1"] : typeof off.Name === "string" ? off.Name : null;
                itemType = typeof off["2"] === "string" ? off["2"] : "Item";
                parseCostVal(off["3"]);
                qty = typeof off["4"] === "number" ? off["4"] : null;
            }
            if (!itemName) continue;
            const entry: WikiVendorOfferingEntry = {
                vendorName,
                currency,
                itemName,
                itemType,
                cost,
                costMap,
                qty,
            };
            const nk = normalizeWikiLookupKey(itemName);
            const list = vendorByItemName.get(nk) ?? [];
            list.push(entry);
            vendorByItemName.set(nk, list);
            if (itemType.toLowerCase() === "blueprint" && !nk.endsWith(" blueprint")) {
                const bpKey = `${nk} blueprint`;
                const bpList = vendorByItemName.get(bpKey) ?? [];
                bpList.push({ ...entry, itemName: `${itemName} Blueprint` });
                vendorByItemName.set(bpKey, bpList);
            }
            if (!nk.startsWith("the ")) {
                const theKey = `the ${nk}`;
                const theList = vendorByItemName.get(theKey) ?? [];
                theList.push(entry);
                vendorByItemName.set(theKey, theList);
            }
            const qtyMidStripped = nk.replace(/\s+x\s*\d+\b/g, "").replace(/\s+/g, " ").trim();
            if (qtyMidStripped !== nk) {
                const qList = vendorByItemName.get(qtyMidStripped) ?? [];
                qList.push(entry);
                vendorByItemName.set(qtyMidStripped, qList);
            }
        }
    }

    const researchByName = new Map<string, { name: string; lab: string; credits: number | null }>();
    const researchParsed = corpus.getParsedLuaModule("warframe_wiki", "Module:Research/data") as
        | { Labs?: Record<string, Record<string, unknown>>; Research?: Record<string, Record<string, unknown>> }
        | null;
    const labNameMap = new Map<string, string>();
    for (const [lk, lv] of Object.entries(researchParsed?.Labs ?? {})) {
        if (lv && typeof lv === "object" && typeof lv.Name === "string") {
            labNameMap.set(lk, lv.Name);
        }
    }
    for (const [rk, rv] of Object.entries(researchParsed?.Research ?? {})) {
        if (!rv || typeof rv !== "object") continue;
        const name = typeof rv.Name === "string" ? rv.Name : rk;
        const rawLab = typeof rv.Lab === "string" ? rv.Lab : "Clan Dojo";
        const lab = labNameMap.get(rawLab) ?? rawLab;
        const credits =
            typeof rv.Credits === "number"
                ? rv.Credits
                : typeof rv.Cost === "number"
                  ? rv.Cost
                  : typeof rv.ReplicationCost === "number"
                    ? rv.ReplicationCost
                    : null;
        researchByName.set(normalizeWikiLookupKey(name), { name, lab, credits });
    }

    const blueprintsByName = new Map<
        string,
        { name: string; bpCost: number | null; credits: number | null; marketCost: number | null }
    >();
    const bpParsed = corpus.getParsedLuaModule("warframe_wiki", "Module:Blueprints/data") as
        | { Blueprints?: Record<string, Record<string, unknown>>; Suits?: Record<string, Record<string, unknown>> }
        | null;
    for (const table of [bpParsed?.Blueprints, bpParsed?.Suits]) {
        for (const [bk, bv] of Object.entries(table ?? {})) {
            if (!bv || typeof bv !== "object") continue;
            const name = typeof bv.Name === "string" ? bv.Name : bk;
            const rec = {
                name,
                bpCost: typeof bv.BPCost === "number" ? bv.BPCost : null,
                credits: typeof bv.Credits === "number" ? bv.Credits : null,
                marketCost: typeof bv.MarketCost === "number" ? bv.MarketCost : null,
            };
            blueprintsByName.set(normalizeWikiLookupKey(bk), rec);
            blueprintsByName.set(normalizeWikiLookupKey(name), rec);
        }
    }

    const voidRelicByBaseName = new Map<string, { vaulted: boolean; dropsText: string }>();
    const voidParsed = corpus.getParsedLuaModule("warframe_wiki", "Module:Void/data") as
        | { RelicData?: Record<string, Record<string, unknown>> }
        | null;
    for (const [rk, rv] of Object.entries(voidParsed?.RelicData ?? {})) {
        if (!rv || typeof rv !== "object") continue;
        const drops = Array.isArray(rv.Drops)
            ? (rv.Drops as Array<Record<string, unknown>>)
                  .map((d) => `${String(d.Item ?? "")} ${String(d.Part ?? "")} (${String(d.Rarity ?? "")})`.trim())
                  .join(", ")
            : "";
        voidRelicByBaseName.set(normalizeWikiLookupKey(rk), {
            vaulted: rv.Vaulted !== undefined && rv.Vaulted !== false && rv.Vaulted !== "",
            dropsText: drops,
        });
    }

    const tennogenByName = new Map<string, { name: string; artists: string[] }>();
    const tgParsed = corpus.getParsedLuaModule("warframe_wiki", "Module:TennoGen/data") as
        | Record<string, Record<string, unknown>>
        | null;
    for (const [tk, tv] of Object.entries(tgParsed ?? {})) {
        if (!tv || typeof tv !== "object") continue;
        const artists = Array.isArray(tv.Artists)
            ? tv.Artists.filter((a): a is string => typeof a === "string")
            : [];
        tennogenByName.set(normalizeWikiLookupKey(tk), { name: tk, artists });
    }

    const guaranteedByItemName = new Map<string, Array<{ sourceName: string; summary: string }>>();
    const guarParsed = corpus.getParsedLuaModule("warframe_wiki", "Module:GuaranteedRewards/data") as
        | Record<string, Record<string, unknown>>
        | null;
    for (const [gk, gv] of Object.entries(guarParsed ?? {})) {
        if (!gv || typeof gv !== "object") continue;
        const sourceName = typeof gv.Name === "string" ? gv.Name : gk;
        const itemsObj = gv.Items && typeof gv.Items === "object" ? Object.values(gv.Items) : [];
        for (const rawItem of itemsObj) {
            if (typeof rawItem === "string") {
                const nk = normalizeWikiLookupKey(rawItem);
                const list = guaranteedByItemName.get(nk) ?? [];
                list.push({ sourceName, summary: `${sourceName}: ${rawItem}` });
                guaranteedByItemName.set(nk, list);
            } else if (rawItem && typeof rawItem === "object") {
                const ir = rawItem as Record<string, unknown>;
                const nm = typeof ir["1"] === "string" ? ir["1"] : typeof ir.Name === "string" ? ir.Name : null;
                if (nm) {
                    const nk = normalizeWikiLookupKey(nm);
                    const list = guaranteedByItemName.get(nk) ?? [];
                    list.push({ sourceName, summary: `${sourceName}: ${nm}` });
                    guaranteedByItemName.set(nk, list);
                }
            }
        }
    }

    const circuitByName = new Map<
        string,
        { name: string; week: number; kind: "steel_path" | "normal"; warframe?: string }
    >();
    const spCircPath = path.join(repoRoot, "scripts/data/wiki-circuit-rewards.v1.json");
    if (fs.existsSync(spCircPath)) {
        const doc = readJson<{ rewards?: Array<{ name?: string; week?: number }> }>(spCircPath);
        for (const rw of doc.rewards ?? []) {
            if (rw.name && typeof rw.week === "number") {
                circuitByName.set(normalizeWikiLookupKey(rw.name), {
                    name: rw.name,
                    week: rw.week,
                    kind: "steel_path",
                });
            }
        }
    }
    const normCircPath = path.join(repoRoot, "scripts/data/wiki-normal-circuit-augments.v1.json");
    if (fs.existsSync(normCircPath)) {
        const doc = readJson<{ rewards?: Array<{ augment?: string; warframe?: string; week?: number }> }>(normCircPath);
        for (const rw of doc.rewards ?? []) {
            if (rw.augment && typeof rw.week === "number") {
                circuitByName.set(normalizeWikiLookupKey(rw.augment), {
                    name: rw.augment,
                    week: rw.week,
                    kind: "normal",
                    warframe: rw.warframe,
                });
            }
        }
    }

    const grandmotherDecoIds = new Set<string>();
    const gmPath = path.join(repoRoot, "scripts/data/grandmother-decoration-offers.v1.json");
    if (fs.existsSync(gmPath)) {
        const doc = readJson<{ items?: Record<string, string> }>(gmPath);
        for (const cid of Object.values(doc.items ?? {})) {
            grandmotherDecoIds.add(cid);
        }
    }

    const wikiPages = new Map<string, WikiPageObservation>();
    const wikiSubpages = new Map<string, WikiPageObservation[]>();
    const systemWikiTitles = [
        "Void Relic",
        "Void Surplus",
        "Orokin Moon",
        "Daily Tribute",
        "Flawed Mods",
        "Iron Wake",
        "Cavalero",
        "Nightwave",
        "Rathuum",
        "Varzia",
        "Prime Resurgence",
        "Baro Ki'Teer",
        "The Circuit",
        "Fishing",
        "Invasion",
        "Conclave",
        "Resource Drone",
        "Sortie",
        "Pontis Tower",
        "Hunhow",
        "Emerald Talent",
        "Crimson Talent",
        "Cleaving Glaive",
        "Fornax Alliance",
        "Manifold 90-BF",
        "Chief Neressh",
        "Kuva Lich",
        "Sisters of Parvos",
        "Technocyte Coda",
        "Railjack",
        "Acrithis",
        "Daughter",
        "Grandmother",
        "Minerva",
        "Flare",
        "Loid",
        "Ordis",
        "Teshin",
        "Palladino",
        "Ergo Glast",
        "Little Duck",
        "Cephalon Melica",
        "Nightcap",
        "Aspirant Zorba",
        "Lyon",
        "Amir",
        "Bird 3",
        "Chipper",
        "Cephalon Simaris",
        "The Steel Path",
        "Riven Sliver",
        "Relic Pack",
        "Region Resource",
        "Plains of Eidolon",
        "Nightwalk",
        "Nightwave (Landing Craft)",
        "Epoch Operation: Taubound",
        "Fables & Frontiers",
        "Archon Hunt",
        "The Pyrus Project",
        "The Grustrag Three",
        "Baro Void-Signal",
        "The Descendia",
        "The Deadlock Protocol",
        "Exploiter Orb",
        "Granum Void",
        "Wolf of Saturn Six",
        "Adversary System/Weapons",
        "Eximus",
        "Domestik Drone",
        "Dog Days",
        "Nights of Naberus",
        "Steel Meridian",
        "Arbiters of Hexis",
        "Cephalon Suda",
        "The Perrin Sequence",
        "Red Veil",
        "New Loka",
        "Takkatamma",
        "Kela De Thaym",
        "Kuva (Resource)",
        "Jahu Gargoyle",
        "Crystal Bastion Collection",
        "Lavos Khymia Collection",
        "Day of the Dead Threads II",
        "Narin/Main",
        "Brysko/Main",
        "Grendel/Main",
        "Equinox/Main",
        "Oberon/Main",
        "Entrati Family Tokens",
        "Ayatan Star",
        "Syandana",
        "Armor (Cosmetic)",
        "Captura",
        "The Hex",
        "Vox Solaris (Syndicate)",
        "Rising Tide",
        "Syndicates",
        "TennoGen",
        "Detonite Ampule",
        "Fieldron Sample",
        "Mutagen Sample",
        "Alloy Plate",
        "Ferrite",
        "Nano Spores",
        "Plastids",
        "Polymer Bundle",
        "Rubedo",
        "Salvage",
        "Corpus Gas City",
        "Junction",
        "Lua Lens",
        "Galleon of Ghouls",
    ];
    for (const title of systemWikiTitles) {
        const bundle = corpus.getPageWithSubpages("warframe_wiki", title);
        if (bundle && !bundle.primary.missing) {
            wikiPages.set(title, bundle.primary);
            if (bundle.subpages.length > 0) {
                wikiSubpages.set(title, bundle.subpages);
            }
        }
    }

    // Parse Normal Circuit Warframe rotation table from The Circuit#Rewards > Tiers and Weekly Rewards > Normal Circuit
    const normalCircuitWeekByWarframe = new Map<string, { week: number; rowText: string }>();
    const circuitPage = wikiPages.get("The Circuit");
    if (circuitPage) {
        const normSec = circuitPage.fullAcquisitionSections.find((s) => /Normal Circuit/i.test(s.headingPath));
        if (normSec) {
            const txt = normSec.plainText.replace(/\s+/g, " ");
            const weekMatches = [...txt.matchAll(/Week\s+(\d+)\s+([^]*?)(?=Week\s+\d+|$)/g)];
            for (const wm of weekMatches) {
                const wk = Number(wm[1]);
                const body = (wm[2] ?? "").trim().slice(0, 220);
                if (!Number.isFinite(wk) || !body) continue;
                const rowText = `The Circuit (Normal Circuit Warframe Rotation) Week ${wk} — Tier 2 Neuroptics Blueprint, Tier 5 Chassis Blueprint, Tier 7 Augment, Tier 8 Systems Blueprint, Tier 10 Blueprint: ${body}`;
                // Extract Warframe names before "("
                const wfMatches = [...body.matchAll(/([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)?)\s*\(/g)];
                for (const fm of wfMatches) {
                    const wfName = fm[1]!.trim();
                    normalCircuitWeekByWarframe.set(normalizeWikiLookupKey(wfName), { week: wk, rowText });
                }
            }
        }
    }

    return {
        publicExportCommitSha,
        wfItemsCommitSha,
        wfItemsRetrievedAtUtc,
        dictEn,
        peByPath,
        peModSetMembers,
        peLocalizedNameCounts,
        peQuestChains,
        peQuestGrants,
        peQuestStageAwards,
        peScans,
        peScanNameCounts,
        peRegions,
        peSyndicates,
        peSyndByPath,
        peRecipesByResult,
        peSentinelByWeaponPath,
        peRegionRewardsByPath,
        peRegionsByNameNorm,
        wfByPath,
        wfRelicsByPath,
        wfFileDigests,
        deByItemNorm,
        deRelicRowsByHeader,
        dePatchNotes,
        externalPatchlogs,
        externalPatchlogsSource,
        baroByName,
        vendorByItemName,
        researchByName,
        blueprintsByName,
        voidRelicByBaseName,
        tennogenByName,
        guaranteedByItemName,
        circuitByName,
        grandmotherDecoIds,
        wikiPages,
        wikiSubpages,
        normalCircuitWeekByWarframe,
        deModRows,
        deModRowsBySource,
        deCategoricalBySource,
        deKeyParentsById,
        deRegionalRolls,
        wikiModsRawByIdentity,
        ironWakeSupplement,
        ironWakeSupplementError,
    };
}

const CONDITIONAL_DE_SECTIONS_BY_PREFIX: Readonly<Record<string, { section: string; sourceKind: string }>> = {
    "data:additionalitembyavatar/": { section: "Additional Item Drops by Source", sourceKind: "additional-item-by-avatar" },
    "data:enemydrop/": { section: "Blueprint/Item Drops by Source", sourceKind: "enemy-drop" },
    "data:resourcebyavatar/": { section: "Resource Drops by Source", sourceKind: "resource-by-avatar" },
};

export function matchExactConditionalDeDropRow(
    route: AcquisitionRoute,
    candidates: readonly DeOfficialDropRowObservation[],
): DeOfficialDropRowObservation | null {
    const chance = route.chance;
    if (chance.kind !== "conditional" || chance.semantics !== "table-slot"
        || chance.trigger.kind !== "known" || chance.trigger.semantics !== "independent-roll") return null;
    const definition = CONDITIONAL_DE_SECTIONS_BY_PREFIX[route.sourceId.slice(0, route.sourceId.indexOf("/") + 1)];
    if (!definition) return null;
    const { section, sourceKind } = definition;
    // A route's access instructions are not a DE table subheader. Only compare
    // a concrete rotation/stage (the location and prerequisites stay on the claim).
    const stage = normalizeWikiLookupKey(extractConcreteClaimStage(route, null) ?? "");
    const reward = normalizeWikiLookupKey(route.rewardAlias.value);
    const quantity = route.quantityMin ?? 1;
    if ((route.quantityMax ?? quantity) !== quantity) return null;
    const expectedTrigger = chance.trigger.value;
    const matches = candidates.filter((row) => {
        if (row.section !== section || row.chanceFraction == null || !row.sourceDropChanceText
            || row.quantity !== quantity || normalizeWikiLookupKey(row.rotationOrStage ?? "") !== stage
            || (normalizeWikiLookupKey(row.itemName) !== reward && normalizeWikiLookupKey(row.rawItemCell) !== reward)
            || dataSourceId([sourceKind, row.sourceHeader]) !== route.sourceId) return false;
        const trigMatch = row.sourceDropChanceText.match(/\bDrop Chance:\s*(\d+(?:\.\d+)?)%$/i)?.[1];
        return trigMatch !== undefined && Math.abs(Number(trigMatch) / 100 - expectedTrigger) < 1e-9
            && Math.abs(row.chanceFraction - chance.value) < 1e-9;
    });
    const uniqueQuotes = new Set(matches.map(quoteDePayoutRow));
    return uniqueQuotes.size === 1 ? matches[0]! : null;
}

export function matchRepeatedDeCategoricalPayout(
    route: AcquisitionRoute,
    idx: Pick<PrimaryCorpusIndex, "deCategoricalBySource" | "deModRows" | "deKeyParentsById">,
    rawSha256: string,
): { member: DeOfficialDropRowObservation; proof: ReviewedDeCategoricalPayout } | null {
    const { chance, context } = route;
    const pools = idx.deCategoricalBySource.get(route.sourceId);
    const payoutSlot = context.tableId;
    if (!pools || !payoutSlot || chance.kind === "unknown" || chance.semantics !== "table-slot") return null;
    const quantity = route.quantityMin ?? 1;
    if ((route.quantityMax ?? quantity) !== quantity || context.stageLabel !== undefined) return null;
    let selected: ReturnType<typeof matchRepeatedDeCategoricalPayout> = null;
    for (const pool of pools) {
        if (pool.rotation !== context.rotation) continue;
        const head = pool.rows[0]!;
        if (pool.trigger !== undefined) {
            const parentId = payoutSlot.split("/").at(-1);
            if (route.sourceKind !== "enemy" || context.enemyId !== pool.sourceId || !payoutSlot.startsWith("enemyModTables/")
                || !parentId || chance.kind !== "conditional" || chance.trigger.kind !== "known"
                || chance.trigger.semantics !== "independent-roll" || Math.abs(chance.trigger.value - pool.trigger) >= 1e-9
                || !pool.rows.every(row => idx.deModRows.get(row)?.sourceTableId === parentId)) continue;
        } else {
            const prefix = `keyRewards/${head.sourceHeader}/`;
            const suffix = `/${pool.rotation}`;
            if (route.sourceKind !== "mission" || chance.kind !== "known" || !pool.rotation
                || !payoutSlot.startsWith(prefix) || !payoutSlot.endsWith(suffix)) continue;
            const parent = idx.deKeyParentsById.get(payoutSlot.slice(prefix.length, -suffix.length));
            const slots = parent?.rewards[pool.rotation];
            if (parent?.keyName !== head.sourceHeader || slots?.length !== pool.rows.length || !slots.every((slot, i) =>
                slot.itemName === pool.rows[i]!.rawItemCell && slot.chance === pool.rows[i]!.chancePercent)) continue;
        }
        const label = route.rewardAlias.value;
        const members = pool.rows.filter(row => row.rawItemCell === label && row.quantity === quantity);
        if (members.length < 2 || members.some(row => !route.evidence.some(evidence => evidence.source === "official"
            && evidence.confidence === "verified" && evidence.recordKey === rawSha256 && evidence.locator === row.locator
            && evidence.field === quoteDePayoutRow(row)))) continue;
        const slotChance = members.reduce((sum, row) => sum + row.chanceFraction!, 0);
        if (Math.abs(chance.value - slotChance) >= 1e-9) continue;
        const excerpt = pool.rows.map(quoteDePayoutRow).join("\n");
        if (selected) {
            if (selected.proof.excerpt !== excerpt) return null;
            continue; // An identical full reprint is not another roll.
        }
        const proof: ReviewedDeCategoricalPayout = {
            evidenceId: `check:de_official:categorical:${route.rewardItemId}:${route.id}`,
            locator: `${head.locator} :: complete categorical pool`, payoutSlot, sourceId: route.sourceId,
            sourceName: head.sourceHeader, section: head.section, excerpt, contentSha256: rawSha256,
            quantity, slotChance, triggerChance: pool.trigger ?? null,
        };
        selected = { member: members[0]!, proof };
    }
    return selected;
}

function matchBestDeDropRowForRoute(
    route: AcquisitionRoute,
    displayName: string,
    aliases: readonly string[],
    extraLookupNames: readonly string[],
    idx: PrimaryCorpusIndex,
): DeOfficialDropRowObservation | null {
    const dispNorm = normalizeWikiLookupKey(displayName);
    const extraNorms = extraLookupNames
        .map((n) => normalizeWikiLookupKey(n))
        .filter((n) => n.length >= 3 && n !== dispNorm);

    if (route.sourceKind === "relic") {
        const inpId = route.inputs[0]?.itemId;
        const inpRec = inpId ? FULL_CATALOG.recordsById[inpId as keyof typeof FULL_CATALOG.recordsById] : null;
        const m = inpRec?.displayName?.match(RELIC_GRADE_RE);
        if (m) {
            const hdrKey = normalizeWikiLookupKey(`${m[1]} ${m[2]} Relic (${m[3]})`);
            const hRows = idx.deRelicRowsByHeader.get(hdrKey) ?? [];
            const exact = hRows.find((row) => {
                const rn = normalizeWikiLookupKey(row.rawItemCell.replace(/^\d+\s*x\s+/i, "").trim());
                return (rn === dispNorm || extraNorms.includes(rn)) && route.chance.kind === "known"
                    && row.chanceFraction !== null && Math.abs(route.chance.value - row.chanceFraction) < 1e-9;
            });
            if (exact) return exact;
            const suffixHit = hRows.find((row) => {
                const rn = normalizeWikiLookupKey(row.rawItemCell.replace(/^\d+\s*x\s+/i, "").trim());
                return rn.endsWith(` ${dispNorm}`) && route.chance.kind === "known"
                    && row.chanceFraction !== null && Math.abs(route.chance.value - row.chanceFraction) < 1e-9;
            });
            if (suffixHit) return suffixHit;
        }
        return null;
    }

    const relicMatch = displayName.match(RELIC_GRADE_RE);
    const lookupNorms = new Set<string>();
    if (relicMatch) {
        const grade = relicMatch[3]!;
        if (grade.toLowerCase() === "intact") {
            lookupNorms.add(normalizeWikiLookupKey(`${relicMatch[1]} ${relicMatch[2]} Relic`));
        } else {
            // Radiant/Flawless/Exceptional relics drop directly in ESO, Profit-Taker, Void Storms as "<Era> <Code> Relic (<Grade>)"!
            lookupNorms.add(normalizeWikiLookupKey(`${relicMatch[1]} ${relicMatch[2]} Relic (${grade})`));
        }
    } else {
        lookupNorms.add(dispNorm);
        for (const en of extraNorms) lookupNorms.add(en);
    }

    const candidates: DeOfficialDropRowObservation[] = [];
    for (const ln of lookupNorms) {
        const hits = idx.deByItemNorm.get(ln);
        if (hits) candidates.push(...hits);
    }
    if (candidates.length === 0) return null;

    // Never match DE Mission/Enemy drop rows onto Vendor/Market/Clan/Nightwave/Quest/Crafting routes!
    if (
        route.sourceKind === "vendor" ||
        route.sourceKind === "market" ||
        route.sourceKind === "clan" ||
        route.sourceKind === "nightwave" ||
        route.sourceKind === "quest" ||
        route.sourceKind === "crafting"
    ) {
        return null;
    }

    const stripPunct = (s: string): string =>
        s
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, " ")
            .trim();
    const compactAlnum = (s: string): string => stripPunct(s).replace(/\s+/g, "");

    const sidParts = route.sourceId
        .replace(/^data:/i, "")
        .split("/")
        .map((s) => stripPunct(s))
        .filter((s) => s.length >= 2);
    const sidTail = sidParts[sidParts.length - 1] ?? "";
    const sidTailCompact = compactAlnum(sidTail);
    const sidWords = sidTail.split(/\s+/).filter((w) => w.length >= 3 && w !== "level" && w !== "rewards");
    const locNorm = normalizeWikiLookupKey(route.context.locationLabel ?? "");
    const locBase = stripPunct((locNorm.split(",")[0] ?? "").trim());
    const rotNorm = normalizeWikiLookupKey(route.context.rotation ?? "");
    const stageNorm = normalizeWikiLookupKey(route.context.stageLabel ?? "");

    if (route.sourceId.startsWith("data:enemymod/")) {
        const tableId = route.context.tableId?.startsWith("enemyModTables/")
            ? route.context.tableId.split("/").at(-1) : undefined;
        const chance = route.chance;
        const exactNames = new Set([dispNorm, ...aliases.map(normalizeWikiLookupKey)]);
        const matches = candidates.filter((row) => {
            const official = idx.deModRows.get(row);
            return official?.sourceId === route.sourceId && !official.suppressedDuplicate
                && exactNames.has(normalizeWikiLookupKey(row.itemName))
                && (!tableId || official.sourceTableId === tableId)
                && chance.kind === "conditional" && chance.trigger.kind === "known" && official.trigger !== undefined
                && Math.abs(chance.value - official.chance) < 1e-9 && Math.abs(chance.trigger.value - official.trigger) < 1e-9;
        });
        const fingerprints = new Set(matches.map((row) => idx.deModRows.get(row)?.tableFingerprint));
        // Repeated verbatim tables are one observation. Distinct complete
        // distributions with the same item and odds remain ambiguous.
        return fingerprints.size === 1 ? matches[0]! : null;
    }
    if (route.chance.kind === "conditional") return matchExactConditionalDeDropRow(route, candidates);
    if (route.sourceId.startsWith("data:key/")) {
        const matches = candidates.filter((row) => row.section === "Keys"
            && dataSourceId(["key", row.sourceHeader]) === route.sourceId
            && normalizeWikiLookupKey(row.rotationOrStage ?? "") === (rotNorm ? `rotation ${rotNorm}` : "")
            && (route.chance.kind === "unknown" || (route.chance.kind === "known" && row.chanceFraction !== null
                && Math.abs(route.chance.value - row.chanceFraction) < 1e-9))
            && (route.quantityMin ?? 1) === row.quantity);
        // The HTML repeats some complete key tables. Equal excerpts are one
        // citation; the independent slot crosswalk still checks multiplicity.
        const uniqueQuotes = new Set(matches.map(({ sourceHeader, rawItemCell, rarityAndChanceCell }) =>
            JSON.stringify([sourceHeader, rawItemCell, rarityAndChanceCell])));
        return uniqueQuotes.size === 1 ? matches[0]! : null;
    }
    if (route.sourceId.startsWith("data:node/") && route.context.gameMode && route.chance.kind === "known") {
        const exactRows = candidates.filter((row) => {
            if (row.section !== "Missions") return false;
            const header = row.sourceHeader.match(/^(Event:\s*)?([^/]+)\/(.+?)\s+\(([^)]+)\)$/i);
            if (!header || Boolean(header[1]) !== Boolean(route.context.isEvent)
                || normalizeWikiLookupKey(header[4]!) !== normalizeWikiLookupKey(route.context.gameMode!)
                || normalizeWikiLookupKey(row.rotationOrStage ?? "") !== (rotNorm ? `rotation ${rotNorm}` : "")) return false;
            const normalized = normalizeOfficialMissionRows([{ section: row.section, label: row.itemName,
                sourceId: dataSourceId(["node", header[2]!, header[3]!]), gameMode: header[4],
                isEvent: Boolean(header[1]), chance: row.chanceFraction ?? 0 }]);
            return normalized[0]!.sourceId === route.sourceId;
        });
        if (exactRows.length > 0) {
            const chance = route.chance.value;
            return exactRows.find((row) => row.chanceFraction != null && Math.abs(row.chanceFraction - chance) < 1e-9)
                ?? exactRows[0]!;
        }
    }

    let best: DeOfficialDropRowObservation | null = null;
    let bestScore = -1;
    for (const row of candidates) {
        if (row.section === "Relics" || row.section === "Sigil Drops by Source") continue;
        const sh = stripPunct(row.sourceHeader);
        const shCompact = sh.replace(/\s+/g, "");
        const rs = normalizeWikiLookupKey(row.rotationOrStage ?? "");
        let score = 0;
        if (locBase && sh === locBase) score += 100;
        else if (locBase && (sh.includes(locBase) || locBase.includes(sh))) score += 60;
        if (sidTail && sh.includes(sidTail)) score += 65;
        else if (sidTailCompact.length >= 4 && shCompact.includes(sidTailCompact)) score += 60;
        else if (sidWords.length >= 2) {
            const matchedWords = sidWords.filter((w) => sh.includes(w)).length;
            if (matchedWords === sidWords.length) score += 55;
            else if (matchedWords >= 2 && matchedWords / sidWords.length >= 0.66) score += 35;
        }
        if (sidParts.length >= 2 && sh.includes(sidParts[sidParts.length - 2]!)) score += 20;
        if (route.sourceId === "data:sortie" && row.section === "Sorties") score += 100;
        if (route.sourceId === "data:conclave" && sh.includes("conclave")) score += 80;
        if (route.sourceId.includes("hollvania") && sh.includes("hollvania")) score += 35;
        if (route.sourceId.includes("fornax") && sh.includes("fornax")) score += 35;
        if (route.sourceId.includes("elite-sanctuary-onslaught") && sh.includes("elite sanctuary onslaught")) score += 100;
        if (route.sourceId.includes("sanctuary-onslaught") && sh.includes("sanctuary onslaught")) score += 70;
        if (route.sourceId.includes("profittaker") && sh.includes("profit taker")) score += 80;
        if (route.sourceId.includes("descendia") && sh.includes("descendia")) score += 80;
        if (route.sourceId.includes("duviri") && sh.includes("duviri")) score += 35;
        if (rotNorm && (rs === `rotation ${rotNorm}` || rs === rotNorm || rs.includes(rotNorm))) score += 25;
        if (stageNorm && rs && (rs === stageNorm || rs.includes(stageNorm) || stageNorm.includes(rs))) score += 25;
        if (score > bestScore) {
            bestScore = score;
            best = row;
        }
    }
    return bestScore >= 20 ? best : null;
}

const RELEASED_SYNDICATE_KEYS: Readonly<Record<string, string>> = {
    cavia: "EntratiLabSyndicate", conclave: "ConclaveSyndicate", entrati: "EntratiSyndicate",
    hex: "HexSyndicate", hex_1999: "HexSyndicate", holdfasts: "ZarimanSyndicate", kahls_garrison: "KahlSyndicate",
    necraloid: "NecraloidSyndicate", nightcap: "NightcapJournalSyndicate", nightwave: "RadioLegion2Syndicate",
    operational_supply: "EventSyndicate", quills: "QuillsSyndicate", solaris_united: "SolarisSyndicate", vox_solaris: "VoxSyndicate",
};

const PUBLIC_HUBS: Readonly<Record<string, string>> = {
    cetus: "Cetus", fortuna: "Fortuna", hollvania: "Höllvania Central Mall", necralisk: "Necralisk",
    zariman: "Chrysalith", sanctum_anatomica: "Sanctum Anatomica",
};

// These prerequisite IDs are planner predicates, not Lotus asset names. Bind
// each to the public feature it refers to, not to a similarly named reward.
const PREREQUISITE_FEATURES: Readonly<Record<string, string>> = {
    activity_abyssal_zone: "Abyssal Zone", activity_arbitrations: "Arbitrations", activity_defection: "Defection",
    activity_invasions: "Invasion", activity_kuva_lich: "Kuva Lich",
    activity_netracells: "Netracells", activity_nightmare_missions: "Nightmare Mode", activity_nightwave: "Nightwave",
    activity_sister_of_parvos: "Sisters of Parvos", activity_steel_path: "The Steel Path", activity_steel_path_honors: "The Steel Path Honors",
    activity_technocyte_coda: "Technocyte Coda", activity_the_circuit: "The Circuit", activity_the_index: "The Index", activity_thermia_fractures: "Thermia Fractures",
    amp_mote: "Mote Amp", clan_room_dagaths_hollow: "Research/Dagath's Hollow", hub_relay: "Relay",
    junction_earth_lua: "Lua", junction_eris_kuva_fortress: "Kuva Fortress", junction_mars_deimos: "Deimos",
    system_proxima_access: "Empyrean", system_proxima_neptune_access: "Neptune Proxima", system_proxima_pluto_access: "Pluto Proxima",
    system_proxima_saturn_access: "Saturn Proxima", system_proxima_veil_access: "Veil Proxima", system_uranus_proxima: "Uranus Proxima",
};

const PREREQUISITE_GATE_QUOTES: Readonly<Record<string, { title: string; pattern: RegExp }>> = {
    activity_cetus_bounty_completed: { title: "Bounty", pattern: /Before a Tenno can access \[\[Cetus\]\] bounties,.*?by completing an introductory bounty/ },
    activity_kuva_lich: { title: "Kuva Lich/Main", pattern: /'''Kuva Liches''' are \{\{Faction\|Grineer\}\} \[\[Adversary\|Adversaries\]\]/ },
    activity_sister_of_parvos: { title: "Sisters of Parvos/Main", pattern: /'''Sisters of Parvos''' are \{\{Faction\|Corpus\}\} \[\[Adversary\|Adversaries\]\]/ },
    activity_steel_path_honors: { title: "The Steel Path", pattern: /The Steel Path Honors shop from \[\[Teshin\]\] in any \[\[Relay\]\]/ },
    activity_technocyte_coda: { title: "Technocyte Coda/Main", pattern: /'''Technocyte Coda''' are prototype \{\{Faction\|Techrot\}\} \[\[Adversary System\|Adversaries\]\]/ },
    segment_helminth: { title: "Helminth", pattern: /After installing the Helminth Segment, the ability to "interact" with the Helminth's mouth/ },
    segment_helminth_archon_shard: { title: "Veilbreaker", pattern: /\[\[Helminth Archon Shard Segment Blueprint\]\], which they can install for their \[\[Helminth\]\]/ },
    segment_helminth_coalescent: { title: "Archon Shard", pattern: /Helminth Coalescent Segment\]\]''' becomes available for purchase from \[\[Bird 3\]\]/ },
    segment_helminth_invigoration: { title: "Helminth", pattern: /Helminth Invigoration Segment Blueprint required to upgrade your Helminth to perform a new operation: Invigorations/ },
    segment_incubator: { title: "Howl of the Kubrow", pattern: /\[\[Orbiter Segments#Incubator Segments\|Incubator Segment\]\], the \[\[Lotus\]\] tasks the player to raid/ },
    segment_melee_upgrade: { title: "Whispers in the Walls", pattern: /Melee Upgrade Segment\]\] to unlock Exilus slots for Melee weapons/ },
    segment_personal_quarters: { title: "The War Within", pattern: /Personal Quarters Segment Blueprint\]\], granting the player access to their Personal Quarters/ },
    segment_void_relic: { title: "Orbiter Segments", pattern: /'''Void Relic Segment''' is required for the refinement of \[\[Void Relic\]\]s/ },
    system_adversary_slot_clear: { title: "Adversary System", pattern: /Only 1 Adversary can be active at a time\. If you have an active Adversary, you will not see Mixtapes/ },
    system_archwing_owned: { title: "Archwing", pattern: /Players can acquire their first Archwing, the \[\[Odonata\]\], during \[\[The Archwing\]\]/ },
    system_clan_dojo_access: { title: "Clan Dojo", pattern: /access their Clan Dojo, a player must first construct a \[\[Clan Key\]\]/ },
    system_clan_dry_dock_access: { title: "Rising Tide", pattern: /Players must head to a \[\[Interactive Rooms#Dry Dock\|Dry Dock\]\], which can be built in a \[\[Clan Dojo\]\]/ },
    system_helminth_invigoration_son_access: { title: "Helminth", pattern: /Visit SON in the Necralisk on DEIMOS to obtain the New Helminth Invigoration Segment Blueprint/ },
    system_helminth_market_bundle_acquired: { title: "Helminth Segments Bundle", pattern: /'''Helminth Segments Bundle''' can be purchased for \{\{pc\|300\}\} from the \[\[Market\]\]/ },
    system_hex_all_liked: { title: "Kinemantik Instant Messenger", pattern: /Reaching Liked with all six members is required to trigger \[\[The Hex \(Quest\)#Finale\|The Hex Finale\]\]/ },
    system_necramech_bonewidow: { title: "Bonewidow/Main", pattern: /Damaged Necramech components, built Bonewidow components/ },
    system_necramech_market_acquired: { title: "Necramech", pattern: /Pre-built Necramechs can be bought from the Market for \{\{pc\|375\}\}/ },
    system_necramech_voidrig: { title: "Voidrig/Main", pattern: /Damaged Necramech components, built Voidrig components/ },
    system_onkko_visited: { title: "The Quills", pattern: /after completing The War Within directing players to visit Onkko in Cetus/ },
    system_operator_amp_owned: { title: "Amp", pattern: /players can choose the Amp they want to equip from their available selection/ },
    system_railjack_armaments_access: { title: "Railjack/Armaments", pattern: /versions of armaments can be \[\[Research\/Dry Dock\|researched and purchased\]\] from the \[\[Clan Dojo\]\]/ },
    system_railjack_constructed: { title: "Rising Tide", pattern: /The Railjack will be completed upon finishing repairs on the Engine Cowling/ },
    system_railjack_intrinsics: { title: "Railjack/Intrinsics", pattern: /Players can access their Intrinsics via the \[\[Dry Dock\]\] console/ },
    system_railjack_market_acquired: { title: "Railjack/Main", pattern: /purchasing the \[\[Starter Railjack Bundle\]\] in the \[\[Market\]\] for \{\{pc\|175\}\}, containing a fully built Railjack/ },
    system_railjack_owned: { title: "Rising Tide", pattern: /Players can enter the completed Railjack and inspect its interior/ },
    system_railjack_reliquary_drive_installed: { title: "Rising Tide", pattern: /With the Void Key recovered, the Tenno inserts it into the Reliquary Drive, making the Railjack fully operational\./ },
    system_rank30_warframe_eligible: { title: "Sortie", pattern: /Only rank 30 Warframes or a \[\[Mastery Rank\]\] 30 player whose Warframe has been \[\[Polarization\|polarized\]\] once can be used in Sorties/ },
    activity_circuit_completed: { title: "The Steel Path", pattern: /\[\[The Circuit\]\]\) in normal mode/ },
    activity_circuit_steel_path: { title: "The Steel Path", pattern: /\[\[The Circuit\]\] has its own set of Steel Path rewards/ },
    activity_duviri_experience_completed: { title: "The Steel Path", pattern: /completed .*\(The Duviri Experience,/ },
    activity_duviri_lone_story_completed: { title: "The Steel Path", pattern: /The Lone Story and \[\[The Circuit\]\]\) in normal mode/ },
    activity_duviri_steel_path: { title: "The Steel Path", pattern: /To unlock The Steel Path also in \[\[Duviri\]\]/ },
    system_eris_junction_focus_lens: { title: "Star Chart", pattern: /\[\[Eris Junction\]\] task "Equip a \[\[Focus Lens\]\]"/ },
    system_necramech_unlocked: { title: "Necramech", pattern: /summon their Necramech for use on open-world \[\[Landscape\|Landscapes\]\]/ },
};

function isVisibleExportRow(entry: PublicExportCatalogEntry): boolean {
    const { rec, localizedName } = entry;
    return Boolean(localizedName && !localizedName.startsWith("/Lotus/") && !rec.agentAliasTarget
        && rec.secret !== true && rec.codexSecret !== true && rec.excludeFromCodex !== true && rec.hidden !== true);
}

function hasPositiveMarketPrice(rec: Record<string, unknown>): boolean {
    const plat = rec.platinumCost;
    const credits = rec.creditsCost;
    const platValid = plat === undefined || (typeof plat === "number" && Number.isFinite(plat) && plat > 0);
    const creditsValid = credits === undefined || (typeof credits === "number" && Number.isFinite(credits) && credits > 0);
    if (!platValid || !creditsValid) return false;
    return (typeof plat === "number" && plat > 0) || (typeof credits === "number" && credits > 0);
}

function marketExportReleaseQuote(
    identity: EvidenceIdentity,
    idx: PrimaryCorpusIndex,
    source: PublicExportQuoteIndex,
    resolveToCanonicalId: (rawId: string | null | undefined) => string | null,
    aliases: readonly string[],
): EvidenceQuote | null {
    const { canonicalId, displayName, gamePath } = identity;
    if (!gamePath.startsWith("/Lotus/")) return null;
    const entry = idx.peByPath.get(gamePath);
    if (!entry || entry.path !== gamePath) return null;
    const { file, rec, localizedName } = entry;
    if (rec.secret === true || rec.codexSecret === true || rec.hidden === true || rec.agentAliasTarget) return null;
    if (rec.introducedAt !== undefined && (typeof rec.introducedAt !== "number" || !Number.isFinite(rec.introducedAt)
        || rec.introducedAt > source.snapshotUnixSeconds)) return null;
    const drifterFacialHair = canonicalId === `items:${gamePath}` && file === "ExportCustoms.json"
        && gamePath.startsWith("/Lotus/Upgrades/Skins/Operator/Beards/") && entry.localizedDescription === "Facial hair for Drifter.";
    const defaultUnlock = drifterFacialHair && rec.alwaysAvailable === true;
    if (!defaultUnlock && (rec.excludeFromMarket === true || !hasPositiveMarketPrice(rec))) return null;

    const raw = source.row(entry);
    if (!raw) return null;
    if (drifterFacialHair && resolveToCanonicalId(gamePath) === canonicalId) {
        return { record: source.record(identity, entry, raw), alias: gamePath };
    }

    const dispKey = literalName(displayName);
    if (!dispKey || GENERIC_TITLES[dispKey]) return null;

    if (file === "ExportRecipes.json") {
        if (resolveToCanonicalId(entry.path) !== canonicalId) return null;
        const resultType = rec.resultType;
        if (typeof resultType !== "string" || !resultType.startsWith("/Lotus/")) return null;
        if (isNonPlayableCatalogRecord(resultType)) return null;
        const resultEntry = idx.peByPath.get(resultType);
        if (!resultEntry || !resultEntry.localizedName || resultEntry.localizedName.startsWith("/Lotus/")) return null;
        if (resultEntry.rec.secret === true || resultEntry.rec.codexSecret === true
            || resultEntry.rec.hidden === true || resultEntry.rec.agentAliasTarget) {
            return null;
        }
        const { num } = rec;
        if (typeof num !== "number" || !Number.isSafeInteger(num) || num < 1) return null;
        const resultKey = literalName(resultEntry.localizedName);
        if (!resultKey || GENERIC_TITLES[resultKey]) return null;
        const expected = `${resultKey} blueprint`;
        const matchesTitle = [displayName, ...aliases].some((label) => {
            const normalized = literalName(label);
            return normalized === expected || (num > 1 && normalized === `${num}x ${expected}`);
        });
        if (!matchesTitle) return null;
        // Different batch sizes can have the same output name. Quote the
        // individually priced recipe key, not a synthesized blueprint title.
        return { record: source.record(identity, entry, raw), alias: entry.path };
    }

    if (!localizedName || localizedName.startsWith("/Lotus/")) return null;
    const locKey = literalName(localizedName);
    if (!locKey || GENERIC_TITLES[locKey] || idx.peLocalizedNameCounts.get(locKey) !== 1) return null;
    if (dispKey !== locKey) return null;

    const excerpt = `${localizedName}\n${raw}`;
    if (!mentionsQuoteName(excerpt, displayName)) return null;
    return { record: source.record(identity, entry, excerpt) };
}

function exportReleaseQuote(
    identity: EvidenceIdentity,
    idx: PrimaryCorpusIndex,
    source: PublicExportQuoteIndex,
    exactItem: PublicExportCatalogEntry | null,
    aliases: readonly string[],
    corpus: OnlineAcquisitionCorpus,
): EvidenceQuote | null {
    const { canonicalId, displayName, gamePath } = identity;
    const name = literalName(displayName);
    const localize = (value: unknown) => typeof value === "string" ? source.dictEn[value] ?? value : "";
    let entry = exactItem;
    let localized = entry?.localizedName ?? "";
    let alias: string | undefined;
    let rank: string | null = null;
    let scope: "name" | "systemName" = "name";
    if (canonicalId.startsWith("modsets:")) {
        const set = idx.peModSetMembers.get(gamePath);
        let members = set?.filter(isVisibleExportRow);
        let distribution: string | null = null;
        if (set && /\/(?:Umbra|Sacrifice)SetMod$/.test(gamePath)) {
            // Reward Mods can be hidden in the Codex despite being awarded by
            // the quest. Require the pinned walkthrough to name every member.
            const page = corpus.getPageObservation("warframe_wiki", "The Sacrifice");
            const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Confront Umbra: Tycho, Lua");
            const payout = section?.wikitext.split("\n").find((line) => line.includes("pre-installed with the mods")
                && set.every(({ localizedName }) => mentionsQuoteName(line, localizedName)));
            if (validWikiPage(page) && payout) {
                members = set;
                distribution = `${page.permanentUrl}: ${payout}`;
            }
        }
        if (!members || members.length < 2) return null;
        const rows = members.map((member) => source.row(member)?.split("\n").find((line) => line.trimStart().startsWith('"modSet":')));
        if (rows.some((line) => !line)) return null;
        // The set ID is an exact export identity, not a synthetic display label.
        const excerpt = members.map((member, i) => `${member.localizedName}\n${JSON.stringify(member.path)}\n${rows[i]}`).join("\n\n");
        const record = source.record(identity, members[0]!, excerpt);
        if (distribution) record.limitations.push(`Public distribution is separately documented by The Sacrifice at ${distribution}`);
        return { record, alias: gamePath };
    }
    if (canonicalId.startsWith("syndicate:") || /^prereq:syndicate_.*_rank\d+$/.test(canonicalId)) {
        const tag = gamePath.replace(/^syndicate_/, "");
        const rankMatch = tag.match(/^(.*)_rank(\d+)$/);
        entry = idx.peSyndicates.get(RELEASED_SYNDICATE_KEYS[rankMatch?.[1] ?? tag] ?? "") ?? null;
        if (!entry) return null;
        localized = entry.localizedName;
        if (rankMatch) {
            const rankName = displayName.match(/: Rank (\d+) \((.+)\)$/i);
            const titles = Array.isArray(entry.rec.titles) ? entry.rec.titles as Array<{ level: number; name?: string }> : [];
            const title = titles.find(({ level, name: value }) => level === Number(rankMatch[2]) && value && rankName
                && rankName[1] === rankMatch[2] && literalName(localize(value)) === literalName(rankName[2]!));
            if (!title?.name) return null;
            rank = title.name;
            alias = rank;
        } else if (literalName(localized) !== name) return null;
    } else if (canonicalId.startsWith("starchart:") || /^prereq:(?:hub_|junction_|system_.*proxima)/.test(canonicalId)) {
        // The title may refer to a single hub/node, or to the system field on
        // a visible mission node. Never resolve a Junction by its target alone.
        const feature = PUBLIC_HUBS[gamePath.slice(4)] ?? PREREQUISITE_FEATURES[gamePath] ?? displayName;
        const key = literalName(feature);
        const junction = displayName.match(/^Junction: (.+) → (.+)$/);
        if (junction) {
            const [, from, to] = junction;
            entry = idx.peRegions.find((row) => row.rec.nodeType === 7 && isVisibleExportRow(row)
                && literalName(row.localizedName) === `${literalName(to!)} junction`
                && literalName(localize(row.rec.systemName)) === literalName(from!)) ?? null;
        } else {
            entry = idx.peRegions.find((row) => isVisibleExportRow(row) && literalName(row.localizedName) === key
                && (!gamePath.startsWith("hub") || row.rec.nodeType === 3)) ?? null;
        }
        if (!entry && !gamePath.startsWith("hub") && !displayName.startsWith("Junction: ")) {
            entry = idx.peRegions.find((row) => typeof row.rec.missionType === "string" && row.rec.hidden !== true
                && literalName(localize(row.rec.systemName)) === key) ?? null;
            scope = "systemName";
        }
        if (!entry) return null;
        localized = scope === "name" ? entry.localizedName : localize(entry.rec.systemName);
        // A locale key avoids claiming that the hub/region and the planner
        // access predicate are aliases of one another.
        if (literalName(localized) !== name) alias = typeof entry.rec[scope] === "string" ? entry.rec[scope] : undefined;
    } else if (canonicalId.startsWith("prereq:quest_")) {
        const matches = idx.peQuestChains.get(name)?.filter(isVisibleExportRow);
        entry = matches?.length === 1 ? matches[0]! : null;
        localized = entry?.localizedName ?? "";
    } else if (!entry || !isVisibleExportRow(entry) || GENERIC_TITLES[name]
        || ![displayName, ...aliases].some((label) => literalName(label) === literalName(localized))) {
        return null;
    }
    if (!entry) return null;
    const raw = source.row(entry);
    if (!raw) return null;
    let excerpt = `${localized}\n${raw}`;
    if (rank) {
        const rankAt = raw.indexOf(JSON.stringify(rank));
        const start = raw.lastIndexOf("{", rankAt);
        const end = raw.indexOf("\n            }", rankAt);
        if (rankAt < 0 || start < 0 || end < 0) return null;
        excerpt = `${localized}\n${localize(rank)}\n${raw.slice(start, end + 14)}`;
    } else if (entry.file === "ExportSyndicates.json") {
        // A single syndicate's offerings can themselves span several megabytes.
        excerpt = `${localized}\n${raw.split("\n").slice(0, 4).join("\n")}`;
    }
    if (![displayName, ...aliases, alias ?? ""].some((label) => mentionsQuoteName(excerpt, label))) return null;
    return { record: source.record(identity, entry, excerpt), ...(alias ? { alias } : {}) };
}

function clanRecipeReleaseQuote(
    identity: PassAFindingExportRecord, idx: PrimaryCorpusIndex, source: PublicExportQuoteIndex,
    corpus: OnlineAcquisitionCorpus, occurrencesById: ReadonlyMap<string, IndependentOpportunityOccurrence>,
): EvidenceQuote | null {
    const { canonicalId, displayName, gamePath } = identity;
    if (canonicalId !== `items:${gamePath}`) return null;
    const recipe = idx.peByPath.get(gamePath);
    if (recipe?.file !== "ExportRecipes.json" || recipe.rec.hidden === true || recipe.rec.codexSecret === true) return null;
    const { resultType, num } = recipe.rec;
    if (typeof resultType !== "string" || typeof num !== "number" || !Number.isSafeInteger(num) || num <= 0) return null;
    const result = idx.peByPath.get(resultType);
    if (!result?.localizedName || isNonPlayableCatalogRecord(resultType)) return null;
    const label = result.localizedName;
    const batch = num > 1 ? `${num}x ` : "";
    if (literalName(displayName) !== literalName(`${batch}${label} Blueprint`)) return null;
    const researchName = num > 1 ? `${label} x ${num}` : label;
    const research = idx.researchByName.get(normalizeWikiLookupKey(researchName));
    if (!research || literalName(research.name) !== literalName(researchName)) return null;
    if (!(idx.peRecipesByResult.get(resultType)?.filter(({ rec }) => rec.num === num && rec.hidden !== true && rec.codexSecret !== true).length === 1)) return null;
    const occurrence = identity.independentOpportunityIds.some((id) => {
        const grant = id.startsWith("opp:") ? occurrencesById.get(id.slice(4)) : undefined;
        return grant?.dataset === "public_export_recipes" && grant.section === "ClanDojoBlueprintReplication"
            && grant.resolutionStatus === "resolved_exact" && grant.canonicalId === canonicalId
            && grant.recipeMeta?.blueprintPath === gamePath && grant.recipeMeta.resultPath === resultType && grant.recipeMeta.outputCount === num;
    });
    if (!occurrence) return null;
    const module = corpus.getLuaModule("warframe_wiki", "Module:Research/data");
    const raw = source.row(recipe);
    if (!module?.permanentUrl || !module.revid || !module.sha256 || !raw) return null;
    const record = source.record(identity, recipe, raw);
    record.limitations.push(`The pinned research roster lists this exact ${research.lab} recipe as ${JSON.stringify(researchName)} (${module.permanentUrl}, SHA-256 ${module.sha256}).`);
    return { record, alias: gamePath };
}

function exportQuestGrantQuote(
    identity: EvidenceIdentity,
    idx: PrimaryCorpusIndex,
    source: PublicExportQuoteIndex,
    alternateStorePath: string,
    resolveToCanonicalId: (rawId: string | null | undefined) => string | null,
): EvidenceQuote | null {
    if (!identity.canonicalId.startsWith("items:")) return null;
    for (const item of [identity.gamePath, alternateStorePath]) {
        const grants = idx.peQuestGrants.get(item);
        const stageAward = idx.peQuestStageAwards.get(item);
        if (!grants && !stageAward) continue;
        const owner = resolveToCanonicalId(item);
        if (owner !== identity.canonicalId) {
            // Quest grants use StoreItems references even when that wrapper is
            // not an exported item. Never unwrap a separately defined payout.
            if (owner !== null || !item.startsWith("/Lotus/StoreItems/")
                || item.replace("/Lotus/StoreItems/", "/Lotus/") !== identity.gamePath || idx.peByPath.has(item)
                || idx.peByPath.get(identity.gamePath)?.path !== identity.gamePath
                || resolveToCanonicalId(identity.gamePath) !== identity.canonicalId) continue;
        }
        const literalKey = JSON.stringify(item);
        if (stageAward) {
            const { key, quest } = stageAward;
            const excerpt = source.row(key)?.match(/^ {8}"missionReward": \{[\s\S]*?^ {8}\}/m)?.[0];
            if (excerpt?.includes(literalKey)) {
                const record = source.record(identity, key, excerpt.trim());
                record.locator += "/missionReward";
                record.limitations.push(`The exact key is named in ${quest.file}#${quest.path}/chainStages. This is the stage's item award, not a crafting recipe.`);
                return { record, alias: item };
            }
        }
        for (const { quest, stageIndex } of grants ?? []) {
            const raw = source.row(quest);
            if (!raw) continue;
            const start = raw.indexOf('"chainStages": [');
            const end = raw.indexOf("\n        ]", start);
            if (start < 0 || end < 0) continue;
            const stages = raw.slice(start, end).matchAll(/^ {12}\{(?:\}|[\s\S]*?^ {12}\})(?=,?\r?$)/gm);
            let current = 0;
            for (const [excerpt] of stages) {
                if (current++ !== stageIndex) continue;
                if (!excerpt.includes(literalKey)) break;
                const record = { ...source.record(identity, quest, excerpt.trim()),
                    locator: `${quest.file}#${quest.path}/chainStages[${stageIndex}]` };
                return { record, alias: item };
            }
        }
    }
    return null;
}

type CodexRoster = Partial<Record<"Enemy" | "Object", Record<string, { Name?: string; Image?: string; Link?: string }>>>;

function exportScanReleaseQuote(
    identity: EvidenceIdentity, idx: PrimaryCorpusIndex, source: PublicExportQuoteIndex,
    roster: CodexRoster | null, module: WikiLuaModuleObservation | null, corpus: OnlineAcquisitionCorpus,
): EvidenceQuote | null {
    const { canonicalId, gamePath, displayName } = identity;
    if (canonicalId !== `scan:${gamePath}` || displayName !== gamePath) return null;
    const scan = idx.peScans.get(gamePath);
    if (!scan) return null;
    const { entry, group, agent } = scan;
    const count = entry.rec[group === "Object" ? "reqScans" : "codexScansRequired"];
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count <= 0 || entry.rec.hidden === true || entry.rec.excludeFromCodex === true) return null;
    let rosterProof: string | undefined;
    if (entry.rec.secret === true || entry.rec.codexSecret === true) {
        const name = entry.localizedName;
        if (idx.peScanNameCounts.get(`${group}:${literalName(name)}`) !== 1) return null;
        const hit = roster?.[group]?.[name];
        const icon = typeof entry.rec.icon === "string" ? path.posix.basename(entry.rec.icon) : "";
        const sameIcon = hit?.Image && (group === "Object"
            ? icon.replace(/^Codex/i, "").toLowerCase() === hit.Image.replace(/^Codex/i, "").toLowerCase()
            : icon.toLowerCase() === hit.Image.toLowerCase());
        const fish = group === "Object" && typeof entry.rec.name === "string"
            && ((gamePath.startsWith("/Lotus/Objects/Ostron/Wildlife/") && entry.rec.name.startsWith("/Lotus/Language/Fish/"))
                || (gamePath.startsWith("/Lotus/Objects/SolarisVenus/Wildlife/")
                    && /^\/Lotus\/Language\/SolarisVenus\/(?:Orokin|Corpus|Solaris)\w+Fish[A-Z]$/.test(entry.rec.name)));
        if (module?.permanentUrl && module.revid && module.sha256 && hit?.Name === name && (sameIcon || (fish && hit.Link === "Fishing"))) {
            rosterProof = `The pinned Wiki Codex lists ${JSON.stringify(name)} as a ${group.toLowerCase()} (${module.permanentUrl}, SHA-256 ${module.sha256}). The export scan count is quoted as reported, not as a verified current requirement.`;
        } else if (fish) {
            const page = corpus.getPageObservation("warframe_wiki", name);
            if (!validWikiPage(page) || page.resolvedTitle !== name) return null;
            const lead = page.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
            const scans = lead?.wikitext.match(/^\|\s*codex_scans\s*=\s*(\d+)\s*$/m)?.[1];
            if (!lead || Number(scans) !== count) return null;
            rosterProof = `The exact species' scan count is documented in ${page.permanentUrl} (${lead.locator}, SHA-256 ${page.sha256}).`;
        } else return null;
    }
    const raw = source.row(entry);
    const agentRow = agent && source.row(agent);
    if (!raw || (agent && !agentRow)) return null;
    const excerpt = raw.split("\n").filter((line, index) => index === 0
        || /^\s*"(?:name|icon|secret|codexSecret|reqScans|codexScansRequired)":/.test(line)).join("\n");
    const record = source.record(identity, agent ?? entry, agentRow ? `${agentRow}\n${excerpt}` : excerpt);
    if (rosterProof) record.limitations.push(rosterProof);
    if (agent) record.limitations.push("This agent references the STANDARD avatar; it is not a second independently collectible scan.");
    return { record, ...(agent && { scanAvatarPath: entry.path }) };
}

function buildScanReleaseIndex(corpus: OnlineAcquisitionCorpus): Map<string, { excerpt: string; module: WikiLuaModuleObservation }> {
    const scans = new Map<string, { excerpt: string; module: WikiLuaModuleObservation }>();
    for (const group of ["anarchs", "corpus", "fornaxdrowners", "grineer", "infestation", "narmer", "orokin",
        "scaldra", "sentient", "stalker", "sumpdazannah", "techrot", "themurmur", "unaffiliated"]) {
        const module = corpus.getLuaModule("warframe_wiki", `Module:Enemies/data/${group}`);
        if (!module?.permanentUrl || !module.revid || !module.sha256) continue;
        for (const { 0: excerpt } of module.content.matchAll(/\bGeneral\s*=\s*\{[\s\S]*?\n[ \t]*\},/g)) {
            const internal = excerpt.match(/\bInternalName\s*=\s*"(\/Lotus\/[^"\r\n]+)"/)?.[1];
            if (internal && /\bCodexSecret\s*=\s*false\b/.test(excerpt) && /\bScans\s*=\s*[1-9]\d*/.test(excerpt)
                && /\bIntroduced\s*=\s*"\d/.test(excerpt)) scans.set(internal, { module, excerpt });
        }
    }
    return scans;
}

function wikiReleaseQuote(identity: EvidenceIdentity, corpus: OnlineAcquisitionCorpus): EvidenceQuote | null {
    const { canonicalId, displayName, gamePath } = identity;
    if (canonicalId === "modsets:/Lotus/Upgrades/Mods/Sets/Alliance/AllianceSetMod" && canonicalId === `modsets:${gamePath}`) {
        const module = corpus.getLuaModule("warframe_wiki", "Module:Mods/data");
        if (!module?.permanentUrl || !module.revid || !module.sha256) return null;
        const set = corpus.getParsedLuaModule<{ Sets?: Record<string, { InternalName?: string; Name?: string; Type?: string }> }>(
            "warframe_wiki", "Module:Mods/data",
        )?.Sets?.["Kinbound Set"];
        // The internal set controller is not individually obtainable. The
        // pinned acquisition section proves release of the set it identifies.
        if (set?.InternalName !== gamePath || set.Name !== "Kinbound Set" || set.Type !== "Set") return null;
        const page = corpus.getPageObservation("warframe_wiki", set.Name);
        if (!validWikiPage(page) || page.resolvedTitle !== set.Name) return null;
        const acquisition = page.fullAcquisitionSections.find(({ heading }) => heading === "Acquisition");
        const award = acquisition?.wikitext.split("\n").find((line) => line === "*The [[Kinbound Set]] is awarded upon completion of [[Jade Shadows: Constellations]].");
        if (!acquisition || !award) return null;
        const record = wikiQuote(identity, page, acquisition, award, "release", "supports_release");
        record.limitations.push(`Exact set-controller key ${gamePath} is named Kinbound Set in ${module.permanentUrl} (SHA-256 ${module.sha256}).`);
        return { record, alias: set.Name };
    }
    if (canonicalId === "prereq:system_helminth_son_segment_access" && gamePath === "system_helminth_son_segment_access") {
        const module = corpus.getLuaModule("warframe_wiki", "Module:Vendors/data");
        if (!module?.permanentUrl || !module.revid || !module.sha256 || module.resolvedTitle !== "Module:Vendors/data") return null;
        const son = module.content.match(/^\t\tSon = \{\r?\n([\s\S]*?)^\t\t\},/m)?.[1];
        const name = son?.match(/^\s*Name = "Son",\s*$/m)?.[0].trim();
        const currency = son?.match(/^\s*Currency = "Standing",\s*$/m)?.[0].trim();
        const offer = son?.match(/^\s*\{ "Helminth Segment Blueprint", "Blueprint", 15000, 1, Prereq = 3 \},\s*$/m)?.[0].trim();
        if (!name || !currency || !offer) return null;
        return { alias: offer, record: {
            evidenceId: `check:warframe_wiki:release:${canonicalId}`, provider: "warframe_wiki",
            url: module.url, finalUrl: module.url, permanentUrl: module.permanentUrl, revision: `revid:${module.revid}`,
            retrievedAtUtc: module.retrievedAtUtc, contentSha256: module.sha256, section: "Son's Offerings",
            locator: `${module.resolvedTitle}#Son.Offerings[Helminth Segment Blueprint]`,
            exactEntityMatched: true, matchedEntityName: displayName, excerpt: `${name}\n${currency}\n${offer}`,
            evidenceRole: "supports_release", queryTerms: [gamePath, "Helminth Segment Blueprint"],
            upstreamLineage: { originFamily: "wiki_community", sharedTemplateId: module.resolvedTitle }, limitations: [],
        } };
    }
    // Dedicated pages for public systems/locations and quests; no generic item
    // title or title-only scan match may upgrade an internal object.
    let title = displayName;
    let selector = /\b(?:is|are|became)\s+(?:an? |the )?|\bintroduced\b/i;
    let required: string | null = null;
    let alias: string | undefined;
    const gate = PREREQUISITE_GATE_QUOTES[gamePath];
    if (canonicalId.startsWith("prereq:quest_") || canonicalId.startsWith("quest:")) {
        title = { Tau: "Tau (Quest)", Erra: "Erra (Quest)", Lua: "Lua (Quest)", Vessel: "Vessel (Quest)" }[displayName] ?? displayName;
        selector = /\b(?:Main|Side)\s+(?:\[\[)?Quest\b|\bis (?:a|the)\b.*\bquest\b/i;
    } else if (canonicalId.startsWith("prereq:")) {
        title = gate?.title ?? PUBLIC_HUBS[gamePath.slice(4)] ?? PREREQUISITE_FEATURES[gamePath] ?? "";
        if (!title) return null;
        if (gate) selector = gate.pattern;
        else if (literalName(title) !== literalName(displayName)) {
            alias = title.split("/").at(-1)!;
            required = alias;
        }
    } else if (canonicalId === "enemy:/Lotus/Types/Enemies/Corpus/Vip/Hyena/HyenaPackAvatar") {
        title = "Hyena Pack";
        selector = /are fought in the .*Psamathe/i;
    } else if (canonicalId === "currency:regal-aya") {
        selector = /is an in-game currency which can only be bought/i;
    } else if (canonicalId === "starchart:auto:eris-mortem") {
        selector = /becoming available on/i;
    } else if (canonicalId === "starchart:hub:relay_kuiper" || canonicalId === "starchart:hub:relay_leonov") {
        title = "Relay";
        alias = displayName.replace(/ Relay$/, "");
        required = alias;
        selector = /^\| \[\[(?:Eris|Europa)\]\] \|\| (?:Kuiper|Leonov) \|\|/;
    } else if (!/^(?:starchart|syndicate):/.test(canonicalId)) return null;

    const page = corpus.getPageObservation("warframe_wiki", title);
    if (!validWikiPage(page) || literalName(page.resolvedTitle) !== literalName(title)) return null;
    for (const section of page.fullAcquisitionSections) {
        if (BANNED_STATS_LOCATOR_RE.test(section.locator) || BANNED_OVERVIEW_LOCATOR_RE.test(section.locator)) continue;
        const lines = section.wikitext.split("\n");
        for (const line of lines) {
            if (!selector.test(line) || (required && !mentionsQuoteName(line, required))
                || /\b(?:unreleased|unimplemented|unused)\b/i.test(line)) continue;
            if (gate) alias = line.match(gate.pattern)?.[0];
            if (!alias && required === null && !mentionsQuoteName(line, displayName)
                && !(canonicalId.includes("quest") && lines.some((entry) => /^\|\s*name\s*=/.test(entry) && mentionsQuoteName(entry, displayName)))) continue;
            const identityLine = lines.find((entry) => /^\|\s*name\s*=/.test(entry) && mentionsQuoteName(entry, displayName));
            const excerpt = [identityLine && identityLine !== line ? identityLine : null, line].filter(Boolean).join("\n");
            return { record: wikiQuote(identity, page, section, excerpt, "release", "supports_release"), ...(alias ? { alias } : {}) };
        }
    }
    return null;
}

function externalPatchQuote(
    identity: EvidenceIdentity,
    idx: PrimaryCorpusIndex,
    patch: ExternalPatchlogEntry,
    excerpt: string,
    purpose: string,
    evidenceRole: ProviderEvidenceRecord["evidenceRole"],
): ProviderEvidenceRecord | null {
    const source = idx.externalPatchlogsSource;
    if (!source || !/^https:\/\/(?:www\.|forums\.)?warframe\.com\//i.test(patch.url)) return null;
    return {
        evidenceId: `check:de_patch_notes:${purpose}:${identity.canonicalId}`, provider: "de_patch_notes",
        displayLabel: patch.name, url: patch.url, finalUrl: patch.url, permanentUrl: patch.url,
        revision: `wfcd-patchlogs:sha256:${source.sha256}`, retrievedAtUtc: source.retrievedAtUtc, contentSha256: source.sha256,
        section: patch.name, locator: `DEPatchNotes#${patch.name}`, exactEntityMatched: true, matchedEntityName: identity.displayName,
        excerpt, evidenceRole, queryTerms: [identity.displayName, patch.name], upstreamLineage: { originFamily: "de_official_patch_notes" }, limitations: [],
    };
}

const AGENDUS_DELIVERY_WRAPPER_ID = "items:/Lotus/Types/Recipes/Weapons/CrpHammerShieldBlueprint";
const AGENDUS_GLAST_PATCH = "https://forums.warframe.com/topic/1276639-nightwave-prime-vault-hotfix-3061/";
const AGENDUS_GLAST_QUOTE = "Fixed the Tenet Agendus having a Mastery Rank of 0. It is now the intended Mastery Rank 14, along the same line as the other Tenet Melee weapons available from Ergo Glast.";

function reviewAdversaryDeliveryWrapper(
    identity: EvidenceIdentity, wrapper: AdversaryBlueprintWrapperInfo, idx: PrimaryCorpusIndex, source: PublicExportQuoteIndex,
): ProviderEvidenceRecord[] | null {
    const resultPath = wrapper.parentWeaponId.slice("items:".length);
    const recipe = idx.peByPath.get(identity.gamePath);
    if (wrapper.wrapperId !== `items:${identity.gamePath}` || recipe?.file !== "ExportRecipes.json"
        || recipe.rec.resultType !== resultPath || recipe.rec.excludeFromMarket !== true || recipe.rec.num !== 1
        || idx.peByPath.get(resultPath)?.file !== "ExportWeapons.json") return null;

    const ingredients = recipe.rec.ingredients;
    if (!Array.isArray(ingredients)) return null;
    const excerpt = source.row(recipe);
    if (!excerpt) return null;
    const recipeProof: ProviderEvidenceRecord = {
        ...source.record(identity, recipe, excerpt),
        evidenceId: `check:public_export:delivery-wrapper:${identity.canonicalId}`,
        evidenceRole: "supports_identity_only",
        limitations: ["The recipe key identifies the delivered weapon; this is not evidence of public blueprint issuance."],
    };
    if (ingredients.length === 0) return [recipeProof];

    // Agendus alone has a one-Salvage recipe row. The publisher names the built
    // weapon in Ergo Glast's merchandise; do not accept other nonempty recipes.
    if (wrapper.wrapperId !== AGENDUS_DELIVERY_WRAPPER_ID || ingredients.length !== 1
        || ingredients[0]?.ItemType !== "/Lotus/Types/Items/MiscItems/Salvage" || ingredients[0]?.ItemCount !== 1) return null;
    const patch = idx.externalPatchlogs.find(({ url, text }) => url === AGENDUS_GLAST_PATCH
        && text.split("\n").some(line => line.trim() === AGENDUS_GLAST_QUOTE));
    const corroboration = patch && externalPatchQuote({ ...identity, displayName: wrapper.weaponName }, idx,
        patch, AGENDUS_GLAST_QUOTE, "delivery-wrapper", "supports_identity_only");
    return corroboration ? [recipeProof, { ...corroboration, exactEntityMatched: false,
        limitations: ["Documents the built weapon, not issuance of its internal recipe key."],
    }] : null;
}

function standaloneRewardKeyQuote(identity: EvidenceIdentity, idx: PrimaryCorpusIndex): ProviderEvidenceRecord | null {
    const reward = idx.wfByPath.get(identity.gamePath);
    const digest = idx.wfFileDigests.get("All.json");
    if (reward?.rewardName !== identity.gamePath || reward.uniqueName !== identity.gamePath || !digest || !idx.wfItemsRetrievedAtUtc
        || !/^[a-f0-9]{40}$/i.test(idx.wfItemsCommitSha)) return null;
    const url = `https://raw.githubusercontent.com/WFCD/warframe-items/${idx.wfItemsCommitSha}/data/json/All.json`;
    return {
        evidenceId: `check:corroborating:delivery-wrapper:${identity.canonicalId}`, provider: "corroborating",
        displayLabel: "WFCD warframe-items (All.json)", url, finalUrl: url, permanentUrl: url,
        revision: `commit:${idx.wfItemsCommitSha}`, retrievedAtUtc: idx.wfItemsRetrievedAtUtc, contentSha256: digest,
        section: "All.json", locator: `All.json#${identity.gamePath}.rewardName`,
        exactEntityMatched: true, matchedEntityName: identity.displayName,
        excerpt: JSON.stringify({ rewardName: reward.rewardName, uniqueName: reward.uniqueName, type: reward.type }),
        evidenceRole: "supports_identity_only", queryTerms: [identity.gamePath],
        upstreamLineage: { originFamily: "wfcd_warframe_items" },
        limitations: ["Identifies the exact reward delivery key. The snapshot does not establish current payout or stand-alone ownership."],
    };
}

function reviewStandaloneDeliveryWrapper(
    identity: EvidenceIdentity,
    redirect: ItemAcquisitionDisposition & { status: "wrapper-redirect"; redirectTargetId: string },
    idx: PrimaryCorpusIndex,
    source: PublicExportQuoteIndex,
    corpus: OnlineAcquisitionCorpus,
): ProviderEvidenceRecord[] | null {
    const pinned = resolvePassBPinnedWikiSection(corpus, redirect.wikiUrl);
    if (pinned?.provider !== "warframe_wiki") return null;
    const { page, section } = pinned;
    const lines = section.wikitext.split("\n");

    const targetId = redirect.redirectTargetId;
    if (targetId === "currency:endo") {
        if (identity.gamePath !== "/Lotus/StoreItems/Upgrades/Mods/FusionBundles/RareFusionBundle"
            && identity.gamePath !== "/Lotus/Upgrades/Mods/FusionBundles/RareFusionBundle") return null;
        const core = lines.find((line) => /^\|precededby=Fusion Core$/.test(line.trim()));
        const currency = lines.find((line) => line.startsWith("{{Resource|Endo}} is a form of energy"));
        if (!core || !currency) return null;
        let keyProof: ProviderEvidenceRecord | null = null;
        if (identity.gamePath.startsWith("/Lotus/StoreItems/")) {
            keyProof = standaloneRewardKeyQuote(identity, idx);
        } else {
            const pack = idx.peByPath.get("/Lotus/Types/BoosterPacks/CommonFusionPack");
            if (pack?.file !== "ExportBoosterPacks.json" || !Array.isArray(pack.rec.components)
                || !pack.rec.components.some((component) => component?.Item === identity.gamePath && component.Amount === 1)) return null;
            const excerpt = source.row(pack);
            if (excerpt) keyProof = {
                ...source.record(identity, pack, excerpt), evidenceId: `check:public_export:delivery-wrapper:${identity.canonicalId}`,
                evidenceRole: "supports_identity_only", limitations: ["The exact FusionBundle key is a component of the pinned pack."],
            };
        }
        if (!keyProof) return null;
        const wikiProof: ProviderEvidenceRecord = {
            ...wikiQuote(identity, page, section, `${core.trim()}\n${currency.trim()}`, "delivery-wrapper", "supports_identity_only"),
            exactEntityMatched: false,
            limitations: ["Documents canonical Endo currency that superseded Fusion Cores; this delivery record is not a standalone inventory item."],
        };
        return [keyProof, wikiProof];
    }

    if (!targetId.startsWith("items:/Lotus/")) return null;
    const targetPath = targetId.slice("items:".length);
    const targetEntry = idx.peByPath.get(targetPath);
    if (!targetEntry) return null;

    if (identity.gamePath === `/Lotus/StoreItems/${targetPath.slice("/Lotus/".length)}`) {
        if (targetEntry.file !== "ExportResources.json" && targetEntry.file !== "ExportRecipes.json") return null;
        const keyProof = standaloneRewardKeyQuote(identity, idx);
        const targetExcerpt = source.row(targetEntry);
        if (!keyProof || !targetExcerpt) return null;
        const targetProof: ProviderEvidenceRecord = {
            ...source.record(identity, targetEntry, targetExcerpt),
            evidenceId: `check:public_export:delivery-wrapper-target:${identity.canonicalId}`,
            evidenceRole: "supports_identity_only",
            exactEntityMatched: false,
            limitations: [`Identifies the canonical target ${targetId} delivered by this StoreItems reward wrapper, not a separate collectible.`],
        };
        let wikiLineText = lines.find((line) => mentionsQuoteName(line, targetEntry.localizedName))?.trim();
        if (page.resolvedTitle === "Orokin Reactor" && section.heading === "Blueprint") {
            // The Blueprint section assumes the article title. Its same-revision
            // patch passage explicitly names the blueprint and Sortie award.
            const patch = page.fullAcquisitionSections.find(({ heading }) => heading === "Patch History");
            const named = patch?.wikitext.split("\n").find((line) => line.trim() === "*Orokin Reactor Blueprint added as a permanent Sortie reward.");
            const sortie = lines.find((line) => line.trim() === "*From [[Sortie]]s (2.5% chance).");
            wikiLineText = named && sortie ? `${sortie.trim()}\n\n[${patch!.locator}]\n${named.trim()}` : undefined;
        }
        if (!wikiLineText) return null;
        const wikiProof: ProviderEvidenceRecord = {
            ...wikiQuote(identity, page, section, wikiLineText, "delivery-wrapper", "supports_identity_only"),
            exactEntityMatched: false,
            limitations: [`Documents the canonical delivered item ${targetId}, not a separate StoreItems inventory record.`],
        };
        return [keyProof, targetProof, wikiProof];
    }

    const variantEntry = idx.peByPath.get(identity.gamePath);
    if (variantEntry?.file === "ExportWeapons.json" && targetEntry.file === "ExportWeapons.json"
        && variantEntry.rec.parentName === targetPath
        && variantEntry.rec.excludeFromCodex === true && variantEntry.rec.excludeFromMarket === true) {
        const variantExcerpt = source.row(variantEntry);
        if (!variantExcerpt) return null;
        const variantProof: ProviderEvidenceRecord = {
            ...source.record(identity, variantEntry, variantExcerpt),
            evidenceId: `check:public_export:delivery-wrapper:${identity.canonicalId}`,
            evidenceRole: "supports_identity_only",
            limitations: [`Identifies the hidden Conclave variant whose parentName is ${targetPath}; not separately acquired.`],
        };
        const wikiLineText = lines.find((line) => mentionsQuoteName(line, targetEntry.localizedName))?.trim();
        if (!wikiLineText) return null;
        const wikiProof: ProviderEvidenceRecord = {
            ...wikiQuote(identity, page, section, wikiLineText, "delivery-wrapper", "supports_identity_only"),
            exactEntityMatched: false,
            limitations: [`Documents acquisition of the canonical Zaw strike ${targetId}, not this Conclave projection.`],
        };
        return [variantProof, wikiProof];
    }

    return null;
}

function wikiItemReleaseQuote(
    identity: EvidenceIdentity, corpus: OnlineAcquisitionCorpus, entry: PublicExportCatalogEntry | null,
    item: WfItemsRecord | undefined, allowGroupedNameOnly: boolean,
): EvidenceQuote | null {
    if (!identity.canonicalId.startsWith("items:")) return null;
    const { gamePath, displayName } = identity;
    if (gamePath.startsWith("/Lotus/Types/Gameplay/1999Wf/Gifts/") && entry?.path === gamePath
        && entry.file === "ExportResources.json" && typeof entry.rec.name === "string" && entry.rec.name.startsWith("/Lotus/Language/Gifts/")) {
        const giftName = (name: string) => literalName(name.replace(/<RETRO_TM>|™/g, ""));
        const name = giftName(entry.localizedName);
        const page = corpus.getPageObservation("warframe_wiki", "Kinemantik Instant Messenger");
        if (name && giftName(displayName) === name && validWikiPage(page) && page.resolvedTitle === "Kinemantik Instant Messenger") {
            const section = page.fullAcquisitionSections.find(({ heading }) => heading === "KIM Profiles");
            if (section) for (const line of section.wikitext.split("\n")) {
                const label = /^\* '''(.+?)''' grants [1-9]\d* Chemistry\b/.exec(line)?.[1];
                if (!label || giftName(label) !== name) continue;
                const record = wikiQuote(identity, page, section, line, "release", "supports_release");
                return literalName(label) === literalName(displayName) ? { record }
                    : { record: { ...record, matchedEntityName: label }, alias: label };
            }
        }
    }
    const date = /^\/Lotus\/Types\/Items\/MiscItems\/PhotoboothTileDate(Lyon|Marie|Roathe)[A-Z][\w]*$/.exec(gamePath)?.[1];
    if (date && item?.uniqueName === gamePath && item.type === "Captura" && literalName(item.name) === literalName(displayName)
        && item.description === `Relive the memory of a date with ${date}.` && displayName.startsWith(`${date}'s `)) {
        const page = corpus.getPageObservation("warframe_wiki", "Kinemantik Instant Messenger");
        if (validWikiPage(page)) {
            const section = page.fullAcquisitionSections.find(({ heading }) => heading === "Dating");
            const listing = section?.wikitext.match(/^\{\|[^\n]*data-tableid="Dark Refactory Captura Date Scene Checklist"[^\n]*\n([\s\S]*?)^\|\}/m)?.[1];
            const payout = section?.wikitext.split("\n").find((line) => line.includes("The romanced Devil's Triad member can also send up to 5 [[Captura]] Date Scenes per member"));
            const row = listing?.split("\n").find((line) => line.startsWith(`| data-rowid="${displayName}" | `));
            if (section && payout && row) return { record: wikiQuote(identity, page, section, `${payout}\n${row}`, "release", "supports_release") };
        }
    }
    if (entry?.path === gamePath && entry.file === "ExportResources.json" && entry.rec.productCategory === "ShipDecorations"
        && literalName(entry.localizedName) === literalName(displayName)) {
        const archive = gamePath === "/Lotus/Types/Items/ShipDecos/NoraWolfOrnament" ? ["Saturn Six Ornament", "Wolf", "1"]
            : gamePath === "/Lotus/Types/Items/ShipDecos/NoraSeasonThreeOrnament" ? ["Glassmaker Ornament", "Crystal", "3"] : null;
        if (archive && displayName === archive[0]) {
            const page = corpus.getPageObservation("fandom_wiki", "Nightwave/Offerings");
            const lead = page?.fullAcquisitionSections.find(({ heading }) => heading === "Lead");
            const row = lead?.wikitext.split("\n").find((line) => line.includes(`[[Orbiter#Syndicate Sculptures|${archive[0]}]]<br>{{Nc|40|${archive[1]}}}<br>(Only available during Series ${archive[2]})`));
            if (validWikiPage(page) && page.resolvedTitle === "Nightwave/Offerings" && lead && row) {
                const record = wikiQuote(identity, page, lead, row.trim(), "historical_nightwave_ornament", "historical_only");
                return { record: { ...record, evidenceId: `check:fandom_wiki:nightwave_ornament:${identity.canonicalId}`,
                    provider: "fandom_wiki", displayLabel: "Warframe Wiki (Fandom archive)", upstreamLineage: { originFamily: "wiki_community" },
                    limitations: ["This is the exact season's prior Cred offering, not Nightwave's current stock."] } };
            }
        }
    }
    const bryskoBlueprint = gamePath === "/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoBlueprint" ? "Brysko Blueprint"
        : gamePath === "/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoHelmetBlueprint" ? "Brysko Neuroptics Blueprint" : null;
    if (bryskoBlueprint && (displayName === bryskoBlueprint || displayName === "Brysko Helmet Blueprint" && bryskoBlueprint === "Brysko Neuroptics Blueprint")) {
        const page = corpus.getPageObservation("warframe_wiki", "Takkatamma");
        const offer = page?.fullAcquisitionSections.find(({ heading }) => heading === "Offerings");
        const row = offer?.wikitext.split("\n").find((line) => line.startsWith("{{SynOfferBox|")
            && line.includes(`|Brysko#Crafting|${bryskoBlueprint}|${bryskoBlueprint === "Brysko Blueprint" ? "50,000" : "20,000"}|`));
        if (validWikiPage(page) && page.resolvedTitle === "Takkatamma" && offer && row) {
            const record = wikiQuote(identity, page, offer, row.trim(), "brysko_blueprint", "supports_release");
            return { record: { ...record, matchedEntityName: bryskoBlueprint }, ...(bryskoBlueprint !== displayName && { alias: bryskoBlueprint }) };
        }
    }
    if (gamePath === "/Lotus/Types/Recipes/LandingCraftRecipes/GrineerShip/SkautPrimeBlueprint" && displayName === "Skaut Prime Skin Blueprint") {
        const page = corpus.getPageObservation("warframe_wiki", "Lastbloom Signet");
        const section = page?.fullAcquisitionSections.find(({ heading }) => heading === "Item Checklist for PAGENAME");
        const item = section?.wikitext.match(/^\|- data-rowid="Skaut Prime Skin Blueprint"\r?\n\| {2}\{\{Cosmetic\|Skaut Prime Skin\}\} {2}\|\| Skin \|\| \{\{StoreTableCell\|100\|\{\{PAGENAME\}\}\}\}$/m)?.[0];
        const neressh = corpus.getPageObservation("warframe_wiki", "Chief Neressh");
        const offer = neressh?.fullAcquisitionSections.find(({ heading }) => heading === "Offerings");
        const row = offer?.wikitext.split("\n").find(line => line.trim() === "{{SynOfferBox|SkautPrimeSkin.png|Skaut|Skaut Prime Skin|100,000|Rank 5: Glaive-Friend|blueprint=1}}");
        if (validWikiPage(page) && page.resolvedTitle === "Lastbloom Signet" && section && item
            && validWikiPage(neressh) && neressh.resolvedTitle === "Chief Neressh" && offer && row) {
            const record = wikiQuote(identity, page, section, item, "skaut_prime_blueprint", "supports_release");
            record.limitations.push(`Independent blueprint form in the Standing shop: ${neressh.permanentUrl} (${offer.locator}, SHA-256 ${neressh.sha256}): ${row.trim()}`);
            return { record };
        }
    }
    if (entry?.path === gamePath && entry.file === "ExportResources.json"
        && entry.rec.parentName === "/Lotus/Types/Items/ShipDecorationLayerItem" && literalName(entry.localizedName) === literalName(displayName)) {
        const spring = gamePath === "/Lotus/Types/Items/ShipLayerCNY" && displayName === "Spring Festival Interior Decorations";
        const winter = gamePath === "/Lotus/Types/Items/ShipChristmasifier" && displayName === "Festive Interior Decorations";
        const title = spring ? "Lunar Renewal" : winter ? "Tennobaum" : null;
        const page = title && corpus.getPageObservation("warframe_wiki", title);
        if (page && validWikiPage(page) && page.resolvedTitle === title) {
            const section = page.fullAcquisitionSections.find(({ heading }) => heading === (spring ? "2016: Year of the Monkey" : "2014"));
            const lines = section?.wikitext.split("\n");
            const release = lines?.find((line) => spring
                ? line.includes("would introduce the '''Spring Festival Interior Decorations''' to the game")
                : line.includes("as a purchasable customization on the [[Market]]."));
            const row = lines?.find((line) => spring ? line.startsWith("SpringFestivalInteriorDecorations.png | Spring Festival Interior Decorations<br>{{cc|1}}")
                : line === "FestiveInteriorDecorations.png|Festive Interior [[Decorations/Orbiter Decorations#scene|Decorations]]<br>{{cc|1}}");
            if (section && release && row) return { record: wikiQuote(identity, page, section,
                `${release}\n${row}${spring ? "" : "\n[Rendered title: Festive Interior Decorations]"}`, "holiday_orbiter_scene", "supports_release") };
        }
    }
    if (!allowGroupedNameOnly) return null;
    const sources = gamePath.startsWith("/Lotus/Types/Items/ShipDecos/")
        ? ["Decorations/Orbiter Decorations", "Tau (Quest)"]
        : gamePath.startsWith("/Lotus/Types/Items/PhotoBooth/") ? ["Tau (Quest)"]
        : gamePath.startsWith("/Lotus/Types/Items/ShipFeatureItems/") ? ["Whispers in the Walls", "Rising Tide", "Archon Shard"]
        : gamePath === "/Lotus/Types/Recipes/LandingCraftRecipes/NoraShipBlueprint" ? ["Nightwave (Landing Craft)"] : [];
    for (const title of sources) {
        const page = corpus.getPageObservation("warframe_wiki", title);
        if (!validWikiPage(page)) continue;
        for (const section of page.fullAcquisitionSections) {
            const passage = section.wikitext.split("\n").find((line) => mentionsQuoteName(line, displayName)
                && (/\b(?:award(?:ed|s|ing)?|obtain(?:ed|able)?|includes?|receives?|promo code|new to cred offerings:)\b/i.test(line)
                    || /^\|reward\s*=/.test(line) || /\{\{pc\|[1-9]\d*\}\}/.test(line)));
            if (passage) return { record: wikiQuote(identity, page, section, passage, "release", "supports_release") };
        }
    }
    return null;
}

function publishedItemReleaseQuote(identity: EvidenceIdentity, idx: PrimaryCorpusIndex): EvidenceQuote | null {
    const { canonicalId, displayName } = identity;
    if (!canonicalId.startsWith("items:") || displayName.length < 6 || GENERIC_TITLES[literalName(displayName)]
        || /^(?:pistol|thrown|unique|archgun|(?:chassis|helmet|neuroptics|systems) blueprint)$/i.test(displayName)) return null;
    // Search only published known content (not every unrelated appearance of
    // common component names in a patch's fix list, legal footer, or teaser).
    for (const patch of idx.externalPatchlogs) {
        if (!patch.textLower.includes(displayName.toLowerCase())) continue;
        const match = patch.text.split("\n").find((line) => mentionsQuoteName(line, displayName)
            && !/\b(?:upcoming|unreleased|next year|unintentionally|prematurely|mistakenly|bundle preview|image description)\b/i.test(line)
            && (literalName(line) === literalName(displayName) || /\b(?:added|available|obtain|reward|purchase|fixed|awarded|unlocked)\b/i.test(line)));
        if (!match) continue;
        const record = externalPatchQuote(identity, idx, patch, match, "release", "supports_release");
        if (record) return { record };
    }
    return null;
}

function extractWikiSectionSnippet(
    page: WikiPageObservation | undefined,
    headingRegex: RegExp,
    needle: string | null,
    maxLen = 480,
): { locator: string; text: string } | null {
    if (!page) return null;
    for (const sec of page.fullAcquisitionSections) {
        if (
            BANNED_STATS_LOCATOR_RE.test(sec.locator) ||
            /^(stats|rank[_ -]?table|ranks|characteristics|max[_ -]?rank)$/i.test(sec.heading.trim())
        ) {
            continue;
        }
        if (!headingRegex.test(sec.headingPath)) continue;
        const clean = sec.plainText.replace(/\s+/g, " ").trim();
        if (!clean) continue;
        if (needle) {
            const idx = clean.toLowerCase().indexOf(needle.toLowerCase());
            if (idx === -1) continue;
            const start = Math.max(0, idx - 80);
            return {
                locator: `${page.resolvedTitle}#${sec.anchor || sec.heading}`,
                text: clean.slice(start, Math.min(clean.length, start + maxLen)).trim(),
            };
        }
        return {
            locator: `${page.resolvedTitle}#${sec.anchor || sec.heading}`,
            text: clean.slice(0, maxLen).trim(),
        };
    }
    return null;
}

function buildIndependentWikiLuaFlags(
    corpus: OnlineAcquisitionCorpus,
    provider: WikiProviderId,
): Map<string, { name: string; ignoreEntry: boolean; introduced: string | null; tradable: boolean | null; isFlawed: boolean }> {
    const out = new Map<
        string,
        { name: string; ignoreEntry: boolean; introduced: string | null; tradable: boolean | null; isFlawed: boolean }
    >();
    const modsParsed = corpus.getParsedLuaModule(provider, "Module:Mods/data");
    if (modsParsed && typeof modsParsed === "object" && "Mods" in modsParsed) {
        const modsObj = (modsParsed as { Mods?: unknown }).Mods;
        if (modsObj && typeof modsObj === "object") {
            for (const [key, val] of Object.entries(modsObj as Record<string, unknown>)) {
                if (!val || typeof val !== "object") continue;
                const rec = val as Record<string, unknown>;
                const internal = typeof rec.InternalName === "string" ? rec.InternalName : null;
                const name = typeof rec.Name === "string" ? rec.Name : key;
                const meta = {
                    name,
                    ignoreEntry: rec._IgnoreEntry === true,
                    introduced: typeof rec.Introduced === "string" ? rec.Introduced : null,
                    tradable: typeof rec.Tradable === "boolean" ? rec.Tradable : null,
                    isFlawed: rec.IsFlawed === true,
                };
                if (internal) out.set(internal, meta);
                out.set(`name:${normalizeWikiLookupKey(name)}`, meta);
            }
        }
    }
    return out;
}

function buildIndependentDeExactNameSet(corpus: OnlineAcquisitionCorpus): Set<string> {
    const set = new Set<string>();
    for (const row of corpus.getDeDropRows()) {
        const cleaned = row.rawItemCell.replace(/^\d+\s*x\s+/i, "").trim();
        if (cleaned) set.add(normalizeWikiLookupKey(cleaned));
    }
    return set;
}

interface HarvestedLuaIntroducedEntry {
    provider: WikiProviderId;
    moduleTitle: string;
    revid: number | null;
    url: string;
    permanentUrl: string | null;
    sha256: string;
    retrievedAtUtc: string;
    introduced: string;
    entityKey: string;
    internalName: string | null;
    snippet: string;
}

interface HarvestedLuaIntroducedIndex {
    byInternalName: Map<string, HarvestedLuaIntroducedEntry>;
    byNormAndIntro: Map<string, HarvestedLuaIntroducedEntry>;
    byNorm: Map<string, HarvestedLuaIntroducedEntry>;
}

function buildHarvestedLuaIntroducedIndex(corpusDir: string): HarvestedLuaIntroducedIndex {
    const byInternalName = new Map<string, HarvestedLuaIntroducedEntry>();
    const byNormAndIntro = new Map<string, HarvestedLuaIntroducedEntry>();
    const byNorm = new Map<string, HarvestedLuaIntroducedEntry>();

    const providers: WikiProviderId[] = ["warframe_wiki", "fandom_wiki"];
    for (const provider of providers) {
        const luaPath = path.join(corpusDir, provider, "lua-modules.v1.json.gz");
        if (!fs.existsSync(luaPath)) continue;
        const doc = readGzipJson<{
            modules: Array<{
                title: string;
                resolvedTitle?: string;
                revid: number | null;
                url: string;
                permanentUrl: string | null;
                sha256: string;
                retrievedAtUtc: string;
                content: string;
            }>;
        }>(luaPath);

        const NESTED_SUBTABLE_KEYS = /^(?:Attacks|Drops|Stats|Traits|Tags|Components|Parts|Rewards|Locations|Missions|Patchlogs|Overrides|Colors|Polarities|Augments|Normal Attack|Heavy Attack|Charged Shot|Radial Attack|Abilities|Damage|Falloff|Upgrades|Synergies|Costs|Resources|DropsByRotation|RotationA|RotationB|RotationC|Build|Vaulted|Unvaulted|Incarnon|Genesis|Evolutions|Modifiers|Effects|Passives|Conditions|Requirements|Variants|Aliases|Categories|Icons|Images|Sounds|Quotes|Notes|Trivia|History|Sources|Vendors|Offerings|Bounties|Relics|Prime|Conclave|Exilus|Stance|Aura|Health|Shield|Armor|Energy|Sprint|Progenitor|Valence|Default|Primary|Secondary|Melee|Archwing|Companion|Sentinel|Warframe|Operator|Drifter|Necramech|Railjack|KDrive|Plexus|Parazon|General|IgnoreEntry)$/i;

        for (const mod of doc.modules ?? []) {
            const modTitle = mod.resolvedTitle || mod.title || "";
            // Never cite personal user Sandbox Lua modules as canonical release evidence
            if (/^Module:Sandbox\//i.test(modTitle) || /^Module:User:/i.test(modTitle)) continue;
            const content = mod.content ?? "";
            if (!content.includes("Introduced")) continue;
            const lines = content.split("\n");
            let currentKey: string | null = null;
            let currentName: string | null = null;
            let currentInternal: string | null = null;
            let keyLineIdx = -1;
            let pendingIntro: string | null = null;
            let pendingIntroLine = "";

            const flush = () => {
                if (!pendingIntro || (!currentKey && !currentName && !currentInternal)) {
                    pendingIntro = null;
                    pendingIntroLine = "";
                    return;
                }
                if (/^tba$/i.test(pendingIntro.trim())) {
                    pendingIntro = null;
                    pendingIntroLine = "";
                    return;
                }
                const entityKey = currentName ?? currentKey ?? currentInternal ?? modTitle;
                const keyHeader = keyLineIdx >= 0 ? lines[keyLineIdx]!.trim() : "";
                // Include keyHeader only when it matches currentName (when Name is present) or currentKey (when Name is absent)
                const keyMatchesEntity = Boolean(
                    keyHeader
                    && (currentName
                        ? keyHeader.toLowerCase().includes(currentName.toLowerCase())
                        : Boolean(currentKey && keyHeader.includes(currentKey))),
                );
                const snippetParts = [
                    keyMatchesEntity ? keyHeader : "",
                    currentName ? `Name = "${currentName}"` : "",
                    currentInternal ? `InternalName = "${currentInternal}"` : "",
                    pendingIntroLine.trim(),
                ].filter(Boolean);
                const rec: HarvestedLuaIntroducedEntry = {
                    provider,
                    moduleTitle: modTitle,
                    revid: mod.revid ?? null,
                    url: mod.url,
                    permanentUrl: mod.permanentUrl ?? mod.url,
                    sha256: mod.sha256,
                    retrievedAtUtc: mod.retrievedAtUtc,
                    introduced: pendingIntro.trim(),
                    entityKey,
                    internalName: currentInternal,
                    snippet: `${modTitle}: ${snippetParts.join(" | ")}`.slice(0, 360),
                };
                if (currentInternal && !byInternalName.has(currentInternal)) {
                    byInternalName.set(currentInternal, rec);
                }
                for (const label of [currentKey, currentName]) {
                    if (!label) continue;
                    const nk = normalizeWikiLookupKey(label);
                    const composite = `${nk}::${rec.introduced.toLowerCase()}`;
                    if (!byNormAndIntro.has(composite)) byNormAndIntro.set(composite, rec);
                    if (!byNorm.has(nk)) byNorm.set(nk, rec);
                }
                pendingIntro = null;
                pendingIntroLine = "";
            };

            for (let i = 0; i < lines.length; i++) {
                const line = lines[i]!;
                const bracketKeyM = line.match(/^\s*\["([^"]+)"\]\s*=\s*\{/);
                // Also recognize unquoted Lua identifier keys (e.g. "\tLavos = {", "\t\tJackal = {", "\t\t\tDrifter = {")
                const bareKeyM = !bracketKeyM ? line.match(/^(?:\t{1,4}| {2,16})([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\{\s*$/) : null;
                const rawCandidate = (bracketKeyM?.[1] ?? bareKeyM?.[1] ?? "").trim();
                if (rawCandidate && !NESTED_SUBTABLE_KEYS.test(rawCandidate)) {
                    flush();
                    currentKey = rawCandidate;
                    currentName = null;
                    currentInternal = null;
                    keyLineIdx = i;
                }
                const nameM = line.match(/\bName\s*=\s*"([^"]+)"/);
                if (nameM) currentName = nameM[1]!;
                const intM = line.match(/\bInternalName\s*=\s*"([^"]+)"/);
                if (intM) currentInternal = intM[1]!;
                const introM = line.match(/\bIntroduced\s*=\s*"([^"]+)"/);
                if (introM) {
                    pendingIntro = introM[1]!;
                    pendingIntroLine = line;
                }
            }
            flush();
        }
    }
    return { byInternalName, byNormAndIntro, byNorm };
}

function isLuaModuleCompatibleWithCanonicalId(canonicalId: string, moduleTitle: string): boolean {
    if (canonicalId.startsWith("prereq:")) {
        return /^Module:Quests\//i.test(moduleTitle);
    }
    if (canonicalId.startsWith("challenge:")) {
        return /^Module:(?:Achievements|Challenges)/i.test(moduleTitle);
    }
    if (canonicalId.startsWith("ability:")) {
        return /^Module:Ability\//i.test(moduleTitle);
    }
    if (canonicalId.startsWith("enemy:") || canonicalId.startsWith("scan:")) {
        return /^Module:Enemies\//i.test(moduleTitle);
    }
    if (canonicalId.startsWith("mods:")) {
        return /^Module:(?:Mods|Avionics|Focus)/i.test(moduleTitle);
    }
    if (canonicalId.startsWith("arcanes:")) {
        return /^Module:Arcane\//i.test(moduleTitle);
    }
    if (canonicalId.startsWith("relic:") || canonicalId.startsWith("relics:")) {
        return /^Module:Void\//i.test(moduleTitle);
    }
    return true;
}

function lookupHarvestedLuaIntroduced(
    idx: HarvestedLuaIntroducedIndex,
    canonicalId: string,
    gamePath: string | null,
    displayName: string,
    aliases: readonly string[],
    expectedUpdate: string,
): HarvestedLuaIntroducedEntry | null {
    const expLower = expectedUpdate.trim().toLowerCase();
    if (gamePath) {
        const direct = idx.byInternalName.get(gamePath);
        if (direct && direct.introduced.toLowerCase() === expLower && isLuaModuleCompatibleWithCanonicalId(canonicalId, direct.moduleTitle)) {
            return direct;
        }
    }
    const candidates = [
        displayName,
        ...aliases,
        displayName.replace(/\s+Blueprint$/i, ""),
        displayName.replace(/\s*\(Flawed\)$/i, ""),
    ];
    for (const c of candidates) {
        if (!c || c.trim().length === 0) continue;
        const nk = normalizeWikiLookupKey(c);
        const exact = idx.byNormAndIntro.get(`${nk}::${expLower}`);
        if (!exact) continue;
        // Reject cross-kind Lua module matches and conflicting InternalName paths
        if (!isLuaModuleCompatibleWithCanonicalId(canonicalId, exact.moduleTitle)) continue;
        if (gamePath && exact.internalName && exact.internalName !== gamePath) continue;
        return exact;
    }
    if (gamePath) {
        const direct = idx.byInternalName.get(gamePath);
        if (direct && isLuaModuleCompatibleWithCanonicalId(canonicalId, direct.moduleTitle)) return direct;
    }
    return null;
}

const RETIRED_WIKI_PAGE_BY_PATH_PATTERN: ReadonlyArray<{
    test: (canonicalId: string, gamePath: string, displayName: string) => boolean;
    wikiTitle: string;
    preferSection?: RegExp;
    honoriaInternalName?: boolean;
}> = [
    {
        test: (_id, gp) =>
            /\/BoosterPacks\/(?:Common|Uncommon|Rare|PremiumUncommon|PremiumRare)ArtifactPack$/.test(gp)
            || /\/BoosterPacks\/Single(?:Common|Rare)Artifact$/.test(gp),
        wikiTitle: "Mod Pack",
        preferSection: /Patch_History|Lead/i,
    },
    {
        test: (_id, gp) => /\/BoosterPacks\/(?:Common|Uncommon|Rare|PremiumUncommon|PremiumRare|UltraRare)FusionPack$/.test(gp),
        wikiTitle: "Fusion Core",
        preferSection: /Lead/i,
    },
    {
        test: (_id, gp) => gp === "/Lotus/Types/BoosterPacks/RandomKey",
        wikiTitle: "Void Key Pack",
        preferSection: /Lead/i,
    },
    {
        test: (_id, gp) => gp.includes("/OrokinTowerKeys/") || /\/Keys\/Orokin(?:Capture|Defense|MobileDefense|TowerSurvivalT3)?Key[A-E]?$/.test(gp),
        wikiTitle: "Void Keys",
        preferSection: /Lead/i,
    },
    {
        test: (_id, gp) => gp === "/Lotus/Types/Keys/VeyHekKey",
        wikiTitle: "Vay Hek Frequency Triangulator",
        preferSection: /Acquisition|Lead/i,
    },
    {
        test: (_id, gp) => /\/(?:VayHekCoordinateFragment[A-D]|HekNavCode)$/.test(gp),
        wikiTitle: "Beacons (Prosecutor)",
        preferSection: /Lead|Notes|Patch/i,
    },
    {
        test: (_id, gp) => /(?:Alpha|Beta|Stable)Corruptor(?:Resource)?$/.test(gp),
        wikiTitle: "Corruptor",
        preferSection: /Lead/i,
    },
    {
        test: (_id, gp) => /\/Titles\/(?:AllLegacyTrialsTitle|GrineerTrialsTitle|GrineerNightmareTrialsTitle|GolemTrialsTitle)$/.test(gp),
        wikiTitle: "Trial",
        preferSection: /Lead|Rewards/i,
        honoriaInternalName: true,
    },
    { test: (_id, gp) => /\/Restoratives\/SelfHealSmall$/.test(gp), wikiTitle: "Small Health Restore", preferSection: /Lead/i },
    { test: (_id, gp) => /\/Restoratives\/TeamHeal$/.test(gp), wikiTitle: "Team Heal", preferSection: /Lead/i },
    { test: (_id, gp) => /\/Restoratives\/SelfShieldHeal$/.test(gp), wikiTitle: "Shield Restore", preferSection: /Lead/i },
    { test: (_id, gp) => /\/Restoratives\/SelfPistolAmmo$/.test(gp), wikiTitle: "Pistol Ammo Box", preferSection: /Lead/i },
    { test: (_id, gp) => /\/Restoratives\/SelfRifleAmmo$/.test(gp), wikiTitle: "Rifle Ammo Box", preferSection: /Lead|Notes/i },
    { test: (_id, gp) => /\/Restoratives\/SelfShotgunAmmo$/.test(gp), wikiTitle: "Shotgun Ammo Box", preferSection: /Lead/i },
    { test: (_id, gp) => /\/Restoratives\/SelfSniperAmmo$/.test(gp), wikiTitle: "Sniper Ammo Box", preferSection: /Lead/i },
    { test: (_id, gp) => /\/Sentinels\/SentinelPrecepts\/(?:Striker|BoomStick)$/.test(gp), wikiTitle: "Striker", preferSection: /Lead|Patch/i },
    { test: (_id, gp) => /\/Sentinels\/SentinelPrecepts\/SwiftDeth$/.test(gp), wikiTitle: "Swift Deth", preferSection: /Lead|Patch/i },
    { test: (_id, gp) => /\/Sentinels\/SentinelPrecepts\/(?:Retarget|TnCrossAttack)$/.test(gp), wikiTitle: "Retarget", preferSection: /Lead|Patch/i },
    { test: (_id, gp) => /\/Sentinels\/SentinelPrecepts\/Warrior$/.test(gp), wikiTitle: "Warrior", preferSection: /Lead|Patch/i },
    { test: (_id, gp) => /\/Kubrow\/ChargerFinisherMod$/.test(gp), wikiTitle: "Helminth Ferocity", preferSection: /Lead|Notes/i },
    { test: (_id, gp) => /\/Rifle\/Beginner\/WeaponAmmoMaxModBeginner$/.test(gp), wikiTitle: "Flawed Mods", preferSection: /Notes|Patch/i },
    { test: (id, _gp, name) => id === "relic:meso/v20" || /\bMeso V20\b/i.test(name), wikiTitle: "Meso V20", preferSection: /Patch_History|Lead/i },
    { test: (_id, gp) => /\/Keys\/CorpusCaptureKey$/.test(gp), wikiTitle: "Corpus Void Key", preferSection: /Lead|Acquisition|Patch_History/i },
];

const HARVESTED_RET_MARKER_RE = /(\b(retired|removed|discontinued|no longer obtainable|no longer available|permanently removed|ended|replaced|succeededbysince)\b|\{\{\s*(?:Archived|NotAvailable)\b)/i;

interface HistoricalRouteSource {
    title: string;
    sourceName?: string;
    distribution: RegExp;
    retirement: RegExp;
}

const HISTORICAL_ROUTE_SOURCES: Readonly<Record<string, HistoricalRouteSource>> = {
    "data:unobtainable/founders": {
        title: "Founders", sourceName: "Founders", distribution: /! scope="row".*(?:Excalibur Prime|Skana Prime|Lato Prime)/i,
        retirement: /The Founders program has ended on November 1st 2013/i,
    },
    "data:events/scarlet-spear": {
        title: "Operation: Scarlet Spear", distribution: /currency that can be gained|^OpLink\.png\|link=OpLink\|OpLink/i,
        retirement: /is an event released .* and ended on/i,
    },
    "data:events/arid-fear": {
        title: "Corpus Void Key", sourceName: "Operation: Arid Fear", distribution: /was obtained|were gained|could only be gained/i,
        retirement: /Operation: Arid Fear ended/i,
    },
    "data:key/operation-orphix-venom": {
        title: "Operation: Orphix Venom", distribution: /Lavos.*(?:Blueprint|parts)/i,
        retirement: /(?:\b(?:event|operation)\b.{0,35}\bended\b|\{\{Archived)/i,
    },
    "data:resourcebyavatar/j3-jordas-golem": {
        title: "Trial", sourceName: "J3 Jordas Golem", distribution: /Jordas Verdict/i,
        retirement: /\bTrial.*missions were retired indefinitely/i,
    },
};

function resolveHistoricalRouteQuote(
    identity: EvidenceIdentity,
    route: AcquisitionRoute,
    corpus: OnlineAcquisitionCorpus,
    aliases: readonly string[],
): PassBHistoricalEvidence | null {
    const quoteNames = [identity.displayName, ...aliases.filter((alias) => !alias.startsWith("/") && !alias.includes(":/Lotus/"))];
    let alias: string | undefined;
    let spec = HISTORICAL_ROUTE_SOURCES[route.sourceId];
    if (route.sourceId === "data:nightwave/rank-reward" && / Cred$/i.test(identity.displayName)) {
        const series = identity.displayName.replace(/ Cred$/i, "").replace(/\bVol\. (\d+)/i, "Volume $1")
            .replace(/\s+/g, " ").replace(/Intermission (i{1,3})$/i, (_text, roman: string) => `Intermission ${roman.toUpperCase()}`)
            .replace(/Dreams Of The Dead/i, "Dreams of the Dead");
        if (!/^(?:Nora's (?:Mix|Choice)|Intermission [IV]+$)/i.test(series)) return null;
        const currency = `${series} Cred`;
        if (literalName(currency) !== literalName(identity.displayName)) {
            alias = currency;
            quoteNames.push(alias);
        }
        spec = { title: `Nightwave/${series}`, sourceName: "Nightwave", distribution: /using \{\{Nc\|.*\}\} as currency/i,
            retirement: /\bbegan on\b.*\bended on\b/i };
    } else if (route.id.startsWith("route:solstice-reward/")) {
        const gift = route.sourceId === "data:event/gift-from-the-lotus";
        spec = identity.displayName === "Broca Solstice Syandana"
            ? { title: "Tennobaum", distribution: /^BrocaSolsticeSyandana\.png\|\[\[Broca Solstice Syandana\]\]/, retirement: /Tennobaum 2025.*ended/i }
            : { title: identity.displayName, sourceName: gift ? "Gift from the Lotus" : "Tennobaum",
                distribution: gift ? /Obtained from a \[\[Gift from the Lotus\]\] alert/i : /\[\[Tennobaum[^\]]*\]\].*(?:Reward|rewards?)|reward.*\[\[Tennobaum/i,
                retirement: /(?:Tennobaum|Gift from the Lotus).*(?:\bended\b|\bno longer available\b)/i };
    } else if (route.sourceId === "data:market/prime-access" && route.id.startsWith("route:prime-syandana/")) {
        spec = { title: identity.displayName, sourceName: "Prime Access", distribution: /(?:purchasing|purchase|obtained from|included in).*Prime Access/i,
            retirement: /Prime Access.*(?:\bended\b|\bno longer available\b)|(?:\bended\b|\bno longer available\b).*Prime Access/i };
    } else if (route.sourceId === "data:events/arid-fear" && identity.gamePath.endsWith("/CaptureKeyBlueprint")) {
        alias = "Corpus Void Key's blueprint";
        quoteNames.push(alias);
    } else if (route.sourceId.startsWith("data:legacy/railjack-resource/") && !/ Blueprint$/i.test(identity.displayName)) {
        spec = { title: identity.displayName, distribution: /(?:resource|component).*(?:from|can be|obtained)/i,
            retirement: /^\*Removed from (?:Railjack )?drop tables\./i };
    } else if (route.sourceId === "data:unobtainable/legacy" && !spec) {
        // The original route may point at an item article or the historical
        // event itself. Its metadata is only a lookup hint; never quote it.
        const url = route.rewardAlias.evidence.sourceUrl;
        const titlePath = url?.match(/^https:\/\/wiki\.warframe\.com\/w\/([^?#]+)/)?.[1];
        if (!titlePath) return null;
        spec = { title: decodeURIComponent(titlePath).replaceAll("_", " "),
            distribution: /\b(?:obtained|obtained from|gained|awarded|reward|event|operation|acquisition)\b/i,
            retirement: /^\s*\{\{(?:Archived|NotAvailable)\b|\b(?:event|operation)\b[^.;]{0,55}\bended\b|\bno longer (?:obtainable|available)\b/i };
    }
    if (!spec) return null;
    const page = corpus.getPageObservation("warframe_wiki", spec.title);
    if (!validWikiPage(page) || literalName(page.resolvedTitle) !== literalName(spec.title)) return null;
    const ownPage = literalName(page.resolvedTitle) === literalName(identity.displayName);
    const sectionLines = page.fullAcquisitionSections.filter(({ locator }) => !BANNED_STATS_LOCATOR_RE.test(locator));
    let distributionSection: WikiSection | undefined;
    let payout: string | undefined;
    for (const section of sectionLines) {
        if (ownPage && !/Acquisition|Rewards|Lead/.test(section.heading)) continue;
        payout = section.wikitext.split("\n").find((line) => spec.distribution.test(line)
            && (ownPage || quoteNames.some((name) => mentionsQuoteName(line, name))));
        if (payout) {
            distributionSection = section;
            break;
        }
    }
    if (!payout || !distributionSection) return null;
    const sourceName = spec.sourceName ?? page.resolvedTitle;
    const deathSection = sectionLines.find(({ wikitext }) => wikitext.split("\n").some((line) => spec.retirement.test(line) && HARVESTED_RET_MARKER_RE.test(line)));
    const closure = deathSection?.wikitext.split("\n").find((line) => spec.retirement.test(line) && HARVESTED_RET_MARKER_RE.test(line));
    // Both fragments are from this pinned page: the title, original award,
    // and exact termination text. No route field is injected into the quote.
    // A distinct historical window can be a later route, not the entity's
    // first release. Keep its evidence attached to the exact claim as well.
    const routeContext = sourceName !== page.resolvedTitle && !mentionsQuoteName(payout, sourceName)
        ? sectionLines.flatMap(({ wikitext }) => wikitext.split("\n")).find((line) => mentionsQuoteName(line, sourceName)) : null;
    const excerpt = [page.resolvedTitle, payout, routeContext].filter(Boolean).join("\n");
    const distribution = wikiQuote(identity, page, distributionSection, excerpt, `prior:${route.id}`, "supports_acquisition");
    const retirement = closure && deathSection ? wikiQuote(identity, page, deathSection,
        `${excerpt}\n${closure}`, `retirement:${route.id}`, "historical_only") : null;
    return { distribution, distributionAnchor: mentionsQuoteName(excerpt, sourceName) ? sourceName : page.resolvedTitle,
        retirement, retirementAnchor: retirement ? sourceName : null, sourceName, ...(alias ? { alias } : {}) };
}

function routeMaterialQuote(identity: EvidenceIdentity, route: AcquisitionRoute, corpus: OnlineAcquisitionCorpus): ProviderEvidenceRecord | null {
    const bundleTitle = getMarketBundleTitle(route);
    if (bundleTitle) {
        const page = corpus.getPageObservation("warframe_wiki", bundleTitle);
        if (validWikiPage(page)) {
            const offer = readWikiMarketBundleOffer(page, bundleTitle, identity.displayName);
            const section = page.fullAcquisitionSections.find(({ heading }) => heading === "Acquisition");
            if (offer && section && route.costs.length === 1 && route.costs[0]?.currencyId === "currency:platinum"
                && route.costs[0].amount === offer.amount) {
                const listing = offer.listing.replace("{{PAGENAME}}", bundleTitle).replace(/\{\{pc\|(\d+)\}\}/i, "$1 Platinum");
                return wikiQuote(identity, page, section, `${offer.contents}\n${listing}`,
                    `material:${route.id}`, "supports_acquisition");
            }
        }
    }
    if (route.sourceId === "data:resourcebyavatar/rare-orokin-storage-container-lua-music-puzzle" && identity.displayName === "Forma") {
        const page = corpus.getPageObservation("warframe_wiki", "Forma");
        if (!validWikiPage(page)) return null;
        const section = page.fullAcquisitionSections.find(({ heading }) => heading === "Completed");
        const payout = section?.wikitext.split("\n").find((line) => line.includes("One rare storage container is guaranteed from the [[Orokin_Moon/Music_Puzzle_Room|Lua Music Puzzle]]"));
        return section && payout ? wikiQuote(identity, page, section, `${page.resolvedTitle}\n${payout}`,
            `material:${route.id}`, "supports_acquisition") : null;
    }
    if (route.id.startsWith("route:tyana-fragment/")) {
        const page = corpus.getPageObservation("warframe_wiki", "Mirror Defense");
        if (!validWikiPage(page)) return null;
        for (const section of page.fullAcquisitionSections) {
            if (section.heading !== "Tyana Pass") continue;
            const lines = section.wikitext.split("\n");
            const source = lines.find((line) => line.startsWith("Tyana Pass is the primary source")
                && mentionsQuoteName(line, identity.displayName));
            const payout = lines.find((line) => line.startsWith("*Collecting 50 Citrine's Remnants awards 5 fragments (7 on [[The Steel Path]])")
                && line.includes("cycling between the two types"));
            if (source && payout) return wikiQuote(identity, page, section, `${source}\n${payout}`, `material:${route.id}`, "supports_acquisition");
        }
        return null;
    }
    if (route.sourceId === "data:vendor/earth/ordis/vestigial-motes" && route.costs.length === 1
        && route.costs[0]?.currencyId === "items:/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionResourceItem"
        && typeof route.costs[0].amount === "number") {
        const page = corpus.getPageObservation("warframe_wiki", "Vestigial Motes");
        if (validWikiPage(page)) {
            const section = page.fullAcquisitionSections.find(({ heading }) => heading === "Usage");
            const amount = route.costs[0].amount;
            const box = section?.wikitext.split("\n").find((line) =>
                line.includes(`|${identity.displayName}|Vestigial Motes|${amount}|`));
            const intro = section?.wikitext.split("\n").find((line) => line.includes("Can be traded to [[Ordis (Vendor)|Ordis]]"));
            if (section && box && intro) {
                return wikiQuote(identity, page, section,
                    `${intro}\n${identity.displayName} — ${amount} Vestigial Motes (${box.trim()})`,
                    `material:${route.id}`, "supports_acquisition");
            }
        }
    }
    if (route.sourceId === "data:key/abyssal-beacon" && identity.displayName === "Vainthorn") {
        const page = corpus.getPageObservation("warframe_wiki", "Abyssal Zone");
        if (!validWikiPage(page)) return null;
        const section = page.fullAcquisitionSections.find(({ heading }) => heading === "Rewards");
        const payout = section?.wikitext.split("\n").find((line) => line.startsWith("Abyssal Zone awards") && mentionsQuoteName(line, identity.displayName));
        return section && payout ? wikiQuote(identity, page, section, payout, `material:${route.id}`, "supports_acquisition") : null;
    }
    return null;
}

function resolveHarvestedRetirementEvidence(
    corpus: OnlineAcquisitionCorpus,
    canonicalId: string,
    gamePath: string,
    displayName: string,
    effectiveMatchedEntityName: string,
): {
    records: ProviderEvidenceRecord[];
    retiredUpdate: string;
    firstDistUpdateName: string;
    retirementEvidenceIds: string[];
    firstDistEvidenceIds: string[];
    wikiArticleAlias: string;
} | null {
    const spec = RETIRED_WIKI_PAGE_BY_PATH_PATTERN.find((s) => s.test(canonicalId, gamePath, displayName));
    if (!spec) {
        return null;
    }
    const page = corpus.getPageObservation("warframe_wiki", spec.wikiTitle);
    if (!page || page.missing) {
        throw new Error(
            `Harvested Warframe Wiki page "${spec.wikiTitle}" is missing from online corpus for released_retired record ${canonicalId} (${displayName}).`,
        );
    }
    const sections = page.fullAcquisitionSections ?? [];
    const leadSec = sections.find((s) => s.heading === "Lead") ?? sections[0];
    const patchSec = sections.find((s) => /Patch_History/i.test(s.anchor || s.heading));
    const notesSec = sections.find((s) => /Notes|Acquisition|Rewards/i.test(s.anchor || s.heading));

    // Build verbatim harvested wikitext excerpt prioritizing retirement & prior-distribution passages
    let chosenSec = sections.find(
        (s) => (!spec.preferSection || spec.preferSection.test(s.anchor || s.heading)) && HARVESTED_RET_MARKER_RE.test(s.wikitext || ""),
    ) ?? sections.find((s) => HARVESTED_RET_MARKER_RE.test(s.wikitext || "")) ?? leadSec;

    let rawExcerpt = "";
    if (spec.wikiTitle === "Flawed Mods") {
        // Flawed Ammo Drum: combine verbatim Notes bullet (April Fools 2016) + Patch_History removal
        const notesWt = (notesSec?.wikitext ?? "").replace(/\s+/g, " ");
        const ammoIdx = notesWt.toLowerCase().indexOf("flawed ammo drum");
        const ammoBullet = ammoIdx >= 0 ? notesWt.slice(ammoIdx, ammoIdx + 175) : "";
        const patchWt = (patchSec?.wikitext ?? "").replace(/\s+/g, " ");
        const remIdx = patchWt.toLowerCase().indexOf("removed flawed mods");
        const patchSnippet = remIdx >= 0 ? patchWt.slice(Math.max(0, remIdx - 45), remIdx + 115) : patchWt.slice(0, 140);
        rawExcerpt = `${ammoBullet} | ${patchSnippet}`.trim();
        chosenSec = notesSec ?? patchSec ?? leadSec;
    } else if (spec.wikiTitle === "Mod Pack" && patchSec) {
        const leadWt = (leadSec?.wikitext ?? "").replace(/\s+/g, " ").slice(0, 140);
        const patchWt = (patchSec.wikitext ?? "").replace(/\s+/g, " ").slice(0, 210);
        rawExcerpt = `${leadWt} | ${patchWt}`.trim();
        chosenSec = patchSec;
    } else if (spec.wikiTitle === "Corruptor") {
        // Strip the Stable Corruptor infobox/caption so Alpha/Beta Corruptor receipts do not carry a conflicting variant name
        const cleanedLead = (leadSec?.wikitext ?? "")
            .replace(/\{\{ResourceInfobox\|[^}]*\}\}/gi, "")
            .replace(/\[\[File:[^\]]+\]\]/gi, "")
            .replace(/\s+/g, " ")
            .trim();
        rawExcerpt = cleanedLead;
        chosenSec = leadSec;
    } else {
        rawExcerpt = (chosenSec?.wikitext ?? page.acquisitionExcerpt ?? "").replace(/\s+/g, " ").trim();
        if (!HARVESTED_RET_MARKER_RE.test(rawExcerpt) && leadSec) {
            rawExcerpt = `${(leadSec.wikitext ?? "").replace(/\s+/g, " ").slice(0, 160)} | ${rawExcerpt}`.trim();
        }
    }

    const normDisplay = displayName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const rawHasDisplay = rawExcerpt.slice(0, 360).toLowerCase().replace(/[^a-z0-9]+/g, " ").includes(normDisplay);
    const prefixedExcerpt = rawHasDisplay ? rawExcerpt : `${displayName} [${page.resolvedTitle}]: ${rawExcerpt}`;
    const excerpt = prefixedExcerpt.slice(0, 360);
    if (!HARVESTED_RET_MARKER_RE.test(excerpt)) {
        throw new Error(
            `Harvested Warframe Wiki page "${spec.wikiTitle}" excerpt for ${canonicalId} lacks verbatim retirement evidence: ${excerpt}`,
        );
    }

    // Extract retiredUpdate and prior-distribution anchor strictly from the verbatim harvested wikitext
    const succVerM = excerpt.match(/succeededbysince\s*=\s*\{\{ver\|([^}]+)\}\}/i);
    const verM = excerpt.match(/\{\{ver\|([^}]+)\}\}/i);
    const updM = excerpt.match(/\b(?:Update\s+[0-9]+(?:\.[0-9]+)*|Hotfix\s+[0-9]+(?:\.[0-9]+)*|Specters of the Rail|The Silver Grove|Operation Sling-Stone|April Fools 2016)\b/i);
    const introM = excerpt.match(/introduced\s*=\s*\{\{ver\|([^}]+)\}\}/i);

    const retiredUpdate =
        succVerM?.[1]?.trim()
        ?? updM?.[0]?.trim()
        ?? verM?.[1]?.trim()
        ?? (excerpt.includes("NotAvailable") ? "NotAvailable (Warframe Wiki)" : "Archived (Warframe Wiki)");

    // First-distribution anchor must appear verbatim inside the harvested excerpt
    const firstDistUpdateName =
        introM?.[1]?.trim()
        ?? (excerpt.includes("Operation Sling-Stone") ? "Operation Sling-Stone" : null)
        ?? (excerpt.includes("April Fools 2016") ? "April Fools 2016" : null)
        ?? (excerpt.includes("Login Reward") ? "Login Reward" : null)
        ?? updM?.[0]?.trim()
        ?? succVerM?.[1]?.trim()
        ?? verM?.[1]?.trim()
        ?? (excerpt.includes("Trial") ? "Trial" : null)
        ?? (excerpt.includes("NotAvailable") ? "NotAvailable" : null)
        ?? (excerpt.includes("Archived") ? "Archived" : null)
        ?? page.resolvedTitle;

    const retCheckId = `${canonicalId}::harvested_retirement_wiki`;
    const records: ProviderEvidenceRecord[] = [
        {
            evidenceId: retCheckId,
            provider: "warframe_wiki",
            displayLabel: `Warframe Wiki (${page.resolvedTitle})`,
            url: page.url,
            finalUrl: page.url,
            permanentUrl: page.permanentUrl ?? page.url,
            revision: page.revid !== null ? `revid:${page.revid}` : `sha256:${page.sha256.slice(0, 12)}`,
            retrievedAtUtc: page.retrievedAtUtc,
            contentSha256: page.sha256,
            section: chosenSec?.heading ?? "Lead",
            locator: chosenSec?.locator ?? `${page.resolvedTitle}#Lead`,
            exactEntityMatched: true,
            matchedEntityName: effectiveMatchedEntityName,
            excerpt,
            evidenceRole: "historical_only",
            queryTerms: [displayName, page.resolvedTitle],
            upstreamLineage: {
                originFamily: "wiki_community",
                sharedTemplateId: null,
                mirroredFrom: null,
                sharedLineageAcknowledged: false,
            },
            limitations: [],
            httpStatus: 200,
        },
    ];

    const firstDistEvidenceIds = [retCheckId];
    const retirementEvidenceIds = [retCheckId];

    // For legacy Trial Honorias, also attach the exact harvested Module:Honorias/data Lua record proving the item-to-Trial link
    if (spec.honoriaInternalName) {
        const honMod = corpus.getLuaModule("warframe_wiki", "Module:Honorias/data");
        if (honMod && honMod.content.includes(gamePath)) {
            const idx = honMod.content.indexOf(gamePath);
            const honSnippet = honMod.content
                .slice(Math.max(0, idx - 180), Math.min(honMod.content.length, idx + 180))
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 360);
            const honCheckId = `${canonicalId}::harvested_honoria_lua`;
            records.push({
                evidenceId: honCheckId,
                provider: "warframe_wiki",
                displayLabel: "Warframe Wiki (Module:Honorias/data)",
                url: honMod.url,
                finalUrl: honMod.url,
                permanentUrl: honMod.permanentUrl ?? honMod.url,
                revision: honMod.revid !== null ? `revid:${honMod.revid}` : `sha256:${honMod.sha256.slice(0, 12)}`,
                retrievedAtUtc: honMod.retrievedAtUtc,
                contentSha256: honMod.sha256,
                section: "LuaDataModule",
                locator: `Module:Honorias/data#${displayName}`,
                exactEntityMatched: true,
                matchedEntityName: effectiveMatchedEntityName,
                excerpt: honSnippet,
                evidenceRole: "supports_release",
                queryTerms: [displayName, gamePath],
                upstreamLineage: {
                    originFamily: "wiki_community",
                    sharedTemplateId: "Module:Honorias/data",
                    mirroredFrom: null,
                    sharedLineageAcknowledged: false,
                },
                limitations: [],
                httpStatus: 200,
            });
            firstDistEvidenceIds.unshift(honCheckId);
        }
    }

    return {
        records,
        retiredUpdate,
        firstDistUpdateName,
        retirementEvidenceIds,
        firstDistEvidenceIds,
        wikiArticleAlias: page.resolvedTitle,
    };
}

function isEntityNameVariantStrictlyCompatible(
    displayName: string,
    variant: string,
    matchedName: string | null,
    excerpt: string,
): boolean {
    if (!matchedName) return false;
    const normDisp = normalizeWikiLookupKey(displayName);
    const normMatched = normalizeWikiLookupKey(matchedName);
    if (!normMatched || GENERIC_TITLES[normMatched]) return false;

    if (variant === "primed" || normDisp.startsWith("primed ")) {
        if (!normMatched.startsWith("primed ")) return false;
        if (normMatched.replace(/^primed\s+/, "") !== normDisp.replace(/^primed\s+/, "")) {
            return false;
        }
    }
    if (normDisp.endsWith(" claws")) {
        if (!normMatched.includes("claws")) return false;
        const normEx = excerpt.toLowerCase();
        if (!normEx.includes("claws") && !normEx.includes("beast weapon") && !normEx.includes("companion weapon")) {
            return false;
        }
    }
    if (normDisp.startsWith("flawed ") || normDisp.includes("(flawed)")) {
        if (!normMatched.includes("flawed")) return false;
    }
    return true;
}

function readShippedConsumerMembership(
    repoRoot: string, resolveToCanonicalId: (rawId: string) => string | null,
) {
    const playable = new Set<string>();
    const goals = new Set<string>();
    const optimizer = new Set<string>();
    const add = (set: Set<string>, id: string) => set.add(resolveToCanonicalId(id) ?? id);
    const addSearchRows = (rows: readonly SearchEntityResult[]) => {
        for (const { kind, id } of rows) add(playable, `${kind === "item" ? "items" : "mods"}:${id}`);
    };
    addSearchRows(getCatalogSearchEntries());
    const searchIndexPath = path.join(repoRoot, "src/data/_generated/catalog-search-index.v1.auto.json.gz");
    if (fs.existsSync(searchIndexPath)) addSearchRows(readGzipJson<SearchEntityResult[]>(searchIndexPath));

    const codexIndexPath = path.join(repoRoot, "public/data/codex-index.v1.auto.json.gz");
    if (fs.existsSync(codexIndexPath)) {
        for (const entry of readGzipJson<{ entries: CodexIndexEntry[] }>(codexIndexPath).entries) {
            add(playable, entry.cid);
            if (entry.goalEligible && entry.ownMode !== "cosmetic_untracked") add(goals, entry.cid);
        }
    }
    // The Goals picker draws from the displayable catalog with the mutation gate.
    for (const id in FULL_CATALOG.recordsById) {
        if (FULL_CATALOG.recordsById[id as CatalogId]?.isDisplayable && isRecordGoalEligible(id)) add(goals, id);
    }
    // Read the Build Planner's actual pools, not the archive policy's default answer.
    for (const weapon of getWeaponCatalog()) {
        add(optimizer, `items:${weapon.uniqueName}`);
        if (weapon.sourceUniqueName) add(optimizer, `items:${weapon.sourceUniqueName}`);
        for (const mod of filterBuilderExpertVariants(getModsForWeapon(weapon))) add(optimizer, `mods:${mod.path}`);
        for (const stance of filterBuilderExpertVariants(getStancesForWeapon(weapon))) add(optimizer, `mods:${stance.path}`);
        for (const arcane of getArcanesForWeapon(weapon)) add(optimizer, `mods:${arcane.uniqueName}`);
    }
    return { playable, goals, optimizer };
}

export function runIndependentPassBReview(
    options: RunPassBReviewOptions = {},
): RunPassBReviewResult {
    const repoRoot = path.resolve(options.repoRoot ?? REPO_ROOT);
    const corpusDir = path.resolve(options.corpusDir ?? path.join(repoRoot, ".cache/online-acquisition-corpus"));
    const writeFiles = options.writeFiles ?? false;
    const reviewedAtUtc = new Date().toISOString();

    const passAPath = path.join(repoRoot, "scripts/data/acquisition-reaudit/pass-a-findings.v2.json.gz");
    if (!fs.existsSync(passAPath)) {
        throw new Error(
            `Missing Pass A findings file at ${passAPath}. Run 'npx tsx scripts/buildAcquisitionVerificationLedgers.ts' first.`,
        );
    }

    const passABytes = fs.readFileSync(passAPath);
    const passAFindingsSha256 = sha256Buffer(passABytes);
    const passADoc = JSON.parse(zlib.gunzipSync(passABytes).toString("utf8")) as PassAFindingsFile;
    const corpus = loadOnlineAcquisitionCorpus(corpusDir);

    // Load canonical scope inventory, independent inventory, opportunities, decisions, and corpus lock for strict provenance binding
    const canonicalInvPath = path.join(repoRoot, "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz");
    const independentInvPath = path.join(repoRoot, "scripts/data/acquisition-verification/independent-sources-to-items.v1.json.gz");
    const opportunitiesPath = path.join(repoRoot, "scripts/data/acquisition-verification/opportunities.v1.json.gz");
    const corpusLockPath = path.join(repoRoot, "scripts/data/acquisition-verification-corpus-lock.v1.json");
    const assetManifestPath = path.join(repoRoot, "src/data/_generated/acquisition-asset-manifest.v1.auto.json");

    const provenanceFailures: ReauditValidationFailure[] = [];
    const addProvenanceFailure = (
        code: ReauditValidationFailure["code"],
        message: string,
        canonicalId: string | null = null,
    ): void => {
        provenanceFailures.push({
            code,
            canonicalId,
            claimId: null,
            message,
        });
    };

    let canonicalInventoryDoc: CanonicalAcquisitionScopeInventory | null = null;
    let actualCanonicalInventorySha256 = "";
    if (fs.existsSync(canonicalInvPath)) {
        const raw = fs.readFileSync(canonicalInvPath);
        actualCanonicalInventorySha256 = sha256Buffer(raw);
        canonicalInventoryDoc = JSON.parse(zlib.gunzipSync(raw).toString("utf8")) as CanonicalAcquisitionScopeInventory;
        if (actualCanonicalInventorySha256 !== passADoc.fingerprints.canonicalInventorySha256) {
            addProvenanceFailure(
                "stale_upstream_snapshot_fingerprint",
                `Pass A canonicalInventorySha256 (${passADoc.fingerprints.canonicalInventorySha256}) does not match actual canonical-entry-inventory.v1.json.gz (${actualCanonicalInventorySha256}).`,
            );
        }
    } else {
        addProvenanceFailure(
            "stale_upstream_snapshot_fingerprint",
            `Missing canonical-entry-inventory.v1.json.gz at ${canonicalInvPath}; cannot bind canonical scope independently of Pass A.`,
        );
    }

    let actualIndependentInventorySha256 = "";
    const occurrencesById = new Map<string, IndependentOpportunityOccurrence>();
    if (fs.existsSync(independentInvPath)) {
        const raw = fs.readFileSync(independentInvPath);
        actualIndependentInventorySha256 = sha256Buffer(raw);
        const inventory: IndependentSourcesToItemsInventory = JSON.parse(zlib.gunzipSync(raw).toString("utf8"));
        for (const occurrence of inventory.occurrences) {
            if (occurrencesById.has(occurrence.occurrenceId)) {
                addProvenanceFailure("stale_upstream_snapshot_fingerprint", `Duplicate independent occurrence "${occurrence.occurrenceId}".`);
            }
            occurrencesById.set(occurrence.occurrenceId, occurrence);
        }
        if (actualIndependentInventorySha256 !== passADoc.fingerprints.independentInventorySha256) {
            addProvenanceFailure(
                "stale_upstream_snapshot_fingerprint",
                `Pass A independentInventorySha256 (${passADoc.fingerprints.independentInventorySha256}) does not match actual independent-sources-to-items.v1.json.gz (${actualIndependentInventorySha256}).`,
            );
        }
    } else {
        addProvenanceFailure(
            "stale_upstream_snapshot_fingerprint",
            `Missing independent-sources-to-items.v1.json.gz at ${independentInvPath}; cannot bind independent discovery snapshot.`,
        );
    }

    const merkle = computeCorpusMerkleRoot(corpusDir);
    let corpusLockSha256 = "";
    if (fs.existsSync(corpusLockPath)) {
        const lockBytes = fs.readFileSync(corpusLockPath);
        corpusLockSha256 = sha256SourceText(lockBytes);
        const repoLock = JSON.parse(lockBytes.toString("utf8")) as { fileCount?: number; merkleSha256?: string };
        if (
            typeof repoLock.fileCount !== "number" ||
            typeof repoLock.merkleSha256 !== "string" ||
            merkle.fileCount !== repoLock.fileCount ||
            merkle.merkleSha256.toLowerCase() !== repoLock.merkleSha256.toLowerCase()
        ) {
            addProvenanceFailure(
                "stale_upstream_snapshot_fingerprint",
                `Loaded corpus directory Merkle digest (${merkle.fileCount}/${merkle.merkleSha256}) does not match pinned corpus lock (${String(repoLock.fileCount)}/${String(repoLock.merkleSha256)}).`,
            );
        }
    } else {
        addProvenanceFailure(
            "stale_upstream_snapshot_fingerprint",
            `Missing corpus lock file at ${corpusLockPath}; online corpus Merkle provenance is unbound.`,
        );
    }

    const deManifest = corpus.getDeManifest()?.dropTables;
    const actualDeDropSha256 = deManifest?.sha256 ?? "";
    const deHtmlPath = path.join(corpusDir, "de_official/droptables.raw.html.gz");
    if (!fs.existsSync(deHtmlPath) || sha256Buffer(zlib.gunzipSync(fs.readFileSync(deHtmlPath))) !== actualDeDropSha256) {
        addProvenanceFailure("stale_upstream_snapshot_fingerprint", "The loaded DE raw drop table does not match its corpus manifest SHA-256.");
    }
    if (!deManifest?.publishedDateHeader || deManifest.publishedDateHeader !== passADoc.fingerprints.deDropTablesPublishedDate) {
        addProvenanceFailure("stale_upstream_snapshot_fingerprint", "The loaded DE published date does not match Pass A.");
    }
    const actualWwUniverseSha256 = corpus.getWikiManifest("warframe_wiki")?.ns0UniverseSha256 ?? "";
    const actualFwUniverseSha256 = corpus.getWikiManifest("fandom_wiki")?.ns0UniverseSha256 ?? "";

    if (!actualDeDropSha256 || actualDeDropSha256 !== passADoc.fingerprints.deDropTablesSha256) {
        addProvenanceFailure(
            "stale_upstream_snapshot_fingerprint",
            `Loaded corpus deDropTablesSha256 (${actualDeDropSha256 || "missing"}) does not match Pass A (${passADoc.fingerprints.deDropTablesSha256}).`,
        );
    }
    if (!actualWwUniverseSha256 || actualWwUniverseSha256 !== passADoc.fingerprints.warframeWikiUniverseSha256) {
        addProvenanceFailure(
            "stale_upstream_snapshot_fingerprint",
            `Loaded corpus warframeWikiUniverseSha256 (${actualWwUniverseSha256 || "missing"}) does not match Pass A (${passADoc.fingerprints.warframeWikiUniverseSha256}).`,
        );
    }
    if (!actualFwUniverseSha256 || actualFwUniverseSha256 !== passADoc.fingerprints.fandomWikiUniverseSha256) {
        addProvenanceFailure(
            "stale_upstream_snapshot_fingerprint",
            `Loaded corpus fandomWikiUniverseSha256 (${actualFwUniverseSha256 || "missing"}) does not match Pass A (${passADoc.fingerprints.fandomWikiUniverseSha256}).`,
        );
    }

    const actualUpstreamSnapshotSha256 = sha256Buffer(
        JSON.stringify({
            canonicalInventorySha256: actualCanonicalInventorySha256,
            independentInventorySha256: actualIndependentInventorySha256,
            deDropTablesSha256: actualDeDropSha256,
            warframeWikiUniverseSha256: actualWwUniverseSha256,
            fandomWikiUniverseSha256: actualFwUniverseSha256,
        }),
    );

    const opportunityIds = new Set<string>();
    const opportunitiesByEntryId = new Map<string, OpportunityRecord[]>();
    if (fs.existsSync(opportunitiesPath)) {
        const oppDoc = readGzipJson<{
            fingerprints: PassAFindingsFile["fingerprints"];
            count: number;
            opportunities: OpportunityRecord[];
        }>(opportunitiesPath);
        for (const [key, expected] of Object.entries(passADoc.fingerprints)) {
            if (oppDoc.fingerprints?.[key as keyof PassAFindingsFile["fingerprints"]] !== expected) {
                addProvenanceFailure("stale_upstream_snapshot_fingerprint", `opportunities.v1.json.gz disagrees with Pass A on ${key}.`);
            }
        }
        if (oppDoc.count !== oppDoc.opportunities.length) {
            addProvenanceFailure("aggregate_count_mismatch", "opportunities.v1.json.gz count disagrees with the number of records in the ledger.");
        }
        for (const opp of oppDoc.opportunities) {
            if (opportunityIds.has(opp.opportunityId)) {
                addProvenanceFailure("pass_a_opportunity_unmapped", `Duplicate opportunity "${opp.opportunityId}" in the reconciliation ledger.`);
            }
            opportunityIds.add(opp.opportunityId);
            const entryOpportunities = opportunitiesByEntryId.get(opp.entryId);
            if (entryOpportunities) entryOpportunities.push(opp);
            else opportunitiesByEntryId.set(opp.entryId, [opp]);
        }
    } else {
        addProvenanceFailure("stale_upstream_snapshot_fingerprint", "Missing opportunities.v1.json.gz; cannot resolve Pass A opportunity expectations.");
    }

    const routesPath = path.join(repoRoot, "public/data/acquisition-routes.v2.auto.json.gz");
    const dispPath = path.join(repoRoot, "public/data/acquisition-dispositions.v1.auto.json.gz");
    const peSyncPath = path.join(repoRoot, "external/warframe-public-export-plus/raw/.last-sync.json");

    const routesGzBytes = fs.readFileSync(routesPath);
    const routesRawBytes = zlib.gunzipSync(routesGzBytes);
    const routesSha256 = sha256Buffer(routesGzBytes);
    const routesUncompressedSha256 = sha256Buffer(routesRawBytes);
    const routesDoc = JSON.parse(routesRawBytes.toString("utf8")) as {
        acquisitionRoutes: AcquisitionRoute[];
    };

    const dispGzBytes = fs.readFileSync(dispPath);
    const dispRawBytes = zlib.gunzipSync(dispGzBytes);
    const dispSha256 = sha256Buffer(dispGzBytes);
    const dispUncompressedSha256 = sha256Buffer(dispRawBytes);
    const dispDoc = JSON.parse(dispRawBytes.toString("utf8")) as {
        byCatalogId: Record<string, ItemAcquisitionDisposition>;
    };

    const assetManifest = fs.existsSync(assetManifestPath)
        ? readJson<{ assets: Record<string, { sha256: string; uncompressedSha256: string }> }>(assetManifestPath)
        : null;
    for (const [label, expected, observed] of [
        ["Pass A production routes", passADoc.fingerprints.productionRoutesSha256, routesSha256],
        ["Pass A production dispositions", passADoc.fingerprints.productionDispositionsSha256, dispSha256],
        ["Pass A uncompressed dispositions", passADoc.fingerprints.productionDispositionsUncompressedSha256, dispUncompressedSha256],
        ["Asset manifest routes", assetManifest?.assets?.routes?.sha256, routesSha256],
        ["Asset manifest uncompressed routes", assetManifest?.assets?.routes?.uncompressedSha256, routesUncompressedSha256],
        ["Asset manifest dispositions", assetManifest?.assets?.dispositions?.sha256, dispSha256],
        ["Asset manifest uncompressed dispositions", assetManifest?.assets?.dispositions?.uncompressedSha256, dispUncompressedSha256],
    ] as const) {
        if (expected !== observed) {
            addProvenanceFailure("artifact_sha256_mismatch", `${label}: expected ${expected ?? "missing"}, found ${observed}.`);
        }
    }

    const peSync = fs.existsSync(peSyncPath)
        ? readJson<{ sourceCommitSha?: string; syncedAt?: string }>(peSyncPath)
        : { sourceCommitSha: "unknown" };
    const publicExportCommitSha = peSync.sourceCommitSha ?? "unknown";
    if (!/^[0-9a-f]{40}$/i.test(publicExportCommitSha) || canonicalInventoryDoc?.upstreamCommits?.publicExportPlus !== publicExportCommitSha) {
        addProvenanceFailure("stale_upstream_snapshot_fingerprint", "The loaded Public Export revision does not match the canonical inventory.");
    }
    if (passADoc.schemaVersion !== 2 || !passADoc.researcherId) {
        addProvenanceFailure("invalid_receipt_schema", "Expected a v2 Pass A findings file with a researcher identity.");
    }

    const baselinePath = path.join(repoRoot, "docs/product/evidence/baseline-87132c2-forensic-snapshot.json");
    const baselineSnapshot: BaselineForensicSnapshot | null = fs.existsSync(baselinePath)
        ? readJson<BaselineForensicSnapshot>(baselinePath)
        : null;
    const baselineExampleById = new Map(
        (baselineSnapshot?.sixteenLiveExamples ?? []).map((ex) => [ex.canonicalId, ex]),
    );

    // Independent primary-provider indexes built directly by Pass B from raw corpus
    const wwModsFlags = buildIndependentWikiLuaFlags(corpus, "warframe_wiki");
    const fwModsFlags = buildIndependentWikiLuaFlags(corpus, "fandom_wiki");
    const deExactDropNames = buildIndependentDeExactNameSet(corpus);
    const primaryIndex = buildPrimaryCorpusIndex(repoRoot, corpus, publicExportCommitSha);
    if (primaryIndex.ironWakeSupplementError) {
        addProvenanceFailure(
            "stale_upstream_snapshot_fingerprint",
            `Invalid Iron Wake primary pricing supplement: ${primaryIndex.ironWakeSupplementError}`,
        );
    }
    const harvestedLuaIntroIdx = buildHarvestedLuaIntroducedIndex(corpusDir);

    // Index shipped routes & dispositions by canonicalId (and alternate items:/mods: prefix)
    const canonicalResolver = canonicalInventoryDoc && buildCanonicalIdResolver(canonicalInventoryDoc);
    const aliases = canonicalInventoryDoc?.aliases;
    const resolveToCanonicalId = canonicalResolver?.resolveToCanonicalId ?? (() => null);
    const shippedRoutesById = new Map<string, AcquisitionRoute[]>();
    for (const r of routesDoc.acquisitionRoutes) {
        const id = resolveToCanonicalId(r.rewardItemId) ?? r.rewardItemId;
        const list = shippedRoutesById.get(id);
        if (list) list.push(r);
        else shippedRoutesById.set(id, [r]);
    }

    const getShippedDisp = (canonicalId: string): ItemAcquisitionDisposition | null => {
        if (dispDoc.byCatalogId[canonicalId]) return dispDoc.byCatalogId[canonicalId]!;
        if (canonicalId.startsWith("mods:/Lotus/")) {
            return dispDoc.byCatalogId[`items:${canonicalId.slice("mods:".length)}`] ?? null;
        }
        if (canonicalId.startsWith("items:/Lotus/Upgrades/")) {
            return dispDoc.byCatalogId[`mods:${canonicalId.slice("items:".length)}`] ?? null;
        }
        return null;
    };

    const disputedCanonicalIds: string[] = [];
    const reopenedCanonicalIds: string[] = [];
    const unresolvedCanonicalIds: string[] = [];

    const consumerMembership = readShippedConsumerMembership(repoRoot, resolveToCanonicalId);
    const releaseCorroboration = loadPassBReleaseCorroboration(repoRoot, corpus, canonicalInventoryDoc?.canonicalEntries ?? passADoc.findings);
    const reviewNonPlayableExclusion = loadPassBNonPlayableEvidence(repoRoot, corpus);
    const auditedScopeExclusions: { canonicalId: string; releaseStatus: ReleaseStatus; providerCheck: ProviderEvidenceRecord }[] = [];
    for (const excluded of canonicalInventoryDoc?.excludedInternal ?? []) {
        const { id: canonicalId, gamePath, displayName, exclusionEvidence } = excluded;
        if (options.entryIdFilter && !options.entryIdFilter.has(canonicalId)) continue;
        const declared = getNonPlayableRecordInfo(canonicalId) ?? getNonPlayableRecordInfo(gamePath);
        if (isDeclaredQuarantinedReleaseHold(canonicalId, aliases) || isDeclaredQuarantinedReleaseHold(gamePath, aliases)) {
            addProvenanceFailure("missing_affirmative_release_evidence", `Release hold ${canonicalId} was dropped from research scope.`, canonicalId);
            unresolvedCanonicalIds.push(canonicalId);
            continue;
        }
        if (!declared && !exclusionEvidence.sourceProof) continue;
        let proof: ProviderEvidenceRecord | null = null;
        if (declared?.label === "Internal Weapon Base Class") {
            // This existing exclusion has affirmative pinned inheritance, not
            // an absence-only label or a same-name Wiki article.
            const checked = releaseCorroboration.find({ canonicalId, gamePath, displayName: declared.label });
            if (checked.kind === "internal_engine_record") proof = checked.record;
        } else if (declared) proof = reviewNonPlayableExclusion({ canonicalId, gamePath, displayName }, declared);
        // Exclusions do not receive blind Pass A findings. Replay them for
        // every entity kind and retain their evidence alongside the receipts.
        if (!declared || !proof || !exclusionEvidence.sourceProof
            || JSON.stringify(exclusionEvidence.sourceProof) !== JSON.stringify(proof)) {
            addProvenanceFailure("stale_upstream_snapshot_fingerprint", `Excluded record ${canonicalId} lacks replayable pinned exclusion evidence.`, canonicalId);
            unresolvedCanonicalIds.push(canonicalId);
        } else if (consumerMembership.playable.has(canonicalId) || consumerMembership.goals.has(canonicalId)
            || consumerMembership.optimizer.has(canonicalId) || shippedRoutesById.has(canonicalId)) {
            addProvenanceFailure("unreleased_item_in_shipped_surface", `Excluded record ${canonicalId} remains visible or has a direct route.`, canonicalId);
        } else {
            auditedScopeExclusions.push({ canonicalId, releaseStatus: declared.status, providerCheck: proof });
        }
    }

    const { renderedById, visuallyInspectedById } = loadAcquisitionBrowserReceipts(repoRoot, {
        revision: publicExportCommitSha,
        dataFingerprintSha256: routesSha256,
        dispositionsSha256: dispSha256,
    });

    const targetFindings = options.entryIdFilter
        ? passADoc.findings.filter((f) => options.entryIdFilter!.has(f.canonicalId))
        : passADoc.findings;
    const achievementReleaseByGamePath = targetFindings.some(({ canonicalId }) => canonicalId.startsWith("challenge:"))
        ? loadExactAchievementReleaseEvidence(repoRoot, primaryIndex, corpus)
        : null;
    const peQuotes = publicExportQuoteIndex(path.dirname(peSyncPath), publicExportCommitSha, primaryIndex.dictEn, peSync.syncedAt ?? reviewedAtUtc);
    const hasScans = targetFindings.some(({ canonicalId }) => canonicalId.startsWith("scan:"));
    const scanRelease = hasScans ? buildScanReleaseIndex(corpus) : null;
    const codexModule = hasScans ? corpus.getLuaModule("warframe_wiki", "Module:Codex/data") : null;
    const codexRoster = codexModule ? corpus.getParsedLuaModule<CodexRoster>("warframe_wiki", codexModule.title) : null;

    const receipts: ReauditReceiptRecord[] = [];
    const reviewFailures: ReauditValidationFailure[] = [];
    const receiptsByCanonicalId: Record<string, ReauditReceiptRecord> = {};
    const shippedByCanonicalId: Record<string, ReauditShippedEntitySnapshot> = {};
    const independentClaimBindingsByCanonicalId = new Map<string, ReauditClaimBinding[]>();
    const shippedPlayableIds: string[] = [];
    const shippedGoalEligibleIds: string[] = [];
    const shippedMarketLinkIds: string[] = [];
    const shippedOptimizerIds: string[] = [];

    const changeEntries: ReauditChangeEntry[] = [];
    const sixteenLiveMovement: ReauditChangeEntry[] = [];

    let unresolvedDispositionsCount = 0;
    let bannedStatsOrOverviewSupportCitationsCount = 0;
    let unreleasedLeakedToPlayableCodexCount = 0;
    let unreleasedLeakedToActiveRoutesCount = 0;
    let threeSourceSelfSignerCount = 0;
    let exactIdentityMismatchCount = 0;
    let totalClaimsCount = 0;
    let releasedCollectiblesCount = 0;
    let unreleasedExcludedCount = 0;
    const countedScanIds = new Set<string>();

    // Only unambiguous, independently resolved drop labels can amend the alias set.
    const independentBlueprintAliases = new Map<string, string | null>();
    for (const occ of occurrencesById.values()) {
        if (occ.dataset !== "official_drop_tables" || occ.resolutionStatus !== "resolved_exact"
            || !/\b.+ Blueprint$/i.test(occ.parsed.baseLabel)) continue;
        const owner = resolveToCanonicalId(occ.canonicalId);
        if (!owner) continue;
        const label = normalizeWikiLookupKey(occ.parsed.baseLabel);
        if (!independentBlueprintAliases.has(label)) independentBlueprintAliases.set(label, owner);
        else if (independentBlueprintAliases.get(label) !== owner) independentBlueprintAliases.set(label, null);
    }
    const globalAliasOwners = new Map<string, string>();
    const regionResourcePage = primaryIndex.wikiPages.get("Region Resource");
    const regionalSlots = new Map<string, (RegionResourceSlot & { excerpt: string }) | null>();
    for (const excerpt of regionResourcePage?.fullAcquisitionSections.find(({ heading }) => heading === "Calculated Drop Chances")?.wikitext.split("\n") ?? []) {
        const slot = readRegionResourceSlot(excerpt);
        if (!slot) continue;
        const key = JSON.stringify([normalizeWikiLookupKey(slot.region), normalizeWikiLookupKey(slot.reward)]);
        regionalSlots.set(key, regionalSlots.has(key) ? null : { ...slot, excerpt: excerpt.trim() });
    }
    const cellId = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
    const salvageId = "items:/Lotus/Types/Items/MiscItems/Salvage";
    const regionalRowsPath = path.join(repoRoot, "scripts/data/official-drop-rows.current.v1.json.gz");
    const regionalRows = targetFindings.some(({ canonicalId }) => canonicalId === cellId || canonicalId === salvageId)
        && fs.existsSync(regionalRowsPath) ? readGzipJson<{ sha256: string; rows: OfficialRow[] }>(regionalRowsPath) : null;
    const readRegionalTables = regionalRows && readPublishedRegionalResourceTables(corpus, regionalRows.rows, regionalRows.sha256);
    const bossCellIdentity = canonicalInventoryDoc?.canonicalEntries.find(({ canonicalId }) => canonicalId === cellId);
    const bossCellProofs = regionalRows && bossCellIdentity && targetFindings.some(({ canonicalId }) => canonicalId === cellId)
        ? readIndependentRegionalBossCellPayouts({ corpus, officialRows: regionalRows.rows, officialSha256: regionalRows.sha256,
            resolveRewardCandidateIds: label => label === bossCellIdentity.displayName ? [bossCellIdentity.canonicalId] : [] }) : [];

    const patchlogSource: PassBPatchlogSource | undefined = primaryIndex.externalPatchlogsSource
        ? { ...primaryIndex.externalPatchlogsSource, entries: primaryIndex.externalPatchlogs }
        : undefined;
    for (const finding of targetFindings) {
        const canonicalId = finding.canonicalId;
        const displayName = finding.displayName;
        const variant = finding.variant || "standard";
        const declaredHold = isDeclaredQuarantinedReleaseHold(canonicalId, aliases);
        const nonPlayableInfo = getNonPlayableRecordInfo(finding.gamePath);
        const nonPlayableProof = nonPlayableInfo ? reviewNonPlayableExclusion(finding, nonPlayableInfo) : null;
        const missingNonPlayableProof = nonPlayableInfo && !nonPlayableProof
            ? `The pinned corpus does not substantiate the exact non-playable record at ${nonPlayableInfo.evidenceUrl}.`
            : null;
        const adversaryWrapper = ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.get(canonicalId);
        const standaloneRedirect = adversaryWrapper ? undefined : getStandaloneCatalogRedirect(canonicalId);
        const wrapper = adversaryWrapper
            ? {
                targetId: adversaryWrapper.parentWeaponId,
                targetLabel: adversaryWrapper.weaponName,
                rationale: adversaryWrapper.rationale,
                kind: "adversary" as const,
            }
            : standaloneRedirect
                ? {
                    targetId: standaloneRedirect.redirectTargetId,
                    targetLabel: standaloneRedirect.label,
                    rationale: standaloneRedirect.reason,
                    kind: "standalone" as const,
                }
                : undefined;
        const wrapperProof = adversaryWrapper
            ? reviewAdversaryDeliveryWrapper(finding, adversaryWrapper, primaryIndex, peQuotes)
            : standaloneRedirect
                ? reviewStandaloneDeliveryWrapper(finding, standaloneRedirect, primaryIndex, peQuotes, corpus)
                : null;
        // The receipt schema uses internal_engine_record for a known non-collectible
        // engine key. Keep redirected_wrapper as its distinct inclusion decision.
        const excludedStatus = nonPlayableInfo ? (nonPlayableProof ? nonPlayableInfo.status : null) : wrapperProof ? "internal_engine_record" : null;
        const isExcludedNonPlayable = excludedStatus !== null;
        const suppressStandaloneAcquisition = nonPlayableInfo !== null || wrapper !== undefined;
        // The legacy archive can still be challenged by a new exact payout;
        // only independently proved exclusions may settle the release status.
        const reviewDistribution = !suppressStandaloneAcquisition || (declaredHold && !isExcludedNonPlayable && !wrapper);
        const shippedRoutes = shippedRoutesById.get(canonicalId) ?? [];
        const shippedDisp = getShippedDisp(canonicalId);
        const verifiedTradable = !wrapper && resolveVerifiedTradability(canonicalId, finding.verifiedTradable);
        const rewardForm = finding.passA.exactEntity.rewardForm;
        const inPlayableCodex = consumerMembership.playable.has(canonicalId);
        const inGoalSelection = consumerMembership.goals.has(canonicalId);
        const inOptimizer = consumerMembership.optimizer.has(canonicalId);

        const discrepancies: string[] = [];
        if (nonPlayableInfo) {
            if ((!declaredHold || nonPlayableProof) && finding.passA.inclusionDecision === "playable_collectible") {
                discrepancies.push("Pass A classified a non-playable record as playable_collectible");
            }
            if (missingNonPlayableProof) reviewFailures.push({
                code: "missing_affirmative_release_evidence", canonicalId, claimId: null,
                message: missingNonPlayableProof,
            });
        }
        if (wrapper) {
            if (!wrapperProof) {
                discrepancies.push(
                    wrapper.kind === "adversary"
                        ? "Pinned sources do not establish the exact adversary delivery recipe and built-weapon result."
                        : `Pinned sources do not establish the exact standalone delivery redirect to "${wrapper.targetId}".`,
                );
            }
            const scoped = canonicalResolver?.canonicalById.get(canonicalId);
            if (scoped?.scopeDecision !== "redirected_wrapper" || scoped.redirectTargetId !== wrapper.targetId
                || finding.passA.inclusionDecision !== "redirected_wrapper") {
                discrepancies.push(`Canonical scope or Pass A disagrees with the exact delivery redirect to "${wrapper.targetId}".`);
            }
            if (shippedDisp?.status !== "wrapper-redirect" || shippedDisp.redirectTargetId !== wrapper.targetId) {
                discrepancies.push(`Shipped disposition does not redirect the delivery record to "${wrapper.targetId}".`);
            }
        }

        if (!finding.passA.blindToProduction || finding.passA.researcherId !== passADoc.researcherId) {
            discrepancies.push("The loaded finding does not match the blind Pass A researcher and provenance.");
        }

        // Guard 0: Pass A signer independence check
        if (/threesourceledgerengine/i.test(finding.passA.researcherId)) {
            threeSourceSelfSignerCount += 1;
            discrepancies.push(`Pass A researcherId "${finding.passA.researcherId}" is a banned self-signer.`);
        }

        // Guard 1: Independent check of exact entity/variant/sibling across DE, Warframe Wiki, Fandom Wiki
        const wwModFlag =
            wwModsFlags.get(finding.gamePath) ??
            wwModsFlags.get(`name:${normalizeWikiLookupKey(displayName)}`) ??
            null;
        const fwModFlag =
            fwModsFlags.get(finding.gamePath) ??
            fwModsFlags.get(`name:${normalizeWikiLookupKey(displayName)}`) ??
            null;
        const wikiFlagsUnreleased =
            (wwModFlag !== null && (wwModFlag.ignoreEntry || /^tba$/i.test(wwModFlag.introduced ?? ""))) ||
            (fwModFlag !== null && (fwModFlag.ignoreEntry || /^tba$/i.test(fwModFlag.introduced ?? "")));

        const deCheckRaw = finding.sourceChecks.de_official;
        const wwCheckRaw = finding.sourceChecks.warframe_wiki;
        const fwCheckRaw = finding.sourceChecks.fandom_wiki;

        // Verify DE didn't match standard mod onto Primed/Flawed variant
        if (deCheckRaw.status === "supports") {
            const normDisp = normalizeWikiLookupKey(displayName);
            const hasExactDeRow = deExactDropNames.has(normDisp);
            if (!hasExactDeRow && (variant === "primed" || variant === "flawed")) {
                exactIdentityMismatchCount += 1;
                discrepancies.push(
                    `DE drop table reported supports for ${variant} item "${displayName}" without an exact variant row.`,
                );
            }
        }

        // Verify neither Wiki nor Fandom returned supports_acquisition on #Stats, generic overview, sibling, or _IgnoreEntry/TBA
        for (const wc of [wwCheckRaw, fwCheckRaw]) {
            if (wc.evidenceRole === "supports_acquisition" || wc.evidenceRole === "supports_release") {
                if (
                    BANNED_STATS_LOCATOR_RE.test(wc.locator) ||
                    BANNED_OVERVIEW_LOCATOR_RE.test(wc.locator) ||
                    BANNED_OVERVIEW_URL_RE.test(wc.url)
                ) {
                    bannedStatsOrOverviewSupportCitationsCount += 1;
                    discrepancies.push(
                        `${wc.provider} cited banned #Stats or generic overview locator "${wc.locator}" as ${wc.evidenceRole}.`,
                    );
                }
                if (
                    !wc.exactEntityMatched ||
                    !isEntityNameVariantStrictlyCompatible(
                        displayName,
                        variant,
                        wc.matchedEntityName,
                        wc.extractedFacts.map((f) => f.summary).join(" "),
                    )
                ) {
                    exactIdentityMismatchCount += 1;
                    discrepancies.push(
                        `${wc.provider} matched sibling/wrong variant "${wc.matchedEntityName ?? "null"}" for "${displayName}".`,
                    );
                }
                if (wikiFlagsUnreleased && !isExcludedNonPlayable) {
                    discrepancies.push(
                        `${wc.provider} Lua Module:Mods/data marks "${displayName}" _IgnoreEntry/TBA while Pass A claimed supports.`,
                    );
                }
            }
        }

        // Guard 2: Shipped disposition & route hygiene
        if (shippedDisp) {
            const st = String(shippedDisp.status);
            if (st === "unresolved" || st === "gameplay-unverified" || st === "recent-update" || /^verified-unproven/i.test(st)) {
                if (!isExcludedNonPlayable && shippedRoutes.length === 0) {
                    unresolvedDispositionsCount += 1;
                    unresolvedCanonicalIds.push(canonicalId);
                    discrepancies.push(`Shipped runtime disposition for "${displayName}" has unresolved status "${st}".`);
                }
            }
            if (
                BANNED_PLACEHOLDER_RE.test(shippedDisp.label) &&
                canonicalId.includes("/Expert/")
            ) {
                discrepancies.push(
                    `Shipped runtime disposition mislabeled /Expert/ mod "${displayName}" as "${shippedDisp.label}".`,
                );
            }
            if (shippedDisp.label === "Companion Precept" && finding.gamePath.includes("/BeastWeapons/")) {
                discrepancies.push(
                    `Shipped runtime disposition mislabeled Beast Companion Weapon "${displayName}" as Companion Precept.`,
                );
            }
            for (const ev of shippedDisp.evidenceLinks ?? []) {
                if (
                    BANNED_STATS_LOCATOR_RE.test(ev.locator ?? "") ||
                    BANNED_OVERVIEW_LOCATOR_RE.test(ev.locator ?? "") ||
                    BANNED_OVERVIEW_URL_RE.test(ev.url)
                ) {
                    bannedStatsOrOverviewSupportCitationsCount += 1;
                    discrepancies.push(
                        `Shipped disposition evidence link on "${displayName}" cites banned locator "${ev.locator ?? ev.url}".`,
                    );
                }
            }
        }

        // Guard 3: Compare the actual consumers; never hide a leaked row by applying the policy to its input set.
        if (suppressStandaloneAcquisition && inPlayableCodex) {
            unreleasedLeakedToPlayableCodexCount += 1;
            discrepancies.push(`Non-collectible record "${displayName}" leaked into playable Codex search.`);
        }
        if (wrapper && inGoalSelection) discrepancies.push(`Delivery record "${displayName}" leaked into goal selection.`);
        if (wrapper && inOptimizer) discrepancies.push(`Delivery record "${displayName}" leaked into the Build Planner.`);
        if (suppressStandaloneAcquisition && shippedRoutes.length > 0) {
            unreleasedLeakedToActiveRoutesCount += 1;
            discrepancies.push(`Non-collectible record "${displayName}" has ${shippedRoutes.length} direct shipped route(s).`);
            for (const route of shippedRoutes) reviewFailures.push({
                code: "unreleased_item_has_active_route", canonicalId, claimId: `claim:${route.id}`,
                message: `Non-collectible record "${canonicalId}" ships direct route "${route.id}".`,
            });
        }

        // Build clean, unique alias list for this receipt (including legitimate DE official synonyms)
        const candidateAliases: string[] = [...finding.aliases];
        if ((nonPlayableProof && mentionsQuoteName(nonPlayableProof.excerpt, finding.gamePath))
            || wrapperProof?.some((record) => record.exactEntityMatched && mentionsQuoteName(record.excerpt, finding.gamePath))) {
            // Identity-only evidence may name the exact key rather than the
            // decorated catalog display label (e.g. "Store Delivery Wrapper").
            candidateAliases.push(finding.gamePath);
        }
        for (const id of finding.independentOpportunityIds) {
            const occ = id.startsWith("opp:") ? occurrencesById.get(id.slice(4)) : undefined;
            if (!occ || occ.dataset !== "official_drop_tables" || occ.resolutionStatus !== "resolved_exact") continue;
            const label = occ.parsed.baseLabel;
            if (independentBlueprintAliases.get(normalizeWikiLookupKey(label)) === canonicalId) candidateAliases.push(label);
        }
        if (finding.gamePath.startsWith("/Lotus/Types/Recipes/WarframeRecipes/") && finding.gamePath.endsWith("HelmetBlueprint")
            && /\bHelmet Blueprint$/i.test(displayName)) {
            candidateAliases.push(displayName.replace(/\bHelmet Blueprint$/i, "Neuroptics Blueprint"));
        }
        const intactRelicMatch = displayName.match(
            /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Z0-9]+)\s+Intact$/i,
        );
        const anyRelicGradeAliasMatch = displayName.match(RELIC_GRADE_RE);
        if (intactRelicMatch) {
            candidateAliases.push(`${intactRelicMatch[1]} ${intactRelicMatch[2]} Relic`);
        } else if (anyRelicGradeAliasMatch) {
            candidateAliases.push(
                `${anyRelicGradeAliasMatch[1]} ${anyRelicGradeAliasMatch[2]} Relic (${anyRelicGradeAliasMatch[3]})`,
            );
        }
        if (finding.gamePath === "/Lotus/Types/BoosterPacks/LoginRewardRandomProjection") {
            candidateAliases.push("Random Relic");
        }
        const cleanAliases: string[] = [];
        const seenAliasNorms = new Set<string>();
        for (const al of candidateAliases) {
            const trimmed = al.trim();
            if (!trimmed) continue;
            const norm = normalizeWikiLookupKey(trimmed);
            if (GENERIC_TITLES[norm] || seenAliasNorms.has(norm)) continue;
            const existingOwner = globalAliasOwners.get(norm);
            if (existingOwner && existingOwner !== canonicalId) continue;
            globalAliasOwners.set(norm, canonicalId);
            seenAliasNorms.add(norm);
            cleanAliases.push(trimmed);
        }
        const bindQuoteAlias = (alias: string | undefined): boolean => {
            if (!alias) return true;
            const norm = normalizeWikiLookupKey(alias);
            const owner = globalAliasOwners.get(norm);
            if (owner && owner !== canonicalId) return false;
            if (!cleanAliases.some((known) => literalName(known) === literalName(alias))) cleanAliases.push(alias);
            seenAliasNorms.add(norm);
            globalAliasOwners.set(norm, canonicalId);
            return true;
        };
        const effectiveMatchedEntityName = GENERIC_TITLES[normalizeWikiLookupKey(displayName)]
            ? (cleanAliases[0] ?? displayName)
            : displayName;

        // Build ProviderEvidenceRecord[] for all 3 mandatory online providers + independent primary Public Export record
        const toProviderEvidence = (sc: SourceCheckRecord): ProviderEvidenceRecord => {
            const fallbackUrl =
                sc.provider === "de_official"
                    ? DE_OFFICIAL_DROPTABLES_URL
                    : WIKI_PROVIDERS[sc.provider].articleBaseUrl;
            const safeUrl = ensureValidUrl(sc.url, fallbackUrl);
            const safeFinal = ensureValidUrl(sc.finalUrl, safeUrl);
            const safePerm = ensureValidUrl(sc.permanentUrl, safeFinal);
            const rawExcerpt = sc.extractedFacts
                .slice(0, 2)
                .map((f) => f.summary)
                .join(" | ");
            const safeExcerpt =
                rawExcerpt.length > 0
                    ? rawExcerpt
                    : `${displayName}: ${sc.provider} checked (${sc.evidenceRole}) at ${sc.locator}.`;
            return {
                evidenceId: sc.checkId,
                provider: sc.provider,
                url: safeUrl,
                finalUrl: safeFinal,
                permanentUrl: safePerm,
                revision: sc.sourceRevision || "checked",
                retrievedAtUtc: ensureValidIsoUtc(sc.retrievedAtUtc, reviewedAtUtc),
                contentSha256:
                    sc.evidenceRole === "access_failed"
                        ? null
                        : ensureSha256Hex(sc.sha256, `${sc.checkId}|${sc.locator}|${sc.sourceRevision}`),
                section: sc.locator.includes("#") ? sc.locator.split("#")[1]!.split(":")[0]! : sc.provider,
                locator: sc.locator || `${sc.provider}:${canonicalId}`,
                exactEntityMatched: sc.exactEntityMatched,
                matchedEntityName: sc.matchedEntityName,
                excerpt: safeExcerpt,
                evidenceRole: sc.evidenceRole,
                queryTerms: sc.searchedLabels.length > 0 ? sc.searchedLabels.slice(0, 6) : [displayName],
                upstreamLineage: sc.upstreamLineage,
                limitations: [],
                httpStatus: sc.evidenceRole === "access_failed" ? 503 : 200,
            };
        };

        const providerChecks: ProviderEvidenceRecord[] = [
            toProviderEvidence(deCheckRaw),
            toProviderEvidence(wwCheckRaw),
            toProviderEvidence(fwCheckRaw),
        ];
        if (wrapperProof) providerChecks.push(...wrapperProof);
        if (nonPlayableProof) providerChecks.push(nonPlayableProof);

        // Resolve real primary corpus records for this entity (DE Public Export, warframe-items, DE Drop Tables, Wiki Lua & Pages)
        const tradableExcerptToken = verifiedTradable ? "tradable" : "not tradable";
        const formToken = rewardFormKeyword(rewardForm);
        const primaryEvidenceId = `check:public_export:${canonicalId}`;
        const gp = finding.gamePath;
        const altStoreGp = gp.startsWith("/Lotus/StoreItems/")
            ? gp.replace("/Lotus/StoreItems/", "/Lotus/")
            : gp.startsWith("/Lotus/")
              ? `/Lotus/StoreItems${gp.slice("/Lotus".length)}`
              : gp;
        const peEntry = primaryIndex.peByPath.get(gp) ?? primaryIndex.peByPath.get(altStoreGp) ?? null;
        const peSyndFavours =
            primaryIndex.peSyndByPath.get(gp) ?? primaryIndex.peSyndByPath.get(altStoreGp) ?? [];
        const peRecipes =
            primaryIndex.peRecipesByResult.get(gp) ?? primaryIndex.peRecipesByResult.get(altStoreGp) ?? [];
        const peRegionRewards =
            primaryIndex.peRegionRewardsByPath.get(gp) ??
            primaryIndex.peRegionRewardsByPath.get(altStoreGp) ??
            [];
        const gpNoBp = gp.replace(/Blueprint$/, "");
        const exactWfRelic = primaryIndex.wfRelicsByPath.get(gp);
        const exactWfItem = primaryIndex.wfByPath.get(gp);
        const wfEntry =
            primaryIndex.wfByPath.get(gp) ??
            primaryIndex.wfByPath.get(altStoreGp) ??
            primaryIndex.wfByPath.get(gpNoBp) ??
            primaryIndex.wfRelicsByPath.get(gp) ??
            null;
        const dispNorm = normalizeWikiLookupKey(displayName);
        const dispNoBpNorm = dispNorm.replace(/\s+blueprint$/, "");
        const relicGradeMatch = displayName.match(RELIC_GRADE_RE);

        // Build extra DE drop-table lookup names from All.json drops[].type & camelCase gamePath leaf (for short component names like "Barrel Blueprint" -> "Vondar Barrel Blueprint" or "Left Gauntlet" -> "Furax Wraith Left Gauntlet")
        const extraDeLookupNames: string[] = [];
        if (wfEntry?.name) extraDeLookupNames.push(wfEntry.name);
        for (const d of wfEntry?.drops ?? []) {
            if (d.type) extraDeLookupNames.push(d.type.replace(/^\d+\s*x\s+/i, "").trim());
        }
        if (/\bHelmet\b/i.test(displayName)) {
            extraDeLookupNames.push(displayName.replace(/\bHelmet\b/i, "Neuroptics"));
        }
        if (/\b(?:Chassis|Systems|Neuroptics)$/i.test(displayName)) {
            extraDeLookupNames.push(`${displayName} Blueprint`);
        }
        const leafRaw = gp.split("/").pop() ?? "";
        if (leafRaw.length >= 6) {
            const camelWords = leafRaw
                .replace(/([a-z])([A-Z])/g, "$1 $2")
                .replace(/Component$/, "")
                .trim();
            if (camelWords.length >= 6) extraDeLookupNames.push(camelWords);
        }

        // Per-provider untruncated real primary passages collected from corpus files
        let hasMatchedDeRow = false;
        const matchedPeFactsSet = new Set<string>();
        const matchedWfItemsFactsSet = new Set<string>();
        const matchedWikiCorpusPassagesSet = new Set<string>();
        const isWikiTextSafeForClaim = (text: string): boolean => {
            const hasNeg = /\b(untradable|not tradable|cannot be traded|non-tradable|untradeable|not tradeable)\b/i.test(text);
            const hasPos = /\b(tradable|can be traded|player trading|may be traded|tradeable)\b/i.test(text);
            if (verifiedTradable && hasNeg) return false;
            if (!verifiedTradable && hasPos && !hasNeg) return false;
            if (rewardForm === "built_item" && /\b(blueprint only|only the blueprint)\b/i.test(text)) return false;
            return true;
        };
        let matchedWikiUrl = WIKI_PROVIDERS.warframe_wiki.articleBaseUrl;
        let matchedWikiPermanentUrl = WIKI_PROVIDERS.warframe_wiki.articleBaseUrl;
        let matchedWikiRevision = "warframe_wiki_corpus";
        let matchedWikiLocator = `WarframeWiki#${displayName}`;

        const wfItemsEvidenceId = `check:corroborating:warframe_items:${canonicalId}`;
        const wikiPrimaryEvidenceId = `check:warframe_wiki:primary:${canonicalId}`;
        // A positive public Codex relic record is release evidence, including for
        // vaulted/refined relics. It does not certify any vendor or drop route.
        const publicRelic = exactWfRelic?.codexSecret === false && exactWfRelic.type === "Relic" && exactWfRelic.rewards?.length;
        const itemType = exactWfItem?.type;
        const wfRecord = publicRelic ? exactWfRelic : exactWfItem;
        const wfFile = publicRelic ? "Relics.json" : "All.json";
        const typedRecordId = `check:wf_items:exact:${canonicalId}`;
        const wfRecordName = wfRecord?.name ? normalizeWikiLookupKey(wfRecord.name) : "";
        const typedRecord = !suppressStandaloneAcquisition && wfRecordName && wfRecord?.type
            && (wfRecordName === dispNorm || cleanAliases.some((alias) => normalizeWikiLookupKey(alias) === wfRecordName))
            && (publicRelic || /\b(?:mod|arcane)\b/i.test(itemType ?? ""));
        if (typedRecord && wfRecord) {
            const url = `https://raw.githubusercontent.com/WFCD/warframe-items/${primaryIndex.wfItemsCommitSha}/data/json/${wfFile}`;
            providerChecks.push({
                evidenceId: typedRecordId, provider: "corroborating", displayLabel: `WFCD warframe-items (${wfFile})`,
                url, finalUrl: url, permanentUrl: url, revision: `commit:${primaryIndex.wfItemsCommitSha}`,
                retrievedAtUtc: reviewedAtUtc, contentSha256: primaryIndex.wfFileDigests.get(wfFile)!,
                section: wfFile, locator: `${wfFile}#${wfRecord.uniqueName}`, exactEntityMatched: true,
                matchedEntityName: wfRecord.name, excerpt: `${wfRecord.name} — type: ${wfRecord.type}${publicRelic ? `; codexSecret: false; vaulted: ${String(wfRecord.vaulted)}; published relic rewards: ${wfRecord.rewards!.length}` : ""}`,
                evidenceRole: publicRelic ? "supports_release" : "supports_identity_only", queryTerms: [wfRecord.name, gp],
                upstreamLineage: { originFamily: "wfcd_warframe_items" }, limitations: [],
            });
        }

        // Build factual DE Public Export base description directly from Export*.json + dict.en.json
        if (peEntry) {
            const peBits: string[] = [];
            if (typeof peEntry.rec.platinumCost === "number" && peEntry.rec.platinumCost > 0) {
                peBits.push(`In-Game Market: ${peEntry.rec.platinumCost} Platinum`);
            }
            if (typeof peEntry.rec.creditsCost === "number" && peEntry.rec.creditsCost > 0) {
                peBits.push(`In-Game Market: ${peEntry.rec.creditsCost.toLocaleString("en-US")} Credits`);
            }
            if (peEntry.file === "ExportCodex.json") peBits.push(`Public Codex scan: ${String(peEntry.rec.reqScans)} required; secret=false`);
            if (peEntry.rec.excludeFromMarket === true) {
                peBits.push("excludeFromMarket=true");
            }
            const isSwTennoGen =
                (Array.isArray(peEntry.rec.excludedPlatforms) && peEntry.rec.excludedPlatforms.length > 0) ||
                /\/SW[A-Z]/.test(peEntry.path) ||
                /\bdesigned by\b/i.test(peEntry.localizedDescription);
            if (isSwTennoGen) {
                const platExcl = Array.isArray(peEntry.rec.excludedPlatforms)
                    ? ` (excludedPlatforms: ${(peEntry.rec.excludedPlatforms as string[]).join(",")})`
                    : "";
                peBits.push(`TennoGen (In-Game Market) / TennoGen (Steam)${platExcl}`);
            }
            if (peEntry.file === "ExportBoosterPacks.json" && Array.isArray(peEntry.rec.components)) {
                peBits.push(`${peEntry.rec.components.length} component entries`);
            }
            if (peEntry.localizedDescription && peEntry.localizedDescription.length > 0) {
                const descClean = peEntry.localizedDescription.replace(/\s+/g, " ").trim().slice(0, 220);
                peBits.push(`description: "${descClean}"`);
            }
            matchedPeFactsSet.add(
                `${peEntry.file} (${peEntry.path}): ${effectiveMatchedEntityName}${
                    peBits.length > 0 ? ` — ${peBits.join("; ")}` : ""
                }`,
            );
        }
        for (const fav of peSyndFavours) {
            const costBits: string[] = [];
            if (fav.standingCost > 0) {
                costBits.push(`${fav.standingCost.toLocaleString("en-US")} ${fav.synName} Standing`);
            }
            if (fav.creditsCost > 0) {
                costBits.push(`${fav.creditsCost.toLocaleString("en-US")} Credits`);
            }
            matchedPeFactsSet.add(
                `ExportSyndicates.json (${fav.synKey}): ${effectiveMatchedEntityName} — ${fav.synName}${
                    fav.initiationReward
                        ? " (initiationReward)"
                        : `: ${costBits.length > 0 ? costBits.join(", ") : "0 Standing"} (Rank ${fav.requiredLevel})`
                }`,
            );
        }
        for (const recp of peRecipes.slice(0, 2)) {
            const bpPrice = typeof recp.rec.buildPrice === "number" ? recp.rec.buildPrice : 0;
            const crCost = typeof recp.rec.creditsCost === "number" ? recp.rec.creditsCost : 0;
            const ingr = Array.isArray(recp.rec.ingredients)
                ? (recp.rec.ingredients as Array<Record<string, unknown>>)
                      .map((ing) => {
                          const it = typeof ing.ItemType === "string" ? ing.ItemType : "";
                          const ic = typeof ing.ItemCount === "number" ? ing.ItemCount : 1;
                          const peIng = primaryIndex.peByPath.get(it);
                          return `${ic} ${peIng?.localizedName || it.split("/").pop() || it}`;
                      })
                      .join(", ")
                : "";
            matchedPeFactsSet.add(
                `ExportRecipes.json (${recp.path}): ${effectiveMatchedEntityName} — buildPrice ${bpPrice.toLocaleString("en-US")} Credits${
                    crCost > 0 ? `, In-Game Market: ${crCost.toLocaleString("en-US")} Credits` : ""
                }${ingr ? `, ingredients: ${ingr}` : ""}`,
            );
        }
        const peSentinelOwner =
            primaryIndex.peSentinelByWeaponPath.get(gp) ??
            primaryIndex.peSentinelByWeaponPath.get(altStoreGp) ??
            null;
        if (peSentinelOwner) {
            matchedPeFactsSet.add(
                `ExportSentinels.json (${peSentinelOwner.sentinelPath}): Inherent with ${peSentinelOwner.sentinelName} (1 ${peSentinelOwner.sentinelName} defaultWeapon=${gp})`,
            );
        }
        for (const rr of peRegionRewards) {
            matchedPeFactsSet.add(
                `ExportRegions.json (${rr.tag}): ${effectiveMatchedEntityName} — ${rr.regionName}${
                    rr.systemName ? ` (${rr.systemName})` : ""
                }${rr.credits > 0 ? `, ${rr.credits.toLocaleString("en-US")} Credits` : ""}${
                    rr.challengeLabels.length > 0 ? `, tasks: ${rr.challengeLabels.join("; ")}` : ""
                }`,
            );
        }

        // Build ScopedAcquisitionClaim[] from shipped routes, matching REAL primary corpus records per route
        const claims: ScopedAcquisitionClaim[] = [];
        const reviewedTableFingerprintByRouteId = new Map<string, string>();
        const reviewedDeCategoricalPayoutByRoute = new Map<string, ReviewedDeCategoricalPayout>();
        const publishedDistributionIds: string[] = [];
        const historicalRoutes: PassBHistoricalEvidence[] = [];

        if (!suppressStandaloneAcquisition) {
            for (const r of shippedRoutes) {
                const methodKind = mapRouteToMethodKind(r);
                const availability = mapRouteToAvailability(r);

                // Match real DE Drop Table row (for drop-table routes), including exact route rewardAlias.value
                // (e.g. "Equinox Day Aspect Blueprint", "Equinox Night Aspect Blueprint", "Oberon Systems Blueprint")
                const routeDeLookupNames =
                    r.rewardAlias?.value && r.rewardAlias.value.trim().length >= 3
                        ? [...extraDeLookupNames, ...cleanAliases, r.rewardAlias.value.trim()]
                        : [...extraDeLookupNames, ...cleanAliases];
                // shippedRoutesById already resolved the raw reward through
                // the exact canonical ID crosswalk (e.g. mods: → items: for Arcanes).
                const payoutRoute = r.rewardItemId === canonicalId ? r : { ...r, rewardItemId: canonicalId };
                const material = routeMaterialQuote(finding, r, corpus);
                const publishedSource = material && r.sourceId === "data:resourcebyavatar/rare-orokin-storage-container-lua-music-puzzle"
                    ? { ...r, sourceId: "data:resourcebyavatar/rare-orokin-storage-container" } : r;
                const bossCellProof = canonicalId === cellId ? findRegionalBossCellPayout(r, bossCellProofs) : undefined;
                const bossCellRow = bossCellProof?.evidence.table[bossCellProof.slotIndex];
                const requiresBossCellProof = requiresRegionalBossCellEvidence(r);
                const sigil = resolvePassBSigilQuote(finding, payoutRoute, corpus);
                const categorical = deManifest?.status === "ok" && deManifest.sha256
                    ? matchRepeatedDeCategoricalPayout(payoutRoute, primaryIndex, deManifest.sha256) : null;
                const matchedDeRow = categorical?.member ?? (bossCellProof?.slotIndex === 1 && bossCellRow
                    ? primaryIndex.deByItemNorm.get(dispNorm)?.find(row => row.locator === bossCellRow.locator
                        && quoteDePayoutRow(row) === bossCellRow.excerpt) ?? null
                    : requiresBossCellProof || sigil ? null : matchBestDeDropRowForRoute(
                        publishedSource,
                        displayName,
                        cleanAliases,
                        routeDeLookupNames,
                        primaryIndex,
                    ) ?? findPassBConditionalDropRow(finding, publishedSource, primaryIndex.deByItemNorm.get(dispNorm) ?? []));

                // Resolve human-readable sourceName from matched primary corpus record first, then curated map
                let sourceName = sigil?.sourceName ?? formatRouteSourceName(r);
                if (matchedDeRow) {
                    sourceName = matchedDeRow.sourceHeader;
                } else if (
                    r.sourceKind === "vendor" &&
                    !CURATED_SOURCE_NAME_MAP[r.sourceId] &&
                    peSyndFavours.length > 0
                ) {
                    const sidNorm = r.sourceId.toLowerCase();
                    const matchedFav =
                        peSyndFavours.find((f) =>
                            sidNorm.includes(f.synName.toLowerCase().replace(/[^a-z0-9]+/g, "-")),
                        ) ?? (peSyndFavours.length === 1 ? peSyndFavours[0] : null);
                    if (matchedFav) sourceName = matchedFav.synName;
                }

                const stage = extractConcreteClaimStage(r, matchedDeRow?.rotationOrStage ?? null);
                const location = r.context.locationLabel?.trim() || sourceName;
                const costs = [
                    ...r.costs
                        .filter((c) => typeof c.amount === "number" && c.amount >= 0)
                        .map((c) => ({
                            currency: formatCostCurrencyName(c.currencyId),
                            amount: c.amount!,
                        })),
                    ...r.inputs
                        .filter((inp) => inp.count > 0)
                        .map((inp) => ({
                            currency: formatCostCurrencyName(inp.itemId),
                            amount: inp.count,
                        })),
                ];

                const claimEvidenceIds: string[] = [];
                const pinned = resolvePassBPinnedRouteEvidence(finding, payoutRoute, corpus, patchlogSource);
                const payoutSlot = pinned?.conditionalPayout?.locator ?? bossCellRow?.locator ?? r.context.tableId ?? sigil?.record.locator ?? matchedDeRow?.locator ?? null;
                if (pinned) {
                    for (const record of pinned.records) {
                        providerChecks.push(record);
                        claimEvidenceIds.push(record.evidenceId);
                        if (availability === "current") publishedDistributionIds.push(record.evidenceId);
                    }
                    sourceName = pinned.sourceName;
                }
                if (availability === "retired" || methodKind === "retired_historical") {
                    // Legacy key routes may have an unknown raw flag even when the
                    // reviewed source classification identifies a retired claim.
                    const historicalRoute = availability === "retired" && payoutRoute.availability !== "retired"
                        ? { ...payoutRoute, availability: "retired" as const } : payoutRoute;
                    const candidate =
                        resolvePassBHistoricalEvidence(finding, historicalRoute, corpus, patchlogSource) ??
                        resolveHistoricalRouteQuote(finding, r, corpus, cleanAliases);
                    const history = candidate && bindQuoteAlias(candidate.alias) ? candidate : null;
                    if (history) {
                        historicalRoutes.push(history);
                        providerChecks.push(history.distribution);
                        claimEvidenceIds.push(history.distribution.evidenceId);
                        if (mentionsQuoteName(history.distribution.excerpt, history.sourceName) && !matchedDeRow) sourceName = history.sourceName;
                        if (history.retirement) {
                            providerChecks.push(history.retirement);
                            claimEvidenceIds.push(history.retirement.evidenceId);
                        }
                    }
                    if (!history?.retirement) {
                        discrepancies.push(`Retired route "${r.id}" lacks a pinned original award and explicit termination for this source.`);
                    }
                }
                if (material) {
                    providerChecks.push(material);
                    claimEvidenceIds.push(material.evidenceId);
                    if (r.sourceId === "data:key/abyssal-beacon" && !matchedDeRow) sourceName = "Abyssal Zone";
                }
                if (r.rewardItemId === canonicalId && r.sourceKind === "other" && r.sourceId.startsWith("data:kim/date-scene/")
                    && r.availability === "available" && r.repeatability === "one-time"
                    && r.context.stageLabel === "Loved" && r.context.availabilityWindow === "One inbox scene per week"
                    && r.prerequisites.some(({ id }) => id === "quest_the_hex") && r.chance.kind === "unknown"
                    && r.costs.length === 0 && r.inputs.length === 0 && (r.quantityMin ?? 1) === 1 && (r.quantityMax ?? 1) === 1
                    && literalName(r.rewardAlias.value) === literalName(displayName)
                    && r.sourceId === `data:kim/date-scene/${displayName.split("'s ", 1)[0]!.toLowerCase()}`) {
                    const release = releaseCorroboration.find({ ...finding, aliases: cleanAliases });
                    if (release.kind === "released" && release.source === "DE Hex date scenes" && r.evidence.some(e =>
                        e.source === "official" && e.confidence === "verified" && e.sourceRevision === "patch-notes/pc/45-0-0"
                        && e.locator === release.record.locator && e.sourceUrl === release.record.permanentUrl
                        && e.recordKey === release.record.contentSha256 && e.field && release.record.excerpt.startsWith(`${e.field}\n`))) {
                        providerChecks.push(release.record);
                        claimEvidenceIds.push(release.record.evidenceId);
                        publishedDistributionIds.push(release.record.evidenceId);
                        sourceName = "The Hex";
                    }
                }
                if (!pinned && !material && !matchedDeRow && !sigil) {
                    const mechanic = resolvePassBPinnedPayout(finding, payoutRoute, corpus, formatCostCurrencyName, patchlogSource)
                        ?? resolvePassBMechanicQuote(finding, payoutRoute, corpus);
                    if (mechanic && bindQuoteAlias(mechanic.alias)) {
                        providerChecks.push(mechanic.record);
                        claimEvidenceIds.push(mechanic.record.evidenceId);
                        publishedDistributionIds.push(mechanic.record.evidenceId);
                        sourceName = mechanic.sourceName;
                    }
                }
                if (matchedPeFactsSet.size > 0) claimEvidenceIds.push(primaryEvidenceId);
                if (publicRelic && typedRecord) claimEvidenceIds.push(typedRecordId);
                let quotedDropRow: string | null = null;
                if (matchedDeRow && deManifest?.status === "ok" && deManifest.sha256) {
                    hasMatchedDeRow = true;
                    const fingerprint = primaryIndex.deModRows.get(matchedDeRow)?.tableFingerprint;
                    if (fingerprint) reviewedTableFingerprintByRouteId.set(r.id, fingerprint);
                    const proof = categorical?.proof;
                    const excerpt = proof?.excerpt ?? quoteDePayoutRow(matchedDeRow);
                    if (proof) reviewedDeCategoricalPayoutByRoute.set(r.id, proof);
                    else quotedDropRow = excerpt;
                    const evidenceId = proof?.evidenceId ?? `check:de_official:row:${canonicalId}:${r.id}`;
                    const finalUrl = deManifest.finalUrl ?? deManifest.requestedUrl;
                    providerChecks.push({
                        evidenceId,
                        provider: "de_official",
                        displayLabel: "Digital Extremes PC Drop Tables",
                        url: deManifest.requestedUrl,
                        finalUrl,
                        permanentUrl: finalUrl,
                        revision: `sha256:${deManifest.sha256}`,
                        retrievedAtUtc: deManifest.retrievedAtUtc,
                        contentSha256: deManifest.sha256,
                        section: matchedDeRow.section,
                        locator: proof?.locator ?? matchedDeRow.locator,
                        exactEntityMatched: true,
                        matchedEntityName: effectiveMatchedEntityName,
                        excerpt,
                        evidenceRole: "supports_acquisition",
                        queryTerms: [effectiveMatchedEntityName],
                        upstreamLineage: { originFamily: "de_official_primary" },
                        limitations: availability === "unknown" ? ["The published table does not establish current access or payout."] : [],
                    });
                    claimEvidenceIds.push(evidenceId);
                    if (availability === "current" && (matchedDeRow.chanceFraction ?? 0) > 0) publishedDistributionIds.push(evidenceId);
                } else if (deManifest?.status === "ok" && deManifest.sha256) {
                    const extraDe = sigil ?? resolvePassBSharedModPayout(
                        finding,
                        r,
                        primaryIndex.deModRowsBySource.get(r.sourceId) ?? [],
                        (row) => primaryIndex.deModRows.get(row),
                        deManifest,
                    );
                    if (extraDe && bindQuoteAlias(extraDe.alias)) {
                        hasMatchedDeRow = true;
                        quotedDropRow = extraDe.record.excerpt;
                        providerChecks.push(extraDe.record);
                        claimEvidenceIds.push(extraDe.record.evidenceId);
                        sourceName = extraDe.sourceName;
                        if (availability === "current") publishedDistributionIds.push(extraDe.record.evidenceId);
                    }
                }

                if (canonicalId === salvageId && r.chance.kind === "unknown" && r.sourceKind === "enemy"
                    && r.evidence.some(record => record.field === "Container Region Resource trigger and table selection")
                    && deManifest?.status === "ok" && deManifest.sha256) {
                    const rolls = (primaryIndex.deRegionalRolls.get(r.sourceId) ?? []).filter(row => row.rawItemCell === "Region Resource");
                    for (const [index, containerRow] of rolls.entries()) {
                        const url = deManifest.finalUrl ?? deManifest.requestedUrl;
                        const evidenceId = `check:de_official:container_roll:${canonicalId}:${r.id}:${index}`;
                        providerChecks.push({
                            evidenceId, provider: "de_official", displayLabel: "Digital Extremes PC Drop Tables",
                            url: deManifest.requestedUrl, finalUrl: url, permanentUrl: url, revision: `sha256:${deManifest.sha256}`,
                            retrievedAtUtc: deManifest.retrievedAtUtc, contentSha256: deManifest.sha256,
                            section: containerRow.section, locator: containerRow.locator,
                            exactEntityMatched: false, matchedEntityName: null,
                            excerpt: quoteDePayoutRow(containerRow),
                            evidenceRole: "supports_table_trigger", queryTerms: [containerRow.sourceHeader, "Region Resource"],
                            upstreamLineage: { originFamily: "de_official_primary" },
                            limitations: ["Competing same-name container tables do not establish a unique per-break Salvage rate."],
                        });
                        claimEvidenceIds.push(evidenceId);
                        sourceName = containerRow.sourceHeader;
                    }
                }

                let regionalEffectiveChance: number | null = null;
                if (!pinned?.hasRegionalCell && r.chance.kind === "conditional" && r.chance.semantics === "table-slot" && regionResourcePage?.permanentUrl
                    && (!requiresBossCellProof || bossCellProof?.slotIndex === 0)
                    && r.evidence.some((record) => record.dataset === "Warframe Wiki: Region Resource")) {
                    const region = location === "Plains of Eidolon" ? "Earth" : location;
                    const scoped = regionalSlots.get(JSON.stringify([normalizeWikiLookupKey(region), dispNorm]));
                    const independentSelection = bossCellProof?.evidence.selection;
                    if (scoped && matchesRegionResourceQuantity(scoped, r) && (!independentSelection
                        || (independentSelection.excerpt === scoped.excerpt && independentSelection.sha256 === regionResourcePage.sha256))) {
                        const evidenceId = `check:warframe_wiki:region_resource:${canonicalId}:${r.id}`;
                        providerChecks.push({
                            evidenceId, provider: "warframe_wiki", displayLabel: "Warframe Wiki (Region Resource)",
                            url: regionResourcePage.url, finalUrl: regionResourcePage.url, permanentUrl: regionResourcePage.permanentUrl,
                            revision: `revid:${regionResourcePage.revid}`, retrievedAtUtc: regionResourcePage.retrievedAtUtc,
                            contentSha256: regionResourcePage.sha256, section: "Calculated Drop Chances", locator: "Region Resource#Calculated_Drop_Chances",
                            exactEntityMatched: true, matchedEntityName: displayName, excerpt: scoped.excerpt,
                            evidenceRole: "supports_acquisition", queryTerms: [displayName, region], upstreamLineage: { originFamily: "wiki_community" }, limitations: [],
                        });
                        claimEvidenceIds.push(evidenceId);
                        if (sourceName === "Plains of Eidolon") sourceName = region;
                        if (r.chance.trigger.kind === "known" && r.chance.trigger.semantics === "independent-roll"
                            && deManifest?.status === "ok" && deManifest.sha256) {
                            const matches = new Map<string, { record: ProviderEvidenceRecord; directRow?: DeOfficialDropRowObservation; effective: number | null }>();
                            const samePercent = (left: number, right: number) => Math.abs(left - right) < 1e-9;
                            let rolls = primaryIndex.deRegionalRolls.get(r.sourceId) ?? [];
                            if (bossCellRow) {
                                rolls = rolls.filter(row => row.locator === bossCellRow.locator && quoteDePayoutRow(row) === bossCellRow.excerpt);
                            } else if (canonicalId === salvageId && r.evidence.some(record => record.field === "Container Region Resource trigger and table selection")) {
                                const windows = rolls[0] && readRegionalTables && readRegionalTables(r.sourceId, rolls[0].sourceHeader);
                                const ground = windows && windows.filter(window => window.triggerChance === .25);
                                // The other same-name Railjack windows are not an
                                // alternative way of entering the Star Chart pool.
                                const row = ground?.length === 1 ? ground[0]!.rows[0] : undefined;
                                rolls = row?.rawItemCell === "Region Resource" ? [row] : [];
                            }
                            for (const row of rolls) {
                                const url = deManifest.finalUrl ?? deManifest.requestedUrl;
                                const excerpt = quoteDePayoutRow(row);
                                const triggerRecord: ProviderEvidenceRecord = {
                                    evidenceId: `check:de_official:regional_roll:${canonicalId}:${r.id}`, provider: "de_official",
                                    url: deManifest.requestedUrl, finalUrl: url, permanentUrl: url, revision: `sha256:${deManifest.sha256}`,
                                    retrievedAtUtc: deManifest.retrievedAtUtc, contentSha256: deManifest.sha256,
                                    section: row.section, locator: row.locator, exactEntityMatched: false, matchedEntityName: null,
                                    excerpt, evidenceRole: "supports_table_trigger", queryTerms: [row.sourceHeader, "Region Resource"],
                                    upstreamLineage: { originFamily: "de_official_primary" }, limitations: [],
                                };
                                const roll = readRegionalTableRoll(triggerRecord, r.sourceId);
                                if (!roll) continue;
                                const regionalSlot = roll.slot * scoped.chance;
                                if (samePercent(roll.trigger, r.chance.trigger.value) && samePercent(regionalSlot, r.chance.value)) {
                                    matches.set(excerpt, { record: triggerRecord, effective: roll.trigger * regionalSlot });
                                } else if (samePercent(roll.trigger * roll.slot, r.chance.trigger.value)
                                    && samePercent(scoped.chance, r.chance.value)) {
                                    // The shipped trigger folds two rolls together. Quote both, but
                                    // do not represent the product as a published trigger literal.
                                    matches.set(excerpt, { record: triggerRecord, effective: null });
                                } else if (!requiresBossCellProof && r.id.startsWith("route:regional-boss-resource/")
                                    && samePercent(roll.trigger, r.chance.trigger.value)) {
                                    const publishedChance = r.chance.value;
                                    const directRow = primaryIndex.deByItemNorm.get(dispNorm)?.find((direct) =>
                                        direct.section === row.section && direct.sourceHeader === row.sourceHeader
                                        && direct.sourceDropChanceText === row.sourceDropChanceText && direct.rowIndex === row.rowIndex + 1
                                        && direct.chanceFraction !== null && samePercent(direct.chanceFraction + regionalSlot, publishedChance));
                                    if (directRow) matches.set(excerpt, { record: triggerRecord, directRow, effective: null });
                                }
                            }
                            if (matches.size === 1) {
                                const { record, directRow, effective } = matches.values().next().value!;
                                providerChecks.push(record);
                                claimEvidenceIds.push(record.evidenceId);
                                regionalEffectiveChance = effective;
                                if (directRow) {
                                    const directEvidence: ProviderEvidenceRecord = {
                                        ...record, evidenceId: `check:de_official:regional_direct:${canonicalId}:${r.id}`,
                                        locator: directRow.locator, excerpt: quoteDePayoutRow(directRow),
                                        exactEntityMatched: true, matchedEntityName: displayName,
                                        evidenceRole: "supports_acquisition", queryTerms: [directRow.sourceHeader, displayName],
                                    };
                                    providerChecks.push(directEvidence);
                                    claimEvidenceIds.push(directEvidence.evidenceId);
                                }
                                if (effective === null) {
                                    discrepancies.push(`Route "${r.id}" cites the published component rolls, but its aggregate conditional odds are not a single quoted payout slot.`);
                                }
                            }
                        }
                    }
                }

                // 2) For Relic Opening routes, also attach REAL warframe-items/raw/Relics.json record naming the exact input relic
                if (r.sourceKind === "relic") {
                    const inpId = r.inputs[0]?.itemId;
                    const inpGp = inpId ? inpId.replace(/^(?:items|mods):/, "") : null;
                    const wfRelic = inpGp ? primaryIndex.wfRelicsByPath.get(inpGp) : null;
                    if (wfRelic) {
                        if (!matchedDeRow) {
                            sourceName = wfRelic.name;
                        }
                        const rwMatch = (wfRelic.rewards ?? []).find((rw) => {
                            const nm = normalizeWikiLookupKey(rw.item?.name ?? "");
                            return (
                                nm === dispNorm ||
                                nm.endsWith(` ${dispNorm}`) ||
                                (wfEntry ? nm === normalizeWikiLookupKey(wfEntry.name) : false)
                            );
                        });
                        matchedWfItemsFactsSet.add(
                            `Relics.json (${wfRelic.uniqueName}): 1 ${wfRelic.name} -> ${
                                rwMatch?.item?.name ?? displayName
                            }${rwMatch?.chance != null ? ` (${rwMatch.chance}%, ${rwMatch.rarity ?? ""})` : ""}`,
                        );
                        claimEvidenceIds.push(wfItemsEvidenceId);
                    }
                }

                // 3) For Void Relic Refinement routes, attach REAL Void Relic#Usage > Refinement + Module:Void/data + Relics.json (NEVER cite de_official!)
                if (r.sourceId === "data:relic-refinement" && relicGradeMatch) {
                    const vrPage = primaryIndex.wikiPages.get("Void Relic");
                    const refSecFull = vrPage?.fullAcquisitionSections.find((s) => /Refinement/i.test(s.headingPath));
                    const refFullText = refSecFull?.plainText.replace(/\s+/g, " ").trim() ?? "";
                    const baseKey = normalizeWikiLookupKey(`${relicGradeMatch[1]} ${relicGradeMatch[2]}`);
                    const voidMeta = primaryIndex.voidRelicByBaseName.get(baseKey);
                    const inpId = r.inputs[0]?.itemId;
                    const inpRec = inpId
                        ? FULL_CATALOG.recordsById[inpId as keyof typeof FULL_CATALOG.recordsById]
                        : null;
                    const inpGp = inpId ? inpId.replace(/^(?:items|mods):/, "") : null;
                    const wfRelic = primaryIndex.wfRelicsByPath.get(gp) ?? (inpGp ? primaryIndex.wfRelicsByPath.get(inpGp) : null);
                    if (wfRelic) {
                        matchedWfItemsFactsSet.add(
                            `Relics.json (${gp}): ${displayName} refined from 1 ${
                                inpRec?.displayName ?? `${relicGradeMatch[1]} ${relicGradeMatch[2]} Intact`
                            } (${wfRelic.uniqueName})`,
                        );
                        claimEvidenceIds.push(wfItemsEvidenceId);
                    }
                    if (refFullText) {
                        const needsSubtractionNote = costs.some((c) => c.amount === 75);
                        matchedWikiCorpusPassagesSet.add(
                            `Void Relic#Usage > Refinement: ${refFullText}${
                                needsSubtractionNote
                                    ? " [Per quoted subtraction rule: Radiant 100 - Exceptional 25 = 75 Void Traces]"
                                    : ""
                            }${
                                voidMeta
                                    ? ` | Module:Void/data[${relicGradeMatch[1]} ${relicGradeMatch[2]}]: ${
                                          voidMeta.vaulted ? "Vaulted" : "Unvaulted"
                                      }`
                                    : ""
                            }`,
                        );
                        if (vrPage) {
                            matchedWikiUrl = vrPage.url;
                            matchedWikiPermanentUrl = vrPage.permanentUrl ?? vrPage.url;
                            matchedWikiRevision = vrPage.revid ? `revid:${vrPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = "Void Relic#Usage_>_Refinement";
                        }
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                }

                // 4) For Market / TennoGen routes, attach warframe-items/All.json, Module:Blueprints/data, Module:TennoGen/data, and exact Wiki Market/Syandana/Armor row when present
                if (r.sourceKind === "market") {
                    if (wfEntry && (typeof wfEntry.marketCost === "number" || typeof wfEntry.bpCost === "number")) {
                        const bits: string[] = [];
                        if (typeof wfEntry.marketCost === "number" && wfEntry.marketCost > 0) {
                            bits.push(`In-Game Market: ${wfEntry.marketCost} Platinum`);
                        }
                        if (typeof wfEntry.bpCost === "number" && wfEntry.bpCost > 0) {
                            bits.push(`In-Game Market: ${wfEntry.bpCost.toLocaleString("en-US")} Credits`);
                        }
                        if (bits.length > 0) {
                            matchedWfItemsFactsSet.add(
                                `All.json (${wfEntry.uniqueName}): ${wfEntry.name} — ${bits.join("; ")}`,
                            );
                            claimEvidenceIds.push(wfItemsEvidenceId);
                        }
                    }
                    const bpMeta =
                        primaryIndex.blueprintsByName.get(dispNorm) ??
                        primaryIndex.blueprintsByName.get(dispNoBpNorm);
                    if (bpMeta && (bpMeta.marketCost != null || bpMeta.bpCost != null)) {
                        const bpBits: string[] = [];
                        if (bpMeta.marketCost != null) bpBits.push(`${bpMeta.marketCost} Platinum`);
                        if (bpMeta.bpCost != null) {
                            bpBits.push(`${bpMeta.bpCost.toLocaleString("en-US")} Credits`);
                        }
                        matchedWikiCorpusPassagesSet.add(
                            `Module:Blueprints/data[${bpMeta.name}]: In-Game Market — ${bpBits.join(", ")}`,
                        );
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                    const tg = primaryIndex.tennogenByName.get(dispNorm);
                    if (tg) {
                        matchedWikiCorpusPassagesSet.add(
                            `Module:TennoGen/data[${tg.name}]: TennoGen (In-Game Market) / TennoGen (Steam) by ${tg.artists.join(", ") || "Community Artist"}`,
                        );
                        matchedWikiLocator = `Module:TennoGen/data#${tg.name}`;
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                    // Check item's own dedicated Wiki page (#Acquisition FIRST, then #Lead) + TennoGen / Syandana / Armor (Cosmetic) grouped pages for exact solo & bundle Platinum prices!
                    const ownMarketPage =
                        corpus.getPageWithSubpages("warframe_wiki", displayName)?.primary ??
                        corpus.getPageWithSubpages("warframe_wiki", displayName.replace(/\s+Blueprint$/i, ""))?.primary;
                    if (
                        ownMarketPage &&
                        !ownMarketPage.missing &&
                        normalizeWikiLookupKey(ownMarketPage.resolvedTitle) === dispNorm
                    ) {
                        const ownSnip =
                            extractWikiSectionSnippet(ownMarketPage, /Acquisition|Purchase|Bundle/i, null, 500) ??
                            extractWikiSectionSnippet(ownMarketPage, /Lead/i, null, 380);
                        if (ownSnip) {
                            matchedWikiCorpusPassagesSet.add(
                                `${ownSnip.locator} (In-Game Market / TennoGen (In-Game Market) / TennoGen (Steam)): ${ownSnip.text}`,
                            );
                            matchedWikiUrl = ownMarketPage.url;
                            matchedWikiPermanentUrl = ownMarketPage.permanentUrl ?? ownMarketPage.url;
                            matchedWikiRevision = ownMarketPage.revid ? `revid:${ownMarketPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = ownSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                    for (const grpTitle of ["Syandana", "Armor (Cosmetic)", "TennoGen"]) {
                        const gpPage = primaryIndex.wikiPages.get(grpTitle);
                        const rowSnip = extractWikiSectionSnippet(gpPage, /Market|TennoGen|Bundles|Lead/i, displayName, 360);
                        if (rowSnip) {
                            matchedWikiCorpusPassagesSet.add(`${rowSnip.locator} (In-Game Market): ${rowSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                            break;
                        }
                    }
                    // Market bundle pages (e.g. Crystal Bastion Collection 740p, Lavos Khymia Collection 425p, Day of the Dead Threads II 80p, Requiem Eterna Relic Pack 85p)
                    const bundleTitleCandidates: string[] = [];
                    if (r.context.variant && /bundle/i.test(r.context.variant)) {
                        const cleanBundleTitle = r.context.variant.split(/\s*(?:\u2014|--|\()/)[0]?.trim() ?? "";
                        if (cleanBundleTitle) bundleTitleCandidates.push(cleanBundleTitle);
                    }
                    if (r.id.includes("crystal-bastion")) bundleTitleCandidates.push("Crystal Bastion Collection");
                    if (r.id.includes("requiem-eterna/market")) bundleTitleCandidates.push("Void Relic");
                    for (const bt of bundleTitleCandidates) {
                        const bPage =
                            primaryIndex.wikiPages.get(bt) ??
                            corpus.getPageWithSubpages("warframe_wiki", bt)?.primary;
                        const platCostAmt = costs.find((c) => c.currency === "Platinum")?.amount;
                        const platNeedle = platCostAmt ? `${platCostAmt} Platinum` : "Platinum";
                        const bSnip =
                            extractWikiSectionSnippet(bPage, /./, platNeedle, 460) ??
                            extractWikiSectionSnippet(bPage, /Acquisition|Lead/i, "Platinum", 460) ??
                            extractWikiSectionSnippet(bPage, /Acquisition|Lead/i, null, 420);
                        if (bSnip && bPage) {
                            matchedWikiCorpusPassagesSet.add(`${bSnip.locator} (In-Game Market): ${bSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                            break;
                        }
                    }
                }

                // 5) For Baro / Void Surplus / Vendor / Nightwave / Clan / Circuit / Lua / Daily Tribute / Quest / Junction / Other routes,
                //    extract REAL matching passages from Wiki Lua modules, Wiki articles, and warframe-items/raw/All.json!
                if (r.sourceId === "data:vendor/baro-ki-teer/void-surplus") {
                    const vsPage = primaryIndex.wikiPages.get("Void Surplus");
                    const leadSnip = extractWikiSectionSnippet(vsPage, /Lead/i, "50,000", 300);
                    const rwSnip = extractWikiSectionSnippet(vsPage, /Rewards/i, displayName, 260);
                    if (leadSnip) {
                        matchedWikiCorpusPassagesSet.add(
                            `Void Surplus: ${leadSnip.text}${rwSnip ? ` | ${rwSnip.text}` : ""}`,
                        );
                        if (vsPage) {
                            matchedWikiUrl = vsPage.url;
                            matchedWikiPermanentUrl = vsPage.permanentUrl ?? vsPage.url;
                            matchedWikiRevision = vsPage.revid ? `revid:${vsPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = leadSnip.locator;
                        }
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                } else if (r.sourceId === "data:baro/void-trader" || r.sourceId.includes("baro")) {
                    const baroHit =
                        primaryIndex.baroByName.get(dispNorm) ??
                        primaryIndex.baroByName.get(`${dispNorm} (left)`) ??
                        primaryIndex.baroByName.get(`${dispNorm} (right)`) ??
                        (intactRelicMatch
                            ? primaryIndex.baroByName.get(
                                  normalizeWikiLookupKey(`${intactRelicMatch[1]} ${intactRelicMatch[2]} Relic`),
                              )
                            : undefined);
                    if (baroHit) {
                        const costBits: string[] = [];
                        if (baroHit.ducats != null) costBits.push(`${baroHit.ducats} Orokin Ducats`);
                        if (baroHit.credits != null) {
                            costBits.push(`${baroHit.credits.toLocaleString("en-US")} Credits`);
                        }
                        matchedWikiCorpusPassagesSet.add(
                            `Module:Baro/data[${baroHit.name}]: Baro Ki'Teer — ${costBits.join(", ")}`,
                        );
                        matchedWikiLocator = `Module:Baro/data#Items[${baroHit.name}]`;
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                }

                // Use the exact payout when the full pinned offer is available.
                if (!pinned && (
                    r.sourceKind === "vendor" ||
                    r.sourceKind === "nightwave" ||
                    r.sourceId.startsWith("data:tokens/")
                )) {
                    const vHitCandidates: WikiVendorOfferingEntry[] = [
                        ...(primaryIndex.vendorByItemName.get(dispNorm) ?? []),
                        ...(dispNoBpNorm !== dispNorm ? (primaryIndex.vendorByItemName.get(dispNoBpNorm) ?? []) : []),
                        ...(primaryIndex.vendorByItemName.get(`${dispNorm} blueprint`) ?? []),
                        ...(wfEntry ? (primaryIndex.vendorByItemName.get(normalizeWikiLookupKey(wfEntry.name)) ?? []) : []),
                        ...(intactRelicMatch
                            ? (primaryIndex.vendorByItemName.get(
                                  normalizeWikiLookupKey(`${intactRelicMatch[1]} ${intactRelicMatch[2]} Relic`),
                              ) ?? [])
                            : []),
                    ];
                    const seenVh = new Set<string>();
                    const vHits = vHitCandidates.filter((vh) => {
                        const k = `${vh.vendorName}|${vh.itemName}|${vh.cost ?? JSON.stringify(vh.costMap)}`;
                        if (seenVh.has(k)) return false;
                        seenVh.add(k);
                        return true;
                    });
                    const vendorSyndicateNameByVendor: Readonly<Record<string, string>> = {
                        "Chief Neressh": "Cleaving Glaive",
                        Minerva: "The Hex",
                        Velimir: "The Hex",
                        Amir: "The Hex",
                        Aoi: "The Hex",
                        Eleanor: "The Hex",
                        Quincy: "The Hex",
                        Flare: "The Hex",
                        Kaya: "The Hex",
                        "Bird 3": "Cavia",
                        Cavalero: "The Holdfasts",
                        Hombask: "The Holdfasts",
                        "Archimedean Yonta": "The Holdfasts",
                        Daughter: "Entrati",
                        Father: "Entrati",
                        Son: "Entrati",
                        Otak: "Entrati",
                        Grandmother: "Entrati",
                        Smokefinger: "Solaris United",
                        "The Business": "Solaris United",
                        Ticker: "Solaris United",
                        "Rude Zuud": "Solaris United",
                        Legs: "Solaris United",
                        Hok: "Ostron",
                        "Old Man Suumbaat": "Ostron",
                        "Fisher Hai-Luk": "Ostron",
                        "Master Teasonai": "Ostron",
                    };
                    for (const vh of vHits) {
                        const synAlias = vendorSyndicateNameByVendor[vh.vendorName];
                        const currDisplay =
                            vh.vendorName === "Nightwave" && /cred/i.test(vh.currency)
                                ? `${vh.currency} (Nightwave Cred)`
                                : /^standing$/i.test(vh.currency)
                                  ? `${vh.vendorName} Standing${synAlias ? ` (${synAlias} Standing)` : ""}`
                                  : vh.currency;
                        const costText = vh.costMap
                            ? Object.entries(vh.costMap)
                                  .map(([ck, cv]) => {
                                      const ckFmt = /^standing$/i.test(ck)
                                          ? `${vh.vendorName} Standing${synAlias ? ` (${synAlias} Standing)` : ""}`
                                          : /^stormer horrasque tag$/i.test(ck)
                                            ? `${ck} (Horrasque Stormer Tag)`
                                            : ck;
                                      return `${cv.toLocaleString("en-US")} ${ckFmt}`;
                                  })
                                  .join(", ")
                            : vh.cost != null
                              ? `${vh.cost.toLocaleString("en-US")} ${currDisplay}`
                              : "";
                        const vendorDisplayTag =
                            vh.vendorName === "The Steel Path Honors"
                                ? "The Steel Path Honors / Teshin"
                                : vh.vendorName;
                        matchedWikiCorpusPassagesSet.add(
                            `Module:Vendors/data[${vendorDisplayTag}]: ${vh.itemName} (${vh.itemType})${
                                costText ? ` for ${costText}` : ""
                            }${vh.qty != null && vh.qty > 1 ? ` (x${vh.qty})` : ""}`,
                        );
                        matchedWikiLocator = `Module:Vendors/data#Vendors[${vh.vendorName}]`;
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }

                    if (r.sourceId === "data:vendor/iron-wake/steel-meridian-surplus") {
                        const fmPage = primaryIndex.wikiPages.get("Flawed Mods");
                        const iwPage = primaryIndex.wikiPages.get("Iron Wake");
                        const flawedName = displayName.replace(/^(.+)\s+\(Flawed\)$/i, "Flawed $1");
                        const mod = primaryIndex.wikiModsRawByIdentity.get(gp)
                            ?? (variant === "flawed" ? primaryIndex.wikiModsRawByIdentity.get(normalizeWikiLookupKey(flawedName)) : undefined);
                        const supplement = primaryIndex.ironWakeSupplement;
                        // A revision's Lead does not contain its prices. Use the retained Details
                        // section, or the checked-in supplemental excerpt of the same revision.
                        const section = fmPage?.fullAcquisitionSections.find(({ heading }) => heading === "Details");
                        const detailsSource = section && fmPage?.permanentUrl && fmPage.revid && fmPage.sha256
                            ? { excerpt: section.plainText, url: fmPage.url, permanentUrl: fmPage.permanentUrl, revid: fmPage.revid, excerptSha256: fmPage.sha256 }
                            : supplement?.details;
                        const access = supplement?.ironWakeLead.excerpt
                            ?? iwPage?.fullAcquisitionSections.find(({ heading }) => heading === "Lead")?.plainText;
                        const supportedTier = mod && detailsSource?.excerpt.match(new RegExp(`\\b[\\d,]+ Credits for ${mod.rarity}\\b`, "i"));
                        const excludedName = supplement?.notes.excerpt.match(/^(Flawed [\w '-]+?) was available\b[\s\S]*?only Flawed Mod that cannot be purchased at Iron Wake/i)?.[1];
                        if (!mod || !detailsSource || !supportedTier || mod.name === excludedName
                            || !access?.includes("Chains of Harrow")) {
                            unresolvedCanonicalIds.push(canonicalId);
                            discrepancies.push(`Unresolved Iron Wake offer for "${displayName}": requires an exact Module:Mods/data rarity record and pinned Flawed Mods#Details and Iron Wake#Lead passages.`);
                        } else {
                            const evidenceId = `check:warframe_wiki:iron_wake_details:${canonicalId}:${r.id}`;
                            providerChecks.push({
                                evidenceId, provider: "warframe_wiki", displayLabel: "Warframe Wiki (Flawed Mods#Details)",
                                url: detailsSource.url, finalUrl: detailsSource.url, permanentUrl: detailsSource.permanentUrl,
                                revision: `revid:${detailsSource.revid}`, retrievedAtUtc: fmPage?.retrievedAtUtc ?? reviewedAtUtc,
                                contentSha256: detailsSource.excerptSha256, section: "Details", locator: "Flawed Mods#Details",
                                exactEntityMatched: true, matchedEntityName: effectiveMatchedEntityName,
                                excerpt: `${effectiveMatchedEntityName} (Flawed Mod); ${mod.locator}: Rarity = "${mod.rarity}" | ${detailsSource.excerpt}`,
                                evidenceRole: "supports_acquisition", queryTerms: [mod.name, "Iron Wake"],
                                upstreamLineage: { originFamily: "wiki_community", sharedTemplateId: "Module:Mods/data" },
                                limitations: [
                                    `The quoted rarity rule is applied to the exact mod record at ${mod.permanentUrl}.`,
                                    `Access: ${access} (${supplement?.ironWakeLead.permanentUrl ?? iwPage?.permanentUrl})`,
                                ],
                            });
                            claimEvidenceIds.push(evidenceId);
                            if (r.prerequisitesDisposition !== "known" || !r.prerequisites.some((p) => p.kind === "quest" && p.id === "quest_chains_of_harrow")) {
                                discrepancies.push(`Iron Wake route "${r.id}" omits the Chains of Harrow gate.`);
                            }

                            const corpusHotfix = primaryIndex.dePatchNotes.find((note) => note.slug === "34-0-1");
                            const correctionPattern = /Fixed the (.+?) Mod being [\d.,]+k? Platinum instead of [\d.,]+k? Credits in the Steel Meridian Surplus\./i;
                            const rawCorrection = corpusHotfix?.textExcerpt?.match(correctionPattern);
                            const supplementCorrection = supplement?.hotfix3401.excerpt.match(correctionPattern);
                            const correction = rawCorrection ?? supplementCorrection;
                            const historicalCorrection = fmPage?.fullAcquisitionSections.find(({ heading }) => heading === "Patch History")
                                ?.plainText.match(correctionPattern);
                            if (correction?.[1] === mod.name) {
                                const url = "https://www.warframe.com/en/patch-notes/pc/34-0-1";
                                const evidenceId = `check:de_patch_notes:34-0-1:${canonicalId}:${r.id}`;
                                providerChecks.push({
                                    evidenceId, provider: "de_patch_notes", displayLabel: "Warframe: Abyss of Dagath: Hotfix 34.0.1",
                                    url, finalUrl: url, permanentUrl: url, revision: "de_patch_note:34-0-1",
                                    retrievedAtUtc: rawCorrection ? corpusHotfix!.retrievedAtUtc : reviewedAtUtc,
                                    contentSha256: rawCorrection ? corpusHotfix!.sha256 : supplement!.hotfix3401.excerptSha256,
                                    section: "Fixes", locator: "DEPatchNotes#34-0-1:Fixes", exactEntityMatched: true,
                                    matchedEntityName: effectiveMatchedEntityName,
                                    excerpt: `${effectiveMatchedEntityName}: ${correction[0]}`,
                                    evidenceRole: "supports_acquisition", queryTerms: [mod.name, "Steel Meridian Surplus"],
                                    upstreamLineage: { originFamily: "de_official_patch_notes" }, limitations: [],
                                });
                                claimEvidenceIds.push(evidenceId);
                            } else if (historicalCorrection?.[1] === mod.name) {
                                unresolvedCanonicalIds.push(canonicalId);
                                discrepancies.push(`Iron Wake offer for "${displayName}" needs the exact primary DE Hotfix 34.0.1 Credit correction, not the general rarity rule.`);
                            }
                        }
                    } else if (r.sourceId === "data:vendor/zariman/cavalero/incarnon-market") {
                        const cavPage = primaryIndex.wikiPages.get("Cavalero");
                        const incSnip = extractWikiSectionSnippet(cavPage, /Incarnon Market/i, "120", 360);
                        if (incSnip) {
                            matchedWikiCorpusPassagesSet.add(`Cavalero#Incarnon Market: ${incSnip.text}`);
                            if (cavPage) {
                                matchedWikiUrl = cavPage.url;
                                matchedWikiPermanentUrl = cavPage.permanentUrl ?? cavPage.url;
                                matchedWikiRevision = cavPage.revid ? `revid:${cavPage.revid}` : matchedWikiRevision;
                                matchedWikiLocator = incSnip.locator;
                            }
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceKind === "nightwave") {
                        const nwPage = primaryIndex.wikiPages.get("Nightwave");
                        const nwSubs = primaryIndex.wikiSubpages.get("Nightwave") ?? [];
                        const nwOfferings = nwSubs.find((sp) => sp.resolvedTitle === "Nightwave/Offerings");
                        const credSnip = extractWikiSectionSnippet(nwPage, /Cred Offerings/i, null, 360);
                        const basePage = /\s+Blueprint$/i.test(displayName)
                            ? corpus.getPageObservation("warframe_wiki", displayName.replace(/\s+Blueprint$/i, ""))
                            : undefined;
                        if (basePage?.permanentUrl && !basePage.missing) {
                            for (const section of basePage.fullAcquisitionSections) {
                                const offer = section.wikitext.match(/Its \[\[Blueprint\]\] can be acquired as a \[\[Nightwave#Cred_Offerings\|Cred Offering\]\] for \{\{Nc\|(\d+)\}\}\./i);
                                if (!offer) continue;
                                const evidenceId = `check:warframe_wiki:nightwave_offer:${canonicalId}:${r.id}`;
                                providerChecks.push({
                                    evidenceId, provider: "warframe_wiki", displayLabel: `Warframe Wiki (${basePage.resolvedTitle})`,
                                    url: basePage.url, finalUrl: basePage.url, permanentUrl: basePage.permanentUrl,
                                    revision: `revid:${basePage.revid}`, retrievedAtUtc: basePage.retrievedAtUtc,
                                    contentSha256: basePage.sha256, section: section.heading, locator: section.locator,
                                    exactEntityMatched: true, matchedEntityName: displayName,
                                    excerpt: `${basePage.resolvedTitle} Blueprint — ${offer[0].replace("[[Nightwave#Cred_Offerings|Cred Offering]]", "Nightwave Cred Offerings").replace(/\{\{Nc\|(\d+)\}\}/, "$1 Nightwave Cred")}`,
                                    evidenceRole: "supports_acquisition", queryTerms: [displayName, "Nightwave"],
                                    upstreamLineage: { originFamily: "wiki_community" }, limitations: [],
                                });
                                claimEvidenceIds.push(evidenceId);
                                break;
                            }
                        }
                        const itemOffSnip = nwOfferings
                            ? extractWikiSectionSnippet(nwOfferings, /./, displayName, 260) ??
                              extractWikiSectionSnippet(nwOfferings, /./, displayName.replace(/\s+Blueprint$/i, ""), 260)
                            : null;
                        // Include the section heading of Nightwave/Offerings when item matches (e.g. "Alternate Helmets Blueprints (35 each)")
                        let offHeadingText = "";
                        if (nwOfferings) {
                            const needleNoBp = displayName.replace(/\s+Blueprint$/i, "").toLowerCase();
                            const hitSec = nwOfferings.fullAcquisitionSections.find(
                                (s) =>
                                    s.plainText.toLowerCase().includes(dispNorm) ||
                                    s.plainText.toLowerCase().includes(needleNoBp),
                            );
                            if (hitSec) {
                                offHeadingText = `Nightwave/Offerings#${hitSec.headingPath} (Nightwave Cred Offerings): `;
                            }
                        }
                        if (credSnip || itemOffSnip) {
                            matchedWikiCorpusPassagesSet.add(
                                `Nightwave Cred Offerings (Nightwave Cred): ${offHeadingText}${
                                    itemOffSnip ? `${itemOffSnip.text} | ` : ""
                                }${credSnip ? credSnip.text : ""}`,
                            );
                            if (nwPage) {
                                matchedWikiUrl = nwOfferings?.url ?? nwPage.url;
                                matchedWikiPermanentUrl =
                                    nwOfferings?.permanentUrl ?? nwPage.permanentUrl ?? nwPage.url;
                                matchedWikiRevision = nwOfferings?.revid
                                    ? `revid:${nwOfferings.revid}`
                                    : nwPage.revid
                                      ? `revid:${nwPage.revid}`
                                      : matchedWikiRevision;
                                matchedWikiLocator = itemOffSnip?.locator ?? credSnip?.locator ?? "Nightwave/Offerings";
                            }
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/relay/varzia") {
                        const vzPage = primaryIndex.wikiPages.get("Varzia");
                        const vrRelicSnip = extractWikiSectionSnippet(vzPage, /Offerings > Void Relics/i, null, 240);
                        const vrCosmSnip = extractWikiSectionSnippet(vzPage, /Offerings > Evergreen Cosmetics/i, null, 320);
                        const vrPrimeSnip = extractWikiSectionSnippet(vzPage, /Offerings > Evergreen Prime/i, null, 260);
                        const vrOtherSnip = extractWikiSectionSnippet(vzPage, /Offerings > Other Items/i, displayName, 260);
                        const combinedVz = [
                            vrRelicSnip?.text,
                            vrCosmSnip?.text,
                            vrPrimeSnip?.text,
                            vrOtherSnip?.text,
                        ]
                            .filter(Boolean)
                            .join(" | ");
                        if (combinedVz) {
                            matchedWikiCorpusPassagesSet.add(`Varzia (Prime Resurgence): ${combinedVz}`);
                            if (vzPage) {
                                matchedWikiUrl = vzPage.url;
                                matchedWikiPermanentUrl = vzPage.permanentUrl ?? vzPage.url;
                                matchedWikiRevision = vzPage.revid ? `revid:${vzPage.revid}` : matchedWikiRevision;
                                matchedWikiLocator = vrRelicSnip?.locator ?? "Varzia#Offerings";
                            }
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/uranus-proxima/hunhow") {
                        const ptPage = primaryIndex.wikiPages.get("Pontis Tower");
                        const etPage = primaryIndex.wikiPages.get("Emerald Talent");
                        const ctPage = primaryIndex.wikiPages.get("Crimson Talent");
                        const etSnip =
                            extractWikiSectionSnippet(etPage, /Checklist|Usage/i, displayName, 260) ??
                            extractWikiSectionSnippet(etPage, /Checklist/i, displayName.replace(/\s+Blueprint$/i, ""), 260);
                        const ctSnip =
                            extractWikiSectionSnippet(ctPage, /Checklist|Usage/i, displayName, 260) ??
                            extractWikiSectionSnippet(ctPage, /Checklist/i, displayName.replace(/\s+Blueprint$/i, ""), 260);
                        const ptSnip = extractWikiSectionSnippet(ptPage, /Hunhow/i, null, 280);
                        const combined = [ptSnip?.text, etSnip?.text, ctSnip?.text].filter(Boolean).join(" | ");
                        if (combined) {
                            matchedWikiCorpusPassagesSet.add(`Pontis Tower (Hunhow): ${combined}`);
                            if (etPage && etSnip) {
                                matchedWikiUrl = etPage.url;
                                matchedWikiPermanentUrl = etPage.permanentUrl ?? etPage.url;
                                matchedWikiRevision = etPage.revid ? `revid:${etPage.revid}` : matchedWikiRevision;
                                matchedWikiLocator = etSnip.locator;
                            } else if (ptPage) {
                                matchedWikiUrl = ptPage.url;
                                matchedWikiPermanentUrl = ptPage.permanentUrl ?? ptPage.url;
                                matchedWikiRevision = ptPage.revid ? `revid:${ptPage.revid}` : matchedWikiRevision;
                                matchedWikiLocator = ptSnip?.locator ?? "Pontis Tower#Rooms_>_Hunhow";
                            }
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (
                        r.sourceId === "data:vendor/deimos/grandmother" &&
                        primaryIndex.grandmotherDecoIds.has(canonicalId)
                    ) {
                        const gmPage = primaryIndex.wikiPages.get("Grandmother");
                        const gmSnip = extractWikiSectionSnippet(gmPage, /Lead|Offerings|Oddities/i, null, 280);
                        matchedWikiCorpusPassagesSet.add(
                            `Grandmother (grandmother-decoration-offers.v1.json): ${displayName}${
                                gmSnip ? ` — ${gmSnip.text}` : ""
                            }`,
                        );
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    } else if (r.sourceId === "data:vendor/steel-path/teshin") {
                        const spPage = primaryIndex.wikiPages.get("The Steel Path");
                        const spNeedle =
                            displayName === "Forma"
                                ? "3 x Forma"
                                : displayName.replace(/^Hawk\s+/i, "").replace(/\s+Blueprint$/i, "");
                        const spSnip =
                            extractWikiSectionSnippet(spPage, /Teshin/i, spNeedle, 400) ??
                            extractWikiSectionSnippet(spPage, /Teshin/i, displayName, 400);
                        if (spSnip && spPage) {
                            matchedWikiCorpusPassagesSet.add(
                                `Teshin — Steel Path Honors (${spSnip.locator}): ${spSnip.text}`,
                            );
                            matchedWikiUrl = spPage.url;
                            matchedWikiPermanentUrl = spPage.permanentUrl ?? spPage.url;
                            matchedWikiRevision = spPage.revid ? `revid:${spPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = spSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/iron-wake/palladino") {
                        const rsPage = primaryIndex.wikiPages.get("Riven Sliver");
                        const rsSnip =
                            extractWikiSectionSnippet(rsPage, /Usage/i, displayName, 360) ??
                            extractWikiSectionSnippet(rsPage, /Usage/i, null, 360);
                        if (rsSnip && rsPage) {
                            matchedWikiCorpusPassagesSet.add(`Palladino (${rsSnip.locator}): ${rsSnip.text}`);
                            matchedWikiUrl = rsPage.url;
                            matchedWikiPermanentUrl = rsPage.permanentUrl ?? rsPage.url;
                            matchedWikiRevision = rsPage.revid ? `revid:${rsPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = rsSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/relay/ergo-glast") {
                        const advPage = primaryIndex.wikiPages.get("Adversary System/Weapons");
                        const advSnip = extractWikiSectionSnippet(advPage, /Ergo Glast/i, "40", 360);
                        if (advSnip && advPage) {
                            matchedWikiCorpusPassagesSet.add(`Ergo Glast (${advSnip.locator}): ${advSnip.text}`);
                            matchedWikiUrl = advPage.url;
                            matchedWikiPermanentUrl = advPage.permanentUrl ?? advPage.url;
                            matchedWikiRevision = advPage.revid ? `revid:${advPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = advSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/syndicate/kahls-garrison" || r.sourceId === "data:vendor/kahl-garrison/chipper") {
                        const chPage = primaryIndex.wikiPages.get("Chipper");
                        const chSnip =
                            extractWikiSectionSnippet(chPage, /Offerings/i, displayName, 360) ??
                            extractWikiSectionSnippet(chPage, /Offerings/i, null, 360);
                        if (chSnip && chPage) {
                            matchedWikiCorpusPassagesSet.add(
                                `Kahl's Garrison / Chipper (Stock, ${chSnip.locator}): ${chSnip.text}`,
                            );
                            matchedWikiUrl = chPage.url;
                            matchedWikiPermanentUrl = chPage.permanentUrl ?? chPage.url;
                            matchedWikiRevision = chPage.revid ? `revid:${chPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = chSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/simaris" || r.sourceId === "data:vendor/syndicate/cephalon-simaris") {
                        const simPage = primaryIndex.wikiPages.get("Cephalon Simaris");
                        const simNeedle = displayName.includes("Simulacrum") ? "Simulacrum Access Key" : displayName;
                        const simSnip =
                            extractWikiSectionSnippet(simPage, /Offerings/i, simNeedle, 360) ??
                            extractWikiSectionSnippet(simPage, /Offerings|Lead/i, null, 360);
                        if (simSnip && simPage) {
                            matchedWikiCorpusPassagesSet.add(
                                `Cephalon Simaris (Cephalon Simaris Standing, ${simSnip.locator}): ${simSnip.text}`,
                            );
                            matchedWikiUrl = simPage.url;
                            matchedWikiPermanentUrl = simPage.permanentUrl ?? simPage.url;
                            matchedWikiRevision = simPage.revid ? `revid:${simPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = simSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/zariman/melica" || r.sourceId === "data:vendor/zariman/cephalon-melica") {
                        const narinMain = primaryIndex.wikiPages.get("Narin/Main");
                        const narinLeadWt = narinMain?.fullAcquisitionSections[0]?.wikitext ?? "";
                        const startAcq = narinLeadWt.indexOf("{{Acquisition|");
                        if (startAcq >= 0 && narinMain) {
                            let depth = 0;
                            let endAcq = narinLeadWt.length;
                            for (let ci = startAcq; ci < narinLeadWt.length - 1; ci += 1) {
                                if (narinLeadWt[ci] === "{" && narinLeadWt[ci + 1] === "{") {
                                    depth += 1;
                                    ci += 1;
                                } else if (narinLeadWt[ci] === "}" && narinLeadWt[ci + 1] === "}") {
                                    depth -= 1;
                                    ci += 1;
                                    if (depth === 0) {
                                        endAcq = ci + 1;
                                        break;
                                    }
                                }
                            }
                            const acqClean = narinLeadWt
                                .slice(startAcq, endAcq)
                                .replace(/\{\{Resource\|([^}|]+)(?:\|[^}]*)?\}\}/g, "$1")
                                .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, "$1")
                                .replace(/\{\{Acquisition\|(?:name=[^|]+\|)?|\}\}/g, "")
                                .replace(/\s+/g, " ")
                                .trim();
                            matchedWikiCorpusPassagesSet.add(`Narin/Main#Acquisition: ${acqClean}`);
                            matchedWikiUrl = narinMain.url;
                            matchedWikiPermanentUrl = narinMain.permanentUrl ?? narinMain.url;
                            matchedWikiRevision = narinMain.revid ? `revid:${narinMain.revid}` : matchedWikiRevision;
                            matchedWikiLocator = "Narin/Main#Acquisition";
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:tokens/deimos/grandmother") {
                        const u41Log = primaryIndex.externalPatchlogs.find((pl) =>
                            pl.name.includes("Update 41: The Old Peace") && pl.text.includes("Exchange Family Token"),
                        );
                        if (u41Log) {
                            const idxGm = u41Log.text.indexOf("Otak Token:");
                            const gmExcerpt = u41Log.text
                                .slice(Math.max(0, idxGm), Math.min(u41Log.text.length, idxGm + 460))
                                .replace(/\s+/g, " ")
                                .trim();
                            const eftPage = primaryIndex.wikiPages.get("Entrati Family Tokens");
                            const eftSnip = extractWikiSectionSnippet(eftPage, /Types/i, "Daughter Token", 360);
                            matchedWikiCorpusPassagesSet.add(
                                `Grandmother (${u41Log.name}): ${gmExcerpt} (4 Father Token, 4 Daughter Token, 4 Otak Token, 20 Mother Token, 2 Son Token)${
                                    eftSnip ? ` | ${eftSnip.text}` : ""
                                }`,
                            );
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/fortuna/nightcap") {
                        const ncPage = primaryIndex.wikiPages.get("Nightcap");
                        const ncSnip =
                            extractWikiSectionSnippet(ncPage, /Wares/i, displayName, 320) ??
                            extractWikiSectionSnippet(ncPage, /Wares|Lead/i, null, 300);
                        if (ncSnip && ncPage) {
                            matchedWikiCorpusPassagesSet.add(
                                `Nightcap (Fergolyte, ${ncSnip.locator}): ${ncSnip.text}`,
                            );
                            matchedWikiUrl = ncPage.url;
                            matchedWikiPermanentUrl = ncPage.permanentUrl ?? ncPage.url;
                            matchedWikiRevision = ncPage.revid ? `revid:${ncPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = ncSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/tau/praghasa") {
                        const tbPage = primaryIndex.wikiPages.get("Epoch Operation: Taubound");
                        const tbSnip = extractWikiSectionSnippet(tbPage, /Rewards/i, "Praghasa", 320);
                        if (tbSnip && tbPage) {
                            matchedWikiCorpusPassagesSet.add(`Praghasa (${tbSnip.locator}): ${tbSnip.text}`);
                            matchedWikiUrl = tbPage.url;
                            matchedWikiPermanentUrl = tbPage.permanentUrl ?? tbPage.url;
                            matchedWikiRevision = tbPage.revid ? `revid:${tbPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = tbSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/cetus/nakak/dog-days") {
                        const ddPage = primaryIndex.wikiPages.get("Dog Days");
                        const ddSnip =
                            (displayName !== "Nakak Pearls"
                                ? extractWikiSectionSnippet(ddPage, /Offerings/i, displayName, 360)
                                : null) ?? extractWikiSectionSnippet(ddPage, /Lead|Notes/i, "Dog Days", 320);
                        if (ddSnip && ddPage) {
                            matchedWikiCorpusPassagesSet.add(`Dog Days (${ddSnip.locator}): ${ddSnip.text}`);
                            matchedWikiUrl = ddPage.url;
                            matchedWikiPermanentUrl = ddPage.permanentUrl ?? ddPage.url;
                            matchedWikiRevision = ddPage.revid ? `revid:${ddPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = ddSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.id.startsWith("route:syndicate-relic-pack-aya/")) {
                        const rpPage = primaryIndex.wikiPages.get("Relic Pack");
                        const rpLead = extractWikiSectionSnippet(rpPage, /Lead/i, "Aya", 260);
                        const rpThree = extractWikiSectionSnippet(rpPage, /Three slot pack/i, sourceName, 460);
                        const rpJoined = [rpLead?.text, rpThree?.text].filter(Boolean).join(" | ");
                        if (rpJoined && rpPage) {
                            matchedWikiCorpusPassagesSet.add(
                                `Relic Pack (${sourceName} Standing): ${rpJoined}`,
                            );
                            matchedWikiUrl = rpPage.url;
                            matchedWikiPermanentUrl = rpPage.permanentUrl ?? rpPage.url;
                            matchedWikiRevision = rpPage.revid ? `revid:${rpPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = rpThree?.locator ?? "Relic Pack#Three_slot_pack";
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (
                        r.sourceId === "data:vendor/hollvania/the-hex" &&
                        /Amir/i.test(r.context.locationLabel ?? "")
                    ) {
                        const amirPage = primaryIndex.wikiPages.get("Amir");
                        const amirSnip = extractWikiSectionSnippet(amirPage, /Fables/i, displayName, 360);
                        if (amirSnip && amirPage) {
                            matchedWikiCorpusPassagesSet.add(
                                `The Hex — Amir (${amirSnip.locator}, The Hex Standing): ${amirSnip.text}`,
                            );
                            matchedWikiUrl = amirPage.url;
                            matchedWikiPermanentUrl = amirPage.permanentUrl ?? amirPage.url;
                            matchedWikiRevision = amirPage.revid ? `revid:${amirPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = amirSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (
                        r.sourceId === "data:vendor/deimos/daughter" &&
                        r.id.startsWith("route:seasonal-vendor-cosmetic/")
                    ) {
                        const nabPage = primaryIndex.wikiPages.get("Nights of Naberus");
                        const prevSec = nabPage?.fullAcquisitionSections.find((s) => /Previous Dates/i.test(s.heading));
                        const wt = prevSec?.wikitext ?? "";
                        const idxM = wt.toLowerCase().indexOf(dispNorm);
                        if (idxM >= 0 && nabPage) {
                            const rawChunk = wt
                                .slice(Math.max(0, idxM - 40), Math.min(wt.length, idxM + 160))
                                .replace(/\{\{Resource\|([^}|]+)(?:\|[^}]*)?\}\}/g, "$1")
                                .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, "$1")
                                .replace(/'''|<br\s*\/?>/gi, " ")
                                .replace(/\s+/g, " ")
                                .trim();
                            matchedWikiCorpusPassagesSet.add(`Daughter — Nights of Naberus: ${rawChunk}`);
                            matchedWikiUrl = nabPage.url;
                            matchedWikiPermanentUrl = nabPage.permanentUrl ?? nabPage.url;
                            matchedWikiRevision = nabPage.revid ? `revid:${nabPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = "Nights of Naberus#Previous_Dates";
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:vendor/cetus/nakak/synthicator-blueprints") {
                        const fosPage = corpus.getPageWithSubpages("warframe_wiki", "Fosfor")?.primary;
                        const fosSnip = extractWikiSectionSnippet(fosPage, /Acquisition/i, "Nakak", 320);
                        if (fosSnip && fosPage) {
                            matchedWikiCorpusPassagesSet.add(`Fosfor (${fosSnip.locator}): ${fosSnip.text}`);
                            matchedWikiUrl = fosPage.url;
                            matchedWikiPermanentUrl = fosPage.permanentUrl ?? fosPage.url;
                            matchedWikiRevision = fosPage.revid ? `revid:${fosPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = fosSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else {
                        // General vendor Wiki page fallback (Acrithis, Daughter, Minerva, Flare, Loid, Ordis, Teshin, Palladino, Ergo Glast, Little Duck, Cephalon Melica, Nightcap, The Hex, Chief Neressh, Manifold 90-BF, Aspirant Zorba, Lyon, Bird 3, Takkatamma)
                        const vendorPageTitle =
                            r.sourceId === "data:vendor/hollvania/the-hex" ||
                            r.sourceId === "data:vendor/syndicate/the-hex"
                                ? "The Hex"
                                : r.sourceId === "data:vendor/fortuna/vox-solaris"
                                  ? "Vox Solaris (Syndicate)"
                                  : sourceName;
                        const vPage =
                            primaryIndex.wikiPages.get(vendorPageTitle) ??
                            corpus.getPageWithSubpages("warframe_wiki", vendorPageTitle)?.primary;
                        const vSnip =
                            extractWikiSectionSnippet(vPage, /./, displayName, 300) ??
                            extractWikiSectionSnippet(vPage, /./, displayName.replace(/\bHelmet\b/i, "Neuroptics"), 300) ??
                            extractWikiSectionSnippet(vPage, /Offerings|Wares|Lead/i, null, 300);
                        if (vSnip && vPage && !vPage.missing) {
                            matchedWikiCorpusPassagesSet.add(`${sourceName} (${vSnip.locator}): ${vSnip.text}`);
                            matchedWikiUrl = vPage.url;
                            matchedWikiPermanentUrl = vPage.permanentUrl ?? vPage.url;
                            matchedWikiRevision = vPage.revid ? `revid:${vPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = vSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                    // Nightwave Landing Craft blueprints (35 Nightwave Cred each on Nightwave (Landing Craft)#Acquisition)
                    if (r.sourceKind === "nightwave" && /^Nightwave\s+(?:Avionics|Engines|Fuselage)\s+Blueprint$/i.test(displayName)) {
                        const nwLcPage = primaryIndex.wikiPages.get("Nightwave (Landing Craft)");
                        const nwLcSnip = extractWikiSectionSnippet(nwLcPage, /Acquisition/i, "35", 320);
                        if (nwLcSnip && nwLcPage) {
                            matchedWikiCorpusPassagesSet.add(
                                `Nightwave (Landing Craft)#Acquisition (Nightwave Cred): ${nwLcSnip.text}`,
                            );
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                    // Also check the item's own dedicated Wiki page (#Acquisition FIRST, then #Lead) + Captura page for vendor offerings
                    const ownVendorItemPage = corpus.getPageWithSubpages("warframe_wiki", displayName)?.primary;
                    if (
                        ownVendorItemPage &&
                        !ownVendorItemPage.missing &&
                        normalizeWikiLookupKey(ownVendorItemPage.resolvedTitle) === dispNorm
                    ) {
                        const ownAcqSnip =
                            extractWikiSectionSnippet(ownVendorItemPage, /Acquisition|Offerings/i, null, 460) ??
                            extractWikiSectionSnippet(ownVendorItemPage, /Lead/i, null, 360);
                        if (ownAcqSnip) {
                            matchedWikiCorpusPassagesSet.add(`${ownAcqSnip.locator}: ${ownAcqSnip.text}`);
                            matchedWikiUrl = ownVendorItemPage.url;
                            matchedWikiPermanentUrl = ownVendorItemPage.permanentUrl ?? ownVendorItemPage.url;
                            matchedWikiRevision = ownVendorItemPage.revid
                                ? `revid:${ownVendorItemPage.revid}`
                                : matchedWikiRevision;
                            matchedWikiLocator = ownAcqSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                    if (/scene$/i.test(displayName)) {
                        const capPage = primaryIndex.wikiPages.get("Captura");
                        const capSnip = extractWikiSectionSnippet(capPage, /./, displayName, 320);
                        if (capSnip && capPage) {
                            matchedWikiCorpusPassagesSet.add(`${capSnip.locator}: ${capSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                }

                // Clan Dojo Research (Module:Research/data + Module:Blueprints/data + {{BuildRequire|blueprint=...}} on Squad Restore / Cipher pages!)
                if (r.sourceKind === "clan") {
                    const resHit =
                        primaryIndex.researchByName.get(dispNorm) ??
                        primaryIndex.researchByName.get(dispNoBpNorm);
                    const bpHit =
                        primaryIndex.blueprintsByName.get(dispNorm) ??
                        primaryIndex.blueprintsByName.get(dispNoBpNorm);
                    if (resHit || bpHit) {
                        if (sourceName === "Clan Dojo" && resHit?.lab) {
                            sourceName = resHit.lab;
                        }
                        const bits: string[] = [];
                        if (resHit) {
                            bits.push(
                                `Module:Research/data[${resHit.name}]: Clan Dojo — ${resHit.lab}${
                                    resHit.credits != null
                                        ? ` (research ${resHit.credits.toLocaleString("en-US")} Credits)`
                                        : ""
                                }`,
                            );
                        }
                        if (bpHit && (bpHit.bpCost != null || bpHit.credits != null)) {
                            bits.push(
                                `Module:Blueprints/data[${bpHit.name}]:${
                                    bpHit.bpCost != null
                                        ? ` replication ${bpHit.bpCost.toLocaleString("en-US")} Credits`
                                        : ""
                                }${
                                    bpHit.credits != null
                                        ? ` build ${bpHit.credits.toLocaleString("en-US")} Credits`
                                        : ""
                                }`,
                            );
                        }
                        matchedWikiCorpusPassagesSet.add(bits.join(" | "));
                        matchedWikiLocator = resHit
                            ? `Module:Research/data#Research[${resHit.name}]`
                            : `Module:Blueprints/data#Blueprints[${bpHit!.name}]`;
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                    const clanBaseTitle = displayName
                        .replace(/^\d+x\s+/i, "")
                        .replace(/\s*\((?:Small|Medium|Large)\)\s*/gi, " ")
                        .replace(/\s+Blueprint$/i, "")
                        .replace(/\s+/g, " ")
                        .trim();
                    const clanPage =
                        corpus.getPageWithSubpages("warframe_wiki", clanBaseTitle)?.primary;
                    if (clanPage && !clanPage.missing) {
                        const tierSecRe = /\(Medium\)/i.test(displayName)
                            ? /Medium/i
                            : /\(Large\)/i.test(displayName)
                              ? /Large/i
                              : /Acquisition/i;
                        const clanSec = clanPage.fullAcquisitionSections.find((s) => tierSecRe.test(s.heading));
                        const wt = clanSec?.wikitext ?? "";
                        const creditBpVals = wt
                            .split(/\{\{BuildRequire/i)
                            .filter((blk) => !/\|\s*blueprintunit\s*=\s*Standing/i.test(blk))
                            .flatMap((blk) => [...blk.matchAll(/\|\s*blueprint\s*=\s*([\d,]+)/gi)].map((m) => m[1]!));
                        let bpCostVal = creditBpVals.length > 0 ? creditBpVals[creditBpVals.length - 1]! : null;
                        if (!bpCostVal && /\(Large\)/i.test(displayName)) {
                            const medSec = clanPage.fullAcquisitionSections.find((s) => /Medium/i.test(s.heading));
                            const medMatches = [...(medSec?.wikitext ?? "").matchAll(/\|\s*blueprint\s*=\s*([\d,]+)/gi)];
                            bpCostVal = medMatches.length > 0 ? medMatches[medMatches.length - 1]![1] : null;
                        }
                        const plainSnippet = clanSec?.plainText.replace(/\s+/g, " ").trim().slice(0, 320) ?? "";
                        if (bpCostVal || plainSnippet) {
                            matchedWikiCorpusPassagesSet.add(
                                `${clanPage.resolvedTitle}#${clanSec?.heading ?? "Acquisition"} (${sourceName}): ${plainSnippet}${
                                    bpCostVal ? ` | Blueprint replication cost: ${bpCostVal} Credits` : ""
                                }`,
                            );
                            matchedWikiUrl = clanPage.url;
                            matchedWikiPermanentUrl = clanPage.permanentUrl ?? clanPage.url;
                            matchedWikiRevision = clanPage.revid ? `revid:${clanPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = `${clanPage.resolvedTitle}#${clanSec?.heading ?? "Acquisition"}`;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                }

                // Duviri Circuit (Steel Path Incarnon + Normal Circuit Warframe & Tier 7 Augment rotation!)
                if (r.sourceKind === "circuit" || r.sourceId.startsWith("data:node/duviri/")) {
                    const cHit = primaryIndex.circuitByName.get(dispNorm);
                    if (cHit) {
                        matchedWikiCorpusPassagesSet.add(
                            `The Circuit (${
                                cHit.kind === "steel_path" ? "The Steel Path Circuit" : "The Circuit, Duviri (Tier 7)"
                            }): ${cHit.name} — Week ${cHit.week}${cHit.warframe ? ` (${cHit.warframe})` : ""}`,
                        );
                        matchedWikiLocator = `The Circuit#Rewards`;
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    } else {
                        const aliasNorm = r.rewardAlias?.value
                            ? normalizeWikiLookupKey(r.rewardAlias.value.replace(/\s+blueprint$/i, ""))
                            : "";
                        const wfCandidates = [
                            dispNoBpNorm.replace(/\s+(?:chassis|neuroptics|helmet|systems)$/i, "").trim(),
                            aliasNorm.replace(/\s+(?:chassis|neuroptics|helmet|systems)$/i, "").trim(),
                        ].filter(Boolean);
                        const normHit = wfCandidates
                            .map((cand) => primaryIndex.normalCircuitWeekByWarframe.get(cand))
                            .find((hit) => hit !== undefined);
                        if (normHit) {
                            matchedWikiCorpusPassagesSet.add(normHit.rowText);
                            matchedWikiLocator = "The Circuit#Rewards_>_Tiers_and_Weekly_Rewards_>_Normal_Circuit";
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                }

                // Fishing processing (Fishing#Products + Fishing#Fishing Locations and Biomes)
                if (r.sourceId.startsWith("data:fishing/")) {
                    const fiPage = primaryIndex.wikiPages.get("Fishing");
                    const inpFishName = r.inputs[0]?.itemId ? formatCostCurrencyName(r.inputs[0].itemId) : null;
                    const prodSnip =
                        (inpFishName
                            ? extractWikiSectionSnippet(fiPage, /Products|Locations/i, inpFishName, 320)
                            : null) ?? extractWikiSectionSnippet(fiPage, /Products/i, displayName, 320);
                    if (prodSnip && fiPage) {
                        matchedWikiCorpusPassagesSet.add(
                            `Fishing (${prodSnip.locator}, 1 fish dismantled): ${prodSnip.text}`,
                        );
                        matchedWikiUrl = fiPage.url;
                        matchedWikiPermanentUrl = fiPage.permanentUrl ?? fiPage.url;
                        matchedWikiRevision = fiPage.revid ? `revid:${fiPage.revid}` : matchedWikiRevision;
                        matchedWikiLocator = prodSnip.locator;
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                }

                // Quest Wiki page passage (e.g. Rising Tide, Vor's Prize, The Sacrifice, The Waverider, The Deadlock Protocol, Tau)
                if (r.sourceKind === "quest") {
                    const qPageTitle = sourceName === "Tau" ? "Tau (Quest)" : sourceName;
                    const qPage =
                        primaryIndex.wikiPages.get(qPageTitle) ??
                        corpus.getPageWithSubpages("warframe_wiki", qPageTitle)?.primary;
                    const qSnip =
                        extractWikiSectionSnippet(qPage, /Rewards|Acquisition|Lead/i, displayName, 320) ??
                        extractWikiSectionSnippet(qPage, /Rewards|Lead/i, null, 300);
                    const qLeadWt = qPage?.fullAcquisitionSections[0]?.wikitext ?? "";
                    const qRewardLine = qLeadWt.match(/\|\s*reward\s*=\s*([^\n]+)/i)?.[1]
                        ?.replace(/\{\{[^|}]+\|([^}|]+)(?:\|[^}]*)?\}\}/g, "$1")
                        .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, "$1")
                        .replace(/<br\s*\/?>/gi, ", ")
                        .trim();
                    if ((qSnip || qRewardLine) && qPage) {
                        matchedWikiCorpusPassagesSet.add(
                            `${sourceName} (${qSnip?.locator ?? `${qPage.resolvedTitle}#Lead`}): ${
                                qRewardLine ? `Rewards: ${qRewardLine} | ` : ""
                            }${qSnip?.text ?? ""}`,
                        );
                        matchedWikiUrl = qPage.url;
                        matchedWikiPermanentUrl = qPage.permanentUrl ?? qPage.url;
                        matchedWikiRevision = qPage.revid ? `revid:${qPage.revid}` : matchedWikiRevision;
                        matchedWikiLocator = qSnip?.locator ?? `${qPage.resolvedTitle}#Lead`;
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                }

                // Lua Halls of Ascension
                if (r.sourceId === "data:lua/challenge-room") {
                    const omPage = primaryIndex.wikiPages.get("Orokin Moon");
                    const hoaSnip = extractWikiSectionSnippet(omPage, /Halls of Ascension/i, stage, 480);
                    if (hoaSnip) {
                        matchedWikiCorpusPassagesSet.add(`Orokin Moon#Halls of Ascension: ${hoaSnip.text}`);
                        if (omPage) {
                            matchedWikiUrl = omPage.url;
                            matchedWikiPermanentUrl = omPage.permanentUrl ?? omPage.url;
                            matchedWikiRevision = omPage.revid ? `revid:${omPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = hoaSnip.locator;
                        }
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                }

                // Daily Tribute / Guaranteed Rewards / Quests
                if (
                    r.sourceId === "data:system/daily-tribute" ||
                    r.sourceKind === "quest" ||
                    r.sourceKind === "event"
                ) {
                    const gHits =
                        primaryIndex.guaranteedByItemName.get(dispNorm) ??
                        primaryIndex.guaranteedByItemName.get(dispNoBpNorm) ??
                        [];
                    for (const gh of gHits.slice(0, 4)) {
                        matchedWikiCorpusPassagesSet.add(`Module:GuaranteedRewards/data: ${gh.summary}`);
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                    if (r.sourceId === "data:system/daily-tribute") {
                        const dtPage = primaryIndex.wikiPages.get("Daily Tribute");
                        const dtSnip =
                            (stage ? extractWikiSectionSnippet(dtPage, /Evergreen|Patch History/i, stage, 360) : null) ??
                            extractWikiSectionSnippet(dtPage, /Rewards|Milestones|Evergreen/i, displayName, 360) ??
                            extractWikiSectionSnippet(dtPage, /Milestones > Evergreen/i, null, 360) ??
                            extractWikiSectionSnippet(dtPage, /Lead/i, null, 300);
                        if (dtSnip) {
                            matchedWikiCorpusPassagesSet.add(`Daily Tribute: ${dtSnip.text}`);
                            if (dtPage) {
                                matchedWikiUrl = dtPage.url;
                                matchedWikiPermanentUrl = dtPage.permanentUrl ?? dtPage.url;
                                matchedWikiRevision = dtPage.revid ? `revid:${dtPage.revid}` : matchedWikiRevision;
                                matchedWikiLocator = dtSnip.locator;
                            }
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                }

                // Attach a recipe/payment Public Export record only if the exact item is actually present there.
                if (!claimEvidenceIds.includes(primaryEvidenceId) && matchedPeFactsSet.size > 0) {
                    claimEvidenceIds.push(primaryEvidenceId);
                }

                // Sedna Merrow / Kela De Thaym Judgement Points entry & consumption (ExportRegions 25 held + Rathuum Wiki 12 consumed)
                if (
                    r.inputs.some((inp) => inp.itemId === "items:/Lotus/Types/Items/MiscItems/KelaArenaToken")
                ) {
                    const merrowReg = primaryIndex.peRegionsByNameNorm.get("sedna/merrow");
                    if (merrowReg && merrowReg.miscItemFeeName && merrowReg.miscItemFeeCount != null) {
                        matchedPeFactsSet.add(
                            `ExportRegions.json (${merrowReg.tag}): ${merrowReg.systemName}/${merrowReg.regionName} miscItemFee ${merrowReg.miscItemFeeCount} ${merrowReg.miscItemFeeName}`,
                        );
                    }
                    const rathPage = primaryIndex.wikiPages.get("Rathuum");
                    const rSnip = extractWikiSectionSnippet(rathPage, /Lead|Locations|Rewards/i, "12", 320);
                    if (rSnip) {
                        matchedWikiCorpusPassagesSet.add(`Rathuum (Judgement Points): ${rSnip.text}`);
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                }

                // Syndicate first-initiation sigils (exact faction Syndicate Wiki page Rank 0 Initiation sacrifice)
                if (r.sourceId.startsWith("data:syndicate/first-initiation/")) {
                    const synWiki = primaryIndex.wikiPages.get(sourceName);
                    const ranksSec = synWiki?.fullAcquisitionSections.find((s) => /^Ranks$/i.test(s.heading.trim()));
                    const plain = ranksSec?.plainText.replace(/\s+/g, " ").trim() ?? "";
                    const idxInit = plain.indexOf("0 - Initiation");
                    if (idxInit >= 0 && synWiki) {
                        const chunk = plain.slice(idxInit, Math.min(plain.length, idxInit + 180)).trim();
                        matchedWikiCorpusPassagesSet.add(
                            `${sourceName} (First Initiation): ${chunk}`,
                        );
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                }

                // Regional resource / event / non-DE drop routes: check item's own dedicated Wiki page (#Acquisition/#Drop Locations/#Gathering Tips FIRST, then #Lead)
                if (
                    !matchedDeRow &&
                    (r.sourceKind === "mission" ||
                        r.sourceKind === "enemy" ||
                        r.sourceKind === "event" ||
                        r.sourceKind === "other")
                ) {
                    const ownResPage =
                        primaryIndex.wikiPages.get(displayName) ??
                        corpus.getPageWithSubpages("warframe_wiki", displayName)?.primary ??
                        (dispNoBpNorm !== dispNorm
                            ? corpus.getPageWithSubpages("warframe_wiki", displayName.replace(/\s+Blueprint$/i, ""))?.primary
                            : undefined);
                    const ownResNorm = ownResPage ? normalizeWikiLookupKey(ownResPage.resolvedTitle) : "";
                    if (
                        ownResPage &&
                        !ownResPage.missing &&
                        !BANNED_STATS_LOCATOR_RE.test(ownResPage.resolvedTitle) &&
                        (ownResNorm === dispNorm || ownResNorm === dispNoBpNorm)
                    ) {
                        const ownSnip =
                            extractWikiSectionSnippet(ownResPage, /Acquisition|Locations|Gathering|Drop|Lead/i, sourceName, 460) ??
                            extractWikiSectionSnippet(ownResPage, /Acquisition|Locations|Gathering|Drop/i, null, 460) ??
                            extractWikiSectionSnippet(ownResPage, /Lead/i, null, 360);
                        if (
                            ownSnip &&
                            !BANNED_STATS_LOCATOR_RE.test(ownSnip.locator) &&
                            isWikiTextSafeForClaim(ownSnip.text)
                        ) {
                            matchedWikiCorpusPassagesSet.add(`${ownSnip.locator}: ${ownSnip.text}`);
                            matchedWikiUrl = ownResPage.url;
                            matchedWikiPermanentUrl = ownResPage.permanentUrl ?? ownResPage.url;
                            matchedWikiRevision = ownResPage.revid ? `revid:${ownResPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = ownSnip.locator;
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                    // Corpus Gas City Secret Laboratories Captura scenes
                    if (r.sourceId === "data:node/jupiter/amalthea" && /scene$/i.test(displayName)) {
                        sourceName = "Corpus Gas City";
                        const gasPage = primaryIndex.wikiPages.get("Corpus Gas City");
                        const gasSnip = extractWikiSectionSnippet(gasPage, /Notes|Trivia|Lead/i, "Secret", 320);
                        if (gasSnip && gasPage && isWikiTextSafeForClaim(gasSnip.text)) {
                            matchedWikiCorpusPassagesSet.add(`Corpus Gas City (${gasSnip.locator}): ${gasSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                    // Junction reward items (ExportRegions + Junction Wiki page)
                    if (r.sourceId.startsWith("data:junction/")) {
                        const jPage = primaryIndex.wikiPages.get("Junction");
                        const jSnip =
                            extractWikiSectionSnippet(jPage, /./, sourceName, 320) ??
                            extractWikiSectionSnippet(jPage, /./, displayName, 320);
                        if (jSnip && jPage && isWikiTextSafeForClaim(jSnip.text)) {
                            matchedWikiCorpusPassagesSet.add(`Junction (${jSnip.locator}): ${jSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                    // Specific primary Wiki / DE patch-note passages for activity / event / boss / enemy / key routes
                    if (r.sourceId === "data:activity/tau/fornax-resources") {
                        const nwPage = primaryIndex.wikiPages.get("Nightwalk");
                        const nwSnip = extractWikiSectionSnippet(nwPage, /Rewards|Acquisition|Lead/i, displayName, 360);
                        if (nwSnip && nwPage?.permanentUrl) {
                            const nwId = `check:warframe_wiki:nightwalk:${canonicalId}:${r.id}`;
                            providerChecks.push({
                                evidenceId: nwId, provider: "warframe_wiki", displayLabel: "Warframe Wiki (Nightwalk)",
                                url: nwPage.url, finalUrl: nwPage.url, permanentUrl: nwPage.permanentUrl,
                                revision: `revid:${nwPage.revid}`, retrievedAtUtc: nwPage.retrievedAtUtc,
                                contentSha256: nwPage.sha256, section: "Rewards", locator: nwSnip.locator,
                                exactEntityMatched: true, matchedEntityName: displayName, excerpt: nwSnip.text,
                                evidenceRole: "supports_acquisition", queryTerms: [displayName, "Nightwalk"],
                                upstreamLineage: { originFamily: "wiki_community" }, limitations: [],
                            });
                            claimEvidenceIds.push(nwId);
                        }
                    }
                    if (r.sourceId === "data:activity/void-fissure" && relicGradeMatch && claimEvidenceIds.length === 0) {
                        const relicBase = `${relicGradeMatch[1]} ${relicGradeMatch[2]}`;
                        const voidLua = corpus.getLuaModule("warframe_wiki", "Module:Void/data");
                        const voidMeta = primaryIndex.voidRelicByBaseName.get(normalizeWikiLookupKey(relicBase));
                        if (voidLua?.permanentUrl && voidMeta) {
                            const voidId = `check:warframe_wiki:void_lua:${canonicalId}:${r.id}`;
                            providerChecks.push({
                                evidenceId: voidId, provider: "warframe_wiki", displayLabel: "Warframe Wiki (Module:Void/data)",
                                url: voidLua.url, finalUrl: voidLua.url, permanentUrl: voidLua.permanentUrl,
                                revision: `revid:${voidLua.revid}`, retrievedAtUtc: voidLua.retrievedAtUtc,
                                contentSha256: voidLua.sha256, section: "RelicData", locator: `Module:Void/data#${relicBase}`,
                                exactEntityMatched: true, matchedEntityName: displayName,
                                excerpt: `${displayName} (${relicBase} Relic): vaulted=${String(voidMeta.vaulted)} in Module:Void/data`,
                                evidenceRole: "supports_release", queryTerms: [displayName, relicBase],
                                upstreamLineage: { originFamily: "wiki_community", sharedTemplateId: "Module:Void/data" }, limitations: [],
                            });
                            claimEvidenceIds.push(voidId);
                        }
                    }
                    if (r.sourceId === "data:activity/requiem/thralls" || r.sourceId === "data:activity/requiem/hounds") {
                        const vrPage = primaryIndex.wikiPages.get("Void Relic");
                        const vrSnip = extractWikiSectionSnippet(vrPage, /Acquisition/i, "Eterna Relics", 480);
                        if (vrSnip && vrPage) {
                            matchedWikiCorpusPassagesSet.add(`Void Relic#Requiem Relics: ${vrSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:openworld/deimos/entrati-lab" && displayName.includes("Jahu Gargoyle")) {
                        const jgPage = primaryIndex.wikiPages.get("Jahu Gargoyle");
                        const jgSnip = extractWikiSectionSnippet(jgPage, /Lead/i, "Whispers in the Walls", 300);
                        if (jgSnip && jgPage) {
                            matchedWikiCorpusPassagesSet.add(`Jahu Gargoyle#Lead: ${jgSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:node/perita/garnet") {
                        const u45Log = primaryIndex.externalPatchlogs.find((pl) =>
                            pl.name.includes("Update 45: Tau") && pl.text.includes("Garnet: Assassination"),
                        );
                        if (u45Log) {
                            const idxG = u45Log.text.indexOf("Garnet: Assassination");
                            const gSnip = u45Log.text
                                .slice(Math.max(0, idxG - 60), Math.min(u45Log.text.length, idxG + 200))
                                .replace(/\s+/g, " ")
                                .trim();
                            matchedWikiCorpusPassagesSet.add(`Update 45: Tau (Garnet): ${gSnip}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:orb-vallis/exploiter-deck-12") {
                        const eoPage = primaryIndex.wikiPages.get("Exploiter Orb");
                        const eoSnip =
                            extractWikiSectionSnippet(eoPage, /Lead/i, "Diluted Thermia", 320) ??
                            extractWikiSectionSnippet(eoPage, /Lead/i, "Exploiter Orb", 320);
                        const eoWt = eoPage?.fullAcquisitionSections[0]?.wikitext ?? "";
                        const thermiaNote = /1['\s]*\{\{Resource\|Diluted Thermia\}\}/i.test(eoWt)
                            ? " (requires 1 Diluted Thermia)"
                            : "";
                        if (eoSnip && eoPage) {
                            matchedWikiCorpusPassagesSet.add(`Exploiter Orb#Lead: ${eoSnip.text}${thermiaNote}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:activity/archon-hunt") {
                        const ahPage = primaryIndex.wikiPages.get("Archon Hunt");
                        const ahSnip = extractWikiSectionSnippet(ahPage, /Rewards/i, "Forma", 320);
                        if (ahSnip && ahPage) {
                            matchedWikiCorpusPassagesSet.add(`Archon Hunt#Rewards: ${ahSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:node/sedna/nakki" || r.sourceId === "data:node/sedna/yam" || r.sourceId === "data:node/sedna/vodyanoi") {
                        const kdtPage = primaryIndex.wikiPages.get("Kela De Thaym");
                        const kdtSnip = extractWikiSectionSnippet(kdtPage, /Judgement Points/i, sourceName, 360);
                        if (kdtSnip && kdtPage) {
                            matchedWikiCorpusPassagesSet.add(`Kela De Thaym#Judgement Points: ${kdtSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:activity/kuva-flood" || r.sourceId === "data:activity/kuva-siphon" || r.sourceId === "data:activity/kuva-survival") {
                        const kPage = primaryIndex.wikiPages.get("Kuva (Resource)");
                        const kSnip =
                            extractWikiSectionSnippet(kPage, /Mission Sources/i, sourceName, 320) ??
                            extractWikiSectionSnippet(kPage, /Mission Sources/i, null, 320);
                        if (kSnip && kPage) {
                            matchedWikiCorpusPassagesSet.add(`Kuva (Resource)#Mission Sources: ${kSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:key/galleon-of-ghouls") {
                        const u44Log = primaryIndex.externalPatchlogs.find((pl) =>
                            pl.text.includes("Galleon of Ghouls"),
                        );
                        if (u44Log) {
                            const idxGg = u44Log.text.indexOf("Galleon of Ghouls");
                            const ggSnip = u44Log.text
                                .slice(Math.max(0, idxGg - 60), Math.min(u44Log.text.length, idxGg + 180))
                                .replace(/\s+/g, " ")
                                .trim();
                            matchedWikiCorpusPassagesSet.add(`Galleon of Ghouls (${u44Log.name}): ${ggSnip}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:events/razorback-armada") {
                        const raPage = corpus.getPageWithSubpages("warframe_wiki", "Razorback Armada")?.primary;
                        const raSnip = extractWikiSectionSnippet(raPage, /Lead|Mechanics/i, "Razorback Armada", 320);
                        if (raSnip && raPage) {
                            matchedWikiCorpusPassagesSet.add(`Razorback Armada#Lead: ${raSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:events/naberus") {
                        const nabPage = primaryIndex.wikiPages.get("Nights of Naberus");
                        const nabSnip = extractWikiSectionSnippet(nabPage, /Lead/i, "Nights of Naberus", 260);
                        if (nabSnip && nabPage) {
                            matchedWikiCorpusPassagesSet.add(`Nights of Naberus#Lead: ${nabSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:events/pyrus-project") {
                        const ppPage = primaryIndex.wikiPages.get("The Pyrus Project");
                        const ppSnip = extractWikiSectionSnippet(ppPage, /Lead/i, "Pyrus Project", 260);
                        if (ppSnip && ppPage) {
                            matchedWikiCorpusPassagesSet.add(`The Pyrus Project#Lead: ${ppSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:events/plague-star") {
                        const snPage = corpus.getPageWithSubpages("warframe_wiki", "Snipetron")?.primary;
                        const snSnip = extractWikiSectionSnippet(snPage, /Acquisition/i, "Plague Star", 320);
                        if (snSnip && snPage) {
                            matchedWikiCorpusPassagesSet.add(`Snipetron#Acquisition: ${snSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId.startsWith("data:syndicate/death-squad/")) {
                        const synWiki = primaryIndex.wikiPages.get(sourceName);
                        const synLead = extractWikiSectionSnippet(synWiki, /Lead/i, sourceName, 260);
                        if (synLead && synWiki) {
                            matchedWikiCorpusPassagesSet.add(`${sourceName} (${synLead.locator}): ${synLead.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:enemy/vem-tabook") {
                        const g3Page = primaryIndex.wikiPages.get("The Grustrag Three");
                        const g3Snip = extractWikiSectionSnippet(g3Page, /Patch History|Trivia|Lead/i, "Grustrag", 300);
                        if (g3Snip && g3Page) {
                            matchedWikiCorpusPassagesSet.add(`The Grustrag Three (${g3Snip.locator}): ${g3Snip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:activity/fables-frontiers/weekly-exterminate") {
                        const ffPage = primaryIndex.wikiPages.get("Fables & Frontiers");
                        const ffSnip = extractWikiSectionSnippet(ffPage, /Rewards/i, "Surge Eximus Specter", 300);
                        if (ffSnip && ffPage) {
                            matchedWikiCorpusPassagesSet.add(`Fables & Frontiers#Rewards: ${ffSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:key/baro-voidsignal") {
                        const bvsPage = primaryIndex.wikiPages.get("Baro Void-Signal");
                        const bvsSnip = extractWikiSectionSnippet(bvsPage, /Reward Checklist|Lead/i, "Desert Skate Specter", 300);
                        if (bvsSnip && bvsPage) {
                            matchedWikiCorpusPassagesSet.add(`Baro Void-Signal#Reward Checklist: ${bvsSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:activity/the-descendia/oblivion-on-infernium-21") {
                        const descPage = primaryIndex.wikiPages.get("The Descendia");
                        const descSnip = extractWikiSectionSnippet(descPage, /Rewards/i, "Vinquibus", 360);
                        if (descSnip && descPage) {
                            matchedWikiCorpusPassagesSet.add(`The Descendia#Rewards: ${descSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId.startsWith("data:grendel/")) {
                        const grPage = primaryIndex.wikiPages.get("Grendel/Main");
                        const grSec = grPage?.fullAcquisitionSections.find((s) => /Acquisition/i.test(s.heading));
                        const grClean = (grSec?.wikitext ?? "")
                            .replace(/\{\{Resource\|([^}|]+)(?:\|[^}]*)?\}\}/g, "$1")
                            .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, "$1")
                            .replace(/'''|''/g, "")
                            .replace(/\s+/g, " ")
                            .trim();
                        if (grClean && grPage) {
                            matchedWikiCorpusPassagesSet.add(
                                `Grendel/Main#Acquisition (1 Locator consumed per mission): ${grClean.slice(0, 220)} | ${grClean.slice(Math.max(0, grClean.indexOf("The Locators")), Math.min(grClean.length, grClean.indexOf("The Locators") + 420))}`,
                            );
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:enemy/archwing-eximus") {
                        const exPage = primaryIndex.wikiPages.get("Eximus");
                        const exSnip = extractWikiSectionSnippet(exPage, /Notes|Lead/i, "Eximus", 260);
                        if (exSnip && exPage) {
                            matchedWikiCorpusPassagesSet.add(`Eximus (${exSnip.locator}): ${exSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    } else if (r.sourceId === "data:enemy/domestik-drone") {
                        const ddPage = primaryIndex.wikiPages.get("Domestik Drone");
                        const ddSnip = extractWikiSectionSnippet(ddPage, /Notes|Lead/i, "Domestik Drone", 260);
                        if (ddSnip && ddPage) {
                            matchedWikiCorpusPassagesSet.add(`Domestik Drone (${ddSnip.locator}): ${ddSnip.text}`);
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                }
                // Granum Void crown & Wolf Beacon summon entry cost corroboration (even when matchedDeRow matched DE drop tables!)
                if (
                    r.sourceId === "data:transient/granum-void" ||
                    r.sourceId === "data:transient/extended-granum-void" ||
                    r.sourceId === "data:transient/nightmare-granum-void"
                ) {
                    const gvPage = primaryIndex.wikiPages.get("Granum Void");
                    const gvSnip = extractWikiSectionSnippet(gvPage, /Mechanics/i, "Exemplar Granum Crown", 520);
                    if (gvSnip && gvPage) {
                        matchedWikiCorpusPassagesSet.add(
                            `Granum Void#Mechanics (1 Crown per portal): ${gvSnip.text}`,
                        );
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                }
                if (r.sourceId === "data:resourcebyavatar/wolf-of-saturn-six") {
                    const wPage = primaryIndex.wikiPages.get("Wolf of Saturn Six");
                    const wSnip = extractWikiSectionSnippet(wPage, /Lead/i, "Wolf Beacon", 300);
                    if (wSnip && wPage) {
                        matchedWikiCorpusPassagesSet.add(`Wolf of Saturn Six#Lead (1 Wolf Beacon): ${wSnip.text}`);
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                }
                if (r.sourceId === "data:container/storage-containers" && displayName === "Ayatan Cyan Star") {
                    const asPage = primaryIndex.wikiPages.get("Ayatan Star");
                    const asSnip = extractWikiSectionSnippet(asPage, /Acquisition/i, "Storage Containers", 320);
                    if (asSnip && asPage) {
                        matchedWikiCorpusPassagesSet.add(`Ayatan Star#Acquisition: ${asSnip.text}`);
                        claimEvidenceIds.push(wikiPrimaryEvidenceId);
                    }
                }

                // warframe-items/raw/All.json drops corroboration when DE drop table did not match (e.g., Tau Fornax / Fishing / Nightwave / Vendors)
                if (!matchedDeRow && wfEntry && Array.isArray(wfEntry.drops) && wfEntry.drops.length > 0) {
                    const srcNorm = normalizeWikiLookupKey(sourceName);
                    const matchingWfDrops = wfEntry.drops.filter((d) => {
                        const dl = normalizeWikiLookupKey(d.location ?? "");
                        return dl.includes(srcNorm) || srcNorm.includes(dl);
                    });
                    for (const d of matchingWfDrops.slice(0, 8)) {
                        matchedWfItemsFactsSet.add(
                            `All.json drops (${wfEntry.uniqueName}): ${d.location ?? "Unknown"} -> ${
                                d.type ?? wfEntry.name
                            }${d.chance != null ? ` (${d.chance}%, ${d.rarity ?? ""})` : ""}`,
                        );
                    }
                    if (matchingWfDrops.length > 0) claimEvidenceIds.push(wfItemsEvidenceId);
                }

                // Also attach the item's own Warframe Wiki check ONLY when matchedEntityName is strictly compatible with displayName/cleanAliases!
                const wwMatchedNorm = wwCheckRaw.matchedEntityName
                    ? normalizeWikiLookupKey(wwCheckRaw.matchedEntityName)
                    : "";
                const wwMatchedNameExact =
                    wwMatchedNorm.length > 0 &&
                    !GENERIC_TITLES[wwMatchedNorm] &&
                    (wwMatchedNorm === dispNorm ||
                        cleanAliases.some((a) => normalizeWikiLookupKey(a) === wwMatchedNorm));
                if (
                    wwMatchedNameExact &&
                    wwCheckRaw.evidenceRole === "supports_acquisition" &&
                    wwCheckRaw.exactEntityMatched &&
                    !BANNED_STATS_LOCATOR_RE.test(wwCheckRaw.locator) &&
                    !BANNED_OVERVIEW_LOCATOR_RE.test(wwCheckRaw.locator) &&
                    !BANNED_OVERVIEW_URL_RE.test(wwCheckRaw.url) &&
                    isEntityNameVariantStrictlyCompatible(
                        displayName,
                        variant,
                        wwCheckRaw.matchedEntityName,
                        wwCheckRaw.extractedFacts.map((f) => f.summary).join(" "),
                    )
                ) {
                    const wwProv = providerChecks[1]!;
                    const wwNorm = normalizeWikiLookupKey(wwProv.excerpt);
                    if (
                        wwNorm.includes(dispNorm) ||
                        cleanAliases.some((a) => wwNorm.includes(normalizeWikiLookupKey(a)))
                    ) {
                        // Guard against tradable/blueprint-only contradictions from arbitrary wiki snippets
                        const wwHasTradableNeg = /\b(untradable|not tradable|cannot be traded|non-tradable|untradeable|not tradeable)\b/i.test(wwProv.excerpt);
                        const wwHasTradablePos = /\b(tradable|can be traded|player trading|may be traded|tradeable)\b/i.test(wwProv.excerpt);
                        const wwContradictsTradable =
                            (verifiedTradable && wwHasTradableNeg) ||
                            (!verifiedTradable && wwHasTradablePos && !wwHasTradableNeg);
                        const wwContradictsBuilt =
                            rewardForm === "built_item" &&
                            /\b(blueprint only|only the blueprint)\b/i.test(wwProv.excerpt);
                        if (!wwContradictsTradable && !wwContradictsBuilt) {
                            claimEvidenceIds.push(wwProv.evidenceId);
                        }
                    }
                }

                const stepNote =
                    r.context.stageLabel &&
                    r.context.stageLabel.trim().length > 0 &&
                    r.context.stageLabel.trim() !== stage &&
                    !/\bday\s+\d+\b/i.test(r.context.stageLabel)
                        ? ` (${r.context.stageLabel.trim()})`
                        : "";

                const chanceFields = extractClaimChanceFields(r.chance, quotedDropRow);
                if (chanceFields.conditionalChance) {
                    const payout = categorical?.proof;
                    if (payout?.triggerChance != null) chanceFields.conditionalChance.effectiveChance = payout.triggerChance * payout.slotChance;
                    else if (pinned?.conditionalPayout) chanceFields.conditionalChance.effectiveChance = pinned.conditionalPayout.effectiveChance;
                    else if (regionalEffectiveChance != null) chanceFields.conditionalChance.effectiveChance = regionalEffectiveChance;
                }
                if (claimEvidenceIds.length === 0) discrepancies.push(`Route "${r.id}" has no exact source citation.`);

                claims.push({
                    claimId: `claim:${r.id}`,
                    canonicalId,
                    variant,
                    rewardForm,
                    methodKind,
                    sourceId: r.sourceId,
                    sourceName,
                    location,
                    steps: [
                        `${availability === "unknown" ? "Unverified payout table for" : availability === "retired" ? "Retired source for" : "Source for"} ${displayName} (${formToken}): ${sourceName}${stage ? ` — ${stage}` : ""}${availability === "current" ? stepNote : ""}.`,
                    ],
                    costs,
                    ...chanceFields,
                    quantityMin: r.quantityMin ?? 1,
                    quantityMax: r.quantityMax ?? r.quantityMin ?? 1,
                    payoutSlot,
                    milestoneDay: null,
                    stage,
                    prerequisites: r.prerequisites.map((p) => p.id),
                    repeatability: r.repeatability ?? "repeatable",
                    activeWindow:
                        r.context.availabilityWindow ??
                        (availability === "unknown"
                            ? "Unknown / unverified availability"
                            : availability === "rotating_inactive"
                              ? "Rotating / event-gated"
                              : availability === "retired" ? "Historical" : "Current"),
                    effectiveDates: {
                        introducedOn: null,
                        introducedInUpdate: null,
                        lastVerifiedOn: reviewedAtUtc.slice(0, 10),
                    },
                    tradable: verifiedTradable,
                    availability,
                    evidenceIds: [...new Set(claimEvidenceIds)],
                });
            }
        }
        totalClaimsCount += claims.length;

        // Emit REAL untruncated DE Public Export evidence record
        const peFileForUrl = peEntry?.file ?? "ExportUpgrades.json";
        const peUrl = `https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/${publicExportCommitSha}/${peFileForUrl}`;
        const peBody = [...matchedPeFactsSet].join(" | ");
        const primaryExcerpt = `${effectiveMatchedEntityName} (${formToken}, ${tradableExcerptToken}) | ${peBody}`;

        if (peBody) providerChecks.push({
            evidenceId: primaryEvidenceId,
            provider: "public_export",
            displayLabel: "DE Public Export Plus Primary Record",
            url: peUrl,
            finalUrl: peUrl,
            permanentUrl: peUrl,
            revision: `public_export:${publicExportCommitSha.slice(0, 12)}`,
            retrievedAtUtc: reviewedAtUtc,
            contentSha256: ensureSha256Hex(
                sha256Buffer(`${canonicalId}|${publicExportCommitSha}|${primaryExcerpt}`),
                canonicalId,
            ),
            section: peEntry?.file ?? "CatalogRecord",
            locator: `PublicExportPlus#${finding.gamePath}`,
            exactEntityMatched: true,
            matchedEntityName: effectiveMatchedEntityName,
            excerpt: primaryExcerpt,
            evidenceRole: suppressStandaloneAcquisition || (declaredHold && claims.length === 0)
                ? "supports_identity_only"
                : claims.length > 0
                  ? "supports_acquisition"
                  : "supports_release",
            queryTerms: [effectiveMatchedEntityName, finding.gamePath],
            upstreamLineage: {
                originFamily: "de_public_export_primary",
                sharedTemplateId: null,
                mirroredFrom: null,
                sharedLineageAcknowledged: false,
            },
            limitations: [],
            httpStatus: 200,
        });

        // Emit REAL untruncated warframe-items/raw corroborating record if any claim matched Relics.json or All.json
        if (matchedWfItemsFactsSet.size > 0) {
            const wfExcerpt = `${effectiveMatchedEntityName}: ${[...matchedWfItemsFactsSet].join(" | ")}`;
            const wfRawFile =
                finding.category === "relics" || claims.some((c) => c.methodKind === "relic_opening")
                    ? "Relics.json"
                    : "All.json";
            const wfUrl = `https://raw.githubusercontent.com/WFCD/warframe-items/${primaryIndex.wfItemsCommitSha}/data/json/${wfRawFile}`;
            providerChecks.push({
                evidenceId: wfItemsEvidenceId,
                provider: "corroborating",
                displayLabel: `WFCD warframe-items (${wfRawFile})`,
                url: wfUrl,
                finalUrl: wfUrl,
                permanentUrl: wfUrl,
                revision: `wfcd_warframe_items:${primaryIndex.wfItemsCommitSha.slice(0, 12)}`,
                retrievedAtUtc: reviewedAtUtc,
                contentSha256: sha256Buffer(`${wfItemsEvidenceId}|${wfExcerpt}`),
                section: wfRawFile,
                locator: `warframe-items/${wfRawFile}#${finding.gamePath}`,
                exactEntityMatched: true,
                matchedEntityName: effectiveMatchedEntityName,
                excerpt: wfExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: [effectiveMatchedEntityName],
                upstreamLineage: {
                    originFamily: "wfcd_warframe_items_primary",
                    sharedTemplateId: null,
                    mirroredFrom: null,
                    sharedLineageAcknowledged: false,
                },
                limitations: [],
                httpStatus: 200,
            });
        }

        // Emit REAL untruncated Warframe Wiki primary corpus record if any claim matched Lua/Article passages
        const safeWikiPassages = [...matchedWikiCorpusPassagesSet].filter((p) => isWikiTextSafeForClaim(p));
        if (safeWikiPassages.length === 0 && matchedWikiCorpusPassagesSet.size > 0) {
            for (const c of claims) {
                c.evidenceIds = c.evidenceIds.filter((id) => id !== wikiPrimaryEvidenceId);
            }
        }
        if (safeWikiPassages.length > 0) {
            const rawWikiJoined = safeWikiPassages.join(" | ");
            const wikiExcerpt = `${effectiveMatchedEntityName}: ${rawWikiJoined}`;
            providerChecks.push({
                evidenceId: wikiPrimaryEvidenceId,
                provider: "warframe_wiki",
                displayLabel: "Warframe Wiki Offline Corpus (Lua & Articles)",
                url: ensureValidUrl(matchedWikiUrl, WIKI_PROVIDERS.warframe_wiki.articleBaseUrl),
                finalUrl: ensureValidUrl(matchedWikiUrl, WIKI_PROVIDERS.warframe_wiki.articleBaseUrl),
                permanentUrl: ensureValidUrl(
                    matchedWikiPermanentUrl,
                    WIKI_PROVIDERS.warframe_wiki.articleBaseUrl,
                ),
                revision: matchedWikiRevision,
                retrievedAtUtc: reviewedAtUtc,
                contentSha256: sha256Buffer(`${wikiPrimaryEvidenceId}|${wikiExcerpt}`),
                section:
                    matchedWikiLocator.includes("#") && !BANNED_STATS_LOCATOR_RE.test(matchedWikiLocator)
                        ? matchedWikiLocator.split("#")[1]!.split(":")[0]!
                        : "Acquisition",
                locator: BANNED_STATS_LOCATOR_RE.test(matchedWikiLocator)
                    ? `${matchedWikiLocator.split("#")[0]}#Acquisition`
                    : matchedWikiLocator,
                exactEntityMatched: true,
                matchedEntityName: effectiveMatchedEntityName,
                excerpt: wikiExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: [effectiveMatchedEntityName],
                upstreamLineage: {
                    originFamily: "fandom_pre_2025_shared_wiki_lineage",
                    sharedTemplateId: null,
                    mirroredFrom: null,
                    sharedLineageAcknowledged: true,
                },
                limitations: [],
                httpStatus: 200,
            });
        }

        // If any claim is mission/enemy/boss drop while ALL DE drop table checks say no_matching_record,
        // search real harvested DE Patch Notes for exact item mention!
        const allDeSayNoMatch = !hasMatchedDeRow && deCheckRaw.evidenceRole === "no_matching_record";
        const needsDeCorroboration =
            !isExcludedNonPlayable &&
            allDeSayNoMatch &&
            claims.some(
                (c) =>
                    c.methodKind === "enemy_drop" ||
                    c.methodKind === "mission_drop" ||
                    c.methodKind === "boss_drop",
            );
        if (needsDeCorroboration) {
            const pnNeedles = [
                dispNorm,
                ...(dispNorm === "fornax alliance joker card" ? ["fornax alliance portau joker", "portau joker"] : []),
                dispNorm.replace(/\s+\(melee\)$/i, ""),
                dispNorm.replace(/\s+(?:blueprint|chassis|systems|neuroptics|helmet|fragment)$/i, ""),
                dispNorm.replace(/\bhelmet\b/i, "neuroptics"),
                ...dispNorm.split(/\s+/).filter((w) => w.length >= 5 && !/^(?:crystal|fragment|blueprint|scene|fornax|alliance|enter|joker)$/.test(w)),
            ].filter((n) => n.length >= 4);
            let pnTitle: string | null = null;
            let pnSlug = "patch-notes";
            let pnUrl = "https://www.warframe.com/en/patch-notes";
            let pnRetrieved = reviewedAtUtc;
            let pnHash: string | null = null;
            let pnSnip: string | null = null;

            for (const needle of pnNeedles) {
                const matchedPn = primaryIndex.dePatchNotes.find((pn) =>
                    (pn.textExcerpt ?? "").toLowerCase().includes(needle),
                );
                if (matchedPn && matchedPn.textExcerpt) {
                    const idxPn = matchedPn.textExcerpt.toLowerCase().indexOf(needle);
                    pnSnip = matchedPn.textExcerpt
                        .slice(Math.max(0, idxPn - 80), Math.min(matchedPn.textExcerpt.length, idxPn + 320))
                        .replace(/\s+/g, " ")
                        .trim();
                    pnTitle = matchedPn.title ?? matchedPn.slug;
                    pnSlug = matchedPn.slug;
                    pnUrl = ensureValidUrl(
                        matchedPn.finalUrl ?? matchedPn.requestedUrl,
                        "https://www.warframe.com/en/patch-notes",
                    );
                    pnRetrieved = ensureValidIsoUtc(matchedPn.retrievedAtUtc, reviewedAtUtc);
                    pnHash = matchedPn.sha256;
                    break;
                }
                const matchedExt = primaryIndex.externalPatchlogs.find((pl) =>
                    pl.text.toLowerCase().includes(needle),
                );
                if (matchedExt) {
                    const idxPl = matchedExt.text.toLowerCase().indexOf(needle);
                    pnSnip = matchedExt.text
                        .slice(Math.max(0, idxPl - 80), Math.min(matchedExt.text.length, idxPl + 320))
                        .replace(/\s+/g, " ")
                        .trim();
                    pnTitle = matchedExt.name;
                    pnSlug = matchedExt.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
                    pnUrl = ensureValidUrl(matchedExt.url, "https://www.warframe.com/en/patch-notes");
                    pnRetrieved = ensureValidIsoUtc(matchedExt.date, reviewedAtUtc);
                    break;
                }
            }

            if (pnSnip && pnTitle) {
                const dePatchId = `check:de_patch_notes:${canonicalId}`;
                providerChecks.push({
                    evidenceId: dePatchId,
                    provider: "de_patch_notes",
                    displayLabel: `Official DE Update Notes (${pnTitle})`,
                    url: pnUrl,
                    finalUrl: pnUrl,
                    permanentUrl: pnUrl,
                    revision: `de_patch_note:${pnSlug}`,
                    retrievedAtUtc: pnRetrieved,
                    contentSha256: ensureSha256Hex(pnHash, `${dePatchId}|${pnSnip}`),
                    section: "PatchNotes",
                    locator: `DEPatchNotes#${pnSlug}`,
                    exactEntityMatched: true,
                    matchedEntityName: effectiveMatchedEntityName,
                    excerpt: `${effectiveMatchedEntityName} (DE Patch Note ${pnTitle}): ${pnSnip}`,
                    evidenceRole: "supports_acquisition",
                    queryTerms: [effectiveMatchedEntityName],
                    upstreamLineage: {
                        originFamily: "de_official_patch_notes",
                        sharedTemplateId: null,
                        mirroredFrom: null,
                        sharedLineageAcknowledged: false,
                    },
                    limitations: [],
                    httpStatus: 200,
                });
                for (const c of claims) {
                    if (
                        c.methodKind === "enemy_drop" ||
                        c.methodKind === "mission_drop" ||
                        c.methodKind === "boss_drop"
                    ) {
                        c.evidenceIds.push(dePatchId);
                    }
                }
            }
        }

        // Normalize Pass A finding for v2 receipt (preserve released_retired with positive prior-distribution + retirement evidence)
        let noAffirmativeRelease = Boolean((wrapper && !wrapperProof) || (nonPlayableInfo && !nonPlayableProof));
        let effectiveReleaseStatus: ReleaseStatus = excludedStatus ?? (noAffirmativeRelease ? "unresolved_release" : finding.passA.releaseStatus);
        let reviewedRetirement: { evidenceId: string; distributionAnchor: string; retiredUpdate: string; retiredDate?: string; methodSummary?: string } | undefined;
        let scanAvatarPath: string | undefined;

        let retirementEvidenceIds = suppressStandaloneAcquisition ? [] : [...finding.passA.endOrReturnDates.retirementEvidenceIds];
        let retiredUpdate = suppressStandaloneAcquisition ? null : finding.passA.endOrReturnDates.retiredUpdate;
        let retiredDate = suppressStandaloneAcquisition ? null : finding.passA.endOrReturnDates.retiredDate;
        let firstDistUpdateName: string | null = null;
        const isChallenge = canonicalId.startsWith("challenge:");
        const exactPublishedReleaseIds = [...publishedDistributionIds];
        // Keep existing public acquisition summaries when the exact entry is
        // unhidden or is itself paid out by a real exported vendor/node.
        if (peBody && !declaredHold && !suppressStandaloneAcquisition && ((peEntry && isVisibleExportRow(peEntry))
            || peSyndFavours.length > 0 || peRegionRewards.length > 0)) exactPublishedReleaseIds.push(primaryEvidenceId);
        if (publicRelic && typedRecord) exactPublishedReleaseIds.push(typedRecordId);
        if (!isChallenge && reviewDistribution) {
            const scan = canonicalId.startsWith("scan:") ? scanRelease?.get(gp) : undefined;
            const retiredProof = effectiveReleaseStatus === "released_retired" || declaredHold
                ? resolvePassBRetiredReleaseEvidence(finding, corpus) : null;
            if (retiredProof) reviewedRetirement = { ...retiredProof.retirement, evidenceId: retiredProof.record.evidenceId };
            let release = retiredProof ?? (exactPublishedReleaseIds.length === 0
                ? (declaredHold ? null : exportReleaseQuote(finding, primaryIndex, peQuotes, peEntry, cleanAliases, corpus))
                    ?? marketExportReleaseQuote(finding, primaryIndex, peQuotes, resolveToCanonicalId, cleanAliases)
                    ?? clanRecipeReleaseQuote(finding, primaryIndex, peQuotes, corpus, occurrencesById)
                    ?? exportQuestGrantQuote(finding, primaryIndex, peQuotes, altStoreGp, resolveToCanonicalId)
                    ?? exportScanReleaseQuote(finding, primaryIndex, peQuotes, codexRoster, codexModule, corpus)
                    ?? wikiReleaseQuote(finding, corpus)
                : null);
            if (!release && scan && mentionsQuoteName(scan.excerpt, displayName)) {
                const { module, excerpt } = scan;
                release = { record: {
                    evidenceId: `check:warframe_wiki:codex_scan:${canonicalId}`, provider: "warframe_wiki",
                    url: module.url, finalUrl: module.url, permanentUrl: module.permanentUrl!, revision: `revid:${module.revid}`,
                    retrievedAtUtc: module.retrievedAtUtc, contentSha256: module.sha256, section: module.title, locator: `${module.title}#${gp}`,
                    exactEntityMatched: true, matchedEntityName: displayName, excerpt, evidenceRole: "supports_release",
                    queryTerms: [gp], upstreamLineage: { originFamily: "wiki_community", sharedTemplateId: module.title }, limitations: [],
                } };
            }
            if (release && !bindQuoteAlias(release.alias)) release = null;
            if (!release) {
                // A distribution hint in the older summary is not always an exact-entity quote.
                // Keep the independently pinned record even when a summary ID already exists.
                const corroborated = releaseCorroboration.find({ ...finding, aliases: cleanAliases }, { requireDistribution: declaredHold });
                if (corroborated.kind === "released" && bindQuoteAlias(corroborated.alias)) {
                    release = corroborated;
                    if (corroborated.retirement) reviewedRetirement = { ...corroborated.retirement, evidenceId: corroborated.record.evidenceId };
                }
                if (!release && exactPublishedReleaseIds.length === 0) {
                    if (corroborated.kind === "unreleased_unverified") {
                        // Preserve preload evidence without claiming either release or a verified exclusion.
                        providerChecks.push(corroborated.record);
                        if (!declaredHold) discrepancies.push(corroborated.reason);
                    }
                    const fallback = wikiItemReleaseQuote(finding, corpus, peEntry, exactWfItem, !declaredHold)
                        ?? (declaredHold ? null : publishedItemReleaseQuote(finding, primaryIndex));
                    if (fallback && bindQuoteAlias(fallback.alias)) release = fallback;
                }
            }
            scanAvatarPath = release?.scanAvatarPath;
            if (release && !exactPublishedReleaseIds.includes(release.record.evidenceId)) {
                if (!declaredHold && release.record.evidenceRole === "historical_only" && exactPublishedReleaseIds.length === 0
                    && effectiveReleaseStatus === "released_active" && !reviewedRetirement) {
                    discrepancies.push("Pinned evidence establishes prior distribution only; active release status remains unverified.");
                }
                providerChecks.push(release.record);
                exactPublishedReleaseIds.push(release.record.evidenceId);
            }
        }
        const challengeEvidence = isChallenge && finding.entityKind === "challenge" && canonicalId === `challenge:${gp}`
            ? achievementReleaseByGamePath?.get(gp)
            : undefined;
        const challengeName = isChallenge ? literalName(displayName) : null;
        // Never fall back to Pass A title-only Quest/Mod citations for unmatched challenges.
        const primaryReviewedChallenge = isChallenge && challengeName !== null;
        const firstDistCandidates = finding.passA.firstDistribution.evidenceIds;
        // A source for the delivered item does not prove issuance of its
        // internal wrapper. Only an independently corroborated wrapper key
        // (e.g. an exact quest grant) can establish that distinct release.
        let firstDistEvidenceIds = primaryReviewedChallenge || !reviewDistribution ? [] : [...new Set([
            ...(declaredHold || finding.passA.inclusionDecision === "redirected_wrapper" ? [] : firstDistCandidates), ...exactPublishedReleaseIds,
        ])];
        if (primaryReviewedChallenge && !isExcludedNonPlayable) {
            // Titles can also describe quests, mods, and Nightwave Acts. Do not
            // reuse title-only evidence when the independently reviewed objective diverges.
            let hasPublishedAchievement = false;
            for (const record of challengeEvidence ?? []) {
                if (literalName(record.matchedEntityName) !== challengeName) continue;
                providerChecks.push(record);
                firstDistEvidenceIds.push(record.evidenceId);
                if (record.evidenceRole === "supports_release") hasPublishedAchievement = true;
            }
            if (!hasPublishedAchievement && finding.entityKind === "challenge" && canonicalId === `challenge:${gp}`) {
                const corroborated = releaseCorroboration.find({ ...finding, aliases: cleanAliases });
                if (corroborated.kind === "released" && literalName(corroborated.record.matchedEntityName) === challengeName) {
                    providerChecks.push(corroborated.record);
                    firstDistEvidenceIds.push(corroborated.record.evidenceId);
                    hasPublishedAchievement = corroborated.record.evidenceRole === "supports_release";
                }
            }
            if (firstDistEvidenceIds.length > 0 && effectiveReleaseStatus === "released_active" && !hasPublishedAchievement) {
                discrepancies.push("Pinned primary evidence establishes prior distribution only; current challenge availability remains unverified.");
            }
        }
        // Preserve the check against an upstream affirmative answer even when
        // the audited receipt corrects it to unresolved. A rebuilt Pass A must
        // not affirm a challenge whose exact objective is unsubstantiated.
        if (primaryReviewedChallenge && finding.passA.releaseStatus.startsWith("released_") && firstDistEvidenceIds.length === 0) {
            const message = "The upstream finding asserts release without a pinned publication of this exact challenge and objective.";
            reviewFailures.push({ code: "missing_affirmative_release_evidence", canonicalId, claimId: null, message });
            discrepancies.push(message);
        }

        // Corroborate Pass A firstDistribution.updateName from real harvested Wiki Lua data modules (never suppress corroborated dates)
        if (!declaredHold && !primaryReviewedChallenge && !suppressStandaloneAcquisition && finding.passA.firstDistribution.updateName) {
            const luaHit = lookupHarvestedLuaIntroduced(
                harvestedLuaIntroIdx,
                canonicalId,
                finding.gamePath,
                finding.displayName,
                cleanAliases,
                finding.passA.firstDistribution.updateName,
            );
            if (luaHit) {
                const normSnip = luaHit.snippet.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
                const normIntro = luaHit.introduced.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
                const entityMentionedInLua = [finding.displayName, ...cleanAliases].some((nm) => {
                    const nn = nm.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
                    return nn.length >= 3 && normSnip.includes(nn);
                });
                if (entityMentionedInLua && normIntro.length > 0 && normSnip.includes(normIntro)) {
                    const luaCheckId = `${canonicalId}::harvested_release_lua`;
                    providerChecks.push({
                        evidenceId: luaCheckId,
                        provider: luaHit.provider,
                        displayLabel: `${luaHit.provider === "warframe_wiki" ? "Warframe Wiki" : "Fandom Wiki"} (${luaHit.moduleTitle})`,
                        url: luaHit.url,
                        finalUrl: luaHit.url,
                        permanentUrl: luaHit.permanentUrl ?? luaHit.url,
                        revision: luaHit.revid !== null ? `revid:${luaHit.revid}` : `sha256:${luaHit.sha256.slice(0, 12)}`,
                        retrievedAtUtc: luaHit.retrievedAtUtc,
                        contentSha256: luaHit.sha256,
                        section: "LuaDataModule",
                        locator: `${luaHit.moduleTitle}#${luaHit.entityKey}`,
                        exactEntityMatched: true,
                        matchedEntityName: effectiveMatchedEntityName,
                        excerpt: luaHit.snippet,
                        evidenceRole: "supports_release",
                        queryTerms: [finding.displayName, luaHit.entityKey],
                        upstreamLineage: {
                            originFamily: "wiki_community",
                            sharedTemplateId: luaHit.moduleTitle,
                            mirroredFrom: null,
                            sharedLineageAcknowledged: false,
                        },
                        limitations: [],
                        httpStatus: 200,
                    });
                    firstDistUpdateName = luaHit.introduced;
                    firstDistEvidenceIds = [luaCheckId, ...firstDistEvidenceIds];
                }
            }
        }

        // For released_retired entries, attach ONLY genuine harvested Warframe Wiki retirement passages (never synthesize from shippedDisp)
        if (!declaredHold && effectiveReleaseStatus === "released_retired" && !reviewedRetirement) {
            const harvestedRet = resolveHarvestedRetirementEvidence(
                corpus,
                canonicalId,
                finding.gamePath ?? "",
                finding.displayName,
                effectiveMatchedEntityName,
            );
            if (harvestedRet) {
                // Only add unambiguous single-entity Wiki titles as aliases (never shared grouped article titles across multiple canonicals)
                for (const rec of harvestedRet.records) {
                    providerChecks.push(rec);
                }
                retiredUpdate = harvestedRet.retiredUpdate;
                retirementEvidenceIds = harvestedRet.retirementEvidenceIds;
                if (!firstDistUpdateName) {
                    firstDistUpdateName = harvestedRet.firstDistUpdateName;
                    firstDistEvidenceIds = [...harvestedRet.firstDistEvidenceIds, ...firstDistEvidenceIds];
                } else {
                    firstDistEvidenceIds = [...firstDistEvidenceIds, ...harvestedRet.firstDistEvidenceIds];
                }
            }
        }

        for (const history of historicalRoutes) {
            firstDistEvidenceIds.push(history.distribution.evidenceId);
            if (history.retirement) {
                firstDistUpdateName ??= history.distributionAnchor;
                if (!retiredUpdate && !retiredDate) {
                    retiredUpdate = history.retirementAnchor;
                    retiredDate = history.retirementDate ?? null;
                }
                retirementEvidenceIds.push(history.retirement.evidenceId);
            }
        }

        if (reviewedRetirement) {
            effectiveReleaseStatus = "released_retired";
            firstDistUpdateName = reviewedRetirement.distributionAnchor;
            retiredUpdate = reviewedRetirement.retiredUpdate;
            retiredDate = reviewedRetirement.retiredDate ?? retiredDate;
            retirementEvidenceIds.push(reviewedRetirement.evidenceId);
        }

        // Unverified release is a statement about the evidence, not a claim that
        // an asset never shipped. Keep the shipped routes and surface inventory
        // independent: the validator must still flag an unverified item that leaks.
        if (declaredHold) {
            const releaseIds = new Set(firstDistEvidenceIds);
            const distributionProof = providerChecks.find(record => releaseIds.has(record.evidenceId)
                && (record.evidenceRole === "supports_release" || record.evidenceRole === "supports_acquisition")
                && record.contentSha256 && record.exactEntityMatched
                && evidenceNamesExactEntity(record, { canonicalId, displayName, aliases: cleanAliases }));
            if (distributionProof || reviewedRetirement || isExcludedNonPlayable || claims.length > 0) {
                // Preserve the independently reviewed evidence and the actual claims.
                // Policy does not override an affirmative distribution or exclusion.
                const proof = distributionProof ?? nonPlayableProof ?? wrapperProof?.[0];
                discrepancies.push(`Declared release hold conflicts with ${proof ? `exact evidence at ${proof.permanentUrl} (${proof.locator})`
                    : reviewedRetirement ? "pinned prior distribution and retirement" : "a shipped acquisition assertion"}; reconcile runtime policy for ${canonicalId}.`);
            } else {
                firstDistEvidenceIds = providerChecks.filter(record => releaseIds.has(record.evidenceId) && isPinnedExactHoldHistory(record, finding))
                    .map(record => record.evidenceId);
                if (effectiveReleaseStatus === "released_active" && firstDistEvidenceIds.length > 0) {
                    // A corroborated past award cannot substantiate an upstream assertion
                    // of current access. Do not normalize that contradiction into a waiver.
                    if (!primaryReviewedChallenge) discrepancies.push("Pinned evidence establishes prior distribution only; active release status remains unverified.");
                } else {
                    effectiveReleaseStatus = "unresolved_release";
                    noAffirmativeRelease = true;
                }
                firstDistUpdateName = null;
                retiredDate = null;
                retiredUpdate = null;
                retirementEvidenceIds = [];
            }
        } else if (!isExcludedNonPlayable && effectiveReleaseStatus.startsWith("released_") && effectiveReleaseStatus !== "released_retired") {
            const releaseIds = new Set(firstDistEvidenceIds);
            const labels = [displayName, ...cleanAliases].map(literalName);
            noAffirmativeRelease = !providerChecks.some((record) => {
                if (!releaseIds.has(record.evidenceId) || !record.exactEntityMatched || !record.matchedEntityName
                    || !record.contentSha256 || !["supports_release", "supports_acquisition", "historical_only"].includes(record.evidenceRole)
                    || [record.locator, record.url, record.finalUrl, record.permanentUrl].some((value) =>
                        BANNED_STATS_LOCATOR_RE.test(value) || BANNED_OVERVIEW_URL_RE.test(value) || BANNED_OVERVIEW_LOCATOR_RE.test(value))
                    || /^(?:stats|rank[_ -]?table|ranks|characteristics|max[_ -]?rank)$/i.test(record.section.trim())) return false;
                const matched = literalName(record.matchedEntityName);
                if (GENERIC_TITLES[matched] || !labels.includes(matched)
                    || !isEntityNameVariantStrictlyCompatible(displayName, variant, record.matchedEntityName, record.excerpt)) return false;
                return evidenceNamesExactEntity(record, { canonicalId, displayName, aliases: cleanAliases });
            });
            if (noAffirmativeRelease) {
                effectiveReleaseStatus = "unresolved_release";
                firstDistUpdateName = null;
                firstDistEvidenceIds = [];
            }
        }
        const releasedScanTarget = scanAvatarPath && effectiveReleaseStatus.startsWith("released_") ? `scan:${scanAvatarPath}` : null;
        if (nonPlayableProof) unreleasedExcludedCount += 1;
        if (effectiveReleaseStatus.startsWith("released_")) {
            // Keep exact export/agent receipts for reconciliation; the release
            // denominator measures the actual scan, identified by its avatar.
            if (!canonicalId.startsWith("scan:")) releasedCollectiblesCount += 1;
            else {
                const scanId = releasedScanTarget ?? canonicalId;
                if (!countedScanIds.has(scanId)) {
                    countedScanIds.add(scanId);
                    releasedCollectiblesCount += 1;
                }
            }
        }
        if (effectiveReleaseStatus === "unresolved_release") {
            unresolvedCanonicalIds.push(canonicalId);
        }

        // Recompute bindings from the fingerprint-bound occurrences. The ledger's
        // ranked candidate IDs alone do not establish an independently expected payout.
        const expectedIds = new Set(finding.passA.expectedClaimIds);
        const ledgerOpportunities = opportunitiesByEntryId.get(canonicalId) ?? [];
        const findingIds = new Set(finding.independentOpportunityIds);
        if (findingIds.size !== finding.independentOpportunityIds.length || findingIds.size !== ledgerOpportunities.length
            || ledgerOpportunities.some(({ opportunityId }) => !findingIds.has(opportunityId))) {
            discrepancies.push("The Pass A finding omits, duplicates, or substitutes an independently recorded opportunity.");
        }
        const routeOpportunities = ledgerOpportunities.filter((opportunity) => {
            if (!isFoundryRecipeOpportunity(opportunity)) return true;
            const occurrence = occurrencesById.get(opportunity.opportunityId.slice(4));
            if (opportunity.opportunityId.startsWith("opp:") && occurrence?.dataset === "public_export_recipes"
                && occurrence.chanceSemantics === "recipe_craft" && resolveToCanonicalId(occurrence.canonicalId) === canonicalId) return false;
            discrepancies.push(`Opportunity "${opportunity.opportunityId}" does not identify a fingerprint-bound Foundry recipe.`);
            return true;
        });
        if (expectedIds.size !== routeOpportunities.length || routeOpportunities.some(({ opportunityId }) => !expectedIds.has(opportunityId))) {
            discrepancies.push("Pass A expected claim IDs disagree with its independently recorded route opportunity IDs.");
        }
        const replay = bindPassBRouteOpportunities(canonicalId, routeOpportunities, occurrencesById, shippedRoutes, resolveToCanonicalId);
        const replayByRouteId = new Map(replay.map((binding) => [binding.routeId, binding]));
        const entryBindings: ReauditClaimBinding[] = [];
        const boundIds = new Set<string>();
        for (const binding of finding.routeCrosswalk ?? []) {
            const reviewed = replayByRouteId.get(binding.routeId);
            replayByRouteId.delete(binding.routeId);
            if (!reviewed || reviewed.kind !== binding.kind || reviewed.opportunityIds.length !== binding.opportunityIds.length
                || reviewed.opportunityIds.some((id, i) => id !== binding.opportunityIds[i])
                || reviewed.opportunityIds.some((id) => {
                    const fingerprint = occurrencesById.get(id.slice(4))?.tableFingerprint;
                    return fingerprint && fingerprint !== reviewedTableFingerprintByRouteId.get(binding.routeId);
                })) {
                discrepancies.push(`Pass A crosswalk for "${binding.routeId}" does not replay against the exact source and payout slots.`);
                continue;
            }
            const needsDePool = binding.kind === "combined_slots" && binding.opportunityIds.every(id => {
                const occurrence = occurrencesById.get(id.slice(4));
                return occurrence?.dataset === "official_drop_tables" && (occurrence.section === "ModByAvatar" || occurrence.section === "Keys");
            });
            entryBindings.push({ claimId: `claim:${binding.routeId}`, opportunityIds: binding.opportunityIds,
                ...(needsDePool && { deCategoricalPayout: reviewedDeCategoricalPayoutByRoute.get(binding.routeId) ?? null }) });
            for (const id of binding.opportunityIds) boundIds.add(id);
        }
        for (const id of expectedIds) {
            if (!boundIds.has(id)) discrepancies.push(`Pass A opportunity "${id}" has no exact source and payout binding.`);
        }
        independentClaimBindingsByCanonicalId.set(canonicalId, entryBindings);

        const deliveryRedirect = wrapperProof && wrapper;
        const passANormalized = {
            ...finding.passA,
            aliases: cleanAliases,
            releaseStatus: effectiveReleaseStatus,
            ...(deliveryRedirect ? {
                inclusionDecision: "redirected_wrapper" as const,
                conclusion: deliveryRedirect.kind === "adversary"
                    ? `The pinned export identifies a delivery recipe for ${deliveryRedirect.targetId}, not a standalone collectible.`
                    : `The pinned sources identify a delivery redirect to ${deliveryRedirect.targetId}, not a standalone collectible.`,
            } : nonPlayableProof && nonPlayableInfo ? {
                inclusionDecision: nonPlayableInfo.status === "internal_engine_record" ? "excluded_internal" as const : "excluded_unreleased" as const,
                conclusion: nonPlayableInfo.reason,
            } : noAffirmativeRelease ? { conclusion: "The pinned primary sources do not establish the release status of this exact record." }
                : releasedScanTarget ? { conclusion: `The pinned evidence identifies the scan ${releasedScanTarget}. This agent is not counted as a second released collectible.` } : {}),
            firstDistribution: {
                date: null,
                updateName: firstDistUpdateName,
                methodSummary: suppressStandaloneAcquisition || noAffirmativeRelease ? null : reviewedRetirement?.methodSummary ?? finding.passA.firstDistribution.methodSummary,
                evidenceIds: firstDistEvidenceIds,
                corroboratedByItemMention: firstDistEvidenceIds.length > 0,
            },
            endOrReturnDates: {
                returnNotes: suppressStandaloneAcquisition ? null : finding.passA.endOrReturnDates.returnNotes,
                retiredUpdate,
                retiredDate,
                retirementEvidenceIds,
            },
        };

        // Determine Pass B verdict
        const verdict: PassBVerdict =
            discrepancies.length > 0 || (finding.queueState === "disputed" && effectiveReleaseStatus !== "unresolved_release")
                ? "disputed"
                : provenanceFailures.length > 0 || finding.queueState === "blocked" || effectiveReleaseStatus === "unresolved_release"
                  ? "reopened"
                  : "confirmed";

        if (verdict === "disputed") disputedCanonicalIds.push(canonicalId);
        if (verdict === "reopened") reopenedCanonicalIds.push(canonicalId);

        // Before/after diff against baseline 87132c2 forensic snapshot
        const baselineEx = baselineExampleById.get(canonicalId);
        const beforeSummary = baselineEx
            ? `87132c2: reviewer=${baselineEx.reviewer ?? "ThreeSourceLedgerEngine/v1"}, disposition=${baselineEx.runtimeDisposition?.status ?? "none"} (${baselineEx.runtimeDisposition?.label ?? "none"})`
            : `87132c2: ThreeSourceLedgerEngine/v1 self-certified`;
        const afterSummary = deliveryRedirect
            ? `v2: delivery handle redirects to ${deliveryRedirect.targetId}; no independent acquisition`
            : isExcludedNonPlayable
              ? `v2: excluded (${excludedStatus}) from playable Codex, goals, market, and optimizer`
              : `v2: challenged ${claims.length} route claim(s) (release=${effectiveReleaseStatus}, disposition=${shippedDisp?.status ?? "none"}, tradable=${String(verifiedTradable)})`;
        const changedFields: string[] = [];
        if (baselineEx) {
            if (baselineEx.reviewer === "ThreeSourceLedgerEngine/v1") changedFields.push("reviewer");
            if (isExcludedNonPlayable) {
                changedFields.push("inclusionDecision", "releaseStatus", "runtimeDisposition");
            } else if (
                baselineEx.runtimeDisposition?.label !== shippedDisp?.label ||
                baselineEx.runtimeDisposition?.status !== shippedDisp?.status ||
                claims.length > 0
            ) {
                changedFields.push("acquisitionRoutes", "runtimeDisposition", "evidenceLinks");
            }
        } else if (isExcludedNonPlayable) {
            changedFields.push("inclusionDecision", "releaseStatus");
        }
        if (!isExcludedNonPlayable && effectiveReleaseStatus !== finding.passA.releaseStatus) changedFields.push("releaseStatus");

        if (changedFields.length > 0) {
            const chEntry: ReauditChangeEntry = {
                canonicalId,
                displayName,
                beforeSummary,
                afterSummary,
                changedFields,
            };
            changeEntries.push(chEntry);
            if (baselineEx) sixteenLiveMovement.push(chEntry);
        }

        const browser = renderedById.get(canonicalId);
        const visual = visuallyInspectedById.get(canonicalId);

        // Answer all 5 Pass B independent challenge questions concisely for this specific item
        const passBWithoutHash = {
            reviewerId: PASS_B_REVIEWER_ID,
            reviewedAtUtc,
            distinctFromResearcher: PASS_B_REVIEWER_ID !== passANormalized.researcherId,
            questionsAnswered: {
                differentVariantOrItemCheck: deliveryRedirect
                    ? deliveryRedirect.kind === "adversary"
                        ? `Matched the exact recipe key to built ${deliveryRedirect.targetLabel} in the pinned Public Export.`
                        : `Matched the exact delivery wrapper to canonical target ${deliveryRedirect.targetId} (${deliveryRedirect.targetLabel}) in pinned sources.`
                    : `Compared "${displayName}" (${variant}, ${finding.gamePath}) with exact-entity provider matches.`,
                sourceMatchesInstructionCheck: `Compared shipped sources with ${entryBindings.length} independently bound Pass A payout(s).`,
                competingRouteOrExceptionCheck: `Compared DE, Warframe Wiki, and Fandom readings for "${displayName}". See the cited provider checks and discrepancies.`,
                playerFollowsTodayOutcomeCheck: deliveryRedirect ? deliveryRedirect.rationale : claims.some(({ availability }) => availability === "unknown")
                    ? "Published odds for unverified sources do not establish current access or payout."
                    : "Acquisition depends on the source conditions and availability recorded for each claim.",
                crossFieldConsistencyCheck: `Compared reward form, odds, cost and availability for "${displayName}".`,
            },
            verdict,
            discrepancyNotes: discrepancies,
        };

        const receiptHashInput: ReauditReceiptHashInput = {
            schemaVersion: 2,
            canonicalId,
            variant,
            entityKind: finding.entityKind,
            category: finding.category,
            displayName,
            rawIds: finding.rawIds.length > 0 ? finding.rawIds : [canonicalId],
            aliases: cleanAliases,
            verifiedTradable,
            inputFingerprintSha256: passADoc.inputFingerprintSha256,
            ruleVersion: PASS_B_RULE_VERSION,
            providerChecks,
            claims,
            passA: passANormalized,
            passB: passBWithoutHash,
            beforeAfterDiff: {
                beforeSummary,
                afterSummary,
                changedFields,
            },
            affectedConsumers: isExcludedNonPlayable
                ? ["codex_search", "goal_planner", "market_links", "optimizer"]
                : ["item_detail", "requirements_planner"],
            browserEvidenceRef: browser ? {
                revision: browser.revision,
                dataFingerprintSha256: browser.dataFingerprintSha256,
                capturePath: ACQUISITION_BROWSER_RECEIPTS_PATH,
                engines: browser.engines,
                viewports: browser.viewports,
                passed: true,
            } : null,
            visualInspectionRef: visual ? {
                inspectorId: visual.inspector,
                inspectedAtUtc: visual.inspectedAt,
                contactSheetPath: visual.reviewedPath,
                fullResolutionReviewed: visual.fullResolutionReviewed,
                verdict: "passed",
            } : null,
            remainingIssue: discrepancies[0]
                ?? provenanceFailures[0]?.message
                ?? missingNonPlayableProof
                ?? (effectiveReleaseStatus === "unresolved_release"
                    ? "Release status remains unresolved pending affirmative primary distribution or non-release proof."
                    : verdict === "reopened"
                      ? "Pass A remains blocked."
                      : null),
        };

        const receiptSha256 = computeReauditReceiptSha256(receiptHashInput);
        const receipt: ReauditReceiptRecord = {
            ...receiptHashInput,
            passB: {
                ...passBWithoutHash,
                receiptSha256,
            },
        };

        receipts.push(receipt);
        receiptsByCanonicalId[canonicalId] = receipt;

        // Build shipped snapshot for validateReauditBundle verification
        shippedByCanonicalId[canonicalId] = {
            canonicalId,
            displayName,
            entityKind: finding.entityKind,
            category: finding.category,
            rewardForm,
            releaseStatus: effectiveReleaseStatus,
            tradableBadge: verifiedTradable,
            releaseDate: null,
            claims,
            evidenceLinks: (shippedDisp?.evidenceLinks ?? []).map((l) => ({
                url: l.url,
                label: l.label,
            })),
        };

        if (inPlayableCodex) shippedPlayableIds.push(canonicalId);
        if (inGoalSelection) shippedGoalEligibleIds.push(canonicalId);
        if (verifiedTradable) shippedMarketLinkIds.push(canonicalId);
        if (inOptimizer) shippedOptimizerIds.push(canonicalId);
    }

    const expectedCanonicalIds = options.entryIdFilter
        ? [...options.entryIdFilter].filter(id => !auditedScopeExclusions.some(({ canonicalId }) => canonicalId === id))
        : canonicalInventoryDoc?.canonicalEntries.map((entry) => entry.canonicalId) ?? [];
    const observedAggregateIds = targetFindings.map((f) => f.canonicalId);
    const reportedAggregateCount = options.entryIdFilter ? targetFindings.length : passADoc.count;
    const inputFp = passADoc.inputFingerprintSha256;

    const validationResult = validateReauditBundle({
        expectedCanonicalIds,
        receiptsByCanonicalId,
        shippedByCanonicalId,
        shippedPlayableIds,
        shippedGoalEligibleIds,
        shippedMarketLinkIds,
        shippedOptimizerIds,
        independentClaimBindingsByCanonicalId,
        artifactManifest: {
            candidateRevision: publicExportCommitSha,
            expectedArtifactSha256: passADoc.fingerprints.productionRoutesSha256,
            actualArtifactSha256: routesSha256,
            expectedUpstreamSnapshotSha256: actualUpstreamSnapshotSha256,
            expectedBrowserReceiptRevision: publicExportCommitSha,
            expectedDataFingerprintSha256: passADoc.fingerprints.productionRoutesSha256,
            reportedAggregateCount,
            aggregateCanonicalIds: observedAggregateIds,
        },
    });

    const validationFailures = [...provenanceFailures, ...reviewFailures, ...validationResult.failures];
    const validatorCountsByCode: Record<string, number> = {};
    const caseFailures = new Map<string, string>();
    let bundleFailure: string | undefined;
    for (const failure of validationFailures) {
        validatorCountsByCode[failure.code] = (validatorCountsByCode[failure.code] ?? 0) + 1;
        if (failure.canonicalId) {
            if (!caseFailures.has(failure.canonicalId)) caseFailures.set(failure.canonicalId, failure.message);
        } else {
            bundleFailure ??= failure.message;
        }
    }

    const confirmedIds = new Set<string>();
    for (const receipt of receipts) {
        if (receipt.passB.verdict !== "confirmed") continue;
        const issue = caseFailures.get(receipt.canonicalId) ?? bundleFailure;
        if (issue) {
            receipt.passB.verdict = "reopened";
            receipt.passB.discrepancyNotes.push(issue);
            receipt.remainingIssue = issue;
            receipt.passB.receiptSha256 = computeReauditReceiptSha256(receipt);
            reopenedCanonicalIds.push(receipt.canonicalId);
        } else {
            confirmedIds.add(receipt.canonicalId);
        }
    }
    const validatorPassed = validationFailures.length === 0;

    const denominators: ReauditDenominatorsSummary = {
        rawRecords:
            (baselineSnapshot?.baselineDenominators?.canonicalEntriesTotal ?? expectedCanonicalIds.length) +
            (baselineSnapshot?.baselineDenominators?.aliasesTotal ?? 0) +
            (baselineSnapshot?.baselineDenominators?.excludedInternalTotal ?? 0),
        aliases: baselineSnapshot?.baselineDenominators?.aliasesTotal ?? 0,
        canonicalEntities: expectedCanonicalIds.length,
        releasedCollectibles: releasedCollectiblesCount,
        unreleasedExcluded: unreleasedExcludedCount,
        internalExcluded: baselineSnapshot?.baselineDenominators?.excludedInternalTotal ?? 0,
        methods: passADoc.findings.reduce((sum, f) => sum + f.independentOpportunityIds.length, 0),
        claims: totalClaimsCount,
    };

    const report: ReauditReportV2 = {
        schemaVersion: 2,
        generatedAtUtc: reviewedAtUtc,
        passAResearcherId: passADoc.researcherId || PASS_A_RESEARCHER_ID,
        passBReviewerId: PASS_B_REVIEWER_ID,
        ruleVersion: PASS_B_RULE_VERSION,
        priorAuditInvalidated: true,
        baselineCommitSha: baselineSnapshot?.baselineCommitSha ?? "87132c255f4e281829244c729d9f3a34a1b51af2",
        fingerprints: {
            inputFingerprintSha256: inputFp,
            canonicalInventorySha256: actualCanonicalInventorySha256,
            passAFindingsSha256,
            corpusLockSha256,
            deDropTablesSha256: passADoc.fingerprints.deDropTablesSha256,
            deDropTablesPublishedDate: passADoc.fingerprints.deDropTablesPublishedDate,
            warframeWikiUniverseSha256: passADoc.fingerprints.warframeWikiUniverseSha256,
            fandomWikiUniverseSha256: passADoc.fingerprints.fandomWikiUniverseSha256,
            productionRoutesSha256: routesSha256,
            productionRoutesUncompressedSha256: routesUncompressedSha256,
            productionDispositionsSha256: dispSha256,
            productionDispositionsUncompressedSha256: dispUncompressedSha256,
            publicExportCommitSha,
            corpusMerkleSha256: merkle.merkleSha256,
            ...(primaryIndex.ironWakeSupplement ? { ironWakeSupplementSha256: primaryIndex.ironWakeSupplement.fileSha256 } : {}),
        },
        denominators,
        stageCounters: { ...validationResult.stageCounters, independentlyChecked: confirmedIds.size },
        verdictCounts: {
            confirmed: confirmedIds.size,
            disputed: disputedCanonicalIds.length,
            reopened: reopenedCanonicalIds.length,
        },
        invariantCounts: {
            unresolvedDispositionsCount,
            bannedStatsOrOverviewSupportCitationsCount,
            unreleasedLeakedToPlayableCodexCount,
            unreleasedLeakedToActiveRoutesCount,
            threeSourceSelfSignerCount,
            exactIdentityMismatchCount,
        },
        beforeAfterVs87132c2: {
            baselineCommitSha: baselineSnapshot?.baselineCommitSha ?? "87132c255f4e281829244c729d9f3a34a1b51af2",
            baselineCanonicalEntries: baselineSnapshot?.baselineDenominators?.canonicalEntriesTotal ?? 0,
            afterCanonicalEntries: expectedCanonicalIds.length,
            baselineProductionRoutes: baselineSnapshot?.baselineDenominators?.productionRoutesTotal ?? 0,
            afterProductionRoutes: routesDoc.acquisitionRoutes.length,
            baselineProductionDispositions: baselineSnapshot?.baselineDenominators?.productionDispositionsTotal ?? 0,
            afterProductionDispositions: Object.keys(dispDoc.byCatalogId).length,
            sixteenLiveExamplesMovement: sixteenLiveMovement,
        },
        validatorSummary: {
            passed: validatorPassed,
            failureCount: validationFailures.length,
            countsByCode: validatorCountsByCode,
            failuresPreview: validationFailures.slice(0, 40),
        },
        disputedCanonicalIds: [...new Set(disputedCanonicalIds)].sort(),
        reopenedCanonicalIds: [...new Set([...reopenedCanonicalIds, ...validationResult.reopenedCanonicalIds])].sort(),
        unresolvedCanonicalIds: [...new Set(unresolvedCanonicalIds)].sort(),
        exactChangeListSample: changeEntries.slice(0, 250),
    };

    const allowQuarantinedHolds = Boolean(options.allowQuarantinedHolds);
    const surfaceIndex = buildCanonicalHoldSurfaceIndex({
        repoRoot,
        aliases: canonicalInventoryDoc?.aliases,
        routes: routesDoc.acquisitionRoutes,
        dispositionsById: dispDoc.byCatalogId,
        consumerMembership,
    });
    const acceptance = evaluatePassBAcceptance({
        report,
        receipts,
        aliases,
        validationFailures,
        surfaceIndex,
        allowQuarantinedHolds,
    });
    const publishedArtifactViolations = options.verifyPublishedArtifacts
        ? verifyPublishedPassBArtifacts({
            repoRoot,
            expectedCanonicalIds,
            expectedExcludedInternalIds: canonicalInventoryDoc?.excludedInternal
                ?.filter(({ exclusionEvidence }) => exclusionEvidence.sourceProof).map(({ id }) => id),
            surfaceIndex,
            allowQuarantinedHolds,
            expectedCorpusMerkleSha256: merkle.merkleSha256,
            expectedRuleVersion: PASS_B_RULE_VERSION,
        })
        : [];
    const canPublishAcceptedEvidence = writeFiles && !options.entryIdFilter && acceptance.accepted;

    if (canPublishAcceptedEvidence) {
        const reauditDir = path.join(repoRoot, "scripts/data/acquisition-reaudit");
        const receiptBytes = writeGzipJsonArraySync(
            path.join(reauditDir, "receipts.v2.json.gz"),
            {
                schemaVersion: 2,
                generatedAtUtc: reviewedAtUtc,
                passAResearcherId: report.passAResearcherId,
                passBReviewerId: PASS_B_REVIEWER_ID,
                ruleVersion: PASS_B_RULE_VERSION,
                fingerprints: report.fingerprints,
                auditedScopeExclusions,
                validationFailures,
                count: receipts.length,
            },
            "receipts",
            receipts,
        );
        report.receiptsSha256 = sha256Buffer(receiptBytes);
        writeJsonAtomically(path.join(reauditDir, "reaudit-report.v2.json"), report);

        // Update entries.v1.json.gz queueState -> "independently_reviewed" ONLY for Pass B confirmed entries!
        const entriesPath = path.join(repoRoot, "scripts/data/acquisition-verification/entries.v1.json.gz");
        if (fs.existsSync(entriesPath)) {
            const entriesDoc = readGzipJson<{
                schemaVersion: number;
                generatedAtUtc: string;
                generator: string;
                fingerprints: Record<string, unknown>;
                count: number;
                entries: LedgerEntryRecord[];
            }>(entriesPath);

            const updatedEntries = entriesDoc.entries.map((entry) => {
                if (confirmedIds.has(entry.canonicalId)) {
                    return {
                        ...entry,
                        queueState: "independently_reviewed" as AcquisitionQueueState,
                        reviewer: PASS_B_REVIEWER_ID,
                    };
                }
                return entry;
            });

            writeGzipJsonArraySync(
                entriesPath,
                {
                    schemaVersion: entriesDoc.schemaVersion,
                    generatedAtUtc: reviewedAtUtc,
                    generator: entriesDoc.generator,
                    fingerprints: entriesDoc.fingerprints,
                    count: updatedEntries.length,
                },
                "entries",
                updatedEntries,
            );
        }

        // Update src/dev/acquisitionVerificationSummary.dev.json with accurate separated stage counters!
        const devSummaryPath = path.join(repoRoot, "src/dev/acquisitionVerificationSummary.dev.json");
        if (fs.existsSync(devSummaryPath)) {
            const devSummary = readJson<AcquisitionVerificationDevSummary>(devSummaryPath);
            const stageCountersSummary: ReauditStageCountersSummary = { ...validationResult.stageCounters };

            const promoteQueueItem = (
                item: AcquisitionVerificationDevSummary["perItemQueue"][number],
            ): AcquisitionVerificationDevSummary["perItemQueue"][number] => {
                if (confirmedIds.has(item.id)) {
                    return {
                        ...item,
                        state: "independently_reviewed",
                        owner: PASS_B_REVIEWER_ID,
                        lastValidatedAt: reviewedAtUtc,
                    };
                }
                return item;
            };

            const updatedSummary: AcquisitionVerificationDevSummary = {
                ...devSummary,
                schemaVersion: 2,
                generatedAtUtc: reviewedAtUtc,
                generatorStage: "two_pass_verified_v2",
                overall: {
                    ...devSummary.overall,
                    structuralUiChecksPassed:
                        devSummary.overall.structuralUiChecksPassed ?? devSummary.overall.uiCasesPassed,
                    browserRenderedPassed: stageCountersSummary.rendered,
                    visualInspectedPassed: stageCountersSummary.visuallyInspected,
                },
                reauditStageCounters: stageCountersSummary,
                reauditDenominators: denominators,
                priorAuditInvalidatedNote:
                    "Baseline 87132c2 ThreeSourceLedgerEngine/v1 self-certification invalidated; all counts reflect two-pass blind Pass A + independent Pass B verification with separated browser/visual stages.",
                perItemQueue: devSummary.perItemQueue.map(promoteQueueItem),
                perRouteQueue: devSummary.perRouteQueue.map(promoteQueueItem),
                disagreementsQueue: devSummary.disagreementsQueue.map(promoteQueueItem),
            };
            writeJsonAtomically(devSummaryPath, updatedSummary);
        }
    }

    return {
        receipts,
        report,
        validationFailures,
        validatorPassed,
        acceptance,
        publishedArtifactViolations,
        publishedFiles: canPublishAcceptedEvidence,
    };
}

// Check helper export for downstream audit scripts
export { isNonPlayableCatalogRecord };

const isMain =
    process.argv[1] !== undefined &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
    const cli = parsePassBCliArgs(process.argv.slice(2), REPO_ROOT);
    const startMs = Date.now();
    const res = runIndependentPassBReview({
        repoRoot: cli.repoRoot,
        corpusDir: cli.corpusDir,
        writeFiles: !cli.checkOnly,
        verifyPublishedArtifacts: cli.checkOnly,
        allowQuarantinedHolds: cli.allowQuarantinedHolds,
    });
    const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(2);
    console.log(
        `[${PASS_B_REVIEWER_ID}] Completed in ${elapsedSec}s (mode=${cli.checkOnly ? "check" : "publish"}, allowQuarantinedHolds=${String(cli.allowQuarantinedHolds)}, publishedFiles=${String(res.publishedFiles)})`,
    );
    console.log(`  Verdicts:`, JSON.stringify(res.report.verdictCounts));
    console.log(`  Stage Counters:`, JSON.stringify(res.report.stageCounters));
    console.log(`  Invariants:`, JSON.stringify(res.report.invariantCounts));
    console.log(
        `  validateReauditBundle: passed=${res.validatorPassed}, failures=${res.report.validatorSummary.failureCount}`,
    );
    if (!res.validatorPassed) {
        console.error(`  Failure counts by code:`, JSON.stringify(res.report.validatorSummary.countsByCode));
        for (const failure of res.report.validatorSummary.failuresPreview.slice(0, 8)) {
            console.error(`  ${failure.code}: ${failure.message}`);
        }
    }
    for (const reason of res.acceptance.blockingReasons.slice(0, 8)) console.error(`  Gate: ${reason}`);
    for (const violation of res.publishedArtifactViolations.slice(0, 8)) {
        console.error(`  ${violation.code} (${violation.entityId}): ${violation.message}`);
    }
    if (!res.acceptance.accepted || res.publishedArtifactViolations.length > 0 || (!cli.checkOnly && !res.publishedFiles)) {
        process.exitCode = 1;
    } else if (res.acceptance.acceptedWithQuarantinedHolds) {
        console.log(`  Quarantined release holds accepted under --allow-quarantined-holds: ${res.report.unresolvedCanonicalIds.length} (0 surface leaks, 0 disputed, 0 non-hold failures).`);
    }
}
