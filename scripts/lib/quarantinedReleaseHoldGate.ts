import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import { isRecordGoalEligible } from "../../src/domain/catalog/acquisitionEligibility";
import { getArcanesForWeapon } from "../../src/domain/catalog/arcaneCatalog";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { filterBuilderExpertVariants, getModsForWeapon, getStancesForWeapon } from "../../src/domain/catalog/modCatalog";
import {
    isDeclaredQuarantinedHoldPath,
    resolveVerifiedTradability,
    UNSUBSTANTIATED_NON_PLAYABLE_HOLDS,
} from "../../src/domain/catalog/unreleasedCatalogRecords";
import { getWeaponCatalog } from "../../src/domain/catalog/weaponCatalog";
import type { CodexIndexEntry } from "../../src/domain/codex/codexTypes";
import { acquisitionBucketPath } from "../../src/domain/items/acquisitionRouteBuckets";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import { getCatalogSearchEntries, type SearchEntityResult } from "../../src/domain/search/globalSearch";
import {
    ACQUISITION_FINGERPRINT_DIR,
    parseAcquisitionManifest,
    readVerifiedAcquisitionAsset,
    type AcquisitionAssetDescriptor,
} from "../build/acquisitionPublicAssets";
import type { ReauditReportV2 } from "../runIndependentPassBReview";
import { sha256SourceText } from "./sourceTextHash";
import {
    computeReauditReceiptSha256,
    IsoUtcTimestampSchema,
    ProviderEvidenceRecordSchema,
    ReauditReceiptRecordSchema,
    ReleaseStatusSchema,
    Sha256HexSchema,
    type ProviderEvidenceRecord,
    type ReauditReceiptRecord,
} from "./acquisitionReauditSchema";
import { evidenceNamesExactEntity, type ReauditValidationFailure } from "./validateReauditReceipts";

export interface HoldSurfaceIndex {
    routedIds: ReadonlySet<string>;
    recipeIds: ReadonlySet<string>;
    /** Blocking dispositions, excluding the exact read-only legacy archives. */
    disposedIds: ReadonlySet<string>;
    playableIds: ReadonlySet<string>;
    goalIds: ReadonlySet<string>;
    marketIds: ReadonlySet<string>;
    optimizerIds: ReadonlySet<string>;
    recipesSha256: string | null;
}

export interface PassBAcceptanceResult {
    acceptedStrict: boolean;
    acceptedWithQuarantinedHolds: boolean;
    accepted: boolean;
    blockingReasons: string[];
}

type Aliases = Readonly<Record<string, string | { canonicalId: string }>>;
const CANONICAL_INVENTORY = "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz";
const PASS_A_FINDINGS = "scripts/data/acquisition-reaudit/pass-a-findings.v2.json.gz";
const CORPUS_LOCK = "scripts/data/acquisition-verification-corpus-lock.v1.json";
const ROUTES = "public/data/acquisition-routes.v2.auto.json.gz";
const DISPOSITIONS = "public/data/acquisition-dispositions.v1.auto.json.gz";
const RECEIPTS = "scripts/data/acquisition-reaudit/receipts.v2.json.gz";
const REPORT = "scripts/data/acquisition-reaudit/reaudit-report.v2.json";
const FAILURE_PREVIEW_LIMIT = 40;

function sha256(bytes: Buffer): string {
    return createHash("sha256").update(bytes).digest("hex");
}

function readGzipJson<T>(file: string): T {
    return JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as T;
}

function readOptionalGzipJson<T>(root: string, relative: string): T | undefined {
    const file = path.join(root, relative);
    return existsSync(file) ? readGzipJson<T>(file) : undefined;
}

function aliasAt(aliases: Aliases, id: string): Aliases[string] | undefined {
    return Object.hasOwn(aliases, id) ? aliases[id] : undefined;
}

function resolveHoldLookupPath(rawId: string, aliases: Aliases | undefined, unwrapStoreItems: boolean): string {
    let id = rawId.trim();
    let seen: Set<string> | undefined;
    while (true) {
        const gamePath = id.replace(/^(?:(?:items|mods|arcanes):|[a-z]+:(?=\/Lotus\/))/i, "");
        // An alias can point to a hold, but cannot erase an exact held identity.
        if (isDeclaredQuarantinedHoldPath(gamePath)) return gamePath;
        const lookup = unwrapStoreItems ? gamePath.replace(/^\/Lotus\/StoreItems\//, "/Lotus/") : gamePath;
        if (!aliases || (lookup !== gamePath && isDeclaredQuarantinedHoldPath(lookup))) return lookup;
        const target = aliasAt(aliases, id) ?? (gamePath !== id ? aliasAt(aliases, gamePath) : undefined)
            ?? (lookup !== gamePath ? aliasAt(aliases, lookup) : undefined)
            ?? (lookup.startsWith("/Lotus/") ? aliasAt(aliases, `items:${lookup}`)
                ?? aliasAt(aliases, `mods:${lookup}`) ?? aliasAt(aliases, `arcanes:${lookup}`) : undefined);
        if (!target) return lookup;
        const nextId = (typeof target === "string" ? target : target.canonicalId).trim();
        if (nextId === id) return lookup;
        seen ??= new Set();
        seen.add(id);
        if (seen.has(nextId)) throw new Error(`Cyclic canonical alias for ${rawId}: ${nextId}.`);
        id = nextId;
    }
}

export function canonicalizeHoldLookupId(rawId: string, aliases?: Aliases): string {
    return resolveHoldLookupPath(rawId, aliases, true);
}

export function isDeclaredQuarantinedReleaseHold(id: string, aliases?: Aliases): boolean {
    // The canonical research scope may contain a separately identified StoreItems
    // record. Only a recorded alias, not the runtime surface heuristic, joins it.
    return isDeclaredQuarantinedHoldPath(resolveHoldLookupPath(id, aliases, false));
}

function inspectAcquisitionBuckets(repoRoot: string, addRoutes: (routes: readonly AcquisitionRoute[]) => void): void {
    const publicDir = path.join(repoRoot, "public");
    const bucketsDir = path.join(publicDir, path.dirname(acquisitionBucketPath(0)));
    const manifestPath = path.join(repoRoot, "src/data/_generated/acquisition-asset-manifest.v1.auto.json");
    const hasPublishedBuckets = existsSync(path.join(publicDir, ACQUISITION_FINGERPRINT_DIR, "buckets"));
    let publishedBuckets: Record<string, AcquisitionAssetDescriptor> | undefined;
    if (existsSync(manifestPath)) {
        const manifestBytes = readFileSync(manifestPath);
        const header = JSON.parse(manifestBytes.toString("utf8")) as {
            schemaVersion?: unknown; manifestVersion?: unknown; assets?: { buckets?: unknown };
        };
        // A scoped input can provide hash hints without a publication ledger.
        if (hasPublishedBuckets || header.schemaVersion !== undefined || header.manifestVersion !== undefined || header.assets?.buckets !== undefined) {
            publishedBuckets = parseAcquisitionManifest(manifestBytes).manifest.assets.buckets;
        }
    } else if (hasPublishedBuckets) {
        throw new Error("Fingerprinted acquisition buckets have no publication manifest.");
    }

    const files = existsSync(bucketsDir) ? readdirSync(bucketsDir).filter(file => file.endsWith(".json.gz")) : [];
    if (publishedBuckets && files.length !== Object.keys(publishedBuckets).length) {
        throw new Error("The published acquisition manifest and audited bucket directory list different numbers of buckets.");
    }
    for (const file of files) {
        const audited = readFileSync(path.join(bucketsDir, file));
        const key = file.slice(0, -".json.gz".length);
        const asset = publishedBuckets?.[key];
        if (publishedBuckets && (!asset || path.basename(acquisitionBucketPath(Number(key))) !== file)) {
            throw new Error(`The publication manifest does not declare audited acquisition bucket ${file}.`);
        }
        if (asset && !readVerifiedAcquisitionAsset(publicDir, asset).equals(audited)) {
            throw new Error(`Published acquisition bucket ${asset.path} does not match its audited source ${file}.`);
        }
        const decoded = gunzipSync(audited);
        if (asset && sha256(decoded) !== asset.uncompressedSha256) {
            throw new Error(`Published acquisition bucket ${asset.path} has an invalid decoded SHA-256.`);
        }
        const bucket = JSON.parse(decoded.toString("utf8")) as { schemaVersion: number; bucket: number; routes: AcquisitionRoute[] };
        if (asset && (bucket.schemaVersion !== 1 || bucket.bucket !== Number(key) || !Array.isArray(bucket.routes))) {
            throw new Error(`Published acquisition bucket ${asset.path} has an invalid envelope.`);
        }
        addRoutes(bucket.routes);
    }
}

export function buildCanonicalHoldSurfaceIndex(options: {
    repoRoot: string;
    aliases?: Aliases;
    routes?: readonly AcquisitionRoute[];
    recipesByOutput?: Readonly<Record<string, readonly RequirementRecipe[]>>;
    dispositionsById?: Readonly<Record<string, unknown>>;
    consumerMembership?: { playable: ReadonlySet<string>; goals: ReadonlySet<string>; optimizer: ReadonlySet<string> };
}): HoldSurfaceIndex {
    const { repoRoot, consumerMembership } = options;
    const aliases = options.aliases ?? readOptionalGzipJson<{ aliases: Aliases }>(repoRoot, CANONICAL_INVENTORY)?.aliases;
    const routedIds = new Set<string>();
    const recipeIds = new Set<string>();
    const disposedIds = new Set<string>();
    const playableIds = new Set<string>();
    const goalIds = new Set<string>();
    const marketIds = new Set<string>();
    const optimizerIds = new Set<string>();
    const add = (set: Set<string>, id: string) => set.add(canonicalizeHoldLookupId(id, aliases));

    const addRoutes = (routes: readonly AcquisitionRoute[]) => {
        for (const route of routes) {
            add(routedIds, route.rewardItemId);
            for (const { itemId } of route.inputs) add(routedIds, itemId);
            for (const { currencyId } of route.costs) if (currencyId) add(routedIds, currencyId);
            for (const prerequisite of route.prerequisites) {
                if (prerequisite.kind === "item-balance") add(routedIds, prerequisite.id);
            }
            if (route.tradeEligibility === "tradable" || route.tradeEligibility === "part-or-bp-only") {
                add(marketIds, route.rewardItemId);
            }
        }
    };
    const routes = options.routes ?? readOptionalGzipJson<{ acquisitionRoutes: AcquisitionRoute[] }>(repoRoot, ROUTES)?.acquisitionRoutes;
    if (routes) addRoutes(routes);
    inspectAcquisitionBuckets(repoRoot, addRoutes);

    const recipesFile = path.join(repoRoot, "src/data/_generated/farming-crafting-recipes.v1.auto.json");
    const recipesBytes = existsSync(recipesFile) ? readFileSync(recipesFile) : null;
    const recipesByOutput = options.recipesByOutput ?? (recipesBytes
        ? JSON.parse(recipesBytes.toString("utf8")) as Record<string, RequirementRecipe[]>
        : {});
    for (const [outputId, recipes] of Object.entries(recipesByOutput)) {
        if (recipes.length > 0) add(recipeIds, outputId);
        for (const recipe of recipes) {
            add(recipeIds, recipe.outputItemId);
            for (const { itemId } of recipe.blueprints) add(recipeIds, itemId);
            for (const { itemId } of recipe.ingredients) add(recipeIds, itemId);
        }
    }

    const dispositions = options.dispositionsById
        ?? readOptionalGzipJson<{ byCatalogId: Record<string, unknown> }>(repoRoot, DISPOSITIONS)?.byCatalogId ?? {};
    for (const [id, disposition] of Object.entries(dispositions)) {
        const canonical = canonicalizeHoldLookupId(id, aliases);
        const status = (disposition as { status?: unknown } | null)?.status;
        if (status !== "unreleased" || !UNSUBSTANTIATED_NON_PLAYABLE_HOLDS.has(canonical)) disposedIds.add(canonical);
        if (status === "trade-only") marketIds.add(canonical);
    }

    const addSearchEntries = (entries: readonly SearchEntityResult[]) => {
        for (const { id, kind } of entries) {
            add(playableIds, id.startsWith("/Lotus/") ? `${kind === "item" ? "items" : "mods"}:${id}` : id);
        }
    };
    addSearchEntries(getCatalogSearchEntries());
    const searchIndex = readOptionalGzipJson<SearchEntityResult[]>(repoRoot, "src/data/_generated/catalog-search-index.v1.auto.json.gz");
    if (searchIndex) addSearchEntries(searchIndex);
    const codexIndex = readOptionalGzipJson<{ entries: CodexIndexEntry[] }>(repoRoot, "public/data/codex-index.v1.auto.json.gz");
    for (const { cid, path: gamePath, goalEligible, ownMode } of codexIndex?.entries ?? []) {
        add(playableIds, cid);
        if (gamePath) add(playableIds, gamePath);
        if (goalEligible && ownMode !== "cosmetic_untracked") {
            add(goalIds, cid);
            if (gamePath) add(goalIds, gamePath);
        }
    }
    const generatedDir = path.join(repoRoot, "src/data/_generated");
    const challengesPath = path.join(generatedDir, "challenges-lean.auto.json");
    if (existsSync(challengesPath)) {
        const challenges = JSON.parse(readFileSync(challengesPath, "utf8")) as Record<string, { uniqueName: string; hidden?: boolean }>;
        for (const [key, { uniqueName, hidden }] of Object.entries(challenges)) {
            if (hidden) continue;
            add(playableIds, key.startsWith("/") ? `challenge:${key}` : key);
            if (uniqueName) add(playableIds, uniqueName.startsWith("/") ? `challenge:${uniqueName}` : uniqueName);
        }
    }
    const scanPath = path.join(generatedDir, "codex-scan-identities.auto.json");
    if (existsSync(scanPath)) {
        const scans = JSON.parse(readFileSync(scanPath, "utf8")) as Record<string, { target?: string }>;
        for (const [id, { target }] of Object.entries(scans)) {
            add(playableIds, id.startsWith("/") ? `scan:${id}` : id);
            if (target) add(playableIds, target.startsWith("/") ? `scan:${target}` : target);
        }
    }

    if (consumerMembership) {
        for (const id of consumerMembership.playable) add(playableIds, id);
        for (const id of consumerMembership.goals) add(goalIds, id);
        for (const id of consumerMembership.optimizer) add(optimizerIds, id);
    } else {
        for (const weapon of getWeaponCatalog()) {
            add(optimizerIds, weapon.uniqueName);
            if (weapon.sourceUniqueName) add(optimizerIds, weapon.sourceUniqueName);
            for (const mod of filterBuilderExpertVariants(getModsForWeapon(weapon))) add(optimizerIds, mod.path);
            for (const stance of filterBuilderExpertVariants(getStancesForWeapon(weapon))) add(optimizerIds, stance.path);
            for (const arcane of getArcanesForWeapon(weapon)) add(optimizerIds, arcane.uniqueName);
        }
    }
    for (const { id, isDisplayable, raw } of Object.values(FULL_CATALOG.recordsById)) {
        if (!isDisplayable || !isRecordGoalEligible(id)) continue;
        if (!consumerMembership) add(goalIds, id);
        const metadata = raw as {
            tradable?: boolean;
            rawWfcd?: { tradable?: boolean };
            rawLotus?: { tradable?: boolean; data?: { tradable?: boolean } };
        } | null;
        const tradable = metadata?.rawWfcd?.tradable ?? metadata?.rawLotus?.tradable ?? metadata?.tradable
            ?? metadata?.rawLotus?.data?.tradable;
        if (resolveVerifiedTradability(id, tradable === true)) add(marketIds, id);
    }
    return {
        routedIds, recipeIds, disposedIds, playableIds, goalIds, marketIds, optimizerIds,
        recipesSha256: recipesBytes ? sha256(recipesBytes) : null,
    };
}

const INVARIANT_COUNTS = [
    "unresolvedDispositionsCount",
    "bannedStatsOrOverviewSupportCitationsCount",
    "unreleasedLeakedToPlayableCodexCount",
    "unreleasedLeakedToActiveRoutesCount",
    "threeSourceSelfSignerCount",
    "exactIdentityMismatchCount",
] as const satisfies readonly (keyof ReauditReportV2["invariantCounts"])[];

interface AcceptanceInput {
    report: ReauditReportV2;
    receipts: readonly ReauditReceiptRecord[];
    /** Canonical inventory aliases, never receipt-supplied labels or aliases. */
    aliases?: Aliases;
    validationFailures: readonly ReauditValidationFailure[];
    surfaceIndex: HoldSurfaceIndex;
    allowQuarantinedHolds: boolean;
}

function isPinnedHistoricalSource(record: ProviderEvidenceRecord): boolean {
    if (!record.contentSha256 || (record.httpStatus !== undefined && (record.httpStatus < 200 || record.httpStatus >= 400))) {
        return false;
    }
    const url = new URL(record.permanentUrl);
    switch (record.provider) {
        case "warframe_wiki":
        case "fandom_wiki": {
            const wiki = record.provider === "warframe_wiki";
            const origin = wiki ? "https://wiki.warframe.com" : "https://warframe.fandom.com";
            const revision = url.searchParams.get("oldid");
            return url.origin === origin && url.pathname.startsWith(wiki ? "/w/" : "/wiki/")
                && /^[1-9]\d*$/.test(revision ?? "") && record.revision === `revid:${revision}`;
        }
        case "de_official":
        case "de_patch_notes":
            return url.origin === "https://www.warframe.com" && url.pathname.startsWith(
                record.provider === "de_official" ? "/en/news/" : "/en/patch-notes/",
            );
        default:
            return false;
    }
}

export function isPinnedExactHoldHistory(
    record: ProviderEvidenceRecord,
    { canonicalId, displayName }: Pick<ReauditReceiptRecord, "canonicalId" | "displayName">,
): boolean {
    return record.evidenceRole === "historical_only" && record.exactEntityMatched && record.matchedEntityName === displayName
        && isPinnedHistoricalSource(record) && evidenceNamesExactEntity(record, { canonicalId, displayName, aliases: [] });
}

function hasOnlyPinnedHistoricalDistribution(receipt: ReauditReceiptRecord): boolean {
    const { corroboratedByItemMention, evidenceIds } = receipt.passA.firstDistribution;
    if (!corroboratedByItemMention) return false;
    const pending = new Set(evidenceIds);
    if (pending.size !== evidenceIds.length) return false;
    for (const record of receipt.providerChecks) {
        if (!evidenceIds.includes(record.evidenceId)) continue;
        if (!pending.delete(record.evidenceId) || !isPinnedExactHoldHistory(record, receipt)) return false;
    }
    return pending.size === 0;
}

function evaluateAcceptance(input: AcceptanceInput, completeFailures: boolean): PassBAcceptanceResult {
    const { report, receipts, aliases, validationFailures, surfaceIndex } = input;
    const isLegacyHold = (id: string) => UNSUBSTANTIATED_NON_PLAYABLE_HOLDS.has(resolveHoldLookupPath(id, aliases, false));
    const blockingReasons: string[] = [];
    const unresolved = new Set(report.unresolvedCanonicalIds);
    const reopened = new Set(report.reopenedCanonicalIds);
    const hasHolds = unresolved.size > 0;
    if (report.disputedCanonicalIds.length || report.verdictCounts.disputed !== 0) blockingReasons.push("Pass B has disputed receipts.");
    for (const key of INVARIANT_COUNTS) {
        if (report.invariantCounts[key] !== 0) blockingReasons.push(`${key} must be zero (found ${report.invariantCounts[key]}).`);
    }
    if (unresolved.size !== report.unresolvedCanonicalIds.length || reopened.size !== report.reopenedCanonicalIds.length
        || reopened.size !== unresolved.size || report.verdictCounts.reopened !== reopened.size
        || report.reopenedCanonicalIds.some(id => !unresolved.has(id))) {
        blockingReasons.push("Reopened and unresolved Pass B identities must be the same exact, duplicate-free set.");
    }
    let legacyHolds = 0;
    for (const id of unresolved) {
        if (!isDeclaredQuarantinedReleaseHold(id, aliases)) blockingReasons.push(`Undeclared release hold: ${id}.`);
        else if (isLegacyHold(id)) legacyHolds++;
    }

    const ids = new Set<string>();
    let confirmed = 0;
    for (const receipt of receipts) {
        const parsed = ReauditReceiptRecordSchema.safeParse(receipt);
        if (!parsed.success) {
            const issue = parsed.error.issues[0];
            blockingReasons.push(`Invalid Pass B receipt for ${receipt?.canonicalId ?? "unknown identity"}: ${issue?.path.join(".")} ${issue?.message}.`);
            continue;
        }
        const { canonicalId, passA, passB } = receipt;
        if (ids.has(canonicalId)) blockingReasons.push(`Duplicate Pass B receipt: ${canonicalId}.`);
        ids.add(canonicalId);
        if (computeReauditReceiptSha256(receipt) !== passB.receiptSha256) blockingReasons.push(`Pass B receipt digest mismatch: ${canonicalId}.`);
        if (passA.exactEntity.canonicalId !== canonicalId || receipt.ruleVersion !== report.ruleVersion
            || receipt.inputFingerprintSha256 !== report.fingerprints.inputFingerprintSha256
            || !passA.blindToProduction || passA.researcherId !== report.passAResearcherId
            || passB.reviewerId !== report.passBReviewerId || !passB.distinctFromResearcher
            || passA.researcherId === passB.reviewerId || /threesourceledgerengine/i.test(passA.researcherId + passB.reviewerId)) {
            blockingReasons.push(`Pass B receipt identity, input fingerprint, or signer mismatch: ${canonicalId}.`);
        }
        if (receipt.providerChecks.some(check => check.evidenceRole === "access_failed")) {
            blockingReasons.push(`A required provider could not be checked for ${canonicalId}.`);
        }
        const declaredHold = isDeclaredQuarantinedReleaseHold(canonicalId, aliases);
        if (declaredHold && (!unresolved.has(canonicalId) || !reopened.has(canonicalId))) {
            blockingReasons.push(`Declared release hold is not reopened: ${canonicalId}. Reconcile the exact receipt with runtime hold policy.`);
        }
        if (declaredHold || unresolved.has(canonicalId)) {
            if (passA.releaseStatus !== "unresolved_release" || passB.verdict !== "reopened" || receipt.claims.length
                || receipt.verifiedTradable !== false) {
                blockingReasons.push(`Release hold must be reopened, untradable, and without acquisition claims: ${canonicalId}.`);
            }
            if (passA.firstDistribution.evidenceIds.length && !hasOnlyPinnedHistoricalDistribution(receipt)) {
                blockingReasons.push(`Release hold can retain only pinned historical distribution evidence for its exact identity: ${canonicalId}.`);
            }
        } else if (passB.verdict !== "confirmed" || passA.releaseStatus === "unresolved_release") {
            blockingReasons.push(`Non-hold receipt is not confirmed with a resolved release status: ${canonicalId}.`);
        }
        if (!declaredHold && passB.verdict === "confirmed") confirmed++;
    }
    if (confirmed !== report.verdictCounts.confirmed || report.unresolvedCanonicalIds.some(id => !ids.has(id))) {
        blockingReasons.push("Receipt verdicts or identities do not match the Pass B report.");
    }

    const surfaces = ["routedIds", "recipeIds", "disposedIds", "playableIds", "goalIds", "marketIds", "optimizerIds"] as const;
    for (const surface of surfaces) {
        for (const id of surfaceIndex[surface]) {
            if (isDeclaredQuarantinedReleaseHold(canonicalizeHoldLookupId(id, aliases))) {
                blockingReasons.push(`Quarantined release hold in ${surface}: ${id}.`);
            }
        }
    }

    const { passed, failureCount, countsByCode } = report.validatorSummary;
    const counts = Object.values(countsByCode);
    if (counts.some(count => !Number.isSafeInteger(count) || count < 0)
        || counts.reduce((sum, count) => sum + count, 0) !== failureCount
        || passed !== (failureCount === 0) || failureCount !== unresolved.size * 2 + legacyHolds
        || (countsByCode.pass_b_not_confirmed ?? 0) !== unresolved.size
        || (countsByCode.missing_affirmative_release_evidence ?? 0) !== unresolved.size + legacyHolds
        || (completeFailures && validationFailures.length !== failureCount)) {
        blockingReasons.push("Pass B validation failure counts do not match the declared release holds.");
    }
    const failuresByHold = new Map<string, { reopened: number; releaseGap: number; legacyGap: number }>();
    for (const failure of validationFailures) {
        const { canonicalId, claimId, code, message } = failure;
        const text = message.toLowerCase();
        const legacyGap = text.includes("does not substantiate the exact non-playable record");
        if (!canonicalId || !unresolved.has(canonicalId) || claimId !== null
            || (code !== "missing_affirmative_release_evidence" && code !== "pass_b_not_confirmed")
            || text.includes("dropped from research scope")
            || (legacyGap && (code !== "missing_affirmative_release_evidence" || !isLegacyHold(canonicalId)))) {
            blockingReasons.push(`Unexpected Pass B validation failure (${code}, ${canonicalId ?? "bundle"}): ${message}`);
            continue;
        }
        let tally = failuresByHold.get(canonicalId);
        if (!tally) failuresByHold.set(canonicalId, tally = { reopened: 0, releaseGap: 0, legacyGap: 0 });
        if (code === "pass_b_not_confirmed") tally.reopened++;
        else {
            tally.releaseGap++;
            if (legacyGap) tally.legacyGap++;
        }
    }
    for (const id of unresolved) {
        const tally = failuresByHold.get(id);
        const expectedLegacyGap = Number(isLegacyHold(id));
        const matches = completeFailures
            ? tally?.reopened === 1 && tally.releaseGap === 1 + expectedLegacyGap && tally.legacyGap <= expectedLegacyGap
            : !tally || (tally.reopened <= 1 && tally.releaseGap <= 1 + expectedLegacyGap && tally.legacyGap <= expectedLegacyGap);
        if (!matches) blockingReasons.push(`Validation failures do not identify the exact release gap for ${id}.`);
    }

    const acceptedStrict = blockingReasons.length === 0 && !hasHolds;
    const acceptedWithQuarantinedHolds = blockingReasons.length === 0 && hasHolds && input.allowQuarantinedHolds;
    if (hasHolds && !input.allowQuarantinedHolds) blockingReasons.push("Pass B has unresolved release holds; explicit quarantine acceptance is required.");
    return { acceptedStrict, acceptedWithQuarantinedHolds, accepted: acceptedStrict || acceptedWithQuarantinedHolds, blockingReasons };
}

export function evaluatePassBAcceptance(input: AcceptanceInput): PassBAcceptanceResult {
    return evaluateAcceptance(input, true);
}

const idSchema = z.string().min(1);
const countSchema = z.number().int().nonnegative();
const validationFailureSchema = z.object({
    code: idSchema,
    canonicalId: idSchema.nullable(),
    claimId: idSchema.nullable(),
    evidenceId: idSchema.nullable().optional(),
    message: idSchema,
}).strict();
const publishedHeaderSchema = z.object({
    schemaVersion: z.literal(2),
    generatedAtUtc: IsoUtcTimestampSchema,
    passAResearcherId: idSchema,
    passBReviewerId: idSchema,
    ruleVersion: idSchema,
    fingerprints: z.object({
        inputFingerprintSha256: Sha256HexSchema,
        canonicalInventorySha256: Sha256HexSchema,
        passAFindingsSha256: Sha256HexSchema,
        corpusLockSha256: Sha256HexSchema,
        corpusMerkleSha256: Sha256HexSchema,
        productionRoutesSha256: Sha256HexSchema,
        productionRoutesUncompressedSha256: Sha256HexSchema,
        productionDispositionsSha256: Sha256HexSchema,
        productionDispositionsUncompressedSha256: Sha256HexSchema,
    }).passthrough(),
});
const publishedReportSchema = publishedHeaderSchema.extend({
    priorAuditInvalidated: z.literal(true),
    receiptsSha256: Sha256HexSchema,
    denominators: z.object({ canonicalEntities: countSchema }),
    verdictCounts: z.object({ confirmed: countSchema, disputed: countSchema, reopened: countSchema }),
    invariantCounts: z.object(Object.fromEntries(INVARIANT_COUNTS.map(key => [key, countSchema]))).strict(),
    validatorSummary: z.object({
        passed: z.boolean(),
        failureCount: countSchema,
        countsByCode: z.record(z.string(), countSchema),
        failuresPreview: z.array(validationFailureSchema),
    }),
    disputedCanonicalIds: z.array(idSchema),
    reopenedCanonicalIds: z.array(idSchema),
    unresolvedCanonicalIds: z.array(idSchema),
});
const publishedReceiptsSchema = publishedHeaderSchema.extend({
    count: countSchema,
    auditedScopeExclusions: z.array(z.object({
        canonicalId: idSchema,
        releaseStatus: ReleaseStatusSchema,
        providerCheck: ProviderEvidenceRecordSchema,
    }).strict()),
    validationFailures: z.array(validationFailureSchema).optional(),
    receipts: z.unknown(), // Check individual receipts without copying the full array.
});

type PublishedViolation = { code: string; entityId: string; message: string };

export function verifyPublishedPassBArtifacts(options: {
    repoRoot: string;
    expectedCanonicalIds: readonly string[];
    expectedExcludedInternalIds?: readonly string[];
    surfaceIndex: HoldSurfaceIndex;
    allowQuarantinedHolds: boolean;
    expectedCorpusMerkleSha256?: string;
    expectedRuleVersion?: string;
}): PublishedViolation[] {
    const { repoRoot } = options;
    const violations: PublishedViolation[] = [];
    const fail = (code: string, entityId: string, message: string) => violations.push({ code, entityId, message });
    const reportPath = path.join(repoRoot, REPORT);
    const receiptsPath = path.join(repoRoot, RECEIPTS);
    if (!existsSync(reportPath)) fail("missing_reaudit_report_v2", REPORT, "The published Pass B report is missing.");
    if (!existsSync(receiptsPath)) fail("missing_reaudit_receipts_v2", RECEIPTS, "The published Pass B receipts are missing.");
    if (violations.length) return violations;

    let file = REPORT;
    try {
        const rawReport: unknown = JSON.parse(readFileSync(reportPath, "utf8"));
        const parsed = publishedReportSchema.safeParse(rawReport);
        if (!parsed.success) {
            fail("invalid_reaudit_artifact_v2", REPORT, `Invalid Pass B report: ${parsed.error.issues[0]?.path.join(".")}.`);
            return violations;
        }
        const report = rawReport as ReauditReportV2;
        const { fingerprints } = parsed.data;
        if ((options.expectedRuleVersion && report.ruleVersion !== options.expectedRuleVersion)
            || report.passAResearcherId === report.passBReviewerId
            || /threesourceledgerengine/i.test(report.passAResearcherId + report.passBReviewerId)) {
            fail("stale_reaudit_report_v2", REPORT, "The published Pass B report has a stale rule version or non-independent signers.");
        }
        let aliases: Aliases | undefined;
        for (const [relative, digest, rawDigest] of [
            [CANONICAL_INVENTORY, fingerprints.canonicalInventorySha256],
            [PASS_A_FINDINGS, fingerprints.passAFindingsSha256],
            [CORPUS_LOCK, fingerprints.corpusLockSha256],
            [ROUTES, fingerprints.productionRoutesSha256, fingerprints.productionRoutesUncompressedSha256],
            [DISPOSITIONS, fingerprints.productionDispositionsSha256, fingerprints.productionDispositionsUncompressedSha256],
        ] as const) {
            file = relative;
            const inputPath = path.join(repoRoot, relative);
            if (!existsSync(inputPath)) {
                fail("missing_reaudit_input_v2", relative, "A fingerprinted Pass B input is missing.");
                continue;
            }
            const bytes = readFileSync(inputPath);
            const actualDigest = relative === CORPUS_LOCK ? sha256SourceText(bytes) : sha256(bytes);
            if (actualDigest !== digest || (rawDigest && sha256(gunzipSync(bytes)) !== rawDigest)) {
                fail("stale_reaudit_input_v2", relative, "The published Pass B fingerprint does not match this input.");
            } else if (relative === CANONICAL_INVENTORY) {
                ({ aliases } = JSON.parse(gunzipSync(bytes).toString("utf8")) as { aliases: Aliases });
            } else if (relative === CORPUS_LOCK) {
                const lock = JSON.parse(bytes.toString("utf8")) as { merkleSha256: string };
                if (lock.merkleSha256 !== fingerprints.corpusMerkleSha256
                    || (options.expectedCorpusMerkleSha256 && options.expectedCorpusMerkleSha256 !== lock.merkleSha256)) {
                    fail("stale_reaudit_input_v2", relative, "The published Pass B corpus Merkle digest does not match the pinned corpus.");
                }
            }
        }
        if (violations.length) return violations;

        file = RECEIPTS;
        const compressed = readFileSync(receiptsPath);
        if (sha256(compressed) !== parsed.data.receiptsSha256) {
            fail("stale_reaudit_receipts_v2", RECEIPTS, "The compressed receipt SHA-256 does not match the published Pass B report.");
            return violations;
        }
        const parsedReceipts = publishedReceiptsSchema.safeParse(JSON.parse(gunzipSync(compressed).toString("utf8")));
        if (!parsedReceipts.success) {
            fail("invalid_reaudit_artifact_v2", RECEIPTS, `Invalid Pass B receipt header: ${parsedReceipts.error.issues[0]?.path.join(".")}.`);
            return violations;
        }
        const doc = parsedReceipts.data;
        if (doc.generatedAtUtc !== report.generatedAtUtc || doc.ruleVersion !== report.ruleVersion
            || doc.passAResearcherId !== report.passAResearcherId || doc.passBReviewerId !== report.passBReviewerId
            || Object.keys(doc.fingerprints).length !== Object.keys(fingerprints).length
            || Object.entries(fingerprints).some(([key, value]) => !Object.hasOwn(doc.fingerprints, key)
                || doc.fingerprints[key as keyof typeof fingerprints] !== value)) {
            fail("stale_reaudit_receipts_v2", RECEIPTS, "The receipt header does not match the published Pass B report.");
            return violations;
        }
        const remaining = new Set(options.expectedCanonicalIds);
        const auditedExclusions = new Set<string>();
        for (const { canonicalId, releaseStatus, providerCheck } of doc.auditedScopeExclusions) {
            if (auditedExclusions.has(canonicalId) || remaining.has(canonicalId) || isDeclaredQuarantinedReleaseHold(canonicalId, aliases)
                || releaseStatus === "unresolved_release" || releaseStatus.startsWith("released_")
                || providerCheck.evidenceRole === "access_failed" || !providerCheck.exactEntityMatched || !providerCheck.contentSha256) {
                fail("invalid_reaudit_scope_exclusion", canonicalId, "Invalid or duplicate published Pass B scope exclusion.");
            }
            auditedExclusions.add(canonicalId);
        }
        for (const id of options.expectedExcludedInternalIds ?? []) {
            if (!auditedExclusions.has(id)) fail("missing_reaudit_scope_exclusion", id, "The published Pass B receipts omit this required scope exclusion.");
        }
        if (!Array.isArray(doc.receipts) || doc.count !== doc.receipts.length || doc.count !== remaining.size
            || doc.count !== options.expectedCanonicalIds.length || doc.count !== report.denominators.canonicalEntities
            || doc.receipts.some(receipt => !remaining.delete(receipt?.canonicalId)) || remaining.size) {
            fail("reaudit_receipt_verdict_mismatch", RECEIPTS, "The receipt identities and count do not match the canonical inventory.");
            return violations;
        }
        const { failuresPreview, failureCount } = report.validatorSummary;
        const failures = doc.validationFailures;
        if (failuresPreview.length !== Math.min(FAILURE_PREVIEW_LIMIT, failureCount)
            || (failures && failuresPreview.some(({ code, canonicalId, claimId, evidenceId, message }, i) => {
                const row = failures[i];
                return !row || row.code !== code || row.canonicalId !== canonicalId || row.claimId !== claimId
                    || row.evidenceId !== evidenceId || row.message !== message;
            }))) {
            fail("invalid_reaudit_failure_ledger", REPORT, "The published validator preview does not match the receipt failure ledger.");
        }
        const input = {
            report,
            receipts: doc.receipts as ReauditReceiptRecord[],
            aliases,
            validationFailures: (failures ?? failuresPreview) as ReauditValidationFailure[],
            surfaceIndex: options.surfaceIndex,
            allowQuarantinedHolds: options.allowQuarantinedHolds,
        };
        // Older v2 receipts only persisted the preview. Their failure totals
        // must still be exactly explained by the receipt-derived hold set.
        const acceptance = failures ? evaluatePassBAcceptance(input) : evaluateAcceptance(input, false);
        for (const reason of acceptance.blockingReasons) fail("pass_b_acceptance_failed", REPORT, reason);
    } catch (error) {
        fail("invalid_reaudit_artifact_v2", file, `Unable to read or validate ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
    return violations;
}
