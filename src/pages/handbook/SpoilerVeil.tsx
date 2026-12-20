import { useState } from "react";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";

export function SpoilerBadge({ milestone, compact = false }: { milestone: string; compact?: boolean }) {
    return (
        <span
            className={[
                "inline-flex items-center gap-1 rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] font-medium text-[color:var(--wf-warning)]",
                compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]",
            ].join(" ")}
            title={`Contains story/progression spoilers: ${milestone}`}
        >
            <svg
                className={compact ? "h-2.5 w-2.5 shrink-0" : "h-3 w-3 shrink-0"}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                <path d="M1 1l22 22" />
            </svg>
            {!compact && <span>Spoiler</span>}
        </span>
    );
}

export default function SpoilerVeil({
    milestone,
    children,
    compact = false,
    className = "",
}: {
    milestone: string;
    children: React.ReactNode;
    compact?: boolean;
    className?: string;
}) {
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const [revealed, setRevealed] = useState(false);

    if (!spoilerProtection || revealed) {
        return <>{children}</>;
    }

    return (
        <div
            data-spoiler-veil="true"
            className={[
                "rounded-2xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-2)] text-[color:var(--wf-text)]",
                compact ? "p-3.5" : "p-5",
                className,
            ].join(" ")}
        >
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]">
                            <svg
                                className="h-3.5 w-3.5"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                            </svg>
                        </span>
                        <span className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Spoiler Protected — {milestone}
                        </span>
                    </div>
                    <p className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                        This section reveals mid-to-late story systems. Reveal it locally below or disable Spoiler Protection in Settings.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="shrink-0 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] hover:text-[color:var(--wf-selection-text)]"
                >
                    Reveal This Section
                </button>
            </div>
        </div>
    );
}
