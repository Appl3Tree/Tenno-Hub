import { useMemo, useState } from "react";
import { PREREQ_REGISTRY } from "../catalog/prereqs/prereqRegistry";
import { computePrereqStatuses, buildPrereqIndex } from "../domain/logic/prereqEngine";
import { describePrereqCondition } from "../catalog/prereqs/prereqRegistry";
import { computeUnlockGraphSnapshot } from "../domain/logic/unlockGraph";
import { deriveCompletedMap, isAutoTrackedPrereq } from "../domain/logic/syndicatePrereqs";
import { useTrackerStore } from "../store/store";
import { PR } from "../domain/ids/prereqIds";
import type { UserStateV2 } from "../domain/models/userState";
import { TAU_PROLOGUE_PREREQUISITES } from "./starChart/starChartAccess";
import { WorkspaceAction, WorkspaceFilterBar, WorkspaceFilterGroup, WorkspaceHero, WorkspaceSection, WorkspaceSegmented, WorkspaceSegmentedButton, WorkspaceStat } from "../components/workspace/WorkspaceChrome";

type StatusFilter = "all" | "incomplete" | "complete";

const EMPTY_COMPLETED_MAP: Record<string, boolean> = {};
const EMPTY_INVENTORY_COUNTS: Record<string, number> = {};
const EMPTY_INTRINSICS: Record<string, number> = {};
const EMPTY_SYNDICATES: UserStateV2["syndicates"] = [];
const CATEGORY_LABELS: Record<string, string> = {
    Quests: "Main Story Quests",
    SideQuests: "Side & Warframe Quests",
    Segments: "Orbiter & Helminth Segments",
    Systems: "Core Systems & Modes",
    Hubs: "Open Worlds & Hubs",
    Necramech: "Necramech",
    Railjack: "Railjack",
};
const VISIBLE_PREREQUISITES = PREREQ_REGISTRY.filter((definition) => definition.category !== "Syndicates");

// ── Chevron icon ──────────────────────────────────────────────────────────────
function Chevron({ open }: { open: boolean }) {
    return (
        <svg
            className={`h-4 w-4 shrink-0 text-[color:var(--wf-text-dim)] transition-transform duration-200 ${open ? "rotate-90" : ""}`}
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <polyline points="6 3 11 8 6 13" />
        </svg>
    );
}

// ── Thin progress bar ─────────────────────────────────────────────────────────
function ProgressBar({ done, total, className = "" }: { done: number; total: number; className?: string }) {
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return (
        <div className={`h-1.5 overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)] ${className}`}>
            <div
                className="h-full rounded-full bg-[color:var(--wf-success)] transition-all duration-300"
                style={{ width: `${pct}%` }}
            />
        </div>
    );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function Prerequisites() {
    const setActivePage        = useTrackerStore((s) => s.setActivePage);
    const completedMap       = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_COMPLETED_MAP);
    const setPrereqCompleted = useTrackerStore((s) => s.setPrereqCompleted);
    const syndicates         = useTrackerStore((s) => s.state.syndicates ?? EMPTY_SYNDICATES);
    const masteryRank        = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const nodeCompletedMap   = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_COMPLETED_MAP);
    const steelPathNodeCompleted = useTrackerStore((s) => s.state.missions?.steelPathNodeCompleted ?? EMPTY_COMPLETED_MAP);
    const inventoryCounts    = useTrackerStore((s) => s.state.inventory.counts ?? EMPTY_INVENTORY_COUNTS);
    const railjackIntrinsics = useTrackerStore((s) => s.state.intrinsics?.railjack ?? EMPTY_INTRINSICS);
    const profileIntrinsics  = useTrackerStore((s) => s.state.intrinsics?.duviri ?? EMPTY_INTRINSICS);
    const masteredItems      = useTrackerStore((s) => s.state.mastery?.mastered ?? EMPTY_COMPLETED_MAP);
    const accountObservations = useTrackerStore((s) => s.state.accountObservations);

    const [search, setSearch]             = useState("");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
    const [collapsed, setCollapsed]       = useState<Record<string, boolean>>({});

    const mergedMap = useMemo(
        () => deriveCompletedMap(
            completedMap,
            syndicates,
            masteryRank,
            nodeCompletedMap,
            railjackIntrinsics,
            inventoryCounts,
            accountObservations,
            steelPathNodeCompleted,
            profileIntrinsics,
            masteredItems,
        ),
        [completedMap, syndicates, masteryRank, nodeCompletedMap, steelPathNodeCompleted, railjackIntrinsics, inventoryCounts, accountObservations, profileIntrinsics, masteredItems],
    );

    const evalContext = useMemo(
        () => ({
            masteryRank,
            nodeCompletedMap,
            inventoryCounts,
            railjackIntrinsics,
            syndicateRankById: Object.fromEntries(syndicates.map((syndicate) => [syndicate.id, syndicate.rank])),
        }),
        [masteryRank, nodeCompletedMap, inventoryCounts, syndicates, railjackIntrinsics],
    );

    const index    = useMemo(() => buildPrereqIndex(PREREQ_REGISTRY), []);
    const statuses = useMemo(() => computePrereqStatuses(PREREQ_REGISTRY, mergedMap, evalContext), [mergedMap, evalContext]);
    const snap     = useMemo(() => computeUnlockGraphSnapshot(mergedMap, PREREQ_REGISTRY, evalContext), [mergedMap, evalContext]);

    const statusById = useMemo(() => {
        const map: Record<string, { completed: boolean; isUnlocked: boolean; missingPrereqs: string[]; missingAnyPrerequisites: string[]; missingConditions: import("../catalog/prereqs/prereqRegistry").PrereqCondition[] }> = {};
        for (const s of statuses) map[s.id] = s;
        return map;
    }, [statuses]);

    // Overall totals for the player-facing quest and content unlock registry.
    const totals = useMemo(() => {
        const total = VISIBLE_PREREQUISITES.length;
        const done  = VISIBLE_PREREQUISITES.filter((d) => mergedMap[d.id] === true).length;
        return { total, done };
    }, [mergedMap]);

    // Per-category totals for the player-facing registry.
    const categoryTotals = useMemo(() => {
        const result: Record<string, { total: number; done: number }> = {};
        for (const d of VISIBLE_PREREQUISITES) {
            if (!result[d.category]) result[d.category] = { total: 0, done: 0 };
            result[d.category].total++;
            if (mergedMap[d.id]) result[d.category].done++;
        }
        return result;
    }, [mergedMap]);

    // Filtered + grouped items for rendering
    const grouped = useMemo(() => {
        const f = search.trim().toLowerCase();

        const items = VISIBLE_PREREQUISITES.filter((d) => {
            if (f) {
                const hay = `${d.label} ${d.description} ${d.category} ${d.id}`.toLowerCase();
                if (!hay.includes(f)) return false;
            }
            if (statusFilter === "complete")   return mergedMap[d.id] === true;
            if (statusFilter === "incomplete") return mergedMap[d.id] !== true;
            return true;
        });

        const groups: Record<string, typeof items> = {};
        for (const d of items) {
            if (!groups[d.category]) groups[d.category] = [];
            groups[d.category].push(d);
        }

        const rankOf = (id: string) => {
            const v = snap.rankById?.[id];
            return Number.isFinite(v) ? (v as number) : 1_000_000;
        };

        for (const k of Object.keys(groups)) {
            groups[k].sort((a, b) => {
                const diff = rankOf(a.id) - rankOf(b.id);
                return diff !== 0 ? diff : a.label.localeCompare(b.label);
            });
        }

        return groups;
    }, [search, statusFilter, snap.rankById, mergedMap]);

    const downstreamById = useMemo(() => {
        const result: Record<string, string[]> = {};
        for (const definition of VISIBLE_PREREQUISITES) {
            result[definition.id] = VISIBLE_PREREQUISITES
                .filter((candidate) => candidate.id !== definition.id && (
                    candidate.prerequisites.includes(definition.id) ||
                    candidate.anyPrerequisites?.includes(definition.id) ||
                    candidate.progressionAfter?.includes(definition.id) ||
                    candidate.conditions?.some((condition) =>
                        (condition.type === "quest_complete" && condition.prereqId === definition.id) ||
                        (condition.type === "junction_complete" && condition.junctionId === definition.id)
                    )
                ))
                .map((candidate) => candidate.label)
                .slice(0, 5);
        }
        return result;
    }, []);

    function labelFor(id: string) {
        return index[id]?.label ?? id;
    }

    function toggleCollapse(cat: string) {
        setCollapsed((prev) => ({ ...prev, [cat]: !prev[cat] }));
    }

    const categories = Object.keys(grouped);
    const actionableCount = snap.actionable
        .filter((status) => VISIBLE_PREREQUISITES.some((definition) => definition.id === status.id))
        .filter((status) => snap.index[status.id]?.showInPlanner !== false).length;
    const lockedCount = snap.blocked.filter((status) =>
        !status.completed && VISIBLE_PREREQUISITES.some((definition) => definition.id === status.id),
    ).length;
    const queuedCount = snap.statuses.filter((status) =>
        !status.completed && status.unlocked && !status.progressionReady &&
        VISIBLE_PREREQUISITES.some((definition) => definition.id === status.id),
    ).length;
    const readyToUnlock = useMemo(() => snap.statuses
        .filter((status) => {
            const current = statusById[status.id];
            return Boolean(current?.isUnlocked && !current.completed)
                && !isAutoTrackedPrereq(status.id)
                && current.missingPrereqs.length === 0
                && current.missingAnyPrerequisites.length === 0
                && current.missingConditions.length === 0
                && snap.index[status.id]?.showInPlanner !== false
                && VISIBLE_PREREQUISITES.some((definition) => definition.id === status.id);
        })
        .map((status) => {
            const definition = snap.index[status.id];
            const downstream = downstreamById[status.id] ?? [];
            return { status, definition, downstream };
        }), [snap, statusById, downstreamById]);

    return (
        <div className="flex flex-col gap-4">
            <WorkspaceHero
                eyebrow="Progression Workspace"
                title="Prerequisites"
                description="Track the next unlocks on your path."
                actions={
                    <>
                        <WorkspaceAction onClick={() => setActivePage("syndicates")}>Open Syndicates</WorkspaceAction>
                        <WorkspaceAction onClick={() => setActivePage("goals")}>Open Goals</WorkspaceAction>
                    </>
                }
                stats={
                    <>
                        <WorkspaceStat label="Completed" value={totals.done.toLocaleString()} hint="Requirements currently marked complete." />
                        <WorkspaceStat label="Next steps" value={actionableCount.toLocaleString()} hint="Unlock steps you can work on now." />
                        <WorkspaceStat label="Locked" value={lockedCount.toLocaleString()} hint="Requirements still blocked by earlier progression work." />
                        <span className="text-xs text-[color:var(--wf-text-dim)]">
                            {queuedCount.toLocaleString()} later tracks unlock after their linked progression step.
                        </span>
                    </>
                }
            />

            {/* ── Header ─────────────────────────────────────────────────────── */}
            <WorkspaceSection
                title="Progression Checklist"
                subtitle="Syndicate rank prerequisites update automatically."
                actions={
                    <div className="shrink-0 text-right">
                        <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{totals.done}/{totals.total}</div>
                        <div className="text-xs text-[color:var(--wf-text-dim)]">completed</div>
                    </div>
                }
            >

                <ProgressBar done={totals.done} total={totals.total} className="mt-3" />

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-info)]/25 bg-[color:var(--wf-info-soft)] px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
                    <span>Syndicate rank gates are tracked automatically from your Syndicates page.</span>
                    <WorkspaceAction className="min-h-8 px-2 py-1 text-xs" onClick={() => setActivePage("syndicates")}>Open Syndicates</WorkspaceAction>
                </div>

                {/* Search + status filter */}
                <WorkspaceFilterBar className="mt-3 sm:flex-nowrap">
                    <input
                        aria-label="Search prerequisites"
                        className="min-h-11 flex-1 rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:outline-none focus:ring-1 focus:ring-[color:var(--wf-accent-primary)]"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search prerequisites…"
                    />
                    <WorkspaceFilterGroup className="shrink-0">
                        <WorkspaceSegmented>
                            {(["all", "incomplete", "complete"] as StatusFilter[]).map((s) => (
                                <WorkspaceSegmentedButton
                                    key={s}
                                    onClick={() => setStatusFilter(s)}
                                    active={statusFilter === s}
                                    className="min-h-11 capitalize"
                                >
                                    {s}
                                </WorkspaceSegmentedButton>
                            ))}
                        </WorkspaceSegmented>
                    </WorkspaceFilterGroup>
                </WorkspaceFilterBar>
            </WorkspaceSection>

            <WorkspaceSection
                title="Ready to Unlock Next"
                subtitle="All prerequisites are satisfied; mark the next quest, junction, or system complete when you finish it."
                className="border-t-[color:var(--wf-accent-gold)]"
            >
                {readyToUnlock.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4 text-sm text-[color:var(--wf-text-muted)]">
                        No unlocks are ready right now. Complete a blocked prerequisite below to advance the frontier.
                    </div>
                ) : (
                    <div className="grid gap-2 lg:grid-cols-2">
                        {readyToUnlock.map(({ status, definition, downstream }) => (
                            <div key={status.id} className="rounded-xl border border-[color:var(--wf-accent-gold)]/30 bg-[color:var(--wf-warning-soft)]/40 p-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="font-semibold text-[color:var(--wf-text-strong)]">{definition.label}</div>
                                        <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{CATEGORY_LABELS[definition.category] ?? definition.category} · all prerequisites satisfied</div>
                                    </div>
                                    <WorkspaceAction variant="gold" className="min-h-11 shrink-0" onClick={() => setPrereqCompleted(status.id, true)}>
                                        Mark Complete
                                    </WorkspaceAction>
                                </div>
                                {downstream.length > 0 ? (
                                    <div className="mt-3">
                                        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">Unlocks next</div>
                                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                                            {downstream.map((label) => (
                                                <span key={label} className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-1 text-[11px] text-[color:var(--wf-accent-text)]">{label}</span>
                                            ))}
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        ))}
                    </div>
                )}
            </WorkspaceSection>

            {/* ── Empty state ─────────────────────────────────────────────────── */}
            {categories.length === 0 && (
                    <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-6 text-center text-sm text-[color:var(--wf-text-muted)]">
                    No prerequisites match your filter.
                </div>
            )}

            {/* ── Category sections ───────────────────────────────────────────── */}
            {categories.map((category) => {
                const defs   = grouped[category];
                const cats   = categoryTotals[category] ?? { total: 0, done: 0 };
                const isOpen = !(collapsed[category] ?? false);
                const allDone = cats.done === cats.total;

                return (
                    <div key={category} className="overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">

                        {/* Category header — clickable */}
                        <button
                            className="min-h-11 flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[color:var(--wf-hover)]"
                            onClick={() => toggleCollapse(category)}
                        >
                            <Chevron open={isOpen} />

                            <span className={`flex-1 font-semibold ${allDone ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-text-strong)]"}`}>
                                {CATEGORY_LABELS[category] ?? category}
                            </span>

                            <span className="shrink-0 text-xs text-[color:var(--wf-text-muted)]">{cats.done}/{cats.total}</span>

                            <ProgressBar done={cats.done} total={cats.total} className="w-20 shrink-0" />
                        </button>

                        {/* Item list */}
                        {isOpen && (
                            <div className="px-4 pb-3 flex flex-col gap-1.5">
                                {defs.map((d) => {
                                    const st          = statusById[d.id] ?? { completed: false, isUnlocked: false, missingPrereqs: [], missingAnyPrerequisites: [], missingConditions: [] };
                                    const locked      = !st.isUnlocked;
                                    const autoTracked = isAutoTrackedPrereq(d.id);
                                    const fromProfile = mergedMap[d.id] === true && completedMap[d.id] !== true && !autoTracked;
                                    const missingConditionLabels = st.missingConditions.map((cond) =>
                                        describePrereqCondition(cond, (id) => labelFor(id)),
                                    );
                                    const missingProgressionLabels = (snap.byId[d.id]?.missingProgressionAfter ?? []).map(labelFor);
                                    const missingAnyLabels = st.missingAnyPrerequisites.length > 0
                                        ? [`Either ${st.missingAnyPrerequisites.map((id) => labelFor(id)).join(" or ")}`]
                                        : [];
                                    const tauPrerequisiteLabels = d.id === PR.TAU_QUEST
                                        ? TAU_PROLOGUE_PREREQUISITES
                                            .filter((prerequisiteId) => mergedMap[prerequisiteId] !== true)
                                            .map(labelFor)
                                        : [];
                                    const missingLabels = [...new Set([
                                        ...st.missingPrereqs.map((m) => labelFor(m)),
                                        ...missingAnyLabels,
                                        ...missingConditionLabels,
                                        ...tauPrerequisiteLabels,
                                        ...missingProgressionLabels,
                                    ])];
                                    const requiredLabels = [...new Set([
                                        ...d.prerequisites.map(labelFor),
                                        ...(d.anyPrerequisites?.length ? [`Either ${d.anyPrerequisites.map(labelFor).join(" or ")}`] : []),
                                        ...(d.conditions?.map((condition) => describePrereqCondition(condition, (id) => labelFor(id))) ?? []),
                                    ])].slice(0, 5);
                                    const completionCheckboxDisabled = !st.completed && (locked || missingLabels.length > 0);
                                    const completionCheckboxTitle = completionCheckboxDisabled
                                        ? `Complete ${missingLabels.length > 0 ? `after ${missingLabels.join(", ")}` : "the required progression"} before marking ${d.label} complete.`
                                        : undefined;
                                    const syndicateRankBlocked = st.missingConditions.some((condition) => condition.type === "syndicate_rank");
                                    const downstream = downstreamById[d.id] ?? [];

                                    return (
                                        <div
                                            key={d.id}
                                            className={[
                                                "rounded-xl border px-3 py-2",
                                                st.completed
                                                    ? "border-[color:var(--wf-success)]/30 bg-[color:var(--wf-success-soft)]"
                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                                            ].join(" ")}
                                        >
                                            <div className="flex items-start gap-3">
                                                {/* Checkbox / auto-tracked indicator */}
                                                <div className="shrink-0">
                                                    {autoTracked ? (
                                                        <div
                                                            title="Tracked automatically from inventory, Star Chart, Syndicate, or Mastery Rank data"
                                                            className="flex min-h-11 min-w-11 items-center justify-center"
                                                        >
                                                            <div
                                                                className={[
                                                                    "flex h-4 w-4 items-center justify-center rounded border",
                                                                    st.completed
                                                                        ? "border-[color:var(--wf-info)]/60 bg-[color:var(--wf-info-soft)]"
                                                                        : "border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)]",
                                                                ].join(" ")}
                                                            >
                                                                {st.completed && (
                                                                    <span className="text-[8px] leading-none text-[color:var(--wf-info)]">✓</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg hover:bg-[color:var(--wf-hover)]">
                                                            <input
                                                                type="checkbox"
                                                                aria-label={`Mark ${d.label} complete`}
                                                                checked={st.completed}
                                                                disabled={completionCheckboxDisabled}
                                                                title={completionCheckboxTitle ?? (missingProgressionLabels.length > 0 && !st.completed
                                                                    ? `Available in the progression plan after ${missingProgressionLabels.join(", ")}.`
                                                                    : undefined)}
                                                                onChange={(e) => setPrereqCompleted(d.id, e.target.checked)}
                                                                className="h-4 w-4 accent-[var(--wf-success)]"
                                                            />
                                                        </label>
                                                    )}
                                                </div>

                                                {/* Label + badges + description */}
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className={[
                                                            "text-sm font-medium leading-snug",
                                                            st.completed
                                                                ? "text-[color:var(--wf-text-muted)] line-through decoration-[color:var(--wf-text-dim)]"
                                                                    : "text-[color:var(--wf-text-strong)]",
                                                        ].join(" ")}>
                                                            {d.label}
                                                        </span>

                                                        {d.partOf && (
                                                            <span className="rounded-full border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-1.5 py-0.5 text-[10px] leading-tight text-[color:var(--wf-info)]">
                                                                Ch.{d.chapterIndex} · {d.partOf}
                                                            </span>
                                                        )}

                                                        {autoTracked && !st.completed && (
                                                            <span className="text-[10px] text-[color:var(--wf-info)]">auto</span>
                                                        )}
                                                        {fromProfile && (
                                                            <span className="text-[10px] text-[color:var(--wf-info)]">From profile</span>
                                                        )}

                                                        {locked && !st.completed && (
                                                            <span className="text-[10px] text-[color:var(--wf-warning)]">locked</span>
                                                        )}
                                                        {missingProgressionLabels.length > 0 && !st.completed && (
                                                            <span className="text-[10px] text-[color:var(--wf-info)]">After {missingProgressionLabels.join(", ")}</span>
                                                        )}
                                                    </div>

                                                    {d.description && (
                                                        <p className="mt-1 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">{d.description}</p>
                                                    )}

                                                    {requiredLabels.length > 0 && (
                                                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                            <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[color:var(--wf-text-dim)]">Requires:</span>
                                                            {requiredLabels.map((label) => (
                                                                <span key={label} className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">{label}</span>
                                                            ))}
                                                        </div>
                                                    )}

                                                    {downstream.length > 0 && (
                                                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                            <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[color:var(--wf-text-dim)]">Unlocks:</span>
                                                            {downstream.map((label) => (
                                                                <span key={label} className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[11px] text-[color:var(--wf-accent-text)]">{label}</span>
                                                            ))}
                                                        </div>
                                                    )}

                                                    {locked && !st.completed && (missingLabels.length > 0 || syndicateRankBlocked) && (
                                                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[color:var(--wf-warning)]">
                                                            <span>Needs: {missingLabels.length > 0 ? missingLabels.join(", ") : "a higher Syndicate rank"}</span>
                                                            {syndicateRankBlocked && (
                                                                <WorkspaceAction className="min-h-7 px-2 py-0 text-[11px]" onClick={() => setActivePage("syndicates")}>Open Syndicates</WorkspaceAction>
                                                            )}
                                                        </div>
                                                    )}

                                                    {st.completed && locked && (
                                                        <p className="mt-1 text-[11px] text-[color:var(--wf-text-dim)]">Marked complete; imported progress still has unmet requirements.</p>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
