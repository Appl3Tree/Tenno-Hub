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

const VALID_DISPOSITIONS: Record<string, true> = {
    "verified-unproven-cosmetic": true,
    "verified-unproven-recent-update": true,
    "verified-unproven-event-or-promo": true,
    "verified-unproven-gameplay": true,
};
const VALID_EVIDENCE_URL_RE = /^https:\/\/(?:wiki\.warframe\.com\/w\/.+|www\.warframe\.com\/.+)/;
const VALID_REVIEW_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const PRIMARY_SOURCES = new Set(["official", "public-export", "warframe-wiki"]);
const ROUTES_PATH = "public/data/acquisition-routes.v2.auto.json.gz";
const QUARANTINE_PATH = "scripts/data/acquisition-overhaul/quarantined-routes.v1.auto.json";
const CANDIDATE_PATH = "scripts/data/acquisition-overhaul/candidate-summary.v1.json";
const OBTAINABILITY_AUDIT_PATH = "src/data/_generated/farming-obtainability-audit.v1.auto.json";
const REMAINING_DISPOSITIONS_PATH = "scripts/data/acquisition-overhaul/remaining-item-dispositions.v1.json";

const routesData = JSON.parse(gunzipSync(await readFile(ROUTES_PATH)).toString("utf8")) as NormalizedAcquisitionRouteDataset;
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

const secondaryOnly = routesData.acquisitionRoutes.filter((route) => !route.evidence.some((evidence) => PRIMARY_SOURCES.has(evidence.source)));
const bareWikiUrls = routesData.acquisitionRoutes.filter((route) => route.evidence.some((evidence) =>
    evidence.sourceUrl === "https://wiki.warframe.com/" || evidence.sourceUrl === "https://wiki.warframe.com"));
const genericExportOnlyRoutes = routesData.acquisitionRoutes.filter((route) => {
    const primary = route.evidence.filter((evidence) => PRIMARY_SOURCES.has(evidence.source));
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
const validDispositionById = new Map<string, RemainingDispositionEntry>();
for (const entry of ledgerEntries) {
    const itemId = typeof entry.itemId === "string" ? entry.itemId : "";
    const isValid = itemId.length > 0
        && typeof entry.name === "string" && entry.name.trim().length > 0
        && typeof entry.disposition === "string" && VALID_DISPOSITIONS[entry.disposition] === true
        && typeof entry.reason === "string" && entry.reason.trim().length > 0
        && typeof entry.evidenceUrl === "string" && VALID_EVIDENCE_URL_RE.test(entry.evidenceUrl)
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
    byCatalogId: Record<string, { status: string; label: string; reason: string; wikiUrl: string }>;
};
seedInventoryMeta(inventoryMetaJson as InventoryMetaRecord[]);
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

// Hard gate: < 2% of core gameplay Warframes/Weapons/Companions/Arcanes/Mods evaluate to "unknown" in createCatalogSourceAccessEvaluator.
const evaluateAccess = createCatalogSourceAccessEvaluator({ completedPrereqs: {}, counts: {} });
const coreGameplayCategories = new Set(["Warframes", "Primary", "Secondary", "Melee", "Arch-Gun", "Arch-Melee", "Archwing", "Sentinels", "Pets", "Arcanes"]);
let coreGameplayTotal = 0;
let coreGameplayUnknown = 0;
for (const [catalogId, record] of Object.entries(FULL_CATALOG.recordsById)) {
    if (!record.isDisplayable) continue;
    if (isInternalFarmingRecord(catalogId, record.displayName) || isMissionLaunchDescriptor(catalogId, record.categories)) continue;
    if (!record.categories.some((cat) => coreGameplayCategories.has(cat))) continue;
    coreGameplayTotal++;
    if (evaluateAccess(catalogId).state === "unknown") coreGameplayUnknown++;
}
const coreUnknownPct = coreGameplayTotal === 0 ? 0 : (coreGameplayUnknown / coreGameplayTotal) * 100;
console.log(JSON.stringify({
    searchableCodexTotal: searchableEntries.length,
    uncoveredSearchableCodex: uncoveredSearchable.length,
    runtimeDispositionsCount: Object.keys(dispositionsData.byCatalogId).length,
    coreGameplayTotal,
    coreGameplayUnknown,
    coreGameplayUnknownPct: Number(coreUnknownPct.toFixed(2)),
}, null, 2));
if (coreUnknownPct >= 2.0) {
    throw new Error(`Core gameplay Inventory Access unknown rate is ${coreUnknownPct.toFixed(2)}% (${coreGameplayUnknown}/${coreGameplayTotal}), exceeding 2% threshold.`);
}
