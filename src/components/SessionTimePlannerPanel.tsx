import { useEffect, useId, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { isGoalActive, normalizeSharedCatalogGoals } from "../domain/logic/goalLeafPlan";
import {
    SESSION_BUDGET_OPTIONS,
    buildSessionTimePlan,
    formatMinutesCompact,
    loadSessionPlannerPrefs,
    resetSessionPlannerPrefs,
    saveSessionPlannerPrefs,
    type SessionFarmingSourceInput,
    type SessionJumpHash,
    type SessionPlanBlock,
    type SessionPlannerPrefs,
    type WorldStateFeedSummaryKind,
} from "../domain/logic/sessionTimePlanner";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { useEffectivePlayerProgress } from "../lib/useEffectivePlayerProgress";
import { useWorldStateNow, useWorldStateSnapshot } from "../lib/useWorldStateData";
import { useTrackerStore } from "../store/store";
import { WorkspacePanel } from "./workspace/WorkspaceChrome";

const EMPTY_SYNDICATES: never[] = [];
const EMPTY_GOALS: never[] = [];
const EMPTY_BOOL_MAP: Record<string, boolean> = {};
const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)]";

export interface SessionTimePlannerPanelProps {
    variant?: "default" | "syndicates";
    activeGoalCount?: number;
    topFarmingSources?: readonly SessionFarmingSourceInput[];
    onNavigate?: (hash: SessionJumpHash) => void;
}

function getSourceBadgeClass(block: SessionPlanBlock): string {
    if (block.unverifiedRankGate) {
        return "border-[color:var(--wf-warning)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-warning)]";
    }
    if (block.sourceKind === "live") {
        return "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]";
    }
    if (block.sourceKind === "prediction") {
        return "border-[color:var(--wf-warning)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-warning)]";
    }
    return "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
}

function getFeedStatusBadgeClass(status: WorldStateFeedSummaryKind): string {
    if (status === "live") {
        return "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]";
    }
    if (status === "official-fallback" || status === "degraded") {
        return "border-[color:var(--wf-warning)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-warning)]";
    }
    return "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
}

export function SessionTimePlannerPanel(props: SessionTimePlannerPanelProps) {
    const variant = props.variant ?? "default";
    const panelId = useId();
    const [open, setOpen] = useState(false);
    const [prefs, setPrefs] = useState<SessionPlannerPrefs>(() => loadSessionPlannerPrefs());

    const { spoilerProtection } = useFarmingPlannerPreferences();
    const completedPrereqs = useEffectivePlayerProgress();

    const { syndicates, masteryRank, goals, explicitPrereqs, accountObservations } = useTrackerStore(
        useShallow((s) => ({
            syndicates: s.state.syndicates ?? EMPTY_SYNDICATES,
            masteryRank: s.state.player?.masteryRank ?? null,
            goals: s.state.goals ?? EMPTY_GOALS,
            explicitPrereqs: s.state.prereqs?.completed ?? EMPTY_BOOL_MAP,
            accountObservations: s.state.accountObservations,
        })),
    );

    const computedActiveGoalCount = useMemo(() => {
        if (props.activeGoalCount !== undefined) return props.activeGoalCount;
        return normalizeSharedCatalogGoals(goals, explicitPrereqs, spoilerProtection).filter(isGoalActive).length;
    }, [props.activeGoalCount, goals, explicitPrereqs, spoilerProtection]);

    const wsSnapshot = useWorldStateSnapshot();
    const nowMs = useWorldStateNow(30_000);

    useEffect(() => {
        saveSessionPlannerPrefs(prefs);
    }, [prefs]);

    const plan = useMemo(
        () =>
            buildSessionTimePlan({
                budgetMinutes: prefs.budgetMinutes,
                nowMs,
                masteryRank,
                worldState: wsSnapshot.data,
                worldStateError: wsSnapshot.error,
                worldStateFetchedAt: wsSnapshot.fetchedAt,
                syndicates,
                activeGoalCount: computedActiveGoalCount,
                topFarmingSources: props.topFarmingSources,
                completedPrereqs,
                spoilerProtection,
                accountObservations,
                includeWorldState: prefs.includeWorldState,
                includeSyndicates: prefs.includeSyndicates,
                includeFarming: prefs.includeFarming,
            }),
        [
            prefs.budgetMinutes,
            prefs.includeWorldState,
            prefs.includeSyndicates,
            prefs.includeFarming,
            nowMs,
            masteryRank,
            wsSnapshot.data,
            wsSnapshot.error,
            wsSnapshot.fetchedAt,
            syndicates,
            computedActiveGoalCount,
            props.topFarmingSources,
            completedPrereqs,
            spoilerProtection,
            accountObservations,
        ],
    );

    const fillPercent = plan.budgetMinutes > 0
        ? Math.min(100, Math.round((plan.allocatedMinutes / plan.budgetMinutes) * 100))
        : 0;

    const handleJumpClick = (hash: SessionJumpHash, event: React.MouseEvent<HTMLAnchorElement>) => {
        if (props.onNavigate) {
            event.preventDefault();
            props.onNavigate(hash);
        }
    };

    const expandedContent = (
        <div id={panelId} className="mt-3 space-y-4 border-t border-[color:var(--wf-border-subtle)] pt-3">
            {/* Controls: Budget + Category Toggles */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                        Session budget
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Session time budget">
                        {SESSION_BUDGET_OPTIONS.map((minutes) => {
                            const active = prefs.budgetMinutes === minutes;
                            return (
                                <button
                                    key={minutes}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setPrefs((prev) => ({ ...prev, budgetMinutes: minutes }))}
                                    className={[
                                        "min-h-11 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors",
                                        FOCUS_RING,
                                        active
                                            ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                            : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                                    ].join(" ")}
                                >
                                    {minutes}m
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                        Include in plan
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Session plan categories">
                        {(
                            [
                                { key: "includeWorldState", label: "World State", active: prefs.includeWorldState },
                                { key: "includeSyndicates", label: "Syndicates", active: prefs.includeSyndicates },
                                { key: "includeFarming", label: "Farming", active: prefs.includeFarming },
                            ] as const
                        ).map((toggle) => (
                            <button
                                key={toggle.key}
                                type="button"
                                aria-pressed={toggle.active}
                                onClick={() => setPrefs((prev) => ({ ...prev, [toggle.key]: !prev[toggle.key] }))}
                                className={[
                                    "min-h-11 rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                                    FOCUS_RING,
                                    toggle.active
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]",
                                ].join(" ")}
                            >
                                {toggle.label}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Standing Cap + Authoritative UTC Reset Strip */}
            <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5">
                    <div className="text-[11px] font-medium text-[color:var(--wf-text-muted)]">Daily standing cap</div>
                    <div className="mt-0.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        {plan.dailyStandingCap.toLocaleString()}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        {plan.isMasteryRankEstimated
                            ? "Base MR 0 estimate (set MR to personalize)"
                            : `MR ${Math.max(0, Math.floor(masteryRank ?? 0))} · 16,000 + 500 × MR`}
                    </div>
                </div>

                <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5">
                    <div className="text-[11px] font-medium text-[color:var(--wf-text-muted)]">Daily reset</div>
                    <div className="mt-0.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        {formatMinutesCompact(plan.resets.daily.remainingMinutes)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        {plan.resets.daily.localClockLabel} local · {plan.resets.daily.utcLabel}
                    </div>
                </div>

                <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5">
                    <div className="text-[11px] font-medium text-[color:var(--wf-text-muted)]">Weekly reset</div>
                    <div className="mt-0.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        {formatMinutesCompact(plan.resets.weekly.remainingMinutes)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                        {plan.resets.weekly.localClockLabel} local · {plan.resets.weekly.utcLabel}
                    </div>
                </div>
            </div>

            {/* Allocated / Remaining Minutes Bar */}
            <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[color:var(--wf-text-strong)]">
                        Allocated {plan.allocatedMinutes}m of {plan.budgetMinutes}m
                    </span>
                    <span className="text-[color:var(--wf-text-muted)]">
                        {plan.remainingMinutes > 0 ? `${plan.remainingMinutes}m buffer remaining` : "Budget fully packed"}
                    </span>
                </div>
                <div
                    className="h-2 w-full overflow-hidden rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]"
                    role="progressbar"
                    aria-label="Session budget allocation"
                    aria-valuenow={plan.allocatedMinutes}
                    aria-valuemin={0}
                    aria-valuemax={plan.budgetMinutes}
                >
                    <div
                        className="h-full rounded-full bg-[color:var(--wf-accent-text)] transition-all"
                        style={{ width: `${fillPercent}%` }}
                    />
                </div>
            </div>

            {/* Prioritized Plan Blocks */}
            {plan.blocks.length === 0 ? (
                <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-3 text-xs text-[color:var(--wf-text-muted)]">
                    Enable at least one category above (World State, Syndicates, or Farming) to build a session plan.
                </div>
            ) : (
                <ol className="space-y-2">
                    {plan.blocks.map((block, index) => (
                        <li
                            key={block.id}
                            className="flex flex-col gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                            <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="inline-flex items-center rounded border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-text-strong)]">
                                        {index + 1}. {block.minutes}m
                                    </span>
                                    <span
                                        className={[
                                            "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                            getSourceBadgeClass(block),
                                        ].join(" ")}
                                    >
                                        {block.sourceLabel}
                                    </span>
                                    {block.expiresInMinutes !== undefined ? (
                                        <span className="text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                            Expires in {formatMinutesCompact(block.expiresInMinutes)}
                                        </span>
                                    ) : null}
                                </div>
                                <div className="text-sm font-semibold text-[color:var(--wf-text-strong)] break-words">
                                    {block.title}
                                </div>
                                <p className="text-xs leading-relaxed text-[color:var(--wf-text-muted)] break-words">
                                    {block.detail}
                                </p>
                            </div>
                            <div className="flex shrink-0 items-center">
                                <a
                                    href={block.jumpHash}
                                    onClick={(event) => handleJumpClick(block.jumpHash, event)}
                                    className={[
                                        "inline-flex min-h-11 items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)]",
                                        FOCUS_RING,
                                    ].join(" ")}
                                >
                                    {block.jumpLabel}
                                </a>
                            </div>
                        </li>
                    ))}
                </ol>
            )}

            {/* Local-storage disclosure & Reset */}
            <div className="flex flex-col gap-2 border-t border-[color:var(--wf-border-subtle)] pt-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] text-[color:var(--wf-text-muted)]">
                    Preferences are stored locally in this browser only (offline, zero telemetry). Live badges use World State expiry timestamps; Prediction badges never guarantee future loot.
                </p>
                <button
                    type="button"
                    onClick={() => setPrefs(resetSessionPlannerPrefs())}
                    className={[
                        "inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)]",
                        FOCUS_RING,
                    ].join(" ")}
                >
                    Reset preferences
                </button>
            </div>
        </div>
    );

    if (variant === "syndicates") {
        return (
            <WorkspacePanel className="min-w-0 px-4 py-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                        <span className="font-semibold text-[color:var(--wf-text-strong)]">
                            Daily cap: {plan.dailyStandingCap.toLocaleString()}
                        </span>
                        <span
                            className={[
                                "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                getFeedStatusBadgeClass(plan.worldStateFeedStatus),
                            ].join(" ")}
                        >
                            {plan.worldStateFeedLabel}
                        </span>
                        <span className="text-[color:var(--wf-text-muted)]">
                            Daily reset in{" "}
                            <strong className="font-semibold text-[color:var(--wf-text-strong)]">
                                {formatMinutesCompact(plan.resets.daily.remainingMinutes)}
                            </strong>{" "}
                            ({plan.resets.daily.localClockLabel} local)
                        </span>
                        <span className="text-[color:var(--wf-text-muted)]">
                            Weekly reset in{" "}
                            <strong className="font-semibold text-[color:var(--wf-text-strong)]">
                                {formatMinutesCompact(plan.resets.weekly.remainingMinutes)}
                            </strong>{" "}
                            ({plan.resets.weekly.localClockLabel})
                        </span>
                    </div>

                    <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={panelId}
                        onClick={() => setOpen((prev) => !prev)}
                        className={[
                            "inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)]",
                            FOCUS_RING,
                        ].join(" ")}
                    >
                        {open ? "Hide Session Planner" : `Session Time Planner (${prefs.budgetMinutes}m)`}
                    </button>
                </div>

                {open ? expandedContent : null}
            </WorkspacePanel>
        );
    }

    return (
        <WorkspacePanel className="min-w-0 px-4 py-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Session Time &amp; Standing Planner
                        </span>
                        <span
                            className={[
                                "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                getFeedStatusBadgeClass(plan.worldStateFeedStatus),
                            ].join(" ")}
                        >
                            {plan.worldStateFeedLabel}
                        </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                        {prefs.budgetMinutes}m budget · {plan.dailyStandingCap.toLocaleString()} daily cap · Daily reset in{" "}
                        {formatMinutesCompact(plan.resets.daily.remainingMinutes)} ({plan.resets.daily.localClockLabel} local)
                    </p>
                </div>

                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => setOpen((prev) => !prev)}
                    className={[
                        "inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)]",
                        FOCUS_RING,
                    ].join(" ")}
                >
                    {open ? "Collapse Planner" : "Session Time & Standing Planner"}
                </button>
            </div>

            {open ? expandedContent : null}
        </WorkspacePanel>
    );
}

export default SessionTimePlannerPanel;
