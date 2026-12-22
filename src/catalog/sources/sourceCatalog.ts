import { SYNDICATE_SOURCE_IDS } from "../../domain/syndicates/vendorAcquisition";
import { SY } from "../../domain/ids/syndicateIds";
import { PR } from "../../domain/ids/prereqIds";
import compiledSources from "../../data/_generated/farming-source-catalog.v1.auto.json";
import farmingSourceOverrides from "../../data/_generated/farming-source-overrides.v1.auto.json";
import { normalizeSourceId, type SourceId } from "../../domain/ids/sourceIds";

export type Source = { id: SourceId; label: string; type: "drop" | "crafting" | "vendor" | "other"; prereqIds?: string[] };
export type RawSource = { id: string; label: string; type?: Source["type"]; prereqIds?: string[] };
export const SOURCE_INDEX_BASE = compiledSources.byId as Record<SourceId, Source>;
export const SOURCE_CATALOG: RawSource[] = Array.isArray((compiledSources as { catalog?: unknown }).catalog)
    ? ((compiledSources as { catalog: RawSource[] }).catalog)
    : (Object.values(SOURCE_INDEX_BASE) as RawSource[]);
type GeneratedSourceOverride = {
    id: string;
    operation: "add" | "remove" | "replace";
    targetKey: string;
    value?: unknown;
};

function applyGeneratedSourceOverrides(
    base: Record<SourceId, Source>,
    raw: unknown,
): Record<SourceId, Source> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error("Generated Farming Planner source overrides have an invalid root.");
    }
    const document = raw as { schemaVersion?: unknown; overrides?: unknown };
    if (document.schemaVersion !== 1 || !Array.isArray(document.overrides)) {
        throw new Error("Generated Farming Planner source overrides have an unsupported schema.");
    }
    const index = { ...base };
    for (const rawOverride of document.overrides) {
        if (!rawOverride || typeof rawOverride !== "object" || Array.isArray(rawOverride)) {
            throw new Error("Generated Farming Planner source override is not an object.");
        }
        const override = rawOverride as GeneratedSourceOverride;
        const targetKey = normalizeSourceId(override.targetKey);
        const current = index[targetKey];
        if (override.operation === "add" && current) {
            throw new Error(`Generated source override ${override.id} adds an existing source: ${targetKey}`);
        }
        if (override.operation !== "add" && !current) {
            throw new Error(`Generated source override ${override.id} targets a missing source: ${targetKey}`);
        }
        if (override.operation === "remove") {
            delete index[targetKey];
            continue;
        }
        const value = override.value;
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new Error(`Generated source override ${override.id} has no source record value.`);
        }
        const source = value as Partial<Source>;
        if (source.id !== targetKey || typeof source.label !== "string" || !source.label.trim()) {
            throw new Error(`Generated source override ${override.id} has an invalid source record.`);
        }
        if (!["drop", "crafting", "vendor", "other"].includes(source.type ?? "")) {
            throw new Error(`Generated source override ${override.id} has an invalid source type.`);
        }
        index[targetKey] = source as Source;
    }
    return index;
}

const accountVendorSources = Object.entries(SYNDICATE_SOURCE_IDS).map(([id, sourceId]) => ({
    id: normalizeSourceId(sourceId), label: "Syndicate Vendor: " + id.replace(/^syndicate_/, "").replaceAll("_", " "),
    type: "vendor" as const, ...([SY.FORNAX_ALLIANCE, SY.CLEAVING_GLAIVE].includes(id as never) ? { prereqIds: [PR.TAU_QUEST] } : {})
}));
export const SOURCE_INDEX = applyGeneratedSourceOverrides({ ...SOURCE_INDEX_BASE,
    ...Object.fromEntries(accountVendorSources.filter(source => !SOURCE_INDEX_BASE[source.id]).map(source => [source.id, source]))
}, farmingSourceOverrides);
export const SOURCES: Source[] = Object.values(SOURCE_INDEX);
