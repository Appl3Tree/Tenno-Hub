import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { cloudSync } from "../cloud/cloudSync";
import { useTrackerStore } from "../store/store";
import { WorkspaceAction, WorkspacePanel } from "./workspace/WorkspaceChrome";

export const ONBOARDING_DISMISSED_KEY = "wft_onboarding_v2_dismissed";
const LEGACY_ONBOARDING_DISMISSED_KEY = "wft_newplayer_v1_dismissed";

function useCloudUser() {
    return useSyncExternalStore(cloudSync.subscribe, cloudSync.getSnapshot, cloudSync.getSnapshot).user;
}

function isDismissed() {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(ONBOARDING_DISMISSED_KEY) === "1"
        || window.localStorage.getItem(LEGACY_ONBOARDING_DISMISSED_KEY) === "1";
}

export default function DashboardOnboardingCard() {
    const setActivePage = useTrackerStore((state) => state.setActivePage);
    const { accountObservations, masteryRank, counts, goals } = useTrackerStore(
        useShallow((state) => ({
            accountObservations: state.state.accountObservations,
            masteryRank: state.state.player?.masteryRank,
            counts: state.state.inventory.counts,
            goals: state.state.goals,
        }))
    );
    const cloudUser = useCloudUser();
    const [dismissed, setDismissed] = useState(isDismissed);
    const hasOwnedItems = Object.values(counts ?? {}).some((count) => Number(count) > 0);
    const connected = Boolean(accountObservations) || masteryRank != null || hasOwnedItems;
    const cloudComplete = Boolean(cloudUser);
    const goalsComplete = goals.length > 0;
    const completedCount = Number(connected) + Number(cloudComplete) + Number(goalsComplete);

    if (dismissed || completedCount === 3) return null;

    function dismiss() {
        window.localStorage.setItem(ONBOARDING_DISMISSED_KEY, "1");
        setDismissed(true);
    }

    return (
        <WorkspacePanel className="overflow-hidden px-4 py-4 sm:px-5" aria-labelledby="dashboard-onboarding-title">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-accent-primary)]">Getting started</div>
                        <span className="rounded-full border border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-accent-text)]">
                            {completedCount}/3 complete
                        </span>
                    </div>
                    <h2 id="dashboard-onboarding-title" className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)]">Set up your Tenno Hub workflow</h2>
                    <p className="mt-1 max-w-2xl text-sm text-[color:var(--wf-text-muted)]">Connect what you already know, then choose a goal so the dashboard can keep your next session focused.</p>
                </div>
                <button
                    type="button"
                    onClick={dismiss}
                    className="self-start rounded-lg px-2 py-1 text-xs font-medium text-[color:var(--wf-text-dim)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                >
                    Dismiss
                </button>
            </div>

            <div className="mt-4 grid min-w-0 gap-2 lg:grid-cols-3">
                <Step
                    number="01"
                    title="Connect Your Account"
                    description="Import a WarframeStatus profile or AlecaFrame backup."
                    complete={connected}
                    action={<WorkspaceAction onClick={() => setActivePage("imports")} className="w-full justify-center">Import Profile</WorkspaceAction>}
                />
                <Step
                    number="02"
                    title="Optional Cloud Sync"
                    description={cloudComplete ? "Signed in — progress syncs across devices." : "Optional · Local-first. Sign in with Google or Email in the top bar to sync."}
                    complete={cloudComplete}
                    action={!cloudComplete ? <span className="text-xs text-[color:var(--wf-text-dim)]">Local-first is ready whenever you are.</span> : <span className="text-xs font-medium text-[color:var(--wf-success)]">Cloud sync enabled</span>}
                />
                <Step
                    number="03"
                    title="Pick Starter Goals & Explore"
                    description="Choose a target, map mastery, or read the Handbook."
                    complete={goalsComplete}
                    action={
                        <div className="flex flex-wrap gap-2">
                            <WorkspaceAction onClick={() => setActivePage("goals")}>Open Goals</WorkspaceAction>
                            <WorkspaceAction onClick={() => setActivePage("mastery")}>Mastery Planner</WorkspaceAction>
                            <WorkspaceAction onClick={() => setActivePage("handbook")}>Tenno's Handbook</WorkspaceAction>
                        </div>
                    }
                />
            </div>
        </WorkspacePanel>
    );
}

function Step(props: { number: string; title: string; description: string; complete: boolean; action: ReactNode }) {
    return (
        <div className="min-w-0 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
            <div className="flex items-start gap-2.5">
                <span className={[
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold",
                    props.complete
                        ? "border-[color:var(--wf-success)] bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                        : "border-[color:var(--wf-border-strong)] text-[color:var(--wf-text-dim)]",
                ].join(" ")} aria-label={props.complete ? "Complete" : `Step ${props.number}`}>
                    {props.complete ? "✓" : props.number}
                </span>
                <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{props.title}</h3>
                    <p className="mt-1 text-xs leading-5 text-[color:var(--wf-text-muted)]">{props.description}</p>
                </div>
            </div>
            <div className="mt-3 min-w-0">{props.action}</div>
        </div>
    );
}
