import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent as ReactKeyboardEvent,
    type RefObject,
} from "react";
import codexIndexMeta from "../data/_generated/codex-index.v1.meta.json";
import catalogMediaMeta from "../data/_generated/catalog-media.v1.meta.json";
import { CatalogHeroArt, CatalogThumb } from "../components/media/CatalogThumb";
import { CODEX_CATEGORIES } from "../domain/codex/codexTypes";
import { AcquisitionVerificationPanel } from "./AcquisitionVerificationPanel";
import { getAcquisitionDashboardBadgeCount } from "./acquisitionVerificationModel";
import { loadProductTracker } from "./tracker/loadProductTracker";
import type {
    ApiSourceFieldSummary,
    DecisionRecord,
    DefectRecord,
    FeatureRecord,
    FeatureStatus,
    MilestoneId,
    PerformanceBudgetRecord,
    ProductTrackerSnapshot,
    QaExpectationCase,
    ReleaseGateRecord,
    ResearchRecord,
} from "./tracker/trackerTypes";

export type DevDashboardTabId =
    | "overview"
    | "features"
    | "defects"
    | "acquisitions"
    | "images"
    | "qa"
    | "api"
    | "research"
    | "performance";

type KpiLensId =
    | "all"
    | "completed_features"
    | "active_work"
    | "remaining_obligations"
    | "open_defects_gates"
    | "research_proposals"
    | "uncovered_qa_api"
    | "release_blockers";

type PriorityFilter = "all" | "P0" | "P1" | "P2" | "P3";
type MilestoneFilter = "all" | MilestoneId;
type StatusFilter = "all" | FeatureStatus;
type ApiDispositionFilter = "all" | ApiSourceFieldSummary["disposition"];
type QaDimensionFilter =
    | { kind: "all" }
    | { kind: "status"; value: QaExpectationCase["status"] }
    | { kind: "browser"; value: QaExpectationCase["browsers"][number] }
    | { kind: "viewport"; value: QaExpectationCase["viewports"][number] }
    | { kind: "inputMode"; value: QaExpectationCase["inputMode"] }
    | { kind: "theme"; value: QaExpectationCase["themes"][number] }
    | { kind: "route"; value: string };

export interface DevProductDashboardProps {
    onClose: () => void;
    triggerRef?: RefObject<HTMLElement | null>;
    snapshot?: ProductTrackerSnapshot;
    initialTab?: DevDashboardTabId;
}

const TABS: ReadonlyArray<{ id: DevDashboardTabId; label: string; shortLabel: string }> = [
    { id: "overview", label: "Overview & Priorities", shortLabel: "Overview" },
    { id: "features", label: "Features & Capabilities", shortLabel: "Features" },
    { id: "defects", label: "Defects & Regressions", shortLabel: "Defects" },
    { id: "acquisitions", label: "Acquisitions", shortLabel: "Acquisitions" },
    { id: "images", label: "Catalog Image Review", shortLabel: "Image Review" },
    { id: "qa", label: "QA & Control Coverage", shortLabel: "QA Coverage" },
    { id: "api", label: "API Fields & Data", shortLabel: "API Fields" },
    { id: "research", label: "Research & Decisions", shortLabel: "Research & ADRs" },
    { id: "performance", label: "Performance & Gates", shortLabel: "Perf & Gates" },
];

const MILESTONES: ReadonlyArray<MilestoneId> = ["M0", "M1", "M2", "M3", "M4", "M5"];
const FEATURE_STATUSES: ReadonlyArray<FeatureStatus> = [
    "planned",
    "active",
    "blocked",
    "implemented",
    "verified",
    "released",
    "reopened",
];
const PRIORITIES: ReadonlyArray<Exclude<PriorityFilter, "all">> = ["P0", "P1", "P2", "P3"];
const API_DISPOSITIONS: ReadonlyArray<ApiSourceFieldSummary["disposition"]> = [
    "integrated",
    "upgrade_planned",
    "metadata_only",
    "intentionally_excluded",
    "structural",
];
const BROWSERS: ReadonlyArray<QaExpectationCase["browsers"][number]> = ["chromium", "webkit", "firefox"];
const VIEWPORTS: ReadonlyArray<QaExpectationCase["viewports"][number]> = ["1440x900", "390x844"];
const INPUT_MODES: ReadonlyArray<QaExpectationCase["inputMode"]> = ["pointer_keyboard", "touch"];
const THEMES: ReadonlyArray<QaExpectationCase["themes"][number]> = ["dark", "light"];

const FOCUSABLE_SELECTOR = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
].join(", ");

const COMPLETED_STATUSES: Partial<Record<FeatureStatus, true>> = {
    verified: true,
    released: true,
};
const ACTIVE_STATUSES: Partial<Record<FeatureStatus, true>> = {
    active: true,
    implemented: true,
    reopened: true,
};
const OPEN_DEFECT_STATUSES: Partial<Record<FeatureStatus, true>> = {
    planned: true,
    active: true,
    blocked: true,
    implemented: true,
    reopened: true,
};
const UNCOVERED_QA_STATUSES: Partial<Record<QaExpectationCase["status"], true>> = {
    expected: true,
    failed: true,
    blocked: true,
    skipped: true,
    flaky: true,
    stale: true,
};

const PRIORITY_RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

function joinClasses(...parts: Array<string | false | null | undefined>): string {
    return parts.filter(Boolean).join(" ");
}

function matchesQuery(tokens: string[], fields: Array<string | null | undefined>): boolean {
    if (tokens.length === 0) return true;
    const haystack = fields
        .filter((value): value is string => Boolean(value))
        .join(" ")
        .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
}

function formatLabel(value: string): string {
    return value.replace(/_/g, " ");
}

function formatMetric(value: number | null, unit: PerformanceBudgetRecord["unit"]): string {
    if (value === null) return "—";
    return `${value} ${unit}`;
}

function formatPercent(part: number, total: number): string {
    if (total <= 0) return "0.0%";
    return `${((part / total) * 100).toFixed(1)}%`;
}

const CODEX_PRECISION_ROWS: ReadonlyArray<{
    key: keyof typeof codexIndexMeta.countsByPrecision;
    label: string;
    detail: string;
    tone: string;
}> = [
    {
        key: "exact",
        label: "Exact patch",
        detail: "Proven releaseId & patch notes / Wiki / export diff",
        tone: "verified",
    },
    {
        key: "family",
        label: "Major family",
        detail: "Proven major cycle without hotfix",
        tone: "verified",
    },
    {
        key: "interval",
        label: "Supported interval",
        detail: "Bounded [minOrder, maxOrder] introduction window",
        tone: "candidate",
    },
    {
        key: "date_only",
        label: "Date only",
        detail: "Verified calendar date without numeric release tuple",
        tone: "candidate",
    },
    {
        key: "unverified",
        label: "Unverified / TBA",
        detail: "Excluded from chronological claims; inspectable in review filter",
        tone: codexIndexMeta.countsByPrecision.unverified > 0 ? "partial" : "verified",
    },
];

function CodexReleaseCoveragePanel(props: {
    onJumpToRecord: (tab: DevDashboardTabId, recordId: string) => void;
}) {
    const timelineCount = codexIndexMeta.releaseCount;
    const collectibleCount = codexIndexMeta.collectibleCount;
    const excludedCount = codexIndexMeta.excludedCount;
    const countsByPrecision = codexIndexMeta.countsByPrecision;
    const countsByCategory = codexIndexMeta.countsByCategory as Record<string, number>;
    const payloadMb = (codexIndexMeta.indexUncompressedBytes / (1024 * 1024)).toFixed(2);

    return (
        <section
            aria-label="Codex and release coverage summary"
            className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4"
        >
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Codex & Release Coverage
                        </h2>
                        <Badge label={`Index v${codexIndexMeta.schemaVersion}`} />
                        <Badge label={`${payloadMb} MB raw`} />
                        <Badge label={`SHA ${codexIndexMeta.indexSha256.slice(0, 8)}`} />
                    </div>
                    <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                        Live build-time metrics from <code className="font-mono text-[11px] text-[color:var(--wf-text)]">codex-index.v1.meta.json</code> across Vanilla 0.0 through Update 45
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    {(["FEAT-CODEX-RELEASE-DATA", "FEAT-CODEX-UNIFIED", "FEAT-CODEX-SPECIALIST-SYNC"] as const).map(
                        (featureId) => (
                            <button
                                key={featureId}
                                type="button"
                                onClick={() => props.onJumpToRecord("features", featureId)}
                                className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 font-mono text-xs font-medium text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] hover:text-[color:var(--wf-selection-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9"
                            >
                                {featureId}
                            </button>
                        ),
                    )}
                </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                        Ordered Warframe Releases
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[color:var(--wf-accent-text)]">
                        {timelineCount.toLocaleString()}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        timelineCount (<code className="font-mono">releaseCount</code>)
                    </div>
                </div>

                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                        Reconciled Collectibles
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[color:var(--wf-success)]">
                        {collectibleCount.toLocaleString()}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        collectibleCount across {CODEX_CATEGORIES.length} categories
                    </div>
                </div>

                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                        Non-Collectible Exclusions
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                        {excludedCount.toLocaleString()}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        excludedCount (nodes, enemies, quests, internal mirrors)
                    </div>
                </div>
            </div>

            <div className="mt-3.5 grid grid-cols-1 gap-3 xl:grid-cols-12">
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 xl:col-span-5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                        Release Precision Breakdown
                    </div>
                    <div className="mt-2 space-y-1.5">
                        {CODEX_PRECISION_ROWS.map((row) => {
                            const count = countsByPrecision[row.key] ?? 0;
                            return (
                                <div
                                    key={row.key}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-xs"
                                >
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                {row.label}
                                            </span>
                                            <code className="font-mono text-[10px] text-[color:var(--wf-text-dim)]">
                                                {row.key}
                                            </code>
                                        </div>
                                        <div className="truncate text-[11px] text-[color:var(--wf-text-muted)]">
                                            {row.detail}
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                        <span className="font-mono text-xs font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                            {count.toLocaleString()}
                                        </span>
                                        <Badge
                                            label={formatPercent(count, collectibleCount)}
                                            className={statusToneClass(row.tone)}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 xl:col-span-7">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                        Category Breakdown ({CODEX_CATEGORIES.length} Categories)
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                        {CODEX_CATEGORIES.map((category) => {
                            const count = countsByCategory[category.key] ?? 0;
                            return (
                                <div
                                    key={category.key}
                                    className="flex flex-col justify-between rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-2 text-xs"
                                >
                                    <div className="flex items-center justify-between gap-1.5">
                                        <span className="truncate font-medium text-[color:var(--wf-text-strong)]">
                                            {category.shortLabel}
                                        </span>
                                        <span className="font-mono text-[10px] text-[color:var(--wf-text-dim)]">
                                            {formatPercent(count, collectibleCount)}
                                        </span>
                                    </div>
                                    <div className="mt-1 flex items-baseline justify-between gap-1">
                                        <code className="truncate font-mono text-[10px] text-[color:var(--wf-text-muted)]">
                                            {category.key}
                                        </code>
                                        <span className="font-mono text-sm font-semibold tabular-nums text-[color:var(--wf-accent-text)]">
                                            {count.toLocaleString()}
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </section>
    );
}

function statusToneClass(status: string): string {
    switch (status) {
        case "verified":
        case "released":
        case "passed":
        case "passing":
        case "independently_verified":
        case "accepted":
        case "integrated":
            return "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]";
        case "blocked":
        case "reopened":
        case "failing":
        case "failed":
        case "regressed":
        case "rejected":
            return "border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]";
        case "active":
        case "implemented":
        case "partial":
        case "flaky":
        case "stale":
        case "needs_optimization":
        case "proposed":
        case "upgrade_planned":
        case "reproduced":
            return "border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]";
        case "planned":
        case "expected":
        case "pending":
        case "candidate":
        case "metadata_only":
        case "unmeasured":
            return "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]";
        default:
            return "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
    }
}

function priorityToneClass(priority: string): string {
    switch (priority) {
        case "P0":
            return "border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]";
        case "P1":
            return "border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]";
        case "P2":
            return "border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]";
        default:
            return "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
    }
}

function isFeatureCompleted(feature: FeatureRecord): boolean {
    return (
        COMPLETED_STATUSES[feature.status] === true ||
        feature.verification === "passed" ||
        feature.verification === "independently_verified"
    );
}

function isDefectOpen(defect: DefectRecord): boolean {
    return OPEN_DEFECT_STATUSES[defect.status] === true;
}

function gateMatchesStatusFilter(gate: ReleaseGateRecord, statusFilter: StatusFilter): boolean {
    if (statusFilter === "all") return true;
    if (statusFilter === "planned") return gate.status === "pending";
    if (statusFilter === "blocked" || statusFilter === "reopened") {
        return gate.status === "blocked" || gate.status === "failing";
    }
    if (statusFilter === "verified" || statusFilter === "released") return gate.status === "passing";
    if (statusFilter === "active" || statusFilter === "implemented") {
        return gate.status === "pending" || gate.status === "failing";
    }
    return true;
}

function apiFieldMatchesStatusFilter(field: ApiSourceFieldSummary, statusFilter: StatusFilter): boolean {
    if (statusFilter === "all") return true;
    if (statusFilter === "verified" || statusFilter === "released") {
        return field.verification === "passed" || field.verification === "independently_verified";
    }
    if (statusFilter === "planned" || statusFilter === "active") {
        return field.disposition === "upgrade_planned" || field.verification === "untested" || field.verification === "partial";
    }
    if (statusFilter === "blocked" || statusFilter === "reopened") {
        return field.verification === "failing" || field.verification === "stale";
    }
    if (statusFilter === "implemented") {
        return field.disposition === "integrated";
    }
    return true;
}

function Badge(props: { label: string; className?: string }) {
    return (
        <span
            className={joinClasses(
                "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4",
                props.className ?? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
            )}
        >
            {props.label}
        </span>
    );
}

function EmptyNotice(props: { title: string; detail: string; onReset?: () => void }) {
    return (
        <div className="rounded-2xl border border-dashed border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-5 py-8 text-center">
            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{props.title}</div>
            <p className="mt-1 text-xs leading-5 text-[color:var(--wf-text-muted)]">{props.detail}</p>
            {props.onReset ? (
                <button
                    type="button"
                    onClick={props.onReset}
                    className="mt-3 inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-4 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                >
                    Reset active filters
                </button>
            ) : null}
        </div>
    );
}

export function DevProductDashboard(props: DevProductDashboardProps) {
    const { onClose, triggerRef, snapshot: providedSnapshot, initialTab = "overview" } = props;

    const snapshot = useMemo<ProductTrackerSnapshot>(
        () => providedSnapshot ?? loadProductTracker(),
        [providedSnapshot],
    );

    const dialogRef = useRef<HTMLDivElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const searchId = useId();
    const milestoneSelectId = useId();
    const statusSelectId = useId();
    const ownerSelectId = useId();
    const prioritySelectId = useId();
    const routeSelectId = useId();

    const [activeTab, setActiveTab] = useState<DevDashboardTabId>(initialTab);
    const [searchText, setSearchText] = useState("");
    const [milestoneFilter, setMilestoneFilter] = useState<MilestoneFilter>("all");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
    const [ownerFilter, setOwnerFilter] = useState<string>("all");
    const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>("all");
    const [routeFilter, setRouteFilter] = useState<string>("all");
    const [activeLens, setActiveLens] = useState<KpiLensId>("all");
    const [apiDispositionFilter, setApiDispositionFilter] = useState<ApiDispositionFilter>("all");
    const [qaDimensionFilter, setQaDimensionFilter] = useState<QaDimensionFilter>({ kind: "all" });
    const [expandedFeatureIds, setExpandedFeatureIds] = useState<ReadonlySet<string>>(() => new Set());
    const [expandedDefectIds, setExpandedDefectIds] = useState<ReadonlySet<string>>(() => new Set());

    useEffect(() => {
        const previousActive =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const triggerEl = triggerRef?.current ?? null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        const focusTarget = searchInputRef.current ?? dialogRef.current;
        focusTarget?.focus();

        return () => {
            document.body.style.overflow = previousOverflow;
            const restoreTarget =
                triggerEl && triggerEl.isConnected
                    ? triggerEl
                    : previousActive && previousActive.isConnected
                        ? previousActive
                        : null;
            restoreTarget?.focus();
        };
    }, [triggerRef]);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                onClose();
                return;
            }
            if (event.key !== "Tab") return;

            const dialog = dialogRef.current;
            if (!dialog) return;
            const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
                (element) => element.offsetParent !== null || element.getClientRects().length > 0,
            );
            if (focusables.length === 0) {
                event.preventDefault();
                dialog.focus();
                return;
            }

            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;

            if (event.shiftKey) {
                if (!active || active === first || !dialog.contains(active)) {
                    event.preventDefault();
                    last.focus();
                }
            } else if (!active || active === last || !dialog.contains(active)) {
                event.preventDefault();
                first.focus();
            }
        };

        document.addEventListener("keydown", handleKeyDown, true);
        return () => document.removeEventListener("keydown", handleKeyDown, true);
    }, [onClose]);

    const featureById = useMemo(() => {
        const map = new Map<string, FeatureRecord>();
        for (const feature of snapshot.features) {
            map.set(feature.id, feature);
        }
        return map;
    }, [snapshot.features]);

    const defectById = useMemo(() => {
        const map = new Map<string, DefectRecord>();
        for (const defect of snapshot.defects) {
            map.set(defect.id, defect);
        }
        return map;
    }, [snapshot.defects]);

    const ownerOptions = useMemo(() => {
        const owners = new Set<string>();
        for (const feature of snapshot.features) {
            if (feature.owner) owners.add(feature.owner);
        }
        for (const defect of snapshot.defects) {
            if (defect.owner) owners.add(defect.owner);
        }
        return Array.from(owners).sort((a, b) => a.localeCompare(b));
    }, [snapshot.features, snapshot.defects]);

    const routeOptions = useMemo(() => {
        const routes = new Set<string>();
        for (const feature of snapshot.features) {
            if (feature.routeSlug) routes.add(feature.routeSlug);
        }
        for (const defect of snapshot.defects) {
            if (defect.routeSlug) routes.add(defect.routeSlug);
        }
        for (const qaCase of snapshot.qaCases) {
            if (qaCase.routeSlug) routes.add(qaCase.routeSlug);
        }
        return Array.from(routes).sort((a, b) => a.localeCompare(b));
    }, [snapshot.features, snapshot.defects, snapshot.qaCases]);

    const queryTokens = useMemo(
        () =>
            searchText
                .trim()
                .toLowerCase()
                .split(/\s+/)
                .filter((token) => token.length > 0),
        [searchText],
    );

    const resetFilters = useCallback(() => {
        setSearchText("");
        setMilestoneFilter("all");
        setStatusFilter("all");
        setOwnerFilter("all");
        setPriorityFilter("all");
        setRouteFilter("all");
        setActiveLens("all");
        setApiDispositionFilter("all");
        setQaDimensionFilter({ kind: "all" });
    }, []);

    const hasActiveFilters =
        searchText.trim().length > 0 ||
        milestoneFilter !== "all" ||
        statusFilter !== "all" ||
        ownerFilter !== "all" ||
        priorityFilter !== "all" ||
        routeFilter !== "all" ||
        activeLens !== "all" ||
        apiDispositionFilter !== "all" ||
        qaDimensionFilter.kind !== "all";

    const filteredFeatures = useMemo(() => {
        return snapshot.features.filter((feature) => {
            if (milestoneFilter !== "all" && feature.milestone !== milestoneFilter) return false;
            if (statusFilter !== "all" && feature.status !== statusFilter) return false;
            if (ownerFilter !== "all" && feature.owner !== ownerFilter) return false;
            if (priorityFilter !== "all" && feature.priority !== priorityFilter) return false;
            if (routeFilter !== "all" && feature.routeSlug !== routeFilter) return false;

            if (activeLens === "completed_features" && !isFeatureCompleted(feature)) return false;
            if (activeLens === "active_work" && ACTIVE_STATUSES[feature.status] !== true) return false;
            if (activeLens === "remaining_obligations" && (isFeatureCompleted(feature) || feature.isProposedAddition)) {
                return false;
            }
            if (activeLens === "research_proposals" && !feature.isProposedAddition) return false;
            if (activeLens === "release_blockers") {
                const isBlocker =
                    feature.status === "blocked" ||
                    feature.status === "reopened" ||
                    (feature.priority === "P0" && !isFeatureCompleted(feature));
                if (!isBlocker) return false;
            }

            return matchesQuery(queryTokens, [
                feature.id,
                feature.title,
                feature.area,
                feature.routeSlug,
                feature.pageKey,
                feature.milestone,
                feature.owner,
                feature.playerTask,
                feature.priorBehavior,
                feature.currentEvidence,
                feature.designDecision,
                feature.nextAction,
                feature.commitSha,
                ...feature.entryPaths,
                ...feature.panels,
                ...feature.controls,
                ...feature.states,
                ...feature.dataDependencies,
                ...feature.relatedFeatureIds,
                ...feature.acceptanceCriteria,
                ...feature.testIds,
                ...feature.defectIds,
                ...feature.evidenceRefs,
            ]);
        });
    }, [
        snapshot.features,
        milestoneFilter,
        statusFilter,
        ownerFilter,
        priorityFilter,
        routeFilter,
        activeLens,
        queryTokens,
    ]);

    const filteredDefects = useMemo(() => {
        return snapshot.defects.filter((defect) => {
            if (milestoneFilter !== "all" && defect.milestone !== milestoneFilter) return false;
            if (statusFilter !== "all" && defect.status !== statusFilter) return false;
            if (ownerFilter !== "all" && defect.owner !== ownerFilter) return false;
            if (priorityFilter !== "all" && defect.severity !== priorityFilter) return false;
            if (routeFilter !== "all" && defect.routeSlug !== routeFilter) return false;

            if (activeLens === "open_defects_gates" && !isDefectOpen(defect)) return false;
            if (activeLens === "active_work" && defect.status !== "active" && defect.status !== "reopened") {
                return false;
            }
            if (activeLens === "remaining_obligations" && !isDefectOpen(defect)) return false;
            if (activeLens === "release_blockers") {
                const blocksRelease =
                    isDefectOpen(defect) &&
                    (defect.severity === "P0" || defect.severity === "P1" || defect.isRegression === true);
                if (!blocksRelease) return false;
            }

            return matchesQuery(queryTokens, [
                defect.id,
                defect.title,
                defect.featureId,
                defect.routeSlug,
                defect.milestone,
                defect.owner,
                defect.severity,
                defect.confidence,
                defect.expectedBehavior,
                defect.actualBehavior,
                defect.environment,
                defect.playerImpact,
                defect.observation,
                defect.suspectedCause,
                defect.verifiedRootCause,
                defect.fixSummary,
                ...defect.reproductionSteps,
                ...defect.retestIds,
                ...defect.fileAnchors,
            ]);
        });
    }, [
        snapshot.defects,
        milestoneFilter,
        statusFilter,
        ownerFilter,
        priorityFilter,
        routeFilter,
        activeLens,
        queryTokens,
    ]);

    const baseFilteredQaCases = useMemo(() => {
        return snapshot.qaCases.filter((qaCase) => {
            const parentFeature = featureById.get(qaCase.featureId);
            if (milestoneFilter !== "all" && parentFeature?.milestone !== milestoneFilter) return false;
            if (statusFilter !== "all" && parentFeature?.status !== statusFilter) return false;
            if (ownerFilter !== "all" && parentFeature?.owner !== ownerFilter) return false;
            if (priorityFilter !== "all" && parentFeature?.priority !== priorityFilter) return false;
            if (routeFilter !== "all" && qaCase.routeSlug !== routeFilter) return false;

            if (activeLens === "uncovered_qa_api" && UNCOVERED_QA_STATUSES[qaCase.status] !== true) {
                return false;
            }
            if (activeLens === "open_defects_gates" && qaCase.status !== "failed" && qaCase.status !== "blocked") {
                return false;
            }
            if (activeLens === "release_blockers" && qaCase.status !== "failed" && qaCase.status !== "blocked") {
                return false;
            }

            return matchesQuery(queryTokens, [
                qaCase.id,
                qaCase.featureId,
                parentFeature?.title,
                qaCase.routeSlug,
                qaCase.entryPoint,
                qaCase.panel,
                qaCase.state,
                qaCase.recordType,
                qaCase.canonicalRecordId,
                qaCase.control,
                qaCase.action,
                qaCase.expectedOutcome,
                qaCase.fixture,
                qaCase.inputMode,
                qaCase.status,
                ...qaCase.browsers,
                ...qaCase.viewports,
                ...qaCase.themes,
                ...qaCase.artifactRefs,
            ]);
        });
    }, [
        snapshot.qaCases,
        featureById,
        milestoneFilter,
        statusFilter,
        ownerFilter,
        priorityFilter,
        routeFilter,
        activeLens,
        queryTokens,
    ]);

    const filteredQaCases = useMemo(() => {
        if (qaDimensionFilter.kind === "all") return baseFilteredQaCases;
        return baseFilteredQaCases.filter((qaCase) => {
            switch (qaDimensionFilter.kind) {
                case "status":
                    return qaCase.status === qaDimensionFilter.value;
                case "browser":
                    return qaCase.browsers.includes(qaDimensionFilter.value);
                case "viewport":
                    return qaCase.viewports.includes(qaDimensionFilter.value);
                case "inputMode":
                    return qaCase.inputMode === qaDimensionFilter.value;
                case "theme":
                    return qaCase.themes.includes(qaDimensionFilter.value);
                case "route":
                    return qaCase.routeSlug === qaDimensionFilter.value;
            }
        });
    }, [baseFilteredQaCases, qaDimensionFilter]);

    const filteredApiFields = useMemo(() => {
        return snapshot.apiFields.filter((field) => {
            if (!apiFieldMatchesStatusFilter(field, statusFilter)) return false;
            if (apiDispositionFilter !== "all" && field.disposition !== apiDispositionFilter) return false;
            if (routeFilter !== "all") {
                const routeMatchesConsumer = field.consumers.some((consumer) =>
                    consumer.toLowerCase().includes(routeFilter.toLowerCase()),
                );
                if (!routeMatchesConsumer) return false;
            }

            if (activeLens === "uncovered_qa_api") {
                const needsWork =
                    field.disposition === "upgrade_planned" ||
                    field.verification === "untested" ||
                    field.verification === "failing" ||
                    field.verification === "stale";
                if (!needsWork) return false;
            }

            return matchesQuery(queryTokens, [
                field.id,
                field.sourceName,
                field.path,
                field.typeVariants,
                field.meaning,
                field.authority,
                field.disposition,
                field.privacyScope,
                field.verification,
                field.plannedUpgrade,
                field.testId,
                ...field.consumers,
            ]);
        });
    }, [snapshot.apiFields, statusFilter, apiDispositionFilter, routeFilter, activeLens, queryTokens]);

    const filteredResearch = useMemo(() => {
        return snapshot.research.filter((record) => {
            const linkedFeatures = record.coveredEntityIds
                .map((entityId) => featureById.get(entityId))
                .filter((item): item is FeatureRecord => Boolean(item));

            if (milestoneFilter !== "all" && linkedFeatures.length > 0) {
                if (!linkedFeatures.some((item) => item.milestone === milestoneFilter)) return false;
            }
            if (ownerFilter !== "all" && linkedFeatures.length > 0) {
                if (!linkedFeatures.some((item) => item.owner === ownerFilter)) return false;
            }
            if (routeFilter !== "all" && linkedFeatures.length > 0) {
                if (!linkedFeatures.some((item) => item.routeSlug === routeFilter)) return false;
            }

            return matchesQuery(queryTokens, [
                record.id,
                record.topic,
                record.sourceUrl,
                record.sourceAuthority,
                record.sectionOrRow,
                record.patchVersion,
                record.scope,
                record.platform,
                record.effectiveDate,
                record.retrievalDate,
                record.inputFingerprint,
                record.summary,
                ...record.coveredEntityIds,
            ]);
        });
    }, [snapshot.research, featureById, milestoneFilter, ownerFilter, routeFilter, queryTokens]);

    const filteredDecisions = useMemo(() => {
        return snapshot.decisions.filter((decision) => {
            if (activeLens === "research_proposals" && decision.status !== "proposed" && !decision.requiresUserApproval) {
                return false;
            }

            const linkedFeatures = decision.relatedIds
                .map((relatedId) => featureById.get(relatedId))
                .filter((item): item is FeatureRecord => Boolean(item));

            if (milestoneFilter !== "all" && linkedFeatures.length > 0) {
                if (!linkedFeatures.some((item) => item.milestone === milestoneFilter)) return false;
            }
            if (routeFilter !== "all" && linkedFeatures.length > 0) {
                if (!linkedFeatures.some((item) => item.routeSlug === routeFilter)) return false;
            }

            return matchesQuery(queryTokens, [
                decision.id,
                decision.title,
                decision.date,
                decision.status,
                decision.context,
                decision.chosenOption,
                decision.consequences,
                ...decision.optionsConsidered,
                ...decision.relatedIds,
            ]);
        });
    }, [snapshot.decisions, featureById, activeLens, milestoneFilter, routeFilter, queryTokens]);

    const filteredPerformanceBudgets = useMemo(() => {
        return snapshot.performanceBudgets.filter((budget) => {
            if (routeFilter !== "all" && !budget.routeOrSurface.toLowerCase().includes(routeFilter.toLowerCase())) {
                return false;
            }
            if (activeLens === "release_blockers" && budget.status !== "regressed" && budget.status !== "needs_optimization") {
                return false;
            }
            return matchesQuery(queryTokens, [
                budget.id,
                budget.workload,
                budget.routeOrSurface,
                budget.metric,
                budget.unit,
                budget.status,
            ]);
        });
    }, [snapshot.performanceBudgets, routeFilter, activeLens, queryTokens]);

    const filteredReleaseGates = useMemo(() => {
        return snapshot.releaseGates.filter((gate) => {
            if (milestoneFilter !== "all" && gate.milestone !== milestoneFilter) return false;
            if (!gateMatchesStatusFilter(gate, statusFilter)) return false;
            if (activeLens === "open_defects_gates" && gate.status !== "failing" && gate.status !== "blocked") {
                return false;
            }
            if (activeLens === "release_blockers" && (!gate.requiredForRelease || gate.status === "passing")) {
                return false;
            }
            return matchesQuery(queryTokens, [
                gate.id,
                gate.milestone,
                gate.title,
                gate.command,
                gate.status,
                gate.lastRunSha,
                gate.summary,
            ]);
        });
    }, [snapshot.releaseGates, milestoneFilter, statusFilter, activeLens, queryTokens]);

    const kpiMetrics = useMemo(() => {
        const completedFeatures = snapshot.features.filter(isFeatureCompleted).length;
        const activeFeatures = snapshot.features.filter((feature) => ACTIVE_STATUSES[feature.status] === true).length;
        const remainingObligations = snapshot.features.filter(
            (feature) => !isFeatureCompleted(feature) && !feature.isProposedAddition,
        ).length;
        const openDefects = snapshot.defects.filter(isDefectOpen).length;
        const p0Open = snapshot.defects.filter((d) => isDefectOpen(d) && d.severity === "P0").length;
        const p1Open = snapshot.defects.filter((d) => isDefectOpen(d) && d.severity === "P1").length;
        const regressionsOpen = snapshot.defects.filter((d) => isDefectOpen(d) && d.isRegression === true).length;
        const failingGates = snapshot.releaseGates.filter(
            (gate) => gate.status === "failing" || gate.status === "blocked",
        ).length;
        const requiredPendingGates = snapshot.releaseGates.filter(
            (gate) => gate.requiredForRelease && gate.status !== "passing",
        ).length;
        const proposedAdditions = snapshot.features.filter((f) => f.isProposedAddition === true).length;
        const proposedDecisions = snapshot.decisions.filter((d) => d.status === "proposed" || d.requiresUserApproval).length;
        const uncoveredQa = snapshot.qaCases.filter((c) => UNCOVERED_QA_STATUSES[c.status] === true).length;
        const upgradePlannedApi = snapshot.apiFields.filter(
            (field) =>
                field.disposition === "upgrade_planned" ||
                field.verification === "untested" ||
                field.verification === "failing" ||
                field.verification === "stale",
        ).length;
        const releaseBlockers =
            p0Open +
            regressionsOpen +
            requiredPendingGates +
            snapshot.performanceBudgets.filter((b) => b.status === "regressed").length;

        return {
            completedFeatures,
            activeFeatures,
            remainingObligations,
            openDefects,
            p0Open,
            p1Open,
            regressionsOpen,
            failingGates,
            requiredPendingGates,
            proposedAdditions,
            proposedDecisions,
            uncoveredQa,
            upgradePlannedApi,
            releaseBlockers,
        };
    }, [snapshot]);

    const applyKpiLens = useCallback(
        (lens: KpiLensId, targetTab: DevDashboardTabId) => {
            if (activeLens === lens) {
                setActiveLens("all");
                return;
            }
            setActiveLens(lens);
            setStatusFilter("all");
            setPriorityFilter("all");
            setApiDispositionFilter("all");
            setQaDimensionFilter({ kind: "all" });
            setActiveTab(targetTab);
        },
        [activeLens],
    );

    const toggleFeatureExpanded = useCallback((id: string) => {
        setExpandedFeatureIds((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const toggleDefectExpanded = useCallback((id: string) => {
        setExpandedDefectIds((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const jumpToRecord = useCallback((tab: DevDashboardTabId, recordId: string) => {
        setActiveLens("all");
        setStatusFilter("all");
        setMilestoneFilter("all");
        setOwnerFilter("all");
        setPriorityFilter("all");
        setRouteFilter("all");
        setApiDispositionFilter("all");
        setQaDimensionFilter({ kind: "all" });
        setSearchText(recordId);
        setActiveTab(tab);
        if (tab === "features") {
            setExpandedFeatureIds((prev) => new Set(prev).add(recordId));
        } else if (tab === "defects") {
            setExpandedDefectIds((prev) => new Set(prev).add(recordId));
        }
    }, []);

    const handleTabKeyDown = useCallback(
        (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
            let nextIndex: number | null = null;
            if (event.key === "ArrowRight") {
                nextIndex = (index + 1) % TABS.length;
            } else if (event.key === "ArrowLeft") {
                nextIndex = (index - 1 + TABS.length) % TABS.length;
            } else if (event.key === "Home") {
                nextIndex = 0;
            } else if (event.key === "End") {
                nextIndex = TABS.length - 1;
            }
            if (nextIndex === null) return;
            event.preventDefault();
            setActiveTab(TABS[nextIndex].id);
            tabButtonRefs.current[nextIndex]?.focus();
        },
        [],
    );

    const nextUnblockedPriorities = useMemo(() => {
        return filteredFeatures
            .filter((feature) => {
                if (isFeatureCompleted(feature)) return false;
                if (feature.status === "blocked") return false;
                if (feature.priority !== "P0" && feature.priority !== "P1") return false;
                return feature.dependencies.every((depId) => {
                    const dep = featureById.get(depId);
                    return !dep || isFeatureCompleted(dep);
                });
            })
            .sort((a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9));
    }, [filteredFeatures, featureById]);

    const regressionsList = useMemo(
        () => filteredDefects.filter((defect) => defect.isRegression === true),
        [filteredDefects],
    );

    const proposedAdditionsList = useMemo(
        () => filteredFeatures.filter((feature) => feature.isProposedAddition === true),
        [filteredFeatures],
    );

    const qaBreakdowns = useMemo(() => {
        const byRoute = new Map<string, { total: number; passed: number; uncovered: number }>();
        const byBrowser = new Map<QaExpectationCase["browsers"][number], { total: number; passed: number }>();
        const byViewport = new Map<QaExpectationCase["viewports"][number], { total: number; passed: number }>();
        const byInputMode = new Map<QaExpectationCase["inputMode"], { total: number; passed: number }>();
        const byTheme = new Map<QaExpectationCase["themes"][number], { total: number; passed: number }>();

        for (const browser of BROWSERS) byBrowser.set(browser, { total: 0, passed: 0 });
        for (const viewport of VIEWPORTS) byViewport.set(viewport, { total: 0, passed: 0 });
        for (const mode of INPUT_MODES) byInputMode.set(mode, { total: 0, passed: 0 });
        for (const theme of THEMES) byTheme.set(theme, { total: 0, passed: 0 });

        for (const qaCase of baseFilteredQaCases) {
            const passed = qaCase.status === "passed";
            const uncovered = UNCOVERED_QA_STATUSES[qaCase.status] === true;

            const routeBucket = byRoute.get(qaCase.routeSlug) ?? { total: 0, passed: 0, uncovered: 0 };
            routeBucket.total += 1;
            if (passed) routeBucket.passed += 1;
            if (uncovered) routeBucket.uncovered += 1;
            byRoute.set(qaCase.routeSlug, routeBucket);

            for (const browser of qaCase.browsers) {
                const b = byBrowser.get(browser);
                if (b) {
                    b.total += 1;
                    if (passed) b.passed += 1;
                }
            }
            for (const viewport of qaCase.viewports) {
                const v = byViewport.get(viewport);
                if (v) {
                    v.total += 1;
                    if (passed) v.passed += 1;
                }
            }
            const modeBucket = byInputMode.get(qaCase.inputMode);
            if (modeBucket) {
                modeBucket.total += 1;
                if (passed) modeBucket.passed += 1;
            }
            for (const theme of qaCase.themes) {
                const t = byTheme.get(theme);
                if (t) {
                    t.total += 1;
                    if (passed) t.passed += 1;
                }
            }
        }

        return {
            routes: Array.from(byRoute.entries()).sort((a, b) => b[1].uncovered - a[1].uncovered || a[0].localeCompare(b[0])),
            browsers: BROWSERS.map((b) => [b, byBrowser.get(b) ?? { total: 0, passed: 0 }] as const),
            viewports: VIEWPORTS.map((v) => [v, byViewport.get(v) ?? { total: 0, passed: 0 }] as const),
            inputModes: INPUT_MODES.map((m) => [m, byInputMode.get(m) ?? { total: 0, passed: 0 }] as const),
            themes: THEMES.map((t) => [t, byTheme.get(t) ?? { total: 0, passed: 0 }] as const),
        };
    }, [baseFilteredQaCases]);

    const apiDispositionCounts = useMemo(() => {
        const counts: Record<ApiSourceFieldSummary["disposition"], number> = {
            integrated: 0,
            upgrade_planned: 0,
            metadata_only: 0,
            intentionally_excluded: 0,
            structural: 0,
        };
        for (const field of snapshot.apiFields) {
            counts[field.disposition] += 1;
        }
        return counts;
    }, [snapshot.apiFields]);

    const tabBadges: Record<DevDashboardTabId, number> = {
        overview: kpiMetrics.releaseBlockers,
        features: filteredFeatures.length,
        defects: filteredDefects.length,
        acquisitions: getAcquisitionDashboardBadgeCount(),
        images: catalogMediaMeta.totalResolvedPlayerEntries,
        qa: filteredQaCases.length,
        api: filteredApiFields.length,
        research: filteredResearch.length + filteredDecisions.length,
        performance: filteredPerformanceBudgets.length + filteredReleaseGates.length,
    };

    const kpiCards: ReadonlyArray<{
        id: KpiLensId;
        label: string;
        value: string;
        detail: string;
        tone: "success" | "info" | "warning" | "danger" | "accent";
        targetTab: DevDashboardTabId;
    }> = [
        {
            id: "completed_features",
            label: "Completed / Verified",
            value: `${kpiMetrics.completedFeatures} / ${snapshot.counts.totalFeatures}`,
            detail: `${snapshot.counts.verifiedFeatures} tracked verified`,
            tone: "success",
            targetTab: "features",
        },
        {
            id: "active_work",
            label: "Active / In-Dev",
            value: String(kpiMetrics.activeFeatures),
            detail: "Active, implemented, or reopened",
            tone: "info",
            targetTab: "features",
        },
        {
            id: "remaining_obligations",
            label: "Remaining Obligations",
            value: String(kpiMetrics.remainingObligations),
            detail: "Unfinished mandatory features",
            tone: "warning",
            targetTab: "features",
        },
        {
            id: "open_defects_gates",
            label: "Open Defects & Gates",
            value: `${kpiMetrics.openDefects} · ${kpiMetrics.failingGates}`,
            detail: `P0 ${kpiMetrics.p0Open} · P1 ${kpiMetrics.p1Open} · Reg ${kpiMetrics.regressionsOpen}`,
            tone: kpiMetrics.openDefects > 0 || kpiMetrics.failingGates > 0 ? "danger" : "success",
            targetTab: "defects",
        },
        {
            id: "research_proposals",
            label: "Research & Proposals",
            value: `${snapshot.counts.researchRecords} · ${kpiMetrics.proposedAdditions}`,
            detail: `${kpiMetrics.proposedDecisions} pending ADR decisions`,
            tone: "accent",
            targetTab: "research",
        },
        {
            id: "uncovered_qa_api",
            label: "Uncovered QA & API",
            value: `${kpiMetrics.uncoveredQa} · ${kpiMetrics.upgradePlannedApi}`,
            detail: `${snapshot.counts.qaPassed}/${snapshot.counts.qaExpected} QA passed · ${snapshot.counts.apiFieldsIntegrated}/${snapshot.counts.apiFieldsTotal} API`,
            tone: kpiMetrics.uncoveredQa > 0 || kpiMetrics.upgradePlannedApi > 0 ? "warning" : "success",
            targetTab: "qa",
        },
        {
            id: "release_blockers",
            label: "Release Readiness",
            value: kpiMetrics.releaseBlockers === 0 ? "Ready" : `${kpiMetrics.releaseBlockers} blockers`,
            detail: `${snapshot.counts.releaseGatesPassing}/${snapshot.counts.releaseGatesTotal} gates passing`,
            tone: kpiMetrics.releaseBlockers === 0 ? "success" : "danger",
            targetTab: "overview",
        },
    ];

    const kpiToneAccent: Record<"success" | "info" | "warning" | "danger" | "accent", string> = {
        success: "text-[color:var(--wf-success)]",
        info: "text-[color:var(--wf-info)]",
        warning: "text-[color:var(--wf-warning)]",
        danger: "text-[color:var(--wf-danger)]",
        accent: "text-[color:var(--wf-accent-text)]",
    };

    return (
        <div className="wf-dialog-frame fixed inset-0 z-[70] flex items-center justify-center">
            <div
                className="wf-modal-backdrop absolute inset-0 backdrop-blur-sm"
                aria-hidden="true"
                onClick={onClose}
            />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="dev-product-dashboard-title"
                tabIndex={-1}
                className="wf-dialog relative flex h-full max-h-[calc(100dvh-1rem)] w-full max-w-[1600px] flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] text-[color:var(--wf-text)] shadow-[var(--wf-shadow-overlay)] sm:max-h-[calc(100dvh-2rem)]"
            >
                <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-bg-topbar)] px-3 py-2.5 sm:px-5 sm:py-3">
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">
                                Dev-Only Product Tracker
                            </span>
                            <Badge label={`Schema v${snapshot.schemaVersion}`} />
                            <Badge label={`Base ${snapshot.baselineSha.slice(0, 7)}`} />
                            <Badge label={`${snapshot.generatedFromShards.length} shards`} />
                        </div>
                        <h1
                            id="dev-product-dashboard-title"
                            className="mt-0.5 truncate text-base font-semibold tracking-tight text-[color:var(--wf-text-strong)] sm:text-lg"
                        >
                            Tenno-Hub QA, Coverage & Release Dashboard
                        </h1>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                        {hasActiveFilters ? (
                            <button
                                type="button"
                                onClick={resetFilters}
                                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)]"
                            >
                                Clear filters
                            </button>
                        ) : null}
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close developer product dashboard"
                            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 text-sm font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-surface-strong)]"
                        >
                            <span aria-hidden="true">✕</span>
                            <span className="ml-1.5 hidden sm:inline">Close</span>
                        </button>
                    </div>
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-5 sm:py-4">
                    <section aria-label="Key tracker metrics" className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
                        {kpiCards.map((card) => {
                            const pressed = activeLens === card.id;
                            return (
                                <button
                                    key={card.id}
                                    type="button"
                                    aria-pressed={pressed}
                                    onClick={() => applyKpiLens(card.id, card.targetTab)}
                                    className={joinClasses(
                                        "flex min-h-11 flex-col justify-between rounded-xl border px-3 py-2.5 text-left transition-colors",
                                        pressed
                                            ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                                    )}
                                >
                                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                        {card.label}
                                    </span>
                                    <span className={joinClasses("mt-1 font-mono text-base font-semibold tabular-nums", kpiToneAccent[card.tone])}>
                                        {card.value}
                                    </span>
                                    <span className="mt-0.5 text-[11px] leading-4 text-[color:var(--wf-text-muted)]">
                                        {card.detail}
                                    </span>
                                </button>
                            );
                        })}
                    </section>

                    <section
                        aria-label="Search and filter tracker records"
                        className="mt-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3"
                    >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
                            <div className="sm:col-span-2 lg:col-span-2">
                                <label htmlFor={searchId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                    Search IDs, titles, routes, files, root causes, controls, API paths
                                </label>
                                <input
                                    ref={searchInputRef}
                                    id={searchId}
                                    type="search"
                                    value={searchText}
                                    onChange={(event) => setSearchText(event.target.value)}
                                    placeholder="e.g. WS-DESC-DETAIL, SolNode, ExportRegions..."
                                    className="mt-1 min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)]"
                                />
                            </div>

                            <div>
                                <label htmlFor={milestoneSelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                    Milestone
                                </label>
                                <select
                                    id={milestoneSelectId}
                                    value={milestoneFilter}
                                    onChange={(event) => setMilestoneFilter(event.target.value as MilestoneFilter)}
                                    className="mt-1 min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-sm text-[color:var(--wf-text-strong)]"
                                >
                                    <option value="all">All milestones</option>
                                    {MILESTONES.map((milestone) => (
                                        <option key={milestone} value={milestone}>
                                            {milestone}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label htmlFor={statusSelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                    Status
                                </label>
                                <select
                                    id={statusSelectId}
                                    value={statusFilter}
                                    onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
                                    className="mt-1 min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-sm text-[color:var(--wf-text-strong)]"
                                >
                                    <option value="all">All statuses</option>
                                    {FEATURE_STATUSES.map((status) => (
                                        <option key={status} value={status}>
                                            {formatLabel(status)}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label htmlFor={ownerSelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                    Owner
                                </label>
                                <select
                                    id={ownerSelectId}
                                    value={ownerFilter}
                                    onChange={(event) => setOwnerFilter(event.target.value)}
                                    className="mt-1 min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-sm text-[color:var(--wf-text-strong)]"
                                >
                                    <option value="all">All owners</option>
                                    {ownerOptions.map((owner) => (
                                        <option key={owner} value={owner}>
                                            {owner}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label htmlFor={prioritySelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                        Priority
                                    </label>
                                    <select
                                        id={prioritySelectId}
                                        value={priorityFilter}
                                        onChange={(event) => setPriorityFilter(event.target.value as PriorityFilter)}
                                        className="mt-1 min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 text-sm text-[color:var(--wf-text-strong)]"
                                    >
                                        <option value="all">All</option>
                                        {PRIORITIES.map((priority) => (
                                            <option key={priority} value={priority}>
                                                {priority}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label htmlFor={routeSelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                        Route
                                    </label>
                                    <select
                                        id={routeSelectId}
                                        value={routeFilter}
                                        onChange={(event) => setRouteFilter(event.target.value)}
                                        className="mt-1 min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 text-sm text-[color:var(--wf-text-strong)]"
                                    >
                                        <option value="all">All</option>
                                        {routeOptions.map((route) => (
                                            <option key={route} value={route}>
                                                /{route}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        </div>

                        {activeLens !== "all" ? (
                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-accent-text)]">
                                <span>
                                    KPI drill-down active: <strong>{formatLabel(activeLens)}</strong>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setActiveLens("all")}
                                    className="inline-flex min-h-11 items-center rounded-lg px-2.5 font-semibold underline-offset-2 hover:underline"
                                >
                                    Remove lens
                                </button>
                            </div>
                        ) : null}
                    </section>

                    <div
                        role="tablist"
                        aria-label="Product tracker sections"
                        className="mt-3 flex flex-wrap gap-1.5 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-1.5"
                    >
                        {TABS.map((tab, index) => {
                            const selected = activeTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    ref={(element) => {
                                        tabButtonRefs.current[index] = element;
                                    }}
                                    id={`dev-qa-tab-${tab.id}`}
                                    type="button"
                                    role="tab"
                                    aria-selected={selected}
                                    aria-controls={`dev-qa-panel-${tab.id}`}
                                    tabIndex={selected ? 0 : -1}
                                    onClick={() => setActiveTab(tab.id)}
                                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                                    className={joinClasses(
                                        "inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors sm:text-sm",
                                        selected
                                            ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                            : "border-transparent bg-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                    )}
                                >
                                    <span className="sm:hidden">{tab.shortLabel}</span>
                                    <span className="hidden sm:inline">{tab.label}</span>
                                    <span className="rounded-md bg-[color:var(--wf-surface-strong)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-strong)]">
                                        {tabBadges[tab.id]}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    <div
                        id={`dev-qa-panel-${activeTab}`}
                        role="tabpanel"
                        aria-labelledby={`dev-qa-tab-${activeTab}`}
                        className="mt-4 space-y-4"
                    >
                        {activeTab === "overview" ? (
                            <OverviewTab
                                releaseGates={filteredReleaseGates}
                                nextPriorities={nextUnblockedPriorities}
                                regressions={regressionsList}
                                proposedAdditions={proposedAdditionsList}
                                snapshot={snapshot}
                                onJumpToRecord={jumpToRecord}
                                onSwitchTab={setActiveTab}
                            />
                        ) : null}

                        {activeTab === "features" ? (
                            <FeaturesTab
                                features={filteredFeatures}
                                defectById={defectById}
                                expandedIds={expandedFeatureIds}
                                onToggleExpand={toggleFeatureExpanded}
                                onJumpToRecord={jumpToRecord}
                                onResetFilters={hasActiveFilters ? resetFilters : undefined}
                            />
                        ) : null}

                        {activeTab === "defects" ? (
                            <DefectsTab
                                defects={filteredDefects}
                                featureById={featureById}
                                expandedIds={expandedDefectIds}
                                onToggleExpand={toggleDefectExpanded}
                                onJumpToRecord={jumpToRecord}
                                onResetFilters={hasActiveFilters ? resetFilters : undefined}
                            />
                        ) : null}

                        {activeTab === "acquisitions" ? (
                            <AcquisitionVerificationPanel
                                parentSearchTokens={queryTokens}
                                onCloseDashboard={onClose}
                            />
                        ) : null}

                        {activeTab === "images" ? (
                            <ImageReviewTab searchTokens={queryTokens} onCloseDashboard={onClose} />
                        ) : null}

                        {activeTab === "qa" ? (
                            <QaCoverageTab
                                baseCases={baseFilteredQaCases}
                                cases={filteredQaCases}
                                breakdowns={qaBreakdowns}
                                dimensionFilter={qaDimensionFilter}
                                onSelectDimension={setQaDimensionFilter}
                                onJumpToRecord={jumpToRecord}
                                onResetFilters={hasActiveFilters ? resetFilters : undefined}
                            />
                        ) : null}

                        {activeTab === "api" ? (
                            <ApiFieldsTab
                                fields={filteredApiFields}
                                dispositionCounts={apiDispositionCounts}
                                dispositionFilter={apiDispositionFilter}
                                onSelectDisposition={setApiDispositionFilter}
                                onResetFilters={hasActiveFilters ? resetFilters : undefined}
                            />
                        ) : null}

                        {activeTab === "research" ? (
                            <ResearchAndDecisionsTab
                                research={filteredResearch}
                                decisions={filteredDecisions}
                                featureById={featureById}
                                defectById={defectById}
                                onJumpToRecord={jumpToRecord}
                                onResetFilters={hasActiveFilters ? resetFilters : undefined}
                            />
                        ) : null}

                        {activeTab === "performance" ? (
                            <PerformanceAndGatesTab
                                budgets={filteredPerformanceBudgets}
                                gates={filteredReleaseGates}
                                onResetFilters={hasActiveFilters ? resetFilters : undefined}
                            />
                        ) : null}
                    </div>
                </div>
            </div>
        </div>
    );
}

function OverviewTab(props: {
    releaseGates: ReleaseGateRecord[];
    nextPriorities: FeatureRecord[];
    regressions: DefectRecord[];
    proposedAdditions: FeatureRecord[];
    snapshot: ProductTrackerSnapshot;
    onJumpToRecord: (tab: DevDashboardTabId, recordId: string) => void;
    onSwitchTab: (tab: DevDashboardTabId) => void;
}) {
    const failedOrPendingGates = props.releaseGates.filter((gate) => gate.status !== "passing");

    return (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="lg:col-span-2">
                <CodexReleaseCoveragePanel onJumpToRecord={props.onJumpToRecord} />
            </div>
            <div className="lg:col-span-2">
                <CatalogMediaOverviewPanel onOpenImageReview={() => props.onSwitchTab("images")} />
            </div>

            <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Release Readiness Checklist & Gates
                        </h2>
                        <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                            {props.snapshot.counts.releaseGatesPassing} of {props.snapshot.counts.releaseGatesTotal} gates passing ({failedOrPendingGates.length} filtered non-passing)
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => props.onSwitchTab("performance")}
                        className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]"
                    >
                        All gates
                    </button>
                </div>
                <div className="mt-3 space-y-2">
                    {props.releaseGates.length === 0 ? (
                        <p className="text-xs text-[color:var(--wf-text-muted)]">No release gates match the active filters.</p>
                    ) : (
                        props.releaseGates.map((gate) => (
                            <div
                                key={gate.id}
                                className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-mono text-xs font-semibold text-[color:var(--wf-text-strong)]">{gate.id}</span>
                                        <Badge label={gate.milestone} />
                                        {gate.requiredForRelease ? <Badge label="Required" className={priorityToneClass("P0")} /> : null}
                                    </div>
                                    <Badge label={formatLabel(gate.status)} className={statusToneClass(gate.status)} />
                                </div>
                                <div className="mt-1 text-sm font-medium text-[color:var(--wf-text-strong)]">{gate.title}</div>
                                <code className="mt-1 block break-all rounded-lg bg-[color:var(--wf-surface-input)] px-2 py-1 font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                                    {gate.command}
                                </code>
                                <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{gate.summary}</p>
                            </div>
                        ))
                    )}
                </div>
            </section>

            <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Next Unblocked P0 / P1 Priorities
                        </h2>
                        <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                            Highest-priority unfinished features whose tracked dependencies are complete
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => props.onSwitchTab("features")}
                        className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]"
                    >
                        All features
                    </button>
                </div>
                <div className="mt-3 space-y-2">
                    {props.nextPriorities.length === 0 ? (
                        <p className="text-xs text-[color:var(--wf-text-muted)]">No unblocked P0/P1 features match the active filters.</p>
                    ) : (
                        props.nextPriorities.slice(0, 8).map((feature) => (
                            <button
                                key={feature.id}
                                type="button"
                                onClick={() => props.onJumpToRecord("features", feature.id)}
                                className="block min-h-11 w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3 text-left transition-colors hover:border-[color:var(--wf-border-accent)] hover:bg-[color:var(--wf-hover)]"
                            >
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge label={feature.priority} className={priorityToneClass(feature.priority)} />
                                    <Badge label={feature.milestone} />
                                    <Badge label={formatLabel(feature.status)} className={statusToneClass(feature.status)} />
                                    <span className="font-mono text-xs text-[color:var(--wf-text-dim)]">{feature.id}</span>
                                </div>
                                <div className="mt-1 text-sm font-semibold text-[color:var(--wf-text-strong)]">{feature.title}</div>
                                <div className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                                    Next: {feature.nextAction}
                                </div>
                            </button>
                        ))
                    )}
                </div>
            </section>

            <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Tracked Regressions
                        </h2>
                        <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                            Historical capabilities or previously verified behaviors that regressed
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => props.onSwitchTab("defects")}
                        className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]"
                    >
                        All defects
                    </button>
                </div>
                <div className="mt-3 space-y-2">
                    {props.regressions.length === 0 ? (
                        <p className="text-xs text-[color:var(--wf-text-muted)]">No regressions match the active filters.</p>
                    ) : (
                        props.regressions.map((defect) => (
                            <button
                                key={defect.id}
                                type="button"
                                onClick={() => props.onJumpToRecord("defects", defect.id)}
                                className="block min-h-11 w-full rounded-xl border border-[color:var(--wf-danger)]/30 bg-[color:var(--wf-danger-soft)] p-3 text-left transition-colors hover:border-[color:var(--wf-danger)]/60"
                            >
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge label={defect.severity} className={priorityToneClass(defect.severity)} />
                                    <Badge label={formatLabel(defect.status)} className={statusToneClass(defect.status)} />
                                    <Badge label={formatLabel(defect.confidence)} className={statusToneClass(defect.confidence)} />
                                    <span className="font-mono text-xs text-[color:var(--wf-text-strong)]">{defect.id}</span>
                                </div>
                                <div className="mt-1 text-sm font-semibold text-[color:var(--wf-text-strong)]">{defect.title}</div>
                                <div className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">{defect.playerImpact}</div>
                            </button>
                        ))
                    )}
                </div>
            </section>

            <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Proposed Redesigns & Additions
                        </h2>
                        <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                            Tracked separately from mandatory unfinished obligations
                        </p>
                    </div>
                    <Badge label={`${props.proposedAdditions.length} proposed`} />
                </div>
                <div className="mt-3 space-y-2">
                    {props.proposedAdditions.length === 0 ? (
                        <p className="text-xs text-[color:var(--wf-text-muted)]">No proposed additions match the active filters.</p>
                    ) : (
                        props.proposedAdditions.map((feature) => (
                            <button
                                key={feature.id}
                                type="button"
                                onClick={() => props.onJumpToRecord("features", feature.id)}
                                className="block min-h-11 w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3 text-left transition-colors hover:border-[color:var(--wf-border-accent)] hover:bg-[color:var(--wf-hover)]"
                            >
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge label="Proposed addition" className={statusToneClass("proposed")} />
                                    <Badge label={feature.milestone} />
                                    <Badge label={feature.priority} className={priorityToneClass(feature.priority)} />
                                    <span className="font-mono text-xs text-[color:var(--wf-text-dim)]">{feature.id}</span>
                                </div>
                                <div className="mt-1 text-sm font-semibold text-[color:var(--wf-text-strong)]">{feature.title}</div>
                                <div className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">{feature.playerTask}</div>
                            </button>
                        ))
                    )}
                </div>
            </section>
        </div>
    );
}

function FeaturesTab(props: {
    features: FeatureRecord[];
    defectById: Map<string, DefectRecord>;
    expandedIds: ReadonlySet<string>;
    onToggleExpand: (id: string) => void;
    onJumpToRecord: (tab: DevDashboardTabId, recordId: string) => void;
    onResetFilters?: () => void;
}) {
    if (props.features.length === 0) {
        return (
            <EmptyNotice
                title="No matching features"
                detail="Adjust the search query, milestone, status, owner, priority, or route filter to inspect feature records."
                onReset={props.onResetFilters}
            />
        );
    }

    return (
        <div className="space-y-2.5">
            {props.features.map((feature) => {
                const expanded = props.expandedIds.has(feature.id);
                return (
                    <article
                        key={feature.id}
                        className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]"
                    >
                        <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => props.onToggleExpand(feature.id)}
                            className="flex min-h-11 w-full flex-wrap items-start justify-between gap-3 rounded-2xl p-3.5 text-left transition-colors hover:bg-[color:var(--wf-hover)]"
                        >
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-xs font-semibold text-[color:var(--wf-accent-text)]">
                                        {feature.id}
                                    </span>
                                    <Badge label={feature.milestone} />
                                    <Badge label={feature.priority} className={priorityToneClass(feature.priority)} />
                                    <Badge label={formatLabel(feature.status)} className={statusToneClass(feature.status)} />
                                    <Badge label={`Verify: ${formatLabel(feature.verification)}`} className={statusToneClass(feature.verification)} />
                                    <Badge label={`/${feature.routeSlug}`} />
                                    <Badge label={feature.owner} />
                                    {feature.isProposedAddition ? (
                                        <Badge label="Proposed" className={statusToneClass("proposed")} />
                                    ) : null}
                                    {feature.historicalCapability ? <Badge label="Historical capability" /> : null}
                                </div>
                                <h3 className="mt-1.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                    {feature.title}
                                </h3>
                                <p className="mt-0.5 text-xs leading-5 text-[color:var(--wf-text-muted)]">
                                    {feature.playerTask}
                                </p>
                            </div>
                            <span
                                aria-hidden="true"
                                className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] font-mono text-xs text-[color:var(--wf-text-strong)]"
                            >
                                {expanded ? "−" : "+"}
                            </span>
                        </button>

                        {expanded ? (
                            <div className="border-t border-[color:var(--wf-border-subtle)] px-3.5 py-3.5 text-xs">
                                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                    <DetailBlock label="Player task" value={feature.playerTask} />
                                    <DetailBlock label="Prior behavior" value={feature.priorBehavior} />
                                    <DetailBlock label="Current evidence" value={feature.currentEvidence} />
                                    <DetailBlock label="Design decision" value={feature.designDecision} />
                                    <DetailBlock label="Next action" value={feature.nextAction} />
                                    <DetailBlock
                                        label="Metadata"
                                        value={`Area: ${feature.area} · Page key: ${feature.pageKey} · Risk: ${feature.risk} · Commit: ${feature.commitSha ?? "uncommitted"}`}
                                    />
                                </div>

                                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                                    <TagListBlock label="Entry paths" items={feature.entryPaths} />
                                    <TagListBlock label="Panels" items={feature.panels} />
                                    <TagListBlock label="Controls" items={feature.controls} />
                                    <TagListBlock label="States" items={feature.states} />
                                    <TagListBlock label="Data dependencies" items={feature.dataDependencies} />
                                    <TagListBlock label="Dependencies" items={feature.dependencies} />
                                </div>

                                <div className="mt-3">
                                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                        Acceptance criteria
                                    </div>
                                    {feature.acceptanceCriteria.length === 0 ? (
                                        <p className="mt-1 text-[color:var(--wf-text-muted)]">None recorded.</p>
                                    ) : (
                                        <ul className="mt-1 list-disc space-y-1 pl-5 text-[color:var(--wf-text)]">
                                            {feature.acceptanceCriteria.map((criterion, idx) => (
                                                <li key={`${feature.id}-ac-${idx}`}>{criterion}</li>
                                            ))}
                                        </ul>
                                    )}
                                </div>

                                <div className="mt-3 flex flex-wrap gap-4 border-t border-[color:var(--wf-border-subtle)] pt-3">
                                    <div>
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                            Linked defects ({feature.defectIds.length})
                                        </div>
                                        <div className="mt-1 flex flex-wrap gap-1.5">
                                            {feature.defectIds.length === 0 ? (
                                                <span className="text-[color:var(--wf-text-muted)]">None</span>
                                            ) : (
                                                feature.defectIds.map((defectId) => {
                                                    const linkedDefect = props.defectById.get(defectId);
                                                    return (
                                                        <button
                                                            key={defectId}
                                                            type="button"
                                                            onClick={() => props.onJumpToRecord("defects", defectId)}
                                                            className={joinClasses(
                                                                "inline-flex min-h-11 items-center rounded-lg border px-2.5 font-mono text-xs font-medium",
                                                                linkedDefect ? priorityToneClass(linkedDefect.severity) : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)]",
                                                            )}
                                                        >
                                                            {defectId}
                                                        </button>
                                                    );
                                                })
                                            )}
                                        </div>
                                    </div>

                                    <div>
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                            Test IDs ({feature.testIds.length})
                                        </div>
                                        <div className="mt-1 flex flex-wrap gap-1.5">
                                            {feature.testIds.length === 0 ? (
                                                <span className="text-[color:var(--wf-text-muted)]">None</span>
                                            ) : (
                                                feature.testIds.map((testId) => (
                                                    <button
                                                        key={testId}
                                                        type="button"
                                                        onClick={() => props.onJumpToRecord("qa", testId)}
                                                        className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 font-mono text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]"
                                                    >
                                                        {testId}
                                                    </button>
                                                ))
                                            )}
                                        </div>
                                    </div>

                                    <div>
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                            Evidence refs ({feature.evidenceRefs.length})
                                        </div>
                                        <div className="mt-1 flex flex-wrap gap-1.5">
                                            {feature.evidenceRefs.length === 0 ? (
                                                <span className="text-[color:var(--wf-text-muted)]">None</span>
                                            ) : (
                                                feature.evidenceRefs.map((ref) => (
                                                    <code
                                                        key={ref}
                                                        className="rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 font-mono text-[11px] text-[color:var(--wf-text-muted)]"
                                                    >
                                                        {ref}
                                                    </code>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ) : null}
                    </article>
                );
            })}
        </div>
    );
}

function DefectsTab(props: {
    defects: DefectRecord[];
    featureById: Map<string, FeatureRecord>;
    expandedIds: ReadonlySet<string>;
    onToggleExpand: (id: string) => void;
    onJumpToRecord: (tab: DevDashboardTabId, recordId: string) => void;
    onResetFilters?: () => void;
}) {
    if (props.defects.length === 0) {
        return (
            <EmptyNotice
                title="No matching defects"
                detail="Adjust active filters or clear the search query to inspect tracked defects and regressions."
                onReset={props.onResetFilters}
            />
        );
    }

    return (
        <div className="space-y-2.5">
            {props.defects.map((defect) => {
                const expanded = props.expandedIds.has(defect.id);
                const parentFeature = props.featureById.get(defect.featureId);
                return (
                    <article
                        key={defect.id}
                        className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]"
                    >
                        <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => props.onToggleExpand(defect.id)}
                            className="flex min-h-11 w-full flex-wrap items-start justify-between gap-3 rounded-2xl p-3.5 text-left transition-colors hover:bg-[color:var(--wf-hover)]"
                        >
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-xs font-semibold text-[color:var(--wf-danger)]">
                                        {defect.id}
                                    </span>
                                    <Badge label={defect.severity} className={priorityToneClass(defect.severity)} />
                                    <Badge label={formatLabel(defect.confidence)} className={statusToneClass(defect.confidence)} />
                                    <Badge label={formatLabel(defect.status)} className={statusToneClass(defect.status)} />
                                    <Badge label={`Verify: ${formatLabel(defect.verification)}`} className={statusToneClass(defect.verification)} />
                                    <Badge label={defect.milestone} />
                                    <Badge label={`/${defect.routeSlug}`} />
                                    <Badge label={defect.owner} />
                                    {defect.isRegression ? (
                                        <Badge label="Regression" className={priorityToneClass("P0")} />
                                    ) : null}
                                </div>
                                <h3 className="mt-1.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                    {defect.title}
                                </h3>
                                <p className="mt-0.5 text-xs leading-5 text-[color:var(--wf-text-muted)]">
                                    {defect.playerImpact}
                                </p>
                            </div>
                            <span
                                aria-hidden="true"
                                className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] font-mono text-xs text-[color:var(--wf-text-strong)]"
                            >
                                {expanded ? "−" : "+"}
                            </span>
                        </button>

                        {expanded ? (
                            <div className="border-t border-[color:var(--wf-border-subtle)] px-3.5 py-3.5 text-xs">
                                <div className="flex flex-wrap items-center gap-2 pb-3">
                                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                        Feature:
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => props.onJumpToRecord("features", defect.featureId)}
                                        className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 font-mono text-xs font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                    >
                                        {defect.featureId}
                                        {parentFeature ? ` · ${parentFeature.title}` : ""}
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                    <DetailBlock label="Expected behavior" value={defect.expectedBehavior} />
                                    <DetailBlock label="Actual behavior" value={defect.actualBehavior} />
                                    <DetailBlock label="Environment" value={defect.environment} />
                                    <DetailBlock label="Player impact" value={defect.playerImpact} />
                                </div>

                                <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
                                    <div className="rounded-xl border border-[color:var(--wf-info)]/35 bg-[color:var(--wf-info-soft)] p-3">
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-info)]">
                                            Observation
                                        </div>
                                        <p className="mt-1 leading-5 text-[color:var(--wf-text-strong)]">{defect.observation}</p>
                                    </div>
                                    <div className="rounded-xl border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-warning-soft)] p-3">
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-warning)]">
                                            Suspected cause
                                        </div>
                                        <p className="mt-1 leading-5 text-[color:var(--wf-text-strong)]">{defect.suspectedCause}</p>
                                    </div>
                                    <div className="rounded-xl border border-[color:var(--wf-success)]/35 bg-[color:var(--wf-success-soft)] p-3">
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-success)]">
                                            Verified root cause
                                        </div>
                                        <p className="mt-1 leading-5 text-[color:var(--wf-text-strong)]">
                                            {defect.verifiedRootCause ?? "Not yet verified"}
                                        </p>
                                    </div>
                                </div>

                                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                                    <div>
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                            Reproduction steps
                                        </div>
                                        {defect.reproductionSteps.length === 0 ? (
                                            <p className="mt-1 text-[color:var(--wf-text-muted)]">None recorded.</p>
                                        ) : (
                                            <ol className="mt-1 list-decimal space-y-1 pl-5 text-[color:var(--wf-text)]">
                                                {defect.reproductionSteps.map((step, idx) => (
                                                    <li key={`${defect.id}-step-${idx}`}>{step}</li>
                                                ))}
                                            </ol>
                                        )}
                                    </div>
                                    <DetailBlock label="Fix summary" value={defect.fixSummary ?? "No fix recorded yet."} />
                                </div>

                                <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[color:var(--wf-border-subtle)] pt-3 md:grid-cols-2">
                                    <div>
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                            File anchors ({defect.fileAnchors.length})
                                        </div>
                                        <div className="mt-1 flex flex-wrap gap-1.5">
                                            {defect.fileAnchors.length === 0 ? (
                                                <span className="text-[color:var(--wf-text-muted)]">None</span>
                                            ) : (
                                                defect.fileAnchors.map((anchor) => (
                                                    <code
                                                        key={anchor}
                                                        className="break-all rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-1 font-mono text-[11px] text-[color:var(--wf-text-strong)]"
                                                    >
                                                        {anchor}
                                                    </code>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                            Retest IDs ({defect.retestIds.length})
                                        </div>
                                        <div className="mt-1 flex flex-wrap gap-1.5">
                                            {defect.retestIds.length === 0 ? (
                                                <span className="text-[color:var(--wf-text-muted)]">None</span>
                                            ) : (
                                                defect.retestIds.map((retestId) => (
                                                    <button
                                                        key={retestId}
                                                        type="button"
                                                        onClick={() => props.onJumpToRecord("qa", retestId)}
                                                        className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 font-mono text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]"
                                                    >
                                                        {retestId}
                                                    </button>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ) : null}
                    </article>
                );
            })}
        </div>
    );
}

function QaCoverageTab(props: {
    baseCases: QaExpectationCase[];
    cases: QaExpectationCase[];
    breakdowns: {
        routes: Array<[string, { total: number; passed: number; uncovered: number }]>;
        browsers: ReadonlyArray<readonly [QaExpectationCase["browsers"][number], { total: number; passed: number }]>;
        viewports: ReadonlyArray<readonly [QaExpectationCase["viewports"][number], { total: number; passed: number }]>;
        inputModes: ReadonlyArray<readonly [QaExpectationCase["inputMode"], { total: number; passed: number }]>;
        themes: ReadonlyArray<readonly [QaExpectationCase["themes"][number], { total: number; passed: number }]>;
    };
    dimensionFilter: QaDimensionFilter;
    onSelectDimension: (next: QaDimensionFilter) => void;
    onJumpToRecord: (tab: DevDashboardTabId, recordId: string) => void;
    onResetFilters?: () => void;
}) {
    const statusCounts = useMemo(() => {
        const counts: Record<QaExpectationCase["status"], number> = {
            expected: 0,
            passed: 0,
            failed: 0,
            blocked: 0,
            skipped: 0,
            flaky: 0,
            stale: 0,
        };
        for (const item of props.baseCases) {
            counts[item.status] += 1;
        }
        return counts;
    }, [props.baseCases]);

    const toggleDimension = (candidate: QaDimensionFilter) => {
        if (
            candidate.kind !== "all" &&
            props.dimensionFilter.kind === candidate.kind &&
            props.dimensionFilter.value === candidate.value
        ) {
            props.onSelectDimension({ kind: "all" });
            return;
        }
        props.onSelectDimension(candidate);
    };

    return (
        <div className="space-y-4">
            <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        Coverage Breakdown (click any dimension chip to filter cases)
                    </h2>
                    {props.dimensionFilter.kind !== "all" ? (
                        <button
                            type="button"
                            onClick={() => props.onSelectDimension({ kind: "all" })}
                            className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)]"
                        >
                            Clear QA filter ({props.dimensionFilter.kind}: {props.dimensionFilter.value})
                        </button>
                    ) : null}
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                    {(Object.entries(statusCounts) as Array<[QaExpectationCase["status"], number]>).map(([status, count]) => {
                        const active = props.dimensionFilter.kind === "status" && props.dimensionFilter.value === status;
                        return (
                            <button
                                key={status}
                                type="button"
                                aria-pressed={active}
                                onClick={() => toggleDimension({ kind: "status", value: status })}
                                className={joinClasses(
                                    "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium",
                                    active ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : statusToneClass(status),
                                )}
                            >
                                <span>{formatLabel(status)}</span>
                                <span className="font-mono tabular-nums">{count}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                            Browsers
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {props.breakdowns.browsers.map(([browser, stat]) => {
                                const active = props.dimensionFilter.kind === "browser" && props.dimensionFilter.value === browser;
                                return (
                                    <button
                                        key={browser}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => toggleDimension({ kind: "browser", value: browser })}
                                        className={joinClasses(
                                            "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs",
                                            active
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]",
                                        )}
                                    >
                                        <span>{browser}</span>
                                        <span className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                            {stat.passed}/{stat.total}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                            Viewports
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {props.breakdowns.viewports.map(([viewport, stat]) => {
                                const active = props.dimensionFilter.kind === "viewport" && props.dimensionFilter.value === viewport;
                                return (
                                    <button
                                        key={viewport}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => toggleDimension({ kind: "viewport", value: viewport })}
                                        className={joinClasses(
                                            "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs",
                                            active
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]",
                                        )}
                                    >
                                        <span className="font-mono">{viewport}</span>
                                        <span className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                            {stat.passed}/{stat.total}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                            Input Mode
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {props.breakdowns.inputModes.map(([mode, stat]) => {
                                const active = props.dimensionFilter.kind === "inputMode" && props.dimensionFilter.value === mode;
                                return (
                                    <button
                                        key={mode}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => toggleDimension({ kind: "inputMode", value: mode })}
                                        className={joinClasses(
                                            "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs",
                                            active
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]",
                                        )}
                                    >
                                        <span>{formatLabel(mode)}</span>
                                        <span className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                            {stat.passed}/{stat.total}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                            Themes
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {props.breakdowns.themes.map(([theme, stat]) => {
                                const active = props.dimensionFilter.kind === "theme" && props.dimensionFilter.value === theme;
                                return (
                                    <button
                                        key={theme}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => toggleDimension({ kind: "theme", value: theme })}
                                        className={joinClasses(
                                            "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs",
                                            active
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]",
                                        )}
                                    >
                                        <span>{theme}</span>
                                        <span className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                            {stat.passed}/{stat.total}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {props.breakdowns.routes.length > 0 ? (
                    <div className="mt-3">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                            Routes ({props.breakdowns.routes.length})
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {props.breakdowns.routes.map(([route, stat]) => {
                                const active = props.dimensionFilter.kind === "route" && props.dimensionFilter.value === route;
                                return (
                                    <button
                                        key={route}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => toggleDimension({ kind: "route", value: route })}
                                        className={joinClasses(
                                            "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs",
                                            active
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-surface-strong)]",
                                        )}
                                    >
                                        <span className="font-mono">/{route}</span>
                                        <span className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                            {stat.passed}/{stat.total}
                                        </span>
                                        {stat.uncovered > 0 ? (
                                            <span className="font-mono text-[11px] tabular-nums text-[color:var(--wf-warning)]">
                                                ({stat.uncovered} open)
                                            </span>
                                        ) : null}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ) : null}
            </section>

            {props.cases.length === 0 ? (
                <EmptyNotice
                    title="No matching QA expectation cases"
                    detail="Clear active filters or QA dimension chips to view expected and uncovered control cases."
                    onReset={props.onResetFilters}
                />
            ) : (
                <section className="space-y-2">
                    {props.cases.map((qaCase) => (
                        <article
                            key={qaCase.id}
                            className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3.5 text-xs"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono font-semibold text-[color:var(--wf-text-strong)]">{qaCase.id}</span>
                                    <Badge label={formatLabel(qaCase.status)} className={statusToneClass(qaCase.status)} />
                                    <Badge label={`/${qaCase.routeSlug}`} />
                                    <Badge label={qaCase.panel} />
                                    <Badge label={qaCase.state} />
                                </div>
                                <button
                                    type="button"
                                    onClick={() => props.onJumpToRecord("features", qaCase.featureId)}
                                    className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 font-mono text-xs text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                >
                                    {qaCase.featureId}
                                </button>
                            </div>
                            <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-3">
                                <DetailBlock label="Control & action" value={`${qaCase.control} → ${qaCase.action}`} />
                                <DetailBlock label="Expected outcome" value={qaCase.expectedOutcome} />
                                <DetailBlock
                                    label="Record & fixture"
                                    value={`${qaCase.recordType} (${qaCase.canonicalRecordId}) · ${qaCase.fixture} · Entry: ${qaCase.entryPoint}`}
                                />
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                {qaCase.browsers.map((browser) => (
                                    <Badge key={`${qaCase.id}-${browser}`} label={browser} />
                                ))}
                                {qaCase.viewports.map((viewport) => (
                                    <Badge key={`${qaCase.id}-${viewport}`} label={viewport} />
                                ))}
                                <Badge label={formatLabel(qaCase.inputMode)} />
                                {qaCase.themes.map((theme) => (
                                    <Badge key={`${qaCase.id}-${theme}`} label={`theme:${theme}`} />
                                ))}
                                {qaCase.artifactRefs.map((ref) => (
                                    <code
                                        key={`${qaCase.id}-${ref}`}
                                        className="rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-1.5 py-0.5 font-mono text-[11px] text-[color:var(--wf-text-muted)]"
                                    >
                                        {ref}
                                    </code>
                                ))}
                            </div>
                        </article>
                    ))}
                </section>
            )}
        </div>
    );
}

function ApiFieldsTab(props: {
    fields: ApiSourceFieldSummary[];
    dispositionCounts: Record<ApiSourceFieldSummary["disposition"], number>;
    dispositionFilter: ApiDispositionFilter;
    onSelectDisposition: (disposition: ApiDispositionFilter) => void;
    onResetFilters?: () => void;
}) {
    return (
        <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
                <button
                    type="button"
                    aria-pressed={props.dispositionFilter === "all"}
                    onClick={() => props.onSelectDisposition("all")}
                    className={joinClasses(
                        "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold",
                        props.dispositionFilter === "all"
                            ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                    )}
                >
                    <span>All dispositions</span>
                </button>
                {API_DISPOSITIONS.map((disposition) => {
                    const active = props.dispositionFilter === disposition;
                    return (
                        <button
                            key={disposition}
                            type="button"
                            aria-pressed={active}
                            onClick={() => props.onSelectDisposition(active ? "all" : disposition)}
                            className={joinClasses(
                                "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium",
                                active
                                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : statusToneClass(disposition),
                            )}
                        >
                            <span>{formatLabel(disposition)}</span>
                            <span className="font-mono tabular-nums">{props.dispositionCounts[disposition]}</span>
                        </button>
                    );
                })}
            </div>

            {props.fields.length === 0 ? (
                <EmptyNotice
                    title="No matching API fields"
                    detail="Adjust search, disposition, or route filters to inspect tracked Account API, World State API, and acquisition fields."
                    onReset={props.onResetFilters}
                />
            ) : (
                <div className="overflow-x-auto rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
                    <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                        <thead>
                            <tr className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-[11px] uppercase tracking-[0.1em] text-[color:var(--wf-text-dim)]">
                                <th scope="col" className="px-3 py-2.5">Source & Field Path</th>
                                <th scope="col" className="px-3 py-2.5">Type & Meaning</th>
                                <th scope="col" className="px-3 py-2.5">Disposition & Verify</th>
                                <th scope="col" className="px-3 py-2.5">Consumers & Privacy</th>
                                <th scope="col" className="px-3 py-2.5">Planned Upgrade / Test</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[color:var(--wf-border-subtle)]">
                            {props.fields.map((field) => (
                                <tr key={field.id} className="align-top hover:bg-[color:var(--wf-hover)]">
                                    <td className="px-3 py-2.5">
                                        <div className="font-mono text-[11px] text-[color:var(--wf-accent-text)]">{field.id}</div>
                                        <div className="mt-0.5 font-semibold text-[color:var(--wf-text-strong)]">{field.sourceName}</div>
                                        <code className="mt-0.5 block break-all font-mono text-[11px] text-[color:var(--wf-text)]">
                                            {field.path}
                                        </code>
                                        <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-dim)]">Authority: {field.authority}</div>
                                    </td>
                                    <td className="px-3 py-2.5">
                                        <div className="flex flex-wrap items-center gap-1">
                                            <code className="rounded bg-[color:var(--wf-surface-input)] px-1.5 py-0.5 font-mono text-[11px] text-[color:var(--wf-text-strong)]">
                                                {field.typeVariants}
                                            </code>
                                            <Badge label={field.nullable ? "nullable" : "non-null"} />
                                        </div>
                                        <p className="mt-1 leading-5 text-[color:var(--wf-text)]">{field.meaning}</p>
                                    </td>
                                    <td className="px-3 py-2.5">
                                        <div className="flex flex-col items-start gap-1">
                                            <Badge label={formatLabel(field.disposition)} className={statusToneClass(field.disposition)} />
                                            <Badge label={`Verify: ${formatLabel(field.verification)}`} className={statusToneClass(field.verification)} />
                                        </div>
                                    </td>
                                    <td className="px-3 py-2.5">
                                        <Badge label={formatLabel(field.privacyScope)} />
                                        <div className="mt-1.5 flex flex-wrap gap-1">
                                            {field.consumers.length === 0 ? (
                                                <span className="text-[color:var(--wf-text-muted)]">No consumers</span>
                                            ) : (
                                                field.consumers.map((consumer) => (
                                                    <code
                                                        key={`${field.id}-${consumer}`}
                                                        className="break-all rounded bg-[color:var(--wf-surface-input)] px-1.5 py-0.5 font-mono text-[11px] text-[color:var(--wf-text-muted)]"
                                                    >
                                                        {consumer}
                                                    </code>
                                                ))
                                            )}
                                        </div>
                                    </td>
                                    <td className="px-3 py-2.5">
                                        <p className="leading-5 text-[color:var(--wf-text)]">
                                            {field.plannedUpgrade ?? "—"}
                                        </p>
                                        {field.testId ? (
                                            <code className="mt-1 inline-block rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-1.5 py-0.5 font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                                                {field.testId}
                                            </code>
                                        ) : null}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

function ResearchAndDecisionsTab(props: {
    research: ResearchRecord[];
    decisions: DecisionRecord[];
    featureById: Map<string, FeatureRecord>;
    defectById: Map<string, DefectRecord>;
    onJumpToRecord: (tab: DevDashboardTabId, recordId: string) => void;
    onResetFilters?: () => void;
}) {
    if (props.research.length === 0 && props.decisions.length === 0) {
        return (
            <EmptyNotice
                title="No matching research or ADR records"
                detail="Clear active filters to inspect cited external sources and architectural decision records."
                onReset={props.onResetFilters}
            />
        );
    }

    return (
        <div className="space-y-4">
            <CodexReleaseCoveragePanel onJumpToRecord={props.onJumpToRecord} />

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <section className="space-y-2.5">
                <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                    Cited Online Research ({props.research.length})
                </h2>
                {props.research.length === 0 ? (
                    <p className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4 text-xs text-[color:var(--wf-text-muted)]">
                        No research records match the active filters.
                    </p>
                ) : (
                    props.research.map((record) => (
                        <article
                            key={record.id}
                            className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3.5 text-xs"
                        >
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-semibold text-[color:var(--wf-accent-text)]">{record.id}</span>
                                <Badge label={formatLabel(record.sourceAuthority)} className={statusToneClass("verified")} />
                                <Badge label={`Patch ${record.patchVersion}`} />
                                <Badge label={record.platform} />
                            </div>
                            <h3 className="mt-1.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">{record.topic}</h3>
                            <p className="mt-1 leading-5 text-[color:var(--wf-text)]">{record.summary}</p>
                            <div className="mt-2">
                                <a
                                    href={record.sourceUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex min-h-11 items-center break-all text-xs font-medium text-[color:var(--wf-info)] underline underline-offset-2 hover:text-[color:var(--wf-text-strong)]"
                                >
                                    {record.sourceUrl}
                                </a>
                            </div>
                            <div className="mt-1.5 grid grid-cols-1 gap-1.5 text-[11px] text-[color:var(--wf-text-muted)] sm:grid-cols-2">
                                <div>Section/row: <span className="text-[color:var(--wf-text)]">{record.sectionOrRow}</span></div>
                                <div>Scope: <span className="text-[color:var(--wf-text)]">{record.scope}</span></div>
                                <div>Effective: <span className="font-mono text-[color:var(--wf-text)]">{record.effectiveDate}</span></div>
                                <div>Retrieved: <span className="font-mono text-[color:var(--wf-text)]">{record.retrievalDate}</span></div>
                            </div>
                            <div className="mt-1.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                Fingerprint:{" "}
                                <code className="break-all font-mono text-[color:var(--wf-text)]">{record.inputFingerprint}</code>
                            </div>
                            {record.coveredEntityIds.length > 0 ? (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                    {record.coveredEntityIds.map((entityId) => {
                                        const isFeature = props.featureById.has(entityId);
                                        const isDefect = props.defectById.has(entityId);
                                        if (isFeature || isDefect) {
                                            return (
                                                <button
                                                    key={entityId}
                                                    type="button"
                                                    onClick={() => props.onJumpToRecord(isFeature ? "features" : "defects", entityId)}
                                                    className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 font-mono text-xs text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-surface-strong)]"
                                                >
                                                    {entityId}
                                                </button>
                                            );
                                        }
                                        return <Badge key={entityId} label={entityId} />;
                                    })}
                                </div>
                            ) : null}
                        </article>
                    ))
                )}
            </section>

            <section className="space-y-2.5">
                <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                    Architectural Decision Log ({props.decisions.length})
                </h2>
                {props.decisions.length === 0 ? (
                    <p className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4 text-xs text-[color:var(--wf-text-muted)]">
                        No decisions match the active filters.
                    </p>
                ) : (
                    props.decisions.map((decision) => (
                        <article
                            key={decision.id}
                            className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3.5 text-xs"
                        >
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-semibold text-[color:var(--wf-accent-text)]">{decision.id}</span>
                                <Badge label={formatLabel(decision.status)} className={statusToneClass(decision.status)} />
                                <Badge label={decision.date} />
                                {decision.requiresUserApproval ? (
                                    <Badge label="Requires user approval" className={priorityToneClass("P1")} />
                                ) : null}
                            </div>
                            <h3 className="mt-1.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">{decision.title}</h3>
                            <div className="mt-2 space-y-2">
                                <DetailBlock label="Context" value={decision.context} />
                                <DetailBlock label="Chosen option" value={decision.chosenOption} />
                                <DetailBlock label="Consequences" value={decision.consequences} />
                            </div>
                            {decision.optionsConsidered.length > 0 ? (
                                <div className="mt-2">
                                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                        Options considered
                                    </div>
                                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[color:var(--wf-text)]">
                                        {decision.optionsConsidered.map((option, idx) => (
                                            <li key={`${decision.id}-opt-${idx}`}>{option}</li>
                                        ))}
                                    </ul>
                                </div>
                            ) : null}
                            {decision.relatedIds.length > 0 ? (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                    {decision.relatedIds.map((relatedId) => {
                                        const isFeature = props.featureById.has(relatedId);
                                        const isDefect = props.defectById.has(relatedId);
                                        if (isFeature || isDefect) {
                                            return (
                                                <button
                                                    key={relatedId}
                                                    type="button"
                                                    onClick={() => props.onJumpToRecord(isFeature ? "features" : "defects", relatedId)}
                                                    className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 font-mono text-xs text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-surface-strong)]"
                                                >
                                                    {relatedId}
                                                </button>
                                            );
                                        }
                                        return <Badge key={relatedId} label={relatedId} />;
                                    })}
                                </div>
                            ) : null}
                        </article>
                    ))
                )}
            </section>
            </div>
        </div>
    );
}

function PerformanceAndGatesTab(props: {
    budgets: PerformanceBudgetRecord[];
    gates: ReleaseGateRecord[];
    onResetFilters?: () => void;
}) {
    if (props.budgets.length === 0 && props.gates.length === 0) {
        return (
            <EmptyNotice
                title="No matching performance budgets or release gates"
                detail="Clear active filters to inspect performance baselines and release gate commands."
                onReset={props.onResetFilters}
            />
        );
    }

    return (
        <div className="space-y-4">
            <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                    Performance Budgets ({props.budgets.length})
                </h2>
                {props.budgets.length === 0 ? (
                    <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">No performance budgets match the active filters.</p>
                ) : (
                    <div className="mt-3 overflow-x-auto">
                        <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                            <thead>
                                <tr className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-[11px] uppercase tracking-[0.1em] text-[color:var(--wf-text-dim)]">
                                    <th scope="col" className="px-3 py-2">Budget & Workload</th>
                                    <th scope="col" className="px-3 py-2">Route / Surface</th>
                                    <th scope="col" className="px-3 py-2">Baseline p50 / p95</th>
                                    <th scope="col" className="px-3 py-2">Candidate p50 / p95</th>
                                    <th scope="col" className="px-3 py-2">Ceiling p95</th>
                                    <th scope="col" className="px-3 py-2">Runs</th>
                                    <th scope="col" className="px-3 py-2">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[color:var(--wf-border-subtle)]">
                                {props.budgets.map((budget) => (
                                    <tr key={budget.id} className="hover:bg-[color:var(--wf-hover)]">
                                        <td className="px-3 py-2.5">
                                            <div className="font-mono text-[11px] text-[color:var(--wf-accent-text)]">{budget.id}</div>
                                            <div className="font-semibold text-[color:var(--wf-text-strong)]">{budget.workload}</div>
                                            <div className="text-[11px] text-[color:var(--wf-text-muted)]">{budget.metric}</div>
                                        </td>
                                        <td className="px-3 py-2.5 font-mono text-[11px] text-[color:var(--wf-text)]">
                                            {budget.routeOrSurface}
                                        </td>
                                        <td className="px-3 py-2.5 font-mono tabular-nums text-[color:var(--wf-text)]">
                                            {formatMetric(budget.baselineP50, budget.unit)} / {formatMetric(budget.baselineP95, budget.unit)}
                                        </td>
                                        <td className="px-3 py-2.5 font-mono tabular-nums text-[color:var(--wf-text-strong)]">
                                            {formatMetric(budget.candidateP50, budget.unit)} / {formatMetric(budget.candidateP95, budget.unit)}
                                        </td>
                                        <td className="px-3 py-2.5 font-mono tabular-nums text-[color:var(--wf-warning)]">
                                            {formatMetric(budget.ceilingP95, budget.unit)}
                                        </td>
                                        <td className="px-3 py-2.5 font-mono tabular-nums text-[color:var(--wf-text-muted)]">
                                            {budget.runsRequired}
                                        </td>
                                        <td className="px-3 py-2.5">
                                            <Badge label={formatLabel(budget.status)} className={statusToneClass(budget.status)} />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                    Mandatory Release Gates ({props.gates.length})
                </h2>
                {props.gates.length === 0 ? (
                    <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">No release gates match the active filters.</p>
                ) : (
                    <div className="mt-3 space-y-2">
                        {props.gates.map((gate) => (
                            <article
                                key={gate.id}
                                className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3 text-xs"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-mono font-semibold text-[color:var(--wf-text-strong)]">{gate.id}</span>
                                        <Badge label={gate.milestone} />
                                        <Badge
                                            label={gate.requiredForRelease ? "Mandatory for release" : "Advisory"}
                                            className={gate.requiredForRelease ? priorityToneClass("P0") : undefined}
                                        />
                                        {gate.lastRunSha ? <Badge label={`SHA ${gate.lastRunSha.slice(0, 7)}`} /> : null}
                                    </div>
                                    <Badge label={formatLabel(gate.status)} className={statusToneClass(gate.status)} />
                                </div>
                                <h3 className="mt-1.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">{gate.title}</h3>
                                <code className="mt-1 block break-all rounded-lg bg-[color:var(--wf-surface-input)] px-2.5 py-1.5 font-mono text-[11px] text-[color:var(--wf-text)]">
                                    {gate.command}
                                </code>
                                <p className="mt-1.5 leading-5 text-[color:var(--wf-text-muted)]">{gate.summary}</p>
                            </article>
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
}

function DetailBlock(props: { label: string; value: string }) {
    return (
        <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                {props.label}
            </div>
            <p className="mt-0.5 leading-5 text-[color:var(--wf-text)]">{props.value}</p>
        </div>
    );
}

function TagListBlock(props: { label: string; items: string[] }) {
    return (
        <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                {props.label} ({props.items.length})
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
                {props.items.length === 0 ? (
                    <span className="text-[color:var(--wf-text-muted)]">None</span>
                ) : (
                    props.items.map((item, idx) => (
                        <code
                            key={`${props.label}-${idx}-${item}`}
                            className="break-all rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-1.5 py-0.5 font-mono text-[11px] text-[color:var(--wf-text)]"
                        >
                            {item}
                        </code>
                    ))
                )}
            </div>
        </div>
    );
}

interface DevProvenanceRecord {
    cid: string;
    name: string;
    kind: string;
    category: string;
    classification: string;
    treatment: string;
    assetKey: string;
    origin: string;
    badge?: string;
    spoilerPrereq?: string;
    rationale?: string;
}

interface DevSurfaceRecord {
    surfaceId: string;
    routeSlug: string;
    overlayOrTab: string;
    entryRole: string;
    placementDecision: string;
    sourceFileRef: string;
}

function CatalogMediaOverviewPanel(props: { onOpenImageReview: () => void }) {
    const cls = catalogMediaMeta.byClassification;
    return (
        <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        Same-Origin Catalog Artwork Coverage
                    </h2>
                    <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                        {catalogMediaMeta.totalResolvedPlayerEntries.toLocaleString()} resolved player entries · {catalogMediaMeta.referencedMediaFiles.toLocaleString()} WebP files ({catalogMediaMeta.referencedMediaMB} MiB) · {catalogMediaMeta.totalUnresolvedPlayerEntries} unresolved
                    </p>
                </div>
                <button
                    type="button"
                    onClick={props.onOpenImageReview}
                    className="inline-flex min-h-9 items-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                >
                    Open Image Review →
                </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-2.5 text-xs">
                    <div className="text-[10px] uppercase tracking-wider text-[color:var(--wf-text-dim)]">Dedicated Official Art</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-[color:var(--wf-text-strong)]">{cls.dedicated_official_art.toLocaleString()}</div>
                </div>
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-2.5 text-xs">
                    <div className="text-[10px] uppercase tracking-wider text-[color:var(--wf-text-dim)]">Blueprint / Part Composed</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-[color:var(--wf-text-strong)]">{cls.verified_blueprint_or_part_composition.toLocaleString()}</div>
                </div>
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-2.5 text-xs">
                    <div className="text-[10px] uppercase tracking-wider text-[color:var(--wf-text-dim)]">Documented Shared Art</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-[color:var(--wf-text-strong)]">{cls.documented_shared_game_art.toLocaleString()}</div>
                </div>
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-2.5 text-xs">
                    <div className="text-[10px] uppercase tracking-wider text-[color:var(--wf-text-dim)]">Bundled Static Art</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-[color:var(--wf-text-strong)]">{cls.local_bundled_official_art.toLocaleString()}</div>
                </div>
            </div>
        </section>
    );
}

const CURATED_DEV_REVIEW_SAMPLES: ReadonlyArray<DevProvenanceRecord> = [
    {
        cid: "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint",
        name: "100x Cipher Blueprint",
        kind: "item",
        category: "Recipes",
        classification: "verified_blueprint_or_part_composition",
        treatment: "blueprint_product",
        assetKey: "cipher",
        origin: "wfcd:Cipher.png",
        badge: "100×",
        rationale: "ExportRecipes resultType /Lotus/Types/Restoratives/Cipher with num=100.",
    },
    {
        cid: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoBlueprint",
        name: "Brysko Blueprint",
        kind: "item",
        category: "Blueprints",
        classification: "verified_blueprint_or_part_composition",
        treatment: "blueprint_product",
        assetKey: "brysko",
        origin: "wfcd:Brysko.png",
    },
    {
        cid: "items:/Lotus/Types/Recipes/Weapons/SentEntTonfaBlueprint",
        name: "Dabormu Blueprint",
        kind: "item",
        category: "Blueprints",
        classification: "verified_blueprint_or_part_composition",
        treatment: "blueprint_product",
        assetKey: "dabormu",
        origin: "wfcd:SentEntTonfaWeapon.png",
    },
    {
        cid: "items:/Lotus/Types/Recipes/WarframeRecipes/AshPrimeChassisBlueprint",
        name: "Ash Prime Chassis Blueprint",
        kind: "item",
        category: "Blueprints",
        classification: "verified_blueprint_or_part_composition",
        treatment: "blueprint_part",
        assetKey: "ashprimechassis",
        origin: "wfcd:GenericWarframePrimeChassis.png",
    },
    {
        cid: "items:/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon",
        name: "Adarza Claws",
        kind: "item",
        category: "Melee",
        classification: "documented_shared_game_art",
        treatment: "beast_claws",
        assetKey: "adarza",
        origin: "wfcd:KavatBreedAdarza.png",
        badge: "CLAWS",
    },
    {
        cid: "data:relic/axi/a1",
        name: "Axi A1 Relic",
        kind: "relic_base",
        category: "Relics",
        classification: "documented_shared_game_art",
        treatment: "relic_intact",
        assetKey: "relicaxia",
        origin: "wfcd:RelicAxiA.png",
        badge: "A1",
    },
];

function ImageReviewTab(props: { searchTokens: string[]; onCloseDashboard: () => void }) {
    const [records, setRecords] = useState<ReadonlyArray<DevProvenanceRecord>>(CURATED_DEV_REVIEW_SAMPLES);
    const [surfaces, setSurfaces] = useState<ReadonlyArray<DevSurfaceRecord>>([]);
    const [categoryFilter, setCategoryFilter] = useState("all");
    const [providerFilter, setProviderFilter] = useState("all");
    const [treatmentFilter, setTreatmentFilter] = useState("all");
    const [classificationFilter, setClassificationFilter] = useState("all");
    const [selectedCid, setSelectedCid] = useState<string>(CURATED_DEV_REVIEW_SAMPLES[0].cid);

    useEffect(() => {
        const base = import.meta.env.BASE_URL.endsWith("/") ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
        let cancelled = false;
        void fetch(`${base}__dev/catalog-media-provenance.json`)
            .then(async (r) => (r.ok ? r.json() : null))
            .then((payload: { ledger?: { provenanceRecords?: Record<string, DevProvenanceRecord> }; surfaces?: { surfaces?: DevSurfaceRecord[] } } | null) => {
                if (cancelled || !payload?.ledger?.provenanceRecords) return;
                const list = Object.values(payload.ledger.provenanceRecords);
                if (list.length > 0) setRecords(list);
                if (payload.surfaces?.surfaces) setSurfaces(payload.surfaces.surfaces);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, []);

    const categories = useMemo(() => [...new Set(records.map((r) => r.category))].sort(), [records]);
    const providers = useMemo(() => [...new Set(records.map((r) => r.origin.split(":")[0] || "other"))].sort(), [records]);
    const treatments = useMemo(() => [...new Set(records.map((r) => r.treatment))].sort(), [records]);
    const classifications = useMemo(() => [...new Set(records.map((r) => r.classification))].sort(), [records]);

    const filtered = useMemo(
        () =>
            records.filter((rec) => {
                if (categoryFilter !== "all" && rec.category !== categoryFilter) return false;
                if (providerFilter !== "all" && (rec.origin.split(":")[0] || "other") !== providerFilter) return false;
                if (treatmentFilter !== "all" && rec.treatment !== treatmentFilter) return false;
                if (classificationFilter !== "all" && rec.classification !== classificationFilter) return false;
                return matchesQuery(props.searchTokens, [rec.cid, rec.name, rec.category, rec.origin, rec.treatment, rec.badge, rec.rationale]);
            }),
        [records, categoryFilter, providerFilter, treatmentFilter, classificationFilter, props.searchTokens],
    );

    const selected = useMemo(
        () => filtered.find((r) => r.cid === selectedCid) ?? filtered[0] ?? null,
        [filtered, selectedCid],
    );

    const jumpToEntryScreen = useCallback(
        (rec: DevProvenanceRecord) => {
            const barePath = rec.cid.includes(":") ? rec.cid.slice(rec.cid.indexOf(":") + 1) : rec.cid;
            if (rec.kind === "mod") {
                window.location.hash = `#search-detail?kind=mod&id=${encodeURIComponent(barePath)}`;
            } else if (rec.kind === "arcane") {
                window.location.hash = `#search-detail?kind=arcane&id=${encodeURIComponent(barePath)}`;
            } else if (barePath.startsWith("/Lotus/")) {
                window.location.hash = `#search-detail?kind=item&id=${encodeURIComponent(barePath)}`;
            } else {
                window.location.hash = `#/codex?q=${encodeURIComponent(rec.name)}`;
            }
            props.onCloseDashboard();
        },
        [props],
    );

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <select
                    aria-label="Filter image review by category"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 text-xs text-[color:var(--wf-text)]"
                >
                    <option value="all">All Categories ({categories.length})</option>
                    {categories.map((c) => (
                        <option key={c} value={c}>{c}</option>
                    ))}
                </select>
                <select
                    aria-label="Filter image review by provider"
                    value={providerFilter}
                    onChange={(e) => setProviderFilter(e.target.value)}
                    className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 text-xs text-[color:var(--wf-text)]"
                >
                    <option value="all">All Providers ({providers.length})</option>
                    {providers.map((p) => (
                        <option key={p} value={p}>{p}</option>
                    ))}
                </select>
                <select
                    aria-label="Filter image review by treatment"
                    value={treatmentFilter}
                    onChange={(e) => setTreatmentFilter(e.target.value)}
                    className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 text-xs text-[color:var(--wf-text)]"
                >
                    <option value="all">All Treatments ({treatments.length})</option>
                    {treatments.map((t) => (
                        <option key={t} value={t}>{t}</option>
                    ))}
                </select>
                <select
                    aria-label="Filter image review by artwork classification"
                    value={classificationFilter}
                    onChange={(e) => setClassificationFilter(e.target.value)}
                    className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 text-xs text-[color:var(--wf-text)]"
                >
                    <option value="all">All Classifications ({classifications.length})</option>
                    {classifications.map((c) => (
                        <option key={c} value={c}>{formatLabel(c)}</option>
                    ))}
                </select>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
                <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                    <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                        Matching Entries ({filtered.length.toLocaleString()}, showing first 120)
                    </div>
                    <div className="mt-3 grid max-h-[480px] grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                        {filtered.slice(0, 120).map((rec) => (
                            <button
                                key={rec.cid}
                                type="button"
                                onClick={() => setSelectedCid(rec.cid)}
                                className={joinClasses(
                                    "flex items-center gap-2.5 rounded-xl border p-2 text-left text-xs transition-colors",
                                    selected?.cid === rec.cid
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] hover:bg-[color:var(--wf-hover)]",
                                )}
                            >
                                <CatalogThumb catalogId={rec.cid} name={rec.name} size="md" />
                                <div className="min-w-0 flex-1">
                                    <div className="truncate font-semibold text-[color:var(--wf-text-strong)]">{rec.name}</div>
                                    <div className="truncate font-mono text-[10px] text-[color:var(--wf-text-muted)]">{rec.treatment} · {rec.origin}</div>
                                </div>
                            </button>
                        ))}
                    </div>
                </section>

                <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4 text-xs">
                    {selected ? (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{selected.name}</h3>
                                <button
                                    type="button"
                                    onClick={() => jumpToEntryScreen(selected)}
                                    className="rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)]"
                                >
                                    Jump to Screen →
                                </button>
                            </div>
                            <CatalogHeroArt catalogId={selected.cid} name={selected.name} />
                            <div className="grid grid-cols-2 gap-2">
                                <div className="flex items-center justify-center rounded-xl border border-slate-700 bg-slate-950 p-3">
                                    <CatalogThumb catalogId={selected.cid} name={selected.name} size="lg" />
                                </div>
                                <div className="flex items-center justify-center rounded-xl border border-slate-300 bg-slate-100 p-3">
                                    <CatalogThumb catalogId={selected.cid} name={selected.name} size="lg" />
                                </div>
                            </div>
                            <div className="space-y-1 font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                                <div className="break-all"><strong className="text-[color:var(--wf-text)]">ID:</strong> {selected.cid}</div>
                                <div className="break-all"><strong className="text-[color:var(--wf-text)]">Origin:</strong> {selected.origin}</div>
                                <div><strong className="text-[color:var(--wf-text)]">Asset Key:</strong> {selected.assetKey}</div>
                                <div><strong className="text-[color:var(--wf-text)]">Treatment:</strong> {selected.treatment}</div>
                                <div><strong className="text-[color:var(--wf-text)]">Class:</strong> {selected.classification}</div>
                                {selected.badge ? <div><strong className="text-[color:var(--wf-text)]">Badge:</strong> {selected.badge}</div> : null}
                                {selected.spoilerPrereq ? <div><strong className="text-[color:var(--wf-text)]">Spoiler Gate:</strong> {selected.spoilerPrereq}</div> : null}
                                {selected.rationale ? <div className="font-sans text-[color:var(--wf-text)]">{selected.rationale}</div> : null}
                            </div>
                        </div>
                    ) : (
                        <p className="text-[color:var(--wf-text-muted)]">Select an entry to inspect resolved layers.</p>
                    )}
                </section>
            </div>

            {surfaces.length > 0 ? (
                <section className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4 text-xs">
                    <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        Display Surface & Renderer Inventory ({surfaces.length})
                    </h3>
                    <div className="mt-2 grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto md:grid-cols-2">
                        {surfaces.map((s) => (
                            <div key={s.surfaceId} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-2.5 py-1.5">
                                <div className="font-mono text-[10px] text-[color:var(--wf-accent-text)]">{s.surfaceId} · {s.routeSlug}</div>
                                <div className="font-semibold text-[color:var(--wf-text-strong)]">{s.overlayOrTab}</div>
                                <div className="font-mono text-[10px] text-[color:var(--wf-text-muted)]">{s.sourceFileRef}</div>
                            </div>
                        ))}
                    </div>
                </section>
            ) : null}
        </div>
    );
}

export default DevProductDashboard;
