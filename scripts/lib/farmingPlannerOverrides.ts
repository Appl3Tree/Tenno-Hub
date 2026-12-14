import { createHash } from "node:crypto";
import { z } from "zod";

export const FARMING_OVERRIDE_ENTITY_KINDS = [
    "item",
    "alias",
    "recipe",
    "source",
    "prerequisite",
    "route",
] as const;

const FarmingOverrideEvidenceSchema = z.object({
    source: z.enum(["official", "alecaframe", "wiki", "wfcd", "public-export", "overframe", "maintainer"]),
    dataset: z.string().min(1),
    recordKey: z.string().min(1),
    field: z.string().min(1),
    sourceUrl: z.string().url().optional(),
    confidence: z.enum(["verified", "inferred", "uncertain"]),
});

const FarmingOverrideSchema = z.object({
    id: z.string().regex(/^[a-z0-9][a-z0-9._/-]*$/i),
    entity: z.enum(FARMING_OVERRIDE_ENTITY_KINDS),
    operation: z.enum(["add", "remove", "replace"]),
    targetKey: z.string().min(1),
    scope: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).refine(
        (scope) => Object.keys(scope).length > 0,
        "An override must declare at least one exact scope field.",
    ),
    rationale: z.string().trim().min(16),
    evidence: z.array(FarmingOverrideEvidenceSchema).min(1),
    expectedBeforeSha256: z.string().regex(/^[0-9a-f]{64}$/i).optional(),
    value: z.unknown().optional(),
}).superRefine((override, context) => {
    if (override.operation === "add") {
        if (override.expectedBeforeSha256) {
            context.addIssue({ code: "custom", path: ["expectedBeforeSha256"], message: "Add operations must target an absent record and cannot declare a prior hash." });
        }
        if (override.value === undefined) {
            context.addIssue({ code: "custom", path: ["value"], message: "Add operations require a replacement record value." });
        }
        return;
    }
    if (!override.expectedBeforeSha256) {
        context.addIssue({ code: "custom", path: ["expectedBeforeSha256"], message: "Remove and replace operations require the expected current-record SHA-256." });
    }
    if (override.operation === "remove" && override.value !== undefined) {
        context.addIssue({ code: "custom", path: ["value"], message: "Remove operations cannot carry a replacement value." });
    }
    if (override.operation === "replace" && override.value === undefined) {
        context.addIssue({ code: "custom", path: ["value"], message: "Replace operations require a replacement record value." });
    }
});

export const FarmingPlannerOverrideSetSchema = z.object({
    schemaVersion: z.literal(1),
    revision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    overrides: z.array(FarmingOverrideSchema),
}).superRefine((document, context) => {
    const seen = new Set<string>();
    for (const [index, override] of document.overrides.entries()) {
        if (seen.has(override.id)) {
            context.addIssue({ code: "custom", path: ["overrides", index, "id"], message: `Duplicate override id: ${override.id}` });
        }
        seen.add(override.id);
    }
});

export type FarmingPlannerOverrideSet = z.infer<typeof FarmingPlannerOverrideSetSchema>;
export type FarmingPlannerOverride = FarmingPlannerOverrideSet["overrides"][number];
export type FarmingPlannerOverrideStatus = "applied" | "stale";

export type FarmingPlannerOverrideDiagnostic = {
    id: string;
    entity: FarmingPlannerOverride["entity"];
    operation: FarmingPlannerOverride["operation"];
    targetKey: string;
    status: FarmingPlannerOverrideStatus;
    message: string;
};

export type FarmingPlannerOverrideCollections = Partial<Record<
    FarmingPlannerOverride["entity"],
    Record<string, unknown>
>>;

function stableJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
    }
    return JSON.stringify(value) ?? "null";
}

export function farmingOverrideValueSha256(value: unknown): string {
    return createHash("sha256").update(stableJson(value)).digest("hex");
}

function readScopeValue(record: unknown, path: string): unknown {
    let current: unknown = record;
    for (const part of path.split(".")) {
        if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
        current = (current as Record<string, unknown>)[part];
    }
    return current;
}

function scopeMatches(record: unknown, scope: Record<string, string | number | boolean>): boolean {
    return Object.entries(scope).every(([path, expected]) => readScopeValue(record, path) === expected);
}

export function applyFarmingPlannerOverrides(
    inputCollections: FarmingPlannerOverrideCollections,
    rawOverrideSet: unknown,
    options: { onlyEntities?: readonly FarmingPlannerOverride["entity"][] } = {},
): {
    collections: FarmingPlannerOverrideCollections;
    diagnostics: FarmingPlannerOverrideDiagnostic[];
} {
    const overrideSet = FarmingPlannerOverrideSetSchema.parse(rawOverrideSet);
    const collections: FarmingPlannerOverrideCollections = {};
    for (const entity of FARMING_OVERRIDE_ENTITY_KINDS) {
        const input = inputCollections[entity];
        if (input) collections[entity] = { ...input };
    }

    const diagnostics: FarmingPlannerOverrideDiagnostic[] = [];
    const includedEntities = new Set(options.onlyEntities ?? FARMING_OVERRIDE_ENTITY_KINDS);
    for (const override of overrideSet.overrides) {
        if (!includedEntities.has(override.entity)) continue;
        const collection = collections[override.entity];
        const current = collection?.[override.targetKey];
        let message = "";
        if (!collection) message = `No ${override.entity} collection was supplied.`;
        else if (override.operation === "add" && current !== undefined) message = "The target already exists; the add no longer applies.";
        else if (override.operation !== "add" && current === undefined) message = "The target no longer exists.";
        else if (override.operation !== "add" && farmingOverrideValueSha256(current) !== override.expectedBeforeSha256) message = "The target changed since this override was reviewed.";
        else if (override.operation !== "add" && !scopeMatches(current, override.scope)) message = "The target no longer matches the declared scope.";
        else if (override.operation === "add" && !scopeMatches(override.value, override.scope)) message = "The new record does not match the declared scope.";
        else if (override.operation === "replace" && !scopeMatches(override.value, override.scope)) message = "The replacement record does not match the declared scope.";

        if (message) {
            diagnostics.push({
                id: override.id,
                entity: override.entity,
                operation: override.operation,
                targetKey: override.targetKey,
                status: "stale",
                message,
            });
            continue;
        }

        if (override.operation === "remove") delete collection![override.targetKey];
        else collection![override.targetKey] = override.value;
        diagnostics.push({
            id: override.id,
            entity: override.entity,
            operation: override.operation,
            targetKey: override.targetKey,
            status: "applied",
            message: "Applied after source reconciliation.",
        });
    }

    return { collections, diagnostics };
}
