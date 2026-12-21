// src/domain/logic/defectRegistry.ts
//
// Defect registry — a typed, aggregated list of known data defects.
//
// Populated once at module load from static catalog data.
// Safe to import from any module (no store dependency).
//
// Consumers:
//   - Diagnostics page (summary + detailed tables)
//   - Release-gate checks (getReleaseBlockingDefects)
//   - Future: Defect page, CI scripts
//
// Adding new defect categories:
//   1. Add the category name to DefectCategory.
//   2. Write a build*Defects() function.
//   3. Call it in the module-load section at the bottom.

import { FULL_CATALOG, type CatalogId } from "../catalog/loadFullCatalog";
import { alternatePrefixCatalogId, getAcquisitionByCatalogId } from "../../catalog/items/itemAcquisition";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { PRODUCTION_CRAFTING_RECIPES } from "../items/productionFarmingRecipes";
import {
    getAbilityOverrideResult,
    isInherentFarmingRecord,
    isInternalFarmingRecord,
    isMissionLaunchDescriptor,
    isRetiredTowerKey,
} from "../items/internalFarmingRecord";
import {
    loadItemAcquisitionDispositions,
    type ItemAcquisitionDisposition,
} from "../items/itemAcquisitionDispositions";
import internalFarmingRecords from "../../data/_generated/internal-farming-exceptions.v1.auto.json";
import obtainabilityAuditRaw from "../../data/_generated/farming-obtainability-audit.v1.auto.json";
import remainingDispositionsRaw from "../../../scripts/data/acquisition-overhaul/remaining-item-dispositions.v1.json";
import type { RequirementRecipe } from "./sharedRequirementEngine";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DefectSeverity =
    /** Blocks a release — data is wrong or missing in a way that actively misleads players. */
    | "release-blocking"
    /** Degrades the experience but doesn't give wrong information. */
    | "warning"
    /** Expected gap or known limitation; not actionable right now. */
    | "info";

export type DefectCategory =
    /** Displayable inventory item has no acquisition sources. */
    | "missing-acquisition"
    /** Item's acquisition sources reference IDs not in SOURCE_CATALOG. */
    | "unknown-source"
    /** WFCD data entry couldn't be mapped to a catalogId. */
    | "unresolved-wfcd";

export type Defect = {
    /** Stable, unique identifier for this defect instance. */
    id: string;
    category: DefectCategory;
    severity: DefectSeverity;
    message: string;
    /** Arbitrary key-value metadata for display / debugging. */
    context?: Record<string, string>;
};

export type DefectSummary = {
    total: number;
    byCategory: Partial<Record<DefectCategory, number>>;
    bySeverity: Partial<Record<DefectSeverity, number>>;
};

// ---------------------------------------------------------------------------
// Registry (mutable during module load; frozen after)
// ---------------------------------------------------------------------------

const _defects: Defect[] = [];
const INTERNAL_EXCEPTION_IDS = new Set<string>(internalFarmingRecords.ids);

type ObtainabilityAuditSnapshot = {
    total?: number;
    supported?: number;
    candidateDenominator?: number;
    byStatus?: Record<string, number>;
    rows?: Array<{ id: string; status: string }>;
};

type ExplicitDispositionEntry = {
    itemId?: string;
    disposition?: string;
};

type ExplicitDispositionsSnapshot = {
    entries?: ExplicitDispositionEntry[];
};

const OBTAINABILITY_AUDIT = obtainabilityAuditRaw as ObtainabilityAuditSnapshot;
const OBTAINABILITY_STATUS_BY_ID = new Map<string, string>(
    (OBTAINABILITY_AUDIT.rows ?? []).map((row) => [row.id, row.status]),
);
const EXPLICIT_DISPOSITION_IDS = new Set<string>(
    ((remainingDispositionsRaw as ExplicitDispositionsSnapshot).entries ?? [])
        .map((entry) => entry.itemId)
        .filter((itemId): itemId is string => typeof itemId === "string" && itemId.length > 0),
);

const ACCOUNTED_OBTAINABILITY_STATUSES: Record<string, true> = {
    direct: true,
    alternative: true,
    craftable: true,
    "event-or-rotation": true,
    "vaulted-relic-required": true,
    "currently-inaccessible": true,
    "progression-locked": true,
    internal: true,
    inherent: true,
    unavailable: true,
};

export type AcquisitionCoverageSummary = {
    totalDisplayable: number;
    candidateDenominator: number;
    directOrAlternative: number;
    craftable: number;
    eventOrRotation: number;
    vaultedRelicRequired: number;
    internal: number;
    inherent: number;
    unavailable: number;
    dispositioned: number;
    unaccounted: number;
    supportedTotal: number;
    coveragePct: number;
};

let runtimeDispositions: Readonly<Record<string, ItemAcquisitionDisposition>> | null = null;
let runtimeDispositionsPromise: Promise<void> | null = null;

function hasDirectAcquisition(catalogId: string): boolean {
    const direct = getAcquisitionByCatalogId(catalogId as CatalogId);
    if (direct && Array.isArray(direct.sources) && direct.sources.length > 0) return true;
    const alt = alternatePrefixCatalogId(catalogId);
    if (!alt) return false;
    const altDirect = getAcquisitionByCatalogId(alt as CatalogId);
    return Boolean(altDirect && Array.isArray(altDirect.sources) && altDirect.sources.length > 0);
}

function getRecipesForCatalogId(catalogId: string): RequirementRecipe[] {
    const exact = PRODUCTION_CRAFTING_RECIPES[catalogId];
    if (exact && exact.length > 0) return exact;
    const alt = alternatePrefixCatalogId(catalogId);
    return alt ? PRODUCTION_CRAFTING_RECIPES[alt] ?? [] : [];
}

function hasCraftableAcquisition(catalogId: string, visited = new Set<string>()): boolean {
    if (visited.has(catalogId)) return false;
    visited.add(catalogId);
    const recipes = getRecipesForCatalogId(catalogId);
    if (recipes.length === 0) return false;
    return recipes.some((recipe) => {
        if (recipe.blueprints.length === 0) return false;
        return recipe.blueprints.every((bp) => {
            if (hasDirectAcquisition(bp.itemId)) return true;
            const bpStatus = OBTAINABILITY_STATUS_BY_ID.get(bp.itemId);
            if (bpStatus && ACCOUNTED_OBTAINABILITY_STATUSES[bpStatus]) {
                return true;
            }
            return hasCraftableAcquisition(bp.itemId, new Set(visited));
        });
    });
}

function isExemptOrDispositionedItem(
    catalogId: string,
    dispositions: Readonly<Record<string, ItemAcquisitionDisposition>> | null,
): boolean {
    if (INTERNAL_EXCEPTION_IDS.has(catalogId)) return true;
    if (isInherentFarmingRecord(catalogId)) return true;

    const rec = FULL_CATALOG.recordsById[catalogId as CatalogId];
    const displayName = rec?.displayName ?? null;
    const categories = rec?.categories ?? [];
    if (isInternalFarmingRecord(catalogId, displayName)) return true;
    if (isMissionLaunchDescriptor(catalogId, categories)) return true;
    if (isRetiredTowerKey(catalogId, categories)) return true;
    if (getAbilityOverrideResult(catalogId, rec?.raw) !== null) return true;

    const alt = alternatePrefixCatalogId(catalogId);
    if (EXPLICIT_DISPOSITION_IDS.has(catalogId) || (alt !== null && EXPLICIT_DISPOSITION_IDS.has(alt))) {
        return true;
    }
    if (dispositions && (dispositions[catalogId] || (alt && dispositions[alt]))) {
        return true;
    }

    const auditStatus = OBTAINABILITY_STATUS_BY_ID.get(catalogId) ?? (alt ? OBTAINABILITY_STATUS_BY_ID.get(alt) : undefined);
    if (auditStatus && ACCOUNTED_OBTAINABILITY_STATUSES[auditStatus]) {
        return true;
    }

    return false;
}

export function isItemMissingAcquisition(
    catalogId: CatalogId | string,
    dispositions: Readonly<Record<string, ItemAcquisitionDisposition>> | null = runtimeDispositions,
): boolean {
    const id = String(catalogId);
    if (hasDirectAcquisition(id)) return false;
    if (hasCraftableAcquisition(id)) return false;
    if (isExemptOrDispositionedItem(id, dispositions)) return false;
    return true;
}

function buildAcquisitionDefects(
    dispositions: Readonly<Record<string, ItemAcquisitionDisposition>> | null = runtimeDispositions,
): void {
    const ids = FULL_CATALOG.displayableInventoryItemIds;

    for (const id of ids) {
        if (!isItemMissingAcquisition(id, dispositions)) continue;
        const rec = FULL_CATALOG.recordsById[id];
        const name = typeof rec?.displayName === "string" ? rec.displayName : String(id);
        const auditStatus = OBTAINABILITY_STATUS_BY_ID.get(String(id)) ?? "unknown";

        _defects.push({
            id: `missing-acquisition:${id}`,
            category: "missing-acquisition",
            severity: "warning",
            message: `Item has no direct route, craftable blueprint path, or disposition: ${name}`,
            context: { catalogId: String(id), name, auditStatus }
        });
    }
}

function buildUnknownSourceDefects(): void {
    const ids = FULL_CATALOG.displayableInventoryItemIds;

    for (const id of ids) {
        const rec = FULL_CATALOG.recordsById[id];
        const name = typeof rec?.displayName === "string" ? rec.displayName : String(id);

        const acq = getAcquisitionByCatalogId(id);
        const srcs: string[] = acq && "sources" in acq && Array.isArray(acq.sources) ? acq.sources : [];

        if (srcs.length === 0) continue;

        const unknown = srcs.filter((s) => !SOURCE_INDEX[s as keyof typeof SOURCE_INDEX]);
        if (unknown.length === 0) continue;

        _defects.push({
            id: `unknown-source:${id}`,
            category: "unknown-source",
            severity: "warning",
            message: `Item references ${unknown.length} unknown source ID(s): ${name}`,
            context: {
                catalogId: String(id),
                name,
                unknownSources: unknown.slice(0, 3).join(", ") + (unknown.length > 3 ? ` …+${unknown.length - 3} more` : "")
            }
        });
    }
}

function reconcileAcquisitionDefectsWithDispositions(
    dispositions: Readonly<Record<string, ItemAcquisitionDisposition>>,
): void {
    runtimeDispositions = dispositions;
    for (let index = _defects.length - 1; index >= 0; index -= 1) {
        const defect = _defects[index];
        if (defect?.category !== "missing-acquisition") continue;
        const catalogId = defect.context?.catalogId;
        if (catalogId && !isItemMissingAcquisition(catalogId, dispositions)) {
            _defects.splice(index, 1);
        }
    }
}

export function hydrateDefectRegistryDispositions(): Promise<void> {
    if (runtimeDispositions) return Promise.resolve();
    if (!runtimeDispositionsPromise) {
        runtimeDispositionsPromise = loadItemAcquisitionDispositions()
            .then((dispositions) => {
                reconcileAcquisitionDefectsWithDispositions(dispositions);
            })
            .catch(() => {
                runtimeDispositionsPromise = null;
            });
    }
    return runtimeDispositionsPromise;
}

export function getAcquisitionCoverageSummary(): AcquisitionCoverageSummary {
    const byStatus = OBTAINABILITY_AUDIT.byStatus ?? {};
    const totalDisplayable = OBTAINABILITY_AUDIT.total ?? FULL_CATALOG.displayableInventoryItemIds.length;
    const directOrAlternative = (byStatus.direct ?? 0) + (byStatus.alternative ?? 0);
    const craftable = byStatus.craftable ?? 0;
    const eventOrRotation = byStatus["event-or-rotation"] ?? 0;
    const vaultedRelicRequired = byStatus["vaulted-relic-required"] ?? 0;
    const internal = byStatus.internal ?? 0;
    const inherent = byStatus.inherent ?? 0;
    const unavailable = (byStatus.unavailable ?? 0) + (byStatus["currently-inaccessible"] ?? 0);
    const candidateDenominator = OBTAINABILITY_AUDIT.candidateDenominator ?? Math.max(0, totalDisplayable - internal - inherent - unavailable);
    const unknownAuditCount = byStatus.unknown ?? EXPLICIT_DISPOSITION_IDS.size;
    const unaccounted = _defects.filter((d) => d.category === "missing-acquisition").length;
    const dispositioned = Math.max(0, unknownAuditCount - unaccounted);
    const supportedTotal = OBTAINABILITY_AUDIT.supported ?? (directOrAlternative + craftable + eventOrRotation);
    const coveredTotal = Math.max(0, totalDisplayable - unaccounted);
    const coveragePct = totalDisplayable > 0 ? Math.round((coveredTotal / totalDisplayable) * 100) : 100;

    return {
        totalDisplayable,
        candidateDenominator,
        directOrAlternative,
        craftable,
        eventOrRotation,
        vaultedRelicRequired,
        internal,
        inherent,
        unavailable,
        dispositioned,
        unaccounted,
        supportedTotal,
        coveragePct,
    };
}

export function isDefectRegistryDispositionsHydrated(): boolean {
    return runtimeDispositions !== null;
}

buildAcquisitionDefects();
buildUnknownSourceDefects();

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** All registered defects. Read-only after module load. */
export const DEFECT_REGISTRY: readonly Defect[] = _defects;

/**
 * Register additional defects at runtime (e.g. from validation warnings captured
 * after startup). Idempotent — duplicate IDs are silently skipped.
 */
export function registerDefects(defects: Defect[]): void {
    const existing = new Set(_defects.map((d) => d.id));
    for (const d of defects) {
        if (!existing.has(d.id)) {
            _defects.push(d);
            existing.add(d.id);
        }
    }
}

export function getDefectsByCategory(category: DefectCategory): readonly Defect[] {
    return _defects.filter((d) => d.category === category);
}

export function getDefectsBySeverity(severity: DefectSeverity): readonly Defect[] {
    return _defects.filter((d) => d.severity === severity);
}

/**
 * Returns defects that should block a release.
 * Currently none are emitted automatically; this is the hook for future
 * explicit release gates (e.g. "item X must have an acquisition path").
 */
export function getReleaseBlockingDefects(): readonly Defect[] {
    return _defects.filter((d) => d.severity === "release-blocking");
}

export function getDefectSummary(): DefectSummary {
    const byCategory: Partial<Record<DefectCategory, number>> = {};
    const bySeverity: Partial<Record<DefectSeverity, number>> = {};

    for (const d of _defects) {
        byCategory[d.category] = (byCategory[d.category] ?? 0) + 1;
        bySeverity[d.severity] = (bySeverity[d.severity] ?? 0) + 1;
    }

    return { total: _defects.length, byCategory, bySeverity };
}
