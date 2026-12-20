export type QuarantineReason =
    | "uncorroborated-secondary"
    | "invalid-source"
    | "retired-replaced"
    | "retired-obsolete"
    | "duplicate-alias";

export interface QuarantinedAcquisitionRoute {
    routeId: string;
    rewardItemId: string;
    rewardName: string;
    sourceId: string;
    sourceKind: string;
    reason: QuarantineReason;
    explanation: string;
    replacementSourceId?: string;
    originalSources: string[];
    originalDatasets: string[];
    originalTableId?: string;
    originalAvailability: string;
}

export interface AcquisitionQuarantineLedger {
    schemaVersion: 1;
    generatedBy: string;
    totalQuarantined: number;
    countsByReason: Record<QuarantineReason, number>;
    entries: QuarantinedAcquisitionRoute[];
}

export const ACQUISITION_QUARANTINE_PUBLIC_PATH = "data/acquisition-quarantine.v1.auto.json.gz";

export const QUARANTINE_REASONS: readonly QuarantineReason[] = [
    "uncorroborated-secondary",
    "invalid-source",
    "retired-replaced",
    "retired-obsolete",
    "duplicate-alias",
];

export const QUARANTINE_REASON_LABELS: Record<QuarantineReason, string> = {
    "uncorroborated-secondary": "Uncorroborated",
    "invalid-source": "Invalid source",
    "retired-replaced": "Replaced",
    "retired-obsolete": "Retired",
    "duplicate-alias": "Duplicate",
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isQuarantineReason(value: unknown): value is QuarantineReason {
    return typeof value === "string" && (QUARANTINE_REASONS as readonly string[]).includes(value);
}

function assertNonEmptyString(value: unknown, field: string): string {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new Error(`Invalid acquisition quarantine entry: "${field}" must be a non-empty string.`);
    }
    return value;
}

function assertString(value: unknown, field: string): string {
    if (typeof value !== "string") {
        throw new Error(`Invalid acquisition quarantine entry: "${field}" must be a string.`);
    }
    return value;
}

function assertStringArray(value: unknown, field: string): string[] {
    if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
        throw new Error(`Invalid acquisition quarantine entry: "${field}" must be an array of strings.`);
    }
    return [...value];
}

function createEmptyCounts(): Record<QuarantineReason, number> {
    return {
        "uncorroborated-secondary": 0,
        "invalid-source": 0,
        "retired-replaced": 0,
        "retired-obsolete": 0,
        "duplicate-alias": 0,
    };
}

export function parseAcquisitionQuarantineLedger(raw: unknown): AcquisitionQuarantineLedger {
    if (!isPlainObject(raw)) {
        throw new Error("Invalid acquisition quarantine ledger: expected an object root.");
    }
    if (raw.schemaVersion !== 1) {
        throw new Error(`Unsupported acquisition quarantine ledger schemaVersion: ${String(raw.schemaVersion)}.`);
    }
    if (typeof raw.generatedBy !== "string" || raw.generatedBy.trim().length === 0) {
        throw new Error("Invalid acquisition quarantine ledger: \"generatedBy\" must be a non-empty string.");
    }
    if (raw.totalQuarantined !== undefined && (typeof raw.totalQuarantined !== "number" || !Number.isFinite(raw.totalQuarantined) || raw.totalQuarantined < 0)) {
        throw new Error("Invalid acquisition quarantine ledger: \"totalQuarantined\" must be a non-negative number.");
    }
    if (raw.countsByReason !== undefined && !isPlainObject(raw.countsByReason)) {
        throw new Error("Invalid acquisition quarantine ledger: \"countsByReason\" must be an object.");
    }
    if (!Array.isArray(raw.entries)) {
        throw new Error("Invalid acquisition quarantine ledger: \"entries\" must be an array.");
    }

    const countsByReason = createEmptyCounts();
    const entries: QuarantinedAcquisitionRoute[] = [];

    for (const rawEntry of raw.entries) {
        if (!isPlainObject(rawEntry)) {
            throw new Error("Invalid acquisition quarantine entry: expected an object.");
        }
        if (!isQuarantineReason(rawEntry.reason)) {
            throw new Error(`Invalid acquisition quarantine entry reason: ${String(rawEntry.reason)}.`);
        }

        const entry: QuarantinedAcquisitionRoute = {
            routeId: assertNonEmptyString(rawEntry.routeId, "routeId"),
            rewardItemId: assertNonEmptyString(rawEntry.rewardItemId, "rewardItemId"),
            rewardName: assertString(rawEntry.rewardName, "rewardName"),
            sourceId: assertNonEmptyString(rawEntry.sourceId, "sourceId"),
            sourceKind: assertString(rawEntry.sourceKind, "sourceKind"),
            reason: rawEntry.reason,
            explanation: assertString(rawEntry.explanation, "explanation"),
            originalSources: assertStringArray(rawEntry.originalSources, "originalSources"),
            originalDatasets: assertStringArray(rawEntry.originalDatasets, "originalDatasets"),
            originalAvailability: assertString(rawEntry.originalAvailability, "originalAvailability"),
        };

        if (rawEntry.replacementSourceId !== undefined) {
            const replacement = assertString(rawEntry.replacementSourceId, "replacementSourceId");
            if (replacement.trim().length > 0) {
                entry.replacementSourceId = replacement;
            }
        }
        if (rawEntry.originalTableId !== undefined) {
            const tableId = assertString(rawEntry.originalTableId, "originalTableId");
            if (tableId.trim().length > 0) {
                entry.originalTableId = tableId;
            }
        }

        countsByReason[entry.reason] += 1;
        entries.push(entry);
    }

    return {
        schemaVersion: 1,
        generatedBy: raw.generatedBy,
        totalQuarantined: entries.length,
        countsByReason,
        entries,
    };
}

export interface FilterQuarantinedRoutesOptions {
    reason?: QuarantineReason | "all";
    query?: string;
}

export function filterQuarantinedRoutes(
    entries: readonly QuarantinedAcquisitionRoute[],
    options: FilterQuarantinedRoutesOptions = {},
): QuarantinedAcquisitionRoute[] {
    const reason = options.reason ?? "all";
    const query = (options.query ?? "").trim().toLowerCase();

    return entries.filter((entry) => {
        if (reason !== "all" && entry.reason !== reason) {
            return false;
        }
        if (!query) {
            return true;
        }
        if (entry.rewardName.toLowerCase().includes(query)) return true;
        if (entry.rewardItemId.toLowerCase().includes(query)) return true;
        if (entry.sourceId.toLowerCase().includes(query)) return true;
        if (entry.explanation.toLowerCase().includes(query)) return true;
        if (entry.replacementSourceId && entry.replacementSourceId.toLowerCase().includes(query)) return true;
        if (entry.originalDatasets.some((dataset) => dataset.toLowerCase().includes(query))) return true;
        if (entry.originalSources.some((source) => source.toLowerCase().includes(query))) return true;
        return false;
    });
}

export async function loadAcquisitionQuarantineLedger(): Promise<AcquisitionQuarantineLedger | null> {
    if (typeof fetch !== "function") {
        return null;
    }
    try {
        const rawBase = typeof import.meta !== "undefined" && import.meta.env?.BASE_URL
            ? import.meta.env.BASE_URL
            : "/";
        const baseUrl = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
        const response = await fetch(`${baseUrl}${ACQUISITION_QUARANTINE_PUBLIC_PATH}`);
        if (!response.ok) {
            return null;
        }

        const contentEncoding = response.headers?.get?.("content-encoding")?.trim().toLowerCase();
        let payload: unknown;
        if (contentEncoding && contentEncoding !== "identity") {
            payload = await response.json();
        } else if (response.body && typeof DecompressionStream !== "undefined") {
            const decompressed = response.body.pipeThrough(new DecompressionStream("gzip"));
            payload = await new Response(decompressed).json();
        } else {
            payload = await response.json();
        }

        return parseAcquisitionQuarantineLedger(payload);
    } catch {
        return null;
    }
}
