import { useMemo, useState } from "react";
import { InfoHint } from "../ui/components/InfoHint";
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
const SPOILER_GATED_QUEST_IDS = new Set<string>([
    PR.DUVIRI_PARADOX,
    ...TAU_PROLOGUE_PREREQUISITES,
    PR.TAU_QUEST,
]);

// ── Chevron icon ──────────────────────────────────────────────────────────────
function Chevron({ open }: { open: boolean }) {
    return (
        <svg
            className={`w-4 h-4 text-slate-500 transition-transform duration-200 shrink-0 ${open ? "rotate-90" : ""}`}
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
        <div className={`h-1.5 rounded-full bg-slate-800 overflow-hidden ${className}`}>
            <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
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

    // Overall totals (always full registry, ignoring search/status filters)
    const totals = useMemo(() => {
        const total = PREREQ_REGISTRY.length;
        const done  = PREREQ_REGISTRY.filter((d) => mergedMap[d.id] === true).length;
        return { total, done };
    }, [mergedMap]);

    // Per-category totals (full registry)
    const categoryTotals = useMemo(() => {
        const result: Record<string, { total: number; done: number }> = {};
        for (const d of PREREQ_REGISTRY) {
            if (!result[d.category]) result[d.category] = { total: 0, done: 0 };
            result[d.category].total++;
            if (mergedMap[d.id]) result[d.category].done++;
        }
        return result;
    }, [mergedMap]);

    // Filtered + grouped items for rendering
    const grouped = useMemo(() => {
        const f = search.trim().toLowerCase();

        const items = PREREQ_REGISTRY.filter((d) => {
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

    function labelFor(id: string) {
        return index[id]?.label ?? id;
    }

    function toggleCollapse(cat: string) {
        setCollapsed((prev) => ({ ...prev, [cat]: !prev[cat] }));
    }

    const categories = Object.keys(grouped);
    const actionableCount = snap.actionable
        .filter((status) => snap.index[status.id]?.showInPlanner !== false).length;
    const lockedCount = snap.blocked.filter((status) => !status.completed).length;
    const queuedCount = snap.statuses.filter((status) =>
        !status.completed && status.unlocked && !status.progressionReady,
    ).length;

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
                        <InfoHint label="About later progression">
                            {queuedCount.toLocaleString()} later tracks unlock after their linked progression step.
                        </InfoHint>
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

                {/* Search + status filter */}
                <WorkspaceFilterBar className="mt-3 sm:flex-nowrap">
                    <input
                        aria-label="Search prerequisites"
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-600"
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
                                    className="capitalize"
                                >
                                    {s}
                                </WorkspaceSegmentedButton>
                            ))}
                        </WorkspaceSegmented>
                    </WorkspaceFilterGroup>
                </WorkspaceFilterBar>
            </WorkspaceSection>

            {/* ── Empty state ─────────────────────────────────────────────────── */}
            {categories.length === 0 && (
                <div className="rounded-2xl border border-slate-800 bg-slate-950/40 p-6 text-sm text-slate-400 text-center">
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
                    <div key={category} className="rounded-2xl border border-slate-800 bg-slate-950/40 overflow-hidden">

                        {/* Category header — clickable */}
                        <button
                            className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-900/50 transition-colors"
                            onClick={() => toggleCollapse(category)}
                        >
                            <Chevron open={isOpen} />

                            <span className={`font-semibold flex-1 ${allDone ? "text-emerald-400" : ""}`}>
                                {category}
                            </span>

                            <span className="text-xs text-slate-400 shrink-0">{cats.done}/{cats.total}</span>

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
                                    ])];
                                    const spoilerGatedQuest = SPOILER_GATED_QUEST_IDS.has(d.id);
                                    const spoilerPrerequisitesIncomplete = spoilerGatedQuest && missingLabels.length > 0;
                                    const completionCheckboxDisabled = !st.completed && (
                                        missingProgressionLabels.length > 0 || spoilerPrerequisitesIncomplete
                                    );
                                    const completionCheckboxTitle = completionCheckboxDisabled
                                        ? `Complete and mark ${missingLabels.join(", ")} before marking ${d.label} complete.`
                                        : undefined;

                                    return (
                                        <div
                                            key={d.id}
                                            className={[
                                                "rounded-xl border px-3 py-2",
                                                st.completed
                                                    ? "border-emerald-900/40 bg-emerald-950/10"
                                                    : "border-slate-800 bg-slate-950/30",
                                            ].join(" ")}
                                        >
                                            <div className="flex items-start gap-3">
                                                {/* Checkbox / auto-tracked indicator */}
                                                <div className="shrink-0 mt-0.5">
                                                    {autoTracked ? (
                                                        <div
                                                            title="Tracked automatically from inventory, Star Chart, Syndicate, or Mastery Rank data"
                                                            className={[
                                                                "w-4 h-4 rounded border flex items-center justify-center",
                                                                st.completed
                                                                    ? "border-sky-700 bg-sky-950"
                                                                    : "border-slate-600 bg-slate-800",
                                                            ].join(" ")}
                                                        >
                                                            {st.completed && (
                                                                <span className="text-[8px] leading-none text-sky-400">✓</span>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <input
                                                            type="checkbox"
                                                            checked={st.completed}
                                                            disabled={completionCheckboxDisabled}
                                                            title={completionCheckboxTitle ?? (missingProgressionLabels.length > 0 && !st.completed
                                                                ? `Available in the progression plan after ${missingProgressionLabels.join(", ")}.`
                                                                : undefined)}
                                                            onChange={(e) => setPrereqCompleted(d.id, e.target.checked)}
                                                            className="w-4 h-4 accent-emerald-500"
                                                        />
                                                    )}
                                                </div>

                                                {/* Label + badges + description */}
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className={[
                                                            "text-sm font-medium leading-snug",
                                                            st.completed
                                                                ? "text-slate-400 line-through decoration-slate-600"
                                                                : "text-slate-100",
                                                        ].join(" ")}>
                                                            {d.label}
                                                        </span>

                                                        {d.partOf && (
                                                            <span className="text-[10px] rounded-full border border-sky-800/60 bg-sky-950/40 px-1.5 py-0.5 text-sky-300 leading-tight">
                                                                Ch.{d.chapterIndex} · {d.partOf}
                                                            </span>
                                                        )}

                                                        {autoTracked && !st.completed && (
                                                            <span className="text-[10px] text-sky-500">auto</span>
                                                        )}
                                                        {fromProfile && (
                                                            <span className="text-[10px] text-sky-400">From profile</span>
                                                        )}

                                                        {locked && !st.completed && (
                                                            <span className="text-[10px] text-amber-400/80">locked</span>
                                                        )}
                                                        {missingProgressionLabels.length > 0 && !st.completed && (
                                                            <span className="text-[10px] text-sky-400/80">After {missingProgressionLabels.join(", ")}</span>
                                                        )}
                                                    </div>

                                                    {d.description && (
                                                        <InfoHint label={`About ${d.label}`}>
                                                            {d.description}
                                                        </InfoHint>
                                                    )}

                                                    {/* Missing prereqs — compact inline */}
                                                    {locked && !st.completed && missingLabels.length > 0 && (
                                                        <div className="mt-1 text-[11px] text-amber-500/70">
                                                            Needs: {missingLabels.join(", ")}
                                                        </div>
                                                    )}

                                                    {/* Inconsistency warning */}
                                                    {st.completed && locked && (
                                                        <InfoHint label="About this completion">
                                                            Marked complete, but prerequisites are still unmet; imported progress can occasionally be incomplete.
                                                        </InfoHint>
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
