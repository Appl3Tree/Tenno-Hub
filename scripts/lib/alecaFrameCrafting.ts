import {
    FARMING_DATA_SCHEMA_VERSION,
    NormalizedFarmingDataSchema,
    type AcquisitionRoute,
    type CanonicalFarmingItem,
    type FarmingCatalogId,
    type NormalizedFarmingData,
    type NormalizedRecipe,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import { ALECA_FRAME_ITEM_CATEGORY_DATASETS } from "./alecaFrameCatalog";
import { resolveAlecaFrameMissionLocation } from "../../src/domain/items/alecaFrameMissionIdentity";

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
    /** Stable sync digest hook for browser Workers and the local Node adapter. */
    hashText?: (value: string) => string;
    onProgress?: (stage: string, counts: Record<string, number>) => void;
};

export type AlecaCraftingIssue = {
    severity: "error" | "warning";
    code: "invalid-root" | "invalid-path" | "invalid-catalog-root" | "invalid-category-array" | "invalid-category-row" | "missing-display-name" | "root-identity-mismatch" | "unknown-component-role" | "invalid-component-count" | "invalid-output-yield" | "nested-output-without-blueprint" | "identity-role-conflict" | "invalid-drop-row" | "unresolved-drop-reward" | "ambiguous-drop-reward" | "conflicting-acquisition-evidence";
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
        && Array.from(value).every((character) => character.charCodeAt(0) >= 32);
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

function mergeUnique<T>(existing: T[], additions: T[], keyOf: (value: T) => string): T[] {
    const output = [...existing];
    const seen = new Set(existing.map(keyOf));
    for (const value of additions) {
        const key = keyOf(value);
        if (seen.has(key)) continue;
        seen.add(key);
        output.push(value);
    }
    return output;
}

function evidenceProvenanceKey(evidence: SourceEvidence): string {
    // Keep a representative identity citation per source field. Row-level
    // reward evidence remains attached to each acquisition route, where its
    // exact record path is meaningful and must not be collapsed.
    return JSON.stringify([evidence.source, evidence.dataset, evidence.field, evidence.sourceUrl, evidence.confidence]);
}

function normalizeDropLabel(value: string): string {
    return value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

function parseDropQuantity(value: string): { label: string; quantity: number | null } {
    const normalized = value.replace(/\s+/g, " ").trim();
    const match = normalized.match(/^([\d,]+)\s*[xX]\s*(.+)$/);
    if (!match) return { label: normalized, quantity: null };
    const quantity = Number(match[1]!.replace(/,/g, ""));
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || !match[2]!.trim()) return { label: normalized, quantity: null };
    return { label: match[2]!.trim(), quantity };
}

function fallbackStableHash(value: string): string {
    // Two independent 64-bit FNV-1a lanes give deterministic 128-bit IDs in
    // browsers without importing Node crypto into the Worker bundle.
    const mask = 0xffffffffffffffffn;
    const hashLane = (seed: bigint): string => {
        let hash = seed;
        for (let index = 0; index < value.length; index += 1) {
            hash ^= BigInt(value.charCodeAt(index));
            hash = (hash * 0x100000001b3n) & mask;
        }
        return hash.toString(16).padStart(16, "0");
    };
    return hashLane(0xcbf29ce484222325n) + hashLane(0x84222325cbf29ce4n);
}

function stableLocalRouteId(key: unknown, hashText: (value: string) => string): string {
    return `local-route:${hashText(JSON.stringify(key)).slice(0, 24)}`;
}

function stableLocalSourceId(kind: string, value: string, hashText: (value: string) => string): string {
    const hash = hashText(`${kind}\0${value}`).slice(0, 20);
    return `alecaframe:${kind}:${hash}`;
}

function readRelicRefinement(record: Record<string, unknown>): AcquisitionRoute["context"]["refinement"] {
    const candidates = [record.refinement, record.relicState, record.state, record.name];
    for (const value of candidates) {
        const text = safeText(value);
        if (!text) continue;
        const match = text.match(/\b(Intact|Exceptional|Flawless|Radiant)\b/i);
        if (match) return match[1]!.toLowerCase() as NonNullable<AcquisitionRoute["context"]["refinement"]>;
    }
    return undefined;
}

function parseRelicIdentity(value: unknown): { key: string; refinement: NonNullable<AcquisitionRoute["context"]["refinement"]> } | null {
    const text = safeText(value);
    const match = text?.match(/^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)(?:\s+Relic)?(?:\s+(Intact|Exceptional|Flawless|Radiant)|\s*\((Intact|Exceptional|Flawless|Radiant)\))?$/i);
    if (!match) return null;
    const refinement = (match[3] ?? match[4] ?? "Intact").toLowerCase() as NonNullable<AcquisitionRoute["context"]["refinement"]>;
    return { key: `${match[1]!.toLowerCase()} ${match[2]!.toLowerCase()}`, refinement };
}

function readAlecaPercent(value: unknown, field: string): AcquisitionRoute["chance"] {
    const percent = typeof value === "number"
        ? value
        : typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())
            ? Number(value)
            : Number.NaN;
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        return { kind: "unknown", reason: `AlecaFrame ${field} has no valid percentage value.` };
    }
    return { kind: "known", value: percent / 100, semantics: "table-slot" };
}

export function normalizeAlecaFrameCrafting(input: AlecaCraftingInput): AlecaCraftingNormalizationResult {
    const issues: AlecaCraftingIssue[] = [];
    const roots = asRecord(input.craftsByUUID);
    const basicRoot = asRecord(input.basicByPath);
    const basicItems = asRecord(basicRoot?.items) ?? basicRoot;
    const categoryItems = input.categoryItemsByDataset ?? {};
    const hashText = input.hashText ?? fallbackStableHash;
    const report = (stage: string, counts: Record<string, number>): void => input.onProgress?.(stage, counts);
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
            aliases: mergeUnique(existing.aliases, aliases, (row) => `${row.value}\0${row.evidence.dataset}`),
            evidence: mergeUnique(existing.evidence, [...metadataEvidence, evidence], evidenceProvenanceKey),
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
    report("catalog-items", { items: itemsByPath.size, categories: Object.keys(categoryItems).length });

    const relicRecordsByPath = new Map<string, Record<string, unknown>>();
    for (const rawRelic of categoryItems.Relics ?? []) {
        const relicRecord = asRecord(rawRelic);
        const relicPath = safeText(relicRecord?.uniqueName);
        if (!relicRecord || !relicPath || !isLotusPath(relicPath)) continue;
        relicRecordsByPath.set(relicPath, relicRecord);
        if (!Array.isArray(relicRecord.rewards)) continue;
        for (const rawReward of relicRecord.rewards) {
            const reward = asRecord(rawReward);
            const rewardItem = asRecord(reward?.item);
            const rewardPath = safeText(rewardItem?.uniqueName);
            if (!rewardPath || !isLotusPath(rewardPath)) continue;
            const rewardName = usableDisplayName(rewardItem?.name);
            const rewardKind: CanonicalFarmingItem["kind"] = rewardPath.startsWith("/Lotus/Upgrades/Mods/") ? "mod" : "unclassified";
            addCatalogItem(
                rewardPath,
                rewardName,
                rewardKind,
                null,
                makeEvidence("json/Relics.json", relicPath, "rewards[].item.uniqueName", "verified"),
            );
        }
    }
    const intactRelicPathsByKey = new Map<string, Set<string>>();
    for (const [relicPath, relicRecord] of relicRecordsByPath) {
        const identity = parseRelicIdentity(relicRecord.name);
        if (!identity || identity.refinement !== "intact") continue;
        const paths = intactRelicPathsByKey.get(identity.key) ?? new Set<string>();
        paths.add(relicPath);
        intactRelicPathsByKey.set(identity.key, paths);
    }
    report("relic-index", { relics: relicRecordsByPath.size, intactRelicKeys: intactRelicPathsByKey.size });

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
            aliases: mergeUnique(existing.aliases, aliases, (alias) => `${alias.value}\0${alias.rationale}`),
            evidence: mergeUnique(existing.evidence, [...metadataEvidence, evidence], evidenceProvenanceKey),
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
    report("recipes", { items: itemsByPath.size, recipes: recipesById.size });

    const aliasesByLabel = new Map<string, Map<string, CanonicalFarmingItem>>();
    for (const item of itemsByPath.values()) {
        const labels = [item.displayName, ...item.aliases.map((alias) => alias.value)].filter((label): label is string => Boolean(label));
        for (const label of labels) {
            const key = normalizeDropLabel(label);
            const candidates = aliasesByLabel.get(key) ?? new Map<string, CanonicalFarmingItem>();
            candidates.set(item.catalogId, item);
            aliasesByLabel.set(key, candidates);
        }
    }

    const acquisitionRoutes: AcquisitionRoute[] = [];
    for (const dataset of SOURCE_DATASETS) {
        const categoryRows = categoryItems[dataset];
        if (!Array.isArray(categoryRows)) continue;
        const routeCountBeforeDataset = acquisitionRoutes.length;
        for (let recordIndex = 0; recordIndex < categoryRows.length; recordIndex += 1) {
            const record = asRecord(categoryRows[recordIndex]);
            const recordPath = safeText(record?.uniqueName);
            const drops = record?.drops;
            if (!Array.isArray(drops)) continue;
            for (let dropIndex = 0; dropIndex < drops.length; dropIndex += 1) {
                const drop = asRecord(drops[dropIndex]);
                const rawRewardLabel = safeText(drop?.type);
                if (!drop || !rawRewardLabel) {
                    issues.push({ severity: "warning", code: "invalid-drop-row" });
                    continue;
                }

                const parsed = parseDropQuantity(rawRewardLabel);
                let rewardLabel = parsed.label;
                let quantity = parsed.quantity;
                let candidates = aliasesByLabel.get(normalizeDropLabel(rewardLabel));
                if ((!candidates || candidates.size === 0) && quantity === null) {
                    const leadingQuantity = rewardLabel.match(/^([\d,]+)\s+(.+)$/);
                    if (leadingQuantity) {
                        const parsedQuantity = Number(leadingQuantity[1]!.replace(/,/g, ""));
                        const quantityCandidates = aliasesByLabel.get(normalizeDropLabel(leadingQuantity[2]!));
                        if (Number.isSafeInteger(parsedQuantity) && parsedQuantity > 0 && quantityCandidates?.size === 1) {
                            rewardLabel = leadingQuantity[2]!.trim();
                            quantity = parsedQuantity;
                            candidates = quantityCandidates;
                        }
                    }
                }

                let rewardCandidate: CanonicalFarmingItem | null = null;
                let blueprintLinkEvidence: SourceEvidence | null = null;
                if (recordPath && normalizeDropLabel(rewardLabel).endsWith(" blueprint")) {
                    const ownerLabels = [
                        safeText(record?.name),
                        usableDisplayName(metadataByPath.get(recordPath)?.name),
                        itemsByPath.get(recordPath)?.displayName ?? null,
                    ].filter((label): label is string => Boolean(label));
                    const recipe = recipesById.get(`alecaframe:${recordPath}`);
                    const blueprintRequirements = recipe?.blueprintRequirements ?? [];
                    if (ownerLabels.some((label) => normalizeDropLabel(label) === normalizeDropLabel(rewardLabel))
                        && blueprintRequirements.length === 1) {
                        const blueprintId = blueprintRequirements[0]!.itemId;
                        const blueprint = itemsByPath.get(blueprintId.slice("items:".length));
                        if (blueprint?.kind === "blueprint") {
                            rewardCandidate = blueprint;
                            blueprintLinkEvidence = makeEvidence(
                                CRAFTING_DATASET,
                                recordPath,
                                "explicit recipe blueprint requirement",
                                "verified",
                            );
                        }
                    }
                }

                if (!rewardCandidate) {
                    if (candidates?.size === 1) rewardCandidate = [...candidates.values()][0]!;
                    else {
                        issues.push({ severity: "warning", code: candidates && candidates.size > 1 ? "ambiguous-drop-reward" : "unresolved-drop-reward" });
                        continue;
                    }
                }

                const sourceRelicPath = safeText(drop.uniqueName);
                const sourceRelic = sourceRelicPath ? itemsByPath.get(sourceRelicPath) : null;
                const isRelicSource = sourceRelic?.categories.includes("Relics") === true;
                const sourceRelicRecord = isRelicSource && sourceRelicPath ? relicRecordsByPath.get(sourceRelicPath) : undefined;
                const sourceRelicIdentity = sourceRelicRecord ? parseRelicIdentity(sourceRelicRecord.name) : null;
                const refinement = (sourceRelicRecord ? readRelicRefinement(sourceRelicRecord) : undefined)
                    ?? sourceRelicIdentity?.refinement;
                const matchingBasePaths = sourceRelicIdentity ? intactRelicPathsByKey.get(sourceRelicIdentity.key) : undefined;
                const baseRelicId = sourceRelicRecord && typeof sourceRelicRecord.baseRelicUniqueName === "string"
                    && itemsByPath.has(sourceRelicRecord.baseRelicUniqueName)
                    ? itemsByPath.get(sourceRelicRecord.baseRelicUniqueName)!.catalogId
                    : matchingBasePaths?.size === 1
                        ? itemsByPath.get([...matchingBasePaths][0]!)?.catalogId
                        : undefined;
                const locationLabel = safeText(drop.location);
                const mission = isRelicSource ? null : resolveAlecaFrameMissionLocation(locationLabel);
                const sourceId = mission?.sourceId ?? (isRelicSource && sourceRelicPath
                    ? stableLocalSourceId("relic", sourceRelicPath, hashText)
                    : locationLabel
                    ? stableLocalSourceId("location", `${dataset}:${locationLabel}`, hashText)
                        : "alecaframe:unknown");
                const routeContext: AcquisitionRoute["context"] = {
                    ...mission?.context,
                    tableId: isRelicSource && sourceRelicPath ? `relic-opening/${sourceRelicPath}` : `json/${dataset}.json`,
                    ...(locationLabel && !isRelicSource ? { locationLabel } : {}),
                    ...(isRelicSource && sourceRelic ? { variant: sourceRelic.displayName ?? sourceRelic.lotusPath } : {}),
                    ...(refinement ? { refinement } : {}),
                    ...(baseRelicId ? { baseRelicId } : {}),
                };
                const recordEvidencePath = recordPath && isLotusPath(recordPath) ? recordPath : null;
                if (!recordEvidencePath) {
                    issues.push({ severity: "warning", code: "invalid-drop-row" });
                    continue;
                }
                const evidence = [
                    makeEvidence(`json/${dataset}.json`, recordEvidencePath, `drops[${dropIndex}].type`, "verified"),
                    rewardCandidate.evidence[0] ?? makeEvidence(`json/${dataset}.json`, recordEvidencePath, `drops[${dropIndex}].type`, "inferred"),
                    ...(blueprintLinkEvidence ? [blueprintLinkEvidence] : []),
                    ...(locationLabel ? [makeEvidence(`json/${dataset}.json`, recordEvidencePath, `drops[${dropIndex}].location`, "verified")] : []),
                    ...(typeof drop.chance === "number" || typeof drop.chance === "string"
                        ? [makeEvidence(`json/${dataset}.json`, recordEvidencePath, `drops[${dropIndex}].chance`, "verified")]
                        : []),
                    ...(safeText(drop.rarity) ? [makeEvidence(`json/${dataset}.json`, recordEvidencePath, `drops[${dropIndex}].rarity`, "verified")] : []),
                    ...(sourceRelicPath ? [makeEvidence(`json/${dataset}.json`, recordEvidencePath, `drops[${dropIndex}].uniqueName`, isRelicSource ? "verified" : "unknown")] : []),
                ];
                const route: AcquisitionRoute = {
                    id: stableLocalRouteId({ dataset, recordPath: recordEvidencePath, recordIndex, dropIndex, rewardItemId: rewardCandidate.catalogId, sourceId, quantity }, hashText),
                    rewardItemId: rewardCandidate.catalogId,
                    rewardAlias: {
                        value: rawRewardLabel,
                        scope: "exact-source",
                        sourceDataset: `json/${dataset}.json`,
                        rationale: blueprintLinkEvidence
                            ? "The source reward label exactly matches the enclosing output's name, and that exact output recipe requires one explicitly identified blueprint; the reward was joined to that blueprint edge."
                            : "The source reward label matched one exact local catalog alias; ambiguous and unmatched labels were left unresolved and the enclosing record was not used as the reward identity.",
                        evidence: blueprintLinkEvidence ?? rewardCandidate.evidence[0] ?? evidence[0]!,
                    },
                    sourceId,
                    sourceKind: isRelicSource ? "relic" : mission ? "mission" : "unknown",
                    context: routeContext,
                    quantityMin: quantity,
                    quantityMax: quantity,
                    chance: { kind: "unknown", reason: "AlecaFrame category drop rows do not document the probability unit and roll semantics required for normalization." },
                    inputDisposition: isRelicSource ? "known" : "unknown",
                    inputs: isRelicSource && sourceRelic ? [{ itemId: sourceRelic.catalogId, count: 1 }] : [],
                    costsDisposition: "unknown",
                    costs: [],
                    prerequisitesDisposition: "unknown",
                    prerequisites: [],
                    availability: "unknown",
                    evidence,
                };
                acquisitionRoutes.push(route);
            }
        }
        report(`category-drops:${dataset}`, { rows: categoryRows.length, routes: acquisitionRoutes.length - routeCountBeforeDataset });
    }
    report("category-drops-complete", { routes: acquisitionRoutes.length });

    for (const [relicPath, relicRecord] of relicRecordsByPath) {
        const relicItem = itemsByPath.get(relicPath);
        if (!relicItem) continue;
        const identity = parseRelicIdentity(relicRecord.name);
        const refinement = (readRelicRefinement(relicRecord) ?? identity?.refinement);
        const matchingBasePaths = identity ? intactRelicPathsByKey.get(identity.key) : undefined;
        const baseRelicId = typeof relicRecord.baseRelicUniqueName === "string"
            && itemsByPath.has(relicRecord.baseRelicUniqueName)
            ? itemsByPath.get(relicRecord.baseRelicUniqueName)!.catalogId
            : matchingBasePaths?.size === 1
                ? itemsByPath.get([...matchingBasePaths][0]!)?.catalogId
                : undefined;
        const sourceId = stableLocalSourceId("relic", relicPath, hashText);
        const relicContext: AcquisitionRoute["context"] = {
            tableId: `relic-opening/${relicPath}`,
            variant: relicItem.displayName ?? relicPath,
            ...(refinement ? { refinement } : {}),
            ...(baseRelicId ? { baseRelicId } : {}),
        };

        if (Array.isArray(relicRecord.rewards)) {
            for (let rewardIndex = 0; rewardIndex < relicRecord.rewards.length; rewardIndex += 1) {
                const reward = asRecord(relicRecord.rewards[rewardIndex]);
                const rewardItem = asRecord(reward?.item);
                const rewardPath = safeText(rewardItem?.uniqueName);
                if (!reward || !rewardItem || !rewardPath || !isLotusPath(rewardPath)) {
                    issues.push({ severity: "warning", code: "unresolved-drop-reward" });
                    continue;
                }
                const rewardCandidate = itemsByPath.get(rewardPath);
                if (!rewardCandidate) {
                    issues.push({ severity: "warning", code: "unresolved-drop-reward" });
                    continue;
                }
                const rewardName = safeText(rewardItem.name) ?? rewardCandidate.displayName ?? rewardPath;
                const parsed = parseDropQuantity(rewardName);
                const rewardEvidence = makeEvidence("json/Relics.json", relicPath, `rewards[${rewardIndex}].item.uniqueName`, "verified");
                const route: AcquisitionRoute = {
                    id: stableLocalRouteId({ dataset: "json/Relics.json", relicPath, rewardIndex, rewardPath, sourceId, refinement }, hashText),
                    rewardItemId: rewardCandidate.catalogId,
                    rewardAlias: {
                        value: rewardName,
                        scope: "exact-source",
                        sourceDataset: "json/Relics.json",
                        rationale: "Relics.json supplies the reward's exact Lotus path in rewards[].item.uniqueName; no display-name identity join is used.",
                        evidence: rewardEvidence,
                    },
                    sourceId,
                    sourceKind: "relic",
                    context: relicContext,
                    quantityMin: parsed.quantity,
                    quantityMax: parsed.quantity,
                    chance: readAlecaPercent(reward.chance, "Relics.json rewards[].chance"),
                    inputDisposition: "known",
                    inputs: [{ itemId: relicItem.catalogId, count: 1 }],
                    costsDisposition: refinement && refinement !== "intact" ? "unknown" : "none",
                    costs: [],
                    prerequisitesDisposition: "unknown",
                    prerequisites: [],
                    availability: "unknown",
                    evidence: [
                        rewardEvidence,
                        ...(typeof reward.chance === "number" || typeof reward.chance === "string"
                            ? [makeEvidence("json/Relics.json", relicPath, `rewards[${rewardIndex}].chance`, "verified")]
                            : []),
                        ...(safeText(reward.rarity)
                            ? [makeEvidence("json/Relics.json", relicPath, `rewards[${rewardIndex}].rarity`, "verified")]
                            : []),
                        rewardCandidate.evidence[0] ?? rewardEvidence,
                    ],
                };
                acquisitionRoutes.push(route);
            }
        }

        if (Array.isArray(relicRecord.locations)) {
            for (let locationIndex = 0; locationIndex < relicRecord.locations.length; locationIndex += 1) {
                const locationRow = relicRecord.locations[locationIndex];
                const locationLabel = typeof locationRow === "string"
                    ? safeText(locationRow)
                    : safeText(asRecord(locationRow)?.location);
                if (!locationLabel) continue;
                const locationSourceId = stableLocalSourceId("location", locationLabel, hashText);
                const locationEvidence = makeEvidence("json/Relics.json", relicPath, `locations[${locationIndex}]`, "verified");
                acquisitionRoutes.push({
                    id: stableLocalRouteId({ dataset: "json/Relics.json", relicPath, locationIndex, locationLabel, sourceId: locationSourceId }, hashText),
                    rewardItemId: relicItem.catalogId,
                    rewardAlias: {
                        value: relicItem.displayName ?? relicPath,
                        scope: "exact-source",
                        sourceDataset: "json/Relics.json",
                        rationale: "The relic record's exact Lotus path identifies the relic item; locations[] is retained as its acquisition-source label.",
                        evidence: makeEvidence("json/Relics.json", relicPath, "uniqueName", "verified"),
                    },
                    sourceId: locationSourceId,
                    sourceKind: "unknown",
                    context: {
                        tableId: `relic-location/${relicPath}`,
                        locationLabel,
                        variant: relicItem.displayName ?? relicPath,
                        ...(refinement ? { refinement } : {}),
                        ...(baseRelicId ? { baseRelicId } : {}),
                    },
                    quantityMin: null,
                    quantityMax: null,
                    chance: { kind: "unknown", reason: "AlecaFrame relic locations do not document the probability unit and roll semantics required for normalization." },
                    inputDisposition: "unknown",
                    inputs: [],
                    costsDisposition: "unknown",
                    costs: [],
                    prerequisitesDisposition: "unknown",
                    prerequisites: [],
                    availability: "unknown",
                    evidence: [locationEvidence, makeEvidence("json/Relics.json", relicPath, "uniqueName", "verified")],
                });
            }
        }
    }
    report("relic-routes", { routes: acquisitionRoutes.length, relics: relicRecordsByPath.size });

    const reconciledRoutes: AcquisitionRoute[] = [];
    const candidateRouteIndices = new Map<string, number[]>();
    const isExactRelicReward = (route: AcquisitionRoute): boolean => route.evidence.some((row) =>
        row.dataset === "json/Relics.json" && row.field?.startsWith("rewards[") === true);
    const isCategoryDrop = (route: AcquisitionRoute): boolean => route.evidence.some((row) =>
        row.dataset.startsWith("json/") && row.field?.startsWith("drops[") === true);
    for (const route of acquisitionRoutes) {
        if (route.sourceKind !== "relic" || (!isExactRelicReward(route) && !isCategoryDrop(route))) {
            reconciledRoutes.push(route);
            continue;
        }
        const semanticKey = JSON.stringify({
            rewardItemId: route.rewardItemId,
            sourceId: route.sourceId,
            sourceKind: route.sourceKind,
            context: route.context,
            quantityMin: route.quantityMin,
            quantityMax: route.quantityMax,
            inputs: route.inputs,
        });
        const indices = candidateRouteIndices.get(semanticKey) ?? [];
        const matchingIndex = indices.find((index) => {
            const existing = reconciledRoutes[index]!;
            return (isExactRelicReward(existing) && isCategoryDrop(route))
                || (isCategoryDrop(existing) && isExactRelicReward(route));
        });
        if (matchingIndex === undefined) {
            indices.push(reconciledRoutes.length);
            candidateRouteIndices.set(semanticKey, indices);
            reconciledRoutes.push(route);
            continue;
        }

        const existing = reconciledRoutes[matchingIndex]!;
        const primary = isExactRelicReward(route) ? route : existing;
        const secondary = primary === route ? existing : route;
        const chanceConflict = existing.chance.kind !== "unknown"
            && route.chance.kind !== "unknown"
            && JSON.stringify(existing.chance) !== JSON.stringify(route.chance);
        if (chanceConflict) issues.push({ severity: "warning", code: "conflicting-acquisition-evidence" });
        const chance = chanceConflict
            ? { kind: "unknown" as const, reason: "Conflicting AlecaFrame representations describe different probabilities for the same exact relic reward route." }
            : primary.chance.kind !== "unknown"
                ? primary.chance
                : secondary.chance;
        const uniqueEvidence = [...primary.evidence, ...secondary.evidence]
            .filter((row, index, list) => list.findIndex((candidate) => JSON.stringify(candidate) === JSON.stringify(row)) === index);
        reconciledRoutes[matchingIndex] = {
            ...primary,
            chance,
            inputDisposition: primary.inputDisposition === "known" ? primary.inputDisposition : secondary.inputDisposition,
            costsDisposition: primary.costsDisposition !== "unknown" ? primary.costsDisposition : secondary.costsDisposition,
            prerequisitesDisposition: primary.prerequisitesDisposition !== "unknown" ? primary.prerequisitesDisposition : secondary.prerequisitesDisposition,
            availability: primary.availability !== "unknown" ? primary.availability : secondary.availability,
            evidence: uniqueEvidence,
        };
    }
    report("routes-reconciled", { routes: reconciledRoutes.length, issues: issues.length });

    const sourceDatasets = [CRAFTING_DATASET, BASIC_DATASET, ...SOURCE_DATASETS.map((dataset) => `json/${dataset}.json`)];
    report("schema-validation-start", { items: itemsByPath.size, recipes: recipesById.size, routes: reconciledRoutes.length });
    const data = NormalizedFarmingDataSchema.parse({
        schemaVersion: FARMING_DATA_SCHEMA_VERSION,
        sources: sourceDatasets.map((dataset) => ({ source: ITEM_SOURCE, dataset, sha256: input.sourceSha256 ?? null, licenseDisposition: "local-only" })),
        items: [...itemsByPath.values()].sort((a, b) => a.catalogId.localeCompare(b.catalogId)),
        recipes: [...recipesById.values()].sort((a, b) => a.outputItemId.localeCompare(b.outputItemId)),
        acquisitionRoutes: reconciledRoutes.sort((a, b) => a.id.localeCompare(b.id)),
    });
    report("schema-validation-complete", { items: data.items.length, recipes: data.recipes.length, routes: data.acquisitionRoutes.length });

    return { data, issues };
}
