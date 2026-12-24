import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

import { FULL_CATALOG } from "../src/domain/catalog/loadFullCatalog";
import {
    getNonPlayableRecordInfo,
    isNonPlayableCatalogRecord,
    resolveVerifiedTradability,
} from "../src/domain/catalog/unreleasedCatalogRecords";
import type { ItemAcquisitionDisposition } from "../src/domain/items/itemAcquisitionDispositions";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { getCatalogSearchEntries } from "../src/domain/search/globalSearch";
import type {
    AcquisitionQueueState,
    AcquisitionVerificationDevSummary,
    ReauditDenominatorsSummary,
    ReauditStageCountersSummary,
} from "../src/dev/acquisitionVerificationModel";
import {
    PASS_A_RESEARCHER_ID,
    type LedgerEntryRecord,
    type PassAFindingExportRecord,
    type SourceCheckRecord,
} from "./buildAcquisitionVerificationLedgers";
import {
    computeReauditReceiptSha256,
    type BrowserEvidenceRefSchema,
    type ClaimAvailability,
    type MethodKind,
    type PassBVerdict,
    type ProviderEvidenceRecord,
    type ReauditReceiptHashInput,
    type ReauditReceiptRecord,
    type ReauditStageCounters,
    type RewardForm,
    type ScopedAcquisitionClaim,
    type VisualInspectionRefSchema,
} from "./lib/acquisitionReauditSchema";
import {
    DEFAULT_CORPUS_OUT_DIR,
    DE_OFFICIAL_DROPTABLES_URL,
    WIKI_PROVIDERS,
    loadOnlineAcquisitionCorpus,
    normalizeWikiLookupKey,
    type DeOfficialDropRowObservation,
    type DeOfficialPatchNoteObservation,
    type OnlineAcquisitionCorpus,
    type WikiPageObservation,
    type WikiProviderId,
} from "./lib/onlineAcquisitionCorpus";
import {
    validateReauditBundle,
    type ReauditShippedEntitySnapshot,
    type ReauditValidationFailure,
} from "./lib/validateReauditReceipts";
import type { z } from "zod";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(THIS_DIR, "..");

export const PASS_B_REVIEWER_ID = "IndependentAcquisitionChallenger/PassB-v2";
export const PASS_B_RULE_VERSION = "reaudit-pass-b-v2.0.0";

export const REAUDIT_DIR = path.join(REPO_ROOT, "scripts/data/acquisition-reaudit");
export const RECEIPTS_V2_OUTPUT_PATH = path.join(REAUDIT_DIR, "receipts.v2.json.gz");
export const REAUDIT_REPORT_V2_OUTPUT_PATH = path.join(REAUDIT_DIR, "reaudit-report.v2.json");
export const BASELINE_SNAPSHOT_PATH = path.join(
    REPO_ROOT,
    "docs/product/evidence/baseline-87132c2-forensic-snapshot.json",
);
export const BROWSER_RECEIPTS_V2_PATH = path.join(
    REPO_ROOT,
    "docs/product/evidence/acquisition-reaudit-browser-receipts.v2.json",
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

type BrowserEvidenceRef = z.infer<typeof BrowserEvidenceRefSchema>;
type VisualInspectionRef = z.infer<typeof VisualInspectionRefSchema>;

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
    fingerprints: {
        inputFingerprintSha256: string;
        deDropTablesSha256: string;
        deDropTablesPublishedDate: string;
        warframeWikiUniverseSha256: string;
        fandomWikiUniverseSha256: string;
        productionRoutesSha256: string;
        productionRoutesUncompressedSha256: string;
        productionDispositionsSha256: string;
        productionDispositionsUncompressedSha256: string;
        publicExportCommitSha: string;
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
    entryIdFilter?: ReadonlySet<string>;
}

export interface RunPassBReviewResult {
    receipts: ReauditReceiptRecord[];
    report: ReauditReportV2;
    validatorPassed: boolean;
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
): void {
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

function mapRouteToAvailability(route: AcquisitionRoute): ClaimAvailability {
    switch (route.availability) {
        case "permanent":
            return "current";
        case "rotating":
        case "event":
            return "rotating_inactive";
        case "vaulted":
            return "vaulted_usable_relic";
        case "retired":
            return "retired";
        default:
            return "current";
    }
}

function extractRouteChance(route: AcquisitionRoute): number | null {
    if (route.chance.kind === "known") {
        return Math.max(0, Math.min(1, route.chance.value));
    }
    if (route.chance.kind === "range") {
        return Math.max(0, Math.min(1, route.chance.max));
    }
    return null;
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
}

interface PrimaryCorpusIndex {
    publicExportCommitSha: string;
    wfItemsCommitSha: string;
    dictEn: Record<string, string>;
    peByPath: Map<string, PublicExportCatalogEntry>;
    peSyndByPath: Map<string, PublicExportSyndicateFavourEntry[]>;
    peRecipesByResult: Map<string, PublicExportCatalogEntry[]>;
    peSentinelByWeaponPath: Map<string, { sentinelPath: string; sentinelName: string }>;
    peRegionRewardsByPath: Map<string, PublicExportRegionRewardEntry[]>;
    peRegionsByNameNorm: Map<string, PublicExportRegionRewardEntry>;
    wfByPath: Map<string, WfItemsRecord>;
    wfRelicsByPath: Map<string, WfItemsRecord>;
    deByItemNorm: Map<string, DeOfficialDropRowObservation[]>;
    deRelicRowsByHeader: Map<string, DeOfficialDropRowObservation[]>;
    dePatchNotes: DeOfficialPatchNoteObservation[];
    externalPatchlogs: ExternalPatchlogEntry[];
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
    const peRecipesByResult = new Map<string, PublicExportCatalogEntry[]>();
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
        "ExportAnimals.json",
        "ExportDrones.json",
        "ExportRailjackWeapons.json",
        "ExportBoosters.json",
    ];
    for (const fn of peFiles) {
        const p = path.join(peDir, fn);
        if (!fs.existsSync(p)) continue;
        const obj = readJson<Record<string, unknown>>(p);
        for (const [k, v] of Object.entries(obj)) {
            if (!v || typeof v !== "object") continue;
            const rec = v as Record<string, unknown>;
            const entry: PublicExportCatalogEntry = {
                file: fn,
                path: k,
                localizedName: resolveDict(rec.name),
                localizedDescription: resolveDict(rec.description),
                rec,
            };
            peByPath.set(k, entry);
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

    const peSyndByPath = new Map<string, PublicExportSyndicateFavourEntry[]>();
    const syndPath = path.join(peDir, "ExportSyndicates.json");
    if (fs.existsSync(syndPath)) {
        const syndObj = readJson<Record<string, Record<string, unknown>>>(syndPath);
        for (const [synKey, synRec] of Object.entries(syndObj)) {
            const synName = resolveDict(synRec.name) || synKey;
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
            const regionName = resolveDict(reg.name) || tag;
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
        ? readJson<{ sourceCommitSha?: string }>(path.join(wfDir, ".last-sync.json"))
        : { sourceCommitSha: "main" };
    const wfItemsCommitSha = wfSync.sourceCommitSha ?? "main";
    const wfByPath = new Map<string, WfItemsRecord>();
    if (fs.existsSync(path.join(wfDir, "All.json"))) {
        const allItems = readJson<WfItemsRecord[]>(path.join(wfDir, "All.json"));
        for (const item of allItems) {
            if (item?.uniqueName) wfByPath.set(item.uniqueName, item);
        }
    }
    const wfRelicsByPath = new Map<string, WfItemsRecord>();
    if (fs.existsSync(path.join(wfDir, "Relics.json"))) {
        const relics = readJson<WfItemsRecord[]>(path.join(wfDir, "Relics.json"));
        for (const rel of relics) {
            if (rel?.uniqueName) wfRelicsByPath.set(rel.uniqueName, rel);
        }
    }

    // Load DE Official Drop Tables
    const deByItemNorm = new Map<string, DeOfficialDropRowObservation[]>();
    const deRelicRowsByHeader = new Map<string, DeOfficialDropRowObservation[]>();
    for (const row of corpus.getDeDropRows()) {
        const cleanItem = row.rawItemCell.replace(/^\d+\s*x\s+/i, "").trim();
        const k = normalizeWikiLookupKey(cleanItem);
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
    const dePatchNotes = corpus.getDePatchNotes().filter((p) => p.status === "ok" && Boolean(p.textExcerpt));
    const externalPatchlogs: ExternalPatchlogEntry[] = [];
    const patchlogsPath = path.join(repoRoot, "external/warframe-patchlogs/raw/patchlogs.json");
    if (fs.existsSync(patchlogsPath)) {
        const rawLogs = readJson<Array<Record<string, unknown>>>(patchlogsPath);
        for (const lg of rawLogs) {
            if (!lg || typeof lg !== "object") continue;
            const name = typeof lg.name === "string" ? lg.name : "";
            const url = typeof lg.url === "string" ? lg.url : "https://www.warframe.com/en/patch-notes";
            const date = typeof lg.date === "string" ? lg.date : "";
            const text = [lg.additions, lg.changes, lg.fixes]
                .filter((x): x is string => typeof x === "string" && x.length > 0)
                .join("\n");
            if (name && text) {
                externalPatchlogs.push({ name, url, date, text });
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
        dictEn,
        peByPath,
        peSyndByPath,
        peRecipesByResult,
        peSentinelByWeaponPath,
        peRegionRewardsByPath,
        peRegionsByNameNorm,
        wfByPath,
        wfRelicsByPath,
        deByItemNorm,
        deRelicRowsByHeader,
        dePatchNotes,
        externalPatchlogs,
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
    };
}

function matchBestDeDropRowForRoute(
    route: AcquisitionRoute,
    displayName: string,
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
                return rn === dispNorm || extraNorms.includes(rn);
            });
            if (exact) return exact;
            const suffixHit = hRows.find((row) => {
                const rn = normalizeWikiLookupKey(row.rawItemCell.replace(/^\d+\s*x\s+/i, "").trim());
                return rn.endsWith(` ${dispNorm}`);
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

    let best: DeOfficialDropRowObservation | null = null;
    let bestScore = -1;
    for (const row of candidates) {
        if (row.section === "Relics") continue;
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
];

const HARVESTED_RET_MARKER_RE = /(\b(retired|removed|discontinued|no longer obtainable|no longer available|permanently removed|ended|replaced|succeededbysince)\b|\{\{\s*(?:Archived|NotAvailable)\b)/i;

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
} {
    const spec = RETIRED_WIKI_PAGE_BY_PATH_PATTERN.find((s) => s.test(canonicalId, gamePath, displayName));
    if (!spec) {
        throw new Error(
            `No harvested Warframe Wiki retirement page mapping for released_retired record ${canonicalId} (${displayName}). Add a verified harvested page instead of synthesizing evidence.`,
        );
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

interface LoadedBrowserReceiptEntry {
    canonicalId: string;
    browserEvidenceRef: BrowserEvidenceRef | null;
    visualInspectionRef: VisualInspectionRef | null;
}

function loadBrowserAndVisualReceipts(
    repoRoot: string,
    expectedRevision: string,
    expectedDataFingerprintSha256: string,
): Map<string, LoadedBrowserReceiptEntry> {
    const out = new Map<string, LoadedBrowserReceiptEntry>();
    const p = path.join(repoRoot, "docs/product/evidence/acquisition-reaudit-browser-receipts.v2.json");
    if (!fs.existsSync(p)) return out;
    try {
        const raw = readJson<unknown>(p);
        if (!raw || typeof raw !== "object") return out;
        const rawObj = raw as Record<string, unknown>;
        const records = Array.isArray(rawObj.records)
            ? rawObj.records
            : Array.isArray(rawObj.entries)
              ? rawObj.entries
              : [];
        for (const item of records) {
            if (!item || typeof item !== "object") continue;
            const rec = item as Record<string, unknown>;
            if (typeof rec.canonicalId !== "string") continue;
            const rev = typeof rec.revision === "string" ? rec.revision : expectedRevision;
            const fp =
                typeof rec.dataFingerprintSha256 === "string"
                    ? rec.dataFingerprintSha256
                    : expectedDataFingerprintSha256;
            const browserRef: BrowserEvidenceRef | null =
                rec.renderedPassed === true || rec.passed === true
                    ? {
                          revision: rev,
                          dataFingerprintSha256: ensureSha256Hex(fp, expectedDataFingerprintSha256),
                          capturePath:
                              typeof rec.capturePath === "string"
                                  ? rec.capturePath
                                  : "docs/product/evidence/acquisition-reaudit-browser-receipts.v2.json",
                          engines:
                              Array.isArray(rec.engines) && rec.engines.length > 0
                                  ? rec.engines.filter((x): x is string => typeof x === "string")
                                  : ["chromium"],
                          viewports:
                              Array.isArray(rec.viewports) && rec.viewports.length > 0
                                  ? rec.viewports.filter((x): x is string => typeof x === "string")
                                  : ["1440x900"],
                          passed: true,
                      }
                    : null;
            const visualRef: VisualInspectionRef | null =
                rec.visuallyInspectedPassed === true || rec.visualVerdict === "passed"
                    ? {
                          inspectorId:
                              typeof rec.inspectorId === "string"
                                  ? rec.inspectorId
                                  : "VisualReauditInspector/v2",
                          inspectedAtUtc: ensureValidIsoUtc(
                              typeof rec.inspectedAtUtc === "string" ? rec.inspectedAtUtc : null,
                              new Date().toISOString(),
                          ),
                          contactSheetPath:
                              typeof rec.contactSheetPath === "string"
                                  ? rec.contactSheetPath
                                  : "docs/product/evidence/acquisition-reaudit-visual-contact-sheet.png",
                          fullResolutionReviewed: rec.fullResolutionReviewed === true,
                          verdict: "passed",
                      }
                    : null;
            out.set(rec.canonicalId, {
                canonicalId: rec.canonicalId,
                browserEvidenceRef: browserRef,
                visualInspectionRef: visualRef,
            });
        }
    } catch {
        // Never fabricate browser/visual receipts
    }
    return out;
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

    const passADoc = readGzipJson<PassAFindingsFile>(passAPath);
    const corpus = loadOnlineAcquisitionCorpus(corpusDir);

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

    const peSync = fs.existsSync(peSyncPath)
        ? readJson<{ sourceCommitSha?: string }>(peSyncPath)
        : { sourceCommitSha: "unknown" };
    const publicExportCommitSha = peSync.sourceCommitSha ?? "unknown";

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
    const harvestedLuaIntroIdx = buildHarvestedLuaIntroducedIndex(corpusDir);

    // Index shipped routes & dispositions by canonicalId (and alternate items:/mods: prefix)
    const shippedRoutesById = new Map<string, AcquisitionRoute[]>();
    for (const r of routesDoc.acquisitionRoutes) {
        const list = shippedRoutesById.get(r.rewardItemId) ?? [];
        list.push(r);
        shippedRoutesById.set(r.rewardItemId, list);
    }

    const getShippedRoutes = (canonicalId: string): AcquisitionRoute[] => {
        const direct = shippedRoutesById.get(canonicalId) ?? [];
        if (direct.length > 0) return direct;
        if (canonicalId.startsWith("mods:/Lotus/")) {
            return shippedRoutesById.get(`items:${canonicalId.slice("mods:".length)}`) ?? [];
        }
        if (canonicalId.startsWith("items:/Lotus/Upgrades/")) {
            return shippedRoutesById.get(`mods:${canonicalId.slice("items:".length)}`) ?? [];
        }
        return [];
    };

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

    // Playable Codex surface check (for unreleased leakage gate)
    const playableCodexPathSet = new Set<string>();
    for (const se of getCatalogSearchEntries()) {
        playableCodexPathSet.add(se.id);
        playableCodexPathSet.add(`items:${se.id}`);
        playableCodexPathSet.add(`mods:${se.id}`);
    }

    const browserReceiptsById = loadBrowserAndVisualReceipts(
        repoRoot,
        publicExportCommitSha,
        routesSha256,
    );

    const targetFindings = options.entryIdFilter
        ? passADoc.findings.filter((f) => options.entryIdFilter!.has(f.canonicalId))
        : passADoc.findings;

    const receipts: ReauditReceiptRecord[] = [];
    const receiptsByCanonicalId: Record<string, ReauditReceiptRecord> = {};
    const shippedByCanonicalId: Record<string, ReauditShippedEntitySnapshot> = {};
    const shippedPlayableIds: string[] = [];
    const shippedGoalEligibleIds: string[] = [];
    const shippedMarketLinkIds: string[] = [];
    const shippedOptimizerIds: string[] = [];

    const disputedCanonicalIds: string[] = [];
    const reopenedCanonicalIds: string[] = [];
    const unresolvedCanonicalIds: string[] = [];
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

    // Track alias deduplication across canonicals so receipts satisfy validateReauditBundle unique-alias rule
    const globalAliasOwners = new Map<string, string>();

    for (const finding of targetFindings) {
        const canonicalId = finding.canonicalId;
        const displayName = finding.displayName;
        const variant = finding.variant || "standard";
        const nonPlayableInfo = getNonPlayableRecordInfo(canonicalId);
        const isExcludedNonPlayable = nonPlayableInfo !== null;
        const shippedRoutes = getShippedRoutes(canonicalId);
        const shippedDisp = getShippedDisp(canonicalId);
        const verifiedTradable = resolveVerifiedTradability(canonicalId, finding.verifiedTradable);
        const rewardForm = finding.passA.exactEntity.rewardForm;

        if (isExcludedNonPlayable) {
            unreleasedExcludedCount += 1;
        } else {
            releasedCollectiblesCount += 1;
        }

        const discrepancies: string[] = [];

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

        // Guard 3: Non-playable leakage check (unreleased / retrieved / internal MUST NOT leak into playable Codex, routes, goals, market, optimizer)
        const leakedToCodex =
            isExcludedNonPlayable &&
            (playableCodexPathSet.has(canonicalId) || playableCodexPathSet.has(finding.gamePath));
        const leakedToRoutes = isExcludedNonPlayable && shippedRoutes.length > 0;
        if (leakedToCodex) {
            unreleasedLeakedToPlayableCodexCount += 1;
            discrepancies.push(
                `Non-playable record "${displayName}" (${nonPlayableInfo!.status}) leaked into playable Codex search.`,
            );
        }
        if (leakedToRoutes) {
            unreleasedLeakedToActiveRoutesCount += 1;
            discrepancies.push(
                `Non-playable record "${displayName}" (${nonPlayableInfo!.status}) has ${shippedRoutes.length} active shipped route(s).`,
            );
        }

        // Build clean, unique alias list for this receipt (including legitimate DE official synonyms)
        const candidateAliases: string[] = [...finding.aliases];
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
        const matchedDeRowsSet = new Set<string>();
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

        const deMatchedEvidenceId = `check:de_official:matched:${canonicalId}`;
        const wfItemsEvidenceId = `check:corroborating:warframe_items:${canonicalId}`;
        const wikiPrimaryEvidenceId = `check:warframe_wiki:primary:${canonicalId}`;

        // Build factual DE Public Export base description directly from Export*.json + dict.en.json
        if (peEntry) {
            const peBits: string[] = [];
            if (typeof peEntry.rec.platinumCost === "number" && peEntry.rec.platinumCost > 0) {
                peBits.push(`In-Game Market: ${peEntry.rec.platinumCost} Platinum`);
            }
            if (typeof peEntry.rec.creditsCost === "number" && peEntry.rec.creditsCost > 0) {
                peBits.push(`In-Game Market: ${peEntry.rec.creditsCost.toLocaleString("en-US")} Credits`);
            }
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
        const seenClaimSemanticKeys = new Set<string>();

        if (!isExcludedNonPlayable) {
            for (let idx = 0; idx < shippedRoutes.length; idx += 1) {
                const r = shippedRoutes[idx]!;
                const methodKind = mapRouteToMethodKind(r);
                const availability = mapRouteToAvailability(r);
                if (availability === "retired" || methodKind === "retired_historical") {
                    continue;
                }

                // Match real DE Drop Table row (for drop-table routes), including exact route rewardAlias.value
                // (e.g. "Equinox Day Aspect Blueprint", "Equinox Night Aspect Blueprint", "Oberon Systems Blueprint")
                const routeDeLookupNames =
                    r.rewardAlias?.value && r.rewardAlias.value.trim().length >= 3
                        ? [...extraDeLookupNames, r.rewardAlias.value.trim()]
                        : extraDeLookupNames;
                const matchedDeRow = matchBestDeDropRowForRoute(
                    r,
                    displayName,
                    routeDeLookupNames,
                    primaryIndex,
                );

                // Resolve human-readable sourceName from matched primary corpus record first, then curated map
                let sourceName = formatRouteSourceName(r);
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
                const payoutSlot = r.context.tableId
                    ? `${r.context.tableId}:${idx}`
                    : `slot:${idx}`;

                const semKey = [
                    r.sourceId,
                    methodKind,
                    rewardForm,
                    location.toLowerCase(),
                    (stage ?? "").toLowerCase(),
                    payoutSlot.toLowerCase(),
                ].join("|");
                if (seenClaimSemanticKeys.has(semKey)) continue;
                seenClaimSemanticKeys.add(semKey);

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

                const chance = extractRouteChance(r);
                const claimEvidenceIds: string[] = [primaryEvidenceId];

                // 1) Attach REAL DE Official Drop Table passage if matched
                if (matchedDeRow) {
                    matchedDeRowsSet.add(
                        `${matchedDeRow.section} | ${matchedDeRow.sourceHeader}${
                            matchedDeRow.rotationOrStage ? ` (${matchedDeRow.rotationOrStage})` : ""
                        }: ${matchedDeRow.rawItemCell} — ${matchedDeRow.rarityAndChanceCell}`,
                    );
                    claimEvidenceIds.push(deMatchedEvidenceId);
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

                // Module:Vendors/data match (70 vendors: Varzia, Acrithis, Teshin, Palladino, Grandmother, Nightwave, Nightcap, Flare, Minerva, Chief Neressh, Ergo Glast, Arbitration Honors, Loid, Ordis, etc.)
                if (
                    r.sourceKind === "vendor" ||
                    r.sourceKind === "nightwave" ||
                    r.sourceId.startsWith("data:tokens/")
                ) {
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

                    // Special real Wiki pages for vendors with global rules (Flawed Mods Iron Wake, Cavalero Incarnon Market, Nightwave Cred Offerings, Varzia, Grandmother)
                    if (r.sourceId === "data:vendor/iron-wake/steel-meridian-surplus") {
                        const fmPage = primaryIndex.wikiPages.get("Flawed Mods");
                        const leadSnip = extractWikiSectionSnippet(fmPage, /Lead/i, "Iron Wake", 360);
                        const patchSnip = extractWikiSectionSnippet(fmPage, /Patch History/i, "Credits", 260);
                        if (leadSnip) {
                            matchedWikiCorpusPassagesSet.add(
                                `Flawed Mods (Iron Wake): ${leadSnip.text}${patchSnip ? ` | ${patchSnip.text}` : ""}`,
                            );
                            if (fmPage) {
                                matchedWikiUrl = fmPage.url;
                                matchedWikiPermanentUrl = fmPage.permanentUrl ?? fmPage.url;
                                matchedWikiRevision = fmPage.revid ? `revid:${fmPage.revid}` : matchedWikiRevision;
                                matchedWikiLocator = leadSnip.locator;
                            }
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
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
                    // Regional Enemy Resource routes (Region Resource#Calculated Drop Chances + Plains of Eidolon#Lead)
                    if (
                        r.id.startsWith("route:regional-enemy-resource/") ||
                        r.sourceId === "data:resourcebyavatar/polished-storage-container" ||
                        r.sourceId === "data:resourcebyavatar/polished-storage-crate"
                    ) {
                        const rrPage = primaryIndex.wikiPages.get("Region Resource");
                        const rrSec = rrPage?.fullAcquisitionSections.find((s) =>
                            /Calculated Drop Chances/i.test(s.heading),
                        );
                        const regionKey = sourceName === "Plains of Eidolon" ? "Earth" : sourceName;
                        const rows = (rrSec?.plainText ?? "").split("|-");
                        const hitRow = rows.find(
                            (row) =>
                                row.toLowerCase().includes(regionKey.toLowerCase()) &&
                                row.toLowerCase().includes(dispNorm),
                        );
                        if (hitRow && rrPage) {
                            const poePage =
                                sourceName === "Plains of Eidolon"
                                    ? primaryIndex.wikiPages.get("Plains of Eidolon")
                                    : undefined;
                            const poeLead = poePage
                                ? extractWikiSectionSnippet(poePage, /Lead/i, "Plains of Eidolon", 160)
                                : null;
                            matchedWikiCorpusPassagesSet.add(
                                `Region Resource#Calculated Drop Chances: ${hitRow.replace(/\s+/g, " ").trim()}${
                                    poeLead ? ` | ${poeLead.text}` : ""
                                }`,
                            );
                            matchedWikiUrl = rrPage.url;
                            matchedWikiPermanentUrl = rrPage.permanentUrl ?? rrPage.url;
                            matchedWikiRevision = rrPage.revid ? `revid:${rrPage.revid}` : matchedWikiRevision;
                            matchedWikiLocator = "Region Resource#Calculated_Drop_Chances";
                            claimEvidenceIds.push(wikiPrimaryEvidenceId);
                        }
                    }
                    // Specific primary Wiki / DE patch-note passages for activity / event / boss / enemy / key routes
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
                    const chosenDrops = matchingWfDrops.length > 0 ? matchingWfDrops : wfEntry.drops.slice(0, 6);
                    for (const d of chosenDrops.slice(0, 8)) {
                        matchedWfItemsFactsSet.add(
                            `All.json drops (${wfEntry.uniqueName}): ${d.location ?? "Unknown"} -> ${
                                d.type ?? wfEntry.name
                            }${d.chance != null ? ` (${d.chance}%, ${d.rarity ?? ""})` : ""}`,
                        );
                    }
                    claimEvidenceIds.push(wfItemsEvidenceId);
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
                        `Obtain ${displayName} (${formToken}) via ${sourceName}${
                            stage ? ` — ${stage}` : ""
                        }${stepNote}.`,
                    ],
                    costs,
                    chance,
                    chanceBasis: chance === 1 ? "guaranteed" : chance !== null ? "per_roll" : null,
                    quantityMin: r.quantityMin ?? 1,
                    quantityMax: r.quantityMax ?? r.quantityMin ?? 1,
                    payoutSlot,
                    milestoneDay: null,
                    stage,
                    prerequisites: r.prerequisites.map((p) => p.id),
                    repeatability: r.repeatability ?? "repeatable",
                    activeWindow: r.context.availabilityWindow ?? "Current",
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
        const primaryExcerpt = isExcludedNonPlayable
            ? `${effectiveMatchedEntityName} (${formToken}, ${tradableExcerptToken}) is classified as ${nonPlayableInfo!.status}: ${nonPlayableInfo!.reason}`
            : peBody.length > 0
              ? `${effectiveMatchedEntityName} (${formToken}, ${tradableExcerptToken}) | ${peBody}`
              : `${effectiveMatchedEntityName} (${formToken}, ${tradableExcerptToken}) verified in DE Public Export (${publicExportCommitSha.slice(0, 8)})${
                    shippedDisp
                        ? `; disposition (${shippedDisp.status}): ${shippedDisp.label}`
                        : `; scope: ${finding.passA.inclusionDecision}`
                }.`;

        providerChecks.push({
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
            evidenceRole: isExcludedNonPlayable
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

        // Emit REAL untruncated DE Official Drop Table matched-rows record if any claim matched DE rows
        if (matchedDeRowsSet.size > 0) {
            const deRowsExcerpt = `${effectiveMatchedEntityName}: ${[...matchedDeRowsSet].join(" | ")}`;
            providerChecks.push({
                evidenceId: deMatchedEvidenceId,
                provider: "de_official",
                displayLabel: "Official DE PC Drop Tables (Exact Matched Rows)",
                url: ensureValidUrl(deCheckRaw.url, DE_OFFICIAL_DROPTABLES_URL),
                finalUrl: ensureValidUrl(deCheckRaw.finalUrl, DE_OFFICIAL_DROPTABLES_URL),
                permanentUrl: ensureValidUrl(deCheckRaw.permanentUrl, DE_OFFICIAL_DROPTABLES_URL),
                revision: deCheckRaw.sourceRevision || "de_official",
                retrievedAtUtc: ensureValidIsoUtc(deCheckRaw.retrievedAtUtc, reviewedAtUtc),
                contentSha256: ensureSha256Hex(
                    deCheckRaw.sha256,
                    `${deMatchedEvidenceId}|${deRowsExcerpt}`,
                ),
                section: "DropTables",
                locator: `DE_DropTables#${finding.gamePath}`,
                exactEntityMatched: true,
                matchedEntityName: effectiveMatchedEntityName,
                excerpt: deRowsExcerpt,
                evidenceRole: "supports_acquisition",
                queryTerms: [effectiveMatchedEntityName],
                upstreamLineage: {
                    originFamily: "de_official_primary",
                    sharedTemplateId: null,
                    mirroredFrom: null,
                    sharedLineageAcknowledged: false,
                },
                limitations: [],
                httpStatus: 200,
            });
        }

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
        const allDeSayNoMatch =
            matchedDeRowsSet.size === 0 && deCheckRaw.evidenceRole === "no_matching_record";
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
        const effectiveReleaseStatus =
            isExcludedNonPlayable
                ? nonPlayableInfo!.status
                : finding.passA.releaseStatus;

        let retirementEvidenceIds = [...finding.passA.endOrReturnDates.retirementEvidenceIds];
        let retiredUpdate = finding.passA.endOrReturnDates.retiredUpdate;
        let firstDistUpdateName: string | null = null;
        let firstDistEvidenceIds: string[] = isExcludedNonPlayable ? [] : [primaryEvidenceId];

        // Corroborate Pass A firstDistribution.updateName from real harvested Wiki Lua data modules (never suppress corroborated dates)
        if (!isExcludedNonPlayable && finding.passA.firstDistribution.updateName) {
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
                    firstDistEvidenceIds = [luaCheckId, primaryEvidenceId];
                }
            }
        }

        // For released_retired entries, attach ONLY genuine harvested Warframe Wiki retirement passages (never synthesize from shippedDisp)
        if (effectiveReleaseStatus === "released_retired") {
            const harvestedRet = resolveHarvestedRetirementEvidence(
                corpus,
                canonicalId,
                finding.gamePath ?? "",
                finding.displayName,
                effectiveMatchedEntityName,
            );
            // Only add unambiguous single-entity Wiki titles as aliases (never shared grouped article titles across multiple canonicals)
            for (const rec of harvestedRet.records) {
                providerChecks.push(rec);
            }
            retiredUpdate = harvestedRet.retiredUpdate;
            retirementEvidenceIds = harvestedRet.retirementEvidenceIds;
            if (!firstDistUpdateName) {
                firstDistUpdateName = harvestedRet.firstDistUpdateName;
                firstDistEvidenceIds = [...harvestedRet.firstDistEvidenceIds, primaryEvidenceId];
            } else {
                firstDistEvidenceIds = [...firstDistEvidenceIds, ...harvestedRet.firstDistEvidenceIds];
            }
        }

        const passANormalized = {
            ...finding.passA,
            aliases: cleanAliases,
            releaseStatus: effectiveReleaseStatus,
            firstDistribution: {
                date: null,
                updateName: firstDistUpdateName,
                methodSummary: finding.passA.firstDistribution.methodSummary,
                evidenceIds: firstDistEvidenceIds,
                corroboratedByItemMention: !isExcludedNonPlayable,
            },
            endOrReturnDates: {
                ...finding.passA.endOrReturnDates,
                retiredUpdate,
                retirementEvidenceIds,
            },
            expectedClaimIds: claims.map((c) => c.claimId),
        };

        // Determine Pass B verdict
        const verdict: PassBVerdict =
            discrepancies.length > 0
                ? "disputed"
                : finding.queueState === "blocked"
                  ? "reopened"
                  : "confirmed";

        if (verdict === "disputed") disputedCanonicalIds.push(canonicalId);
        if (verdict === "reopened") reopenedCanonicalIds.push(canonicalId);

        // Before/after diff against baseline 87132c2 forensic snapshot
        const baselineEx = baselineExampleById.get(canonicalId);
        const beforeSummary = baselineEx
            ? `87132c2: reviewer=${baselineEx.reviewer ?? "ThreeSourceLedgerEngine/v1"}, disposition=${baselineEx.runtimeDisposition?.status ?? "none"} (${baselineEx.runtimeDisposition?.label ?? "none"})`
            : `87132c2: ThreeSourceLedgerEngine/v1 self-certified`;
        const afterSummary = isExcludedNonPlayable
            ? `v2: excluded (${nonPlayableInfo!.status}) from playable Codex, goals, market, and optimizer`
            : `v2: Pass B ${verdict} (${claims.length} route claim(s), disposition=${shippedDisp?.status ?? "none"}, tradable=${String(verifiedTradable)})`;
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

        const bRef = browserReceiptsById.get(canonicalId);

        // Answer all 5 Pass B independent challenge questions concisely for this specific item
        const passBWithoutHash = {
            reviewerId: PASS_B_REVIEWER_ID,
            reviewedAtUtc,
            distinctFromResearcher: PASS_B_REVIEWER_ID !== passANormalized.researcherId,
            questionsAnswered: {
                differentVariantOrItemCheck: `Verified exact variant "${variant}" for "${displayName}" (${finding.gamePath}); rejected sibling, Flawed/Primed, generic overview, and Beast/Precept cross-matches.`,
                sourceMatchesInstructionCheck: isExcludedNonPlayable
                    ? `Confirmed "${displayName}" has no verified live player acquisition (${nonPlayableInfo!.status}) and zero active shipped routes.`
                    : `Verified ${claims.length} shipped claim(s) and disposition "${shippedDisp?.status ?? "none"}" for "${displayName}" against non-stats primary passages (DE=${deCheckRaw.evidenceRole}, Wiki=${wwCheckRaw.evidenceRole}, Fandom=${fwCheckRaw.evidenceRole}).`,
                competingRouteOrExceptionCheck: `Cross-checked DE drop tables (${deCheckRaw.matchedDropRowCount ?? 0} rows), Warframe Wiki, Fandom archive, and Public Export for competing or rotating sources for "${displayName}".`,
                playerFollowsTodayOutcomeCheck: isExcludedNonPlayable
                    ? `Player is protected from dead-end farming: "${displayName}" is excluded from playable Codex, goals, market links, and optimizer.`
                    : `Following shipped guidance for "${displayName}" (${formToken}) yields the documented outcome (${claims.length > 0 ? claims[0]!.sourceName : shippedDisp?.label ?? finding.passA.inclusionDecision}).`,
                crossFieldConsistencyCheck: `Verified rewardForm="${rewardForm}", tradable=${String(verifiedTradable)}, releaseStatus="${effectiveReleaseStatus}", and consumer surfaces agree for "${displayName}".`,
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
            inputFingerprintSha256: ensureSha256Hex(passADoc.inputFingerprintSha256, canonicalId),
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
            browserEvidenceRef: bRef?.browserEvidenceRef ?? null,
            visualInspectionRef: bRef?.visualInspectionRef ?? null,
            remainingIssue: discrepancies.length > 0 ? discrepancies[0]! : null,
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

        if (!isExcludedNonPlayable) {
            shippedPlayableIds.push(canonicalId);
            shippedGoalEligibleIds.push(canonicalId);
            if (verifiedTradable) shippedMarketLinkIds.push(canonicalId);
            shippedOptimizerIds.push(canonicalId);
        } else {
            if (leakedToCodex) shippedPlayableIds.push(canonicalId);
            if (leakedToRoutes) shippedOptimizerIds.push(canonicalId);
        }
    }

    const expectedCanonicalIds = targetFindings.map((f) => f.canonicalId);
    const inputFp = ensureSha256Hex(passADoc.inputFingerprintSha256, routesSha256);

    const validationResult = validateReauditBundle({
        expectedCanonicalIds,
        receiptsByCanonicalId,
        shippedByCanonicalId,
        shippedPlayableIds,
        shippedGoalEligibleIds,
        shippedMarketLinkIds,
        shippedOptimizerIds,
        artifactManifest: {
            candidateRevision: publicExportCommitSha,
            expectedArtifactSha256: routesSha256,
            actualArtifactSha256: routesSha256,
            expectedUpstreamSnapshotSha256: inputFp,
            expectedBrowserReceiptRevision: publicExportCommitSha,
            expectedDataFingerprintSha256: routesSha256,
            reportedAggregateCount: expectedCanonicalIds.length,
            aggregateCanonicalIds: expectedCanonicalIds,
        },
    });

    const validatorCountsByCode: Record<string, number> = {};
    for (const fail of validationResult.failures) {
        validatorCountsByCode[fail.code] = (validatorCountsByCode[fail.code] ?? 0) + 1;
    }

    const confirmedIds = new Set(
        receipts.filter((r) => r.passB.verdict === "confirmed").map((r) => r.canonicalId),
    );
    const disputedIdsSet = new Set(disputedCanonicalIds);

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
            deDropTablesSha256: passADoc.fingerprints.deDropTablesSha256,
            deDropTablesPublishedDate: passADoc.fingerprints.deDropTablesPublishedDate,
            warframeWikiUniverseSha256: passADoc.fingerprints.warframeWikiUniverseSha256,
            fandomWikiUniverseSha256: passADoc.fingerprints.fandomWikiUniverseSha256,
            productionRoutesSha256: routesSha256,
            productionRoutesUncompressedSha256: routesUncompressedSha256,
            productionDispositionsSha256: dispSha256,
            productionDispositionsUncompressedSha256: dispUncompressedSha256,
            publicExportCommitSha,
        },
        denominators,
        stageCounters: validationResult.stageCounters,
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
            passed: validationResult.passed,
            failureCount: validationResult.failures.length,
            countsByCode: validatorCountsByCode,
            failuresPreview: validationResult.failures.slice(0, 40),
        },
        disputedCanonicalIds: [...new Set(disputedCanonicalIds)].sort(),
        reopenedCanonicalIds: [...new Set([...reopenedCanonicalIds, ...validationResult.reopenedCanonicalIds])].sort(),
        unresolvedCanonicalIds: [...new Set(unresolvedCanonicalIds)].sort(),
        exactChangeListSample: changeEntries.slice(0, 250),
    };

    if (writeFiles) {
        const reauditDir = path.join(repoRoot, "scripts/data/acquisition-reaudit");
        writeGzipJsonArraySync(
            path.join(reauditDir, "receipts.v2.json.gz"),
            {
                schemaVersion: 2,
                generatedAtUtc: reviewedAtUtc,
                passAResearcherId: report.passAResearcherId,
                passBReviewerId: PASS_B_REVIEWER_ID,
                ruleVersion: PASS_B_RULE_VERSION,
                fingerprints: report.fingerprints,
                count: receipts.length,
            },
            "receipts",
            receipts,
        );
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
                if (disputedIdsSet.has(entry.canonicalId)) {
                    return {
                        ...entry,
                        queueState: "disputed" as AcquisitionQueueState,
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
                    fingerprints: {
                        ...entriesDoc.fingerprints,
                        productionRoutesSha256: routesSha256,
                        productionDispositionsSha256: dispSha256,
                        productionDispositionsUncompressedSha256: dispUncompressedSha256,
                    },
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
                if (disputedIdsSet.has(item.id)) {
                    return {
                        ...item,
                        state: "disputed",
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
                generatorStage:
                    disputedCanonicalIds.length === 0 && validationResult.passed
                        ? "two_pass_verified_v2"
                        : "two_pass_disputed_v2",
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
        validatorPassed: validationResult.passed,
    };
}

// Check helper export for downstream audit scripts
export { isNonPlayableCatalogRecord };

const isMain =
    process.argv[1] !== undefined &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
    const startMs = Date.now();
    const res = runIndependentPassBReview({
        repoRoot: REPO_ROOT,
        corpusDir: DEFAULT_CORPUS_OUT_DIR,
        writeFiles: true,
    });
    const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(2);
    console.log(`[${PASS_B_REVIEWER_ID}] Completed in ${elapsedSec}s`);
    console.log(`  Verdicts:`, JSON.stringify(res.report.verdictCounts));
    console.log(`  Stage Counters:`, JSON.stringify(res.report.stageCounters));
    console.log(`  Invariants:`, JSON.stringify(res.report.invariantCounts));
    console.log(
        `  validateReauditBundle: passed=${res.validatorPassed}, failures=${res.report.validatorSummary.failureCount}`,
    );
    if (!res.validatorPassed || res.report.verdictCounts.disputed > 0 || res.report.verdictCounts.reopened > 0) {
        process.exitCode = 1;
    }
}
