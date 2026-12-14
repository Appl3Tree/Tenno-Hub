import {
    FARMING_DATA_SCHEMA_VERSION,
    NormalizedFarmingDataSchema,
    type CanonicalFarmingItem,
    type FarmingCatalogId,
    type NormalizedFarmingData,
    type NormalizedRecipe,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import { ALECA_FRAME_ITEM_CATEGORY_DATASETS } from "./alecaFrameCatalog";

export type AlecaCraftRole = 0 | 1 | 2;

type RawCraftComponent = {
    uniqueName?: unknown;
    name?: unknown;
    num?: unknown;
    neededCount?: unknown;
    componentType?: unknown;
    tradeable?: unknown;
    components?: unknown;
};

type RawCraftNode = {
    uniqueName?: unknown;
    name?: unknown;
    num?: unknown;
    credits?: unknown;
    time?: unknown;
    components?: unknown;
};

type AlecaItemMetadata = {
    name?: unknown;
    category?: unknown;
    categories?: unknown;
    data?: unknown;
    consumeOnBuild?: unknown;
    parent?: unknown;
};

export type AlecaCraftingInput = {
    craftsByUUID: unknown;
    basicByPath?: unknown;
    categoryItemsByDataset?: Record<string, unknown[]>;
    sourceSha256?: string | null;
};

export type AlecaCraftingIssue = {
    severity: "error" | "warning";
    code: "invalid-root" | "invalid-path" | "invalid-catalog-root" | "invalid-category-array" | "invalid-category-row" | "missing-display-name" | "root-identity-mismatch" | "unknown-component-role" | "invalid-component-count" | "invalid-output-yield" | "nested-output-without-blueprint" | "identity-role-conflict";
    recordPath?: string;
    relatedPath?: string;
    detail?: string;
};

export type AlecaCraftingNormalizationResult = {
    data: NormalizedFarmingData;
    issues: AlecaCraftingIssue[];
};

const ITEM_SOURCE = "alecaframe" as const;
const CRAFTING_DATASET = "custom/crafting.json";
const BASIC_DATASET = "custom/basic.json";
const SOURCE_DATASETS = ALECA_FRAME_ITEM_CATEGORY_DATASETS;
const ROLE_LABEL: Record<AlecaCraftRole, string> = {
    0: "root blueprint componentType role",
    1: "nested blueprint componentType role",
    2: "ingredient componentType role",
};

function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function safeText(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const text = value.trim();
    return text ? text : null;
}

function usableDisplayName(value: unknown): string | null {
    const name = safeText(value);
    return name && name.toLowerCase() !== "blueprint" ? name : null;
}

function safeNumber(value: unknown): number | null {
    const number = typeof value === "number" ? value : Number(value);
    return Number.isFinite(number) ? number : null;
}

function safePositiveInteger(value: unknown): number | null {
    const number = safeNumber(value);
    return number !== null && Number.isInteger(number) && number > 0 ? number : null;
}

function isLotusPath(value: string): boolean {
    return value.startsWith("/Lotus/")
        && !value.includes("\\")
        && !/(^|\/)\.{1,2}(\/|$)/.test(value)
        && !/[\u0000-\u001f]/.test(value);
}

function normalizeCategories(value: unknown, fallback: unknown): string[] {
    const values = Array.isArray(value) ? value : [fallback];
    return [...new Set(values
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean))];
}

function normalizedMetadataKind(metadata: AlecaItemMetadata | undefined): CanonicalFarmingItem["kind"] {
    const tags = normalizeCategories(metadata?.categories, metadata?.category).map((value) => value.toLowerCase());
    if (tags.some((tag) => tag.includes("resource"))) return "resource";
    if (tags.some((tag) => tag.includes("currency"))) return "currency";
    if (tags.some((tag) => tag === "component" || tag.endsWith(" component"))) return "component";
    if (tags.some((tag) => tag.includes("mod"))) return "mod";
    if (tags.some((tag) => tag.includes("arcane"))) return "arcane";
    if (tags.some((tag) => tag.includes("consumable"))) return "consumable";
    if (tags.length > 0) return "item";
    return "unclassified";
}

function kindForDataset(dataset: string): CanonicalFarmingItem["kind"] {
    switch (dataset) {
        case "Arcanes": return "arcane";
        case "Components": return "component";
        case "Mods": return "mod";
        case "Resources": return "resource";
        default: return "item";
    }
}

function catalogIdForPath(path: string, kind: CanonicalFarmingItem["kind"]): FarmingCatalogId {
    return `${kind === "mod" ? "mods" : "items"}:${path}` as FarmingCatalogId;
}

function getConsumeOnBuild(metadata: AlecaItemMetadata | undefined): "yes" | "no" | "unknown" {
    if (metadata?.consumeOnBuild === true) return "yes";
    if (metadata?.consumeOnBuild === false) return "no";
    const data = asRecord(metadata?.data);
    if (data?.consumeOnBuild === true || data?.ConsumeOnBuild === true) return "yes";
    if (data?.consumeOnBuild === false || data?.ConsumeOnBuild === false) return "no";
    return "unknown";
}

function makeEvidence(dataset: string, recordPath: string, field: string, confidence: SourceEvidence["confidence"] = "verified"): SourceEvidence {
    return { source: ITEM_SOURCE, dataset, recordPath, field, confidence };
}

export function normalizeAlecaFrameCrafting(input: AlecaCraftingInput): AlecaCraftingNormalizationResult {
    const issues: AlecaCraftingIssue[] = [];
    const roots = asRecord(input.craftsByUUID);
    const basicRoot = asRecord(input.basicByPath);
    const basicItems = asRecord(basicRoot?.items) ?? basicRoot;
    const categoryItems = input.categoryItemsByDataset ?? {};
    if (!roots) {
        return {
            data: NormalizedFarmingDataSchema.parse({
                schemaVersion: FARMING_DATA_SCHEMA_VERSION,
                sources: [{ source: ITEM_SOURCE, dataset: CRAFTING_DATASET, sha256: input.sourceSha256 ?? null, licenseDisposition: "local-only" }],
                items: [], recipes: [], acquisitionRoutes: [],
            }),
            issues: [{ severity: "error", code: "invalid-root" }],
        };
    }

    const itemsByPath = new Map<string, CanonicalFarmingItem>();
    const recipesById = new Map<string, NormalizedRecipe>();

    const metadataByPath = new Map<string, AlecaItemMetadata>();
    const basicMetadataPaths = new Set<string>();
    for (const [rawPath, rawMetadata] of Object.entries(basicItems ?? {})) {
        const path = safeText(rawPath);
        const metadata = asRecord(rawMetadata) as AlecaItemMetadata | null;
        if (path && isLotusPath(path) && metadata) {
            metadataByPath.set(path, metadata);
            basicMetadataPaths.add(path);
        }
    }

    const addCatalogItem = (
        path: string,
        displayName: string | null,
        kind: CanonicalFarmingItem["kind"],
        category: string | null,
        evidence: SourceEvidence,
    ): void => {
        const metadata = metadataByPath.get(path);
        const name = displayName ?? usableDisplayName(metadata?.name);
        const existing = itemsByPath.get(path);
        const id = existing?.catalogId ?? catalogIdForPath(path, kind);
        const aliases = displayName
            ? [{
                value: displayName,
                scope: "display-only" as const,
                rationale: "Source display label; does not establish identity equivalence.",
                evidence: { ...evidence, field: "name" },
            }]
            : [];
        const categories = category ? [category] : [];
        const metadataEvidence = basicMetadataPaths.has(path)
            ? [makeEvidence(BASIC_DATASET, path, "items display metadata", "verified")]
            : [];
        if (!existing) {
            itemsByPath.set(path, {
                catalogId: id,
                lotusPath: path,
                displayName: name,
                kind,
                categories,
                aliases,
                evidence: [...metadataEvidence, evidence],
            });
            return;
        }

        const existingHasStructuralBlueprintEvidence = existing.kind === "blueprint";
        const genericKinds = new Set<CanonicalFarmingItem["kind"]>(["item", "other", "unclassified"]);
        const kindConflict = existing.kind !== kind
            && !existingHasStructuralBlueprintEvidence
            && !genericKinds.has(kind)
            && !genericKinds.has(existing.kind);
        if (kindConflict) issues.push({ severity: "warning", code: "identity-role-conflict", recordPath: path, detail: `${existing.kind}->${kind}` });
        const preferredKind = existingHasStructuralBlueprintEvidence
            ? "blueprint"
            : genericKinds.has(existing.kind) && !genericKinds.has(kind)
                ? kind
                : existing.kind;
        const mergedName = existing.displayName ?? name;
        itemsByPath.set(path, {
            ...existing,
            catalogId: preferredKind === "mod" ? `mods:${path}` as FarmingCatalogId : existing.catalogId,
            displayName: mergedName,
            kind: preferredKind,
            categories: [...new Set([...existing.categories, ...categories])],
            aliases: [...existing.aliases, ...aliases].filter((row, index, list) => list.findIndex((candidate) => candidate.value === row.value && candidate.evidence.dataset === row.evidence.dataset) === index),
            evidence: [...existing.evidence, ...metadataEvidence, evidence].filter((row, index, list) => list.findIndex((candidate) => JSON.stringify(candidate) === JSON.stringify(row)) === index),
        });
    };

    // Basic metadata is a path-keyed map; category arrays add inventory coverage and role evidence.
    for (const [path, metadata] of metadataByPath) {
        addCatalogItem(
            path,
            usableDisplayName(metadata.name),
            "unclassified",
            null,
            makeEvidence(BASIC_DATASET, path, "items identity", "verified"),
        );
    }
    for (const dataset of SOURCE_DATASETS) {
        const rows = categoryItems[dataset];
        if (rows === undefined) continue;
        if (!Array.isArray(rows)) {
            issues.push({ severity: "error", code: "invalid-category-array", recordPath: `json/${dataset}.json` });
            continue;
        }
        for (let index = 0; index < rows.length; index += 1) {
            const record = asRecord(rows[index]);
            const path = safeText(record?.uniqueName);
            const rawName = safeText(record?.name);
            const name = usableDisplayName(record?.name);
            if (!record || !path || !isLotusPath(path)) {
                issues.push({ severity: "warning", code: "invalid-category-row", recordPath: `json/${dataset}.json` });
                continue;
            }
            if (rawName === null) issues.push({ severity: "warning", code: "missing-display-name", recordPath: path });
            const metadata = record as AlecaItemMetadata;
            const existingMetadata = metadataByPath.get(path);
            metadataByPath.set(path, existingMetadata ? { ...existingMetadata, ...metadata } : metadata);
            addCatalogItem(
                path,
                name,
                kindForDataset(dataset),
                dataset,
                makeEvidence(ITEM_SOURCE, path, `json/${dataset}.json uniqueName`, "verified"),
            );
        }
    }

    const ensureItem = (
        rawPath: unknown,
        role: AlecaCraftRole | null,
        parentDisplayName: string | null,
        evidence: SourceEvidence,
        nodeDisplayName?: unknown,
    ): FarmingCatalogId | null => {
        const path = safeText(rawPath);
        if (!path || !isLotusPath(path)) {
            issues.push({ severity: "error", code: "invalid-path", recordPath: evidence.recordPath, relatedPath: path ?? undefined });
            return null;
        }

        const metadata = metadataByPath.get(path) ?? null;
        const metadataName = usableDisplayName(metadata?.name);
        const graphName = safeText(nodeDisplayName);
        const derivedBlueprintName = parentDisplayName ? `${parentDisplayName} Blueprint` : null;
        const explicitBlueprintLabel = metadataName?.toLowerCase().includes("blueprint")
            ? metadataName
            : graphName?.toLowerCase().includes("blueprint")
                ? graphName
                : null;
        const blueprintName = derivedBlueprintName ?? explicitBlueprintLabel;
        const displayName = role === 0 || role === 1
            ? blueprintName
            : metadataName ?? graphName;
        const kind = role === 0 || role === 1 ? "blueprint" : normalizedMetadataKind(metadata ?? undefined);
        const metadataEvidence = basicMetadataPaths.has(path)
            ? [makeEvidence(BASIC_DATASET, path, "identity metadata", "verified")]
            : [];
        const aliasValue = role === 0 || role === 1
            ? (derivedBlueprintName ?? explicitBlueprintLabel)
            : (graphName ?? metadataName ?? displayName);
        const aliases = aliasValue
            ? [{
                value: role === 0 || role === 1 ? (derivedBlueprintName ?? aliasValue) : aliasValue,
                scope: "display-only" as const,
                rationale: role === 0 || role === 1
                    ? ROLE_LABEL[role]
                    : "Source display label; does not establish identity equivalence.",
                evidence: { ...evidence, field: "name" },
            }]
            : [];
        const existing = itemsByPath.get(path);
        const id = existing?.catalogId ?? catalogIdForPath(path, kind);
        if (!existing) {
            itemsByPath.set(path, {
                catalogId: id,
                lotusPath: path,
                displayName,
                kind,
                categories: normalizeCategories(metadata?.categories, metadata?.category),
                aliases,
                evidence: [...metadataEvidence, evidence],
            });
            return id;
        }

        const genericKinds = new Set<CanonicalFarmingItem["kind"]>(["item", "other", "unclassified"]);
        // A blueprint is itself a collectible component; the explicit graph role refines its kind.
        const componentWithBlueprintRole = existing.kind === "component" && kind === "blueprint";
        if (existing.kind !== kind
            && (existing.kind === "blueprint" || kind === "blueprint")
            && !genericKinds.has(existing.kind)
            && !componentWithBlueprintRole) {
            issues.push({ severity: "warning", code: "identity-role-conflict", recordPath: evidence.recordPath, relatedPath: path, detail: `${existing.kind}->${kind}` });
        }
        const mergedName = role === 0 || role === 1
            ? (derivedBlueprintName ?? existing.displayName ?? displayName)
            : (existing.displayName ?? displayName);
        itemsByPath.set(path, {
            ...existing,
            displayName: mergedName,
            kind: kind === "blueprint"
                ? "blueprint"
                : existing.kind === "blueprint"
                    ? "blueprint"
                    : genericKinds.has(existing.kind) && !genericKinds.has(kind)
                        ? kind
                        : existing.kind,
            categories: [...new Set([...existing.categories, ...normalizeCategories(metadata?.categories, metadata?.category)])],
            aliases: [...existing.aliases, ...aliases].filter((alias, index, list) => list.findIndex((candidate) => candidate.value === alias.value && candidate.rationale === alias.rationale) === index),
            evidence: [...existing.evidence, ...metadataEvidence, evidence].filter((row, index, list) => list.findIndex((candidate) => JSON.stringify(candidate) === JSON.stringify(row)) === index),
        });
        return id;
    };

    const addRecipeForOutput = (outputPath: string, rawNode: RawCraftNode, nested: boolean): void => {
        const node = rawNode;
        const outputEvidence = makeEvidence(CRAFTING_DATASET, outputPath, nested ? "nested output" : "craftsByUUID key");
        const outputMetadata = metadataByPath.get(outputPath) ?? null;
        const outputDisplayName = usableDisplayName(outputMetadata?.name) ?? usableDisplayName(node.name);
        const outputId = ensureItem(outputPath, null, null, outputEvidence, node.name);
        if (!outputId) return;

        const componentRows = Array.isArray(node.components) ? node.components as RawCraftComponent[] : [];
        const blueprintCounts = new Map<string, number>();
        const ingredientCounts = new Map<string, number>();
        const nestedOutputs: Array<{ path: string; node: RawCraftNode }> = [];

        for (let index = 0; index < componentRows.length; index += 1) {
            const component = asRecord(componentRows[index]) as RawCraftComponent | null;
            if (!component) {
                issues.push({ severity: "error", code: "unknown-component-role", recordPath: outputPath });
                continue;
            }
            const componentPath = safeText(component.uniqueName);
            const roleNumber = safeNumber(component.componentType);
            const role = roleNumber === 0 || roleNumber === 1 || roleNumber === 2 ? roleNumber : null;
            const componentEvidence = makeEvidence(CRAFTING_DATASET, outputPath, `components[${index}].componentType`);
            if (role === null) {
                issues.push({ severity: "warning", code: "unknown-component-role", recordPath: outputPath, relatedPath: componentPath ?? undefined });
                if (componentPath && isLotusPath(componentPath)) ensureItem(componentPath, null, null, { ...componentEvidence, confidence: "unknown" }, component.name);
                continue;
            }

            const componentId = ensureItem(
                componentPath,
                role === 0 || role === 1 ? role : null,
                outputDisplayName,
                componentEvidence,
                component.name,
            );
            if (!componentId) continue;

            const neededCount = safePositiveInteger(component.neededCount);
            if (neededCount === null) {
                issues.push({ severity: "error", code: "invalid-component-count", recordPath: outputPath, relatedPath: componentPath ?? undefined });
            } else if (role === 0 || role === 1) {
                blueprintCounts.set(componentId, (blueprintCounts.get(componentId) ?? 0) + neededCount);
            } else {
                ingredientCounts.set(componentId, (ingredientCounts.get(componentId) ?? 0) + neededCount);
            }

            if (role === 2 && Array.isArray(component.components) && component.components.length > 0 && componentPath) {
                nestedOutputs.push({ path: componentPath, node: component as RawCraftNode });
            }
        }

        const outputQuantity = safePositiveInteger(node.num);
        if (outputQuantity === null) {
            issues.push({ severity: "error", code: "invalid-output-yield", recordPath: outputPath });
        } else {
            const recipeId = `alecaframe:${outputPath}`;
            const recipe: NormalizedRecipe = {
                id: recipeId,
                outputItemId: outputId,
                outputQuantity,
                runsPerAction: 1,
                blueprintRequirements: [...blueprintCounts.entries()].map(([itemId, count]) => ({
                    itemId: itemId as FarmingCatalogId,
                    count,
                    consumedOnBuild: getConsumeOnBuild(metadataByPath.get(itemId.slice("items:".length))),
                })).sort((a, b) => a.itemId.localeCompare(b.itemId)),
                ingredients: [...ingredientCounts.entries()].map(([itemId, count]) => ({ itemId: itemId as FarmingCatalogId, count }))
                    .sort((a, b) => a.itemId.localeCompare(b.itemId)),
                craftingCredits: safeNumber(node.credits) !== null && safeNumber(node.credits)! >= 0 ? safeNumber(node.credits) : null,
                craftingTimeSeconds: safeNumber(node.time) !== null && safeNumber(node.time)! >= 0 ? safeNumber(node.time) : null,
                prerequisites: [],
                evidence: [outputEvidence],
            };
            recipesById.set(recipeId, recipe);
            const outputItem = itemsByPath.get(outputPath);
            if (outputItem && (outputItem.kind === "unclassified" || outputItem.kind === "other")) {
                itemsByPath.set(outputPath, { ...outputItem, kind: "item" });
            }
        }

        for (const nestedOutput of nestedOutputs) {
            const nestedComponents = Array.isArray(nestedOutput.node.components) ? nestedOutput.node.components as RawCraftComponent[] : [];
            const hasExplicitBlueprint = nestedComponents.some((child) => child.componentType === 0 || child.componentType === 1);
            if (hasExplicitBlueprint) addRecipeForOutput(nestedOutput.path, nestedOutput.node, true);
            else issues.push({ severity: "warning", code: "nested-output-without-blueprint", recordPath: outputPath, relatedPath: nestedOutput.path });
        }
    };

    for (const [rawPath, rawNodeValue] of Object.entries(roots)) {
        const path = safeText(rawPath);
        const node = asRecord(rawNodeValue) as RawCraftNode | null;
        if (!path || !isLotusPath(path) || !node) {
            issues.push({ severity: "error", code: "invalid-root", recordPath: path ?? undefined });
            continue;
        }
        const nodePath = safeText(node.uniqueName);
        if (nodePath && nodePath !== path) {
            issues.push({ severity: "error", code: "root-identity-mismatch", recordPath: path, relatedPath: nodePath });
            continue;
        }
        addRecipeForOutput(path, node, false);
    }

    const sourceDatasets = [CRAFTING_DATASET, BASIC_DATASET, ...SOURCE_DATASETS.map((dataset) => `json/${dataset}.json`)];
    const data = NormalizedFarmingDataSchema.parse({
        schemaVersion: FARMING_DATA_SCHEMA_VERSION,
        sources: sourceDatasets.map((dataset) => ({ source: ITEM_SOURCE, dataset, sha256: input.sourceSha256 ?? null, licenseDisposition: "local-only" })),
        items: [...itemsByPath.values()].sort((a, b) => a.catalogId.localeCompare(b.catalogId)),
        recipes: [...recipesById.values()].sort((a, b) => a.outputItemId.localeCompare(b.outputItemId)),
        acquisitionRoutes: [],
    });

    return { data, issues };
}
