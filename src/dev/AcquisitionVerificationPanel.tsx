import { useCallback, useId, useMemo, useState } from "react";
import {
    ACQUISITION_QUEUE_STATES,
    ACQUISITION_VERIFICATION_DEV_SUMMARY,
    ONLINE_VERIFICATION_PROVIDERS,
    type AcquisitionCategoryMetrics,
    type AcquisitionProviderMetrics,
    type AcquisitionQueueKind,
    type AcquisitionQueueState,
    type AcquisitionScopeMetrics,
    type AcquisitionSourceFamilyMetrics,
    type AcquisitionVerificationDevSummary,
    type AcquisitionVerificationQueueItem,
    type OnlineProviderCheckTotals,
    type OnlineSourceCheckStatus,
    type OnlineVerificationProviderId,
    type QueueSourceCheckDetail,
    type QueueSourceCheckValue,
    type ReauditDenominatorsSummary,
    type ReauditStageCountersSummary,
    type SupportingEvidenceLink,
    type SupportingLinkEntry,
    type ThreeSourceCheckMap,
} from "./acquisitionVerificationModel";

export type {
    AcquisitionCategoryMetrics,
    AcquisitionProviderMetrics,
    AcquisitionQueueKind,
    AcquisitionQueueState,
    AcquisitionScopeMetrics,
    AcquisitionSourceFamilyMetrics,
    AcquisitionVerificationDevSummary,
    AcquisitionVerificationQueueItem,
    OnlineProviderCheckTotals,
    OnlineSourceCheckStatus,
    OnlineVerificationProviderId,
    QueueSourceCheckDetail,
    QueueSourceCheckValue,
    ReauditDenominatorsSummary,
    ReauditStageCountersSummary,
    SupportingEvidenceLink,
    SupportingLinkEntry,
    ThreeSourceCheckMap,
};

type ActiveQueueTab = AcquisitionQueueKind | "all";
type BreakdownTabId = "category" | "sourceFamily" | "provider";
type MissingCheckFilter =
    | "all"
    | "any_missing"
    | "missing_de"
    | "missing_wiki"
    | "missing_fandom"
    | "contradiction"
    | "all_three_complete";

interface TaggedQueueItem {
    queueKind: AcquisitionQueueKind;
    item: AcquisitionVerificationQueueItem;
}

const PAGE_STEP = 100;

const QUEUE_TABS: ReadonlyArray<{ id: ActiveQueueTab; label: string; shortLabel: string }> = [
    { id: "perItemQueue", label: "Per-Item Queue", shortLabel: "Items" },
    { id: "perSourceQueue", label: "Per-Source Queue", shortLabel: "Sources" },
    { id: "perRouteQueue", label: "Per-Route Queue", shortLabel: "Routes" },
    { id: "disagreementsQueue", label: "Disagreements & Conflicts", shortLabel: "Conflicts" },
    { id: "all", label: "All Queues Combined", shortLabel: "All" },
];

const QUEUE_KIND_LABELS: Record<AcquisitionQueueKind, string> = {
    perItemQueue: "Item",
    perSourceQueue: "Source",
    perRouteQueue: "Route",
    disagreementsQueue: "Conflict",
};

const PROVIDER_SHORT_LABELS: Record<string, string> = {
    de_official: "DE Official",
    de_patch_notes: "Update notes",
    warframe_wiki: "Warframe Wiki",
    fandom_wiki: "Fandom archive",
    public_export: "Public Export",
    wfcd: "WFCD Feed",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
    return parts.filter(Boolean).join(" ");
}

function formatSlug(value: string): string {
    return value.replace(/_/g, " ");
}

function formatPct(part: number, total: number): string {
    if (total <= 0) return "0.0%";
    return `${((part / total) * 100).toFixed(1)}%`;
}

function normalizeCheck(value: QueueSourceCheckValue): QueueSourceCheckDetail {
    if (typeof value === "string") {
        return { status: value };
    }
    return value;
}

function normalizeSupportingLink(entry: SupportingLinkEntry): SupportingEvidenceLink {
    if (typeof entry === "string") {
        let provider: string = "other";
        let label = entry;
        if (entry.includes("warframe.com/droptables") || entry.includes("digitaloceanspaces.com")) {
            provider = "de_official";
            label = "DE drop table";
        } else if (entry.includes("warframe.com") && entry.includes("patch-notes")) {
            provider = "de_patch_notes";
            label = "Update notes";
        } else if (entry.includes("wiki.warframe.com")) {
            provider = "warframe_wiki";
            label = "Warframe Wiki";
        } else if (entry.includes("warframe.fandom.com")) {
            provider = "fandom_wiki";
            label = "Fandom archive";
        }
        return { provider, label, url: entry, locator: null };
    }
    return entry;
}

function isMissingOrBlockedStatus(status: OnlineSourceCheckStatus): boolean {
    return status === "missing" || status === "failed_or_blocked";
}

function queueStateToneClass(state: AcquisitionQueueState): string {
    switch (state) {
        case "released":
        case "tested":
        case "independently_reviewed":
            return "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]";
        case "corrected":
        case "pass_a_researched":
            return "border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]";
        case "active":
        case "pending":
            return "border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]";
        case "blocked":
        case "disputed":
            return "border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]";
    }
}

function checkStatusToneClass(status: OnlineSourceCheckStatus): string {
    switch (status) {
        case "supports":
            return "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]";
        case "historical_only":
        case "researched_absence":
        case "outside_scope":
            return "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]";
        case "contradicts":
            return "border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]";
        case "failed_or_blocked":
        case "missing":
            return "border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]";
    }
}

function PillBadge(props: { label: string; className?: string; title?: string }) {
    return (
        <span
            title={props.title}
            className={joinClasses(
                "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4",
                props.className ??
                    "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
            )}
        >
            {props.label}
        </span>
    );
}

function matchesMissingCheckFilter(checks: ThreeSourceCheckMap, filter: MissingCheckFilter): boolean {
    if (filter === "all") return true;
    const de = normalizeCheck(checks.de).status;
    const wiki = normalizeCheck(checks.wiki).status;
    const fandom = normalizeCheck(checks.fandom).status;

    switch (filter) {
        case "any_missing":
            return isMissingOrBlockedStatus(de) || isMissingOrBlockedStatus(wiki) || isMissingOrBlockedStatus(fandom);
        case "missing_de":
            return isMissingOrBlockedStatus(de);
        case "missing_wiki":
            return isMissingOrBlockedStatus(wiki);
        case "missing_fandom":
            return isMissingOrBlockedStatus(fandom);
        case "contradiction":
            return de === "contradicts" || wiki === "contradicts" || fandom === "contradicts";
        case "all_three_complete":
            return !isMissingOrBlockedStatus(de) && !isMissingOrBlockedStatus(wiki) && !isMissingOrBlockedStatus(fandom);
    }
}

function matchesProviderFilter(item: AcquisitionVerificationQueueItem, providerFilter: string): boolean {
    if (providerFilter === "all") return true;
    if (item.provider === providerFilter) return true;
    if (item.competingValues && Object.prototype.hasOwnProperty.call(item.competingValues, providerFilter)) {
        return true;
    }

    const de = normalizeCheck(item.threeSourceChecks.de).status;
    const wiki = normalizeCheck(item.threeSourceChecks.wiki).status;
    const fandom = normalizeCheck(item.threeSourceChecks.fandom).status;

    if (providerFilter === "de_official" && (de === "contradicts" || isMissingOrBlockedStatus(de))) return true;
    if (providerFilter === "warframe_wiki" && (wiki === "contradicts" || isMissingOrBlockedStatus(wiki))) return true;
    if (providerFilter === "fandom_wiki" && (fandom === "contradicts" || isMissingOrBlockedStatus(fandom))) return true;

    if (!item.provider) {
        return item.supportingLinks.some((entry) => normalizeSupportingLink(entry).provider === providerFilter);
    }
    return false;
}

function matchesSearchTokens(tokens: string[], item: AcquisitionVerificationQueueItem, queueKind: AcquisitionQueueKind): boolean {
    if (tokens.length === 0) return true;
    const de = normalizeCheck(item.threeSourceChecks.de);
    const wiki = normalizeCheck(item.threeSourceChecks.wiki);
    const fandom = normalizeCheck(item.threeSourceChecks.fandom);
    const linkParts: string[] = [];
    for (const rawLink of item.supportingLinks) {
        const link = normalizeSupportingLink(rawLink);
        linkParts.push(link.label, link.url, link.provider ?? "", link.locator ?? "");
    }
    const competingParts = item.competingValues
        ? Object.entries(item.competingValues).flatMap(([k, v]) => [k, v])
        : [];

    const haystack = [
        queueKind,
        QUEUE_KIND_LABELS[queueKind],
        item.id,
        item.name,
        item.category,
        item.sourceFamily ?? "",
        item.provider ?? "",
        item.state,
        item.owner,
        item.revision,
        item.failedField ?? "",
        item.reason ?? "",
        item.nextAction,
        item.failingCase ?? "",
        item.acceptedResolution ?? "",
        de.status,
        de.locator ?? "",
        wiki.status,
        wiki.locator ?? "",
        fandom.status,
        fandom.locator ?? "",
        ...item.unresolvedClaims,
        ...linkParts,
        ...competingParts,
    ]
        .join(" ")
        .toLowerCase();

    return tokens.every((token) => haystack.includes(token));
}

export interface AcquisitionVerificationPanelProps {
    summary?: AcquisitionVerificationDevSummary;
    parentSearchTokens?: string[];
    onCloseDashboard?: () => void;
}

const EMPTY_PARENT_TOKENS: string[] = [];

export function AcquisitionVerificationPanel(props: AcquisitionVerificationPanelProps) {
    const summary = props.summary ?? ACQUISITION_VERIFICATION_DEV_SUMMARY;
    const parentTokens = props.parentSearchTokens ?? EMPTY_PARENT_TOKENS;

    const searchInputId = useId();
    const categorySelectId = useId();
    const missingCheckSelectId = useId();
    const providerSelectId = useId();
    const stateSelectId = useId();
    const failedFieldSelectId = useId();
    const reasonSelectId = useId();

    const [localSearch, setLocalSearch] = useState("");
    const [categoryFilter, setCategoryFilter] = useState("all");
    const [missingCheckFilter, setMissingCheckFilter] = useState<MissingCheckFilter>("all");
    const [providerFilter, setProviderFilter] = useState("all");
    const [stateFilter, setStateFilter] = useState<"all" | AcquisitionQueueState>("all");
    const [failedFieldFilter, setFailedFieldFilter] = useState("all");
    const [reasonFilter, setReasonFilter] = useState("all");
    const [activeQueueTab, setActiveQueueTab] = useState<ActiveQueueTab>("perItemQueue");
    const [breakdownTab, setBreakdownTab] = useState<BreakdownTabId>("category");
    const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_STEP);

    const allQueueEntries = useMemo<TaggedQueueItem[]>(() => {
        const out: TaggedQueueItem[] = [];
        for (const item of summary.perItemQueue) out.push({ queueKind: "perItemQueue", item });
        for (const item of summary.perSourceQueue) out.push({ queueKind: "perSourceQueue", item });
        for (const item of summary.perRouteQueue) out.push({ queueKind: "perRouteQueue", item });
        for (const item of summary.disagreementsQueue) out.push({ queueKind: "disagreementsQueue", item });
        return out;
    }, [summary]);

    const combinedSearchTokens = useMemo(() => {
        const localTokens = localSearch
            .trim()
            .toLowerCase()
            .split(/\s+/)
            .filter((token) => token.length > 0);
        return [...parentTokens, ...localTokens];
    }, [localSearch, parentTokens]);

    const categoryOptions = useMemo(() => {
        const set = new Set<string>();
        for (const row of summary.byCategory) set.add(row.category);
        for (const { item } of allQueueEntries) {
            if (item.category) set.add(item.category);
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [summary.byCategory, allQueueEntries]);

    const providerOptions = useMemo(() => {
        const set = new Set<string>(ONLINE_VERIFICATION_PROVIDERS);
        for (const row of summary.byProvider) set.add(row.provider);
        for (const { item } of allQueueEntries) {
            if (item.provider) set.add(item.provider);
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [summary.byProvider, allQueueEntries]);

    const failedFieldOptions = useMemo(() => {
        const set = new Set<string>();
        for (const { item } of allQueueEntries) {
            if (item.failedField) set.add(item.failedField);
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [allQueueEntries]);

    const reasonOptions = useMemo(() => {
        const set = new Set<string>();
        for (const { item } of allQueueEntries) {
            if (item.reason) set.add(item.reason);
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [allQueueEntries]);

    const stateCounts = useMemo(() => {
        const counts: Record<AcquisitionQueueState, number> = {
            pending: 0,
            active: 0,
            blocked: 0,
            disputed: 0,
            corrected: 0,
            pass_a_researched: 0,
            independently_reviewed: 0,
            tested: 0,
            released: 0,
        };
        for (const { item } of allQueueEntries) {
            counts[item.state] = (counts[item.state] ?? 0) + 1;
        }
        return counts;
    }, [allQueueEntries]);

    const matchesFacetFilters = useCallback(
        (entry: TaggedQueueItem): boolean => {
            const { item, queueKind } = entry;
            if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
            if (!matchesMissingCheckFilter(item.threeSourceChecks, missingCheckFilter)) return false;
            if (!matchesProviderFilter(item, providerFilter)) return false;
            if (stateFilter !== "all" && item.state !== stateFilter) return false;

            if (failedFieldFilter === "any_failed") {
                if (!item.failedField) return false;
            } else if (failedFieldFilter === "none") {
                if (item.failedField !== null) return false;
            } else if (failedFieldFilter !== "all" && item.failedField !== failedFieldFilter) {
                return false;
            }

            if (reasonFilter === "none") {
                if (item.reason !== null) return false;
            } else if (reasonFilter !== "all" && item.reason !== reasonFilter) {
                return false;
            }

            return matchesSearchTokens(combinedSearchTokens, item, queueKind);
        },
        [
            categoryFilter,
            missingCheckFilter,
            providerFilter,
            stateFilter,
            failedFieldFilter,
            reasonFilter,
            combinedSearchTokens,
        ],
    );

    const filteredByQueue = useMemo(() => {
        const buckets: Record<AcquisitionQueueKind, TaggedQueueItem[]> = {
            perItemQueue: [],
            perSourceQueue: [],
            perRouteQueue: [],
            disagreementsQueue: [],
        };
        const all: TaggedQueueItem[] = [];
        for (const entry of allQueueEntries) {
            if (!matchesFacetFilters(entry)) continue;
            buckets[entry.queueKind].push(entry);
            all.push(entry);
        }
        return { ...buckets, all };
    }, [allQueueEntries, matchesFacetFilters]);

    const totalByQueue: Record<ActiveQueueTab, number> = {
        perItemQueue: summary.perItemQueue.length,
        perSourceQueue: summary.perSourceQueue.length,
        perRouteQueue: summary.perRouteQueue.length,
        disagreementsQueue: summary.disagreementsQueue.length,
        all: allQueueEntries.length,
    };

    const activeQueueItems = filteredByQueue[activeQueueTab];
    const visibleQueueItems = useMemo(
        () => activeQueueItems.slice(0, visibleLimit),
        [activeQueueItems, visibleLimit],
    );

    const hasPanelFilters =
        localSearch.trim().length > 0 ||
        categoryFilter !== "all" ||
        missingCheckFilter !== "all" ||
        providerFilter !== "all" ||
        stateFilter !== "all" ||
        failedFieldFilter !== "all" ||
        reasonFilter !== "all";

    const resetPanelFilters = useCallback(() => {
        setLocalSearch("");
        setCategoryFilter("all");
        setMissingCheckFilter("all");
        setProviderFilter("all");
        setStateFilter("all");
        setFailedFieldFilter("all");
        setReasonFilter("all");
        setVisibleLimit(PAGE_STEP);
    }, []);

    const jumpToAppItem = useCallback(
        (id: string) => {
            if (!id.startsWith("/Lotus/")) return;
            window.location.hash = `#search-detail?kind=item&id=${encodeURIComponent(id)}`;
            props.onCloseDashboard?.();
        },
        [props],
    );

    const ov = summary.overall;

    return (
        <div id="dev-acquisition-verification-panel" className="space-y-4">
            {/* Section 1: Overall Verification Scorecard */}
            <section
                aria-label="Acquisition verification overall metrics"
                className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4"
            >
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                Catalog Acquisition Verification Ledger
                            </h2>
                            <PillBadge label={`Schema v${summary.schemaVersion}`} />
                            <PillBadge
                                label={`Stage: ${formatSlug(summary.generatorStage)}`}
                                className={
                                    summary.generatorStage === "phase6_verified"
                                        ? "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                        : "border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]"
                                }
                            />
                            <PillBadge label={`Base ${summary.baselineRevision.slice(0, 8)}`} />
                            <PillBadge label={`DE Tables ${summary.deDropTablesPublishedDate}`} />
                            <PillBadge label={`SHA ${summary.deDropTablesSha256.slice(0, 8)}`} />
                        </div>
                        <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                            Dev-only reconciliation summary (<code className="font-mono text-[11px] text-[color:var(--wf-text)]">acquisitionVerificationSummary.dev.json</code>) · Corpus synced{" "}
                            <span className="font-mono text-[11px] text-[color:var(--wf-text)]">{summary.corpusUpdatedAtUtc}</span> ·{" "}
                            <span className="font-semibold text-[color:var(--wf-text-strong)]">0 bytes in production dist/</span>
                        </p>
                    </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--wf-text-dim)]">
                            Canonical Scope
                        </div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                            {ov.canonicalEntriesTotal.toLocaleString()}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                            {ov.acquisitionBearingTotal.toLocaleString()} acquisition-bearing ({formatPct(ov.acquisitionBearingTotal, ov.canonicalEntriesTotal)})
                        </div>
                    </div>

                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--wf-text-dim)]">
                            All Methods Verified
                        </div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[color:var(--wf-success)]">
                            {ov.itemsWithAllMethodsVerified.toLocaleString()} / {ov.acquisitionBearingTotal.toLocaleString()}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                            {formatPct(ov.itemsWithAllMethodsVerified, ov.acquisitionBearingTotal)} complete · {ov.explicitNonCurrentTotal.toLocaleString()} explicit non-current
                        </div>
                    </div>

                    <div className="rounded-xl border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--wf-text-dim)]">
                                &ge;1 Method Recorded
                            </span>
                            <PillBadge
                                label="Diagnostic only"
                                className="border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                title="One confirmed source proves a route exists; it never certifies route completeness."
                            />
                        </div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[color:var(--wf-accent-text)]">
                            {ov.itemsWithAtLeastOneMethod.toLocaleString()} / {ov.acquisitionBearingTotal.toLocaleString()}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                            {formatPct(ov.itemsWithAtLeastOneMethod, ov.acquisitionBearingTotal)} diagnostic-only coverage (not release proof)
                        </div>
                    </div>

                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--wf-text-dim)]">
                            Blockers &amp; Quarantine
                        </div>
                        <div
                            className={joinClasses(
                                "mt-1 font-mono text-lg font-semibold tabular-nums",
                                ov.unknownMechanismsCount > 0 ||
                                    ov.unresolvedConflictsCount > 0 ||
                                    ov.quarantinedUnreviewedCount > 0
                                    ? "text-[color:var(--wf-danger)]"
                                    : "text-[color:var(--wf-success)]",
                            )}
                        >
                            {ov.unknownMechanismsCount.toLocaleString()} unk · {ov.unresolvedConflictsCount.toLocaleString()} conf
                        </div>
                        <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                            {ov.quarantinedUnreviewedCount.toLocaleString()} quarantined unreviewed (target: 0 / 0 / 0)
                        </div>
                    </div>

                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--wf-text-dim)]">
                            Source Slots &amp; Structural UI
                        </div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                            {ov.sourceSlotsReconciled.toLocaleString()} / {ov.sourceSlotsTotal.toLocaleString()}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                            {formatPct(ov.sourceSlotsReconciled, ov.sourceSlotsTotal)} slots · Structural{" "}
                            {(ov.structuralUiChecksPassed ?? ov.uiCasesPassed).toLocaleString()}/{ov.uiCasesExpected.toLocaleString()} (programmatic only)
                        </div>
                    </div>
                </div>

                {summary.priorAuditInvalidatedNote ? (
                    <div
                        role="note"
                        className="mt-3 rounded-xl border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-3.5 py-2 text-xs text-[color:var(--wf-text)]"
                    >
                        <strong className="text-[color:var(--wf-warning)]">Prior Audit Invalidated:</strong>{" "}
                        {summary.priorAuditInvalidatedNote}
                    </div>
                ) : null}
            </section>

            {/* Section 1B: Separated Verification Stages (never conflates structural, Pass A, Pass B, browser, or visual stages) */}
            {summary.reauditStageCounters ? (
                <section
                    aria-label="Separated verification stages"
                    className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                Separated Verification Stages
                            </h2>
                            <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                                Distinct non-conflated counters across automated structural validation, Pass A factual research, Pass B independent challenge, rendered browser evidence, and visual inspection
                            </p>
                        </div>
                        <PillBadge
                            label="Zero Self-Certification"
                            className="border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]"
                        />
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                            <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--wf-text-dim)]">
                                1. Automated Structural Validation
                            </div>
                            <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                {summary.reauditStageCounters.parsed.toLocaleString()} / {summary.reauditStageCounters.collected.toLocaleString()}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                Collected &amp; schema-parsed · Structural UI {(ov.structuralUiChecksPassed ?? ov.uiCasesPassed).toLocaleString()}/{ov.uiCasesExpected.toLocaleString()}
                            </div>
                        </div>

                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                            <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--wf-text-dim)]">
                                2. Factual Verification (Pass A)
                            </div>
                            <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[color:var(--wf-info)]">
                                {summary.reauditStageCounters.claimSubstantiated.toLocaleString()} substantiated
                            </div>
                            <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                Exact identity matched: {summary.reauditStageCounters.exactIdentityMatched.toLocaleString()}
                            </div>
                        </div>

                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                            <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--wf-text-dim)]">
                                3. Independent Review (Pass B)
                            </div>
                            <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[color:var(--wf-success)]">
                                {summary.reauditStageCounters.independentlyChecked.toLocaleString()} confirmed
                            </div>
                            <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                <span
                                    className={
                                        summary.reauditStageCounters.disputed > 0
                                            ? "font-semibold text-[color:var(--wf-danger)]"
                                            : "text-[color:var(--wf-success)]"
                                    }
                                >
                                    {summary.reauditStageCounters.disputed.toLocaleString()} disputed
                                </span>{" "}
                                · {summary.reauditStageCounters.fixed.toLocaleString()} fixed vs baseline
                            </div>
                        </div>

                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                            <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--wf-text-dim)]">
                                4. Rendered Browser Testing
                            </div>
                            <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                {summary.reauditStageCounters.rendered.toLocaleString()} rendered
                            </div>
                            <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                Real browser DOM receipts (separate from programmatic UI checks)
                            </div>
                        </div>

                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                            <div className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[color:var(--wf-text-dim)]">
                                5. Reviewed Visual Inspection
                            </div>
                            <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                {summary.reauditStageCounters.visuallyInspected.toLocaleString()} inspected
                            </div>
                            <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                Released collectibles: {summary.reauditStageCounters.released.toLocaleString()}
                            </div>
                        </div>
                    </div>

                    {summary.reauditDenominators ? (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                            <PillBadge label={`Raw records: ${summary.reauditDenominators.rawRecords.toLocaleString()}`} />
                            <PillBadge label={`Aliases: ${summary.reauditDenominators.aliases.toLocaleString()}`} />
                            <PillBadge label={`Canonical entities: ${summary.reauditDenominators.canonicalEntities.toLocaleString()}`} />
                            <PillBadge label={`Released collectibles: ${summary.reauditDenominators.releasedCollectibles.toLocaleString()}`} />
                            <PillBadge label={`Unreleased excluded: ${summary.reauditDenominators.unreleasedExcluded.toLocaleString()}`} />
                            <PillBadge label={`Internal excluded: ${summary.reauditDenominators.internalExcluded.toLocaleString()}`} />
                            <PillBadge label={`Methods: ${summary.reauditDenominators.methods.toLocaleString()}`} />
                            <PillBadge label={`Claims: ${summary.reauditDenominators.claims.toLocaleString()}`} />
                        </div>
                    ) : null}
                </section>
            ) : null}

            {/* Section 2: Mandatory Three-Source Online Verification Totals */}
            <section
                aria-label="Three-source online verification totals"
                className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4"
            >
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Mandatory Three-Source Online Verification Totals
                        </h2>
                        <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                            Separate auditable check counts across Digital Extremes Drop Tables, Official Warframe Wiki, and Warframe Fandom Archive
                        </p>
                    </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
                    {ONLINE_VERIFICATION_PROVIDERS.map((providerId) => {
                        const stats = summary.threeSourceTotals[providerId];
                        const isFiltered = providerFilter === providerId;
                        const missingKey: MissingCheckFilter =
                            providerId === "de_official"
                                ? "missing_de"
                                : providerId === "warframe_wiki"
                                    ? "missing_wiki"
                                    : "missing_fandom";
                        return (
                            <article
                                key={providerId}
                                className={joinClasses(
                                    "rounded-xl border p-3.5 text-xs transition-colors",
                                    isFiltered
                                        ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]/40"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                                )}
                            >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="font-mono text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                            {providerId}
                                        </div>
                                        <h3 className="mt-0.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                            {stats.label}
                                        </h3>
                                    </div>
                                    <PillBadge
                                        label={stats.failedOrBlocked > 0 ? `${stats.failedOrBlocked} failed` : "0 failed"}
                                        className={
                                            stats.failedOrBlocked > 0
                                                ? "border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                                                : "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                        }
                                    />
                                </div>

                                <div className="mt-1.5 font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                                    <div>Rev: {stats.revisionOrDate}</div>
                                    <div>UTC: {stats.retrievedAtUtc}</div>
                                </div>

                                <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-5 lg:grid-cols-3">
                                    <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)]">Positive</div>
                                        <div className="font-mono text-xs font-semibold tabular-nums text-[color:var(--wf-success)]">
                                            {stats.positiveMatches.toLocaleString()}
                                        </div>
                                    </div>
                                    <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)]">Absences</div>
                                        <div className="font-mono text-xs font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                            {stats.researchedAbsences.toLocaleString()}
                                        </div>
                                    </div>
                                    <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)]">Historical</div>
                                        <div className="font-mono text-xs font-semibold tabular-nums text-[color:var(--wf-info)]">
                                            {stats.historicalOnly.toLocaleString()}
                                        </div>
                                    </div>
                                    <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)]">Out of Scope</div>
                                        <div className="font-mono text-xs font-semibold tabular-nums text-[color:var(--wf-text-muted)]">
                                            {stats.outsideScope.toLocaleString()}
                                        </div>
                                    </div>
                                    <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1.5">
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)]">Failed/Blocked</div>
                                        <div
                                            className={joinClasses(
                                                "font-mono text-xs font-semibold tabular-nums",
                                                stats.failedOrBlocked > 0
                                                    ? "text-[color:var(--wf-danger)]"
                                                    : "text-[color:var(--wf-success)]",
                                            )}
                                        >
                                            {stats.failedOrBlocked.toLocaleString()}
                                        </div>
                                    </div>
                                </div>

                                <div className="mt-2.5 flex flex-wrap gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setProviderFilter((prev) => (prev === providerId ? "all" : providerId));
                                            setVisibleLimit(PAGE_STEP);
                                        }}
                                        className="inline-flex min-h-9 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                    >
                                        {isFiltered ? "Clear provider filter" : "Filter queues by provider"}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setMissingCheckFilter((prev) => (prev === missingKey ? "all" : missingKey));
                                            setVisibleLimit(PAGE_STEP);
                                        }}
                                        className="inline-flex min-h-9 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 text-[11px] font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                    >
                                        {missingCheckFilter === missingKey ? "Clear missing filter" : "Show missing checks"}
                                    </button>
                                </div>
                            </article>
                        );
                    })}
                </div>
            </section>

            {/* Section 3: Breakdown Matrix by Category / Source Family / Provider */}
            <section
                aria-label="Coverage breakdown by category, source family, and provider"
                className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4"
            >
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Dimensional Reconciliation Breakdown
                        </h2>
                        <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                            Exact counts before percentages across categories, Section 7 source families, and source providers
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {(
                            [
                                { id: "category", label: `By Category (${summary.byCategory.length})` },
                                { id: "sourceFamily", label: `By Source Family (${summary.bySourceFamily.length})` },
                                { id: "provider", label: `By Provider (${summary.byProvider.length})` },
                            ] as const
                        ).map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                aria-pressed={breakdownTab === tab.id}
                                onClick={() => setBreakdownTab(tab.id)}
                                className={joinClasses(
                                    "inline-flex min-h-9 items-center rounded-xl border px-3 text-xs font-semibold transition-colors",
                                    breakdownTab === tab.id
                                        ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                                )}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="mt-3 overflow-x-auto rounded-xl border border-[color:var(--wf-border-subtle)]">
                    <table className="min-w-full divide-y divide-[color:var(--wf-border-subtle)] text-left text-xs">
                        <thead className="bg-[color:var(--wf-surface-soft)] text-[11px] uppercase tracking-wider text-[color:var(--wf-text-dim)]">
                            <tr>
                                <th className="px-3 py-2 font-semibold">
                                    {breakdownTab === "category"
                                        ? "Category"
                                        : breakdownTab === "sourceFamily"
                                            ? "Source Family"
                                            : "Provider"}
                                </th>
                                <th className="px-2.5 py-2 text-right font-semibold">Canonical</th>
                                <th className="px-2.5 py-2 text-right font-semibold">Acq-Bearing</th>
                                <th
                                    className="px-2.5 py-2 text-right font-semibold text-[color:var(--wf-warning)]"
                                    title="Diagnostic only — having at least one method does not prove completeness"
                                >
                                    &ge;1 Method (Diag.)
                                </th>
                                <th className="px-2.5 py-2 text-right font-semibold">All Verified</th>
                                <th className="px-2.5 py-2 text-right font-semibold">Non-Current</th>
                                <th className="px-2.5 py-2 text-right font-semibold">Unknown</th>
                                <th className="px-2.5 py-2 text-right font-semibold">Conflicts</th>
                                <th className="px-2.5 py-2 text-right font-semibold">Quarantined</th>
                                <th className="px-2.5 py-2 text-right font-semibold">Slots Reconciled</th>
                                <th className="px-2.5 py-2 text-right font-semibold">UI Cases</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] font-mono">
                            {breakdownTab === "category" &&
                                summary.byCategory.map((row) => {
                                    const active = categoryFilter === row.category;
                                    return (
                                        <tr
                                            key={row.category}
                                            className={joinClasses(
                                                "transition-colors hover:bg-[color:var(--wf-hover)]",
                                                active && "bg-[color:var(--wf-selection)]/40",
                                            )}
                                        >
                                            <td className="px-3 py-2 font-sans font-semibold text-[color:var(--wf-text-strong)]">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setCategoryFilter((prev) =>
                                                            prev === row.category ? "all" : row.category,
                                                        );
                                                        setVisibleLimit(PAGE_STEP);
                                                    }}
                                                    className="text-left hover:underline"
                                                >
                                                    {row.category}
                                                </button>
                                            </td>
                                            <td className="px-2.5 py-2 text-right tabular-nums">{row.canonicalEntriesTotal.toLocaleString()}</td>
                                            <td className="px-2.5 py-2 text-right tabular-nums">{row.acquisitionBearingTotal.toLocaleString()}</td>
                                            <td className="px-2.5 py-2 text-right tabular-nums text-[color:var(--wf-text-muted)]">
                                                {row.itemsWithAtLeastOneMethod.toLocaleString()} ({formatPct(row.itemsWithAtLeastOneMethod, row.acquisitionBearingTotal)})
                                            </td>
                                            <td className="px-2.5 py-2 text-right tabular-nums text-[color:var(--wf-success)]">
                                                {row.itemsWithAllMethodsVerified.toLocaleString()} ({formatPct(row.itemsWithAllMethodsVerified, row.acquisitionBearingTotal)})
                                            </td>
                                            <td className="px-2.5 py-2 text-right tabular-nums">{row.explicitNonCurrentTotal.toLocaleString()}</td>
                                            <td className={joinClasses("px-2.5 py-2 text-right tabular-nums", row.unknownMechanismsCount > 0 ? "text-[color:var(--wf-danger)] font-semibold" : "text-[color:var(--wf-success)]")}>
                                                {row.unknownMechanismsCount.toLocaleString()}
                                            </td>
                                            <td className={joinClasses("px-2.5 py-2 text-right tabular-nums", row.unresolvedConflictsCount > 0 ? "text-[color:var(--wf-danger)] font-semibold" : "text-[color:var(--wf-success)]")}>
                                                {row.unresolvedConflictsCount.toLocaleString()}
                                            </td>
                                            <td className={joinClasses("px-2.5 py-2 text-right tabular-nums", row.quarantinedUnreviewedCount > 0 ? "text-[color:var(--wf-warning)] font-semibold" : "text-[color:var(--wf-success)]")}>
                                                {row.quarantinedUnreviewedCount.toLocaleString()}
                                            </td>
                                            <td className="px-2.5 py-2 text-right tabular-nums">
                                                {row.sourceSlotsReconciled.toLocaleString()}/{row.sourceSlotsTotal.toLocaleString()}
                                            </td>
                                            <td className="px-2.5 py-2 text-right tabular-nums">
                                                {row.uiCasesPassed.toLocaleString()}/{row.uiCasesExpected.toLocaleString()}
                                            </td>
                                        </tr>
                                    );
                                })}

                            {breakdownTab === "sourceFamily" &&
                                summary.bySourceFamily.map((row) => (
                                    <tr key={row.familyId} className="hover:bg-[color:var(--wf-hover)]">
                                        <td className="px-3 py-2 font-sans">
                                            <div className="font-semibold text-[color:var(--wf-text-strong)]">{row.familyLabel}</div>
                                            <code className="font-mono text-[10px] text-[color:var(--wf-text-muted)]">{row.familyId}</code>
                                        </td>
                                        <td className="px-2.5 py-2 text-right tabular-nums">{row.canonicalEntriesTotal.toLocaleString()}</td>
                                        <td className="px-2.5 py-2 text-right tabular-nums">{row.acquisitionBearingTotal.toLocaleString()}</td>
                                        <td className="px-2.5 py-2 text-right tabular-nums text-[color:var(--wf-text-muted)]">
                                            {row.itemsWithAtLeastOneMethod.toLocaleString()} ({formatPct(row.itemsWithAtLeastOneMethod, row.acquisitionBearingTotal)})
                                        </td>
                                        <td className="px-2.5 py-2 text-right tabular-nums text-[color:var(--wf-success)]">
                                            {row.itemsWithAllMethodsVerified.toLocaleString()} ({formatPct(row.itemsWithAllMethodsVerified, row.acquisitionBearingTotal)})
                                        </td>
                                        <td className="px-2.5 py-2 text-right tabular-nums">{row.explicitNonCurrentTotal.toLocaleString()}</td>
                                        <td className={joinClasses("px-2.5 py-2 text-right tabular-nums", row.unknownMechanismsCount > 0 ? "text-[color:var(--wf-danger)] font-semibold" : "text-[color:var(--wf-success)]")}>
                                            {row.unknownMechanismsCount.toLocaleString()}
                                        </td>
                                        <td className={joinClasses("px-2.5 py-2 text-right tabular-nums", row.unresolvedConflictsCount > 0 ? "text-[color:var(--wf-danger)] font-semibold" : "text-[color:var(--wf-success)]")}>
                                            {row.unresolvedConflictsCount.toLocaleString()}
                                        </td>
                                        <td className={joinClasses("px-2.5 py-2 text-right tabular-nums", row.quarantinedUnreviewedCount > 0 ? "text-[color:var(--wf-warning)] font-semibold" : "text-[color:var(--wf-success)]")}>
                                            {row.quarantinedUnreviewedCount.toLocaleString()}
                                        </td>
                                        <td className="px-2.5 py-2 text-right tabular-nums">
                                            {row.sourceSlotsReconciled.toLocaleString()}/{row.sourceSlotsTotal.toLocaleString()}
                                        </td>
                                        <td className="px-2.5 py-2 text-right tabular-nums">
                                            {row.uiCasesPassed.toLocaleString()}/{row.uiCasesExpected.toLocaleString()}
                                        </td>
                                    </tr>
                                ))}

                            {breakdownTab === "provider" &&
                                summary.byProvider.map((row) => {
                                    const active = providerFilter === row.provider;
                                    return (
                                        <tr
                                            key={row.provider}
                                            className={joinClasses(
                                                "transition-colors hover:bg-[color:var(--wf-hover)]",
                                                active && "bg-[color:var(--wf-selection)]/40",
                                            )}
                                        >
                                            <td className="px-3 py-2 font-sans">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setProviderFilter((prev) =>
                                                            prev === row.provider ? "all" : row.provider,
                                                        );
                                                        setVisibleLimit(PAGE_STEP);
                                                    }}
                                                    className="text-left font-semibold text-[color:var(--wf-text-strong)] hover:underline"
                                                >
                                                    {row.label}
                                                </button>
                                                <div>
                                                    <code className="font-mono text-[10px] text-[color:var(--wf-text-muted)]">{row.provider}</code>
                                                </div>
                                            </td>
                                            <td className="px-2.5 py-2 text-right tabular-nums">{row.canonicalEntriesTotal.toLocaleString()}</td>
                                            <td className="px-2.5 py-2 text-right tabular-nums">{row.acquisitionBearingTotal.toLocaleString()}</td>
                                            <td className="px-2.5 py-2 text-right tabular-nums text-[color:var(--wf-text-muted)]">
                                                {row.itemsWithAtLeastOneMethod.toLocaleString()}
                                            </td>
                                            <td className="px-2.5 py-2 text-right tabular-nums text-[color:var(--wf-success)]">
                                                {row.itemsWithAllMethodsVerified.toLocaleString()}
                                            </td>
                                            <td className="px-2.5 py-2 text-right tabular-nums">{row.explicitNonCurrentTotal.toLocaleString()}</td>
                                            <td className={joinClasses("px-2.5 py-2 text-right tabular-nums", row.unknownMechanismsCount > 0 ? "text-[color:var(--wf-danger)] font-semibold" : "text-[color:var(--wf-success)]")}>
                                                {row.unknownMechanismsCount.toLocaleString()}
                                            </td>
                                            <td className={joinClasses("px-2.5 py-2 text-right tabular-nums", row.unresolvedConflictsCount > 0 ? "text-[color:var(--wf-danger)] font-semibold" : "text-[color:var(--wf-success)]")}>
                                                {row.unresolvedConflictsCount.toLocaleString()}
                                            </td>
                                            <td className={joinClasses("px-2.5 py-2 text-right tabular-nums", row.quarantinedUnreviewedCount > 0 ? "text-[color:var(--wf-warning)] font-semibold" : "text-[color:var(--wf-success)]")}>
                                                {row.quarantinedUnreviewedCount.toLocaleString()}
                                            </td>
                                            <td className="px-2.5 py-2 text-right tabular-nums">
                                                {row.sourceSlotsReconciled.toLocaleString()}/{row.sourceSlotsTotal.toLocaleString()}
                                            </td>
                                            <td className="px-2.5 py-2 text-right tabular-nums">
                                                {row.uiCasesPassed.toLocaleString()}/{row.uiCasesExpected.toLocaleString()}
                                            </td>
                                        </tr>
                                    );
                                })}
                        </tbody>
                    </table>
                </div>
            </section>

            {/* Section 4: Interactive Search, 6 Facet Filters & Queue Explorer */}
            <section
                aria-label="Searchable acquisition verification queues"
                className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4"
            >
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Verification Queues &amp; Disagreements Explorer
                        </h2>
                        <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                            Search items, sources, routes, and conflicts by ID, category, missing source check, provider, state, failed field, and reason
                        </p>
                    </div>
                    {hasPanelFilters ? (
                        <button
                            type="button"
                            onClick={resetPanelFilters}
                            className="inline-flex min-h-9 items-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                        >
                            Reset queue filters
                        </button>
                    ) : null}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="sm:col-span-2">
                        <label htmlFor={searchInputId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                            Search item / source / route ID, name, claim, locator, owner, or next action
                        </label>
                        <input
                            id={searchInputId}
                            type="search"
                            value={localSearch}
                            onChange={(event) => {
                                setLocalSearch(event.target.value);
                                setVisibleLimit(PAGE_STEP);
                            }}
                            placeholder="e.g. KelaArenaToken, Citrine, Tyana Pass, Otak, 8.62%..."
                            className="mt-1 min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)]"
                        />
                    </div>

                    <div>
                        <label htmlFor={categorySelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                            Category
                        </label>
                        <select
                            id={categorySelectId}
                            value={categoryFilter}
                            onChange={(event) => {
                                setCategoryFilter(event.target.value);
                                setVisibleLimit(PAGE_STEP);
                            }}
                            className="mt-1 min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-xs text-[color:var(--wf-text-strong)]"
                        >
                            <option value="all">All categories ({categoryOptions.length})</option>
                            {categoryOptions.map((cat) => (
                                <option key={cat} value={cat}>
                                    {cat}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor={missingCheckSelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                            Missing source check
                        </label>
                        <select
                            id={missingCheckSelectId}
                            value={missingCheckFilter}
                            onChange={(event) => {
                                setMissingCheckFilter(event.target.value as MissingCheckFilter);
                                setVisibleLimit(PAGE_STEP);
                            }}
                            className="mt-1 min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-xs text-[color:var(--wf-text-strong)]"
                        >
                            <option value="all">All source-check states</option>
                            <option value="any_missing">Any missing / blocked source check</option>
                            <option value="missing_de">Missing / blocked: DE Official</option>
                            <option value="missing_wiki">Missing / blocked: Warframe Wiki</option>
                            <option value="missing_fandom">Missing / blocked: Fandom Archive</option>
                            <option value="contradiction">Has source contradiction</option>
                            <option value="all_three_complete">All 3 sources checked</option>
                        </select>
                    </div>

                    <div>
                        <label htmlFor={providerSelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                            Provider
                        </label>
                        <select
                            id={providerSelectId}
                            value={providerFilter}
                            onChange={(event) => {
                                setProviderFilter(event.target.value);
                                setVisibleLimit(PAGE_STEP);
                            }}
                            className="mt-1 min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-xs text-[color:var(--wf-text-strong)]"
                        >
                            <option value="all">All providers ({providerOptions.length})</option>
                            {providerOptions.map((prov) => (
                                <option key={prov} value={prov}>
                                    {PROVIDER_SHORT_LABELS[prov] ? `${PROVIDER_SHORT_LABELS[prov]} (${prov})` : prov}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor={stateSelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                            Verification state
                        </label>
                        <select
                            id={stateSelectId}
                            value={stateFilter}
                            onChange={(event) => {
                                setStateFilter(event.target.value as "all" | AcquisitionQueueState);
                                setVisibleLimit(PAGE_STEP);
                            }}
                            className="mt-1 min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-xs text-[color:var(--wf-text-strong)]"
                        >
                            <option value="all">All states ({allQueueEntries.length})</option>
                            {ACQUISITION_QUEUE_STATES.map((st) => (
                                <option key={st} value={st}>
                                    {formatSlug(st)} ({stateCounts[st]})
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor={failedFieldSelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                            Failed field
                        </label>
                        <select
                            id={failedFieldSelectId}
                            value={failedFieldFilter}
                            onChange={(event) => {
                                setFailedFieldFilter(event.target.value);
                                setVisibleLimit(PAGE_STEP);
                            }}
                            className="mt-1 min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-xs text-[color:var(--wf-text-strong)]"
                        >
                            <option value="all">All fields</option>
                            <option value="any_failed">Any failed field</option>
                            <option value="none">No failed field</option>
                            {failedFieldOptions.map((field) => (
                                <option key={field} value={field}>
                                    {field}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label htmlFor={reasonSelectId} className="block text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                            Reason
                        </label>
                        <select
                            id={reasonSelectId}
                            value={reasonFilter}
                            onChange={(event) => {
                                setReasonFilter(event.target.value);
                                setVisibleLimit(PAGE_STEP);
                            }}
                            className="mt-1 min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-xs text-[color:var(--wf-text-strong)]"
                        >
                            <option value="all">All reasons</option>
                            <option value="none">No failure reason</option>
                            {reasonOptions.map((rsn) => (
                                <option key={rsn} value={rsn}>
                                    {formatSlug(rsn)}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* Queue Selector Tabs */}
                <div className="mt-3 flex flex-wrap gap-1.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-1.5">
                    {QUEUE_TABS.map((qTab) => {
                        const selected = activeQueueTab === qTab.id;
                        const matchedCount = filteredByQueue[qTab.id].length;
                        const totalCount = totalByQueue[qTab.id];
                        return (
                            <button
                                key={qTab.id}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => {
                                    setActiveQueueTab(qTab.id);
                                    setVisibleLimit(PAGE_STEP);
                                }}
                                className={joinClasses(
                                    "inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                                    selected
                                        ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : "border-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                )}
                            >
                                <span className="sm:hidden">{qTab.shortLabel}</span>
                                <span className="hidden sm:inline">{qTab.label}</span>
                                <span className="rounded bg-[color:var(--wf-surface-strong)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-strong)]">
                                    {matchedCount}/{totalCount}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {/* Queue Rows */}
                <div className="mt-3 space-y-2.5">
                    {visibleQueueItems.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-4 py-8 text-center text-xs">
                            <div className="font-semibold text-[color:var(--wf-text-strong)]">
                                No queue records match the active search or filters
                            </div>
                            <p className="mt-1 text-[color:var(--wf-text-muted)]">
                                Adjust the search text or facet selectors above to inspect other items, sources, routes, or conflicts.
                            </p>
                            {hasPanelFilters ? (
                                <button
                                    type="button"
                                    onClick={resetPanelFilters}
                                    className="mt-3 inline-flex min-h-9 items-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                >
                                    Reset queue filters
                                </button>
                            ) : null}
                        </div>
                    ) : (
                        visibleQueueItems.map(({ queueKind, item }) => {
                            const deCheck = normalizeCheck(item.threeSourceChecks.de);
                            const wikiCheck = normalizeCheck(item.threeSourceChecks.wiki);
                            const fandomCheck = normalizeCheck(item.threeSourceChecks.fandom);
                            const normalizedLinks = item.supportingLinks.map(normalizeSupportingLink);

                            return (
                                <article
                                    key={`${queueKind}:${item.id}`}
                                    className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3.5 text-xs"
                                >
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {activeQueueTab === "all" ? (
                                                    <PillBadge label={QUEUE_KIND_LABELS[queueKind]} />
                                                ) : null}
                                                <PillBadge
                                                    label={formatSlug(item.state)}
                                                    className={queueStateToneClass(item.state)}
                                                />
                                                <PillBadge label={item.category} />
                                                {item.provider ? (
                                                    <PillBadge
                                                        label={PROVIDER_SHORT_LABELS[item.provider] ?? item.provider}
                                                    />
                                                ) : null}
                                                {item.failedField ? (
                                                    <PillBadge
                                                        label={`field: ${item.failedField}`}
                                                        className="border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                                                    />
                                                ) : null}
                                                {item.reason ? (
                                                    <PillBadge
                                                        label={`reason: ${formatSlug(item.reason)}`}
                                                        className="border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                                    />
                                                ) : null}
                                            </div>
                                            <h3 className="mt-1.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                                {item.name}
                                            </h3>
                                            <code className="mt-0.5 block break-all font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                                                {item.id}
                                            </code>
                                        </div>

                                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                            <PillBadge label={`Owner: ${item.owner}`} />
                                            <PillBadge label={`Rev ${item.revision.slice(0, 8)}`} />
                                            {item.id.startsWith("/Lotus/") ? (
                                                <button
                                                    type="button"
                                                    onClick={() => jumpToAppItem(item.id)}
                                                    className="inline-flex min-h-8 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                                >
                                                    Open in App &rarr;
                                                </button>
                                            ) : null}
                                        </div>
                                    </div>

                                    {/* Three-Source Checks Strip */}
                                    <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-3">
                                        {(
                                            [
                                                { key: "de", title: "DE Official", detail: deCheck },
                                                { key: "wiki", title: "Warframe Wiki", detail: wikiCheck },
                                                { key: "fandom", title: "Fandom Archive", detail: fandomCheck },
                                            ] as const
                                        ).map((chk) => (
                                            <div
                                                key={chk.key}
                                                className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-2"
                                            >
                                                <div className="flex flex-wrap items-center justify-between gap-1">
                                                    <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                                        {chk.title}
                                                    </span>
                                                    <PillBadge
                                                        label={formatSlug(chk.detail.status)}
                                                        className={checkStatusToneClass(chk.detail.status)}
                                                    />
                                                </div>
                                                {chk.detail.locator ? (
                                                    <div className="mt-1 break-words font-mono text-[10px] text-[color:var(--wf-text-muted)]">
                                                        {chk.detail.locator}
                                                    </div>
                                                ) : null}
                                                {chk.detail.revision ? (
                                                    <div className="mt-0.5 font-mono text-[10px] text-[color:var(--wf-text-dim)]">
                                                        Rev: {chk.detail.revision}
                                                    </div>
                                                ) : null}
                                            </div>
                                        ))}
                                    </div>

                                    {/* Competing Values & Accepted Resolution for Disagreements */}
                                    {item.competingValues || item.acceptedResolution ? (
                                        <div className="mt-2.5 rounded-lg border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-surface-1)] p-2.5">
                                            {item.competingValues ? (
                                                <div className="flex flex-wrap gap-2">
                                                    {Object.entries(item.competingValues).map(([prov, val]) => (
                                                        <span
                                                            key={prov}
                                                            className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 font-mono text-[11px] text-[color:var(--wf-text)]"
                                                        >
                                                            <strong>{PROVIDER_SHORT_LABELS[prov] ?? prov}:</strong> {val}
                                                        </span>
                                                    ))}
                                                </div>
                                            ) : null}
                                            {item.acceptedResolution ? (
                                                <p className="mt-1.5 text-[11px] leading-5 text-[color:var(--wf-text)]">
                                                    <strong className="text-[color:var(--wf-text-strong)]">Resolution:</strong>{" "}
                                                    {item.acceptedResolution}
                                                </p>
                                            ) : null}
                                        </div>
                                    ) : null}

                                    {/* Failing Case */}
                                    {item.failingCase ? (
                                        <p className="mt-2 text-[11px] text-[color:var(--wf-danger)]">
                                            <strong>Failing case:</strong> {item.failingCase}
                                        </p>
                                    ) : null}

                                    {/* Unresolved Claims */}
                                    {item.unresolvedClaims.length > 0 ? (
                                        <div className="mt-2">
                                            <div className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--wf-text-dim)]">
                                                Unresolved Claims ({item.unresolvedClaims.length})
                                            </div>
                                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] leading-5 text-[color:var(--wf-text)]">
                                                {item.unresolvedClaims.map((claim, idx) => (
                                                    <li key={idx}>{claim}</li>
                                                ))}
                                            </ul>
                                        </div>
                                    ) : null}

                                    {/* Supporting Evidence Links */}
                                    {normalizedLinks.length > 0 ? (
                                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                                            {normalizedLinks.map((link, idx) => (
                                                <a
                                                    key={`${link.url}-${idx}`}
                                                    href={link.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-[11px] text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] hover:underline"
                                                >
                                                    <span className="font-semibold">{link.label}</span>
                                                    {link.locator ? (
                                                        <code className="font-mono text-[10px] text-[color:var(--wf-text-muted)]">
                                                            [{link.locator}]
                                                        </code>
                                                    ) : null}
                                                </a>
                                            ))}
                                        </div>
                                    ) : null}

                                    {/* Footer: Last Validated + Next Action */}
                                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--wf-border-subtle)] pt-2 text-[11px] text-[color:var(--wf-text-muted)]">
                                        <span>
                                            <strong className="text-[color:var(--wf-text-strong)]">Next action:</strong>{" "}
                                            {item.nextAction}
                                        </span>
                                        {item.lastValidatedAt ? (
                                            <span className="font-mono text-[10px]">
                                                Validated: {item.lastValidatedAt}
                                            </span>
                                        ) : null}
                                    </div>
                                </article>
                            );
                        })
                    )}

                    {activeQueueItems.length > visibleLimit ? (
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setVisibleLimit((prev) => prev + PAGE_STEP * 2)}
                                className="inline-flex min-h-9 items-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-4 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                            >
                                Show 200 more ({visibleLimit.toLocaleString()} of {activeQueueItems.length.toLocaleString()})
                            </button>
                            <button
                                type="button"
                                onClick={() => setVisibleLimit(activeQueueItems.length)}
                                className="inline-flex min-h-9 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                            >
                                Show all ({activeQueueItems.length.toLocaleString()})
                            </button>
                        </div>
                    ) : null}
                </div>
            </section>
        </div>
    );
}

export default AcquisitionVerificationPanel;
