import { useId, useMemo, useState } from "react";
import {
    GUIDED_FOCUS_GOALS,
    RETURNING_PLAYER_ERAS,
    buildBeginnerTrackProgress,
    buildReturningPlayerDiff,
    getGuidedFocusGoal,
    getReturningPlayerEraDisplayLabel,
    loadGuidedTrackState,
    resetGuidedTrackState,
    saveGuidedTrackState,
    type GuidedFocusGoalId,
    type GuidedTrackMode,
    type GuidedTrackState,
    type ReturningEraId,
} from "../domain/logic/guidedTracks";
import type { PageKey } from "../domain/models/userState";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { useEffectivePlayerProgress } from "../lib/useEffectivePlayerProgress";
import { WorkspacePanel } from "./workspace/WorkspaceChrome";

export interface GuidedTrackPanelProps {
    variant?: "dashboard" | "handbook";
    onSelectHandbookArticle?: (articleId: string) => void;
    onNavigatePage?: (page: PageKey) => void;
}

export default function GuidedTrackPanel({
    variant = "dashboard",
    onSelectHandbookArticle,
    onNavigatePage,
}: GuidedTrackPanelProps) {
    const completedPrereqs = useEffectivePlayerProgress();
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const [trackState, setTrackState] = useState<GuidedTrackState>(() => loadGuidedTrackState());
    const [isOpen, setIsOpen] = useState(false);

    const headingId = useId();
    const panelBodyId = useId();
    const eraSelectId = useId();

    const fromPage: PageKey = variant === "handbook" ? "handbook" : "dashboard";

    const beginnerProgress = useMemo(
        () => (isOpen || trackState.mode === "beginner"
            ? buildBeginnerTrackProgress(completedPrereqs, spoilerProtection, fromPage)
            : null),
        [completedPrereqs, fromPage, isOpen, spoilerProtection, trackState.mode],
    );

    const returningDiff = useMemo(
        () => (isOpen || trackState.mode === "returning"
            ? buildReturningPlayerDiff(trackState.returningEraId, completedPrereqs, spoilerProtection, fromPage)
            : null),
        [completedPrereqs, fromPage, isOpen, spoilerProtection, trackState.mode, trackState.returningEraId],
    );

    const activeFocusGoal = useMemo(
        () => getGuidedFocusGoal(trackState.focusGoalId),
        [trackState.focusGoalId],
    );

    function updateState(patch: Partial<GuidedTrackState>) {
        setTrackState((prev) => saveGuidedTrackState({ ...prev, ...patch }));
    }

    function handleReset() {
        setTrackState(resetGuidedTrackState());
    }

    const summaryLine = trackState.mode === "beginner" && beginnerProgress
        ? beginnerProgress.nextStep
            ? `Beginner Track · ${beginnerProgress.completedCount}/${beginnerProgress.totalCount} milestones · Next: ${beginnerProgress.nextStep.displayTitle}`
            : `Beginner Track · All ${beginnerProgress.totalCount} milestones complete`
        : returningDiff
            ? `Returning Tenno · Since ${returningDiff.eraDisplayLabel} · ${returningDiff.remainingCount} of ${returningDiff.milestones.length} additions remaining`
            : "Returning Tenno";

    const isHandbook = variant === "handbook";

    return (
        <WorkspacePanel
            className={isHandbook ? "space-y-3 px-4 py-3" : "space-y-3 px-4 py-3"}
            aria-labelledby={headingId}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2
                            id={headingId}
                            className="text-sm font-semibold text-[color:var(--wf-text-strong)]"
                        >
                            {isHandbook ? "Returning Tenno & Guided Track" : "Guided Track"}
                        </h2>
                        <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                            {trackState.mode === "beginner" ? "Beginner" : "Returning"}
                        </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-5 text-[color:var(--wf-text-muted)]">
                        {summaryLine}
                    </p>
                </div>

                <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelBodyId}
                    onClick={() => setIsOpen((prev) => !prev)}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                >
                    {isOpen ? "Hide Guided Track" : "Open Guided Track"}
                </button>
            </div>

            {isOpen && (
                <div
                    id={panelBodyId}
                    className="space-y-4 border-t border-[color:var(--wf-border-subtle)] pt-3"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div
                            role="tablist"
                            aria-label="Guided track mode"
                            className="inline-flex flex-wrap gap-1.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-1"
                        >
                            {(
                                [
                                    { id: "beginner", label: "Beginner Track" },
                                    { id: "returning", label: "Returning Tenno" },
                                ] as const satisfies ReadonlyArray<{ id: GuidedTrackMode; label: string }>
                            ).map((tab) => {
                                const selected = trackState.mode === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        role="tab"
                                        aria-selected={selected}
                                        onClick={() => updateState({ mode: tab.id })}
                                        className={[
                                            "inline-flex min-h-11 items-center rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                            selected
                                                ? "border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                                : "border border-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                        ].join(" ")}
                                    >
                                        {tab.label}
                                    </button>
                                );
                            })}
                        </div>

                        {spoilerProtection && (
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-text-muted)]">
                                Spoiler Protection active
                            </span>
                        )}
                    </div>

                    {/* Focus Goal selector */}
                    <div className="space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                            Focus Goal (Optional)
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {GUIDED_FOCUS_GOALS.map((goal) => {
                                const active = goal.id === activeFocusGoal.id;
                                return (
                                    <button
                                        key={goal.id}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => updateState({ focusGoalId: goal.id as GuidedFocusGoalId })}
                                        className={[
                                            "inline-flex min-h-11 items-center rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                            active
                                                ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                        ].join(" ")}
                                    >
                                        {goal.label}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                            <p className="text-xs text-[color:var(--wf-text)]">
                                {activeFocusGoal.description}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                                {activeFocusGoal.suggestedRoutes.map((route) => {
                                    if (route.page === "handbook" && onSelectHandbookArticle) {
                                        return (
                                            <button
                                                key={`${activeFocusGoal.id}-${route.page}`}
                                                type="button"
                                                onClick={() => onSelectHandbookArticle(activeFocusGoal.handbookArticleId)}
                                                className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                {route.label}
                                            </button>
                                        );
                                    }
                                    if (onNavigatePage) {
                                        return (
                                            <button
                                                key={`${activeFocusGoal.id}-${route.page}`}
                                                type="button"
                                                onClick={() => onNavigatePage(route.page)}
                                                className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                {route.label}
                                            </button>
                                        );
                                    }
                                    return (
                                        <a
                                            key={`${activeFocusGoal.id}-${route.page}`}
                                            href={route.href}
                                            className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            {route.label}
                                        </a>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {trackState.mode === "beginner" && beginnerProgress ? (
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-[color:var(--wf-text-strong)]">
                                    Core Story & Unlock Milestones
                                </span>
                                <span className="font-mono text-[color:var(--wf-text-muted)]">
                                    {beginnerProgress.completedCount}/{beginnerProgress.totalCount} ({beginnerProgress.percentComplete}%)
                                </span>
                            </div>

                            <div
                                className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--wf-surface-soft)]"
                                role="progressbar"
                                aria-label="Beginner track completion"
                                aria-valuenow={beginnerProgress.percentComplete}
                                aria-valuemin={0}
                                aria-valuemax={100}
                            >
                                <div
                                    className="h-full rounded-full bg-[color:var(--wf-accent-text)] transition-[width]"
                                    style={{ width: `${beginnerProgress.percentComplete}%` }}
                                />
                            </div>

                            <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {beginnerProgress.steps.map((step) => (
                                    <li
                                        key={step.id}
                                        className={[
                                            "flex min-w-0 flex-col justify-between gap-2 rounded-xl border p-3",
                                            step.isNext
                                                ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                                        ].join(" ")}
                                    >
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                                                <span className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                    {step.order}. {step.displayTitle}
                                                </span>
                                                {step.completed ? (
                                                    <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                                        Done
                                                    </span>
                                                ) : step.isNext ? (
                                                    <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                                        Next
                                                    </span>
                                                ) : null}
                                            </div>
                                            <p className="text-xs leading-5 text-[color:var(--wf-text-muted)]">
                                                {step.displaySummary}
                                            </p>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                            <a
                                                href={step.prereqHref}
                                                className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                {step.isRedacted && step.prerequisiteLabel
                                                    ? `Prereq: ${step.prerequisiteLabel}`
                                                    : "View in Prerequisites"}
                                            </a>
                                            {!step.isRedacted && step.handbookArticleId && step.handbookHref ? (
                                                onSelectHandbookArticle ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => onSelectHandbookArticle(step.handbookArticleId!)}
                                                        className="inline-flex min-h-11 items-center rounded-lg px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                    >
                                                        Handbook guide
                                                    </button>
                                                ) : (
                                                    <a
                                                        href={step.handbookHref}
                                                        className="inline-flex min-h-11 items-center rounded-lg px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                    >
                                                        Handbook
                                                    </a>
                                                )
                                            ) : null}
                                        </div>
                                    </li>
                                ))}
                            </ol>
                        </div>
                    ) : returningDiff ? (
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-end justify-between gap-2">
                                <div className="min-w-0 flex-1 space-y-1">
                                    <label
                                        htmlFor={eraSelectId}
                                        className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]"
                                    >
                                        When did you last play?
                                    </label>
                                    <select
                                        id={eraSelectId}
                                        value={trackState.returningEraId}
                                        onChange={(e) => updateState({ returningEraId: e.target.value as ReturningEraId })}
                                        className="min-h-11 w-full max-w-md rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        {RETURNING_PLAYER_ERAS.map((era) => (
                                            <option key={era.id} value={era.id}>
                                                {getReturningPlayerEraDisplayLabel(era, completedPrereqs, spoilerProtection)} ({era.timeframe})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <span className="text-xs text-[color:var(--wf-text-muted)]">
                                    {returningDiff.milestones.length} major additions since {returningDiff.eraDisplayLabel}
                                </span>
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {returningDiff.milestones.map((item) => (
                                    <div
                                        key={item.id}
                                        className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"
                                    >
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                                                <span className="rounded-md bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                                    {item.category} · {item.updateLabel}
                                                </span>
                                                {item.completed && (
                                                    <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                                        Unlocked
                                                    </span>
                                                )}
                                            </div>
                                            <h3 className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                {item.displayTitle}
                                            </h3>
                                            <p className="text-xs leading-5 text-[color:var(--wf-text-muted)]">
                                                {item.displaySummary}
                                            </p>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                            <a
                                                href={item.prereqHref}
                                                className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                {item.isRedacted ? `Prereq: ${item.prereqLabel}` : "Prerequisites"}
                                            </a>
                                            {!item.isRedacted && item.handbookArticleId && item.handbookHref ? (
                                                onSelectHandbookArticle ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => onSelectHandbookArticle(item.handbookArticleId!)}
                                                        className="inline-flex min-h-11 items-center rounded-lg px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                    >
                                                        Handbook guide
                                                    </button>
                                                ) : (
                                                    <a
                                                        href={item.handbookHref}
                                                        className="inline-flex min-h-11 items-center rounded-lg px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                    >
                                                        Handbook
                                                    </a>
                                                )
                                            ) : null}
                                            {!item.isRedacted && item.codexHref ? (
                                                <a
                                                    href={item.codexHref}
                                                    className="inline-flex min-h-11 items-center rounded-lg px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                >
                                                    Codex items
                                                </a>
                                            ) : null}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--wf-border-subtle)] pt-3">
                        <p className="text-xs text-[color:var(--wf-text-muted)]">
                            Saved locally on this device (no account required).
                        </p>
                        <button
                            type="button"
                            onClick={handleReset}
                            className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Reset track
                        </button>
                    </div>
                </div>
            )}
        </WorkspacePanel>
    );
}
