import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import {
    NormalizedAcquisitionRoutesSchema,
    type FarmingSource,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import { SOURCE_INDEX } from "../../src/catalog/sources/sourceCatalog";
import { MANUAL_ACQUISITION_BY_CATALOG_ID } from "../../src/catalog/items/manualAcquisitionByCatalogId";
import publicExportItems from "../../src/data/_generated/public-export-items.auto.json";
import publicExportMods from "../../src/data/_generated/public-export-mods.auto.json";
import overframeItems from "../../src/data/_generated/items-lean.auto.json";
import legacyAcquisitionIndex from "../../src/data/_generated/item-acquisition.byCatalogId.auto.json";
import { writeFileAtomically } from "../lib/warframeItemsData";
import {
    buildExactCatalogAliasIndex,
    buildNormalizedMarketRoutes,
    buildMaintainerSourceRoutes,
    buildNormalizedAcquisitionRoutes,
    reconcileSemanticRouteDuplicates,
    type CatalogAliasCandidate,
    OFFICIAL_DROP_TABLE_URL,
    WARFRAME_WIKI_SYNDICATE_URL,
    WFCD_REPOSITORY_URL,
} from "../lib/normalizedAcquisitionRoutes";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const RAW_DROP_DIR = path.join(ROOT, "external/warframe-drop-data/raw");
const OUTPUT = path.join(ROOT, "public/data/acquisition-routes.v2.auto.json.gz");
const RELIC_REWARD_IDS_OUTPUT = path.join(ROOT, "src/data/_generated/relic-reward-identities.v2.auto.json");
const ROUTE_SOURCE_INDEX_OUTPUT = path.join(ROOT, "src/data/_generated/acquisition-route-sources.v2.auto.json");
const ROUTE_AUDIT_OUTPUT = path.join(ROOT, "src/data/_generated/acquisition-route-audit.v2.auto.json");

const DROP_FILES = [
    "missionRewards.json",
    "transientRewards.json",
    "cetusBountyRewards.json",
    "solarisBountyRewards.json",
    "deimosRewards.json",
    "entratiLabRewards.json",
    "hexRewards.json",
    "zarimanRewards.json",
    "keyRewards.json",
    "sortieRewards.json",
    "relics.json",
    "miscItems.json",
    "resourceByAvatar.json",
    "additionalItemByAvatar.json",
    "blueprintLocations.json",
    "enemyBlueprintTables.json",
    "modLocations.json",
    "enemyModTables.json",
    "syndicates.json",
] as const;

const DROP_SOURCE_URLS: Partial<Record<typeof DROP_FILES[number], string>> = {
    "syndicates.json": WARFRAME_WIKI_SYNDICATE_URL,
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function normalizeRewardAlias(value: string): string {
    return value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

function sourceEvidence(source: FarmingSource, dataset: string, pathKey: string, field: string): SourceEvidence {
    return {
        source,
        dataset,
        recordPath: pathKey,
        field,
        confidence: "inferred",
        sourceUrl: source === "wfcd"
            ? "https://github.com/WFCD/warframe-items"
            : "https://github.com/Appl3Tree/Tenno-Hub",
    };
}

function catalogAliases(
    wfcdCatalogFiles: Array<{ name: string; records: unknown }>,
    publicExportMaps: Array<{ name: string; value: unknown }>,
): CatalogAliasCandidate[] {
    const candidates: CatalogAliasCandidate[] = [];
    const catalogIds = new Set(Object.keys(FULL_CATALOG.recordsById));
    for (const [catalogId, rawRecord] of Object.entries(FULL_CATALOG.recordsById)) {
        if (!isRecord(rawRecord)) continue;
        const lotusPath = catalogId.slice(catalogId.indexOf(":") + 1);
        if (!lotusPath.startsWith("/Lotus/")) continue;
        const raw = isRecord(rawRecord.raw) ? rawRecord.raw : {};
        const wfcd = isRecord(raw.rawWfcd) ? raw.rawWfcd : {};
        const overframe = isRecord(raw.rawLotus) ? raw.rawLotus : {};
        const hasExactSourceIdentity =
            (wfcd.uniqueName === lotusPath) ||
            (overframe.path === lotusPath) ||
            (overframe.uniqueName === lotusPath);

        if (wfcd.uniqueName === lotusPath && nonEmptyString(wfcd.name)) {
            candidates.push({
                catalogId,
                lotusPath,
                alias: wfcd.name,
                evidence: sourceEvidence("wfcd", "external/warframe-items/raw/All.json", lotusPath, "name"),
            });
        }
        if (wfcd.uniqueName !== lotusPath
            && (overframe.path === lotusPath || overframe.uniqueName === lotusPath)
            && nonEmptyString(overframe.name)) {
            candidates.push({
                catalogId,
                lotusPath,
                alias: overframe.name,
                evidence: sourceEvidence("overframe", "external/overframe-gg/items.json", lotusPath, "name"),
            });
        }
        if (hasExactSourceIdentity && nonEmptyString(rawRecord.displayName)) {
            const evidenceSource = wfcd.uniqueName === lotusPath ? "wfcd" : "overframe";
            candidates.push({
                catalogId,
                lotusPath,
                alias: rawRecord.displayName,
                evidence: sourceEvidence(evidenceSource, "Tenno-Hub canonical catalog", lotusPath, "displayName"),
            });
        }
        candidates.push({
            catalogId,
            lotusPath,
            alias: lotusPath,
            evidence: sourceEvidence("wfcd", "exact Lotus-path identity", lotusPath, "uniqueName"),
        });
    }

    for (const { name: fileName, records } of wfcdCatalogFiles) {
        if (!Array.isArray(records)) continue;
        for (const rawRecord of records) {
            if (!isRecord(rawRecord) || !nonEmptyString(rawRecord.uniqueName) || !nonEmptyString(rawRecord.name)) continue;
            const lotusPath = rawRecord.uniqueName;
            const catalogId = catalogIds.has(`mods:${lotusPath}`)
                ? `mods:${lotusPath}`
                : catalogIds.has(`items:${lotusPath}`)
                    ? `items:${lotusPath}`
                    : null;
            if (!catalogId) continue;
            candidates.push({
                catalogId,
                lotusPath,
                alias: rawRecord.name,
                evidence: sourceEvidence("wfcd", `external/warframe-items/raw/${fileName}`, lotusPath, "name"),
            });
        }
    }

    for (const { name: fileName, value } of publicExportMaps) {
        if (!isRecord(value)) continue;
        for (const [lotusPath, rawRecord] of Object.entries(value)) {
            if (!isRecord(rawRecord) || !nonEmptyString(rawRecord.name) || !lotusPath.startsWith("/Lotus/")) continue;
            const catalogId = catalogIds.has(`mods:${lotusPath}`)
                ? `mods:${lotusPath}`
                : catalogIds.has(`items:${lotusPath}`)
                    ? `items:${lotusPath}`
                    : null;
            if (!catalogId) continue;
            candidates.push({
                catalogId,
                lotusPath,
                alias: rawRecord.name,
                evidence: {
                    source: "public-export",
                    dataset: fileName,
                    recordPath: lotusPath,
                    field: "name",
                    confidence: "inferred",
                    sourceUrl: "https://github.com/calamity-inc/warframe-public-export-plus",
                },
            });
        }
    }
    return candidates;
}

async function sha256File(filePath: string): Promise<string> {
    const bytes = await readFile(filePath);
    return createHash("sha256").update(bytes).digest("hex");
}

async function main(): Promise<void> {
    const rawFiles: Record<string, unknown> = {};
    const sourceManifests = [];
    const wfcdCatalogFiles = [] as Array<{ name: string; records: unknown }>;
    for (const name of DROP_FILES) {
        const filePath = path.join(RAW_DROP_DIR, name);
        const content = await readFile(filePath, "utf8");
        rawFiles[name] = JSON.parse(content) as unknown;
        sourceManifests.push({
            source: name === "syndicates.json" ? "warframe-wiki" as const : "wfcd" as const,
            dataset: `external/warframe-drop-data/raw/${name}`,
            sha256: createHash("sha256").update(content, "utf8").digest("hex"),
            observedDate: "2026-12-12",
            sourceUrl: DROP_SOURCE_URLS[name] ?? WFCD_REPOSITORY_URL,
            licenseDisposition: "permitted" as const,
        });
    }

    for (const name of ["Mods.json", "Arcanes.json"] as const) {
        const filePath = path.join(ROOT, "external/warframe-items/raw", name);
        const content = await readFile(filePath, "utf8");
        const records: unknown = JSON.parse(content);
        wfcdCatalogFiles.push({ name, records });
        sourceManifests.push({
            source: "wfcd" as const,
            dataset: `external/warframe-items/raw/${name}`,
            sha256: createHash("sha256").update(content, "utf8").digest("hex"),
            observedDate: "2026-12-13",
            sourceUrl: "https://github.com/WFCD/warframe-items",
            licenseDisposition: "permitted" as const,
        });
    }

    const identitiesPath = path.join(ROOT, "external/warframe-items/raw/All.json");
    const identitiesContent = await readFile(identitiesPath, "utf8");
    const identitiesRecords: unknown = JSON.parse(identitiesContent);
    wfcdCatalogFiles.push({ name: "All.json", records: identitiesRecords });
    sourceManifests.push({
        source: "wfcd" as const,
        dataset: "external/warframe-items/raw/All.json",
        sha256: createHash("sha256").update(identitiesContent, "utf8").digest("hex"),
        observedDate: "2026-12-13",
        sourceUrl: "https://github.com/WFCD/warframe-items",
        licenseDisposition: "permitted" as const,
    });

    for (const name of ["items.json", "mods.json"] as const) {
        const filePath = path.join(ROOT, "external/overframe-gg", name);
        sourceManifests.push({
            source: "overframe" as const,
            dataset: `external/overframe-gg/${name}`,
            sha256: await sha256File(filePath),
            observedDate: "2026-04-17",
            sourceUrl: "https://overframe.gg",
            licenseDisposition: "permitted" as const,
        });
    }
    for (const name of [
        "src/data/_generated/public-export-items.auto.json",
        "src/data/_generated/public-export-mods.auto.json",
    ]) {
        sourceManifests.push({
            source: "public-export" as const,
            dataset: name,
            sha256: await sha256File(path.join(ROOT, name)),
            observedDate: "2026-12-09",
            sourceUrl: "https://github.com/calamity-inc/warframe-public-export-plus",
            licenseDisposition: "permitted" as const,
        });
    }
    for (const name of [
        "src/catalog/items/manualAcquisitionByCatalogId.ts",
        "src/catalog/sources/curatedSources.ts",
    ]) {
        sourceManifests.push({
            source: "maintainer" as const,
            dataset: name,
            sha256: await sha256File(path.join(ROOT, name)),
            observedDate: "2026-12-14",
            licenseDisposition: "permitted" as const,
        });
    }
    sourceManifests.push({
        source: "official" as const,
        dataset: "Digital Extremes published drop tables (reference only; not directly ingested)",
        sha256: null,
        observedDate: "2026-12-14",
        sourceUrl: OFFICIAL_DROP_TABLE_URL,
        licenseDisposition: "permitted" as const,
    });

    const aliasIndex = buildExactCatalogAliasIndex(catalogAliases(wfcdCatalogFiles, [
        { name: "src/data/_generated/public-export-items.auto.json", value: publicExportItems },
        { name: "src/data/_generated/public-export-mods.auto.json", value: publicExportMods },
    ]));
    const built = buildNormalizedAcquisitionRoutes(rawFiles, aliasIndex);
    const marketRoutes = buildNormalizedMarketRoutes(overframeItems, new Set(Object.keys(FULL_CATALOG.recordsById)));
    const existingRewardSources = new Set(built.acquisitionRoutes.map((route) => `${route.rewardItemId}\u0000${route.sourceId}`));
    const uniqueMarketRoutes = marketRoutes.filter((route) => !existingRewardSources.has(`${route.rewardItemId}\u0000${route.sourceId}`));
    const routesBeforeMaintainer = [...built.acquisitionRoutes, ...uniqueMarketRoutes];
    const exactRewardSources = new Set(routesBeforeMaintainer.map((route) => `${route.rewardItemId}\u0000${route.sourceId}`));
    const sourceLabelsByReward = new Set(routesBeforeMaintainer.flatMap((route) => {
        const label = SOURCE_INDEX[route.sourceId as keyof typeof SOURCE_INDEX]?.label;
        return label ? [`${route.rewardItemId}\u0000${label.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()}`] : [];
    }));
    const maintainerRoutes = buildMaintainerSourceRoutes(
        MANUAL_ACQUISITION_BY_CATALOG_ID,
        SOURCE_INDEX,
        FULL_CATALOG.recordsById,
    );
    const uniqueMaintainerRoutes = maintainerRoutes.filter((route) => {
        if (exactRewardSources.has(`${route.rewardItemId}\u0000${route.sourceId}`)) return false;
        const label = SOURCE_INDEX[route.sourceId as keyof typeof SOURCE_INDEX]?.label;
        const labelKey = label
            ? `${route.rewardItemId}\u0000${label.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()}`
            : "";
        return !labelKey || !sourceLabelsByReward.has(labelKey);
    });
    const reconciliation = reconcileSemanticRouteDuplicates([...routesBeforeMaintainer, ...uniqueMaintainerRoutes]);
    const publishableRoutes = reconciliation.acquisitionRoutes;

    const catalogIds = new Set(Object.keys(FULL_CATALOG.recordsById));
    const sourceIds = new Set(Object.keys(SOURCE_INDEX));
    const routeIds = new Set<string>();
    const rewardCategories = new Map<string, Set<string>>();
    const routeCountsByKind = new Map<string, number>();
    const routeCountsByChance = new Map<string, number>();
    const routeCountsByCostKnowledge = new Map<string, number>();
    const routeCountsByPrerequisiteKnowledge = new Map<string, number>();
    const routeCountsByAvailability = new Map<string, number>();
    for (const route of publishableRoutes) {
        if (!catalogIds.has(route.rewardItemId)) {
            throw new Error(`Normalized route ${route.id} references an unknown exact reward catalog ID.`);
        }
        for (const input of route.inputs) {
            if (!catalogIds.has(input.itemId)) throw new Error(`Normalized route ${route.id} references an unknown exact input catalog ID.`);
        }
        for (const cost of route.costs) {
            if (cost.currencyId && !cost.currencyId.startsWith("currency:") && !catalogIds.has(cost.currencyId)) {
                throw new Error(`Normalized route ${route.id} references an unknown exact currency catalog ID.`);
            }
        }
        if (!sourceIds.has(route.sourceId)) {
            throw new Error(`Normalized route ${route.id} references unknown source ${route.sourceId}: ${JSON.stringify({ rewardItemId: route.rewardItemId, context: route.context, evidence: route.evidence[0] })}`);
        }
        if (routeIds.has(route.id)) {
            throw new Error(`Duplicate normalized route ID ${route.id}: ${JSON.stringify({ rewardItemId: route.rewardItemId, sourceId: route.sourceId, context: route.context, evidence: route.evidence[0] })}`);
        }
        routeIds.add(route.id);
        const record = FULL_CATALOG.recordsById[route.rewardItemId];
        const categories = record && Array.isArray(record.categories)
            ? record.categories.filter(nonEmptyString)
            : [];
        const fallbackCategory = route.rewardItemId.startsWith("mods:") ? "Mods" : "unclassified";
        for (const category of categories.length > 0 ? categories : [fallbackCategory]) {
            const categoryRewards = rewardCategories.get(category) ?? new Set<string>();
            categoryRewards.add(route.rewardItemId);
            rewardCategories.set(category, categoryRewards);
        }
        routeCountsByKind.set(route.sourceKind, (routeCountsByKind.get(route.sourceKind) ?? 0) + 1);
        routeCountsByChance.set(route.chance.kind, (routeCountsByChance.get(route.chance.kind) ?? 0) + 1);
        routeCountsByCostKnowledge.set(route.costsDisposition, (routeCountsByCostKnowledge.get(route.costsDisposition) ?? 0) + 1);
        routeCountsByPrerequisiteKnowledge.set(route.prerequisitesDisposition, (routeCountsByPrerequisiteKnowledge.get(route.prerequisitesDisposition) ?? 0) + 1);
        routeCountsByAvailability.set(route.availability, (routeCountsByAvailability.get(route.availability) ?? 0) + 1);
    }

    const resolutionTotals = Object.values(built.diagnosticsByDataset).reduce((totals, stats) => ({
        rows: totals.rows + stats.rows,
        resolved: totals.resolved + stats.resolved,
        missing: totals.missing + stats.missing,
        ambiguous: totals.ambiguous + stats.ambiguous,
    }), { rows: 0, resolved: 0, missing: 0, ambiguous: 0 });
    const routedCatalogIds = new Set(publishableRoutes.map((route) => route.rewardItemId));
    const displayableCatalogIds = FULL_CATALOG.displayableInventoryItemIds;
    const routedDisplayableCatalogIds = new Set(displayableCatalogIds.filter((catalogId) => routedCatalogIds.has(catalogId)));
    const displayableByCategory = new Map<string, Set<string>>();
    for (const catalogId of displayableCatalogIds) {
        const record = FULL_CATALOG.recordsById[catalogId];
        const categories = record && Array.isArray(record.categories)
            ? record.categories.filter(nonEmptyString)
            : [catalogId.startsWith("mods:") ? "Mods" : "unclassified"];
        for (const category of categories.length > 0 ? categories : ["unclassified"]) {
            const categoryItems = displayableByCategory.get(category) ?? new Set<string>();
            categoryItems.add(catalogId);
            displayableByCategory.set(category, categoryItems);
        }
    }
    const catalogCoverageByCategory = Object.fromEntries([...displayableByCategory.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([category, catalogIdsInCategory]) => {
            const withRoutes = [...catalogIdsInCategory].filter((catalogId) => routedCatalogIds.has(catalogId)).length;
            return [category, {
                total: catalogIdsInCategory.size,
                withRoutes,
                withoutRoutes: catalogIdsInCategory.size - withRoutes,
            }];
        }));
    const explicitlyUnavailableIds = new Set<string>();
    const internalIds = new Set<string>();
    if (isRecord(legacyAcquisitionIndex)) {
        const legacySourcePool = Array.isArray(legacyAcquisitionIndex.sourcePool)
            ? legacyAcquisitionIndex.sourcePool.filter(nonEmptyString)
            : [];
        const legacyByCatalogId = isRecord(legacyAcquisitionIndex.byCatalogId)
            ? legacyAcquisitionIndex.byCatalogId
            : {};
        for (const [catalogId, rawIndices] of Object.entries(legacyByCatalogId)) {
            if (!displayableCatalogIds.includes(catalogId) || !Array.isArray(rawIndices)) continue;
            const sourceIds = rawIndices
                .filter((index): index is number => typeof index === "number" && Number.isInteger(index) && index >= 0)
                .map((index) => legacySourcePool[index])
                .filter(nonEmptyString);
            if (sourceIds.some((sourceId) => sourceId === "data:system/set-bonus-record" || sourceId === "data:unobtainable/dev-only")) {
                internalIds.add(catalogId);
            } else if (sourceIds.some((sourceId) => sourceId.startsWith("data:unobtainable/"))) {
                explicitlyUnavailableIds.add(catalogId);
            }
        }
    }
    const noRouteIds = displayableCatalogIds.filter((catalogId) => !routedCatalogIds.has(catalogId));
    const noRouteClassifications = {
        internal: noRouteIds.filter((catalogId) => internalIds.has(catalogId)).length,
        explicitlyUnavailable: noRouteIds.filter((catalogId) => !internalIds.has(catalogId) && explicitlyUnavailableIds.has(catalogId)).length,
        unclassifiedGap: noRouteIds.filter((catalogId) => !internalIds.has(catalogId) && !explicitlyUnavailableIds.has(catalogId)).length,
    };
    const retiredRouteCatalogIds = new Set(publishableRoutes
        .filter((route) => route.availability === "retired")
        .map((route) => route.rewardItemId));
    const routeAudit = {
        schemaVersion: 2,
        sources: sourceManifests,
        baseline: {
            label: "First exact-ID route pass before All.json alias expansion and structured supplements",
            sourceRows: 55840,
            resolvedSourceRows: 34665,
            unmatchedLabels: 12753,
            ambiguousLabels: 8422,
            duplicateRowsRemoved: 281,
            routeCount: 34384,
            routeRewardCatalogIds: 2592,
            displayableCatalogItemsWithRoutes: null,
            displayableCoverageNote: "The first pass compared all reward IDs to the displayable catalog denominator without checking membership; a comparable subset count is not available.",
        },
        deltaFromBaseline: {
            resolvedSourceRows: resolutionTotals.resolved - 34665,
            unmatchedLabels: resolutionTotals.missing - 12753,
            ambiguousLabels: resolutionTotals.ambiguous - 8422,
            rawDropRouteCount: (publishableRoutes.length - uniqueMarketRoutes.length - uniqueMaintainerRoutes.length) - 34384,
            allRouteCount: publishableRoutes.length - 34384,
            routeRewardCatalogIds: routedCatalogIds.size - 2592,
            displayableCoverage: null,
        },
        current: {
            rawSourceRows: resolutionTotals.rows,
            resolvedSourceRows: resolutionTotals.resolved,
            unmatchedLabels: resolutionTotals.missing,
            ambiguousLabels: resolutionTotals.ambiguous,
            addedMarketRoutes: uniqueMarketRoutes.length,
            addedMaintainerRoutes: uniqueMaintainerRoutes.length,
            duplicateRowsRemoved: reconciliation.duplicateRowsRemoved,
            routeCount: publishableRoutes.length,
            routeRewardCatalogIds: routedCatalogIds.size,
            routeRewardCatalogIdsOutsideDisplayable: routedCatalogIds.size - routedDisplayableCatalogIds.size,
            displayableCatalogItems: displayableCatalogIds.length,
            catalogItemsWithRoutes: routedDisplayableCatalogIds.size,
            catalogItemsWithoutRoutes: noRouteIds.length,
            explicitlyUnavailableCatalogItems: explicitlyUnavailableIds.size,
            catalogItemsWithRetiredRoutes: retiredRouteCatalogIds.size,
            internalCatalogItems: internalIds.size,
            noRouteItemsByStatus: noRouteClassifications,
            byCatalogCategory: catalogCoverageByCategory,
            bySourceKind: Object.fromEntries([...routeCountsByKind.entries()].sort(([a], [b]) => a.localeCompare(b))),
            byChanceKnowledge: Object.fromEntries([...routeCountsByChance.entries()].sort(([a], [b]) => a.localeCompare(b))),
            byCostKnowledge: Object.fromEntries([...routeCountsByCostKnowledge.entries()].sort(([a], [b]) => a.localeCompare(b))),
            byPrerequisiteKnowledge: Object.fromEntries([...routeCountsByPrerequisiteKnowledge.entries()].sort(([a], [b]) => a.localeCompare(b))),
            byAvailability: Object.fromEntries([...routeCountsByAvailability.entries()].sort(([a], [b]) => a.localeCompare(b))),
            conflicts: {
                probability: reconciliation.probabilityConflicts,
                probabilityResolvedByPriority: reconciliation.probabilityConflictsResolvedByPriority,
                cost: reconciliation.costConflicts,
                costResolvedByPriority: reconciliation.costConflictsResolvedByPriority,
                prerequisites: reconciliation.prerequisiteConflicts,
                prerequisitesResolvedByPriority: reconciliation.prerequisiteConflictsResolvedByPriority,
                availability: reconciliation.availabilityConflicts,
                availabilityResolvedByPriority: reconciliation.availabilityConflictsResolvedByPriority,
            },
            unresolvedByDataset: built.diagnosticsByDataset,
        },
    };

    const normalized = NormalizedAcquisitionRoutesSchema.parse({
        schemaVersion: 2,
        sources: sourceManifests,
        acquisitionRoutes: publishableRoutes,
    });
    const serialized = JSON.stringify(normalized);
    const compressed = gzipSync(Buffer.from(serialized, "utf8"));
    await writeFileAtomically(OUTPUT, compressed);
    const relicRewardIdentities = new Map<string, [string, string, string]>();
    for (const route of publishableRoutes) {
        if (route.sourceKind !== "relic" || route.context.refinement !== "intact") continue;
        const normalizedAlias = normalizeRewardAlias(route.rewardAlias.value);
        const identity = [route.sourceId, normalizedAlias, route.rewardItemId] as [string, string, string];
        relicRewardIdentities.set(JSON.stringify(identity), identity);
    }
    const relicRewardIdentityRows = [...relicRewardIdentities.values()].sort((a, b) =>
        a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]));
    await writeFileAtomically(RELIC_REWARD_IDS_OUTPUT, JSON.stringify(relicRewardIdentityRows));
    const sourcePool = [...new Set(publishableRoutes.map((route) => route.sourceId))].sort((a, b) => a.localeCompare(b));
    const sourceIndexById = new Map(sourcePool.map((sourceId, index) => [sourceId, index]));
    const sourceIdsByReward = new Map<string, Set<string>>();
    for (const route of publishableRoutes) {
        const sourceIds = sourceIdsByReward.get(route.rewardItemId) ?? new Set<string>();
        sourceIds.add(route.sourceId);
        sourceIdsByReward.set(route.rewardItemId, sourceIds);
    }
    const compactSourcesByCatalogId = Object.fromEntries([...sourceIdsByReward.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([catalogId, sourceIds]) => [catalogId, [...sourceIds]
            .map((sourceId) => sourceIndexById.get(sourceId)!)
            .sort((a, b) => a - b)]));
    const routeSourceIndex = { sourcePool, byCatalogId: compactSourcesByCatalogId };
    await writeFileAtomically(ROUTE_SOURCE_INDEX_OUTPUT, JSON.stringify(routeSourceIndex));
    await writeFileAtomically(ROUTE_AUDIT_OUTPUT, JSON.stringify(routeAudit, null, 2));

    console.log(`Normalized acquisition routes: ${publishableRoutes.length} exact-ID routes written.`);
    console.log(`Compressed route snapshot: ${compressed.byteLength} bytes; exact intact-relic reward identities: ${relicRewardIdentityRows.length}.`);
    console.log(`Compact source index: ${sourcePool.length} unique source IDs across ${sourceIdsByReward.size} rewards.`);
    console.log(`Distinct route reward IDs: ${routedCatalogIds.size} total; ${routedDisplayableCatalogIds.size}/${displayableCatalogIds.length} displayable; ${routedCatalogIds.size - routedDisplayableCatalogIds.size} outside the displayable inventory set.`);
    for (const [category, rewards] of [...rewardCategories.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        console.log(`  reward category ${category}: ${rewards.size} distinct exact IDs.`);
    }
    console.log(`Routes by source kind: ${JSON.stringify(Object.fromEntries([...routeCountsByKind.entries()].sort(([a], [b]) => a.localeCompare(b))))}`);
    console.log(`Routes by chance knowledge: ${JSON.stringify(Object.fromEntries([...routeCountsByChance.entries()].sort(([a], [b]) => a.localeCompare(b))))}`);
    console.log(`Routes by cost knowledge: ${JSON.stringify(Object.fromEntries([...routeCountsByCostKnowledge.entries()].sort(([a], [b]) => a.localeCompare(b))))}`);
    console.log(`Routes by prerequisite knowledge: ${JSON.stringify(Object.fromEntries([...routeCountsByPrerequisiteKnowledge.entries()].sort(([a], [b]) => a.localeCompare(b))))}`);
    console.log(`Routes by availability knowledge: ${JSON.stringify(Object.fromEntries([...routeCountsByAvailability.entries()].sort(([a], [b]) => a.localeCompare(b))))}`);
    console.log(`Semantic route reconciliation: ${reconciliation.duplicateRowsRemoved} duplicate rows removed; conflicts left unknown: ${reconciliation.probabilityConflicts} probability, ${reconciliation.costConflicts} cost, ${reconciliation.prerequisiteConflicts} prerequisite, ${reconciliation.availabilityConflicts} availability; resolved by source priority: ${reconciliation.probabilityConflictsResolvedByPriority} probability, ${reconciliation.costConflictsResolvedByPriority} cost, ${reconciliation.prerequisiteConflictsResolvedByPriority} prerequisite, ${reconciliation.availabilityConflictsResolvedByPriority} availability.`);
    console.log(`Explicit Overframe Market price routes: ${uniqueMarketRoutes.length} added (${marketRoutes.length - uniqueMarketRoutes.length} already covered by a richer exact source route).`);
    console.log(`Explicit maintainer source routes: ${uniqueMaintainerRoutes.length} added (${maintainerRoutes.length - uniqueMaintainerRoutes.length} already represented by an exact source or source label).`);
    console.log(`Reward label resolution: ${resolutionTotals.resolved}/${resolutionTotals.rows} resolved; ${resolutionTotals.missing} unmatched; ${resolutionTotals.ambiguous} ambiguous.`);
    console.log(`Dataset-wide audit report: ${ROUTE_AUDIT_OUTPUT}`);
    for (const [dataset, stats] of Object.entries(built.diagnosticsByDataset).sort(([a], [b]) => a.localeCompare(b))) {
        console.log(`  ${dataset}: ${stats.resolved}/${stats.rows} resolved; ${stats.missing} unmatched; ${stats.ambiguous} ambiguous.`);
        const topLabels = (counts: Record<string, number>) => Object.entries(counts)
            .sort(([labelA, countA], [labelB, countB]) => countB - countA || labelA.localeCompare(labelB))
            .slice(0, 8)
            .map(([label, count]) => `${label} (${count})`);
        const missingSamples = topLabels(stats.missingLabelCounts);
        const ambiguousSamples = topLabels(stats.ambiguousLabelCounts);
        if (missingSamples.length > 0) console.log(`    unmatched labels: ${missingSamples.join("; ")}`);
        if (ambiguousSamples.length > 0) console.log(`    ambiguous labels: ${ambiguousSamples.join("; ")}`);
    }
    console.log(`Written to ${OUTPUT}`);
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
