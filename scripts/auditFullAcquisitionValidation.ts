import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import type { NormalizedAcquisitionRouteDataset } from "../src/domain/items/normalizedFarmingData";
import { parseAcquisitionQuarantineLedger, type AcquisitionQuarantineLedger } from "../src/domain/items/acquisitionQuarantine";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { FULL_CATALOG } from "../src/domain/catalog/loadFullCatalog";
import { PRODUCTION_CRAFTING_RECIPES } from "../src/domain/items/productionFarmingRecipes";
import { getCatalogSearchEntries } from "../src/domain/search/globalSearch";
import { seedInventoryMeta, type InventoryMetaRecord } from "../src/domain/catalog/inventoryMetaLoader";
import inventoryMetaJson from "../src/data/_generated/inventory-item-meta.auto.json";
import { getAcquisitionByCatalogId } from "../src/catalog/items/itemAcquisition";
import { createCatalogSourceAccessEvaluator } from "../src/domain/logic/sharedRequirementCatalog";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../src/domain/items/internalFarmingRecord";
import { seedLoadedItemAcquisitionDispositions, type ItemAcquisitionDisposition } from "../src/domain/items/itemAcquisitionDispositions";

type CandidateSummary = {
    totalRoutes?: number;
    routeSnapshotSha256?: string;
    [key: string]: unknown;
};

type ObtainabilityAudit = {
    total: number;
    byStatus: Record<string, number>;
    rows: Array<{ id: string; name: string | null; status: string }>;
};

type RemainingDispositionEntry = {
    itemId?: unknown;
    name?: unknown;
    disposition?: unknown;
    reason?: unknown;
    evidenceUrl?: unknown;
    reviewedDate?: unknown;
};

type RemainingDispositionsLedger = {
    schemaVersion?: unknown;
    reviewedDate?: unknown;
    entries?: RemainingDispositionEntry[];
};

const RESOLVED_DISPOSITIONS: Readonly<Record<string, true>> = {
    "vaulted": true,
    "retired": true,
    "event-or-promo": true,
    "market-cosmetic": true,
    "achievement-title": true,
    "recent-update": true,
    "inherent": true,
    "auto-granted": true,
    "quest-one-time": true,
    "trade-only": true,
    "entitlement": true,
    "wrapper-redirect": true,
};
const VALID_EVIDENCE_URL_RE = /^https:\/\/(?:wiki\.warframe\.com\/w\/.+|warframe\.fandom\.com\/wiki\/.+|www\.warframe\.com\/.+)/;
const VALID_REVIEW_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FORBIDDEN_EVIDENCE_URL_RE =
    /(?:github\.com\/Appl3Tree\/Tenno-Hub|warplantool\.com|destructoid\.com|primagames\.com|shacknews\.com|gamesfuze\.com|gosunoob\.com|warframe\.today|orokinarchives\.com)/i;
const FORBIDDEN_PLACEHOLDER_TEXT_RE = /\b(?:Special Gameplay|Special Acquisition)\b/i;

const PRIMARY_SOURCES: Readonly<Record<string, true>> = {
    "official": true,
    "public-export": true,
    "warframe-wiki": true,
    "fandom-wiki": true,
};

const JUDGEMENT_POINTS_ITEM_ID = "items:/Lotus/Types/Items/MiscItems/KelaArenaToken";
const CITRINE_BP_ITEM_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint";
const BELRIC_CRYSTAL_ITEM_ID = "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal";
const RANIA_CRYSTAL_ITEM_ID = "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal";
const ROUTES_PATH = "public/data/acquisition-routes.v2.auto.json.gz";
const QUARANTINE_PATH = "scripts/data/acquisition-overhaul/quarantined-routes.v1.auto.json";
const CANDIDATE_PATH = "scripts/data/acquisition-overhaul/candidate-summary.v1.json";
const OBTAINABILITY_AUDIT_PATH = "src/data/_generated/farming-obtainability-audit.v1.auto.json";
const REMAINING_DISPOSITIONS_PATH = "scripts/data/acquisition-overhaul/remaining-item-dispositions.v1.json";

const routesGunzipped = gunzipSync(await readFile(ROUTES_PATH));
const actualRouteSnapshotSha256 = createHash("sha256").update(routesGunzipped).digest("hex");
const routesData = JSON.parse(routesGunzipped.toString("utf8")) as NormalizedAcquisitionRouteDataset;
const quarantine = parseAcquisitionQuarantineLedger(JSON.parse(await readFile(QUARANTINE_PATH, "utf8"))) as AcquisitionQuarantineLedger;
const candidate = JSON.parse(await readFile(CANDIDATE_PATH, "utf8")) as CandidateSummary;
const officialSnapshot = JSON.parse(gunzipSync(await readFile("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
    sha256: string;
    rows: Array<{ section: string; sourceId: string; label: string; chance: number; rotation?: string; stage?: string }>;
};
const exportSyndicates = JSON.parse(await readFile("external/warframe-public-export-plus/raw/ExportSyndicates.json", "utf8")) as Record<string, {
    favours?: Array<{ storeItem?: string }>;
}>;
const exportWeapons = JSON.parse(await readFile("external/warframe-public-export-plus/raw/ExportWeapons.json", "utf8")) as Record<string, {
    creditsCost?: number;
}>;
const exportRecipes = JSON.parse(await readFile("external/warframe-public-export-plus/raw/ExportRecipes.json", "utf8")) as Record<string, {
    excludeFromMarket?: boolean;
}>;
const syndicateFavoursSet = new Set(Object.values(exportSyndicates).flatMap((syn) => (syn.favours ?? [])
    .map((favour) => favour.storeItem)
    .filter((item): item is string => typeof item === "string")));
const officialRowBySourceAndLabel = new Set(officialSnapshot.rows.map((row) => `${row.sourceId}|${row.label}`));

const secondaryOnly = routesData.acquisitionRoutes.filter((route) => !route.evidence.some((evidence) => PRIMARY_SOURCES[evidence.source] === true));
const bareWikiUrls = routesData.acquisitionRoutes.filter((route) => route.evidence.some((evidence) =>
    evidence.sourceUrl === "https://wiki.warframe.com/" || evidence.sourceUrl === "https://wiki.warframe.com"));
const forbiddenEvidenceUrlRoutes: string[] = [];
const placeholderTextRoutes: string[] = [];
for (const route of routesData.acquisitionRoutes) {
    const allEvidence = [route.rewardAlias.evidence, ...route.evidence];
    for (const ev of allEvidence) {
        if (ev.sourceUrl && FORBIDDEN_EVIDENCE_URL_RE.test(ev.sourceUrl)) {
            forbiddenEvidenceUrlRoutes.push(`${route.id} (${route.rewardItemId}: ${ev.sourceUrl})`);
            break;
        }
    }
    const candidateTexts = [
        route.rewardAlias.value,
        route.rewardAlias.rationale,
        route.context.locationLabel,
        route.context.stageLabel,
        route.context.variant,
        route.context.availabilityWindow,
        ...allEvidence.flatMap((ev) => [ev.dataset, ev.field, ev.locator, ev.authorityLabel]),
    ];
    if (candidateTexts.some((text) => typeof text === "string" && FORBIDDEN_PLACEHOLDER_TEXT_RE.test(text))) {
        placeholderTextRoutes.push(`${route.id} (${route.rewardItemId})`);
    }
}
const genericExportOnlyRoutes = routesData.acquisitionRoutes.filter((route) => {
    const primary = route.evidence.filter((evidence) => PRIMARY_SOURCES[evidence.source] === true);
    return primary.length > 0 && primary.every((evidence) =>
        evidence.source === "public-export" && (evidence.field === "name" || evidence.field === "displayName" || evidence.confidence === "inferred"));
});
const invalidOfficialLineage = routesData.acquisitionRoutes.flatMap((route) => route.evidence
    .filter((evidence) => evidence.source === "official" && evidence.recordKey === officialSnapshot.sha256 && evidence.field?.includes("; table="))
    .filter((evidence) => {
        const match = evidence.field?.match(/^.+?\s+(data:[^\s:]+)(?:\s+rotation\s+\S+)?:\s+(.+?);\s+chance=/);
        return !match || !officialRowBySourceAndLabel.has(`${match[1]}|${match[2]}`);
    })
    .map(() => route.id));
const invalidExportLineage = routesData.acquisitionRoutes.flatMap((route) => route.evidence
    .filter((evidence) => evidence.source === "public-export" && (evidence.field?.startsWith("Exact mapped vendor favour")
        || evidence.field?.startsWith("Exact creditsCost=") || evidence.field?.startsWith("Exact source-asserted clan/foundry recipe")))
    .filter((evidence) => {
        const path = evidence.recordPath ?? "";
        if (evidence.dataset.includes("ExportSyndicates.json")) return !syndicateFavoursSet.has(path);
        if (evidence.dataset.includes("ExportWeapons.json")) return typeof exportWeapons[path]?.creditsCost !== "number";
        if (evidence.dataset.includes("ExportRecipes.json")) return exportRecipes[path]?.excludeFromMarket !== true;
        return true;
    })
    .map(() => route.id));

if (secondaryOnly.length > 0) {
    const samples = secondaryOnly.slice(0, 5).map((route) => `${route.id} (${route.sourceId})`).join(", ");
    throw new Error(`Unreviewed secondary-only routes remain: ${secondaryOnly.length}. ${samples}`);
}
if (bareWikiUrls.length > 0) {
    throw new Error(`Bare Warframe Wiki URLs remain on ${bareWikiUrls.length} routes.`);
}
if (forbiddenEvidenceUrlRoutes.length > 0) {
    throw new Error(`Forbidden mirror/blog/repository evidence URLs remain on ${forbiddenEvidenceUrlRoutes.length} routes: ${forbiddenEvidenceUrlRoutes.slice(0, 10).join(", ")}`);
}
if (placeholderTextRoutes.length > 0) {
    throw new Error(`Forbidden placeholder text ("Special Gameplay" / "Special Acquisition") remains on ${placeholderTextRoutes.length} routes: ${placeholderTextRoutes.slice(0, 10).join(", ")}`);
}

// Regression gate: Judgement Points (3 Sedna Rathuum arenas with non-consumed item-balance gates)
const jpRoutes = routesData.acquisitionRoutes.filter((route) => route.rewardItemId === JUDGEMENT_POINTS_ITEM_ID);
const expectedArenaGates: ReadonlyArray<{ sourceId: string; minBalance: number; earned: number }> = [
    { sourceId: "data:node/sedna/nakki", minBalance: 0, earned: 10 },
    { sourceId: "data:node/sedna/yam", minBalance: 10, earned: 15 },
    { sourceId: "data:node/sedna/vodyanoi", minBalance: 15, earned: 25 },
];
if (jpRoutes.length < 3) {
    throw new Error(`Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) expected >= 3 Sedna arena routes, found ${jpRoutes.length}.`);
}
for (const spec of expectedArenaGates) {
    const arenaRoute = jpRoutes.find((route) => route.sourceId === spec.sourceId);
    if (!arenaRoute) {
        throw new Error(`Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) missing Sedna arena route ${spec.sourceId}.`);
    }
    if (arenaRoute.inputs.length > 0 || arenaRoute.costs.length > 0
        || arenaRoute.inputDisposition !== "none" || arenaRoute.costsDisposition !== "none"
        || arenaRoute.quantityMin !== spec.earned || arenaRoute.quantityMax !== spec.earned) {
        throw new Error(`Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) invalid payout or charge semantics on ${spec.sourceId}.`);
    }
    const balanceGates = arenaRoute.prerequisites.filter((prereq) => prereq.kind === "item-balance");
    if (spec.minBalance === 0) {
        if (balanceGates.some((gate) => (gate.minimum ?? 0) > 0)) {
            throw new Error(`Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) starting arena ${spec.sourceId} must allow 0-balance entry.`);
        }
    } else if (balanceGates.length !== 1 || balanceGates[0]?.id !== JUDGEMENT_POINTS_ITEM_ID || balanceGates[0]?.minimum !== spec.minBalance) {
        throw new Error(`Judgement Points (${JUDGEMENT_POINTS_ITEM_ID}) arena ${spec.sourceId} missing non-consumed item-balance=${spec.minBalance} prerequisite.`);
    }
}

// Regression gate: Citrine Blueprint (Tyana Pass 0.0862 + disagreements AND Otak 500/500)
const citrineBpRoutes = routesData.acquisitionRoutes.filter((route) => route.rewardItemId === CITRINE_BP_ITEM_ID);
const citrineTyanaRoute = citrineBpRoutes.find((route) => route.sourceId === "data:node/mars/tyana-pass");
if (!citrineTyanaRoute || citrineTyanaRoute.chance.kind !== "known"
    || Math.abs(citrineTyanaRoute.chance.value - 0.0862) > 1e-6
    || !Array.isArray(citrineTyanaRoute.disagreements) || citrineTyanaRoute.disagreements.length === 0) {
    throw new Error(`Citrine Blueprint (${CITRINE_BP_ITEM_ID}) missing verified Tyana Pass Rotation C 0.0862 route with recorded source disagreements.`);
}
const citrineOtakRoute = citrineBpRoutes.find((route) => route.sourceId === "data:vendor/deimos/otak");
const citrineBelricCost = citrineOtakRoute?.costs.find((cost) => cost.currencyId === BELRIC_CRYSTAL_ITEM_ID)?.amount;
const citrineRaniaCost = citrineOtakRoute?.costs.find((cost) => cost.currencyId === RANIA_CRYSTAL_ITEM_ID)?.amount;
if (!citrineOtakRoute || citrineOtakRoute.costsDisposition !== "known" || citrineBelricCost !== 500 || citrineRaniaCost !== 500) {
    throw new Error(`Citrine Blueprint (${CITRINE_BP_ITEM_ID}) missing verified Otak exchange route with 500 Belric and 500 Rania Crystal Fragments.`);
}
if (invalidOfficialLineage.length > 0) {
    throw new Error(`Official evidence does not match the checked-in DE snapshot on ${invalidOfficialLineage.length} routes.`);
}
if (genericExportOnlyRoutes.length > 0) {
    throw new Error(`Generic inferred/name Public Export evidence is the sole primary proof on ${genericExportOnlyRoutes.length} routes.`);
}
if (invalidExportLineage.length > 0) {
    throw new Error(`Public Export evidence does not match source-specific export records on ${invalidExportLineage.length} routes.`);
}

const unknownAvailabilityByKind: Record<string, number> = {};
const classifiedByAvailability: Record<string, number> = {};
const classifiedUnknownByKind: Record<string, number> = {};
const gameplayByAvailability: Record<string, number> = {};
const cosmeticsByAvailability: Record<string, number> = {};
for (const route of routesData.acquisitionRoutes) {
    const classified = classifyRouteAvailability(route);
    classifiedByAvailability[classified] = (classifiedByAvailability[classified] ?? 0) + 1;
    if (classified === "unknown") classifiedUnknownByKind[route.sourceKind] = (classifiedUnknownByKind[route.sourceKind] ?? 0) + 1;
    if (route.availability === "unknown") unknownAvailabilityByKind[route.sourceKind] = (unknownAvailabilityByKind[route.sourceKind] ?? 0) + 1;
    const cosmetics = route.rewardItemId.startsWith("mods:")
        || /(?:Skin|Sigil|Syandana|Ephemera|Glyph|Decoration|Sumdali|Noggle|Armor)/i.test(route.rewardAlias.value);
    const bucket = cosmetics ? cosmeticsByAvailability : gameplayByAvailability;
    bucket[route.availability] = (bucket[route.availability] ?? 0) + 1;
}

const obtainabilityAudit = JSON.parse(await readFile(OBTAINABILITY_AUDIT_PATH, "utf8")) as ObtainabilityAudit;
const dispositionsLedger = JSON.parse(await readFile(REMAINING_DISPOSITIONS_PATH, "utf8")) as RemainingDispositionsLedger;
const unknownItems = obtainabilityAudit.rows.filter((row) => row.status === "unknown");
const unknownIds = new Set(unknownItems.map((row) => row.id));
const ledgerEntries = Array.isArray(dispositionsLedger.entries) ? dispositionsLedger.entries : [];

const seenDispositionIds = new Set<string>();
const duplicateDispositionIds: string[] = [];
const staleDispositionIds: string[] = [];
const invalidDispositionIds: string[] = [];
const verifiedUnprovenDispositionIds: string[] = [];
const validDispositionById = new Map<string, RemainingDispositionEntry>();
for (const entry of ledgerEntries) {
    const itemId = typeof entry.itemId === "string" ? entry.itemId : "";
    const disposition = typeof entry.disposition === "string" ? entry.disposition : "";
    const reason = typeof entry.reason === "string" ? entry.reason : "";
    const evidenceUrl = typeof entry.evidenceUrl === "string" ? entry.evidenceUrl : "";
    if (/^verified-unproven/i.test(disposition) || /verified-unproven/i.test(reason)) {
        verifiedUnprovenDispositionIds.push(itemId || "<missing-itemId>");
        continue;
    }
    const isValid = itemId.length > 0
        && typeof entry.name === "string" && entry.name.trim().length > 0
        && RESOLVED_DISPOSITIONS[disposition] === true
        && reason.trim().length > 0
        && !FORBIDDEN_PLACEHOLDER_TEXT_RE.test(reason)
        && VALID_EVIDENCE_URL_RE.test(evidenceUrl)
        && !FORBIDDEN_EVIDENCE_URL_RE.test(evidenceUrl)
        && typeof entry.reviewedDate === "string" && VALID_REVIEW_DATE_RE.test(entry.reviewedDate);
    if (!isValid) {
        invalidDispositionIds.push(itemId || "<missing-itemId>");
        continue;
    }
    if (seenDispositionIds.has(itemId)) {
        duplicateDispositionIds.push(itemId);
        continue;
    }
    seenDispositionIds.add(itemId);
    if (!unknownIds.has(itemId)) {
        staleDispositionIds.push(itemId);
        continue;
    }
    validDispositionById.set(itemId, entry);
}

const unreviewedUnknownIds = unknownItems
    .filter((row) => !validDispositionById.has(row.id))
    .map((row) => row.id);
const staleDispositionEntries = staleDispositionIds.length + duplicateDispositionIds.length;
const invalidDispositionEntries = invalidDispositionIds.length;
const missingIngredientCount = obtainabilityAudit.byStatus["missing-ingredient"] ?? 0;
const missingBlueprintCount = obtainabilityAudit.byStatus["missing-blueprint"] ?? 0;
const totalDisplayableItems = obtainabilityAudit.total;
const remainingUnknownWithExplicitDisposition = validDispositionById.size;
const supportedOrAccountedItems = totalDisplayableItems - unreviewedUnknownIds.length;

const primaryVerifiedPercent = routesData.acquisitionRoutes.length === 0
    ? 100
    : (routesData.acquisitionRoutes.length - secondaryOnly.length) / routesData.acquisitionRoutes.length * 100;
const summary = {
    totalRoutes: routesData.acquisitionRoutes.length,
    primaryVerifiedRoutes: routesData.acquisitionRoutes.length - secondaryOnly.length,
    primaryVerifiedPercent: Number(primaryVerifiedPercent.toFixed(1)),
    secondaryOnlyRoutes: secondaryOnly.length,
    bareWikiUrls: bareWikiUrls.length,
    forbiddenEvidenceUrlRoutes: forbiddenEvidenceUrlRoutes.length,
    placeholderTextRoutes: placeholderTextRoutes.length,
    verifiedUnprovenDispositions: verifiedUnprovenDispositionIds.length,
    invalidOfficialLineage: invalidOfficialLineage.length,
    genericExportOnlyRoutes: genericExportOnlyRoutes.length,
    invalidExportLineage: invalidExportLineage.length,
    quarantined: quarantine.totalQuarantined,
    quarantinedByReason: quarantine.countsByReason,
    classifiedByAvailability,
    classifiedUnknownByKind,
    unknownAvailabilityByKind,
    gameplayByAvailability,
    cosmeticsByAvailability,
    candidateSummaryRoutes: candidate.totalRoutes ?? null,
    candidateRouteSnapshotSha256: candidate.routeSnapshotSha256 ?? null,
    actualRouteSnapshotSha256,
    totalDisplayableItems,
    supportedOrAccountedItems,
    remainingUnknownWithExplicitDisposition,
    unreviewedUnknownItems: unreviewedUnknownIds.length,
    staleDispositionEntries,
    invalidDispositionEntries,
    missingIngredientCount,
    missingBlueprintCount,
};

console.log(JSON.stringify(summary, null, 2));

const candidateObt = (candidate as { plannerObtainability?: { byStatus?: Record<string, number> } }).plannerObtainability;
if (
    candidate.totalRoutes !== routesData.acquisitionRoutes.length
    || candidate.routeSnapshotSha256 !== actualRouteSnapshotSha256
    || JSON.stringify(candidateObt?.byStatus ?? null) !== JSON.stringify(obtainabilityAudit.byStatus)
) {
    throw new Error(
        `Stale candidate-summary.v1.json: summary has totalRoutes=${candidate.totalRoutes}, sha256=${candidate.routeSnapshotSha256}, `
        + `obtainability=${JSON.stringify(candidateObt?.byStatus)}; shipped has totalRoutes=${routesData.acquisitionRoutes.length}, `
        + `sha256=${actualRouteSnapshotSha256}, obtainability=${JSON.stringify(obtainabilityAudit.byStatus)}. `
        + `Run 'npm run audit:farming-obtainability && npx tsx scripts/auditAcquisitionOverhaul.ts --candidate' to synchronize.`,
    );
}
if (verifiedUnprovenDispositionIds.length > 0) {
    throw new Error(`Forbidden verified-unproven-* disposition entries remain (${verifiedUnprovenDispositionIds.length}): ${verifiedUnprovenDispositionIds.slice(0, 10).join(", ")}`);
}
if (unreviewedUnknownIds.length > 0) {
    throw new Error(`Unreviewed unknown obtainability items remain (${unreviewedUnknownIds.length}): ${unreviewedUnknownIds.slice(0, 10).join(", ")}`);
}
if (staleDispositionEntries > 0) {
    throw new Error(`Stale or duplicate disposition entries remain (stale=${staleDispositionIds.length}, duplicate=${duplicateDispositionIds.length}).`);
}
if (invalidDispositionEntries > 0) {
    throw new Error(`Invalid disposition entries remain (${invalidDispositionEntries}): ${invalidDispositionIds.slice(0, 10).join(", ")}`);
}
if (missingIngredientCount > 0 || missingBlueprintCount > 0) {
    throw new Error(`Unresolved crafting dependencies remain (missing-ingredient=${missingIngredientCount}, missing-blueprint=${missingBlueprintCount}).`);
}

// Hard gate: 0 searchable Codex items may lack all three of { normalizedRoute, craftingRecipe, runtimeDisposition }.
const DISPOSITIONS_PATH = "public/data/acquisition-dispositions.v1.auto.json.gz";
const dispositionsData = JSON.parse(gunzipSync(await readFile(DISPOSITIONS_PATH)).toString("utf8")) as {
    schemaVersion: number;
    byCatalogId: Record<string, ItemAcquisitionDisposition>;
};
const invalidRuntimeDispositions: string[] = [];
for (const [catalogId, disp] of Object.entries(dispositionsData.byCatalogId)) {
    if (
        disp.status === "gameplay-unverified"
        || /^verified-unproven/i.test(disp.status)
        || FORBIDDEN_PLACEHOLDER_TEXT_RE.test(disp.label)
        || FORBIDDEN_PLACEHOLDER_TEXT_RE.test(disp.reason)
        || /verified-unproven/i.test(disp.reason)
        || FORBIDDEN_EVIDENCE_URL_RE.test(disp.wikiUrl)
    ) {
        invalidRuntimeDispositions.push(`${catalogId} (${disp.status}: ${disp.label})`);
    }
}
if (invalidRuntimeDispositions.length > 0) {
    throw new Error(`Unresolved or placeholder runtime dispositions remain (${invalidRuntimeDispositions.length}): ${invalidRuntimeDispositions.slice(0, 10).join(", ")}`);
}
seedInventoryMeta(inventoryMetaJson as InventoryMetaRecord[]);
seedLoadedItemAcquisitionDispositions(dispositionsData.byCatalogId);
const routedRewardIds = new Set(routesData.acquisitionRoutes.map((route) => route.rewardItemId));
const searchableEntries = getCatalogSearchEntries();
const uncoveredSearchable: string[] = [];
for (const entry of searchableEntries) {
    const modId = `mods:${entry.id}`;
    const itemId = `items:${entry.id}`;
    const hasRoute = routedRewardIds.has(itemId)
        || routedRewardIds.has(modId)
        || Boolean(getAcquisitionByCatalogId(itemId as Parameters<typeof getAcquisitionByCatalogId>[0])?.sources.length)
        || Boolean(getAcquisitionByCatalogId(modId as Parameters<typeof getAcquisitionByCatalogId>[0])?.sources.length);
    const hasRecipe = Boolean(PRODUCTION_CRAFTING_RECIPES[itemId]?.length || PRODUCTION_CRAFTING_RECIPES[modId]?.length);
    const hasDisposition = Boolean(dispositionsData.byCatalogId[itemId] || dispositionsData.byCatalogId[modId]);
    if (!hasRoute && !hasRecipe && !hasDisposition) {
        uncoveredSearchable.push(`${entry.name} (${entry.kind}:${entry.id})`);
    }
}
if (uncoveredSearchable.length > 0) {
    throw new Error(`Uncovered searchable Codex entries remain (${uncoveredSearchable.length}): ${uncoveredSearchable.slice(0, 10).join(", ")}`);
}

// Hard gate: exact 0 core gameplay Warframes/Weapons/Companions/Arcanes/Mods may evaluate to unresolved "unknown"
// in createCatalogSourceAccessEvaluator (while player progression "blocked" / locked states remain distinct).
const evaluateAccess = createCatalogSourceAccessEvaluator({ completedPrereqs: {}, counts: {} });
const coreGameplayCategories: Readonly<Record<string, true>> = {
    "Warframes": true,
    "Primary": true,
    "Secondary": true,
    "Melee": true,
    "Arch-Gun": true,
    "Arch-Melee": true,
    "Archwing": true,
    "Sentinels": true,
    "Pets": true,
    "Arcanes": true,
};
let coreGameplayTotal = 0;
let coreGameplayUnknown = 0;
const coreGameplayByState: Record<string, number> = {};
const coreGameplayUnknownIds: string[] = [];
for (const [catalogId, record] of Object.entries(FULL_CATALOG.recordsById)) {
    if (!record.isDisplayable) continue;
    if (isInternalFarmingRecord(catalogId, record.displayName) || isMissionLaunchDescriptor(catalogId, record.categories)) continue;
    if (!record.categories.some((cat) => coreGameplayCategories[cat] === true)) continue;
    coreGameplayTotal++;
    const accessState = evaluateAccess(catalogId).state;
    coreGameplayByState[accessState] = (coreGameplayByState[accessState] ?? 0) + 1;
    if (accessState === "unknown") {
        coreGameplayUnknown++;
        coreGameplayUnknownIds.push(`${record.displayName} (${catalogId})`);
    }
}
const coreUnknownPct = coreGameplayTotal === 0 ? 0 : (coreGameplayUnknown / coreGameplayTotal) * 100;
console.log(JSON.stringify({
    searchableCodexTotal: searchableEntries.length,
    uncoveredSearchableCodex: uncoveredSearchable.length,
    runtimeDispositionsCount: Object.keys(dispositionsData.byCatalogId).length,
    coreGameplayTotal,
    coreGameplayByState,
    coreGameplayProgressionBlocked: coreGameplayByState.blocked ?? 0,
    coreGameplayUnknown,
    coreGameplayUnknownPct: Number(coreUnknownPct.toFixed(2)),
}, null, 2));
if (coreGameplayUnknown !== 0) {
    throw new Error(`Core gameplay Inventory Access has ${coreGameplayUnknown}/${coreGameplayTotal} unresolved "unknown" items (expected exact 0): ${coreGameplayUnknownIds.slice(0, 15).join(", ")}`);
}
