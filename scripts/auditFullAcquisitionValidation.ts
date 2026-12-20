import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import type { NormalizedAcquisitionRouteDataset } from "../src/domain/items/normalizedFarmingData";
import { parseAcquisitionQuarantineLedger, type AcquisitionQuarantineLedger } from "../src/domain/items/acquisitionQuarantine";

type CandidateSummary = {
    totalRoutes?: number;
    routeSnapshotSha256?: string;
    [key: string]: unknown;
};

const PRIMARY_SOURCES = new Set(["official", "public-export", "warframe-wiki"]);
const ROUTES_PATH = "public/data/acquisition-routes.v2.auto.json.gz";
const QUARANTINE_PATH = "scripts/data/acquisition-overhaul/quarantined-routes.v1.auto.json";
const CANDIDATE_PATH = "scripts/data/acquisition-overhaul/candidate-summary.v1.json";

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
const gameplayByAvailability: Record<string, number> = {};
const cosmeticsByAvailability: Record<string, number> = {};
for (const route of routesData.acquisitionRoutes) {
    if (route.availability === "unknown") unknownAvailabilityByKind[route.sourceKind] = (unknownAvailabilityByKind[route.sourceKind] ?? 0) + 1;
    const cosmetics = route.rewardItemId.startsWith("mods:")
        || /(?:Skin|Sigil|Syandana|Ephemera|Glyph|Decoration|Sumdali|Noggle|Armor)/i.test(route.rewardAlias.value);
    const bucket = cosmetics ? cosmeticsByAvailability : gameplayByAvailability;
    bucket[route.availability] = (bucket[route.availability] ?? 0) + 1;
}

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
    unknownAvailabilityByKind,
    gameplayByAvailability,
    cosmeticsByAvailability,
    candidateSummaryRoutes: candidate.totalRoutes ?? null,
    candidateRouteSnapshotSha256: candidate.routeSnapshotSha256 ?? null,
};

console.log(JSON.stringify(summary, null, 2));
