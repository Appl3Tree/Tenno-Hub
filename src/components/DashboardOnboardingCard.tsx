import { useState } from "react";
import { buildRouteHash } from "../app/routeHash";
import { WorkspacePanel } from "./workspace/WorkspaceChrome";

export const ONBOARDING_DISMISSED_KEY = "wft_onboarding_v2_dismissed";
const LEGACY_ONBOARDING_DISMISSED_KEY = "wft_newplayer_v1_dismissed";

function isDismissed() {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(ONBOARDING_DISMISSED_KEY) === "1"
        || window.localStorage.getItem(LEGACY_ONBOARDING_DISMISSED_KEY) === "1";
}

export default function DashboardOnboardingCard({ nextUnlockHref = buildRouteHash("prereqs", { from: "dashboard" }) }: { nextUnlockHref?: string }) {
    const [dismissed, setDismissed] = useState(isDismissed);
    if (dismissed) return null;

    function dismiss() {
        window.localStorage.setItem(ONBOARDING_DISMISSED_KEY, "1");
        setDismissed(true);
    }

    return (
        <WorkspacePanel className="space-y-2 px-4 py-3" aria-labelledby="dashboard-onboarding-title">
            <div className="flex items-start justify-between gap-2">
                <div>
                    <h2 id="dashboard-onboarding-title" className="text-sm font-semibold text-[color:var(--wf-text-strong)]">New to Tenno Hub?</h2>
                    <p className="mt-1 text-xs leading-5 text-[color:var(--wf-text-muted)]">
                        Start with your next unlock. No sign-in is needed, and your progress is saved on this device.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={dismiss}
                    aria-label="Dismiss getting started guidance"
                    className="min-h-8 shrink-0 rounded-lg px-2 text-xs font-medium text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]"
                >
                    Dismiss
                </button>
            </div>
            <div className="flex flex-wrap gap-2">
                <a href={nextUnlockHref} className="inline-flex min-h-8 items-center rounded-lg border border-[color:var(--wf-border-strong)] px-3 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]">
                    See next unlock
                </a>
                <a href={buildRouteHash("imports", { from: "dashboard" })} className="inline-flex min-h-8 items-center rounded-lg px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)]">
                    Review profile import
                </a>
            </div>
            <p className="text-xs text-[color:var(--wf-text-muted)]">Import is optional. Preview changes before choosing what to apply.</p>
        </WorkspacePanel>
    );
}

