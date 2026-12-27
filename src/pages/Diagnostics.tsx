// ===== FILE: src/pages/Diagnostics.tsx =====
// src/pages/Diagnostics.tsx

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useTrackerStore } from "../store/store";
import type * as CatalogModule from "../domain/catalog/loadFullCatalog";
import type * as AcquisitionModule from "../catalog/items/itemAcquisition";
import type * as SourceModule from "../catalog/sources/sourceCatalog";
import type * as DefectModule from "../domain/logic/defectRegistry";
import type * as PlannerModule from "../domain/logic/requirementEngine";
import type * as PrerequisitesModule from "../domain/logic/syndicatePrereqs";
import type * as StarChartModule from "../domain/catalog/starChart";
import type * as NodeDropModule from "../domain/catalog/starChart/nodeDropSourceMap";
import type { FarmingItemLine } from "../domain/logic/requirementEngine";
import type { Source } from "../catalog/sources/sourceCatalog";
import { normalizeSourceId, type SourceId } from "../domain/ids/sourceIds";
import type { AcquisitionDef as DropAcquisitionDef } from "../catalog/items/acquisitionFromDropData";
import type { DefectCategory } from "../domain/logic/defectRegistry";
import type { NodeLootItem } from "../domain/logic/nodeLootIndex";
import { WorkspaceAction, WorkspaceSection, WorkspaceSegmented, WorkspaceSegmentedButton } from "../components/workspace/WorkspaceChrome";
import { assertTextWithinImportLimit } from "../lib/importBounds";
import {
    QUARANTINE_REASON_LABELS,
    QUARANTINE_REASONS,
    filterQuarantinedRoutes,
    loadAcquisitionQuarantineLedger,
    type AcquisitionQuarantineLedger,
    type QuarantineReason,
} from "../domain/items/acquisitionQuarantine";

type DropMap = Record<string, DropAcquisitionDef>;
type SourceIndex = Readonly<Record<SourceId, Source>>;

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

function downloadJson(filename: string, json: string) {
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

function useDiagnosticExport() {
    const [exportError, setExportError] = useState("");
    function exportJson(filename: string, value: unknown, validate?: (json: string) => void) {
        try {
            const json = JSON.stringify(value, null, 2);
            assertTextWithinImportLimit(json, "Diagnostic export");
            validate?.(json);
            downloadJson(filename, json);
            setExportError("");
        } catch (error) {
            setExportError(`${error instanceof Error ? error.message : "Could not download the diagnostic export."} Narrow the diagnostic selection, or report the error if it persists.`);
        }
    }
    return { exportJson, exportError, setExportError };
}

function DiagnosticError({ children }: { children: ReactNode }) {
    return <div role="alert" className="rounded-xl border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] p-3 text-sm text-[color:var(--wf-danger)]">{children}</div>;
}

function AuditDisclosure({ label, render }: { label: string; render: () => ReactNode }) {
    const [open, setOpen] = useState(false);
    return (
        <details className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3" onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary className="min-h-11 cursor-pointer rounded-lg py-2 text-sm font-medium text-[color:var(--wf-text-strong)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]">{label}</summary>
            {open ? render() : null}
        </details>
    );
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

/** These retired IDs must not appear in the completeness export. */
function assertNoLegacyMissionRewardIds(json: string): void {
    const legacy = [
        "data:missionreward/deimos/albrechts-laboratories",
        "data:missionreward/deimos/albrechts-laboratories/rotationc",
        "data:missionreward/saturn/lunaro",
        "data:missionreward/saturn/lunaro/rotationb"
    ];

    const hit = legacy.find((id) => json.includes(`"${id}"`));
    if (hit) {
        throw new Error(`Cannot export: retired source ID “${hit}”. Correct this reference to its current source ID in the catalog.`);
    }
}

const DEBUG_CATALOG_IDS = {
    orokinCell: "items:/Lotus/Types/Items/MiscItems/OrokinCell",
    neurode: "items:/Lotus/Types/Items/MiscItems/Neurode"
};

function isRecipeKey(catalogId: string): boolean {
    return catalogId.includes("/Lotus/Types/Recipes/");
}

type AuditSection = "defects" | "progress" | "quarantine" | "exports" | "debug";
type DiagnosticsSectionKey = AuditSection | "overview" | "all";

const AUDIT_SECTIONS: Array<{ key: AuditSection; label: string }> = [
    { key: "defects", label: "Defects & Coverage" },
    { key: "quarantine", label: "Quarantined Routes" },
    { key: "progress", label: "Progress Audit" },
    { key: "exports", label: "Snapshots & Sanity" },
    { key: "debug", label: "Debug Browsers" },
];

const DIAGNOSTICS_SECTION_TABS: Array<{ key: DiagnosticsSectionKey; label: string }> = [
    { key: "overview", label: "Overview" }, ...AUDIT_SECTIONS, { key: "all", label: "All Sections" },
];

type DataAuditSection = Exclude<AuditSection, "quarantine">;
type AuditAssets = {
    catalog: typeof CatalogModule;
    acquisition: typeof AcquisitionModule;
    sources: typeof SourceModule;
    registry: typeof DefectModule | null;
    planner: [typeof PlannerModule, typeof PrerequisitesModule] | null;
    starChart: [typeof StarChartModule, typeof NodeDropModule] | null;
};

async function loadAuditAssets(section: DataAuditSection): Promise<AuditAssets> {
    // These modules parse large catalogs and build indexes at evaluation time, so load them only on section entry.
    const [catalog, acquisition, sources, registry, planner, starChart] = await Promise.all([
        import("../domain/catalog/loadFullCatalog"),
        import("../catalog/items/itemAcquisition"),
        import("../catalog/sources/sourceCatalog"),
        section === "defects" ? import("../domain/logic/defectRegistry") : null,
        section !== "defects" ? Promise.all([
            import("../domain/logic/requirementEngine"),
            import("../domain/logic/syndicatePrereqs"),
        ]) : null,
        section === "debug" ? Promise.all([
            import("../domain/catalog/starChart"),
            import("../domain/catalog/starChart/nodeDropSourceMap"),
        ]) : null,
    ]);
    if (registry) await registry.hydrateDefectRegistryDispositions();
    return { catalog, acquisition, sources, registry, planner, starChart };
}

function AuditPanel({ section }: { section: DataAuditSection }) {
    const [result, setResult] = useState<{ assets: AuditAssets } | { error: string } | null>(null);
    useEffect(() => {
        let active = true;
        void loadAuditAssets(section).then(
            (assets) => { if (active) setResult({ assets }); },
            (error: unknown) => {
                if (active) setResult({ error: error instanceof Error ? error.message : "Audit data is unavailable." });
            },
        );
        return () => { active = false; };
    }, [section]);

    if (!result) return <p role="status" className="px-1 text-sm text-[color:var(--wf-text-muted)]">Loading audit data…</p>;
    if ("error" in result) return <DiagnosticError>Could not open this audit. {result.error} Reload Tenno-Hub to retry.</DiagnosticError>;
    return <DiagnosticsAudit activeSection={section} assets={result.assets} />;
}

function DiagnosticsPanel({ section }: { section: AuditSection }) {
    if (section === "quarantine") return <QuarantinedRoutesReviewSection />;
    if (section === "exports") {
        return (
            <div className="space-y-4">
                <SourceIdLookup />
                <AuditDisclosure label="Planner snapshots and drop-data checks" render={() => <AuditPanel section="exports" />} />
            </div>
        );
    }
    return <AuditPanel section={section} />;
}

export default function Diagnostics() {
    const [activeSection, setActiveSection] = useState<DiagnosticsSectionKey>("overview");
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
                                className="min-h-11 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                {item.label}
                            </WorkspaceSegmentedButton>
                        ))}
                    </WorkspaceSegmented>
                </nav>
            </header>
            {activeSection === "overview" ? (
                <Section title="Choose a diagnostic section" subtitle="Individual audits load only when you open them.">
                    <p className="text-sm text-[color:var(--wf-text-muted)]">For a source ID lookup or planner export, open Snapshots &amp; Sanity. For an item or Star Chart node lookup, open Debug Browsers.</p>
                </Section>
            ) : activeSection === "all" ? (
                AUDIT_SECTIONS.map(({ key, label }) => <AuditDisclosure key={key} label={label} render={() => <DiagnosticsPanel section={key} />} />)
            ) : <DiagnosticsPanel key={activeSection} section={activeSection} />}
        </div>
    );
}

function DiagnosticsAudit({ activeSection, assets }: { activeSection: DataAuditSection; assets: AuditAssets }) {
    const { catalog: { FULL_CATALOG }, acquisition: { getAcquisitionByCatalogId }, sources: { SOURCE_INDEX }, registry, planner, starChart } = assets;
    const showDefects = activeSection === "defects";
    const showProgress = activeSection === "progress";
    const showExports = activeSection === "exports";
    const showDebug = activeSection === "debug";
    const [defectFilter, setDefectFilter] = useState<"all" | DefectCategory>("all");
    const { exportJson, exportError, setExportError } = useDiagnosticExport();

    const syndicates = useTrackerStore((s) => s.state.syndicates ?? EMPTY_LIST);
    const goals = useTrackerStore((s) => s.state.goals ?? EMPTY_LIST);
    const completedPrereqs = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_BOOLEAN_MAP);
    const inventory = useTrackerStore((s) => s.state.inventory);
    const masteryState = useTrackerStore((s) => s.state.mastery);
    const masteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const nodeCompletedMap = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_BOOLEAN_MAP);
    const railjackIntrinsics = useTrackerStore((s) => s.state.intrinsics?.railjack ?? EMPTY_NUMBER_MAP);
    const [dropMap, setDropMap] = useState<DropMap | null>(null);
    const [dropError, setDropError] = useState("");

    useEffect(() => {
        if (!showExports) return;
        let active = true;
        // Drop-data derivation initializes large reverse indexes; only open in Snapshots & Sanity or on export.
        void import("../catalog/items/acquisitionFromDropData")
            .then((mod) => {
                if (!active) return;
                setDropMap(mod.deriveDropDataAcquisitionByCatalogId());
            })
            .catch((error: unknown) => {
                if (active) setDropError(`Could not load drop-data checks. ${error instanceof Error ? error.message : "Drop data is unavailable."} Reload Tenno-Hub to retry.`);
            });
        return () => {
            active = false;
        };
    }, [showExports]);

    const plannerResult = useMemo(() => {
        if (!planner) return null;
        const [{ buildRequirementsSnapshot, buildFarmingSnapshot }, { deriveCompletedMap }] = planner;
        try {
            const completed = deriveCompletedMap(completedPrereqs, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, inventory.counts);
            const requirements = buildRequirementsSnapshot({ syndicates, goals, completedPrereqs: completed, inventory });
            const farming = buildFarmingSnapshot({ requirements, completedPrereqs: completed });
            return { snapshots: { requirements, farming } };
        } catch (error) {
            return { error: `${error instanceof Error ? error.message : "Planner data is unavailable."} Review the source and catalog IDs in your goals before retrying.` };
        }
    }, [planner, completedPrereqs, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, inventory, goals]);
    const plannerPair = plannerResult?.snapshots;

    const farming = plannerPair?.farming ?? null;

    const unknownAcquisition = useMemo(() => showDebug
        ? farming?.hidden.filter((h) => h.reason === "unknown-acquisition") ?? EMPTY_LIST
        : EMPTY_LIST, [farming, showDebug]);
    const unknownRecipeAcquisition = useMemo(() => showDebug
        ? farming?.hidden.filter((h) => h.reason === "unknown-recipe-acquisition") ?? EMPTY_LIST
        : EMPTY_LIST, [farming, showDebug]);

    // Cross-check: items flagged unknown-acquisition vs derived drop-data acquisition map (by catalogId)
    // IMPORTANT: This explicitly excludes /Lotus/Types/Recipes/ so it matches the UI subtitle.
    const unknownAcqCrossCheck = useMemo(() => {
        if (!dropMap || !farming) return null;
        const unknown = farming.hidden
            .filter((h) => h?.reason === "unknown-acquisition")
            .filter((h) => !isRecipeKey(String(h?.key ?? "")));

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
    }, [dropMap, farming]);

    // Cross-check: items flagged unknown-recipe-acquisition vs derived drop-data acquisition map (by catalogId)
    // This is intentionally recipe-only (so you can see whether drop-data has anything for these blueprint/part recipes).
    const unknownRecipeAcqCrossCheck = useMemo(() => {
        if (!dropMap || !farming) return null;
        const unknown = farming.hidden.filter((h) => h.reason === "unknown-recipe-acquisition");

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
    }, [dropMap, farming]);

    const blocking = useMemo(() => {
        if (!showProgress || !farming) return EMPTY_LIST;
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
    }, [farming, showProgress]);

    const completeness = useMemo(() => {
        if (!registry) return null;
        const displayableInventoryIds = FULL_CATALOG.displayableInventoryItemIds;

        const missingAcq: CompletenessIssueRow[] = [];
        const unknownSourceRefs: CompletenessIssueRow[] = [];

        for (const id of displayableInventoryIds) {
            const rec = FULL_CATALOG.recordsById[id];
            const name = typeof rec?.displayName === "string" ? rec.displayName : String(id);

            const acq = getAcquisitionByCatalogId(id);
            const srcs = acq && Array.isArray(acq.sources) ? acq.sources : [];

            if (srcs.length === 0) {
                if (registry.isItemMissingAcquisition(id)) {
                    missingAcq.push({ catalogId: String(id), name, issue: "missing-acquisition" });
                }
                continue;
            }

            const unknown = srcs
                .map((s) => String(s))
                .filter((s) => !Object.hasOwn(SOURCE_INDEX, s));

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
            displayableInventoryCount: displayableInventoryIds.length,
            missingAcquisitionCount: missingAcq.length,
            unknownSourceRefCount: unknownSourceRefs.length,
            missingAcq,
            unknownSourceRefs
        };
    }, [FULL_CATALOG, SOURCE_INDEX, getAcquisitionByCatalogId, registry]);

    function buildDropMapSanity(dropMap: DropMap) {

        const rows = Object.entries(DEBUG_CATALOG_IDS).map(([k, catalogId]) => {
            const drop = dropMap[catalogId] ?? null;
            const dropSources: string[] = Array.isArray(drop?.sources) ? drop.sources.map(String) : [];

            const dropSourcesUnknown = dropSources.filter((s) => !Object.hasOwn(SOURCE_INDEX, s));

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
                dropSourcesKnownCount: dropSources.length - dropSourcesUnknown.length,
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
    }
    const dropMapSanity = dropMap ? buildDropMapSanity(dropMap) : null;

    const priceCoverage = useMemo(() => {
        if (!showDefects) return null;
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
    }, [FULL_CATALOG, showDefects]);

    const farmingStats = farming?.stats;

    const progressAudit = useMemo(() => {
        if (!showProgress || !farming) return null;
        const hidden = farming.hidden;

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
    }, [farming, showProgress]);

    async function exportCompleteness() {
        if (!completeness) return;
        setExportError("");
        try {
            // A completeness download includes drop-data sanity; don't build that index for the preview.
            const mod = await import("../catalog/items/acquisitionFromDropData");
            const sanity = buildDropMapSanity(mod.deriveDropDataAcquisitionByCatalogId());
            const stamp = snapshotStamp();
            exportJson(`catalog-completeness-${stamp}.json`, {
                meta: { stamp, mode: import.meta.env.MODE ?? null, gitSha: import.meta.env.VITE_GIT_SHA ?? null },
                stats: {
                    displayableInventoryCount: completeness.displayableInventoryCount,
                    missingAcquisitionCount: completeness.missingAcquisitionCount,
                    unknownSourceRefCount: completeness.unknownSourceRefCount,
                    dropDataCatalogIdsWithSources: sanity.derivedDropMapKeys,
                },
                missingAcquisition: completeness.missingAcq.map(({ catalogId, name }) => ({ catalogId, name })),
                unknownSourceRefs: completeness.unknownSourceRefs.map(({ catalogId, name, sources }) => ({ catalogId, name, sources })),
                dropMapSanity: sanity,
            }, assertNoLegacyMissionRewardIds);
        } catch (error) {
            setExportError(`Could not prepare the completeness export. ${error instanceof Error ? error.message : "Drop data is unavailable."} Reload Tenno-Hub to retry.`);
        }
    }

    const masteryDebug = useMemo(() => {
        if (!showDebug) return EMPTY_LIST;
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
    }, [FULL_CATALOG, masteryState, showDebug]);

    const defectSummary = useMemo(() => registry?.getDefectSummary(), [registry]);
    const releaseBlockingDefects = useMemo(() => registry?.getReleaseBlockingDefects() ?? EMPTY_LIST, [registry]);
    const coverageSummary = useMemo(() => registry?.getAcquisitionCoverageSummary(), [registry]);
    const filteredDefects = useMemo(() => {
        if (!registry) return EMPTY_LIST;
        if (defectFilter === "all") return registry.DEFECT_REGISTRY;
        return registry.getDefectsByCategory(defectFilter);
    }, [defectFilter, registry]);
    const coveredCount = coverageSummary ? Math.max(0, coverageSummary.totalDisplayable - coverageSummary.unaccounted) : 0;

    return (
        <div className="space-y-6">
            {exportError ? <DiagnosticError>{exportError}</DiagnosticError> : null}
            {plannerResult?.error ? <DiagnosticError>Could not generate the planner snapshot. {plannerResult.error}</DiagnosticError> : null}
            {showDefects && defectSummary && coverageSummary && (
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
                        <progress aria-label="V2 acquisition coverage" className="h-3 w-full accent-[color:var(--wf-success)]" max={100} value={coverageSummary.coveragePct} />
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
                                exportJson(`diagnostic-snapshot-${stamp}.json`, {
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

            {showProgress && progressAudit && (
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

            {showExports && (
            <>
            <Section
                title="Snapshot Export"
                subtitle="Downloads the exact JSON used by the planner so you can run jq tests locally (no placeholders)."
            >
                <div className="flex flex-wrap gap-2">
                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        disabled={!plannerPair}
                        onClick={() => { if (plannerPair) exportJson(`requirements-snapshot-${snapshotStamp()}.json`, plannerPair.requirements); }}
                    >
                        Download requirements snapshot
                    </button>

                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        disabled={!plannerPair}
                        onClick={() => { if (plannerPair) exportJson(`farming-snapshot-${snapshotStamp()}.json`, plannerPair.farming); }}
                    >
                        Download farming snapshot
                    </button>

                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        disabled={!plannerPair}
                        onClick={() => { if (plannerPair) exportJson(`planner-snapshots-${snapshotStamp()}.json`, plannerPair); }}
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
                {dropError ? <DiagnosticError>{dropError}</DiagnosticError> : !dropMap || !dropMapSanity ? (
                    <p role="status" className="text-sm text-[color:var(--wf-text-muted)]">Loading drop-data checks…</p>
                ) : (
                    <div className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                            <WorkspaceAction onClick={() => exportJson("drop-map-sanity.json", dropMapSanity)}>Download sanity JSON</WorkspaceAction>
                            <WorkspaceAction onClick={() => exportJson("drop-data-acquisition-map.json", dropMap)}>Download drop-data acquisition map (JSON)</WorkspaceAction>
                        </div>
                        <AuditDisclosure label="Show sanity JSON" render={() => (
                            <pre className="whitespace-pre-wrap break-words font-mono text-xs text-[color:var(--wf-text)]">{JSON.stringify(dropMapSanity, null, 2)}</pre>
                        )} />
                        <p className="text-xs text-[color:var(--wf-text-muted)]">
                            CatalogIds with any sources from drop-data: <span className="font-mono">{fmtI(dropMapSanity.derivedDropMapKeys)}</span>
                        </p>
                    </div>
                )}
            </Section>
            </>
            )}

            {showDefects && completeness && priceCoverage && (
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
                            onClick={() => { void exportCompleteness(); }}
                        >
                            Download catalog completeness JSON
                        </button>
                    </div>

                    <AuditDisclosure label="Show completeness JSON preview" render={() => (
                        <pre className="whitespace-pre-wrap break-words font-mono text-xs text-[color:var(--wf-text)]">{JSON.stringify(completeness, null, 2)}</pre>
                    )} />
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

            {showExports && unknownAcqCrossCheck && unknownRecipeAcqCrossCheck && (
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
                        onClick={() => exportJson("unknown-acq-crosscheck.json", unknownAcqCrossCheck)}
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
                        onClick={() => exportJson("unknown-recipe-acq-crosscheck.json", unknownRecipeAcqCrossCheck)}
                    >
                        Download cross-check (JSON)
                    </button>
                </div>
            </Section>
            </>
            )}

            {showProgress && farmingStats && (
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

            {showDebug && plannerPair && (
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

            </>
            )}

            {showDebug && starChart && (
            <>
            <Section
                title="Mastery Debug"
                subtitle="All items currently flagged as mastered in the store, with their XP values. Use this to cross-reference against the in-game codex."
            >
                <div className="flex flex-wrap gap-2 mb-3">
                    <button
                        className="rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                        onClick={() => exportJson(`mastery-debug-${snapshotStamp()}.json`, masteryDebug)}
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
                    <AuditDisclosure label={`Show all ${masteryDebug.length} mastered items`} render={() => (
                        <div className="mt-2 space-y-1 max-h-96 overflow-auto">
                            {masteryDebug.map((r) => (
                                <div key={r.catalogId} className="flex items-baseline gap-2 text-xs">
                                    <span className="text-[color:var(--wf-text)] w-48 shrink-0 truncate" title={r.name}>{r.name}</span>
                                    <span className="text-[color:var(--wf-text-dim)] font-mono">{r.xp.toLocaleString()} XP</span>
                                    <span className="text-[color:var(--wf-text-dim)] font-mono truncate">{r.path}</span>
                                </div>
                            ))}
                        </div>
                    )} />
                )}
            </Section>

            <StarChartBrowser starChart={starChart} sourceIndex={SOURCE_INDEX} />
            <CatalogEntryBrowser assets={assets} />
            </>
            )}
        </div>
    );
}

function SourceIdLookup() {
    const inputId = useId();
    const [query, setQuery] = useState("");
    const [result, setResult] = useState<{ source: Source } | { error: string } | null>(null);
    const [index, setIndex] = useState<{ sources: SourceIndex } | { error: string }>();

    useEffect(() => {
        let active = true;
        // Load just the source index; an exact lookup does not need planner or drop snapshots.
        void import("../catalog/sources/sourceCatalog").then(
            ({ SOURCE_INDEX }) => { if (active) setIndex({ sources: SOURCE_INDEX }); },
            (error: unknown) => {
                if (active) setIndex({ error: error instanceof Error ? error.message : "Source index is unavailable." });
            },
        );
        return () => { active = false; };
    }, []);

    function lookup() {
        if (!index || !("sources" in index)) return;
        const sourceIndex = index.sources;
        let id: SourceId;
        try {
            id = normalizeSourceId(query);
        } catch {
            setResult({ error: "Invalid source ID. Copy the exact ID from Catalog Completeness or the Star Chart Browser and try again." });
            return;
        }
        const source = Object.hasOwn(sourceIndex, id) ? sourceIndex[id] : undefined;
        if (!source || source.id !== id) {
            setResult({ error: `Unknown source ID “${id}”. Copy the exact ID from Catalog Completeness or the Star Chart Browser and try again.` });
            return;
        }
        setResult({ source });
    }

    return (
        <Section title="Source ID lookup" subtitle="Look up an exact acquisition source ID in the current catalog.">
            <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); lookup(); }}>
                <label htmlFor={inputId} className="min-w-[12rem] flex-1 text-sm text-[color:var(--wf-text)]">
                    Source ID
                    <input
                        id={inputId}
                        type="search"
                        maxLength={1024}
                        className="mt-1 block min-h-11 w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 font-mono text-sm focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
                        value={query}
                        aria-invalid={result && "error" in result ? true : undefined}
                        onChange={(event) => { setQuery(event.target.value); setResult(null); }}
                    />
                </label>
                <WorkspaceAction type="submit" disabled={!index || "error" in index} className="min-h-11">Look up source</WorkspaceAction>
            </form>
            <div className="mt-3">
                {!index ? <p role="status" className="text-sm text-[color:var(--wf-text-muted)]">Loading source index…</p> : null}
                {index && "error" in index ? <DiagnosticError>{index.error} Reload Tenno-Hub and try again.</DiagnosticError> : null}
                {result && "error" in result ? <DiagnosticError>{result.error}</DiagnosticError> : null}
                {result && "source" in result ? (
                    <p role="status" aria-label="Source lookup result" className="break-words text-sm text-[color:var(--wf-text)]">
                        {result.source.label} · <code>{result.source.id}</code> · {result.source.type}
                    </p>
                ) : null}
            </div>
        </Section>
    );
}

function StarChartBrowser({ starChart, sourceIndex }: { starChart: NonNullable<AuditAssets["starChart"]>; sourceIndex: SourceIndex }) {
    const [{ STAR_CHART_DATA }, { getDropSourcesForStarChartNode }] = starChart;
    const planets = useMemo(() => {
        return [...STAR_CHART_DATA.planets].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    }, [STAR_CHART_DATA]);

    const nodes = useMemo(() => {
        return [...STAR_CHART_DATA.nodes].sort((a, b) => a.name.localeCompare(b.name));
    }, [STAR_CHART_DATA]);

    const [planetId, setPlanetId] = useState<string>(() => planets[0]?.id ?? "");
    const nodesForPlanet = useMemo(() => nodes.filter((n) => n.planetId === planetId), [nodes, planetId]);
    const [nodeId, setNodeId] = useState<string>(() => nodesForPlanet[0]?.id ?? "");
    const selectedNode = nodesForPlanet.find((n) => n.id === nodeId);
    const planetName = planets.find((p) => p.id === planetId)?.name ?? planetId;
    const dropSourceIds = useMemo(() => selectedNode ? getDropSourcesForStarChartNode(selectedNode.id) : EMPTY_LIST, [getDropSourcesForStarChartNode, selectedNode]);
    const invalidSourceId = dropSourceIds.find((id) => !Object.hasOwn(sourceIndex, id));
    const [lootState, setLootState] = useState<{ nodeId: string } & ({ rows: NodeLootItem[] } | { error: string })>();
    useEffect(() => {
        if (!selectedNode || !dropSourceIds.length || invalidSourceId) return;
        let active = true;
        // The reverse loot index is needed only for a selected node with valid sources.
        void import("../domain/logic/nodeLootIndex")
            .then((mod) => {
                if (active) setLootState({ nodeId: selectedNode.id, rows: mod.getLootForStarChartNode(selectedNode.id) });
            })
            .catch((error: unknown) => {
                if (active) setLootState({ nodeId: selectedNode.id, error: error instanceof Error ? error.message : "Loot data is unavailable." });
            });
        return () => { active = false; };
    }, [dropSourceIds, invalidSourceId, selectedNode]);
    const loot = lootState?.nodeId === selectedNode?.id ? lootState : undefined;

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
                        onChange={(e) => { setPlanetId(e.target.value); setNodeId(""); }}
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
                        value={nodeId}
                        onChange={(e) => setNodeId(e.target.value)}
                        disabled={nodesForPlanet.length === 0}
                    >
                        <option value="">{nodesForPlanet.length ? "Choose a node" : `No nodes defined for ${planetName}`}</option>
                        {nodesForPlanet.map((n) => <option key={n.id} value={n.id}>{n.name} [{n.nodeType}]</option>)}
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
                            const label = Object.hasOwn(sourceIndex, sid) ? sourceIndex[sid as SourceId].label : null;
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
                <div className="mb-2 text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Obtainable items (by source reference)</div>
                {invalidSourceId ? (
                    <DiagnosticError>Unknown source ID “{invalidSourceId}” for {selectedNode?.name}. Correct the node’s source mapping in Catalog Completeness before using this loot list.</DiagnosticError>
                ) : !selectedNode ? (
                    nodeId ? <DiagnosticError>Unknown node ID “{nodeId}”. Choose a valid node for {planetName}.</DiagnosticError>
                        : <p className="text-sm text-[color:var(--wf-text-muted)]">Choose a node to inspect its drop sources.</p>
                ) : !dropSourceIds.length ? (
                    <p className="text-sm text-[color:var(--wf-text-muted)]">This node has no mapped drop sources yet.</p>
                ) : !loot ? (
                    <p role="status" className="text-sm text-[color:var(--wf-text-muted)]">Loading node loot…</p>
                ) : "error" in loot ? (
                    <DiagnosticError>Could not load loot for {selectedNode.name}. {loot.error} Reload Tenno-Hub to retry.</DiagnosticError>
                ) : loot.rows.length === 0 ? (
                    <p className="text-sm text-[color:var(--wf-text-muted)]">No catalog items currently reference these sources.</p>
                ) : (
                    <>
                        <p className="text-xs text-[color:var(--wf-text-muted)]">{loot.rows.length.toLocaleString()} items{loot.rows.length > 200 ? " · showing first 200" : ""}</p>
                        <ul className="mt-3 list-disc pl-5 space-y-0.5 text-sm text-[color:var(--wf-text)]">
                            {loot.rows.slice(0, 200).map((it) => (
                                <li key={it.catalogId} className="break-words">
                                    <span className="font-semibold">{it.name}</span>{" "}
                                    <span className="text-[color:var(--wf-text-dim)] font-mono">({it.catalogId})</span>
                                </li>
                            ))}
                        </ul>
                    </>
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
    const { exportJson, exportError } = useDiagnosticExport();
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
            {exportError ? <DiagnosticError>{exportError}</DiagnosticError> : null}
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
                            onClick={() => exportJson(`acquisition-quarantine-${snapshotStamp()}.json`, ledger)}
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

function CatalogEntryBrowser({ assets }: { assets: AuditAssets }) {
    const { catalog: { FULL_CATALOG }, acquisition: { getAcquisitionByCatalogId }, sources: { SOURCE_INDEX } } = assets;
    const [query, setQuery] = useState("");
    const [submittedQuery, setSubmittedQuery] = useState("");
    const [selectedId, setSelectedId] = useState<string | null>(null);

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
    }, [FULL_CATALOG, submittedQuery]);

    const selectedRec = selectedId ? FULL_CATALOG.recordsById[selectedId as keyof typeof FULL_CATALOG.recordsById] : undefined;
    const acquisition = useMemo(() => {
        if (!selectedRec) return null;
        try {
            const data = getAcquisitionByCatalogId(selectedRec.id);
            const unknown = data?.sources.find((id) => !Object.hasOwn(SOURCE_INDEX, id));
            return unknown ? { error: `Unknown source ID “${unknown}”. Correct the item’s source reference in Catalog Completeness.` } : { data };
        } catch (error) {
            return { error: `Could not read acquisition data. ${error instanceof Error ? error.message : "Data is unavailable."} Check the catalog ID or reload Tenno-Hub.` };
        }
    }, [SOURCE_INDEX, getAcquisitionByCatalogId, selectedRec]);
    const selectedAcq = acquisition?.data;

    return (
        <Section
            title="Catalog Entry Browser (Debug)"
            subtitle="Search for any catalog item by name or ID and inspect its raw record and acquisition data."
        >
            <form className="flex gap-2" onSubmit={(event) => {
                event.preventDefault();
                setSelectedId(null);
                setSubmittedQuery(query.trim());
            }}>
                <input
                    aria-label="Search catalog entries by name or ID"
                    className="min-h-10 flex-1 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] placeholder:text-[color:var(--wf-text-dim)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    placeholder="Search by name or catalog ID..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                />
                <WorkspaceAction type="submit" className="min-h-11">Search</WorkspaceAction>
            </form>

            {submittedQuery && searchResults.length === 0 && (
                <DiagnosticError>No catalog entry matches “{submittedQuery}”. Check the name or paste the exact catalog ID.</DiagnosticError>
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
                        <AuditDisclosure label="Show raw record JSON" render={() => (
                            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-[color:var(--wf-text)]">{JSON.stringify(selectedRec, null, 2)}</pre>
                        )} />
                    </div>
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                        <div className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-2">Acquisition Data</div>
                        {acquisition?.error ? <DiagnosticError>{acquisition.error}</DiagnosticError> : selectedAcq ? (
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
                                <AuditDisclosure label="Show raw acquisition JSON" render={() => (
                                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-[color:var(--wf-text)]">{JSON.stringify(selectedAcq, null, 2)}</pre>
                                )} />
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

