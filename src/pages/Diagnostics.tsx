// ===== FILE: src/pages/Diagnostics.tsx =====
// src/pages/Diagnostics.tsx

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTrackerStore } from "../store/store";
import { buildRequirementsSnapshot, buildFarmingSnapshot, type FarmingItemLine } from "../domain/logic/requirementEngine";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { FULL_CATALOG } from "../domain/catalog/loadFullCatalog";
import { getAcquisitionByCatalogId } from "../catalog/items/itemAcquisition";
import { SOURCE_INDEX } from "../catalog/sources/sourceCatalog";
import type { SourceId } from "../domain/ids/sourceIds";
import type { AcquisitionDef as DropAcquisitionDef } from "../catalog/items/acquisitionFromDropData";
import {
    getAcquisitionCoverageSummary,
    getDefectSummary,
    getDefectsByCategory,
    getReleaseBlockingDefects,
    hydrateDefectRegistryDispositions,
    isItemMissingAcquisition,
    type DefectCategory,
} from "../domain/logic/defectRegistry";
import { STAR_CHART_DATA } from "../domain/catalog/starChart";
import { getDropSourcesForStarChartNode } from "../domain/catalog/starChart/nodeDropSourceMap";
import type { NodeLootItem } from "../domain/logic/nodeLootIndex";
import { WorkspaceSection, WorkspaceSegmented, WorkspaceSegmentedButton } from "../components/workspace/WorkspaceChrome";
import {
    QUARANTINE_REASON_LABELS,
    QUARANTINE_REASONS,
    filterQuarantinedRoutes,
    loadAcquisitionQuarantineLedger,
    type AcquisitionQuarantineLedger,
    type QuarantineReason,
} from "../domain/items/acquisitionQuarantine";

type DropMap = Record<string, DropAcquisitionDef>;

const EMPTY_LIST: never[] = [];
const EMPTY_BOOLEAN_MAP: Record<string, boolean> = {};
const EMPTY_NUMBER_MAP: Record<string, number> = {};

function Section(props: { title: string; subtitle?: string; children: React.ReactNode }) {
    return <WorkspaceSection title={props.title} subtitle={props.subtitle}>{props.children}</WorkspaceSection>;
}

function StatCard(props: { label: string; value: string }) {
    return (
        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
            <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)]">{props.label}</div>
            <div className="mt-1 font-mono text-xl text-[color:var(--wf-text-strong)]">{props.value}</div>
        </div>
    );
}

type BlockingRow = {
    prereqId: string;
    blockedItemCount: number;
    blockedRemainingTotal: number;
    sampleItems: Array<{ name: string; remaining: number }>;
};

type CompletenessIssueRow = {
    catalogId: string;
    name: string;
    issue: "missing-acquisition" | "unknown-source";
    sources?: string[];
};

function isFiniteNumber(v: unknown): v is number {
    return typeof v === "number" && Number.isFinite(v);
}

function fmtN(v: unknown): string {
    if (isFiniteNumber(v)) return v.toLocaleString();
    const n = Number(v);
    if (Number.isFinite(n)) return n.toLocaleString();
    return "0";
}

function fmtI(v: unknown): string {
    if (isFiniteNumber(v)) return Math.floor(v).toLocaleString();
    const n = Number(v);
    if (Number.isFinite(n)) return Math.floor(n).toLocaleString();
    return "0";
}

function downloadJson(filename: string, obj: unknown) {
    const json = JSON.stringify(obj, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();

    URL.revokeObjectURL(url);
}

function snapshotStamp(): string {
    // YYYYMMDD-HHMMSS (local)
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    return (
        [
            d.getFullYear(),
            pad(d.getMonth() + 1),
            pad(d.getDate())
        ].join("") +
        "-" +
        [
            pad(d.getHours()),
            pad(d.getMinutes()),
            pad(d.getSeconds())
        ].join("")
    );
}

/**
 * Fail-closed guard: these legacy ids should never appear in the completeness export.
 * If they do, throw hard so you catch regression immediately.
 */
function assertNoLegacyMissionRewardIds(obj: unknown): void {
    const legacy = [
        "data:missionreward/deimos/albrechts-laboratories",
        "data:missionreward/deimos/albrechts-laboratories/rotationc",
        "data:missionreward/saturn/lunaro",
        "data:missionreward/saturn/lunaro/rotationb"
    ];

    const haystack = JSON.stringify(obj);
    const hit = legacy.find((s) => haystack.includes(s));
    if (hit) {
        throw new Error(`Legacy missionreward id detected in completeness export: ${hit}`);
    }
}

const DEBUG_CATALOG_IDS = {
    orokinCell: "items:/Lotus/Types/Items/MiscItems/OrokinCell",
    neurode: "items:/Lotus/Types/Items/MiscItems/Neurode"
};

function isRecipeKey(catalogId: string): boolean {
    return catalogId.includes("/Lotus/Types/Recipes/");
}

type DiagnosticsSectionKey = "all" | "defects" | "progress" | "quarantine" | "exports" | "debug";

const DIAGNOSTICS_SECTION_TABS: Array<{ key: DiagnosticsSectionKey; label: string }> = [
    { key: "defects", label: "Defects & Coverage" },
    { key: "quarantine", label: "Quarantined Routes" },
    { key: "progress", label: "Progress Audit" },
    { key: "exports", label: "Snapshots & Sanity" },
    { key: "debug", label: "Debug Browsers" },
    { key: "all", label: "All Sections" },
];

export default function Diagnostics() {
    const [activeSection, setActiveSection] = useState<DiagnosticsSectionKey>("defects");
    const [defectFilter, setDefectFilter] = useState<"all" | DefectCategory>("all");
    const [defectRevision, setDefectRevision] = useState(0);

    useEffect(() => {
        let active = true;
        void hydrateDefectRegistryDispositions().then(() => {
            if (active) setDefectRevision((n) => n + 1);
        });
        return () => {
            active = false;
        };
    }, []);

    const syndicates = useTrackerStore((s) => s.state.syndicates ?? EMPTY_LIST);
    const goals = useTrackerStore((s) => s.state.goals ?? EMPTY_LIST);
    const completedPrereqs = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_BOOLEAN_MAP);
    const inventory = useTrackerStore((s) => s.state.inventory);
    const masteryState = useTrackerStore((s) => s.state.mastery);
    const masteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const nodeCompletedMap = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_BOOLEAN_MAP);
    const railjackIntrinsics = useTrackerStore((s) => s.state.intrinsics?.railjack ?? EMPTY_NUMBER_MAP);
    const effectiveCompletedPrereqs = useMemo(
        () => deriveCompletedMap(completedPrereqs, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, inventory.counts ?? EMPTY_NUMBER_MAP),
        [completedPrereqs, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, inventory.counts],
    );

    const needsPlannerSnapshots = activeSection === "all" || activeSection === "progress" || activeSection === "exports" || activeSection === "debug";
    const needsDropCrossChecks = activeSection === "all" || activeSection === "exports";
    const [dropMapOverride, setDropMapOverride] = useState<DropMap | null>(null);

    useEffect(() => {
        if (!needsDropCrossChecks || dropMapOverride !== null) return;
        let active = true;
        void import("../catalog/items/acquisitionFromDropData")
            .then((mod) => {
                if (!active) return;
                setDropMapOverride(mod.deriveDropDataAcquisitionByCatalogId());
            })
            .catch(() => {
                if (active) setDropMapOverride({});
            });
        return () => {
            active = false;
        };
    }, [dropMapOverride, needsDropCrossChecks]);

    const computePlannerPair = useCallback(() => {
        const req = buildRequirementsSnapshot({
            syndicates,
            goals,
            completedPrereqs: effectiveCompletedPrereqs,
            inventory,
        });
        const farm = buildFarmingSnapshot({
            requirements: req,
            completedPrereqs: effectiveCompletedPrereqs,
        });
        return { requirements: req, farming: farm };
    }, [syndicates, goals, effectiveCompletedPrereqs, inventory]);

    const plannerPair = useMemo(
        () => (needsPlannerSnapshots ? computePlannerPair() : null),
        [needsPlannerSnapshots, computePlannerPair],
    );

    const farming = plannerPair?.farming ?? null;

    const unknownAcquisition = useMemo(() => {
        const hidden = Array.isArray(farming?.hidden) ? farming.hidden : [];
        return hidden.filter((h) => h?.reason === "unknown-acquisition");
    }, [farming]);

    const unknownRecipeAcquisition = useMemo(() => {
        const hidden = Array.isArray(farming?.hidden) ? farming.hidden : [];
        return hidden.filter((h) => h?.reason === "unknown-recipe-acquisition");
    }, [farming]);

    // Cross-check: items flagged unknown-acquisition vs derived drop-data acquisition map (by catalogId)
    // IMPORTANT: This explicitly excludes /Lotus/Types/Recipes/ so it matches the UI subtitle.
    const unknownAcqCrossCheck = useMemo(() => {
        if (!needsDropCrossChecks) {
            return { unknownCount: 0, withDropDataCount: 0, withoutDropDataCount: 0, withDropData: [], withoutDropData: [] };
        }
        const hidden = Array.isArray(farming?.hidden) ? farming.hidden : [];
        const unknown = hidden
            .filter((h) => h?.reason === "unknown-acquisition")
            .filter((h) => !isRecipeKey(String(h?.key ?? "")));

        const dropMap: DropMap = dropMapOverride ?? {};

        const withDropData: Array<{ catalogId: string; name: string; dropSources: string[] }> = [];
        const withoutDropData: Array<{ catalogId: string; name: string }> = [];

        for (const h of unknown) {
            const cid = String(h?.key ?? "");
            const name = String(h?.name ?? "Unknown");

            const drop = dropMap[cid];
            const srcs = Array.isArray(drop?.sources) ? drop.sources : Array.isArray(drop) ? drop : [];

            if (srcs.length > 0) {
                withDropData.push({ catalogId: cid, name, dropSources: srcs });
            } else {
                withoutDropData.push({ catalogId: cid, name });
            }
        }

        withDropData.sort((a, b) => a.name.localeCompare(b.name));
        withoutDropData.sort((a, b) => a.name.localeCompare(b.name));

        return {
            unknownCount: unknown.length,
            withDropDataCount: withDropData.length,
            withoutDropDataCount: withoutDropData.length,
            withDropData,
            withoutDropData
        };
    }, [dropMapOverride, farming, needsDropCrossChecks]);

    // Cross-check: items flagged unknown-recipe-acquisition vs derived drop-data acquisition map (by catalogId)
    // This is intentionally recipe-only (so you can see whether drop-data has anything for these blueprint/part recipes).
    const unknownRecipeAcqCrossCheck = useMemo(() => {
        if (!needsDropCrossChecks) {
            return { unknownCount: 0, withDropDataCount: 0, withoutDropDataCount: 0, withDropData: [], withoutDropData: [] };
        }
        const hidden = Array.isArray(farming?.hidden) ? farming.hidden : [];
        const unknown = hidden.filter((h) => h?.reason === "unknown-recipe-acquisition");

        const dropMap: DropMap = dropMapOverride ?? {};

        const withDropData: Array<{ catalogId: string; name: string; dropSources: string[] }> = [];
        const withoutDropData: Array<{ catalogId: string; name: string }> = [];

        for (const h of unknown) {
            const cid = String(h?.key ?? "");
            const name = String(h?.name ?? "Unknown");

            const drop = dropMap[cid];
            const srcs = Array.isArray(drop?.sources) ? drop.sources : Array.isArray(drop) ? drop : [];

            if (srcs.length > 0) {
                withDropData.push({ catalogId: cid, name, dropSources: srcs });
            } else {
                withoutDropData.push({ catalogId: cid, name });
            }
        }

        withDropData.sort((a, b) => a.name.localeCompare(b.name));
        withoutDropData.sort((a, b) => a.name.localeCompare(b.name));

        return {
            unknownCount: unknown.length,
            withDropDataCount: withDropData.length,
            withoutDropDataCount: withoutDropData.length,
            withDropData,
            withoutDropData
        };
    }, [dropMapOverride, farming, needsDropCrossChecks]);

    const blocking = useMemo(() => {
        const rows = new Map<
            string,
            { blockedItemCount: number; blockedRemainingTotal: number; items: Array<{ name: string; remaining: number }> }
        >();

        const hidden = Array.isArray(farming?.hidden) ? farming.hidden : [];
        const blockedItems = hidden.filter((h) => h?.reason === "missing-prereqs");

        for (const it of blockedItems) {
            const missing = Array.isArray(it?.missingPrereqs) ? it.missingPrereqs : [];
            for (const pr of missing) {
                const key = String(pr);
                if (!rows.has(key)) {
                    rows.set(key, { blockedItemCount: 0, blockedRemainingTotal: 0, items: [] });
                }
                const agg = rows.get(key)!;
                agg.blockedItemCount += 1;
                agg.blockedRemainingTotal += Math.max(0, Math.floor(Number(it?.remaining ?? 0) || 0));
                agg.items.push({
                    name: String(it?.name ?? "Unknown"),
                    remaining: Math.max(0, Math.floor(Number(it?.remaining ?? 0) || 0))
                });
            }
        }

        const out: BlockingRow[] = Array.from(rows.entries()).map(([prereqId, v]) => {
            const items = [...v.items];
            items.sort((a, b) => {
                if (a.remaining !== b.remaining) return b.remaining - a.remaining;
                return a.name.localeCompare(b.name);
            });

            return {
                prereqId,
                blockedItemCount: v.blockedItemCount,
                blockedRemainingTotal: v.blockedRemainingTotal,
                sampleItems: items.slice(0, 5)
            };
        });

        out.sort((a, b) => {
            if (a.blockedItemCount !== b.blockedItemCount) return b.blockedItemCount - a.blockedItemCount;
            if (a.blockedRemainingTotal !== b.blockedRemainingTotal) return b.blockedRemainingTotal - a.blockedRemainingTotal;
            return a.prereqId.localeCompare(b.prereqId);
        });

        return out.slice(0, 15);
    }, [farming]);

    const completeness = useMemo(() => {
        const displayableInventoryIds = FULL_CATALOG.displayableInventoryItemIds;

        const missingAcq: CompletenessIssueRow[] = [];
        const unknownSourceRefs: CompletenessIssueRow[] = [];

        for (const id of displayableInventoryIds) {
            const rec = FULL_CATALOG.recordsById[id];
            const name = typeof rec?.displayName === "string" ? rec.displayName : String(id);

            const acq = getAcquisitionByCatalogId(id);
            const srcs = acq && Array.isArray(acq.sources) ? acq.sources : [];

            if (srcs.length === 0) {
                if (isItemMissingAcquisition(id)) {
                    missingAcq.push({ catalogId: String(id), name, issue: "missing-acquisition" });
                }
                continue;
            }

            const unknown = srcs
                .map((s) => String(s))
                .filter((s) => !SOURCE_INDEX[s as SourceId]);

            if (unknown.length > 0) {
                unknownSourceRefs.push({
                    catalogId: String(id),
                    name,
                    issue: "unknown-source",
                    sources: Array.from(new Set(unknown)).sort((a, b) => a.localeCompare(b))
                });
            }
        }

        missingAcq.sort((a, b) => a.name.localeCompare(b.name));
        unknownSourceRefs.sort((a, b) => a.name.localeCompare(b.name));

        return {
            displayableInventoryCount: displayableInventoryIds.length + (defectRevision * 0),
            missingAcquisitionCount: missingAcq.length,
            unknownSourceRefCount: unknownSourceRefs.length,
            missingAcq,
            unknownSourceRefs
        };
    }, [defectRevision]);
    
    const dropAcqMapStats = useMemo(() => {
        if (!needsDropCrossChecks || !dropMapOverride) return { catalogIdsWithSources: 0 };
        return {
            catalogIdsWithSources: Object.keys(dropMapOverride).length,
        };
    }, [dropMapOverride, needsDropCrossChecks]);

    const dropMapSanity = useMemo(() => {
        if (!needsDropCrossChecks) {
            return { debugCatalogIds: DEBUG_CATALOG_IDS, derivedDropMapKeys: 0, rows: [] };
        }
        const dropMap: DropMap = dropMapOverride ?? {};

        const rows = Object.entries(DEBUG_CATALOG_IDS).map(([k, catalogId]) => {
            const drop = dropMap[catalogId] ?? null;
            const dropSources: string[] = Array.isArray(drop?.sources) ? drop.sources.map(String) : [];

            const dropSourcesKnown: string[] = dropSources.filter((s) => Boolean(SOURCE_INDEX[s as SourceId]));
            const dropSourcesUnknown: string[] = dropSources.filter((s) => !SOURCE_INDEX[s as SourceId]);

            const catalogRec = FULL_CATALOG.recordsById[catalogId as keyof typeof FULL_CATALOG.recordsById] ?? null;
            const catalogName =
                typeof catalogRec?.displayName === "string"
                    ? catalogRec.displayName
                    : String(catalogId);

            const acq = getAcquisitionByCatalogId(catalogId as keyof typeof FULL_CATALOG.recordsById);
            const acqSources: string[] = acq?.sources ?? [];

            return {
                key: k,
                catalogId,
                catalogName,
                dropMapHasEntry: Boolean(drop),
                dropSourcesCount: dropSources.length,
                dropSourcesKnownCount: dropSourcesKnown.length,
                dropSourcesUnknownCount: dropSourcesUnknown.length,
                dropSourcesPreview: dropSources.slice(0, 25),
                dropSourcesUnknownPreview: dropSourcesUnknown.slice(0, 25),
                getAcqSourcesCount: acqSources.length,
                getAcqSourcesPreview: acqSources.slice(0, 25)
            };
        });

        return {
            debugCatalogIds: DEBUG_CATALOG_IDS,
            derivedDropMapKeys: Object.keys(dropMap).length,
            rows
        };
    }, [dropMapOverride, needsDropCrossChecks]);

    const priceCoverage = useMemo(() => {
        const ids = FULL_CATALOG.displayableInventoryItemIds;

        let withBuildPrice = 0;
        let withMarketCost = 0;

        for (const id of ids) {
            const rec = FULL_CATALOG.recordsById[id];
            const raw = rec?.raw;

            const rawRecord = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
            const wfcd = rawRecord.rawWfcd && typeof rawRecord.rawWfcd === "object" && !Array.isArray(rawRecord.rawWfcd) ? rawRecord.rawWfcd as Record<string, unknown> : {};
            const lotus = rawRecord.rawLotus && typeof rawRecord.rawLotus === "object" && !Array.isArray(rawRecord.rawLotus) ? rawRecord.rawLotus as Record<string, unknown> : {};

            const buildPrice = wfcd?.buildPrice ?? lotus?.buildPrice ?? null;
            const marketCost = wfcd?.marketCost ?? lotus?.marketCost ?? null;

            if (typeof buildPrice === "number" && Number.isFinite(buildPrice) && buildPrice > 0) {
                withBuildPrice += 1;
            }
            if (typeof marketCost === "number" && Number.isFinite(marketCost) && marketCost > 0) {
                withMarketCost += 1;
            }
        }

        return {
            displayableInventory: ids.length,
            withBuildPrice,
            withMarketCost
        };
    }, []);

    const farmingStats = farming?.stats ?? {
        actionableItemsWithKnownAcquisition: 0,
        hiddenForUnknownAcquisition: 0,
        hiddenForUnknownRecipeAcquisition: 0,
        hiddenForMissingPrereqs: 0,
        hiddenForNoAccessibleSources: 0,
        overlapSourceCount: 0
    };

    const progressAudit = useMemo(() => {
        const hidden = Array.isArray(farming?.hidden) ? farming.hidden : [];

        const lockedByPrereq = hidden.filter((h) => h?.reason === "missing-prereqs");
        const lockedByNoSource = hidden.filter((h) => h?.reason === "no-accessible-sources");
        const lockedByUnknownAcq = hidden.filter((h) => h?.reason === "unknown-acquisition");

        const actionable = Array.isArray(farming?.targeted) ? farming.targeted : [];
        const resourceShortages = actionable
            .filter((l: FarmingItemLine) => (l.remaining ?? 0) > 0)
            .slice(0, 20)
            .map((l: FarmingItemLine) => ({
                name: String(l?.name ?? "Unknown"),
                remaining: Math.max(0, Math.floor(Number(l?.remaining ?? 0))),
                have: 0,
                totalNeed: 0
            }));

        return {
            lockedByPrereqCount: lockedByPrereq.length,
            lockedByNoSourceCount: lockedByNoSource.length,
            lockedByUnknownAcqCount: lockedByUnknownAcq.length,
            actionableWithRemainingCount: actionable.filter((l) => (l.remaining ?? 0) > 0).length,
            resourceShortages
        };
    }, [farming]);

    // Base export object (without meta). We’ll attach meta + stamp at download time.
    const completenessExportObject = useMemo(() => {
        return {
            stats: {
                displayableInventoryCount: completeness.displayableInventoryCount,
                missingAcquisitionCount: completeness.missingAcquisitionCount,
                unknownSourceRefCount: completeness.unknownSourceRefCount,
                dropDataCatalogIdsWithSources: dropAcqMapStats.catalogIdsWithSources
            },
            missingAcquisition: completeness.missingAcq.map((x) => ({ catalogId: x.catalogId, name: x.name })),
            unknownSourceRefs: completeness.unknownSourceRefs.map((x) => ({
                catalogId: x.catalogId,
                name: x.name,
                sources: x.sources ?? []
            })),
            dropMapSanity
        };
    }, [completeness, dropAcqMapStats, dropMapSanity]);

    const masteryDebug = useMemo(() => {
        const mastered = { ...(masteryState?.mastered ?? {}), ...(masteryState?.overLevelMastered ?? {}) };
        const xpByItem = masteryState?.xpByItem ?? {};
        const rows: Array<{ catalogId: string; name: string; xp: number; path: string; isOverLevel?: boolean }> = [];
        for (const [key, val] of Object.entries(mastered)) {
            if (!val) continue;
            const rec = FULL_CATALOG.recordsById[key as keyof typeof FULL_CATALOG.recordsById];
            const rawPath = key.startsWith("items:") ? key.slice("items:".length) : key;
            const xp = xpByItem[key] ?? xpByItem[rawPath] ?? 0;
            const isOverLevel = (masteryState?.overLevelMastered ?? {})[key] === true;
            rows.push({
                catalogId: key,
                name: rec?.displayName ?? rawPath.split("/").pop() ?? key,
                xp,
                path: rawPath,
                isOverLevel
            });
        }
        rows.sort((a, b) => a.name.localeCompare(b.name));
        return rows;
    }, [masteryState]);

    const defectSummary = useMemo(() => {
        void defectRevision;
        return getDefectSummary();
    }, [defectRevision]);
    const releaseBlockingDefects = useMemo(() => {
        void defectRevision;
        return getReleaseBlockingDefects();
    }, [defectRevision]);
    const coverageSummary = useMemo(() => {
        void defectRevision;
        return getAcquisitionCoverageSummary();
    }, [defectRevision]);
    const filteredDefects = useMemo(() => {
        void defectRevision;
        if (defectFilter === "all") {
            return [
                ...getDefectsByCategory("missing-acquisition"),
                ...getDefectsByCategory("unknown-source"),
                ...getDefectsByCategory("unresolved-wfcd"),
            ];
        }
        return [...getDefectsByCategory(defectFilter)];
    }, [defectFilter, defectRevision]);

    const showDefects = activeSection === "all" || activeSection === "defects";
    const showProgress = activeSection === "all" || activeSection === "progress";
    const showQuarantine = activeSection === "all" || activeSection === "quarantine";
    const showExports = activeSection === "all" || activeSection === "exports";
    const showDebug = activeSection === "all" || activeSection === "debug";
    const coveredCount = Math.max(0, coverageSummary.totalDisplayable - coverageSummary.unaccounted);

    return (
        <div className="space-y-6">
            <header className="flex flex-col gap-3 px-1">
                <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">App &amp; Data</div>
                    <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[color:var(--wf-text-strong)]">Diagnostics</h2>
                    <p className="mt-1 max-w-3xl text-sm text-[color:var(--wf-text-muted)]">Review V2 acquisition coverage, reconciled catalog defects, quarantined routes, validation results, and technical exports.</p>
                </div>
                <nav aria-label="Diagnostics sections" className="overflow-x-auto pb-1">
                    <WorkspaceSegmented className="flex-wrap">
                        {DIAGNOSTICS_SECTION_TABS.map((item) => (
                            <WorkspaceSegmentedButton
                                key={item.key}
                                active={activeSection === item.key}
                                onClick={() => setActiveSection(item.key)}
                                className="min-h-10 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                {item.label}
                            </WorkspaceSegmentedButton>
                        ))}
                    </WorkspaceSegmented>
                </nav>
            </header>

            {showDefects && (
                <Section
                    title="V2 Acquisition Coverage & Defect Registry"
                    subtitle="Reconciled against normalized V2 routes, PRODUCTION_CRAFTING_RECIPES, internal/inherent exclusions, and explicit item dispositions."
                >
                    {releaseBlockingDefects.length > 0 && (
                        <div className="mb-4 rounded-xl border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] px-4 py-3 text-sm text-[color:var(--wf-danger)]">
                            <span className="font-semibold">Release-blocking defects: {releaseBlockingDefects.length}</span>
                            {" — these must be resolved before deploying."}
                        </div>
                    )}

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <StatCard label="Displayable items" value={fmtI(coverageSummary.totalDisplayable)} />
                        <StatCard label="Supported (routes + craftable)" value={fmtI(coverageSummary.supportedTotal)} />
                        <StatCard label="Explicit dispositions" value={fmtI(coverageSummary.dispositioned)} />
                        <StatCard label="Coverage %" value={`${coverageSummary.coveragePct}%`} />
                    </div>

                    <div className="mt-3 rounded-xl bg-[color:var(--wf-surface-1)] border border-[color:var(--wf-border-subtle)] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--wf-text-muted)] mb-2">
                            <span>V2 acquisition reconciliation</span>
                            <span className="font-mono text-[color:var(--wf-text-strong)]">
                                {coveredCount.toLocaleString()} / {coverageSummary.totalDisplayable.toLocaleString()} accounted
                            </span>
                        </div>
                        <div className="h-3 rounded-full bg-[color:var(--wf-surface-2)] overflow-hidden">
                            <div
                                className="h-full rounded-full bg-[color:var(--wf-success)] transition-all"
                                style={{ width: `${coverageSummary.coveragePct}%` }}
                            />
                        </div>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[color:var(--wf-text-muted)]">
                            <span>Direct / Alternative: <strong className="font-mono text-[color:var(--wf-text)]">{fmtI(coverageSummary.directOrAlternative)}</strong></span>
                            <span>Craftable: <strong className="font-mono text-[color:var(--wf-text)]">{fmtI(coverageSummary.craftable)}</strong></span>
                            <span>Event / Rotation: <strong className="font-mono text-[color:var(--wf-text)]">{fmtI(coverageSummary.eventOrRotation)}</strong></span>
                            <span>Vaulted Relic: <strong className="font-mono text-[color:var(--wf-text)]">{fmtI(coverageSummary.vaultedRelicRequired)}</strong></span>
                            <span>Internal / Inherent / Unavailable: <strong className="font-mono text-[color:var(--wf-text)]">{fmtI(coverageSummary.internal + coverageSummary.inherent + coverageSummary.unavailable)}</strong></span>
                        </div>
                    </div>

                    <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
                        <StatCard label="Total defects" value={String(defectSummary.total)} />
                        <StatCard label="Missing acquisition" value={String(defectSummary.byCategory["missing-acquisition"] ?? 0)} />
                        <StatCard label="Unknown source refs" value={String(defectSummary.byCategory["unknown-source"] ?? 0)} />
                        <StatCard label="Release-blocking" value={String(defectSummary.bySeverity["release-blocking"] ?? 0)} />
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-3">
                        <div className="rounded-xl border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] p-3 text-center">
                            <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-danger)]">Release-blocking</div>
                            <div className="mt-1 font-mono text-xl text-[color:var(--wf-danger)]">{defectSummary.bySeverity["release-blocking"] ?? 0}</div>
                        </div>
                        <div className="rounded-xl border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] p-3 text-center">
                            <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-warning)]">Warnings</div>
                            <div className="mt-1 font-mono text-xl text-[color:var(--wf-warning)]">{defectSummary.bySeverity["warning"] ?? 0}</div>
                        </div>
                        <div className="rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] p-3 text-center">
                            <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)]">Info</div>
                            <div className="mt-1 font-mono text-xl text-[color:var(--wf-text)]">{defectSummary.bySeverity["info"] ?? 0}</div>
                        </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter defect registry by category">
                            {([
                                { key: "all", label: "All defects", count: defectSummary.total },
                                { key: "missing-acquisition", label: "Missing acquisition", count: defectSummary.byCategory["missing-acquisition"] ?? 0 },
                                { key: "unknown-source", label: "Unknown sources", count: defectSummary.byCategory["unknown-source"] ?? 0 },
                            ] as const).map((item) => (
                                <button
                                    key={item.key}
                                    type="button"
                                    aria-pressed={defectFilter === item.key}
                                    onClick={() => setDefectFilter(item.key)}
                                    className={[
                                        "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                        defectFilter === item.key
                                            ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                                    ].join(" ")}
                                >
                                    <span>{item.label}</span>
                                    <span className="font-mono text-[11px] opacity-80">{item.count}</span>
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            className="min-h-10 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => {
                                const stamp = snapshotStamp();
                                downloadJson(`diagnostic-snapshot-${stamp}.json`, {
                                    stamp,
                                    coverageSummary,
                                    defectSummary,
                                    defects: filteredDefects,
                                });
                            }}
                        >
                            Export Diagnostic Snapshot (JSON)
                        </button>
                    </div>

                    {filteredDefects.length === 0 ? (
                        <div className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm text-[color:var(--wf-text-muted)]">
                            Zero defects in this category. All displayable catalog items reconcile to direct routes, craftable recipes, exclusions, or explicit dispositions.
                        </div>
                    ) : (
                        <div className="mt-3 max-h-96 overflow-auto rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                            <table className="w-full text-sm">
                                <thead className="sticky top-0 bg-[color:var(--wf-surface-1)]">
                                    <tr className="border-b border-[color:var(--wf-border-subtle)]">
                                        <th className="text-left px-3 py-2 text-[color:var(--wf-text)] font-semibold">Category</th>
                                        <th className="text-left px-3 py-2 text-[color:var(--wf-text)] font-semibold">Severity</th>
                                        <th className="text-left px-3 py-2 text-[color:var(--wf-text)] font-semibold">Message</th>
                                        <th className="text-left px-3 py-2 text-[color:var(--wf-text)] font-semibold">Catalog ID</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredDefects.slice(0, 100).map((defect) => (
                                        <tr key={defect.id} className="border-b border-[color:var(--wf-border-subtle)] hover:bg-[color:var(--wf-hover)]">
                                            <td className="px-3 py-2 font-mono text-xs text-[color:var(--wf-text-muted)] whitespace-nowrap">{defect.category}</td>
                                            <td className="px-3 py-2 font-mono text-xs text-[color:var(--wf-text)] whitespace-nowrap">{defect.severity}</td>
                                            <td className="px-3 py-2 text-[color:var(--wf-text-strong)] break-words">{defect.message}</td>
                                            <td className="px-3 py-2 font-mono text-xs text-[color:var(--wf-text-dim)] break-all">{defect.context?.catalogId ?? defect.id}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {filteredDefects.length > 100 && (
                                <div className="px-3 py-2 text-xs text-[color:var(--wf-text-dim)]">
                                    Showing 100 of {filteredDefects.length.toLocaleString()} defects.
                                </div>
                            )}
                        </div>
                    )}
                </Section>
            )}

            {showProgress && (
                <Section
                    title="Progress Audit"
                    subtitle="Unified view of what is blocking or slowing progress right now."
                >
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                        <StatCard label="Locked by prereqs" value={fmtI(progressAudit.lockedByPrereqCount)} />
                        <StatCard label="Locked (no sources)" value={fmtI(progressAudit.lockedByNoSourceCount)} />
                        <StatCard label="Unknown acquisition" value={fmtI(progressAudit.lockedByUnknownAcqCount)} />
                        <StatCard label="Actionable with shortages" value={fmtI(progressAudit.actionableWithRemainingCount)} />
                    </div>

                    {progressAudit.resourceShortages.length > 0 && (
                        <div className="mt-4">
                            <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wide mb-2">
                                Top resource shortages (actionable items, by remaining)
                            </div>
                            <div className="max-h-64 overflow-auto rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                                <table className="w-full text-sm">
                                    <thead className="sticky top-0 bg-[color:var(--wf-surface-1)]">
                                        <tr className="border-b border-[color:var(--wf-border-subtle)]">
                                            <th className="text-left px-3 py-2 text-[color:var(--wf-text)] font-semibold">Item</th>
                                            <th className="text-right px-3 py-2 text-[color:var(--wf-text)] font-semibold w-24">Need</th>
                                            <th className="text-right px-3 py-2 text-[color:var(--wf-text)] font-semibold w-24">Have</th>
                                            <th className="text-right px-3 py-2 text-[color:var(--wf-text)] font-semibold w-24">Remaining</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {progressAudit.resourceShortages.map((r) => (
                                            <tr key={r.name} className="border-b border-[color:var(--wf-border-subtle)] hover:bg-[color:var(--wf-hover)]">
                                                <td className="px-3 py-2 text-[color:var(--wf-text-strong)] break-words">{r.name}</td>
                                                <td className="px-3 py-2 text-right text-[color:var(--wf-text)]">{r.totalNeed.toLocaleString()}</td>
                                                <td className="px-3 py-2 text-right text-[color:var(--wf-text)]">{r.have.toLocaleString()}</td>
                                                <td className="px-3 py-2 text-right font-semibold text-[color:var(--wf-warning)]">{r.remaining.toLocaleString()}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </Section>
            )}

            {showQuarantine && <QuarantinedRoutesReviewSection />}

            {showExports && (
            <>
            <Section
                title="Snapshot Export"
                subtitle="Downloads the exact JSON used by the planner so you can run jq tests locally (no placeholders)."
            >
                <div className="flex flex-wrap gap-2">
                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => {
                            const stamp = snapshotStamp();
                            const pair = plannerPair ?? computePlannerPair();
                            downloadJson(`requirements-snapshot-${stamp}.json`, pair.requirements);
                        }}
                    >
                        Download requirements snapshot
                    </button>

                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => {
                            const stamp = snapshotStamp();
                            const pair = plannerPair ?? computePlannerPair();
                            downloadJson(`farming-snapshot-${stamp}.json`, pair.farming);
                        }}
                    >
                        Download farming snapshot
                    </button>

                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => {
                            const stamp = snapshotStamp();
                            const pair = plannerPair ?? computePlannerPair();
                            downloadJson(`planner-snapshots-${stamp}.json`, pair);
                        }}
                    >
                        Download combined (requirements + farming)
                    </button>
                </div>

                <div className="mt-3 text-xs text-[color:var(--wf-text-dim)]">
                    Tip: after downloading, rename the newest files to{" "}
                    <span className="font-mono">requirements.json</span> and{" "}
                    <span className="font-mono">farming.json</span> so your jq commands stay stable.
                </div>
            </Section>

            <Section
                title="Drop-map sanity checks (Orokin Cell + Neurodes)"
                subtitle="Shows (1) what the drop-data layer returns, (2) which of those sources are missing from SOURCE_INDEX, and (3) what getAcquisitionByCatalogId ultimately returns."
            >
                <div className="flex flex-wrap gap-2">
                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => downloadJson("drop-map-sanity.json", dropMapSanity)}
                    >
                        Download sanity JSON
                    </button>

                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => {
                            void import("../catalog/items/acquisitionFromDropData").then((mod) => {
                                downloadJson("drop-data-acquisition-map.json", mod.deriveDropDataAcquisitionByCatalogId());
                            });
                        }}
                    >
                        Download drop-data acquisition map (JSON)
                    </button>
                </div>

                <details className="mt-3">
                    <summary className="cursor-pointer text-xs text-[color:var(--wf-text)]">Show sanity JSON</summary>
                    <pre className="mt-2 whitespace-pre-wrap break-words text-xs text-[color:var(--wf-text)] font-mono">
                        {JSON.stringify(dropMapSanity, null, 2)}
                    </pre>
                </details>

                <div className="mt-3 text-xs text-[color:var(--wf-text-muted)]">
                    CatalogIds with any sources from drop-data:{" "}
                    <span className="font-mono">{fmtI(dropAcqMapStats.catalogIdsWithSources)}</span>
                </div>
            </Section>
            </>
            )}

            {showDefects && (
            <>
            <Section
                title="Catalog Completeness"
                subtitle="Strict checks for Phase 1.2 data coverage. This does not guess."
            >
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <StatCard label="Displayable inventory items" value={fmtI(completeness.displayableInventoryCount)} />
                    <StatCard label="Missing acquisition" value={fmtI(completeness.missingAcquisitionCount)} />
                    <StatCard label="Unknown source references" value={fmtI(completeness.unknownSourceRefCount)} />
                    <StatCard
                        label="Total completeness issues"
                        value={fmtI(completeness.missingAcquisitionCount + completeness.unknownSourceRefCount)}
                    />
                </div>

                <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                        <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-2">
                            Missing acquisition (first 50)
                        </div>
                        {completeness.missingAcq.length === 0 ? (
                            <div className="text-sm text-[color:var(--wf-text-muted)]">None.</div>
                        ) : (
                            <ul className="list-disc pl-5 space-y-0.5 text-sm text-[color:var(--wf-text)]">
                                {completeness.missingAcq.slice(0, 50).map((x) => (
                                    <li key={`missing:${x.catalogId}`} className="break-words">
                                        <span className="font-semibold">{x.name}</span>{" "}
                                        <span className="text-[color:var(--wf-text-dim)] font-mono">({x.catalogId})</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {completeness.missingAcq.length > 50 && (
                            <div className="mt-2 text-xs text-[color:var(--wf-text-dim)]">
                                Showing 50 of {fmtI(completeness.missingAcq.length)}.
                            </div>
                        )}
                    </div>

                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                        <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-2">
                            Unknown source refs (first 50)
                        </div>
                        {completeness.unknownSourceRefs.length === 0 ? (
                            <div className="text-sm text-[color:var(--wf-text-muted)]">None.</div>
                        ) : (
                            <div className="space-y-2">
                                {completeness.unknownSourceRefs.slice(0, 50).map((x) => (
                                    <div
                                        key={`unknownsrc:${x.catalogId}`}
                                        className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"
                                    >
                                        <div className="text-sm font-semibold break-words">{x.name}</div>
                                        <div className="text-[11px] text-[color:var(--wf-text-dim)] mt-1 break-words">
                                            CatalogId: <span className="font-mono">{x.catalogId}</span>
                                        </div>
                                        <div className="text-xs text-[color:var(--wf-text-muted)] mt-2 break-words">
                                            Unknown sources:{" "}
                                            <span className="font-mono">{(x.sources ?? []).join(", ")}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                        {completeness.unknownSourceRefs.length > 50 && (
                            <div className="mt-2 text-xs text-[color:var(--wf-text-dim)]">
                                Showing 50 of {fmtI(completeness.unknownSourceRefs.length)}.
                            </div>
                        )}
                    </div>
                </div>

                <div className="mt-4 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                        <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">
                            Completeness export (JSON)
                        </div>
                        <button
                            className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                            onClick={() => {
                                const stamp = snapshotStamp();

                                // Attach meta at export time so each download is provably unique.
                                const obj = {
                                    meta: {
                                        stamp,
                                        mode: import.meta.env.MODE ?? null,
                                        gitSha: import.meta.env.VITE_GIT_SHA ?? null
                                    },
                                    ...completenessExportObject
                                };

                                // Fail closed if legacy ids ever regress back into the export.
                                assertNoLegacyMissionRewardIds(obj);

                                downloadJson(`catalog-completeness-${stamp}.json`, obj);
                            }}
                        >
                            Download catalog completeness JSON
                        </button>
                    </div>

                    <details className="mt-3">
                        <summary className="cursor-pointer text-xs text-[color:var(--wf-text)]">Show JSON</summary>
                        <pre className="mt-2 whitespace-pre-wrap break-words text-xs text-[color:var(--wf-text)] font-mono">
                            {JSON.stringify(completenessExportObject, null, 2)}
                        </pre>
                    </details>
                </div>
            </Section>

            <Section
                title="Catalog Price Coverage (Debug)"
                subtitle="Counts how many displayable inventory items actually have buildPrice and/or marketCost available in the merged catalog record."
            >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <StatCard label="Displayable inventory" value={fmtI(priceCoverage.displayableInventory)} />
                    <StatCard label="With buildPrice" value={fmtI(priceCoverage.withBuildPrice)} />
                    <StatCard label="With marketCost" value={fmtI(priceCoverage.withMarketCost)} />
                </div>
            </Section>
            </>
            )}

            {showExports && (
            <>
            <Section
                title="Unknown-acquisition cross-check (Drop-data)"
                subtitle="Compares the planner's unknown-acquisition list against the derived drop-data acquisition map, by catalogId. (Excludes /Lotus/Types/Recipes/*.)"
            >
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <StatCard label="Unknown-acquisition items" value={fmtI(unknownAcqCrossCheck.unknownCount)} />
                    <StatCard label="Unknown but HAS drop-data" value={fmtI(unknownAcqCrossCheck.withDropDataCount)} />
                    <StatCard label="Unknown and NO drop-data" value={fmtI(unknownAcqCrossCheck.withoutDropDataCount)} />
                    <StatCard
                        label="Likely failure mode"
                        value={unknownAcqCrossCheck.withDropDataCount > 0 ? "merge bug" : "join bug"}
                    />
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => downloadJson("unknown-acq-crosscheck.json", unknownAcqCrossCheck)}
                    >
                        Download cross-check (JSON)
                    </button>
                </div>
            </Section>

            <Section
                title="Unknown-recipe-acquisition cross-check (Drop-data)"
                subtitle="Same cross-check, but for blueprint/recipe items (reason=unknown-recipe-acquisition). This tells you whether drop-data has any sources for these recipe ids at all."
            >
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <StatCard label="Unknown recipe items" value={fmtI(unknownRecipeAcqCrossCheck.unknownCount)} />
                    <StatCard label="Recipe but HAS drop-data" value={fmtI(unknownRecipeAcqCrossCheck.withDropDataCount)} />
                    <StatCard label="Recipe and NO drop-data" value={fmtI(unknownRecipeAcqCrossCheck.withoutDropDataCount)} />
                    <StatCard
                        label="Likely failure mode"
                        value={unknownRecipeAcqCrossCheck.withDropDataCount > 0 ? "merge bug" : "missing sources"}
                    />
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => downloadJson("unknown-recipe-acq-crosscheck.json", unknownRecipeAcqCrossCheck)}
                    >
                        Download cross-check (JSON)
                    </button>
                </div>
            </Section>
            </>
            )}

            {showProgress && (
            <>
            <Section
                title="Planner Status Summary"
                subtitle="Fail-closed analysis of what is blocking progress. This page does not guess."
            >
                <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                    <StatCard label="Hidden (unknown acquisition)" value={fmtI(farmingStats.hiddenForUnknownAcquisition)} />
                    <StatCard
                        label="Hidden (recipe acquisition missing)"
                        value={fmtI(farmingStats.hiddenForUnknownRecipeAcquisition)}
                    />
                    <StatCard label="Hidden (missing prereqs)" value={fmtI(farmingStats.hiddenForMissingPrereqs)} />
                    <StatCard label="Hidden (no accessible sources)" value={fmtI(farmingStats.hiddenForNoAccessibleSources)} />
                    <StatCard label="Actionable items" value={fmtI(farmingStats.actionableItemsWithKnownAcquisition)} />
                    <StatCard label="Overlap sources" value={fmtI(farmingStats.overlapSourceCount)} />
                </div>
            </Section>

            <Section
                title="Top Blocking Prereqs"
                subtitle="Prereqs whose completion would unlock the largest number of currently blocked required items."
            >
                {blocking.length === 0 ? (
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm text-[color:var(--wf-text-muted)]">
                        No prereq blockers detected (or all blockers are uncurated source gates).
                    </div>
                ) : (
                    <div className="space-y-2">
                        {blocking.map((b) => (
                            <div key={b.prereqId} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                <div className="flex flex-col md:flex-row md:items-baseline md:justify-between gap-2">
                                    <div className="text-sm font-semibold break-words">{b.prereqId}</div>
                                    <div className="text-xs text-[color:var(--wf-text-muted)]">
                                        Blocks {fmtI(b.blockedItemCount)} items, {fmtI(b.blockedRemainingTotal)} remaining total
                                    </div>
                                </div>

                                {b.sampleItems.length > 0 && (
                                    <div className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                                        <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-1">
                                            Examples
                                        </div>
                                        <ul className="list-disc pl-5 space-y-0.5">
                                            {b.sampleItems.map((x) => (
                                                <li key={`${b.prereqId}:${x.name}`} className="break-words">
                                                    {x.name} (remaining {fmtI(x.remaining)})
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </Section>
            </>
            )}

            {showDebug && (
            <>
            <Section
                title="Unknown Acquisition (Debug)"
                subtitle="Non-blueprint items required by goals or syndicates that have no acquisition mapping at all."
            >
                {unknownAcquisition.length === 0 ? (
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm text-[color:var(--wf-text-muted)]">
                        No unknown-acquisition items detected.
                    </div>
                ) : (
                    <div className="space-y-2">
                        {unknownAcquisition.slice(0, 500).map((h) => (
                            <div key={String(h.key)} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                <div className="text-sm font-semibold break-words">{String(h.name ?? "Unknown")}</div>
                                <div className="text-xs text-[color:var(--wf-text-muted)] mt-1">Remaining {fmtN(h.remaining)}</div>
                                <div className="text-[11px] text-[color:var(--wf-text-dim)] mt-1 break-words">
                                    CatalogId: <span className="font-mono">{String(h.key)}</span>
                                </div>
                            </div>
                        ))}

                        {unknownAcquisition.length > 500 && (
                            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs text-[color:var(--wf-text-muted)]">
                                Rendering capped at 500 items to keep the page responsive. Use the download buttons above for full
                                exports.
                            </div>
                        )}
                    </div>
                )}
            </Section>

            <Section
                title="Recipe/Blueprint Acquisition Missing (Debug)"
                subtitle="Blueprint/recipe items that should be purchasable/researchable/droppable, but are not yet mapped to acquisition sources."
            >
                {unknownRecipeAcquisition.length === 0 ? (
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm text-[color:var(--wf-text-muted)]">
                        No recipe/blueprint acquisition gaps detected.
                    </div>
                ) : (
                    <div className="space-y-2">
                        {unknownRecipeAcquisition.slice(0, 500).map((h) => (
                            <div key={String(h.key)} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                <div className="text-sm font-semibold break-words">{String(h.name ?? "Unknown")}</div>
                                <div className="text-xs text-[color:var(--wf-text-muted)] mt-1">Remaining {fmtN(h.remaining)}</div>
                                <div className="text-[11px] text-[color:var(--wf-text-dim)] mt-1 break-words">
                                    CatalogId: <span className="font-mono">{String(h.key)}</span>
                                </div>
                            </div>
                        ))}

                        {unknownRecipeAcquisition.length > 500 && (
                            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs text-[color:var(--wf-text-muted)]">
                                Rendering capped at 500 items to keep the page responsive. Use the download buttons above for full
                                exports.
                            </div>
                        )}
                    </div>
                )}
            </Section>

            <Section
                title="Mastery Debug"
                subtitle="All items currently flagged as mastered in the store, with their XP values. Use this to cross-reference against the in-game codex."
            >
                <div className="flex flex-wrap gap-2 mb-3">
                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => downloadJson(`mastery-debug-${snapshotStamp()}.json`, masteryDebug)}
                    >
                        Download mastered list (JSON)
                    </button>
                </div>
                <div className="text-sm text-[color:var(--wf-text-muted)] mb-2">
                    Total mastered: <span className="font-mono text-[color:var(--wf-text)]">{masteryDebug.length}</span>
                </div>
                {masteryDebug.length === 0 ? (
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm text-[color:var(--wf-text-muted)]">
                        No mastered items in store. Import a profile first.
                    </div>
                ) : (
                    <details>
                        <summary className="cursor-pointer text-xs text-[color:var(--wf-text-muted)]">Show all {masteryDebug.length} mastered items</summary>
                        <div className="mt-2 space-y-1 max-h-96 overflow-auto">
                            {masteryDebug.map((r) => (
                                <div key={r.catalogId} className="flex items-baseline gap-2 text-xs">
                                    <span className="text-[color:var(--wf-text)] w-48 shrink-0 truncate" title={r.name}>{r.name}</span>
                                    <span className="text-[color:var(--wf-text-dim)] font-mono">{r.xp.toLocaleString()} XP</span>
                                    <span className="text-[color:var(--wf-text-dim)] font-mono truncate">{r.path}</span>
                                </div>
                            ))}
                        </div>
                    </details>
                )}
            </Section>

            <StarChartBrowser />
            <CatalogEntryBrowser />
            </>
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Debug tools (moved from Systems page)
// ---------------------------------------------------------------------------

function StarChartBrowser() {
    const planets = useMemo(() => {
        const ps = [...STAR_CHART_DATA.planets];
        ps.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
        return ps;
    }, []);

    const nodes = useMemo(() => {
        const ns = [...STAR_CHART_DATA.nodes];
        ns.sort((a, b) => a.name.localeCompare(b.name));
        return ns;
    }, []);

    const [planetId, setPlanetId] = useState<string>(() => planets[0]?.id ?? "");
    const nodesForPlanet = useMemo(() => nodes.filter((n) => n.planetId === planetId), [nodes, planetId]);
    const [nodeId, setNodeId] = useState<string>(() => nodesForPlanet[0]?.id ?? "");
    // Derive a safe selection during render instead of synchronously updating state.
    const validNodeId = nodesForPlanet.some((n) => n.id === nodeId) ? nodeId : nodesForPlanet[0]?.id ?? "";
    const selectedNode = useMemo(() => nodes.find((n) => n.id === validNodeId) ?? null, [nodes, validNodeId]);
    const planetName = useMemo(() => planets.find((p) => p.id === planetId)?.name ?? planetId, [planets, planetId]);

    const dropSourceIds = useMemo(() => (validNodeId ? getDropSourcesForStarChartNode(validNodeId) : []), [validNodeId]);
    const [lootState, setLootState] = useState<{ nodeId: string; rows: NodeLootItem[] }>({
        nodeId: "",
        rows: [],
    });
    useEffect(() => {
        if (!validNodeId) return;
        let active = true;
        void import("../domain/logic/nodeLootIndex")
            .then((mod) => {
                if (!active) return;
                try {
                    setLootState({ nodeId: validNodeId, rows: mod.getLootForStarChartNode(validNodeId) });
                } catch {
                    setLootState({ nodeId: validNodeId, rows: [] });
                }
            })
            .catch(() => {
                if (active) setLootState({ nodeId: validNodeId, rows: [] });
            });
        return () => {
            active = false;
        };
    }, [validNodeId]);
    const loot = lootState.nodeId === validNodeId ? lootState.rows : [];

    return (
        <Section
            title="Star Chart Browser (Debug)"
            subtitle="Select a planet and node to see which catalog items reference that node's drop-table sources."
        >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                    <label htmlFor="diagnostics-planet-select" className="block text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-1">Planet</label>
                    <select
                        id="diagnostics-planet-select"
                        className="min-h-10 w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        value={planetId}
                        onChange={(e) => setPlanetId(e.target.value)}
                    >
                        {planets.map((p) => (
                            <option key={p.id} value={p.id}>{p.name} ({p.id})</option>
                        ))}
                    </select>
                </div>
                <div>
                    <label htmlFor="diagnostics-node-select" className="block text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-1">Node</label>
                    <select
                        id="diagnostics-node-select"
                        className="min-h-10 w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        value={validNodeId}
                        onChange={(e) => setNodeId(e.target.value)}
                        disabled={nodesForPlanet.length === 0}
                    >
                        {nodesForPlanet.length === 0
                            ? <option value="">(No nodes defined for {planetName} yet)</option>
                            : nodesForPlanet.map((n) => (
                                <option key={n.id} value={n.id}>{n.name} [{n.nodeType}]</option>
                            ))}
                    </select>
                </div>
            </div>

            <div className="mt-4 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-2">Selection</div>
                {selectedNode ? (
                    <div className="text-sm text-[color:var(--wf-text)] break-words">
                        <span className="font-semibold">{selectedNode.name}</span>{" "}
                        <span className="text-[color:var(--wf-text-dim)] font-mono">({selectedNode.id})</span>
                    </div>
                ) : (
                    <div className="text-sm text-[color:var(--wf-text-muted)]">No node selected.</div>
                )}
                <div className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                    Drop-source ids mapped to this node: <span className="font-mono">{dropSourceIds.length}</span>
                </div>
                {dropSourceIds.length > 0 && (
                    <div className="mt-2 space-y-1">
                        {dropSourceIds.slice(0, 10).map((sid) => {
                            const label = SOURCE_INDEX[sid as SourceId]?.label ?? null;
                            return (
                                <div key={sid} className="text-xs break-words">
                                    <span className="font-mono text-[color:var(--wf-text)]">{sid}</span>
                                    {label && <span className="text-[color:var(--wf-text-dim)]"> — {label}</span>}
                                </div>
                            );
                        })}
                        {dropSourceIds.length > 10 && (
                            <div className="text-xs text-[color:var(--wf-text-dim)]">Showing 10 of {dropSourceIds.length}.</div>
                        )}
                    </div>
                )}
            </div>

            <div className="mt-4 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                <div className="flex items-baseline justify-between gap-2">
                    <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Obtainable items (by source reference)</div>
                    <div className="text-xs text-[color:var(--wf-text-muted)]">Count: <span className="font-mono">{loot.length}</span></div>
                </div>
                {dropSourceIds.length === 0 ? (
                    <div className="mt-2 text-sm text-[color:var(--wf-text-muted)]">This node has no mapped drop sources yet.</div>
                ) : loot.length === 0 ? (
                    <div className="mt-2 text-sm text-[color:var(--wf-text-muted)]">No catalog items currently reference these sources.</div>
                ) : (
                    <ul className="mt-3 list-disc pl-5 space-y-0.5 text-sm text-[color:var(--wf-text)]">
                        {loot.slice(0, 200).map((it) => (
                            <li key={it.catalogId} className="break-words">
                                <span className="font-semibold">{it.name}</span>{" "}
                                <span className="text-[color:var(--wf-text-dim)] font-mono">({it.catalogId})</span>
                            </li>
                        ))}
                    </ul>
                )}
                {loot.length > 200 && (
                    <div className="mt-2 text-xs text-[color:var(--wf-text-dim)]">Rendering capped at 200 items.</div>
                )}
            </div>
        </Section>
    );
}

const QUARANTINE_ROW_CAP = 100;

function quarantineReasonBadgeStyle(reason: QuarantineReason): string {
    switch (reason) {
        case "uncorroborated-secondary":
            return "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]";
        case "invalid-source":
            return "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]";
        case "retired-replaced":
            return "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]";
        case "retired-obsolete":
            return "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] text-[color:var(--wf-text-muted)]";
        case "duplicate-alias":
            return "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]";
    }
}

function QuarantinedRoutesReviewSection() {
    const [ledger, setLedger] = useState<AcquisitionQuarantineLedger | null>(null);
    const [loading, setLoading] = useState(true);
    const [reasonFilter, setReasonFilter] = useState<QuarantineReason | "all">("all");
    const [query, setQuery] = useState("");
    const [showAll, setShowAll] = useState(false);

    useEffect(() => {
        let cancelled = false;
        loadAcquisitionQuarantineLedger().then((loaded) => {
            if (cancelled) return;
            setLedger(loaded);
            setLoading(false);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const filteredEntries = useMemo(() => {
        if (!ledger) return [];
        return filterQuarantinedRoutes(ledger.entries, { reason: reasonFilter, query });
    }, [ledger, reasonFilter, query]);

    const visibleEntries = useMemo(
        () => (showAll ? filteredEntries : filteredEntries.slice(0, QUARANTINE_ROW_CAP)),
        [filteredEntries, showAll],
    );

    const retiredOrReplacedCount = ledger
        ? ledger.countsByReason["retired-replaced"] + ledger.countsByReason["retired-obsolete"]
        : 0;

    return (
        <Section
            title="Quarantined & Pruned Acquisition Routes (Review)"
            subtitle="Lazily loaded audit ledger of uncorroborated secondary, invalid, replaced, or retired routes removed from player-facing acquisition tables."
        >
            {loading ? (
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4 text-sm text-[color:var(--wf-text-muted)]">
                    Loading quarantine review ledger...
                </div>
            ) : !ledger ? (
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4 text-sm text-[color:var(--wf-text-muted)]">
                    Quarantine ledger snapshot is unavailable in this environment (expected{" "}
                    <span className="font-mono text-[color:var(--wf-text)]">data/acquisition-quarantine.v1.auto.json.gz</span>).
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <StatCard label="Total Quarantined" value={fmtI(ledger.totalQuarantined)} />
                        <StatCard label="Uncorroborated" value={fmtI(ledger.countsByReason["uncorroborated-secondary"])} />
                        <StatCard label="Invalid / Ghost" value={fmtI(ledger.countsByReason["invalid-source"])} />
                        <StatCard label="Retired / Replaced" value={fmtI(retiredOrReplacedCount)} />
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter quarantined routes by reason">
                        <button
                            type="button"
                            aria-pressed={reasonFilter === "all"}
                            className={[
                                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                                reasonFilter === "all"
                                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                            ].join(" ")}
                            onClick={() => {
                                setReasonFilter("all");
                                setShowAll(false);
                            }}
                        >
                            <span>All</span>
                            <span className="font-mono text-[11px] opacity-80">{fmtI(ledger.totalQuarantined)}</span>
                        </button>

                        {QUARANTINE_REASONS.map((reason) => {
                            const active = reasonFilter === reason;
                            return (
                                <button
                                    key={reason}
                                    type="button"
                                    aria-pressed={active}
                                    className={[
                                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                                        active
                                            ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                                    ].join(" ")}
                                    onClick={() => {
                                        setReasonFilter(reason);
                                        setShowAll(false);
                                    }}
                                >
                                    <span>{QUARANTINE_REASON_LABELS[reason]}</span>
                                    <span className="font-mono text-[11px] opacity-80">{fmtI(ledger.countsByReason[reason])}</span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="mt-3 flex flex-col sm:flex-row gap-2 sm:items-center">
                        <input
                            type="search"
                            aria-label="Search quarantined routes"
                            placeholder="Search by item name, item ID, source ID, dataset, or explanation..."
                            className="flex-1 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:border-[color:var(--wf-accent-border)] focus:outline-none"
                            value={query}
                            onChange={(e) => {
                                setQuery(e.target.value);
                                setShowAll(false);
                            }}
                        />
                        <button
                            type="button"
                            className="shrink-0 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm font-medium text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)]"
                            onClick={() => downloadJson(`acquisition-quarantine-${snapshotStamp()}.json`, ledger)}
                        >
                            Download Quarantine JSON
                        </button>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--wf-text-muted)]">
                        <div>
                            Showing <span className="font-mono text-[color:var(--wf-text-strong)]">{fmtI(visibleEntries.length)}</span> of{" "}
                            <span className="font-mono text-[color:var(--wf-text-strong)]">{fmtI(filteredEntries.length)}</span> matching routes
                            {ledger.generatedBy && (
                                <span className="ml-2 text-[color:var(--wf-text-dim)]">· Generated by {ledger.generatedBy}</span>
                            )}
                        </div>
                        {filteredEntries.length > QUARANTINE_ROW_CAP && (
                            <button
                                type="button"
                                className="rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                                onClick={() => setShowAll((prev) => !prev)}
                            >
                                {showAll ? `Show first ${QUARANTINE_ROW_CAP}` : `Show all (${fmtI(filteredEntries.length)})`}
                            </button>
                        )}
                    </div>

                    {filteredEntries.length === 0 ? (
                        <div className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4 text-sm text-[color:var(--wf-text-muted)]">
                            No quarantined routes match the current filter.
                        </div>
                    ) : (
                        <div className="mt-3 max-h-[32rem] overflow-auto rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
                            <table className="w-full text-left text-xs">
                                <thead className="sticky top-0 z-10 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-[11px] uppercase tracking-wide text-[color:var(--wf-text-muted)]">
                                    <tr>
                                        <th className="px-3 py-2 font-semibold">Item</th>
                                        <th className="px-3 py-2 font-semibold">Reason</th>
                                        <th className="px-3 py-2 font-semibold">Source</th>
                                        <th className="px-3 py-2 font-semibold">Original Datasets</th>
                                        <th className="px-3 py-2 font-semibold">Explanation</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleEntries.map((entry) => (
                                        <tr
                                            key={entry.routeId}
                                            className="border-b border-[color:var(--wf-border-subtle)] align-top transition-colors hover:bg-[color:var(--wf-hover)]"
                                        >
                                            <td className="px-3 py-2.5 min-w-[11rem]">
                                                <div className="font-semibold text-[color:var(--wf-text-strong)] break-words">
                                                    {entry.rewardName || entry.rewardItemId}
                                                </div>
                                                <div className="mt-0.5 font-mono text-[11px] text-[color:var(--wf-text-dim)] break-all">
                                                    {entry.rewardItemId}
                                                </div>
                                            </td>
                                            <td className="px-3 py-2.5 whitespace-nowrap">
                                                <span
                                                    className={[
                                                        "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                                        quarantineReasonBadgeStyle(entry.reason),
                                                    ].join(" ")}
                                                >
                                                    {QUARANTINE_REASON_LABELS[entry.reason]}
                                                </span>
                                                <div className="mt-1 font-mono text-[10px] text-[color:var(--wf-text-dim)]">
                                                    {entry.originalAvailability}
                                                </div>
                                            </td>
                                            <td className="px-3 py-2.5 min-w-[12rem]">
                                                <div className="font-mono text-[color:var(--wf-text)] break-all">{entry.sourceId}</div>
                                                <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-dim)]">{entry.sourceKind}</div>
                                                {entry.replacementSourceId && (
                                                    <div className="mt-1 text-[11px] text-[color:var(--wf-info)] break-all">
                                                        → <span className="font-mono">{entry.replacementSourceId}</span>
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-3 py-2.5 min-w-[10rem]">
                                                <div className="space-y-0.5 font-mono text-[11px] text-[color:var(--wf-text-muted)] break-all">
                                                    {entry.originalDatasets.length > 0 ? (
                                                        entry.originalDatasets.map((dataset) => (
                                                            <div key={dataset}>{dataset}</div>
                                                        ))
                                                    ) : (
                                                        <span className="text-[color:var(--wf-text-dim)]">—</span>
                                                    )}
                                                </div>
                                                {entry.originalSources.length > 0 && (
                                                    <div className="mt-1 text-[10px] text-[color:var(--wf-text-dim)]">
                                                        Sources: {entry.originalSources.join(", ")}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-3 py-2.5 min-w-[14rem] text-[color:var(--wf-text)] break-words">
                                                {entry.explanation}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </>
            )}
        </Section>
    );
}

function CatalogEntryBrowser() {
    const [query, setQuery] = useState("");
    const [submittedQuery, setSubmittedQuery] = useState("");

    const searchResults = useMemo(() => {
        const q = submittedQuery.trim().toLowerCase();
        if (!q) return [];
        const results: Array<{ id: string; name: string; score: number }> = [];
        for (const [id, rec] of Object.entries(FULL_CATALOG.recordsById)) {
            const name = rec.displayName;
            const idStr = String(id).toLowerCase();
            const nameStr = String(name).toLowerCase();
            let score = 0;
            if (idStr === q || nameStr === q) score = 100;
            else if (idStr.startsWith(q) || nameStr.startsWith(q)) score = 80;
            else if (idStr.includes(q) || nameStr.includes(q)) score = 50;
            if (score > 0) results.push({ id, name: String(name || id), score });
        }
        results.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
        return results.slice(0, 20);
    }, [submittedQuery]);

    const [selectedId, setSelectedId] = useState<string | null>(null);
    const selectedRec = useMemo(() => (selectedId ? FULL_CATALOG.recordsById[selectedId as keyof typeof FULL_CATALOG.recordsById] ?? null : null), [selectedId]);
    const selectedAcq = useMemo(() => {
        if (!selectedId) return null;
        try { return getAcquisitionByCatalogId(selectedId as keyof typeof FULL_CATALOG.recordsById); } catch { return null; }
    }, [selectedId]);

    return (
        <Section
            title="Catalog Entry Browser (Debug)"
            subtitle="Search for any catalog item by name or ID and inspect its raw record and acquisition data."
        >
            <div className="flex gap-2">
                <input
                    aria-label="Search catalog entries by name or ID"
                    className="min-h-10 flex-1 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] placeholder:text-[color:var(--wf-text-dim)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    placeholder="Search by name or catalog ID..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") setSubmittedQuery(query); }}
                />
                <button
                    className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                    onClick={() => setSubmittedQuery(query)}
                >
                    Search
                </button>
            </div>

            {submittedQuery && searchResults.length === 0 && (
                <div className="mt-3 text-sm text-[color:var(--wf-text-muted)]">No matches for "{submittedQuery}".</div>
            )}

            {searchResults.length > 0 && (
                <div className="mt-3 max-h-48 overflow-auto rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                    {searchResults.map((r) => (
                        <button
                            key={r.id}
                            className={["w-full text-left px-3 py-2 text-sm border-b border-[color:var(--wf-border-subtle)] hover:bg-[color:var(--wf-hover)]", selectedId === r.id ? "bg-[color:var(--wf-surface-2)]" : ""].join(" ")}
                            onClick={() => setSelectedId(r.id)}
                        >
                            <span className="font-semibold text-[color:var(--wf-text-strong)]">{r.name}</span>
                            <span className="ml-2 text-xs text-[color:var(--wf-text-dim)] font-mono break-all">{r.id}</span>
                        </button>
                    ))}
                    {searchResults.length === 20 && (
                        <div className="px-3 py-2 text-xs text-[color:var(--wf-text-dim)]">Showing top 20 results. Refine your search.</div>
                    )}
                </div>
            )}

            {selectedId && selectedRec && (
                <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                        <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-2">Catalog Record</div>
                        <div className="text-sm text-[color:var(--wf-text-strong)] font-semibold break-words">
                            {selectedRec.displayName ?? selectedId}
                        </div>
                        <div className="text-xs text-[color:var(--wf-text-dim)] font-mono mt-1 break-all">{selectedId}</div>
                        {selectedRec.categories.length > 0 && (
                            <div className="text-xs text-[color:var(--wf-text-muted)] mt-1">Category: {selectedRec.categories.join(", ")}</div>
                        )}
                        <details className="mt-3">
                            <summary className="cursor-pointer text-xs text-[color:var(--wf-text-muted)]">Show raw record JSON</summary>
                            <pre className="mt-2 whitespace-pre-wrap break-words text-xs text-[color:var(--wf-text)] font-mono max-h-64 overflow-auto">
                                {JSON.stringify(selectedRec, null, 2)}
                            </pre>
                        </details>
                    </div>
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                        <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-2">Acquisition Data</div>
                        {selectedAcq ? (
                            <div>
                                <div className="text-xs text-[color:var(--wf-text-muted)] mb-1">
                                    Sources: {selectedAcq.sources.length}
                                </div>
                                {selectedAcq.sources.map((src: string) => {
                                    const label = SOURCE_INDEX[src as SourceId]?.label ?? null;
                                    return (
                                        <div key={src} className="text-xs break-words">
                                            <span className="font-mono text-[color:var(--wf-text)]">{src}</span>
                                            {label && <span className="text-[color:var(--wf-text-dim)]"> — {label}</span>}
                                        </div>
                                    );
                                })}
                                <details className="mt-3">
                                    <summary className="cursor-pointer text-xs text-[color:var(--wf-text-muted)]">Show raw acquisition JSON</summary>
                                    <pre className="mt-2 whitespace-pre-wrap break-words text-xs text-[color:var(--wf-text)] font-mono max-h-64 overflow-auto">
                                        {JSON.stringify(selectedAcq, null, 2)}
                                    </pre>
                                </details>
                            </div>
                        ) : (
                            <div className="text-sm text-[color:var(--wf-text-muted)]">No acquisition data mapped for this item.</div>
                        )}
                    </div>
                </div>
            )}
        </Section>
    );
}

