import { useTrackerStore } from "../../store/store";
import { getDailyAllowanceProgress } from "../../domain/account/dailyAllowances";
import { PR } from "../../domain/ids/prereqIds";

export default function DailyAllowanceSummary(props: { embedded?: boolean; className?: string } = {}) {
    const snapshot = useTrackerStore(s => s.state.accountObservations);
    const rank = useTrackerStore(s => s.state.player.masteryRank);
    const tau = useTrackerStore(s => s.state.prereqs.completed[PR.TAU_QUEST] === true);
    const rows = getDailyAllowanceProgress(snapshot, rank).filter(row =>
        tau || !["DailyAffiliationGlaive", "DailyAffiliationTaufornax"].includes(row.key));
    if (!rows.length) return null;

    const content = (
        <>
            <p className="text-xs text-[color:var(--wf-text-muted)]">
                Imported {snapshot ? new Date(snapshot.importedAt).toLocaleString() : "unknown"}. Capture time is unverified. Estimates use reported values as remaining allowance.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {rows.map(row => {
                    const pct = row.cap !== null && row.earned !== null && row.cap > 0
                        ? Math.min(100, Math.max(0, Math.round((row.earned / row.cap) * 100)))
                        : null;
                    return (
                        <div
                            key={row.key}
                            className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs"
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="font-semibold text-[color:var(--wf-text-strong)]">{row.label}</div>
                                <span
                                    className={[
                                        "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium",
                                        row.stale
                                            ? "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                            : "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
                                    ].join(" ")}
                                >
                                    {row.stale ? "Previous reset" : "Estimated reset"}
                                </span>
                            </div>

                            {row.cap !== null && row.earned !== null && pct !== null ? (
                                <div className="mt-2 space-y-1.5">
                                    <div className="flex items-baseline justify-between gap-2 tabular-nums">
                                        <span className="font-mono font-medium text-[color:var(--wf-text-strong)]">
                                            {row.earned.toLocaleString()} / {row.cap.toLocaleString()}
                                        </span>
                                        <span className="text-[11px] text-[color:var(--wf-text-muted)]">
                                            {row.remaining.toLocaleString()} left
                                        </span>
                                    </div>
                                    <div
                                        role="progressbar"
                                        aria-label={`${row.label} daily cap`}
                                        aria-valuenow={row.earned}
                                        aria-valuemin={0}
                                        aria-valuemax={row.cap}
                                        className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)]"
                                    >
                                        <div
                                            className={[
                                                "h-full rounded-full transition-all",
                                                row.stale
                                                    ? "bg-[color:var(--wf-warning)]"
                                                    : "bg-[color:var(--wf-accent-primary)]",
                                            ].join(" ")}
                                            style={{ width: `${pct}%` }}
                                        />
                                    </div>
                                    <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                        {pct}% of daily cap earned
                                    </div>
                                </div>
                            ) : (
                                <div className="mt-2 text-[color:var(--wf-text-muted)]">
                                    Reported value <span className="font-mono text-[color:var(--wf-text-strong)]">{row.remaining.toLocaleString()}</span> · cap unverified
                                </div>
                            )}

                            <div className="mt-2 space-y-0.5 border-t border-[color:var(--wf-border-subtle)] pt-2 text-[11px] text-[color:var(--wf-text-dim)]">
                                <div>Resets {new Date(row.resetsAt).toLocaleString()}</div>
                                <div>
                                    Imported {new Date(row.importedAt).toLocaleString()} · {snapshot?.provenance?.[`dailyAllowances.${row.key}`]?.source ?? "source unknown"}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </>
    );

    if (props.embedded) {
        return <div className={props.className}>{content}</div>;
    }

    return (
        <details className={["mb-4 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4", props.className].filter(Boolean).join(" ")}>
            <summary className="cursor-pointer text-sm font-semibold text-[color:var(--wf-text-strong)]">
                Imported daily allowance estimates ({rows.length})
            </summary>
            <div className="mt-2">{content}</div>
        </details>
    );
}
