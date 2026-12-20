import DashboardOnboardingCard from "../../components/DashboardOnboardingCard";
import { WorkspaceAction, WorkspacePanel } from "../../components/workspace/WorkspaceChrome";
import type { DashboardData } from "./useDashboardData";

function MasteryRing({ data }: { data: DashboardData }) {
    const radius = 37;
    const circumference = 2 * Math.PI * radius;
    const progress = Math.max(0, Math.min(100, data.progressPercent));
    const dash = circumference * progress / 100;

    return (
        <div className="relative grid h-24 w-24 shrink-0 place-items-center">
            <svg
                className="absolute inset-0 h-full w-full -rotate-90"
                viewBox="0 0 96 96"
                role="img"
                aria-label={`${progress}% mastery progress`}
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
            <div className="text-center">
                <div className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">MR</div>
                <div className="text-xl font-bold tabular-nums text-[color:var(--wf-text-strong)]">{data.effectiveMr}</div>
            </div>
        </div>
    );
}

export default function MissionFocus({ data }: { data: DashboardData }) {
    const step = data.actionableSteps[0] ?? data.progressionSteps[0];
    const headline = data.isNewPlayer
        ? "Ready the Orbiter for your first unlocks"
        : step
          ? `Next unlock: ${step.title}`
          : `${data.worldActivityCount} live activities in range`;

    return (
        <>
            <WorkspacePanel className="flex flex-wrap items-center gap-5 p-5 sm:p-6" aria-labelledby="dashboard-page-title">
                <MasteryRing data={data} />
                <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Mission focus</div>
                    <h1 id="dashboard-page-title" className="mt-1.5 text-2xl font-bold tracking-tight text-[color:var(--wf-text-strong)] sm:text-3xl">{headline}</h1>
                    <p className="mt-1 text-sm text-[color:var(--wf-text-muted)]">
                        {data.activeGoalCount > 0
                            ? `${data.activeGoalCount} pinned goals · ${data.masterySummary.ownedUnmasteredCount} ready to level · ${data.masterySummary.craftRightNowCount} craftable`
                            : data.hasImportedProfile
                              ? `${data.masterySummary.ownedUnmasteredCount} owned unmastered · ${data.masterySummary.craftRightNowCount} craftable in foundry`
                              : "Import your profile or pin a goal to sharpen your next step."}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <WorkspaceAction onClick={() => data.navigateTo(step ? "prereqs" : "mastery")}>
                        {step ? "Open Prerequisites" : "Open Mastery"}
                    </WorkspaceAction>
                    <WorkspaceAction
                        className="border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                        onClick={() => data.navigateTo(step ? "prereqs" : "goals")}
                    >
                        {step ? "Review next step" : "Pin a goal"}
                    </WorkspaceAction>
                </div>
            </WorkspacePanel>
            {data.isNewPlayer ? <DashboardOnboardingCard /> : null}
        </>
    );
}
