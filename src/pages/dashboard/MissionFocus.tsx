import { buildRouteHash } from "../../app/routeHash";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { WorkspaceAction, WorkspacePanel } from "../../components/workspace/WorkspaceChrome";
import type { DashboardData } from "./useDashboardData";

function MasteryRing({ data }: { data: DashboardData }) {
    const radius = 37;
    const circumference = 2 * Math.PI * radius;
    const progress = data.isSampleMasteryPreview ? 0 : Math.max(0, Math.min(100, data.progressPercent));
    const dash = (circumference * progress) / 100;

    return (
        <div className="relative grid h-24 w-24 shrink-0 place-items-center">
            <svg
                className="absolute inset-0 h-full w-full -rotate-90"
                viewBox="0 0 96 96"
                role="img"
                aria-label={data.isSampleMasteryPreview ? "Mastery rank; equipment XP estimate not loaded" : `${progress}% tracked mastery progress`}
            >
                <circle cx="48" cy="48" r={radius} fill="none" stroke="var(--wf-progress-track)" strokeWidth="5" />
                <circle
                    cx="48"
                    cy="48"
                    r={radius}
                    fill="none"
                    stroke="var(--wf-accent-gold)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={`${dash} ${circumference - dash}`}
                />
            </svg>
            <div className="text-center text-sm font-bold tabular-nums text-[color:var(--wf-text-strong)]">
                {data.masteryRankLabel}
            </div>
        </div>
    );
}

export default function MissionFocus({ data }: { data: DashboardData }) {
    const actionableStep = data.actionableSteps[0];
    const fallbackStep = actionableStep ?? data.progressionSteps[0];
    const nextUnlockHref = buildRouteHash("prereqs", { focus: fallbackStep?.prereqId, from: "dashboard" });
    const headline = data.isNewPlayer
        ? "Ready the Orbiter for your first unlocks"
        : fallbackStep
          ? `Next unlock: ${fallbackStep.title}`
          : `${data.worldActivityCount} live activities in range`;

    const topGoals = data.activeGoals.slice(0, 2);
    const extraGoalsCount = Math.max(0, data.activeGoalCount - topGoals.length);
    const showImportHint =
        !data.hasImportedProfile &&
        data.masterySummary.ownedUnmasteredCount === 0 &&
        data.masterySummary.craftRightNowCount === 0;

    return (
        <WorkspacePanel
            className="flex min-w-0 flex-col gap-5 p-4 sm:p-6"
            aria-labelledby="dashboard-page-title"
        >
                <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5">
                    <div className="flex min-w-0 flex-1 items-center gap-4 sm:min-w-[260px]">
                        <MasteryRing data={data} />
                        <div className="min-w-0 flex-1">
                            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">
                                Mission focus
                            </div>
                            <h1
                                id="dashboard-page-title"
                                className="mt-1 text-xl font-bold leading-snug tracking-tight text-[color:var(--wf-text-strong)] sm:text-3xl"
                            >
                                {headline}
                            </h1>
                            <p className="mt-1 text-sm text-[color:var(--wf-text-muted)]">
                                {data.activeGoalCount > 0
                                    ? `${data.activeGoalCount} pinned ${data.activeGoalCount === 1 ? "goal" : "goals"} · ${data.masterySummary.ownedUnmasteredCount} ready to level · ${data.masterySummary.craftRightNowCount} craftable`
                                    : data.hasImportedProfile
                                      ? `${data.masterySummary.ownedUnmasteredCount} owned unmastered · ${data.masterySummary.craftRightNowCount} craftable in foundry`
                                      : "Import your profile or pin a goal to sharpen your next step."}
                            </p>
                        </div>
                    </div>
                    <div className="shrink-0">
                        <WorkspaceAction
                            variant="primary"
                            className="w-full sm:w-auto"
                            onClick={() => data.navigateTo(fallbackStep ? "prereqs" : "mastery")}
                        >
                            {fallbackStep ? "Open Prerequisites" : "Open Mastery"}
                        </WorkspaceAction>
                    </div>
                </div>

                <div className="grid gap-2.5 border-t border-[color:var(--wf-border-subtle)] pt-4 sm:grid-cols-3">
                    {/* Slot 1: Active Goals */}
                    <button
                        type="button"
                        onClick={() => data.navigateTo("goals")}
                        className="flex min-w-0 flex-col justify-between rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-left transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                                Active Goals
                            </span>
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-1.5 py-px font-mono text-[10px] font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                {data.activeGoalCount}
                            </span>
                        </div>
                        <div className="mt-2 space-y-1">
                            {topGoals.length > 0 ? (
                                <>
                                    {topGoals.map((goal) => (
                                        <div
                                            key={goal.id}
                                            className="flex min-w-0 items-center justify-between gap-2 text-xs"
                                        >
                                            <span className="flex min-w-0 items-center gap-2">
                                                <CatalogThumb
                                                    catalogId={goal.catalogId}
                                                    name={goal.name}
                                                    size="sm"
                                                />
                                                <span className="truncate font-semibold text-[color:var(--wf-text-strong)]">
                                                    {goal.name}
                                                </span>
                                            </span>
                                            {goal.targetQty > 1 ? (
                                                <span className="shrink-0 font-mono text-[10px] tabular-nums text-[color:var(--wf-text-muted)]">
                                                    {goal.ownedQty}/{goal.targetQty}
                                                </span>
                                            ) : null}
                                        </div>
                                    ))}
                                    {extraGoalsCount > 0 ? (
                                        <div className="text-[11px] font-medium text-[color:var(--wf-accent-text)]">
                                            +{extraGoalsCount} more in Goals →
                                        </div>
                                    ) : null}
                                </>
                            ) : (
                                <div className="text-xs text-[color:var(--wf-text-muted)]">
                                    No goals pinned yet · <span className="font-semibold text-[color:var(--wf-accent-text)]">Pin one →</span>
                                </div>
                            )}
                        </div>
                    </button>

                    {/* Slot 2: Next Unlock */}
                    <div className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                                Next Unlock
                            </span>
                            <a
                                href={nextUnlockHref}
                                className="inline-flex min-h-[26px] shrink-0 items-center whitespace-nowrap text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:underline focus-visible:outline-[color:var(--wf-focus-ring)]"
                            >
                                Unlock details →
                            </a>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                    {actionableStep
                                        ? actionableStep.title
                                        : fallbackStep
                                          ? fallbackStep.title
                                          : "All current unlocks complete"}
                                </div>
                                {!actionableStep && fallbackStep ? (
                                    <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                        Blocked · check prerequisites
                                    </div>
                                ) : null}
                            </div>
                            {actionableStep ? (
                                <button
                                    type="button"
                                    onClick={() => data.completePrereq(actionableStep.prereqId)}
                                    className="inline-flex min-h-[26px] shrink-0 items-center whitespace-nowrap rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)]"
                                >
                                    Mark Done
                                </button>
                            ) : null}
                        </div>
                    </div>

                    {/* Slot 3: Mastery Ready */}
                    <button
                        type="button"
                        onClick={() => data.navigateTo("mastery")}
                        className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-left transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                                Mastery
                            </span>
                            <span className="shrink-0 whitespace-nowrap text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                Open →
                            </span>
                        </div>
                        <div className="mt-2">
                            {showImportHint ? (
                                <div className="text-xs text-[color:var(--wf-text-muted)]">
                                    Import profile for live counts
                                </div>
                            ) : (
                                <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                    {data.masterySummary.ownedUnmasteredCount} to level ·{" "}
                                    {data.masterySummary.craftRightNowCount} ready to craft
                                </div>
                            )}
                        </div>
                    </button>
                </div>
        </WorkspacePanel>
    );
}
